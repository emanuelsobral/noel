use std::collections::HashMap;
use std::path::Path;
use std::str::FromStr;

use chrono::{DateTime, Utc};
use nexus_domain::{
    ArtworkKind, AuthStatus, BacklogStatus, CapabilityKey, CapabilityStatus, ClientDetection,
    DiscoveredInstallation, EntitlementType, GameCardSummary, GameDetail, GameKind,
    ImplementationStatus, InstallState, InstallationView, LaunchTargetKind, LaunchTargetView,
    LibraryFilter, LibrarySort, ProviderCapability, ProviderCategory, ProviderDescriptor,
    ProviderGameView, ProviderStatusView, UpdateGameUserData, ValidationStatus,
    normalize_sort_title, normalize_windows_path,
};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{QueryBuilder, Row, Sqlite, SqlitePool};
use uuid::Uuid;

use crate::DatabaseError;

static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

#[derive(Debug, Clone)]
pub struct NexusDatabase {
    pool: SqlitePool,
}

impl NexusDatabase {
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
            .busy_timeout(std::time::Duration::from_secs(5));

        let pool = SqlitePoolOptions::new()
            .max_connections(8)
            .connect_with(options)
            .await?;

        MIGRATOR.run(&pool).await?;
        Ok(Self { pool })
    }

    /// Opens an in-memory SQLite database for fast unit and integration testing.
    pub async fn connect_in_memory() -> Result<Self, DatabaseError> {
        let options = SqliteConnectOptions::from_str("sqlite::memory:")?.foreign_keys(true);

        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await?;

        MIGRATOR.run(&pool).await?;
        Ok(Self { pool })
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

        let mut tx = self.pool.begin().await?;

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

    /// Idempotently upserts a discovered game installation, preserving user-locked/edited fields.
    pub async fn upsert_discovered_installation(
        &self,
        item: &DiscoveredInstallation,
    ) -> Result<Uuid, DatabaseError> {
        let now = Utc::now().to_rfc3339();
        let normalized_path = normalize_windows_path(&item.install_path);
        let sort_title = normalize_sort_title(&item.title);
        let last_played_str = item.last_played_at.map(|dt| dt.to_rfc3339());

        let mut tx = self.pool.begin().await?;

        // Check if this (provider_id, external_id) already exists
        let existing_pg = sqlx::query(
            "SELECT id, game_id FROM provider_games WHERE provider_id = ?1 AND external_id = ?2",
        )
        .bind(&item.provider_id)
        .bind(&item.external_id)
        .fetch_optional(&mut *tx)
        .await?;

        let (game_id, provider_game_id) = if let Some(row) = existing_pg {
            let pg_id_str: String = row.try_get("id")?;
            let game_id_str: String = row.try_get("game_id")?;
            let pg_id = Uuid::parse_str(&pg_id_str)?;
            let g_id = Uuid::parse_str(&game_id_str)?;

            // Check locked fields on existing game before updating cover/banner/title
            let locked_raw: String =
                sqlx::query_scalar("SELECT locked_fields_json FROM games WHERE id = ?1")
                    .bind(&game_id_str)
                    .fetch_one(&mut *tx)
                    .await?;
            let locked_fields: Vec<String> = serde_json::from_str(&locked_raw).unwrap_or_default();
            let title_locked = locked_fields.iter().any(|f| f == "canonical_title");
            let cover_locked = locked_fields.iter().any(|f| f == "cover_cache_path");
            let banner_locked = locked_fields.iter().any(|f| f == "banner_cache_path");

            sqlx::query(
                r#"
                UPDATE games
                SET canonical_title = CASE WHEN ?1 THEN canonical_title ELSE ?2 END,
                    sort_title = CASE WHEN ?1 THEN sort_title ELSE ?3 END,
                    cover_cache_path = CASE WHEN ?4 OR ?5 IS NULL THEN cover_cache_path ELSE ?5 END,
                    banner_cache_path = CASE WHEN ?6 OR ?7 IS NULL THEN banner_cache_path ELSE ?7 END,
                    last_played_at = COALESCE(
                        CASE WHEN ?8 IS NOT NULL AND (last_played_at IS NULL OR ?8 > last_played_at) THEN ?8 ELSE last_played_at END,
                        last_played_at
                    ),
                    updated_at = ?9
                WHERE id = ?10
                "#,
            )
            .bind(i64::from(title_locked))
            .bind(&item.title)
            .bind(&sort_title)
            .bind(i64::from(cover_locked))
            .bind(&item.cover_local_path)
            .bind(i64::from(banner_locked))
            .bind(&item.banner_local_path)
            .bind(&last_played_str)
            .bind(&now)
            .bind(&game_id_str)
            .execute(&mut *tx)
            .await?;

            sqlx::query(
                r#"
                UPDATE provider_games
                SET raw_title = ?1,
                    commercial_origin = COALESCE(?2, commercial_origin),
                    entitlement_type = ?3,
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
            .execute(&mut *tx)
            .await?;

            (g_id, pg_id)
        } else {
            let g_id = Uuid::new_v4();
            let pg_id = Uuid::new_v4();
            let g_id_str = g_id.to_string();
            let pg_id_str = pg_id.to_string();

            sqlx::query(
                r#"
                INSERT INTO games (
                    id, canonical_title, sort_title, game_kind, backlog_status,
                    preferred_provider_id, cover_cache_path, banner_cache_path,
                    last_played_at, data_source, confidence, created_at, updated_at
                )
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1.0, ?11, ?11)
                "#,
            )
            .bind(&g_id_str)
            .bind(&item.title)
            .bind(&sort_title)
            .bind(item.game_kind.as_str())
            .bind(BacklogStatus::NeverPlayed.as_str())
            .bind(&item.provider_id)
            .bind(&item.cover_local_path)
            .bind(&item.banner_local_path)
            .bind(&last_played_str)
            .bind(&item.provider_id)
            .bind(&now)
            .execute(&mut *tx)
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
            .execute(&mut *tx)
            .await?;

            (g_id, pg_id)
        };

        // Refresh FTS5 row for this game
        Self::refresh_fts_tx(&mut tx, &game_id.to_string()).await?;

        // Upsert installation
        let pg_id_str = provider_game_id.to_string();
        let existing_inst: Option<String> = sqlx::query_scalar(
            "SELECT id FROM installations WHERE provider_game_id = ?1 AND normalized_path = ?2",
        )
        .bind(&pg_id_str)
        .bind(&normalized_path)
        .fetch_optional(&mut *tx)
        .await?;

        let installation_id = if let Some(inst_id_str) = existing_inst {
            sqlx::query(
                r#"
                UPDATE installations
                SET install_path = ?1,
                    volume_root = ?2,
                    size_bytes = ?3,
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
            .execute(&mut *tx)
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
            .execute(&mut *tx)
            .await?;
            inst_id
        };

        // Upsert launch target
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
        .execute(&mut *tx)
        .await?;

        tx.commit().await?;
        Ok(game_id)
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
                MAX(i.size_bytes) AS size_bytes,
                MAX(i.volume_root) AS volume_root,
                MAX(CASE i.install_state
                    WHEN 'installed' THEN 3
                    WHEN 'incomplete' THEN 2
                    WHEN 'missing_volume' THEN 1
                    ELSE 0
                END) AS install_rank
            FROM games g
            LEFT JOIN provider_games pg ON pg.game_id = g.id
            LEFT JOIN installations i ON i.provider_game_id = pg.id
            WHERE 1 = 1
            "#,
        );

        if !filter.include_hidden {
            qb.push(" AND g.is_hidden = 0");
        }
        if filter.favorites_only {
            qb.push(" AND g.is_favorite = 1");
        }
        if let Some(status) = filter.backlog_status {
            qb.push(" AND g.backlog_status = ")
                .push_bind(status.as_str());
        }
        if let Some(ref provider_id) = filter.provider_id
            && !provider_id.trim().is_empty()
        {
            qb.push(
                " AND EXISTS (SELECT 1 FROM provider_games pgf WHERE pgf.game_id = g.id AND pgf.provider_id = ",
            )
            .push_bind(provider_id.trim())
            .push(")");
        }
        if filter.installed_only {
            qb.push(
                " AND EXISTS (SELECT 1 FROM provider_games pgi JOIN installations ii ON ii.provider_game_id = pgi.id WHERE pgi.game_id = g.id AND ii.install_state = 'installed')",
            );
        }
        if let Some(ref volume_root) = filter.volume_root
            && !volume_root.trim().is_empty()
        {
            qb.push(
                " AND EXISTS (SELECT 1 FROM provider_games pgv JOIN installations iv ON iv.provider_game_id = pgv.id WHERE pgv.game_id = g.id AND UPPER(iv.volume_root) = UPPER(",
            )
            .push_bind(volume_root.trim())
            .push("))");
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
            LibrarySort::TitleAsc => qb.push(" ORDER BY g.sort_title ASC, g.canonical_title ASC"),
            LibrarySort::TitleDesc => {
                qb.push(" ORDER BY g.sort_title DESC, g.canonical_title DESC")
            }
            LibrarySort::SizeDesc => {
                qb.push(" ORDER BY COALESCE(size_bytes, 0) DESC, g.sort_title ASC")
            }
            LibrarySort::RecentPlayed => {
                qb.push(" ORDER BY COALESCE(g.last_played_at, '') DESC, g.sort_title ASC")
            }
            LibrarySort::PlaytimeDesc => {
                qb.push(" ORDER BY g.total_playtime_seconds DESC, g.sort_title ASC")
            }
        };

        let rows = qb.build().fetch_all(&self.pool).await?;
        let mut results = Vec::with_capacity(rows.len());

        for row in rows {
            let id_str: String = row.try_get("id")?;
            let provider_csv: Option<String> = row.try_get("provider_ids_csv")?;
            let provider_ids: Vec<String> = provider_csv
                .map(|s| {
                    s.split(',')
                        .filter(|p| !p.is_empty())
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default();
            let preferred_provider_id: Option<String> = row.try_get("preferred_provider_id")?;
            let primary_provider_id =
                preferred_provider_id.or_else(|| provider_ids.first().cloned());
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

            results.push(GameCardSummary {
                id: Uuid::parse_str(&id_str)?,
                canonical_title: row.try_get("canonical_title")?,
                sort_title: row.try_get("sort_title")?,
                game_kind: GameKind::from_db(&row.try_get::<String, _>("game_kind")?),
                backlog_status: BacklogStatus::from_db(
                    &row.try_get::<String, _>("backlog_status")?,
                ),
                is_favorite: row.try_get::<i64, _>("is_favorite")? != 0,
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
            });
        }

        Ok(results)
    }

    pub async fn get_game_detail(&self, game_id: Uuid) -> Result<GameDetail, DatabaseError> {
        let id_str = game_id.to_string();
        let row = sqlx::query("SELECT * FROM games WHERE id = ?1")
            .bind(&id_str)
            .fetch_optional(&self.pool)
            .await?
            .ok_or_else(|| DatabaseError::NotFound {
                entity: "game",
                id: id_str.clone(),
            })?;

        let pg_rows =
            sqlx::query("SELECT * FROM provider_games WHERE game_id = ?1 ORDER BY provider_id ASC")
                .bind(&id_str)
                .fetch_all(&self.pool)
                .await?;

        let mut provider_games = Vec::with_capacity(pg_rows.len());
        let mut pg_provider_map = HashMap::new();
        for pg in pg_rows {
            let pg_id = Uuid::parse_str(&pg.try_get::<String, _>("id")?)?;
            let provider_id: String = pg.try_get("provider_id")?;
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
                grouping_confidence: pg.try_get("grouping_confidence")?,
                last_seen_at,
            });
        }

        let inst_rows = sqlx::query(
            r#"
            SELECT i.*, pg.provider_id
            FROM installations i
            JOIN provider_games pg ON pg.id = i.provider_game_id
            WHERE pg.game_id = ?1
            ORDER BY i.install_state ASC, i.install_path ASC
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
            });
        }

        let genres_raw: String = row.try_get("genres_json")?;
        let locked_raw: String = row.try_get("locked_fields_json")?;
        let last_played_raw: Option<String> = row.try_get("last_played_at")?;
        let last_played_at = last_played_raw
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.with_timezone(&Utc));

        Ok(GameDetail {
            id: game_id,
            canonical_title: row.try_get("canonical_title")?,
            sort_title: row.try_get("sort_title")?,
            game_kind: GameKind::from_db(&row.try_get::<String, _>("game_kind")?),
            backlog_status: BacklogStatus::from_db(&row.try_get::<String, _>("backlog_status")?),
            is_favorite: row.try_get::<i64, _>("is_favorite")? != 0,
            is_hidden: row.try_get::<i64, _>("is_hidden")? != 0,
            preferred_provider_id: row.try_get("preferred_provider_id")?,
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

    pub async fn list_provider_statuses(&self) -> Result<Vec<ProviderStatusView>, DatabaseError> {
        let rows = sqlx::query(
            r#"
            SELECT
                p.*,
                (SELECT COUNT(DISTINCT pg.id) FROM provider_games pg WHERE pg.provider_id = p.id) AS total_games,
                (SELECT COUNT(DISTINCT pg.id)
                 FROM provider_games pg
                 JOIN installations i ON i.provider_game_id = pg.id
                 WHERE pg.provider_id = p.id AND i.install_state = 'installed') AS installed_games
            FROM providers p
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
                auth_status: AuthStatus::NotRequired,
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
            "SELECT DISTINCT volume_root FROM installations WHERE volume_root IS NOT NULL AND volume_root != '' ORDER BY volume_root ASC",
        )
        .fetch_all(&self.pool)
        .await?;
        Ok(rows)
    }

    pub async fn get_preference(&self, key: &str) -> Result<Option<String>, DatabaseError> {
        let value = sqlx::query_scalar("SELECT value_json FROM user_preferences WHERE key = ?1")
            .bind(key)
            .fetch_optional(&self.pool)
            .await?;
        Ok(value)
    }

    pub async fn set_preference(&self, key: &str, value_json: &str) -> Result<(), DatabaseError> {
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

#[cfg(test)]
mod tests {
    use nexus_domain::DiscoveredLaunchTarget;

    use super::*;

    fn sample_steam_descriptor() -> ProviderDescriptor {
        ProviderDescriptor {
            id: "steam".into(),
            display_name: "Steam".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.1.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::PartiallyValidated,
            capabilities: vec![ProviderCapability {
                key: CapabilityKey::DiscoverInstalled,
                status: CapabilityStatus::Supported,
                notes: Some("Leitura local VDF/ACF".into()),
            }],
        }
    }

    fn sample_installation(external_id: &str, title: &str) -> DiscoveredInstallation {
        DiscoveredInstallation {
            provider_id: "steam".into(),
            external_id: external_id.into(),
            title: title.into(),
            game_kind: GameKind::LauncherDependent,
            commercial_origin: Some("steam".into()),
            entitlement_type: EntitlementType::Unknown,
            install_path: format!("H:\\Games\\Steam\\steamapps\\common\\{title}"),
            volume_root: Some("H:\\".into()),
            size_bytes: Some(8_000_000_000),
            install_state: InstallState::Installed,
            discovery_source: format!("steam_acf:appmanifest_{external_id}.acf"),
            cover_local_path: None,
            banner_local_path: None,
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
    async fn upsert_is_idempotent_and_preserves_user_edits()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_steam_descriptor())
            .await?;

        let inst = sample_installation("1030300", "Hollow Knight: Silksong");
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

        // Re-import the exact same discovered installation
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
    async fn fts5_search_and_filters_work() -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_steam_descriptor())
            .await?;

        db.upsert_discovered_installation(&sample_installation("105600", "Terraria"))
            .await?;
        db.upsert_discovered_installation(&sample_installation("1623730", "Palworld"))
            .await?;

        let games = db
            .list_games(&LibraryFilter {
                search: Some("Terr".into()),
                ..Default::default()
            })
            .await?;
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].canonical_title, "Terraria");
        Ok(())
    }

    #[tokio::test]
    async fn locked_custom_artwork_survives_rescan() -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&sample_steam_descriptor())
            .await?;

        let mut inst = sample_installation("105600", "Terraria");
        inst.cover_local_path = Some("H:\\Steam\\old_cover.jpg".into());
        let game_id = db.upsert_discovered_installation(&inst).await?;

        // User applies custom cover from SteamGridDB or local file (locks field)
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

        // Rescan discovers original Steam cover — must NOT overwrite locked custom cover
        inst.cover_local_path = Some("H:\\Steam\\new_steam_cover.jpg".into());
        db.upsert_discovered_installation(&inst).await?;

        let after_rescan = db.get_game_detail(game_id).await?;
        assert_eq!(
            after_rescan.cover_cache_path.as_deref(),
            Some("C:\\Cache\\covers\\custom.png")
        );
        Ok(())
    }
}
