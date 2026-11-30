use std::collections::HashSet;
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use nexus_domain::{
    AuthStatus, CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, validate_launcher_uri,
};
use serde::Deserialize;
use tracing::{debug, warn};

use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Environment/registry probe results used to make 64-bit vs 32-bit Epic detection
/// deterministically testable (including regression against the 64-bit false negative & EOS noise).
#[derive(Debug, Clone, Default)]
pub struct EpicEnvironmentSnapshot {
    pub hklm_64_app_data_path: Option<PathBuf>,
    pub hklm_32_app_data_path: Option<PathBuf>,
    /// Explicitly captured ONLY to assert EOS alone must NEVER be treated as Epic Games Launcher.
    pub hklm_32_eos_present: bool,
    pub protocol_registered: bool,
    pub launcher_exe_path: Option<PathBuf>,
    pub launcher_installed_dat_path: Option<PathBuf>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct EpicItemManifest {
    display_name: Option<String>,
    app_name: Option<String>,
    catalog_namespace: Option<String>,
    catalog_item_id: Option<String>,
    install_location: Option<String>,
    launch_executable: Option<String>,
    install_size: Option<i64>,
    #[serde(rename = "bIsIncompleteInstall", default)]
    is_incomplete_install: bool,
    main_game_app_name: Option<String>,
    #[serde(default)]
    app_categories: Vec<String>,
    app_version_string: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct LauncherInstalledFile {
    #[serde(default)]
    installation_list: Vec<LauncherInstalledEntry>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct LauncherInstalledEntry {
    install_location: Option<String>,
    namespace_id: Option<String>,
    item_id: Option<String>,
    app_name: Option<String>,
    app_version: Option<String>,
}

#[derive(Debug, Default)]
pub struct EpicProvider {
    override_snapshot: Option<EpicEnvironmentSnapshot>,
}

impl EpicProvider {
    pub fn new() -> Self {
        Self {
            override_snapshot: None,
        }
    }

    /// Creates an EpicProvider bound to a synthetic environment snapshot (for regression & unit tests).
    pub fn with_snapshot_for_tests(snapshot: EpicEnvironmentSnapshot) -> Self {
        Self {
            override_snapshot: Some(snapshot),
        }
    }

    fn probe_environment(&self) -> EpicEnvironmentSnapshot {
        if let Some(ref snap) = self.override_snapshot {
            return snap.clone();
        }

        let mut snap = EpicEnvironmentSnapshot::default();

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{
                HKEY_CLASSES_ROOT, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
            };

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);

            // 1. 64-bit native registry view (CRITICAL: real Epic Games Launcher writes here on x64!)
            if let Ok(key64) = hklm.open_subkey_with_flags(
                "SOFTWARE\\Epic Games\\EpicGamesLauncher",
                KEY_READ | KEY_WOW64_64KEY,
            ) && let Ok(val) = key64.get_value::<String, _>("AppDataPath")
            {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    snap.hklm_64_app_data_path = Some(PathBuf::from(trimmed));
                }
            }

            // 2. 32-bit WOW6432Node view (legacy installations)
            if let Ok(key32) = hklm.open_subkey_with_flags(
                "SOFTWARE\\Epic Games\\EpicGamesLauncher",
                KEY_READ | KEY_WOW64_32KEY,
            ) && let Ok(val) = key32.get_value::<String, _>("AppDataPath")
            {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    snap.hklm_32_app_data_path = Some(PathBuf::from(trimmed));
                }
            }

            // 3. Check EOS explicitly ONLY to distinguish it (EOS != Epic Games Launcher)
            snap.hklm_32_eos_present = hklm
                .open_subkey_with_flags("SOFTWARE\\Epic Games\\EOS", KEY_READ | KEY_WOW64_32KEY)
                .is_ok();

            // 4. Protocol registration `com.epicgames.launcher://`
            let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
            snap.protocol_registered = hkcr
                .open_subkey_with_flags("com.epicgames.launcher", KEY_READ)
                .is_ok();

            // 5. Standard dynamic Program Files executable locations (64-bit & 32-bit)
            let mut candidates = Vec::new();
            for env_var in ["ProgramFiles", "ProgramFiles(x86)"] {
                if let Ok(pf) = std::env::var(env_var) {
                    let base = PathBuf::from(pf).join("Epic Games\\Launcher\\Portal\\Binaries");
                    candidates.push(base.join("Win64\\EpicGamesLauncher.exe"));
                    candidates.push(base.join("Win32\\EpicGamesLauncher.exe"));
                }
            }
            for cand in candidates {
                if cand.is_file() {
                    snap.launcher_exe_path = Some(cand);
                    break;
                }
            }

            // 6. Standard ProgramData paths (dynamic via %PROGRAMDATA%)
            if let Ok(pd) = std::env::var("ProgramData") {
                let pd_path = PathBuf::from(pd);
                let installed_dat =
                    pd_path.join("Epic\\UnrealEngineLauncher\\LauncherInstalled.dat");
                if installed_dat.is_file() {
                    snap.launcher_installed_dat_path = Some(installed_dat);
                }
            }
        }

        snap
    }

    /// Evaluates an environment snapshot without treating EOS-only presence as an installed launcher.
    pub fn evaluate_detection(snap: &EpicEnvironmentSnapshot) -> ClientDetection {
        let mut sources = Vec::new();

        if snap.hklm_64_app_data_path.is_some() {
            sources.push("registry64:HKLM\\SOFTWARE\\Epic Games\\EpicGamesLauncher");
        }
        if snap.hklm_32_app_data_path.is_some() {
            sources.push("registry32:HKLM\\SOFTWARE\\WOW6432Node\\Epic Games\\EpicGamesLauncher");
        }
        if snap.launcher_exe_path.is_some() {
            sources.push("exe:EpicGamesLauncher.exe");
        }
        if snap.protocol_registered {
            sources.push("protocol:com.epicgames.launcher://");
        }

        let detected = !sources.is_empty();
        let notes = if detected {
            Some("Cliente Epic Games Launcher detectado (visões 64-bit/32-bit verificadas; EOS ignorado)".into())
        } else if snap.hklm_32_eos_present {
            Some("Apenas Epic Online Services (EOS) encontrado — Epic Games Launcher não está instalado".into())
        } else {
            Some("Epic Games Launcher não encontrado no registro ou caminhos padrão".into())
        };

        ClientDetection {
            detected,
            exe_path: snap
                .launcher_exe_path
                .as_ref()
                .map(|p| p.to_string_lossy().to_string()),
            version: None,
            detection_source: if detected {
                Some(sources.join(" + "))
            } else {
                None
            },
            notes,
        }
    }

    fn resolve_manifests_dir(snap: &EpicEnvironmentSnapshot) -> Option<PathBuf> {
        for data_root in [&snap.hklm_64_app_data_path, &snap.hklm_32_app_data_path]
            .into_iter()
            .flatten()
        {
            let manifests = data_root.join("Manifests");
            if manifests.is_dir() {
                return Some(manifests);
            }
        }

        if let Ok(pd) = std::env::var("ProgramData") {
            let fallback = PathBuf::from(pd).join("Epic\\EpicGamesLauncher\\Data\\Manifests");
            if fallback.is_dir() {
                return Some(fallback);
            }
        }

        None
    }

    /// Parses a single Epic `.item` JSON manifest into a canonical `DiscoveredInstallation`.
    pub fn parse_item_manifest(
        content: &str,
        source_path: &Path,
    ) -> Result<Option<DiscoveredInstallation>, ProviderError> {
        let manifest: EpicItemManifest =
            serde_json::from_str(content).map_err(|e| ProviderError::Parse {
                path: source_path.to_string_lossy().to_string(),
                reason: e.to_string(),
            })?;

        let Some(app_name) = manifest
            .app_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Ok(None);
        };

        // Skip DLC / add-on manifests whose MainGameAppName differs from AppName
        if let Some(main_app) = manifest
            .main_game_app_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            && main_app != app_name
        {
            debug!(app_name, main_app, "Ignorando DLC/complemento Epic");
            return Ok(None);
        }

        // Skip Unreal Engine / editor toolkits that are not games
        let is_engine = manifest
            .app_categories
            .iter()
            .any(|c| c.eq_ignore_ascii_case("engines") || c.eq_ignore_ascii_case("plugins"));
        let is_game = manifest
            .app_categories
            .iter()
            .any(|c| c.eq_ignore_ascii_case("games"));
        if is_engine && !is_game {
            debug!(app_name, "Ignorando ferramenta/engine Epic não-jogo");
            return Ok(None);
        }

        let Some(title) = manifest
            .display_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Ok(None);
        };

        let Some(install_location) = manifest
            .install_location
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Ok(None);
        };

        let install_dir = PathBuf::from(install_location);
        let install_state = if manifest.is_incomplete_install {
            InstallState::Incomplete
        } else if install_dir.exists() {
            InstallState::Installed
        } else {
            InstallState::MissingVolume
        };

        let namespace = manifest
            .catalog_namespace
            .as_deref()
            .unwrap_or_default()
            .trim();
        let catalog_item = manifest
            .catalog_item_id
            .as_deref()
            .unwrap_or_default()
            .trim();

        let launch_uri_raw = if !namespace.is_empty() && !catalog_item.is_empty() {
            format!(
                "com.epicgames.launcher://apps/{namespace}%3A{catalog_item}%3A{app_name}?action=launch&silent=true"
            )
        } else {
            format!("com.epicgames.launcher://apps/{app_name}?action=launch&silent=true")
        };
        let uri = validate_launcher_uri(&launch_uri_raw)?;

        let monitor_process_name = manifest
            .launch_executable
            .as_deref()
            .and_then(|rel| Path::new(rel).file_name())
            .and_then(|n| n.to_str())
            .map(str::to_string);

        let metadata = serde_json::json!({
            "epic_app_name": app_name,
            "catalog_namespace": namespace,
            "catalog_item_id": catalog_item,
            "app_version": manifest.app_version_string,
            "launch_executable": manifest.launch_executable,
        });

        Ok(Some(DiscoveredInstallation {
            provider_id: "epic".into(),
            external_id: app_name.to_string(),
            title: title.to_string(),
            game_kind: GameKind::LauncherDependent,
            commercial_origin: Some("epic".into()),
            entitlement_type: EntitlementType::Unknown,
            install_path: install_location.to_string(),
            volume_root: extract_volume_root(install_location),
            size_bytes: manifest.install_size.filter(|&s| s > 0),
            install_state,
            discovery_source: format!("epic_manifest:{}", source_path.display()),
            cover_local_path: None,
            banner_local_path: None,
            icon_local_path: None,
            description: None,
            developer: None,
            publisher: None,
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
                monitor_process_name,
            },
            source_metadata_json: metadata.to_string(),
        }))
    }

    fn parse_launcher_installed_dat(
        dat_path: &Path,
        already_seen: &mut HashSet<String>,
    ) -> Vec<DiscoveredInstallation> {
        let Ok(content) = std::fs::read_to_string(dat_path) else {
            return Vec::new();
        };
        let Ok(parsed) = serde_json::from_str::<LauncherInstalledFile>(&content) else {
            warn!(path = %dat_path.display(), "Falha ao analisar LauncherInstalled.dat");
            return Vec::new();
        };

        let mut extras = Vec::new();
        for entry in parsed.installation_list {
            let Some(app_name) = entry
                .app_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            if !already_seen.insert(app_name.to_string()) {
                continue;
            }
            let Some(location) = entry
                .install_location
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let title = Path::new(location)
                .file_name()
                .and_then(|n| n.to_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(app_name)
                .to_string();

            let ns = entry.namespace_id.as_deref().unwrap_or_default().trim();
            let item = entry.item_id.as_deref().unwrap_or_default().trim();
            let raw_uri = if !ns.is_empty() && !item.is_empty() {
                format!(
                    "com.epicgames.launcher://apps/{ns}%3A{item}%3A{app_name}?action=launch&silent=true"
                )
            } else {
                format!("com.epicgames.launcher://apps/{app_name}?action=launch&silent=true")
            };
            let Ok(uri) = validate_launcher_uri(&raw_uri) else {
                continue;
            };

            let install_state = if Path::new(location).exists() {
                InstallState::Installed
            } else {
                InstallState::MissingVolume
            };

            extras.push(DiscoveredInstallation {
                provider_id: "epic".into(),
                external_id: app_name.to_string(),
                title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("epic".into()),
                entitlement_type: EntitlementType::Unknown,
                install_path: location.to_string(),
                volume_root: extract_volume_root(location),
                size_bytes: None,
                install_state,
                discovery_source: format!("epic_installed_dat:{}", dat_path.display()),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description: None,
                developer: None,
                publisher: None,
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
                    "epic_app_name": app_name,
                    "app_version": entry.app_version,
                })
                .to_string(),
            });
        }
        extras
    }
}

#[async_trait]
impl GameProvider for EpicProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "epic".into(),
            display_name: "Epic Games Launcher".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.2.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some(
                        "Registro HKLM 64-bit e WOW6432Node, executável Win64 e protocolo com.epicgames.launcher:// (EOS ignorado)".into(),
                    ),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some(
                        "Leitura local de manifestos .item em ProgramData e fallback LauncherInstalled.dat".into(),
                    ),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some(
                        "Inicialização autorizada via com.epicgames.launcher://apps/...?action=launch".into(),
                    ),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::Unsupported,
                    notes: Some(
                        "Biblioteca não instalada da Epic requer API privada não oficial (não suportada sem contrato estável)".into(),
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
                provider: "epic".into(),
            });
        }
        let snap = self.probe_environment();
        Ok(Self::evaluate_detection(&snap))
    }

    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "epic".into(),
            });
        }

        let snap = self.probe_environment();
        let mut discovered = Vec::new();
        let mut seen_apps = HashSet::new();

        if let Some(manifests_dir) = Self::resolve_manifests_dir(&snap)
            && let Ok(entries) = std::fs::read_dir(&manifests_dir)
        {
            for entry in entries.flatten() {
                if ctx.cancel.is_cancelled() {
                    return Err(ProviderError::Cancelled {
                        provider: "epic".into(),
                    });
                }
                let path = entry.path();
                if path
                    .extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("item"))
                {
                    match std::fs::read_to_string(&path) {
                        Ok(content) => match Self::parse_item_manifest(&content, &path) {
                            Ok(Some(item)) => {
                                if seen_apps.insert(item.external_id.clone()) {
                                    discovered.push(item);
                                }
                            }
                            Ok(None) => {}
                            Err(err) => {
                                warn!(error = %err, file = %path.display(), "Falha ao processar manifesto .item da Epic");
                            }
                        },
                        Err(err) => {
                            warn!(error = %err, file = %path.display(), "Não foi possível ler manifesto .item da Epic");
                        }
                    }
                }
            }
        }

        if let Some(ref dat_path) = snap.launcher_installed_dat_path {
            discovered.extend(Self::parse_launcher_installed_dat(dat_path, &mut seen_apps));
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

    /// Mandatory Phase 2A regression test:
    /// Epic Games Launcher on Windows x64 writes to 64-bit HKLM (`SOFTWARE\Epic Games\EpicGamesLauncher`),
    /// while WOW6432Node only contains `EOS`. Detection MUST succeed via 64-bit view and NEVER mistake
    /// EOS-only machines for an installed Epic Games Launcher.
    #[tokio::test]
    async fn regression_64bit_epic_detection_and_eos_exclusion()
    -> Result<(), Box<dyn std::error::Error>> {
        let ctx = DiscoveryContext::new(CancellationToken::new());

        // Case 1: Only 64-bit HKLM key exists + WOW6432Node only has EOS (exact real machine scenario!)
        let x64_only = EpicProvider::with_snapshot_for_tests(EpicEnvironmentSnapshot {
            hklm_64_app_data_path: Some(PathBuf::from(
                "C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data",
            )),
            hklm_32_app_data_path: None,
            hklm_32_eos_present: true,
            protocol_registered: true,
            launcher_exe_path: Some(PathBuf::from(
                "C:\\Program Files\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe",
            )),
            launcher_installed_dat_path: None,
        });
        let det = x64_only.detect_client(&ctx).await?;
        assert!(
            det.detected,
            "Epic x64 must be detected via 64-bit registry view"
        );
        assert!(
            det.detection_source
                .as_deref()
                .is_some_and(|s| s.contains("registry64"))
        );

        // Case 2: Only Epic Online Services (EOS) present — MUST NOT false-positive as Epic Launcher
        let eos_only = EpicProvider::with_snapshot_for_tests(EpicEnvironmentSnapshot {
            hklm_64_app_data_path: None,
            hklm_32_app_data_path: None,
            hklm_32_eos_present: true,
            protocol_registered: false,
            launcher_exe_path: None,
            launcher_installed_dat_path: None,
        });
        let eos_det = eos_only.detect_client(&ctx).await?;
        assert!(
            !eos_det.detected,
            "Epic Online Services (EOS) alone must NOT be reported as Epic Games Launcher"
        );
        Ok(())
    }

    #[tokio::test]
    async fn parses_anonymized_bloons_td_6_item_manifest_fixture()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let data_dir = dir.path().join("EpicData");
        let manifests_dir = data_dir.join("Manifests");
        let fake_game_dir = dir.path().join("BloonsTD6");
        std::fs::create_dir_all(&manifests_dir)?;
        std::fs::create_dir_all(&fake_game_dir)?;

        let raw_fixture = include_str!("../../tests/fixtures/epic/bloons_td_6.item");
        let patched = raw_fixture.replace(
            "H:\\\\Games\\\\BloonsTD6",
            &fake_game_dir.to_string_lossy().replace('\\', "\\\\"),
        );
        std::fs::write(
            manifests_dir.join("076207fa2b5c4803a636af606c3c28b7.item"),
            patched,
        )?;

        // Also write a DLC item that must be filtered out
        std::fs::write(
            manifests_dir.join("dlc_pack.item"),
            r#"{
                "DisplayName": "Bloons TD 6 DLC Pack",
                "AppName": "dlc123",
                "MainGameAppName": "076207fa2b5c4803a636af606c3c28b7",
                "InstallLocation": "H:\\Games\\BloonsTD6",
                "AppCategories": ["games"]
            }"#,
        )?;

        let provider = EpicProvider::with_snapshot_for_tests(EpicEnvironmentSnapshot {
            hklm_64_app_data_path: Some(data_dir),
            ..Default::default()
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("Epic discovery returned Unsupported".into());
        };

        assert_eq!(items.len(), 1);
        let btd6 = &items[0];
        assert_eq!(btd6.title, "Bloons TD 6");
        assert_eq!(btd6.provider_id, "epic");
        assert_eq!(btd6.install_state, InstallState::Installed);
        assert_eq!(btd6.size_bytes, Some(4_912_345_678));
        assert!(
            btd6.launch_target
                .target_value
                .starts_with("com.epicgames.launcher://apps/6a8dfa6e441e4f2f9048a98776c6077d%3A2385966a381140848a0d55e185b35761%3A076207fa2b5c4803a636af606c3c28b7?action=launch")
        );
        Ok(())
    }
}
