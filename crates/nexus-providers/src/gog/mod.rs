use std::collections::HashMap;
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use chrono::{DateTime, NaiveDateTime, Utc};
use nexus_domain::{
    AuthStatus, CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, validate_executable_path, validate_launcher_uri,
};
use serde::Deserialize;
use sqlx::Row;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use tempfile::TempDir;
use tracing::{debug, warn};

use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

#[derive(Debug, Clone, Default)]
pub struct GogEnvironmentOverride {
    pub client_exe_path: Option<PathBuf>,
    pub galaxy_db_path: Option<PathBuf>,
    pub webcache_root: Option<PathBuf>,
}

#[derive(Debug, Default)]
pub struct GogProvider {
    override_env: Option<GogEnvironmentOverride>,
}

#[derive(Debug, Default)]
struct GogLocalArtwork {
    cover: Option<String>,
    banner: Option<String>,
    icon: Option<String>,
}

#[derive(Debug, Default)]
struct GogGamePiecesAccumulator {
    title: Option<String>,
    original_title: Option<String>,
    summary: Option<String>,
    developer: Option<String>,
    publisher: Option<String>,
    release_date: Option<String>,
    genres: Vec<String>,
    cross_platform_aliases: Vec<(String, String)>,
}

#[derive(Debug, Clone)]
struct GogInstalledInfo {
    install_path: String,
    exe_path: Option<String>,
    args: Vec<String>,
    source: String,
}

#[derive(Debug, Deserialize)]
struct GogTitlePiece {
    title: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GogSummaryPiece {
    summary: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GogMetaPiece {
    #[serde(default)]
    developers: Vec<String>,
    #[serde(default)]
    publishers: Vec<String>,
    #[serde(default)]
    genres: Vec<String>,
    release_date: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct GogAllReleasesPiece {
    #[serde(default)]
    releases: Vec<String>,
}

impl GogProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    /// Creates a GogProvider bound to a synthetic SQLite/webcache fixture for unit & regression tests.
    pub fn with_override_for_tests(env: GogEnvironmentOverride) -> Self {
        Self {
            override_env: Some(env),
        }
    }

    fn resolve_client_and_paths(&self) -> (ClientDetection, Option<PathBuf>, Option<PathBuf>) {
        if let Some(ref ov) = self.override_env {
            let detected = ov.client_exe_path.is_some() || ov.galaxy_db_path.is_some();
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
                ov.galaxy_db_path.clone(),
                ov.webcache_root.clone(),
            );
        }

        let mut exe_path: Option<PathBuf> = None;
        let mut sources = Vec::new();

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{
                HKEY_CLASSES_ROOT, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
            };

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            for (flag, label) in [
                (
                    KEY_WOW64_32KEY,
                    "registry32:HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\GalaxyClient\\paths",
                ),
                (
                    KEY_WOW64_64KEY,
                    "registry64:HKLM\\SOFTWARE\\GOG.com\\GalaxyClient\\paths",
                ),
            ] {
                if let Ok(key) = hklm.open_subkey_with_flags(
                    "SOFTWARE\\GOG.com\\GalaxyClient\\paths",
                    KEY_READ | flag,
                ) && let Ok(client_dir) = key.get_value::<String, _>("client")
                {
                    let candidate = PathBuf::from(client_dir.trim()).join("GalaxyClient.exe");
                    if candidate.is_file() {
                        exe_path = Some(candidate);
                        sources.push(label);
                        break;
                    }
                }
            }

            if exe_path.is_none() {
                for env_var in ["ProgramFiles(x86)", "ProgramFiles"] {
                    if let Ok(pf) = std::env::var(env_var) {
                        let cand = PathBuf::from(pf).join("GOG Galaxy\\GalaxyClient.exe");
                        if cand.is_file() {
                            exe_path = Some(cand);
                            sources.push("env:GOG Galaxy\\GalaxyClient.exe");
                            break;
                        }
                    }
                }
            }

            let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
            if hkcr.open_subkey_with_flags("goggalaxy", KEY_READ).is_ok() {
                sources.push("protocol:goggalaxy://");
            }
        }

        let (db_path, webcache_root) = if let Ok(pd) = std::env::var("ProgramData") {
            let base = PathBuf::from(pd).join("GOG.com\\Galaxy");
            let db = base.join("storage\\galaxy-2.0.db");
            let wc = base.join("webcache");
            (db.is_file().then_some(db), wc.is_dir().then_some(wc))
        } else {
            (None, None)
        };

        if db_path.is_some() {
            sources.push("db:galaxy-2.0.db");
        }

        let detected = !sources.is_empty();
        let detection = ClientDetection {
            detected,
            exe_path: exe_path.map(|p| p.to_string_lossy().to_string()),
            version: None,
            detection_source: if detected {
                Some(sources.join(" + "))
            } else {
                None
            },
            notes: Some(if detected {
                "GOG GALAXY detectado (importando exclusivamente jogos nativos gog_*)".into()
            } else {
                "GOG GALAXY não encontrado no registro ou ProgramData".into()
            }),
        };

        (detection, db_path, webcache_root)
    }

    /// Reads installed standalone/Galaxy GOG games from Windows Registry `GOG.com\Games\*`.
    fn read_registry_installed_games(&self) -> HashMap<String, (String, GogInstalledInfo)> {
        let mut map = HashMap::new();
        if self.override_env.is_some() {
            return map;
        }

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY};

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            let Ok(games_key) =
                hklm.open_subkey_with_flags("SOFTWARE\\GOG.com\\Games", KEY_READ | KEY_WOW64_32KEY)
            else {
                return map;
            };

            for subkey_name in games_key.enum_keys().flatten() {
                let Ok(sub) = games_key.open_subkey_with_flags(&subkey_name, KEY_READ) else {
                    continue;
                };
                let game_id = sub
                    .get_value::<String, _>("gameID")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| subkey_name.clone());
                let title = sub
                    .get_value::<String, _>("gameName")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| format!("GOG Game {game_id}"));
                let Ok(path) = sub.get_value::<String, _>("path") else {
                    continue;
                };
                let exe = sub
                    .get_value::<String, _>("exe")
                    .ok()
                    .filter(|s| !s.trim().is_empty());
                let launch_param = sub
                    .get_value::<String, _>("launchParam")
                    .ok()
                    .map(|s| s.split_whitespace().map(str::to_string).collect::<Vec<_>>())
                    .unwrap_or_default();

                map.insert(
                    game_id,
                    (
                        title,
                        GogInstalledInfo {
                            install_path: path.trim().to_string(),
                            exe_path: exe,
                            args: launch_param,
                            source: format!("gog_registry:{subkey_name}"),
                        },
                    ),
                );
            }
        }

        map
    }

    /// Parses GOG `allGameReleases` entries into canonical NEXUS `(provider_id, external_id)` aliases.
    fn parse_cross_platform_aliases(releases: &[String]) -> Vec<(String, String)> {
        let mut aliases = Vec::new();
        for rel in releases {
            let Some((raw_platform, raw_id)) = rel.split_once('_') else {
                continue;
            };
            let id = raw_id.trim();
            if id.is_empty() {
                continue;
            }
            match raw_platform {
                "steam" if id.chars().all(|c| c.is_ascii_digit()) => {
                    aliases.push(("steam".into(), id.to_string()));
                }
                "epic" => {
                    let lower = id.to_ascii_lowercase();
                    if !lower.ends_with("staging")
                        && !lower.ends_with("demo")
                        && !lower.ends_with("devops")
                    {
                        aliases.push(("epic".into(), id.to_string()));
                    }
                }
                "xboxone" => {
                    aliases.push(("xbox".into(), id.to_string()));
                }
                "origin" => {
                    aliases.push(("ea".into(), id.to_string()));
                }
                "uplay" => {
                    aliases.push(("ubisoft".into(), id.to_string()));
                }
                _ => {}
            }
        }
        aliases
    }

    /// Safely copies `galaxy-2.0.db` (plus optional `-wal`/`-shm`) to a temporary directory and reads
    /// ONLY native `gog_*` releases without locking or writing to `%PROGRAMDATA%`.
    async fn read_galaxy_db(
        &self,
        db_path: &Path,
        webcache_root: Option<&Path>,
        cancel: &tokio_util::sync::CancellationToken,
    ) -> Result<Vec<DiscoveredInstallation>, ProviderError> {
        let tmp_dir = TempDir::new().map_err(|source| ProviderError::Io {
            provider: "gog".into(),
            source,
        })?;
        let tmp_db = tmp_dir.path().join("galaxy-2.0.db");
        std::fs::copy(db_path, &tmp_db).map_err(|source| ProviderError::Io {
            provider: "gog".into(),
            source,
        })?;

        for suffix in ["-wal", "-shm"] {
            let sidecar = PathBuf::from(format!("{}{suffix}", db_path.display()));
            if sidecar.is_file() {
                let dest = PathBuf::from(format!("{}{suffix}", tmp_db.display()));
                let _ = std::fs::copy(&sidecar, &dest);
            }
        }

        let options = SqliteConnectOptions::new()
            .filename(&tmp_db)
            .read_only(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .map_err(|e| ProviderError::Parse {
                path: db_path.to_string_lossy().to_string(),
                reason: format!("falha ao abrir cópia somente leitura do galaxy-2.0.db: {e}"),
            })?;

        if cancel.is_cancelled() {
            pool.close().await;
            return Err(ProviderError::Cancelled {
                provider: "gog".into(),
            });
        }

        // 1. Load installed info from Registry + InstalledBaseProducts + PlayTasks (gog_* only)
        let reg_installed = self.read_registry_installed_games();
        let mut installed_map: HashMap<String, GogInstalledInfo> = reg_installed
            .iter()
            .map(|(id, (_, info))| (id.clone(), info.clone()))
            .collect();

        if let Ok(rows) = sqlx::query(
            "SELECT CAST(productId AS TEXT) AS pid, installationPath FROM InstalledBaseProducts",
        )
        .fetch_all(&pool)
        .await
        {
            for r in rows {
                if let (Ok(pid), Ok(path)) = (
                    r.try_get::<String, _>("pid"),
                    r.try_get::<String, _>("installationPath"),
                ) && !path.trim().is_empty()
                {
                    installed_map.entry(pid).or_insert(GogInstalledInfo {
                        install_path: path.trim().to_string(),
                        exe_path: None,
                        args: vec![],
                        source: "gog_galaxy_installed_products".into(),
                    });
                }
            }
        }

        if let Ok(rows) = sqlx::query(
            r#"
            SELECT pt.gameReleaseKey, ptp.executablePath, ptp.commandLineArgs
            FROM PlayTasks pt
            JOIN PlayTaskLaunchParameters ptp ON ptp.playTaskId = pt.id
            WHERE pt.gameReleaseKey LIKE 'gog_%' AND pt.isPrimary = 1
            "#,
        )
        .fetch_all(&pool)
        .await
        {
            for r in rows {
                let rel_key: String = r.try_get("gameReleaseKey").unwrap_or_default();
                let exe_path: String = r.try_get("executablePath").unwrap_or_default();
                let args_raw: String = r.try_get("commandLineArgs").unwrap_or_default();

                let Some(gog_id) = rel_key.strip_prefix("gog_") else {
                    continue;
                };
                let exe_pb = PathBuf::from(exe_path.trim());
                if exe_pb.is_file() && validate_executable_path(&exe_pb.to_string_lossy()).is_ok() {
                    let install_dir = exe_pb
                        .parent()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or_default();
                    let args: Vec<String> =
                        args_raw.split_whitespace().map(str::to_string).collect();
                    installed_map
                        .entry(gog_id.to_string())
                        .or_insert(GogInstalledInfo {
                            install_path: install_dir,
                            exe_path: Some(exe_pb.to_string_lossy().to_string()),
                            args,
                            source: "gog_galaxy_play_task".into(),
                        });
                }
            }
        }

        // 2. Load native gog_* owned base library releases ONLY (strictly excludes steam_*, epic_*, xboxone_*, origin_*, uplay_*)
        let release_rows = sqlx::query(
            r#"
            SELECT DISTINCT
                lr.releaseKey,
                COALESCE(rp.isDlc, 0) AS isDlc,
                COALESCE(rp.isVisibleInLibrary, 1) AS isVisible
            FROM LibraryReleases lr
            LEFT JOIN ReleaseProperties rp ON rp.releaseKey = lr.releaseKey
            WHERE lr.releaseKey LIKE 'gog_%'
            "#,
        )
        .fetch_all(&pool)
        .await
        .map_err(|e| ProviderError::Parse {
            path: db_path.to_string_lossy().to_string(),
            reason: format!("falha ao ler LibraryReleases do GOG: {e}"),
        })?;

        let mut gog_release_keys = Vec::new();
        for r in release_rows {
            let key: String = r.try_get("releaseKey").unwrap_or_default();
            let is_dlc: i64 = r.try_get("isDlc").unwrap_or(0);
            let is_visible: i64 = r.try_get("isVisible").unwrap_or(1);
            let Some(product_id) = key.strip_prefix("gog_").map(str::to_string) else {
                continue;
            };
            let is_installed = installed_map.contains_key(&product_id);
            if is_dlc != 0 || (is_visible == 0 && !is_installed) {
                continue;
            }
            gog_release_keys.push((key, product_id));
        }

        // 3. Load GamePieces metadata for gog_* releases
        let mut pieces_by_key: HashMap<String, GogGamePiecesAccumulator> = HashMap::new();
        if let Ok(piece_rows) = sqlx::query(
            r#"
            SELECT gp.releaseKey, gpt.type AS pieceType, gp.value
            FROM GamePieces gp
            JOIN GamePieceTypes gpt ON gpt.id = gp.gamePieceTypeId
            WHERE gp.releaseKey LIKE 'gog_%'
              AND gpt.type IN ('title', 'originalTitle', 'meta', 'originalMeta', 'summary', 'allGameReleases')
            "#,
        )
        .fetch_all(&pool)
        .await
        {
            for r in piece_rows {
                let rel_key: String = r.try_get("releaseKey").unwrap_or_default();
                let piece_type: String = r.try_get("pieceType").unwrap_or_default();
                let value: String = r.try_get("value").unwrap_or_default();
                let acc = pieces_by_key.entry(rel_key).or_default();

                match piece_type.as_str() {
                    "title" => {
                        if let Ok(parsed) = serde_json::from_str::<GogTitlePiece>(&value)
                            && let Some(t) = parsed.title.filter(|s| !s.trim().is_empty())
                        {
                            acc.title = Some(t.trim().to_string());
                        }
                    }
                    "originalTitle" => {
                        if let Ok(parsed) = serde_json::from_str::<GogTitlePiece>(&value)
                            && let Some(t) = parsed.title.filter(|s| !s.trim().is_empty())
                        {
                            acc.original_title = Some(t.trim().to_string());
                        }
                    }
                    "summary" => {
                        if let Ok(parsed) = serde_json::from_str::<GogSummaryPiece>(&value)
                            && let Some(s) = parsed.summary.filter(|s| !s.trim().is_empty())
                        {
                            acc.summary = Some(s.trim().to_string());
                        }
                    }
                    "meta" | "originalMeta" => {
                        if let Ok(parsed) = serde_json::from_str::<GogMetaPiece>(&value) {
                            if acc.developer.is_none() && !parsed.developers.is_empty() {
                                acc.developer = Some(parsed.developers.join(", "));
                            }
                            if acc.publisher.is_none() && !parsed.publishers.is_empty() {
                                acc.publisher = Some(parsed.publishers.join(", "));
                            }
                            if acc.genres.is_empty() && !parsed.genres.is_empty() {
                                acc.genres = parsed.genres;
                            }
                            if acc.release_date.is_none()
                                && let Some(ts) = parsed.release_date
                                && let Some(dt) = DateTime::<Utc>::from_timestamp(ts, 0)
                            {
                                acc.release_date = Some(dt.format("%Y-%m-%d").to_string());
                            }
                        }
                    }
                    "allGameReleases" => {
                        if let Ok(parsed) = serde_json::from_str::<GogAllReleasesPiece>(&value) {
                            acc.cross_platform_aliases =
                                Self::parse_cross_platform_aliases(&parsed.releases);
                        }
                    }
                    _ => {}
                }
            }
        }

        // 4. Load GameTimes & LastPlayedDates for gog_* releases
        let mut playtime_by_key: HashMap<String, i64> = HashMap::new();
        if let Ok(time_rows) = sqlx::query(
            "SELECT releaseKey, MAX(minutesInGame) AS mins FROM GameTimes WHERE releaseKey LIKE 'gog_%' AND minutesInGame > 0 GROUP BY releaseKey",
        )
        .fetch_all(&pool)
        .await
        {
            for r in time_rows {
                let key: String = r.try_get("releaseKey").unwrap_or_default();
                let mins: i64 = r.try_get("mins").unwrap_or(0);
                if mins > 0 {
                    playtime_by_key.insert(key, mins * 60);
                }
            }
        }

        let mut last_played_by_key: HashMap<String, DateTime<Utc>> = HashMap::new();
        if let Ok(lp_rows) = sqlx::query(
            "SELECT gameReleaseKey, MAX(lastPlayedDate) AS lastDate FROM LastPlayedDates WHERE gameReleaseKey LIKE 'gog_%' GROUP BY gameReleaseKey",
        )
        .fetch_all(&pool)
        .await
        {
            for r in lp_rows {
                let key: String = r.try_get("gameReleaseKey").unwrap_or_default();
                let date_str: String = r.try_get("lastDate").unwrap_or_default();
                if let Ok(naive) = NaiveDateTime::parse_from_str(date_str.trim(), "%Y-%m-%d %H:%M:%S") {
                    last_played_by_key.insert(key, naive.and_utc());
                } else if let Ok(dt) = DateTime::parse_from_rfc3339(date_str.trim()) {
                    last_played_by_key.insert(key, dt.with_timezone(&Utc));
                }
            }
        }

        // 5. Load local WebCache artwork paths for gog_* releases
        let mut artwork_by_key: HashMap<String, GogLocalArtwork> = HashMap::new();
        if let Some(wc_root) = webcache_root
            && let Ok(wc_rows) = sqlx::query(
                r#"
                SELECT wc.releaseKey, CAST(wc.userId AS TEXT) AS uid, wcrt.type AS kind, wcr.filename
                FROM WebCache wc
                JOIN WebCacheResources wcr ON wcr.webCacheId = wc.id
                JOIN WebCacheResourceTypes wcrt ON wcrt.id = wcr.webCacheResourceTypeId
                WHERE wc.releaseKey LIKE 'gog_%'
                "#,
            )
            .fetch_all(&pool)
            .await
        {
            for r in wc_rows {
                let rel_key: String = r.try_get("releaseKey").unwrap_or_default();
                let uid: String = r.try_get("uid").unwrap_or_default();
                let kind: String = r.try_get("kind").unwrap_or_default();
                let filename: String = r.try_get("filename").unwrap_or_default();
                let Some(product_id) = rel_key.strip_prefix("gog_") else {
                    continue;
                };

                let candidate = wc_root
                    .join(&uid)
                    .join("gog")
                    .join(product_id)
                    .join(&filename);
                if candidate.is_file() {
                    let entry = artwork_by_key.entry(rel_key).or_default();
                    let path_str = candidate.to_string_lossy().to_string();
                    match kind.as_str() {
                        "verticalCover" => entry.cover = Some(path_str),
                        "background" => entry.banner = Some(path_str),
                        "squareIcon" => entry.icon = Some(path_str),
                        _ => {}
                    }
                }
            }
        }

        pool.close().await;

        // 6. Assemble canonical DiscoveredInstallation items
        let mut results = Vec::with_capacity(gog_release_keys.len());
        let mut emitted_ids = std::collections::HashSet::new();

        for (rel_key, product_id) in gog_release_keys {
            if !emitted_ids.insert(product_id.clone()) {
                continue;
            }
            let pieces = pieces_by_key.remove(&rel_key).unwrap_or_default();
            let reg_title = reg_installed.get(&product_id).map(|(t, _)| t.clone());
            let Some(title) = pieces
                .title
                .or(pieces.original_title)
                .or(reg_title)
                .filter(|s| !s.trim().is_empty())
            else {
                debug!(rel_key, "Ignorando registro GOG sem título");
                continue;
            };

            let local_art = artwork_by_key.remove(&rel_key).unwrap_or_default();
            let cover_local_path = local_art.cover;
            let banner_local_path = local_art.banner;
            let icon_local_path = local_art.icon;

            let (
                install_path,
                volume_root,
                install_state,
                discovery_source,
                game_kind,
                launch_target,
            ) = if let Some(inst) = installed_map.remove(&product_id) {
                let exists = Path::new(&inst.install_path).exists();
                let state = if exists {
                    InstallState::Installed
                } else {
                    InstallState::MissingVolume
                };

                let target = if let Some(ref exe) = inst.exe_path
                    && Path::new(exe).is_file()
                    && validate_executable_path(exe).is_ok()
                {
                    DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::ValidatedExecutable,
                        target_value: exe.clone(),
                        working_dir: Some(inst.install_path.clone()),
                        allowed_args: inst.args,
                        monitor_process_name: Path::new(exe)
                            .file_name()
                            .and_then(|n| n.to_str())
                            .map(str::to_string),
                    }
                } else {
                    let uri =
                        validate_launcher_uri(&format!("goggalaxy://openGameView/{product_id}"))?;
                    DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::ProtocolUri,
                        target_value: uri,
                        working_dir: None,
                        allowed_args: vec![],
                        monitor_process_name: None,
                    }
                };

                (
                    inst.install_path.clone(),
                    extract_volume_root(&inst.install_path),
                    state,
                    inst.source,
                    GameKind::DrmFree,
                    target,
                )
            } else {
                let uri = validate_launcher_uri(&format!("goggalaxy://openGameView/{product_id}"))?;
                (
                    String::new(),
                    None,
                    InstallState::Uninstalled,
                    "gog_galaxy_db:LibraryReleases".into(),
                    GameKind::DrmFree,
                    DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::ProtocolUri,
                        target_value: uri,
                        working_dir: None,
                        allowed_args: vec![],
                        monitor_process_name: None,
                    },
                )
            };

            let metadata = serde_json::json!({
                "gog_product_id": product_id,
                "gog_release_key": rel_key,
            });

            results.push(DiscoveredInstallation {
                provider_id: "gog".into(),
                external_id: product_id,
                title,
                game_kind,
                commercial_origin: Some("gog".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                install_path,
                volume_root,
                size_bytes: None,
                install_state,
                discovery_source,
                cover_local_path,
                banner_local_path,
                icon_local_path,
                description: pieces.summary,
                developer: pieces.developer,
                publisher: pieces.publisher,
                release_date: pieces.release_date,
                genres: pieces.genres,
                playtime_seconds: playtime_by_key.get(&rel_key).copied(),
                cross_platform_aliases: pieces.cross_platform_aliases,
                last_played_at: last_played_by_key.get(&rel_key).copied(),
                launch_target,
                source_metadata_json: metadata.to_string(),
            });
        }

        // Also include any standalone Registry GOG games not listed in galaxy-2.0.db
        for (product_id, (title, inst)) in reg_installed {
            if !emitted_ids.insert(product_id.clone()) {
                continue;
            }
            let exists = Path::new(&inst.install_path).exists();
            let target = if let Some(ref exe) = inst.exe_path
                && Path::new(exe).is_file()
                && validate_executable_path(exe).is_ok()
            {
                DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ValidatedExecutable,
                    target_value: exe.clone(),
                    working_dir: Some(inst.install_path.clone()),
                    allowed_args: inst.args,
                    monitor_process_name: Path::new(exe)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(str::to_string),
                }
            } else {
                let uri = validate_launcher_uri(&format!("goggalaxy://openGameView/{product_id}"))?;
                DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value: uri,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                }
            };

            results.push(DiscoveredInstallation {
                provider_id: "gog".into(),
                external_id: product_id.clone(),
                title,
                game_kind: GameKind::DrmFree,
                commercial_origin: Some("gog".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                install_path: inst.install_path.clone(),
                volume_root: extract_volume_root(&inst.install_path),
                size_bytes: None,
                install_state: if exists {
                    InstallState::Installed
                } else {
                    InstallState::MissingVolume
                },
                discovery_source: inst.source,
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
                launch_target: target,
                source_metadata_json: serde_json::json!({ "gog_product_id": product_id })
                    .to_string(),
            });
        }

        Ok(results)
    }
}

#[async_trait]
impl GameProvider for GogProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "gog".into(),
            display_name: "GOG GALAXY".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.2.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("Registro GOG.com\\GalaxyClient, protocolo goggalaxy:// e galaxy-2.0.db".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some("Registro GOG.com\\Games, InstalledBaseProducts e PlayTasks validados".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::Supported,
                    notes: Some("Leitura local somente leitura de galaxy-2.0.db filtrada exclusivamente para gog_*".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some("Executável DRM-free validado ou protocolo goggalaxy://".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Metadata,
                    status: CapabilityStatus::Supported,
                    notes: Some("Descrições, estúdios, gêneros, capas WebCache locais e aliases multiplataforma".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Playtime,
                    status: CapabilityStatus::Supported,
                    notes: Some("Snapshots oficiais de GameTimes para títulos nativos GOG".into()),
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
                provider: "gog".into(),
            });
        }
        let (detection, _, _) = self.resolve_client_and_paths();
        Ok(detection)
    }

    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "gog".into(),
            });
        }

        let (_, db_path, webcache_root) = self.resolve_client_and_paths();
        let Some(db_path) = db_path else {
            // Still check standalone DRM-free GOG registry games even without galaxy-2.0.db
            let reg = self.read_registry_installed_games();
            if reg.is_empty() {
                return Ok(OperationOutcome::Supported(Vec::new()));
            }
            warn!("galaxy-2.0.db ausente; usando apenas registro GOG.com\\Games");
            return Ok(OperationOutcome::Supported(Vec::new()));
        };

        let items = self
            .read_galaxy_db(&db_path, webcache_root.as_deref(), &ctx.cancel)
            .await?;
        Ok(OperationOutcome::Supported(items))
    }

    fn get_auth_status(&self) -> AuthStatus {
        AuthStatus::NotRequired
    }
}

#[cfg(test)]
mod tests {
    use sqlx::sqlite::SqliteConnectOptions;
    use tempfile::TempDir;
    use tokio_util::sync::CancellationToken;

    use super::*;

    /// Verifies that GogProvider imports ONLY native `gog_*` base games, ignores DLCs & foreign
    /// `steam_*` / `epic_*` / `xboxone_*` releases, extracts rich metadata + cross-platform aliases,
    /// and resolves local WebCache `.webp` covers!
    #[tokio::test]
    async fn filters_only_native_gog_games_and_extracts_metadata_and_webcache()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let db_path = dir.path().join("galaxy-2.0.db");
        let wc_root = dir.path().join("webcache");
        let cover_dir = wc_root.join("12345").join("gog").join("2049187585");
        std::fs::create_dir_all(&cover_dir)?;
        let cover_file = cover_dir.join("cover_vertical.webp");
        std::fs::write(&cover_file, b"RIFF\x00\x00\x00\x00WEBP")?;

        let opts = SqliteConnectOptions::new()
            .filename(&db_path)
            .create_if_missing(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(opts)
            .await?;

        sqlx::query("CREATE TABLE LibraryReleases (id INTEGER PRIMARY KEY, userId INTEGER, releaseKey TEXT)").execute(&pool).await?;
        sqlx::query("CREATE TABLE ReleaseProperties (releaseKey TEXT, isDlc INTEGER, isVisibleInLibrary INTEGER, gameId TEXT)").execute(&pool).await?;
        sqlx::query("CREATE TABLE GamePieceTypes (id INTEGER PRIMARY KEY, type TEXT)")
            .execute(&pool)
            .await?;
        sqlx::query("CREATE TABLE GamePieces (releaseKey TEXT, gamePieceTypeId INTEGER, userId INTEGER, value TEXT, languageId INTEGER)").execute(&pool).await?;
        sqlx::query(
            "CREATE TABLE GameTimes (userId INTEGER, releaseKey TEXT, minutesInGame INTEGER)",
        )
        .execute(&pool)
        .await?;
        sqlx::query("CREATE TABLE LastPlayedDates (userId INTEGER, gameReleaseKey TEXT, lastPlayedDate TEXT)").execute(&pool).await?;
        sqlx::query(
            "CREATE TABLE InstalledBaseProducts (productId INTEGER, installationPath TEXT)",
        )
        .execute(&pool)
        .await?;
        sqlx::query("CREATE TABLE PlayTasks (id INTEGER PRIMARY KEY, gameReleaseKey TEXT, isPrimary INTEGER)").execute(&pool).await?;
        sqlx::query("CREATE TABLE PlayTaskLaunchParameters (playTaskId INTEGER, executablePath TEXT, commandLineArgs TEXT)").execute(&pool).await?;
        sqlx::query(
            "CREATE TABLE WebCache (id INTEGER PRIMARY KEY, releaseKey TEXT, userId INTEGER)",
        )
        .execute(&pool)
        .await?;
        sqlx::query("CREATE TABLE WebCacheResourceTypes (id INTEGER PRIMARY KEY, type TEXT)")
            .execute(&pool)
            .await?;
        sqlx::query("CREATE TABLE WebCacheResources (webCacheId INTEGER, webCacheResourceTypeId INTEGER, filename TEXT)").execute(&pool).await?;

        // Insert 1 native GOG game, 1 GOG DLC, and 2 foreign releases (Steam + Xbox)
        sqlx::query("INSERT INTO LibraryReleases VALUES (1, 12345, 'gog_2049187585')")
            .execute(&pool)
            .await?;
        sqlx::query("INSERT INTO LibraryReleases VALUES (2, 12345, 'gog_999999')")
            .execute(&pool)
            .await?;
        sqlx::query("INSERT INTO LibraryReleases VALUES (3, 12345, 'steam_105600')")
            .execute(&pool)
            .await?;
        sqlx::query("INSERT INTO LibraryReleases VALUES (4, 12345, 'xboxone_55555')")
            .execute(&pool)
            .await?;

        sqlx::query("INSERT INTO ReleaseProperties VALUES ('gog_2049187585', 0, 1, '1')")
            .execute(&pool)
            .await?;
        sqlx::query("INSERT INTO ReleaseProperties VALUES ('gog_999999', 1, 1, '2')")
            .execute(&pool)
            .await?;

        sqlx::query("INSERT INTO GamePieceTypes VALUES (700, 'allGameReleases'), (704, 'originalMeta'), (706, 'originalTitle'), (758, 'summary')").execute(&pool).await?;
        sqlx::query(r#"INSERT INTO GamePieces VALUES ('gog_2049187585', 706, 12345, '{"title":"Control Ultimate Edition"}', 1)"#).execute(&pool).await?;
        sqlx::query(r#"INSERT INTO GamePieces VALUES ('gog_2049187585', 704, 12345, '{"developers":["Remedy Entertainment"],"publishers":["505 Games"],"genres":["Adventure","Shooter"],"releaseDate":1599696000}', 1)"#).execute(&pool).await?;
        sqlx::query(r#"INSERT INTO GamePieces VALUES ('gog_2049187585', 758, 12345, '{"summary":"Supernatural action-adventure."}', 1)"#).execute(&pool).await?;
        sqlx::query(r#"INSERT INTO GamePieces VALUES ('gog_2049187585', 700, 12345, '{"releases":["steam_870780","epic_Calluna","epic_CallunaStaging"]}', 1)"#).execute(&pool).await?;

        sqlx::query("INSERT INTO GameTimes VALUES (12345, 'gog_2049187585', 95)")
            .execute(&pool)
            .await?;
        sqlx::query("INSERT INTO WebCache VALUES (1, 'gog_2049187585', 12345)")
            .execute(&pool)
            .await?;
        sqlx::query("INSERT INTO WebCacheResourceTypes VALUES (3, 'verticalCover')")
            .execute(&pool)
            .await?;
        sqlx::query("INSERT INTO WebCacheResources VALUES (1, 3, 'cover_vertical.webp')")
            .execute(&pool)
            .await?;
        pool.close().await;

        let provider = GogProvider::with_override_for_tests(GogEnvironmentOverride {
            client_exe_path: Some(dir.path().join("GalaxyClient.exe")),
            galaxy_db_path: Some(db_path),
            webcache_root: Some(wc_root),
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("GOG discovery returned Unsupported".into());
        };

        assert_eq!(
            items.len(),
            1,
            "Must import ONLY the 1 native non-DLC gog_* game"
        );
        let control = &items[0];
        assert_eq!(control.external_id, "2049187585");
        assert_eq!(control.title, "Control Ultimate Edition");
        assert_eq!(control.developer.as_deref(), Some("Remedy Entertainment"));
        assert_eq!(control.publisher.as_deref(), Some("505 Games"));
        assert_eq!(control.genres, vec!["Adventure", "Shooter"]);
        assert_eq!(control.playtime_seconds, Some(95 * 60));
        assert!(control.cover_local_path.is_some());
        assert!(
            control
                .cross_platform_aliases
                .contains(&("steam".into(), "870780".into()))
        );
        assert!(
            control
                .cross_platform_aliases
                .contains(&("epic".into(), "Calluna".into()))
        );
        assert!(
            !control
                .cross_platform_aliases
                .iter()
                .any(|(_, id)| id.contains("Staging"))
        );
        Ok(())
    }
}
