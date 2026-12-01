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
use sqlx::Row;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use tempfile::TempDir;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;
use tracing::{debug, info, warn};
use uuid::Uuid;

use crate::CoreError;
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
            .list_steam_games_for_achievement_sync(None, only_unsynced_played)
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

        let sem = Arc::new(Semaphore::new(6));
        let api_key = Arc::new(api_key);
        let steam_id = Arc::new(steam_id);
        let mut join_set = JoinSet::new();

        for (game_id, app_id, title) in targets {
            let svc = self.clone();
            let sem_clone = Arc::clone(&sem);
            let key_clone = Arc::clone(&api_key);
            let sid_clone = Arc::clone(&steam_id);
            let token = cancel.clone();

            join_set.spawn(async move {
                let permit = tokio::select! {
                    _ = token.cancelled() => return (title, None),
                    p = sem_clone.acquire_owned() => match p {
                        Ok(p) => p,
                        Err(_) => return (title, None),
                    }
                };
                if token.is_cancelled() {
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
            });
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

    /// Runs the complete universal achievement sync: offline Galaxy cache + ALL Steam games (if configured).
    pub async fn sync_all_achievements(
        &self,
        only_unsynced_played: bool,
        events: Arc<dyn EventSink>,
        cancel: CancellationToken,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let galaxy = self.sync_galaxy_local_achievements().await?;
        let steam = self
            .sync_steam_library_achievements(only_unsynced_played, events, cancel)
            .await?;

        let mut warnings = Vec::new();
        if let Some(w) = galaxy.warning
            && galaxy.achievements_upserted == 0
            && steam.achievements_upserted == 0
        {
            warnings.push(w);
        }
        if let Some(w) = steam.warning {
            warnings.push(w);
        }

        Ok(AchievementSyncSummary {
            games_synced: galaxy.games_synced + steam.games_synced,
            achievements_upserted: galaxy.achievements_upserted + steam.achievements_upserted,
            unlocked_found: galaxy.unlocked_found + steam.unlocked_found,
            warning: (!warnings.is_empty()).then(|| warnings.join(" ")),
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
                ("l", "portuguese"),
            ])
            .send()
            .await
            .map_err(|e| {
                CoreError::Config(format!("erro de rede na Steam Web API (conquistas): {e}"))
            })?;

        let status_code = player_resp.status().as_u16();
        if status_code == 429 || status_code >= 500 {
            return Err(CoreError::Config(format!(
                "Steam Web API temporariamente ocupada (HTTP {status_code})"
            )));
        }
        if status_code == 400 || status_code == 403 {
            // Steam returns 400 for games without achievements or 403 for private profiles
            let body_text = player_resp.text().await.unwrap_or_default();
            let warning = if body_text.to_lowercase().contains("private") {
                Some(
                    "Perfil Steam privado para detalhes de jogos — torne 'Detalhes do jogo' público na Steam para ler conquistas."
                        .into(),
                )
            } else {
                None
            };
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning,
            });
        }

        let player_env: SteamPlayerAchievementsEnvelope =
            player_resp.json().await.map_err(|e| {
                CoreError::Config(format!("resposta inválida da Steam (conquistas): {e}"))
            })?;

        let Some(stats) = player_env.playerstats else {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        };

        if !stats.success || stats.achievements.is_empty() {
            let warning = stats.error.filter(|e| e.to_lowercase().contains("private")).map(|_| {
                "Perfil Steam privado para conquistas — ajuste a privacidade de 'Detalhes do jogo' na Steam."
                    .into()
            });
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning,
            });
        }

        // Fetch schema (icons, hidden flag, localized names/descriptions) and global rarity in parallel
        let schema_fut = self
            .http
            .get(STEAM_SCHEMA_FOR_GAME_URL)
            .query(&[("key", api_key), ("appid", app_id), ("l", "portuguese")])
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
}
