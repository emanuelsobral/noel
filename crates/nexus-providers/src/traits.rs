use async_trait::async_trait;
use nexus_domain::{AuthStatus, ClientDetection, DiscoveredInstallation, ProviderDescriptor};
use tokio_util::sync::CancellationToken;

use crate::ProviderError;

/// Explicit response wrapper for optional provider capabilities.
#[derive(Debug, Clone)]
pub enum OperationOutcome<T> {
    Supported(T),
    Unsupported { reason: String },
}

/// Read-only context passed into provider discovery operations.
#[derive(Debug, Clone)]
pub struct DiscoveryContext {
    pub cancel: CancellationToken,
}

impl DiscoveryContext {
    pub fn new(cancel: CancellationToken) -> Self {
        Self { cancel }
    }
}

/// Core contract implemented by every ecosystem adapter in the Provider Registry.
#[async_trait]
pub trait GameProvider: Send + Sync {
    fn descriptor(&self) -> ProviderDescriptor;

    async fn detect_client(&self, ctx: &DiscoveryContext)
    -> Result<ClientDetection, ProviderError>;

    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError>;

    fn get_auth_status(&self) -> AuthStatus {
        AuthStatus::NotRequired
    }
}
