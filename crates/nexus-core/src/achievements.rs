use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, NaiveDateTime, Utc};
use nexus_database::NexusDatabase;
use nexus_domain::{
    AchievementSource, AchievementSyncProgressEvent, AchievementSyncSummary,
    UpsertAchievementRecord,
};
use nexus_providers::SteamProvider;
use reqwest::Client;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use sqlx::Row;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use tempfile::TempDir;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;
use tracing::{debug, info, warn};
use uuid::Uuid;

use crate::CoreError;
use crate::auth::AuthService;
use crate::events::EventSink;

const STEAM_KEYRING_SERVICE: &str = "com.nexus.gaminghub.steam";
const STEAM_KEYRING_ACCOUNT: &str = "web_api_key";
const STEAM_ID_PREF_KEY: &str = "steam_web_api_steam_id";

const STEAM_PLAYER_ACHIEVEMENTS_URL: &str =
    "https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/";
const STEAM_SCHEMA_FOR_GAME_URL: &str =
    "https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/";
const STEAM_GLOBAL_PERCENTAGES_URL: &str =
    "https://api.steampowered.com/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/";
const GOG_GAMEPLAY_ACHIEVEMENTS_BASE: &str = "https://gameplay.gog.com/clients";

fn steam_scope(steam_id: &str) -> String {
    format!("{:x}", Sha256::digest(steam_id.as_bytes()))
}

#[derive(Clone, Copy)]
enum SteamCooldown {
    Empty,
    Unavailable,
    Private,
    Transient,
}

impl SteamCooldown {
    fn policy(self, app_id: &str) -> (&str, &'static str, i64) {
        match self {
            Self::Empty => (app_id, "empty", 7 * 86400),
            Self::Unavailable => (app_id, "unavailable", 86400),
            Self::Private => ("", "private", 6 * 3600),
            Self::Transient => (app_id, "transient", 1800),
        }
    }
}

#[derive(Debug, Deserialize)]
struct SteamPlayerAchievementsEnvelope {
    playerstats: Option<SteamPlayerStats>,
}

#[derive(Debug, Deserialize)]
struct SteamPlayerStats {
    #[serde(default)]
    success: bool,
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    achievements: Vec<SteamPlayerAchievement>,
}

#[derive(Debug, Deserialize)]
struct SteamPlayerAchievement {
    apiname: String,
    #[serde(default)]
    achieved: i64,
    #[serde(default)]
    unlocktime: i64,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SteamSchemaEnvelope {
    game: Option<SteamSchemaGame>,
}

#[derive(Debug, Deserialize)]
struct SteamSchemaGame {
    #[serde(rename = "availableGameStats")]
    available_game_stats: Option<SteamAvailableGameStats>,
}

#[derive(Debug, Deserialize)]
struct SteamAvailableGameStats {
    #[serde(default)]
    achievements: Vec<SteamSchemaAchievement>,
}

#[derive(Debug, Deserialize)]
struct SteamSchemaAchievement {
    name: String,
    #[serde(rename = "displayName", default)]
    display_name: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    hidden: i64,
    #[serde(default)]
    icon: Option<String>,
    #[serde(default)]
    icongray: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SteamGlobalPercentagesEnvelope {
    achievementpercentages: Option<SteamGlobalPercentagesInner>,
}

#[derive(Debug, Deserialize)]
struct SteamGlobalPercentagesInner {
    #[serde(default)]
    achievements: Vec<SteamGlobalAchievementPercent>,
}

#[derive(Debug, Deserialize)]
struct SteamGlobalAchievementPercent {
    name: String,
    #[serde(default, deserialize_with = "deserialize_f64_or_string")]
    percent: f64,
}

#[derive(Debug, Deserialize)]
struct GogGameplayAchievementsResponse {
    #[serde(default)]
    items: Vec<GogGameplayAchievementItem>,
}

#[derive(Debug, Deserialize)]
struct GogGameplayAchievementItem {
    #[serde(default)]
    achievement_id: Option<String>,
    #[serde(default)]
    achievement_key: Option<String>,
    #[serde(default = "default_true")]
    visible: bool,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    image_url_unlocked: Option<String>,
    #[serde(default)]
    image_url_locked: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_f64_or_string")]
    rarity: Option<f64>,
    #[serde(default)]
    date_unlocked: Option<String>,
}

const fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct XboxAsyncCacheTitleMapping {
    data: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct XboxNativeAchievementItem {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    gamerscore: Option<i64>,
    #[serde(default)]
    is_secret: bool,
    #[serde(default)]
    is_unlocked: bool,
    #[serde(default)]
    description: Option<XboxAchievementDescription>,
    #[serde(default)]
    image_url: Option<String>,
    #[serde(default)]
    time_unlocked: Option<String>,
    #[serde(default)]
    rarity: Option<XboxAchievementRarity>,
}

#[derive(Debug, Deserialize)]
struct XboxAchievementDescription {
    #[serde(default)]
    locked: Option<String>,
    #[serde(default)]
    unlocked: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct XboxAchievementRarity {
    #[serde(default, deserialize_with = "deserialize_opt_f64_or_string")]
    current_percentage: Option<f64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HydraAchievementDef {
    #[serde(default)]
    name: String,
    #[serde(default)]
    display_name: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    hidden: bool,
    #[serde(default)]
    icon: Option<String>,
    #[serde(default)]
    icongray: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HydraUnlockedAchievement {
    #[serde(default)]
    name: String,
    #[serde(default)]
    unlock_time: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HydraLevelDbAchievementDoc {
    #[serde(default)]
    achievements: Vec<HydraAchievementDef>,
    #[serde(default)]
    unlocked_achievements: Vec<HydraUnlockedAchievement>,
}

fn deserialize_f64_or_string<'de, D>(deserializer: D) -> Result<f64, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let val = serde_json::Value::deserialize(deserializer)?;
    match val {
        serde_json::Value::Number(n) => Ok(n.as_f64().unwrap_or(0.0)),
        serde_json::Value::String(s) => Ok(s.trim().parse::<f64>().unwrap_or(0.0)),
        _ => Ok(0.0),
    }
}

fn deserialize_opt_f64_or_string<'de, D>(deserializer: D) -> Result<Option<f64>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let val = serde_json::Value::deserialize(deserializer)?;
    match val {
        serde_json::Value::Number(n) => Ok(n.as_f64()),
        serde_json::Value::String(s) => Ok(s.trim().parse::<f64>().ok()),
        _ => Ok(None),
    }
}

#[derive(Debug, Clone)]
struct LocalizedAchMeta {
    name: String,
    description: Option<String>,
    score: u8,
}

#[derive(Debug, Clone)]
struct UserAchProgress {
    is_unlocked: bool,
    unlocked_at: Option<DateTime<Utc>>,
}

#[derive(Clone)]
pub struct AchievementService {
    db: NexusDatabase,
    http: Client,
}

impl AchievementService {
    pub fn new(db: NexusDatabase) -> Result<Self, CoreError> {
        let http = Client::builder()
            .timeout(Duration::from_secs(20))
            .user_agent(concat!("NEXUS-Gaming-Hub/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| {
                CoreError::Config(format!(
                    "falha ao inicializar cliente HTTP de conquistas: {e}"
                ))
            })?;
        Ok(Self { db, http })
    }

    /// Resolves `%PROGRAMDATA%\GOG.com\Galaxy\storage\galaxy-2.0.db` dynamically (zero hardcoded paths).
    pub fn locate_galaxy_db() -> Option<PathBuf> {
        let program_data = std::env::var_os("PROGRAMDATA")?;
        let candidate = PathBuf::from(program_data)
            .join("GOG.com")
            .join("Galaxy")
            .join("storage")
            .join("galaxy-2.0.db");
        candidate.is_file().then_some(candidate)
    }

    /// Imports offline achievements from the local GOG Galaxy 2.0 cache (`galaxy-2.0.db`)
    /// using a safe read-only temporary copy (never locks or modifies Galaxy's database).
    pub async fn sync_galaxy_local_achievements(
        &self,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let Some(db_path) = Self::locate_galaxy_db() else {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: Some(
                    "Banco local do GOG Galaxy (galaxy-2.0.db) não encontrado neste PC.".into(),
                ),
            });
        };

        self.sync_galaxy_achievements_from_path(&db_path).await
    }

    /// Reads achievements from a specific `galaxy-2.0.db` path (also used by automated tests).
    pub async fn sync_galaxy_achievements_from_path(
        &self,
        galaxy_db_path: &Path,
    ) -> Result<AchievementSyncSummary, CoreError> {
        if !galaxy_db_path.is_file() {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: Some("Arquivo galaxy-2.0.db indisponível.".into()),
            });
        }

        let temp_dir = TempDir::new()?;
        let temp_db = temp_dir.path().join("galaxy-2.0.db");
        std::fs::copy(galaxy_db_path, &temp_db)?;

        for suffix in ["-wal", "-shm"] {
            let sidecar_src = PathBuf::from(format!("{}{suffix}", galaxy_db_path.display()));
            if sidecar_src.is_file() {
                let sidecar_dst = PathBuf::from(format!("{}{suffix}", temp_db.display()));
                let _ = std::fs::copy(&sidecar_src, &sidecar_dst);
            }
        }

        let options = SqliteConnectOptions::new()
            .filename(&temp_db)
            .read_only(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .map_err(|e| {
                CoreError::Config(format!("falha ao abrir cópia de galaxy-2.0.db: {e}"))
            })?;

        // Ensure the expected tables exist in this Galaxy DB version
        let ach_table_exists: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'Achievements'",
        )
        .fetch_one(&pool)
        .await
        .unwrap_or(0);

        if ach_table_exists == 0 {
            pool.close().await;
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: Some(
                    "Tabela Achievements ausente neste cache local do GOG Galaxy.".into(),
                ),
            });
        }

        let game_map = self.db.list_provider_game_id_map().await?;
        if game_map.is_empty() {
            pool.close().await;
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        // 1. Load localized names/descriptions (pick highest priority localized entry per key)
        let mut localized: HashMap<(String, String), LocalizedAchMeta> = HashMap::new();
        if let Ok(rows) = sqlx::query(
            "SELECT gameReleaseKey, apikey, name, description, isLocalized FROM LocalizedAchievements",
        )
        .fetch_all(&pool)
        .await
        {
            for r in rows {
                let rel_key: String = r.try_get("gameReleaseKey").unwrap_or_default();
                let api_key: String = r.try_get("apikey").unwrap_or_default();
                let name: String = r
                    .try_get::<Option<String>, _>("name")
                    .ok()
                    .flatten()
                    .unwrap_or_default()
                    .trim()
                    .to_string();
                let desc = r
                    .try_get::<Option<String>, _>("description")
                    .ok()
                    .flatten()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                let is_localized: i64 = r.try_get("isLocalized").unwrap_or(0);

                if rel_key.is_empty() || api_key.is_empty() || name.is_empty() {
                    continue;
                }

                let score = (if is_localized != 0 { 2 } else { 1 })
                    + if desc.is_some() { 1 } else { 0 };
                let map_key = (rel_key, api_key);
                let should_replace = localized
                    .get(&map_key)
                    .is_none_or(|prev| score > prev.score);
                if should_replace {
                    localized.insert(
                        map_key,
                        LocalizedAchMeta {
                            name,
                            description: desc,
                            score,
                        },
                    );
                }
            }
        }

        // 2. Load user unlock progress
        let mut user_progress: HashMap<(String, String), UserAchProgress> = HashMap::new();
        if let Ok(rows) = sqlx::query(
            "SELECT gameReleaseKey, apikey, unlockTime, isUnlocked FROM UserAchievements",
        )
        .fetch_all(&pool)
        .await
        {
            for r in rows {
                let rel_key: String = r.try_get("gameReleaseKey").unwrap_or_default();
                let api_key: String = r.try_get("apikey").unwrap_or_default();
                if rel_key.is_empty() || api_key.is_empty() {
                    continue;
                }
                let is_unlocked = r.try_get::<i64, _>("isUnlocked").unwrap_or(0) != 0;
                let unlocked_at = extract_galaxy_timestamp(&r, "unlockTime");

                let map_key = (rel_key, api_key);
                let entry = user_progress.entry(map_key).or_insert(UserAchProgress {
                    is_unlocked: false,
                    unlocked_at: None,
                });
                if is_unlocked {
                    entry.is_unlocked = true;
                }
                if entry.unlocked_at.is_none() && unlocked_at.is_some() {
                    entry.unlocked_at = unlocked_at;
                }
            }
        }

        // 3. Read main Achievements catalog and match against games in NEXUS DB
        let ach_rows = sqlx::query(
            r#"
            SELECT gameReleaseKey, apikey, imageUnlockedUrl, imageLockedUrl, isVisible, rarity
            FROM Achievements
            "#,
        )
        .fetch_all(&pool)
        .await
        .map_err(|e| CoreError::Config(format!("falha ao ler tabela Achievements: {e}")))?;

        pool.close().await;

        let mut records = Vec::new();
        let mut synced_games = HashSet::new();
        let mut unlocked_found = 0usize;

        for r in ach_rows {
            let rel_key: String = r.try_get("gameReleaseKey").unwrap_or_default();
            let api_key: String = r.try_get("apikey").unwrap_or_default();
            if rel_key.is_empty() || api_key.is_empty() {
                continue;
            }

            let Some((provider_id, external_id)) = parse_galaxy_release_key(&rel_key) else {
                continue;
            };
            let Some(&game_id) = game_map.get(&(provider_id.clone(), external_id.clone())) else {
                continue;
            };

            let lookup_key = (rel_key, api_key.clone());
            let loc = localized.get(&lookup_key);
            let name = loc
                .map(|l| l.name.clone())
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| api_key.clone());
            let description = loc.and_then(|l| l.description.clone());

            let prog = user_progress.get(&lookup_key);
            let is_unlocked = prog.is_some_and(|p| p.is_unlocked);
            let unlocked_at = prog.and_then(|p| p.unlocked_at);
            if is_unlocked {
                unlocked_found += 1;
            }

            let is_visible: i64 = r.try_get("isVisible").unwrap_or(1);
            let rarity_raw: Option<f64> = r.try_get("rarity").ok().flatten();
            let rarity_percent = rarity_raw.filter(|v| v.is_finite() && *v > 0.0 && *v <= 100.0);

            let icon_unlocked_url = r
                .try_get::<Option<String>, _>("imageUnlockedUrl")
                .ok()
                .flatten()
                .map(|s| s.trim().to_string())
                .filter(|s| s.starts_with("https://") || s.starts_with("http://"));
            let icon_locked_url = r
                .try_get::<Option<String>, _>("imageLockedUrl")
                .ok()
                .flatten()
                .map(|s| s.trim().to_string())
                .filter(|s| s.starts_with("https://") || s.starts_with("http://"));

            synced_games.insert(game_id);
            records.push(UpsertAchievementRecord {
                game_id,
                provider_id,
                external_game_id: external_id,
                api_key,
                name,
                description,
                icon_unlocked_url,
                icon_locked_url,
                is_hidden: is_visible == 0,
                is_unlocked,
                unlocked_at,
                rarity_percent,
                source: AchievementSource::OfficialGalaxyCache,
            });
        }

        let mut total_upserted = 0usize;
        for chunk in records.chunks(500) {
            crate::background::checkpoint().await;
            total_upserted += self.db.upsert_achievements_batch(chunk).await?;
        }

        info!(
            games_synced = synced_games.len(),
            achievements_upserted = total_upserted,
            unlocked_found,
            "Importação offline de conquistas do cache GOG Galaxy concluída"
        );

        Ok(AchievementSyncSummary {
            games_synced: synced_games.len(),
            achievements_upserted: total_upserted,
            unlocked_found,
            warning: None,
        })
    }

    /// Syncs official achievements for a single Steam game using the user's Steam Web API Key.
    pub async fn sync_steam_game_achievements(
        &self,
        game_id: Uuid,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let Some(app_id) = self.db.get_steam_app_id_for_game(game_id).await? else {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: Some("Este jogo não possui vínculo com a Steam.".into()),
            });
        };

        let Some((api_key, steam_id)) = self.load_steam_credentials().await? else {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: Some(
                    "Configure sua Steam Web API Key em Integrações para sincronizar conquistas oficiais da Steam."
                        .into(),
                ),
            });
        };

        self.sync_single_steam_app(game_id, &app_id, &api_key, &steam_id)
            .await
    }

    /// Syncs official Steam achievements across the Steam library using bounded concurrency (`6` parallel
    /// workers), retry on HTTP `429`/`5xx`, live progress events, and clean cancellation.
    /// When `only_unsynced_played` is `false`, syncs **ALL** non-hidden Steam games in the library.
    pub async fn sync_steam_library_achievements(
        &self,
        only_unsynced_played: bool,
        events: Arc<dyn EventSink>,
        cancel: CancellationToken,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let Some((api_key, steam_id)) = self.load_steam_credentials().await? else {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: Some(
                    "Steam Web API Key não configurada — apenas o cache offline do GOG Galaxy foi usado."
                        .into(),
                ),
            });
        };

        let targets = self
            .db
            .list_steam_games_for_achievement_sync(
                None,
                only_unsynced_played,
                &steam_scope(&steam_id),
            )
            .await?;
        let total = targets.len();
        if total == 0 {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        events.emit_achievement_sync_progress(AchievementSyncProgressEvent {
            processed: 0,
            total,
            games_with_achievements: 0,
            achievements_upserted: 0,
            unlocked_found: 0,
            current_game_title: targets.first().map(|(_, _, t)| t.clone()),
            done: false,
            cancelled: false,
        });

        let sem = Arc::new(Semaphore::new(crate::background::concurrency(6)));
        let api_key = Arc::new(api_key);
        let steam_id = Arc::new(steam_id);
        let mut join_set = JoinSet::new();

        for (game_id, app_id, title) in targets {
            let svc = self.clone();
            let sem_clone = Arc::clone(&sem);
            let key_clone = Arc::clone(&api_key);
            let sid_clone = Arc::clone(&steam_id);
            let token = cancel.clone();

            join_set.spawn(crate::background::inherit(async move {
                let permit = tokio::select! {
                    _ = token.cancelled() => return (title, None),
                    p = sem_clone.acquire_owned() => match p {
                        Ok(p) => p,
                        Err(_) => return (title, None),
                    }
                };
                if !crate::background::proceed(&token).await {
                    drop(permit);
                    return (title, None);
                }
                let res = svc
                    .sync_single_steam_app_with_retry(
                        game_id, &app_id, &key_clone, &sid_clone, &token,
                    )
                    .await;
                drop(permit);
                (title, Some(res))
            }));
        }

        let mut processed = 0usize;
        let mut games_synced = 0usize;
        let mut achievements_upserted = 0usize;
        let mut unlocked_found = 0usize;
        let mut last_warning: Option<String> = None;

        while let Some(joined) = join_set.join_next().await {
            let Ok((title, maybe_res)) = joined else {
                continue;
            };
            let Some(res_outer) = maybe_res else {
                continue;
            };
            processed += 1;
            match res_outer {
                Ok(res) => {
                    games_synced += res.games_synced;
                    achievements_upserted += res.achievements_upserted;
                    unlocked_found += res.unlocked_found;
                    if let Some(w) = res.warning
                        && w.contains("privado")
                    {
                        last_warning = Some(w);
                        cancel.cancel();
                    }
                }
                Err(err) => {
                    debug!(title = %title, error = %err, "Falha ao sincronizar conquistas Steam do jogo");
                }
            }

            events.emit_achievement_sync_progress(AchievementSyncProgressEvent {
                processed,
                total,
                games_with_achievements: games_synced,
                achievements_upserted,
                unlocked_found,
                current_game_title: Some(title),
                done: false,
                cancelled: cancel.is_cancelled(),
            });
        }

        let was_cancelled = cancel.is_cancelled() && last_warning.is_none();
        events.emit_achievement_sync_progress(AchievementSyncProgressEvent {
            processed,
            total,
            games_with_achievements: games_synced,
            achievements_upserted,
            unlocked_found,
            current_game_title: None,
            done: true,
            cancelled: was_cancelled,
        });

        info!(
            processed,
            total,
            games_synced,
            achievements_upserted,
            unlocked_found,
            cancelled = was_cancelled,
            "Sincronização completa de conquistas Steam concluída"
        );

        Ok(AchievementSyncSummary {
            games_synced,
            achievements_upserted,
            unlocked_found,
            warning: last_warning.or_else(|| {
                was_cancelled.then(|| {
                    format!("Sincronização cancelada após {processed}/{total} jogos Steam.")
                })
            }),
        })
    }

    /// Resolves `%LOCALAPPDATA%\Packages\Microsoft.GamingApp_8wekyb3d8bbwe\LocalState\AsyncCache.db` dynamically.
    pub fn locate_xbox_async_cache_db() -> Option<PathBuf> {
        let local_app_data = std::env::var_os("LOCALAPPDATA")?;
        let candidate = PathBuf::from(local_app_data)
            .join("Packages")
            .join("Microsoft.GamingApp_8wekyb3d8bbwe")
            .join("LocalState")
            .join("AsyncCache.db");
        candidate.is_file().then_some(candidate)
    }

    /// Resolves Hydra 5.0 (Hydra Neo: `%APPDATA%\hydralauncher-native\hydra-db`) with fallback
    /// to Hydra 4.x (`%APPDATA%\hydralauncher\hydra-db`) and legacy SQLite (`%APPDATA%\hydra\hydra.db`).
    pub fn locate_hydra_achievement_sources() -> (Option<PathBuf>, Option<PathBuf>) {
        let Some(app_data) = std::env::var_os("APPDATA") else {
            return (None, None);
        };
        let base = PathBuf::from(app_data);
        let leveldb_v5 = base.join("hydralauncher-native").join("hydra-db");
        let leveldb_v4 = base.join("hydralauncher").join("hydra-db");
        let leveldb = if leveldb_v5.is_dir() {
            Some(leveldb_v5)
        } else if leveldb_v4.is_dir() {
            Some(leveldb_v4)
        } else {
            None
        };
        let sqlite = base.join("hydra").join("hydra.db");
        (leveldb, sqlite.is_file().then_some(sqlite))
    }

    /// Imports official Xbox Live achievements directly from the native Microsoft Xbox App
    /// (`AsyncCache.db`, `scope = 'achievements'` + `product_altid_titleid`) in `pt-BR` with Gamerscore.
    pub async fn sync_xbox_local_achievements(&self) -> Result<AchievementSyncSummary, CoreError> {
        let Some(db_path) = Self::locate_xbox_async_cache_db() else {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        };
        self.sync_xbox_achievements_from_path(&db_path).await
    }

    pub async fn sync_xbox_achievements_from_path(
        &self,
        async_cache_path: &Path,
    ) -> Result<AchievementSyncSummary, CoreError> {
        if !async_cache_path.is_file() {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        let temp_dir = TempDir::new()?;
        let temp_db = temp_dir.path().join("AsyncCache.db");
        std::fs::copy(async_cache_path, &temp_db)?;
        for suffix in ["-wal", "-shm"] {
            let sidecar_src = PathBuf::from(format!("{}{suffix}", async_cache_path.display()));
            if sidecar_src.is_file() {
                let sidecar_dst = PathBuf::from(format!("{}{suffix}", temp_db.display()));
                let _ = std::fs::copy(&sidecar_src, &sidecar_dst);
            }
        }

        let options = SqliteConnectOptions::new()
            .filename(&temp_db)
            .read_only(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .map_err(|e| CoreError::Config(format!("falha ao abrir AsyncCache.db do Xbox: {e}")))?;

        let table_exists: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'AsyncCache'",
        )
        .fetch_one(&pool)
        .await
        .unwrap_or(0);
        if table_exists == 0 {
            pool.close().await;
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        let game_map = self.db.list_provider_game_id_map().await?;
        if game_map.is_empty() {
            pool.close().await;
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        // Case-insensitive lookup for Xbox external IDs (both numeric TitleIds and StoreIds)
        let mut xbox_id_map: HashMap<String, Uuid> = HashMap::new();
        for ((prov, ext), gid) in &game_map {
            if prov == "xbox" {
                xbox_id_map.insert(ext.to_ascii_uppercase(), *gid);
            }
        }

        // Map numeric TitleId -> StoreId from `scope = 'product_altid_titleid'`
        let mut title_to_store: HashMap<String, String> = HashMap::new();
        if let Ok(rows) =
            sqlx::query("SELECT key, value FROM AsyncCache WHERE scope = 'product_altid_titleid'")
                .fetch_all(&pool)
                .await
        {
            for r in rows {
                let key: String = r.try_get("key").unwrap_or_default();
                let val: String = r.try_get("value").unwrap_or_default();
                if let Ok(parsed) = serde_json::from_str::<XboxAsyncCacheTitleMapping>(&val)
                    && let Some(store_id) = parsed.data
                {
                    let clean_key = key.trim().to_ascii_uppercase();
                    let clean_store = store_id.trim().to_ascii_uppercase();
                    if !clean_key.is_empty() && !clean_store.is_empty() {
                        title_to_store.insert(clean_key, clean_store);
                    }
                }
            }
        }

        let ach_rows = sqlx::query(
            "SELECT key, value FROM AsyncCache WHERE scope = 'achievements' AND length(value) > 4",
        )
        .fetch_all(&pool)
        .await
        .unwrap_or_default();

        pool.close().await;

        let mut records = Vec::new();
        let mut synced_games = HashSet::new();
        let mut unlocked_found = 0usize;

        for r in ach_rows {
            let key: String = r.try_get("key").unwrap_or_default();
            let val: String = r.try_get("value").unwrap_or_default();
            let Some(title_id) = key.rsplit('_').next().map(str::trim) else {
                continue;
            };
            if title_id.is_empty() {
                continue;
            }
            let title_id_upper = title_id.to_ascii_uppercase();
            let game_id = xbox_id_map.get(&title_id_upper).copied().or_else(|| {
                title_to_store
                    .get(&title_id_upper)
                    .and_then(|store_id| xbox_id_map.get(store_id).copied())
            });
            let Some(game_id) = game_id else {
                continue;
            };

            let Ok(items) = serde_json::from_str::<Vec<XboxNativeAchievementItem>>(&val) else {
                continue;
            };
            if items.is_empty() {
                continue;
            }

            synced_games.insert(game_id);
            for item in items {
                let api_key = item.id.trim().to_string();
                let name = item.name.trim().to_string();
                if api_key.is_empty() || name.is_empty() {
                    continue;
                }
                if item.is_unlocked {
                    unlocked_found += 1;
                }

                let raw_desc = item.description.and_then(|d| {
                    if item.is_unlocked {
                        d.unlocked.or(d.locked)
                    } else {
                        d.locked.or(d.unlocked)
                    }
                });
                let desc_clean = raw_desc
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                let description = match (item.gamerscore.filter(|&g| g > 0), desc_clean) {
                    (Some(g), Some(d)) => Some(format!("{g} G · {d}")),
                    (Some(g), None) => Some(format!("{g} G")),
                    (None, d) => d,
                };

                let unlocked_at = if item.is_unlocked {
                    item.time_unlocked
                        .as_deref()
                        .and_then(parse_flexible_datetime)
                } else {
                    None
                };

                let rarity_percent = item
                    .rarity
                    .and_then(|r| r.current_percentage)
                    .filter(|v| v.is_finite() && *v > 0.0 && *v <= 100.0);

                let icon_url = item
                    .image_url
                    .map(|s| s.trim().to_string())
                    .filter(|s| s.starts_with("https://") || s.starts_with("http://"));

                records.push(UpsertAchievementRecord {
                    game_id,
                    provider_id: "xbox".into(),
                    external_game_id: title_id.to_string(),
                    api_key,
                    name,
                    description,
                    icon_unlocked_url: icon_url.clone(),
                    icon_locked_url: icon_url,
                    is_hidden: item.is_secret,
                    is_unlocked: item.is_unlocked,
                    unlocked_at,
                    rarity_percent,
                    source: AchievementSource::OfficialXboxCache,
                });
            }
        }

        let mut total_upserted = 0usize;
        for chunk in records.chunks(500) {
            crate::background::checkpoint().await;
            total_upserted += self.db.upsert_achievements_batch(chunk).await?;
        }

        info!(
            games_synced = synced_games.len(),
            achievements_upserted = total_upserted,
            unlocked_found,
            "Importação de conquistas oficiais do Xbox App (AsyncCache.db) concluída"
        );

        Ok(AchievementSyncSummary {
            games_synced: synced_games.len(),
            achievements_upserted: total_upserted,
            unlocked_found,
            warning: None,
        })
    }

    /// Reads local Hydra Launcher achievements (LevelDB `!gameAchievements!` + legacy SQLite `game_achievement`)
    /// STRICTLY for local games already registered in NEXUS under `provider_id = "hydra"`,
    /// always labeled as `AchievementSource::ThirdPartyHydra` (never mixed with official achievements).
    pub async fn sync_hydra_local_achievements(&self) -> Result<AchievementSyncSummary, CoreError> {
        let (leveldb_dir, sqlite_path) = Self::locate_hydra_achievement_sources();
        self.sync_hydra_achievements_from_paths(leveldb_dir.as_deref(), sqlite_path.as_deref())
            .await
    }

    pub async fn sync_hydra_achievements_from_paths(
        &self,
        leveldb_dir: Option<&Path>,
        sqlite_path: Option<&Path>,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let hydra_games = self.db.list_hydra_games_for_achievement_sync().await?;
        if hydra_games.is_empty() {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        // Map `(shop, object_id)` and `object_id` -> `(game_id, external_id)`
        let mut by_shop_oid: HashMap<(String, String), (Uuid, String)> = HashMap::new();
        let mut by_oid: HashMap<String, (Uuid, String)> = HashMap::new();
        for (game_id, ext_id, meta_json) in hydra_games {
            if let Some(meta_raw) = meta_json
                && let Ok(val) = serde_json::from_str::<serde_json::Value>(&meta_raw)
            {
                let shop = val
                    .get("hydra_shop")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_ascii_lowercase());
                let oid = val
                    .get("hydra_object_id")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string());
                if let Some(oid_str) = oid
                    && !oid_str.is_empty()
                {
                    if let Some(shop_str) = shop {
                        by_shop_oid.insert((shop_str, oid_str.clone()), (game_id, ext_id.clone()));
                    }
                    by_oid.insert(oid_str, (game_id, ext_id.clone()));
                }
            }
            // Fallback parsing from `hydra4-steam:949230` or `steam:949230`
            let stripped = ext_id.strip_prefix("hydra4-").unwrap_or(&ext_id);
            if let Some((shop, oid)) = stripped.split_once(':') {
                by_shop_oid.insert(
                    (shop.to_ascii_lowercase(), oid.to_string()),
                    (game_id, ext_id.clone()),
                );
                by_oid.insert(oid.to_string(), (game_id, ext_id.clone()));
            }
        }

        let mut records = Vec::new();
        let mut synced_games = HashSet::new();
        let mut unlocked_found = 0usize;

        // 1. Hydra 4.x LevelDB (`!gameAchievements!`)
        if let Some(ldb_dir) = leveldb_dir
            && ldb_dir.is_dir()
            && let Ok(entries) = nexus_providers::hydra::leveldb::read_latest_prefix_values(
                ldb_dir,
                b"!gameAchievements!",
            )
        {
            for (full_key, raw_bytes) in entries {
                let suffix = full_key
                    .strip_prefix("!gameAchievements!")
                    .unwrap_or(&full_key)
                    .trim();
                let target = if let Some((shop, oid)) = suffix.split_once(':') {
                    by_shop_oid
                        .get(&(shop.to_ascii_lowercase(), oid.to_string()))
                        .or_else(|| by_oid.get(oid))
                } else {
                    by_oid.get(suffix)
                };
                let Some((game_id, ext_id)) = target else {
                    continue;
                };
                let Ok(doc) = serde_json::from_slice::<HydraLevelDbAchievementDoc>(&raw_bytes)
                else {
                    continue;
                };
                collect_hydra_records(
                    *game_id,
                    ext_id,
                    &doc.achievements,
                    &doc.unlocked_achievements,
                    &mut records,
                    &mut synced_games,
                    &mut unlocked_found,
                );
            }
        }

        // 2. Legacy Hydra SQLite (`game_achievement`)
        if let Some(sq_path) = sqlite_path
            && sq_path.is_file()
        {
            let temp_dir = TempDir::new()?;
            let temp_db = temp_dir.path().join("hydra.db");
            if std::fs::copy(sq_path, &temp_db).is_ok() {
                for suffix in ["-wal", "-shm"] {
                    let s_src = PathBuf::from(format!("{}{suffix}", sq_path.display()));
                    if s_src.is_file() {
                        let _ = std::fs::copy(&s_src, format!("{}{suffix}", temp_db.display()));
                    }
                }
                let opts = SqliteConnectOptions::new()
                    .filename(&temp_db)
                    .read_only(true);
                if let Ok(pool) = SqlitePoolOptions::new()
                    .max_connections(1)
                    .connect_with(opts)
                    .await
                {
                    if let Ok(rows) = sqlx::query(
                        "SELECT objectId, shop, achievements, unlockedAchievements FROM game_achievement",
                    )
                    .fetch_all(&pool)
                    .await
                    {
                        for r in rows {
                            let oid: String = r.try_get("objectId").unwrap_or_default();
                            let shop: String = r.try_get("shop").unwrap_or_default();
                            let target = by_shop_oid
                                .get(&(shop.to_ascii_lowercase(), oid.clone()))
                                .or_else(|| by_oid.get(&oid));
                            let Some((game_id, ext_id)) = target else {
                                continue;
                            };

                            let defs: Vec<HydraAchievementDef> = r
                                .try_get::<Option<String>, _>("achievements")
                                .ok()
                                .flatten()
                                .and_then(|s| serde_json::from_str(&s).ok())
                                .unwrap_or_default();
                            let unlocked: Vec<HydraUnlockedAchievement> = r
                                .try_get::<Option<String>, _>("unlockedAchievements")
                                .ok()
                                .flatten()
                                .and_then(|s| serde_json::from_str(&s).ok())
                                .unwrap_or_default();

                            collect_hydra_records(
                                *game_id,
                                ext_id,
                                &defs,
                                &unlocked,
                                &mut records,
                                &mut synced_games,
                                &mut unlocked_found,
                            );
                        }
                    }
                    pool.close().await;
                }
            }
        }

        let mut total_upserted = 0usize;
        for chunk in records.chunks(500) {
            crate::background::checkpoint().await;
            total_upserted += self.db.upsert_achievements_batch(chunk).await?;
        }

        if total_upserted > 0 {
            info!(
                games_synced = synced_games.len(),
                achievements_upserted = total_upserted,
                unlocked_found,
                "Importação de conquistas locais do Hydra (ThirdPartyHydra) concluída"
            );
        }

        Ok(AchievementSyncSummary {
            games_synced: synced_games.len(),
            achievements_upserted: total_upserted,
            unlocked_found,
            warning: None,
        })
    }

    /// Syncs official GOG achievements online via `gameplay.gog.com` using the user's connected
    /// GOG OAuth 2.0 Bearer token (auto-refreshed via Windows Credential Manager).
    pub async fn sync_gog_online_achievements(
        &self,
        auth: &AuthService,
        cancel: CancellationToken,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let Some((account, _)) = self.db.get_account_for_provider("gog").await? else {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        };

        let user_id = account.external_account_id.trim().to_string();
        if user_id.is_empty() || !user_id.chars().all(|c| c.is_ascii_digit()) {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        let access_token = match auth.ensure_valid_gog_access_token().await {
            Ok(tok) => tok,
            Err(err) => {
                warn!(error = %err, "Token GOG OAuth indisponível para sincronizar conquistas online");
                return Ok(AchievementSyncSummary {
                    games_synced: 0,
                    achievements_upserted: 0,
                    unlocked_found: 0,
                    warning: Some(
                        "Sessão GOG OAuth expirada — reconecte sua conta GOG em Integrações para atualizar conquistas online."
                            .into(),
                    ),
                });
            }
        };

        let targets = self.db.list_gog_games_for_achievement_sync().await?;
        if targets.is_empty() {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        let sem = Arc::new(Semaphore::new(crate::background::concurrency(6)));
        let token_arc = Arc::new(access_token);
        let user_arc = Arc::new(user_id);
        let mut join_set = JoinSet::new();

        for (game_id, product_id, title) in targets {
            let svc = self.clone();
            let sem_clone = Arc::clone(&sem);
            let tok = Arc::clone(&token_arc);
            let uid = Arc::clone(&user_arc);
            let cancel_clone = cancel.clone();

            join_set.spawn(crate::background::inherit(async move {
                let permit = tokio::select! {
                    _ = cancel_clone.cancelled() => return None,
                    p = sem_clone.acquire_owned() => match p {
                        Ok(p) => p,
                        Err(_) => return None,
                    }
                };
                if !crate::background::proceed(&cancel_clone).await {
                    drop(permit);
                    return None;
                }
                let res = svc
                    .sync_single_gog_game(game_id, &product_id, &uid, &tok, &cancel_clone)
                    .await;
                drop(permit);
                Some((title, res))
            }));
        }

        let mut games_synced = 0usize;
        let mut achievements_upserted = 0usize;
        let mut unlocked_found = 0usize;

        while let Some(joined) = join_set.join_next().await {
            let Ok(Some((title, res))) = joined else {
                continue;
            };
            match res {
                Ok(summary) => {
                    games_synced += summary.games_synced;
                    achievements_upserted += summary.achievements_upserted;
                    unlocked_found += summary.unlocked_found;
                }
                Err(err) => {
                    debug!(title = %title, error = %err, "Jogo GOG sem conquistas online ou erro transitório");
                }
            }
        }

        info!(
            games_synced,
            achievements_upserted,
            unlocked_found,
            "Sincronização online de conquistas GOG (OAuth 2.0) concluída"
        );

        Ok(AchievementSyncSummary {
            games_synced,
            achievements_upserted,
            unlocked_found,
            warning: None,
        })
    }

    async fn sync_single_gog_game(
        &self,
        game_id: Uuid,
        product_id: &str,
        user_id: &str,
        access_token: &str,
        cancel: &CancellationToken,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let url =
            format!("{GOG_GAMEPLAY_ACHIEVEMENTS_BASE}/{product_id}/users/{user_id}/achievements");
        let mut attempt = 0u32;

        let resp = loop {
            let req = self
                .http
                .get(&url)
                .bearer_auth(access_token)
                .header("Accept-Language", "pt-BR,en-US;q=0.9")
                .send()
                .await;

            match req {
                Ok(r) => {
                    let status = r.status().as_u16();
                    if (status == 429 || status >= 500) && attempt < 2 && !cancel.is_cancelled() {
                        attempt += 1;
                        tokio::time::sleep(Duration::from_millis(700 * u64::from(attempt))).await;
                        continue;
                    }
                    break r;
                }
                Err(err) => {
                    if attempt < 1 && !cancel.is_cancelled() {
                        attempt += 1;
                        tokio::time::sleep(Duration::from_millis(700)).await;
                        continue;
                    }
                    return Err(CoreError::Config(format!("erro GOG gameplay API: {err}")));
                }
            }
        };

        if !resp.status().is_success() {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        let payload: GogGameplayAchievementsResponse = match resp.json().await {
            Ok(p) => p,
            Err(_) => {
                return Ok(AchievementSyncSummary {
                    games_synced: 0,
                    achievements_upserted: 0,
                    unlocked_found: 0,
                    warning: None,
                });
            }
        };

        if payload.items.is_empty() {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        let mut records = Vec::with_capacity(payload.items.len());
        let mut unlocked_found = 0usize;

        for item in payload.items {
            let api_key = item
                .achievement_key
                .or(item.achievement_id)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let Some(api_key) = api_key else {
                continue;
            };
            let name = item
                .name
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| api_key.clone());
            let description = item
                .description
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let unlocked_at = item
                .date_unlocked
                .as_deref()
                .and_then(parse_flexible_datetime);
            let is_unlocked = unlocked_at.is_some();
            if is_unlocked {
                unlocked_found += 1;
            }
            let rarity_percent = item
                .rarity
                .filter(|v| v.is_finite() && *v > 0.0 && *v <= 100.0);
            let icon_unlocked_url = item
                .image_url_unlocked
                .map(|s| s.trim().to_string())
                .filter(|s| s.starts_with("https://") || s.starts_with("http://"));
            let icon_locked_url = item
                .image_url_locked
                .map(|s| s.trim().to_string())
                .filter(|s| s.starts_with("https://") || s.starts_with("http://"));

            records.push(UpsertAchievementRecord {
                game_id,
                provider_id: "gog".into(),
                external_game_id: product_id.to_string(),
                api_key,
                name,
                description,
                icon_unlocked_url,
                icon_locked_url,
                is_hidden: !item.visible,
                is_unlocked,
                unlocked_at,
                rarity_percent,
                source: AchievementSource::OfficialGog,
            });
        }

        let upserted = self.db.upsert_achievements_batch(&records).await?;
        Ok(AchievementSyncSummary {
            games_synced: usize::from(upserted > 0),
            achievements_upserted: upserted,
            unlocked_found,
            warning: None,
        })
    }

    /// Runs all offline local achievement importers (GOG Galaxy cache + Xbox App native AsyncCache + Hydra local).
    pub async fn sync_all_local_achievements(&self) -> Result<AchievementSyncSummary, CoreError> {
        let galaxy = self.sync_galaxy_local_achievements().await?;
        crate::background::checkpoint().await;
        let xbox = self.sync_xbox_local_achievements().await?;
        crate::background::checkpoint().await;
        let hydra = self.sync_hydra_local_achievements().await?;

        Ok(AchievementSyncSummary {
            games_synced: galaxy.games_synced + xbox.games_synced + hydra.games_synced,
            achievements_upserted: galaxy.achievements_upserted
                + xbox.achievements_upserted
                + hydra.achievements_upserted,
            unlocked_found: galaxy.unlocked_found + xbox.unlocked_found + hydra.unlocked_found,
            warning: None,
        })
    }

    /// Runs the complete universal achievement sync across all supported offline & online sources:
    /// GOG Galaxy cache + Xbox App native (`AsyncCache.db`) + Hydra local (`ThirdPartyHydra`)
    /// + GOG OAuth 2.0 (`gameplay.gog.com`) + Steam Web API (`ISteamUserStats`).
    pub async fn sync_all_achievements(
        &self,
        auth: &AuthService,
        only_unsynced_played: bool,
        events: Arc<dyn EventSink>,
        cancel: CancellationToken,
    ) -> Result<AchievementSyncSummary, CoreError> {
        // Startup already imports the local caches before account synchronization.
        let local = if only_unsynced_played {
            AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            }
        } else {
            self.sync_all_local_achievements().await?
        };
        let gog_online = if !cancel.is_cancelled() {
            self.sync_gog_online_achievements(auth, cancel.clone())
                .await?
        } else {
            AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            }
        };
        let steam = self
            .sync_steam_library_achievements(only_unsynced_played, events, cancel)
            .await?;

        let mut warnings = Vec::new();
        if let Some(w) = local.warning {
            warnings.push(w);
        }
        if let Some(w) = gog_online.warning {
            warnings.push(w);
        }
        if let Some(w) = steam.warning {
            warnings.push(w);
        }

        Ok(AchievementSyncSummary {
            games_synced: local.games_synced + gog_online.games_synced + steam.games_synced,
            achievements_upserted: local.achievements_upserted
                + gog_online.achievements_upserted
                + steam.achievements_upserted,
            unlocked_found: local.unlocked_found + gog_online.unlocked_found + steam.unlocked_found,
            warning: (!warnings.is_empty()).then(|| warnings.join(" ")),
        })
    }

    async fn defer_steam_check(
        &self,
        steam_id: &str,
        app_id: &str,
        reason: SteamCooldown,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let (key, outcome, delay) = reason.policy(app_id);
        self.db
            .record_steam_check(&steam_scope(steam_id), key, outcome, delay)
            .await?;
        Ok(AchievementSyncSummary {
            games_synced: 0, achievements_upserted: 0, unlocked_found: 0,
            warning: matches!(reason, SteamCooldown::Private).then(|| "Perfil Steam privado para conquistas. Verifique a privacidade dos detalhes de jogos.".into()),
        })
    }

    async fn sync_single_steam_app_with_retry(
        &self,
        game_id: Uuid,
        app_id: &str,
        api_key: &str,
        steam_id: &str,
        cancel: &CancellationToken,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let mut attempt = 0u32;
        loop {
            match self
                .sync_single_steam_app(game_id, app_id, api_key, steam_id)
                .await
            {
                Ok(summary) => return Ok(summary),
                Err(err) => {
                    attempt += 1;
                    let msg = err.to_string();
                    let retryable =
                        msg.contains("429") || msg.contains("503") || msg.contains("timed out");
                    if !retryable || attempt > 2 || cancel.is_cancelled() {
                        if !cancel.is_cancelled() && matches!(err, CoreError::Config(_)) {
                            self.defer_steam_check(steam_id, app_id, SteamCooldown::Transient)
                                .await?;
                        }
                        return Err(err);
                    }
                    let delay = Duration::from_millis(800 * u64::from(attempt));
                    tokio::select! {
                        _ = cancel.cancelled() => return Err(err),
                        _ = tokio::time::sleep(delay) => {}
                    }
                }
            }
        }
    }

    async fn sync_single_steam_app(
        &self,
        game_id: Uuid,
        app_id: &str,
        api_key: &str,
        steam_id: &str,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let player_resp = self
            .http
            .get(STEAM_PLAYER_ACHIEVEMENTS_URL)
            .query(&[
                ("key", api_key),
                ("steamid", steam_id),
                ("appid", app_id),
                ("l", "brazilian"),
            ])
            .send()
            .await
            .map_err(|e| {
                CoreError::Config(format!(
                    "Falha de rede nas conquistas Steam: {}",
                    e.without_url()
                ))
            })?;

        let status_code = player_resp.status().as_u16();
        if status_code == 429 || status_code >= 500 {
            return Err(CoreError::Config(format!(
                "Steam Web API temporariamente ocupada (HTTP {status_code})"
            )));
        }
        if matches!(status_code, 400 | 403) {
            let body = player_resp.text().await.unwrap_or_default();
            let reason = if body.to_ascii_lowercase().contains("private") {
                SteamCooldown::Private
            } else if status_code == 400 {
                SteamCooldown::Unavailable
            } else {
                SteamCooldown::Transient
            };
            return self.defer_steam_check(steam_id, app_id, reason).await;
        }
        if !player_resp.status().is_success() {
            return Err(CoreError::Config(format!(
                "Falha de conquistas Steam (HTTP {status_code})"
            )));
        }
        let player_env: SteamPlayerAchievementsEnvelope = player_resp
            .json()
            .await
            .map_err(|_| CoreError::Config("Resposta inválida de conquistas Steam.".into()))?;
        let Some(stats) = player_env.playerstats else {
            return self
                .defer_steam_check(steam_id, app_id, SteamCooldown::Unavailable)
                .await;
        };
        if !stats.success || stats.achievements.is_empty() {
            let reason = if stats
                .error
                .as_deref()
                .is_some_and(|e| e.to_ascii_lowercase().contains("private"))
            {
                SteamCooldown::Private
            } else if stats.success {
                SteamCooldown::Empty
            } else {
                SteamCooldown::Unavailable
            };
            return self.defer_steam_check(steam_id, app_id, reason).await;
        }

        // Fetch schema (icons, hidden flag, localized names/descriptions) and global rarity in parallel
        let schema_fut = self
            .http
            .get(STEAM_SCHEMA_FOR_GAME_URL)
            .query(&[("key", api_key), ("appid", app_id), ("l", "brazilian")])
            .send();
        let rarity_fut = self
            .http
            .get(STEAM_GLOBAL_PERCENTAGES_URL)
            .query(&[("gameid", app_id)])
            .send();

        let (schema_res, rarity_res) = tokio::join!(schema_fut, rarity_fut);

        let mut schema_map: HashMap<String, SteamSchemaAchievement> = HashMap::new();
        if let Ok(resp) = schema_res
            && resp.status().is_success()
            && let Ok(env) = resp.json::<SteamSchemaEnvelope>().await
            && let Some(game) = env.game
            && let Some(avail) = game.available_game_stats
        {
            for item in avail.achievements {
                schema_map.insert(item.name.clone(), item);
            }
        }

        let mut rarity_map: HashMap<String, f64> = HashMap::new();
        if let Ok(resp) = rarity_res
            && resp.status().is_success()
            && let Ok(env) = resp.json::<SteamGlobalPercentagesEnvelope>().await
            && let Some(inner) = env.achievementpercentages
        {
            for item in inner.achievements {
                if item.percent.is_finite() && item.percent > 0.0 && item.percent <= 100.0 {
                    rarity_map.insert(item.name, item.percent);
                }
            }
        }

        let mut records = Vec::with_capacity(stats.achievements.len());
        let mut unlocked_found = 0usize;

        for ach in stats.achievements {
            let schema = schema_map.get(&ach.apiname);
            let is_unlocked = ach.achieved != 0;
            if is_unlocked {
                unlocked_found += 1;
            }
            let unlocked_at = if is_unlocked && ach.unlocktime > 0 {
                DateTime::<Utc>::from_timestamp(ach.unlocktime, 0)
            } else {
                None
            };

            let name = ach
                .name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    schema
                        .and_then(|s| s.display_name.as_deref())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                })
                .unwrap_or(&ach.apiname)
                .to_string();

            let description = ach
                .description
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    schema
                        .and_then(|s| s.description.as_deref())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                })
                .map(str::to_string);

            let icon_unlocked_url = schema
                .and_then(|s| s.icon.clone())
                .filter(|u| u.starts_with("https://") || u.starts_with("http://"));
            let icon_locked_url = schema
                .and_then(|s| s.icongray.clone())
                .filter(|u| u.starts_with("https://") || u.starts_with("http://"));

            records.push(UpsertAchievementRecord {
                game_id,
                provider_id: "steam".into(),
                external_game_id: app_id.to_string(),
                api_key: ach.apiname.clone(),
                name,
                description,
                icon_unlocked_url,
                icon_locked_url,
                is_hidden: schema.is_some_and(|s| s.hidden != 0),
                is_unlocked,
                unlocked_at,
                rarity_percent: rarity_map.get(&ach.apiname).copied(),
                source: AchievementSource::OfficialSteam,
            });
        }

        let upserted = self.db.upsert_achievements_batch(&records).await?;
        self.db
            .clear_steam_check(&steam_scope(steam_id), app_id)
            .await?;
        Ok(AchievementSyncSummary {
            games_synced: usize::from(upserted > 0),
            achievements_upserted: upserted,
            unlocked_found,
            warning: None,
        })
    }

    async fn load_steam_credentials(&self) -> Result<Option<(String, String)>, CoreError> {
        let entry =
            keyring::Entry::new(STEAM_KEYRING_SERVICE, STEAM_KEYRING_ACCOUNT).map_err(|e| {
                CoreError::Credentials(format!("erro ao acessar Credential Manager: {e}"))
            })?;

        let api_key = match entry.get_password() {
            Ok(secret) => {
                let trimmed = secret.trim().to_string();
                if trimmed.is_empty() {
                    return Ok(None);
                }
                trimmed
            }
            Err(keyring::Error::NoEntry) => return Ok(None),
            Err(err) => {
                warn!(error = %err, "Não foi possível ler chave Steam Web API no Credential Manager");
                return Ok(None);
            }
        };

        let saved_id = self
            .db
            .get_preference(STEAM_ID_PREF_KEY)
            .await?
            .and_then(|json| serde_json::from_str::<String>(&json).ok())
            .filter(|s| !s.trim().is_empty());

        let steam_id = saved_id.or_else(|| SteamProvider::new().detect_local_steam_id64());
        match steam_id {
            Some(sid) => Ok(Some((api_key, sid))),
            None => Ok(None),
        }
    }
}

/// Parses a GOG Galaxy `gameReleaseKey` (e.g. `gog_1207658924`, `xboxone_9NBLGGH...`,
/// `origin_Origin.OFR...`, `steam_105600`) into `(provider_id, external_id)`.
pub fn parse_galaxy_release_key(release_key: &str) -> Option<(String, String)> {
    let (prefix, ext) = release_key.split_once('_')?;
    let ext_trimmed = ext.trim();
    if ext_trimmed.is_empty() {
        return None;
    }
    let provider = match prefix.to_lowercase().as_str() {
        "gog" => "gog",
        "steam" => "steam",
        "xboxone" | "xbox" => "xbox",
        "origin" | "ea" => "ea",
        "uplay" | "ubisoft" => "ubisoft",
        "epic" => "epic",
        "battlenet" => "battlenet",
        "amazon" => "amazon",
        _ => return None,
    };
    Some((provider.to_string(), ext_trimmed.to_string()))
}

fn extract_galaxy_timestamp(row: &sqlx::sqlite::SqliteRow, col: &str) -> Option<DateTime<Utc>> {
    if let Ok(Some(epoch)) = row.try_get::<Option<i64>, _>(col)
        && epoch > 0
    {
        return DateTime::<Utc>::from_timestamp(epoch, 0);
    }
    let raw = row.try_get::<Option<String>, _>(col).ok().flatten()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(epoch) = trimmed.parse::<i64>()
        && epoch > 0
    {
        return DateTime::<Utc>::from_timestamp(epoch, 0);
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.with_timezone(&Utc));
    }
    if let Ok(naive) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S") {
        return Some(naive.and_utc());
    }
    None
}

fn parse_flexible_datetime(raw: &str) -> Option<DateTime<Utc>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.with_timezone(&Utc));
    }
    if let Ok(dt) = DateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M:%S%z") {
        return Some(dt.with_timezone(&Utc));
    }
    if let Ok(naive) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S") {
        return Some(naive.and_utc());
    }
    None
}

fn collect_hydra_records(
    game_id: Uuid,
    external_game_id: &str,
    defs: &[HydraAchievementDef],
    unlocked: &[HydraUnlockedAchievement],
    out_records: &mut Vec<UpsertAchievementRecord>,
    synced_games: &mut HashSet<Uuid>,
    unlocked_found: &mut usize,
) {
    let mut unlocked_map: HashMap<String, Option<DateTime<Utc>>> = HashMap::new();
    for u in unlocked {
        let key = u.name.trim().to_ascii_lowercase();
        if key.is_empty() {
            continue;
        }
        let dt = u.unlock_time.and_then(|ts| {
            if ts > 1_000_000_000_000 {
                DateTime::<Utc>::from_timestamp_millis(ts)
            } else if ts > 0 {
                DateTime::<Utc>::from_timestamp(ts, 0)
            } else {
                None
            }
        });
        unlocked_map.insert(key, dt);
    }

    let mut seen_keys = HashSet::new();
    for def in defs {
        let api_key = def.name.trim().to_string();
        if api_key.is_empty() {
            continue;
        }
        let lower_key = api_key.to_ascii_lowercase();
        seen_keys.insert(lower_key.clone());

        let unlocked_entry = unlocked_map.get(&lower_key);
        let is_unlocked = unlocked_entry.is_some();
        if is_unlocked {
            *unlocked_found += 1;
        }

        let name = def
            .display_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&api_key)
            .to_string();
        let description = def
            .description
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let icon_unlocked_url = def
            .icon
            .as_deref()
            .map(str::trim)
            .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
            .map(str::to_string);
        let icon_locked_url = def
            .icongray
            .as_deref()
            .map(str::trim)
            .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
            .map(str::to_string);

        synced_games.insert(game_id);
        out_records.push(UpsertAchievementRecord {
            game_id,
            provider_id: "hydra".into(),
            external_game_id: external_game_id.to_string(),
            api_key,
            name,
            description,
            icon_unlocked_url,
            icon_locked_url,
            is_hidden: def.hidden,
            is_unlocked,
            unlocked_at: unlocked_entry.and_then(|dt| *dt),
            rarity_percent: None,
            source: AchievementSource::ThirdPartyHydra,
        });
    }

    // Preserve unlocked achievements even if `achievements` catalog JSON was NULL
    for u in unlocked {
        let api_key = u.name.trim().to_string();
        let lower_key = api_key.to_ascii_lowercase();
        if api_key.is_empty() || seen_keys.contains(&lower_key) {
            continue;
        }
        *unlocked_found += 1;
        synced_games.insert(game_id);
        out_records.push(UpsertAchievementRecord {
            game_id,
            provider_id: "hydra".into(),
            external_game_id: external_game_id.to_string(),
            api_key: api_key.clone(),
            name: api_key,
            description: None,
            icon_unlocked_url: None,
            icon_locked_url: None,
            is_hidden: false,
            is_unlocked: true,
            unlocked_at: unlocked_map.get(&lower_key).and_then(|dt| *dt),
            rarity_percent: None,
            source: AchievementSource::ThirdPartyHydra,
        });
    }
}

#[cfg(test)]
mod tests {
    use nexus_domain::{
        DiscoveredInstallation, DiscoveredLaunchTarget, EntitlementType, GameKind,
        ImplementationStatus, InstallState, LaunchTargetKind, ProviderCategory, ProviderDescriptor,
        ValidationStatus,
    };

    use super::*;

    #[test]
    fn parses_steam_global_rarity_as_string_or_number() -> Result<(), Box<dyn std::error::Error>> {
        let json = r#"{"achievementpercentages":{"achievements":[{"name":"TIMBER","percent":"87.0"},{"name":"RARE","percent":2.5}]}}"#;
        let parsed: SteamGlobalPercentagesEnvelope = serde_json::from_str(json)?;
        let list = parsed
            .achievementpercentages
            .ok_or("missing inner")?
            .achievements;
        assert_eq!(list.len(), 2);
        assert!((list[0].percent - 87.0).abs() < 0.01);
        assert!((list[1].percent - 2.5).abs() < 0.01);
        Ok(())
    }

    #[test]
    fn parses_galaxy_release_keys_across_platforms() {
        assert_eq!(
            parse_galaxy_release_key("gog_1207658924"),
            Some(("gog".into(), "1207658924".into()))
        );
        assert_eq!(
            parse_galaxy_release_key("xboxone_9NBLGGH4R315"),
            Some(("xbox".into(), "9NBLGGH4R315".into()))
        );
        assert_eq!(
            parse_galaxy_release_key("origin_Origin.OFR.50.000123"),
            Some(("ea".into(), "Origin.OFR.50.000123".into()))
        );
        assert_eq!(
            parse_galaxy_release_key("steam_105600"),
            Some(("steam".into(), "105600".into()))
        );
        assert!(parse_galaxy_release_key("unknown_123").is_none());
    }

    #[tokio::test]
    async fn imports_achievements_from_synthetic_galaxy_db()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&ProviderDescriptor {
            id: "gog".into(),
            display_name: "GOG GALAXY".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.4.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![],
        })
        .await?;

        let game_id = db
            .upsert_discovered_installation(&DiscoveredInstallation {
                provider_id: "gog".into(),
                external_id: "1207658924".into(),
                title: "The Witcher 3".into(),
                game_kind: GameKind::DrmFree,
                commercial_origin: Some("gog".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                install_path: String::new(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Uninstalled,
                discovery_source: "test".into(),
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
                    target_value: String::new(),
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: "{}".into(),
            })
            .await?;

        // Build synthetic galaxy-2.0.db fixture with real table schema
        let tmp = TempDir::new()?;
        let galaxy_path = tmp.path().join("galaxy-2.0.db");
        let opts = SqliteConnectOptions::new()
            .filename(&galaxy_path)
            .create_if_missing(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(opts)
            .await?;

        sqlx::query(
            r#"
            CREATE TABLE Achievements (
                gameReleaseKey TEXT NOT NULL,
                apikey TEXT NOT NULL,
                backendId TEXT,
                imageUnlockedUrl TEXT,
                imageLockedUrl TEXT,
                isVisible INTEGER NOT NULL DEFAULT 1,
                rarity REAL
            );
            CREATE TABLE UserAchievements (
                gameReleaseKey TEXT NOT NULL,
                userId TEXT,
                apikey TEXT NOT NULL,
                unlockTime TEXT,
                isUnlocked INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE LocalizedAchievements (
                gameReleaseKey TEXT NOT NULL,
                apikey TEXT NOT NULL,
                name TEXT,
                description TEXT,
                languageId INTEGER,
                isLocalized INTEGER NOT NULL DEFAULT 1
            );
            INSERT INTO Achievements VALUES
                ('gog_1207658924', 'ACH_LILAC', '1', 'https://cdn.gog.com/u1.png', 'https://cdn.gog.com/l1.png', 1, 62.5),
                ('gog_1207658924', 'ACH_WALKED_PATH', '2', 'https://cdn.gog.com/u2.png', 'https://cdn.gog.com/l2.png', 0, 4.2);
            INSERT INTO LocalizedAchievements VALUES
                ('gog_1207658924', 'ACH_LILAC', 'Lilac and Gooseberries', 'Find Yennefer of Vengerberg.', 1, 1),
                ('gog_1207658924', 'ACH_WALKED_PATH', 'Walked the Path', 'Finish the game on Death March!', 1, 1);
            INSERT INTO UserAchievements VALUES
                ('gog_1207658924', 'u1', 'ACH_LILAC', '2026-02-15 20:30:00', 1),
                ('gog_1207658924', 'u1', 'ACH_WALKED_PATH', NULL, 0);
            "#,
        )
        .execute(&pool)
        .await?;
        pool.close().await;

        let service = AchievementService::new(db.clone())?;
        let summary = service
            .sync_galaxy_achievements_from_path(&galaxy_path)
            .await?;
        assert_eq!(summary.games_synced, 1);
        assert_eq!(summary.achievements_upserted, 2);
        assert_eq!(summary.unlocked_found, 1);

        let game_ach = db.list_game_achievements(game_id).await?;
        assert_eq!(game_ach.total_count, 2);
        assert_eq!(game_ach.unlocked_count, 1);
        assert_eq!(game_ach.completion_percent, Some(50.0));
        assert_eq!(
            game_ach.primary_source,
            Some(AchievementSource::OfficialGalaxyCache)
        );
        assert!(game_ach.achievements[0].is_unlocked);
        assert_eq!(game_ach.achievements[0].name, "Lilac and Gooseberries");
        Ok(())
    }

    #[tokio::test]
    async fn imports_xbox_native_asynccache_achievements_with_gamerscore_and_titleid_mapping()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&ProviderDescriptor {
            id: "xbox".into(),
            display_name: "Xbox".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.4.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![],
        })
        .await?;

        let game_id = db
            .upsert_discovered_installation(&DiscoveredInstallation {
                provider_id: "xbox".into(),
                external_id: "9NBLGGH4VXS7".into(),
                title: "Psychonauts 2".into(),
                game_kind: GameKind::Native,
                commercial_origin: Some("xbox".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                install_path: String::new(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Uninstalled,
                discovery_source: "test".into(),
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
                    target_kind: LaunchTargetKind::WinrtAumid,
                    target_value: String::new(),
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: "{}".into(),
            })
            .await?;

        let tmp = TempDir::new()?;
        let cache_path = tmp.path().join("AsyncCache.db");
        let opts = SqliteConnectOptions::new()
            .filename(&cache_path)
            .create_if_missing(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(opts)
            .await?;

        sqlx::query(
            r#"
            CREATE TABLE AsyncCache (
                scope TEXT NOT NULL,
                scopeVersion INTEGER,
                key TEXT NOT NULL,
                value TEXT NOT NULL
            );
            INSERT INTO AsyncCache VALUES
                ('product_altid_titleid', 1, '1745314691', '{"type":2,"data":"9NBLGGH4VXS7"}'),
                ('achievements', 1, 'achievements_2535444276918429_1745314691',
                 '[{"id":"1","name":"Funcionário do Ano!","gamerscore":15,"isSecret":true,"isUnlocked":true,"description":{"locked":"Percorra o labirinto","unlocked":"Percorreu o labirinto do Loboto"},"imageUrl":"https://images-eds-ssl.xboxlive.com/img1.png","timeUnlocked":"2024-11-29T14:06:11.297Z","rarity":{"currentPercentage":8.5}}]');
            "#,
        )
        .execute(&pool)
        .await?;
        pool.close().await;

        let svc = AchievementService::new(db.clone())?;
        let summary = svc.sync_xbox_achievements_from_path(&cache_path).await?;
        assert_eq!(summary.games_synced, 1);
        assert_eq!(summary.achievements_upserted, 1);
        assert_eq!(summary.unlocked_found, 1);

        let game_ach = db.list_game_achievements(game_id).await?;
        assert_eq!(
            game_ach.primary_source,
            Some(AchievementSource::OfficialXboxCache)
        );
        assert_eq!(game_ach.achievements[0].name, "Funcionário do Ano!");
        assert_eq!(
            game_ach.achievements[0].description.as_deref(),
            Some("15 G · Percorreu o labirinto do Loboto")
        );
        assert_eq!(game_ach.achievements[0].rarity_percent, Some(8.5));
        Ok(())
    }

    #[test]
    fn parses_gog_gameplay_achievements_response_and_offsets()
    -> Result<(), Box<dyn std::error::Error>> {
        let json = r#"{"total_count":1,"items":[{"achievement_id":"47933258878766343","achievement_key":"ALL_IN","visible":true,"name":"All In","description":"Play three hero cards.","image_url_unlocked":"https://images.gog.com/u.jpg","image_url_locked":"https://images.gog.com/l.png","rarity":"30.1","date_unlocked":"2015-10-15T21:16:04+0000"}]}"#;
        let parsed: GogGameplayAchievementsResponse = serde_json::from_str(json)?;
        assert_eq!(parsed.items.len(), 1);
        assert_eq!(parsed.items[0].rarity, Some(30.1));
        assert!(
            parsed.items[0]
                .date_unlocked
                .as_deref()
                .and_then(parse_flexible_datetime)
                .is_some()
        );
        Ok(())
    }

    #[tokio::test]
    async fn imports_hydra_third_party_achievements_strictly_isolated()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&ProviderDescriptor {
            id: "hydra".into(),
            display_name: "Hydra Launcher".into(),
            category: ProviderCategory::Specialized,
            adapter_version: "0.4.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![],
        })
        .await?;

        let game_id = db
            .upsert_discovered_installation(&DiscoveredInstallation {
                provider_id: "hydra".into(),
                external_id: "hydra4-steam:949230".into(),
                title: "Cities: Skylines II".into(),
                game_kind: GameKind::Manual,
                commercial_origin: None,
                entitlement_type: EntitlementType::LocalUnmanaged,
                install_path: String::new(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Uninstalled,
                discovery_source: "test".into(),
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
                    target_value: String::new(),
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: r#"{"hydra_shop":"steam","hydra_object_id":"949230"}"#.into(),
            })
            .await?;

        let tmp = TempDir::new()?;
        let hydra_path = tmp.path().join("hydra.db");
        let opts = SqliteConnectOptions::new()
            .filename(&hydra_path)
            .create_if_missing(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(opts)
            .await?;

        sqlx::query(
            r#"
            CREATE TABLE game_achievement (
                id INTEGER PRIMARY KEY,
                objectId TEXT NOT NULL,
                shop TEXT NOT NULL,
                achievements TEXT,
                unlockedAchievements TEXT
            );
            INSERT INTO game_achievement VALUES (
                1, '949230', 'steam',
                '[{"name":"ach_city_01","displayName":"Primeira Cidade","description":"Construa sua primeira cidade.","hidden":false,"icon":"https://cdn.example.com/u.png"}]',
                '[{"name":"ACH_CITY_01","unlockTime":1734839658000}]'
            );
            "#,
        )
        .execute(&pool)
        .await?;
        pool.close().await;

        let svc = AchievementService::new(db.clone())?;
        let summary = svc
            .sync_hydra_achievements_from_paths(None, Some(&hydra_path))
            .await?;
        assert_eq!(summary.games_synced, 1);
        assert_eq!(summary.achievements_upserted, 1);
        assert_eq!(summary.unlocked_found, 1);

        let game_ach = db.list_game_achievements(game_id).await?;
        assert_eq!(
            game_ach.primary_source,
            Some(AchievementSource::ThirdPartyHydra)
        );
        assert!(game_ach.achievements[0].is_unlocked);
        assert_eq!(game_ach.achievements[0].name, "Primeira Cidade");
        Ok(())
    }
}
