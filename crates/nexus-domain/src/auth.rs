use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AuthMethod {
    Oauth2Pkce,
    #[serde(rename = "openid", alias = "open_id")]
    OpenId,
    ApiKey,
}

impl AuthMethod {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::Oauth2Pkce => "oauth2_pkce",
            Self::OpenId => "openid",
            Self::ApiKey => "api_key",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "oauth2_pkce" => Self::Oauth2Pkce,
            "openid" => Self::OpenId,
            _ => Self::ApiKey,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AccountConnectionStatus {
    Connected,
    Expired,
    Error,
    Disconnected,
}

impl AccountConnectionStatus {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::Connected => "connected",
            Self::Expired => "expired",
            Self::Error => "error",
            Self::Disconnected => "disconnected",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "connected" => Self::Connected,
            "expired" => Self::Expired,
            "error" => Self::Error,
            _ => Self::Disconnected,
        }
    }
}

/// Safe public view of a connected external account (NEVER includes raw tokens or API keys).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AccountView {
    pub id: Uuid,
    pub provider_id: String,
    pub external_account_id: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub auth_method: AuthMethod,
    pub status: AccountConnectionStatus,
    pub scopes: Vec<String>,
    pub expires_at: Option<DateTime<Utc>>,
    pub last_synced_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
    pub storage_backend: String,
}

/// Data required to upsert an account row in SQLite (opaque `credential_ref`, zero secrets).
#[derive(Debug, Clone)]
pub struct UpsertAccountRecord {
    pub provider_id: String,
    pub external_account_id: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub auth_method: AuthMethod,
    pub credential_ref: String,
    pub status: AccountConnectionStatus,
    pub scopes: Vec<String>,
    pub expires_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthStartResult {
    pub provider_id: String,
    pub authorize_url: String,
    pub redirect_hint: String,
    pub uses_loopback: bool,
    pub expires_in_seconds: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SyncRunStatus {
    Running,
    Completed,
    Partial,
    RateLimited,
    Cancelled,
    Failed,
}

impl SyncRunStatus {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::Running => "running",
            Self::Completed => "completed",
            Self::Partial => "partial",
            Self::RateLimited => "rate_limited",
            Self::Cancelled => "cancelled",
            Self::Failed => "failed",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "running" => Self::Running,
            "completed" => Self::Completed,
            "partial" => Self::Partial,
            "rate_limited" => Self::RateLimited,
            "cancelled" => Self::Cancelled,
            _ => Self::Failed,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncProviderResult {
    pub provider_id: String,
    pub status: SyncRunStatus,
    pub items_synced: usize,
    pub items_added: usize,
    pub items_updated: usize,
    pub attempts: u32,
    pub duration_ms: u64,
    pub warning: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncSummary {
    pub run_id: String,
    pub status: SyncRunStatus,
    pub total_synced: usize,
    pub total_added: usize,
    pub duration_ms: u64,
    pub providers: Vec<SyncProviderResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncRunView {
    pub id: Uuid,
    pub provider_id: String,
    pub account_id: Option<Uuid>,
    pub trigger_kind: String,
    pub status: SyncRunStatus,
    pub items_synced: i64,
    pub items_added: i64,
    pub items_updated: i64,
    pub attempts: i64,
    pub duration_ms: Option<i64>,
    pub warning: Option<String>,
    pub error_message: Option<String>,
    pub started_at: DateTime<Utc>,
    pub finished_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncProgressEvent {
    pub run_id: String,
    pub provider_id: String,
    pub stage: String,
    pub attempt: u32,
    pub message: String,
    pub done: bool,
}
