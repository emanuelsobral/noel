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
    Software,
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
            Self::Software => "software",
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
            "software" => Self::Software,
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
    #[serde(rename = "completed_100", alias = "completed100")]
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
            "completed_100" | "completed100" => Self::Completed100,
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
    FormerSubscription,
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
            Self::FormerSubscription => "former_subscription",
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
            "former_subscription" => Self::FormerSubscription,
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
    #[serde(default)]
    pub is_pinned: bool,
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
    #[serde(default)]
    pub is_former_subscription: bool,
    #[serde(default)]
    pub system_name: Option<String>,
    #[serde(default)]
    pub emulator_id: Option<String>,
    #[serde(default)]
    pub emulator_name: Option<String>,
    #[serde(default)]
    pub disc_count: i64,
    #[serde(default)]
    pub achievement_unlocked: Option<i64>,
    #[serde(default)]
    pub achievement_total: Option<i64>,
    #[serde(default)]
    pub release_year: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameDiscView {
    pub id: Uuid,
    pub disc_number: i32,
    pub disc_total: Option<i32>,
    pub disc_label: String,
    pub rom_path: String,
    pub size_bytes: Option<i64>,
    pub is_available: bool,
    pub last_played_at: Option<DateTime<Utc>>,
    pub external_disc_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderGameView {
    pub id: Uuid,
    pub provider_id: String,
    pub external_id: String,
    pub commercial_origin: Option<String>,
    pub raw_title: String,
    pub entitlement_type: EntitlementType,
    pub grouping_origin: String,
    pub grouping_confidence: f64,
    pub playtime_seconds: Option<i64>,
    pub source_metadata_json: Option<String>,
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
pub struct LauncherDependencyView {
    pub required_provider_id: String,
    pub required_provider_name: String,
    pub client_detected: bool,
    pub is_mandatory: bool,
    pub notes: Option<String>,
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
    #[serde(default)]
    pub launcher_dependencies: Vec<LauncherDependencyView>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameEditionView {
    pub id: Uuid,
    pub edition_code: String,
    pub edition_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameDlcItem {
    pub appid: i64,
    pub name: String,
    pub installed: bool,
    pub price_cents: Option<i64>,
    pub discount_percent: Option<i32>,
    pub currency: Option<String>,
    pub store_url: String,
    pub header_url: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct GameDlcsView {
    pub supported: bool,
    pub provider_id: Option<String>,
    pub installed_count: usize,
    pub total_count: usize,
    pub items: Vec<GameDlcItem>,
    pub notice: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameExtra {
    pub id: String,
    pub game_id: String,
    pub provider_id: String,
    pub external_id: String,
    pub title: String,
    pub installation_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameDetail {
    #[serde(default)]
    pub extras: Vec<GameExtra>,
    pub id: Uuid,
    pub canonical_title: String,
    pub sort_title: String,
    pub game_kind: GameKind,
    pub backlog_status: BacklogStatus,
    pub is_favorite: bool,
    #[serde(default)]
    pub is_pinned: bool,
    pub is_hidden: bool,
    pub preferred_provider_id: Option<String>,
    pub preferred_installation_id: Option<Uuid>,
    pub is_manual_only: bool,
    pub can_ungroup: bool,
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
    #[serde(default)]
    pub editions: Vec<GameEditionView>,
    #[serde(default)]
    pub discs: Vec<GameDiscView>,
    #[serde(default)]
    pub m3u_playlist_path: Option<String>,
    #[serde(default)]
    pub last_played_disc_number: Option<i32>,
    #[serde(default)]
    pub tags: Vec<crate::TagView>,
    #[serde(default)]
    pub collection_ids: Vec<Uuid>,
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
    AchievementDesc,
    AddedDesc,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LibraryFilter {
    #[serde(default)]
    pub software_only: bool,
    #[serde(default)]
    pub include_software: bool,
    pub search: Option<String>,
    pub provider_id: Option<String>,
    #[serde(default)]
    pub provider_ids: Vec<String>,
    #[serde(default)]
    pub exclude_providers: Vec<String>,
    #[serde(default)]
    pub installed_only: bool,
    #[serde(default)]
    pub not_installed_only: bool,
    #[serde(default)]
    pub favorites_only: bool,
    #[serde(default)]
    pub pinned_only: bool,
    #[serde(default)]
    pub include_hidden: bool,
    #[serde(default)]
    pub former_subscription_only: bool,
    #[serde(default)]
    pub include_former_subscriptions: bool,
    pub backlog_status: Option<BacklogStatus>,
    pub volume_root: Option<String>,
    pub collection_id: Option<Uuid>,
    pub tag_id: Option<Uuid>,
    #[serde(default)]
    pub feature: Option<String>,
    #[serde(default)]
    pub sort: LibrarySort,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EpicCollectionImportSummary {
    pub collections_imported: usize,
    pub favorites_marked: usize,
    pub games_linked: usize,
    pub collection_names: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameScreenshotView {
    pub filename: String,
    pub source: String,
    pub size_bytes: u64,
    pub modified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportConflictView {
    pub id: Uuid,
    pub candidate_game_id: Uuid,
    pub candidate_title: String,
    pub incoming_provider_game_id: Uuid,
    pub provider_id: String,
    pub external_id: String,
    pub raw_title: String,
    pub confidence_score: f64,
    pub reason: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConflictResolutionAction {
    Merge,
    KeepSeparate,
    Dismiss,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderCountSummary {
    pub provider_id: String,
    pub total: i64,
    pub installed: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VolumeStorageSummary {
    pub volume_root: String,
    pub installed_count: i64,
    pub size_bytes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageGameEntry {
    pub game_id: Uuid,
    pub installation_id: Uuid,
    pub canonical_title: String,
    pub provider_id: String,
    pub volume_root: String,
    pub install_path: String,
    pub size_bytes: Option<i64>,
    pub cover_cache_path: Option<String>,
    pub last_played_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageVolumeGroup {
    pub volume_root: String,
    pub installed_count: i64,
    pub known_size_count: i64,
    pub total_size_bytes: i64,
    pub games: Vec<StorageGameEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageOverview {
    pub total_installed_games: i64,
    pub total_size_bytes: i64,
    pub volumes: Vec<StorageVolumeGroup>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameWavePortItem {
    pub id: String,
    pub name: String,
    pub category: Option<String>,
    pub source_platform: Option<String>,
    pub description: Option<String>,
    pub project_url: Option<String>,
    pub cover_url: Option<String>,
    pub tags: Vec<String>,
    pub folder_name: Option<String>,
    pub executable_name: Option<String>,
    pub installed: bool,
    pub install_path: Option<String>,
    pub executable_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameWaveWebGameItem {
    pub id: String,
    pub name: String,
    pub category: Option<String>,
    pub source_platform: Option<String>,
    pub browser_tech: Option<String>,
    pub play_mode: Option<String>,
    pub play_url: Option<String>,
    pub project_url: Option<String>,
    pub description: Option<String>,
    pub cover_url: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameWaveCatalogView {
    pub detected: bool,
    pub client_exe_path: Option<String>,
    pub games_folder: Option<String>,
    pub installed_count: usize,
    pub total_ports: usize,
    pub total_web_games: usize,
    pub ports: Vec<GameWavePortItem>,
    pub web_games: Vec<GameWaveWebGameItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BecauseYouPlayedShelf {
    pub title: String,
    pub subtitle: String,
    pub anchor_game_id: Option<Uuid>,
    pub anchor_game_title: Option<String>,
    pub session_duration_seconds: Option<i64>,
    pub is_fallback: bool,
    pub games: Vec<GameCardSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GenreShelf {
    pub genre: String,
    pub total_playtime_seconds: i64,
    pub games_count: usize,
    pub games: Vec<GameCardSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FranchiseSubSeries {
    pub name: String,
    pub games: Vec<GameCardSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FranchiseShelf {
    pub id: String,
    pub name: String,
    pub games_count: usize,
    pub installed_count: usize,
    pub completed_count: usize,
    pub total_playtime_seconds: i64,
    #[serde(default)]
    pub sub_series: Vec<FranchiseSubSeries>,
    pub games: Vec<GameCardSummary>,
}

/// A persisted franchise overlay, separate from the automatically classified shelf.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FranchiseCatalogEntry {
    pub shelf: FranchiseShelf,
    pub is_custom: bool,
    pub is_hidden: bool,
    pub has_overrides: bool,
    pub included_game_ids: Vec<Uuid>,
    pub excluded_games: Vec<GameCardSummary>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FranchiseMembershipAction {
    Include,
    Exclude,
    Automatic,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FranchiseMembershipEdit {
    pub game_id: Uuid,
    pub action: FranchiseMembershipAction,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveFranchiseInput {
    pub id: Option<String>,
    pub name: Option<String>,
    pub is_hidden: bool,
    pub reset_automatic: bool,
    pub edits: Vec<FranchiseMembershipEdit>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DashboardSummary {
    pub hero_game: Option<GameCardSummary>,
    pub continue_playing: Vec<GameCardSummary>,
    pub favorites: Vec<GameCardSummary>,
    pub recently_added: Vec<GameCardSummary>,
    #[serde(default)]
    pub because_you_played: Option<BecauseYouPlayedShelf>,
    #[serde(default)]
    pub genre_shelves: Vec<GenreShelf>,
    #[serde(default)]
    pub franchise_shelves: Vec<FranchiseShelf>,
    pub total_games: i64,
    pub installed_games: i64,
    pub total_installed_bytes: i64,
    pub total_playtime_seconds: i64,
    pub provider_counts: Vec<ProviderCountSummary>,
    pub volume_stats: Vec<VolumeStorageSummary>,
    pub pending_conflicts_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SteamWebApiStatus {
    pub configured: bool,
    pub steam_id: Option<String>,
    pub detected_steam_id: Option<String>,
    pub storage_backend: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SteamWebApiSyncSummary {
    pub total_owned: usize,
    pub newly_imported: usize,
    pub updated: usize,
    pub playtime_updated: usize,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UpdateGameUserData {
    pub backlog_status: Option<BacklogStatus>,
    pub is_favorite: Option<bool>,
    pub is_pinned: Option<bool>,
    pub is_hidden: Option<bool>,
    pub personal_notes: Option<String>,
    pub personal_rating: Option<Option<i32>>,
    #[serde(default)]
    pub release_date: Option<Option<String>>,
    #[serde(default)]
    pub system_name: Option<Option<String>>,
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

/// Normalizes a game title for multiplatform deduplication (strips trademarks, store suffixes,
/// punctuation, and collapses whitespace while preserving sequel numbers and core edition words).
pub fn normalize_dedup_title(title: &str) -> String {
    let mut s = title.trim().to_lowercase();
    for suffix in [
        " - amazon prime",
        " (amazon prime)",
        " - epic games",
        " - gog edition",
        " - steam edition",
        " - uplay",
        " (uplay)",
        " - ubisoft connect",
        " (ubisoft connect)",
        " - standard edition",
        " standard edition",
    ] {
        if let Some(stripped) = s.strip_suffix(suffix) {
            s = stripped.to_string();
        }
    }

    let cleaned: String = s
        .chars()
        .map(|c| {
            if matches!(c, '™' | '®' | '©') {
                ' '
            } else if c.is_alphanumeric() {
                c
            } else {
                ' '
            }
        })
        .collect();

    let mut normalized = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    for prefix in [
        "tom clancy s ",
        "tom clancys ",
        "tom clancy ",
        "sid meier s ",
        "sid meiers ",
    ] {
        if let Some(rest) = normalized.strip_prefix(prefix) {
            normalized = rest.to_string();
            break;
        }
    }
    normalized
}

/// Computes token Jaccard similarity in `[0.0, 1.0]` between two normalized titles.
pub fn title_token_similarity(a: &str, b: &str) -> f64 {
    let na = normalize_dedup_title(a);
    let nb = normalize_dedup_title(b);
    if na.is_empty() || nb.is_empty() {
        return 0.0;
    }
    if na == nb {
        return 1.0;
    }
    let set_a: std::collections::HashSet<&str> = na.split_whitespace().collect();
    let set_b: std::collections::HashSet<&str> = nb.split_whitespace().collect();
    let intersection = set_a.intersection(&set_b).count();
    let union = set_a.union(&set_b).count();
    if union == 0 {
        0.0
    } else {
        intersection as f64 / union as f64
    }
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

    #[test]
    fn dedup_title_normalizes_trademarks_and_store_suffixes() {
        assert_eq!(
            normalize_dedup_title("Tomb Raider: Underworld - Amazon Prime"),
            normalize_dedup_title("Tomb Raider™: Underworld")
        );
        assert!(title_token_similarity("Control Ultimate Edition", "Control") >= 0.3);
        assert_eq!(
            title_token_similarity("Hollow Knight: Silksong", "Hollow Knight™ Silksong"),
            1.0
        );
        assert_eq!(
            normalize_dedup_title("Tom Clancy's Splinter Cell Blacklist"),
            normalize_dedup_title("Splinter Cell Blacklist")
        );
        assert_eq!(
            normalize_dedup_title("Tom Clancy's The Division 2 - Standard Edition"),
            normalize_dedup_title("The Division 2")
        );
    }

    #[test]
    fn backlog_status_serde_matches_db_and_accepts_completed_100()
    -> Result<(), Box<dyn std::error::Error>> {
        let all = [
            BacklogStatus::NeverPlayed,
            BacklogStatus::PlanToPlay,
            BacklogStatus::Playing,
            BacklogStatus::Paused,
            BacklogStatus::Completed,
            BacklogStatus::Completed100,
            BacklogStatus::Dropped,
            BacklogStatus::Replaying,
        ];
        for status in all {
            let json = serde_json::to_string(&status)?;
            assert_eq!(json, format!("\"{}\"", status.as_str()));
            let parsed: BacklogStatus = serde_json::from_str(&json)?;
            assert_eq!(parsed, status);
        }
        // Legacy alias compatibility
        let legacy: BacklogStatus = serde_json::from_str("\"completed100\"")?;
        assert_eq!(legacy, BacklogStatus::Completed100);
        Ok(())
    }
}
