use std::collections::HashMap;
use std::sync::Arc;

use nexus_domain::ProviderDescriptor;

use crate::epic::EpicProvider;
use crate::gog::GogProvider;
use crate::manual::ManualProvider;
use crate::planned::planned_providers;
use crate::steam::SteamProvider;
use crate::traits::GameProvider;

/// Central registry managing all configured game ecosystem providers.
#[derive(Default)]
pub struct ProviderRegistry {
    providers: Vec<Arc<dyn GameProvider>>,
    by_id: HashMap<String, Arc<dyn GameProvider>>,
}

impl ProviderRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    /// Builds the Phase 2A default registry: Steam, Epic Games, GOG GALAXY, and Manual (implemented),
    /// plus transparent planned descriptors for the remaining 10 ecosystems so the UI accurately
    /// separates planned vs implemented vs validated status.
    pub fn with_phase2a_defaults() -> Self {
        let mut registry = Self::new();
        registry.register(Arc::new(SteamProvider::new()));
        registry.register(Arc::new(EpicProvider::new()));
        registry.register(Arc::new(GogProvider::new()));
        registry.register(Arc::new(ManualProvider::new()));
        for planned in planned_providers() {
            registry.register(planned);
        }
        registry
    }

    /// Backwards-compatible alias kept for existing callers/tests.
    pub fn with_phase1_defaults() -> Self {
        Self::with_phase2a_defaults()
    }

    pub fn register(&mut self, provider: Arc<dyn GameProvider>) {
        let id = provider.descriptor().id;
        self.by_id.insert(id, Arc::clone(&provider));
        self.providers.push(provider);
    }

    pub fn get(&self, id: &str) -> Option<Arc<dyn GameProvider>> {
        self.by_id.get(id).cloned()
    }

    pub fn all(&self) -> &[Arc<dyn GameProvider>] {
        &self.providers
    }

    pub fn descriptors(&self) -> Vec<ProviderDescriptor> {
        self.providers.iter().map(|p| p.descriptor()).collect()
    }
}
