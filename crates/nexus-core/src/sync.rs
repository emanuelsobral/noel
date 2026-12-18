use std::collections::HashMap;
use std::future::Future;
use std::sync::Arc;
use std::time::{Duration, Instant};

use nexus_database::NexusDatabase;
use nexus_domain::{
    AccountConnectionStatus, DiscoveredInstallation, DiscoveredLaunchTarget, EntitlementType,
    GameKind, InstallState, LaunchTargetKind, SyncProgressEvent, SyncProviderResult, SyncRunStatus,
    SyncRunView, SyncSummary, redact_sensitive_text, validate_launcher_uri,
};
use reqwest::Client;
use serde::Deserialize;
use tokio::sync::{Mutex, Semaphore};
use tokio_util::sync::CancellationToken;
use tracing::{info, warn};
use uuid::Uuid;

use crate::CoreError;
use crate::auth::AuthService;
use crate::discovery::DiscoveryEngine;
use crate::events::EventSink;
use crate::steam_api::SteamWebApiService;

fn import_status(saved: usize, failures: usize, warning: bool) -> SyncRunStatus {
    if failures > 0 && saved == 0 {
        SyncRunStatus::Failed
    } else if failures > 0 || warning {
        SyncRunStatus::Partial
    } else {
        SyncRunStatus::Completed
    }
}

const MAX_CONCURRENT_SYNCS: usize = 3;
const GOG_OWNED_GAMES_URL: &str = "https://embed.gog.com/user/data/games";
const GOG_PRODUCTS_BATCH_URL: &str = "https://api.gog.com/products";
const GOG_PRODUCTS_BATCH_SIZE: usize = 45;

/// Exponential backoff & rate-limit retry configuration for remote provider syncs.
#[derive(Debug, Clone, Copy)]
pub struct RetryPolicy {
    pub max_attempts: u32,
    pub base_delay_ms: u64,
    pub max_delay_ms: u64,
}

impl Default for RetryPolicy {
    fn default() -> Self {
        Self {
            max_attempts: 3,
            base_delay_ms: 800,
            max_delay_ms: 15_000,
        }
    }
}

impl RetryPolicy {
    /// Computes exponential backoff with deterministic bounded jitter (`[0..=25%]`) and respects
    /// optional `retry_after_secs` returned by HTTP `429` responses (capped at `max_delay_ms`).
    pub fn delay_for_attempt(&self, attempt: u32, retry_after_secs: Option<u64>) -> Duration {
        if let Some(secs) = retry_after_secs {
            let ms = secs.saturating_mul(1_000).min(self.max_delay_ms);
            return Duration::from_millis(ms.max(self.base_delay_ms));
        }
        let exp = attempt.saturating_sub(1).min(10);
        let raw = self.base_delay_ms.saturating_mul(1u64 << exp);
        let capped = raw.min(self.max_delay_ms);
        // Bounded jitter in [0, capped / 4] derived from current subsec nanos (zero extra RNG crates)
        let nanos = chrono::Utc::now().timestamp_subsec_nanos() as u64;
        let jitter_cap = (capped / 4).max(1);
        let jitter = nanos % jitter_cap;
        Duration::from_millis(capped.saturating_add(jitter).min(self.max_delay_ms))
    }
}

#[derive(Debug)]
pub enum SyncAttemptError {
    Transient {
        message: String,
        retry_after_secs: Option<u64>,
        rate_limited: bool,
    },
    AuthExpired(String),
    Fatal(String),
}

/// Executes an async operation with exponential backoff, jitter, `Retry-After`, and cancellation.
pub async fn execute_with_retry<T, F, Fut>(
    policy: RetryPolicy,
    cancel: &CancellationToken,
    mut on_retry: impl FnMut(u32, Duration),
    mut op: F,
) -> Result<(T, u32), (SyncAttemptError, u32)>
where
    F: FnMut(u32) -> Fut,
    Fut: Future<Output = Result<T, SyncAttemptError>>,
{
    let max_attempts = policy.max_attempts.max(1);
    for attempt in 1..=max_attempts {
        if cancel.is_cancelled() {
            return Err((
                SyncAttemptError::Fatal("Sincronização cancelada.".into()),
                attempt,
            ));
        }
        let attempt_result = tokio::select! {
            biased;
            _ = cancel.cancelled() => return Err((SyncAttemptError::Fatal("Sincronização cancelada.".into()), attempt)),
            result = op(attempt) => result,
        };
        match attempt_result {
            Ok(val) => return Ok((val, attempt)),
            Err(SyncAttemptError::Transient {
                message,
                retry_after_secs,
                rate_limited,
            }) => {
                if attempt >= max_attempts {
                    return Err((
                        SyncAttemptError::Transient {
                            message,
                            retry_after_secs,
                            rate_limited,
                        },
                        attempt,
                    ));
                }
                let delay = policy.delay_for_attempt(attempt, retry_after_secs);
                on_retry(attempt + 1, delay);
                tokio::select! {
                    _ = cancel.cancelled() => {
                        return Err((
                            SyncAttemptError::Fatal("Sincronização cancelada.".into()),
                            attempt,
                        ));
                    }
                    _ = tokio::time::sleep(delay) => {}
                }
            }
            Err(non_retryable) => return Err((non_retryable, attempt)),
        }
    }
    Err((
        SyncAttemptError::Fatal("Número máximo de tentativas excedido.".into()),
        max_attempts,
    ))
}

#[derive(Debug, Deserialize)]
struct GogOwnedIdsResponse {
    #[serde(default)]
    owned: Vec<u64>,
}

#[derive(Debug, Deserialize)]
struct GogApiProduct {
    id: u64,
    title: Option<String>,
    #[serde(default)]
    game_type: Option<String>,
    #[serde(default)]
    is_secret: bool,
}

fn is_valid_gog_base_game(prod: &GogApiProduct) -> Option<String> {
    if prod.is_secret {
        return None;
    }
    let kind = prod.game_type.as_deref().unwrap_or_default();
    if !kind.eq_ignore_ascii_case("game") {
        return None;
    }
    prod.title
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_string)
}

/// Coordinates online account synchronization and local refreshes with bounded concurrency,
/// per-provider locking, exponential backoff, rate limits, cancellation, and persistent `sync_runs`.
pub struct SyncManager {
    db: NexusDatabase,
    auth: AuthService,
    steam_api: Arc<SteamWebApiService>,
    discovery: Arc<DiscoveryEngine>,
    events: Arc<dyn EventSink>,
    http: Client,
    global_semaphore: Arc<Semaphore>,
    provider_locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    retry_policy: RetryPolicy,
}

impl SyncManager {
    pub fn new(
        db: NexusDatabase,
        auth: AuthService,
        steam_api: Arc<SteamWebApiService>,
        discovery: Arc<DiscoveryEngine>,
        events: Arc<dyn EventSink>,
    ) -> Result<Self, CoreError> {
        let http = Client::builder()
            .timeout(Duration::from_secs(20))
            .user_agent(concat!("NEXUS-Gaming-Hub/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| {
                CoreError::Config(format!("falha ao inicializar cliente HTTP Sync: {e}"))
            })?;
        Ok(Self {
            db,
            auth,
            steam_api,
            discovery,
            events,
            http,
            global_semaphore: Arc::new(Semaphore::new(MAX_CONCURRENT_SYNCS)),
            provider_locks: Mutex::new(HashMap::new()),
            retry_policy: RetryPolicy::default(),
        })
    }

    async fn lock_for_provider(&self, provider_id: &str) -> Arc<Mutex<()>> {
        let mut map = self.provider_locks.lock().await;
        map.entry(provider_id.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }

    pub async fn list_recent_sync_runs(&self, limit: i64) -> Result<Vec<SyncRunView>, CoreError> {
        Ok(self.db.list_recent_sync_runs(limit).await?)
    }

    /// Synchronizes a single provider (online API when account is connected, else local discovery).
    pub async fn sync_provider(
        &self,
        provider_id: &str,
        trigger_kind: &str,
        cancel: CancellationToken,
    ) -> Result<SyncProviderResult, CoreError> {
        let pid = provider_id.trim().to_string();
        let batch_run_id = Uuid::new_v4().to_string();
        let result = self
            .sync_provider_inner(&batch_run_id, &pid, trigger_kind, cancel)
            .await;

        let summary = SyncSummary {
            run_id: batch_run_id,
            status: result.status,
            total_synced: result.items_synced,
            total_added: result.items_added,
            duration_ms: result.duration_ms,
            providers: vec![result.clone()],
        };
        self.events.emit_sync_completed(summary);
        Ok(result)
    }

    /// Synchronizes all connected online accounts concurrently (bounded by `MAX_CONCURRENT_SYNCS`).
    pub async fn sync_all_connected(
        &self,
        trigger_kind: &str,
        cancel: CancellationToken,
    ) -> Result<SyncSummary, CoreError> {
        let started = Instant::now();
        let batch_run_id = Uuid::new_v4().to_string();

        let accounts = self.db.list_accounts().await?;
        let mut target_providers: Vec<String> = accounts
            .into_iter()
            .filter(|a| {
                matches!(
                    a.status,
                    AccountConnectionStatus::Connected | AccountConnectionStatus::Expired
                )
            })
            .map(|a| a.provider_id)
            .collect();

        // Also include Steam if Web API key is stored even if account row wasn't created yet
        if !target_providers.iter().any(|p| p == "steam")
            && self
                .steam_api
                .status()
                .await
                .is_ok_and(|s| s.configured && s.steam_id.is_some())
        {
            target_providers.push("steam".into());
        }

        if target_providers.is_empty() {
            let summary = SyncSummary {
                run_id: batch_run_id,
                status: SyncRunStatus::Completed,
                total_synced: 0,
                total_added: 0,
                duration_ms: started.elapsed().as_millis() as u64,
                providers: vec![],
            };
            self.events.emit_sync_completed(summary.clone());
            return Ok(summary);
        }

        let mut provider_results = Vec::with_capacity(target_providers.len());
        for pid in target_providers {
            if !crate::background::proceed(&cancel).await {
                provider_results.push(SyncProviderResult {
                    provider_id: pid,
                    status: SyncRunStatus::Cancelled,
                    items_synced: 0,
                    items_added: 0,
                    items_updated: 0,
                    attempts: 0,
                    duration_ms: 0,
                    warning: None,
                    error: Some("Sincronização cancelada.".into()),
                });
                continue;
            }
            let res = self
                .sync_provider_inner(&batch_run_id, &pid, trigger_kind, cancel.child_token())
                .await;
            provider_results.push(res);
        }

        let total_synced = provider_results.iter().map(|r| r.items_synced).sum();
        let total_added = provider_results.iter().map(|r| r.items_added).sum();
        let any_incomplete = provider_results
            .iter()
            .any(|r| r.status != SyncRunStatus::Completed);
        let all_failed = !provider_results.is_empty()
            && provider_results
                .iter()
                .all(|r| matches!(r.status, SyncRunStatus::Failed | SyncRunStatus::RateLimited));

        let overall_status = if cancel.is_cancelled() {
            SyncRunStatus::Cancelled
        } else if all_failed {
            SyncRunStatus::Failed
        } else if any_incomplete {
            SyncRunStatus::Partial
        } else {
            SyncRunStatus::Completed
        };

        let summary = SyncSummary {
            run_id: batch_run_id,
            status: overall_status,
            total_synced,
            total_added,
            duration_ms: started.elapsed().as_millis() as u64,
            providers: provider_results,
        };
        self.events.emit_sync_completed(summary.clone());
        Ok(summary)
    }

    async fn sync_provider_inner(
        &self,
        batch_run_id: &str,
        provider_id: &str,
        trigger_kind: &str,
        cancel: CancellationToken,
    ) -> SyncProviderResult {
        let started = Instant::now();
        let run_uuid = Uuid::new_v4();
        let start = async {
            let account_id = self
                .db
                .get_account_for_provider(provider_id)
                .await?
                .map(|(acc, _)| acc.id);
            self.db
                .start_sync_run(run_uuid, provider_id, account_id, trigger_kind)
                .await
        };
        if start.await.is_err() {
            return SyncProviderResult {
                provider_id: provider_id.into(),
                status: SyncRunStatus::Failed,
                items_synced: 0,
                items_added: 0,
                items_updated: 0,
                attempts: 0,
                duration_ms: started.elapsed().as_millis() as u64,
                warning: None,
                error: Some("Não foi possível iniciar o registro da sincronização.".into()),
            };
        }

        let provider_lock = self.lock_for_provider(provider_id).await;
        let _provider_guard = provider_lock.lock().await;
        let _global_permit = self.global_semaphore.acquire().await;

        self.events.emit_sync_progress(SyncProgressEvent {
            run_id: batch_run_id.to_string(),
            provider_id: provider_id.to_string(),
            stage: "syncing".into(),
            attempt: 1,
            message: format!("Sincronizando biblioteca de {provider_id}..."),
            done: false,
        });

        let work = async {
            match provider_id {
                "steam" => {
                    self.sync_steam_with_retry(batch_run_id, &cancel, started)
                        .await
                }
                "gog" => {
                    self.sync_gog_with_retry(batch_run_id, &cancel, started)
                        .await
                }
                _ => {
                    // Delegate to local incremental discovery for offline-only providers
                    match self
                        .discovery
                        .run_discovery(trigger_kind, Some(provider_id), cancel.clone())
                        .await
                    {
                        Ok(summary) => {
                            let outcome = summary.providers.into_iter().next();
                            let count = outcome.as_ref().map_or(0, |o| o.discovered_count);
                            let err = outcome.and_then(|o| o.error).or_else(|| {
                                (summary.status != "completed")
                                    .then(|| "Descoberta local incompleta.".into())
                            });
                            SyncProviderResult {
                                provider_id: provider_id.to_string(),
                                status: import_status(count, usize::from(err.is_some()), false),
                                items_synced: count,
                                items_added: 0,
                                items_updated: count,
                                attempts: 1,
                                duration_ms: started.elapsed().as_millis() as u64,
                                warning: None,
                                error: err,
                            }
                        }
                        Err(err) => SyncProviderResult {
                            provider_id: provider_id.to_string(),
                            status: SyncRunStatus::Failed,
                            items_synced: 0,
                            items_added: 0,
                            items_updated: 0,
                            attempts: 1,
                            duration_ms: started.elapsed().as_millis() as u64,
                            warning: None,
                            error: Some(redact_sensitive_text(&err.to_string())),
                        },
                    }
                }
            }
        };
        // Let nested discovery persist its terminal status before finishing this run.
        let mut result = work.await;
        if cancel.is_cancelled() {
            result.status = SyncRunStatus::Cancelled;
            result.warning = Some("Sincronização cancelada.".into());
            result.error = None;
        }

        if self.db.finish_sync_run(run_uuid, &result).await.is_err() {
            if result.status == SyncRunStatus::Completed {
                result.status = SyncRunStatus::Partial;
            }
            result
                .error
                .get_or_insert_with(|| "Falha ao registrar resultado da sincronização.".into());
        }

        self.events.emit_sync_progress(SyncProgressEvent {
            run_id: batch_run_id.to_string(),
            provider_id: provider_id.to_string(),
            stage: "done".into(),
            attempt: result.attempts,
            message: result
                .error
                .clone()
                .or_else(|| result.warning.clone())
                .unwrap_or_else(|| {
                    format!(
                        "{} sincronizado ({} jogos).",
                        provider_id, result.items_synced
                    )
                }),
            done: true,
        });

        result
    }

    async fn sync_steam_with_retry(
        &self,
        batch_run_id: &str,
        cancel: &CancellationToken,
        started: Instant,
    ) -> SyncProviderResult {
        // First verify Steam Web API key is configured; if only OpenID is connected, refresh local discovery
        let web_configured = match self.steam_api.status().await {
            Ok(status) => status.configured,
            Err(_) => {
                return self
                    .handle_sync_error(
                        "steam",
                        SyncAttemptError::Fatal("Falha ao consultar configuração Steam.".into()),
                        0,
                        started,
                    )
                    .await;
            }
        };
        if !web_configured {
            let local = self
                .discovery
                .run_discovery("sync_steam_local", Some("steam"), cancel.clone())
                .await;
            let count = match local {
                Ok(summary) if summary.status == "completed" => summary.total_discovered,
                _ => {
                    return self
                        .handle_sync_error(
                            "steam",
                            SyncAttemptError::Fatal("Falha na descoberta local da Steam.".into()),
                            1,
                            started,
                        )
                        .await;
                }
            };
            return SyncProviderResult {
                provider_id: "steam".into(),
                status: SyncRunStatus::Partial,
                items_synced: count,
                items_added: 0,
                items_updated: count,
                attempts: 1,
                duration_ms: started.elapsed().as_millis() as u64,
                warning: Some(
                    "Conta Steam conectada via OpenID. Para importar também jogos não instalados, adicione sua Steam Web API Key em Configurações.".into(),
                ),
                error: None,
            };
        }

        let events = Arc::clone(&self.events);
        let run_id_owned = batch_run_id.to_string();
        let steam_api = Arc::clone(&self.steam_api);

        let res = execute_with_retry(
            self.retry_policy,
            cancel,
            |next_attempt, delay| {
                events.emit_sync_progress(SyncProgressEvent {
                    run_id: run_id_owned.clone(),
                    provider_id: "steam".into(),
                    stage: "retrying".into(),
                    attempt: next_attempt,
                    message: format!(
                        "Limite temporário Steam; nova tentativa {next_attempt} em {}s...",
                        delay.as_secs().max(1)
                    ),
                    done: false,
                });
            },
            |_attempt| {
                let api = Arc::clone(&steam_api);
                async move {
                    match api.sync_owned_games(cancel).await {
                        Ok(summary) => Ok(summary),
                        Err(err) => {
                            let msg = redact_sensitive_text(&err.to_string());
                            if msg.contains("429") {
                                Err(SyncAttemptError::Transient {
                                    message: msg,
                                    retry_after_secs: Some(3),
                                    rate_limited: true,
                                })
                            } else if msg.contains("401") || msg.contains("403") {
                                Err(SyncAttemptError::AuthExpired(msg))
                            } else if msg.contains("rede")
                                || msg.contains("503")
                                || msg.contains("502")
                            {
                                Err(SyncAttemptError::Transient {
                                    message: msg,
                                    retry_after_secs: None,
                                    rate_limited: false,
                                })
                            } else {
                                Err(SyncAttemptError::Fatal(msg))
                            }
                        }
                    }
                }
            },
        )
        .await;

        match res {
            Ok((mut summary, attempts)) => {
                let mut account_failed = false;
                // Ensure `accounts` row exists and reflects real Steam persona name if API key was saved manually
                if let Ok(st) = self.steam_api.status().await
                    && let Some(ref sid) = st.steam_id
                {
                    let existing = self
                        .db
                        .get_account_for_provider("steam")
                        .await
                        .ok()
                        .flatten();
                    let (persona_name, avatar_url) =
                        self.auth.fetch_steam_persona_if_available(sid).await;
                    let auth_method = existing
                        .as_ref()
                        .map(|(a, _)| a.auth_method)
                        .unwrap_or(nexus_domain::AuthMethod::ApiKey);
                    let cred_ref = existing
                        .as_ref()
                        .map(|(_, r)| r.clone())
                        .unwrap_or_else(|| "web_api_key".into());
                    let display_name = persona_name
                        .or_else(|| existing.as_ref().map(|(a, _)| a.display_name.clone()))
                        .unwrap_or_else(|| format!("Steam {sid}"));
                    account_failed = self
                        .db
                        .upsert_account(&nexus_domain::UpsertAccountRecord {
                            provider_id: "steam".into(),
                            external_account_id: sid.clone(),
                            display_name,
                            avatar_url,
                            auth_method,
                            credential_ref: cred_ref,
                            status: AccountConnectionStatus::Connected,
                            scopes: vec!["owned_games:read".into()],
                            expires_at: None,
                        })
                        .await
                        .is_err();
                }
                if account_failed
                    || self
                        .db
                        .update_account_status(
                            "steam",
                            AccountConnectionStatus::Connected,
                            summary.warning.as_deref(),
                            summary.warning.is_none(),
                        )
                        .await
                        .is_err()
                {
                    summary.warning.get_or_insert_with(|| {
                        "Não foi possível atualizar o registro da conta Steam.".into()
                    });
                }
                let persisted = summary.updated + summary.newly_imported;
                let status = import_status(
                    persisted,
                    summary.total_owned.saturating_sub(persisted),
                    summary.warning.is_some(),
                );
                info!(
                    total = summary.total_owned,
                    added = summary.newly_imported,
                    attempts,
                    ?status,
                    persisted,
                    "Resultado da sincronização Steam"
                );
                SyncProviderResult {
                    provider_id: "steam".into(),
                    status,
                    items_synced: persisted,
                    items_added: summary.newly_imported,
                    items_updated: summary.updated,
                    attempts,
                    duration_ms: started.elapsed().as_millis() as u64,
                    warning: summary.warning,
                    error: None,
                }
            }
            Err((err, attempts)) => {
                self.handle_sync_error("steam", err, attempts, started)
                    .await
            }
        }
    }

    async fn sync_gog_with_retry(
        &self,
        batch_run_id: &str,
        cancel: &CancellationToken,
        started: Instant,
    ) -> SyncProviderResult {
        // Ensure valid OAuth token (auto-refreshes via refresh_token if expiring)
        let access_token = match self.auth.ensure_valid_gog_access_token().await {
            Ok(tok) => tok,
            Err(err) => {
                return SyncProviderResult {
                    provider_id: "gog".into(),
                    status: SyncRunStatus::Failed,
                    items_synced: 0,
                    items_added: 0,
                    items_updated: 0,
                    attempts: 1,
                    duration_ms: started.elapsed().as_millis() as u64,
                    warning: None,
                    error: Some(redact_sensitive_text(&err.to_string())),
                };
            }
        };

        let events = Arc::clone(&self.events);
        let run_id_owned = batch_run_id.to_string();
        let http = self.http.clone();
        let tok_clone = access_token.clone();

        let owned_res = execute_with_retry(
            self.retry_policy,
            cancel,
            |next_attempt, delay| {
                events.emit_sync_progress(SyncProgressEvent {
                    run_id: run_id_owned.clone(),
                    provider_id: "gog".into(),
                    stage: "retrying".into(),
                    attempt: next_attempt,
                    message: format!(
                        "GOG rate limit/erro transitório; tentativa {next_attempt} em {}s...",
                        delay.as_secs().max(1)
                    ),
                    done: false,
                });
            },
            |_attempt| {
                let client = http.clone();
                let bearer = tok_clone.clone();
                async move {
                    let resp = client
                        .get(GOG_OWNED_GAMES_URL)
                        .bearer_auth(&bearer)
                        .send()
                        .await
                        .map_err(|e| SyncAttemptError::Transient {
                            message: format!(
                                "Falha de rede ao consultar GOG: {}",
                                redact_sensitive_text(&e.to_string())
                            ),
                            retry_after_secs: None,
                            rate_limited: false,
                        })?;
                    let status = resp.status();
                    if status.as_u16() == 401 || status.as_u16() == 403 {
                        return Err(SyncAttemptError::AuthExpired(
                            "Sessão GOG expirada ou revogada (401/403). Reconecte sua conta."
                                .into(),
                        ));
                    }
                    if status.as_u16() == 429 {
                        let retry_after = resp
                            .headers()
                            .get("retry-after")
                            .and_then(|v| v.to_str().ok())
                            .and_then(|s| s.parse::<u64>().ok());
                        return Err(SyncAttemptError::Transient {
                            message: "Limite de requisições da API GOG atingido (429).".into(),
                            retry_after_secs: retry_after,
                            rate_limited: true,
                        });
                    }
                    if status.is_server_error() {
                        return Err(SyncAttemptError::Transient {
                            message: format!("API GOG indisponível temporariamente ({status})."),
                            retry_after_secs: None,
                            rate_limited: false,
                        });
                    }
                    if !status.is_success() {
                        return Err(SyncAttemptError::Fatal(format!(
                            "API GOG retornou status HTTP {status}."
                        )));
                    }
                    let payload: GogOwnedIdsResponse = resp.json().await.map_err(|_| {
                        SyncAttemptError::Fatal("Resposta JSON inválida da biblioteca GOG.".into())
                    })?;
                    Ok(payload.owned)
                }
            },
        )
        .await;

        let (owned_ids, attempts) = match owned_res {
            Ok(pair) => pair,
            Err((err, attempts)) => {
                return self.handle_sync_error("gog", err, attempts, started).await;
            }
        };

        // Remove any legacy numeric placeholder rows (`GOG Game <id>`) created from packs/DLCs
        let mut failures = usize::from(self.db.cleanup_gog_placeholder_entries().await.is_err());

        let existing_ids = match self.db.list_external_ids_for_provider("gog").await {
            Ok(ids) => ids,
            Err(_) => {
                return self
                    .handle_sync_error(
                        "gog",
                        SyncAttemptError::Fatal("Falha ao ler biblioteca GOG local.".into()),
                        attempts,
                        started,
                    )
                    .await;
            }
        };

        let mut new_ids: Vec<u64> = Vec::new();
        let mut updated = 0usize;
        for product_id in &owned_ids {
            let ext_id = product_id.to_string();
            if existing_ids.contains(&ext_id) {
                updated += 1;
            } else {
                new_ids.push(*product_id);
            }
        }

        // Batch-resolve only genuinely new GOG IDs via `https://api.gog.com/products?ids=...`
        // filtering strictly to `game_type == "game"` and `!is_secret` (excludes packs, DLCs,
        // and Amazon Prime wrapper SKUs — NEVER fabricates `"GOG Game <id>"` placeholders!)
        let mut added = 0usize;
        for chunk in new_ids.chunks(GOG_PRODUCTS_BATCH_SIZE) {
            if !crate::background::proceed(cancel).await {
                break;
            }
            let batch = tokio::select! {
                _ = cancel.cancelled() => break,
                products = self.fetch_gog_products_batch(chunk) => products,
            };
            let Some(products) = batch else {
                failures += 1;
                continue;
            };
            let mut pending = Vec::with_capacity(products.len());
            for prod in products {
                if cancel.is_cancelled() {
                    break;
                }
                let Some(title) = is_valid_gog_base_game(&prod) else {
                    continue;
                };
                let ext_id = prod.id.to_string();
                let uri = format!("goggalaxy://openGameView/{ext_id}");
                let safe_uri = validate_launcher_uri(&uri).unwrap_or_default();

                let item = DiscoveredInstallation {
                    provider_id: "gog".into(),
                    external_id: ext_id.clone(),
                    title,
                    game_kind: GameKind::DrmFree,
                    commercial_origin: Some("gog".into()),
                    entitlement_type: EntitlementType::OwnedPermanent,
                    install_path: String::new(),
                    volume_root: None,
                    size_bytes: None,
                    install_state: InstallState::Uninstalled,
                    discovery_source: "gog_oauth_api:api.gog.com/products".into(),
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
                        target_kind: LaunchTargetKind::ProtocolUri,
                        target_value: safe_uri,
                        working_dir: None,
                        allowed_args: vec![],
                        monitor_process_name: None,
                    },
                    source_metadata_json: serde_json::json!({
                        "gog_product_id": ext_id,
                        "source": "gog_oauth_api"
                    })
                    .to_string(),
                };

                pending.push(item);
            }
            for batch in pending.chunks(32) {
                if cancel.is_cancelled() {
                    break;
                }
                if self.db.import_chunk(batch, true).await.is_ok() {
                    added += batch.len();
                } else {
                    for item in batch {
                        if cancel.is_cancelled() {
                            break;
                        }
                        if self.db.upsert_discovered_installation(item).await.is_ok() {
                            added += 1;
                        } else {
                            failures += 1;
                        }
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(120)).await;
        }

        if cancel.is_cancelled() {
            return self
                .handle_sync_error(
                    "gog",
                    SyncAttemptError::Fatal("Sincronização cancelada.".into()),
                    attempts,
                    started,
                )
                .await;
        }
        if self
            .db
            .update_account_status(
                "gog",
                AccountConnectionStatus::Connected,
                None,
                failures == 0,
            )
            .await
            .is_err()
        {
            failures += 1;
        }
        let mut warning =
            (failures > 0).then(|| format!("GOG: {failures} falha(s) ao importar a biblioteca."));
        if self
            .db
            .mark_provider_synced("gog", warning.as_deref())
            .await
            .is_err()
        {
            failures += 1;
            warning = Some("Falha ao registrar a sincronização GOG.".into());
        }

        info!(
            total = updated + added,
            added, updated, attempts, failures, "Resultado da sincronização GOG"
        );

        SyncProviderResult {
            provider_id: "gog".into(),
            status: if cancel.is_cancelled() {
                SyncRunStatus::Cancelled
            } else {
                import_status(updated + added, failures, false)
            },
            items_synced: updated + added,
            items_added: added,
            items_updated: updated,
            attempts,
            duration_ms: started.elapsed().as_millis() as u64,
            warning,
            error: None,
        }
    }

    async fn fetch_gog_products_batch(&self, ids: &[u64]) -> Option<Vec<GogApiProduct>> {
        if ids.is_empty() {
            return None;
        }
        let ids_csv: String = ids.iter().map(u64::to_string).collect::<Vec<_>>().join(",");
        let Ok(resp) = self
            .http
            .get(GOG_PRODUCTS_BATCH_URL)
            .query(&[("ids", ids_csv.as_str())])
            .send()
            .await
        else {
            return None;
        };
        if !resp.status().is_success() {
            return None;
        }
        resp.json::<Vec<GogApiProduct>>().await.ok()
    }

    async fn handle_sync_error(
        &self,
        provider_id: &str,
        err: SyncAttemptError,
        attempts: u32,
        started: Instant,
    ) -> SyncProviderResult {
        let (status, message, acc_status) = match err {
            SyncAttemptError::AuthExpired(msg) => (
                SyncRunStatus::Failed,
                msg,
                Some(AccountConnectionStatus::Expired),
            ),
            SyncAttemptError::Transient {
                message,
                rate_limited,
                ..
            } => (
                if rate_limited {
                    SyncRunStatus::RateLimited
                } else {
                    SyncRunStatus::Failed
                },
                message,
                None,
            ),
            SyncAttemptError::Fatal(msg) => {
                let st = if msg.contains("cancelada") {
                    SyncRunStatus::Cancelled
                } else {
                    SyncRunStatus::Failed
                };
                (st, msg, None)
            }
        };

        if let Some(new_acc_status) = acc_status {
            let _ = self
                .db
                .update_account_status(provider_id, new_acc_status, Some(&message), false)
                .await;
        } else if status == SyncRunStatus::Failed {
            let _ = self
                .db
                .update_account_status(
                    provider_id,
                    AccountConnectionStatus::Error,
                    Some(&message),
                    false,
                )
                .await;
        }

        warn!(provider = %provider_id, attempts, error = %message, "Sincronização falhou");

        SyncProviderResult {
            provider_id: provider_id.to_string(),
            status,
            items_synced: 0,
            items_added: 0,
            items_updated: 0,
            attempts,
            duration_ms: started.elapsed().as_millis() as u64,
            warning: None,
            error: Some(message),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicU32, Ordering};

    use super::*;

    #[test]
    fn retry_policy_computes_bounded_exponential_backoff_and_respects_retry_after() {
        let policy = RetryPolicy {
            max_attempts: 4,
            base_delay_ms: 500,
            max_delay_ms: 5_000,
        };
        let d1 = policy.delay_for_attempt(1, None);
        assert!(d1 >= Duration::from_millis(500) && d1 <= Duration::from_millis(625));

        let d2 = policy.delay_for_attempt(2, None);
        assert!(d2 >= Duration::from_millis(1_000) && d2 <= Duration::from_millis(1_250));

        // Respects Retry-After while capping at max_delay_ms
        assert_eq!(
            policy.delay_for_attempt(1, Some(3)),
            Duration::from_millis(3_000)
        );
        assert_eq!(
            policy.delay_for_attempt(1, Some(60)),
            Duration::from_millis(5_000)
        );
    }

    #[tokio::test]
    async fn execute_with_retry_recovers_after_transient_429_and_stops_immediately_on_401()
    -> Result<(), Box<dyn std::error::Error>> {
        let policy = RetryPolicy {
            max_attempts: 3,
            base_delay_ms: 10,
            max_delay_ms: 50,
        };
        let cancel = CancellationToken::new();

        // 1. Transient rate-limit twice -> succeeds on attempt 3
        let calls = Arc::new(AtomicU32::new(0));
        let calls_ref = Arc::clone(&calls);
        let (val, attempts) = execute_with_retry(
            policy,
            &cancel,
            |_, _| {},
            |_| {
                let c = Arc::clone(&calls_ref);
                async move {
                    let n = c.fetch_add(1, Ordering::SeqCst) + 1;
                    if n < 3 {
                        Err(SyncAttemptError::Transient {
                            message: "429 rate limited".into(),
                            retry_after_secs: None,
                            rate_limited: true,
                        })
                    } else {
                        Ok(42usize)
                    }
                }
            },
        )
        .await
        .map_err(|(e, _)| format!("unexpected failure: {e:?}"))?;
        assert_eq!(val, 42);
        assert_eq!(attempts, 3);

        // 2. Non-retryable 401 AuthExpired stops after 1 attempt
        let auth_calls = Arc::new(AtomicU32::new(0));
        let auth_ref = Arc::clone(&auth_calls);
        let res: Result<(usize, u32), _> = execute_with_retry(
            policy,
            &cancel,
            |_, _| {},
            |_| {
                let c = Arc::clone(&auth_ref);
                async move {
                    c.fetch_add(1, Ordering::SeqCst);
                    Err(SyncAttemptError::AuthExpired("401 unauthorized".into()))
                }
            },
        )
        .await;
        assert!(res.is_err());
        assert_eq!(auth_calls.load(Ordering::SeqCst), 1);

        // 3. Cancellation stops backoff immediately
        let cancel_fast = CancellationToken::new();
        cancel_fast.cancel();
        let res_cancelled: Result<(usize, u32), _> =
            execute_with_retry(policy, &cancel_fast, |_, _| {}, |_| async { Ok(1usize) }).await;
        assert!(res_cancelled.is_err());
        Ok(())
    }

    #[tokio::test]
    async fn cancellation_interrupts_pending_request() {
        let cancel = CancellationToken::new();
        let result = tokio::time::timeout(
            Duration::from_secs(1),
            execute_with_retry(
                RetryPolicy::default(),
                &cancel,
                |_, _| {},
                |_| async {
                    cancel.cancel();
                    std::future::pending::<Result<(), SyncAttemptError>>().await
                },
            ),
        )
        .await;
        assert!(matches!(result, Ok(Err((SyncAttemptError::Fatal(_), 1)))));
    }

    #[test]
    fn import_status_distinguishes_partial_missing_and_failure() {
        assert_eq!(import_status(715, 0, false), SyncRunStatus::Completed);
        assert_eq!(import_status(713, 2, true), SyncRunStatus::Partial);
        assert_eq!(import_status(0, 0, true), SyncRunStatus::Partial);
        assert_eq!(import_status(0, 2, true), SyncRunStatus::Failed);
    }

    #[test]
    fn filters_out_gog_packs_dlcs_and_secret_skus() {
        let pack = GogApiProduct {
            id: 2139996491,
            title: Some("GreedFall – Gold Edition Amazon Prime".into()),
            game_type: Some("pack".into()),
            is_secret: false,
        };
        assert_eq!(is_valid_gog_base_game(&pack), None);

        let dlc = GogApiProduct {
            id: 123,
            title: Some("Soundtrack DLC".into()),
            game_type: Some("dlc".into()),
            is_secret: false,
        };
        assert_eq!(is_valid_gog_base_game(&dlc), None);

        let secret = GogApiProduct {
            id: 456,
            title: Some("Hidden Beta".into()),
            game_type: Some("game".into()),
            is_secret: true,
        };
        assert_eq!(is_valid_gog_base_game(&secret), None);

        let game = GogApiProduct {
            id: 1207658924,
            title: Some("The Witcher: Enhanced Edition".into()),
            game_type: Some("game".into()),
            is_secret: false,
        };
        assert_eq!(
            is_valid_gog_base_game(&game).as_deref(),
            Some("The Witcher: Enhanced Edition")
        );
    }
}
