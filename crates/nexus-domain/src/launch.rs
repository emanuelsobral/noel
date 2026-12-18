use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LaunchState {
    Preparing,
    ValidatingInstallation,
    CheckingDependencies,
    LaunchingClient,
    StartingGame,
    Running,
    UnknownState,
    Ended,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LaunchStatusEvent {
    pub game_id: Uuid,
    pub installation_id: Uuid,
    pub state: LaunchState,
    pub message: String,
    pub pid: Option<u32>,
    pub timestamp: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManualGameInput {
    #[serde(default)]
    pub is_software: bool,
    pub title: String,
    pub executable_path: String,
    pub working_dir: Option<String>,
    pub args: Vec<String>,
    pub origin_label: Option<String>,
    pub monitor_process_name: Option<String>,
}
