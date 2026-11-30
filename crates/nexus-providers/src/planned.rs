use std::sync::Arc;

use async_trait::async_trait;
use nexus_domain::{
    CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation, ImplementationStatus,
    ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
};

use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Transparent placeholder descriptor for ecosystems scheduled in Phases 2A–2F.
/// Never fakes detection or mocks games: explicitly marks `ImplementationStatus::Planned`.
pub struct PlannedProvider {
    id: &'static str,
    display_name: &'static str,
    category: ProviderCategory,
    target_phase: &'static str,
}

#[async_trait]
impl GameProvider for PlannedProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: self.id.to_string(),
            display_name: self.display_name.to_string(),
            category: self.category,
            adapter_version: "0.0.0-planned".into(),
            implementation_status: ImplementationStatus::Planned,
            validation_status: ValidationStatus::Unvalidated,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Unvalidated,
                    notes: Some(format!("Adaptador previsto para a {}", self.target_phase)),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Unvalidated,
                    notes: Some(format!("Implementação planejada na {}", self.target_phase)),
                },
            ],
        }
    }

    async fn detect_client(
        &self,
        _ctx: &DiscoveryContext,
    ) -> Result<ClientDetection, ProviderError> {
        Ok(ClientDetection {
            detected: false,
            exe_path: None,
            version: None,
            detection_source: None,
            notes: Some(format!(
                "Integração ainda não implementada (prevista para {})",
                self.target_phase
            )),
        })
    }

    async fn discover_installations(
        &self,
        _ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        Ok(OperationOutcome::Unsupported {
            reason: format!(
                "Adaptador {} previsto para {}",
                self.display_name, self.target_phase
            ),
        })
    }
}

pub fn planned_providers() -> Vec<Arc<dyn GameProvider>> {
    let entries: &[(&str, &str, ProviderCategory, &str)] = &[
        (
            "epic",
            "Epic Games Launcher",
            ProviderCategory::Storefront,
            "Fase 2A",
        ),
        ("gog", "GOG GALAXY", ProviderCategory::Storefront, "Fase 2A"),
        (
            "hydra",
            "Hydra Launcher",
            ProviderCategory::Specialized,
            "Fase 2B",
        ),
        (
            "hytale",
            "Hytale Launcher",
            ProviderCategory::Specialized,
            "Fase 2B",
        ),
        (
            "gamewave",
            "GameWave",
            ProviderCategory::Specialized,
            "Fase 2B",
        ),
        (
            "horizon",
            "Horizon Launcher",
            ProviderCategory::Specialized,
            "Fase 2B",
        ),
        (
            "amazon",
            "Amazon Games",
            ProviderCategory::Storefront,
            "Fase 2C",
        ),
        ("ea", "EA App", ProviderCategory::Publisher, "Fase 2D"),
        (
            "ubisoft",
            "Ubisoft Connect",
            ProviderCategory::Publisher,
            "Fase 2D",
        ),
        (
            "rockstar",
            "Rockstar Games Launcher",
            ProviderCategory::Publisher,
            "Fase 2D",
        ),
        (
            "battlenet",
            "Battle.net",
            ProviderCategory::Publisher,
            "Fase 2E",
        ),
        (
            "xbox",
            "Xbox / Microsoft Store",
            ProviderCategory::Storefront,
            "Fase 2F",
        ),
    ];

    entries
        .iter()
        .map(|(id, name, category, phase)| {
            Arc::new(PlannedProvider {
                id,
                display_name: name,
                category: *category,
                target_phase: phase,
            }) as Arc<dyn GameProvider>
        })
        .collect()
}
