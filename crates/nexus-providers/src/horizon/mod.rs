use std::collections::HashMap;
use std::path::PathBuf;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use nexus_domain::{
    AuthStatus, CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, validate_executable_path,
};
use serde::Deserialize;

use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

#[derive(Debug, Clone, Default)]
pub struct HorizonEnvironmentOverride {
    pub exe_path: Option<PathBuf>,
    pub appdata_dir: Option<PathBuf>,
}

#[derive(Debug, Default, Deserialize)]
struct HorizonInstancesFile {
    #[serde(default)]
    instances: HashMap<String, HorizonInstanceEntry>,
}

#[derive(Debug, Default, Deserialize)]
struct HorizonInstanceEntry {
    name: Option<String>,
    version: Option<String>,
    channel: Option<String>,
    played_secs: Option<i64>,
    last_played: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
struct HorizonSettingsFile {
    minecraft_dir: Option<String>,
    selected: Option<String>,
}

/// Defensive, read-only adapter for Horizon Launcher (Minecraft launcher in Rust).
/// Strictly ignores `accounts.json` and `account-session.lock`.
#[derive(Debug, Default)]
pub struct HorizonProvider {
    override_env: Option<HorizonEnvironmentOverride>,
}

impl HorizonProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    pub fn with_override_for_tests(env: HorizonEnvironmentOverride) -> Self {
        Self {
            override_env: Some(env),
        }
    }

    fn resolve_paths(&self) -> (ClientDetection, Option<PathBuf>, Option<PathBuf>) {
        if let Some(ref ov) = self.override_env {
            let detected = ov.exe_path.is_some() || ov.appdata_dir.is_some();
            return (
                ClientDetection {
                    detected,
                    exe_path: ov
                        .exe_path
                        .as_ref()
                        .map(|p| p.to_string_lossy().to_string()),
                    version: None,
                    detection_source: detected.then(|| "test_override".to_string()),
                    notes: None,
                },
                ov.exe_path.clone(),
                ov.appdata_dir.clone(),
            );
        }

        let mut exe_path: Option<PathBuf> = None;
        let mut sources = Vec::new();

        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            let cand = PathBuf::from(&local_app)
                .join("Programs")
                .join("Horizon Launcher")
                .join("horizon-launcher.exe");
            if cand.is_file() {
                exe_path = Some(cand);
                sources.push("env:%LOCALAPPDATA%\\Programs\\Horizon Launcher");
            }
        }

        let appdata_dir = std::env::var("APPDATA")
            .ok()
            .map(|ad| PathBuf::from(ad).join("horizon-launcher"))
            .filter(|p| p.is_dir());

        if appdata_dir.is_some() {
            sources.push("dir:%APPDATA%\\horizon-launcher");
        }

        let detected = !sources.is_empty();
        let detection = ClientDetection {
            detected,
            exe_path: exe_path.as_ref().map(|p| p.to_string_lossy().to_string()),
            version: None,
            detection_source: detected.then(|| sources.join(" + ")),
            notes: Some(if detected {
                "Horizon Launcher detectado (leitura defensiva de instances.json; accounts.json ignorado)".into()
            } else {
                "Horizon Launcher não encontrado".into()
            }),
        };

        (detection, exe_path, appdata_dir)
    }
}

#[async_trait]
impl GameProvider for HorizonProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "horizon".into(),
            display_name: "Horizon Launcher".into(),
            category: ProviderCategory::Specialized,
            adapter_version: "0.2.0".into(),
            implementation_status: ImplementationStatus::Experimental,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("horizon-launcher.exe e %APPDATA%\\horizon-launcher".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Experimental,
                    notes: Some("Parser JSON defensivo de instances.json e settings.json (accounts.json ignorado)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Experimental,
                    notes: Some("Inicialização delegada ao horizon-launcher.exe validado".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Playtime,
                    status: CapabilityStatus::Partial,
                    notes: Some("Leitura de played_secs registrado por instância em instances.json".into()),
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
                provider: "horizon".into(),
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
                provider: "horizon".into(),
            });
        }

        let (_, exe_path, appdata_dir) = self.resolve_paths();
        let Some(hz_dir) = appdata_dir else {
            return Ok(OperationOutcome::Supported(Vec::new()));
        };

        let Some(valid_exe) = exe_path
            .filter(|p| p.is_file() && validate_executable_path(&p.to_string_lossy()).is_ok())
        else {
            return Ok(OperationOutcome::Supported(Vec::new()));
        };

        let settings: HorizonSettingsFile = std::fs::read_to_string(hz_dir.join("settings.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        let instances_file: HorizonInstancesFile =
            std::fs::read_to_string(hz_dir.join("instances.json"))
                .ok()
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or_default();

        let default_install_dir = settings
            .minecraft_dir
            .as_deref()
            .map(PathBuf::from)
            .filter(|p| p.is_dir())
            .unwrap_or_else(|| hz_dir.clone());

        let mut results = Vec::new();
        let exe_str = valid_exe.to_string_lossy().to_string();
        let exe_wd = valid_exe.parent().map(|p| p.to_string_lossy().to_string());
        let proc_name = valid_exe
            .file_name()
            .and_then(|n| n.to_str())
            .map(str::to_string);

        for (key, inst) in instances_file.instances {
            let inst_name = inst
                .name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&key);
            let title = if inst_name.to_ascii_lowercase().contains("minecraft") {
                inst_name.to_string()
            } else {
                format!("Minecraft — {inst_name} (Horizon)")
            };

            let version = inst
                .version
                .clone()
                .or_else(|| settings.selected.clone())
                .unwrap_or_else(|| "desconhecida".into());
            let channel = inst.channel.clone().unwrap_or_else(|| "stable".into());

            let install_path = default_install_dir.to_string_lossy().to_string();
            let last_played_at = inst
                .last_played
                .filter(|&ts| ts > 0)
                .and_then(|ts| DateTime::<Utc>::from_timestamp(ts, 0));

            results.push(DiscoveredInstallation {
                provider_id: "horizon".into(),
                external_id: format!("horizon-{key}"),
                title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("horizon".into()),
                entitlement_type: EntitlementType::LocalUnmanaged,
                install_path: install_path.clone(),
                volume_root: extract_volume_root(&install_path),
                size_bytes: None,
                install_state: InstallState::Installed,
                discovery_source: "horizon:instances.json".into(),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description: Some(format!(
                    "Instância Minecraft gerenciada pelo Horizon Launcher (versão {version}, canal {channel})."
                )),
                developer: Some("Mojang Studios".into()),
                publisher: Some("Horizon Launcher".into()),
                release_date: None,
                genres: vec!["Sandbox".into(), "Survival".into()],
                playtime_seconds: inst.played_secs.filter(|&s| s > 0),
                cross_platform_aliases: vec![],
                last_played_at,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ValidatedExecutable,
                    target_value: exe_str.clone(),
                    working_dir: exe_wd.clone(),
                    allowed_args: vec![],
                    monitor_process_name: proc_name.clone(),
                },
                source_metadata_json: serde_json::json!({
                    "instance_key": key,
                    "version": version,
                    "channel": channel,
                })
                .to_string(),
            });
        }

        Ok(OperationOutcome::Supported(results))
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
    async fn parses_horizon_instances_defensively_without_reading_accounts()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let exe = dir.path().join("horizon-launcher.exe");
        std::fs::write(&exe, b"MZ")?;

        let appdata = dir.path().join("horizon-launcher");
        std::fs::create_dir_all(&appdata)?;
        std::fs::write(
            appdata.join("instances.json"),
            r#"{
                "instances": {
                    "horizon": {
                        "name": "Horizon",
                        "version": "native-2b77287-c92eb0ccb802",
                        "channel": "stable",
                        "played_secs": 3098,
                        "last_played": 1795223242,
                        "unknown_future_field": true
                    }
                }
            }"#,
        )?;
        std::fs::write(appdata.join("settings.json"), r#"{"selected":"nightly"}"#)?;

        let provider = HorizonProvider::with_override_for_tests(HorizonEnvironmentOverride {
            exe_path: Some(exe),
            appdata_dir: Some(appdata),
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("Horizon returned Unsupported".into());
        };

        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "Minecraft — Horizon (Horizon)");
        assert_eq!(items[0].playtime_seconds, Some(3098));
        Ok(())
    }
}
