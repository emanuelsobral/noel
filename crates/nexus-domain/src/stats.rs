use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::BacklogStatus;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AchievementSource {
    OfficialSteam,
    OfficialGog,
    OfficialXboxCache,
    OfficialGalaxyCache,
    RetroAchievements,
    EmulatorLocal,
    ThirdPartyHydra,
}

impl AchievementSource {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::OfficialSteam => "official_steam",
            Self::OfficialGog => "official_gog",
            Self::OfficialXboxCache => "official_xbox_cache",
            Self::OfficialGalaxyCache => "official_galaxy_cache",
            Self::RetroAchievements => "retroachievements",
            Self::EmulatorLocal => "emulator_local",
            Self::ThirdPartyHydra => "third_party_hydra",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "official_steam" => Self::OfficialSteam,
            "official_gog" => Self::OfficialGog,
            "official_xbox_cache" => Self::OfficialXboxCache,
            "retroachievements" => Self::RetroAchievements,
            "emulator_local" => Self::EmulatorLocal,
            "third_party_hydra" => Self::ThirdPartyHydra,
            _ => Self::OfficialGalaxyCache,
        }
    }
}

#[derive(Debug, Clone)]
pub struct UpsertAchievementRecord {
    pub game_id: Uuid,
    pub provider_id: String,
    pub external_game_id: String,
    pub api_key: String,
    pub name: String,
    pub description: Option<String>,
    pub icon_unlocked_url: Option<String>,
    pub icon_locked_url: Option<String>,
    pub is_hidden: bool,
    pub is_unlocked: bool,
    pub unlocked_at: Option<DateTime<Utc>>,
    pub rarity_percent: Option<f64>,
    pub source: AchievementSource,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AchievementView {
    pub id: Uuid,
    pub game_id: Uuid,
    pub provider_id: String,
    pub api_key: String,
    pub name: String,
    pub description: Option<String>,
    pub icon_unlocked_url: Option<String>,
    pub icon_locked_url: Option<String>,
    pub is_hidden: bool,
    pub is_unlocked: bool,
    pub unlocked_at: Option<DateTime<Utc>>,
    pub rarity_percent: Option<f64>,
    pub source: AchievementSource,
}

/// Per-game achievement detail. `completion_percent` is `None` when `total_count == 0`
/// (honesty rule: NEVER attribute 0% when achievement data is unavailable or unknown).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameAchievementSummary {
    pub game_id: Uuid,
    pub total_count: i64,
    pub unlocked_count: i64,
    pub completion_percent: Option<f64>,
    pub primary_source: Option<AchievementSource>,
    pub achievements: Vec<AchievementView>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecentAchievementItem {
    pub game_id: Uuid,
    pub game_title: String,
    pub provider_id: String,
    pub cover_cache_path: Option<String>,
    pub achievement: AchievementView,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameAchievementRollup {
    pub game_id: Uuid,
    pub canonical_title: String,
    pub provider_id: String,
    pub cover_cache_path: Option<String>,
    pub unlocked_count: i64,
    pub total_count: i64,
    pub completion_percent: f64,
    pub source: AchievementSource,
    #[serde(default)]
    pub completed_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub total_playtime_seconds: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AchievementsOverview {
    pub games_with_achievements: i64,
    pub total_achievements: i64,
    pub unlocked_achievements: i64,
    pub perfect_games_count: i64,
    pub rare_unlocked_count: i64,
    pub recent_unlocked: Vec<RecentAchievementItem>,
    pub by_game: Vec<GameAchievementRollup>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AchievementSyncSummary {
    pub games_synced: usize,
    pub achievements_upserted: usize,
    pub unlocked_found: usize,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AchievementSyncProgressEvent {
    pub processed: usize,
    pub total: usize,
    pub games_with_achievements: usize,
    pub achievements_upserted: usize,
    pub unlocked_found: usize,
    pub current_game_title: Option<String>,
    pub done: bool,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlaySessionStatus {
    Active,
    Completed,
    Recovered,
}

impl PlaySessionStatus {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Completed => "completed",
            Self::Recovered => "recovered",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "active" => Self::Active,
            "recovered" => Self::Recovered,
            _ => Self::Completed,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaySessionView {
    pub id: Uuid,
    pub game_id: Uuid,
    pub game_title: String,
    pub provider_id: String,
    pub exe_name: Option<String>,
    pub started_at: DateTime<Utc>,
    pub ended_at: Option<DateTime<Utc>>,
    pub duration_seconds: i64,
    pub status: PlaySessionStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveSessionEvent {
    pub session_id: Uuid,
    pub game_id: Uuid,
    pub game_title: String,
    pub provider_id: String,
    pub exe_name: Option<String>,
    pub duration_seconds: i64,
    pub active: bool,
}

#[derive(Debug, Clone)]
pub struct MonitoredInstallation {
    pub game_id: Uuid,
    pub installation_id: Uuid,
    pub canonical_title: String,
    pub provider_id: String,
    pub install_path: String,
    pub normalized_path: String,
    pub monitor_process_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlatformStatItem {
    pub provider_id: String,
    pub games_count: i64,
    pub installed_count: i64,
    pub playtime_seconds: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BacklogStatItem {
    pub status: BacklogStatus,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TopPlayedGameItem {
    pub game_id: Uuid,
    pub canonical_title: String,
    pub primary_provider_id: Option<String>,
    pub total_playtime_seconds: i64,
    pub nexus_tracked_seconds: i64,
    pub official_playtime_seconds: i64,
    pub cover_cache_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeeklyPlayedGameItem {
    pub game_id: Uuid,
    pub canonical_title: String,
    pub primary_provider_id: Option<String>,
    pub weekly_playtime_seconds: i64,
    pub weekly_sessions_count: i64,
    pub total_playtime_seconds: i64,
    pub last_played_at: Option<DateTime<Utc>>,
    pub cover_cache_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GamerStatisticsOverview {
    pub total_owned_games: i64,
    pub installed_games: i64,
    pub played_games_count: i64,
    pub completed_games_count: i64,
    pub perfect_games_count: i64,
    pub total_playtime_seconds: i64,
    pub nexus_tracked_seconds: i64,
    pub total_sessions_count: i64,
    pub unlocked_achievements: i64,
    pub total_achievements: i64,
    #[serde(default)]
    pub weekly_total_seconds: i64,
    #[serde(default)]
    pub weekly_sessions_count: i64,
    #[serde(default)]
    pub weekly_top_games: Vec<WeeklyPlayedGameItem>,
    pub top_played_games: Vec<TopPlayedGameItem>,
    pub platform_breakdown: Vec<PlatformStatItem>,
    pub backlog_breakdown: Vec<BacklogStatItem>,
    pub recent_sessions: Vec<PlaySessionView>,
    pub active_session: Option<PlaySessionView>,
}
