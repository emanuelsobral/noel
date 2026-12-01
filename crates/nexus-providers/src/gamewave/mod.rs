use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use nexus_domain::{
    AuthStatus, CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, GameWaveCatalogView, GameWavePortItem,
    GameWaveWebGameItem, ImplementationStatus, InstallState, LaunchTargetKind, ProviderCapability,
    ProviderCategory, ProviderDescriptor, ValidationStatus, extract_volume_root,
    validate_executable_path, validate_external_https_url,
};
use serde::Deserialize;
use tracing::warn;

use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

#[derive(Debug, Clone, Default)]
pub struct GameWaveEnvironmentOverride {
    pub exe_path: Option<PathBuf>,
    pub preferences_path: Option<PathBuf>,
    pub library_path: Option<PathBuf>,
    pub catalog_path: Option<PathBuf>,
    pub webgames_path: Option<PathBuf>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GameWaveLibraryEntry {
    port: Option<RawGameWavePort>,
    executable: Option<String>,
    directory: Option<String>,
    version: Option<String>,
    last_played: Option<String>,
    installed_size_bytes: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GameWavePreferences {
    games_folder: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct GameWaveCatalogEnvelope {
    #[serde(default)]
    apps: Vec<RawGameWavePort>,
    #[serde(default)]
    games: Vec<RawGameWavePort>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawGameWavePort {
    id: Option<String>,
    name: Option<String>,
    folder_name: Option<String>,
    executable_name: Option<String>,
    category: Option<String>,
    source_platform: Option<String>,
    description: Option<String>,
    description_en: Option<String>,
    project_url: Option<String>,
    cover_url: Option<String>,
    app_icon_url: Option<String>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default = "default_true")]
    enabled: bool,
    #[serde(default)]
    deprecated: bool,
}

#[derive(Debug, Default, Deserialize)]
struct GameWaveWebEnvelope {
    #[serde(default)]
    games: Vec<RawGameWaveWebGame>,
    #[serde(default)]
    apps: Vec<RawGameWaveWebGame>,
    #[serde(default)]
    web_games: Vec<RawGameWaveWebGame>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawGameWaveWebGame {
    id: Option<String>,
    name: Option<String>,
    category: Option<String>,
    source_platform: Option<String>,
    browser_tech: Option<String>,
    play_mode: Option<String>,
    play_url: Option<String>,
    project_url: Option<String>,
    description: Option<String>,
    description_en: Option<String>,
    cover_url: Option<String>,
    app_icon_url: Option<String>,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default = "default_true")]
    enabled: bool,
}

fn default_true() -> bool {
    true
}

/// Read-only adapter for GameWave.
/// Strictly separates the discovery catalog (`catalog.json` / `webgames-cache.json`) from genuinely
/// installed local folders in `preferences.json -> gamesFolder`.
/// Web games are NEVER loaded inside NEXUS's privileged WebView — only validated `https://` links
/// opened in the default external browser.
#[derive(Debug, Default)]
pub struct GameWaveProvider {
    override_env: Option<GameWaveEnvironmentOverride>,
}

struct ResolvedGameWavePaths {
    detection: ClientDetection,
    exe_path: Option<PathBuf>,
    preferences_path: Option<PathBuf>,
    library_path: Option<PathBuf>,
    catalog_path: Option<PathBuf>,
    webgames_path: Option<PathBuf>,
}

impl GameWaveProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    pub fn with_override_for_tests(env: GameWaveEnvironmentOverride) -> Self {
        Self {
            override_env: Some(env),
        }
    }

    fn resolve_paths(&self) -> ResolvedGameWavePaths {
        if let Some(ref ov) = self.override_env {
            let detected = ov.exe_path.is_some()
                || ov.preferences_path.is_some()
                || ov.library_path.is_some()
                || ov.catalog_path.is_some();
            return ResolvedGameWavePaths {
                detection: ClientDetection {
                    detected,
                    exe_path: ov
                        .exe_path
                        .as_ref()
                        .map(|p| p.to_string_lossy().to_string()),
                    version: None,
                    detection_source: detected.then(|| "test_override".to_string()),
                    notes: None,
                },
                exe_path: ov.exe_path.clone(),
                preferences_path: ov.preferences_path.clone(),
                library_path: ov.library_path.clone(),
                catalog_path: ov.catalog_path.clone(),
                webgames_path: ov.webgames_path.clone(),
            };
        }

        let mut sources = Vec::new();
        let mut exe_path: Option<PathBuf> = None;
        let mut prefs_path: Option<PathBuf> = None;
        let mut library_path: Option<PathBuf> = None;
        let mut catalog_path: Option<PathBuf> = None;
        let mut webgames_path: Option<PathBuf> = None;

        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            let base = PathBuf::from(&local_app);
            let prog_dir = base.join("Programs").join("GameWave");
            let launcher_dir = base.join("GameWave").join("Launcher");

            let exe_cand = prog_dir.join("GameWave.exe");
            if exe_cand.is_file() {
                exe_path = Some(exe_cand);
                sources.push("env:%LOCALAPPDATA%\\Programs\\GameWave\\GameWave.exe");
            }
            let pref_cand = launcher_dir.join("preferences.json");
            if pref_cand.is_file() {
                prefs_path = Some(pref_cand);
                sources.push("config:preferences.json");
            }
            let lib_cand = launcher_dir.join("library.json");
            if lib_cand.is_file() {
                library_path = Some(lib_cand);
                sources.push("library:library.json");
            }
            let cat_cand = prog_dir.join("catalog.json");
            if cat_cand.is_file() {
                catalog_path = Some(cat_cand);
                sources.push("catalog:catalog.json");
            }
            let web_cand = launcher_dir.join("webgames-cache.json");
            if web_cand.is_file() {
                webgames_path = Some(web_cand);
            }
        }

        let detected = !sources.is_empty();
        let detection = ClientDetection {
            detected,
            exe_path: exe_path.as_ref().map(|p| p.to_string_lossy().to_string()),
            version: None,
            detection_source: detected.then(|| sources.join(" + ")),
            notes: Some(if detected {
                "GameWave detectado (library.json + catálogo de ports e web games separados estritamente)"
                    .into()
            } else {
                "GameWave não encontrado".into()
            }),
        };

        ResolvedGameWavePaths {
            detection,
            exe_path,
            preferences_path: prefs_path,
            library_path,
            catalog_path,
            webgames_path,
        }
    }

    fn load_library_entries(library_path: Option<&Path>) -> Vec<GameWaveLibraryEntry> {
        let Some(lib_file) = library_path else {
            return Vec::new();
        };
        let Ok(raw) = std::fs::read_to_string(lib_file) else {
            return Vec::new();
        };
        match serde_json::from_str::<Vec<GameWaveLibraryEntry>>(&raw) {
            Ok(entries) => entries,
            Err(err) => {
                warn!(error = %err, "Falha ao analisar library.json do GameWave");
                Vec::new()
            }
        }
    }

    fn resolve_library_entry_paths(entry: &GameWaveLibraryEntry) -> Option<(PathBuf, PathBuf)> {
        let exe_from_field = entry
            .executable
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .filter(|p| p.is_file() && validate_executable_path(&p.to_string_lossy()).is_ok());

        let dir_from_field = entry
            .directory
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
            .filter(|p| p.is_dir());

        if let Some(exe) = exe_from_field {
            let dir = dir_from_field
                .or_else(|| exe.parent().map(Path::to_path_buf))
                .unwrap_or_else(|| exe.clone());
            return Some((dir, exe));
        }

        if let Some(dir) = dir_from_field {
            let pref_exe = entry
                .port
                .as_ref()
                .and_then(|p| p.executable_name.as_deref());
            if let Some(exe) = Self::find_exe_in_port_folder(&dir, pref_exe) {
                return Some((dir, exe));
            }
        }

        None
    }

    fn resolve_games_folder(prefs_path: Option<&Path>) -> Option<PathBuf> {
        let prefs_file = prefs_path?;
        let raw = std::fs::read_to_string(prefs_file).ok()?;
        let parsed: GameWavePreferences = serde_json::from_str(&raw).ok()?;
        parsed
            .games_folder
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
    }

    fn find_exe_in_port_folder(folder: &Path, preferred_exe: Option<&str>) -> Option<PathBuf> {
        if let Some(pref) = preferred_exe.map(str::trim).filter(|s| !s.is_empty()) {
            let direct = folder.join(pref);
            if direct.is_file() && validate_executable_path(&direct.to_string_lossy()).is_ok() {
                return Some(direct);
            }
        }

        let entries = std::fs::read_dir(folder).ok()?;
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file()
                && path
                    .extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
                && validate_executable_path(&path.to_string_lossy()).is_ok()
            {
                let stem = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if !stem.contains("unins") && !stem.contains("crash") {
                    return Some(path);
                }
            }
        }
        None
    }

    /// Loads the complete GameWave view for the dedicated `/gamewave` tab (installed ports,
    /// browsable open-source ports catalog, and web games catalog).
    pub fn load_catalog_view(&self) -> GameWaveCatalogView {
        let resolved = self.resolve_paths();
        let games_folder = Self::resolve_games_folder(resolved.preferences_path.as_deref());

        // Primary authoritative source of installed GameWave ports (`library.json`)
        let library_entries = Self::load_library_entries(resolved.library_path.as_deref());
        let mut installed_by_id: HashMap<String, (PathBuf, PathBuf)> = HashMap::new();
        for entry in &library_entries {
            if let Some(port_id) = entry
                .port
                .as_ref()
                .and_then(|p| p.id.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                && let Some(pair) = Self::resolve_library_entry_paths(entry)
            {
                installed_by_id.insert(port_id.to_string(), pair);
            }
        }

        // Secondary fallback: existing named subfolders inside `gamesFolder` (case-insensitive)
        let mut installed_dirs: HashMap<String, PathBuf> = HashMap::new();
        if let Some(ref gf) = games_folder
            && let Ok(entries) = std::fs::read_dir(gf)
        {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir()
                    && let Some(name) = p.file_name().and_then(|n| n.to_str())
                {
                    installed_dirs.insert(name.to_ascii_lowercase(), p);
                }
            }
        }

        let mut ports = Vec::new();
        let mut seen_port_ids: HashSet<String> = HashSet::new();
        let mut installed_count = 0usize;

        if let Some(ref cat_file) = resolved.catalog_path
            && let Ok(raw) = std::fs::read_to_string(cat_file)
        {
            match serde_json::from_str::<GameWaveCatalogEnvelope>(&raw) {
                Ok(env) => {
                    let entries = if !env.apps.is_empty() {
                        env.apps
                    } else {
                        env.games
                    };
                    for item in entries {
                        if !item.enabled || item.deprecated {
                            continue;
                        }
                        let Some(id) = item
                            .id
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(str::to_string)
                        else {
                            continue;
                        };
                        let Some(name) = item
                            .name
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(str::to_string)
                        else {
                            continue;
                        };

                        let (installed, install_path, executable_path) =
                            if let Some((dir_pb, exe_pb)) = installed_by_id.get(&id) {
                                installed_count += 1;
                                (
                                    true,
                                    Some(dir_pb.to_string_lossy().to_string()),
                                    Some(exe_pb.to_string_lossy().to_string()),
                                )
                            } else if let Some(dir_pb) = item
                                .folder_name
                                .as_deref()
                                .map(|f| f.trim().to_ascii_lowercase())
                                .and_then(|k| installed_dirs.get(&k).cloned())
                                && let Some(exe_pb) = Self::find_exe_in_port_folder(
                                    &dir_pb,
                                    item.executable_name.as_deref(),
                                )
                            {
                                installed_count += 1;
                                (
                                    true,
                                    Some(dir_pb.to_string_lossy().to_string()),
                                    Some(exe_pb.to_string_lossy().to_string()),
                                )
                            } else {
                                (false, None, None)
                            };

                        let safe_project_url = item
                            .project_url
                            .as_deref()
                            .and_then(|u| validate_external_https_url(u).ok());
                        let safe_cover_url = item
                            .cover_url
                            .as_deref()
                            .filter(|u| !u.trim().is_empty())
                            .or_else(|| {
                                item.app_icon_url
                                    .as_deref()
                                    .filter(|u| !u.trim().is_empty())
                            })
                            .and_then(|u| validate_external_https_url(u).ok());

                        seen_port_ids.insert(id.clone());
                        ports.push(GameWavePortItem {
                            id,
                            name,
                            category: item.category,
                            source_platform: item.source_platform,
                            description: item.description_en.or(item.description),
                            project_url: safe_project_url,
                            cover_url: safe_cover_url,
                            tags: item.tags,
                            folder_name: item.folder_name,
                            executable_name: item.executable_name,
                            installed,
                            install_path,
                            executable_path,
                        });
                    }
                }
                Err(err) => {
                    warn!(error = %err, "Falha ao analisar catalog.json do GameWave");
                }
            }
        }

        // Include installed ports from `library.json` even if absent from local `catalog.json`
        for entry in &library_entries {
            let Some(ref port) = entry.port else {
                continue;
            };
            let Some(id) = port
                .id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
            else {
                continue;
            };
            if seen_port_ids.contains(&id) {
                continue;
            }
            let Some((dir_pb, exe_pb)) = Self::resolve_library_entry_paths(entry) else {
                continue;
            };
            let name = port
                .name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&id)
                .to_string();
            let safe_project_url = port
                .project_url
                .as_deref()
                .and_then(|u| validate_external_https_url(u).ok());
            let safe_cover_url = port
                .cover_url
                .as_deref()
                .filter(|u| !u.trim().is_empty())
                .or_else(|| {
                    port.app_icon_url
                        .as_deref()
                        .filter(|u| !u.trim().is_empty())
                })
                .and_then(|u| validate_external_https_url(u).ok());

            installed_count += 1;
            seen_port_ids.insert(id.clone());
            ports.push(GameWavePortItem {
                id,
                name,
                category: port.category.clone(),
                source_platform: port.source_platform.clone(),
                description: port
                    .description_en
                    .clone()
                    .or_else(|| port.description.clone()),
                project_url: safe_project_url,
                cover_url: safe_cover_url,
                tags: port.tags.clone(),
                folder_name: port.folder_name.clone(),
                executable_name: port.executable_name.clone(),
                installed: true,
                install_path: Some(dir_pb.to_string_lossy().to_string()),
                executable_path: Some(exe_pb.to_string_lossy().to_string()),
            });
        }

        // Put installed ports first, then alphabetical
        ports.sort_by(|a, b| {
            b.installed
                .cmp(&a.installed)
                .then_with(|| a.name.cmp(&b.name))
        });

        let mut web_games = Vec::new();
        if let Some(ref web_file) = resolved.webgames_path
            && let Ok(raw) = std::fs::read_to_string(web_file)
        {
            match serde_json::from_str::<GameWaveWebEnvelope>(&raw) {
                Ok(env) => {
                    let entries = if !env.games.is_empty() {
                        env.games
                    } else if !env.apps.is_empty() {
                        env.apps
                    } else {
                        env.web_games
                    };
                    for item in entries {
                        if !item.enabled {
                            continue;
                        }
                        let Some(id) = item
                            .id
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(str::to_string)
                        else {
                            continue;
                        };
                        let Some(name) = item
                            .name
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(str::to_string)
                        else {
                            continue;
                        };

                        let safe_play_url = item
                            .play_url
                            .as_deref()
                            .and_then(|u| validate_external_https_url(u).ok());
                        let safe_project_url = item
                            .project_url
                            .as_deref()
                            .and_then(|u| validate_external_https_url(u).ok());
                        let safe_cover_url = item
                            .cover_url
                            .as_deref()
                            .filter(|u| !u.trim().is_empty())
                            .or_else(|| {
                                item.app_icon_url
                                    .as_deref()
                                    .filter(|u| !u.trim().is_empty())
                            })
                            .and_then(|u| validate_external_https_url(u).ok());

                        web_games.push(GameWaveWebGameItem {
                            id,
                            name,
                            category: item.category,
                            source_platform: item.source_platform,
                            browser_tech: item.browser_tech,
                            play_mode: item.play_mode,
                            play_url: safe_play_url,
                            project_url: safe_project_url,
                            description: item.description_en.or(item.description),
                            cover_url: safe_cover_url,
                            tags: item.tags,
                        });
                    }
                }
                Err(err) => {
                    warn!(error = %err, "Falha ao analisar webgames-cache.json do GameWave");
                }
            }
        }
        web_games.sort_by(|a, b| a.name.cmp(&b.name));

        GameWaveCatalogView {
            detected: resolved.detection.detected,
            client_exe_path: resolved.exe_path.map(|p| p.to_string_lossy().to_string()),
            games_folder: games_folder.map(|p| p.to_string_lossy().to_string()),
            installed_count,
            total_ports: ports.len(),
            total_web_games: web_games.len(),
            ports,
            web_games,
        }
    }
}

#[async_trait]
impl GameProvider for GameWaveProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "gamewave".into(),
            display_name: "GameWave".into(),
            category: ProviderCategory::Specialized,
            adapter_version: "0.2.0".into(),
            implementation_status: ImplementationStatus::Experimental,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("GameWave.exe, preferences.json, catalog.json e webgames-cache.json".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Experimental,
                    notes: Some("Cruza estritamente pastas existentes em gamesFolder com catalog.json (catálogo ≠ instalado)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Experimental,
                    notes: Some("Executável validado para ports instalados; web games abertos apenas no navegador padrão (fora da WebView)".into()),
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
                provider: "gamewave".into(),
            });
        }
        Ok(self.resolve_paths().detection)
    }

    /// Imports ONLY genuinely installed ports registered in `library.json` or present in
    /// `gamesFolder` with a validated `.exe`. NEVER imports un-installed catalog items!
    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "gamewave".into(),
            });
        }

        let resolved = self.resolve_paths();
        let library_entries = Self::load_library_entries(resolved.library_path.as_deref());
        let mut library_meta: HashMap<
            String,
            (Option<i64>, Option<DateTime<Utc>>, Option<String>),
        > = HashMap::new();
        for entry in &library_entries {
            if let Some(pid) = entry
                .port
                .as_ref()
                .and_then(|p| p.id.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                let last_played = entry
                    .last_played
                    .as_deref()
                    .and_then(|s| DateTime::parse_from_rfc3339(s.trim()).ok())
                    .map(|dt| dt.with_timezone(&Utc));
                library_meta.insert(
                    pid.to_string(),
                    (
                        entry.installed_size_bytes.filter(|&sz| sz > 0),
                        last_played,
                        entry.version.clone(),
                    ),
                );
            }
        }

        let catalog = self.load_catalog_view();
        let mut installed = Vec::new();

        for port in catalog.ports {
            if !port.installed {
                continue;
            }
            let (Some(install_path), Some(exe_path)) = (port.install_path, port.executable_path)
            else {
                continue;
            };
            let proc_name = Path::new(&exe_path)
                .file_name()
                .and_then(|n| n.to_str())
                .map(str::to_string);
            let (size_bytes, last_played_at, installed_version) = library_meta
                .get(&port.id)
                .cloned()
                .unwrap_or((None, None, None));

            installed.push(DiscoveredInstallation {
                provider_id: "gamewave".into(),
                external_id: port.id.clone(),
                title: port.name,
                game_kind: GameKind::Portable,
                commercial_origin: Some("gamewave".into()),
                entitlement_type: EntitlementType::LocalUnmanaged,
                install_path: install_path.clone(),
                volume_root: extract_volume_root(&install_path),
                size_bytes,
                install_state: InstallState::Installed,
                discovery_source: if library_meta.contains_key(&port.id) {
                    "gamewave:library.json".into()
                } else {
                    "gamewave:gamesFolder".into()
                },
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description: port.description,
                developer: None,
                publisher: Some("GameWave Community Port".into()),
                release_date: None,
                genres: port.category.into_iter().collect(),
                playtime_seconds: None,
                cross_platform_aliases: vec![],
                last_played_at,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ValidatedExecutable,
                    target_value: exe_path,
                    working_dir: Some(install_path),
                    allowed_args: vec![],
                    monitor_process_name: proc_name,
                },
                source_metadata_json: serde_json::json!({
                    "gamewave_id": port.id,
                    "source_platform": port.source_platform,
                    "project_url": port.project_url,
                    "cover_url": port.cover_url,
                    "installed_version": installed_version,
                })
                .to_string(),
            });
        }

        Ok(OperationOutcome::Supported(installed))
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

    /// Mandatory Regression #4 (TESTING.md):
    /// A catalog with many entries must NEVER be imported as installed/owned games; ONLY the
    /// folder actually present inside `gamesFolder` with a valid executable is reported as Installed.
    #[tokio::test]
    async fn regression_gamewave_catalog_is_never_treated_as_installed()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let games_folder = dir.path().join("Games");
        let installed_port = games_folder.join("TheDarknessRecomp");
        std::fs::create_dir_all(&installed_port)?;
        std::fs::write(installed_port.join("the_darkness.exe"), b"MZ")?;

        let prefs_path = dir.path().join("preferences.json");
        std::fs::write(
            &prefs_path,
            format!(
                r#"{{"gamesFolder":"{}"}}"#,
                games_folder.to_string_lossy().replace('\\', "\\\\")
            ),
        )?;

        let catalog_path = dir.path().join("catalog.json");
        std::fs::write(
            &catalog_path,
            r#"{
                "apps": [
                    {
                        "id": "the-darkness-gamewave",
                        "name": "The Darkness · GameWave Build",
                        "folderName": "TheDarknessRecomp",
                        "executableName": "the_darkness.exe",
                        "category": "GameWave",
                        "sourcePlatform": "Xbox 360",
                        "enabled": true
                    },
                    {
                        "id": "not-installed-port",
                        "name": "Catalog Only Game",
                        "folderName": "DoesNotExist",
                        "executableName": "nope.exe",
                        "category": "Retro",
                        "enabled": true
                    }
                ]
            }"#,
        )?;

        let web_path = dir.path().join("webgames-cache.json");
        std::fs::write(
            &web_path,
            r#"{
                "games": [
                    {
                        "id": "vc-wasm",
                        "name": "Vice City WASM",
                        "playUrl": "https://example.com/play",
                        "enabled": true
                    },
                    {
                        "id": "bad-scheme",
                        "name": "Bad Scheme Test",
                        "playUrl": "javascript:alert(1)",
                        "enabled": true
                    }
                ]
            }"#,
        )?;

        let provider = GameWaveProvider::with_override_for_tests(GameWaveEnvironmentOverride {
            exe_path: Some(dir.path().join("GameWave.exe")),
            preferences_path: Some(prefs_path),
            library_path: None,
            catalog_path: Some(catalog_path),
            webgames_path: Some(web_path),
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let OperationOutcome::Supported(installed) = provider.discover_installations(&ctx).await?
        else {
            return Err("GameWave returned Unsupported".into());
        };

        assert_eq!(
            installed.len(),
            1,
            "Only the 1 actually installed folder must be discovered"
        );
        assert_eq!(installed[0].external_id, "the-darkness-gamewave");

        let view = provider.load_catalog_view();
        assert_eq!(view.total_ports, 2);
        assert_eq!(view.installed_count, 1);
        assert_eq!(view.total_web_games, 2);
        // Dangerous `javascript:` playUrl must be stripped by validate_external_https_url!
        let bad = view
            .web_games
            .iter()
            .find(|w| w.id == "bad-scheme")
            .ok_or("missing bad-scheme")?;
        assert!(bad.play_url.is_none());
        Ok(())
    }

    #[tokio::test]
    async fn discovers_installed_port_from_library_json_with_hashed_directory()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let hashed_dir = dir
            .path()
            .join("Games")
            .join("6b1b83240c09f1ad")
            .join("180ece2706af-0c99cd");
        std::fs::create_dir_all(&hashed_dir)?;
        let exe_path = hashed_dir.join("ConkerRecomp.exe");
        std::fs::write(&exe_path, b"MZ")?;

        let lib_path = dir.path().join("library.json");
        std::fs::write(
            &lib_path,
            format!(
                r#"[{{
                    "port": {{
                        "id": "recompfyi-sciaschi-cbfd-recompiled",
                        "name": "Conker's Bad Fur Day · CBFD-Recompiled",
                        "coverUrl": "https://cdn2.steamgriddb.com/grid/e7ba692151c4e6c1c41c4770cdd15e8b.png",
                        "category": "Nintendo 64",
                        "sourcePlatform": "Nintendo 64",
                        "enabled": true
                    }},
                    "executable": "{}",
                    "directory": "{}",
                    "version": "V0.1.7",
                    "lastPlayed": "2026-12-01T03:27:15Z",
                    "installedSizeBytes": 53489540
                }}]"#,
                exe_path.to_string_lossy().replace('\\', "\\\\"),
                hashed_dir.to_string_lossy().replace('\\', "\\\\")
            ),
        )?;

        let provider = GameWaveProvider::with_override_for_tests(GameWaveEnvironmentOverride {
            exe_path: Some(dir.path().join("GameWave.exe")),
            preferences_path: None,
            library_path: Some(lib_path),
            catalog_path: None,
            webgames_path: None,
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let OperationOutcome::Supported(installed) = provider.discover_installations(&ctx).await?
        else {
            return Err("GameWave returned Unsupported".into());
        };

        assert_eq!(installed.len(), 1);
        assert_eq!(
            installed[0].external_id,
            "recompfyi-sciaschi-cbfd-recompiled"
        );
        assert_eq!(installed[0].size_bytes, Some(53_489_540));
        assert!(installed[0].last_played_at.is_some());
        assert_eq!(installed[0].discovery_source, "gamewave:library.json");
        Ok(())
    }
}
