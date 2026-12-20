pub mod leveldb;

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use chrono::{DateTime, NaiveDateTime, Utc};
use nexus_domain::{
    AuthStatus, CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, normalize_windows_path, validate_executable_path, validate_launch_args,
};
use serde::Deserialize;
use sqlx::Row;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use tempfile::TempDir;
use tracing::{debug, warn};

use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Minimal read-only projection of a Hydra 4.x/5.0 (Hydra Neo) LevelDB `!games!*` entry.
/// Explicitly omits download sources, repacks, magnets, torrents, and auth credentials.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Hydra4GameRecord {
    title: Option<String>,
    object_id: Option<String>,
    shop: Option<String>,
    executable_path: Option<String>,
    is_deleted: Option<bool>,
    play_time_in_milliseconds: Option<f64>,
    unsynced_delta_play_time_in_milliseconds: Option<f64>,
    last_time_played: Option<String>,
    file_size: Option<i64>,
    installed_size_in_bytes: Option<i64>,
    launch_options: Option<String>,
    custom_cover_image_url: Option<String>,
    custom_hero_image_url: Option<String>,
    custom_logo_image_url: Option<String>,
    library_hero_image_url: Option<String>,
    logo_image_url: Option<String>,
    added_to_library_at: Option<String>,
    platform: Option<String>,
}

/// Offline catalog metadata cached by Hydra 5.0 under `!gameShopCache!<shop>:<objectId>:<lang>`.
#[derive(Debug, Default, Deserialize)]
struct HydraShopCacheEntry {
    short_description: Option<String>,
    #[serde(default)]
    developers: Vec<String>,
    #[serde(default)]
    publishers: Vec<String>,
    release_date: Option<HydraShopReleaseDate>,
    #[serde(default)]
    genres: Vec<HydraShopGenre>,
    controller_support: Option<String>,
    #[serde(rename = "retroAchievementsGameId")]
    retro_achievements_game_id: Option<serde_json::Value>,
}

#[derive(Debug, Default, Deserialize)]
struct HydraShopReleaseDate {
    date: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct HydraShopGenre {
    description: Option<String>,
}

/// Ignored non-game helper executables when scanning a local Hydra games folder.
const IGNORED_EXE_SUBSTRINGS: &[&str] = &[
    "unins",
    "uninstall",
    "setup",
    "redist",
    "vcredist",
    "dxsetup",
    "crashhandler",
    "crashreport",
    "unitycrashhandler",
    "ue4prereq",
    "ueprereq",
];

#[derive(Debug, Clone, Default)]
pub struct HydraEnvironmentOverride {
    pub client_exe_path: Option<PathBuf>,
    pub leveldb_dir: Option<PathBuf>,
    pub hydra_db_path: Option<PathBuf>,
    pub extra_games_dir: Option<PathBuf>,
}

/// Read-only local organization adapter for Hydra Launcher.
/// Supports Hydra 4.x LevelDB (`%APPDATA%\hydralauncher\hydra-db`, authoritative when present)
/// with automatic fallback to legacy Hydra SQLite (`%APPDATA%\hydra\hydra.db`).
/// Strictly ethical scope: indexes ONLY active locally registered games (`EntitlementType::LocalUnmanaged`).
/// Never reads download sources, magnets, repacks, or auth tokens.
#[derive(Debug, Default)]
pub struct HydraProvider {
    override_env: Option<HydraEnvironmentOverride>,
}

impl HydraProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    pub fn with_override_for_tests(env: HydraEnvironmentOverride) -> Self {
        Self {
            override_env: Some(env),
        }
    }

    fn resolve_paths(
        &self,
    ) -> (
        ClientDetection,
        Option<PathBuf>,
        Option<PathBuf>,
        Option<PathBuf>,
    ) {
        if let Some(ref ov) = self.override_env {
            let detected = ov.client_exe_path.is_some()
                || ov.leveldb_dir.is_some()
                || ov.hydra_db_path.is_some()
                || ov.extra_games_dir.is_some();
            return (
                ClientDetection {
                    detected,
                    exe_path: ov
                        .client_exe_path
                        .as_ref()
                        .map(|p| p.to_string_lossy().to_string()),
                    version: None,
                    detection_source: detected.then(|| "test_override".to_string()),
                    notes: None,
                },
                ov.leveldb_dir.clone(),
                ov.hydra_db_path.clone(),
                ov.extra_games_dir.clone(),
            );
        }

        let mut exe_path: Option<PathBuf> = None;
        let mut sources = Vec::new();

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};

            let mut legacy_exe: Option<(PathBuf, String)> = None;
            for (root_name, hive) in [
                ("HKCU", RegKey::predef(HKEY_CURRENT_USER)),
                ("HKLM", RegKey::predef(HKEY_LOCAL_MACHINE)),
            ] {
                if exe_path.is_some() {
                    break;
                }
                let Ok(uninst) = hive.open_subkey_with_flags(
                    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
                    KEY_READ,
                ) else {
                    continue;
                };
                for sub_name in uninst.enum_keys().flatten() {
                    let Ok(sub) = uninst.open_subkey_with_flags(&sub_name, KEY_READ) else {
                        continue;
                    };
                    let display_name = sub
                        .get_value::<String, _>("DisplayName")
                        .unwrap_or_default();
                    let is_neo = display_name.eq_ignore_ascii_case("Hydra Neo");
                    let is_legacy = display_name.eq_ignore_ascii_case("Hydra")
                        || display_name.eq_ignore_ascii_case("Hydra Launcher");
                    if (is_neo || is_legacy)
                        && let Ok(icon_raw) = sub.get_value::<String, _>("DisplayIcon")
                    {
                        let cleaned = icon_raw
                            .split(',')
                            .next()
                            .unwrap_or("")
                            .trim()
                            .trim_matches('"');
                        let cand = PathBuf::from(cleaned);
                        if cand.is_file() {
                            let src = format!("registry:{root_name}\\Uninstall\\{sub_name}");
                            if is_neo {
                                exe_path = Some(cand);
                                sources.push(src);
                                break;
                            } else if legacy_exe.is_none() {
                                legacy_exe = Some((cand, src));
                            }
                        }
                    }
                }
            }
            if exe_path.is_none()
                && let Some((cand, src)) = legacy_exe
            {
                exe_path = Some(cand);
                sources.push(src);
            }
        }

        if exe_path.is_none() {
            for (env_var, rel) in [
                ("LOCALAPPDATA", "Programs\\Hydra Neo\\Hydra Neo.exe"),
                ("ProgramFiles", "Hydra Neo\\Hydra Neo.exe"),
                ("ProgramFiles", "Hydra\\Hydra.exe"),
                ("LOCALAPPDATA", "Programs\\Hydra\\Hydra.exe"),
            ] {
                if let Ok(base) = std::env::var(env_var) {
                    let cand = PathBuf::from(&base).join(rel);
                    if cand.is_file() {
                        exe_path = Some(cand);
                        sources.push(format!("env:{env_var}\\{rel}"));
                        break;
                    }
                }
            }
        }

        // Prefer Hydra 5.0 (Hydra Neo: `%APPDATA%\hydralauncher-native\hydra-db`)
        // over Hydra 4.x (`%APPDATA%\hydralauncher\hydra-db`) and legacy 2025 SQLite
        let leveldb_native = std::env::var("APPDATA")
            .ok()
            .map(|ad| {
                PathBuf::from(ad)
                    .join("hydralauncher-native")
                    .join("hydra-db")
            })
            .filter(|p| p.is_dir());

        let leveldb_legacy = if leveldb_native.is_none() {
            std::env::var("APPDATA")
                .ok()
                .map(|ad| PathBuf::from(ad).join("hydralauncher").join("hydra-db"))
                .filter(|p| p.is_dir())
        } else {
            None
        };

        let leveldb_dir = leveldb_native.or(leveldb_legacy);
        if let Some(ref ldb) = leveldb_dir {
            if ldb.to_string_lossy().contains("hydralauncher-native") {
                sources.push("leveldb5:%APPDATA%\\hydralauncher-native\\hydra-db".into());
            } else {
                sources.push("leveldb4:%APPDATA%\\hydralauncher\\hydra-db".into());
            }
        }

        let db_path = if leveldb_dir.is_none() {
            std::env::var("APPDATA")
                .ok()
                .map(|ad| PathBuf::from(ad).join("hydra").join("hydra.db"))
                .filter(|p| p.is_file())
        } else {
            None
        };

        if db_path.is_some() {
            sources.push("db:%APPDATA%\\hydra\\hydra.db".into());
        }

        let detected = !sources.is_empty();
        let detection = ClientDetection {
            detected,
            exe_path: exe_path.map(|p| p.to_string_lossy().to_string()),
            version: None,
            detection_source: detected.then(|| sources.join(" + ")),
            notes: Some(if detected {
                "Hydra Launcher detectado (somente organização local autorizada; fontes externas ignoradas)"
                    .into()
            } else {
                "Hydra Launcher não encontrado".into()
            }),
        };

        (detection, leveldb_dir, db_path, None)
    }

    fn parse_hydra_timestamp(raw: &str) -> Option<DateTime<Utc>> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return None;
        }
        if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
            return Some(dt.with_timezone(&Utc));
        }
        if let Ok(naive) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S") {
            return Some(naive.and_utc());
        }
        if let Ok(ms) = trimmed.parse::<i64>() {
            if ms > 10_000_000_000 {
                return DateTime::<Utc>::from_timestamp_millis(ms);
            }
            return DateTime::<Utc>::from_timestamp(ms, 0);
        }
        None
    }

    fn find_primary_exe_in_folder(folder: &Path) -> Option<PathBuf> {
        let entries = std::fs::read_dir(folder).ok()?;
        let folder_lower = folder
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();

        let mut candidates: Vec<(i32, PathBuf)> = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
                continue;
            };
            if !ext.eq_ignore_ascii_case("exe") {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            let stem_lower = stem.to_ascii_lowercase();
            if IGNORED_EXE_SUBSTRINGS
                .iter()
                .any(|bad| stem_lower.contains(bad))
            {
                continue;
            }
            let score = if stem_lower == folder_lower {
                100
            } else if folder_lower.contains(&stem_lower) || stem_lower.contains(&folder_lower) {
                70
            } else {
                10
            };
            candidates.push((score, path));
        }

        candidates.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        candidates.into_iter().next().map(|(_, p)| p)
    }

    async fn read_hydra_db_and_folders(
        &self,
        db_path: Option<&Path>,
        extra_dir: Option<&Path>,
        cancel: &tokio_util::sync::CancellationToken,
    ) -> Result<Vec<DiscoveredInstallation>, ProviderError> {
        let mut results = Vec::new();
        let mut seen_install_paths = HashSet::new();
        let mut seen_external_ids = HashSet::new();
        let mut folders_to_scan: Vec<PathBuf> = Vec::new();

        if let Some(extra) = extra_dir
            && extra.is_dir()
        {
            folders_to_scan.push(extra.to_path_buf());
        }

        if let Some(db_file) = db_path
            && db_file.is_file()
        {
            let tmp_dir = TempDir::new().map_err(|source| ProviderError::Io {
                provider: "hydra".into(),
                source,
            })?;
            let tmp_db = tmp_dir.path().join("hydra.db");
            std::fs::copy(db_file, &tmp_db).map_err(|source| ProviderError::Io {
                provider: "hydra".into(),
                source,
            })?;
            for suffix in ["-wal", "-shm"] {
                let sidecar = PathBuf::from(format!("{}{suffix}", db_file.display()));
                if sidecar.is_file() {
                    let dest = PathBuf::from(format!("{}{suffix}", tmp_db.display()));
                    let _ = std::fs::copy(&sidecar, &dest);
                }
            }

            let opts = SqliteConnectOptions::new()
                .filename(&tmp_db)
                .read_only(true);
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(opts)
                .await
                .map_err(|e| ProviderError::Parse {
                    path: db_file.to_string_lossy().to_string(),
                    reason: format!("falha ao abrir cópia somente leitura do hydra.db: {e}"),
                })?;

            // Read ONLY downloadsPath from user_preferences (never API tokens!)
            if let Ok(Some(dl_path)) = sqlx::query_scalar::<_, Option<String>>(
                "SELECT downloadsPath FROM user_preferences LIMIT 1",
            )
            .fetch_optional(&pool)
            .await
                && let Some(raw_dir) = dl_path.filter(|s| !s.trim().is_empty())
            {
                let pb = PathBuf::from(raw_dir.trim());
                if pb.is_dir() {
                    folders_to_scan.push(pb);
                }
            }

            // Read ONLY local organization fields from `game` table (explicitly omits `uri`, `repackId`, `downloader`, `shouldSeed`)
            let rows = sqlx::query(
                r#"
                SELECT
                    id,
                    objectID,
                    title,
                    executablePath,
                    playTimeInMilliseconds,
                    lastTimePlayed,
                    fileSize,
                    launchOptions
                FROM game
                WHERE COALESCE(isDeleted, 0) = 0
                "#,
            )
            .fetch_all(&pool)
            .await
            .unwrap_or_default();

            for r in rows {
                if cancel.is_cancelled() {
                    pool.close().await;
                    return Err(ProviderError::Cancelled {
                        provider: "hydra".into(),
                    });
                }

                let row_id: i64 = r.try_get("id").unwrap_or(0);
                let object_id: Option<String> = r.try_get("objectID").ok().flatten();
                let title: String = r.try_get::<String, _>("title").unwrap_or_default();
                let title = title.trim().to_string();
                if title.is_empty() {
                    continue;
                }

                let ext_id = object_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(|oid| format!("hydra-{oid}"))
                    .unwrap_or_else(|| format!("hydra-row-{row_id}"));

                if !seen_external_ids.insert(ext_id.clone()) {
                    continue;
                }

                let exe_raw: Option<String> = r.try_get("executablePath").ok().flatten();
                if let Some(raw_exe) = exe_raw.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    // Dynamically infer local Hydra root library directory (e.g. `D:\Hydra`)
                    // from the grandparent of registered executable paths — zero hardcoded paths.
                    let exe_pb = PathBuf::from(raw_exe);
                    if let Some(root_candidate) = exe_pb.parent().and_then(Path::parent)
                        && root_candidate.parent().is_some()
                        && root_candidate.is_dir()
                    {
                        let norm = normalize_windows_path(&root_candidate.to_string_lossy());
                        if !folders_to_scan
                            .iter()
                            .any(|d| normalize_windows_path(&d.to_string_lossy()) == norm)
                        {
                            folders_to_scan.push(root_candidate.to_path_buf());
                        }
                    }
                }
                let valid_exe = exe_raw
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .and_then(|p| validate_executable_path(p).ok())
                    .filter(|p| p.is_file());

                let playtime_ms: i64 = r
                    .try_get::<f64, _>("playTimeInMilliseconds")
                    .ok()
                    .map(|ms| ms.round() as i64)
                    .or_else(|| r.try_get::<i64, _>("playTimeInMilliseconds").ok())
                    .unwrap_or(0);
                let playtime_seconds = (playtime_ms >= 1000).then_some(playtime_ms / 1000);
                let file_size: i64 = r
                    .try_get::<i64, _>("fileSize")
                    .ok()
                    .or_else(|| {
                        r.try_get::<f64, _>("fileSize")
                            .ok()
                            .map(|v| v.round() as i64)
                    })
                    .unwrap_or(0);
                let last_played_raw: Option<String> = r.try_get("lastTimePlayed").ok().flatten();
                let last_played_at = last_played_raw
                    .as_deref()
                    .and_then(Self::parse_hydra_timestamp);
                let launch_opts_raw: Option<String> = r.try_get("launchOptions").ok().flatten();
                let allowed_args = launch_opts_raw
                    .as_deref()
                    .map(|s| s.split_whitespace().map(str::to_string).collect::<Vec<_>>())
                    .and_then(|v| validate_launch_args(&v).ok())
                    .unwrap_or_default();

                let (install_path, volume_root, install_state, launch_target) =
                    if let Some(exe_pb) = valid_exe {
                        let dir = exe_pb
                            .parent()
                            .map(|p| p.to_string_lossy().to_string())
                            .unwrap_or_default();
                        seen_install_paths.insert(normalize_windows_path(&dir));
                        let exe_str = exe_pb.to_string_lossy().to_string();
                        let proc_name = exe_pb
                            .file_name()
                            .and_then(|n| n.to_str())
                            .map(str::to_string);
                        (
                            dir.clone(),
                            extract_volume_root(&dir),
                            InstallState::Installed,
                            DiscoveredLaunchTarget {
                                target_kind: LaunchTargetKind::ValidatedExecutable,
                                target_value: exe_str,
                                working_dir: Some(dir),
                                allowed_args,
                                monitor_process_name: proc_name,
                            },
                        )
                    } else {
                        // Registered in Hydra DB without an active executable on disk
                        (
                            String::new(),
                            None,
                            InstallState::Uninstalled,
                            DiscoveredLaunchTarget {
                                target_kind: LaunchTargetKind::ValidatedExecutable,
                                target_value: String::new(),
                                working_dir: None,
                                allowed_args: vec![],
                                monitor_process_name: None,
                            },
                        )
                    };

                results.push(DiscoveredInstallation {
                    provider_id: "hydra".into(),
                    external_id: ext_id,
                    title,
                    game_kind: GameKind::Portable,
                    commercial_origin: Some("local_unmanaged".into()),
                    entitlement_type: EntitlementType::LocalUnmanaged,
                    install_path,
                    volume_root,
                    size_bytes: (install_state == InstallState::Installed && file_size > 0)
                        .then_some(file_size),
                    install_state,
                    discovery_source: "hydra_db:game".into(),
                    cover_local_path: None,
                    banner_local_path: None,
                    icon_local_path: None,
                    description: None,
                    developer: None,
                    publisher: None,
                    release_date: None,
                    genres: vec![],
                    playtime_seconds,
                    cross_platform_aliases: vec![],
                    last_played_at,
                    launch_target,
                    source_metadata_json: serde_json::json!({
                        "hydra_row_id": row_id,
                        "hydra_object_id": object_id,
                        "entitlement_note": "Organização local autorizada (não comprova licença comercial)",
                    })
                    .to_string(),
                });
            }

            pool.close().await;
        }

        // Scan local Hydra folders (e.g. `downloadsPath`) for standalone folders with a valid `.exe`
        for root_dir in folders_to_scan {
            let Ok(entries) = std::fs::read_dir(&root_dir) else {
                continue;
            };
            for entry in entries.flatten() {
                if cancel.is_cancelled() {
                    return Err(ProviderError::Cancelled {
                        provider: "hydra".into(),
                    });
                }
                let sub_dir = entry.path();
                if !sub_dir.is_dir() {
                    continue;
                }
                let dir_str = sub_dir.to_string_lossy().to_string();
                let norm_dir = normalize_windows_path(&dir_str);
                if seen_install_paths.contains(&norm_dir) {
                    continue;
                }
                let Some(exe_pb) = Self::find_primary_exe_in_folder(&sub_dir) else {
                    debug!(dir = %sub_dir.display(), "Subpasta Hydra sem executável primário");
                    continue;
                };
                if validate_executable_path(&exe_pb.to_string_lossy()).is_err() {
                    continue;
                }
                let Some(folder_name) = sub_dir.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                let ext_id = format!("hydra-dir-{}", folder_name.to_ascii_lowercase());
                if !seen_external_ids.insert(ext_id.clone()) {
                    continue;
                }
                seen_install_paths.insert(norm_dir);

                let exe_str = exe_pb.to_string_lossy().to_string();
                let proc_name = exe_pb
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(str::to_string);

                results.push(DiscoveredInstallation {
                    provider_id: "hydra".into(),
                    external_id: ext_id,
                    title: folder_name.trim().to_string(),
                    game_kind: GameKind::Portable,
                    commercial_origin: Some("local_unmanaged".into()),
                    entitlement_type: EntitlementType::LocalUnmanaged,
                    install_path: dir_str.clone(),
                    volume_root: extract_volume_root(&dir_str),
                    size_bytes: None,
                    install_state: InstallState::Installed,
                    discovery_source: format!("hydra_folder:{}", root_dir.display()),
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
                        target_kind: LaunchTargetKind::ValidatedExecutable,
                        target_value: exe_str,
                        working_dir: Some(dir_str),
                        allowed_args: vec![],
                        monitor_process_name: proc_name,
                    },
                    source_metadata_json: serde_json::json!({
                        "folder_name": folder_name,
                        "entitlement_note": "Pasta local organizada via Hydra (LocalUnmanaged)",
                    })
                    .to_string(),
                });
            }
        }

        Ok(results)
    }
    fn read_hydra4_leveldb(
        leveldb_dir: &Path,
        cancel: &tokio_util::sync::CancellationToken,
    ) -> Result<Vec<DiscoveredInstallation>, ProviderError> {
        let entries =
            leveldb::read_latest_prefix_values(leveldb_dir, b"!games!").map_err(|source| {
                ProviderError::Io {
                    provider: "hydra".into(),
                    source,
                }
            })?;

        // Offline catalog metadata cache (`!gameShopCache!<shop>:<objectId>:<lang>`),
        // pruned via SSTable Index Block so it reads in <5ms without decompressing `!repacks!`.
        let mut shop_cache: std::collections::HashMap<String, HydraShopCacheEntry> =
            std::collections::HashMap::new();
        if let Ok(cache_entries) =
            leveldb::read_latest_prefix_values(leveldb_dir, b"!gameShopCache!")
        {
            for (k, raw) in cache_entries {
                let Some(rest) = k.strip_prefix("!gameShopCache!") else {
                    continue;
                };
                // Key format: `<shop>:<objectId>:<lang>` (e.g. `steam:1030300:pt-BR`)
                let Some((base_key, lang)) = rest.rsplit_once(':') else {
                    continue;
                };
                let is_ptbr = lang.eq_ignore_ascii_case("pt-br") || lang.eq_ignore_ascii_case("pt");
                let norm_base = base_key.to_ascii_lowercase();
                if (is_ptbr || !shop_cache.contains_key(&norm_base))
                    && let Ok(parsed) = serde_json::from_slice::<HydraShopCacheEntry>(&raw)
                {
                    shop_cache.insert(norm_base, parsed);
                }
            }
        }

        let mut results = Vec::new();
        for (key, raw_bytes) in entries {
            if cancel.is_cancelled() {
                return Err(ProviderError::Cancelled {
                    provider: "hydra".into(),
                });
            }

            let Ok(rec) = serde_json::from_slice::<Hydra4GameRecord>(&raw_bytes) else {
                continue;
            };
            if rec.is_deleted.unwrap_or(false) {
                continue;
            }
            let Some(title) = rec
                .title
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
            else {
                continue;
            };

            let key_suffix = key.strip_prefix("!games!").unwrap_or(&key);
            let ext_id = format!("hydra4-{key_suffix}");

            let valid_exe = rec
                .executable_path
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .and_then(|p| validate_executable_path(p).ok())
                .filter(|p| p.is_file());

            let total_playtime_ms = rec.play_time_in_milliseconds.unwrap_or(0.0)
                + rec
                    .unsynced_delta_play_time_in_milliseconds
                    .unwrap_or(0.0)
                    .max(0.0);
            let playtime_seconds = (total_playtime_ms >= 1000.0)
                .then_some((total_playtime_ms / 1000.0).round() as i64);
            let last_played_at = rec
                .last_time_played
                .as_deref()
                .and_then(Self::parse_hydra_timestamp);
            let allowed_args = rec
                .launch_options
                .as_deref()
                .map(|s| s.split_whitespace().map(str::to_string).collect::<Vec<_>>())
                .and_then(|v| validate_launch_args(&v).ok())
                .unwrap_or_default();

            let (install_path, volume_root, install_state, launch_target) =
                if let Some(exe_pb) = valid_exe {
                    let dir = exe_pb
                        .parent()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or_default();
                    let exe_str = exe_pb.to_string_lossy().to_string();
                    let proc_name = exe_pb
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(str::to_string);
                    (
                        dir.clone(),
                        extract_volume_root(&dir),
                        InstallState::Installed,
                        DiscoveredLaunchTarget {
                            target_kind: LaunchTargetKind::ValidatedExecutable,
                            target_value: exe_str,
                            working_dir: Some(dir),
                            allowed_args,
                            monitor_process_name: proc_name,
                        },
                    )
                } else {
                    (
                        String::new(),
                        None,
                        InstallState::Uninstalled,
                        DiscoveredLaunchTarget {
                            target_kind: LaunchTargetKind::ValidatedExecutable,
                            target_value: String::new(),
                            working_dir: None,
                            allowed_args: vec![],
                            monitor_process_name: None,
                        },
                    )
                };

            let shop_meta = shop_cache.get(&key_suffix.to_ascii_lowercase());
            let description = shop_meta
                .and_then(|m| m.short_description.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let developer = shop_meta
                .and_then(|m| m.developers.first())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let publisher = shop_meta
                .and_then(|m| m.publishers.first())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let release_date = shop_meta
                .and_then(|m| m.release_date.as_ref())
                .and_then(|rd| rd.date.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let genres: Vec<String> = shop_meta
                .map(|m| {
                    m.genres
                        .iter()
                        .filter_map(|g| g.description.as_deref().map(str::trim))
                        .filter(|s| !s.is_empty())
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default();
            let controller_support = shop_meta
                .and_then(|m| m.controller_support.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let retro_achievements_id =
                shop_meta.and_then(|m| m.retro_achievements_game_id.clone());

            let size_bytes = rec
                .installed_size_in_bytes
                .or(rec.file_size)
                .filter(|&sz| install_state == InstallState::Installed && sz > 0);

            let cover_url = rec.custom_cover_image_url.clone();
            let banner_url = rec
                .custom_hero_image_url
                .clone()
                .or_else(|| rec.library_hero_image_url.clone());
            let logo_url = rec
                .custom_logo_image_url
                .clone()
                .or_else(|| rec.logo_image_url.clone());

            results.push(DiscoveredInstallation {
                provider_id: "hydra".into(),
                external_id: ext_id,
                title,
                game_kind: GameKind::Portable,
                commercial_origin: Some("local_unmanaged".into()),
                entitlement_type: EntitlementType::LocalUnmanaged,
                install_path,
                volume_root,
                size_bytes,
                install_state,
                discovery_source: "hydra5_leveldb:!games!".into(),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description,
                developer,
                publisher,
                release_date,
                genres,
                playtime_seconds,
                cross_platform_aliases: vec![],
                last_played_at,
                launch_target,
                source_metadata_json: serde_json::json!({
                    "hydra_key": key_suffix,
                    "hydra_object_id": rec.object_id,
                    "hydra_shop": rec.shop,
                    "hydra_platform": rec.platform,
                    "added_to_library_at": rec.added_to_library_at,
                    "controller_support": controller_support,
                    "retro_achievements_game_id": retro_achievements_id,
                    "hydra_cover_url": cover_url,
                    "hydra_banner_url": banner_url,
                    "hydra_logo_url": logo_url,
                    "entitlement_note": "Organização local autorizada (Hydra 5.0/4.x LevelDB — não comprova licença comercial)",
                })
                .to_string(),
            });
        }

        Ok(results)
    }

    async fn detect_client_inner(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<ClientDetection, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "hydra".into(),
            });
        }
        let (det, _, _, _) = self.resolve_paths();
        Ok(det)
    }
}

#[async_trait]
impl GameProvider for HydraProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "hydra".into(),
            display_name: "Hydra Launcher".into(),
            category: ProviderCategory::Specialized,
            adapter_version: "0.4.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("Suporte nativo ao Hydra 5.0 (Hydra Neo: %APPDATA%\\hydralauncher-native\\hydra-db) com fallback Hydra 4.x".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some("Organização local somente leitura do LevelDB Hydra 5.0/4.x com metadados !gameShopCache! (LocalUnmanaged)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some("Execução direta do executável local validado sem shell intermediário".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Playtime,
                    status: CapabilityStatus::Partial,
                    notes: Some("Leitura local de playTimeInMilliseconds registrado pelo Hydra".into()),
                },
            ],
        }
    }

    async fn detect_client(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<ClientDetection, ProviderError> {
        self.detect_client_inner(ctx).await
    }

    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "hydra".into(),
            });
        }
        let (_, leveldb_dir, db_path, extra_dir) = self.resolve_paths();

        // Hydra 4.x LevelDB is authoritative when present (never mixes with legacy 2025 SQLite!)
        if let Some(ref ldb) = leveldb_dir
            && ldb.is_dir()
        {
            return match Self::read_hydra4_leveldb(ldb, &ctx.cancel) {
                Ok(items) => Ok(OperationOutcome::Supported(items)),
                Err(err) => {
                    warn!(error = %err, "Falha ao ler LevelDB do Hydra 4.x");
                    Err(err)
                }
            };
        }

        if db_path.is_none() && extra_dir.is_none() {
            return Ok(OperationOutcome::Supported(Vec::new()));
        }
        match self
            .read_hydra_db_and_folders(db_path.as_deref(), extra_dir.as_deref(), &ctx.cancel)
            .await
        {
            Ok(items) => Ok(OperationOutcome::Supported(items)),
            Err(err) => {
                warn!(error = %err, "Falha ao ler biblioteca local do Hydra");
                Err(err)
            }
        }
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
    async fn reads_hydra_sqlite_and_local_folder_with_local_unmanaged_entitlement()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let db_path = dir.path().join("hydra.db");
        let games_root = dir.path().join("HydraGames");
        let game1_dir = games_root.join("Mega Man 8-Bit Deathmatch");
        let game2_dir = games_root.join("Standalone Indie");
        std::fs::create_dir_all(&game1_dir)?;
        std::fs::create_dir_all(&game2_dir)?;
        let exe1 = game1_dir.join("Mega Man 8-Bit Deathmatch.exe");
        let exe2 = game2_dir.join("Standalone Indie.exe");
        std::fs::write(&exe1, b"MZ")?;
        std::fs::write(&exe2, b"MZ")?;

        let opts = SqliteConnectOptions::new()
            .filename(&db_path)
            .create_if_missing(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(opts)
            .await?;
        sqlx::query("CREATE TABLE user_preferences (id INTEGER PRIMARY KEY, downloadsPath TEXT)")
            .execute(&pool)
            .await?;
        sqlx::query(
            "CREATE TABLE game (id INTEGER PRIMARY KEY, objectID TEXT, title TEXT, executablePath TEXT, playTimeInMilliseconds INTEGER, lastTimePlayed TEXT, fileSize INTEGER, isDeleted INTEGER, launchOptions TEXT)",
        )
        .execute(&pool)
        .await?;
        sqlx::query("INSERT INTO user_preferences VALUES (1, ?1)")
            .bind(games_root.to_string_lossy().to_string())
            .execute(&pool)
            .await?;
        sqlx::query("INSERT INTO game VALUES (1, '100', 'Mega Man 8-Bit Deathmatch', ?1, 7200000, '2026-01-10 12:00:00', 524288000, 0, NULL)")
            .bind(exe1.to_string_lossy().to_string())
            .execute(&pool)
            .await?;
        // Deleted row must be skipped
        sqlx::query(
            "INSERT INTO game VALUES (2, '200', 'Deleted Entry', NULL, 0, NULL, 0, 1, NULL)",
        )
        .execute(&pool)
        .await?;
        pool.close().await;

        let provider = HydraProvider::with_override_for_tests(HydraEnvironmentOverride {
            client_exe_path: Some(dir.path().join("Hydra.exe")),
            leveldb_dir: None,
            hydra_db_path: Some(db_path),
            extra_games_dir: None,
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("Hydra returned Unsupported".into());
        };

        assert_eq!(items.len(), 2);
        assert!(
            items
                .iter()
                .all(|i| i.entitlement_type == EntitlementType::LocalUnmanaged)
        );
        let mm = items
            .iter()
            .find(|i| i.title == "Mega Man 8-Bit Deathmatch")
            .ok_or("missing Mega Man")?;
        assert_eq!(mm.install_state, InstallState::Installed);
        assert_eq!(mm.playtime_seconds, Some(7200));
        assert!(items.iter().any(|i| i.title == "Standalone Indie"));
        Ok(())
    }
}
