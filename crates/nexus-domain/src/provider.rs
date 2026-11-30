use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::{
    AuthStatus, EntitlementType, GameKind, ImplementationStatus, InstallState, LaunchTargetKind,
    ProviderCapability, ValidationStatus,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderCategory {
    Storefront,
    Publisher,
    Specialized,
    Manual,
    Custom,
}

impl ProviderCategory {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::Storefront => "storefront",
            Self::Publisher => "publisher",
            Self::Specialized => "specialized",
            Self::Manual => "manual",
            Self::Custom => "custom",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderDescriptor {
    pub id: String,
    pub display_name: String,
    pub category: ProviderCategory,
    pub adapter_version: String,
    pub implementation_status: ImplementationStatus,
    pub validation_status: ValidationStatus,
    pub capabilities: Vec<ProviderCapability>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientDetection {
    pub detected: bool,
    pub exe_path: Option<String>,
    pub version: Option<String>,
    pub detection_source: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderStatusView {
    pub id: String,
    pub display_name: String,
    pub category: ProviderCategory,
    pub adapter_version: String,
    pub implementation_status: ImplementationStatus,
    pub validation_status: ValidationStatus,
    pub is_enabled: bool,
    pub client_detected: bool,
    pub client_exe_path: Option<String>,
    pub client_version: Option<String>,
    pub detection_source: Option<String>,
    pub auth_status: AuthStatus,
    pub installed_games_count: i64,
    pub total_games_count: i64,
    pub last_detected_at: Option<DateTime<Utc>>,
    pub last_synced_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
    pub capabilities: Vec<ProviderCapability>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveredLaunchTarget {
    pub target_kind: LaunchTargetKind,
    pub target_value: String,
    pub working_dir: Option<String>,
    pub allowed_args: Vec<String>,
    pub monitor_process_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveredInstallation {
    pub provider_id: String,
    pub external_id: String,
    pub title: String,
    pub game_kind: GameKind,
    pub commercial_origin: Option<String>,
    pub entitlement_type: EntitlementType,
    pub install_path: String,
    pub volume_root: Option<String>,
    pub size_bytes: Option<i64>,
    pub install_state: InstallState,
    pub discovery_source: String,
    pub cover_local_path: Option<String>,
    pub banner_local_path: Option<String>,
    #[serde(default)]
    pub icon_local_path: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub developer: Option<String>,
    #[serde(default)]
    pub publisher: Option<String>,
    #[serde(default)]
    pub release_date: Option<String>,
    #[serde(default)]
    pub genres: Vec<String>,
    #[serde(default)]
    pub playtime_seconds: Option<i64>,
    #[serde(default)]
    pub cross_platform_aliases: Vec<(String, String)>,
    pub last_played_at: Option<DateTime<Utc>>,
    pub launch_target: DiscoveredLaunchTarget,
    pub source_metadata_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderDiscoveryOutcome {
    pub provider_id: String,
    pub client_detected: bool,
    pub discovered_count: usize,
    pub duration_ms: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoverySummary {
    pub run_id: String,
    pub status: String,
    pub total_discovered: usize,
    pub duration_ms: u64,
    pub providers: Vec<ProviderDiscoveryOutcome>,
}
