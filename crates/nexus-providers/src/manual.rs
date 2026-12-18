use async_trait::async_trait;
use nexus_domain::{
    CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, DomainError, EntitlementType, GameKind, ImplementationStatus,
    InstallState, LaunchTargetKind, ManualGameInput, ProviderCapability, ProviderCategory,
    ProviderDescriptor, ValidationStatus, extract_volume_root, validate_executable_path,
    validate_launch_args,
};
use uuid::Uuid;

use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

#[derive(Debug, Default)]
pub struct ManualProvider;

impl ManualProvider {
    pub fn new() -> Self {
        Self
    }

    /// Validates user input and produces a canonical `DiscoveredInstallation` for persistence.
    pub fn build_manual_installation(
        input: &ManualGameInput,
    ) -> Result<DiscoveredInstallation, DomainError> {
        let title = input.title.trim();
        if title.is_empty() {
            return Err(DomainError::Validation("o nome é obrigatório".into()));
        }

        let exe_path = validate_executable_path(&input.executable_path)?;
        if !exe_path.is_file() {
            return Err(DomainError::InvalidPath(format!(
                "o arquivo executável não existe no disco: {}",
                exe_path.display()
            )));
        }

        let install_dir = if let Some(ref wd) = input.working_dir {
            let trimmed = wd.trim();
            if trimmed.is_empty() {
                exe_path
                    .parent()
                    .map(|p| p.to_path_buf())
                    .ok_or_else(|| DomainError::InvalidPath("diretório pai inválido".into()))?
            } else {
                let path = std::path::PathBuf::from(trimmed);
                if !path.is_absolute() || !path.is_dir() {
                    return Err(DomainError::InvalidPath(format!(
                        "diretório de trabalho inválido: {trimmed}"
                    )));
                }
                path
            }
        } else {
            exe_path
                .parent()
                .map(|p| p.to_path_buf())
                .ok_or_else(|| DomainError::InvalidPath("diretório pai inválido".into()))?
        };

        let clean_args = validate_launch_args(&input.args)?;
        let install_path = install_dir.to_string_lossy().to_string();
        let volume_root = extract_volume_root(&install_path);

        let monitor_process_name = input
            .monitor_process_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                exe_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(str::to_string)
            });

        let metadata = serde_json::json!({
            "origin_label": input.origin_label,
            "manual_executable": exe_path.to_string_lossy(),
        });

        Ok(DiscoveredInstallation {
            provider_id: "manual".into(),
            external_id: format!("manual-{}", Uuid::new_v4()),
            title: title.to_string(),
            game_kind: if input.is_software {
                GameKind::Software
            } else {
                GameKind::Manual
            },
            commercial_origin: input
                .origin_label
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .or_else(|| Some("manual".into())),
            entitlement_type: EntitlementType::LocalUnmanaged,
            install_path: install_path.clone(),
            volume_root,
            size_bytes: None,
            install_state: InstallState::Installed,
            discovery_source: "manual_entry".into(),
            cover_local_path: None,
            banner_local_path: None,
            icon_local_path: None,
            description: None,
            developer: None,
            publisher: None,
            release_date: None,
            genres: vec![],
            playtime_seconds: None,
            cross_platform_aliases: vec![],
            last_played_at: None,
            launch_target: DiscoveredLaunchTarget {
                target_kind: LaunchTargetKind::ValidatedExecutable,
                target_value: exe_path.to_string_lossy().to_string(),
                working_dir: Some(install_path),
                allowed_args: clean_args,
                monitor_process_name,
            },
            source_metadata_json: metadata.to_string(),
        })
    }
}

#[async_trait]
impl GameProvider for ManualProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "manual".into(),
            display_name: "Jogos Manuais / Portáteis".into(),
            category: ProviderCategory::Manual,
            adapter_version: "0.1.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some("Cadastro explícito de executáveis e atalhos validados".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some("Execução direta validada sem shell intermediário".into()),
                },
            ],
        }
    }

    async fn detect_client(
        &self,
        _ctx: &DiscoveryContext,
    ) -> Result<ClientDetection, ProviderError> {
        Ok(ClientDetection {
            detected: true,
            exe_path: None,
            version: Some("built-in".into()),
            detection_source: Some("nexus:builtin".into()),
            notes: Some("Sempre disponível para jogos DRM-free, indie ou portáteis".into()),
        })
    }

    async fn discover_installations(
        &self,
        _ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        Ok(OperationOutcome::Unsupported {
            reason: "Jogos manuais são cadastrados diretamente pelo usuário".into(),
        })
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;

    #[test]
    fn builds_valid_manual_installation_and_rejects_bad_extensions()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let exe = dir.path().join("my_indie.exe");
        std::fs::write(&exe, b"MZ")?;

        let built = ManualProvider::build_manual_installation(&ManualGameInput {
            is_software: false,
            title: "Meu Indie DRM-Free".into(),
            executable_path: exe.to_string_lossy().to_string(),
            working_dir: None,
            args: vec!["--windowed".into()],
            origin_label: Some("itch.io".into()),
            monitor_process_name: None,
        })?;

        assert_eq!(built.title, "Meu Indie DRM-Free");
        assert_eq!(built.provider_id, "manual");
        assert_eq!(built.launch_target.allowed_args, vec!["--windowed"]);

        let bat = dir.path().join("bad.bat");
        std::fs::write(&bat, b"echo hi")?;
        let rejected = ManualProvider::build_manual_installation(&ManualGameInput {
            is_software: true,
            title: "Script".into(),
            executable_path: bat.to_string_lossy().to_string(),
            working_dir: None,
            args: vec![],
            origin_label: None,
            monitor_process_name: None,
        });
        assert!(rejected.is_err());
        Ok(())
    }
}
