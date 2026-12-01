use std::path::{Path, PathBuf};

use async_trait::async_trait;
use nexus_domain::{
    AuthStatus, CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, validate_executable_path,
};
use serde::Deserialize;

use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

#[derive(Debug, Clone, Default)]
pub struct HytaleEnvironmentOverride {
    pub launcher_exe_path: Option<PathBuf>,
    pub appdata_hytale_dir: Option<PathBuf>,
}

#[derive(Debug, Default, Deserialize)]
struct HytalePatchline {
    patchline: Option<String>,
    user_data: Option<String>,
}

/// Read-only adapter for Hytale Launcher.
/// Strictly ignores `.keys\*` and `account.dat`; never modifies worlds or mods during discovery.
#[derive(Debug, Default)]
pub struct HytaleProvider {
    override_env: Option<HytaleEnvironmentOverride>,
}

impl HytaleProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    pub fn with_override_for_tests(env: HytaleEnvironmentOverride) -> Self {
        Self {
            override_env: Some(env),
        }
    }

    fn resolve_paths(&self) -> (ClientDetection, Option<PathBuf>, Option<PathBuf>) {
        if let Some(ref ov) = self.override_env {
            let detected = ov.launcher_exe_path.is_some() || ov.appdata_hytale_dir.is_some();
            return (
                ClientDetection {
                    detected,
                    exe_path: ov
                        .launcher_exe_path
                        .as_ref()
                        .map(|p| p.to_string_lossy().to_string()),
                    version: None,
                    detection_source: detected.then(|| "test_override".to_string()),
                    notes: None,
                },
                ov.launcher_exe_path.clone(),
                ov.appdata_hytale_dir.clone(),
            );
        }

        let mut launcher_exe: Option<PathBuf> = None;
        let mut sources = Vec::new();

        for env_var in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
            if let Ok(base) = std::env::var(env_var) {
                let cand = PathBuf::from(&base)
                    .join("Hypixel Studios")
                    .join("Hytale Launcher")
                    .join("hytale-launcher.exe");
                if cand.is_file() {
                    launcher_exe = Some(cand);
                    sources.push(format!("env:{env_var}\\Hypixel Studios\\Hytale Launcher"));
                    break;
                }
            }
        }

        let appdata_dir = std::env::var("APPDATA")
            .ok()
            .map(|ad| PathBuf::from(ad).join("Hytale"))
            .filter(|p| p.is_dir());

        if appdata_dir.is_some() {
            sources.push("dir:%APPDATA%\\Hytale".into());
        }

        let detected = !sources.is_empty();
        let detection = ClientDetection {
            detected,
            exe_path: launcher_exe
                .as_ref()
                .map(|p| p.to_string_lossy().to_string()),
            version: None,
            detection_source: detected.then(|| sources.join(" + ")),
            notes: Some(if detected {
                "Hytale Launcher detectado (leitura somente leitura de patchline, mundos e mods; .keys e account.dat ignorados)".into()
            } else {
                "Hytale Launcher não encontrado".into()
            }),
        };

        (detection, launcher_exe, appdata_dir)
    }

    fn count_entries(dir: &Path) -> (usize, Vec<String>) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return (0, Vec::new());
        };
        let mut names = Vec::new();
        for entry in entries.flatten() {
            if let Some(name) = entry.file_name().to_str()
                && !name.starts_with('.')
            {
                names.push(name.to_string());
            }
        }
        names.sort();
        (names.len(), names)
    }

    /// Bounded read-only recursive directory size calculation.
    /// Strictly skips `.keys` and `account.dat` so sensitive files are never touched.
    fn compute_dir_size_bytes(root: &Path) -> u64 {
        if !root.is_dir() {
            return 0;
        }
        let mut total = 0u64;
        let mut stack = vec![root.to_path_buf()];
        let mut visited = 0usize;
        const MAX_ENTRIES: usize = 25_000;

        while let Some(dir) = stack.pop() {
            let Ok(entries) = std::fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                visited += 1;
                if visited > MAX_ENTRIES {
                    return total;
                }
                let name = entry.file_name();
                let name_str = name.to_string_lossy();
                if name_str.eq_ignore_ascii_case(".keys")
                    || name_str.eq_ignore_ascii_case("account.dat")
                {
                    continue;
                }
                let Ok(meta) = entry.metadata() else {
                    continue;
                };
                if meta.is_dir() {
                    stack.push(entry.path());
                } else if meta.is_file() {
                    total = total.saturating_add(meta.len());
                }
            }
        }
        total
    }
}

#[async_trait]
impl GameProvider for HytaleProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "hytale".into(),
            display_name: "Hytale Launcher".into(),
            category: ProviderCategory::Specialized,
            adapter_version: "0.2.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("Executável hytale-launcher.exe e %APPDATA%\\Hytale".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some(
                        "Leitura somente leitura de patchline.json, HytaleClient.exe, Saves e Mods"
                            .into(),
                    ),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some("Inicialização autorizada via hytale-launcher.exe validado".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Metadata,
                    status: CapabilityStatus::Partial,
                    notes: Some(
                        "Indexação somente leitura da contagem de mundos salvos e mods instalados"
                            .into(),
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
                provider: "hytale".into(),
            });
        }
        let (det, _, _) = self.resolve_paths();
        Ok(det)
    }

    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "hytale".into(),
            });
        }

        let (_, launcher_exe, appdata_dir) = self.resolve_paths();
        let Some(hytale_dir) = appdata_dir else {
            return Ok(OperationOutcome::Supported(Vec::new()));
        };

        let patchline_info: HytalePatchline =
            std::fs::read_to_string(hytale_dir.join("patchline.json"))
                .ok()
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or_default();

        let branch = patchline_info
            .patchline
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("release")
            .to_string();

        let game_latest_dir = hytale_dir
            .join("install")
            .join(&branch)
            .join("package")
            .join("game")
            .join("latest");
        let client_exe = game_latest_dir.join("Client").join("HytaleClient.exe");

        let install_dir = if game_latest_dir.is_dir() {
            game_latest_dir
        } else {
            hytale_dir.clone()
        };

        let launch_exe = launcher_exe
            .filter(|p| p.is_file() && validate_executable_path(&p.to_string_lossy()).is_ok())
            .or_else(|| {
                (client_exe.is_file()
                    && validate_executable_path(&client_exe.to_string_lossy()).is_ok())
                .then_some(client_exe.clone())
            });

        let Some(target_exe) = launch_exe else {
            return Ok(OperationOutcome::Supported(Vec::new()));
        };

        let user_data_dir = patchline_info
            .user_data
            .as_deref()
            .map(PathBuf::from)
            .filter(|p| p.is_dir())
            .unwrap_or_else(|| hytale_dir.join("UserData"));

        let saves_dir = user_data_dir.join("Saves");
        let mods_dir = user_data_dir.join("Mods");
        let (saves_count, save_names) = Self::count_entries(&saves_dir);
        let (mods_count, mod_names) = Self::count_entries(&mods_dir);

        let saves_size_bytes = Self::compute_dir_size_bytes(&saves_dir);
        let mods_size_bytes = Self::compute_dir_size_bytes(&mods_dir);
        let install_root_for_size = if hytale_dir.join("install").is_dir() {
            hytale_dir.join("install")
        } else {
            install_dir.clone()
        };
        let total_size_bytes = Self::compute_dir_size_bytes(&install_root_for_size)
            .saturating_add(saves_size_bytes)
            .saturating_add(mods_size_bytes);

        let install_path = install_dir.to_string_lossy().to_string();
        let description = format!(
            "Instalação Hytale (canal {branch}) · {saves_count} {} · {mods_count} {} detectados (somente leitura).",
            if saves_count == 1 {
                "mundo salvo"
            } else {
                "mundos salvos"
            },
            if mods_count == 1 { "mod" } else { "mods" }
        );

        let metadata = serde_json::json!({
            "patchline": branch,
            "client_exe_present": client_exe.is_file(),
            "saves_count": saves_count,
            "save_names": save_names,
            "saves_size_bytes": saves_size_bytes,
            "mods_count": mods_count,
            "mod_names": mod_names,
            "mods_size_bytes": mods_size_bytes,
            "user_data_dir": user_data_dir.to_string_lossy(),
        });

        let proc_name = target_exe
            .file_name()
            .and_then(|n| n.to_str())
            .map(str::to_string);

        Ok(OperationOutcome::Supported(vec![DiscoveredInstallation {
            provider_id: "hytale".into(),
            external_id: format!("hytale-{branch}"),
            title: "Hytale".into(),
            game_kind: GameKind::LauncherDependent,
            commercial_origin: Some("hytale".into()),
            entitlement_type: EntitlementType::OwnedPermanent,
            install_path: install_path.clone(),
            volume_root: extract_volume_root(&install_path),
            size_bytes: (total_size_bytes > 0).then_some(total_size_bytes as i64),
            install_state: if client_exe.is_file() || target_exe.is_file() {
                InstallState::Installed
            } else {
                InstallState::Incomplete
            },
            discovery_source: "hytale:patchline.json".into(),
            cover_local_path: None,
            banner_local_path: None,
            icon_local_path: None,
            description: Some(description),
            developer: Some("Hypixel Studios".into()),
            publisher: Some("Hypixel Studios".into()),
            release_date: None,
            genres: vec!["Sandbox".into(), "RPG".into(), "Adventure".into()],
            playtime_seconds: None,
            cross_platform_aliases: vec![],
            last_played_at: None,
            launch_target: DiscoveredLaunchTarget {
                target_kind: LaunchTargetKind::ValidatedExecutable,
                target_value: target_exe.to_string_lossy().to_string(),
                working_dir: target_exe.parent().map(|p| p.to_string_lossy().to_string()),
                allowed_args: vec![],
                monitor_process_name: proc_name,
            },
            source_metadata_json: metadata.to_string(),
        }]))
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
    async fn discovers_hytale_saves_and_mods_read_only_without_touching_keys()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let launcher = dir.path().join("hytale-launcher.exe");
        std::fs::write(&launcher, b"MZ")?;

        let appdata = dir.path().join("Hytale");
        let client_dir = appdata
            .join("install")
            .join("release")
            .join("package")
            .join("game")
            .join("latest")
            .join("Client");
        std::fs::create_dir_all(&client_dir)?;
        std::fs::write(client_dir.join("HytaleClient.exe"), b"MZ")?;

        let saves_dir = appdata.join("UserData").join("Saves");
        let mods_dir = appdata.join("UserData").join("Mods");
        std::fs::create_dir_all(saves_dir.join("Chap1"))?;
        std::fs::create_dir_all(&mods_dir)?;
        std::fs::write(mods_dir.join("mod_a.zip"), b"")?;
        std::fs::write(mods_dir.join("mod_b.zip"), b"")?;
        std::fs::write(
            appdata.join("patchline.json"),
            format!(
                r#"{{"patchline":"release","user_data":"{}"}}"#,
                appdata
                    .join("UserData")
                    .to_string_lossy()
                    .replace('\\', "\\\\")
            ),
        )?;

        let provider = HytaleProvider::with_override_for_tests(HytaleEnvironmentOverride {
            launcher_exe_path: Some(launcher),
            appdata_hytale_dir: Some(appdata),
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("Hytale returned Unsupported".into());
        };

        assert_eq!(items.len(), 1);
        let hytale = &items[0];
        assert_eq!(hytale.title, "Hytale");
        assert_eq!(hytale.install_state, InstallState::Installed);
        assert!(
            hytale
                .description
                .as_deref()
                .is_some_and(|d| d.contains("1 mundo salvo") && d.contains("2 mods"))
        );
        Ok(())
    }
}
