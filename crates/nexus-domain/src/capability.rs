use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CapabilityKey {
    DetectClient,
    DiscoverInstalled,
    FetchOwnedLibrary,
    Authentication,
    Achievements,
    Playtime,
    Dlcs,
    Subscriptions,
    Metadata,
    Launch,
    InstallRequest,
    UninstallRequest,
    Saves,
    CrossDependencies,
}

impl CapabilityKey {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::DetectClient => "detect_client",
            Self::DiscoverInstalled => "discover_installed",
            Self::FetchOwnedLibrary => "fetch_owned_library",
            Self::Authentication => "authentication",
            Self::Achievements => "achievements",
            Self::Playtime => "playtime",
            Self::Dlcs => "dlcs",
            Self::Subscriptions => "subscriptions",
            Self::Metadata => "metadata",
            Self::Launch => "launch",
            Self::InstallRequest => "install_request",
            Self::UninstallRequest => "uninstall_request",
            Self::Saves => "saves",
            Self::CrossDependencies => "cross_dependencies",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CapabilityStatus {
    Supported,
    Partial,
    Experimental,
    RequiresAuth,
    RequiresClient,
    RequiresConfig,
    TemporarilyUnavailable,
    Unsupported,
    Unvalidated,
}

impl CapabilityStatus {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::Supported => "supported",
            Self::Partial => "partial",
            Self::Experimental => "experimental",
            Self::RequiresAuth => "requires_auth",
            Self::RequiresClient => "requires_client",
            Self::RequiresConfig => "requires_config",
            Self::TemporarilyUnavailable => "temporarily_unavailable",
            Self::Unsupported => "unsupported",
            Self::Unvalidated => "unvalidated",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderCapability {
    pub key: CapabilityKey,
    pub status: CapabilityStatus,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImplementationStatus {
    Planned,
    Implemented,
    Experimental,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ValidationStatus {
    Unvalidated,
    PartiallyValidated,
    ValidatedWithRealData,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum AuthStatus {
    NotRequired,
    Disconnected,
    Connected { account_label: String },
    Expired,
    Error { message: String },
}
