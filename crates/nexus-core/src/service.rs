use std::sync::Arc;

use nexus_database::NexusDatabase;
use nexus_domain::{
    ArtworkKind, DiscoverySummary, GameCardSummary, GameDetail, LaunchStatusEvent, LibraryFilter,
    ManualGameInput, ProviderStatusView, SteamGridDbAsset, SteamGridDbGame, SteamGridDbStatus,
    UpdateGameUserData,
};
use nexus_providers::{ManualProvider, ProviderRegistry};
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::CoreError;
use crate::artwork::ArtworkService;
use crate::discovery::DiscoveryEngine;
use crate::events::EventSink;
use crate::launch::{LaunchEngine, ProcessSpawner, WindowsProcessSpawner};
use crate::paths::NexusPaths;

/// Primary application facade decoupling desktop UI (and future CLI/Console Mode) from internals.
pub struct NexusCore {
    paths: NexusPaths,
    db: NexusDatabase,
    discovery: DiscoveryEngine,
    launcher: LaunchEngine,
    artwork: ArtworkService,
    active_discovery_cancel: Mutex<Option<CancellationToken>>,
}

impl NexusCore {
    pub async fn initialize(
        paths: NexusPaths,
        events: Arc<dyn EventSink>,
    ) -> Result<Self, CoreError> {
        let db = NexusDatabase::connect_file(paths.db_path()).await?;
        let registry = Arc::new(ProviderRegistry::with_phase1_defaults());
        let discovery = DiscoveryEngine::new(db.clone(), registry, Arc::clone(&events));
        discovery.sync_provider_descriptors().await?;

        let spawner: Arc<dyn ProcessSpawner> = Arc::new(WindowsProcessSpawner);
        let launcher = LaunchEngine::new(db.clone(), events, spawner);
        let artwork = ArtworkService::new(db.clone(), paths.clone())?;

        Ok(Self {
            paths,
            db,
            discovery,
            launcher,
            artwork,
            active_discovery_cancel: Mutex::new(None),
        })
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
        let token = CancellationToken::new();
        {
            let mut slot = self.active_discovery_cancel.lock().await;
            if let Some(prev) = slot.replace(token.clone()) {
                prev.cancel();
            }
        }

        let result = self
            .discovery
            .run_discovery(trigger_kind, provider_filter, token)
            .await;

        let mut slot = self.active_discovery_cancel.lock().await;
        *slot = None;
        result
    }

    pub async fn cancel_discovery(&self) {
        let slot = self.active_discovery_cancel.lock().await;
        if let Some(ref token) = *slot {
            token.cancel();
        }
    }

    pub async fn list_games(
        &self,
        filter: &LibraryFilter,
    ) -> Result<Vec<GameCardSummary>, CoreError> {
        Ok(self.db.list_games(filter).await?)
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

    pub async fn list_providers(&self) -> Result<Vec<ProviderStatusView>, CoreError> {
        Ok(self.db.list_provider_statuses().await?)
    }

    pub async fn list_volumes(&self) -> Result<Vec<String>, CoreError> {
        Ok(self.db.list_volumes().await?)
    }

    pub async fn launch_game(
        &self,
        game_id: Uuid,
        installation_id: Option<Uuid>,
    ) -> Result<LaunchStatusEvent, CoreError> {
        self.launcher.launch_game(game_id, installation_id).await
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

    pub async fn get_preference(&self, key: &str) -> Result<Option<String>, CoreError> {
        Ok(self.db.get_preference(key).await?)
    }

    pub async fn set_preference(&self, key: &str, value_json: &str) -> Result<(), CoreError> {
        Ok(self.db.set_preference(key, value_json).await?)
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
}
