use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GameKind {
    Native,
    LauncherDependent,
    DrmFree,
    WebGame,
    Portable,
    Subscription,
    Indie,
    Manual,
    Emulated,
    ConsoleCatalog,
}

impl GameKind {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::Native => "native",
            Self::LauncherDependent => "launcher_dependent",
            Self::DrmFree => "drm_free",
            Self::WebGame => "web_game",
            Self::Portable => "portable",
            Self::Subscription => "subscription",
            Self::Indie => "indie",
            Self::Manual => "manual",
            Self::Emulated => "emulated",
            Self::ConsoleCatalog => "console_catalog",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "launcher_dependent" => Self::LauncherDependent,
            "drm_free" => Self::DrmFree,
            "web_game" => Self::WebGame,
            "portable" => Self::Portable,
            "subscription" => Self::Subscription,
            "indie" => Self::Indie,
            "manual" => Self::Manual,
            "emulated" => Self::Emulated,
            "console_catalog" => Self::ConsoleCatalog,
            _ => Self::Native,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BacklogStatus {
    NeverPlayed,
    PlanToPlay,
    Playing,
    Paused,
    Completed,
    Completed100,
    Dropped,
    Replaying,
}

impl BacklogStatus {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::NeverPlayed => "never_played",
            Self::PlanToPlay => "plan_to_play",
            Self::Playing => "playing",
            Self::Paused => "paused",
            Self::Completed => "completed",
            Self::Completed100 => "completed_100",
            Self::Dropped => "dropped",
            Self::Replaying => "replaying",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "plan_to_play" => Self::PlanToPlay,
            "playing" => Self::Playing,
            "paused" => Self::Paused,
            "completed" => Self::Completed,
            "completed_100" => Self::Completed100,
            "dropped" => Self::Dropped,
            "replaying" => Self::Replaying,
            _ => Self::NeverPlayed,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EntitlementType {
    OwnedPermanent,
    Subscription,
    FreeClaimed,
    FreeToPlay,
    FamilyShared,
    LocalUnmanaged,
    CatalogAvailable,
    Unknown,
}

impl EntitlementType {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::OwnedPermanent => "owned_permanent",
            Self::Subscription => "subscription",
            Self::FreeClaimed => "free_claimed",
            Self::FreeToPlay => "free_to_play",
            Self::FamilyShared => "family_shared",
            Self::LocalUnmanaged => "local_unmanaged",
            Self::CatalogAvailable => "catalog_available",
            Self::Unknown => "unknown",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "owned_permanent" => Self::OwnedPermanent,
            "subscription" => Self::Subscription,
            "free_claimed" => Self::FreeClaimed,
            "free_to_play" => Self::FreeToPlay,
            "family_shared" => Self::FamilyShared,
            "local_unmanaged" => Self::LocalUnmanaged,
            "catalog_available" => Self::CatalogAvailable,
            _ => Self::Unknown,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum InstallState {
    Installed,
    Incomplete,
    MissingVolume,
    Uninstalled,
}

impl InstallState {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::Installed => "installed",
            Self::Incomplete => "incomplete",
            Self::MissingVolume => "missing_volume",
            Self::Uninstalled => "uninstalled",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "installed" => Self::Installed,
            "incomplete" => Self::Incomplete,
            "missing_volume" => Self::MissingVolume,
            _ => Self::Uninstalled,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LaunchTargetKind {
    ProtocolUri,
    ValidatedExecutable,
    WinrtAumid,
    ExternalBrowserUrl,
}

impl LaunchTargetKind {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::ProtocolUri => "protocol_uri",
            Self::ValidatedExecutable => "validated_executable",
            Self::WinrtAumid => "winrt_aumid",
            Self::ExternalBrowserUrl => "external_browser_url",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "protocol_uri" => Self::ProtocolUri,
            "winrt_aumid" => Self::WinrtAumid,
            "external_browser_url" => Self::ExternalBrowserUrl,
            _ => Self::ValidatedExecutable,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameCardSummary {
    pub id: Uuid,
    pub canonical_title: String,
    pub sort_title: String,
    pub game_kind: GameKind,
    pub backlog_status: BacklogStatus,
    pub is_favorite: bool,
    pub is_hidden: bool,
    pub primary_provider_id: Option<String>,
    pub provider_ids: Vec<String>,
    pub is_installed: bool,
    pub install_state: InstallState,
    pub size_bytes: Option<i64>,
    pub volume_root: Option<String>,
    pub cover_cache_path: Option<String>,
    pub banner_cache_path: Option<String>,
    pub logo_cache_path: Option<String>,
    pub icon_cache_path: Option<String>,
    pub total_playtime_seconds: i64,
    pub last_played_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderGameView {
    pub id: Uuid,
    pub provider_id: String,
    pub external_id: String,
    pub commercial_origin: Option<String>,
    pub raw_title: String,
    pub entitlement_type: EntitlementType,
    pub grouping_confidence: f64,
    pub last_seen_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LaunchTargetView {
    pub id: Uuid,
    pub installation_id: Uuid,
    pub target_kind: LaunchTargetKind,
    pub target_value: String,
    pub working_dir: Option<String>,
    pub allowed_args: Vec<String>,
    pub monitor_process_name: Option<String>,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallationView {
    pub id: Uuid,
    pub provider_game_id: Uuid,
    pub provider_id: String,
    pub install_path: String,
    pub volume_root: Option<String>,
    pub size_bytes: Option<i64>,
    pub install_state: InstallState,
    pub discovery_source: String,
    pub last_verified_at: DateTime<Utc>,
    pub launch_targets: Vec<LaunchTargetView>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameDetail {
    pub id: Uuid,
    pub canonical_title: String,
    pub sort_title: String,
    pub game_kind: GameKind,
    pub backlog_status: BacklogStatus,
    pub is_favorite: bool,
    pub is_hidden: bool,
    pub preferred_provider_id: Option<String>,
    pub description: Option<String>,
    pub developer: Option<String>,
    pub publisher: Option<String>,
    pub release_date: Option<String>,
    pub genres: Vec<String>,
    pub cover_cache_path: Option<String>,
    pub banner_cache_path: Option<String>,
    pub logo_cache_path: Option<String>,
    pub icon_cache_path: Option<String>,
    pub personal_notes: Option<String>,
    pub personal_rating: Option<i32>,
    pub locked_fields: Vec<String>,
    pub total_playtime_seconds: i64,
    pub last_played_at: Option<DateTime<Utc>>,
    pub data_source: String,
    pub provider_games: Vec<ProviderGameView>,
    pub installations: Vec<InstallationView>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LibrarySort {
    #[default]
    TitleAsc,
    TitleDesc,
    SizeDesc,
    RecentPlayed,
    PlaytimeDesc,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LibraryFilter {
    pub search: Option<String>,
    pub provider_id: Option<String>,
    pub installed_only: bool,
    pub favorites_only: bool,
    pub include_hidden: bool,
    pub backlog_status: Option<BacklogStatus>,
    pub volume_root: Option<String>,
    pub sort: LibrarySort,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UpdateGameUserData {
    pub backlog_status: Option<BacklogStatus>,
    pub is_favorite: Option<bool>,
    pub is_hidden: Option<bool>,
    pub personal_notes: Option<String>,
    pub personal_rating: Option<Option<i32>>,
}

pub fn normalize_sort_title(title: &str) -> String {
    let trimmed = title.trim().to_lowercase();
    for prefix in ["the ", "a ", "an ", "o ", "os ", "as "] {
        if let Some(rest) = trimmed.strip_prefix(prefix)
            && !rest.is_empty()
        {
            return rest.to_string();
        }
    }
    trimmed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sort_title_strips_articles() {
        assert_eq!(
            normalize_sort_title("The Last of Us™ Part I"),
            "last of us™ part i"
        );
        assert_eq!(normalize_sort_title("Terraria"), "terraria");
    }
}
