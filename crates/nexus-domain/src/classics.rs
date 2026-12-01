use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmulatorView {
    pub id: String,
    pub display_name: String,
    pub exe_path: Option<String>,
    pub user_data_dir: Option<String>,
    pub supported_systems: Vec<String>,
    pub default_args: Vec<String>,
    pub is_detected: bool,
    pub roms_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RomFolderView {
    pub id: Uuid,
    pub emulator_id: String,
    pub emulator_name: String,
    pub system_code: String,
    pub system_name: String,
    pub folder_path: String,
    pub extensions: Vec<String>,
    pub last_scanned_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddRomFolderInput {
    pub emulator_id: String,
    pub system_code: String,
    pub system_name: String,
    pub folder_path: String,
    pub extensions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RomScanSummary {
    pub folders_scanned: usize,
    pub roms_discovered: usize,
    pub newly_added: usize,
    pub updated: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveBackupTarget {
    pub source_id: String,
    pub source_label: String,
    pub source_path: String,
    pub file_count: usize,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveBackupRecord {
    pub id: Uuid,
    pub source_kind: String,
    pub source_id: String,
    pub source_label: String,
    pub source_path: String,
    pub backup_path: String,
    pub file_count: i64,
    pub size_bytes: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RetroAchievementsStatus {
    pub configured: bool,
    pub username: Option<String>,
    pub storage_backend: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClassicsOverview {
    pub emulators: Vec<EmulatorView>,
    pub rom_folders: Vec<RomFolderView>,
    pub save_targets: Vec<SaveBackupTarget>,
    pub recent_backups: Vec<SaveBackupRecord>,
    pub retroachievements: RetroAchievementsStatus,
    pub emulated_games_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScannedLocalGameCandidate {
    pub title: String,
    pub executable_path: String,
    pub install_dir: String,
    pub size_bytes: Option<u64>,
    pub already_in_library: bool,
    #[serde(default)]
    pub excluded_from_auto_import: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchImportLocalGameItem {
    pub title: String,
    pub executable_path: String,
    pub working_dir: Option<String>,
    pub args: Vec<String>,
    pub monitor_process_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchImportSummary {
    pub imported: usize,
    pub skipped: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateLocalLaunchInput {
    pub executable_path: String,
    pub working_dir: Option<String>,
    pub args: Vec<String>,
    pub monitor_process_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AddRecompInput {
    pub title: String,
    pub executable_path: String,
    pub source_platform: Option<String>,
    pub working_dir: Option<String>,
    pub args: Vec<String>,
    pub project_url: Option<String>,
    pub monitor_process_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecompVerificationSummary {
    pub checked: usize,
    pub available: usize,
    pub unavailable: usize,
    pub missing_volume: usize,
    pub changed: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RelocateRecompResult {
    pub updated: bool,
    pub needs_executable_selection: bool,
    pub candidate_executables: Vec<String>,
    pub game: Option<crate::GameDetail>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoveRecompResult {
    pub game_id: Uuid,
    pub history_preserved: bool,
    pub exclusion_recorded: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReimportExclusionView {
    pub id: Uuid,
    pub provider_id: String,
    pub normalized_title: String,
    pub normalized_path: String,
    pub game_id: Option<Uuid>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpsertGameDiscInput {
    pub disc_number: i32,
    pub disc_total: Option<i32>,
    pub disc_label: String,
    pub rom_path: String,
    pub size_bytes: Option<i64>,
    pub is_available: bool,
    pub external_disc_id: Option<String>,
}
