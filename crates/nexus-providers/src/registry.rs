use std::collections::HashMap;
use std::sync::Arc;

use nexus_domain::ProviderDescriptor;

use crate::amazon::AmazonProvider;
use crate::battlenet::BattlenetProvider;
use crate::ea::EaProvider;
use crate::epic::EpicProvider;
use crate::gamewave::GameWaveProvider;
use crate::gog::GogProvider;
use crate::horizon::HorizonProvider;
use crate::hydra::HydraProvider;
use crate::hytale::HytaleProvider;
use crate::manual::ManualProvider;
use crate::planned::planned_providers;
use crate::rockstar::RockstarProvider;
use crate::steam::SteamProvider;
use crate::traits::GameProvider;
use crate::ubisoft::UbisoftProvider;
use crate::xbox::XboxProvider;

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

    /// Builds the Phase 2F complete default registry: all 14 real ecosystems implemented
    /// (Steam, Epic, GOG, Amazon, EA App, Ubisoft Connect, Rockstar, Battle.net, Xbox / MS Store,
    /// Hydra, Hytale, GameWave, Horizon, and Manual).
    pub fn with_phase2f_defaults() -> Self {
        let mut registry = Self::new();
        registry.register(Arc::new(SteamProvider::new()));
        registry.register(Arc::new(EpicProvider::new()));
        registry.register(Arc::new(GogProvider::new()));
        registry.register(Arc::new(AmazonProvider::new()));
        registry.register(Arc::new(EaProvider::new()));
        registry.register(Arc::new(UbisoftProvider::new()));
        registry.register(Arc::new(RockstarProvider::new()));
        registry.register(Arc::new(BattlenetProvider::new()));
        registry.register(Arc::new(XboxProvider::new()));
        registry.register(Arc::new(HydraProvider::new()));
        registry.register(Arc::new(HytaleProvider::new()));
        registry.register(Arc::new(GameWaveProvider::new()));
        registry.register(Arc::new(HorizonProvider::new()));
        registry.register(Arc::new(ManualProvider::new()));
        for planned in planned_providers() {
            registry.register(planned);
        }
        registry
    }

    /// Backwards-compatible aliases kept for existing callers/tests.
    pub fn with_phase2e_defaults() -> Self {
        Self::with_phase2f_defaults()
    }

    pub fn with_phase2d_defaults() -> Self {
        Self::with_phase2f_defaults()
    }

    pub fn with_phase2c_defaults() -> Self {
        Self::with_phase2f_defaults()
    }

    pub fn with_phase2b_defaults() -> Self {
        Self::with_phase2f_defaults()
    }

    pub fn with_phase2a_defaults() -> Self {
        Self::with_phase2f_defaults()
    }

    pub fn with_phase1_defaults() -> Self {
        Self::with_phase2f_defaults()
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
