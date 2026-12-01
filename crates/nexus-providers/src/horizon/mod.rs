use std::collections::HashMap;
use std::path::{Path, PathBuf};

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

    fn list_visible_entries(dir: &Path) -> Vec<String> {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return Vec::new();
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
        names
    }

    /// Bounded read-only recursive directory size calculation.
    /// Strictly skips account/credential files (`accounts.json`, `account-session.lock`, `launcher_accounts*`, `launcher_msa_credentials*`).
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
                let lower = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if lower.contains("account") || lower.contains("credential") {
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

        let saves_dir = default_install_dir.join("saves");
        let mods_dir = default_install_dir.join("mods");
        let resourcepacks_dir = default_install_dir.join("resourcepacks");
        let shaderpacks_dir = default_install_dir.join("shaderpacks");
        let versions_dir = hz_dir.join("versions");

        let save_names = Self::list_visible_entries(&saves_dir);
        let mod_names = Self::list_visible_entries(&mods_dir);
        let resourcepack_names = Self::list_visible_entries(&resourcepacks_dir);
        let shaderpack_names = Self::list_visible_entries(&shaderpacks_dir);
        let installed_versions = Self::list_visible_entries(&versions_dir);

        let saves_size_bytes = Self::compute_dir_size_bytes(&saves_dir);
        let mods_size_bytes = Self::compute_dir_size_bytes(&mods_dir);
        let resourcepacks_size_bytes = Self::compute_dir_size_bytes(&resourcepacks_dir);
        let shaderpacks_size_bytes = Self::compute_dir_size_bytes(&shaderpacks_dir);
        let versions_size_bytes = Self::compute_dir_size_bytes(&versions_dir);
        let total_size_bytes = versions_size_bytes
            .saturating_add(saves_size_bytes)
            .saturating_add(mods_size_bytes)
            .saturating_add(resourcepacks_size_bytes)
            .saturating_add(shaderpacks_size_bytes);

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

            let saves_count = save_names.len();
            let mods_count = mod_names.len();
            let rp_count = resourcepack_names.len();
            let sp_count = shaderpack_names.len();

            results.push(DiscoveredInstallation {
                provider_id: "horizon".into(),
                external_id: format!("horizon-{key}"),
                title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("horizon".into()),
                entitlement_type: EntitlementType::LocalUnmanaged,
                install_path: install_path.clone(),
                volume_root: extract_volume_root(&install_path),
                size_bytes: (total_size_bytes > 0).then_some(total_size_bytes as i64),
                install_state: InstallState::Installed,
                discovery_source: "horizon:instances.json".into(),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description: Some(format!(
                    "Instância Minecraft gerenciada pelo Horizon Launcher (versão {version}, canal {channel}) · {saves_count} {}, {mods_count} {}, {rp_count} resource packs e {sp_count} shaders (somente leitura).",
                    if saves_count == 1 { "mundo" } else { "mundos" },
                    if mods_count == 1 { "mod" } else { "mods" }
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
                    "minecraft_dir": install_path,
                    "installed_versions": installed_versions,
                    "saves_count": saves_count,
                    "save_names": save_names,
                    "saves_size_bytes": saves_size_bytes,
                    "mods_count": mods_count,
                    "mod_names": mod_names,
                    "mods_size_bytes": mods_size_bytes,
                    "resourcepacks_count": rp_count,
                    "resourcepack_names": resourcepack_names,
                    "resourcepacks_size_bytes": resourcepacks_size_bytes,
                    "shaderpacks_count": sp_count,
                    "shaderpack_names": shaderpack_names,
                    "shaderpacks_size_bytes": shaderpacks_size_bytes,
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
