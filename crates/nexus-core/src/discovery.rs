use std::sync::Arc;
use std::time::{Duration, Instant};

use nexus_database::NexusDatabase;
use nexus_domain::{
    ClientDetection, DiscoverySummary, ImplementationStatus, InstallState,
    ProviderDiscoveryOutcome, normalize_windows_path, redact_sensitive_text,
};
use nexus_providers::{
    DiscoveryContext, GameProvider, OperationOutcome, ProviderRegistry,
    detect_installation_dependencies,
};
use tokio::sync::Semaphore;
use tokio_util::sync::CancellationToken;
use tracing::{info, warn};
use uuid::Uuid;

use crate::CoreError;
use crate::events::{DiscoveryProgressEvent, EventSink};

const PROVIDER_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_CONCURRENT_PROVIDERS: usize = 4;

pub struct DiscoveryEngine {
    db: NexusDatabase,
    registry: Arc<ProviderRegistry>,
    events: Arc<dyn EventSink>,
}

impl DiscoveryEngine {
    pub fn new(
        db: NexusDatabase,
        registry: Arc<ProviderRegistry>,
        events: Arc<dyn EventSink>,
    ) -> Self {
        Self {
            db,
            registry,
            events,
        }
    }

    /// Synchronizes all registered provider descriptors into SQLite before discovery runs.
    pub async fn sync_provider_descriptors(&self) -> Result<(), CoreError> {
        for descriptor in self.registry.descriptors() {
            self.db.upsert_provider_descriptor(&descriptor).await?;
        }
        Ok(())
    }

    /// Runs structured, bounded-concurrency, cancellable discovery across registered providers.
    pub async fn run_discovery(
        &self,
        trigger_kind: &str,
        provider_filter: Option<&str>,
        cancel: CancellationToken,
    ) -> Result<DiscoverySummary, CoreError> {
        let run_id = Uuid::new_v4().to_string();
        let started = Instant::now();

        self.sync_provider_descriptors().await?;
        self.db
            .record_discovery_run(&run_id, trigger_kind, "running", "{}")
            .await?;

        let providers: Vec<Arc<dyn GameProvider>> = if let Some(filter_id) = provider_filter {
            self.registry.get(filter_id).into_iter().collect()
        } else {
            self.registry.all().to_vec()
        };

        let semaphore = Arc::new(Semaphore::new(MAX_CONCURRENT_PROVIDERS));
        let mut handles = Vec::with_capacity(providers.len());

        for provider in providers {
            let permit = Arc::clone(&semaphore);
            let db = self.db.clone();
            let events = Arc::clone(&self.events);
            let run_id_clone = run_id.clone();
            let token = cancel.child_token();

            handles.push(tokio::spawn(async move {
                let _guard = permit.acquire().await;
                discover_single_provider(provider, db, events, &run_id_clone, token).await
            }));
        }

        let mut outcomes = Vec::new();
        let mut total_discovered = 0usize;
        let mut had_errors = false;

        for handle in handles {
            match handle.await {
                Ok(outcome) => {
                    total_discovered += outcome.discovered_count;
                    if outcome.error.is_some() {
                        had_errors = true;
                    }
                    outcomes.push(outcome);
                }
                Err(join_err) => {
                    had_errors = true;
                    warn!(error = %join_err, "Tarefa de descoberta interrompida inesperadamente");
                }
            }
        }

        // Detect and persist cross-launcher dependencies (EA / Ubisoft / Rockstar) for installed games
        if !cancel.is_cancelled() {
            sync_cross_launcher_dependencies(&self.db, &cancel).await;
        }

        let status = if cancel.is_cancelled() {
            "cancelled"
        } else if had_errors {
            "partial"
        } else {
            "completed"
        };

        let summary = DiscoverySummary {
            run_id: run_id.clone(),
            status: status.to_string(),
            total_discovered,
            duration_ms: started.elapsed().as_millis() as u64,
            providers: outcomes,
        };

        let summary_json = serde_json::to_string(&summary)?;
        self.db
            .record_discovery_run(&run_id, trigger_kind, status, &summary_json)
            .await?;

        info!(
            run_id = %summary.run_id,
            status = %summary.status,
            total_discovered = summary.total_discovered,
            duration_ms = summary.duration_ms,
            "Execução de descoberta concluída"
        );

        self.events.emit_discovery_completed(summary.clone());
        Ok(summary)
    }
}

async fn discover_single_provider(
    provider: Arc<dyn GameProvider>,
    db: NexusDatabase,
    events: Arc<dyn EventSink>,
    run_id: &str,
    cancel: CancellationToken,
) -> ProviderDiscoveryOutcome {
    let descriptor = provider.descriptor();
    let provider_id = descriptor.id.clone();
    let started = Instant::now();

    if descriptor.implementation_status == ImplementationStatus::Planned {
        return ProviderDiscoveryOutcome {
            provider_id,
            client_detected: false,
            discovered_count: 0,
            duration_ms: started.elapsed().as_millis() as u64,
            error: None,
        };
    }

    events.emit_discovery_progress(DiscoveryProgressEvent {
        run_id: run_id.to_string(),
        provider_id: provider_id.clone(),
        stage: "detecting_client".into(),
        discovered_so_far: 0,
        message: format!("Detectando cliente {}", descriptor.display_name),
    });

    let ctx = DiscoveryContext::new(cancel.clone());
    let detection = match tokio::time::timeout(PROVIDER_TIMEOUT, provider.detect_client(&ctx)).await
    {
        Ok(Ok(det)) => det,
        Ok(Err(err)) => {
            let safe_err = redact_sensitive_text(&err.to_string());
            let _ = db
                .record_provider_detection(
                    &provider_id,
                    &ClientDetection {
                        detected: false,
                        exe_path: None,
                        version: None,
                        detection_source: None,
                        notes: None,
                    },
                    Some(&safe_err),
                )
                .await;
            return ProviderDiscoveryOutcome {
                provider_id,
                client_detected: false,
                discovered_count: 0,
                duration_ms: started.elapsed().as_millis() as u64,
                error: Some(safe_err),
            };
        }
        Err(_) => {
            let msg = format!("Timeout ao detectar provedor {provider_id}");
            let _ = db
                .record_provider_detection(
                    &provider_id,
                    &ClientDetection {
                        detected: false,
                        exe_path: None,
                        version: None,
                        detection_source: None,
                        notes: None,
                    },
                    Some(&msg),
                )
                .await;
            return ProviderDiscoveryOutcome {
                provider_id,
                client_detected: false,
                discovered_count: 0,
                duration_ms: started.elapsed().as_millis() as u64,
                error: Some(msg),
            };
        }
    };

    if let Err(err) = db
        .record_provider_detection(&provider_id, &detection, None)
        .await
    {
        warn!(provider = %provider_id, error = %err, "Falha ao salvar status de detecção");
    }

    if !detection.detected {
        return ProviderDiscoveryOutcome {
            provider_id,
            client_detected: false,
            discovered_count: 0,
            duration_ms: started.elapsed().as_millis() as u64,
            error: None,
        };
    }

    events.emit_discovery_progress(DiscoveryProgressEvent {
        run_id: run_id.to_string(),
        provider_id: provider_id.clone(),
        stage: "discovering_installations".into(),
        discovered_so_far: 0,
        message: format!("Lendo bibliotecas de {}", descriptor.display_name),
    });

    match tokio::time::timeout(PROVIDER_TIMEOUT, provider.discover_installations(&ctx)).await {
        Ok(Ok(OperationOutcome::Supported(items))) => {
            let mut persisted = 0usize;
            let mut last_persist_err: Option<String> = None;
            let mut active_external_ids: Vec<String> = Vec::with_capacity(items.len());
            let mut active_installations: Vec<(String, String)> = Vec::new();
            for item in items {
                if cancel.is_cancelled() {
                    break;
                }
                if matches!(provider_id.as_str(), "gamewave" | "recomps")
                    && db
                        .is_excluded_from_reimport(&provider_id, &item.title, &item.install_path)
                        .await
                        .unwrap_or(false)
                {
                    continue;
                }
                active_external_ids.push(item.external_id.clone());
                let norm_path = normalize_windows_path(&item.install_path);
                if item.install_state != InstallState::Uninstalled || !norm_path.is_empty() {
                    active_installations.push((item.external_id.clone(), norm_path));
                }
                match db.upsert_discovered_installation(&item).await {
                    Ok(_) => persisted += 1,
                    Err(err) => {
                        let safe_err = redact_sensitive_text(&err.to_string());
                        warn!(
                            provider = %provider_id,
                            external_id = %item.external_id,
                            error = %safe_err,
                            "Falha ao persistir instalação descoberta"
                        );
                        last_persist_err = Some(safe_err);
                    }
                }
            }
            // Keep Hydra & GameWave tabs strictly synchronized with active local library entries
            if (provider_id == "hydra" || provider_id == "gamewave")
                && !cancel.is_cancelled()
                && last_persist_err.is_none()
            {
                let _ = db
                    .prune_stale_provider_games(&provider_id, &active_external_ids)
                    .await;
            }
            if provider_id == "gog" && !cancel.is_cancelled() {
                let _ = db.cleanup_gog_placeholder_entries().await;
            }
            // Reconcile uninstalled or moved games for every non-manual provider so removed titles
            // immediately transition out of `Instalados` / `Armazenamento` without losing user data
            if provider_id != "manual" && !cancel.is_cancelled() && last_persist_err.is_none() {
                match db
                    .reconcile_provider_installations(&provider_id, &active_installations)
                    .await
                {
                    Ok((removed, missing_vol)) if removed > 0 || missing_vol > 0 => {
                        info!(
                            provider = %provider_id,
                            removed,
                            missing_vol,
                            "Instalações reconciliadas após descoberta"
                        );
                    }
                    Err(err) => {
                        warn!(
                            provider = %provider_id,
                            error = %err,
                            "Falha ao reconciliar instalações removidas"
                        );
                    }
                    _ => {}
                }
            }
            let _ = db
                .mark_provider_synced(&provider_id, last_persist_err.as_deref())
                .await;
            ProviderDiscoveryOutcome {
                provider_id,
                client_detected: true,
                discovered_count: persisted,
                duration_ms: started.elapsed().as_millis() as u64,
                error: last_persist_err,
            }
        }
        Ok(Ok(OperationOutcome::Unsupported { .. })) => {
            let _ = db.mark_provider_synced(&provider_id, None).await;
            ProviderDiscoveryOutcome {
                provider_id,
                client_detected: true,
                discovered_count: 0,
                duration_ms: started.elapsed().as_millis() as u64,
                error: None,
            }
        }
        Ok(Err(err)) => {
            let safe_err = redact_sensitive_text(&err.to_string());
            let _ = db.mark_provider_synced(&provider_id, Some(&safe_err)).await;
            ProviderDiscoveryOutcome {
                provider_id,
                client_detected: true,
                discovered_count: 0,
                duration_ms: started.elapsed().as_millis() as u64,
                error: Some(safe_err),
            }
        }
        Err(_) => {
            let msg = format!("Timeout ao descobrir jogos de {provider_id}");
            let _ = db.mark_provider_synced(&provider_id, Some(&msg)).await;
            ProviderDiscoveryOutcome {
                provider_id,
                client_detected: true,
                discovered_count: 0,
                duration_ms: started.elapsed().as_millis() as u64,
                error: Some(msg),
            }
        }
    }
}

async fn sync_cross_launcher_dependencies(db: &NexusDatabase, cancel: &CancellationToken) {
    let Ok(installations) = db.list_installed_for_dependency_scan().await else {
        return;
    };

    let mut total_deps = 0usize;
    for (inst_id, game_id, provider_id, install_path) in installations {
        if cancel.is_cancelled() {
            break;
        }
        let path = std::path::PathBuf::from(&install_path);
        let detected = detect_installation_dependencies(&provider_id, &path);
        let mapped: Vec<(String, bool, Option<String>)> = detected
            .into_iter()
            .map(|d| (d.required_provider_id, d.is_mandatory, Some(d.notes)))
            .collect();
        total_deps += mapped.len();
        if let Err(err) = db
            .replace_installation_dependencies(inst_id, game_id, &mapped)
            .await
        {
            warn!(
                installation_id = %inst_id,
                error = %err,
                "Falha ao persistir dependências cruzadas de launcher"
            );
        }
    }

    if total_deps > 0 {
        info!(
            total_deps,
            "Dependências cruzadas de launchers secundários atualizadas"
        );
    }
}
