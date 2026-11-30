pub mod vdf;

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use nexus_domain::{
    AuthStatus, CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, normalize_windows_path, validate_launcher_uri,
    validate_safe_relative_segment,
};
use tracing::{debug, warn};

use crate::steam::vdf::{VdfValue, parse_vdf};
use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Known Steam runtime/redistributable AppIDs that should not clutter the user's game library.
const IGNORED_STEAM_TOOL_APPIDS: &[&str] = &[
    "228980", // Steamworks Common Redistributables
];

#[derive(Debug, Default)]
pub struct SteamProvider {
    /// Optional explicit Steam root override used exclusively in tests.
    override_steam_root: Option<PathBuf>,
}

impl SteamProvider {
    pub fn new() -> Self {
        Self {
            override_steam_root: None,
        }
    }

    /// Creates a SteamProvider bound to a synthetic fixture directory (for unit/integration tests).
    pub fn with_root_for_tests(steam_root: PathBuf) -> Self {
        Self {
            override_steam_root: Some(steam_root),
        }
    }

    fn resolve_steam_root(&self) -> Option<(PathBuf, Option<PathBuf>, String)> {
        if let Some(ref custom) = self.override_steam_root {
            let exe = custom.join("steam.exe");
            return Some((
                custom.clone(),
                exe.exists().then_some(exe),
                "test_override".to_string(),
            ));
        }

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};

            // 1. HKCU\Software\Valve\Steam (canonical per-user Steam path)
            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            if let Ok(key) = hkcu.open_subkey_with_flags("Software\\Valve\\Steam", KEY_READ) {
                let steam_path: Option<String> = key.get_value("SteamPath").ok();
                let steam_exe: Option<String> = key.get_value("SteamExe").ok();
                if let Some(raw_path) = steam_path.filter(|s| !s.trim().is_empty()) {
                    let root = PathBuf::from(raw_path.replace('/', "\\"));
                    if root.exists() {
                        let exe = steam_exe
                            .map(|e| PathBuf::from(e.replace('/', "\\")))
                            .filter(|p| p.exists())
                            .or_else(|| {
                                let candidate = root.join("steam.exe");
                                candidate.exists().then_some(candidate)
                            });
                        return Some((root, exe, "registry:HKCU\\Software\\Valve\\Steam".into()));
                    }
                }
            }

            // 2. HKLM 64-bit & WOW6432Node
            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            for subkey in [
                "SOFTWARE\\WOW6432Node\\Valve\\Steam",
                "SOFTWARE\\Valve\\Steam",
            ] {
                if let Ok(key) = hklm.open_subkey_with_flags(subkey, KEY_READ)
                    && let Ok(raw_path) = key.get_value::<String, _>("InstallPath")
                {
                    let root = PathBuf::from(raw_path.trim());
                    if root.exists() {
                        let exe = root.join("steam.exe");
                        return Some((
                            root,
                            exe.exists().then_some(exe),
                            format!("registry:HKLM\\{subkey}"),
                        ));
                    }
                }
            }

            // 3. Fallback standard Program Files (x86) via environment variable (no hardcoded drive)
            if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
                let candidate = PathBuf::from(pf86).join("Steam");
                let exe = candidate.join("steam.exe");
                if exe.exists() {
                    return Some((candidate, Some(exe), "env:ProgramFiles(x86)\\Steam".into()));
                }
            }
        }

        None
    }

    fn discover_library_roots(&self, steam_root: &Path) -> Vec<PathBuf> {
        let mut seen = HashSet::new();
        let mut roots = Vec::new();

        let mut push_unique = |p: PathBuf| {
            let norm = normalize_windows_path(&p.to_string_lossy());
            if seen.insert(norm) {
                roots.push(p);
            }
        };

        push_unique(steam_root.to_path_buf());

        let vdf_path = steam_root.join("steamapps").join("libraryfolders.vdf");
        if let Ok(contents) = std::fs::read_to_string(&vdf_path) {
            match parse_vdf(&contents, &vdf_path.to_string_lossy()) {
                Ok(parsed) => {
                    if let Some(folders) = parsed
                        .get_ci("libraryfolders")
                        .or_else(|| parsed.get_ci("LibraryFolders"))
                        .and_then(VdfValue::as_object)
                    {
                        for value in folders.values() {
                            if let Some(path_str) = value.get_str_ci("path") {
                                let candidate = PathBuf::from(path_str.replace('/', "\\"));
                                if candidate.exists() {
                                    push_unique(candidate);
                                }
                            } else if let Some(path_str) = value.as_str() {
                                // Legacy Steam libraryfolders.vdf format: "1" "D:\\SteamLibrary"
                                let candidate = PathBuf::from(path_str.replace('/', "\\"));
                                if candidate.exists() {
                                    push_unique(candidate);
                                }
                            }
                        }
                    }
                }
                Err(err) => {
                    warn!(error = %err, path = %vdf_path.display(), "Falha ao analisar libraryfolders.vdf");
                }
            }
        }

        roots
    }

    fn resolve_local_steam_art(steam_root: &Path, appid: &str) -> (Option<String>, Option<String>) {
        let cache = steam_root.join("appcache").join("librarycache");
        if !cache.exists() {
            return (None, None);
        }

        let cover_candidates = [
            cache.join(format!("{appid}_library_600x900.jpg")),
            cache.join(format!("{appid}_library_600x900_2x.jpg")),
            cache.join(appid).join("library_600x900.jpg"),
            cache.join(appid).join("library_capsule.jpg"),
        ];
        let banner_candidates = [
            cache.join(format!("{appid}_library_hero.jpg")),
            cache.join(format!("{appid}_header.jpg")),
            cache.join(appid).join("library_hero.jpg"),
            cache.join(appid).join("header.jpg"),
        ];

        let cover = cover_candidates
            .into_iter()
            .find(|p| p.is_file())
            .map(|p| p.to_string_lossy().to_string());
        let banner = banner_candidates
            .into_iter()
            .find(|p| p.is_file())
            .map(|p| p.to_string_lossy().to_string());

        (cover, banner)
    }

    fn parse_acf_file(
        &self,
        steam_root: &Path,
        steamapps_dir: &Path,
        acf_path: &Path,
    ) -> Result<Option<DiscoveredInstallation>, ProviderError> {
        let content = std::fs::read_to_string(acf_path).map_err(|source| ProviderError::Io {
            provider: "steam".into(),
            source,
        })?;
        let parsed = parse_vdf(&content, &acf_path.to_string_lossy())?;
        let Some(app_state) = parsed.get_ci("AppState") else {
            return Ok(None);
        };

        let Some(appid) = app_state.get_str_ci("appid").map(str::trim) else {
            return Ok(None);
        };
        if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) {
            return Ok(None);
        }
        if IGNORED_STEAM_TOOL_APPIDS.contains(&appid) {
            debug!(appid, "Ignorando redistributable/ferramenta Steam");
            return Ok(None);
        }

        let Some(name) = app_state
            .get_str_ci("name")
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Ok(None);
        };
        let Some(installdir_raw) = app_state.get_str_ci("installdir") else {
            return Ok(None);
        };

        let safe_segment = validate_safe_relative_segment(installdir_raw)?;
        let install_dir = steamapps_dir.join("common").join(safe_segment);
        let install_path = install_dir.to_string_lossy().to_string();
        let volume_root = extract_volume_root(&install_path);

        let size_bytes = app_state
            .get_str_ci("SizeOnDisk")
            .and_then(|s| s.parse::<i64>().ok())
            .filter(|&v| v > 0);

        let state_flags = app_state
            .get_str_ci("StateFlags")
            .and_then(|s| s.parse::<u32>().ok())
            .unwrap_or(0);

        let install_state = if (state_flags & 4) != 0 && install_dir.exists() {
            InstallState::Installed
        } else if !install_dir.exists() {
            InstallState::MissingVolume
        } else {
            InstallState::Incomplete
        };

        let last_played_at = app_state
            .get_str_ci("LastPlayed")
            .and_then(|s| s.parse::<i64>().ok())
            .filter(|&ts| ts > 0)
            .and_then(|ts| DateTime::<Utc>::from_timestamp(ts, 0));

        let uri = validate_launcher_uri(&format!("steam://rungameid/{appid}"))?;
        let (cover_local_path, banner_local_path) =
            Self::resolve_local_steam_art(steam_root, appid);

        let metadata = serde_json::json!({
            "steam_appid": appid,
            "state_flags": state_flags,
            "last_updated": app_state.get_str_ci("LastUpdated"),
            "library_root": steamapps_dir.parent().map(|p| p.to_string_lossy().to_string()),
        });

        Ok(Some(DiscoveredInstallation {
            provider_id: "steam".into(),
            external_id: appid.to_string(),
            title: name.to_string(),
            game_kind: GameKind::LauncherDependent,
            commercial_origin: Some("steam".into()),
            entitlement_type: EntitlementType::Unknown,
            install_path,
            volume_root,
            size_bytes,
            install_state,
            discovery_source: format!("steam_acf:{}", acf_path.display()),
            cover_local_path,
            banner_local_path,
            last_played_at,
            launch_target: DiscoveredLaunchTarget {
                target_kind: LaunchTargetKind::ProtocolUri,
                target_value: uri,
                working_dir: None,
                allowed_args: vec![],
                monitor_process_name: None,
            },
            source_metadata_json: metadata.to_string(),
        }))
    }
}

#[async_trait]
impl GameProvider for SteamProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "steam".into(),
            display_name: "Steam".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.1.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("Registro HKCU/HKLM e protocolo steam://".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some("Leitura local de libraryfolders.vdf e appmanifest_*.acf".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some("Inicialização autorizada via steam://rungameid/<appid>".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::RequiresAuth,
                    notes: Some("Planejado para Fase 3 via Steam Web API (perfil público)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Achievements,
                    status: CapabilityStatus::RequiresAuth,
                    notes: Some("Planejado para Fase 4 via ISteamUserStats".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Metadata,
                    status: CapabilityStatus::Partial,
                    notes: Some(
                        "Capas locais já cacheadas pela Steam (appcache/librarycache)".into(),
                    ),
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
                provider: "steam".into(),
            });
        }

        if let Some((root, exe, source)) = self.resolve_steam_root() {
            Ok(ClientDetection {
                detected: true,
                exe_path: exe
                    .or_else(|| Some(root.join("steam.exe")))
                    .map(|p| p.to_string_lossy().to_string()),
                version: None,
                detection_source: Some(source),
                notes: Some(format!("Raiz Steam localizada em {}", root.display())),
            })
        } else {
            Ok(ClientDetection {
                detected: false,
                exe_path: None,
                version: None,
                detection_source: None,
                notes: Some("Cliente Steam não encontrado no registro ou caminhos padrão".into()),
            })
        }
    }

    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "steam".into(),
            });
        }

        let Some((steam_root, _, _)) = self.resolve_steam_root() else {
            return Ok(OperationOutcome::Supported(Vec::new()));
        };

        let libraries = self.discover_library_roots(&steam_root);
        let mut discovered = Vec::new();
        let mut seen_appids = HashSet::new();

        for lib_root in libraries {
            if ctx.cancel.is_cancelled() {
                return Err(ProviderError::Cancelled {
                    provider: "steam".into(),
                });
            }

            let steamapps = lib_root.join("steamapps");
            if !steamapps.is_dir() {
                continue;
            }

            let entries = match std::fs::read_dir(&steamapps) {
                Ok(iter) => iter,
                Err(err) => {
                    warn!(error = %err, dir = %steamapps.display(), "Não foi possível ler pasta steamapps");
                    continue;
                }
            };

            for entry in entries.flatten() {
                if ctx.cancel.is_cancelled() {
                    return Err(ProviderError::Cancelled {
                        provider: "steam".into(),
                    });
                }

                let path = entry.path();
                let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if !file_name.starts_with("appmanifest_") || !file_name.ends_with(".acf") {
                    continue;
                }

                match self.parse_acf_file(&steam_root, &steamapps, &path) {
                    Ok(Some(item)) => {
                        if seen_appids.insert(item.external_id.clone()) {
                            discovered.push(item);
                        }
                    }
                    Ok(None) => {}
                    Err(err) => {
                        warn!(error = %err, file = %path.display(), "Falha ao processar appmanifest Steam");
                    }
                }
            }
        }

        Ok(OperationOutcome::Supported(discovered))
    }

    fn get_auth_status(&self) -> AuthStatus {
        AuthStatus::NotRequired
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;
    use tokio_util::sync::CancellationToken;

    use super::*;

    #[tokio::test]
    async fn discovers_multi_library_steam_fixture_and_ignores_redistributables()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let root_a = dir.path().join("SteamMain");
        let root_b = dir.path().join("SteamLib2");

        std::fs::create_dir_all(root_a.join("steamapps").join("common").join("Terraria"))?;
        std::fs::create_dir_all(
            root_a
                .join("steamapps")
                .join("common")
                .join("Steamworks Shared"),
        )?;
        std::fs::create_dir_all(root_b.join("steamapps").join("common").join("Palworld"))?;
        std::fs::write(root_a.join("steam.exe"), b"")?;

        let root_a_esc = root_a.to_string_lossy().replace('\\', "\\\\");
        let root_b_esc = root_b.to_string_lossy().replace('\\', "\\\\");

        let vdf = format!(
            r#"
"libraryfolders"
{{
    "0" {{ "path" "{root_a_esc}" }}
    "1" {{ "path" "{root_b_esc}" }}
}}
"#
        );
        std::fs::write(root_a.join("steamapps").join("libraryfolders.vdf"), vdf)?;

        std::fs::write(
            root_a.join("steamapps").join("appmanifest_105600.acf"),
            r#"
"AppState"
{
    "appid" "105600"
    "name" "Terraria"
    "StateFlags" "4"
    "installdir" "Terraria"
    "SizeOnDisk" "812345678"
}
"#,
        )?;

        // Redistributable tool should be skipped
        std::fs::write(
            root_a.join("steamapps").join("appmanifest_228980.acf"),
            r#"
"AppState"
{
    "appid" "228980"
    "name" "Steamworks Common Redistributables"
    "StateFlags" "4"
    "installdir" "Steamworks Shared"
}
"#,
        )?;

        std::fs::write(
            root_b.join("steamapps").join("appmanifest_1623730.acf"),
            r#"
"AppState"
{
    "appid" "1623730"
    "name" "Palworld"
    "StateFlags" "4"
    "installdir" "Palworld"
    "SizeOnDisk" "39800000000"
}
"#,
        )?;

        let provider = SteamProvider::with_root_for_tests(root_a);
        let ctx = DiscoveryContext::new(CancellationToken::new());
        let detection = provider.detect_client(&ctx).await?;
        assert!(detection.detected);

        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("Steam discovery returned Unsupported".into());
        };

        assert_eq!(items.len(), 2);
        assert!(
            items
                .iter()
                .any(|g| g.external_id == "105600" && g.title == "Terraria")
        );
        assert!(
            items
                .iter()
                .any(|g| g.external_id == "1623730" && g.title == "Palworld")
        );
        Ok(())
    }
}
