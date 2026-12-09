use std::path::{Path, PathBuf};

use chrono::Utc;
use nexus_database::NexusDatabase;
use nexus_domain::{
    CollectionView, CreateCollectionInput, CreateTagInput, CreateWishlistItemInput,
    ExportBackupResult, GameCardSummary, LibraryFilter, LibrarySort, PlaySessionView,
    RandomizerInput, RandomizerResult, TagView, WishlistItemView,
};
use tracing::info;
use uuid::Uuid;

use crate::CoreError;
use crate::paths::NexusPaths;

/// Phase 5 organization service: Manual & Dynamic Collections, Custom Tags, Local Wishlist,
/// Deterministic Randomizer ("O que jogar agora?" / Play Next), and Safe JSON/SQLite Backup.
pub struct OrganizationService {
    db: NexusDatabase,
    paths: NexusPaths,
}

impl OrganizationService {
    pub fn new(db: NexusDatabase, paths: NexusPaths) -> Self {
        Self { db, paths }
    }

    pub async fn list_collections(&self) -> Result<Vec<CollectionView>, CoreError> {
        Ok(self.db.list_collections().await?)
    }

    pub async fn create_collection(
        &self,
        input: &CreateCollectionInput,
    ) -> Result<CollectionView, CoreError> {
        if input.name.trim().is_empty() {
            return Err(CoreError::Config("Informe o nome da coleção.".into()));
        }
        Ok(self.db.create_collection(input).await?)
    }

    pub async fn delete_collection(&self, collection_id: Uuid) -> Result<(), CoreError> {
        Ok(self.db.delete_collection(collection_id).await?)
    }

    pub async fn add_game_to_collection(
        &self,
        collection_id: Uuid,
        game_id: Uuid,
    ) -> Result<(), CoreError> {
        Ok(self
            .db
            .add_game_to_collection(collection_id, game_id)
            .await?)
    }

    pub async fn remove_game_from_collection(
        &self,
        collection_id: Uuid,
        game_id: Uuid,
    ) -> Result<(), CoreError> {
        Ok(self
            .db
            .remove_game_from_collection(collection_id, game_id)
            .await?)
    }

    pub async fn list_tags(&self) -> Result<Vec<TagView>, CoreError> {
        Ok(self.db.list_tags().await?)
    }

    pub async fn create_tag(&self, input: &CreateTagInput) -> Result<TagView, CoreError> {
        if input.name.trim().is_empty() {
            return Err(CoreError::Config("Informe o nome da tag.".into()));
        }
        Ok(self.db.create_tag(input).await?)
    }

    pub async fn delete_tag(&self, tag_id: Uuid) -> Result<(), CoreError> {
        Ok(self.db.delete_tag(tag_id).await?)
    }

    pub async fn add_tag_to_game(&self, game_id: Uuid, tag_id: Uuid) -> Result<(), CoreError> {
        Ok(self.db.add_tag_to_game(game_id, tag_id).await?)
    }

    pub async fn remove_tag_from_game(&self, game_id: Uuid, tag_id: Uuid) -> Result<(), CoreError> {
        Ok(self.db.remove_tag_from_game(game_id, tag_id).await?)
    }

    pub async fn list_wishlist_items(&self) -> Result<Vec<WishlistItemView>, CoreError> {
        Ok(self.db.list_wishlist_items().await?)
    }

    pub async fn create_wishlist_item(
        &self,
        input: &CreateWishlistItemInput,
    ) -> Result<WishlistItemView, CoreError> {
        if input.title.trim().is_empty() {
            return Err(CoreError::Config(
                "Informe o título do jogo na lista de desejos.".into(),
            ));
        }
        Ok(self.db.create_wishlist_item(input).await?)
    }

    pub async fn delete_wishlist_item(&self, item_id: Uuid) -> Result<(), CoreError> {
        Ok(self.db.delete_wishlist_item(item_id).await?)
    }

    pub async fn list_game_play_sessions(
        &self,
        game_id: Uuid,
        limit: i64,
    ) -> Result<Vec<PlaySessionView>, CoreError> {
        Ok(self.db.list_game_play_sessions(game_id, limit).await?)
    }

    /// Deterministic randomizer ("O que jogar agora?" / Steam Play Next).
    /// Same seed + same library produces the exact same pick and runner-ups every time.
    pub async fn pick_random_game(
        &self,
        input: &RandomizerInput,
    ) -> Result<RandomizerResult, CoreError> {
        let mut candidates = self
            .db
            .list_games(&LibraryFilter {
                provider_id: input.provider_id.clone(),
                installed_only: input.installed_only,
                backlog_status: input.backlog_status,
                volume_root: input.volume_root.clone(),
                collection_id: input.collection_id,
                tag_id: input.tag_id,
                sort: LibrarySort::TitleAsc,
                ..Default::default()
            })
            .await?;

        candidates.retain(|g| {
            if input.exclude_game_ids.contains(&g.id) {
                return false;
            }
            if input.unplayed_only && (g.total_playtime_seconds > 0 || g.last_played_at.is_some()) {
                return false;
            }
            if let Some(max_mins) = input.max_playtime_minutes
                && (g.total_playtime_seconds / 60) > max_mins
            {
                return false;
            }
            true
        });

        let seed_used = input
            .seed
            .unwrap_or_else(|| Utc::now().timestamp_nanos_opt().unwrap_or(42) as u64);
        let eligible_count = candidates.len();

        if candidates.is_empty() {
            return Ok(RandomizerResult {
                picked: None,
                runners_up: Vec::new(),
                eligible_count: 0,
                seed_used,
            });
        }

        // Deterministic sort by UUID before SplitMix64 shuffle so results are 100% reproducible
        candidates.sort_by_key(|g| g.id);
        deterministic_shuffle(&mut candidates, seed_used);

        let mut iter = candidates.into_iter();
        let picked = iter.next();
        let runners_up: Vec<GameCardSummary> = iter.take(3).collect();

        Ok(RandomizerResult {
            picked,
            runners_up,
            eligible_count,
            seed_used,
        })
    }

    /// Exports a clean, credential-free JSON backup of the user's library, collections, tags,
    /// and wishlist into `%LOCALAPPDATA%\NEXUS\backups\` or a validated user-selected directory.
    pub async fn export_library_json(
        &self,
        custom_dir: Option<&str>,
    ) -> Result<ExportBackupResult, CoreError> {
        let dest_dir = self.resolve_backup_dir(custom_dir)?;
        let games = self
            .db
            .list_games(&LibraryFilter {
                include_hidden: true,
                include_software: true,
                sort: LibrarySort::TitleAsc,
                ..Default::default()
            })
            .await?;
        let collections = self.db.list_collections().await?;
        let tags = self.db.list_tags().await?;
        let wishlist = self.db.list_wishlist_items().await?;

        let now = Utc::now();
        let filename = format!("nexus-library-export-{}.json", now.format("%Y%m%d-%H%M%S"));
        let out_path = dest_dir.join(filename);

        let payload = serde_json::json!({
            "schema_version": 1,
            "exported_at": now.to_rfc3339(),
            "app": "NEXUS Gaming Hub",
            "note": "Exportação local segura — nenhuma credencial, chave de API ou token foi incluído.",
            "counts": {
                "games": games.len(),
                "collections": collections.len(),
                "tags": tags.len(),
                "wishlist": wishlist.len(),
            },
            "games": games,
            "collections": collections,
            "tags": tags,
            "wishlist": wishlist,
        });

        let serialized = serde_json::to_string_pretty(&payload)?;
        std::fs::write(&out_path, serialized.as_bytes())?;
        let size_bytes = std::fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);

        info!(path = %out_path.display(), size_bytes, "Exportação JSON da biblioteca concluída");

        Ok(ExportBackupResult {
            kind: "json".into(),
            output_path: out_path.to_string_lossy().to_string(),
            size_bytes,
            games_count: games.len(),
            collections_count: collections.len(),
            tags_count: tags.len(),
            wishlist_count: wishlist.len(),
            created_at: now,
        })
    }

    /// Creates a consistent online SQLite backup (`VACUUM INTO`) into `%LOCALAPPDATA%\NEXUS\backups\`
    /// or a validated user-selected directory.
    pub async fn backup_database_sqlite(
        &self,
        custom_dir: Option<&str>,
    ) -> Result<ExportBackupResult, CoreError> {
        let dest_dir = self.resolve_backup_dir(custom_dir)?;
        let now = Utc::now();
        let filename = format!("nexus-db-backup-{}.db", now.format("%Y%m%d-%H%M%S"));
        let out_path = dest_dir.join(filename);

        self.db.backup_database_to_file(&out_path).await?;
        let size_bytes = std::fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);

        let games_count = self
            .db
            .list_games(&LibraryFilter {
                include_hidden: true,
                include_software: true,
                ..Default::default()
            })
            .await
            .map(|v| v.len())
            .unwrap_or(0);
        let collections_count = self
            .db
            .list_collections()
            .await
            .map(|v| v.len())
            .unwrap_or(0);
        let tags_count = self.db.list_tags().await.map(|v| v.len()).unwrap_or(0);
        let wishlist_count = self
            .db
            .list_wishlist_items()
            .await
            .map(|v| v.len())
            .unwrap_or(0);

        info!(path = %out_path.display(), size_bytes, "Backup online SQLite concluído");

        Ok(ExportBackupResult {
            kind: "sqlite".into(),
            output_path: out_path.to_string_lossy().to_string(),
            size_bytes,
            games_count,
            collections_count,
            tags_count,
            wishlist_count,
            created_at: now,
        })
    }

    fn resolve_backup_dir(&self, custom_dir: Option<&str>) -> Result<PathBuf, CoreError> {
        if let Some(raw) = custom_dir.map(str::trim).filter(|s| !s.is_empty()) {
            if raw.contains("..") {
                return Err(CoreError::Config("Pasta de destino inválida.".into()));
            }
            let p = Path::new(raw);
            if !p.is_dir() {
                return Err(CoreError::Config(format!(
                    "Pasta de destino não encontrada: {raw}"
                )));
            }
            return Ok(p.to_path_buf());
        }
        let default_dir = self.paths.root.join("backups");
        std::fs::create_dir_all(&default_dir)?;
        Ok(default_dir)
    }
}

fn splitmix64_next(state: &mut u64) -> u64 {
    *state = state.wrapping_add(0x9E37_79B9_7F4A_7C15);
    let mut z = *state;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

fn deterministic_shuffle<T>(items: &mut [T], seed: u64) {
    let mut state = seed;
    for i in (1..items.len()).rev() {
        let j = (splitmix64_next(&mut state) as usize) % (i + 1);
        items.swap(i, j);
    }
}

#[cfg(test)]
mod tests {
    use nexus_domain::{
        BacklogStatus, DiscoveredInstallation, DiscoveredLaunchTarget, DynamicCollectionRules,
        EntitlementType, GameKind, ImplementationStatus, InstallState, LaunchTargetKind,
        ProviderCategory, ProviderDescriptor, ValidationStatus,
    };
    use tempfile::TempDir;

    use super::*;

    async fn seed_test_library(
        db: &NexusDatabase,
    ) -> Result<Vec<Uuid>, Box<dyn std::error::Error>> {
        db.upsert_provider_descriptor(&ProviderDescriptor {
            id: "steam".into(),
            display_name: "Steam".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.5.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![],
        })
        .await?;

        let mut ids = Vec::new();
        for (ext, title, installed, playtime, genres) in [
            (
                "100",
                "Hollow Knight",
                true,
                0i64,
                vec!["Metroidvania".into()],
            ),
            ("200", "Hades", true, 7200, vec!["Roguelike".into()]),
            ("300", "Celeste", false, 0, vec!["Platformer".into()]),
            ("400", "Balatro", true, 1800, vec!["Roguelike".into()]),
        ] {
            let gid = db
                .upsert_discovered_installation(&DiscoveredInstallation {
                    provider_id: "steam".into(),
                    external_id: ext.into(),
                    title: title.into(),
                    game_kind: GameKind::LauncherDependent,
                    commercial_origin: Some("steam".into()),
                    entitlement_type: EntitlementType::OwnedPermanent,
                    install_path: if installed {
                        format!("H:\\Games\\Steam\\{title}")
                    } else {
                        String::new()
                    },
                    volume_root: installed.then(|| "H:\\".into()),
                    size_bytes: installed.then_some(5_000_000_000),
                    install_state: if installed {
                        InstallState::Installed
                    } else {
                        InstallState::Uninstalled
                    },
                    discovery_source: "test".into(),
                    cover_local_path: None,
                    banner_local_path: None,
                    icon_local_path: None,
                    description: None,
                    developer: None,
                    publisher: None,
                    release_date: None,
                    genres,
                    playtime_seconds: (playtime > 0).then_some(playtime),
                    cross_platform_aliases: vec![],
                    last_played_at: None,
                    launch_target: DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::ProtocolUri,
                        target_value: format!("steam://rungameid/{ext}"),
                        working_dir: None,
                        allowed_args: vec![],
                        monitor_process_name: None,
                    },
                    source_metadata_json: "{}".into(),
                })
                .await?;
            ids.push(gid);
        }
        Ok(ids)
    }

    #[tokio::test]
    async fn manages_manual_and_dynamic_collections_tags_randomizer_wishlist_and_exports()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let paths = NexusPaths::from_root(tmp.path().join("nexus_data"))?;
        let db = NexusDatabase::connect_file(paths.db_path()).await?;
        let ids = seed_test_library(&db).await?;
        let svc = OrganizationService::new(db.clone(), paths);

        // 1. Manual collection
        let manual = svc
            .create_collection(&CreateCollectionInput {
                name: "Favoritos Indie".into(),
                description: Some("Meus indies".into()),
                color: Some("#2FD187".into()),
                is_dynamic: false,
                rules: None,
            })
            .await?;
        svc.add_game_to_collection(manual.id, ids[0]).await?;
        svc.add_game_to_collection(manual.id, ids[1]).await?;

        // 2. Dynamic collection (installed Roguelikes on H:\)
        let dynamic = svc
            .create_collection(&CreateCollectionInput {
                name: "Roguelikes no H:".into(),
                description: None,
                color: Some("#F5B749".into()),
                is_dynamic: true,
                rules: Some(DynamicCollectionRules {
                    installed_only: true,
                    volume_root: Some("H:\\".into()),
                    genre: Some("Roguelike".into()),
                    ..Default::default()
                }),
            })
            .await?;
        assert_eq!(dynamic.game_count, 2);

        let dyn_games = db
            .list_games(&LibraryFilter {
                collection_id: Some(dynamic.id),
                ..Default::default()
            })
            .await?;
        assert_eq!(dyn_games.len(), 2);

        // 3. Tags
        let tag = svc
            .create_tag(&CreateTagInput {
                name: "Controle".into(),
                color: Some("#9B7BFF".into()),
            })
            .await?;
        svc.add_tag_to_game(ids[0], tag.id).await?;
        let detail = db.get_game_detail(ids[0]).await?;
        assert_eq!(detail.tags.len(), 1);
        assert_eq!(detail.tags[0].name, "Controle");
        assert!(detail.collection_ids.contains(&manual.id));

        // 4. Deterministic randomizer (same seed -> identical result)
        let req = RandomizerInput {
            installed_only: true,
            seed: Some(123_456),
            ..Default::default()
        };
        let r1 = svc.pick_random_game(&req).await?;
        let r2 = svc.pick_random_game(&req).await?;
        assert_eq!(r1.eligible_count, 3);
        assert_eq!(
            r1.picked.as_ref().map(|g| g.id),
            r2.picked.as_ref().map(|g| g.id)
        );
        assert_eq!(r1.seed_used, 123_456);

        // Unplayed + installed should only pick Hollow Knight
        let r_unplayed = svc
            .pick_random_game(&RandomizerInput {
                installed_only: true,
                unplayed_only: true,
                backlog_status: Some(BacklogStatus::NeverPlayed),
                seed: Some(7),
                ..Default::default()
            })
            .await?;
        assert_eq!(r_unplayed.eligible_count, 1);
        assert_eq!(r_unplayed.picked.as_ref().map(|g| g.id), Some(ids[0]));

        // 5. Wishlist
        let wish = svc
            .create_wishlist_item(&CreateWishlistItemInput {
                title: "Hollow Knight: Silksong".into(),
                store_name: Some("Steam".into()),
                store_url: Some("https://store.steampowered.com/app/1030300".into()),
                target_price: Some("R$ 60,00".into()),
                priority: Some(1),
                notes: Some("Day one".into()),
            })
            .await?;
        assert_eq!(svc.list_wishlist_items().await?.len(), 1);
        svc.delete_wishlist_item(wish.id).await?;
        assert!(svc.list_wishlist_items().await?.is_empty());

        // 6. Export JSON + SQLite online backup
        let json_res = svc.export_library_json(None).await?;
        assert!(Path::new(&json_res.output_path).is_file());
        assert_eq!(json_res.games_count, 4);
        assert_eq!(json_res.collections_count, 2);

        let sqlite_res = svc.backup_database_sqlite(None).await?;
        assert!(Path::new(&sqlite_res.output_path).is_file());
        assert!(sqlite_res.size_bytes > 0);

        Ok(())
    }
}
