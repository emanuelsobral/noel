use std::collections::HashSet;
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use nexus_domain::{
    CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, normalize_windows_path, validate_executable_path, validate_launcher_uri,
};

use crate::pe_version::{PeVersionInfo, read_pe_version_info};
use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Synthetic test environment override for Rockstar Games Launcher adapter.
#[derive(Debug, Clone, Default)]
pub struct RockstarEnvironmentOverride {
    pub candidate_exe: Option<PathBuf>,
    pub has_protocol_or_registry: bool,
    pub program_data_dir: Option<PathBuf>,
    pub registry_games: Vec<RockstarGameHint>,
}

#[derive(Debug, Clone)]
pub struct RockstarGameHint {
    pub registry_key_name: String,
    pub install_folder: Option<PathBuf>,
    pub install_folder_steam: Option<PathBuf>,
    pub install_folder_epic: Option<PathBuf>,
}

/// Read-only adapter for Rockstar Games Launcher.
/// Uses strict multifactorial identification: PE `VersionInfo` (`CompanyName = Rockstar Games`,
/// `ProductName = Rockstar Games Launcher`) PLUS a converging Windows signal (`rockstar://`
/// protocol, Uninstall/Rockstar registry, or `%PROGRAMDATA%\Rockstar Games\Launcher`).
/// Never relies solely on generic `Launcher.exe` filename and never decrypts `titles.dat`.
#[derive(Debug, Default)]
pub struct RockstarProvider {
    override_env: Option<RockstarEnvironmentOverride>,
}

impl RockstarProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    pub fn with_override_for_tests(env: RockstarEnvironmentOverride) -> Self {
        Self {
            override_env: Some(env),
        }
    }

    fn verify_pe_is_rockstar_launcher(exe: &Path) -> Option<PeVersionInfo> {
        let vi = read_pe_version_info(exe)?;
        let company_ok = vi
            .company_name
            .as_deref()
            .is_some_and(|c| c.to_ascii_lowercase().contains("rockstar games"));
        let product_ok = vi
            .product_name
            .as_deref()
            .is_some_and(|p| p.to_ascii_lowercase().contains("rockstar games launcher"))
            || vi
                .file_description
                .as_deref()
                .is_some_and(|d| d.to_ascii_lowercase().contains("rockstar games launcher"));
        (company_ok && product_ok).then_some(vi)
    }

    fn resolve_client(&self) -> ClientDetection {
        if let Some(ref ov) = self.override_env {
            let mut factors = Vec::new();
            let mut verified_exe: Option<PathBuf> = None;
            let mut version: Option<String> = None;

            if let Some(ref exe) = ov.candidate_exe
                && exe.is_file()
                && let Some(vi) = Self::verify_pe_is_rockstar_launcher(exe)
            {
                verified_exe = Some(exe.clone());
                version = vi.product_version.or(vi.file_version);
                factors.push("pe_version_info:Rockstar Games Launcher".to_string());
            }

            if ov.has_protocol_or_registry {
                factors.push("protocol_or_registry:rockstar://".to_string());
            }
            if ov.program_data_dir.as_ref().is_some_and(|d| d.is_dir()) {
                factors.push("dir:ProgramData\\Rockstar Games\\Launcher".to_string());
            }

            // Multifactorial rule: MUST have verified PE VersionInfo AND >= 2 total factors
            let detected = verified_exe.is_some() && factors.len() >= 2;
            return ClientDetection {
                detected,
                exe_path: detected
                    .then(|| verified_exe.map(|p| p.to_string_lossy().to_string()))
                    .flatten(),
                version: detected.then_some(version).flatten(),
                detection_source: detected.then(|| factors.join(" + ")),
                notes: Some(if detected {
                    "Rockstar Games Launcher validado por identificação multifatorial (PE VersionInfo + protocolo/registro)".into()
                } else {
                    "Rockstar Games Launcher não confirmado (identificação multifatorial não satisfeita)".into()
                }),
            };
        }

        let mut candidate_exes: Vec<PathBuf> = Vec::new();
        let mut factors: Vec<String> = Vec::new();
        let mut registry_version: Option<String> = None;

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{
                HKEY_CLASSES_ROOT, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
            };

            let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
            if let Ok(cmd_key) =
                hkcr.open_subkey_with_flags("rockstar\\shell\\open\\command", KEY_READ)
                && let Ok(cmd) = cmd_key.get_value::<String, _>("")
                && let Some(exe) = extract_exe_from_command(&cmd)
            {
                factors.push("protocol:rockstar://".into());
                candidate_exes.push(exe);
            }

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            for flags in [KEY_READ | KEY_WOW64_32KEY, KEY_READ | KEY_WOW64_64KEY] {
                if let Ok(key) =
                    hklm.open_subkey_with_flags("SOFTWARE\\Rockstar Games\\Launcher", flags)
                    && let Ok(folder) = key.get_value::<String, _>("InstallFolder")
                {
                    let exe = PathBuf::from(folder.trim().trim_matches('"')).join("Launcher.exe");
                    if !factors
                        .iter()
                        .any(|f| f == "registry:Rockstar Games\\Launcher")
                    {
                        factors.push("registry:Rockstar Games\\Launcher".into());
                    }
                    candidate_exes.push(exe);
                }

                if let Ok(sk) = hklm.open_subkey_with_flags(
                    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Rockstar Games Launcher",
                    flags,
                ) {
                    if let Ok(loc) = sk.get_value::<String, _>("InstallLocation") {
                        let exe = PathBuf::from(loc.trim().trim_matches('"')).join("Launcher.exe");
                        candidate_exes.push(exe);
                    }
                    if let Ok(icon) = sk.get_value::<String, _>("DisplayIcon") {
                        let clean = icon
                            .split(',')
                            .next()
                            .unwrap_or("")
                            .trim()
                            .trim_matches('"');
                        if !clean.is_empty() {
                            candidate_exes.push(PathBuf::from(clean));
                        }
                    }
                    if registry_version.is_none()
                        && let Ok(dv) = sk.get_value::<String, _>("DisplayVersion")
                        && !dv.trim().is_empty()
                    {
                        registry_version = Some(dv.trim().to_string());
                    }
                    if !factors
                        .iter()
                        .any(|f| f == "registry:Uninstall\\Rockstar Games Launcher")
                    {
                        factors.push("registry:Uninstall\\Rockstar Games Launcher".into());
                    }
                }
            }
        }

        if let Ok(pf) = std::env::var("ProgramFiles") {
            candidate_exes.push(
                PathBuf::from(pf)
                    .join("Rockstar Games")
                    .join("Launcher")
                    .join("Launcher.exe"),
            );
        }

        if let Ok(pd) = std::env::var("PROGRAMDATA") {
            let rgl_pd = PathBuf::from(pd).join("Rockstar Games").join("Launcher");
            if rgl_pd.is_dir() {
                factors.push("dir:%PROGRAMDATA%\\Rockstar Games\\Launcher".into());
            }
        }

        // Verify PE VersionInfo on candidate executable (required factor!)
        let mut verified_exe: Option<PathBuf> = None;
        let mut pe_version: Option<String> = None;
        let mut checked = HashSet::new();

        for cand in candidate_exes {
            let norm = normalize_windows_path(&cand.to_string_lossy());
            if !checked.insert(norm) || !cand.is_file() {
                continue;
            }
            if let Some(vi) = Self::verify_pe_is_rockstar_launcher(&cand) {
                verified_exe = Some(cand);
                pe_version = vi.product_version.or(vi.file_version);
                factors.push("pe_version_info:Rockstar Games Launcher".into());
                break;
            }
        }

        let detected = verified_exe.is_some() && factors.len() >= 2;
        ClientDetection {
            detected,
            exe_path: detected
                .then(|| verified_exe.map(|p| p.to_string_lossy().to_string()))
                .flatten(),
            version: detected.then(|| pe_version.or(registry_version)).flatten(),
            detection_source: detected.then(|| factors.join(" + ")),
            notes: Some(if detected {
                "Rockstar Games Launcher detectado com verificação multifatorial PE VersionInfo (titles.dat cifrado ignorado)".into()
            } else {
                "Rockstar Games Launcher não encontrado".into()
            }),
        }
    }

    fn collect_registry_games(&self) -> Vec<RockstarGameHint> {
        if let Some(ref ov) = self.override_env {
            return ov.registry_games.clone();
        }

        let mut hints = Vec::new();
        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            for flags in [KEY_READ | KEY_WOW64_32KEY, KEY_READ | KEY_WOW64_64KEY] {
                if let Ok(root) = hklm.open_subkey_with_flags("SOFTWARE\\Rockstar Games", flags) {
                    for sub_name in root.enum_keys().flatten() {
                        let lc = sub_name.to_ascii_lowercase();
                        if lc == "launcher" || lc.contains("social club") || lc.contains("sdk") {
                            continue;
                        }
                        if let Ok(sk) = root.open_subkey_with_flags(&sub_name, flags) {
                            let get_dir = |val: &str| {
                                sk.get_value::<String, _>(val)
                                    .ok()
                                    .map(|s| s.trim().trim_matches('"').to_string())
                                    .filter(|s| !s.is_empty())
                                    .map(PathBuf::from)
                            };
                            hints.push(RockstarGameHint {
                                registry_key_name: sub_name,
                                install_folder: get_dir("InstallFolder"),
                                install_folder_steam: get_dir("InstallFolderSteam"),
                                install_folder_epic: get_dir("InstallFolderEpic"),
                            });
                        }
                    }
                }
            }
        }
        hints
    }
}

#[async_trait]
impl GameProvider for RockstarProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "rockstar".into(),
            display_name: "Rockstar Games Launcher".into(),
            category: ProviderCategory::Publisher,
            adapter_version: "0.1.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("Identificação multifatorial: PE VersionInfo (Rockstar Games Launcher) + protocolo rockstar:// + registro/ProgramData".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Partial,
                    notes: Some("Instalações standalone em HKLM\\...\\Rockstar Games\\* (titles.dat cifrado ignorado; jogos Steam/Epic não duplicados)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::Unsupported,
                    notes: Some("Rockstar não disponibiliza API pública oficial para biblioteca não instalada".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Partial,
                    notes: Some("Inicialização via executável validado/protocolo rockstar:// ou via loja de origem (Steam/Epic)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::CrossDependencies,
                    status: CapabilityStatus::Supported,
                    notes: Some("Detecção de dependência Rockstar em jogos Steam/Epic via title.rgl / Rockstar-Games-Launcher.exe".into()),
                },
            ],
        }
    }

    async fn detect_client(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<ClientDetection, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "rockstar".into(),
            });
        }
        Ok(self.resolve_client())
    }

    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "rockstar".into(),
            });
        }

        let mut results = Vec::new();
        let mut seen_paths = HashSet::new();

        for hint in self.collect_registry_games() {
            if ctx.cancel.is_cancelled() {
                return Err(ProviderError::Cancelled {
                    provider: "rockstar".into(),
                });
            }

            // Only import genuine standalone Rockstar installs; Steam/Epic versions are represented by
            // their storefront provider + `launcher_dependencies` = `rockstar` (zero duplicates!).
            let Some(ref folder) = hint.install_folder else {
                continue;
            };
            if !folder.is_dir() || is_storefront_managed_path(folder) {
                continue;
            }
            if hint.install_folder_steam.as_ref().is_some_and(|s| {
                normalize_windows_path(&s.to_string_lossy())
                    == normalize_windows_path(&folder.to_string_lossy())
            }) {
                continue;
            }
            if hint.install_folder_epic.as_ref().is_some_and(|e| {
                normalize_windows_path(&e.to_string_lossy())
                    == normalize_windows_path(&folder.to_string_lossy())
            }) {
                continue;
            }

            let install_path = folder.to_string_lossy().to_string();
            let norm_path = normalize_windows_path(&install_path);
            if !seen_paths.insert(norm_path) {
                continue;
            }

            let exe_opt = find_rockstar_game_exe(folder);
            let launch_target = if let Some(ref exe) = exe_opt
                && validate_executable_path(&exe.to_string_lossy()).is_ok()
            {
                DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ValidatedExecutable,
                    target_value: exe.to_string_lossy().to_string(),
                    working_dir: Some(install_path.clone()),
                    allowed_args: vec![],
                    monitor_process_name: exe
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(str::to_string),
                }
            } else if validate_launcher_uri("rockstar://").is_ok() {
                DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value: "rockstar://".into(),
                    working_dir: Some(install_path.clone()),
                    allowed_args: vec![],
                    monitor_process_name: None,
                }
            } else {
                continue;
            };

            let slug = hint
                .registry_key_name
                .to_ascii_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
                .collect::<String>();

            results.push(DiscoveredInstallation {
                provider_id: "rockstar".into(),
                external_id: format!("rgl:{slug}"),
                title: hint.registry_key_name.trim().to_string(),
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("rockstar".into()),
                entitlement_type: EntitlementType::Unknown,
                volume_root: extract_volume_root(&install_path),
                install_path,
                size_bytes: None,
                install_state: InstallState::Installed,
                discovery_source: format!("rockstar_registry:{}", hint.registry_key_name),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description: None,
                developer: Some("Rockstar Games".into()),
                publisher: Some("Rockstar Games".into()),
                release_date: None,
                genres: vec![],
                playtime_seconds: None,
                cross_platform_aliases: vec![],
                last_played_at: None,
                launch_target,
                source_metadata_json: serde_json::json!({
                    "registry_key": hint.registry_key_name,
                    "has_title_rgl": folder.join("title.rgl").is_file(),
                })
                .to_string(),
            });
        }

        Ok(OperationOutcome::Supported(results))
    }
}

#[cfg(windows)]
fn extract_exe_from_command(cmd: &str) -> Option<PathBuf> {
    let trimmed = cmd.trim();
    if let Some(rest) = trimmed.strip_prefix('"') {
        let end = rest.find('"')?;
        return Some(PathBuf::from(&rest[..end]));
    }
    let lower = trimmed.to_ascii_lowercase();
    let idx = lower.find(".exe")?;
    Some(PathBuf::from(trimmed[..idx + 4].trim()))
}

fn is_storefront_managed_path(path: &Path) -> bool {
    let lc = path.to_string_lossy().to_ascii_lowercase();
    lc.contains("\\steamapps\\common\\") || lc.contains("/steamapps/common/")
}

fn find_rockstar_game_exe(dir: &Path) -> Option<PathBuf> {
    let entries = std::fs::read_dir(dir).ok()?;
    let mut fallback = None;
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let Some(name) = p.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let lc = name.to_ascii_lowercase();
        if !lc.ends_with(".exe")
            || lc.contains("unins")
            || lc.contains("redist")
            || lc.contains("socialclub")
        {
            continue;
        }
        if lc.starts_with("play") {
            return Some(p);
        }
        if fallback.is_none() {
            fallback = Some(p);
        }
    }
    fallback
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;
    use tokio_util::sync::CancellationToken;

    use crate::pe_version::test_helpers::build_synthetic_pe_with_version_info;

    use super::*;

    #[tokio::test]
    async fn multifactorial_detection_rejects_decoy_launcher_exe_and_accepts_genuine_rockstar()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;

        // 1. Decoy Launcher.exe from another company MUST be rejected even if protocol/dir flag is true
        let decoy_exe = tmp.path().join("Decoy").join("Launcher.exe");
        std::fs::create_dir_all(decoy_exe.parent().ok_or("parent")?)?;
        std::fs::write(
            &decoy_exe,
            build_synthetic_pe_with_version_info(&[
                ("CompanyName", "Random Studio"),
                ("ProductName", "Generic Game Launcher"),
                ("ProductVersion", "2.0.0.0"),
            ]),
        )?;
        let decoy_provider =
            RockstarProvider::with_override_for_tests(RockstarEnvironmentOverride {
                candidate_exe: Some(decoy_exe),
                has_protocol_or_registry: true,
                program_data_dir: None,
                registry_games: vec![],
            });
        let ctx = DiscoveryContext::new(CancellationToken::new());
        assert!(!decoy_provider.detect_client(&ctx).await?.detected);

        // 2. Genuine Rockstar PE VersionInfo + converging factor succeeds
        let real_exe = tmp.path().join("Genuine").join("Launcher.exe");
        std::fs::create_dir_all(real_exe.parent().ok_or("parent")?)?;
        std::fs::write(
            &real_exe,
            build_synthetic_pe_with_version_info(&[
                ("CompanyName", "Rockstar Games"),
                ("ProductName", "Rockstar Games Launcher"),
                ("FileDescription", "Rockstar Games Launcher"),
                ("ProductVersion", "1.0.106.2879"),
            ]),
        )?;

        let standalone_dir = tmp.path().join("Games").join("Red Dead Redemption 2");
        std::fs::create_dir_all(&standalone_dir)?;
        std::fs::write(standalone_dir.join("PlayRDR2.exe"), b"MZ")?;
        std::fs::write(standalone_dir.join("title.rgl"), b"rgl")?;

        let steam_gta_dir = tmp
            .path()
            .join("Steam")
            .join("steamapps")
            .join("common")
            .join("GTA San Andreas - The Definitive Edition");
        std::fs::create_dir_all(&steam_gta_dir)?;

        let real_provider =
            RockstarProvider::with_override_for_tests(RockstarEnvironmentOverride {
                candidate_exe: Some(real_exe),
                has_protocol_or_registry: true,
                program_data_dir: None,
                registry_games: vec![
                    RockstarGameHint {
                        registry_key_name: "Red Dead Redemption 2".into(),
                        install_folder: Some(standalone_dir),
                        install_folder_steam: None,
                        install_folder_epic: None,
                    },
                    RockstarGameHint {
                        registry_key_name: "GTA San Andreas - The Definitive Edition".into(),
                        install_folder: None,
                        install_folder_steam: Some(steam_gta_dir),
                        install_folder_epic: None,
                    },
                ],
            });

        let det = real_provider.detect_client(&ctx).await?;
        assert!(det.detected);
        assert_eq!(det.version.as_deref(), Some("1.0.106.2879"));

        let OperationOutcome::Supported(items) = real_provider.discover_installations(&ctx).await?
        else {
            return Err("expected supported Rockstar outcome".into());
        };
        // Standalone RDR2 discovered; Steam-owned GTA SA DE NOT duplicated
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "Red Dead Redemption 2");
        assert!(
            items[0]
                .launch_target
                .target_value
                .ends_with("PlayRDR2.exe")
        );
        Ok(())
    }
}
