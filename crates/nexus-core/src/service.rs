use std::sync::Arc;

use nexus_database::NexusDatabase;
use nexus_domain::{
    AccountView, AchievementSyncSummary, AchievementsOverview, AddRecompInput, AddRomFolderInput,
    ArtworkKind, BatchArtworkSummary, BatchImportLocalGameItem, BatchImportSummary,
    ClassicsOverview, CollectionView, ConflictResolutionAction, CreateCollectionInput,
    CreateTagInput, CreateWishlistItemInput, DashboardSummary, DiscoverySummary, EmulatorView,
    EpicCollectionImportSummary, ExportBackupResult, GameAchievementSummary, GameCardSummary,
    GameDetail, GameScreenshotView, GameWaveCatalogView, GamerStatisticsOverview,
    ImportConflictView, LaunchStatusEvent, LibraryFilter, ManualGameInput, OAuthStartResult,
    PlaySessionView, ProviderStatusView, RandomizerInput, RandomizerResult,
    RecompVerificationSummary, ReimportExclusionView, RelocateRecompResult, RemoveRecompResult,
    RetroAchievementsStatus, RomFolderView, RomScanSummary, SaveBackupRecord,
    ScannedLocalGameCandidate, SteamGridDbAsset, SteamGridDbGame, SteamGridDbStatus,
    SteamWebApiStatus, SteamWebApiSyncSummary, StorageOverview, SyncProviderResult, SyncRunView,
    SyncSummary, TagView, UpdateGameUserData, UpdateLocalLaunchInput, WishlistItemView,
};
use nexus_providers::{GameWaveProvider, ManualProvider, ProviderRegistry};
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::CoreError;
use crate::achievements::AchievementService;
use crate::artwork::ArtworkService;
use crate::auth::AuthService;
use crate::classics::ClassicsService;
use crate::discovery::DiscoveryEngine;
use crate::events::EventSink;
use crate::launch::{LaunchEngine, ProcessSpawner, WindowsProcessSpawner};
use crate::organization::OrganizationService;
use crate::paths::NexusPaths;
use crate::sessions::SessionMonitor;
use crate::steam_api::SteamWebApiService;
use crate::sync::SyncManager;

/// Only the owner keeps a strong reference. Finishing an older future can
/// never clear the handle of a replacement, even if either future is dropped.
#[derive(Default)]
struct OperationSlot(Mutex<std::sync::Weak<CancellationToken>>);

struct Operation(Arc<CancellationToken>);

impl Operation {
    fn token(&self) -> CancellationToken {
        self.0.as_ref().clone()
    }
}

impl Drop for Operation {
    fn drop(&mut self) {
        self.0.cancel();
    }
}

impl OperationSlot {
    async fn replace(&self) -> Operation {
        let mut slot = self.0.lock().await;
        if let Some(previous) = slot.upgrade() {
            previous.cancel();
        }
        let op = Operation(Arc::new(CancellationToken::new()));
        *slot = Arc::downgrade(&op.0);
        op
    }

    async fn try_start(&self) -> Option<Operation> {
        let mut slot = self.0.lock().await;
        if slot.upgrade().is_some() {
            return None;
        }
        let op = Operation(Arc::new(CancellationToken::new()));
        *slot = Arc::downgrade(&op.0);
        Some(op)
    }

    async fn cancel(&self) {
        if let Some(active) = self.0.lock().await.upgrade() {
            active.cancel();
        }
    }
}

/// Primary application facade decoupling desktop UI (and future CLI/Console Mode) from internals.
pub struct NexusCore {
    paths: NexusPaths,
    db: NexusDatabase,
    events: Arc<dyn EventSink>,
    discovery: Arc<DiscoveryEngine>,
    launcher: LaunchEngine,
    artwork: ArtworkService,
    pub(crate) steam_api: Arc<SteamWebApiService>,
    auth: AuthService,
    sync_manager: Arc<SyncManager>,
    achievements: Arc<AchievementService>,
    classics: Arc<ClassicsService>,
    organization: Arc<OrganizationService>,
    activity: crate::background::Activity,
    library_ready: CancellationToken,
    session_monitor: Mutex<Option<SessionMonitor>>,
    active_discovery_cancel: OperationSlot,
    active_batch_art_cancel: OperationSlot,
    active_sync_cancel: OperationSlot,
    active_ach_sync_cancel: OperationSlot,
}

impl NexusCore {
    pub async fn initialize(
        paths: NexusPaths,
        events: Arc<dyn EventSink>,
    ) -> Result<Self, CoreError> {
        let db = NexusDatabase::connect_file(paths.db_path()).await?;
        let registry = Arc::new(ProviderRegistry::with_phase2f_defaults());
        let discovery = Arc::new(DiscoveryEngine::new(
            db.clone(),
            registry,
            Arc::clone(&events),
        ));
        discovery.sync_provider_descriptors().await?;

        let spawner: Arc<dyn ProcessSpawner> = Arc::new(WindowsProcessSpawner);
        let launcher = LaunchEngine::new(db.clone(), Arc::clone(&events), spawner);
        let artwork = ArtworkService::new(db.clone(), paths.clone())?;
        // Merging canonical IDs is reserved for explicit user actions.
        let steam_api = Arc::new(SteamWebApiService::new(db.clone())?);
        let auth = AuthService::new(db.clone())?;
        let sync_manager = Arc::new(SyncManager::new(
            db.clone(),
            auth.clone(),
            Arc::clone(&steam_api),
            Arc::clone(&discovery),
            Arc::clone(&events),
        )?);
        let achievements = Arc::new(AchievementService::new(db.clone())?);
        let classics = Arc::new(ClassicsService::new(db.clone(), paths.clone())?);
        let organization = Arc::new(OrganizationService::new(db.clone(), paths.clone()));

        Ok(Self {
            paths,
            db,
            events,
            discovery,
            launcher,
            artwork,
            steam_api,
            auth,
            sync_manager,
            achievements,
            classics,
            organization,
            activity: Default::default(),
            library_ready: CancellationToken::new(),
            session_monitor: Mutex::new(None),
            active_discovery_cancel: OperationSlot::default(),
            active_batch_art_cancel: OperationSlot::default(),
            active_sync_cancel: OperationSlot::default(),
            active_ach_sync_cancel: OperationSlot::default(),
        })
    }

    fn queue_covers(&self, filter: Option<&str>) {
        let activity = self.activity.clone();
        let art = self.artwork.clone();
        let events = Arc::clone(&self.events);
        let filter = filter.map(str::to_owned);
        tokio::spawn(async move {
            activity
                .automatic(async {
                    let provider_filter = filter.as_deref();
                    let token = CancellationToken::new();
                    for target_provider in [
                        "hydra",
                        "gamewave",
                        "hytale",
                        "horizon",
                        "rockstar",
                        "battlenet",
                    ] {
                        if provider_filter.is_none() || provider_filter == Some(target_provider) {
                            if !crate::background::proceed(&token).await {
                                return;
                            }
                            let _ = art
                                .auto_fill_provider_missing_artwork(target_provider, &token)
                                .await;
                        }
                    }

                    for provider in ["epic", "amazon", "ubisoft", "xbox"] {
                        if provider_filter.is_some_and(|id| id != provider) {
                            continue;
                        }
                        crate::background::checkpoint().await;
                        let updated = match provider {
                            "epic" => art.auto_fill_epic_official_covers().await,
                            "amazon" => art.auto_fill_amazon_official_covers().await,
                            "ubisoft" => art.auto_fill_ubisoft_official_covers().await,
                            _ => art.auto_fill_xbox_official_covers().await,
                        };
                        if updated > 0 {
                            events.emit_batch_artwork_progress(
                                nexus_domain::BatchArtworkProgressEvent {
                                    processed: updated,
                                    total: updated,
                                    updated,
                                    skipped: 0,
                                    failed: 0,
                                    current_game_title: None,
                                    done: true,
                                    cancelled: false,
                                },
                            );
                        }
                    }
                })
                .await;
        });
    }

    async fn maintenance(&self) {
        use crate::background::checkpoint;
        checkpoint().await;
        if matches!(self.db.get_preference("icon_cleanup_v1").await, Ok(None))
            && (self.artwork.purge_cached_icons().await.is_err()
                || self
                    .db
                    .set_preference("icon_cleanup_v1", "true")
                    .await
                    .is_err())
        {
            tracing::warn!("Falha ao limpar cache de ícones");
        }
        checkpoint().await;
        match tokio::task::spawn_blocking(nexus_providers::EpicProvider::collect_dlc_app_ids).await
        {
            Ok(ids) => {
                checkpoint().await;
                if self
                    .db
                    .remove_provider_dlc_entries("epic", &ids)
                    .await
                    .is_err()
                {
                    tracing::warn!("Falha ao arquivar conteúdos adicionais da Epic");
                }
            }
            Err(_) => tracing::warn!("Falha ao ler catálogo da Epic"),
        }
        checkpoint().await;
        if self.verify_recomps_installations().await.is_err() {
            tracing::warn!("Falha ao verificar Recomps");
        }
        checkpoint().await;
        if let Some(op) = self.active_discovery_cancel.try_start().await {
            match self
                .discovery
                .run_discovery("startup", None, op.token())
                .await
            {
                Ok(summary) if summary.status == "completed" => self.queue_covers(None),
                Ok(_) => (),
                Err(_) => tracing::warn!("Falha na descoberta inicial"),
            }
        }
        checkpoint().await;
        if self.sync_local_achievements().await.is_err() {
            tracing::warn!("Falha ao importar conquistas locais");
        }
    }

    async fn account_updates(&self) {
        use crate::background::checkpoint;
        let mut trigger = "startup";
        loop {
            checkpoint().await;
            if let Some(op) = self.active_sync_cancel.try_start().await
                && self
                    .sync_manager
                    .sync_all_connected(trigger, op.token())
                    .await
                    .is_err()
            {
                tracing::warn!(trigger, "Falha na sincronização automática");
            }
            if trigger == "startup" {
                checkpoint().await;
                if self.sync_missing_played_achievements().await.is_err() {
                    tracing::warn!("Falha ao buscar conquistas pendentes");
                }
            }
            trigger = "scheduled";
            tokio::time::sleep(std::time::Duration::from_secs(1800)).await;
        }
    }

    pub async fn run_background(&self, logo: impl Fn(Uuid), media: impl Fn(Uuid)) {
        use tokio::time::{Duration, sleep, timeout};
        self.start_session_monitor().await;
        let started = std::time::Instant::now();
        let ready = timeout(Duration::from_secs(5), self.library_ready.cancelled())
            .await
            .is_ok();
        tracing::info!(
            ready,
            wait_ms = started.elapsed().as_millis() as u64,
            "Leitura inicial da biblioteca"
        );
        sleep(Duration::from_millis(500)).await;
        self.activity
            .automatic(async {
                self.maintenance().await;
                tokio::join!(
                    self.account_updates(),
                    async {
                        crate::background::checkpoint().await;
                        if self.fill_library_logos(logo).await.is_err() {
                            tracing::warn!("Falha ao atualizar logos");
                        }
                    },
                    async {
                        crate::background::checkpoint().await;
                        if crate::game_media::refresh_library(self, media)
                            .await
                            .is_err()
                        {
                            tracing::warn!("Falha ao atualizar galerias");
                        }
                    }
                );
            })
            .await;
    }

    pub fn paths(&self) -> &NexusPaths {
        &self.paths
    }

    pub fn db(&self) -> &NexusDatabase {
        &self.db
    }

    pub async fn run_discovery(
        &self,
        trigger_kind: &str,
        provider_filter: Option<&str>,
    ) -> Result<DiscoverySummary, CoreError> {
        let op = self.active_discovery_cancel.replace().await;
        let token = op.token();

        let result = self
            .discovery
            .run_discovery(trigger_kind, provider_filter, token.clone())
            .await;

        // Auto-populate first SteamGridDB artwork for Hydra & GameWave games that lack local covers
        // and cache official Amazon covers asynchronously in the background
        // (skipped during offline unit/integration test runs via trigger_kind check)
        if result
            .as_ref()
            .is_ok_and(|summary| summary.status == "completed")
            && !token.is_cancelled()
            && !trigger_kind.starts_with("real_validation")
            && trigger_kind != "test"
        {
            self.queue_covers(provider_filter);
            if trigger_kind != "startup"
                && (provider_filter.is_none()
                    || matches!(provider_filter, Some("recomps") | Some("gamewave")))
            {
                let _ = self.classics.verify_recomps_installations().await;
            }
            if trigger_kind == "manual"
                && !token.is_cancelled()
                && matches!(provider_filter, None | Some("steam" | "gog"))
                && let Some(refresh) = self.active_sync_cancel.try_start().await
            {
                let sm = Arc::clone(&self.sync_manager);
                let pf = provider_filter.map(str::to_string);
                tokio::spawn(async move {
                    let sync_cancel = refresh.token();
                    match pf.as_deref() {
                        None => {
                            let _ = sm
                                .sync_all_connected("discovery_refresh", sync_cancel)
                                .await;
                        }
                        Some("steam") | Some("gog") => {
                            if let Some(pid) = pf {
                                let _ = sm
                                    .sync_provider(&pid, "discovery_refresh", sync_cancel)
                                    .await;
                            }
                        }
                        _ => {}
                    }
                });
            }
        }

        result
    }

    pub async fn cancel_discovery(&self) {
        self.active_discovery_cancel.cancel().await;
    }

    pub async fn get_dashboard_summary(&self) -> Result<DashboardSummary, CoreError> {
        let result = self.db.get_dashboard_summary().await?;
        self.library_ready.cancel();
        Ok(result)
    }

    pub async fn get_franchise_catalog(
        &self,
    ) -> Result<Vec<nexus_domain::FranchiseCatalogEntry>, CoreError> {
        Ok(self.db.get_franchise_catalog().await?)
    }

    pub async fn save_franchise(
        &self,
        input: nexus_domain::SaveFranchiseInput,
    ) -> Result<String, CoreError> {
        Ok(self.db.save_franchise(input).await?)
    }

    pub async fn list_games(
        &self,
        filter: &LibraryFilter,
    ) -> Result<Vec<GameCardSummary>, CoreError> {
        let result = self.db.list_games(filter).await?;
        self.library_ready.cancel();
        Ok(result)
    }

    pub async fn fill_missing_game_description(
        &self,
        game_id: Uuid,
    ) -> Result<GameDetail, CoreError> {
        crate::descriptions::fill_missing_description(&self.db, game_id).await
    }

    pub async fn get_game_artwork_path(
        &self,
        game_id: Uuid,
        kind: ArtworkKind,
    ) -> Result<Option<String>, CoreError> {
        Ok(self.db.get_game_artwork_path(game_id, kind).await?)
    }

    pub async fn get_game_detail(&self, game_id: Uuid) -> Result<GameDetail, CoreError> {
        Ok(self.db.get_game_detail(game_id).await?)
    }

    pub async fn update_game_user_data(
        &self,
        game_id: Uuid,
        patch: &UpdateGameUserData,
    ) -> Result<GameDetail, CoreError> {
        Ok(self.db.update_game_user_data(game_id, patch).await?)
    }

    pub async fn add_manual_game(&self, input: &ManualGameInput) -> Result<GameDetail, CoreError> {
        let discovered = ManualProvider::build_manual_installation(input)?;
        let game_id = self.db.upsert_discovered_installation(&discovered).await?;
        Ok(self.db.get_game_detail(game_id).await?)
    }

    pub async fn update_manual_game(
        &self,
        game_id: Uuid,
        input: &ManualGameInput,
    ) -> Result<GameDetail, CoreError> {
        let discovered = ManualProvider::build_manual_installation(input)?;
        Ok(self.db.update_manual_game(game_id, &discovered).await?)
    }

    pub async fn delete_manual_game(&self, game_id: Uuid) -> Result<(), CoreError> {
        Ok(self.db.delete_manual_game(game_id).await?)
    }

    pub async fn set_preferred_platform(
        &self,
        game_id: Uuid,
        provider_id: &str,
        installation_id: Option<Uuid>,
    ) -> Result<GameDetail, CoreError> {
        Ok(self
            .db
            .set_preferred_platform(game_id, provider_id, installation_id)
            .await?)
    }

    pub async fn merge_games(
        &self,
        target_game_id: Uuid,
        source_game_id: Uuid,
    ) -> Result<GameDetail, CoreError> {
        Ok(self.db.merge_games(target_game_id, source_game_id).await?)
    }

    pub async fn ungroup_provider_game(
        &self,
        provider_game_id: Uuid,
    ) -> Result<GameDetail, CoreError> {
        Ok(self.db.ungroup_provider_game(provider_game_id).await?)
    }

    pub async fn list_import_conflicts(&self) -> Result<Vec<ImportConflictView>, CoreError> {
        Ok(self.db.list_import_conflicts().await?)
    }

    pub async fn resolve_import_conflict(
        &self,
        conflict_id: Uuid,
        action: ConflictResolutionAction,
    ) -> Result<(), CoreError> {
        Ok(self.db.resolve_import_conflict(conflict_id, action).await?)
    }

    pub async fn list_providers(&self) -> Result<Vec<ProviderStatusView>, CoreError> {
        Ok(self.db.list_provider_statuses().await?)
    }

    pub async fn list_volumes(&self) -> Result<Vec<String>, CoreError> {
        Ok(self.db.list_volumes().await?)
    }

    pub async fn get_storage_overview(&self) -> Result<StorageOverview, CoreError> {
        Ok(self.db.get_storage_overview().await?)
    }

    /// Asynchronously measures on-disk folder sizes for installed games that do not yet have
    /// `size_bytes` (such as manual or DRM-free GOG titles), without modifying any files.
    pub async fn recalculate_missing_sizes(&self) -> Result<StorageOverview, CoreError> {
        let overview = self.db.get_storage_overview().await?;
        let missing: Vec<(Uuid, std::path::PathBuf)> = overview
            .volumes
            .iter()
            .flat_map(|v| v.games.iter())
            .filter(|g| g.size_bytes.is_none_or(|s| s <= 0) && !g.install_path.trim().is_empty())
            .map(|g| (g.installation_id, std::path::PathBuf::from(&g.install_path)))
            .collect();

        for (inst_id, dir_path) in missing {
            let computed = tokio::task::spawn_blocking(move || compute_dir_size_safe(&dir_path, 0))
                .await
                .unwrap_or(0);
            if computed > 0 {
                let _ = self
                    .db
                    .update_installation_size(inst_id, computed as i64)
                    .await;
            }
        }

        Ok(self.db.get_storage_overview().await?)
    }

    pub async fn launch_game(
        &self,
        game_id: Uuid,
        installation_id: Option<Uuid>,
    ) -> Result<LaunchStatusEvent, CoreError> {
        self.launcher.launch_game(game_id, installation_id).await
    }

    pub async fn request_install_game(
        &self,
        game_id: Uuid,
        provider_id: &str,
        extra_id: Option<Uuid>,
    ) -> Result<String, CoreError> {
        self.launcher
            .request_install_game(game_id, provider_id, extra_id)
            .await
    }

    pub async fn request_uninstall_game(
        &self,
        game_id: Uuid,
        provider_id: &str,
    ) -> Result<String, CoreError> {
        self.launcher
            .request_uninstall_game(game_id, provider_id)
            .await
    }

    pub async fn open_installation_folder(
        &self,
        game_id: Uuid,
        installation_id: Option<Uuid>,
    ) -> Result<String, CoreError> {
        self.launcher
            .open_installation_folder(game_id, installation_id)
            .await
    }

    pub fn open_external_url(&self, raw_url: &str) -> Result<String, CoreError> {
        self.launcher.open_external_url(raw_url)
    }

    pub async fn launch_provider_client(&self, provider_id: &str) -> Result<u32, CoreError> {
        self.launcher.launch_provider_client(provider_id).await
    }

    /// Loads GameWave's read-only local catalog (`catalog.json` + `webgames-cache.json`)
    /// off the async executor so the dedicated GameWave tab stays responsive.
    pub async fn get_gamewave_catalog(&self) -> Result<GameWaveCatalogView, CoreError> {
        tokio::task::spawn_blocking(|| GameWaveProvider::new().load_catalog_view())
            .await
            .map_err(|e| CoreError::Config(format!("falha ao ler catálogo GameWave: {e}")))
    }

    pub async fn get_preference(&self, key: &str) -> Result<Option<String>, CoreError> {
        Ok(self.db.get_preference(key).await?)
    }

    pub async fn set_preference(&self, key: &str, value_json: &str) -> Result<(), CoreError> {
        Ok(self.db.set_preference(key, value_json).await?)
    }

    pub async fn steam_web_api_status(&self) -> Result<SteamWebApiStatus, CoreError> {
        self.steam_api.status().await
    }

    pub async fn configure_steam_web_api(
        &self,
        api_key: Option<&str>,
        steam_id: Option<&str>,
    ) -> Result<SteamWebApiStatus, CoreError> {
        self.steam_api.configure(api_key, steam_id).await
    }

    pub async fn delete_steam_web_api_key(&self) -> Result<SteamWebApiStatus, CoreError> {
        self.steam_api.delete_credentials().await
    }

    pub async fn classify_steam_software(&self) -> Result<u64, CoreError> {
        self.steam_api.classify_software().await
    }

    pub async fn sync_steam_owned_games(&self) -> Result<SteamWebApiSyncSummary, CoreError> {
        let op = self.active_sync_cancel.replace().await;
        self.steam_api.sync_owned_games(&op.token()).await
    }

    pub async fn fill_library_logos(&self, changed: impl Fn(Uuid)) -> Result<(), CoreError> {
        self.artwork.fill_library_logos(changed).await
    }

    pub fn steamgriddb_status(&self) -> Result<SteamGridDbStatus, CoreError> {
        self.artwork.steamgriddb_status()
    }

    pub fn set_steamgriddb_api_key(&self, api_key: &str) -> Result<SteamGridDbStatus, CoreError> {
        self.artwork.set_steamgriddb_api_key(api_key)
    }

    pub fn delete_steamgriddb_api_key(&self) -> Result<SteamGridDbStatus, CoreError> {
        self.artwork.delete_steamgriddb_api_key()
    }

    pub async fn search_steamgriddb_games(
        &self,
        query: &str,
    ) -> Result<Vec<SteamGridDbGame>, CoreError> {
        self.artwork.search_steamgriddb_games(query).await
    }

    pub async fn resolve_steamgriddb_games_for_game(
        &self,
        game_id: Uuid,
    ) -> Result<Vec<SteamGridDbGame>, CoreError> {
        self.artwork
            .resolve_steamgriddb_games_for_game(game_id)
            .await
    }

    pub async fn list_steamgriddb_assets(
        &self,
        sgdb_game_id: u64,
        kind: ArtworkKind,
        media_filter: Option<&str>,
    ) -> Result<Vec<SteamGridDbAsset>, CoreError> {
        self.artwork
            .list_steamgriddb_assets(sgdb_game_id, kind, media_filter)
            .await
    }

    pub async fn apply_remote_artwork(
        &self,
        game_id: Uuid,
        kind: ArtworkKind,
        image_url: &str,
    ) -> Result<GameDetail, CoreError> {
        self.artwork
            .apply_remote_artwork(game_id, kind, image_url)
            .await
    }

    pub async fn apply_local_artwork(
        &self,
        game_id: Uuid,
        kind: ArtworkKind,
        local_path: &str,
    ) -> Result<GameDetail, CoreError> {
        self.artwork
            .apply_local_artwork(game_id, kind, local_path)
            .await
    }

    pub async fn reset_artwork(
        &self,
        game_id: Uuid,
        kind: ArtworkKind,
    ) -> Result<GameDetail, CoreError> {
        self.artwork.reset_artwork(game_id, kind).await
    }

    pub async fn fill_missing_artwork(&self) -> Result<BatchArtworkSummary, CoreError> {
        let op = self.active_batch_art_cancel.replace().await;
        let token = op.token();

        self.artwork
            .fill_missing_artwork(Arc::clone(&self.events), token)
            .await
    }

    pub async fn cancel_batch_artwork(&self) {
        self.active_batch_art_cancel.cancel().await;
    }

    // ─── Phase 3: Accounts (OAuth 2.0 + PKCE / Steam OpenID) & Sync Manager ───

    pub async fn list_accounts(&self) -> Result<Vec<AccountView>, CoreError> {
        self.auth.list_accounts().await
    }

    pub async fn connect_steam_openid(&self) -> Result<AccountView, CoreError> {
        self.auth.connect_steam_openid().await
    }

    pub async fn start_gog_oauth(&self) -> Result<OAuthStartResult, CoreError> {
        self.auth.start_gog_oauth().await
    }

    pub async fn complete_gog_oauth(&self, code_or_url: &str) -> Result<AccountView, CoreError> {
        self.auth.complete_gog_oauth(code_or_url).await
    }

    pub async fn cancel_pending_auth(&self) {
        self.auth.cancel_pending_auth().await;
    }

    pub async fn disconnect_account(&self, provider_id: &str) -> Result<(), CoreError> {
        self.auth.disconnect_account(provider_id).await
    }

    pub async fn sync_provider(
        &self,
        provider_id: &str,
        trigger_kind: &str,
    ) -> Result<SyncProviderResult, CoreError> {
        let op = self.active_sync_cancel.replace().await;
        let token = op.token();
        self.sync_manager
            .sync_provider(provider_id, trigger_kind, token)
            .await
    }

    pub async fn sync_all_accounts(&self, trigger_kind: &str) -> Result<SyncSummary, CoreError> {
        let op = self.active_sync_cancel.replace().await;
        let token = op.token();
        self.sync_manager
            .sync_all_connected(trigger_kind, token)
            .await
    }

    pub async fn cancel_sync(&self) {
        self.active_sync_cancel.cancel().await;
    }

    pub async fn list_recent_sync_runs(&self, limit: i64) -> Result<Vec<SyncRunView>, CoreError> {
        self.sync_manager.list_recent_sync_runs(limit).await
    }

    /// Imports Battle.net owned games parsed from Blizzard's `account.battle.net/api/games-and-subs`
    /// JSON payload (either captured automatically after isolated incognito login or pasted by user).
    pub async fn import_battlenet_games_json(
        &self,
        raw_json: &str,
    ) -> Result<SyncProviderResult, CoreError> {
        let started = std::time::Instant::now();
        let games = crate::battlenet_import::parse_battlenet_games_and_subs_json(raw_json)?;
        let existing_ids = self.db.list_external_ids_for_provider("battlenet").await?;

        let run_id = Uuid::new_v4();
        let _ = self
            .db
            .start_sync_run(run_id, "battlenet", None, "battlenet_account_import")
            .await;

        let mut added = 0usize;
        let mut updated = 0usize;
        for item in &games {
            let is_new = !existing_ids.contains(&item.external_id);
            if self.db.upsert_discovered_installation(item).await.is_ok() {
                if is_new {
                    added += 1;
                } else {
                    updated += 1;
                }
            }
        }

        // Record account connected status (zero cookies/tokens stored in SQLite or disk!)
        let _ = self
            .db
            .upsert_account(&nexus_domain::UpsertAccountRecord {
                provider_id: "battlenet".into(),
                external_account_id: "battlenet-account".into(),
                display_name: "Conta Battle.net".into(),
                avatar_url: None,
                auth_method: nexus_domain::AuthMethod::OpenId,
                credential_ref: "ephemeral_no_secret".into(),
                status: nexus_domain::AccountConnectionStatus::Connected,
                scopes: vec!["games_and_subs:import".into()],
                expires_at: None,
            })
            .await;
        let _ = self
            .db
            .update_account_status(
                "battlenet",
                nexus_domain::AccountConnectionStatus::Connected,
                None,
                true,
            )
            .await;
        let _ = self.db.mark_provider_synced("battlenet", None).await;

        // Auto-populate missing covers from SteamGridDB asynchronously if configured
        let art = self.artwork.clone();
        tokio::spawn(async move {
            let cancel = CancellationToken::new();
            let _ = art
                .auto_fill_provider_missing_artwork("battlenet", &cancel)
                .await;
        });

        let result = SyncProviderResult {
            provider_id: "battlenet".into(),
            status: nexus_domain::SyncRunStatus::Completed,
            items_synced: added + updated,
            items_added: added,
            items_updated: updated,
            attempts: 1,
            duration_ms: started.elapsed().as_millis() as u64,
            warning: (added + updated == 0).then(|| {
                "Nenhum jogo adquirido foi encontrado no JSON retornado pela Battle.net.".into()
            }),
            error: None,
        };
        let _ = self.db.finish_sync_run(run_id, &result).await;
        self.events.emit_sync_completed(SyncSummary {
            run_id: run_id.to_string(),
            status: result.status,
            total_synced: result.items_synced,
            total_added: result.items_added,
            duration_ms: result.duration_ms,
            providers: vec![result.clone()],
        });

        Ok(result)
    }

    // ─── Phase 4: Universal Achievements, Passive Session Monitor & Statistics ───

    pub async fn start_session_monitor(&self) {
        let mut slot = self.session_monitor.lock().await;
        if slot.is_some() {
            return;
        }
        let monitor = SessionMonitor::start_with_activity(
            self.db.clone(),
            Arc::clone(&self.events),
            self.activity.clone(),
        )
        .await;
        *slot = Some(monitor);
    }

    pub async fn stop_session_monitor(&self) {
        let mut slot = self.session_monitor.lock().await;
        if let Some(monitor) = slot.take() {
            monitor.stop();
        }
    }

    pub async fn get_game_achievements(
        &self,
        game_id: Uuid,
    ) -> Result<GameAchievementSummary, CoreError> {
        Ok(self.db.list_game_achievements(game_id).await?)
    }

    pub async fn get_achievements_overview(
        &self,
        provider_id: Option<&str>,
    ) -> Result<AchievementsOverview, CoreError> {
        Ok(self.db.get_achievements_overview(provider_id).await?)
    }

    pub async fn sync_local_achievements(&self) -> Result<AchievementSyncSummary, CoreError> {
        let local = self.achievements.sync_all_local_achievements().await?;
        crate::background::checkpoint().await;
        let emu = self.classics.sync_emulator_local_trophies().await?;
        Ok(AchievementSyncSummary {
            games_synced: local.games_synced + emu.games_synced,
            achievements_upserted: local.achievements_upserted + emu.achievements_upserted,
            unlocked_found: local.unlocked_found + emu.unlocked_found,
            warning: local.warning.or(emu.warning),
        })
    }

    pub async fn sync_steam_game_achievements(
        &self,
        game_id: Uuid,
    ) -> Result<AchievementSyncSummary, CoreError> {
        self.achievements
            .sync_steam_game_achievements(game_id)
            .await
    }

    pub async fn sync_all_achievements(&self) -> Result<AchievementSyncSummary, CoreError> {
        let op = self.active_ach_sync_cancel.replace().await;
        let token = op.token();
        self.achievements
            .sync_all_achievements(&self.auth, false, Arc::clone(&self.events), token)
            .await
    }

    pub async fn sync_missing_played_achievements(
        &self,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let Some(op) = self.active_ach_sync_cancel.try_start().await else {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        };
        let token = op.token();
        self.achievements
            .sync_all_achievements(&self.auth, true, Arc::clone(&self.events), token)
            .await
    }

    pub async fn cancel_achievement_sync(&self) {
        self.active_ach_sync_cancel.cancel().await;
    }

    pub async fn get_gamer_statistics(&self) -> Result<GamerStatisticsOverview, CoreError> {
        Ok(self.db.get_gamer_statistics_overview().await?)
    }

    pub async fn list_recent_sessions(
        &self,
        limit: i64,
    ) -> Result<Vec<PlaySessionView>, CoreError> {
        Ok(self.db.list_recent_play_sessions(limit).await?)
    }

    pub async fn get_active_session(&self) -> Result<Option<PlaySessionView>, CoreError> {
        Ok(self.db.get_active_play_session().await?)
    }

    // ─── Classics & Emulators + RetroAchievements + Hydra Batch/Quick Edit ───

    pub async fn get_classics_overview(&self) -> Result<ClassicsOverview, CoreError> {
        self.classics.get_overview().await
    }

    pub async fn configure_emulator_exe(
        &self,
        emulator_id: &str,
        exe_path: Option<&str>,
    ) -> Result<EmulatorView, CoreError> {
        self.classics
            .configure_emulator_exe(emulator_id, exe_path)
            .await
    }

    pub async fn launch_emulator(&self, emulator_id: &str) -> Result<u32, CoreError> {
        self.classics.launch_emulator(emulator_id).await
    }

    pub async fn add_rom_folder(
        &self,
        input: &AddRomFolderInput,
    ) -> Result<RomFolderView, CoreError> {
        self.classics.add_rom_folder(input).await
    }

    pub async fn remove_rom_folder(&self, folder_id: Uuid) -> Result<(), CoreError> {
        self.classics.remove_rom_folder(folder_id).await
    }

    pub async fn scan_rom_folders(&self) -> Result<RomScanSummary, CoreError> {
        let summary = self.classics.scan_rom_folders().await?;
        if summary.newly_added > 0 {
            let art = self.artwork.clone();
            tokio::spawn(async move {
                let cancel = CancellationToken::new();
                let _ = art
                    .auto_fill_provider_missing_artwork("classics", &cancel)
                    .await;
            });
        }
        Ok(summary)
    }

    pub async fn create_save_backup(
        &self,
        source_id: &str,
        custom_destination_dir: Option<&str>,
    ) -> Result<SaveBackupRecord, CoreError> {
        self.classics
            .create_save_backup(source_id, custom_destination_dir)
            .await
    }

    pub async fn get_retroachievements_status(&self) -> Result<RetroAchievementsStatus, CoreError> {
        self.classics.get_retroachievements_status().await
    }

    pub async fn configure_retroachievements(
        &self,
        username: &str,
        api_key: Option<&str>,
    ) -> Result<RetroAchievementsStatus, CoreError> {
        self.classics
            .configure_retroachievements(username, api_key)
            .await
    }

    pub async fn delete_retroachievements_key(&self) -> Result<RetroAchievementsStatus, CoreError> {
        self.classics.delete_retroachievements_key().await
    }

    pub async fn sync_retroachievements(&self) -> Result<AchievementSyncSummary, CoreError> {
        self.classics.sync_retroachievements().await
    }

    pub async fn sync_emulator_local_trophies(&self) -> Result<AchievementSyncSummary, CoreError> {
        self.classics.sync_emulator_local_trophies().await
    }

    pub async fn scan_local_games_folder(
        &self,
        folder_path: &str,
        include_scripts: bool,
    ) -> Result<Vec<ScannedLocalGameCandidate>, CoreError> {
        self.classics
            .scan_local_games_folder(folder_path, include_scripts)
            .await
    }

    pub async fn import_scanned_local_games(
        &self,
        provider_id: &str,
        items: &[BatchImportLocalGameItem],
    ) -> Result<BatchImportSummary, CoreError> {
        let summary = self
            .classics
            .import_scanned_local_games(provider_id, items)
            .await?;
        if summary.imported > 0 {
            let art = self.artwork.clone();
            let target = provider_id.to_string();
            tokio::spawn(async move {
                let cancel = CancellationToken::new();
                let _ = art
                    .auto_fill_provider_missing_artwork(&target, &cancel)
                    .await;
            });
        }
        Ok(summary)
    }

    pub async fn update_local_game_launch(
        &self,
        game_id: Uuid,
        input: &UpdateLocalLaunchInput,
    ) -> Result<GameDetail, CoreError> {
        self.classics.update_local_game_launch(game_id, input).await
    }

    pub async fn add_recomp_game(&self, input: &AddRecompInput) -> Result<GameDetail, CoreError> {
        let detail = self.classics.add_recomp_game(input).await?;
        let art = self.artwork.clone();
        tokio::spawn(async move {
            let cancel = CancellationToken::new();
            let _ = art
                .auto_fill_provider_missing_artwork("recomps", &cancel)
                .await;
        });
        Ok(detail)
    }

    pub async fn delete_recomp_game(&self, game_id: Uuid) -> Result<(), CoreError> {
        self.classics.delete_recomp_game(game_id).await
    }

    pub async fn remove_recomp_from_launcher(
        &self,
        game_id: Uuid,
        delete_local_history: bool,
    ) -> Result<RemoveRecompResult, CoreError> {
        self.classics
            .remove_recomp_from_launcher(game_id, delete_local_history)
            .await
    }

    pub async fn verify_recomps_installations(
        &self,
    ) -> Result<RecompVerificationSummary, CoreError> {
        self.classics.verify_recomps_installations().await
    }

    pub async fn relocate_recomp_installation(
        &self,
        game_id: Uuid,
        new_folder_path: &str,
        explicit_exe_path: Option<&str>,
    ) -> Result<RelocateRecompResult, CoreError> {
        self.classics
            .relocate_recomp_installation(game_id, new_folder_path, explicit_exe_path)
            .await
    }

    pub async fn list_reimport_exclusions(
        &self,
        provider_id: Option<&str>,
    ) -> Result<Vec<ReimportExclusionView>, CoreError> {
        self.classics.list_reimport_exclusions(provider_id).await
    }

    pub async fn delete_reimport_exclusion(&self, exclusion_id: Uuid) -> Result<(), CoreError> {
        self.classics.delete_reimport_exclusion(exclusion_id).await
    }

    pub async fn launch_classic_disc(
        &self,
        game_id: Uuid,
        disc_number: Option<i32>,
        use_m3u: bool,
    ) -> Result<LaunchStatusEvent, CoreError> {
        self.classics
            .launch_classic_disc(game_id, disc_number, use_m3u)
            .await
    }

    // -------------------------------------------------------------------------
    // Phase 5 — Collections, Custom Tags, Local Wishlist, Randomizer & Backup
    // -------------------------------------------------------------------------

    pub async fn list_collections(&self) -> Result<Vec<CollectionView>, CoreError> {
        self.organization.list_collections().await
    }

    pub async fn create_collection(
        &self,
        input: &CreateCollectionInput,
    ) -> Result<CollectionView, CoreError> {
        self.organization.create_collection(input).await
    }

    pub async fn delete_collection(&self, collection_id: Uuid) -> Result<(), CoreError> {
        self.organization.delete_collection(collection_id).await
    }

    pub async fn add_game_to_collection(
        &self,
        collection_id: Uuid,
        game_id: Uuid,
    ) -> Result<(), CoreError> {
        self.organization
            .add_game_to_collection(collection_id, game_id)
            .await
    }

    pub async fn remove_game_from_collection(
        &self,
        collection_id: Uuid,
        game_id: Uuid,
    ) -> Result<(), CoreError> {
        self.organization
            .remove_game_from_collection(collection_id, game_id)
            .await
    }

    /// Imports user collections and Favorites from Epic Games Launcher v2 (`collections-cache.json`)
    /// into Noel (marks Epic Favorites as favorite and creates/updates matching manual collections).
    pub async fn import_epic_v2_collections(
        &self,
    ) -> Result<EpicCollectionImportSummary, CoreError> {
        let epic_cols = nexus_providers::EpicProvider::read_v2_collections();
        if epic_cols.is_empty() {
            return Ok(EpicCollectionImportSummary::default());
        }

        let epic_map = self.db.list_provider_external_id_to_game_id("epic").await?;
        let existing_cols = self.organization.list_collections().await?;

        let mut summary = EpicCollectionImportSummary::default();

        for ec in epic_cols {
            let mut matched_game_ids = Vec::new();
            for app in &ec.app_names {
                if let Some(&gid) = epic_map.get(&app.to_ascii_lowercase()) {
                    matched_game_ids.push(gid);
                }
            }
            if matched_game_ids.is_empty() {
                continue;
            }

            if ec.is_favorites {
                for gid in matched_game_ids {
                    if self.db.mark_game_favorite(gid).await? {
                        summary.favorites_marked += 1;
                    }
                    summary.games_linked += 1;
                }
                summary.collection_names.push("Favoritos (Epic)".into());
                continue;
            }

            let target_col_id = if let Some(found) = existing_cols
                .iter()
                .find(|c| !c.is_dynamic && c.name.eq_ignore_ascii_case(&ec.name))
            {
                found.id
            } else {
                let created = self
                    .organization
                    .create_collection(&CreateCollectionInput {
                        name: ec.name.clone(),
                        description: Some("Importada do Epic Games Launcher v2".into()),
                        color: Some("#6366f1".into()),
                        is_dynamic: false,
                        rules: None,
                    })
                    .await?;
                created.id
            };

            for gid in matched_game_ids {
                self.organization
                    .add_game_to_collection(target_col_id, gid)
                    .await?;
                summary.games_linked += 1;
            }
            summary.collections_imported += 1;
            summary.collection_names.push(ec.name);
        }

        Ok(summary)
    }

    fn locate_steam_root_dir() -> Option<std::path::PathBuf> {
        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};

            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            if let Ok(key) = hkcu.open_subkey_with_flags("SOFTWARE\\Valve\\Steam", KEY_READ)
                && let Ok(val) = key.get_value::<String, _>("SteamPath")
            {
                let pb = std::path::PathBuf::from(val.trim());
                if pb.is_dir() {
                    return Some(pb);
                }
            }
        }
        for env_var in ["ProgramFiles(x86)", "ProgramFiles"] {
            if let Ok(base) = std::env::var(env_var) {
                let cand = std::path::PathBuf::from(base).join("Steam");
                if cand.is_dir() {
                    return Some(cand);
                }
            }
        }
        None
    }

    fn extract_steam_app_ids_from_detail(detail: &GameDetail) -> Vec<String> {
        let mut ids = Vec::new();
        for pg in &detail.provider_games {
            let candidate = if pg.provider_id == "steam" {
                Some(pg.external_id.trim())
            } else if pg.provider_id == "hydra" {
                pg.external_id.strip_prefix("hydra4-steam:")
            } else {
                None
            };
            if let Some(appid) = candidate
                && !appid.is_empty()
                && appid.len() <= 12
                && appid.bytes().all(|b| b.is_ascii_digit())
                && !ids.iter().any(|existing| existing == appid)
            {
                ids.push(appid.to_string());
            }
        }
        ids
    }

    /// Lists local Steam screenshots (`<Steam>/userdata/*/760/remote/<appid>/screenshots/*`)
    /// for a game without any DLL hooks or arbitrary filesystem access.
    pub async fn list_game_screenshots(
        &self,
        game_id: Uuid,
    ) -> Result<Vec<GameScreenshotView>, CoreError> {
        let detail = self.db.get_game_detail(game_id).await?;
        let app_ids = Self::extract_steam_app_ids_from_detail(&detail);
        if app_ids.is_empty() {
            return Ok(Vec::new());
        }
        let Some(steam_root) = Self::locate_steam_root_dir() else {
            return Ok(Vec::new());
        };
        let userdata = steam_root.join("userdata");
        let Ok(user_dirs) = std::fs::read_dir(&userdata) else {
            return Ok(Vec::new());
        };

        let mut seen = std::collections::HashSet::new();
        let mut items: Vec<(u64, GameScreenshotView)> = Vec::new();

        for user_entry in user_dirs.flatten() {
            let user_dir = user_entry.path();
            if !user_dir.is_dir() {
                continue;
            }
            for appid in &app_ids {
                let shots_dir = user_dir
                    .join("760")
                    .join("remote")
                    .join(appid)
                    .join("screenshots");
                let Ok(files) = std::fs::read_dir(&shots_dir) else {
                    continue;
                };
                for f in files.flatten() {
                    let path = f.path();
                    if !path.is_file() {
                        continue;
                    }
                    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
                        continue;
                    };
                    if !matches!(
                        ext.to_ascii_lowercase().as_str(),
                        "jpg" | "jpeg" | "png" | "webp"
                    ) {
                        continue;
                    }
                    let Some(filename) = path.file_name().and_then(|n| n.to_str()) else {
                        continue;
                    };
                    if !seen.insert(filename.to_string()) {
                        continue;
                    }
                    let meta = std::fs::metadata(&path).ok();
                    let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
                    let mtime_secs = meta
                        .and_then(|m| m.modified().ok())
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    let modified_at = (mtime_secs > 0).then(|| {
                        chrono::DateTime::<chrono::Utc>::from_timestamp(mtime_secs as i64, 0)
                            .map(|dt| dt.to_rfc3339())
                            .unwrap_or_default()
                    });
                    items.push((
                        mtime_secs,
                        GameScreenshotView {
                            filename: filename.to_string(),
                            source: "steam".into(),
                            size_bytes,
                            modified_at,
                        },
                    ));
                }
            }
        }

        items.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.filename.cmp(&a.1.filename)));
        Ok(items.into_iter().take(48).map(|(_, v)| v).collect())
    }

    /// Resolves a validated Steam screenshot path for `game_id` and `filename`.
    /// Rejects any path traversal or non-image filename.
    pub async fn resolve_game_screenshot_path(
        &self,
        game_id: Uuid,
        filename: &str,
    ) -> Result<Option<std::path::PathBuf>, CoreError> {
        let trimmed = filename.trim();
        if trimmed.is_empty()
            || trimmed.len() > 160
            || trimmed.contains('/')
            || trimmed.contains('\\')
            || trimmed.contains("..")
            || trimmed.contains('\0')
        {
            return Ok(None);
        }
        let detail = self.db.get_game_detail(game_id).await?;
        let app_ids = Self::extract_steam_app_ids_from_detail(&detail);
        if app_ids.is_empty() {
            return Ok(None);
        }
        let Some(steam_root) = Self::locate_steam_root_dir() else {
            return Ok(None);
        };
        let userdata = steam_root.join("userdata");
        let Ok(user_dirs) = std::fs::read_dir(&userdata) else {
            return Ok(None);
        };
        for user_entry in user_dirs.flatten() {
            let user_dir = user_entry.path();
            if !user_dir.is_dir() {
                continue;
            }
            for appid in &app_ids {
                let cand = user_dir
                    .join("760")
                    .join("remote")
                    .join(appid)
                    .join("screenshots")
                    .join(trimmed);
                if cand.is_file() {
                    return Ok(Some(cand));
                }
            }
        }
        Ok(None)
    }

    /// Ensures a game has `controller_support` and gameplay mode features (`Single Player`,
    /// `Co-op`, `Multiplayer`, `Competitive`) populated from Steam Store `appdetails` when missing.
    /// Returns `true` if new metadata was persisted so the UI can refresh immediately.
    pub async fn ensure_game_features(&self, game_id: Uuid) -> Result<bool, CoreError> {
        let detail = self.db.get_game_detail(game_id).await?;
        for pg in &detail.provider_games {
            if let Some(raw) = pg.source_metadata_json.as_deref()
                && let Ok(val) = serde_json::from_str::<serde_json::Value>(raw)
            {
                let checked = val
                    .get("features_checked")
                    .and_then(serde_json::Value::as_bool)
                    .unwrap_or(false);
                let has_feats = val
                    .get("features")
                    .and_then(serde_json::Value::as_array)
                    .is_some_and(|a| !a.is_empty());
                if checked || has_feats {
                    return Ok(false);
                }
            }
        }

        let app_ids = Self::extract_steam_app_ids_from_detail(&detail);
        let Some(appid) = app_ids.first() else {
            return Ok(false);
        };

        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(6))
            .user_agent("NoelGamingHub/0.1")
            .build()
            .map_err(|e| CoreError::Config(format!("Falha ao criar cliente HTTP: {e}")))?;

        let Ok(resp) = client
            .get("https://store.steampowered.com/api/appdetails")
            .query(&[
                ("appids", appid.as_str()),
                ("l", "brazilian"),
                ("filters", "basic,categories"),
            ])
            .send()
            .await
        else {
            return Ok(false);
        };
        if !resp.status().is_success() {
            return Ok(false);
        }
        let Ok(payload) = resp.json::<serde_json::Value>().await else {
            return Ok(false);
        };
        let Some(entry) = payload.get(appid) else {
            return Ok(false);
        };
        if entry.get("success").and_then(serde_json::Value::as_bool) != Some(true) {
            let _ = self
                .db
                .merge_game_feature_metadata(game_id, None, &[])
                .await;
            return Ok(false);
        }
        let data = &entry["data"];
        let mut steam_features: Vec<String> = Vec::new();
        let mut ctrl = data
            .get("controller_support")
            .and_then(serde_json::Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        if let Some(cats) = data.get("categories").and_then(serde_json::Value::as_array) {
            for cat in cats {
                match cat.get("id").and_then(serde_json::Value::as_u64) {
                    Some(28) => {
                        ctrl = Some("full".into());
                        steam_features.push("Controller Support".into());
                    }
                    Some(18) => {
                        if ctrl.is_none() {
                            ctrl = Some("partial".into());
                        }
                        steam_features.push("Controller Support".into());
                    }
                    Some(2) => steam_features.push("Single Player".into()),
                    Some(9 | 38 | 39) => steam_features.push("Co-op".into()),
                    Some(1 | 36 | 37 | 49) => steam_features.push("Multiplayer".into()),
                    _ => {}
                }
            }
        }
        self.db
            .merge_game_feature_metadata(game_id, ctrl.as_deref(), &steam_features)
            .await?;
        Ok(ctrl.is_some() || !steam_features.is_empty())
    }

    pub async fn list_tags(&self) -> Result<Vec<TagView>, CoreError> {
        self.organization.list_tags().await
    }

    pub async fn create_tag(&self, input: &CreateTagInput) -> Result<TagView, CoreError> {
        self.organization.create_tag(input).await
    }

    pub async fn delete_tag(&self, tag_id: Uuid) -> Result<(), CoreError> {
        self.organization.delete_tag(tag_id).await
    }

    pub async fn add_tag_to_game(&self, game_id: Uuid, tag_id: Uuid) -> Result<(), CoreError> {
        self.organization.add_tag_to_game(game_id, tag_id).await
    }

    pub async fn remove_tag_from_game(&self, game_id: Uuid, tag_id: Uuid) -> Result<(), CoreError> {
        self.organization
            .remove_tag_from_game(game_id, tag_id)
            .await
    }

    pub async fn list_wishlist_items(&self) -> Result<Vec<WishlistItemView>, CoreError> {
        self.organization.list_wishlist_items().await
    }

    pub async fn create_wishlist_item(
        &self,
        input: &CreateWishlistItemInput,
    ) -> Result<WishlistItemView, CoreError> {
        self.organization.create_wishlist_item(input).await
    }

    pub async fn delete_wishlist_item(&self, item_id: Uuid) -> Result<(), CoreError> {
        self.organization.delete_wishlist_item(item_id).await
    }

    pub async fn list_game_play_sessions(
        &self,
        game_id: Uuid,
        limit: i64,
    ) -> Result<Vec<PlaySessionView>, CoreError> {
        self.organization
            .list_game_play_sessions(game_id, limit)
            .await
    }

    pub async fn pick_random_game(
        &self,
        input: &RandomizerInput,
    ) -> Result<RandomizerResult, CoreError> {
        self.organization.pick_random_game(input).await
    }

    pub async fn export_library_json(
        &self,
        custom_dir: Option<&str>,
    ) -> Result<ExportBackupResult, CoreError> {
        self.organization.export_library_json(custom_dir).await
    }

    pub async fn backup_database_sqlite(
        &self,
        custom_dir: Option<&str>,
    ) -> Result<ExportBackupResult, CoreError> {
        self.organization.backup_database_sqlite(custom_dir).await
    }
}

fn compute_dir_size_safe(path: &std::path::Path, depth: u8) -> u64 {
    const MAX_DEPTH: u8 = 12;
    if depth > MAX_DEPTH || !path.is_dir() {
        return 0;
    }
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    let mut total = 0u64;
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_file() {
            if let Ok(meta) = entry.metadata() {
                total = total.saturating_add(meta.len());
            }
        } else if file_type.is_dir() {
            total = total.saturating_add(compute_dir_size_safe(&entry.path(), depth + 1));
        }
    }
    total
}

#[cfg(test)]
mod operation_tests {
    use super::OperationSlot;

    #[tokio::test]
    async fn late_completion_cannot_unregister_a_replacement() {
        let slot = OperationSlot::default();
        let first = slot.replace().await;
        let second = slot.replace().await;
        assert!(first.token().is_cancelled());
        drop(first);
        assert!(slot.try_start().await.is_none());
        let token = second.token();
        assert!(!token.is_cancelled());
        slot.cancel().await;
        assert!(token.is_cancelled());
        drop(second);
        assert!(slot.try_start().await.is_some());
    }
}
