use std::collections::HashMap;
use std::path::{Path, PathBuf};

use chrono::{DateTime, NaiveDateTime, Utc};
use serde::Deserialize;
use sqlx::Row;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use tempfile::TempDir;
use tokio_util::sync::CancellationToken;

use crate::ProviderError;

#[derive(Debug, Default, Deserialize)]
struct GalaxyTitlePiece {
    title: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct GalaxySummaryPiece {
    summary: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct GalaxyMetaPiece {
    #[serde(default)]
    developers: Vec<String>,
    #[serde(default)]
    publishers: Vec<String>,
    #[serde(default)]
    genres: Vec<String>,
    #[serde(rename = "releaseDate")]
    release_date: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
struct GalaxyAllReleasesPiece {
    #[serde(default)]
    releases: Vec<String>,
}

#[derive(Debug, Default)]
struct PiecesAcc {
    title: Option<String>,
    original_title: Option<String>,
    summary: Option<String>,
    developer: Option<String>,
    publisher: Option<String>,
    release_date: Option<String>,
    genres: Vec<String>,
    cross_platform_aliases: Vec<(String, String)>,
}

#[derive(Debug, Default)]
struct LocalArt {
    cover: Option<String>,
    banner: Option<String>,
    icon: Option<String>,
}

/// Owned game entry read safely (read-only temp copy) from GOG GALAXY's local `galaxy-2.0.db`
/// for a specific connected platform prefix (`origin`, `uplay`, etc.).
#[derive(Debug, Clone)]
pub struct GalaxyCachedGame {
    pub release_key: String,
    pub external_id: String,
    pub title: String,
    pub description: Option<String>,
    pub developer: Option<String>,
    pub publisher: Option<String>,
    pub release_date: Option<String>,
    pub genres: Vec<String>,
    pub playtime_seconds: Option<i64>,
    pub last_played_at: Option<DateTime<Utc>>,
    pub cover_local_path: Option<String>,
    pub banner_local_path: Option<String>,
    pub icon_local_path: Option<String>,
    pub cross_platform_aliases: Vec<(String, String)>,
}

/// Resolves the default Windows `%PROGRAMDATA%\GOG.com\Galaxy\storage\galaxy-2.0.db` and `webcache` paths.
pub fn default_galaxy_db_paths() -> Option<(PathBuf, Option<PathBuf>)> {
    let pd = std::env::var("PROGRAMDATA").ok()?;
    let root = PathBuf::from(pd).join("GOG.com").join("Galaxy");
    let db = root.join("storage").join("galaxy-2.0.db");
    if !db.is_file() {
        return None;
    }
    let wc = root.join("webcache");
    Some((db, wc.is_dir().then_some(wc)))
}

/// Safely copies `galaxy-2.0.db` to a temporary directory and reads owned non-DLC releases for
/// `platform` (e.g. `"origin"` for EA App, `"uplay"` for Ubisoft Connect) in read-only mode.
pub async fn read_galaxy_platform_entries(
    platform: &str,
    db_path: &Path,
    webcache_root: Option<&Path>,
    cancel: &CancellationToken,
) -> Result<Vec<GalaxyCachedGame>, ProviderError> {
    if !db_path.is_file() {
        return Ok(Vec::new());
    }
    if cancel.is_cancelled() {
        return Err(ProviderError::Cancelled {
            provider: platform.to_string(),
        });
    }

    let tmp_dir = TempDir::new().map_err(|source| ProviderError::Io {
        provider: platform.to_string(),
        source,
    })?;
    let tmp_db = tmp_dir.path().join("galaxy-2.0.db");
    std::fs::copy(db_path, &tmp_db).map_err(|source| ProviderError::Io {
        provider: platform.to_string(),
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

    let prefix = format!("{platform}_");
    let like_pattern = format!("{platform}_%");

    let release_rows = sqlx::query(
        r#"
        SELECT DISTINCT
            lr.releaseKey,
            COALESCE(rp.isDlc, 0) AS isDlc,
            COALESCE(rp.isVisibleInLibrary, 1) AS isVisible
        FROM LibraryReleases lr
        LEFT JOIN ReleaseProperties rp ON rp.releaseKey = lr.releaseKey
        WHERE lr.releaseKey LIKE ?1
        "#,
    )
    .bind(&like_pattern)
    .fetch_all(&pool)
    .await
    .unwrap_or_default();

    let mut keys = Vec::new();
    for r in release_rows {
        let rel_key: String = r.try_get("releaseKey").unwrap_or_default();
        let is_dlc: i64 = r.try_get("isDlc").unwrap_or(0);
        let is_visible: i64 = r.try_get("isVisible").unwrap_or(1);
        if is_dlc != 0 || is_visible == 0 {
            continue;
        }
        if let Some(ext_id) = rel_key.strip_prefix(&prefix)
            && !ext_id.trim().is_empty()
        {
            keys.push((rel_key.clone(), ext_id.trim().to_string()));
        }
    }

    if keys.is_empty() {
        pool.close().await;
        return Ok(Vec::new());
    }

    let mut pieces_by_key: HashMap<String, PiecesAcc> = HashMap::new();
    if let Ok(piece_rows) = sqlx::query(
        r#"
        SELECT gp.releaseKey, gpt.type AS pieceType, gp.value
        FROM GamePieces gp
        JOIN GamePieceTypes gpt ON gpt.id = gp.gamePieceTypeId
        WHERE gp.releaseKey LIKE ?1
          AND gpt.type IN ('title', 'originalTitle', 'meta', 'originalMeta', 'summary', 'allGameReleases')
        "#,
    )
    .bind(&like_pattern)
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
                    if let Ok(p) = serde_json::from_str::<GalaxyTitlePiece>(&value)
                        && let Some(t) = p.title.filter(|s| !s.trim().is_empty())
                    {
                        acc.title = Some(t.trim().to_string());
                    }
                }
                "originalTitle" => {
                    if let Ok(p) = serde_json::from_str::<GalaxyTitlePiece>(&value)
                        && let Some(t) = p.title.filter(|s| !s.trim().is_empty())
                    {
                        acc.original_title = Some(t.trim().to_string());
                    }
                }
                "summary" => {
                    if let Ok(p) = serde_json::from_str::<GalaxySummaryPiece>(&value)
                        && let Some(s) = p.summary.filter(|s| !s.trim().is_empty())
                    {
                        acc.summary = Some(s.trim().to_string());
                    }
                }
                "meta" | "originalMeta" => {
                    if let Ok(p) = serde_json::from_str::<GalaxyMetaPiece>(&value) {
                        if acc.developer.is_none() && !p.developers.is_empty() {
                            acc.developer = Some(p.developers.join(", "));
                        }
                        if acc.publisher.is_none() && !p.publishers.is_empty() {
                            acc.publisher = Some(p.publishers.join(", "));
                        }
                        if acc.genres.is_empty() && !p.genres.is_empty() {
                            acc.genres = p.genres;
                        }
                        if acc.release_date.is_none()
                            && let Some(ts) = p.release_date
                            && let Some(dt) = DateTime::<Utc>::from_timestamp(ts, 0)
                        {
                            acc.release_date = Some(dt.format("%Y-%m-%d").to_string());
                        }
                    }
                }
                "allGameReleases" => {
                    if let Ok(p) = serde_json::from_str::<GalaxyAllReleasesPiece>(&value) {
                        acc.cross_platform_aliases = parse_aliases(&p.releases);
                    }
                }
                _ => {}
            }
        }
    }

    let mut playtime_by_key: HashMap<String, i64> = HashMap::new();
    if let Ok(time_rows) = sqlx::query(
        "SELECT releaseKey, MAX(minutesInGame) AS mins FROM GameTimes WHERE releaseKey LIKE ?1 AND minutesInGame > 0 GROUP BY releaseKey",
    )
    .bind(&like_pattern)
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
        "SELECT gameReleaseKey, MAX(lastPlayedDate) AS lastDate FROM LastPlayedDates WHERE gameReleaseKey LIKE ?1 GROUP BY gameReleaseKey",
    )
    .bind(&like_pattern)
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

    let mut artwork_by_key: HashMap<String, LocalArt> = HashMap::new();
    if let Some(wc_root) = webcache_root
        && let Ok(wc_rows) = sqlx::query(
            r#"
            SELECT wc.releaseKey, CAST(wc.userId AS TEXT) AS uid, wcrt.type AS kind, wcr.filename
            FROM WebCache wc
            JOIN WebCacheResources wcr ON wcr.webCacheId = wc.id
            JOIN WebCacheResourceTypes wcrt ON wcrt.id = wcr.webCacheResourceTypeId
            WHERE wc.releaseKey LIKE ?1
            "#,
        )
        .bind(&like_pattern)
        .fetch_all(&pool)
        .await
    {
        for r in wc_rows {
            let rel_key: String = r.try_get("releaseKey").unwrap_or_default();
            let uid: String = r.try_get("uid").unwrap_or_default();
            let kind: String = r.try_get("kind").unwrap_or_default();
            let filename: String = r.try_get("filename").unwrap_or_default();
            let Some(product_id) = rel_key.strip_prefix(&prefix) else {
                continue;
            };

            // GOG Galaxy strips ':' from folder names on Windows (e.g. `DR:231812900` -> `DR231812900`)
            let sanitized_id = product_id.replace(':', "");
            let candidate = [product_id, sanitized_id.as_str()]
                .into_iter()
                .map(|dir_id| {
                    wc_root
                        .join(&uid)
                        .join(platform)
                        .join(dir_id)
                        .join(&filename)
                })
                .find(|p| p.is_file());

            if let Some(found) = candidate {
                let entry = artwork_by_key.entry(rel_key).or_default();
                let path_str = found.to_string_lossy().to_string();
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

    let mut out = Vec::with_capacity(keys.len());
    for (rel_key, ext_id) in keys {
        let pieces = pieces_by_key.remove(&rel_key).unwrap_or_default();
        let Some(title) = pieces
            .title
            .or(pieces.original_title)
            .filter(|s| !s.trim().is_empty())
        else {
            continue;
        };
        let art = artwork_by_key.remove(&rel_key).unwrap_or_default();
        out.push(GalaxyCachedGame {
            playtime_seconds: playtime_by_key.remove(&rel_key),
            last_played_at: last_played_by_key.remove(&rel_key),
            release_key: rel_key,
            external_id: ext_id,
            title,
            description: pieces.summary,
            developer: pieces.developer,
            publisher: pieces.publisher,
            release_date: pieces.release_date,
            genres: pieces.genres,
            cover_local_path: art.cover,
            banner_local_path: art.banner,
            icon_local_path: art.icon,
            cross_platform_aliases: pieces.cross_platform_aliases,
        });
    }

    Ok(out)
}

fn parse_aliases(releases: &[String]) -> Vec<(String, String)> {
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
            "gog" => aliases.push(("gog".into(), id.to_string())),
            "xboxone" => aliases.push(("xbox".into(), id.to_string())),
            "origin" => aliases.push(("ea".into(), id.to_string())),
            "uplay" => aliases.push(("ubisoft".into(), id.to_string())),
            _ => {}
        }
    }
    aliases
}
