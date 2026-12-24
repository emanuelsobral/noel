use std::collections::HashMap;
use std::path::Path;
use std::str::FromStr;
use std::sync::Arc;

use chrono::{DateTime, Utc};
use nexus_domain::{
    AccountConnectionStatus, AccountView, AchievementSource, AchievementView, AchievementsOverview,
    AddRomFolderInput, ArtworkKind, AuthMethod, AuthStatus, BacklogStatItem, BacklogStatus,
    BecauseYouPlayedShelf, CapabilityKey, CapabilityStatus, ClientDetection, CollectionView,
    ConflictResolutionAction, CreateCollectionInput, CreateTagInput, CreateWishlistItemInput,
    DashboardSummary, DiscoveredInstallation, DynamicCollectionRules, EmulatorView,
    EntitlementType, GameAchievementRollup, GameAchievementSummary, GameCardSummary, GameDetail,
    GameDiscView, GameKind, GamerStatisticsOverview, GenreShelf, ImplementationStatus,
    ImportConflictView, InstallState, InstallationView, LaunchTargetKind, LaunchTargetView,
    LibraryFilter, LibrarySort, MonitoredInstallation, PlatformStatItem, PlaySessionStatus,
    PlaySessionView, ProviderCapability, ProviderCategory, ProviderCountSummary,
    ProviderDescriptor, ProviderGameView, ProviderStatusView, RecentAchievementItem,
    ReimportExclusionView, RemoveRecompResult, RomFolderView, SaveBackupRecord, StorageGameEntry,
    StorageOverview, StorageVolumeGroup, SyncProviderResult, SyncRunStatus, SyncRunView, TagView,
    TopPlayedGameItem, UpdateGameUserData, UpdateLocalLaunchInput, UpsertAccountRecord,
    UpsertAchievementRecord, UpsertGameDiscInput, ValidationStatus, VolumeStorageSummary,
    WeeklyPlayedGameItem, WishlistDealsPatch, WishlistItemView, extract_volume_root,
    normalize_dedup_title, normalize_sort_title, normalize_windows_path, title_token_similarity,
};
use sha2::{Digest, Sha256};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{QueryBuilder, Row, Sqlite, SqlitePool};
use uuid::Uuid;

use crate::DatabaseError;

static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

/// Preference key controlling whether legacy Mac-only Steam AppIDs (e.g. GTA III/VC/SA Mac,
/// Civ IV Mac, CoD Mac) are hidden from library and dashboard views.
/// Defaults to `true` because NEXUS is a Windows desktop application.
pub const PREF_HIDE_MAC_ONLY_STEAM_APPS: &str = "hide_mac_only_steam_apps";

/// SQL predicate excluding games that are *exclusively* legacy Mac-only Steam AppIDs
/// (or explicitly titled `(Mac)` / `(macOS)` on Steam) and are not installed on Windows.
const SQL_NOT_LEGACY_MAC_STEAM_GAME: &str = r#"
AND NOT (
    NOT EXISTS (
        SELECT 1 FROM provider_games pg_inst
        JOIN installations i_inst ON i_inst.provider_game_id = pg_inst.id
        WHERE pg_inst.game_id = g.id AND i_inst.install_state = 'installed'
    )
    AND EXISTS (
        SELECT 1 FROM provider_games pg_mac
        WHERE pg_mac.game_id = g.id
          AND pg_mac.provider_id = 'steam'
          AND (
              pg_mac.external_id IN (
                  '12230', '12240', '12250',
                  '3990', '3998', '8800', '16810',
                  '214630', '214660', '214680'
              )
              OR LOWER(g.canonical_title) LIKE '%(mac)%'
              OR LOWER(g.canonical_title) LIKE '%(macos)%'
          )
    )
    AND NOT EXISTS (
        SELECT 1 FROM provider_games pg_other
        WHERE pg_other.game_id = g.id
          AND NOT (
              pg_other.provider_id = 'steam'
              AND (
                  pg_other.external_id IN (
                      '12230', '12240', '12250',
                      '3990', '3998', '8800', '16810',
                      '214630', '214660', '214680'
                  )
                  OR LOWER(g.canonical_title) LIKE '%(mac)%'
                  OR LOWER(g.canonical_title) LIKE '%(macos)%'
              )
          )
    )
)
"#;

#[derive(Debug, Clone)]
pub struct NexusDatabase {
    pool: SqlitePool,
    write_lock: Arc<tokio::sync::Mutex<()>>,
}

impl NexusDatabase {
    /// Acquire the WAL writer before the first read. A deferred transaction
    /// cannot upgrade a stale snapshot even with a nonzero busy_timeout.
    pub async fn begin_write(&self) -> Result<sqlx::Transaction<'static, Sqlite>, DatabaseError> {
        Ok(self.pool.begin_with("BEGIN IMMEDIATE").await?)
    }

    /// Opens (or creates) a SQLite database file with WAL, foreign keys, and runs migrations.
    pub async fn connect_file(path: &Path) -> Result<Self, DatabaseError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        let options = SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .synchronous(SqliteSynchronous::Normal)
            .foreign_keys(true)
            .busy_timeout(std::time::Duration::from_secs(10))
            .pragma("cache_size", "-32000")
            .pragma("temp_store", "MEMORY")
            .pragma("mmap_size", "134217728");

        let pool = SqlitePoolOptions::new()
            .max_connections(8)
            .connect_with(options)
            .await?;

        MIGRATOR.run(&pool).await?;
        Ok(Self {
            pool,
            write_lock: Arc::new(tokio::sync::Mutex::new(())),
        })
    }

    /// Opens an in-memory SQLite database for fast unit and integration testing.
    pub async fn connect_in_memory() -> Result<Self, DatabaseError> {
        let options = SqliteConnectOptions::from_str("sqlite::memory:")?.foreign_keys(true);

        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await?;

        MIGRATOR.run(&pool).await?;
        Ok(Self {
            pool,
            write_lock: Arc::new(tokio::sync::Mutex::new(())),
        })
    }

    pub fn pool(&self) -> &SqlitePool {
        &self.pool
    }

    /// Registers or refreshes provider metadata and capability matrix rows.
    pub async fn upsert_provider_descriptor(
        &self,
        descriptor: &ProviderDescriptor,
    ) -> Result<(), DatabaseError> {
        let now = Utc::now().to_rfc3339();
        let impl_status = serde_json::to_string(&descriptor.implementation_status)?
            .trim_matches('"')
            .to_string();
        let val_status = serde_json::to_string(&descriptor.validation_status)?
            .trim_matches('"')
            .to_string();

        let _write_guard = self.write_lock.lock().await;
        let mut tx = self.begin_write().await?;

        sqlx::query(
            r#"
            INSERT INTO providers (
                id, display_name, category, adapter_version,
                implementation_status, validation_status, updated_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(id) DO UPDATE SET
                display_name = excluded.display_name,
                category = excluded.category,
                adapter_version = excluded.adapter_version,
                implementation_status = excluded.implementation_status,
                validation_status = excluded.validation_status,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(&descriptor.id)
        .bind(&descriptor.display_name)
        .bind(descriptor.category.as_str())
        .bind(&descriptor.adapter_version)
        .bind(&impl_status)
        .bind(&val_status)
        .bind(&now)
        .execute(&mut *tx)
        .await?;

        for cap in &descriptor.capabilities {
            sqlx::query(
                r#"
                INSERT INTO provider_capabilities (provider_id, capability_key, status, notes, updated_at)
                VALUES (?1, ?2, ?3, ?4, ?5)
                ON CONFLICT(provider_id, capability_key) DO UPDATE SET
                    status = excluded.status,
                    notes = excluded.notes,
                    updated_at = excluded.updated_at
                "#,
            )
            .bind(&descriptor.id)
            .bind(cap.key.as_str())
            .bind(cap.status.as_str())
            .bind(&cap.notes)
            .bind(&now)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(())
    }

    pub async fn record_provider_detection(
        &self,
        provider_id: &str,
        detection: &ClientDetection,
        error: Option<&str>,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            UPDATE providers
            SET client_detected = ?1,
                client_exe_path = ?2,
                client_version = ?3,
                detection_source = ?4,
                last_detected_at = ?5,
                last_error = ?6,
                updated_at = ?5
            WHERE id = ?7
            "#,
        )
        .bind(i64::from(detection.detected))
        .bind(&detection.exe_path)
        .bind(&detection.version)
        .bind(&detection.detection_source)
        .bind(&now)
        .bind(error)
        .bind(provider_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn mark_provider_synced(
        &self,
        provider_id: &str,
        error: Option<&str>,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            UPDATE providers
            SET last_synced_at = CASE WHEN ?1 IS NULL THEN ?2 ELSE last_synced_at END,
                last_error = ?1,
                updated_at = ?2
            WHERE id = ?3
            "#,
        )
        .bind(error)
        .bind(&now)
        .bind(provider_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Idempotently upserts a discovered game (installed or owned-uninstalled), applying
    /// multiplatform deduplication, external alias resolution, conflict logging, metadata
    /// enrichment, and playtime snapshot tracking without overwriting user-locked fields.
    pub async fn upsert_discovered_installation(
        &self,
        item: &DiscoveredInstallation,
    ) -> Result<Uuid, DatabaseError> {
        // Only replay the entire idempotent unit, never an individual statement.
        for delay in [25, 100] {
            match self.upsert_installation_once(item).await {
                Err(DatabaseError::Sqlx(sqlx::Error::Database(e)))
                    if e.code()
                        .and_then(|code| code.parse::<i32>().ok())
                        .is_some_and(|code| code & 255 == 5) =>
                {
                    tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
                }
                result => return result,
            }
        }
        self.upsert_installation_once(item).await
    }

    async fn upsert_installation_once(
        &self,
        item: &DiscoveredInstallation,
    ) -> Result<Uuid, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let mut tx = self.begin_write().await?;

        let (id, link) = Self::persist_installation(&mut tx, item).await?;
        sqlx::query("DELETE FROM discovery_fingerprints WHERE provider_game_id=?1 AND source=?2")
            .bind(link)
            .bind(&item.discovery_source)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(id)
    }

    /// One short transaction per chunk. If it fails the caller can retry rows
    /// individually without committing any portion of this chunk twice.
    pub async fn import_chunk(
        &self,
        items: &[DiscoveredInstallation],
        incremental: bool,
    ) -> Result<usize, DatabaseError> {
        let _guard = self.write_lock.lock().await;
        let mut tx = self.begin_write().await?;
        let mut changed = 0;
        for item in items {
            let hash = Sha256::digest(serde_json::to_vec(item)?).to_vec();
            if incremental
                && sqlx::query_scalar::<_, bool>(
                    "SELECT EXISTS(SELECT 1 FROM active_provider_games pg
                 JOIN discovery_fingerprints f ON f.provider_game_id=pg.id
                 WHERE pg.provider_id=?1 AND pg.external_id=?2 AND f.source=?3
                   AND f.digest=?4 AND f.checked_at BETWEEN unixepoch()-86400 AND unixepoch())",
                )
                .bind(&item.provider_id)
                .bind(&item.external_id)
                .bind(&item.discovery_source)
                .bind(&hash)
                .fetch_one(&mut *tx)
                .await?
            {
                continue;
            }
            let (_, link) = Self::persist_installation(&mut tx, item).await?;
            sqlx::query(
                "INSERT INTO discovery_fingerprints(provider_game_id,source,digest,checked_at)
                VALUES(?1,?2,?3,unixepoch()) ON CONFLICT(provider_game_id,source)
                DO UPDATE SET digest=excluded.digest,checked_at=excluded.checked_at",
            )
            .bind(link)
            .bind(&item.discovery_source)
            .bind(hash)
            .execute(&mut *tx)
            .await?;
            changed += 1;
        }
        tx.commit().await?;
        Ok(changed)
    }

    async fn persist_installation(
        tx: &mut sqlx::Transaction<'_, Sqlite>,
        item: &DiscoveredInstallation,
    ) -> Result<(Uuid, String), DatabaseError> {
        let now = Utc::now().to_rfc3339();
        let normalized_path = normalize_windows_path(&item.install_path);
        let sort_title = normalize_sort_title(&item.title);
        let last_played_str = item.last_played_at.map(|dt| dt.to_rfc3339());
        let genres_json = if item.genres.is_empty() {
            None
        } else {
            Some(serde_json::to_string(&item.genres)?)
        };

        // 1. Check if this (provider_id, external_id) already exists
        let existing_pg = sqlx::query(
            "SELECT id, game_id FROM provider_games WHERE provider_id = ?1 AND external_id = ?2",
        )
        .bind(&item.provider_id)
        .bind(&item.external_id)
        .fetch_optional(&mut **tx)
        .await?;

        let (game_id, provider_game_id) = if let Some(row) = existing_pg {
            let pg_id_str: String = row.try_get("id")?;
            let game_id_str: String = row.try_get("game_id")?;
            let pg_id = Uuid::parse_str(&pg_id_str)?;
            let g_id = Uuid::parse_str(&game_id_str)?;

            Self::enrich_existing_game_tx(
                tx,
                &game_id_str,
                item,
                &sort_title,
                &last_played_str,
                genres_json.as_deref(),
                &now,
                true,
            )
            .await?;

            sqlx::query(
                r#"
                UPDATE provider_games
                SET is_archived = 0, raw_title = ?1,
                    commercial_origin = COALESCE(?2, commercial_origin),
                    entitlement_type = CASE WHEN ?3 != 'unknown' THEN ?3 ELSE entitlement_type END,
                    source_metadata_json = ?4,
                    last_seen_at = ?5,
                    updated_at = ?5
                WHERE id = ?6
                "#,
            )
            .bind(&item.title)
            .bind(&item.commercial_origin)
            .bind(item.entitlement_type.as_str())
            .bind(&item.source_metadata_json)
            .bind(&now)
            .bind(&pg_id_str)
            .execute(&mut **tx)
            .await?;

            (g_id, pg_id)
        } else {
            // 2. Multiplatform deduplication lookup (only against games that don't already have this provider)
            let dedup_match = Self::find_dedup_candidate_tx(tx, item, &normalized_path).await?;
            let pg_id = Uuid::new_v4();
            let pg_id_str = pg_id.to_string();

            match dedup_match {
                Some(DedupOutcome::AutoMerge {
                    game_id: matched_id,
                    confidence,
                }) => {
                    let g_id_str = matched_id.to_string();
                    Self::enrich_existing_game_tx(
                        tx,
                        &g_id_str,
                        item,
                        &sort_title,
                        &last_played_str,
                        genres_json.as_deref(),
                        &now,
                        false,
                    )
                    .await?;

                    sqlx::query(
                        r#"
                        INSERT INTO provider_games (
                            id, game_id, provider_id, external_id, commercial_origin,
                            raw_title, entitlement_type, grouping_origin, grouping_confidence,
                            source_metadata_json, last_seen_at, created_at, updated_at
                        )
                        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'automatic', ?8, ?9, ?10, ?10, ?10)
                        "#,
                    )
                    .bind(&pg_id_str)
                    .bind(&g_id_str)
                    .bind(&item.provider_id)
                    .bind(&item.external_id)
                    .bind(&item.commercial_origin)
                    .bind(&item.title)
                    .bind(item.entitlement_type.as_str())
                    .bind(confidence)
                    .bind(&item.source_metadata_json)
                    .bind(&now)
                    .execute(&mut **tx)
                    .await?;

                    // Always prefer Steam as the primary version when a Steam entry is grouped
                    // with another store's game.
                    if item.provider_id == "steam" {
                        sqlx::query(
                            "UPDATE games SET preferred_provider_id = 'steam', updated_at = ?1 WHERE id = ?2",
                        )
                        .bind(&now)
                        .bind(&g_id_str)
                        .execute(&mut **tx)
                        .await?;
                    }

                    (matched_id, pg_id)
                }
                maybe_ambiguous => {
                    let g_id = Uuid::new_v4();
                    let g_id_str = g_id.to_string();

                    sqlx::query(
                        r#"
                        INSERT INTO games (
                            id, canonical_title, sort_title, game_kind, backlog_status,
                            preferred_provider_id, description, developer, publisher, release_date,
                            genres_json, cover_cache_path, banner_cache_path, icon_cache_path,
                            last_played_at, data_source, confidence, created_at, updated_at
                        )
                        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 1.0, ?17, ?17)
                        "#,
                    )
                    .bind(&g_id_str)
                    .bind(&item.title)
                    .bind(&sort_title)
                    .bind(item.game_kind.as_str())
                    .bind(BacklogStatus::NeverPlayed.as_str())
                    .bind(&item.provider_id)
                    .bind(&item.description)
                    .bind(&item.developer)
                    .bind(&item.publisher)
                    .bind(&item.release_date)
                    .bind(genres_json.as_deref().unwrap_or("[]"))
                    .bind(&item.cover_local_path)
                    .bind(&item.banner_local_path)
                    .bind(&item.icon_local_path)
                    .bind(&last_played_str)
                    .bind(&item.provider_id)
                    .bind(&now)
                    .execute(&mut **tx)
                    .await?;

                    sqlx::query(
                        r#"
                        INSERT INTO provider_games (
                            id, game_id, provider_id, external_id, commercial_origin,
                            raw_title, entitlement_type, grouping_origin, grouping_confidence,
                            source_metadata_json, last_seen_at, created_at, updated_at
                        )
                        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'automatic', 1.0, ?8, ?9, ?9, ?9)
                        "#,
                    )
                    .bind(&pg_id_str)
                    .bind(&g_id_str)
                    .bind(&item.provider_id)
                    .bind(&item.external_id)
                    .bind(&item.commercial_origin)
                    .bind(&item.title)
                    .bind(item.entitlement_type.as_str())
                    .bind(&item.source_metadata_json)
                    .bind(&now)
                    .execute(&mut **tx)
                    .await?;

                    if let Some(DedupOutcome::Ambiguous {
                        candidate_game_id,
                        confidence,
                        reason,
                    }) = maybe_ambiguous
                    {
                        let conflict_id = Uuid::new_v4().to_string();
                        sqlx::query(
                            r#"
                            INSERT OR IGNORE INTO import_conflicts (
                                id, candidate_game_id, incoming_provider_game_id,
                                provider_id, external_id, raw_title, confidence_score,
                                reason, status, created_at
                            )
                            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'pending', ?9)
                            "#,
                        )
                        .bind(&conflict_id)
                        .bind(candidate_game_id.to_string())
                        .bind(&pg_id_str)
                        .bind(&item.provider_id)
                        .bind(&item.external_id)
                        .bind(&item.title)
                        .bind(confidence)
                        .bind(&reason)
                        .bind(&now)
                        .execute(&mut **tx)
                        .await?;
                    }

                    (g_id, pg_id)
                }
            }
        };

        let game_id_str = game_id.to_string();
        let pg_id_str = provider_game_id.to_string();

        // 3. Persist cross-platform aliases (e.g. from GOG allGameReleases) for deterministic future dedup
        for (alias_provider, alias_external_id) in &item.cross_platform_aliases {
            if !alias_provider.trim().is_empty() && !alias_external_id.trim().is_empty() {
                sqlx::query(
                    r#"
                    INSERT OR IGNORE INTO game_external_aliases (game_id, alias_provider_id, alias_external_id, source)
                    VALUES (?1, ?2, ?3, ?4)
                    "#,
                )
                .bind(&game_id_str)
                .bind(alias_provider.trim())
                .bind(alias_external_id.trim())
                .bind(&item.provider_id)
                .execute(&mut **tx)
                .await?;
            }
        }

        // 3b. Upsert declared editions/flavors (e.g. Battle.net `wowf`, `_retail_`) into `game_editions`
        if let Ok(meta_val) = serde_json::from_str::<serde_json::Value>(&item.source_metadata_json)
            && let Some(editions) = meta_val.get("editions").and_then(|v| v.as_array())
        {
            let mut first_edition_id: Option<String> = None;
            for ed in editions {
                let Some(code) = ed.get("code").and_then(|v| v.as_str()).map(str::trim) else {
                    continue;
                };
                let Some(name) = ed.get("name").and_then(|v| v.as_str()).map(str::trim) else {
                    continue;
                };
                if code.is_empty() || name.is_empty() {
                    continue;
                }
                let new_ed_id = Uuid::new_v4().to_string();
                sqlx::query(
                    r#"
                    INSERT INTO game_editions (id, game_id, edition_code, edition_name, created_at)
                    VALUES (?1, ?2, ?3, ?4, ?5)
                    ON CONFLICT(game_id, edition_code) DO UPDATE SET
                        edition_name = excluded.edition_name
                    "#,
                )
                .bind(&new_ed_id)
                .bind(&game_id_str)
                .bind(code)
                .bind(name)
                .bind(&now)
                .execute(&mut **tx)
                .await?;

                if first_edition_id.is_none() {
                    first_edition_id = sqlx::query_scalar(
                        "SELECT id FROM game_editions WHERE game_id = ?1 AND edition_code = ?2",
                    )
                    .bind(&game_id_str)
                    .bind(code)
                    .fetch_optional(&mut **tx)
                    .await?;
                }
            }
            if let Some(ref ed_id) = first_edition_id {
                sqlx::query("UPDATE provider_games SET edition_id = ?1 WHERE id = ?2")
                    .bind(ed_id)
                    .bind(&pg_id_str)
                    .execute(&mut **tx)
                    .await?;
            }
        }

        // 4. Refresh FTS5 row for this game
        Self::refresh_fts_tx(tx, &game_id_str).await?;

        // 5. Upsert installation + launch target only when installed/on-disk (never fake empty installs)
        let has_concrete_installation =
            item.install_state != InstallState::Uninstalled || !normalized_path.is_empty();

        if has_concrete_installation {
            let existing_inst: Option<String> = sqlx::query_scalar(
                "SELECT id FROM installations WHERE provider_game_id = ?1 AND normalized_path = ?2",
            )
            .bind(&pg_id_str)
            .bind(&normalized_path)
            .fetch_optional(&mut **tx)
            .await?;

            let installation_id = if let Some(inst_id_str) = existing_inst {
                sqlx::query(
                    r#"
                    UPDATE installations
                    SET install_path = ?1,
                        volume_root = ?2,
                        size_bytes = COALESCE(?3, size_bytes),
                        install_state = ?4,
                        discovery_source = ?5,
                        last_verified_at = ?6,
                        updated_at = ?6
                    WHERE id = ?7
                    "#,
                )
                .bind(&item.install_path)
                .bind(&item.volume_root)
                .bind(item.size_bytes)
                .bind(item.install_state.as_str())
                .bind(&item.discovery_source)
                .bind(&now)
                .bind(&inst_id_str)
                .execute(&mut **tx)
                .await?;
                Uuid::parse_str(&inst_id_str)?
            } else {
                let inst_id = Uuid::new_v4();
                let inst_id_str = inst_id.to_string();
                sqlx::query(
                    r#"
                    INSERT INTO installations (
                        id, provider_game_id, install_path, normalized_path, volume_root,
                        size_bytes, install_state, discovery_source, last_verified_at,
                        created_at, updated_at
                    )
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?9)
                    "#,
                )
                .bind(&inst_id_str)
                .bind(&pg_id_str)
                .bind(&item.install_path)
                .bind(&normalized_path)
                .bind(&item.volume_root)
                .bind(item.size_bytes)
                .bind(item.install_state.as_str())
                .bind(&item.discovery_source)
                .bind(&now)
                .execute(&mut **tx)
                .await?;
                inst_id
            };

            if !item.launch_target.target_value.trim().is_empty() {
                let target_id = Uuid::new_v4().to_string();
                let args_json = serde_json::to_string(&item.launch_target.allowed_args)?;
                sqlx::query(
                    r#"
                    INSERT INTO launch_targets (
                        id, installation_id, target_kind, target_value, working_dir,
                        allowed_args_json, monitor_process_name, is_default, created_at, updated_at
                    )
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?8)
                    ON CONFLICT(installation_id, target_kind, target_value) DO UPDATE SET
                        working_dir = excluded.working_dir,
                        allowed_args_json = excluded.allowed_args_json,
                        monitor_process_name = excluded.monitor_process_name,
                        updated_at = excluded.updated_at
                    "#,
                )
                .bind(&target_id)
                .bind(installation_id.to_string())
                .bind(item.launch_target.target_kind.as_str())
                .bind(&item.launch_target.target_value)
                .bind(&item.launch_target.working_dir)
                .bind(&args_json)
                .bind(&item.launch_target.monitor_process_name)
                .bind(&now)
                .execute(&mut **tx)
                .await?;
            }
        }

        // 6. Record official playtime snapshot when provided (keeps official playtime separate & idempotent)
        if let Some(secs) = item.playtime_seconds
            && secs > 0
        {
            Self::record_playtime_snapshot_tx(
                tx,
                &game_id_str,
                &pg_id_str,
                &format!("{}_official", item.provider_id),
                secs,
                &now,
            )
            .await?;
        }

        if item.provider_id == "steam" {
            sqlx::query(
                "UPDATE games SET game_kind='software' WHERE id=?1 AND game_kind!='software'
                AND EXISTS (SELECT 1 FROM steam_software_ids WHERE app_id=?2)",
            )
            .bind(&game_id_str)
            .bind(&item.external_id)
            .execute(&mut **tx)
            .await?;
        }
        Ok((game_id, pg_id_str))
    }

    /// Keep the legacy preference and the indexed lookup in the same transaction.
    pub async fn classify_steam_software(&self, ids: &[u64]) -> Result<u64, DatabaseError> {
        if ids.is_empty() {
            return Ok(0);
        }
        let payload = serde_json::to_string(ids)?;
        let _guard = self.write_lock.lock().await;
        let mut tx = self.begin_write().await?;
        let changed = sqlx::query(
            "INSERT INTO user_preferences(key,value_json,updated_at)
            VALUES('steam_software_appids',?1,?2) ON CONFLICT(key) DO UPDATE SET
            value_json=excluded.value_json,updated_at=excluded.updated_at
            WHERE user_preferences.value_json != excluded.value_json",
        )
        .bind(&payload)
        .bind(Utc::now().to_rfc3339())
        .execute(&mut *tx)
        .await?;
        if changed.rows_affected() > 0 {
            sqlx::query("DELETE FROM steam_software_ids")
                .execute(&mut *tx)
                .await?;
            sqlx::query("INSERT OR IGNORE INTO steam_software_ids SELECT CAST(value AS TEXT) FROM json_each(?1)")
                .bind(&payload).execute(&mut *tx).await?;
        }
        let count = sqlx::query("UPDATE games SET game_kind='software' WHERE game_kind!='software' AND id IN
            (SELECT pg.game_id FROM active_provider_games pg JOIN steam_software_ids sw ON sw.app_id=pg.external_id WHERE pg.provider_id='steam')")
            .execute(&mut *tx).await?.rows_affected();
        tx.commit().await?;
        Ok(count)
    }

    #[allow(clippy::too_many_arguments)]
    async fn enrich_existing_game_tx(
        tx: &mut sqlx::Transaction<'_, Sqlite>,
        game_id_str: &str,
        item: &DiscoveredInstallation,
        sort_title: &str,
        last_played_str: &Option<String>,
        genres_json: Option<&str>,
        now: &str,
        is_same_provider_update: bool,
    ) -> Result<(), DatabaseError> {
        let locked_raw: String =
            sqlx::query_scalar("SELECT locked_fields_json FROM games WHERE id = ?1")
                .bind(game_id_str)
                .fetch_one(&mut **tx)
                .await?;
        let locked_fields: Vec<String> = serde_json::from_str(&locked_raw).unwrap_or_default();
        let title_locked =
            !is_same_provider_update || locked_fields.iter().any(|f| f == "canonical_title");
        let cover_locked = locked_fields.iter().any(|f| f == "cover_cache_path");
        let banner_locked = locked_fields.iter().any(|f| f == "banner_cache_path");
        let icon_locked = locked_fields.iter().any(|f| f == "icon_cache_path");

        sqlx::query(
            r#"
            UPDATE games
            SET canonical_title = CASE WHEN ?1 THEN canonical_title ELSE ?2 END,
                sort_title = CASE WHEN ?1 THEN sort_title ELSE ?3 END,
                description = COALESCE(NULLIF(trim(description), ''), ?4),
                developer = COALESCE(developer, ?5),
                publisher = COALESCE(publisher, ?6),
                release_date = COALESCE(release_date, ?7),
                genres_json = CASE WHEN genres_json = '[]' AND ?8 IS NOT NULL THEN ?8 ELSE genres_json END,
                cover_cache_path = CASE
                    WHEN ?9 OR ?10 IS NULL THEN cover_cache_path
                    WHEN cover_cache_path IS NULL OR ?16 THEN ?10
                    ELSE cover_cache_path
                END,
                banner_cache_path = CASE
                    WHEN ?11 OR ?12 IS NULL THEN banner_cache_path
                    WHEN banner_cache_path IS NULL OR ?16 THEN ?12
                    ELSE banner_cache_path
                END,
                icon_cache_path = CASE
                    WHEN ?13 OR ?14 IS NULL THEN icon_cache_path
                    WHEN icon_cache_path IS NULL OR ?16 THEN ?14
                    ELSE icon_cache_path
                END,
                last_played_at = COALESCE(
                    CASE WHEN ?15 IS NOT NULL AND (last_played_at IS NULL OR ?15 > last_played_at) THEN ?15 ELSE last_played_at END,
                    last_played_at
                ),
                updated_at = ?17
            WHERE id = ?18
            "#,
        )
        .bind(i64::from(title_locked))
        .bind(&item.title)
        .bind(sort_title)
        .bind(&item.description)
        .bind(&item.developer)
        .bind(&item.publisher)
        .bind(&item.release_date)
        .bind(genres_json)
        .bind(i64::from(cover_locked))
        .bind(&item.cover_local_path)
        .bind(i64::from(banner_locked))
        .bind(&item.banner_local_path)
        .bind(i64::from(icon_locked))
        .bind(&item.icon_local_path)
        .bind(last_played_str)
        .bind(i64::from(is_same_provider_update))
        .bind(now)
        .bind(game_id_str)
        .execute(&mut **tx)
        .await?;
        Ok(())
    }

    async fn find_dedup_candidate_tx(
        tx: &mut sqlx::Transaction<'_, Sqlite>,
        item: &DiscoveredInstallation,
        normalized_path: &str,
    ) -> Result<Option<DedupOutcome>, DatabaseError> {
        // Never auto-merge manual entries unless identical path
        if !normalized_path.is_empty() {
            let by_path: Option<String> = sqlx::query_scalar(
                r#"
                SELECT pg.game_id
                FROM installations i
                JOIN provider_games pg ON pg.id = i.provider_game_id
                JOIN games g ON g.id = pg.game_id
                WHERE i.normalized_path = ?1
                  AND pg.provider_id != ?2
                  AND (g.game_kind = 'software') = ?3
                LIMIT 1
                "#,
            )
            .bind(normalized_path)
            .bind(&item.provider_id)
            .bind(item.game_kind == GameKind::Software)
            .fetch_optional(&mut **tx)
            .await?;

            if let Some(game_id_str) = by_path {
                return Ok(Some(DedupOutcome::AutoMerge {
                    game_id: Uuid::parse_str(&game_id_str)?,
                    confidence: 1.0,
                }));
            }
        }

        // Keep manual, Hydra (LocalUnmanaged), Classics (emulated),
        // and Recomps cleanly isolated from commercial storefronts unless explicitly merged by the user.
        if matches!(
            item.provider_id.as_str(),
            "manual" | "hydra" | "classics" | "recomps"
        ) {
            return Ok(None);
        }

        // Cross-platform alias lookup (either existing alias points to this item, or this item's aliases match an existing provider_game)
        let by_existing_alias: Option<String> = sqlx::query_scalar(
            r#"
            SELECT a.game_id
            FROM game_external_aliases a
            WHERE a.alias_provider_id = ?1
              AND a.alias_external_id = ?2
              AND NOT EXISTS (
                  SELECT 1 FROM provider_games pg
                  WHERE pg.game_id = a.game_id AND pg.provider_id = ?1
              )
            LIMIT 1
            "#,
        )
        .bind(&item.provider_id)
        .bind(&item.external_id)
        .fetch_optional(&mut **tx)
        .await?;

        if let Some(game_id_str) = by_existing_alias {
            return Ok(Some(DedupOutcome::AutoMerge {
                game_id: Uuid::parse_str(&game_id_str)?,
                confidence: 0.98,
            }));
        }

        for (alias_provider, alias_ext) in &item.cross_platform_aliases {
            let by_incoming_alias: Option<String> = sqlx::query_scalar(
                r#"
                SELECT pg.game_id
                FROM provider_games pg
                WHERE pg.provider_id = ?1
                  AND pg.external_id = ?2
                  AND NOT EXISTS (
                      SELECT 1 FROM provider_games pg2
                      WHERE pg2.game_id = pg.game_id AND pg2.provider_id = ?3
                  )
                LIMIT 1
                "#,
            )
            .bind(alias_provider)
            .bind(alias_ext)
            .bind(&item.provider_id)
            .fetch_optional(&mut **tx)
            .await?;

            if let Some(game_id_str) = by_incoming_alias {
                return Ok(Some(DedupOutcome::AutoMerge {
                    game_id: Uuid::parse_str(&game_id_str)?,
                    confidence: 0.98,
                }));
            }
        }

        // Normalized title match across games that don't already contain this provider
        let incoming_norm = normalize_dedup_title(&item.title);
        if incoming_norm.len() < 3 {
            return Ok(None);
        }

        let candidates = sqlx::query(
            r#"
            SELECT g.id, g.canonical_title
            FROM games g
            WHERE (g.game_kind = 'software') = ?2 AND NOT EXISTS (
                SELECT 1 FROM provider_games pg
                WHERE pg.game_id = g.id AND pg.provider_id = ?1
            )
            "#,
        )
        .bind(&item.provider_id)
        .bind(item.game_kind == GameKind::Software)
        .fetch_all(&mut **tx)
        .await?;

        let mut best_ambiguous: Option<(Uuid, f64, String)> = None;
        for row in candidates {
            let id_str: String = row.try_get("id")?;
            let title: String = row.try_get("canonical_title")?;
            let existing_norm = normalize_dedup_title(&title);

            if existing_norm == incoming_norm {
                return Ok(Some(DedupOutcome::AutoMerge {
                    game_id: Uuid::parse_str(&id_str)?,
                    confidence: 0.92,
                }));
            }

            let sim = title_token_similarity(&item.title, &title);
            if sim >= 0.72
                && best_ambiguous
                    .as_ref()
                    .is_none_or(|(_, best, _)| sim > *best)
            {
                best_ambiguous = Some((
                    Uuid::parse_str(&id_str)?,
                    sim,
                    format!("Título semelhante ({:.0}%) com \"{title}\"", sim * 100.0),
                ));
            }
        }

        if let Some((candidate_game_id, confidence, reason)) = best_ambiguous {
            return Ok(Some(DedupOutcome::Ambiguous {
                candidate_game_id,
                confidence,
                reason,
            }));
        }

        Ok(None)
    }

    async fn record_playtime_snapshot_tx(
        tx: &mut sqlx::Transaction<'_, Sqlite>,
        game_id_str: &str,
        pg_id_str: &str,
        source: &str,
        playtime_seconds: i64,
        now: &str,
    ) -> Result<(), DatabaseError> {
        let last_recorded: Option<i64> = sqlx::query_scalar(
            r#"
            SELECT playtime_seconds
            FROM playtime_snapshots
            WHERE provider_game_id = ?1 AND source = ?2
            ORDER BY captured_at DESC
            LIMIT 1
            "#,
        )
        .bind(pg_id_str)
        .bind(source)
        .fetch_optional(&mut **tx)
        .await?;

        if last_recorded != Some(playtime_seconds) {
            let snap_id = Uuid::new_v4().to_string();
            sqlx::query(
                r#"
                INSERT INTO playtime_snapshots (id, game_id, provider_game_id, source, playtime_seconds, captured_at)
                VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                "#,
            )
            .bind(&snap_id)
            .bind(game_id_str)
            .bind(pg_id_str)
            .bind(source)
            .bind(playtime_seconds)
            .bind(now)
            .execute(&mut **tx)
            .await?;
        }

        Self::recalculate_game_playtime_tx(tx, game_id_str, now).await?;
        Ok(())
    }

    async fn recalculate_game_playtime_tx(
        tx: &mut sqlx::Transaction<'_, Sqlite>,
        game_id_str: &str,
        now: &str,
    ) -> Result<(), DatabaseError> {
        // Reconcile official provider snapshots and NEXUS passive sessions without double-counting:
        // effective = max(official_total + nexus_sessions_started_after_last_official_snapshot, total_nexus_sessions)
        let official_secs: i64 = sqlx::query_scalar(
            r#"
            SELECT COALESCE(SUM(max_secs), 0)
            FROM (
                SELECT MAX(playtime_seconds) AS max_secs
                FROM playtime_snapshots
                WHERE game_id = ?1
                GROUP BY provider_game_id
            )
            "#,
        )
        .bind(game_id_str)
        .fetch_one(&mut **tx)
        .await?;

        let last_snapshot_at: Option<String> = sqlx::query_scalar(
            "SELECT MAX(captured_at) FROM playtime_snapshots WHERE game_id = ?1",
        )
        .bind(game_id_str)
        .fetch_one(&mut **tx)
        .await?;

        let total_nexus_secs: i64 = sqlx::query_scalar(
            "SELECT COALESCE(SUM(duration_seconds), 0) FROM play_sessions WHERE game_id = ?1",
        )
        .bind(game_id_str)
        .fetch_one(&mut **tx)
        .await?;

        let post_snapshot_nexus_secs: i64 = if let Some(ref ts) = last_snapshot_at {
            sqlx::query_scalar(
                "SELECT COALESCE(SUM(duration_seconds), 0) FROM play_sessions WHERE game_id = ?1 AND started_at > ?2",
            )
            .bind(game_id_str)
            .bind(ts)
            .fetch_one(&mut **tx)
            .await?
        } else {
            total_nexus_secs
        };

        let effective_secs = (official_secs + post_snapshot_nexus_secs).max(total_nexus_secs);

        sqlx::query(
            r#"
            UPDATE games
            SET total_playtime_seconds = ?1,
                updated_at = ?2
            WHERE id = ?3
            "#,
        )
        .bind(effective_secs)
        .bind(now)
        .bind(game_id_str)
        .execute(&mut **tx)
        .await?;
        Ok(())
    }

    async fn refresh_fts_tx(
        tx: &mut sqlx::Transaction<'_, Sqlite>,
        game_id: &str,
    ) -> Result<(), DatabaseError> {
        let row = sqlx::query(
            "SELECT canonical_title, developer, publisher, genres_json FROM games WHERE id = ?1",
        )
        .bind(game_id)
        .fetch_optional(&mut **tx)
        .await?;

        sqlx::query("DELETE FROM games_fts WHERE game_id = ?1")
            .bind(game_id)
            .execute(&mut **tx)
            .await?;

        if let Some(row) = row {
            let title: String = row.try_get("canonical_title")?;
            let dev: String = row
                .try_get::<Option<String>, _>("developer")?
                .unwrap_or_default();
            let pub_str: String = row
                .try_get::<Option<String>, _>("publisher")?
                .unwrap_or_default();
            let genres_json: String = row.try_get("genres_json")?;
            let genres: Vec<String> = serde_json::from_str(&genres_json).unwrap_or_default();
            let genres_text = genres.join(" ");

            sqlx::query(
                "INSERT INTO games_fts (game_id, canonical_title, developer, publisher, genres) VALUES (?1, ?2, ?3, ?4, ?5)",
            )
            .bind(game_id)
            .bind(title)
            .bind(dev)
            .bind(pub_str)
            .bind(genres_text)
            .execute(&mut **tx)
            .await?;
        }
        Ok(())
    }

    /// Sets the user's preferred platform/installation for a multiplatform canonical game.
    pub async fn set_preferred_platform(
        &self,
        game_id: Uuid,
        provider_id: &str,
        installation_id: Option<Uuid>,
    ) -> Result<GameDetail, DatabaseError> {
        let id_str = game_id.to_string();
        let now = Utc::now().to_rfc3339();

        let belongs: Option<String> = sqlx::query_scalar(
            "SELECT id FROM provider_games WHERE game_id = ?1 AND provider_id = ?2 LIMIT 1",
        )
        .bind(&id_str)
        .bind(provider_id)
        .fetch_optional(&self.pool)
        .await?;

        if belongs.is_none() {
            return Err(DatabaseError::NotFound {
                entity: "provider_game",
                id: format!("{game_id}:{provider_id}"),
            });
        }

        let inst_str = installation_id.map(|u| u.to_string());
        sqlx::query(
            r#"
            UPDATE games
            SET preferred_provider_id = ?1,
                preferred_installation_id = ?2,
                updated_at = ?3
            WHERE id = ?4
            "#,
        )
        .bind(provider_id)
        .bind(&inst_str)
        .bind(&now)
        .bind(&id_str)
        .execute(&self.pool)
        .await?;

        self.get_game_detail(game_id).await
    }

    /// Merges `source_game_id` into `target_game_id`, preserving all `provider_games` and `installations`.
    pub async fn merge_games(
        &self,
        target_game_id: Uuid,
        source_game_id: Uuid,
    ) -> Result<GameDetail, DatabaseError> {
        if target_game_id == source_game_id {
            return self.get_game_detail(target_game_id).await;
        }
        let target_str = target_game_id.to_string();
        let source_str = source_game_id.to_string();
        let now = Utc::now().to_rfc3339();

        let mut tx = self.begin_write().await?;

        let source_row = sqlx::query("SELECT * FROM games WHERE id = ?1")
            .bind(&source_str)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(|| DatabaseError::NotFound {
                entity: "game",
                id: source_str.clone(),
            })?;

        let target_exists: Option<String> =
            sqlx::query_scalar("SELECT id FROM games WHERE id = ?1")
                .bind(&target_str)
                .fetch_optional(&mut *tx)
                .await?;
        if target_exists.is_none() {
            return Err(DatabaseError::NotFound {
                entity: "game",
                id: target_str,
            });
        }

        // Move provider_games, playtime_snapshots, and aliases to target
        sqlx::query(
            "UPDATE provider_games SET game_id = ?1, grouping_origin = 'manual', updated_at = ?2 WHERE game_id = ?3",
        )
        .bind(&target_str)
        .bind(&now)
        .bind(&source_str)
        .execute(&mut *tx)
        .await?;

        sqlx::query("UPDATE playtime_snapshots SET game_id = ?1 WHERE game_id = ?2")
            .bind(&target_str)
            .bind(&source_str)
            .execute(&mut *tx)
            .await?;

        sqlx::query("UPDATE play_sessions SET game_id = ?1 WHERE game_id = ?2")
            .bind(&target_str)
            .bind(&source_str)
            .execute(&mut *tx)
            .await?;

        sqlx::query(
            r#"
            INSERT OR IGNORE INTO achievements (
                id, game_id, provider_id, external_game_id, api_key, name, description,
                icon_unlocked_url, icon_locked_url, is_hidden, is_unlocked, unlocked_at,
                rarity_percent, source, updated_at
            )
            SELECT id, ?1, provider_id, external_game_id, api_key, name, description,
                   icon_unlocked_url, icon_locked_url, is_hidden, is_unlocked, unlocked_at,
                   rarity_percent, source, updated_at
            FROM achievements
            WHERE game_id = ?2
            "#,
        )
        .bind(&target_str)
        .bind(&source_str)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            INSERT OR IGNORE INTO game_external_aliases (game_id, alias_provider_id, alias_external_id, source)
            SELECT ?1, alias_provider_id, alias_external_id, source
            FROM game_external_aliases
            WHERE game_id = ?2
            "#,
        )
        .bind(&target_str)
        .bind(&source_str)
        .execute(&mut *tx)
        .await?;

        // Preserve manual franchise decisions across canonical deduplication.
        sqlx::query(
            "INSERT INTO franchise_membership_overrides(franchise_id, game_id, action)
             SELECT franchise_id, ?1, action FROM franchise_membership_overrides WHERE game_id = ?2
             ON CONFLICT(franchise_id, game_id) DO UPDATE SET action =
                 CASE WHEN franchise_membership_overrides.action = 'exclude' OR excluded.action = 'exclude' THEN 'exclude' ELSE 'include' END",
        )
        .bind(&target_str)
        .bind(&source_str)
        .execute(&mut *tx)
        .await?;

        // Fill any missing metadata/art on target from source
        let src_fav: i64 = source_row.try_get("is_favorite")?;
        let src_desc: Option<String> = source_row.try_get("description")?;
        let src_dev: Option<String> = source_row.try_get("developer")?;
        let src_pub: Option<String> = source_row.try_get("publisher")?;
        let src_rel: Option<String> = source_row.try_get("release_date")?;
        let src_cover: Option<String> = source_row.try_get("cover_cache_path")?;
        let src_banner: Option<String> = source_row.try_get("banner_cache_path")?;
        let src_logo: Option<String> = source_row.try_get("logo_cache_path")?;
        let src_icon: Option<String> = source_row.try_get("icon_cache_path")?;
        let src_last_played: Option<String> = source_row.try_get("last_played_at")?;

        sqlx::query(
            r#"
            UPDATE games
            SET is_favorite = MAX(is_favorite, ?1),
                description = COALESCE(description, ?2),
                developer = COALESCE(developer, ?3),
                publisher = COALESCE(publisher, ?4),
                release_date = COALESCE(release_date, ?5),
                cover_cache_path = COALESCE(cover_cache_path, ?6),
                banner_cache_path = COALESCE(banner_cache_path, ?7),
                logo_cache_path = COALESCE(logo_cache_path, ?8),
                icon_cache_path = COALESCE(icon_cache_path, ?9),
                last_played_at = COALESCE(
                    CASE WHEN ?10 IS NOT NULL AND (last_played_at IS NULL OR ?10 > last_played_at) THEN ?10 ELSE last_played_at END,
                    last_played_at
                ),
                updated_at = ?11
            WHERE id = ?12
            "#,
        )
        .bind(src_fav)
        .bind(&src_desc)
        .bind(&src_dev)
        .bind(&src_pub)
        .bind(&src_rel)
        .bind(&src_cover)
        .bind(&src_banner)
        .bind(&src_logo)
        .bind(&src_icon)
        .bind(&src_last_played)
        .bind(&now)
        .bind(&target_str)
        .execute(&mut *tx)
        .await?;

        sqlx::query("DELETE FROM games_fts WHERE game_id = ?1")
            .bind(&source_str)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM games WHERE id = ?1")
            .bind(&source_str)
            .execute(&mut *tx)
            .await?;

        // When a merged/grouped game includes Steam, prefer Steam as the default version.
        let has_steam: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM provider_games WHERE game_id = ?1 AND provider_id = 'steam'",
        )
        .bind(&target_str)
        .fetch_one(&mut *tx)
        .await?;
        if has_steam > 0 {
            sqlx::query(
                "UPDATE games SET preferred_provider_id = 'steam', updated_at = ?1 WHERE id = ?2",
            )
            .bind(&now)
            .bind(&target_str)
            .execute(&mut *tx)
            .await?;
        }

        Self::recalculate_game_playtime_tx(&mut tx, &target_str, &now).await?;
        Self::refresh_fts_tx(&mut tx, &target_str).await?;
        tx.commit().await?;

        self.get_game_detail(target_game_id).await
    }

    /// Automatically merges duplicate canonical entries that belong to the same store provider
    /// and share the exact same `normalize_dedup_title` (e.g. Ubisoft Connect returning both
    /// "Splinter Cell Blacklist" and "Tom Clancy's Splinter Cell Blacklist").
    /// Skips `classics`, `recomps`, and `software` to preserve intentional multi-system entries.
    pub async fn deduplicate_exact_provider_duplicates(&self) -> Result<usize, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT
                g.id,
                g.canonical_title,
                g.cover_cache_path,
                g.banner_cache_path,
                g.total_playtime_seconds,
                pg.provider_id,
                EXISTS(
                    SELECT 1 FROM installations i
                    WHERE i.provider_game_id = pg.id AND i.install_state = 'installed'
                ) AS is_installed
            FROM games g
            JOIN provider_games pg ON pg.game_id = g.id
            WHERE g.game_kind != 'software'
              AND pg.provider_id NOT IN ('classics', 'recomps', 'manual')
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        struct Candidate {
            game_id: Uuid,
            title_len: usize,
            is_installed: bool,
            playtime: i64,
            has_banner: bool,
            has_cover: bool,
        }

        let mut groups: std::collections::HashMap<(String, String), Vec<Candidate>> =
            std::collections::HashMap::new();

        for row in rows {
            let id_str: String = row.try_get("id")?;
            let Ok(game_id) = Uuid::parse_str(&id_str) else {
                continue;
            };
            let title: String = row.try_get("canonical_title")?;
            let norm = normalize_dedup_title(&title);
            if norm.len() < 3 {
                continue;
            }
            let provider_id: String = row.try_get("provider_id")?;
            let cover: Option<String> = row.try_get("cover_cache_path")?;
            let banner: Option<String> = row.try_get("banner_cache_path")?;
            let playtime: i64 = row.try_get("total_playtime_seconds")?;
            let is_installed: i64 = row.try_get("is_installed")?;

            let entry = groups.entry((provider_id, norm)).or_default();
            if entry.iter().any(|c| c.game_id == game_id) {
                continue;
            }
            entry.push(Candidate {
                game_id,
                title_len: title.len(),
                is_installed: is_installed > 0,
                playtime,
                has_banner: banner.is_some(),
                has_cover: cover.is_some(),
            });
        }

        let mut merged_count = 0usize;
        let mut already_merged: std::collections::HashSet<Uuid> = std::collections::HashSet::new();

        for (_, mut candidates) in groups {
            if candidates.len() < 2 {
                continue;
            }
            candidates.sort_by(|a, b| {
                b.is_installed
                    .cmp(&a.is_installed)
                    .then_with(|| b.playtime.cmp(&a.playtime))
                    .then_with(|| b.has_banner.cmp(&a.has_banner))
                    .then_with(|| b.has_cover.cmp(&a.has_cover))
                    .then_with(|| b.title_len.cmp(&a.title_len))
            });
            let target_id = candidates[0].game_id;
            if already_merged.contains(&target_id) {
                continue;
            }
            for dup in candidates.into_iter().skip(1) {
                if dup.game_id == target_id || already_merged.contains(&dup.game_id) {
                    continue;
                }
                if self.merge_games(target_id, dup.game_id).await.is_ok() {
                    already_merged.insert(dup.game_id);
                    merged_count += 1;
                }
            }
        }

        Ok(merged_count)
    }

    /// Preserve store identity and personal data for later reactivation.
    pub async fn remove_provider_dlc_entries(
        &self,
        provider_id: &str,
        dlc_external_ids: &[String],
    ) -> Result<usize, DatabaseError> {
        if dlc_external_ids.is_empty() {
            return Ok(0);
        }
        let _guard = self.write_lock.lock().await;
        let result = sqlx::query(
            "UPDATE provider_games SET is_archived = 1 WHERE provider_id = ?1
             AND is_archived = 0 AND external_id IN (SELECT value FROM json_each(?2))",
        )
        .bind(provider_id)
        .bind(serde_json::to_string(dlc_external_ids)?)
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() as usize)
    }

    /// Reversibly splits a `provider_game` into its own standalone canonical `games` entry.
    pub async fn ungroup_provider_game(
        &self,
        provider_game_id: Uuid,
    ) -> Result<GameDetail, DatabaseError> {
        let pg_id_str = provider_game_id.to_string();
        let now = Utc::now().to_rfc3339();

        let mut tx = self.begin_write().await?;

        let pg_row = sqlx::query(
            "SELECT id, game_id, provider_id, raw_title FROM provider_games WHERE id = ?1",
        )
        .bind(&pg_id_str)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| DatabaseError::NotFound {
            entity: "provider_game",
            id: pg_id_str.clone(),
        })?;

        let old_game_id: String = pg_row.try_get("game_id")?;
        let provider_id: String = pg_row.try_get("provider_id")?;
        let raw_title: String = pg_row.try_get("raw_title")?;

        let sibling_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM provider_games WHERE game_id = ?1")
                .bind(&old_game_id)
                .fetch_one(&mut *tx)
                .await?;

        if sibling_count <= 1 {
            return Err(DatabaseError::NotFound {
                entity: "multiplatform_group",
                id: old_game_id,
            });
        }

        let new_game_id = Uuid::new_v4();
        let new_game_id_str = new_game_id.to_string();
        let sort_title = normalize_sort_title(&raw_title);

        sqlx::query(
            r#"
            INSERT INTO games (
                id, canonical_title, sort_title, game_kind, backlog_status,
                preferred_provider_id, data_source, confidence, created_at, updated_at
            )
            VALUES (?1, ?2, ?3, 'launcher_dependent', 'never_played', ?4, ?4, 1.0, ?5, ?5)
            "#,
        )
        .bind(&new_game_id_str)
        .bind(&raw_title)
        .bind(&sort_title)
        .bind(&provider_id)
        .bind(&now)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            "UPDATE provider_games SET game_id = ?1, grouping_origin = 'manual_ungrouped', updated_at = ?2 WHERE id = ?3",
        )
        .bind(&new_game_id_str)
        .bind(&now)
        .bind(&pg_id_str)
        .execute(&mut *tx)
        .await?;

        sqlx::query("UPDATE playtime_snapshots SET game_id = ?1 WHERE provider_game_id = ?2")
            .bind(&new_game_id_str)
            .bind(&pg_id_str)
            .execute(&mut *tx)
            .await?;

        // Update preferred_provider_id on old game if it pointed to the ungrouped provider
        let next_provider: Option<String> = sqlx::query_scalar(
            "SELECT provider_id FROM provider_games WHERE game_id = ?1 ORDER BY provider_id ASC LIMIT 1",
        )
        .bind(&old_game_id)
        .fetch_optional(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            UPDATE games
            SET preferred_provider_id = CASE WHEN preferred_provider_id = ?1 THEN ?2 ELSE preferred_provider_id END,
                preferred_installation_id = NULL,
                updated_at = ?3
            WHERE id = ?4
            "#,
        )
        .bind(&provider_id)
        .bind(&next_provider)
        .bind(&now)
        .bind(&old_game_id)
        .execute(&mut *tx)
        .await?;

        Self::recalculate_game_playtime_tx(&mut tx, &old_game_id, &now).await?;
        Self::recalculate_game_playtime_tx(&mut tx, &new_game_id_str, &now).await?;
        Self::refresh_fts_tx(&mut tx, &old_game_id).await?;
        Self::refresh_fts_tx(&mut tx, &new_game_id_str).await?;

        tx.commit().await?;
        self.get_game_detail(new_game_id).await
    }

    pub async fn list_import_conflicts(&self) -> Result<Vec<ImportConflictView>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT
                c.id,
                c.candidate_game_id,
                g.canonical_title AS candidate_title,
                c.incoming_provider_game_id,
                c.provider_id,
                c.external_id,
                c.raw_title,
                c.confidence_score,
                c.reason,
                c.status,
                c.created_at
            FROM import_conflicts c
            JOIN games g ON g.id = c.candidate_game_id
            WHERE c.status = 'pending'
            ORDER BY c.confidence_score DESC, c.created_at DESC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let created_raw: String = r.try_get("created_at")?;
            let created_at = DateTime::parse_from_rfc3339(&created_raw)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());

            list.push(ImportConflictView {
                id: Uuid::parse_str(&r.try_get::<String, _>("id")?)?,
                candidate_game_id: Uuid::parse_str(&r.try_get::<String, _>("candidate_game_id")?)?,
                candidate_title: r.try_get("candidate_title")?,
                incoming_provider_game_id: Uuid::parse_str(
                    &r.try_get::<String, _>("incoming_provider_game_id")?,
                )?,
                provider_id: r.try_get("provider_id")?,
                external_id: r.try_get("external_id")?,
                raw_title: r.try_get("raw_title")?,
                confidence_score: r.try_get("confidence_score")?,
                reason: r.try_get("reason")?,
                status: r.try_get("status")?,
                created_at,
            });
        }

        Ok(list)
    }

    pub async fn resolve_import_conflict(
        &self,
        conflict_id: Uuid,
        action: ConflictResolutionAction,
    ) -> Result<(), DatabaseError> {
        let id_str = conflict_id.to_string();
        let now = Utc::now().to_rfc3339();

        let row = sqlx::query(
            r#"
            SELECT c.candidate_game_id, pg.game_id AS incoming_game_id
            FROM import_conflicts c
            JOIN provider_games pg ON pg.id = c.incoming_provider_game_id
            WHERE c.id = ?1
            "#,
        )
        .bind(&id_str)
        .fetch_optional(&self.pool)
        .await?
        .ok_or_else(|| DatabaseError::NotFound {
            entity: "import_conflict",
            id: id_str.clone(),
        })?;

        let candidate_game_id = Uuid::parse_str(&row.try_get::<String, _>("candidate_game_id")?)?;
        let incoming_game_id = Uuid::parse_str(&row.try_get::<String, _>("incoming_game_id")?)?;

        let new_status = match action {
            ConflictResolutionAction::Merge => {
                self.merge_games(candidate_game_id, incoming_game_id)
                    .await?;
                "merged"
            }
            ConflictResolutionAction::KeepSeparate => "kept_separate",
            ConflictResolutionAction::Dismiss => "dismissed",
        };

        sqlx::query("UPDATE import_conflicts SET status = ?1, resolved_at = ?2 WHERE id = ?3")
            .bind(new_status)
            .bind(&now)
            .bind(&id_str)
            .execute(&self.pool)
            .await?;

        Ok(())
    }

    /// Updates a manual-only game's title, executable path, working directory, arguments, and origin.
    pub async fn update_manual_game(
        &self,
        game_id: Uuid,
        updated: &DiscoveredInstallation,
    ) -> Result<GameDetail, DatabaseError> {
        let detail = self.get_game_detail(game_id).await?;
        if !detail.is_manual_only {
            return Err(DatabaseError::NotFound {
                entity: "manual_game",
                id: game_id.to_string(),
            });
        }

        let id_str = game_id.to_string();
        let now = Utc::now().to_rfc3339();
        let sort_title = normalize_sort_title(&updated.title);
        let normalized_path = normalize_windows_path(&updated.install_path);
        let args_json = serde_json::to_string(&updated.launch_target.allowed_args)?;

        let mut tx = self.begin_write().await?;

        sqlx::query(
            "UPDATE games SET canonical_title = ?1, sort_title = ?2, updated_at = ?3, game_kind = ?5 WHERE id = ?4",
        )
        .bind(&updated.title)
        .bind(&sort_title)
        .bind(&now)
        .bind(&id_str)
        .bind(updated.game_kind.as_str())
        .execute(&mut *tx)
        .await?;

        if let Some(pg) = detail.provider_games.first() {
            sqlx::query(
                r#"
                UPDATE provider_games
                SET raw_title = ?1,
                    commercial_origin = ?2,
                    source_metadata_json = ?3,
                    updated_at = ?4
                WHERE id = ?5
                "#,
            )
            .bind(&updated.title)
            .bind(&updated.commercial_origin)
            .bind(&updated.source_metadata_json)
            .bind(&now)
            .bind(pg.id.to_string())
            .execute(&mut *tx)
            .await?;
        }

        if let Some(inst) = detail.installations.first() {
            let inst_str = inst.id.to_string();
            sqlx::query(
                r#"
                UPDATE installations
                SET install_path = ?1,
                    normalized_path = ?2,
                    volume_root = ?3,
                    install_state = ?4,
                    last_verified_at = ?5,
                    updated_at = ?5
                WHERE id = ?6
                "#,
            )
            .bind(&updated.install_path)
            .bind(&normalized_path)
            .bind(&updated.volume_root)
            .bind(updated.install_state.as_str())
            .bind(&now)
            .bind(&inst_str)
            .execute(&mut *tx)
            .await?;

            sqlx::query("DELETE FROM launch_targets WHERE installation_id = ?1")
                .bind(&inst_str)
                .execute(&mut *tx)
                .await?;

            let target_id = Uuid::new_v4().to_string();
            sqlx::query(
                r#"
                INSERT INTO launch_targets (
                    id, installation_id, target_kind, target_value, working_dir,
                    allowed_args_json, monitor_process_name, is_default, created_at, updated_at
                )
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?8)
                "#,
            )
            .bind(&target_id)
            .bind(&inst_str)
            .bind(updated.launch_target.target_kind.as_str())
            .bind(&updated.launch_target.target_value)
            .bind(&updated.launch_target.working_dir)
            .bind(&args_json)
            .bind(&updated.launch_target.monitor_process_name)
            .bind(&now)
            .execute(&mut *tx)
            .await?;
        }

        Self::refresh_fts_tx(&mut tx, &id_str).await?;
        tx.commit().await?;

        self.get_game_detail(game_id).await
    }

    /// Deletes a manual-only game from NEXUS (never touches game files on disk).
    pub async fn delete_manual_game(&self, game_id: Uuid) -> Result<(), DatabaseError> {
        let detail = self.get_game_detail(game_id).await?;
        if !detail.is_manual_only {
            return Err(DatabaseError::NotFound {
                entity: "manual_game",
                id: game_id.to_string(),
            });
        }

        let id_str = game_id.to_string();
        let mut tx = self.begin_write().await?;
        sqlx::query("DELETE FROM games_fts WHERE game_id = ?1")
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM games WHERE id = ?1")
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }

    /// Hydra retains inactive links and installations for recovery.
    /// Reconciles on-disk `installations` for `provider_id` after a full discovery scan.
    ///
    /// For every persisted installation under `provider_id` whose `(external_id, normalized_path)`
    /// was NOT reported as active/installed in the latest scan:
    /// - If its `volume_root` (e.g. `E:\`) is currently disconnected/absent on disk, marks
    ///   `install_state = 'missing_volume'` instead of deleting it.
    /// - Otherwise (the volume is mounted, meaning the game was uninstalled or moved), clears
    ///   any `games.preferred_installation_id` reference and removes the stale `installations` row
    ///   (cascading `launch_targets` and `launcher_dependencies`), while preserving the canonical
    ///   `games` and `provider_games` record (playtime, favorites, notes, custom covers, owned status)
    ///   so the title cleanly transitions to `Não instalado`.
    pub async fn reconcile_provider_installations(
        &self,
        provider_id: &str,
        active_installations: &[(String, String)],
    ) -> Result<(usize, usize), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let mut tx = self.begin_write().await?;

        let rows = sqlx::query(
            r#"
            SELECT i.id, pg.external_id, i.normalized_path, i.volume_root, i.install_state
            FROM installations i
            JOIN provider_games pg ON pg.id = i.provider_game_id
            WHERE pg.provider_id = ?1
            "#,
        )
        .bind(provider_id)
        .fetch_all(&mut *tx)
        .await?;

        let active_set: std::collections::HashSet<(&str, &str)> = active_installations
            .iter()
            .map(|(ext, path)| (ext.as_str(), path.as_str()))
            .collect();

        // Empty scans cannot distinguish an unreadable local file from an empty library.
        let local_catalog = provider_id == "hydra";
        if local_catalog {
            if active_installations.is_empty() {
                tx.rollback().await?;
                return Ok((0, 0));
            }
            let ids: Vec<_> = active_installations.iter().map(|(id, _)| id).collect();
            sqlx::query(
                "UPDATE provider_games SET is_archived = 1 WHERE provider_id = ?1
                 AND is_archived = 0 AND external_id NOT IN (SELECT value FROM json_each(?2))",
            )
            .bind(provider_id)
            .bind(serde_json::to_string(&ids)?)
            .execute(&mut *tx)
            .await?;
        }

        let mut removed = 0usize;
        let mut marked_missing_volume = 0usize;

        for row in rows {
            let inst_id: String = row.try_get("id")?;
            let ext_id: String = row.try_get("external_id")?;
            let norm_path: String = row.try_get("normalized_path")?;
            let volume_root: Option<String> = row.try_get("volume_root")?;
            let current_state: String = row.try_get("install_state")?;

            if active_set.contains(&(ext_id.as_str(), norm_path.as_str())) {
                continue;
            }

            let volume_is_offline = volume_root
                .as_deref()
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .is_some_and(|v| !Path::new(v).exists());

            if local_catalog && !volume_is_offline {
                if current_state != "uninstalled" {
                    sqlx::query("UPDATE installations SET install_state = 'uninstalled', updated_at = ?1 WHERE id = ?2")
                        .bind(&now).bind(&inst_id).execute(&mut *tx).await?;
                    removed += 1;
                }
            } else if volume_is_offline {
                if current_state != InstallState::MissingVolume.as_str() {
                    sqlx::query(
                        "UPDATE installations SET install_state = 'missing_volume', updated_at = ?1 WHERE id = ?2",
                    )
                    .bind(&now)
                    .bind(&inst_id)
                    .execute(&mut *tx)
                    .await?;
                    marked_missing_volume += 1;
                }
            } else {
                sqlx::query(
                    "UPDATE games SET preferred_installation_id = NULL, updated_at = ?1 WHERE preferred_installation_id = ?2",
                )
                .bind(&now)
                .bind(&inst_id)
                .execute(&mut *tx)
                .await?;
                sqlx::query("DELETE FROM installations WHERE id = ?1")
                    .bind(&inst_id)
                    .execute(&mut *tx)
                    .await?;
                removed += 1;
            }
        }

        tx.commit().await?;
        Ok((removed, marked_missing_volume))
    }

    /// Keep numeric placeholders recoverable until GOG supplies real metadata.
    pub async fn cleanup_gog_placeholder_entries(&self) -> Result<usize, DatabaseError> {
        let _guard = self.write_lock.lock().await;
        let result = sqlx::query(
            "UPDATE provider_games SET is_archived = 1
             WHERE provider_id = 'gog' AND is_archived = 0
               AND raw_title GLOB 'GOG Game [0-9]*'
               AND substr(raw_title, 10) NOT GLOB '*[^0-9]*'",
        )
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() as usize)
    }

    /// Lists all active installed entries (`installation_id`, `game_id`, `provider_id`, `install_path`)
    /// so the discovery engine can inspect and persist cross-launcher dependencies (Phase 2D).
    pub async fn list_installed_for_dependency_scan(
        &self,
    ) -> Result<Vec<(Uuid, Uuid, String, String)>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT i.id AS inst_id, pg.game_id, pg.provider_id, i.install_path
            FROM installations i
            JOIN active_provider_games pg ON pg.id = i.provider_game_id
            WHERE i.install_state = 'installed'
              AND i.install_path != ''
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            let inst_id = Uuid::parse_str(&row.try_get::<String, _>("inst_id")?)?;
            let game_id = Uuid::parse_str(&row.try_get::<String, _>("game_id")?)?;
            let provider_id: String = row.try_get("provider_id")?;
            let install_path: String = row.try_get("install_path")?;
            list.push((inst_id, game_id, provider_id, install_path));
        }
        Ok(list)
    }

    /// Replaces the detected secondary `launcher_dependencies` for a single installation idempotently.
    pub async fn replace_installation_dependencies(
        &self,
        installation_id: Uuid,
        game_id: Uuid,
        deps: &[(String, bool, Option<String>)],
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let inst_str = installation_id.to_string();
        let game_str = game_id.to_string();
        let mut tx = self.begin_write().await?;

        sqlx::query("DELETE FROM launcher_dependencies WHERE installation_id = ?1")
            .bind(&inst_str)
            .execute(&mut *tx)
            .await?;

        for (req_provider_id, is_mandatory, notes) in deps {
            // Only insert if the required provider exists in `providers` (FK safety)
            let exists: Option<String> =
                sqlx::query_scalar("SELECT id FROM providers WHERE id = ?1")
                    .bind(req_provider_id)
                    .fetch_optional(&mut *tx)
                    .await?;
            if exists.is_none() {
                continue;
            }
            sqlx::query(
                r#"
                INSERT INTO launcher_dependencies (installation_id, required_provider_id, is_mandatory, notes)
                VALUES (?1, ?2, ?3, ?4)
                ON CONFLICT(installation_id, required_provider_id) DO UPDATE SET
                    is_mandatory = excluded.is_mandatory,
                    notes = excluded.notes
                "#,
            )
            .bind(&inst_str)
            .bind(req_provider_id)
            .bind(i64::from(*is_mandatory))
            .bind(notes)
            .execute(&mut *tx)
            .await?;
        }

        if !deps.is_empty() {
            sqlx::query(
                "UPDATE games SET game_kind = 'launcher_dependent' WHERE id = ?1 AND game_kind = 'native'",
            )
            .bind(&game_str)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(())
    }

    /// Returns the raw `source_metadata_json` stored for a canonical game under a provider.
    pub async fn get_provider_metadata_json(
        &self,
        game_id: Uuid,
        provider_id: &str,
    ) -> Result<Option<String>, DatabaseError> {
        let raw: Option<String> = sqlx::query_scalar(
            "SELECT source_metadata_json FROM provider_games WHERE game_id = ?1 AND provider_id = ?2 LIMIT 1",
        )
        .bind(game_id.to_string())
        .bind(provider_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(raw)
    }

    /// Queries the library using FTS5 search, combined filters, and deterministic sorting.
    pub async fn list_games(
        &self,
        filter: &LibraryFilter,
    ) -> Result<Vec<GameCardSummary>, DatabaseError> {
        let mut qb: QueryBuilder<'_, Sqlite> = QueryBuilder::new(
            r#"
            SELECT
                g.id,
                g.canonical_title,
                g.sort_title,
                g.game_kind,
                g.backlog_status,
                g.is_favorite,
                g.is_pinned,
                g.is_hidden,
                g.preferred_provider_id,
                g.cover_cache_path,
                g.banner_cache_path,
                g.logo_cache_path,
                g.icon_cache_path,
                g.total_playtime_seconds,
                g.last_played_at,
                GROUP_CONCAT(DISTINCT pg.provider_id) AS provider_ids_csv,
                MAX(CASE WHEN i.install_state = 'installed' THEN 1 ELSE 0 END) AS is_installed,
                COALESCE(
                    MAX(CASE WHEN i.install_state = 'installed' THEN i.size_bytes ELSE NULL END),
                    MAX(i.size_bytes)
                ) AS size_bytes,
                COALESCE(
                    MAX(CASE WHEN i.install_state = 'installed' THEN UPPER(i.volume_root) ELSE NULL END),
                    MAX(UPPER(i.volume_root))
                ) AS volume_root,
                MAX(CASE i.install_state
                    WHEN 'installed' THEN 3
                    WHEN 'incomplete' THEN 2
                    WHEN 'missing_volume' THEN 1
                    ELSE 0
                END) AS install_rank,
                CASE
                    WHEN COUNT(pg.id) > 0
                        AND SUM(CASE WHEN pg.entitlement_type != 'former_subscription' THEN 1 ELSE 0 END) = 0
                    THEN 1
                    ELSE 0
                END AS is_former_subscription,
                MAX(pg.commercial_origin) AS commercial_origin,
                MAX(pg.source_metadata_json) AS source_metadata_json,
                (SELECT COUNT(*) FROM game_discs gd WHERE gd.game_id = g.id) AS disc_count,
                (SELECT SUM(CASE WHEN a.is_unlocked = 1 THEN 1 ELSE 0 END) FROM achievements a WHERE a.game_id = g.id) AS achievement_unlocked,
                (SELECT COUNT(*) FROM achievements a WHERE a.game_id = g.id) AS achievement_total
            FROM games g
            JOIN active_provider_games pg ON pg.game_id = g.id
            LEFT JOIN installations i ON i.provider_game_id = pg.id
            WHERE g.is_removed_from_launcher = 0
            "#,
        );

        let extras = crate::extras::Extras::load(&self.pool, None).await?;
        if !extras.links.is_empty() {
            let ids: Vec<_> = extras.links.values().flatten().map(|e| &e.id).collect();
            qb.push(" AND pg.id NOT IN (SELECT value FROM json_each(")
                .push_bind(serde_json::to_string(&ids)?)
                .push("))");
        }
        qb.push(if filter.software_only {
            " AND g.game_kind = 'software'"
        } else if !filter.include_software {
            " AND g.game_kind != 'software'"
        } else {
            ""
        });
        if !filter.include_hidden {
            qb.push(" AND g.is_hidden = 0");
            if self.is_hide_mac_only_steam_apps_enabled().await? {
                qb.push(SQL_NOT_LEGACY_MAC_STEAM_GAME);
            }
        }
        if filter.favorites_only {
            qb.push(" AND g.is_favorite = 1");
        }
        if filter.pinned_only {
            qb.push(" AND g.is_pinned = 1");
        }
        if let Some(status) = filter.backlog_status {
            qb.push(" AND g.backlog_status = ")
                .push_bind(status.as_str());
        }
        if filter.former_subscription_only {
            if let Some(ref provider_id) = filter.provider_id
                && !provider_id.trim().is_empty()
            {
                qb.push(
                    " AND EXISTS (SELECT 1 FROM active_provider_games pgfs WHERE pgfs.game_id = g.id AND pgfs.provider_id = ",
                )
                .push_bind(provider_id.trim())
                .push(" AND pgfs.entitlement_type = 'former_subscription')");
            } else {
                qb.push(
                    " AND EXISTS (SELECT 1 FROM active_provider_games pgfs WHERE pgfs.game_id = g.id AND pgfs.entitlement_type = 'former_subscription')",
                );
            }
        } else {
            let multi_providers: Vec<&str> = filter
                .provider_ids
                .iter()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .collect();
            if !multi_providers.is_empty() {
                qb.push(" AND EXISTS (SELECT 1 FROM active_provider_games pgf WHERE pgf.game_id = g.id AND pgf.provider_id IN (");
                let mut separated = qb.separated(", ");
                for pid in multi_providers {
                    separated.push_bind(pid);
                }
                qb.push(")");
                if !filter.include_former_subscriptions {
                    qb.push(" AND pgf.entitlement_type != 'former_subscription'");
                }
                qb.push(")");
            } else if let Some(ref provider_id) = filter.provider_id
                && !provider_id.trim().is_empty()
            {
                qb.push(
                    " AND EXISTS (SELECT 1 FROM active_provider_games pgf WHERE pgf.game_id = g.id AND pgf.provider_id = ",
                )
                .push_bind(provider_id.trim());
                if !filter.include_former_subscriptions {
                    qb.push(" AND pgf.entitlement_type != 'former_subscription'");
                }
                qb.push(")");
            } else if !filter.include_former_subscriptions {
                qb.push(
                    " AND EXISTS (SELECT 1 FROM active_provider_games pgown WHERE pgown.game_id = g.id AND pgown.entitlement_type != 'former_subscription')",
                );
            }
        }
        if !filter.exclude_providers.is_empty() {
            let valid_exclusions: Vec<&str> = filter
                .exclude_providers
                .iter()
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .collect();
            if !valid_exclusions.is_empty() {
                qb.push(
                    " AND EXISTS (SELECT 1 FROM active_provider_games pge WHERE pge.game_id = g.id AND pge.provider_id NOT IN (",
                );
                let mut separated = qb.separated(", ");
                for ex in valid_exclusions {
                    separated.push_bind(ex);
                }
                qb.push(")");
                if filter.former_subscription_only {
                    qb.push(" AND pge.entitlement_type = 'former_subscription'");
                } else if !filter.include_former_subscriptions {
                    qb.push(" AND pge.entitlement_type != 'former_subscription'");
                }
                qb.push(")");
            }
        }
        if filter.installed_only {
            qb.push(
                " AND EXISTS (SELECT 1 FROM active_provider_games pgi JOIN installations ii ON ii.provider_game_id = pgi.id WHERE pgi.game_id = g.id AND ii.install_state = 'installed')",
            );
        } else if filter.not_installed_only {
            qb.push(
                " AND NOT EXISTS (SELECT 1 FROM active_provider_games pgi JOIN installations ii ON ii.provider_game_id = pgi.id WHERE pgi.game_id = g.id AND ii.install_state = 'installed')",
            );
        }
        if let Some(ref volume_root) = filter.volume_root
            && !volume_root.trim().is_empty()
        {
            qb.push(
                " AND EXISTS (SELECT 1 FROM active_provider_games pgv JOIN installations iv ON iv.provider_game_id = pgv.id WHERE pgv.game_id = g.id AND UPPER(iv.volume_root) = UPPER(",
            )
            .push_bind(volume_root.trim())
            .push("))");
        }

        if let Some(tag_id) = filter.tag_id {
            qb.push(
                " AND EXISTS (SELECT 1 FROM game_tags gt WHERE gt.game_id = g.id AND gt.tag_id = ",
            )
            .push_bind(tag_id.to_string())
            .push(")");
        }

        if let Some(ref feat) = filter.feature {
            let trimmed = feat.trim().to_ascii_lowercase();
            if !trimmed.is_empty() {
                if trimmed == "controller_support" || trimmed == "controller support" {
                    qb.push(
                        " AND (g.game_kind = 'emulated' OR EXISTS (SELECT 1 FROM active_provider_games pgft WHERE pgft.game_id = g.id AND (LOWER(COALESCE(pgft.source_metadata_json, '')) LIKE '%\"controller_support\":true%' OR LOWER(COALESCE(pgft.source_metadata_json, '')) LIKE '%controller support%' OR LOWER(COALESCE(pgft.source_metadata_json, '')) LIKE '%\"controller_support\":\"full\"%' OR LOWER(COALESCE(pgft.source_metadata_json, '')) LIKE '%\"controller_support\":\"partial\"%')))",
                    );
                } else {
                    let pat = format!("%\"{trimmed}\"%");
                    qb.push(
                        " AND EXISTS (SELECT 1 FROM active_provider_games pgft WHERE pgft.game_id = g.id AND LOWER(COALESCE(pgft.source_metadata_json, '')) LIKE ",
                    )
                    .push_bind(pat)
                    .push(")");
                }
            }
        }

        // Resolve manual vs dynamic collection filter
        let mut dynamic_rules_post_filter: Option<DynamicCollectionRules> = None;
        if let Some(collection_id) = filter.collection_id {
            let col_row =
                sqlx::query("SELECT is_dynamic, rules_json FROM collections WHERE id = ?1 LIMIT 1")
                    .bind(collection_id.to_string())
                    .fetch_optional(&self.pool)
                    .await?;

            if let Some(cr) = col_row {
                let is_dynamic = cr.try_get::<i64, _>("is_dynamic")? != 0;
                if is_dynamic {
                    let rules: DynamicCollectionRules = cr
                        .try_get::<Option<String>, _>("rules_json")?
                        .as_deref()
                        .and_then(|raw| serde_json::from_str(raw).ok())
                        .unwrap_or_default();
                    if let Some(ref genre) = rules.genre
                        && !genre.trim().is_empty()
                    {
                        let pat = format!("%{}%", genre.trim().to_lowercase());
                        qb.push(" AND LOWER(g.genres_json) LIKE ").push_bind(pat);
                    }
                    if let Some(rule_tag) = rules.tag_id {
                        qb.push(
                            " AND EXISTS (SELECT 1 FROM game_tags gtr WHERE gtr.game_id = g.id AND gtr.tag_id = ",
                        )
                        .push_bind(rule_tag.to_string())
                        .push(")");
                    }
                    dynamic_rules_post_filter = Some(rules);
                } else {
                    qb.push(
                        " AND EXISTS (SELECT 1 FROM collection_games cg WHERE cg.game_id = g.id AND cg.collection_id = ",
                    )
                    .push_bind(collection_id.to_string())
                    .push(")");
                }
            } else {
                // Unknown collection returns empty list
                return Ok(Vec::new());
            }
        }

        if let Some(ref search) = filter.search {
            let trimmed = search.trim();
            if !trimmed.is_empty() {
                let fts_query = build_fts_prefix_query(trimmed);
                let like_pattern = format!("%{}%", trimmed.to_lowercase());
                if !fts_query.is_empty() {
                    qb.push(" AND (g.id IN (SELECT game_id FROM games_fts WHERE games_fts MATCH ")
                        .push_bind(fts_query)
                        .push(") OR LOWER(g.canonical_title) LIKE ")
                        .push_bind(like_pattern)
                        .push(")");
                } else {
                    qb.push(" AND LOWER(g.canonical_title) LIKE ")
                        .push_bind(like_pattern);
                }
            }
        }

        qb.push(" GROUP BY g.id ");

        match filter.sort {
            LibrarySort::TitleAsc => {
                qb.push(" ORDER BY g.is_pinned DESC, g.sort_title ASC, g.canonical_title ASC")
            }
            LibrarySort::TitleDesc => {
                qb.push(" ORDER BY g.is_pinned DESC, g.sort_title DESC, g.canonical_title DESC")
            }
            LibrarySort::SizeDesc => qb
                .push(" ORDER BY g.is_pinned DESC, COALESCE(size_bytes, 0) DESC, g.sort_title ASC"),
            LibrarySort::RecentPlayed => qb.push(
                " ORDER BY g.is_pinned DESC, COALESCE(g.last_played_at, '') DESC, g.sort_title ASC",
            ),
            LibrarySort::PlaytimeDesc => qb.push(
                " ORDER BY g.is_pinned DESC, g.total_playtime_seconds DESC, g.sort_title ASC",
            ),
            LibrarySort::AchievementDesc => qb.push(
                " ORDER BY g.is_pinned DESC, CASE WHEN achievement_total > 0 THEN (CAST(COALESCE(achievement_unlocked, 0) AS REAL) / achievement_total) ELSE -1.0 END DESC, COALESCE(achievement_unlocked, 0) DESC, g.sort_title ASC",
            ),
            LibrarySort::AddedDesc => {
                qb.push(" ORDER BY g.is_pinned DESC, g.created_at DESC, g.sort_title ASC")
            }
        };

        let rows = qb.build().fetch_all(&self.pool).await?;
        let mut results = Vec::with_capacity(rows.len());

        for row in rows {
            let mut card = Self::map_card_row(&row)?;
            if let Some(title) = extras.titles.get(&card.id.to_string()) {
                card.canonical_title.clone_from(title);
                card.sort_title = normalize_sort_title(title);
            }
            if let Some(ref rules) = dynamic_rules_post_filter
                && !card_matches_dynamic_rules(&card, rules)
            {
                continue;
            }
            results.push(card);
        }

        Ok(results)
    }

    fn map_card_row(row: &sqlx::sqlite::SqliteRow) -> Result<GameCardSummary, DatabaseError> {
        let id_str: String = row.try_get("id")?;
        let provider_csv: Option<String> = row.try_get("provider_ids_csv")?;
        let mut provider_ids: Vec<String> = provider_csv
            .map(|s| {
                s.split(',')
                    .filter(|p| !p.is_empty())
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default();
        provider_ids.sort_by(|a, b| {
            let ra = if a == "steam" { 0 } else { 1 };
            let rb = if b == "steam" { 0 } else { 1 };
            ra.cmp(&rb).then_with(|| a.cmp(b))
        });
        let preferred_provider_id: Option<String> = row.try_get("preferred_provider_id")?;
        let primary_provider_id = preferred_provider_id.or_else(|| provider_ids.first().cloned());
        let install_rank: i64 = row.try_get("install_rank")?;
        let install_state = match install_rank {
            3 => InstallState::Installed,
            2 => InstallState::Incomplete,
            1 => InstallState::MissingVolume,
            _ => InstallState::Uninstalled,
        };
        let last_played_raw: Option<String> = row.try_get("last_played_at")?;
        let last_played_at = last_played_raw
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));

        let commercial_origin: Option<String> = row
            .try_get::<Option<String>, _>("commercial_origin")
            .ok()
            .flatten()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let source_meta_raw: Option<String> = row
            .try_get::<Option<String>, _>("source_metadata_json")
            .ok()
            .flatten();
        let (system_name, emulator_id, emulator_name) = extract_card_platform_metadata(
            source_meta_raw.as_deref(),
            commercial_origin.as_deref(),
        );

        Ok(GameCardSummary {
            id: Uuid::parse_str(&id_str)?,
            canonical_title: row.try_get("canonical_title")?,
            sort_title: row.try_get("sort_title")?,
            game_kind: GameKind::from_db(&row.try_get::<String, _>("game_kind")?),
            backlog_status: BacklogStatus::from_db(&row.try_get::<String, _>("backlog_status")?),
            is_favorite: row.try_get::<i64, _>("is_favorite")? != 0,
            is_pinned: row.try_get::<i64, _>("is_pinned").unwrap_or(0) != 0,
            is_hidden: row.try_get::<i64, _>("is_hidden")? != 0,
            primary_provider_id,
            provider_ids,
            is_installed: row.try_get::<i64, _>("is_installed")? != 0,
            install_state,
            size_bytes: row.try_get("size_bytes")?,
            volume_root: row.try_get("volume_root")?,
            cover_cache_path: row.try_get("cover_cache_path")?,
            banner_cache_path: row.try_get("banner_cache_path")?,
            logo_cache_path: row.try_get("logo_cache_path")?,
            icon_cache_path: row.try_get("icon_cache_path")?,
            total_playtime_seconds: row.try_get("total_playtime_seconds")?,
            last_played_at,
            is_former_subscription: row.try_get::<i64, _>("is_former_subscription")? != 0,
            system_name,
            emulator_id,
            emulator_name,
            disc_count: row.try_get::<i64, _>("disc_count").unwrap_or(0),
            achievement_unlocked: {
                let total = row.try_get::<i64, _>("achievement_total").unwrap_or(0);
                if total > 0 {
                    Some(
                        row.try_get::<Option<i64>, _>("achievement_unlocked")
                            .ok()
                            .flatten()
                            .unwrap_or(0),
                    )
                } else {
                    None
                }
            },
            achievement_total: {
                let total = row.try_get::<i64, _>("achievement_total").unwrap_or(0);
                (total > 0).then_some(total)
            },
            release_year: None,
        })
    }

    pub(crate) async fn franchise_candidates(
        &self,
        all_visible: &[GameCardSummary],
    ) -> Result<Vec<crate::franchises::FranchiseCandidate>, DatabaseError> {
        let release_rows = sqlx::query(
            "SELECT id, release_date FROM games WHERE is_hidden = 0 AND game_kind != 'software' AND COALESCE(is_removed_from_launcher, 0) = 0 AND release_date IS NOT NULL",
        )
        .fetch_all(&self.pool)
        .await?;
        let mut release_dates: HashMap<Uuid, String> = HashMap::with_capacity(release_rows.len());
        for rr in release_rows {
            if let Ok(gid) = Uuid::parse_str(&rr.try_get::<String, _>("id")?)
                && let Some(rd) = rr.try_get::<Option<String>, _>("release_date")?
            {
                release_dates.insert(gid, rd);
            }
        }
        let steam_id_rows = sqlx::query(
            "SELECT game_id, external_id FROM active_provider_games WHERE provider_id = 'steam'",
        )
        .fetch_all(&self.pool)
        .await?;
        let mut steam_app_ids_map: HashMap<Uuid, Vec<String>> = HashMap::new();
        for sr in steam_id_rows {
            if let Ok(gid) = Uuid::parse_str(&sr.try_get::<String, _>("game_id")?)
                && let Ok(ext_id) = sr.try_get::<String, _>("external_id")
            {
                steam_app_ids_map.entry(gid).or_default().push(ext_id);
            }
        }
        let franchise_candidates: Vec<crate::franchises::FranchiseCandidate> = all_visible
            .iter()
            .cloned()
            .map(|card| {
                let release_date = release_dates.get(&card.id).cloned();
                let steam_app_ids = steam_app_ids_map.remove(&card.id).unwrap_or_default();
                crate::franchises::FranchiseCandidate {
                    card,
                    release_date,
                    steam_app_ids,
                }
            })
            .collect();
        Ok(franchise_candidates)
    }

    /// Returns real aggregated home/dashboard shelves and storage/provider statistics from SQLite.
    pub async fn get_dashboard_summary(&self) -> Result<DashboardSummary, DatabaseError> {
        let all_visible = self
            .list_games(&LibraryFilter {
                include_hidden: false,
                sort: LibrarySort::RecentPlayed,
                ..Default::default()
            })
            .await?;

        let total_games = all_visible.len() as i64;
        let installed_games = all_visible.iter().filter(|g| g.is_installed).count() as i64;
        let total_playtime_seconds: i64 =
            all_visible.iter().map(|g| g.total_playtime_seconds).sum();

        let continue_playing: Vec<GameCardSummary> = all_visible
            .iter()
            .filter(|g| g.last_played_at.is_some() || g.total_playtime_seconds > 0)
            .take(16)
            .cloned()
            .collect();

        let mut favorites: Vec<GameCardSummary> = all_visible
            .iter()
            .filter(|g| g.is_favorite)
            .cloned()
            .collect();
        favorites.sort_by(|a, b| a.sort_title.cmp(&b.sort_title));
        favorites.truncate(12);

        // Hero game priority: most recently played installed game -> most recently played -> favorite with banner/cover -> installed with banner -> first game
        let hero_game = continue_playing
            .iter()
            .find(|g| g.is_installed && g.banner_cache_path.is_some())
            .or_else(|| continue_playing.iter().find(|g| g.is_installed))
            .or_else(|| continue_playing.first())
            .or_else(|| favorites.iter().find(|g| g.banner_cache_path.is_some()))
            .or_else(|| favorites.first())
            .or_else(|| {
                all_visible
                    .iter()
                    .find(|g| g.is_installed && g.banner_cache_path.is_some())
            })
            .or_else(|| all_visible.iter().find(|g| g.is_installed))
            .or_else(|| all_visible.first())
            .cloned();

        // Recently added games (ordered by games.created_at DESC)
        let hide_mac = self.is_hide_mac_only_steam_apps_enabled().await?;
        let mut recent_qb: QueryBuilder<'_, Sqlite> = QueryBuilder::new(
            r#"
            SELECT
                g.id,
                g.canonical_title,
                g.sort_title,
                g.game_kind,
                g.backlog_status,
                g.is_favorite,
                g.is_pinned,
                g.is_hidden,
                g.preferred_provider_id,
                g.cover_cache_path,
                g.banner_cache_path,
                g.logo_cache_path,
                g.icon_cache_path,
                g.total_playtime_seconds,
                g.last_played_at,
                GROUP_CONCAT(DISTINCT pg.provider_id) AS provider_ids_csv,
                MAX(CASE WHEN i.install_state = 'installed' THEN 1 ELSE 0 END) AS is_installed,
                COALESCE(
                    MAX(CASE WHEN i.install_state = 'installed' THEN i.size_bytes ELSE NULL END),
                    MAX(i.size_bytes)
                ) AS size_bytes,
                COALESCE(
                    MAX(CASE WHEN i.install_state = 'installed' THEN UPPER(i.volume_root) ELSE NULL END),
                    MAX(UPPER(i.volume_root))
                ) AS volume_root,
                MAX(CASE i.install_state
                    WHEN 'installed' THEN 3
                    WHEN 'incomplete' THEN 2
                    WHEN 'missing_volume' THEN 1
                    ELSE 0
                END) AS install_rank,
                CASE
                    WHEN COUNT(pg.id) > 0
                        AND SUM(CASE WHEN pg.entitlement_type != 'former_subscription' THEN 1 ELSE 0 END) = 0
                    THEN 1
                    ELSE 0
                END AS is_former_subscription,
                MAX(pg.commercial_origin) AS commercial_origin,
                MAX(pg.source_metadata_json) AS source_metadata_json,
                (SELECT COUNT(*) FROM game_discs gd WHERE gd.game_id = g.id) AS disc_count,
                (SELECT SUM(CASE WHEN a.is_unlocked = 1 THEN 1 ELSE 0 END) FROM achievements a WHERE a.game_id = g.id) AS achievement_unlocked,
                (SELECT COUNT(*) FROM achievements a WHERE a.game_id = g.id) AS achievement_total
            FROM games g
            JOIN active_provider_games pg ON pg.game_id = g.id
            LEFT JOIN installations i ON i.provider_game_id = pg.id
            WHERE g.is_hidden = 0 AND g.game_kind != 'software'
              AND g.is_removed_from_launcher = 0
              AND EXISTS (
                SELECT 1 FROM active_provider_games pgown
                WHERE pgown.game_id = g.id
                  AND pgown.entitlement_type != 'former_subscription'
              )
            "#,
        );
        if hide_mac {
            recent_qb.push(SQL_NOT_LEGACY_MAC_STEAM_GAME);
        }
        recent_qb.push(
            r#"
            GROUP BY g.id
            ORDER BY g.created_at DESC
            LIMIT 16
            "#,
        );
        let recent_rows = recent_qb.build().fetch_all(&self.pool).await?;

        let mut recently_added = Vec::with_capacity(recent_rows.len());
        for row in recent_rows {
            recently_added.push(Self::map_card_row(&row)?);
        }

        let (because_you_played, genre_shelves) =
            self.compute_personalized_home_shelves(&all_visible).await?;

        let franchise_shelves = self
            .franchise_catalog_for_games(&all_visible)
            .await?
            .into_iter()
            .filter(|entry| !entry.is_hidden && !entry.shelf.games.is_empty())
            .map(|entry| entry.shelf)
            .collect();

        let provider_rows = sqlx::query(
            r#"
            SELECT
                pg.provider_id,
                COUNT(DISTINCT pg.game_id) AS total,
                COUNT(DISTINCT CASE WHEN i.install_state = 'installed' THEN pg.game_id END) AS installed
            FROM active_provider_games pg
            JOIN games g ON g.id = pg.game_id AND g.is_hidden = 0 AND g.game_kind != 'software' AND g.is_removed_from_launcher = 0
            LEFT JOIN installations i ON i.provider_game_id = pg.id
            WHERE pg.entitlement_type != 'former_subscription'
            GROUP BY pg.provider_id
            ORDER BY installed DESC, total DESC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut provider_counts = Vec::with_capacity(provider_rows.len());
        for r in provider_rows {
            provider_counts.push(ProviderCountSummary {
                provider_id: r.try_get("provider_id")?,
                total: r.try_get("total")?,
                installed: r.try_get("installed")?,
            });
        }

        let volume_rows = sqlx::query(
            r#"
            SELECT
                UPPER(volume_root) AS volume_root,
                COUNT(*) AS installed_count,
                COALESCE(SUM(COALESCE(size_bytes, 0)), 0) AS size_bytes
            FROM installations
            WHERE install_state = 'installed' AND volume_root IS NOT NULL AND volume_root != ''
            GROUP BY UPPER(volume_root)
            ORDER BY size_bytes DESC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut volume_stats = Vec::with_capacity(volume_rows.len());
        let mut total_installed_bytes = 0i64;
        for r in volume_rows {
            let size_bytes: i64 = r.try_get("size_bytes")?;
            total_installed_bytes += size_bytes;
            volume_stats.push(VolumeStorageSummary {
                volume_root: r.try_get("volume_root")?,
                installed_count: r.try_get("installed_count")?,
                size_bytes,
            });
        }

        let pending_conflicts_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM import_conflicts WHERE status = 'pending'")
                .fetch_one(&self.pool)
                .await?;

        Ok(DashboardSummary {
            hero_game,
            continue_playing,
            favorites,
            recently_added,
            because_you_played,
            genre_shelves,
            franchise_shelves,
            total_games,
            installed_games,
            total_installed_bytes,
            total_playtime_seconds,
            provider_counts,
            volume_stats,
            pending_conflicts_count,
        })
    }

    /// Lightweight single-column primary-key lookup for the `nexusart://` protocol handler.
    /// Avoids the 7-query full `get_game_detail` load on every cover/banner render.
    pub async fn get_game_artwork_path(
        &self,
        game_id: Uuid,
        kind: ArtworkKind,
    ) -> Result<Option<String>, DatabaseError> {
        let query = match kind {
            ArtworkKind::Cover => "SELECT cover_cache_path FROM games WHERE id = ?1",
            ArtworkKind::Banner => "SELECT banner_cache_path FROM games WHERE id = ?1",
            ArtworkKind::Logo => "SELECT logo_cache_path FROM games WHERE id = ?1",
            ArtworkKind::Icon => "SELECT icon_cache_path FROM games WHERE id = ?1",
        };
        let row: Option<(Option<String>,)> = sqlx::query_as(query)
            .bind(game_id.to_string())
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.and_then(|(path,)| path))
    }

    pub async fn get_game_detail(&self, game_id: Uuid) -> Result<GameDetail, DatabaseError> {
        self.detail_for_installation(game_id, None).await
    }

    pub async fn detail_for_installation(
        &self,
        game_id: Uuid,
        explicit: Option<Uuid>,
    ) -> Result<GameDetail, DatabaseError> {
        let mut index = crate::extras::Extras::load(&self.pool, Some(&game_id.to_string())).await?;
        let extras = index.links.remove(&game_id.to_string()).unwrap_or_default();
        let id_str = game_id.to_string();
        let row = sqlx::query("SELECT * FROM games WHERE id = ?1")
            .bind(&id_str)
            .fetch_optional(&self.pool)
            .await?
            .ok_or_else(|| DatabaseError::NotFound {
                entity: "game",
                id: id_str.clone(),
            })?;

        let pg_rows = sqlx::query(
            r#"
            SELECT
                pg.*,
                (SELECT MAX(ps.playtime_seconds) FROM playtime_snapshots ps WHERE ps.provider_game_id = pg.id) AS official_playtime_seconds
            FROM active_provider_games pg
            WHERE pg.game_id = ?1
            ORDER BY CASE WHEN pg.provider_id = 'steam' THEN 0 ELSE 1 END, pg.provider_id ASC
            "#,
        )
        .bind(&id_str)
        .fetch_all(&self.pool)
        .await?;

        let mut provider_games = Vec::with_capacity(pg_rows.len());
        let mut pg_provider_map = HashMap::new();
        for pg in pg_rows {
            let pg_id = Uuid::parse_str(&pg.try_get::<String, _>("id")?)?;
            let provider_id: String = pg.try_get("provider_id")?;
            if extras.iter().any(|extra| extra.id == pg_id.to_string()) {
                continue;
            }
            pg_provider_map.insert(pg_id, provider_id.clone());

            let last_seen_raw: String = pg.try_get("last_seen_at")?;
            let last_seen_at = DateTime::parse_from_rfc3339(&last_seen_raw)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());

            provider_games.push(ProviderGameView {
                id: pg_id,
                provider_id,
                external_id: pg.try_get("external_id")?,
                commercial_origin: pg.try_get("commercial_origin")?,
                raw_title: pg.try_get("raw_title")?,
                entitlement_type: EntitlementType::from_db(
                    &pg.try_get::<String, _>("entitlement_type")?,
                ),
                grouping_origin: pg.try_get("grouping_origin")?,
                grouping_confidence: pg.try_get("grouping_confidence")?,
                playtime_seconds: pg.try_get("official_playtime_seconds")?,
                source_metadata_json: pg.try_get("source_metadata_json").ok().flatten(),
                last_seen_at,
            });
        }

        let is_manual_only = !provider_games.is_empty()
            && provider_games.iter().all(|pg| pg.provider_id == "manual");
        let can_ungroup = provider_games.len() > 1;

        let inst_rows = sqlx::query(
            r#"
            SELECT i.*, pg.provider_id
            FROM installations i
            JOIN active_provider_games pg ON pg.id = i.provider_game_id
            WHERE pg.game_id = ?1
            ORDER BY i.install_state ASC, CASE WHEN pg.provider_id = 'steam' THEN 0 ELSE 1 END, i.install_path ASC
            "#,
        )
        .bind(&id_str)
        .fetch_all(&self.pool)
        .await?;

        let mut installations = Vec::with_capacity(inst_rows.len());
        for inst in inst_rows {
            let inst_id_str: String = inst.try_get("id")?;
            let inst_id = Uuid::parse_str(&inst_id_str)?;
            let pg_id = Uuid::parse_str(&inst.try_get::<String, _>("provider_game_id")?)?;
            if !pg_provider_map.contains_key(&pg_id) && explicit != Some(inst_id) {
                continue;
            }
            let last_verified_raw: String = inst.try_get("last_verified_at")?;
            let last_verified_at = DateTime::parse_from_rfc3339(&last_verified_raw)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());

            let target_rows = sqlx::query(
                "SELECT * FROM launch_targets WHERE installation_id = ?1 ORDER BY is_default DESC",
            )
            .bind(&inst_id_str)
            .fetch_all(&self.pool)
            .await?;

            let mut launch_targets = Vec::with_capacity(target_rows.len());
            for t in target_rows {
                let args_raw: String = t.try_get("allowed_args_json")?;
                let allowed_args: Vec<String> = serde_json::from_str(&args_raw).unwrap_or_default();
                launch_targets.push(LaunchTargetView {
                    id: Uuid::parse_str(&t.try_get::<String, _>("id")?)?,
                    installation_id: inst_id,
                    target_kind: LaunchTargetKind::from_db(&t.try_get::<String, _>("target_kind")?),
                    target_value: t.try_get("target_value")?,
                    working_dir: t.try_get("working_dir")?,
                    allowed_args,
                    monitor_process_name: t.try_get("monitor_process_name")?,
                    is_default: t.try_get::<i64, _>("is_default")? != 0,
                });
            }

            let dep_rows = sqlx::query(
                r#"
                SELECT
                    ld.required_provider_id,
                    p.display_name AS required_provider_name,
                    p.client_detected,
                    ld.is_mandatory,
                    ld.notes
                FROM launcher_dependencies ld
                JOIN providers p ON p.id = ld.required_provider_id
                WHERE ld.installation_id = ?1
                ORDER BY p.display_name ASC
                "#,
            )
            .bind(&inst_id_str)
            .fetch_all(&self.pool)
            .await?;

            let mut launcher_dependencies = Vec::with_capacity(dep_rows.len());
            for d in dep_rows {
                launcher_dependencies.push(nexus_domain::LauncherDependencyView {
                    required_provider_id: d.try_get("required_provider_id")?,
                    required_provider_name: d.try_get("required_provider_name")?,
                    client_detected: d.try_get::<i64, _>("client_detected")? != 0,
                    is_mandatory: d.try_get::<i64, _>("is_mandatory")? != 0,
                    notes: d.try_get("notes")?,
                });
            }

            installations.push(InstallationView {
                id: inst_id,
                provider_game_id: pg_id,
                provider_id: inst.try_get("provider_id")?,
                install_path: inst.try_get("install_path")?,
                volume_root: inst.try_get("volume_root")?,
                size_bytes: inst.try_get("size_bytes")?,
                install_state: InstallState::from_db(&inst.try_get::<String, _>("install_state")?),
                discovery_source: inst.try_get("discovery_source")?,
                last_verified_at,
                launch_targets,
                launcher_dependencies,
            });
        }

        let genres_raw: String = row.try_get("genres_json")?;
        let locked_raw: String = row.try_get("locked_fields_json")?;
        let last_played_raw: Option<String> = row.try_get("last_played_at")?;
        let last_played_at = last_played_raw
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));
        let pref_inst_raw: Option<String> = row.try_get("preferred_installation_id")?;
        let preferred_installation_id = pref_inst_raw
            .as_deref()
            .and_then(|s| Uuid::parse_str(s).ok());

        let edition_rows = sqlx::query(
            "SELECT id, edition_code, edition_name FROM game_editions WHERE game_id = ?1 ORDER BY edition_name ASC",
        )
        .bind(&id_str)
        .fetch_all(&self.pool)
        .await?;

        let mut editions = Vec::with_capacity(edition_rows.len());
        for er in edition_rows {
            editions.push(nexus_domain::GameEditionView {
                id: Uuid::parse_str(&er.try_get::<String, _>("id")?)?,
                edition_code: er.try_get("edition_code")?,
                edition_name: er.try_get("edition_name")?,
            });
        }

        let disc_rows =
            sqlx::query("SELECT * FROM game_discs WHERE game_id = ?1 ORDER BY disc_number ASC")
                .bind(&id_str)
                .fetch_all(&self.pool)
                .await?;

        let mut discs = Vec::with_capacity(disc_rows.len());
        let mut last_played_disc: Option<(DateTime<Utc>, i32)> = None;
        for dr in disc_rows {
            let disc_number: i32 = dr.try_get("disc_number")?;
            let last_disc_played = dr
                .try_get::<Option<String>, _>("last_played_at")?
                .as_deref()
                .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                .map(|dt| dt.with_timezone(&Utc));
            if let Some(ts) = last_disc_played
                && last_played_disc.is_none_or(|(prev_ts, _)| ts > prev_ts)
            {
                last_played_disc = Some((ts, disc_number));
            }
            let rom_path: String = dr.try_get("rom_path")?;
            let db_avail = dr.try_get::<i64, _>("is_available")? != 0;
            let is_available = db_avail && Path::new(&rom_path).is_file();
            discs.push(GameDiscView {
                id: Uuid::parse_str(&dr.try_get::<String, _>("id")?)?,
                disc_number,
                disc_total: dr.try_get("disc_total")?,
                disc_label: dr.try_get("disc_label")?,
                rom_path,
                size_bytes: dr.try_get("size_bytes")?,
                is_available,
                last_played_at: last_disc_played,
                external_disc_id: dr.try_get("external_disc_id")?,
            });
        }

        let m3u_playlist_path = provider_games.iter().find_map(|pg| {
            let raw = pg.source_metadata_json.as_deref()?;
            let val = serde_json::from_str::<serde_json::Value>(raw).ok()?;
            val.get("m3u_playlist_path")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty() && Path::new(s).is_file())
                .map(str::to_string)
        });

        let tag_rows = sqlx::query(
            r#"
            SELECT t.id, t.name, t.color,
                   (SELECT COUNT(*) FROM game_tags gt2 WHERE gt2.tag_id = t.id) AS game_count
            FROM tags t
            JOIN game_tags gt ON gt.tag_id = t.id
            WHERE gt.game_id = ?1
            ORDER BY t.name ASC
            "#,
        )
        .bind(&id_str)
        .fetch_all(&self.pool)
        .await?;

        let mut tags = Vec::with_capacity(tag_rows.len());
        for tr in tag_rows {
            tags.push(TagView {
                id: Uuid::parse_str(&tr.try_get::<String, _>("id")?)?,
                name: tr.try_get("name")?,
                color: tr.try_get("color")?,
                game_count: tr.try_get("game_count")?,
            });
        }

        let col_id_rows: Vec<String> =
            sqlx::query_scalar("SELECT collection_id FROM collection_games WHERE game_id = ?1")
                .bind(&id_str)
                .fetch_all(&self.pool)
                .await?;
        let collection_ids: Vec<Uuid> = col_id_rows
            .iter()
            .filter_map(|s| Uuid::parse_str(s).ok())
            .collect();

        Ok(GameDetail {
            extras,
            id: game_id,
            canonical_title: index
                .titles
                .get(&id_str)
                .cloned()
                .unwrap_or(row.try_get("canonical_title")?),
            sort_title: index
                .titles
                .get(&id_str)
                .map(|t| normalize_sort_title(t))
                .unwrap_or(row.try_get("sort_title")?),
            game_kind: GameKind::from_db(&row.try_get::<String, _>("game_kind")?),
            backlog_status: BacklogStatus::from_db(&row.try_get::<String, _>("backlog_status")?),
            is_favorite: row.try_get::<i64, _>("is_favorite")? != 0,
            is_pinned: row.try_get::<i64, _>("is_pinned").unwrap_or(0) != 0,
            is_hidden: row.try_get::<i64, _>("is_hidden")? != 0,
            preferred_provider_id: row.try_get("preferred_provider_id")?,
            preferred_installation_id,
            is_manual_only,
            can_ungroup,
            description: row.try_get("description")?,
            developer: row.try_get("developer")?,
            publisher: row.try_get("publisher")?,
            release_date: row.try_get("release_date")?,
            genres: serde_json::from_str(&genres_raw).unwrap_or_default(),
            cover_cache_path: row.try_get("cover_cache_path")?,
            banner_cache_path: row.try_get("banner_cache_path")?,
            logo_cache_path: row.try_get("logo_cache_path")?,
            icon_cache_path: row.try_get("icon_cache_path")?,
            personal_notes: row.try_get("personal_notes")?,
            personal_rating: row.try_get("personal_rating")?,
            locked_fields: serde_json::from_str(&locked_raw).unwrap_or_default(),
            total_playtime_seconds: row.try_get("total_playtime_seconds")?,
            last_played_at,
            data_source: row.try_get("data_source")?,
            provider_games,
            installations,
            editions,
            discs,
            m3u_playlist_path,
            last_played_disc_number: last_played_disc.map(|(_, num)| num),
            tags,
            collection_ids,
        })
    }

    pub async fn update_game_user_data(
        &self,
        game_id: Uuid,
        patch: &UpdateGameUserData,
    ) -> Result<GameDetail, DatabaseError> {
        let id_str = game_id.to_string();
        let now = Utc::now().to_rfc3339();

        let exists: Option<String> = sqlx::query_scalar("SELECT id FROM games WHERE id = ?1")
            .bind(&id_str)
            .fetch_optional(&self.pool)
            .await?;

        if exists.is_none() {
            return Err(DatabaseError::NotFound {
                entity: "game",
                id: id_str,
            });
        }

        if let Some(status) = patch.backlog_status {
            sqlx::query("UPDATE games SET backlog_status = ?1, updated_at = ?2 WHERE id = ?3")
                .bind(status.as_str())
                .bind(&now)
                .bind(&id_str)
                .execute(&self.pool)
                .await?;
        }
        if let Some(fav) = patch.is_favorite {
            sqlx::query("UPDATE games SET is_favorite = ?1, updated_at = ?2 WHERE id = ?3")
                .bind(i64::from(fav))
                .bind(&now)
                .bind(&id_str)
                .execute(&self.pool)
                .await?;
        }
        if let Some(pinned) = patch.is_pinned {
            sqlx::query("UPDATE games SET is_pinned = ?1, updated_at = ?2 WHERE id = ?3")
                .bind(i64::from(pinned))
                .bind(&now)
                .bind(&id_str)
                .execute(&self.pool)
                .await?;
        }
        if let Some(hidden) = patch.is_hidden {
            sqlx::query("UPDATE games SET is_hidden = ?1, updated_at = ?2 WHERE id = ?3")
                .bind(i64::from(hidden))
                .bind(&now)
                .bind(&id_str)
                .execute(&self.pool)
                .await?;
        }
        if let Some(ref notes) = patch.personal_notes {
            sqlx::query("UPDATE games SET personal_notes = ?1, updated_at = ?2 WHERE id = ?3")
                .bind(notes)
                .bind(&now)
                .bind(&id_str)
                .execute(&self.pool)
                .await?;
        }
        if let Some(rating) = patch.personal_rating {
            sqlx::query("UPDATE games SET personal_rating = ?1, updated_at = ?2 WHERE id = ?3")
                .bind(rating)
                .bind(&now)
                .bind(&id_str)
                .execute(&self.pool)
                .await?;
        }
        if let Some(ref rd_opt) = patch.release_date {
            let cleaned = rd_opt
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let locked_json: String =
                sqlx::query_scalar("SELECT locked_fields_json FROM games WHERE id = ?1")
                    .bind(&id_str)
                    .fetch_optional(&self.pool)
                    .await?
                    .unwrap_or_else(|| "[]".to_string());
            let mut locked: Vec<String> = serde_json::from_str(&locked_json).unwrap_or_default();
            if cleaned.is_some() {
                if !locked.iter().any(|f| f == "release_date") {
                    locked.push("release_date".to_string());
                }
            } else {
                locked.retain(|f| f != "release_date");
            }
            let updated_locked = serde_json::to_string(&locked).unwrap_or_else(|_| "[]".into());
            sqlx::query(
                "UPDATE games SET release_date = ?1, locked_fields_json = ?2, updated_at = ?3 WHERE id = ?4",
            )
            .bind(cleaned.as_deref())
            .bind(&updated_locked)
            .bind(&now)
            .bind(&id_str)
            .execute(&self.pool)
            .await?;
        }
        if let Some(ref sys_opt) = patch.system_name {
            let cleaned = sys_opt
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let pg_rows = sqlx::query(
                "SELECT id, source_metadata_json FROM provider_games WHERE game_id = ?1",
            )
            .bind(&id_str)
            .fetch_all(&self.pool)
            .await?;
            for pg in pg_rows {
                let pg_id: String = pg.try_get("id")?;
                let raw_meta: String = pg
                    .try_get::<Option<String>, _>("source_metadata_json")
                    .ok()
                    .flatten()
                    .unwrap_or_else(|| "{}".to_string());
                let mut map = serde_json::from_str::<serde_json::Value>(&raw_meta)
                    .ok()
                    .and_then(|v| v.as_object().cloned())
                    .unwrap_or_default();
                if let Some(ref sys) = cleaned {
                    map.insert(
                        "system_name".to_string(),
                        serde_json::Value::String(sys.clone()),
                    );
                    map.insert(
                        "source_platform".to_string(),
                        serde_json::Value::String(sys.clone()),
                    );
                } else {
                    map.remove("system_name");
                    map.remove("source_platform");
                }
                let updated_meta = serde_json::to_string(&serde_json::Value::Object(map))
                    .unwrap_or_else(|_| "{}".into());
                sqlx::query(
                    "UPDATE provider_games SET commercial_origin = ?1, source_metadata_json = ?2, updated_at = ?3 WHERE id = ?4",
                )
                .bind(cleaned.as_deref())
                .bind(&updated_meta)
                .bind(&now)
                .bind(&pg_id)
                .execute(&self.pool)
                .await?;
            }
        }

        self.get_game_detail(game_id).await
    }

    pub async fn mark_game_launched(&self, game_id: Uuid) -> Result<(), DatabaseError> {
        let now = Utc::now().to_rfc3339();
        sqlx::query("UPDATE games SET last_played_at = ?1, updated_at = ?1 WHERE id = ?2")
            .bind(&now)
            .bind(game_id.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Updates a specific artwork slot (cover/banner/logo/icon) and optionally locks it against
    /// future discovery overwrites in `locked_fields_json`.
    pub async fn set_game_artwork(
        &self,
        game_id: Uuid,
        kind: ArtworkKind,
        cache_path: Option<&str>,
        lock_field: bool,
    ) -> Result<GameDetail, DatabaseError> {
        let id_str = game_id.to_string();
        let now = Utc::now().to_rfc3339();

        let locked_raw: Option<String> =
            sqlx::query_scalar("SELECT locked_fields_json FROM games WHERE id = ?1")
                .bind(&id_str)
                .fetch_optional(&self.pool)
                .await?;

        let Some(locked_raw) = locked_raw else {
            return Err(DatabaseError::NotFound {
                entity: "game",
                id: id_str,
            });
        };

        let mut locked: Vec<String> = serde_json::from_str(&locked_raw).unwrap_or_default();
        let field_name = kind.db_column();
        if lock_field {
            if !locked.iter().any(|f| f == field_name) {
                locked.push(field_name.to_string());
            }
        } else {
            locked.retain(|f| f != field_name);
        }
        let locked_json = serde_json::to_string(&locked)?;

        let sql = match kind {
            ArtworkKind::Cover => {
                "UPDATE games SET cover_cache_path = ?1, locked_fields_json = ?2, updated_at = ?3 WHERE id = ?4"
            }
            ArtworkKind::Banner => {
                "UPDATE games SET banner_cache_path = ?1, locked_fields_json = ?2, updated_at = ?3 WHERE id = ?4"
            }
            ArtworkKind::Logo => {
                "UPDATE games SET logo_cache_path = ?1, locked_fields_json = ?2, updated_at = ?3 WHERE id = ?4"
            }
            ArtworkKind::Icon => {
                "UPDATE games SET icon_cache_path = ?1, locked_fields_json = ?2, updated_at = ?3 WHERE id = ?4"
            }
        };

        sqlx::query(sql)
            .bind(cache_path)
            .bind(&locked_json)
            .bind(&now)
            .bind(&id_str)
            .execute(&self.pool)
            .await?;

        self.get_game_detail(game_id).await
    }

    /// Lists visible owned/active games missing at least a cover (or banner/logo when requested).
    pub async fn list_games_missing_artwork(&self) -> Result<Vec<(Uuid, String)>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT g.id, g.canonical_title
            FROM games g
            WHERE g.is_hidden = 0
              AND (g.cover_cache_path IS NULL OR g.banner_cache_path IS NULL)
              AND EXISTS (
                SELECT 1 FROM active_provider_games pg
                WHERE pg.game_id = g.id
                  AND pg.entitlement_type != 'former_subscription'
              )
            ORDER BY g.sort_title ASC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push((
                Uuid::parse_str(&r.try_get::<String, _>("id")?)?,
                r.try_get("canonical_title")?,
            ));
        }
        Ok(list)
    }

    pub async fn list_provider_statuses(&self) -> Result<Vec<ProviderStatusView>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT
                p.*,
                (SELECT COUNT(DISTINCT pg.id) FROM active_provider_games pg WHERE pg.provider_id = p.id AND pg.entitlement_type != 'former_subscription') AS total_games,
                (SELECT COUNT(DISTINCT pg.id)
                 FROM active_provider_games pg
                 JOIN installations i ON i.provider_game_id = pg.id
                 WHERE pg.provider_id = p.id AND i.install_state = 'installed') AS installed_games
            FROM providers p
            WHERE p.is_enabled = 1
            ORDER BY
                CASE p.implementation_status WHEN 'implemented' THEN 0 WHEN 'experimental' THEN 1 ELSE 2 END,
                p.display_name ASC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let id: String = r.try_get("id")?;
            let cap_rows = sqlx::query(
                "SELECT capability_key, status, notes FROM provider_capabilities WHERE provider_id = ?1",
            )
            .bind(&id)
            .fetch_all(&self.pool)
            .await?;

            let mut capabilities = Vec::with_capacity(cap_rows.len());
            for cr in cap_rows {
                let key_str: String = cr.try_get("capability_key")?;
                let status_str: String = cr.try_get("status")?;
                if let (Ok(key), Ok(status)) = (
                    serde_json::from_str::<CapabilityKey>(&format!("\"{key_str}\"")),
                    serde_json::from_str::<CapabilityStatus>(&format!("\"{status_str}\"")),
                ) {
                    capabilities.push(ProviderCapability {
                        key,
                        status,
                        notes: cr.try_get("notes")?,
                    });
                }
            }

            let category_str: String = r.try_get("category")?;
            let category = match category_str.as_str() {
                "storefront" => ProviderCategory::Storefront,
                "publisher" => ProviderCategory::Publisher,
                "specialized" => ProviderCategory::Specialized,
                "manual" => ProviderCategory::Manual,
                _ => ProviderCategory::Custom,
            };

            let impl_str: String = r.try_get("implementation_status")?;
            let implementation_status = match impl_str.as_str() {
                "implemented" => ImplementationStatus::Implemented,
                "experimental" => ImplementationStatus::Experimental,
                _ => ImplementationStatus::Planned,
            };

            let val_str: String = r.try_get("validation_status")?;
            let validation_status = match val_str.as_str() {
                "validated_with_real_data" => ValidationStatus::ValidatedWithRealData,
                "partially_validated" => ValidationStatus::PartiallyValidated,
                _ => ValidationStatus::Unvalidated,
            };

            let parse_dt = |col: &str| -> Option<DateTime<Utc>> {
                r.try_get::<Option<String>, _>(col)
                    .ok()
                    .flatten()
                    .and_then(|s| DateTime::parse_from_rfc3339(&s).ok())
                    .map(|dt| dt.with_timezone(&Utc))
            };

            let acc_row = sqlx::query(
                "SELECT display_name, status, last_error, expires_at FROM accounts WHERE provider_id = ?1 ORDER BY updated_at DESC LIMIT 1",
            )
            .bind(&id)
            .fetch_optional(&self.pool)
            .await?;

            let auth_status = if let Some(acc) = acc_row {
                let acc_status: String = acc.try_get("status")?;
                let acc_label: String = acc.try_get("display_name")?;
                let acc_err: Option<String> = acc.try_get("last_error")?;
                let expires_at_opt = acc
                    .try_get::<Option<String>, _>("expires_at")
                    .ok()
                    .flatten()
                    .and_then(|s| DateTime::parse_from_rfc3339(&s).ok())
                    .map(|dt| dt.with_timezone(&Utc));
                let is_expired =
                    acc_status == "expired" || expires_at_opt.is_some_and(|exp| exp < Utc::now());

                if is_expired && acc_status == "connected" {
                    AuthStatus::Expired
                } else {
                    match acc_status.as_str() {
                        "connected" => AuthStatus::Connected {
                            account_label: acc_label,
                        },
                        "expired" => AuthStatus::Expired,
                        "error" => AuthStatus::Error {
                            message: acc_err.unwrap_or_else(|| "Erro de autenticação".into()),
                        },
                        _ => AuthStatus::Disconnected,
                    }
                }
            } else if matches!(id.as_str(), "steam" | "gog") {
                AuthStatus::Disconnected
            } else {
                AuthStatus::NotRequired
            };

            list.push(ProviderStatusView {
                id,
                display_name: r.try_get("display_name")?,
                category,
                adapter_version: r.try_get("adapter_version")?,
                implementation_status,
                validation_status,
                is_enabled: r.try_get::<i64, _>("is_enabled")? != 0,
                client_detected: r.try_get::<i64, _>("client_detected")? != 0,
                client_exe_path: r.try_get("client_exe_path")?,
                client_version: r.try_get("client_version")?,
                detection_source: r.try_get("detection_source")?,
                auth_status,
                installed_games_count: r.try_get("installed_games")?,
                total_games_count: r.try_get("total_games")?,
                last_detected_at: parse_dt("last_detected_at"),
                last_synced_at: parse_dt("last_synced_at"),
                last_error: r.try_get("last_error")?,
                capabilities,
            });
        }

        Ok(list)
    }

    /// Upserts an external account record (opaque `credential_ref` only; NEVER stores raw secrets).
    pub async fn upsert_account(
        &self,
        rec: &UpsertAccountRecord,
    ) -> Result<AccountView, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let new_id = Uuid::new_v4().to_string();
        let scopes_json = serde_json::to_string(&rec.scopes)?;
        let expires_str = rec.expires_at.map(|dt| dt.to_rfc3339());

        let mut tx = self.begin_write().await?;
        // Replace any prior account row for the same provider so each provider keeps one clean active session
        sqlx::query("DELETE FROM accounts WHERE provider_id = ?1 AND external_account_id != ?2")
            .bind(&rec.provider_id)
            .bind(&rec.external_account_id)
            .execute(&mut *tx)
            .await?;

        sqlx::query(
            r#"
            INSERT INTO accounts (
                id, provider_id, external_account_id, display_name, avatar_url,
                auth_method, credential_ref, status, scopes_json, expires_at,
                last_error, created_at, updated_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, ?11, ?11)
            ON CONFLICT(provider_id, external_account_id) DO UPDATE SET
                display_name = excluded.display_name,
                avatar_url = COALESCE(excluded.avatar_url, accounts.avatar_url),
                auth_method = excluded.auth_method,
                credential_ref = excluded.credential_ref,
                status = excluded.status,
                scopes_json = excluded.scopes_json,
                expires_at = excluded.expires_at,
                last_error = NULL,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(&new_id)
        .bind(&rec.provider_id)
        .bind(&rec.external_account_id)
        .bind(&rec.display_name)
        .bind(&rec.avatar_url)
        .bind(rec.auth_method.as_str())
        .bind(&rec.credential_ref)
        .bind(rec.status.as_str())
        .bind(&scopes_json)
        .bind(&expires_str)
        .bind(&now)
        .execute(&mut *tx)
        .await?;

        let row = sqlx::query(
            "SELECT * FROM accounts WHERE provider_id = ?1 AND external_account_id = ?2 LIMIT 1",
        )
        .bind(&rec.provider_id)
        .bind(&rec.external_account_id)
        .fetch_one(&mut *tx)
        .await?;

        tx.commit().await?;
        Self::map_account_row(&row)
    }

    pub async fn list_accounts(&self) -> Result<Vec<AccountView>, DatabaseError> {
        let rows = sqlx::query("SELECT * FROM accounts ORDER BY provider_id ASC, updated_at DESC")
            .fetch_all(&self.pool)
            .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(Self::map_account_row(&row)?);
        }
        Ok(list)
    }

    pub async fn get_account_for_provider(
        &self,
        provider_id: &str,
    ) -> Result<Option<(AccountView, String)>, DatabaseError> {
        let row = sqlx::query(
            "SELECT * FROM accounts WHERE provider_id = ?1 ORDER BY updated_at DESC LIMIT 1",
        )
        .bind(provider_id)
        .fetch_optional(&self.pool)
        .await?;

        let Some(row) = row else {
            return Ok(None);
        };
        let cred_ref: String = row.try_get("credential_ref")?;
        Ok(Some((Self::map_account_row(&row)?, cred_ref)))
    }

    pub async fn update_account_status(
        &self,
        provider_id: &str,
        status: AccountConnectionStatus,
        last_error: Option<&str>,
        mark_synced: bool,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            UPDATE accounts
            SET status = ?1,
                last_error = ?2,
                last_synced_at = CASE WHEN ?3 = 1 THEN ?4 ELSE last_synced_at END,
                updated_at = ?4
            WHERE provider_id = ?5
            "#,
        )
        .bind(status.as_str())
        .bind(last_error)
        .bind(i64::from(mark_synced))
        .bind(&now)
        .bind(provider_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn update_account_expiry(
        &self,
        provider_id: &str,
        expires_at: Option<DateTime<Utc>>,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let exp = expires_at.map(|dt| dt.to_rfc3339());
        sqlx::query(
            "UPDATE accounts SET expires_at = ?1, status = 'connected', last_error = NULL, updated_at = ?2 WHERE provider_id = ?3",
        )
        .bind(&exp)
        .bind(&now)
        .bind(provider_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn delete_account_for_provider(
        &self,
        provider_id: &str,
    ) -> Result<Option<String>, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let cred_ref: Option<String> = sqlx::query_scalar(
            "SELECT credential_ref FROM accounts WHERE provider_id = ?1 LIMIT 1",
        )
        .bind(provider_id)
        .fetch_optional(&self.pool)
        .await?;

        sqlx::query("DELETE FROM accounts WHERE provider_id = ?1")
            .bind(provider_id)
            .execute(&self.pool)
            .await?;

        Ok(cred_ref)
    }

    pub async fn start_sync_run(
        &self,
        run_id: Uuid,
        provider_id: &str,
        account_id: Option<Uuid>,
        trigger_kind: &str,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            INSERT INTO sync_runs (
                id, provider_id, account_id, trigger_kind, status,
                items_synced, items_added, items_updated, attempts, started_at
            )
            VALUES (?1, ?2, ?3, ?4, 'running', 0, 0, 0, 1, ?5)
            "#,
        )
        .bind(run_id.to_string())
        .bind(provider_id)
        .bind(account_id.map(|u| u.to_string()))
        .bind(trigger_kind)
        .bind(&now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn finish_sync_run(
        &self,
        run_id: Uuid,
        result: &SyncProviderResult,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            UPDATE sync_runs
            SET status = ?1,
                items_synced = ?2,
                items_added = ?3,
                items_updated = ?4,
                attempts = ?5,
                duration_ms = ?6,
                warning = ?7,
                error_message = ?8,
                finished_at = ?9
            WHERE id = ?10
            "#,
        )
        .bind(result.status.as_str())
        .bind(result.items_synced as i64)
        .bind(result.items_added as i64)
        .bind(result.items_updated as i64)
        .bind(i64::from(result.attempts))
        .bind(result.duration_ms as i64)
        .bind(&result.warning)
        .bind(&result.error)
        .bind(&now)
        .bind(run_id.to_string())
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn list_recent_sync_runs(
        &self,
        limit: i64,
    ) -> Result<Vec<SyncRunView>, DatabaseError> {
        let safe_limit = limit.clamp(1, 100);
        let rows = sqlx::query("SELECT * FROM sync_runs ORDER BY started_at DESC LIMIT ?1")
            .bind(safe_limit)
            .fetch_all(&self.pool)
            .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            let started_raw: String = row.try_get("started_at")?;
            let started_at = DateTime::parse_from_rfc3339(&started_raw)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());
            let finished_at = row
                .try_get::<Option<String>, _>("finished_at")
                .ok()
                .flatten()
                .and_then(|s| DateTime::parse_from_rfc3339(&s).ok())
                .map(|dt| dt.with_timezone(&Utc));
            let account_id = row
                .try_get::<Option<String>, _>("account_id")
                .ok()
                .flatten()
                .and_then(|s| Uuid::parse_str(&s).ok());

            list.push(SyncRunView {
                id: Uuid::parse_str(&row.try_get::<String, _>("id")?)?,
                provider_id: row.try_get("provider_id")?,
                account_id,
                trigger_kind: row.try_get("trigger_kind")?,
                status: SyncRunStatus::from_db(&row.try_get::<String, _>("status")?),
                items_synced: row.try_get("items_synced")?,
                items_added: row.try_get("items_added")?,
                items_updated: row.try_get("items_updated")?,
                attempts: row.try_get("attempts")?,
                duration_ms: row.try_get("duration_ms")?,
                warning: row.try_get("warning")?,
                error_message: row.try_get("error_message")?,
                started_at,
                finished_at,
            });
        }
        Ok(list)
    }

    fn map_account_row(row: &sqlx::sqlite::SqliteRow) -> Result<AccountView, DatabaseError> {
        let parse_opt_dt = |col: &str| -> Option<DateTime<Utc>> {
            row.try_get::<Option<String>, _>(col)
                .ok()
                .flatten()
                .and_then(|s| DateTime::parse_from_rfc3339(&s).ok())
                .map(|dt| dt.with_timezone(&Utc))
        };
        let scopes_raw: String = row.try_get("scopes_json")?;
        let scopes: Vec<String> = serde_json::from_str(&scopes_raw).unwrap_or_default();

        Ok(AccountView {
            id: Uuid::parse_str(&row.try_get::<String, _>("id")?)?,
            provider_id: row.try_get("provider_id")?,
            external_account_id: row.try_get("external_account_id")?,
            display_name: row.try_get("display_name")?,
            avatar_url: row.try_get("avatar_url")?,
            auth_method: AuthMethod::from_db(&row.try_get::<String, _>("auth_method")?),
            status: AccountConnectionStatus::from_db(&row.try_get::<String, _>("status")?),
            scopes,
            expires_at: parse_opt_dt("expires_at"),
            last_synced_at: parse_opt_dt("last_synced_at"),
            last_error: row.try_get("last_error")?,
            storage_backend: "Windows Credential Manager".into(),
        })
    }

    pub async fn record_discovery_run(
        &self,
        run_id: &str,
        trigger_kind: &str,
        status: &str,
        summary_json: &str,
    ) -> Result<(), DatabaseError> {
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            INSERT INTO discovery_runs (id, trigger_kind, status, started_at, finished_at, summary_json)
            VALUES (?1, ?2, ?3, ?4, ?4, ?5)
            ON CONFLICT(id) DO UPDATE SET
                status = excluded.status,
                finished_at = excluded.finished_at,
                summary_json = excluded.summary_json
            "#,
        )
        .bind(run_id)
        .bind(trigger_kind)
        .bind(status)
        .bind(&now)
        .bind(summary_json)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn list_volumes(&self) -> Result<Vec<String>, DatabaseError> {
        let rows: Vec<String> = sqlx::query_scalar(
            "SELECT DISTINCT UPPER(volume_root) FROM installations WHERE install_state = 'installed' AND volume_root IS NOT NULL AND volume_root != '' ORDER BY UPPER(volume_root) ASC",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    /// Returns a complete breakdown of installed games grouped by drive/volume with exact sizes.
    pub async fn get_storage_overview(&self) -> Result<StorageOverview, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT
                g.id AS game_id,
                i.id AS installation_id,
                g.canonical_title,
                pg.provider_id,
                UPPER(COALESCE(NULLIF(i.volume_root, ''), 'OUTROS')) AS volume_root,
                i.install_path,
                i.size_bytes,
                g.cover_cache_path,
                g.last_played_at
            FROM installations i
            JOIN active_provider_games pg ON pg.id = i.provider_game_id
            JOIN games g ON g.id = pg.game_id
            WHERE i.install_state = 'installed' AND g.is_hidden = 0 AND g.is_removed_from_launcher = 0
            ORDER BY volume_root ASC, COALESCE(i.size_bytes, 0) DESC, g.sort_title ASC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut by_volume: HashMap<String, StorageVolumeGroup> = HashMap::new();
        let mut total_installed_games = 0i64;
        let mut total_size_bytes = 0i64;

        for r in rows {
            let game_id = Uuid::parse_str(&r.try_get::<String, _>("game_id")?)?;
            let installation_id = Uuid::parse_str(&r.try_get::<String, _>("installation_id")?)?;
            let volume_root: String = r.try_get("volume_root")?;
            let size_bytes: Option<i64> = r.try_get("size_bytes")?;
            let last_played_raw: Option<String> = r.try_get("last_played_at")?;
            let last_played_at = last_played_raw
                .as_deref()
                .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                .map(|dt| dt.with_timezone(&Utc));

            total_installed_games += 1;
            if let Some(sz) = size_bytes
                && sz > 0
            {
                total_size_bytes += sz;
            }

            let entry = StorageGameEntry {
                game_id,
                installation_id,
                canonical_title: r.try_get("canonical_title")?,
                provider_id: r.try_get("provider_id")?,
                volume_root: volume_root.clone(),
                install_path: r.try_get("install_path")?,
                size_bytes,
                cover_cache_path: r.try_get("cover_cache_path")?,
                last_played_at,
            };

            let group =
                by_volume
                    .entry(volume_root.clone())
                    .or_insert_with(|| StorageVolumeGroup {
                        volume_root,
                        installed_count: 0,
                        known_size_count: 0,
                        total_size_bytes: 0,
                        games: Vec::new(),
                    });

            group.installed_count += 1;
            if let Some(sz) = size_bytes
                && sz > 0
            {
                group.known_size_count += 1;
                group.total_size_bytes += sz;
            }
            group.games.push(entry);
        }

        let mut volumes: Vec<StorageVolumeGroup> = by_volume.into_values().collect();
        volumes.sort_by(|a, b| {
            b.total_size_bytes
                .cmp(&a.total_size_bytes)
                .then_with(|| a.volume_root.cmp(&b.volume_root))
        });

        Ok(StorageOverview {
            total_installed_games,
            total_size_bytes,
            volumes,
        })
    }

    pub async fn update_installation_size(
        &self,
        installation_id: Uuid,
        size_bytes: i64,
    ) -> Result<(), DatabaseError> {
        let now = Utc::now().to_rfc3339();
        sqlx::query("UPDATE installations SET size_bytes = ?1, updated_at = ?2 WHERE id = ?3")
            .bind(size_bytes)
            .bind(&now)
            .bind(installation_id.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn list_external_ids_for_provider(
        &self,
        provider_id: &str,
    ) -> Result<std::collections::HashSet<String>, DatabaseError> {
        let rows: Vec<String> = sqlx::query_scalar(
            "SELECT external_id FROM active_provider_games WHERE provider_id = ?1",
        )
        .bind(provider_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().collect())
    }

    pub async fn list_provider_external_id_to_game_id(
        &self,
        provider_id: &str,
    ) -> Result<HashMap<String, Uuid>, DatabaseError> {
        let rows = sqlx::query(
            "SELECT external_id, game_id FROM active_provider_games WHERE provider_id = ?1",
        )
        .bind(provider_id)
        .fetch_all(&self.pool)
        .await?;
        let mut map = HashMap::with_capacity(rows.len());
        for row in rows {
            let ext_id: String = row.try_get("external_id")?;
            let gid_raw: String = row.try_get("game_id")?;
            if let Ok(gid) = Uuid::parse_str(&gid_raw) {
                map.insert(ext_id.to_ascii_lowercase(), gid);
            }
        }
        Ok(map)
    }

    pub async fn mark_game_favorite(&self, game_id: Uuid) -> Result<bool, DatabaseError> {
        let res = sqlx::query(
            "UPDATE games SET is_favorite = 1, updated_at = ?2 WHERE id = ?1 AND is_favorite = 0",
        )
        .bind(game_id.to_string())
        .bind(Utc::now().to_rfc3339())
        .execute(&self.pool)
        .await?;
        Ok(res.rows_affected() > 0)
    }

    /// Merges `controller_support` and `features` (Single Player, Co-op, Multiplayer, etc.)
    /// into the primary `provider_games.source_metadata_json` row of a game so feature filters
    /// work uniformly across Steam, Epic, Hydra, GOG, Xbox, Ubisoft, EA, and Manual games.
    pub async fn merge_game_feature_metadata(
        &self,
        game_id: Uuid,
        controller_support: Option<&str>,
        features: &[String],
    ) -> Result<(), DatabaseError> {
        let row = sqlx::query(
            "SELECT id, source_metadata_json FROM provider_games WHERE game_id = ?1 ORDER BY last_seen_at DESC LIMIT 1",
        )
        .bind(game_id.to_string())
        .fetch_optional(&self.pool)
        .await?;
        let Some(row) = row else {
            return Ok(());
        };
        let pg_id: String = row.try_get("id")?;
        let existing_raw: Option<String> = row.try_get("source_metadata_json")?;
        let mut obj = existing_raw
            .as_deref()
            .and_then(|s| {
                serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(s).ok()
            })
            .unwrap_or_default();

        obj.insert("features_checked".into(), serde_json::Value::Bool(true));

        if let Some(cs) = controller_support.map(str::trim).filter(|s| !s.is_empty()) {
            obj.insert(
                "controller_support".into(),
                serde_json::Value::String(cs.to_string()),
            );
        }
        if !features.is_empty() {
            let mut merged: Vec<String> = obj
                .get("features")
                .and_then(|v| v.as_array())
                .into_iter()
                .flatten()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect();
            for f in features {
                if !merged.iter().any(|m| m.eq_ignore_ascii_case(f)) {
                    merged.push(f.clone());
                }
            }
            obj.insert(
                "features".into(),
                serde_json::Value::Array(
                    merged.into_iter().map(serde_json::Value::String).collect(),
                ),
            );
        }

        let updated = serde_json::Value::Object(obj).to_string();
        sqlx::query("UPDATE provider_games SET source_metadata_json = ?2 WHERE id = ?1")
            .bind(pg_id)
            .bind(updated)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn get_preference(&self, key: &str) -> Result<Option<String>, DatabaseError> {
        let value = sqlx::query_scalar("SELECT value_json FROM user_preferences WHERE key = ?1")
            .bind(key)
            .fetch_optional(&self.pool)
            .await?;
        Ok(value)
    }

    pub async fn set_preference(&self, key: &str, value_json: &str) -> Result<(), DatabaseError> {
        if key == "steam_software_appids" {
            self.classify_steam_software(&serde_json::from_str::<Vec<u64>>(value_json)?)
                .await?;
            return Ok(());
        }
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            INSERT INTO user_preferences (key, value_json, updated_at)
            VALUES (?1, ?2, ?3)
            ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
            "#,
        )
        .bind(key)
        .bind(value_json)
        .bind(&now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Returns whether legacy Mac-only Steam AppIDs should be hidden from visible views.
    /// Defaults to `true` unless the user explicitly stores `"false"` in preferences.
    pub async fn is_hide_mac_only_steam_apps_enabled(&self) -> Result<bool, DatabaseError> {
        let pref = self.get_preference(PREF_HIDE_MAC_ONLY_STEAM_APPS).await?;
        Ok(!matches!(
            pref.as_deref().map(str::trim),
            Some("false") | Some("FALSE") | Some("0")
        ))
    }

    // -------------------------------------------------------------------------
    // Phase 4: Universal Achievements, Passive Play Sessions & Statistics
    // -------------------------------------------------------------------------

    /// Returns a bulk lookup map of `(provider_id, external_id) -> game_id` across both
    /// `provider_games` and `game_external_aliases` for fast offline achievement resolution.
    pub async fn list_provider_game_id_map(
        &self,
    ) -> Result<HashMap<(String, String), Uuid>, DatabaseError> {
        let mut map = HashMap::new();

        let alias_rows = sqlx::query(
            "SELECT game_id, alias_provider_id, alias_external_id FROM game_external_aliases",
        )
        .fetch_all(&self.pool)
        .await?;
        for r in alias_rows {
            let game_id = Uuid::parse_str(&r.try_get::<String, _>("game_id")?)?;
            let provider_id: String = r.try_get("alias_provider_id")?;
            let external_id: String = r.try_get("alias_external_id")?;
            map.insert((provider_id.to_lowercase(), external_id), game_id);
        }

        // Direct provider_games take precedence over cross-platform aliases
        let pg_rows =
            sqlx::query("SELECT game_id, provider_id, external_id FROM active_provider_games")
                .fetch_all(&self.pool)
                .await?;
        for r in pg_rows {
            let game_id = Uuid::parse_str(&r.try_get::<String, _>("game_id")?)?;
            let provider_id: String = r.try_get("provider_id")?;
            let external_id: String = r.try_get("external_id")?;
            map.insert((provider_id.to_lowercase(), external_id), game_id);
        }

        Ok(map)
    }

    /// Store a bounded retry window independently from actual achievement records.
    pub async fn record_steam_check(
        &self,
        account_hash: &str,
        app_id: &str,
        outcome: &str,
        delay_secs: i64,
    ) -> Result<(), DatabaseError> {
        let _guard = self.write_lock.lock().await;
        sqlx::query(
            "INSERT INTO steam_achievement_checks(account_hash,app_id,outcome,retry_at)
            VALUES(?1,?2,?3,unixepoch()+?4) ON CONFLICT(account_hash,app_id) DO UPDATE SET
            outcome=excluded.outcome, retry_at=excluded.retry_at",
        )
        .bind(account_hash)
        .bind(app_id)
        .bind(outcome)
        .bind(delay_secs)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn clear_steam_check(
        &self,
        account_hash: &str,
        app_id: &str,
    ) -> Result<(), DatabaseError> {
        let _guard = self.write_lock.lock().await;
        sqlx::query(
            "DELETE FROM steam_achievement_checks WHERE account_hash=?1 AND app_id IN ('',?2)",
        )
        .bind(account_hash)
        .bind(app_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Manual refresh bypasses the automatic retry windows.
    pub async fn list_steam_games_for_achievement_sync(
        &self,
        limit: Option<i64>,
        only_unsynced_played: bool,
        account_hash: &str,
    ) -> Result<Vec<(Uuid, String, String)>, DatabaseError> {
        let rows = if only_unsynced_played {
            let safe_limit = limit.unwrap_or(5000).clamp(1, 10_000);
            sqlx::query(
                r#"
                SELECT
                    g.id AS game_id,
                    pg.external_id AS app_id,
                    pg.raw_title,
                    g.canonical_title,
                    EXISTS (
                        SELECT 1 FROM installations i
                        WHERE i.provider_game_id = pg.id AND i.install_state = 'installed'
                    ) AS is_installed
                FROM active_provider_games pg
                JOIN games g ON g.id = pg.game_id
                WHERE pg.provider_id = 'steam'
                  AND pg.entitlement_type != 'former_subscription'
                  AND g.is_hidden = 0 AND g.is_removed_from_launcher = 0 AND g.game_kind != 'software'
                  AND NOT EXISTS (
                      SELECT 1 FROM steam_achievement_checks chk
                      WHERE chk.account_hash = ?2 AND chk.app_id IN ('', pg.external_id)
                        AND chk.retry_at > unixepoch()
                  )
                  AND (g.total_playtime_seconds > 0 OR EXISTS (
                      SELECT 1 FROM installations i2
                      WHERE i2.provider_game_id = pg.id AND i2.install_state = 'installed'
                  ))
                  AND NOT EXISTS (
                      SELECT 1 FROM achievements a
                      WHERE a.game_id = g.id AND a.source = 'official_steam'
                  )
                ORDER BY
                    g.total_playtime_seconds DESC,
                    is_installed DESC,
                    COALESCE(g.last_played_at, '') DESC,
                    g.sort_title ASC
                LIMIT ?1
                "#,
            )
            .bind(safe_limit)
            .bind(account_hash)
            .fetch_all(&self.pool)
            .await?
        } else {
            let safe_limit = limit.unwrap_or(10_000).clamp(1, 50_000);
            sqlx::query(
                r#"
                SELECT
                    g.id AS game_id,
                    pg.external_id AS app_id,
                    pg.raw_title,
                    g.canonical_title,
                    EXISTS (
                        SELECT 1 FROM installations i
                        WHERE i.provider_game_id = pg.id AND i.install_state = 'installed'
                    ) AS is_installed
                FROM active_provider_games pg
                JOIN games g ON g.id = pg.game_id
                WHERE pg.provider_id = 'steam'
                  AND pg.entitlement_type != 'former_subscription'
                  AND g.is_hidden = 0
                ORDER BY
                    CASE WHEN g.total_playtime_seconds > 0 THEN 0 ELSE 1 END ASC,
                    g.total_playtime_seconds DESC,
                    is_installed DESC,
                    COALESCE(g.last_played_at, '') DESC,
                    g.sort_title ASC
                LIMIT ?1
                "#,
            )
            .bind(safe_limit)
            .fetch_all(&self.pool)
            .await?
        };

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let title: String = r.try_get("raw_title")?;
            if crate::extras::is_extra(&title) {
                continue;
            }
            list.push((
                Uuid::parse_str(&r.try_get::<String, _>("game_id")?)?,
                r.try_get("app_id")?,
                title,
            ));
        }
        Ok(list)
    }

    /// Lists all non-hidden GOG games `(game_id, product_id, canonical_title)` for GOG OAuth achievement sync.
    pub async fn list_gog_games_for_achievement_sync(
        &self,
    ) -> Result<Vec<(Uuid, String, String)>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT g.id AS game_id, pg.external_id AS product_id, g.canonical_title
            FROM active_provider_games pg
            JOIN games g ON g.id = pg.game_id
            WHERE pg.provider_id = 'gog'
              AND pg.entitlement_type != 'former_subscription'
              AND g.is_hidden = 0
            ORDER BY g.total_playtime_seconds DESC, g.sort_title ASC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push((
                Uuid::parse_str(&r.try_get::<String, _>("game_id")?)?,
                r.try_get("product_id")?,
                r.try_get("canonical_title")?,
            ));
        }
        Ok(list)
    }

    /// Lists all Hydra local games `(game_id, external_id, source_metadata_json)` for reading
    /// local Hydra achievements strictly under `ThirdPartyHydra`.
    pub async fn list_hydra_games_for_achievement_sync(
        &self,
    ) -> Result<Vec<(Uuid, String, Option<String>)>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT g.id AS game_id, pg.external_id, pg.source_metadata_json
            FROM active_provider_games pg
            JOIN games g ON g.id = pg.game_id
            WHERE pg.provider_id = 'hydra'
              AND g.is_hidden = 0
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push((
                Uuid::parse_str(&r.try_get::<String, _>("game_id")?)?,
                r.try_get("external_id")?,
                r.try_get("source_metadata_json")?,
            ));
        }
        Ok(list)
    }

    pub async fn get_steam_app_id_for_game(
        &self,
        game_id: Uuid,
    ) -> Result<Option<String>, DatabaseError> {
        let rows: Vec<(String, String)> = sqlx::query_as(
            "SELECT external_id,raw_title FROM active_provider_games WHERE game_id = ?1 AND provider_id = 'steam' ORDER BY id",
        )
        .bind(game_id.to_string())
        .fetch_all(&self.pool)
        .await?;
        let app_id = rows
            .into_iter()
            .find_map(|(id, title)| (!crate::extras::is_extra(&title)).then_some(id));
        Ok(app_id)
    }

    /// Idempotently upserts a batch of achievements inside a single SQLite transaction.
    /// Returns the count processed, including unchanged rows skipped by the conflict predicate.
    /// Official Steam API records take precedence over older Galaxy cache records when updating.
    pub async fn upsert_achievements_batch(
        &self,
        items: &[UpsertAchievementRecord],
    ) -> Result<usize, DatabaseError> {
        if items.is_empty() {
            return Ok(0);
        }

        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let mut tx = self.begin_write().await?;
        let mut count = 0usize;

        for item in items {
            let new_id = Uuid::new_v4().to_string();
            let unlocked_at_str = item.unlocked_at.map(|dt| dt.to_rfc3339());
            sqlx::query(
                r#"
                INSERT INTO achievements (
                    id, game_id, provider_id, external_game_id, api_key, name, description,
                    icon_unlocked_url, icon_locked_url, is_hidden, is_unlocked, unlocked_at,
                    rarity_percent, source, updated_at
                )
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
                ON CONFLICT(game_id, provider_id, api_key) DO UPDATE SET
                    name = CASE WHEN excluded.name != '' THEN excluded.name ELSE achievements.name END,
                    description = COALESCE(NULLIF(excluded.description, ''), achievements.description),
                    icon_unlocked_url = COALESCE(NULLIF(excluded.icon_unlocked_url, ''), achievements.icon_unlocked_url),
                    icon_locked_url = COALESCE(NULLIF(excluded.icon_locked_url, ''), achievements.icon_locked_url),
                    is_hidden = excluded.is_hidden,
                    is_unlocked = MAX(achievements.is_unlocked, excluded.is_unlocked),
                    unlocked_at = COALESCE(excluded.unlocked_at, achievements.unlocked_at),
                    rarity_percent = COALESCE(excluded.rarity_percent, achievements.rarity_percent),
                    source = CASE
                        WHEN achievements.source IN ('official_steam', 'official_gog', 'official_xbox_cache')
                             AND excluded.source = 'official_galaxy_cache'
                            THEN achievements.source
                        ELSE excluded.source
                    END,
                    updated_at = excluded.updated_at
                WHERE (excluded.name != '' AND excluded.name IS NOT achievements.name)
                   OR (NULLIF(excluded.description, '') IS NOT NULL AND excluded.description IS NOT achievements.description)
                   OR (NULLIF(excluded.icon_unlocked_url, '') IS NOT NULL AND excluded.icon_unlocked_url IS NOT achievements.icon_unlocked_url)
                   OR (NULLIF(excluded.icon_locked_url, '') IS NOT NULL AND excluded.icon_locked_url IS NOT achievements.icon_locked_url)
                   OR excluded.is_hidden != achievements.is_hidden
                   OR excluded.is_unlocked > achievements.is_unlocked
                   OR (excluded.unlocked_at IS NOT NULL AND excluded.unlocked_at IS NOT achievements.unlocked_at)
                   OR (excluded.rarity_percent IS NOT NULL AND excluded.rarity_percent IS NOT achievements.rarity_percent)
                   OR (excluded.source != achievements.source AND NOT (
                       excluded.source = 'official_galaxy_cache' AND achievements.source IN ('official_steam','official_gog','official_xbox_cache')))
                "#,
            )
            .bind(&new_id)
            .bind(item.game_id.to_string())
            .bind(&item.provider_id)
            .bind(&item.external_game_id)
            .bind(&item.api_key)
            .bind(&item.name)
            .bind(&item.description)
            .bind(&item.icon_unlocked_url)
            .bind(&item.icon_locked_url)
            .bind(i64::from(item.is_hidden))
            .bind(i64::from(item.is_unlocked))
            .bind(&unlocked_at_str)
            .bind(item.rarity_percent)
            .bind(item.source.as_str())
            .bind(&now)
            .execute(&mut *tx)
            .await?;
            count += 1;
        }

        tx.commit().await?;
        Ok(count)
    }

    /// Returns per-game achievements. Enforces the honesty rule: `completion_percent` is `None`
    /// whenever `total_count == 0` (never fakes 0% for unknown/unavailable data).
    pub async fn list_game_achievements(
        &self,
        game_id: Uuid,
    ) -> Result<GameAchievementSummary, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT *
            FROM achievements
            WHERE game_id = ?1
            ORDER BY
                is_unlocked DESC,
                CASE WHEN unlocked_at IS NULL THEN 1 ELSE 0 END ASC,
                unlocked_at DESC,
                CASE WHEN rarity_percent IS NULL THEN 1 ELSE 0 END ASC,
                rarity_percent ASC,
                name ASC
            "#,
        )
        .bind(game_id.to_string())
        .fetch_all(&self.pool)
        .await?;

        let mut achievements = Vec::with_capacity(rows.len());
        let mut unlocked_count = 0i64;
        let mut primary_source: Option<AchievementSource> = None;

        for row in rows {
            let view = Self::map_achievement_row(&row)?;
            if view.is_unlocked {
                unlocked_count += 1;
            }
            if primary_source.is_none()
                || matches!(
                    view.source,
                    AchievementSource::OfficialSteam
                        | AchievementSource::OfficialGog
                        | AchievementSource::OfficialXboxCache
                )
            {
                primary_source = Some(view.source);
            }
            achievements.push(view);
        }

        let total_count = achievements.len() as i64;
        let completion_percent = if total_count > 0 {
            Some(((unlocked_count as f64) / (total_count as f64)) * 100.0)
        } else {
            None
        };

        Ok(GameAchievementSummary {
            game_id,
            total_count,
            unlocked_count,
            completion_percent,
            primary_source,
            achievements,
        })
    }

    /// Returns the universal achievements dashboard across all synced games, optionally filtered by provider.
    pub async fn get_achievements_overview(
        &self,
        provider_filter: Option<&str>,
    ) -> Result<AchievementsOverview, DatabaseError> {
        let filter_clean = provider_filter
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "all")
            .map(str::to_lowercase);

        // Per-game rollup (only games that actually have known achievement rows — never fake 0%)
        let rollup_rows = if let Some(ref provider) = filter_clean {
            sqlx::query(
                r#"
                SELECT
                    a.game_id,
                    g.canonical_title,
                    a.provider_id,
                    g.cover_cache_path,
                    COUNT(*) AS total_count,
                    SUM(a.is_unlocked) AS unlocked_count,
                    MAX(a.source) AS source,
                    MAX(CASE WHEN a.is_unlocked = 1 THEN a.unlocked_at ELSE NULL END) AS last_unlocked_at,
                    g.total_playtime_seconds
                FROM achievements a
                JOIN games g ON g.id = a.game_id
                WHERE g.is_hidden = 0 AND g.game_kind != 'software' AND g.is_removed_from_launcher = 0 AND a.provider_id = ?1
                GROUP BY a.game_id, a.provider_id
                ORDER BY
                    (CAST(SUM(a.is_unlocked) AS REAL) / COUNT(*)) DESC,
                    SUM(a.is_unlocked) DESC,
                    g.sort_title ASC
                "#,
            )
            .bind(provider)
            .fetch_all(&self.pool)
            .await?
        } else {
            sqlx::query(
                r#"
                SELECT
                    a.game_id,
                    g.canonical_title,
                    a.provider_id,
                    g.cover_cache_path,
                    COUNT(*) AS total_count,
                    SUM(a.is_unlocked) AS unlocked_count,
                    MAX(a.source) AS source,
                    MAX(CASE WHEN a.is_unlocked = 1 THEN a.unlocked_at ELSE NULL END) AS last_unlocked_at,
                    g.total_playtime_seconds
                FROM achievements a
                JOIN games g ON g.id = a.game_id
                WHERE g.is_hidden = 0 AND g.game_kind != 'software' AND g.is_removed_from_launcher = 0
                GROUP BY a.game_id, a.provider_id
                ORDER BY
                    (CAST(SUM(a.is_unlocked) AS REAL) / COUNT(*)) DESC,
                    SUM(a.is_unlocked) DESC,
                    g.sort_title ASC
                "#,
            )
            .fetch_all(&self.pool)
            .await?
        };

        let mut by_game: Vec<GameAchievementRollup> = Vec::with_capacity(rollup_rows.len());
        let mut total_achievements = 0i64;
        let mut unlocked_achievements = 0i64;
        let mut perfect_games_count = 0i64;
        let mut unique_games = std::collections::HashSet::new();

        for r in rollup_rows {
            let game_id = Uuid::parse_str(&r.try_get::<String, _>("game_id")?)?;
            let total_count: i64 = r.try_get("total_count")?;
            let unlocked_count: i64 = r.try_get("unlocked_count")?;
            if total_count <= 0 {
                continue;
            }
            // Deduplicate per canonical game across providers (rows are already sorted by
            // highest completion_percent & unlocked_count first) so a game never appears twice.
            if !unique_games.insert(game_id) {
                continue;
            }
            total_achievements += total_count;
            unlocked_achievements += unlocked_count;
            let is_perfect = unlocked_count == total_count;
            if is_perfect {
                perfect_games_count += 1;
            }
            let completion_percent = ((unlocked_count as f64) / (total_count as f64)) * 100.0;
            let source = AchievementSource::from_db(&r.try_get::<String, _>("source")?);
            let completed_at = if is_perfect {
                r.try_get::<Option<String>, _>("last_unlocked_at")?
                    .as_deref()
                    .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                    .map(|dt| dt.with_timezone(&Utc))
            } else {
                None
            };
            let total_playtime_seconds: i64 = r.try_get("total_playtime_seconds").unwrap_or(0);

            by_game.push(GameAchievementRollup {
                game_id,
                canonical_title: r.try_get("canonical_title")?,
                provider_id: r.try_get("provider_id")?,
                cover_cache_path: r.try_get("cover_cache_path")?,
                unlocked_count,
                total_count,
                completion_percent,
                source,
                completed_at,
                total_playtime_seconds,
            });
        }

        let rare_unlocked_count: i64 = if let Some(ref provider) = filter_clean {
            sqlx::query_scalar(
                r#"
                SELECT COUNT(*)
                FROM achievements a
                JOIN games g ON g.id = a.game_id
                WHERE g.is_hidden = 0 AND g.game_kind != 'software'
                  AND g.is_removed_from_launcher = 0
                  AND a.provider_id = ?1
                  AND a.is_unlocked = 1
                  AND a.rarity_percent IS NOT NULL
                  AND a.rarity_percent > 0.0
                  AND a.rarity_percent <= 10.0
                "#,
            )
            .bind(provider)
            .fetch_one(&self.pool)
            .await?
        } else {
            sqlx::query_scalar(
                r#"
                SELECT COUNT(*)
                FROM achievements a
                JOIN games g ON g.id = a.game_id
                WHERE g.is_hidden = 0 AND g.game_kind != 'software'
                  AND g.is_removed_from_launcher = 0
                  AND a.is_unlocked = 1
                  AND a.rarity_percent IS NOT NULL
                  AND a.rarity_percent > 0.0
                  AND a.rarity_percent <= 10.0
                "#,
            )
            .fetch_one(&self.pool)
            .await?
        };

        let recent_rows = if let Some(ref provider) = filter_clean {
            sqlx::query(
                r#"
                SELECT a.*, g.canonical_title AS game_title, g.cover_cache_path
                FROM achievements a
                JOIN games g ON g.id = a.game_id
                WHERE g.is_hidden = 0 AND g.game_kind != 'software' AND g.is_removed_from_launcher = 0 AND a.is_unlocked = 1 AND a.provider_id = ?1
                ORDER BY
                    CASE WHEN a.unlocked_at IS NULL THEN 1 ELSE 0 END ASC,
                    a.unlocked_at DESC,
                    a.updated_at DESC
                LIMIT 40
                "#,
            )
            .bind(provider)
            .fetch_all(&self.pool)
            .await?
        } else {
            sqlx::query(
                r#"
                SELECT a.*, g.canonical_title AS game_title, g.cover_cache_path
                FROM achievements a
                JOIN games g ON g.id = a.game_id
                WHERE g.is_hidden = 0 AND g.game_kind != 'software' AND g.is_removed_from_launcher = 0 AND a.is_unlocked = 1
                ORDER BY
                    CASE WHEN a.unlocked_at IS NULL THEN 1 ELSE 0 END ASC,
                    a.unlocked_at DESC,
                    a.updated_at DESC
                LIMIT 40
                "#,
            )
            .fetch_all(&self.pool)
            .await?
        };

        let mut recent_unlocked = Vec::with_capacity(recent_rows.len());
        for row in recent_rows {
            let achievement = Self::map_achievement_row(&row)?;
            recent_unlocked.push(RecentAchievementItem {
                game_id: achievement.game_id,
                game_title: row.try_get("game_title")?,
                provider_id: achievement.provider_id.clone(),
                cover_cache_path: row.try_get("cover_cache_path")?,
                achievement,
            });
        }

        Ok(AchievementsOverview {
            games_with_achievements: unique_games.len() as i64,
            total_achievements,
            unlocked_achievements,
            perfect_games_count,
            rare_unlocked_count,
            recent_unlocked,
            by_game,
        })
    }

    fn map_achievement_row(
        row: &sqlx::sqlite::SqliteRow,
    ) -> Result<AchievementView, DatabaseError> {
        let unlocked_at = row
            .try_get::<Option<String>, _>("unlocked_at")?
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));

        Ok(AchievementView {
            id: Uuid::parse_str(&row.try_get::<String, _>("id")?)?,
            game_id: Uuid::parse_str(&row.try_get::<String, _>("game_id")?)?,
            provider_id: row.try_get("provider_id")?,
            api_key: row.try_get("api_key")?,
            name: row.try_get("name")?,
            description: row.try_get("description")?,
            icon_unlocked_url: row.try_get("icon_unlocked_url")?,
            icon_locked_url: row.try_get("icon_locked_url")?,
            is_hidden: row.try_get::<i64, _>("is_hidden")? != 0,
            is_unlocked: row.try_get::<i64, _>("is_unlocked")? != 0,
            unlocked_at,
            rarity_percent: row.try_get("rarity_percent")?,
            source: AchievementSource::from_db(&row.try_get::<String, _>("source")?),
        })
    }

    /// Lists installed games and optional process names for the passive Session Monitor.
    pub async fn list_installations_for_session_monitor(
        &self,
    ) -> Result<Vec<MonitoredInstallation>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT
                g.id AS game_id,
                i.id AS installation_id,
                g.canonical_title,
                pg.provider_id,
                i.install_path,
                i.normalized_path,
                (
                    SELECT lt.monitor_process_name
                    FROM launch_targets lt
                    WHERE lt.installation_id = i.id
                      AND lt.monitor_process_name IS NOT NULL
                      AND lt.monitor_process_name != ''
                    ORDER BY lt.is_default DESC
                    LIMIT 1
                ) AS monitor_process_name
            FROM installations i
            JOIN active_provider_games pg ON pg.id = i.provider_game_id
            JOIN games g ON g.id = pg.game_id
            WHERE i.install_state = 'installed' AND g.is_hidden = 0 AND g.is_removed_from_launcher = 0
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push(MonitoredInstallation {
                game_id: Uuid::parse_str(&r.try_get::<String, _>("game_id")?)?,
                installation_id: Uuid::parse_str(&r.try_get::<String, _>("installation_id")?)?,
                canonical_title: r.try_get("canonical_title")?,
                provider_id: r.try_get("provider_id")?,
                install_path: r.try_get("install_path")?,
                normalized_path: r.try_get("normalized_path")?,
                monitor_process_name: r.try_get("monitor_process_name")?,
            });
        }
        Ok(list)
    }

    /// Starts a new active play session and updates `games.last_played_at`.
    pub async fn start_play_session(
        &self,
        game_id: Uuid,
        installation_id: Option<Uuid>,
        provider_id: &str,
        exe_name: Option<&str>,
        pid: Option<u32>,
    ) -> Result<Uuid, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let session_id = Uuid::new_v4();
        let now = Utc::now().to_rfc3339();
        let game_id_str = game_id.to_string();

        let mut tx = self.begin_write().await?;
        sqlx::query(
            r#"
            INSERT INTO play_sessions (
                id, game_id, installation_id, provider_id, exe_name, pid,
                started_at, ended_at, last_checkpoint_at, duration_seconds, status, created_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?7, 0, 'active', ?7)
            "#,
        )
        .bind(session_id.to_string())
        .bind(&game_id_str)
        .bind(installation_id.map(|u| u.to_string()))
        .bind(provider_id)
        .bind(exe_name)
        .bind(pid.map(i64::from))
        .bind(&now)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            UPDATE games
            SET last_played_at = ?1,
                backlog_status = CASE WHEN backlog_status = 'never_played' THEN 'playing' ELSE backlog_status END,
                updated_at = ?1
            WHERE id = ?2
            "#,
        )
        .bind(&now)
        .bind(&game_id_str)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
        Ok(session_id)
    }

    /// Periodically checkpoints an active play session so crash recovery preserves elapsed time.
    pub async fn checkpoint_play_session(
        &self,
        session_id: Uuid,
        duration_seconds: i64,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let safe_secs = duration_seconds.max(0);
        let mut tx = self.begin_write().await?;

        let game_id_opt: Option<String> = sqlx::query_scalar(
            "SELECT game_id FROM play_sessions WHERE id = ?1 AND status = 'active'",
        )
        .bind(session_id.to_string())
        .fetch_optional(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            UPDATE play_sessions
            SET duration_seconds = MAX(duration_seconds, ?1),
                last_checkpoint_at = ?2
            WHERE id = ?3 AND status = 'active'
            "#,
        )
        .bind(safe_secs)
        .bind(&now)
        .bind(session_id.to_string())
        .execute(&mut *tx)
        .await?;

        if let Some(game_id_str) = game_id_opt {
            Self::recalculate_game_playtime_tx(&mut tx, &game_id_str, &now).await?;
        }

        tx.commit().await?;
        Ok(())
    }

    /// Marks an active play session as completed and reconciles game total playtime.
    pub async fn finish_play_session(
        &self,
        session_id: Uuid,
        duration_seconds: i64,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let safe_secs = duration_seconds.max(0);
        let mut tx = self.begin_write().await?;

        let game_id_opt: Option<String> = sqlx::query_scalar(
            "SELECT game_id FROM play_sessions WHERE id = ?1 AND status = 'active'",
        )
        .bind(session_id.to_string())
        .fetch_optional(&mut *tx)
        .await?;

        sqlx::query(
            r#"
            UPDATE play_sessions
            SET duration_seconds = MAX(duration_seconds, ?1),
                ended_at = ?2,
                last_checkpoint_at = ?2,
                status = 'completed'
            WHERE id = ?3 AND status = 'active'
            "#,
        )
        .bind(safe_secs)
        .bind(&now)
        .bind(session_id.to_string())
        .execute(&mut *tx)
        .await?;

        if let Some(game_id_str) = game_id_opt {
            sqlx::query("UPDATE games SET last_played_at = ?1, updated_at = ?1 WHERE id = ?2")
                .bind(&now)
                .bind(&game_id_str)
                .execute(&mut *tx)
                .await?;
            Self::recalculate_game_playtime_tx(&mut tx, &game_id_str, &now).await?;
        }

        tx.commit().await?;
        Ok(())
    }

    /// Recovers any leftover `status = 'active'` sessions from an unexpected app/PC shutdown.
    pub async fn recover_orphaned_sessions(&self) -> Result<usize, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let mut tx = self.begin_write().await?;

        let rows = sqlx::query(
            "SELECT id, game_id, last_checkpoint_at FROM play_sessions WHERE status = 'active'",
        )
        .fetch_all(&mut *tx)
        .await?;

        if rows.is_empty() {
            return Ok(0);
        }

        let mut affected_games = std::collections::HashSet::new();
        for row in &rows {
            let id: String = row.try_get("id")?;
            let game_id: String = row.try_get("game_id")?;
            let last_ckpt: String = row.try_get("last_checkpoint_at")?;

            sqlx::query(
                r#"
                UPDATE play_sessions
                SET status = 'recovered',
                    ended_at = COALESCE(ended_at, ?1)
                WHERE id = ?2
                "#,
            )
            .bind(&last_ckpt)
            .bind(&id)
            .execute(&mut *tx)
            .await?;

            affected_games.insert(game_id);
        }

        for game_id_str in affected_games {
            Self::recalculate_game_playtime_tx(&mut tx, &game_id_str, &now).await?;
        }

        tx.commit().await?;
        Ok(rows.len())
    }

    pub async fn get_active_play_session(&self) -> Result<Option<PlaySessionView>, DatabaseError> {
        let row = sqlx::query(
            r#"
            SELECT ps.*, g.canonical_title AS game_title
            FROM play_sessions ps
            JOIN games g ON g.id = ps.game_id
            WHERE ps.status = 'active'
            ORDER BY ps.started_at DESC
            LIMIT 1
            "#,
        )
        .fetch_optional(&self.pool)
        .await?;

        match row {
            Some(r) => Ok(Some(Self::map_play_session_row(&r)?)),
            None => Ok(None),
        }
    }

    pub async fn list_recent_play_sessions(
        &self,
        limit: i64,
    ) -> Result<Vec<PlaySessionView>, DatabaseError> {
        let safe_limit = limit.clamp(1, 100);
        let rows = sqlx::query(
            r#"
            SELECT ps.*, g.canonical_title AS game_title
            FROM play_sessions ps
            JOIN games g ON g.id = ps.game_id
            WHERE g.game_kind != 'software'
            ORDER BY ps.started_at DESC
            LIMIT ?1
            "#,
        )
        .bind(safe_limit)
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for row in rows {
            list.push(Self::map_play_session_row(&row)?);
        }
        Ok(list)
    }

    fn map_play_session_row(
        row: &sqlx::sqlite::SqliteRow,
    ) -> Result<PlaySessionView, DatabaseError> {
        let started_raw: String = row.try_get("started_at")?;
        let started_at = DateTime::parse_from_rfc3339(&started_raw)
            .map(|dt| dt.with_timezone(&Utc))
            .unwrap_or_else(|_| Utc::now());
        let ended_at = row
            .try_get::<Option<String>, _>("ended_at")?
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));

        Ok(PlaySessionView {
            id: Uuid::parse_str(&row.try_get::<String, _>("id")?)?,
            game_id: Uuid::parse_str(&row.try_get::<String, _>("game_id")?)?,
            game_title: row.try_get("game_title")?,
            provider_id: row.try_get("provider_id")?,
            exe_name: row.try_get("exe_name")?,
            started_at,
            ended_at,
            duration_seconds: row.try_get("duration_seconds")?,
            status: PlaySessionStatus::from_db(&row.try_get::<String, _>("status")?),
        })
    }

    /// Computes the full gamer profile & visual statistics overview for Apache ECharts.
    pub async fn get_gamer_statistics_overview(
        &self,
    ) -> Result<GamerStatisticsOverview, DatabaseError> {
        let kpi_row = sqlx::query(
            r#"
            SELECT
                COUNT(*) AS total_owned_games,
                SUM(CASE WHEN EXISTS (
                    SELECT 1 FROM installations i
                    JOIN provider_games pg2 ON pg2.id = i.provider_game_id
                    WHERE pg2.game_id = g.id AND i.install_state = 'installed'
                ) THEN 1 ELSE 0 END) AS installed_games,
                SUM(CASE WHEN g.total_playtime_seconds > 0 THEN 1 ELSE 0 END) AS played_games_count,
                SUM(CASE WHEN g.backlog_status IN ('completed', 'completed_100') THEN 1 ELSE 0 END) AS completed_games_count,
                COALESCE(SUM(g.total_playtime_seconds), 0) AS total_playtime_seconds
            FROM games g
            WHERE g.is_hidden = 0 AND g.game_kind != 'software'
              AND EXISTS (
                  SELECT 1 FROM provider_games pg
                  WHERE pg.game_id = g.id AND pg.entitlement_type != 'former_subscription'
              )
            "#,
        )
        .fetch_one(&self.pool)
        .await?;

        let sess_row = sqlx::query(
            "SELECT COUNT(*) AS total_sessions_count, COALESCE(SUM(duration_seconds), 0) AS nexus_tracked_seconds FROM play_sessions WHERE game_id IN (SELECT id FROM games WHERE game_kind != 'software')",
        )
        .fetch_one(&self.pool)
        .await?;

        let ach_row = sqlx::query(
            r#"
            SELECT
                COUNT(*) AS total_achievements,
                COALESCE(SUM(a.is_unlocked), 0) AS unlocked_achievements
            FROM achievements a
            JOIN games g ON g.id = a.game_id
            WHERE g.is_hidden = 0 AND g.game_kind != 'software'
            "#,
        )
        .fetch_one(&self.pool)
        .await?;

        let perfect_games_count: i64 = sqlx::query_scalar(
            r#"
            SELECT COUNT(*)
            FROM (
                SELECT a.game_id
                FROM achievements a
                JOIN games g ON g.id = a.game_id
                WHERE g.is_hidden = 0 AND g.game_kind != 'software'
                GROUP BY a.game_id, a.provider_id
                HAVING COUNT(*) > 0 AND SUM(a.is_unlocked) = COUNT(*)
            )
            "#,
        )
        .fetch_one(&self.pool)
        .await?;

        let top_rows = sqlx::query(
            r#"
            SELECT
                g.id AS game_id,
                g.canonical_title,
                COALESCE(
                    g.preferred_provider_id,
                    (SELECT pg.provider_id FROM provider_games pg WHERE pg.game_id = g.id ORDER BY pg.created_at ASC LIMIT 1)
                ) AS primary_provider_id,
                g.total_playtime_seconds,
                COALESCE((SELECT SUM(ps.duration_seconds) FROM play_sessions ps WHERE ps.game_id = g.id), 0) AS nexus_tracked_seconds,
                COALESCE((
                    SELECT SUM(max_secs) FROM (
                        SELECT MAX(ps2.playtime_seconds) AS max_secs
                        FROM playtime_snapshots ps2
                        WHERE ps2.game_id = g.id
                        GROUP BY ps2.provider_game_id
                    )
                ), 0) AS official_playtime_seconds,
                g.cover_cache_path
            FROM games g
            WHERE g.is_hidden = 0 AND g.game_kind != 'software'
              AND g.total_playtime_seconds > 0
              AND EXISTS (
                  SELECT 1 FROM provider_games pg
                  WHERE pg.game_id = g.id AND pg.entitlement_type != 'former_subscription'
              )
            ORDER BY g.total_playtime_seconds DESC, g.sort_title ASC
            LIMIT 10
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut top_played_games = Vec::with_capacity(top_rows.len());
        for r in top_rows {
            top_played_games.push(TopPlayedGameItem {
                game_id: Uuid::parse_str(&r.try_get::<String, _>("game_id")?)?,
                canonical_title: r.try_get("canonical_title")?,
                primary_provider_id: r.try_get("primary_provider_id")?,
                total_playtime_seconds: r.try_get("total_playtime_seconds")?,
                nexus_tracked_seconds: r.try_get("nexus_tracked_seconds")?,
                official_playtime_seconds: r.try_get("official_playtime_seconds")?,
                cover_cache_path: r.try_get("cover_cache_path")?,
            });
        }

        let platform_rows = sqlx::query(
            r#"
            SELECT
                pg.provider_id,
                COUNT(DISTINCT pg.game_id) AS games_count,
                COUNT(DISTINCT CASE WHEN EXISTS (
                    SELECT 1 FROM installations i
                    WHERE i.provider_game_id = pg.id AND i.install_state = 'installed'
                ) THEN pg.game_id END) AS installed_count,
                COALESCE(SUM(COALESCE((
                    SELECT MAX(ps.playtime_seconds) FROM playtime_snapshots ps WHERE ps.provider_game_id = pg.id
                ), 0) + COALESCE((
                    SELECT SUM(s.duration_seconds) FROM play_sessions s
                    WHERE s.game_id = pg.game_id AND s.provider_id = pg.provider_id
                      AND (
                          NOT EXISTS (SELECT 1 FROM playtime_snapshots ps3 WHERE ps3.provider_game_id = pg.id)
                          OR s.started_at > (SELECT MAX(ps4.captured_at) FROM playtime_snapshots ps4 WHERE ps4.provider_game_id = pg.id)
                      )
                ), 0)), 0) AS playtime_seconds
            FROM provider_games pg
            JOIN games g ON g.id = pg.game_id
            WHERE g.is_hidden = 0 AND g.game_kind != 'software' AND pg.entitlement_type != 'former_subscription'
            GROUP BY pg.provider_id
            ORDER BY games_count DESC, pg.provider_id ASC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut platform_breakdown = Vec::with_capacity(platform_rows.len());
        for r in platform_rows {
            platform_breakdown.push(PlatformStatItem {
                provider_id: r.try_get("provider_id")?,
                games_count: r.try_get("games_count")?,
                installed_count: r.try_get("installed_count")?,
                playtime_seconds: r.try_get("playtime_seconds")?,
            });
        }

        let backlog_rows = sqlx::query(
            r#"
            SELECT g.backlog_status, COUNT(*) AS count
            FROM games g
            WHERE g.is_hidden = 0 AND g.game_kind != 'software'
              AND EXISTS (
                  SELECT 1 FROM provider_games pg
                  WHERE pg.game_id = g.id AND pg.entitlement_type != 'former_subscription'
              )
            GROUP BY g.backlog_status
            ORDER BY count DESC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut backlog_breakdown = Vec::with_capacity(backlog_rows.len());
        for r in backlog_rows {
            backlog_breakdown.push(BacklogStatItem {
                status: BacklogStatus::from_db(&r.try_get::<String, _>("backlog_status")?),
                count: r.try_get("count")?,
            });
        }

        let recent_sessions = self.list_recent_play_sessions(25).await?;
        let active_session = match self.get_active_play_session().await? {
            Some(session)
                if self.get_game_detail(session.game_id).await?.game_kind != GameKind::Software =>
            {
                Some(session)
            }
            _ => None,
        };

        let week_cutoff = (Utc::now() - chrono::Duration::days(7)).to_rfc3339();
        let weekly_agg_row = sqlx::query(
            r#"
            SELECT
                COUNT(*) AS weekly_sessions_count,
                COALESCE(SUM(duration_seconds), 0) AS weekly_total_seconds
            FROM play_sessions
            WHERE started_at >= ?1 AND game_id IN (SELECT id FROM games WHERE game_kind != 'software')
            "#,
        )
        .bind(&week_cutoff)
        .fetch_one(&self.pool)
        .await?;

        let weekly_rows = sqlx::query(
            r#"
            SELECT
                g.id AS game_id,
                g.canonical_title,
                COALESCE(
                    g.preferred_provider_id,
                    (SELECT pg.provider_id FROM provider_games pg WHERE pg.game_id = g.id ORDER BY pg.created_at ASC LIMIT 1)
                ) AS primary_provider_id,
                COALESCE((
                    SELECT SUM(ps.duration_seconds)
                    FROM play_sessions ps
                    WHERE ps.game_id = g.id AND ps.started_at >= ?1
                ), 0) AS weekly_playtime_seconds,
                COALESCE((
                    SELECT COUNT(*)
                    FROM play_sessions ps
                    WHERE ps.game_id = g.id AND ps.started_at >= ?1
                ), 0) AS weekly_sessions_count,
                g.total_playtime_seconds,
                g.last_played_at,
                g.cover_cache_path
            FROM games g
            WHERE g.is_hidden = 0 AND g.game_kind != 'software'
              AND COALESCE(g.is_removed_from_launcher, 0) = 0
              AND EXISTS (
                  SELECT 1 FROM provider_games pg
                  WHERE pg.game_id = g.id AND pg.entitlement_type != 'former_subscription'
              )
              AND (
                  EXISTS (
                      SELECT 1 FROM play_sessions ps
                      WHERE ps.game_id = g.id AND ps.started_at >= ?1
                  )
                  OR (g.last_played_at IS NOT NULL AND g.last_played_at >= ?1)
              )
            ORDER BY
                weekly_playtime_seconds DESC,
                weekly_sessions_count DESC,
                g.last_played_at DESC,
                g.total_playtime_seconds DESC
            LIMIT 6
            "#,
        )
        .bind(&week_cutoff)
        .fetch_all(&self.pool)
        .await?;

        let mut weekly_top_games = Vec::with_capacity(weekly_rows.len());
        for r in weekly_rows {
            let last_played_at = r
                .try_get::<Option<String>, _>("last_played_at")?
                .as_deref()
                .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                .map(|dt| dt.with_timezone(&Utc));
            weekly_top_games.push(WeeklyPlayedGameItem {
                game_id: Uuid::parse_str(&r.try_get::<String, _>("game_id")?)?,
                canonical_title: r.try_get("canonical_title")?,
                primary_provider_id: r.try_get("primary_provider_id")?,
                weekly_playtime_seconds: r.try_get("weekly_playtime_seconds")?,
                weekly_sessions_count: r.try_get("weekly_sessions_count")?,
                total_playtime_seconds: r.try_get("total_playtime_seconds")?,
                last_played_at,
                cover_cache_path: r.try_get("cover_cache_path")?,
            });
        }

        Ok(GamerStatisticsOverview {
            total_owned_games: kpi_row.try_get("total_owned_games")?,
            installed_games: kpi_row
                .try_get::<Option<i64>, _>("installed_games")?
                .unwrap_or(0),
            played_games_count: kpi_row
                .try_get::<Option<i64>, _>("played_games_count")?
                .unwrap_or(0),
            completed_games_count: kpi_row
                .try_get::<Option<i64>, _>("completed_games_count")?
                .unwrap_or(0),
            perfect_games_count,
            total_playtime_seconds: kpi_row.try_get("total_playtime_seconds")?,
            nexus_tracked_seconds: sess_row.try_get("nexus_tracked_seconds")?,
            total_sessions_count: sess_row.try_get("total_sessions_count")?,
            unlocked_achievements: ach_row.try_get("unlocked_achievements")?,
            total_achievements: ach_row.try_get("total_achievements")?,
            weekly_total_seconds: weekly_agg_row.try_get("weekly_total_seconds")?,
            weekly_sessions_count: weekly_agg_row.try_get("weekly_sessions_count")?,
            weekly_top_games,
            top_played_games,
            platform_breakdown,
            backlog_breakdown,
            recent_sessions,
            active_session,
        })
    }

    // -------------------------------------------------------------------------
    // Classics, Emulators, ROM Folders, Local Save Backups & Local Launch Edits
    // -------------------------------------------------------------------------

    /// Ensures the internal `"classics"` provider row exists so emulated games & RetroAchievements
    /// satisfy foreign-key constraints without appearing as a broken storefront.
    pub async fn ensure_classics_provider(&self) -> Result<(), DatabaseError> {
        let now = Utc::now().to_rfc3339();
        let _write_guard = self.write_lock.lock().await;
        sqlx::query(
            r#"
            INSERT INTO providers (
                id, display_name, category, adapter_version,
                implementation_status, validation_status, is_enabled, client_detected, updated_at
            )
            VALUES ('classics', 'Classics & Emuladores', 'specialized', '0.4.0', 'implemented', 'validated_with_real_data', 1, 1, ?1)
            ON CONFLICT(id) DO UPDATE SET
                display_name = excluded.display_name,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(&now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Ensures the internal `"recomps"` provider row exists for user-added native PC recomps & ports.
    pub async fn ensure_recomps_provider(&self) -> Result<(), DatabaseError> {
        let now = Utc::now().to_rfc3339();
        let _write_guard = self.write_lock.lock().await;
        sqlx::query(
            r#"
            INSERT INTO providers (
                id, display_name, category, adapter_version,
                implementation_status, validation_status, is_enabled, client_detected, updated_at
            )
            VALUES ('recomps', 'Recomps & Portes Nativos', 'specialized', '0.4.0', 'implemented', 'validated_with_real_data', 1, 1, ?1)
            ON CONFLICT(id) DO UPDATE SET
                display_name = excluded.display_name,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(&now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Deletes a user-added Recomp entry from SQLite (never touches files on disk; refuses
    /// to delete commercial storefront entries).
    pub async fn delete_recomp_game(&self, game_id: Uuid) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let id_str = game_id.to_string();
        let providers: Vec<String> =
            sqlx::query_scalar("SELECT provider_id FROM provider_games WHERE game_id = ?1")
                .bind(&id_str)
                .fetch_all(&self.pool)
                .await?;
        if providers.is_empty() || !providers.iter().all(|p| p == "recomps") {
            return Err(DatabaseError::NotFound {
                entity: "recomp_game",
                id: id_str,
            });
        }
        let mut tx = self.begin_write().await?;
        sqlx::query("DELETE FROM games_fts WHERE game_id = ?1")
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM games WHERE id = ?1")
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn upsert_emulator(
        &self,
        id: &str,
        display_name: &str,
        detected_exe_path: Option<&str>,
        user_data_dir: Option<&str>,
        supported_systems: &[String],
        default_args: &[String],
        is_detected: bool,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let systems_json = serde_json::to_string(supported_systems)?;
        let args_json = serde_json::to_string(default_args)?;
        sqlx::query(
            r#"
            INSERT INTO emulators (
                id, display_name, exe_path, user_data_dir,
                supported_systems_json, default_args_json, is_detected, updated_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            ON CONFLICT(id) DO UPDATE SET
                display_name = excluded.display_name,
                exe_path = COALESCE(emulators.exe_path, excluded.exe_path),
                user_data_dir = COALESCE(excluded.user_data_dir, emulators.user_data_dir),
                supported_systems_json = excluded.supported_systems_json,
                default_args_json = excluded.default_args_json,
                is_detected = CASE
                    WHEN emulators.exe_path IS NOT NULL AND emulators.exe_path != '' THEN 1
                    ELSE excluded.is_detected
                END,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(id)
        .bind(display_name)
        .bind(detected_exe_path)
        .bind(user_data_dir)
        .bind(&systems_json)
        .bind(&args_json)
        .bind(i64::from(is_detected))
        .bind(&now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn set_emulator_exe_path(
        &self,
        emulator_id: &str,
        exe_path: Option<&str>,
    ) -> Result<EmulatorView, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let clean = exe_path.map(str::trim).filter(|s| !s.is_empty());
        let detected = clean.is_some();

        let res = sqlx::query(
            "UPDATE emulators SET exe_path = ?1, is_detected = MAX(is_detected, ?2), updated_at = ?3 WHERE id = ?4",
        )
        .bind(clean)
        .bind(i64::from(detected))
        .bind(&now)
        .bind(emulator_id)
        .execute(&self.pool)
        .await?;

        if res.rows_affected() == 0 {
            return Err(DatabaseError::NotFound {
                entity: "emulator",
                id: emulator_id.to_string(),
            });
        }

        drop(_write_guard);
        let list = self.list_emulators().await?;
        list.into_iter()
            .find(|e| e.id == emulator_id)
            .ok_or_else(|| DatabaseError::NotFound {
                entity: "emulator",
                id: emulator_id.to_string(),
            })
    }

    pub async fn list_emulators(&self) -> Result<Vec<EmulatorView>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT
                e.*,
                (
                    SELECT COUNT(DISTINCT pg.game_id)
                    FROM provider_games pg
                    WHERE pg.provider_id = 'classics'
                      AND pg.source_metadata_json LIKE '%"emulator_id":"' || e.id || '"%'
                ) AS roms_count
            FROM emulators e
            ORDER BY e.is_detected DESC, e.display_name ASC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let sys_raw: String = r.try_get("supported_systems_json")?;
            let args_raw: String = r.try_get("default_args_json")?;
            list.push(EmulatorView {
                id: r.try_get("id")?,
                display_name: r.try_get("display_name")?,
                exe_path: r.try_get("exe_path")?,
                user_data_dir: r.try_get("user_data_dir")?,
                supported_systems: serde_json::from_str(&sys_raw).unwrap_or_default(),
                default_args: serde_json::from_str(&args_raw).unwrap_or_default(),
                is_detected: r.try_get::<i64, _>("is_detected")? != 0,
                roms_count: r.try_get("roms_count")?,
            });
        }
        Ok(list)
    }

    pub async fn add_rom_folder(
        &self,
        input: &AddRomFolderInput,
    ) -> Result<RomFolderView, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let new_id = Uuid::new_v4().to_string();
        let exts_json = serde_json::to_string(&input.extensions)?;

        sqlx::query(
            r#"
            INSERT INTO rom_folders (
                id, emulator_id, system_code, system_name, folder_path, extensions_json, created_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(folder_path) DO UPDATE SET
                emulator_id = excluded.emulator_id,
                system_code = excluded.system_code,
                system_name = excluded.system_name,
                extensions_json = excluded.extensions_json
            "#,
        )
        .bind(&new_id)
        .bind(input.emulator_id.trim())
        .bind(input.system_code.trim())
        .bind(input.system_name.trim())
        .bind(input.folder_path.trim())
        .bind(&exts_json)
        .bind(&now)
        .execute(&self.pool)
        .await?;

        drop(_write_guard);
        let all = self.list_rom_folders().await?;
        all.into_iter()
            .find(|f| f.folder_path.eq_ignore_ascii_case(input.folder_path.trim()))
            .ok_or_else(|| DatabaseError::NotFound {
                entity: "rom_folder",
                id: input.folder_path.clone(),
            })
    }

    pub async fn remove_rom_folder(&self, folder_id: Uuid) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        sqlx::query("DELETE FROM rom_folders WHERE id = ?1")
            .bind(folder_id.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn list_rom_folders(&self) -> Result<Vec<RomFolderView>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT rf.*, e.display_name AS emulator_name
            FROM rom_folders rf
            JOIN emulators e ON e.id = rf.emulator_id
            ORDER BY rf.system_name ASC, rf.folder_path ASC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let exts_raw: String = r.try_get("extensions_json")?;
            let last_scanned_at = r
                .try_get::<Option<String>, _>("last_scanned_at")?
                .as_deref()
                .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                .map(|dt| dt.with_timezone(&Utc));
            list.push(RomFolderView {
                id: Uuid::parse_str(&r.try_get::<String, _>("id")?)?,
                emulator_id: r.try_get("emulator_id")?,
                emulator_name: r.try_get("emulator_name")?,
                system_code: r.try_get("system_code")?,
                system_name: r.try_get("system_name")?,
                folder_path: r.try_get("folder_path")?,
                extensions: serde_json::from_str(&exts_raw).unwrap_or_default(),
                last_scanned_at,
            });
        }
        Ok(list)
    }

    pub async fn mark_rom_folder_scanned(&self, folder_id: Uuid) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        sqlx::query("UPDATE rom_folders SET last_scanned_at = ?1 WHERE id = ?2")
            .bind(&now)
            .bind(folder_id.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn record_save_backup(
        &self,
        source_kind: &str,
        source_id: &str,
        source_label: &str,
        source_path: &str,
        backup_path: &str,
        file_count: i64,
        size_bytes: i64,
    ) -> Result<SaveBackupRecord, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let id = Uuid::new_v4();
        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();

        sqlx::query(
            r#"
            INSERT INTO save_backups (
                id, source_kind, source_id, source_label, source_path,
                backup_path, file_count, size_bytes, created_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            "#,
        )
        .bind(id.to_string())
        .bind(source_kind)
        .bind(source_id)
        .bind(source_label)
        .bind(source_path)
        .bind(backup_path)
        .bind(file_count)
        .bind(size_bytes)
        .bind(&now)
        .execute(&self.pool)
        .await?;

        Ok(SaveBackupRecord {
            id,
            source_kind: source_kind.to_string(),
            source_id: source_id.to_string(),
            source_label: source_label.to_string(),
            source_path: source_path.to_string(),
            backup_path: backup_path.to_string(),
            file_count,
            size_bytes,
            created_at: now_dt,
        })
    }

    pub async fn list_save_backups(
        &self,
        limit: i64,
    ) -> Result<Vec<SaveBackupRecord>, DatabaseError> {
        let safe_limit = limit.clamp(1, 100);
        let rows = sqlx::query("SELECT * FROM save_backups ORDER BY created_at DESC LIMIT ?1")
            .bind(safe_limit)
            .fetch_all(&self.pool)
            .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let created_raw: String = r.try_get("created_at")?;
            let created_at = DateTime::parse_from_rfc3339(&created_raw)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());
            list.push(SaveBackupRecord {
                id: Uuid::parse_str(&r.try_get::<String, _>("id")?)?,
                source_kind: r.try_get("source_kind")?,
                source_id: r.try_get("source_id")?,
                source_label: r.try_get("source_label")?,
                source_path: r.try_get("source_path")?,
                backup_path: r.try_get("backup_path")?,
                file_count: r.try_get("file_count")?,
                size_bytes: r.try_get("size_bytes")?,
                created_at,
            });
        }
        Ok(list)
    }

    pub async fn count_classics_games(&self) -> Result<i64, DatabaseError> {
        let count: i64 = sqlx::query_scalar(
            r#"
            SELECT COUNT(DISTINCT pg.game_id)
            FROM provider_games pg
            JOIN games g ON g.id = pg.game_id
            WHERE pg.provider_id = 'classics' AND g.is_hidden = 0 AND g.is_removed_from_launcher = 0
            "#,
        )
        .fetch_one(&self.pool)
        .await?;
        Ok(count)
    }

    pub async fn list_installed_normalized_paths(
        &self,
    ) -> Result<std::collections::HashSet<String>, DatabaseError> {
        let rows: Vec<String> = sqlx::query_scalar(
            "SELECT normalized_path FROM installations WHERE normalized_path IS NOT NULL AND normalized_path != ''",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().collect())
    }

    /// Updates executable, working directory, launch args, and monitored process name for local games
    /// (`hydra`, `manual`, or `classics`) without permitting arbitrary shell injection.
    pub async fn update_local_game_launch(
        &self,
        game_id: Uuid,
        input: &UpdateLocalLaunchInput,
    ) -> Result<GameDetail, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let id_str = game_id.to_string();
        let now = Utc::now().to_rfc3339();
        let mut tx = self.begin_write().await?;

        let pg_row = sqlx::query(
            "SELECT id, provider_id FROM provider_games WHERE game_id = ?1 AND provider_id IN ('hydra', 'manual', 'classics', 'recomps') LIMIT 1",
        )
        .bind(&id_str)
        .fetch_optional(&mut *tx)
        .await?;

        let Some(pg_row) = pg_row else {
            return Err(DatabaseError::NotFound {
                entity: "local_game",
                id: id_str,
            });
        };
        let pg_id_str: String = pg_row.try_get("id")?;

        let install_dir = Path::new(&input.executable_path)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| input.executable_path.clone());
        let normalized_dir = normalize_windows_path(&install_dir);
        let volume_root = extract_volume_root(&install_dir);

        let existing_inst: Option<String> =
            sqlx::query_scalar("SELECT id FROM installations WHERE provider_game_id = ?1 LIMIT 1")
                .bind(&pg_id_str)
                .fetch_optional(&mut *tx)
                .await?;

        let inst_id_str = if let Some(eid) = existing_inst {
            sqlx::query(
                r#"
                UPDATE installations
                SET install_path = ?1,
                    normalized_path = ?2,
                    volume_root = ?3,
                    install_state = 'installed',
                    last_verified_at = ?4,
                    updated_at = ?4
                WHERE id = ?5
                "#,
            )
            .bind(&install_dir)
            .bind(&normalized_dir)
            .bind(&volume_root)
            .bind(&now)
            .bind(&eid)
            .execute(&mut *tx)
            .await?;
            eid
        } else {
            let new_inst = Uuid::new_v4().to_string();
            sqlx::query(
                r#"
                INSERT INTO installations (
                    id, provider_game_id, install_path, normalized_path, volume_root,
                    size_bytes, install_state, discovery_source, last_verified_at, created_at, updated_at
                )
                VALUES (?1, ?2, ?3, ?4, ?5, NULL, 'installed', 'local_quick_edit', ?6, ?6, ?6)
                "#,
            )
            .bind(&new_inst)
            .bind(&pg_id_str)
            .bind(&install_dir)
            .bind(&normalized_dir)
            .bind(&volume_root)
            .bind(&now)
            .execute(&mut *tx)
            .await?;
            new_inst
        };

        // Replace default launch target for this installation
        sqlx::query("DELETE FROM launch_targets WHERE installation_id = ?1")
            .bind(&inst_id_str)
            .execute(&mut *tx)
            .await?;

        let target_id = Uuid::new_v4().to_string();
        let args_json = serde_json::to_string(&input.args)?;
        let working_dir = input
            .working_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| Some(install_dir.clone()));
        let monitor_proc = input
            .monitor_process_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                Path::new(&input.executable_path)
                    .file_name()
                    .and_then(|f| f.to_str())
                    .map(str::to_string)
            });

        sqlx::query(
            r#"
            INSERT INTO launch_targets (
                id, installation_id, target_kind, target_value, working_dir,
                allowed_args_json, monitor_process_name, is_default, created_at, updated_at
            )
            VALUES (?1, ?2, 'validated_executable', ?3, ?4, ?5, ?6, 1, ?7, ?7)
            "#,
        )
        .bind(&target_id)
        .bind(&inst_id_str)
        .bind(input.executable_path.trim())
        .bind(&working_dir)
        .bind(&args_json)
        .bind(&monitor_proc)
        .bind(&now)
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
        drop(_write_guard);
        self.get_game_detail(game_id).await
    }

    // ─── Personalized Home Shelves (4h Single Session Recommendations & Dynamic Genres) ───

    async fn compute_personalized_home_shelves(
        &self,
        all_visible: &[GameCardSummary],
    ) -> Result<(Option<BecauseYouPlayedShelf>, Vec<GenreShelf>), DatabaseError> {
        if all_visible.is_empty() {
            return Ok((None, Vec::new()));
        }

        let card_map: HashMap<Uuid, &GameCardSummary> =
            all_visible.iter().map(|c| (c.id, c)).collect();

        // Fetch lightweight metadata (genres, developer, publisher, description, title, playtime, favorite)
        let meta_rows = sqlx::query(
            r#"
            SELECT
                id, canonical_title, game_kind, genres_json, developer, publisher,
                description, total_playtime_seconds, is_favorite
            FROM games
            WHERE is_hidden = 0 AND is_removed_from_launcher = 0
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        struct GameMeta {
            id: Uuid,
            title: String,
            game_kind: String,
            genres: Vec<String>,
            genres_norm: Vec<String>,
            developer: Option<String>,
            publisher: Option<String>,
            keywords: std::collections::HashSet<String>,
            franchise_key: String,
            playtime_seconds: i64,
            is_favorite: bool,
        }

        let mut metas: Vec<GameMeta> = Vec::with_capacity(meta_rows.len());
        let mut genre_doc_freq: HashMap<String, usize> = HashMap::new();

        for r in meta_rows {
            let Ok(id) = Uuid::parse_str(&r.try_get::<String, _>("id")?) else {
                continue;
            };
            if !card_map.contains_key(&id) {
                continue;
            }
            let title: String = r.try_get("canonical_title")?;
            let game_kind: String = r.try_get("game_kind")?;
            let genres_raw: String = r.try_get("genres_json")?;
            let raw_genres: Vec<String> = serde_json::from_str(&genres_raw).unwrap_or_default();
            let mut genres = Vec::new();
            let mut genres_norm = Vec::new();
            for g in raw_genres {
                let clean = g.trim();
                if clean.is_empty() {
                    continue;
                }
                let norm = clean.to_lowercase();
                if !genres_norm.contains(&norm) {
                    *genre_doc_freq.entry(norm.clone()).or_insert(0) += 1;
                    genres.push(clean.to_string());
                    genres_norm.push(norm);
                }
            }
            let developer: Option<String> = r
                .try_get::<Option<String>, _>("developer")?
                .map(|s| s.trim().to_lowercase())
                .filter(|s| !s.is_empty());
            let publisher: Option<String> = r
                .try_get::<Option<String>, _>("publisher")?
                .map(|s| s.trim().to_lowercase())
                .filter(|s| !s.is_empty());
            let description: Option<String> = r.try_get("description")?;
            let keywords = extract_gameplay_keywords(description.as_deref(), &genres);
            let franchise_key = extract_franchise_prefix(&title);

            metas.push(GameMeta {
                id,
                title,
                game_kind,
                genres,
                genres_norm,
                developer,
                publisher,
                keywords,
                franchise_key,
                playtime_seconds: r.try_get("total_playtime_seconds")?,
                is_favorite: r.try_get::<i64, _>("is_favorite")? != 0,
            });
        }

        // Build user preference profile from actual played/favorited games
        let mut user_genre_weights: HashMap<String, f64> = HashMap::new();
        let mut user_dev_weights: HashMap<String, f64> = HashMap::new();
        let mut genre_playtime: HashMap<String, (String, i64, Vec<Uuid>)> = HashMap::new();

        for m in &metas {
            let weight = (m.playtime_seconds as f64 / 3600.0).min(80.0)
                + if m.is_favorite { 6.0 } else { 0.0 };
            if weight > 0.0 {
                for g in &m.genres_norm {
                    *user_genre_weights.entry(g.clone()).or_insert(0.0) += weight;
                }
                if let Some(ref dev) = m.developer {
                    *user_dev_weights.entry(dev.clone()).or_insert(0.0) += weight;
                }
            }
            for (raw_g, norm_g) in m.genres.iter().zip(m.genres_norm.iter()) {
                let entry = genre_playtime
                    .entry(norm_g.clone())
                    .or_insert_with(|| (raw_g.clone(), 0, Vec::new()));
                entry.1 = entry.1.saturating_add(m.playtime_seconds);
                entry.2.push(m.id);
            }
        }

        // 1. Check most recent SINGLE play_session >= 4 hours (14400 seconds)
        const FOUR_HOURS_SECS: i64 = 14_400;
        let anchor_row = sqlx::query(
            r#"
            SELECT ps.game_id, ps.duration_seconds
            FROM play_sessions ps
            JOIN games g ON g.id = ps.game_id
            WHERE ps.duration_seconds >= ?1
              AND g.is_hidden = 0
              AND g.is_removed_from_launcher = 0
            ORDER BY COALESCE(ps.ended_at, ps.last_checkpoint_at, ps.started_at) DESC
            LIMIT 1
            "#,
        )
        .bind(FOUR_HOURS_SECS)
        .fetch_optional(&self.pool)
        .await?;

        let total_docs = metas.len().max(1) as f64;
        let mut because_shelf: Option<BecauseYouPlayedShelf> = None;

        if let Some(ar) = anchor_row
            && let Ok(anchor_id) = Uuid::parse_str(&ar.try_get::<String, _>("game_id")?)
            && let Some(anchor) = metas.iter().find(|m| m.id == anchor_id)
        {
            let session_secs: i64 = ar.try_get("duration_seconds")?;
            let mut scored: Vec<(f64, Uuid)> = Vec::new();

            for cand in &metas {
                if cand.id == anchor.id {
                    continue;
                }
                let mut score = 0.0f64;

                // Inverse-frequency weighted shared genres/subgenres
                for g in &cand.genres_norm {
                    if anchor.genres_norm.contains(g) {
                        let df = *genre_doc_freq.get(g).unwrap_or(&1) as f64;
                        let idf = (total_docs / df).ln().max(0.4) + 1.0;
                        score += 3.5 * idf;
                    }
                }

                // Developer & publisher affinity
                if anchor.developer.is_some() && anchor.developer == cand.developer {
                    score += 5.5;
                }
                if anchor.publisher.is_some() && anchor.publisher == cand.publisher {
                    score += 2.0;
                }

                // Franchise / series prefix affinity
                if !anchor.franchise_key.is_empty() && anchor.franchise_key == cand.franchise_key {
                    score += 5.0;
                }

                // Thematic & mechanics overlap from real metadata descriptions
                if !anchor.keywords.is_empty() && !cand.keywords.is_empty() {
                    let shared_kw = anchor.keywords.intersection(&cand.keywords).count().min(5);
                    score += (shared_kw as f64) * 1.4;
                }

                // Same game kind / ecosystem
                if anchor.game_kind == cand.game_kind && score > 0.0 {
                    score += 1.0;
                }

                // Only recommend when genuine metadata similarity exists (never fabricate)
                if score <= 0.0 {
                    continue;
                }

                // User historical preference bonus
                let pref_bonus: f64 = cand
                    .genres_norm
                    .iter()
                    .filter_map(|g| user_genre_weights.get(g))
                    .sum::<f64>()
                    .min(20.0)
                    * 0.08;
                score += pref_bonus;

                // Prioritize unplayed or lightly explored games for discovery
                if cand.playtime_seconds == 0 {
                    score *= 1.35;
                } else if cand.playtime_seconds < 7_200 {
                    score *= 1.15;
                } else {
                    score *= 0.85;
                }

                scored.push((score, cand.id));
            }

            scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));

            let rec_games: Vec<GameCardSummary> = scored
                .into_iter()
                .take(16)
                .filter_map(|(_, gid)| card_map.get(&gid).copied().cloned())
                .collect();

            if !rec_games.is_empty() {
                let hrs = session_secs / 3600;
                let mins = (session_secs % 3600) / 60;
                because_shelf = Some(BecauseYouPlayedShelf {
                    title: format!("Porque você jogou muito {}", anchor.title),
                    subtitle: format!(
                        "Baseado na sua sessão contínua de {hrs}h {mins:02}m · priorizando títulos semelhantes ainda pouco explorados"
                    ),
                    anchor_game_id: Some(anchor.id),
                    anchor_game_title: Some(anchor.title.clone()),
                    session_duration_seconds: Some(session_secs),
                    is_fallback: false,
                    games: rec_games,
                });
            }
        }

        // Fallback: "Recomendados para você" when no >=4h single session exists (or no matches)
        if because_shelf.is_none() && !user_genre_weights.is_empty() {
            let mut scored: Vec<(f64, Uuid)> = Vec::new();
            for cand in &metas {
                if cand.playtime_seconds > 14_400 {
                    continue;
                }
                let mut score = 0.0f64;
                for g in &cand.genres_norm {
                    if let Some(&w) = user_genre_weights.get(g) {
                        score += w.sqrt();
                    }
                }
                if let Some(ref dev) = cand.developer
                    && let Some(&w) = user_dev_weights.get(dev)
                {
                    score += w.sqrt() * 1.4;
                }
                if score <= 0.0 {
                    continue;
                }
                if cand.playtime_seconds == 0 {
                    score *= 1.3;
                }
                if card_map.get(&cand.id).is_some_and(|c| c.is_installed) {
                    score *= 1.15;
                }
                scored.push((score, cand.id));
            }
            scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
            let rec_games: Vec<GameCardSummary> = scored
                .into_iter()
                .take(16)
                .filter_map(|(_, gid)| card_map.get(&gid).copied().cloned())
                .collect();
            if !rec_games.is_empty() {
                because_shelf = Some(BecauseYouPlayedShelf {
                    title: "Recomendados para você".into(),
                    subtitle: "Com base nos gêneros e desenvolvedoras do seu histórico real (ainda sem sessão contínua acima de 4h)".into(),
                    anchor_game_id: None,
                    anchor_game_title: None,
                    session_duration_seconds: None,
                    is_fallback: true,
                    games: rec_games,
                });
            }
        }

        // 2. Dynamic genre shelves ordered by real playtime per genre (non-empty only)
        let mut genre_entries: Vec<(String, i64, Vec<Uuid>)> = genre_playtime
            .into_values()
            .filter(|(_, _, ids)| ids.len() >= 2)
            .collect();
        genre_entries.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| b.2.len().cmp(&a.2.len())));

        let mut genre_shelves = Vec::new();
        for (genre_label, total_secs, ids) in genre_entries.into_iter().take(6) {
            let mut shelf_cards: Vec<GameCardSummary> = ids
                .into_iter()
                .filter_map(|gid| card_map.get(&gid).copied().cloned())
                .collect();
            shelf_cards.sort_by(|a, b| {
                b.is_installed
                    .cmp(&a.is_installed)
                    .then_with(|| b.total_playtime_seconds.cmp(&a.total_playtime_seconds))
                    .then_with(|| a.sort_title.cmp(&b.sort_title))
            });
            let games_count = shelf_cards.len();
            shelf_cards.truncate(18);
            if !shelf_cards.is_empty() {
                genre_shelves.push(GenreShelf {
                    genre: genre_label,
                    total_playtime_seconds: total_secs,
                    games_count,
                    games: shelf_cards,
                });
            }
        }

        Ok((because_shelf, genre_shelves))
    }

    // ─── Recomps Filesystem Sync, Relocation, Removal & Reimport Exclusion ───

    pub async fn list_recomps_for_verification(
        &self,
    ) -> Result<Vec<RecompVerificationRow>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT
                g.id AS game_id,
                i.id AS installation_id,
                pg.provider_id,
                i.install_path,
                i.volume_root,
                i.install_state,
                (
                    SELECT lt.target_value
                    FROM launch_targets lt
                    WHERE lt.installation_id = i.id
                    ORDER BY lt.is_default DESC
                    LIMIT 1
                ) AS target_value
            FROM installations i
            JOIN provider_games pg ON pg.id = i.provider_game_id
            JOIN games g ON g.id = pg.game_id
            WHERE pg.provider_id = 'recomps'
              AND g.is_removed_from_launcher = 0
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push(RecompVerificationRow {
                game_id: Uuid::parse_str(&r.try_get::<String, _>("game_id")?)?,
                installation_id: Uuid::parse_str(&r.try_get::<String, _>("installation_id")?)?,
                provider_id: r.try_get("provider_id")?,
                install_path: r.try_get("install_path")?,
                volume_root: r.try_get("volume_root")?,
                install_state: InstallState::from_db(&r.try_get::<String, _>("install_state")?),
                target_value: r.try_get("target_value")?,
            });
        }
        Ok(list)
    }

    pub async fn set_installation_state(
        &self,
        installation_id: Uuid,
        new_state: InstallState,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            "UPDATE installations SET install_state = ?1, last_verified_at = ?2, updated_at = ?2 WHERE id = ?3",
        )
        .bind(new_state.as_str())
        .bind(&now)
        .bind(installation_id.to_string())
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// Relocates an existing Recomp installation to a new folder & executable,
    /// preserving game ID, playtime, sessions, favorites, covers, notes, metadata, and args.
    pub async fn relocate_recomp_installation(
        &self,
        game_id: Uuid,
        new_install_dir: &str,
        new_exe_path: &str,
    ) -> Result<GameDetail, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let id_str = game_id.to_string();
        let now = Utc::now().to_rfc3339();
        let mut tx = self.begin_write().await?;

        let pg_row = sqlx::query(
            "SELECT id, provider_id FROM provider_games WHERE game_id = ?1 AND provider_id IN ('recomps') LIMIT 1",
        )
        .bind(&id_str)
        .fetch_optional(&mut *tx)
        .await?;

        let Some(pg_row) = pg_row else {
            return Err(DatabaseError::NotFound {
                entity: "recomp_game",
                id: id_str,
            });
        };
        let pg_id_str: String = pg_row.try_get("id")?;

        let clean_dir = new_install_dir.trim();
        let clean_exe = new_exe_path.trim();
        let normalized_dir = normalize_windows_path(clean_dir);
        let volume_root = extract_volume_root(clean_dir);

        let existing_inst: Option<String> =
            sqlx::query_scalar("SELECT id FROM installations WHERE provider_game_id = ?1 LIMIT 1")
                .bind(&pg_id_str)
                .fetch_optional(&mut *tx)
                .await?;

        let inst_id_str = if let Some(eid) = existing_inst {
            sqlx::query(
                r#"
                UPDATE installations
                SET install_path = ?1,
                    normalized_path = ?2,
                    volume_root = ?3,
                    install_state = 'installed',
                    last_verified_at = ?4,
                    updated_at = ?4
                WHERE id = ?5
                "#,
            )
            .bind(clean_dir)
            .bind(&normalized_dir)
            .bind(&volume_root)
            .bind(&now)
            .bind(&eid)
            .execute(&mut *tx)
            .await?;
            eid
        } else {
            let new_inst = Uuid::new_v4().to_string();
            sqlx::query(
                r#"
                INSERT INTO installations (
                    id, provider_game_id, install_path, normalized_path, volume_root,
                    size_bytes, install_state, discovery_source, last_verified_at, created_at, updated_at
                )
                VALUES (?1, ?2, ?3, ?4, ?5, NULL, 'installed', 'recomp_relocated', ?6, ?6, ?6)
                "#,
            )
            .bind(&new_inst)
            .bind(&pg_id_str)
            .bind(clean_dir)
            .bind(&normalized_dir)
            .bind(&volume_root)
            .bind(&now)
            .execute(&mut *tx)
            .await?;
            new_inst
        };

        // Preserve existing launch args when relocating
        let existing_args_json: Option<String> = sqlx::query_scalar(
            "SELECT allowed_args_json FROM launch_targets WHERE installation_id = ?1 ORDER BY is_default DESC LIMIT 1",
        )
        .bind(&inst_id_str)
        .fetch_optional(&mut *tx)
        .await?;
        let args_json = existing_args_json.unwrap_or_else(|| "[]".to_string());

        let monitor_proc = Path::new(clean_exe)
            .file_name()
            .and_then(|f| f.to_str())
            .map(str::to_string);

        let existing_target: Option<String> = sqlx::query_scalar(
            "SELECT id FROM launch_targets WHERE installation_id = ?1 ORDER BY is_default DESC LIMIT 1",
        )
        .bind(&inst_id_str)
        .fetch_optional(&mut *tx)
        .await?;

        if let Some(tid) = existing_target {
            sqlx::query(
                r#"
                UPDATE launch_targets
                SET target_value = ?1,
                    working_dir = ?2,
                    monitor_process_name = COALESCE(monitor_process_name, ?3),
                    updated_at = ?4
                WHERE id = ?5
                "#,
            )
            .bind(clean_exe)
            .bind(clean_dir)
            .bind(&monitor_proc)
            .bind(&now)
            .bind(&tid)
            .execute(&mut *tx)
            .await?;
        } else {
            let tid = Uuid::new_v4().to_string();
            sqlx::query(
                r#"
                INSERT INTO launch_targets (
                    id, installation_id, target_kind, target_value, working_dir,
                    allowed_args_json, monitor_process_name, is_default, created_at, updated_at
                )
                VALUES (?1, ?2, 'validated_executable', ?3, ?4, ?5, ?6, 1, ?7, ?7)
                "#,
            )
            .bind(&tid)
            .bind(&inst_id_str)
            .bind(clean_exe)
            .bind(clean_dir)
            .bind(&args_json)
            .bind(&monitor_proc)
            .bind(&now)
            .execute(&mut *tx)
            .await?;
        }

        // Also ensure game is active if it was previously removed
        sqlx::query("UPDATE games SET is_removed_from_launcher = 0, updated_at = ?1 WHERE id = ?2")
            .bind(&now)
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;

        Self::refresh_fts_tx(&mut tx, &id_str).await?;
        tx.commit().await?;
        drop(_write_guard);
        self.get_game_detail(game_id).await
    }

    /// Removes a Recomp entry from the launcher (never deletes physical files).
    /// - `delete_local_history = false` (default): soft-removes from active library & search,
    ///   preserving playtime, play_sessions, favorites, notes, and covers for Statistics and future recovery.
    /// - `delete_local_history = true`: removes the database record and local history permanently.
    ///
    /// In both cases, records a `reimport_exclusions` row so automatic scans do not silently re-add it.
    pub async fn remove_recomp_from_launcher(
        &self,
        game_id: Uuid,
        delete_local_history: bool,
    ) -> Result<RemoveRecompResult, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let id_str = game_id.to_string();
        let now = Utc::now().to_rfc3339();
        let mut tx = self.begin_write().await?;

        let game_row = sqlx::query("SELECT canonical_title FROM games WHERE id = ?1")
            .bind(&id_str)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(|| DatabaseError::NotFound {
                entity: "recomp_game",
                id: id_str.clone(),
            })?;
        let canonical_title: String = game_row.try_get("canonical_title")?;

        let pg_rows = sqlx::query("SELECT id, provider_id FROM provider_games WHERE game_id = ?1")
            .bind(&id_str)
            .fetch_all(&mut *tx)
            .await?;

        if pg_rows.is_empty()
            || !pg_rows.iter().all(|r| {
                r.try_get::<String, _>("provider_id")
                    .is_ok_and(|p| p == "recomps")
            })
        {
            return Err(DatabaseError::NotFound {
                entity: "recomp_game",
                id: id_str,
            });
        }

        let norm_title = normalize_dedup_title(&canonical_title);
        let install_paths: Vec<String> = sqlx::query_scalar(
            r#"
            SELECT i.normalized_path
            FROM installations i
            JOIN provider_games pg ON pg.id = i.provider_game_id
            WHERE pg.game_id = ?1
            "#,
        )
        .bind(&id_str)
        .fetch_all(&mut *tx)
        .await?;

        let mut exclusion_recorded = false;
        for pg in &pg_rows {
            let pid: String = pg.try_get("provider_id")?;
            let paths_to_record: Vec<String> = if install_paths.is_empty() {
                vec![String::new()]
            } else {
                install_paths.clone()
            };
            for np in paths_to_record {
                let ex_id = Uuid::new_v4().to_string();
                let res = sqlx::query(
                    r#"
                    INSERT OR IGNORE INTO reimport_exclusions (
                        id, provider_id, normalized_title, normalized_path, game_id, created_at
                    )
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                    "#,
                )
                .bind(&ex_id)
                .bind(&pid)
                .bind(&norm_title)
                .bind(&np)
                .bind(if delete_local_history {
                    None::<&str>
                } else {
                    Some(id_str.as_str())
                })
                .bind(&now)
                .execute(&mut *tx)
                .await?;
                if res.rows_affected() > 0 {
                    exclusion_recorded = true;
                }
            }
        }

        // Remove from FTS5 immediately so it disappears from search
        sqlx::query("DELETE FROM games_fts WHERE game_id = ?1")
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;

        if delete_local_history {
            sqlx::query("DELETE FROM play_sessions WHERE game_id = ?1")
                .bind(&id_str)
                .execute(&mut *tx)
                .await?;
            sqlx::query("DELETE FROM achievements WHERE game_id = ?1")
                .bind(&id_str)
                .execute(&mut *tx)
                .await?;
            sqlx::query("DELETE FROM games WHERE id = ?1")
                .bind(&id_str)
                .execute(&mut *tx)
                .await?;
        } else {
            sqlx::query(
                "UPDATE games SET is_removed_from_launcher = 1, is_pinned = 0, updated_at = ?1 WHERE id = ?2",
            )
            .bind(&now)
            .bind(&id_str)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(RemoveRecompResult {
            game_id,
            history_preserved: !delete_local_history,
            exclusion_recorded,
        })
    }

    pub async fn list_reimport_exclusions(
        &self,
        provider_id: Option<&str>,
    ) -> Result<Vec<ReimportExclusionView>, DatabaseError> {
        let rows = if let Some(pid) = provider_id {
            sqlx::query(
                "SELECT * FROM reimport_exclusions WHERE provider_id = ?1 ORDER BY created_at DESC",
            )
            .bind(pid)
            .fetch_all(&self.pool)
            .await?
        } else {
            sqlx::query("SELECT * FROM reimport_exclusions ORDER BY created_at DESC")
                .fetch_all(&self.pool)
                .await?
        };

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let created_raw: String = r.try_get("created_at")?;
            let created_at = DateTime::parse_from_rfc3339(&created_raw)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());
            let game_id = r
                .try_get::<Option<String>, _>("game_id")?
                .and_then(|s| Uuid::parse_str(&s).ok());
            list.push(ReimportExclusionView {
                id: Uuid::parse_str(&r.try_get::<String, _>("id")?)?,
                provider_id: r.try_get("provider_id")?,
                normalized_title: r.try_get("normalized_title")?,
                normalized_path: r.try_get("normalized_path")?,
                game_id,
                created_at,
            });
        }
        Ok(list)
    }

    pub async fn delete_reimport_exclusion(&self, exclusion_id: Uuid) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        sqlx::query("DELETE FROM reimport_exclusions WHERE id = ?1")
            .bind(exclusion_id.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn is_excluded_from_reimport(
        &self,
        provider_id: &str,
        title: &str,
        install_path: &str,
    ) -> Result<bool, DatabaseError> {
        let norm_title = normalize_dedup_title(title);
        let norm_path = normalize_windows_path(install_path);
        let count: i64 = sqlx::query_scalar(
            r#"
            SELECT COUNT(*)
            FROM reimport_exclusions
            WHERE provider_id = ?1
              AND (
                (normalized_title != '' AND normalized_title = ?2)
                OR (normalized_path != '' AND normalized_path = ?3)
              )
            "#,
        )
        .bind(provider_id)
        .bind(&norm_title)
        .bind(&norm_path)
        .fetch_one(&self.pool)
        .await?;
        Ok(count > 0)
    }

    /// Attempts to recover a previously soft-removed Recomp game by normalized title
    /// so re-adding it restores original `game_id`, playtime, sessions, favorites, notes, and covers.
    #[allow(clippy::too_many_arguments)]
    pub async fn restore_removed_recomp_if_exists(
        &self,
        title: &str,
        new_install_dir: &str,
        new_exe_path: &str,
        working_dir: Option<&str>,
        args: &[String],
        monitor_proc: Option<&str>,
    ) -> Result<Option<Uuid>, DatabaseError> {
        let norm_title = normalize_dedup_title(title);
        let candidates = sqlx::query(
            r#"
            SELECT g.id, g.canonical_title
            FROM games g
            JOIN provider_games pg ON pg.game_id = g.id
            WHERE g.is_removed_from_launcher = 1
              AND pg.provider_id IN ('recomps')
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut matched_id: Option<Uuid> = None;
        for c in candidates {
            let ct: String = c.try_get("canonical_title")?;
            if normalize_dedup_title(&ct) == norm_title {
                matched_id = Uuid::parse_str(&c.try_get::<String, _>("id")?).ok();
                break;
            }
        }

        let Some(game_id) = matched_id else {
            // Clear any stale reimport exclusion for this manually re-added title/path
            let _write_guard = self.write_lock.lock().await;
            let norm_dir = normalize_windows_path(new_install_dir);
            sqlx::query(
                "DELETE FROM reimport_exclusions WHERE provider_id IN ('recomps') AND (normalized_title = ?1 OR (normalized_path != '' AND normalized_path = ?2))",
            )
            .bind(&norm_title)
            .bind(&norm_dir)
            .execute(&self.pool)
            .await?;
            return Ok(None);
        };

        // Restore game & update installation/launch target while preserving all history
        let _ = self
            .relocate_recomp_installation(game_id, new_install_dir, new_exe_path)
            .await?;

        if !args.is_empty() || working_dir.is_some() || monitor_proc.is_some() {
            let _ = self
                .update_local_game_launch(
                    game_id,
                    &UpdateLocalLaunchInput {
                        executable_path: new_exe_path.to_string(),
                        working_dir: working_dir.map(str::to_string),
                        args: args.to_vec(),
                        monitor_process_name: monitor_proc.map(str::to_string),
                    },
                )
                .await?;
        }

        let _write_guard = self.write_lock.lock().await;
        let norm_dir = normalize_windows_path(new_install_dir);
        sqlx::query(
            "DELETE FROM reimport_exclusions WHERE game_id = ?1 OR (provider_id IN ('recomps') AND (normalized_title = ?2 OR (normalized_path != '' AND normalized_path = ?3)))",
        )
        .bind(game_id.to_string())
        .bind(&norm_title)
        .bind(&norm_dir)
        .execute(&self.pool)
        .await?;

        Ok(Some(game_id))
    }

    // ─── Multi-Disc ROM Persistence ───

    pub async fn find_provider_game_id(
        &self,
        provider_id: &str,
        external_id: &str,
    ) -> Result<Option<Uuid>, DatabaseError> {
        let raw: Option<String> = sqlx::query_scalar(
            "SELECT id FROM provider_games WHERE provider_id = ?1 AND external_id = ?2 LIMIT 1",
        )
        .bind(provider_id)
        .bind(external_id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(raw.and_then(|s| Uuid::parse_str(&s).ok()))
    }

    pub async fn replace_game_discs(
        &self,
        game_id: Uuid,
        provider_game_id: Uuid,
        discs: &[UpsertGameDiscInput],
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let game_str = game_id.to_string();
        let pg_str = provider_game_id.to_string();
        let mut tx = self.begin_write().await?;

        // Preserve previous `last_played_at` timestamps per disc_number
        let prev_rows = sqlx::query(
            "SELECT disc_number, last_played_at FROM game_discs WHERE provider_game_id = ?1",
        )
        .bind(&pg_str)
        .fetch_all(&mut *tx)
        .await?;
        let mut prev_played: HashMap<i32, Option<String>> = HashMap::new();
        for pr in prev_rows {
            prev_played.insert(pr.try_get("disc_number")?, pr.try_get("last_played_at")?);
        }

        sqlx::query("DELETE FROM game_discs WHERE provider_game_id = ?1")
            .bind(&pg_str)
            .execute(&mut *tx)
            .await?;

        for d in discs {
            let disc_id = Uuid::new_v4().to_string();
            let norm_path = normalize_windows_path(&d.rom_path);
            let last_played = prev_played.get(&d.disc_number).cloned().flatten();
            sqlx::query(
                r#"
                INSERT INTO game_discs (
                    id, game_id, provider_game_id, disc_number, disc_total, disc_label,
                    rom_path, normalized_rom_path, size_bytes, is_available,
                    last_played_at, external_disc_id, created_at, updated_at
                )
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)
                "#,
            )
            .bind(&disc_id)
            .bind(&game_str)
            .bind(&pg_str)
            .bind(d.disc_number)
            .bind(d.disc_total)
            .bind(&d.disc_label)
            .bind(&d.rom_path)
            .bind(&norm_path)
            .bind(d.size_bytes)
            .bind(i64::from(d.is_available))
            .bind(&last_played)
            .bind(&d.external_disc_id)
            .bind(&now)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(())
    }

    pub async fn mark_game_disc_played(
        &self,
        game_id: Uuid,
        disc_number: i32,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let game_str = game_id.to_string();
        sqlx::query(
            "UPDATE game_discs SET last_played_at = ?1, updated_at = ?1 WHERE game_id = ?2 AND disc_number = ?3",
        )
        .bind(&now)
        .bind(&game_str)
        .bind(disc_number)
        .execute(&self.pool)
        .await?;
        sqlx::query("UPDATE games SET last_played_at = ?1, updated_at = ?1 WHERE id = ?2")
            .bind(&now)
            .bind(&game_str)
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// Merges any legacy per-disc single-entry `classics` rows into `target_game_id`,
    /// preserving playtime, sessions, favorites, notes, and custom covers without duplicates.
    pub async fn merge_legacy_single_disc_entries(
        &self,
        target_game_id: Uuid,
        legacy_external_ids: &[String],
    ) -> Result<usize, DatabaseError> {
        let mut merged = 0usize;
        for ext_id in legacy_external_ids {
            let legacy_game_id_opt: Option<String> = sqlx::query_scalar(
                "SELECT game_id FROM provider_games WHERE provider_id = 'classics' AND external_id = ?1 LIMIT 1",
            )
            .bind(ext_id)
            .fetch_optional(&self.pool)
            .await?;

            let Some(legacy_game_id_str) = legacy_game_id_opt else {
                continue;
            };
            let Ok(legacy_game_id) = Uuid::parse_str(&legacy_game_id_str) else {
                continue;
            };
            if legacy_game_id == target_game_id {
                continue;
            }

            let _write_guard = self.write_lock.lock().await;
            let mut tx = self.begin_write().await?;
            let target_str = target_game_id.to_string();

            // Transfer sessions, achievements, favorite, cover, playtime from legacy row into target
            sqlx::query("UPDATE play_sessions SET game_id = ?1 WHERE game_id = ?2")
                .bind(&target_str)
                .bind(&legacy_game_id_str)
                .execute(&mut *tx)
                .await?;
            sqlx::query(
                r#"
                UPDATE games
                SET is_favorite = MAX(is_favorite, COALESCE((SELECT is_favorite FROM games WHERE id = ?2), 0)),
                    total_playtime_seconds = MAX(total_playtime_seconds, COALESCE((SELECT total_playtime_seconds FROM games WHERE id = ?2), 0)),
                    cover_cache_path = COALESCE(cover_cache_path, (SELECT cover_cache_path FROM games WHERE id = ?2)),
                    banner_cache_path = COALESCE(banner_cache_path, (SELECT banner_cache_path FROM games WHERE id = ?2))
                WHERE id = ?1
                "#,
            )
            .bind(&target_str)
            .bind(&legacy_game_id_str)
            .execute(&mut *tx)
            .await?;

            // Remove legacy single-disc provider_game row and orphan game row
            sqlx::query(
                "DELETE FROM provider_games WHERE provider_id = 'classics' AND external_id = ?1",
            )
            .bind(ext_id)
            .execute(&mut *tx)
            .await?;

            let remaining: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM provider_games WHERE game_id = ?1")
                    .bind(&legacy_game_id_str)
                    .fetch_one(&mut *tx)
                    .await?;
            if remaining == 0 {
                sqlx::query("DELETE FROM games_fts WHERE game_id = ?1")
                    .bind(&legacy_game_id_str)
                    .execute(&mut *tx)
                    .await?;
                sqlx::query("DELETE FROM games WHERE id = ?1")
                    .bind(&legacy_game_id_str)
                    .execute(&mut *tx)
                    .await?;
            }

            tx.commit().await?;
            merged += 1;
        }
        Ok(merged)
    }

    // ─── Phase 5: Collections (Manual & Dynamic), Tags, Wishlist, Game Sessions & Backup ───

    pub async fn list_collections(&self) -> Result<Vec<CollectionView>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT c.*,
                   (SELECT COUNT(*) FROM collection_games cg JOIN games g ON g.id = cg.game_id WHERE cg.collection_id = c.id AND g.is_hidden = 0 AND g.is_removed_from_launcher = 0) AS manual_count
            FROM collections c
            ORDER BY c.is_dynamic DESC, c.name ASC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let id = Uuid::parse_str(&r.try_get::<String, _>("id")?)?;
            let is_dynamic = r.try_get::<i64, _>("is_dynamic")? != 0;
            let rules: Option<DynamicCollectionRules> = r
                .try_get::<Option<String>, _>("rules_json")?
                .as_deref()
                .and_then(|s| serde_json::from_str(s).ok());
            let game_count = if is_dynamic {
                self.list_games(&LibraryFilter {
                    collection_id: Some(id),
                    ..Default::default()
                })
                .await
                .map(|v| v.len())
                .unwrap_or(0)
            } else {
                r.try_get::<i64, _>("manual_count")?.max(0) as usize
            };
            let created_at = DateTime::parse_from_rfc3339(&r.try_get::<String, _>("created_at")?)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());
            let updated_at = DateTime::parse_from_rfc3339(&r.try_get::<String, _>("updated_at")?)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());

            list.push(CollectionView {
                id,
                name: r.try_get("name")?,
                description: r.try_get("description")?,
                color: r.try_get("color")?,
                is_dynamic,
                rules,
                game_count,
                created_at,
                updated_at,
            });
        }
        Ok(list)
    }

    pub async fn create_collection(
        &self,
        input: &CreateCollectionInput,
    ) -> Result<CollectionView, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let id = Uuid::new_v4();
        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let name = input.name.trim();
        let color = input
            .color
            .as_deref()
            .map(str::trim)
            .filter(|s| s.starts_with('#') && s.len() <= 9)
            .unwrap_or("#4C82FF");
        let rules_json = if input.is_dynamic {
            Some(serde_json::to_string(
                input
                    .rules
                    .as_ref()
                    .unwrap_or(&DynamicCollectionRules::default()),
            )?)
        } else {
            None
        };

        sqlx::query(
            r#"
            INSERT INTO collections (id, name, description, color, is_dynamic, rules_json, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
            "#,
        )
        .bind(id.to_string())
        .bind(name)
        .bind(input.description.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        .bind(color)
        .bind(i64::from(input.is_dynamic))
        .bind(&rules_json)
        .bind(&now)
        .execute(&self.pool)
        .await?;

        drop(_write_guard);
        let all = self.list_collections().await?;
        all.into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| DatabaseError::NotFound {
                entity: "collection",
                id: id.to_string(),
            })
    }

    pub async fn delete_collection(&self, collection_id: Uuid) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        sqlx::query("DELETE FROM collections WHERE id = ?1")
            .bind(collection_id.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn add_game_to_collection(
        &self,
        collection_id: Uuid,
        game_id: Uuid,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT OR IGNORE INTO collection_games (collection_id, game_id, added_at) VALUES (?1, ?2, ?3)",
        )
        .bind(collection_id.to_string())
        .bind(game_id.to_string())
        .bind(&now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn remove_game_from_collection(
        &self,
        collection_id: Uuid,
        game_id: Uuid,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        sqlx::query("DELETE FROM collection_games WHERE collection_id = ?1 AND game_id = ?2")
            .bind(collection_id.to_string())
            .bind(game_id.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn list_tags(&self) -> Result<Vec<TagView>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT t.id, t.name, t.color,
                   (SELECT COUNT(*) FROM game_tags gt JOIN games g ON g.id = gt.game_id WHERE gt.tag_id = t.id AND g.is_removed_from_launcher = 0) AS game_count
            FROM tags t
            ORDER BY t.name ASC
            "#,
        )
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push(TagView {
                id: Uuid::parse_str(&r.try_get::<String, _>("id")?)?,
                name: r.try_get("name")?,
                color: r.try_get("color")?,
                game_count: r.try_get("game_count")?,
            });
        }
        Ok(list)
    }

    pub async fn create_tag(&self, input: &CreateTagInput) -> Result<TagView, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let id = Uuid::new_v4();
        let now = Utc::now().to_rfc3339();
        let name = input.name.trim();
        let color = input
            .color
            .as_deref()
            .map(str::trim)
            .filter(|s| s.starts_with('#') && s.len() <= 9)
            .unwrap_or("#4C82FF");

        sqlx::query(
            r#"
            INSERT INTO tags (id, name, color, created_at)
            VALUES (?1, ?2, ?3, ?4)
            ON CONFLICT(name) DO UPDATE SET color = excluded.color
            "#,
        )
        .bind(id.to_string())
        .bind(name)
        .bind(color)
        .bind(&now)
        .execute(&self.pool)
        .await?;

        let row = sqlx::query(
            r#"
            SELECT t.id, t.name, t.color,
                   (SELECT COUNT(*) FROM game_tags gt WHERE gt.tag_id = t.id) AS game_count
            FROM tags t
            WHERE t.name = ?1 COLLATE NOCASE
            LIMIT 1
            "#,
        )
        .bind(name)
        .fetch_one(&self.pool)
        .await?;

        Ok(TagView {
            id: Uuid::parse_str(&row.try_get::<String, _>("id")?)?,
            name: row.try_get("name")?,
            color: row.try_get("color")?,
            game_count: row.try_get("game_count")?,
        })
    }

    pub async fn delete_tag(&self, tag_id: Uuid) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        sqlx::query("DELETE FROM tags WHERE id = ?1")
            .bind(tag_id.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn add_tag_to_game(&self, game_id: Uuid, tag_id: Uuid) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT OR IGNORE INTO game_tags (game_id, tag_id, created_at) VALUES (?1, ?2, ?3)",
        )
        .bind(game_id.to_string())
        .bind(tag_id.to_string())
        .bind(&now)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn remove_tag_from_game(
        &self,
        game_id: Uuid,
        tag_id: Uuid,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        sqlx::query("DELETE FROM game_tags WHERE game_id = ?1 AND tag_id = ?2")
            .bind(game_id.to_string())
            .bind(tag_id.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn list_wishlist_items(&self) -> Result<Vec<WishlistItemView>, DatabaseError> {
        let rows =
            sqlx::query("SELECT * FROM wishlist_items ORDER BY priority ASC, created_at DESC")
                .fetch_all(&self.pool)
                .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let created_at = DateTime::parse_from_rfc3339(&r.try_get::<String, _>("created_at")?)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());
            let updated_at = DateTime::parse_from_rfc3339(&r.try_get::<String, _>("updated_at")?)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());
            let deals_updated_at = r
                .try_get::<Option<String>, _>("deals_updated_at")
                .ok()
                .flatten()
                .and_then(|raw| DateTime::parse_from_rfc3339(&raw).ok())
                .map(|dt| dt.with_timezone(&Utc));
            list.push(WishlistItemView {
                id: Uuid::parse_str(&r.try_get::<String, _>("id")?)?,
                title: r.try_get("title")?,
                store_name: r.try_get("store_name")?,
                store_url: r.try_get("store_url")?,
                target_price: r.try_get("target_price")?,
                priority: r.try_get("priority")?,
                notes: r.try_get("notes")?,
                source: r
                    .try_get::<Option<String>, _>("source")
                    .ok()
                    .flatten()
                    .unwrap_or_else(|| "manual".to_string()),
                steam_appid: r.try_get("steam_appid").ok().flatten(),
                current_price_cents: r.try_get("current_price_cents").ok().flatten(),
                original_price_cents: r.try_get("original_price_cents").ok().flatten(),
                discount_percent: r.try_get("discount_percent").ok().flatten(),
                currency: r.try_get("currency").ok().flatten(),
                best_deal_store: r.try_get("best_deal_store").ok().flatten(),
                best_deal_price_cents: r.try_get("best_deal_price_cents").ok().flatten(),
                best_deal_discount_percent: r.try_get("best_deal_discount_percent").ok().flatten(),
                best_deal_url: r.try_get("best_deal_url").ok().flatten(),
                historical_low_cents: r.try_get("historical_low_cents").ok().flatten(),
                deals_updated_at,
                created_at,
                updated_at,
            });
        }
        Ok(list)
    }

    pub async fn create_wishlist_item(
        &self,
        input: &CreateWishlistItemInput,
    ) -> Result<WishlistItemView, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let id = Uuid::new_v4();
        let now_dt = Utc::now();
        let now = now_dt.to_rfc3339();
        let title = input.title.trim().to_string();
        let store_name = input
            .store_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let store_url = input
            .store_url
            .as_deref()
            .map(str::trim)
            .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
            .map(str::to_string);
        let target_price = input
            .target_price
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let priority = input.priority.unwrap_or(2).clamp(1, 3);
        let notes = input
            .notes
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        sqlx::query(
            r#"
            INSERT INTO wishlist_items (
                id, title, store_name, store_url, target_price, priority, notes, created_at, updated_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
            "#,
        )
        .bind(id.to_string())
        .bind(&title)
        .bind(&store_name)
        .bind(&store_url)
        .bind(&target_price)
        .bind(priority)
        .bind(&notes)
        .bind(&now)
        .execute(&self.pool)
        .await?;

        Ok(WishlistItemView {
            id,
            title,
            store_name,
            store_url,
            target_price,
            priority,
            notes,
            source: "manual".to_string(),
            steam_appid: None,
            current_price_cents: None,
            original_price_cents: None,
            discount_percent: None,
            currency: None,
            best_deal_store: None,
            best_deal_price_cents: None,
            best_deal_discount_percent: None,
            best_deal_url: None,
            historical_low_cents: None,
            deals_updated_at: None,
            created_at: now_dt,
            updated_at: now_dt,
        })
    }

    pub async fn upsert_steam_wishlist_item(
        &self,
        steam_appid: i64,
        title: &str,
        priority: i32,
    ) -> Result<Uuid, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        let store_url = format!("https://store.steampowered.com/app/{steam_appid}/");
        let existing: Option<String> =
            sqlx::query_scalar("SELECT id FROM wishlist_items WHERE steam_appid = ?1 LIMIT 1")
                .bind(steam_appid)
                .fetch_optional(&self.pool)
                .await?;

        if let Some(id_str) = existing {
            sqlx::query(
                r#"
                UPDATE wishlist_items
                SET title = ?1, store_name = 'Steam', store_url = ?2, priority = ?3, source = 'steam', updated_at = ?4
                WHERE id = ?5
                "#,
            )
            .bind(title)
            .bind(&store_url)
            .bind(priority.clamp(1, 3))
            .bind(&now)
            .bind(&id_str)
            .execute(&self.pool)
            .await?;
            return Ok(Uuid::parse_str(&id_str)?);
        }

        let id = Uuid::new_v4();
        sqlx::query(
            r#"
            INSERT INTO wishlist_items (
                id, title, store_name, store_url, priority, source, steam_appid, created_at, updated_at
            )
            VALUES (?1, ?2, 'Steam', ?3, ?4, 'steam', ?5, ?6, ?6)
            "#,
        )
        .bind(id.to_string())
        .bind(title)
        .bind(&store_url)
        .bind(priority.clamp(1, 3))
        .bind(steam_appid)
        .bind(&now)
        .execute(&self.pool)
        .await?;
        Ok(id)
    }

    pub async fn update_wishlist_deals(
        &self,
        item_id: Uuid,
        patch: &WishlistDealsPatch,
    ) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let now = Utc::now().to_rfc3339();
        sqlx::query(
            r#"
            UPDATE wishlist_items
            SET
                current_price_cents = COALESCE(?1, current_price_cents),
                original_price_cents = COALESCE(?2, original_price_cents),
                discount_percent = COALESCE(?3, discount_percent),
                currency = COALESCE(?4, currency),
                best_deal_store = COALESCE(?5, best_deal_store),
                best_deal_price_cents = COALESCE(?6, best_deal_price_cents),
                best_deal_discount_percent = COALESCE(?7, best_deal_discount_percent),
                best_deal_url = COALESCE(?8, best_deal_url),
                historical_low_cents = COALESCE(?9, historical_low_cents),
                deals_updated_at = ?10,
                updated_at = ?10
            WHERE id = ?11
            "#,
        )
        .bind(patch.current_price_cents)
        .bind(patch.original_price_cents)
        .bind(patch.discount_percent)
        .bind(&patch.currency)
        .bind(&patch.best_deal_store)
        .bind(patch.best_deal_price_cents)
        .bind(patch.best_deal_discount_percent)
        .bind(&patch.best_deal_url)
        .bind(patch.historical_low_cents)
        .bind(&now)
        .bind(item_id.to_string())
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn delete_wishlist_item(&self, item_id: Uuid) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        sqlx::query("DELETE FROM wishlist_items WHERE id = ?1")
            .bind(item_id.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn clear_all_game_icons(&self) -> Result<u64, DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        let res = sqlx::query(
            "UPDATE games SET icon_cache_path = NULL WHERE icon_cache_path IS NOT NULL",
        )
        .execute(&self.pool)
        .await?;
        Ok(res.rows_affected())
    }

    pub async fn list_game_play_sessions(
        &self,
        game_id: Uuid,
        limit: i64,
    ) -> Result<Vec<PlaySessionView>, DatabaseError> {
        let safe_limit = limit.clamp(1, 100);
        let rows = sqlx::query(
            r#"
            SELECT ps.*, g.canonical_title AS game_title
            FROM play_sessions ps
            JOIN games g ON g.id = ps.game_id
            WHERE ps.game_id = ?1
            ORDER BY ps.started_at DESC
            LIMIT ?2
            "#,
        )
        .bind(game_id.to_string())
        .bind(safe_limit)
        .fetch_all(&self.pool)
        .await?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let started_at = DateTime::parse_from_rfc3339(&r.try_get::<String, _>("started_at")?)
                .map(|dt| dt.with_timezone(&Utc))
                .unwrap_or_else(|_| Utc::now());
            let ended_at = r
                .try_get::<Option<String>, _>("ended_at")?
                .as_deref()
                .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                .map(|dt| dt.with_timezone(&Utc));
            list.push(PlaySessionView {
                id: Uuid::parse_str(&r.try_get::<String, _>("id")?)?,
                game_id,
                game_title: r.try_get("game_title")?,
                provider_id: r.try_get("provider_id")?,
                exe_name: r.try_get("exe_name")?,
                started_at,
                ended_at,
                duration_seconds: r.try_get("duration_seconds")?,
                status: PlaySessionStatus::from_db(&r.try_get::<String, _>("status")?),
            });
        }
        Ok(list)
    }

    /// Creates a consistent online SQLite backup via `VACUUM INTO '<escaped_path>'`.
    pub async fn backup_database_to_file(&self, dest_path: &Path) -> Result<(), DatabaseError> {
        let _write_guard = self.write_lock.lock().await;
        if let Some(parent) = dest_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        if dest_path.exists() {
            let _ = std::fs::remove_file(dest_path);
        }
        let path_str = dest_path.to_string_lossy();
        if path_str.contains('\0') {
            return Err(DatabaseError::Io(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "Caminho de backup contém caractere nulo inválido.",
            )));
        }
        let escaped = path_str.replace('\'', "''");
        let stmt = format!("VACUUM INTO '{escaped}'");
        sqlx::query(&stmt)
            .persistent(false)
            .execute(&self.pool)
            .await?;

        if !dest_path.is_file() {
            return Err(DatabaseError::Io(std::io::Error::other(format!(
                "O backup SQLite não foi gravado no destino esperado: {}",
                dest_path.display()
            ))));
        }
        Ok(())
    }
}

fn card_matches_dynamic_rules(card: &GameCardSummary, rules: &DynamicCollectionRules) -> bool {
    if rules.installed_only && !card.is_installed {
        return false;
    }
    if rules.favorites_only && !card.is_favorite {
        return false;
    }
    if !rules.provider_ids.is_empty()
        && !card.provider_ids.iter().any(|pid| {
            rules
                .provider_ids
                .iter()
                .any(|r| r.eq_ignore_ascii_case(pid))
        })
    {
        return false;
    }
    if !rules.backlog_statuses.is_empty() && !rules.backlog_statuses.contains(&card.backlog_status)
    {
        return false;
    }
    if let Some(ref vol) = rules.volume_root {
        let trimmed = vol.trim();
        if !trimmed.is_empty()
            && !card
                .volume_root
                .as_deref()
                .is_some_and(|v| v.eq_ignore_ascii_case(trimmed))
        {
            return false;
        }
    }
    let playtime_mins = card.total_playtime_seconds / 60;
    if let Some(min_m) = rules.min_playtime_minutes
        && playtime_mins < min_m
    {
        return false;
    }
    if let Some(max_m) = rules.max_playtime_minutes
        && playtime_mins > max_m
    {
        return false;
    }
    if rules.min_achievement_percent.is_some() || rules.max_achievement_percent.is_some() {
        let Some(total) = card.achievement_total.filter(|&t| t > 0) else {
            return false;
        };
        let unlocked = card.achievement_unlocked.unwrap_or(0);
        let pct = (unlocked as f64 / total as f64) * 100.0;
        if let Some(min_p) = rules.min_achievement_percent
            && pct < min_p
        {
            return false;
        }
        if let Some(max_p) = rules.max_achievement_percent
            && pct > max_p
        {
            return false;
        }
    }
    true
}

#[derive(Debug, Clone)]
pub struct RecompVerificationRow {
    pub game_id: Uuid,
    pub installation_id: Uuid,
    pub provider_id: String,
    pub install_path: String,
    pub volume_root: Option<String>,
    pub install_state: InstallState,
    pub target_value: Option<String>,
}

fn extract_franchise_prefix(title: &str) -> String {
    let norm = normalize_dedup_title(title);
    let tokens: Vec<&str> = norm
        .split_whitespace()
        .filter(|t| t.len() >= 3 && !t.chars().all(|c| c.is_ascii_digit()))
        .take(2)
        .collect();
    if tokens.len() >= 2 {
        tokens.join(" ")
    } else {
        String::new()
    }
}

fn extract_gameplay_keywords(
    description: Option<&str>,
    genres: &[String],
) -> std::collections::HashSet<String> {
    const STOP_WORDS: &[&str] = &[
        "the", "and", "for", "with", "that", "this", "from", "your", "you", "are", "into", "have",
        "will", "about", "more", "most", "over", "also", "been", "their", "they", "game", "play",
        "player", "players", "world", "new", "one", "all", "can", "out", "para", "com", "uma",
        "por", "mais", "dos", "das", "que", "seu", "sua", "jogo", "jogos", "como", "sobre",
        "entre", "onde", "este", "esta", "isso",
    ];
    let mut set = std::collections::HashSet::new();
    for g in genres {
        for tok in g.to_lowercase().split(|c: char| !c.is_alphanumeric()) {
            if tok.len() >= 4 && !STOP_WORDS.contains(&tok) {
                set.insert(tok.to_string());
            }
        }
    }
    if let Some(desc) = description {
        for tok in desc.to_lowercase().split(|c: char| !c.is_alphanumeric()) {
            if tok.len() >= 5 && !STOP_WORDS.contains(&tok) {
                set.insert(tok.to_string());
                if set.len() >= 24 {
                    break;
                }
            }
        }
    }
    set
}

enum DedupOutcome {
    AutoMerge {
        game_id: Uuid,
        confidence: f64,
    },
    Ambiguous {
        candidate_game_id: Uuid,
        confidence: f64,
        reason: String,
    },
}

fn build_fts_prefix_query(input: &str) -> String {
    input
        .split_whitespace()
        .filter_map(|token| {
            let cleaned: String = token.chars().filter(|c| c.is_alphanumeric()).collect();
            if cleaned.is_empty() {
                None
            } else {
                Some(format!("{cleaned}*"))
            }
        })
        .collect::<Vec<_>>()
        .join(" AND ")
}

fn extract_card_platform_metadata(
    source_meta_raw: Option<&str>,
    commercial_origin: Option<&str>,
) -> (Option<String>, Option<String>, Option<String>) {
    let mut system_name: Option<String> = None;
    let mut emulator_id: Option<String> = None;
    let mut emulator_name: Option<String> = None;

    if let Some(raw) = source_meta_raw
        && let Ok(val) = serde_json::from_str::<serde_json::Value>(raw)
    {
        let get_str = |key: &str| -> Option<String> {
            val.get(key)
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        };

        system_name = get_str("system_name").or_else(|| get_str("source_platform"));
        emulator_id = get_str("emulator_id");
        emulator_name = get_str("emulator_name");

        if emulator_name.is_none()
            && let Some(emu_label) = get_str("emulator")
        {
            let lower = emu_label.to_ascii_lowercase();
            emulator_id = Some(lower.clone());
            emulator_name = Some(emu_label);
            if system_name.is_none() {
                system_name = match lower.as_str() {
                    "shadps4" => Some("PlayStation 4".into()),
                    "rpcs3" => Some("PlayStation 3".into()),
                    "pcsx2" => Some("PlayStation 2".into()),
                    "duckstation" => Some("PlayStation 1".into()),
                    "ppsspp" => Some("PSP".into()),
                    _ => None,
                };
            }
        }
    }

    if system_name.is_none()
        && let Some(origin) = commercial_origin
    {
        let lower = origin.to_ascii_lowercase();
        let is_storefront_slug = matches!(
            lower.as_str(),
            "steam"
                | "epic"
                | "gog"
                | "xbox"
                | "ea"
                | "ubisoft"
                | "battlenet"
                | "amazon"
                | "rockstar"
                | "hydra"
                | "manual"
                | "hytale"
                | "horizon"
        );
        if !is_storefront_slug {
            system_name = Some(origin.to_string());
        }
    }

    (system_name, emulator_id, emulator_name)
}

#[cfg(test)]
mod tests {
    use nexus_domain::DiscoveredLaunchTarget;

    use super::*;

    fn sample_descriptor(id: &str, name: &str) -> ProviderDescriptor {
        ProviderDescriptor {
            id: id.into(),
            display_name: name.into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.2.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::PartiallyValidated,
            capabilities: vec![ProviderCapability {
                key: CapabilityKey::DiscoverInstalled,
                status: CapabilityStatus::Supported,
                notes: None,
            }],
        }
    }

    fn sample_installation(
        provider_id: &str,
        external_id: &str,
        title: &str,
    ) -> DiscoveredInstallation {
        DiscoveredInstallation {
            provider_id: provider_id.into(),
            external_id: external_id.into(),
            title: title.into(),
            game_kind: GameKind::LauncherDependent,
            commercial_origin: Some(provider_id.into()),
            entitlement_type: EntitlementType::OwnedPermanent,
            install_path: format!("H:\\Games\\{provider_id}\\{title}"),
            volume_root: Some("H:\\".into()),
            size_bytes: Some(8_000_000_000),
            install_state: InstallState::Installed,
            discovery_source: format!("{provider_id}_test"),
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
                target_value: format!("steam://rungameid/{external_id}"),
                working_dir: None,
                allowed_args: vec![],
                monitor_process_name: None,
            },
            source_metadata_json: "{}".into(),
        }
    }

    #[tokio::test]
    async fn franchise_overrides_preserve_library_and_restore_automatic()
    -> Result<(), Box<dyn std::error::Error>> {
        use nexus_domain::{
            FranchiseMembershipAction as Action, FranchiseMembershipEdit, SaveFranchiseInput,
        };
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;
        db.import_chunk(
            &[
                sample_installation("steam", "100", "Resident Evil 5"),
                sample_installation("steam", "200", "Resident Evil 6"),
                sample_installation("steam", "300", "Unrelated Adventure"),
            ],
            false,
        )
        .await?;
        let before = db.get_franchise_catalog().await?;
        let saga = before
            .iter()
            .find(|e| e.shelf.id == "resident-evil")
            .ok_or("franchise missing")?;
        assert_eq!(saga.shelf.games_count, 2);
        let excluded = saga.shelf.games[0].id;
        let unrelated = db
            .list_games(&LibraryFilter::default())
            .await?
            .into_iter()
            .find(|g| g.canonical_title == "Unrelated Adventure")
            .ok_or("game missing")?
            .id;
        let id = saga.shelf.id.clone();
        db.save_franchise(SaveFranchiseInput {
            id: Some(id.clone()),
            name: None,
            is_hidden: true,
            reset_automatic: false,
            edits: vec![
                FranchiseMembershipEdit {
                    game_id: excluded,
                    action: Action::Exclude,
                },
                FranchiseMembershipEdit {
                    game_id: unrelated,
                    action: Action::Include,
                },
            ],
        })
        .await?;
        let changed = db.get_franchise_catalog().await?;
        let changed = changed
            .iter()
            .find(|e| e.shelf.id == id)
            .ok_or("modified missing")?;
        assert!(changed.is_hidden && changed.has_overrides);
        assert_eq!(changed.shelf.games_count, 2);
        assert_eq!(changed.excluded_games[0].id, excluded);
        assert!(changed.shelf.games.iter().any(|g| g.id == unrelated));
        assert_eq!(db.list_games(&LibraryFilter::default()).await?.len(), 3);
        assert!(
            !db.get_dashboard_summary()
                .await?
                .franchise_shelves
                .iter()
                .any(|s| s.id == id)
        );
        db.import_chunk(
            &[
                sample_installation("steam", "100", "Resident Evil 5"),
                sample_installation("steam", "200", "Resident Evil 6"),
            ],
            false,
        )
        .await?;
        assert!(
            db.get_franchise_catalog()
                .await?
                .iter()
                .any(|e| e.shelf.id == id
                    && e.is_hidden
                    && e.excluded_games.iter().any(|g| g.id == excluded))
        );
        let custom = db
            .save_franchise(SaveFranchiseInput {
                id: None,
                name: Some("My series".into()),
                is_hidden: false,
                reset_automatic: false,
                edits: vec![FranchiseMembershipEdit {
                    game_id: unrelated,
                    action: Action::Include,
                }],
            })
            .await?;
        assert!(
            db.get_franchise_catalog()
                .await?
                .iter()
                .any(|e| e.shelf.id == custom && e.is_custom && e.shelf.games_count == 1)
        );
        let rejected = db
            .save_franchise(SaveFranchiseInput {
                id: Some(id.clone()),
                name: None,
                is_hidden: false,
                reset_automatic: false,
                edits: vec![FranchiseMembershipEdit {
                    game_id: Uuid::new_v4(),
                    action: Action::Include,
                }],
            })
            .await;
        assert!(rejected.is_err());
        assert!(
            db.get_franchise_catalog()
                .await?
                .iter()
                .any(|e| e.shelf.id == id && e.is_hidden)
        );
        db.save_franchise(SaveFranchiseInput {
            id: Some(id.clone()),
            name: None,
            is_hidden: false,
            reset_automatic: true,
            edits: vec![],
        })
        .await?;
        let restored = db.get_franchise_catalog().await?;
        let restored = restored
            .iter()
            .find(|e| e.shelf.id == id)
            .ok_or("restored missing")?;
        assert!(!restored.is_hidden && !restored.has_overrides);
        assert!(restored.shelf.games.iter().any(|g| g.id == excluded));
        assert!(!restored.shelf.games.iter().any(|g| g.id == unrelated));
        Ok(())
    }

    #[tokio::test]
    async fn incremental_batches_detect_edits_removals_and_expiry()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;
        let mut items = [
            sample_installation("steam", "100", "One"),
            sample_installation("steam", "200", "Two"),
        ];
        assert_eq!(db.import_chunk(&items, true).await?, 2);
        assert_eq!(db.import_chunk(&items, true).await?, 0);
        items[1].size_bytes = Some(4200);
        assert_eq!(db.import_chunk(&items, true).await?, 1);
        assert_eq!(db.import_chunk(&items, true).await?, 0);
        sqlx::query("DELETE FROM installations WHERE provider_game_id IN (SELECT id FROM provider_games WHERE external_id='200')").execute(db.pool()).await?;
        assert_eq!(db.import_chunk(&items, true).await?, 1);
        sqlx::query("UPDATE discovery_fingerprints SET checked_at=0")
            .execute(db.pool())
            .await?;
        assert_eq!(db.import_chunk(&items, true).await?, 2);
        assert_eq!(db.import_chunk(&items, false).await?, 2);
        assert_eq!(db.list_games(&LibraryFilter::default()).await?.len(), 2);
        Ok(())
    }

    #[tokio::test]
    async fn failed_batch_rolls_back_links_and_digests() -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;
        let items = [
            sample_installation("steam", "100", "One"),
            sample_installation("absent", "200", "Two"),
        ];
        assert!(db.import_chunk(&items, true).await.is_err());
        assert!(db.list_games(&LibraryFilter::default()).await?.is_empty());
        assert_eq!(db.import_chunk(&items[..1], true).await?, 1);
        Ok(())
    }

    #[tokio::test]
    async fn steam_checks_expire_and_never_block_manual_refresh()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;
        let items = [
            sample_installation("steam", "100", "One"),
            sample_installation("steam", "200", "Two"),
        ];
        db.import_chunk(&items, true).await?;
        let pending = |account| db.list_steam_games_for_achievement_sync(None, true, account);
        assert_eq!(pending("a").await?.len(), 2);
        db.record_steam_check("a", "100", "empty", 3600).await?;
        assert_eq!(pending("a").await?.len(), 1);
        assert_eq!(pending("b").await?.len(), 2);
        db.record_steam_check("a", "", "private", 3600).await?;
        assert!(pending("a").await?.is_empty());
        assert_eq!(
            db.list_steam_games_for_achievement_sync(None, false, "a")
                .await?
                .len(),
            2
        );
        db.clear_steam_check("a", "200").await?;
        assert_eq!(pending("a").await?.len(), 1);
        db.record_steam_check("a", "100", "transient", 0).await?;
        assert_eq!(pending("a").await?.len(), 2);
        assert_eq!(db.classify_steam_software(&[200, 200]).await?, 1);
        assert_eq!(db.classify_steam_software(&[200, 200]).await?, 0);
        assert_eq!(pending("a").await?.len(), 1);
        let total: i64 = sqlx::query_scalar("SELECT count(*) FROM achievements")
            .fetch_one(db.pool())
            .await?;
        assert_eq!(total, 0);
        Ok(())
    }

    #[tokio::test]
    async fn software_is_separate_and_excluded_from_all_game_statistics()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;
        db.set_preference("steam_software_appids", "[431960]")
            .await?;
        let mut software = sample_installation("steam", "431960", "Wallpaper Engine");
        software.playtime_seconds = Some(10000);
        let sid = db.upsert_discovered_installation(&software).await?;
        let mut game = sample_installation("steam", "620", "Portal 2");
        game.playtime_seconds = Some(3600);
        let gid = db.upsert_discovered_installation(&game).await?;
        let session = db
            .start_play_session(sid, None, "steam", Some("wallpaper.exe"), Some(123))
            .await?;
        db.checkpoint_play_session(session, 600).await?;
        assert_eq!(db.get_game_detail(sid).await?.game_kind, GameKind::Software);
        assert_eq!(db.list_games(&LibraryFilter::default()).await?[0].id, gid);
        assert_eq!(
            db.list_games(&LibraryFilter {
                software_only: true,
                ..Default::default()
            })
            .await?[0]
                .id,
            sid
        );
        db.upsert_achievements_batch(&[UpsertAchievementRecord {
            game_id: sid,
            provider_id: "steam".into(),
            external_game_id: "431960".into(),
            api_key: "SAMPLE".into(),
            name: "Software achievement".into(),
            description: None,
            icon_unlocked_url: None,
            icon_locked_url: None,
            is_hidden: false,
            is_unlocked: true,
            unlocked_at: Some(Utc::now()),
            rarity_percent: Some(1.0),
            source: AchievementSource::OfficialSteam,
        }])
        .await?;
        let stats = db.get_gamer_statistics_overview().await?;
        assert_eq!(stats.total_owned_games, 1);
        assert_eq!(stats.total_playtime_seconds, 3600);
        assert_eq!(stats.total_sessions_count, 0);
        assert_eq!(stats.nexus_tracked_seconds, 0);
        assert_eq!(stats.weekly_sessions_count, 0);
        assert_eq!(stats.weekly_total_seconds, 0);
        assert_eq!(stats.total_achievements, 0);
        assert_eq!(stats.perfect_games_count, 0);
        assert!(stats.active_session.is_none());
        assert!(stats.recent_sessions.is_empty());
        assert!(stats.top_played_games.iter().all(|g| g.game_id != sid));
        assert!(stats.weekly_top_games.iter().all(|g| g.game_id != sid));
        assert_eq!(stats.platform_breakdown[0].games_count, 1);
        assert_eq!(
            db.get_achievements_overview(None).await?.total_achievements,
            0
        );
        let dashboard = db.get_dashboard_summary().await?;
        assert_eq!(dashboard.total_games, 1);
        assert_eq!(dashboard.total_playtime_seconds, 3600);
        assert!(dashboard.recently_added.iter().all(|g| g.id != sid));
        assert_eq!(db.get_storage_overview().await?.total_installed_games, 2);
        db.upsert_discovered_installation(&software).await?;
        assert_eq!(db.get_game_detail(sid).await?.game_kind, GameKind::Software);
        assert_eq!(db.list_game_play_sessions(sid, 100).await?.len(), 1);
        Ok(())
    }

    #[tokio::test]
    async fn upsert_is_idempotent_and_preserves_user_edits()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;

        let inst = sample_installation("steam", "1030300", "Hollow Knight: Silksong");
        let id1 = db.upsert_discovered_installation(&inst).await?;

        db.update_game_user_data(
            id1,
            &UpdateGameUserData {
                backlog_status: Some(BacklogStatus::Playing),
                is_favorite: Some(true),
                personal_notes: Some("Boss incrível".into()),
                ..Default::default()
            },
        )
        .await?;

        let id2 = db.upsert_discovered_installation(&inst).await?;
        assert_eq!(id1, id2);

        let detail = db.get_game_detail(id1).await?;
        assert!(detail.is_favorite);
        assert_eq!(detail.backlog_status, BacklogStatus::Playing);
        assert_eq!(detail.personal_notes.as_deref(), Some("Boss incrível"));
        assert_eq!(detail.installations.len(), 1);
        Ok(())
    }

    #[tokio::test]
    async fn multiplatform_dedup_groups_by_alias_and_allows_reversible_ungroup()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;
        db.upsert_provider_descriptor(&sample_descriptor("gog", "GOG GALAXY"))
            .await?;

        let steam_game = sample_installation("steam", "870780", "Control Ultimate Edition");
        let steam_id = db.upsert_discovered_installation(&steam_game).await?;

        let mut gog_game = sample_installation("gog", "2049187585", "Control Ultimate Edition");
        gog_game.install_state = InstallState::Uninstalled;
        gog_game.install_path = String::new();
        gog_game.description = Some("Ação sobrenatural da Remedy".into());
        gog_game.developer = Some("Remedy Entertainment".into());
        gog_game.cross_platform_aliases = vec![("steam".into(), "870780".into())];
        gog_game.playtime_seconds = Some(3600);

        let gog_merged_id = db.upsert_discovered_installation(&gog_game).await?;
        assert_eq!(steam_id, gog_merged_id);

        let detail = db.get_game_detail(steam_id).await?;
        assert_eq!(detail.provider_games.len(), 2);
        assert!(detail.can_ungroup);
        assert_eq!(detail.developer.as_deref(), Some("Remedy Entertainment"));
        assert_eq!(detail.total_playtime_seconds, 3600);
        // Only the installed Steam version created an installation row
        assert_eq!(detail.installations.len(), 1);

        // Preferred platform switching
        let switched = db.set_preferred_platform(steam_id, "gog", None).await?;
        assert_eq!(switched.preferred_provider_id.as_deref(), Some("gog"));

        // Reversible ungroup
        let gog_pg_id = detail
            .provider_games
            .iter()
            .find(|pg| pg.provider_id == "gog")
            .ok_or("missing gog provider game")?
            .id;
        let split_detail = db.ungroup_provider_game(gog_pg_id).await?;
        assert_ne!(split_detail.id, steam_id);
        assert_eq!(split_detail.provider_games.len(), 1);

        let remaining = db.get_game_detail(steam_id).await?;
        assert_eq!(remaining.provider_games.len(), 1);
        assert!(!remaining.can_ungroup);
        Ok(())
    }

    #[tokio::test]
    async fn manual_game_can_be_updated_and_deleted_while_store_games_are_protected()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("manual", "Manual"))
            .await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;

        let manual = sample_installation("manual", "manual-1", "Celeste Classic");
        let manual_id = db.upsert_discovered_installation(&manual).await?;
        let steam_id = db
            .upsert_discovered_installation(&sample_installation("steam", "504230", "Celeste"))
            .await?;

        let mut edited = manual.clone();
        edited.title = "Celeste Modded".into();
        let updated = db.update_manual_game(manual_id, &edited).await?;
        assert_eq!(updated.canonical_title, "Celeste Modded");

        // Deleting a Steam game via delete_manual_game must fail
        assert!(db.delete_manual_game(steam_id).await.is_err());

        // Deleting the manual game succeeds
        db.delete_manual_game(manual_id).await?;
        assert!(db.get_game_detail(manual_id).await.is_err());
        Ok(())
    }

    #[tokio::test]
    async fn fts5_search_and_filters_work() -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;

        db.upsert_discovered_installation(&sample_installation("steam", "105600", "Terraria"))
            .await?;
        let mut palworld = sample_installation("steam", "1623730", "Palworld");
        palworld.install_state = InstallState::Uninstalled;
        palworld.install_path = String::new();
        db.upsert_discovered_installation(&palworld).await?;

        let games = db
            .list_games(&LibraryFilter {
                search: Some("Terr".into()),
                ..Default::default()
            })
            .await?;
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].canonical_title, "Terraria");

        let uninstalled = db
            .list_games(&LibraryFilter {
                not_installed_only: true,
                ..Default::default()
            })
            .await?;
        assert_eq!(uninstalled.len(), 1);
        assert_eq!(uninstalled[0].canonical_title, "Palworld");
        Ok(())
    }

    #[tokio::test]
    async fn locked_custom_artwork_survives_rescan() -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;

        let mut inst = sample_installation("steam", "105600", "Terraria");
        inst.cover_local_path = Some("H:\\Steam\\old_cover.jpg".into());
        let game_id = db.upsert_discovered_installation(&inst).await?;

        let updated = db
            .set_game_artwork(
                game_id,
                ArtworkKind::Cover,
                Some("C:\\Cache\\covers\\custom.png"),
                true,
            )
            .await?;
        assert_eq!(
            updated.cover_cache_path.as_deref(),
            Some("C:\\Cache\\covers\\custom.png")
        );
        assert!(
            updated
                .locked_fields
                .iter()
                .any(|f| f == "cover_cache_path")
        );

        inst.cover_local_path = Some("H:\\Steam\\new_steam_cover.jpg".into());
        db.upsert_discovered_installation(&inst).await?;

        let after_rescan = db.get_game_detail(game_id).await?;
        assert_eq!(
            after_rescan.cover_cache_path.as_deref(),
            Some("C:\\Cache\\covers\\custom.png")
        );
        Ok(())
    }

    #[tokio::test]
    async fn storage_overview_groups_by_volume_and_sorts_by_size_desc()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;

        let mut g1 = sample_installation("steam", "105600", "Terraria");
        g1.volume_root = Some("H:\\".into());
        g1.size_bytes = Some(1_000_000_000);
        db.upsert_discovered_installation(&g1).await?;

        let mut g2 = sample_installation("steam", "1623730", "Palworld");
        g2.volume_root = Some("D:\\".into());
        g2.install_path = "D:\\SteamLibrary\\steamapps\\common\\Palworld".into();
        g2.size_bytes = Some(40_000_000_000);
        db.upsert_discovered_installation(&g2).await?;

        let mut g3 = sample_installation("steam", "1888930", "The Last of Us Part I");
        g3.volume_root = Some("D:\\".into());
        g3.install_path = "D:\\SteamLibrary\\steamapps\\common\\TLOU".into();
        g3.size_bytes = Some(80_000_000_000);
        db.upsert_discovered_installation(&g3).await?;

        let overview = db.get_storage_overview().await?;
        assert_eq!(overview.total_installed_games, 3);
        assert_eq!(overview.total_size_bytes, 121_000_000_000);
        assert_eq!(overview.volumes.len(), 2);
        // D:\ has 120 GB so it appears before H:\ (1 GB)
        assert_eq!(overview.volumes[0].volume_root, "D:\\");
        assert_eq!(overview.volumes[0].installed_count, 2);
        assert_eq!(
            overview.volumes[0].games[0].canonical_title,
            "The Last of Us Part I"
        );
        assert_eq!(overview.volumes[1].volume_root, "H:\\");
        Ok(())
    }

    #[tokio::test]
    async fn reconcile_removes_uninstalled_game_and_marks_offline_volume_without_losing_user_data()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;

        let existing_root = if cfg!(windows) { "C:\\" } else { "/" };

        let mut installed_a = sample_installation("steam", "105600", "Terraria");
        installed_a.install_path = format!("{existing_root}Steam\\Terraria");
        installed_a.volume_root = Some(existing_root.into());
        installed_a.size_bytes = Some(500_000_000);
        let id_a = db.upsert_discovered_installation(&installed_a).await?;

        let mut uninstalled_b = sample_installation("steam", "3321460", "Crimson Desert");
        uninstalled_b.install_path = format!("{existing_root}Steam\\Crimson Desert");
        uninstalled_b.volume_root = Some(existing_root.into());
        uninstalled_b.size_bytes = Some(80_000_000_000);
        let id_b = db.upsert_discovered_installation(&uninstalled_b).await?;

        // User favorited & added notes to Crimson Desert before uninstalling it
        db.update_game_user_data(
            id_b,
            &UpdateGameUserData {
                is_favorite: Some(true),
                personal_notes: Some("Zerar depois".into()),
                ..Default::default()
            },
        )
        .await?;

        let mut offline_c = sample_installation("steam", "999999", "Offline Drive Game");
        offline_c.install_path = "Q:\\NonExistentOfflineDrive\\Game".into();
        offline_c.volume_root = Some("Q:\\NonExistentOfflineDrive\\".into());
        let id_c = db.upsert_discovered_installation(&offline_c).await?;

        // Next scan only reports Terraria as still installed on disk
        let active = vec![(
            "105600".to_string(),
            normalize_windows_path(&installed_a.install_path),
        )];
        let (removed, missing_vol) = db
            .reconcile_provider_installations("steam", &active)
            .await?;
        assert_eq!(removed, 1);
        assert_eq!(missing_vol, 1);

        // Terraria stays installed
        let detail_a = db.get_game_detail(id_a).await?;
        assert_eq!(detail_a.installations.len(), 1);
        assert_eq!(
            detail_a.installations[0].install_state,
            InstallState::Installed
        );

        // Crimson Desert is no longer installed or counted in storage, but stays in owned library with user data!
        let detail_b = db.get_game_detail(id_b).await?;
        assert!(detail_b.installations.is_empty());
        assert!(detail_b.is_favorite);
        assert_eq!(detail_b.personal_notes.as_deref(), Some("Zerar depois"));

        let installed_list = db
            .list_games(&LibraryFilter {
                installed_only: true,
                ..Default::default()
            })
            .await?;
        assert_eq!(installed_list.len(), 1);
        assert_eq!(installed_list[0].canonical_title, "Terraria");

        let storage = db.get_storage_overview().await?;
        assert_eq!(storage.total_installed_games, 1);
        assert_eq!(storage.total_size_bytes, 500_000_000);

        // Offline volume game is preserved as MissingVolume instead of deleted
        let detail_c = db.get_game_detail(id_c).await?;
        assert_eq!(detail_c.installations.len(), 1);
        assert_eq!(
            detail_c.installations[0].install_state,
            InstallState::MissingVolume
        );
        Ok(())
    }

    #[tokio::test]
    async fn accounts_and_sync_runs_reflect_provider_auth_status()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;
        db.upsert_provider_descriptor(&sample_descriptor("gog", "GOG GALAXY"))
            .await?;

        // Initially disconnected for auth-capable providers
        let initial = db.list_provider_statuses().await?;
        let steam_init = initial
            .iter()
            .find(|p| p.id == "steam")
            .ok_or("steam missing")?;
        assert_eq!(steam_init.auth_status, AuthStatus::Disconnected);

        // Upsert account (opaque ref only, no raw secret)
        let acc = db
            .upsert_account(&UpsertAccountRecord {
                provider_id: "gog".into(),
                external_account_id: "gog-user-42".into(),
                display_name: "GamerGOG".into(),
                avatar_url: None,
                auth_method: AuthMethod::Oauth2Pkce,
                credential_ref: "oauth_bundle".into(),
                status: AccountConnectionStatus::Connected,
                scopes: vec!["library:read".into()],
                expires_at: None,
            })
            .await?;
        assert_eq!(acc.display_name, "GamerGOG");

        let statuses = db.list_provider_statuses().await?;
        let gog = statuses
            .iter()
            .find(|p| p.id == "gog")
            .ok_or("gog missing")?;
        assert_eq!(
            gog.auth_status,
            AuthStatus::Connected {
                account_label: "GamerGOG".into()
            }
        );

        // Record a sync run and query history
        let run_id = Uuid::new_v4();
        db.start_sync_run(run_id, "gog", Some(acc.id), "manual")
            .await?;
        db.finish_sync_run(
            run_id,
            &SyncProviderResult {
                provider_id: "gog".into(),
                status: SyncRunStatus::Completed,
                items_synced: 183,
                items_added: 5,
                items_updated: 178,
                attempts: 1,
                duration_ms: 420,
                warning: None,
                error: None,
            },
        )
        .await?;

        let runs = db.list_recent_sync_runs(10).await?;
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0].items_synced, 183);
        assert_eq!(runs[0].status, SyncRunStatus::Completed);

        // Disconnect removes account and flips status back to Disconnected
        let removed_ref = db.delete_account_for_provider("gog").await?;
        assert_eq!(removed_ref.as_deref(), Some("oauth_bundle"));
        let after = db.list_provider_statuses().await?;
        let gog_after = after.iter().find(|p| p.id == "gog").ok_or("gog missing")?;
        assert_eq!(gog_after.auth_status, AuthStatus::Disconnected);
        Ok(())
    }

    #[tokio::test]
    async fn extras_are_scoped_to_their_store_and_never_replace_a_game()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        for provider in ["steam", "epic"] {
            db.upsert_provider_descriptor(&sample_descriptor(provider, provider))
                .await?;
        }
        let mut ids = Vec::new();
        for (provider, external, title) in [
            ("epic", "min", "Hades"),
            ("epic", "branch", "Hades Test Branch"),
            ("steam", "359550", "Rainbow Six Siege"),
            ("steam", "623990", "Rainbow Six Siege - Test Server"),
            ("steam", "ost", "Rainbow Six Siege - Original Soundtrack"),
            ("steam", "2", "Hades II"),
        ] {
            ids.push(
                db.upsert_discovered_installation(&sample_installation(provider, external, title))
                    .await?,
            );
        }
        sqlx::query("UPDATE provider_games SET game_id=? WHERE external_id='623990'")
            .bind(ids[2].to_string())
            .execute(db.pool())
            .await?;
        sqlx::query(
            "UPDATE games SET canonical_title='Rainbow Six Siege - Test Server' WHERE id=?",
        )
        .bind(ids[2].to_string())
        .execute(db.pool())
        .await?;
        let siege = db.get_game_detail(ids[2]).await?;
        assert_eq!(siege.canonical_title, "Rainbow Six Siege");
        assert_eq!(siege.provider_games.len(), 1);
        assert_eq!(siege.provider_games[0].external_id, "359550");
        assert_eq!(siege.extras.len(), 2);
        let server = siege
            .extras
            .iter()
            .find(|e| e.external_id == "623990")
            .ok_or("test server not found")?;
        let inst = Uuid::parse_str(
            server
                .installation_id
                .as_deref()
                .ok_or("missing test server installation")?,
        )?;
        assert!(!siege.installations.iter().any(|i| i.id == inst));
        let explicit = db.detail_for_installation(ids[2], Some(inst)).await?;
        assert!(explicit.installations.iter().any(|i| i.id == inst));
        assert_eq!(
            db.get_steam_app_id_for_game(ids[2]).await?.as_deref(),
            Some("359550")
        );
        assert!(
            siege
                .installations
                .iter()
                .all(|inst| inst.provider_game_id == siege.provider_games[0].id)
        );
        assert_eq!(
            db.get_game_detail(ids[0]).await?.extras[0].provider_id,
            "epic"
        );
        let cards = db.list_games(&LibraryFilter::default()).await?;
        assert_eq!(cards.len(), 3);
        assert!(cards.iter().any(|c| c.canonical_title == "Hades II"));
        assert!(
            cards
                .iter()
                .any(|c| c.canonical_title == "Rainbow Six Siege")
        );
        Ok(())
    }
    #[tokio::test]
    async fn gamewave_removal_migration_hides_provider_and_preserves_history()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("gamewave", "GameWave"))
            .await?;
        let item = sample_installation("gamewave", "port-1", "Port Fixture");
        let id = db.upsert_discovered_installation(&item).await?;
        let session = db
            .start_play_session(id, None, "gamewave", None, None)
            .await?;
        db.finish_play_session(session, 120).await?;

        for statement in include_str!("../migrations/0015_remove_gamewave.sql")
            .split(';')
            .map(str::trim)
            .filter(|s| {
                s.lines()
                    .any(|l| !l.trim().is_empty() && !l.trim().starts_with("--"))
            })
        {
            sqlx::query(statement).execute(&db.pool).await?;
        }

        assert!(
            !db.list_provider_statuses()
                .await?
                .iter()
                .any(|p| p.id == "gamewave")
        );
        assert!(db.list_games(&LibraryFilter::default()).await?.is_empty());
        let sessions: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM play_sessions WHERE game_id = ?1")
                .bind(id.to_string())
                .fetch_one(&db.pool)
                .await?;
        assert_eq!(sessions, 1);
        Ok(())
    }

    #[tokio::test]
    async fn incomplete_scans_preserve_identity_and_history()
    -> Result<(), Box<dyn std::error::Error>> {
        for provider in ["hydra", "epic", "gog"] {
            let db = NexusDatabase::connect_in_memory().await?;
            db.upsert_provider_descriptor(&sample_descriptor(provider, provider))
                .await?;
            let mut item = sample_installation(provider, "123", "GOG Game 123");
            let id = db.upsert_discovered_installation(&item).await?;
            db.mark_game_favorite(id).await?;
            let session = db
                .start_play_session(id, None, provider, None, None)
                .await?;
            db.finish_play_session(session, 120).await?;
            match provider {
                "epic" => {
                    db.remove_provider_dlc_entries(provider, &["123".into()])
                        .await?;
                }
                "gog" => {
                    db.cleanup_gog_placeholder_entries().await?;
                }
                _ => {
                    db.reconcile_provider_installations(provider, &[]).await?;
                    assert_eq!(db.list_games(&LibraryFilter::default()).await?.len(), 1);
                    db.reconcile_provider_installations(
                        provider,
                        &[("other".into(), "path".into())],
                    )
                    .await?;
                }
            }
            assert!(db.list_games(&LibraryFilter::default()).await?.is_empty());
            item.title = "Recovered title".into();
            assert_eq!(db.upsert_discovered_installation(&item).await?, id);
            let games = db.list_games(&LibraryFilter::default()).await?;
            assert_eq!(games.len(), 1);
            assert!(games[0].is_favorite);
            let duration: i64 =
                sqlx::query_scalar("SELECT duration_seconds FROM play_sessions WHERE game_id=?1")
                    .bind(id.to_string())
                    .fetch_one(db.pool())
                    .await?;
            assert_eq!(duration, 120);
        }
        Ok(())
    }

    #[tokio::test]
    async fn concurrent_wal_writers_keep_all_imports() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::tempdir()?;
        let path = tmp.path().join("concurrent.db");
        let db = NexusDatabase::connect_file(&path).await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;
        let other = NexusDatabase::connect_file(&path).await?;
        let import = |db: NexusDatabase, start: usize| async move {
            for i in start..start + 20 {
                let item = sample_installation("steam", &i.to_string(), &format!("Game {i}"));
                db.upsert_discovered_installation(&item).await?;
            }
            Ok::<_, crate::DatabaseError>(())
        };
        tokio::try_join!(import(db.clone(), 100), import(other.clone(), 200))?;
        assert_eq!(db.list_external_ids_for_provider("steam").await?.len(), 40);
        other.pool().close().await;
        db.pool().close().await;
        Ok(())
    }

    #[tokio::test]
    async fn cleanup_gog_placeholder_entries_removes_only_numeric_placeholders()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("gog", "GOG GALAXY"))
            .await?;

        let real_gog = sample_installation("gog", "1207658924", "The Witcher: Enhanced Edition");
        let placeholder = sample_installation("gog", "2139996491", "GOG Game 2139996491");
        db.upsert_discovered_installation(&real_gog).await?;
        db.upsert_discovered_installation(&placeholder).await?;

        let removed = db.cleanup_gog_placeholder_entries().await?;
        assert_eq!(removed, 1);

        let games = db.list_games(&LibraryFilter::default()).await?;
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].canonical_title, "The Witcher: Enhanced Edition");
        Ok(())
    }

    #[tokio::test]
    async fn achievements_honesty_rule_and_overview_work() -> Result<(), Box<dyn std::error::Error>>
    {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;

        let g1 = db
            .upsert_discovered_installation(&sample_installation("steam", "105600", "Terraria"))
            .await?;
        let g2 = db
            .upsert_discovered_installation(&sample_installation("steam", "504230", "Celeste"))
            .await?;

        // Honesty rule: game without achievement data must return completion_percent == None (NEVER 0%)
        let empty = db.list_game_achievements(g2).await?;
        assert_eq!(empty.total_count, 0);
        assert!(empty.completion_percent.is_none());

        let rows = [
            UpsertAchievementRecord {
                game_id: g1,
                provider_id: "steam".into(),
                external_game_id: "105600".into(),
                api_key: "TIMBER".into(),
                name: "Timber!!".into(),
                description: Some("Chop down your first tree.".into()),
                icon_unlocked_url: None,
                icon_locked_url: None,
                is_hidden: false,
                is_unlocked: true,
                unlocked_at: Some(Utc::now()),
                rarity_percent: Some(85.0),
                source: AchievementSource::OfficialSteam,
            },
            UpsertAchievementRecord {
                game_id: g1,
                provider_id: "steam".into(),
                external_game_id: "105600".into(),
                api_key: "SUPREME_HELPER".into(),
                name: "Supreme Helper Minion!".into(),
                description: Some("Complete 200 quests.".into()),
                icon_unlocked_url: None,
                icon_locked_url: None,
                is_hidden: false,
                is_unlocked: true,
                unlocked_at: Some(Utc::now()),
                rarity_percent: Some(3.4),
                source: AchievementSource::OfficialSteam,
            },
        ];
        let upserted = db.upsert_achievements_batch(&rows).await?;
        sqlx::query("CREATE TRIGGER reject_rewrites BEFORE UPDATE ON achievements BEGIN SELECT RAISE(ABORT,'unnecessary update'); END")
            .execute(db.pool()).await?;
        assert_eq!(db.upsert_achievements_batch(&rows).await?, 2);
        sqlx::query("DROP TRIGGER reject_rewrites")
            .execute(db.pool())
            .await?;
        assert_eq!(upserted, 2);

        let g1_summary = db.list_game_achievements(g1).await?;
        assert_eq!(g1_summary.total_count, 2);
        assert_eq!(g1_summary.unlocked_count, 2);
        assert_eq!(g1_summary.completion_percent, Some(100.0));
        assert_eq!(
            g1_summary.primary_source,
            Some(AchievementSource::OfficialSteam)
        );

        let overview = db.get_achievements_overview(None).await?;
        assert_eq!(overview.games_with_achievements, 1);
        assert_eq!(overview.total_achievements, 2);
        assert_eq!(overview.unlocked_achievements, 2);
        assert_eq!(overview.perfect_games_count, 1);
        assert_eq!(overview.rare_unlocked_count, 1);
        assert_eq!(overview.recent_unlocked.len(), 2);
        Ok(())
    }

    #[tokio::test]
    async fn play_session_lifecycle_recovery_and_non_double_counting_playtime()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;

        let mut inst = sample_installation("steam", "105600", "Terraria");
        inst.playtime_seconds = Some(3600); // 1h official baseline
        let game_id = db.upsert_discovered_installation(&inst).await?;

        // Start a NEXUS session AFTER the official snapshot -> total becomes 1h + 30m = 5400s
        let session_id = db
            .start_play_session(game_id, None, "steam", Some("Terraria.exe"), Some(4242))
            .await?;
        db.checkpoint_play_session(session_id, 1800).await?;
        db.checkpoint_play_session(session_id, 900).await?;

        let during = db.get_game_detail(game_id).await?;
        assert_eq!(during.total_playtime_seconds, 5400);
        assert_eq!(during.backlog_status, BacklogStatus::Playing);

        // Simulate app crash recovery of active session
        let recovered = db.recover_orphaned_sessions().await?;
        assert_eq!(recovered, 1);
        db.finish_play_session(session_id, 9999).await?;
        assert_eq!(db.recover_orphaned_sessions().await?, 0);
        assert!(db.get_active_play_session().await?.is_none());

        let sessions = db.list_recent_play_sessions(5).await?;
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].status, PlaySessionStatus::Recovered);
        assert_eq!(sessions[0].duration_seconds, 1800);

        // Now Steam syncs officially and reports 5400s (1h30m) — MUST NOT double count to 7200s!
        inst.playtime_seconds = Some(5400);
        db.upsert_discovered_installation(&inst).await?;
        let after_official_sync = db.get_game_detail(game_id).await?;
        assert_eq!(after_official_sync.total_playtime_seconds, 5400);

        let stats = db.get_gamer_statistics_overview().await?;
        assert_eq!(stats.total_owned_games, 1);
        assert_eq!(stats.total_playtime_seconds, 5400);
        assert_eq!(stats.nexus_tracked_seconds, 1800);
        assert_eq!(stats.total_sessions_count, 1);
        assert_eq!(stats.top_played_games.len(), 1);
        Ok(())
    }

    #[tokio::test]
    async fn personalized_home_recommends_by_4h_single_session_and_ranks_genres_by_playtime()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_descriptor("steam", "Steam"))
            .await?;

        let mut elden = sample_installation("steam", "1245620", "Elden Ring");
        elden.genres = vec!["RPG".into(), "Soulslike".into()];
        elden.developer = Some("FromSoftware".into());
        elden.description =
            Some("Dark fantasy open-world action RPG with challenging bosses.".into());
        let elden_id = db.upsert_discovered_installation(&elden).await?;

        let mut sekiro = sample_installation("steam", "814380", "Sekiro: Shadows Die Twice");
        sekiro.genres = vec!["Action".into(), "Soulslike".into()];
        sekiro.developer = Some("FromSoftware".into());
        sekiro.description = Some("Challenging sword combat with intense bosses.".into());
        let sekiro_id = db.upsert_discovered_installation(&sekiro).await?;

        let mut baldur = sample_installation("steam", "1086940", "Baldur's Gate 3");
        baldur.genres = vec!["RPG".into()];
        baldur.developer = Some("Larian Studios".into());
        let _baldur_id = db.upsert_discovered_installation(&baldur).await?;

        // Two 2.5h sessions (5h total) must NOT trigger "Porque você jogou muito" (requires single session >= 4h)
        let s1 = db
            .start_play_session(elden_id, None, "steam", Some("eldenring.exe"), Some(1))
            .await?;
        db.finish_play_session(s1, 9000).await?;
        db.finish_play_session(s1, 12).await?;
        assert_eq!(
            db.list_recent_play_sessions(1).await?[0].duration_seconds,
            9000
        );
        let s2 = db
            .start_play_session(elden_id, None, "steam", Some("eldenring.exe"), Some(2))
            .await?;
        db.finish_play_session(s2, 9000).await?;

        let dash_fallback = db.get_dashboard_summary().await?;
        let fallback_shelf = dash_fallback
            .because_you_played
            .as_ref()
            .ok_or("expected fallback shelf")?;
        assert!(fallback_shelf.is_fallback);
        assert_eq!(fallback_shelf.title, "Recomendados para você");

        // Now record ONE continuous 4.5h session (16200s >= 14400s) -> triggers dynamic title!
        let s3 = db
            .start_play_session(elden_id, None, "steam", Some("eldenring.exe"), Some(3))
            .await?;
        db.finish_play_session(s3, 16_200).await?;

        let dash = db.get_dashboard_summary().await?;
        assert_eq!(dash.continue_playing.len(), 1);
        assert_eq!(dash.continue_playing[0].id, elden_id);

        let shelf = dash
            .because_you_played
            .as_ref()
            .ok_or("expected personalized shelf")?;
        assert!(!shelf.is_fallback);
        assert_eq!(shelf.title, "Porque você jogou muito Elden Ring");
        assert!(shelf.games.iter().all(|g| g.id != elden_id));
        // Sekiro shares Soulslike + FromSoftware + description keywords -> ranked #1
        assert_eq!(shelf.games[0].id, sekiro_id);

        // Dynamic genre shelves: RPG & Soulslike have real playtime and >= 2 games each
        assert!(!dash.genre_shelves.is_empty());
        assert!(dash.genre_shelves.iter().all(|s| s.games.len() >= 2));
        Ok(())
    }
}
