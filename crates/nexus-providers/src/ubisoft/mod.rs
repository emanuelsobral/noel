use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use nexus_domain::{
    CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, normalize_windows_path, validate_launcher_uri,
};

use crate::pe_version::read_pe_version_info;
use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Synthetic test environment override for Ubisoft Connect adapter.
#[derive(Debug, Clone, Default)]
pub struct UbisoftEnvironmentOverride {
    pub exe_path: Option<PathBuf>,
    pub version: Option<String>,
    pub installs: Vec<UbisoftInstallHint>,
}

#[derive(Debug, Clone)]
pub struct UbisoftInstallHint {
    pub uplay_id: String,
    pub display_name: Option<String>,
    pub install_dir: PathBuf,
}

/// Read-only adapter for Ubisoft Connect (`HKLM\...\Ubisoft\Launcher\Installs` + `uplay://`).
/// Strictly ignores `%LOCALAPPDATA%\Ubisoft Game Launcher\user.dat`, tokens, and spool files.
#[derive(Debug, Default)]
pub struct UbisoftProvider {
    override_env: Option<UbisoftEnvironmentOverride>,
}

impl UbisoftProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    pub fn with_override_for_tests(env: UbisoftEnvironmentOverride) -> Self {
        Self {
            override_env: Some(env),
        }
    }

    fn resolve_client(&self) -> ClientDetection {
        if let Some(ref ov) = self.override_env {
            let detected = ov.exe_path.as_ref().is_some_and(|p| p.is_file());
            return ClientDetection {
                detected,
                exe_path: ov
                    .exe_path
                    .as_ref()
                    .filter(|p| p.is_file())
                    .map(|p| p.to_string_lossy().to_string()),
                version: ov.version.clone(),
                detection_source: detected.then(|| "test_override".into()),
                notes: Some(if detected {
                    "Ubisoft Connect detectado (fixture de teste)".into()
                } else {
                    "Ubisoft Connect não encontrado".into()
                }),
            };
        }

        let mut exe_path: Option<PathBuf> = None;
        let mut version: Option<String> = None;
        let mut sources = Vec::new();

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{
                HKEY_CLASSES_ROOT, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
            };

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            for (label, flags) in [
                ("HKLM32\\Ubisoft\\Launcher", KEY_READ | KEY_WOW64_32KEY),
                ("HKLM64\\Ubisoft\\Launcher", KEY_READ | KEY_WOW64_64KEY),
            ] {
                if let Ok(key) = hklm.open_subkey_with_flags("SOFTWARE\\Ubisoft\\Launcher", flags) {
                    if let Ok(install_dir) = key.get_value::<String, _>("InstallDir") {
                        let root = PathBuf::from(install_dir.trim().trim_matches('"'));
                        for candidate_name in ["UbisoftConnect.exe", "upc.exe"] {
                            let cand = root.join(candidate_name);
                            if cand.is_file() {
                                if exe_path.is_none() {
                                    exe_path = Some(cand);
                                }
                                if !sources.iter().any(|s| s == label) {
                                    sources.push(label.to_string());
                                }
                                break;
                            }
                        }
                    }
                    if version.is_none()
                        && let Ok(ver) = key.get_value::<String, _>("Version")
                        && !ver.trim().is_empty()
                    {
                        version = Some(ver.trim().to_string());
                    }
                }
            }

            // Protocol uplay://
            let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
            if let Ok(cmd_key) =
                hkcr.open_subkey_with_flags("uplay\\shell\\open\\command", KEY_READ)
                && let Ok(cmd) = cmd_key.get_value::<String, _>("")
                && let Some(p) = extract_exe_from_command(&cmd)
                && p.is_file()
            {
                if exe_path.is_none() {
                    exe_path = Some(p);
                }
                sources.push("protocol:uplay://".into());
            }

            // Prefer full DisplayVersion (e.g. 172.0.13225) from Uninstall\Uplay when present
            for flags in [KEY_READ | KEY_WOW64_32KEY, KEY_READ | KEY_WOW64_64KEY] {
                if let Ok(sk) = hklm.open_subkey_with_flags(
                    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Uplay",
                    flags,
                ) && let Ok(dv) = sk.get_value::<String, _>("DisplayVersion")
                    && !dv.trim().is_empty()
                {
                    version = Some(dv.trim().to_string());
                    break;
                }
            }
        }

        if exe_path.is_none()
            && let Ok(pf86) = std::env::var("ProgramFiles(x86)")
        {
            let cand = PathBuf::from(pf86)
                .join("Ubisoft")
                .join("Ubisoft Game Launcher")
                .join("UbisoftConnect.exe");
            if cand.is_file() {
                exe_path = Some(cand);
                sources.push("env:%ProgramFiles(x86)%\\Ubisoft\\Ubisoft Game Launcher".into());
            }
        }

        if version.is_none()
            && let Some(ref exe) = exe_path
            && let Some(vi) = read_pe_version_info(exe)
        {
            version = vi.product_version.or(vi.file_version);
        }

        let detected = exe_path.is_some() || !sources.is_empty();
        ClientDetection {
            detected,
            exe_path: exe_path.map(|p| p.to_string_lossy().to_string()),
            version,
            detection_source: detected.then(|| sources.join(" + ")),
            notes: Some(if detected {
                "Ubisoft Connect detectado (instalações diretas via registro Installs; sem API pública oficial de biblioteca)".into()
            } else {
                "Ubisoft Connect não encontrado".into()
            }),
        }
    }

    fn collect_install_hints(&self) -> Vec<UbisoftInstallHint> {
        if let Some(ref ov) = self.override_env {
            return ov.installs.clone();
        }

        let mut hints = Vec::new();
        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            let mut uninstall_names: HashMap<String, String> = HashMap::new();

            for flags in [KEY_READ | KEY_WOW64_32KEY, KEY_READ | KEY_WOW64_64KEY] {
                if let Ok(uninst) = hklm.open_subkey_with_flags(
                    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
                    flags,
                ) {
                    for sub_name in uninst.enum_keys().flatten() {
                        if let Some(id) = sub_name.strip_prefix("Uplay Install ")
                            && let Ok(sk) = uninst.open_subkey_with_flags(&sub_name, flags)
                            && let Ok(dn) = sk.get_value::<String, _>("DisplayName")
                            && !dn.trim().is_empty()
                        {
                            uninstall_names
                                .entry(id.trim().to_string())
                                .or_insert_with(|| dn.trim().to_string());
                        }
                    }
                }
            }

            for flags in [KEY_READ | KEY_WOW64_32KEY, KEY_READ | KEY_WOW64_64KEY] {
                if let Ok(installs_key) =
                    hklm.open_subkey_with_flags("SOFTWARE\\Ubisoft\\Launcher\\Installs", flags)
                {
                    for sub_name in installs_key.enum_keys().flatten() {
                        if let Ok(sk) = installs_key.open_subkey_with_flags(&sub_name, flags)
                            && let Ok(raw_dir) = sk.get_value::<String, _>("InstallDir")
                        {
                            let trimmed = raw_dir.trim().trim_matches('"');
                            if trimmed.is_empty() {
                                continue;
                            }
                            let dir = PathBuf::from(trimmed.replace('/', "\\"));
                            hints.push(UbisoftInstallHint {
                                uplay_id: sub_name.trim().to_string(),
                                display_name: uninstall_names.get(sub_name.trim()).cloned(),
                                install_dir: dir,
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
impl GameProvider for UbisoftProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "ubisoft".into(),
            display_name: "Ubisoft Connect".into(),
            category: ProviderCategory::Publisher,
            adapter_version: "0.1.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("Registro Ubisoft\\Launcher, protocolo uplay:// e UbisoftConnect.exe".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Partial,
                    notes: Some("Leitura somente leitura de Ubisoft\\Launcher\\Installs com validação no disco (evita duplicatas de jogos Steam)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::Unsupported,
                    notes: Some("Ubisoft Connect não disponibiliza API pública oficial para biblioteca não instalada".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some("Inicialização autorizada via uplay://launch/<id>/0 para instalações diretas".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::CrossDependencies,
                    status: CapabilityStatus::Supported,
                    notes: Some("Detecção de dependência Ubisoft Connect em jogos Steam/Epic (ex.: The Division 2)".into()),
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
                provider: "ubisoft".into(),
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
                provider: "ubisoft".into(),
            });
        }

        let mut results = Vec::new();
        let mut seen_ids = HashSet::new();
        let mut seen_paths = HashSet::new();

        for hint in self.collect_install_hints() {
            if ctx.cancel.is_cancelled() {
                return Err(ProviderError::Cancelled {
                    provider: "ubisoft".into(),
                });
            }
            if hint.uplay_id.is_empty()
                || !hint
                    .uplay_id
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            {
                continue;
            }
            if !hint.install_dir.is_dir() || is_storefront_managed_path(&hint.install_dir) {
                continue;
            }
            let install_path = hint.install_dir.to_string_lossy().to_string();
            let norm_path = normalize_windows_path(&install_path);
            if !seen_ids.insert(hint.uplay_id.clone()) || !seen_paths.insert(norm_path) {
                continue;
            }

            let title = hint
                .display_name
                .filter(|s| !s.trim().is_empty())
                .or_else(|| {
                    hint.install_dir
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(str::to_string)
                })
                .unwrap_or_else(|| format!("Ubisoft Game {}", hint.uplay_id));

            let uri = format!("uplay://launch/{}/0", hint.uplay_id);
            if validate_launcher_uri(&uri).is_err() {
                continue;
            }

            results.push(DiscoveredInstallation {
                provider_id: "ubisoft".into(),
                external_id: hint.uplay_id.clone(),
                title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("ubisoft".into()),
                entitlement_type: EntitlementType::Unknown,
                volume_root: extract_volume_root(&install_path),
                install_path,
                size_bytes: None,
                install_state: InstallState::Installed,
                discovery_source: format!("ubisoft_registry:Installs\\{}", hint.uplay_id),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description: None,
                developer: None,
                publisher: Some("Ubisoft".into()),
                release_date: None,
                genres: vec![],
                playtime_seconds: None,
                cross_platform_aliases: vec![],
                last_played_at: None,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value: uri,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: serde_json::json!({
                    "uplay_id": hint.uplay_id,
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

#[cfg(test)]
mod tests {
    use tempfile::TempDir;
    use tokio_util::sync::CancellationToken;

    use super::*;

    #[tokio::test]
    async fn discovers_direct_ubisoft_installs_and_skips_steam_managed_duplicates()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let ubi_exe = tmp.path().join("UbisoftConnect.exe");
        std::fs::write(&ubi_exe, b"MZ")?;

        let direct_dir = tmp.path().join("Ubisoft Games").join("Anno 1800");
        std::fs::create_dir_all(&direct_dir)?;

        let steam_dir = tmp
            .path()
            .join("SteamLibrary")
            .join("steamapps")
            .join("common")
            .join("Tom Clancy's The Division 2");
        std::fs::create_dir_all(&steam_dir)?;

        let provider = UbisoftProvider::with_override_for_tests(UbisoftEnvironmentOverride {
            exe_path: Some(ubi_exe),
            version: Some("172.0.13225".into()),
            installs: vec![
                UbisoftInstallHint {
                    uplay_id: "4553".into(),
                    display_name: Some("Anno 1800".into()),
                    install_dir: direct_dir,
                },
                UbisoftInstallHint {
                    uplay_id: "4932".into(),
                    display_name: Some("Tom Clancy's The Division 2".into()),
                    install_dir: steam_dir,
                },
                UbisoftInstallHint {
                    uplay_id: "9999".into(),
                    display_name: Some("Missing Game".into()),
                    install_dir: tmp.path().join("NonExistent"),
                },
            ],
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let det = provider.detect_client(&ctx).await?;
        assert!(det.detected);
        assert_eq!(det.version.as_deref(), Some("172.0.13225"));

        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("expected supported Ubisoft outcome".into());
        };
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].external_id, "4553");
        assert_eq!(items[0].title, "Anno 1800");
        assert_eq!(items[0].launch_target.target_value, "uplay://launch/4553/0");
        Ok(())
    }
}
