use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use nexus_database::NexusDatabase;
use nexus_domain::{
    ArtworkKind, BatchArtworkProgressEvent, BatchArtworkSummary, GameDetail, MAX_ARTWORK_BYTES,
    SteamGridDbAsset, SteamGridDbGame, SteamGridDbStatus, detect_valid_image_extension,
    validate_amazon_artwork_url, validate_epic_artwork_url, validate_steamgriddb_asset_url,
    validate_ubisoft_artwork_url, validate_xbox_artwork_url,
};
use reqwest::Client;
use serde::Deserialize;
use tokio_util::sync::CancellationToken;
use tracing::{debug, info, warn};
use uuid::Uuid;

use crate::CoreError;
use crate::events::EventSink;
use crate::paths::NexusPaths;

const SGDB_SERVICE_NAME: &str = "com.nexus.gaminghub.steamgriddb";
const SGDB_ACCOUNT_NAME: &str = "api_key";
const SGDB_BASE_URL: &str = "https://www.steamgriddb.com/api/v2";
const MAX_ARTWORK_BYTES_U64: u64 = MAX_ARTWORK_BYTES as u64;
const CACHE_EXTENSIONS: &[&str] = &["png", "jpg", "webp", "gif", "ico", "webm"];

#[derive(Debug, Deserialize)]
struct SgdbEnvelope<T> {
    success: bool,
    data: Option<T>,
    errors: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
struct RawSgdbGame {
    id: u64,
    name: String,
    #[serde(default)]
    types: Vec<String>,
    #[serde(default)]
    verified: bool,
}

#[derive(Debug, Deserialize)]
struct RawSgdbAuthor {
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawSgdbAsset {
    id: u64,
    #[serde(default)]
    score: i64,
    #[serde(default)]
    style: String,
    #[serde(default)]
    width: u32,
    #[serde(default)]
    height: u32,
    url: String,
    thumb: String,
    #[serde(default)]
    mime: String,
    author: Option<RawSgdbAuthor>,
}

#[derive(Clone)]
pub struct ArtworkService {
    db: NexusDatabase,
    paths: NexusPaths,
    http: Client,
}

impl ArtworkService {
    pub fn new(db: NexusDatabase, paths: NexusPaths) -> Result<Self, CoreError> {
        let http = Client::builder()
            .timeout(Duration::from_secs(60))
            .user_agent(concat!("NEXUS-Gaming-Hub/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| CoreError::Artwork(format!("falha ao inicializar cliente HTTP: {e}")))?;
        Ok(Self { db, paths, http })
    }

    fn keyring_entry() -> Result<keyring::Entry, CoreError> {
        keyring::Entry::new(SGDB_SERVICE_NAME, SGDB_ACCOUNT_NAME).map_err(|e| {
            CoreError::Credentials(format!("falha ao acessar Credential Manager: {e}"))
        })
    }

    fn load_api_key(&self) -> Result<Option<String>, CoreError> {
        let entry = Self::keyring_entry()?;
        match entry.get_password() {
            Ok(secret) => {
                let trimmed = secret.trim().to_string();
                if trimmed.is_empty() {
                    Ok(None)
                } else {
                    Ok(Some(trimmed))
                }
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(CoreError::Credentials(format!(
                "falha ao ler chave do Credential Manager: {err}"
            ))),
        }
    }

    pub fn steamgriddb_status(&self) -> Result<SteamGridDbStatus, CoreError> {
        let configured = self.load_api_key()?.is_some();
        Ok(SteamGridDbStatus {
            configured,
            storage_backend: "Windows Credential Manager".into(),
        })
    }

    pub fn set_steamgriddb_api_key(&self, raw_key: &str) -> Result<SteamGridDbStatus, CoreError> {
        let trimmed = raw_key.trim();
        if trimmed.len() < 8 {
            return Err(CoreError::Artwork(
                "chave de API do SteamGridDB inválida ou curta demais".into(),
            ));
        }
        if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
            return Err(CoreError::Artwork(
                "chave de API não pode conter espaços ou quebras de linha".into(),
            ));
        }
        let entry = Self::keyring_entry()?;
        entry.set_password(trimmed).map_err(|e| {
            CoreError::Credentials(format!("falha ao gravar chave no Credential Manager: {e}"))
        })?;
        info!("Chave de API SteamGridDB armazenada no Windows Credential Manager");
        Ok(SteamGridDbStatus {
            configured: true,
            storage_backend: "Windows Credential Manager".into(),
        })
    }

    pub fn delete_steamgriddb_api_key(&self) -> Result<SteamGridDbStatus, CoreError> {
        let entry = Self::keyring_entry()?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {
                info!("Chave de API SteamGridDB removida do Windows Credential Manager");
                Ok(SteamGridDbStatus {
                    configured: false,
                    storage_backend: "Windows Credential Manager".into(),
                })
            }
            Err(err) => Err(CoreError::Credentials(format!(
                "falha ao remover chave do Credential Manager: {err}"
            ))),
        }
    }

    fn require_api_key(&self) -> Result<String, CoreError> {
        self.load_api_key()?.ok_or_else(|| {
            CoreError::Artwork(
                "Chave de API do SteamGridDB não configurada. Adicione sua chave gratuita em Configurações."
                    .into(),
            )
        })
    }

    pub async fn search_steamgriddb_games(
        &self,
        query: &str,
    ) -> Result<Vec<SteamGridDbGame>, CoreError> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Ok(Vec::new());
        }
        let key = self.require_api_key()?;
        let mut url = reqwest::Url::parse(&format!("{SGDB_BASE_URL}/search/autocomplete"))
            .map_err(|e| CoreError::Artwork(format!("URL inválida: {e}")))?;
        {
            let Ok(mut segments) = url.path_segments_mut() else {
                return Err(CoreError::Artwork("falha ao montar URL de busca".into()));
            };
            segments.push(trimmed);
        }

        let resp = self
            .http
            .get(url)
            .bearer_auth(&key)
            .send()
            .await
            .map_err(|e| CoreError::Artwork(format!("falha ao consultar SteamGridDB: {e}")))?;

        let status = resp.status();
        if status.as_u16() == 401 {
            return Err(CoreError::Artwork(
                "Chave de API do SteamGridDB rejeitada (401). Verifique sua chave em Configurações."
                    .into(),
            ));
        }
        if !status.is_success() {
            return Err(CoreError::Artwork(format!(
                "SteamGridDB retornou status HTTP {status}"
            )));
        }

        let envelope: SgdbEnvelope<Vec<RawSgdbGame>> = resp.json().await.map_err(|e| {
            CoreError::Artwork(format!("resposta JSON inválida do SteamGridDB: {e}"))
        })?;

        if !envelope.success {
            let reason = envelope
                .errors
                .map(|v| v.join("; "))
                .unwrap_or_else(|| "erro desconhecido".into());
            return Err(CoreError::Artwork(format!("SteamGridDB: {reason}")));
        }

        Ok(envelope
            .data
            .unwrap_or_default()
            .into_iter()
            .map(|g| SteamGridDbGame {
                id: g.id,
                name: g.name,
                types: g.types,
                verified: g.verified,
            })
            .collect())
    }

    /// Resolves matching SteamGridDB games for a canonical NEXUS game:
    /// prefers exact Steam AppID lookup when available, falling back to title search.
    pub async fn resolve_steamgriddb_games_for_game(
        &self,
        game_id: Uuid,
    ) -> Result<Vec<SteamGridDbGame>, CoreError> {
        let detail = self.db.get_game_detail(game_id).await?;
        let key = self.require_api_key()?;

        let mut results = Vec::new();
        let steam_app_id = detail.provider_games.iter().find_map(|pg| {
            if pg.provider_id == "steam" && pg.external_id.chars().all(|c| c.is_ascii_digit()) {
                return Some(pg.external_id.as_str());
            }
            if pg.provider_id == "hydra"
                && let Some(appid) = pg.external_id.strip_prefix("hydra4-steam:")
                && !appid.is_empty()
                && appid.chars().all(|c| c.is_ascii_digit())
            {
                return Some(appid);
            }
            None
        });

        if let Some(appid) = steam_app_id {
            let url = format!("{SGDB_BASE_URL}/games/steam/{appid}");
            if let Ok(resp) = self.http.get(&url).bearer_auth(&key).send().await
                && resp.status().is_success()
                && let Ok(env) = resp.json::<SgdbEnvelope<RawSgdbGame>>().await
                && env.success
                && let Some(g) = env.data
            {
                results.push(SteamGridDbGame {
                    id: g.id,
                    name: g.name,
                    types: g.types,
                    verified: g.verified,
                });
            }
        }

        if results.is_empty() {
            results = self
                .search_steamgriddb_games(&detail.canonical_title)
                .await?;
        }

        Ok(results)
    }

    /// Fill empty logo slots in the background, keeping manual choices authoritative even
    /// when a user changes artwork while the network request is in flight.
    pub async fn fill_library_logos(&self, changed: impl Fn(Uuid)) -> Result<(), CoreError> {
        static WORKER: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
        let Ok(_worker) = WORKER.try_lock() else {
            return Ok(());
        };
        if self.load_api_key()?.is_none() {
            return Ok(());
        }
        let mut games = self.db.list_games(&Default::default()).await?;
        games.sort_by_key(|g| (!g.is_installed, std::cmp::Reverse(g.last_played_at)));
        let attempts: Vec<String> = sqlx::query_scalar("SELECT game_id FROM logo_lookup_attempts WHERE attempted_at > datetime('now','-1 day')")
            .fetch_all(self.db.pool()).await.map_err(nexus_database::DatabaseError::from)?;
        let recent: std::collections::HashSet<_> = attempts.into_iter().collect();
        for card in games {
            crate::background::checkpoint().await;
            if card.logo_cache_path.is_some() || recent.contains(&card.id.to_string()) {
                continue;
            }
            let detail = self.db.get_game_detail(card.id).await?;
            if detail.logo_cache_path.is_some()
                || detail
                    .locked_fields
                    .iter()
                    .any(|key| key == "logo_cache_path")
            {
                continue;
            }
            sqlx::query("INSERT OR REPLACE INTO logo_lookup_attempts VALUES(?1,datetime('now'))")
                .bind(card.id.to_string())
                .execute(self.db.pool())
                .await
                .map_err(nexus_database::DatabaseError::from)?;
            let result = self
                .fetch_missing_logo(card.id, &card.canonical_title)
                .await;
            if matches!(result, Ok(true)) {
                changed(card.id);
            }
            tokio::time::sleep(Duration::from_millis(800)).await;
        }
        Ok(())
    }

    async fn fetch_missing_logo(&self, id: Uuid, title: &str) -> Result<bool, CoreError> {
        let candidates = self.resolve_steamgriddb_games_for_game(id).await?;
        let key = nexus_domain::normalize_dedup_title(title);
        let mut matches = candidates
            .iter()
            .filter(|g| nexus_domain::normalize_dedup_title(&g.name) == key);
        let Some(game) = matches.next() else {
            return Ok(false);
        };
        if matches.next().is_some() {
            return Ok(false);
        }
        let assets = self
            .list_steamgriddb_assets(game.id, ArtworkKind::Logo, Some("static"))
            .await?;
        let Some(asset) = assets.first() else {
            return Ok(false);
        };
        let url = validate_steamgriddb_asset_url(&asset.url)?;
        let mut response = self
            .http
            .get(url)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|_| CoreError::Artwork("Logo indisponível".into()))?;
        let mut bytes = Vec::new();
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|_| CoreError::Artwork("Falha ao receber logo".into()))?
        {
            if bytes.len() + chunk.len() > 8 * 1024 * 1024 {
                return Ok(false);
            }
            bytes.extend_from_slice(&chunk);
        }
        let ext = detect_valid_image_extension(&bytes)?;
        let path = self
            .paths
            .logos_dir
            .join(format!("{id}-auto-{}.{ext}", Uuid::new_v4()));
        tokio::fs::write(&path, bytes).await?;
        let write=sqlx::query("UPDATE games SET logo_cache_path=?1 WHERE id=?2 AND logo_cache_path IS NULL AND NOT EXISTS (SELECT 1 FROM json_each(games.locked_fields_json) WHERE value='logo_cache_path')")
            .bind(path.to_string_lossy().as_ref()).bind(id.to_string()).execute(self.db.pool()).await;
        if !write.as_ref().is_ok_and(|r| r.rows_affected() == 1) {
            let _ = tokio::fs::remove_file(path).await;
        }
        Ok(write
            .map_err(nexus_database::DatabaseError::from)?
            .rows_affected()
            == 1)
    }

    pub async fn list_steamgriddb_assets(
        &self,
        sgdb_game_id: u64,
        kind: ArtworkKind,
        media_filter: Option<&str>,
    ) -> Result<Vec<SteamGridDbAsset>, CoreError> {
        let key = self.require_api_key()?;
        let types_param = match media_filter.unwrap_or("all") {
            "static" => "static",
            "animated" => "animated",
            _ => "static,animated",
        };
        let url = match kind {
            ArtworkKind::Cover => format!(
                "{SGDB_BASE_URL}/grids/game/{sgdb_game_id}?dimensions=600x900,342x482,660x930&types={types_param}&nsfw=false&limit=48"
            ),
            ArtworkKind::Banner => {
                format!(
                    "{SGDB_BASE_URL}/heroes/game/{sgdb_game_id}?types={types_param}&nsfw=false&limit=48"
                )
            }
            ArtworkKind::Logo => {
                format!(
                    "{SGDB_BASE_URL}/logos/game/{sgdb_game_id}?types={types_param}&nsfw=false&limit=48"
                )
            }
            ArtworkKind::Icon => {
                format!(
                    "{SGDB_BASE_URL}/icons/game/{sgdb_game_id}?types={types_param}&nsfw=false&limit=48"
                )
            }
        };

        debug!(
            sgdb_game_id,
            kind = kind.as_str(),
            "Consultando artes no SteamGridDB"
        );

        let resp = self
            .http
            .get(&url)
            .bearer_auth(&key)
            .send()
            .await
            .map_err(|e| {
                CoreError::Artwork(format!("falha ao buscar artes no SteamGridDB: {e}"))
            })?;

        let status = resp.status();
        if status.as_u16() == 401 {
            return Err(CoreError::Artwork(
                "Chave de API do SteamGridDB rejeitada (401). Verifique sua chave em Configurações."
                    .into(),
            ));
        }
        if status.as_u16() == 404 {
            return Ok(Vec::new());
        }
        if !status.is_success() {
            return Err(CoreError::Artwork(format!(
                "SteamGridDB retornou status HTTP {status}"
            )));
        }

        let envelope: SgdbEnvelope<Vec<RawSgdbAsset>> = resp
            .json()
            .await
            .map_err(|e| CoreError::Artwork(format!("resposta JSON inválida: {e}")))?;

        if !envelope.success {
            return Ok(Vec::new());
        }

        let mut assets = Vec::new();
        for raw in envelope.data.unwrap_or_default() {
            // Only forward assets hosted on verified HTTPS SteamGridDB CDN hosts
            if validate_steamgriddb_asset_url(&raw.url).is_ok()
                && validate_steamgriddb_asset_url(&raw.thumb).is_ok()
            {
                assets.push(SteamGridDbAsset {
                    id: raw.id,
                    score: raw.score,
                    style: raw.style,
                    width: raw.width,
                    height: raw.height,
                    url: raw.url,
                    thumb: raw.thumb,
                    mime: raw.mime,
                    author_name: raw.author.and_then(|a| a.name),
                });
            }
        }

        Ok(assets)
    }

    fn cache_dir_for(&self, kind: ArtworkKind) -> &Path {
        match kind {
            ArtworkKind::Cover => &self.paths.covers_dir,
            ArtworkKind::Banner => &self.paths.banners_dir,
            ArtworkKind::Logo => &self.paths.logos_dir,
            ArtworkKind::Icon => &self.paths.icons_dir,
        }
    }

    /// Removes all locally cached game icon files inside NEXUS's own `cache/icons` directory
    /// and clears `games.icon_cache_path` in SQLite.
    pub async fn purge_cached_icons(&self) -> Result<usize, CoreError> {
        let mut removed = 0usize;
        if self.paths.icons_dir.try_exists()? {
            for entry in std::fs::read_dir(&self.paths.icons_dir)? {
                crate::background::checkpoint().await;
                let entry = entry?;
                if entry.file_type()?.is_file() {
                    std::fs::remove_file(entry.path())?;
                    removed += 1;
                }
            }
        }
        let _ = self.db.clear_all_game_icons().await?;
        Ok(removed)
    }

    fn save_validated_bytes(
        &self,
        game_id: Uuid,
        kind: ArtworkKind,
        bytes: &[u8],
    ) -> Result<PathBuf, CoreError> {
        let ext = detect_valid_image_extension(bytes)?;
        let dir = self.cache_dir_for(kind);
        std::fs::create_dir_all(dir)?;

        // Clean up any prior extension for the same game/slot to keep cache tidy
        for old_ext in CACHE_EXTENSIONS {
            let old = dir.join(format!("{game_id}.{old_ext}"));
            if old.exists() {
                let _ = std::fs::remove_file(old);
            }
        }

        let dest = dir.join(format!("{game_id}.{ext}"));
        std::fs::write(&dest, bytes)?;
        Ok(dest)
    }

    /// Downloads a verified SteamGridDB CDN asset into `%LOCALAPPDATA%\NEXUS\cache\...`,
    /// verifies magic bytes + 10 MB limit, saves locally, and locks the field in SQLite.
    pub async fn apply_remote_artwork(
        &self,
        game_id: Uuid,
        kind: ArtworkKind,
        image_url: &str,
    ) -> Result<GameDetail, CoreError> {
        // Ensure canonical game exists first
        let _ = self.db.get_game_detail(game_id).await?;
        let validated_url = validate_steamgriddb_asset_url(image_url)?;

        let resp = self
            .http
            .get(&validated_url)
            .send()
            .await
            .map_err(|e| CoreError::Artwork(format!("falha ao baixar arte: {e}")))?;

        if !resp.status().is_success() {
            return Err(CoreError::Artwork(format!(
                "download da arte falhou com status HTTP {}",
                resp.status()
            )));
        }
        if let Some(len) = resp.content_length()
            && len > MAX_ARTWORK_BYTES_U64
        {
            let mb = len as f64 / (1024.0 * 1024.0);
            return Err(CoreError::Artwork(format!(
                "arte remota ({mb:.1} MB) excede o limite seguro de 100 MB"
            )));
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| CoreError::Artwork(format!("falha ao ler bytes da arte: {e}")))?;
        if bytes.len() > MAX_ARTWORK_BYTES {
            let mb = bytes.len() as f64 / (1024.0 * 1024.0);
            return Err(CoreError::Artwork(format!(
                "arte remota ({mb:.1} MB) excede o limite seguro de 100 MB"
            )));
        }

        let dest = self.save_validated_bytes(game_id, kind, &bytes)?;
        let dest_str = dest.to_string_lossy().to_string();
        info!(game_id = %game_id, kind = kind.as_str(), "Arte SteamGridDB salva em cache local");

        Ok(self
            .db
            .set_game_artwork(game_id, kind, Some(&dest_str), true)
            .await?)
    }

    /// Validates a user-selected local image file, copies it into NEXUS cache, and locks the field.
    pub async fn apply_local_artwork(
        &self,
        game_id: Uuid,
        kind: ArtworkKind,
        local_path: &str,
    ) -> Result<GameDetail, CoreError> {
        let _ = self.db.get_game_detail(game_id).await?;

        let src = Path::new(local_path.trim());
        if !src.is_absolute() || !src.is_file() {
            return Err(CoreError::Artwork(
                "arquivo de imagem local inválido ou inexistente".into(),
            ));
        }

        let meta = std::fs::metadata(src)?;
        if meta.len() > MAX_ARTWORK_BYTES_U64 {
            let mb = meta.len() as f64 / (1024.0 * 1024.0);
            return Err(CoreError::Artwork(format!(
                "arquivo de arte ({mb:.1} MB) excede o limite máximo de 100 MB"
            )));
        }

        let bytes = std::fs::read(src)?;
        let dest = self.save_validated_bytes(game_id, kind, &bytes)?;
        let dest_str = dest.to_string_lossy().to_string();
        info!(game_id = %game_id, kind = kind.as_str(), "Arte local copiada para cache do NEXUS");

        Ok(self
            .db
            .set_game_artwork(game_id, kind, Some(&dest_str), true)
            .await?)
    }

    /// Clears custom artwork for a slot, deletes the cached file (only if inside NEXUS cache),
    /// and unlocks the field so automatic discovery can repopulate it.
    pub async fn reset_artwork(
        &self,
        game_id: Uuid,
        kind: ArtworkKind,
    ) -> Result<GameDetail, CoreError> {
        let dir = self.cache_dir_for(kind);
        for ext in CACHE_EXTENSIONS {
            let candidate = dir.join(format!("{game_id}.{ext}"));
            if candidate.is_file() {
                let _ = std::fs::remove_file(candidate);
            }
        }

        Ok(self.db.set_game_artwork(game_id, kind, None, false).await?)
    }

    /// Opt-in, rate-limited, cancellable batch fetcher that fills ONLY missing cover/banner slots
    /// from SteamGridDB without ever overwriting existing or user-locked artwork.
    pub async fn fill_missing_artwork(
        &self,
        events: Arc<dyn EventSink>,
        cancel: CancellationToken,
    ) -> Result<BatchArtworkSummary, CoreError> {
        let _ = self.require_api_key()?;
        let missing = self.db.list_games_missing_artwork().await?;
        let total = missing.len();
        let mut processed = 0usize;
        let mut updated = 0usize;
        let mut skipped = 0usize;
        let mut failed = 0usize;

        for (game_id, title) in missing {
            if cancel.is_cancelled() {
                events.emit_batch_artwork_progress(BatchArtworkProgressEvent {
                    processed,
                    total,
                    updated,
                    skipped,
                    failed,
                    current_game_title: None,
                    done: true,
                    cancelled: true,
                });
                return Ok(BatchArtworkSummary {
                    processed,
                    total,
                    updated,
                    skipped,
                    failed,
                    cancelled: true,
                });
            }

            events.emit_batch_artwork_progress(BatchArtworkProgressEvent {
                processed,
                total,
                updated,
                skipped,
                failed,
                current_game_title: Some(title.clone()),
                done: false,
                cancelled: false,
            });

            let Ok(detail) = self.db.get_game_detail(game_id).await else {
                skipped += 1;
                processed += 1;
                continue;
            };

            let needs_cover = detail.cover_cache_path.is_none()
                && !detail.locked_fields.iter().any(|f| f == "cover_cache_path");
            let needs_banner = detail.banner_cache_path.is_none()
                && !detail
                    .locked_fields
                    .iter()
                    .any(|f| f == "banner_cache_path");

            if !needs_cover && !needs_banner {
                skipped += 1;
                processed += 1;
                continue;
            }

            let sgdb_games = match self.resolve_steamgriddb_games_for_game(game_id).await {
                Ok(g) => g,
                Err(err) => {
                    warn!(game = %title, error = %err, "Falha ao resolver jogo no SteamGridDB em lote");
                    failed += 1;
                    processed += 1;
                    tokio::time::sleep(Duration::from_millis(300)).await;
                    continue;
                }
            };

            let Some(best_game) = sgdb_games.first() else {
                skipped += 1;
                processed += 1;
                tokio::time::sleep(Duration::from_millis(250)).await;
                continue;
            };

            let mut any_updated = false;
            if needs_cover
                && let Ok(assets) = self
                    .list_steamgriddb_assets(best_game.id, ArtworkKind::Cover, Some("static"))
                    .await
                && let Some(first) = assets.first()
                && self
                    .apply_remote_artwork_inner(game_id, ArtworkKind::Cover, &first.url, false)
                    .await
                    .is_ok()
            {
                any_updated = true;
            }

            if needs_banner
                && !cancel.is_cancelled()
                && let Ok(assets) = self
                    .list_steamgriddb_assets(best_game.id, ArtworkKind::Banner, Some("static"))
                    .await
                && let Some(first) = assets.first()
                && self
                    .apply_remote_artwork_inner(game_id, ArtworkKind::Banner, &first.url, false)
                    .await
                    .is_ok()
            {
                any_updated = true;
            }

            if any_updated {
                updated += 1;
            } else {
                skipped += 1;
            }
            processed += 1;
            tokio::time::sleep(Duration::from_millis(350)).await;
        }

        events.emit_batch_artwork_progress(BatchArtworkProgressEvent {
            processed,
            total,
            updated,
            skipped,
            failed,
            current_game_title: None,
            done: true,
            cancelled: false,
        });

        Ok(BatchArtworkSummary {
            processed,
            total,
            updated,
            skipped,
            failed,
            cancelled: false,
        })
    }

    /// Automatically populates the first SteamGridDB artwork (cover, banner, logo) for games of
    /// specialized local providers (e.g., `hydra`, `gamewave`) that don't ship local covers.
    /// - Uses verified `cover_url` from `source_metadata_json` directly if available (no API key needed).
    /// - When a SteamGridDB API key is configured in Windows Credential Manager, resolves the game
    ///   (by exact Steam AppID first, then title search) and caches the first Grid, Hero, and Logo.
    /// - Never overwrites existing or user-locked artwork; silently no-ops when offline or unconfigured.
    pub async fn auto_fill_provider_missing_artwork(
        &self,
        provider_id: &str,
        cancel: &CancellationToken,
    ) -> usize {
        let Ok(cards) = self
            .db
            .list_games(&nexus_domain::LibraryFilter {
                provider_id: Some(provider_id.to_string()),
                include_hidden: true,
                ..Default::default()
            })
            .await
        else {
            return 0;
        };

        let has_api_key = self.load_api_key().ok().flatten().is_some();
        let mut updated = 0usize;

        for card in cards.into_iter().take(25) {
            if !crate::background::proceed(cancel).await {
                break;
            }
            let Ok(detail) = self.db.get_game_detail(card.id).await else {
                continue;
            };

            let mut needs_cover = detail.cover_cache_path.is_none()
                && !detail.locked_fields.iter().any(|f| f == "cover_cache_path");
            let needs_banner = detail.banner_cache_path.is_none()
                && !detail
                    .locked_fields
                    .iter()
                    .any(|f| f == "banner_cache_path");
            let needs_logo = detail.logo_cache_path.is_none()
                && !detail.locked_fields.iter().any(|f| f == "logo_cache_path");

            if !needs_cover && !needs_banner && !needs_logo {
                continue;
            }

            let mut any_updated = false;

            // 1. Direct verified SteamGridDB CDN cover_url embedded in provider metadata (e.g., GameWave library.json)
            if needs_cover {
                let meta_cover = self
                    .db
                    .get_provider_metadata_json(card.id, provider_id)
                    .await
                    .ok()
                    .flatten()
                    .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
                    .and_then(|v| {
                        v.get("cover_url")
                            .and_then(|c| c.as_str())
                            .map(str::to_string)
                    });
                if let Some(url) = meta_cover
                    && validate_steamgriddb_asset_url(&url).is_ok()
                    && tokio::time::timeout(
                        Duration::from_secs(10),
                        self.apply_remote_artwork_inner(card.id, ArtworkKind::Cover, &url, false),
                    )
                    .await
                    .is_ok_and(|r| r.is_ok())
                {
                    needs_cover = false;
                    any_updated = true;
                }
            }

            // 2. SteamGridDB API automatic first-result fill when key is configured
            if has_api_key && (needs_cover || needs_banner || needs_logo) && !cancel.is_cancelled()
            {
                let sgdb_games = tokio::time::timeout(
                    Duration::from_secs(10),
                    self.resolve_steamgriddb_games_for_game(card.id),
                )
                .await
                .ok()
                .and_then(Result::ok)
                .unwrap_or_default();

                if let Some(best) = sgdb_games.first() {
                    if needs_cover
                        && !cancel.is_cancelled()
                        && let Ok(Ok(assets)) = tokio::time::timeout(
                            Duration::from_secs(10),
                            self.list_steamgriddb_assets(best.id, ArtworkKind::Cover, None),
                        )
                        .await
                        && let Some(first) = assets.first()
                        && tokio::time::timeout(
                            Duration::from_secs(15),
                            self.apply_remote_artwork_inner(
                                card.id,
                                ArtworkKind::Cover,
                                &first.url,
                                false,
                            ),
                        )
                        .await
                        .is_ok_and(|r| r.is_ok())
                    {
                        any_updated = true;
                    }

                    if needs_banner
                        && !cancel.is_cancelled()
                        && let Ok(Ok(assets)) = tokio::time::timeout(
                            Duration::from_secs(10),
                            self.list_steamgriddb_assets(best.id, ArtworkKind::Banner, None),
                        )
                        .await
                        && let Some(first) = assets.first()
                        && tokio::time::timeout(
                            Duration::from_secs(15),
                            self.apply_remote_artwork_inner(
                                card.id,
                                ArtworkKind::Banner,
                                &first.url,
                                false,
                            ),
                        )
                        .await
                        .is_ok_and(|r| r.is_ok())
                    {
                        any_updated = true;
                    }

                    if needs_logo
                        && !cancel.is_cancelled()
                        && let Ok(Ok(assets)) = tokio::time::timeout(
                            Duration::from_secs(10),
                            self.list_steamgriddb_assets(best.id, ArtworkKind::Logo, None),
                        )
                        .await
                        && let Some(first) = assets.first()
                        && tokio::time::timeout(
                            Duration::from_secs(15),
                            self.apply_remote_artwork_inner(
                                card.id,
                                ArtworkKind::Logo,
                                &first.url,
                                false,
                            ),
                        )
                        .await
                        .is_ok_and(|r| r.is_ok())
                    {
                        any_updated = true;
                    }
                }
            }

            if any_updated {
                updated += 1;
                info!(
                    provider = provider_id,
                    game = %card.canonical_title,
                    "Arte inicial do SteamGridDB preenchida automaticamente"
                );
            }
            tokio::time::sleep(Duration::from_millis(150)).await;
        }

        updated
    }

    /// Background helper that caches official Amazon Games covers (`m.media-amazon.com`) from
    /// `source_metadata_json.amazon_icon_url` into `%LOCALAPPDATA%\NEXUS\cache\covers\` without
    /// requiring any API key and without overwriting existing or user-locked artwork.
    pub async fn auto_fill_amazon_official_covers(&self) -> usize {
        let Ok(cards) = self
            .db
            .list_games(&nexus_domain::LibraryFilter {
                provider_id: Some("amazon".into()),
                include_hidden: true,
                ..Default::default()
            })
            .await
        else {
            return 0;
        };

        let missing_ids: Vec<Uuid> = cards
            .into_iter()
            .filter(|c| c.cover_cache_path.is_none() || c.banner_cache_path.is_none())
            .map(|c| c.id)
            .collect();

        if missing_ids.is_empty() {
            return 0;
        }

        let semaphore = Arc::new(tokio::sync::Semaphore::new(crate::background::concurrency(
            6,
        )));
        let mut handles = Vec::with_capacity(missing_ids.len());

        for game_id in missing_ids {
            let sem = Arc::clone(&semaphore);
            let svc = self.clone();
            handles.push(tokio::spawn(crate::background::inherit(async move {
                let Ok(_permit) = sem.acquire().await else {
                    return false;
                };
                crate::background::checkpoint().await;
                let Ok(detail) = svc.db.get_game_detail(game_id).await else {
                    return false;
                };
                if detail.cover_cache_path.is_some()
                    || detail.locked_fields.iter().any(|f| f == "cover_cache_path")
                {
                    return false;
                }
                let raw_url = svc
                    .db
                    .get_provider_metadata_json(game_id, "amazon")
                    .await
                    .ok()
                    .flatten()
                    .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
                    .and_then(|v| {
                        v.get("amazon_icon_url")
                            .and_then(|u| u.as_str())
                            .map(str::to_string)
                    });
                let Some(url) = raw_url else {
                    return false;
                };
                let Ok(validated_url) = validate_amazon_artwork_url(&url) else {
                    return false;
                };
                let Ok(Ok(resp)) = tokio::time::timeout(
                    Duration::from_secs(12),
                    svc.http.get(&validated_url).send(),
                )
                .await
                else {
                    return false;
                };
                if !resp.status().is_success() {
                    return false;
                }
                if let Some(len) = resp.content_length()
                    && len > MAX_ARTWORK_BYTES_U64
                {
                    return false;
                }
                let Ok(Ok(bytes)) =
                    tokio::time::timeout(Duration::from_secs(15), resp.bytes()).await
                else {
                    return false;
                };
                let Ok(dest) = svc.save_validated_bytes(game_id, ArtworkKind::Cover, &bytes) else {
                    return false;
                };
                let dest_str = dest.to_string_lossy().to_string();
                svc.db
                    .set_game_artwork(game_id, ArtworkKind::Cover, Some(&dest_str), false)
                    .await
                    .is_ok()
            })));
        }

        let mut updated = 0usize;
        for h in handles {
            if h.await.unwrap_or(false) {
                updated += 1;
            }
        }
        if updated > 0 {
            info!(
                updated,
                "Capas oficiais da Amazon Games cacheadas localmente em segundo plano"
            );
        }
        updated
    }

    /// Background helper that caches official Epic Games covers (`DieselGameBoxTall`) and banners
    /// (`DieselGameBox`) from `cdn1.epicgames.com` without requiring any API key and without
    /// overwriting existing or user-locked artwork.
    pub async fn auto_fill_epic_official_covers(&self) -> usize {
        let Ok(cards) = self
            .db
            .list_games(&nexus_domain::LibraryFilter {
                provider_id: Some("epic".into()),
                include_hidden: true,
                ..Default::default()
            })
            .await
        else {
            return 0;
        };

        let missing_ids: Vec<Uuid> = cards
            .into_iter()
            .filter(|c| c.cover_cache_path.is_none() || c.banner_cache_path.is_none())
            .map(|c| c.id)
            .collect();

        if missing_ids.is_empty() {
            return 0;
        }

        let semaphore = Arc::new(tokio::sync::Semaphore::new(crate::background::concurrency(
            6,
        )));
        let mut handles = Vec::with_capacity(missing_ids.len());

        for game_id in missing_ids {
            let sem = Arc::clone(&semaphore);
            let svc = self.clone();
            handles.push(tokio::spawn(crate::background::inherit(async move {
                let Ok(_permit) = sem.acquire().await else {
                    return false;
                };
                crate::background::checkpoint().await;
                let Ok(detail) = svc.db.get_game_detail(game_id).await else {
                    return false;
                };
                let meta: Option<serde_json::Value> = svc
                    .db
                    .get_provider_metadata_json(game_id, "epic")
                    .await
                    .ok()
                    .flatten()
                    .and_then(|raw| serde_json::from_str(&raw).ok());
                let Some(meta) = meta else {
                    return false;
                };

                let mut any_saved = false;
                for (kind, field, meta_key) in [
                    (ArtworkKind::Cover, "cover_cache_path", "epic_cover_url"),
                    (ArtworkKind::Banner, "banner_cache_path", "epic_banner_url"),
                    (ArtworkKind::Logo, "logo_cache_path", "epic_logo_url"),
                ] {
                    let already_set = match kind {
                        ArtworkKind::Cover => detail.cover_cache_path.is_some(),
                        ArtworkKind::Banner => detail.banner_cache_path.is_some(),
                        ArtworkKind::Logo => detail.logo_cache_path.is_some(),
                        _ => true,
                    };
                    if already_set || detail.locked_fields.iter().any(|f| f == field) {
                        continue;
                    }
                    let Some(url) = meta.get(meta_key).and_then(|u| u.as_str()) else {
                        continue;
                    };
                    let Ok(validated_url) = validate_epic_artwork_url(url) else {
                        continue;
                    };
                    let Ok(Ok(resp)) = tokio::time::timeout(
                        Duration::from_secs(12),
                        svc.http.get(&validated_url).send(),
                    )
                    .await
                    else {
                        continue;
                    };
                    if !resp.status().is_success() {
                        continue;
                    }
                    if let Some(len) = resp.content_length()
                        && len > MAX_ARTWORK_BYTES_U64
                    {
                        continue;
                    }
                    let Ok(Ok(bytes)) =
                        tokio::time::timeout(Duration::from_secs(15), resp.bytes()).await
                    else {
                        continue;
                    };
                    let Ok(dest) = svc.save_validated_bytes(game_id, kind, &bytes) else {
                        continue;
                    };
                    let dest_str = dest.to_string_lossy().to_string();
                    if svc
                        .db
                        .set_game_artwork(game_id, kind, Some(&dest_str), false)
                        .await
                        .is_ok()
                    {
                        any_saved = true;
                    }
                }
                any_saved
            })));
        }

        let mut updated = 0usize;
        for h in handles {
            if h.await.unwrap_or(false) {
                updated += 1;
            }
        }
        if updated > 0 {
            info!(
                updated,
                "Capas e banners oficiais da Epic Games cacheados localmente em segundo plano"
            );
        }
        updated
    }

    /// Background helper that caches official Ubisoft Connect covers (`thumb_image`) and banners
    /// (`background_image`) from `ubistatic3-a.akamaihd.net` without requiring any API key and
    /// without overwriting existing or user-locked artwork.
    pub async fn auto_fill_ubisoft_official_covers(&self) -> usize {
        let Ok(cards) = self
            .db
            .list_games(&nexus_domain::LibraryFilter {
                provider_id: Some("ubisoft".into()),
                include_hidden: true,
                ..Default::default()
            })
            .await
        else {
            return 0;
        };

        let missing_ids: Vec<Uuid> = cards
            .into_iter()
            .filter(|c| c.cover_cache_path.is_none() || c.banner_cache_path.is_none())
            .map(|c| c.id)
            .collect();

        if missing_ids.is_empty() {
            return 0;
        }

        let semaphore = Arc::new(tokio::sync::Semaphore::new(crate::background::concurrency(
            6,
        )));
        let mut handles = Vec::with_capacity(missing_ids.len());

        for game_id in missing_ids {
            let sem = Arc::clone(&semaphore);
            let svc = self.clone();
            handles.push(tokio::spawn(crate::background::inherit(async move {
                let Ok(_permit) = sem.acquire().await else {
                    return false;
                };
                crate::background::checkpoint().await;
                let Ok(detail) = svc.db.get_game_detail(game_id).await else {
                    return false;
                };
                let meta: Option<serde_json::Value> = svc
                    .db
                    .get_provider_metadata_json(game_id, "ubisoft")
                    .await
                    .ok()
                    .flatten()
                    .and_then(|raw| serde_json::from_str(&raw).ok());
                let Some(meta) = meta else {
                    return false;
                };

                let mut any_saved = false;
                for (kind, field, meta_key) in [
                    (ArtworkKind::Cover, "cover_cache_path", "ubisoft_cover_url"),
                    (
                        ArtworkKind::Banner,
                        "banner_cache_path",
                        "ubisoft_banner_url",
                    ),
                ] {
                    let already_set = match kind {
                        ArtworkKind::Cover => detail.cover_cache_path.is_some(),
                        ArtworkKind::Banner => detail.banner_cache_path.is_some(),
                        _ => true,
                    };
                    if already_set || detail.locked_fields.iter().any(|f| f == field) {
                        continue;
                    }
                    let Some(url) = meta.get(meta_key).and_then(|u| u.as_str()) else {
                        continue;
                    };
                    let Ok(validated_url) = validate_ubisoft_artwork_url(url) else {
                        continue;
                    };
                    let Ok(Ok(resp)) = tokio::time::timeout(
                        Duration::from_secs(12),
                        svc.http.get(&validated_url).send(),
                    )
                    .await
                    else {
                        continue;
                    };
                    if !resp.status().is_success() {
                        continue;
                    }
                    if let Some(len) = resp.content_length()
                        && len > MAX_ARTWORK_BYTES_U64
                    {
                        continue;
                    }
                    let Ok(Ok(bytes)) =
                        tokio::time::timeout(Duration::from_secs(15), resp.bytes()).await
                    else {
                        continue;
                    };
                    let Ok(dest) = svc.save_validated_bytes(game_id, kind, &bytes) else {
                        continue;
                    };
                    let dest_str = dest.to_string_lossy().to_string();
                    if svc
                        .db
                        .set_game_artwork(game_id, kind, Some(&dest_str), false)
                        .await
                        .is_ok()
                    {
                        any_saved = true;
                    }
                }
                any_saved
            })));
        }

        let mut updated = 0usize;
        for h in handles {
            if h.await.unwrap_or(false) {
                updated += 1;
            }
        }
        if updated > 0 {
            info!(
                updated,
                "Capas e banners oficiais do Ubisoft Connect cacheados localmente em segundo plano"
            );
        }
        updated
    }

    /// Background helper that caches official Xbox / Microsoft Store covers (`POSTER`/`BOXART`)
    /// and banners (`SUPERHEROART`/`TITLEDHEROART`) from `store-images.s-microsoft.com` without
    /// requiring any API key and without overwriting existing or user-locked artwork.
    pub async fn auto_fill_xbox_official_covers(&self) -> usize {
        let Ok(cards) = self
            .db
            .list_games(&nexus_domain::LibraryFilter {
                provider_id: Some("xbox".into()),
                include_hidden: true,
                ..Default::default()
            })
            .await
        else {
            return 0;
        };

        let missing_ids: Vec<Uuid> = cards
            .into_iter()
            .filter(|c| c.cover_cache_path.is_none() || c.banner_cache_path.is_none())
            .map(|c| c.id)
            .collect();

        if missing_ids.is_empty() {
            return 0;
        }

        let semaphore = Arc::new(tokio::sync::Semaphore::new(crate::background::concurrency(
            6,
        )));
        let mut handles = Vec::with_capacity(missing_ids.len());

        for game_id in missing_ids {
            let sem = Arc::clone(&semaphore);
            let svc = self.clone();
            handles.push(tokio::spawn(crate::background::inherit(async move {
                let Ok(_permit) = sem.acquire().await else {
                    return false;
                };
                crate::background::checkpoint().await;
                let Ok(detail) = svc.db.get_game_detail(game_id).await else {
                    return false;
                };
                let meta: Option<serde_json::Value> = svc
                    .db
                    .get_provider_metadata_json(game_id, "xbox")
                    .await
                    .ok()
                    .flatten()
                    .and_then(|raw| serde_json::from_str(&raw).ok());
                let Some(meta) = meta else {
                    return false;
                };

                let mut any_saved = false;
                for (kind, field, meta_key) in [
                    (ArtworkKind::Cover, "cover_cache_path", "xbox_cover_url"),
                    (ArtworkKind::Banner, "banner_cache_path", "xbox_banner_url"),
                ] {
                    let already_set = match kind {
                        ArtworkKind::Cover => detail.cover_cache_path.is_some(),
                        ArtworkKind::Banner => detail.banner_cache_path.is_some(),
                        _ => true,
                    };
                    if already_set || detail.locked_fields.iter().any(|f| f == field) {
                        continue;
                    }
                    let Some(url) = meta.get(meta_key).and_then(|u| u.as_str()) else {
                        continue;
                    };
                    let Ok(validated_url) = validate_xbox_artwork_url(url) else {
                        continue;
                    };
                    let Ok(Ok(resp)) = tokio::time::timeout(
                        Duration::from_secs(12),
                        svc.http.get(&validated_url).send(),
                    )
                    .await
                    else {
                        continue;
                    };
                    if !resp.status().is_success() {
                        continue;
                    }
                    if let Some(len) = resp.content_length()
                        && len > MAX_ARTWORK_BYTES_U64
                    {
                        continue;
                    }
                    let Ok(Ok(bytes)) =
                        tokio::time::timeout(Duration::from_secs(15), resp.bytes()).await
                    else {
                        continue;
                    };
                    let Ok(dest) = svc.save_validated_bytes(game_id, kind, &bytes) else {
                        continue;
                    };
                    let dest_str = dest.to_string_lossy().to_string();
                    if svc
                        .db
                        .set_game_artwork(game_id, kind, Some(&dest_str), false)
                        .await
                        .is_ok()
                    {
                        any_saved = true;
                    }
                }
                any_saved
            })));
        }

        let mut updated = 0usize;
        for h in handles {
            if h.await.unwrap_or(false) {
                updated += 1;
            }
        }
        if updated > 0 {
            info!(
                updated,
                "Capas e banners oficiais do Xbox / Microsoft Store cacheados localmente em segundo plano"
            );
        }
        updated
    }

    async fn apply_remote_artwork_inner(
        &self,
        game_id: Uuid,
        kind: ArtworkKind,
        image_url: &str,
        lock_field: bool,
    ) -> Result<GameDetail, CoreError> {
        let validated_url = validate_steamgriddb_asset_url(image_url)?;
        let resp = self
            .http
            .get(&validated_url)
            .send()
            .await
            .map_err(|e| CoreError::Artwork(format!("falha ao baixar arte: {e}")))?;
        if !resp.status().is_success() {
            return Err(CoreError::Artwork(format!(
                "download falhou com status {}",
                resp.status()
            )));
        }
        if let Some(len) = resp.content_length()
            && len > MAX_ARTWORK_BYTES_U64
        {
            let mb = len as f64 / (1024.0 * 1024.0);
            return Err(CoreError::Artwork(format!(
                "arte remota ({mb:.1} MB) excede o limite de 100 MB"
            )));
        }
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| CoreError::Artwork(format!("falha ao ler bytes da arte: {e}")))?;
        let dest = self.save_validated_bytes(game_id, kind, &bytes)?;
        let dest_str = dest.to_string_lossy().to_string();
        Ok(self
            .db
            .set_game_artwork(game_id, kind, Some(&dest_str), lock_field)
            .await?)
    }
}

#[cfg(test)]
mod tests {
    use nexus_domain::{
        DiscoveredInstallation, DiscoveredLaunchTarget, EntitlementType, GameKind,
        ImplementationStatus, InstallState, LaunchTargetKind, ProviderCategory, ProviderDescriptor,
        ValidationStatus,
    };
    use tempfile::TempDir;

    use super::*;

    #[tokio::test]
    async fn local_artwork_upload_validates_magic_bytes_caches_and_resets()
    -> Result<(), Box<dyn std::error::Error>> {
        let temp = TempDir::new()?;
        let paths = NexusPaths::from_root(temp.path().join("NEXUS"))?;
        let db = NexusDatabase::connect_file(paths.db_path()).await?;

        db.upsert_provider_descriptor(&ProviderDescriptor {
            id: "manual".into(),
            display_name: "Manual".into(),
            category: ProviderCategory::Manual,
            adapter_version: "0.1.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![],
        })
        .await?;

        let game_id = db
            .upsert_discovered_installation(&DiscoveredInstallation {
                provider_id: "manual".into(),
                external_id: "manual-1".into(),
                title: "Celeste".into(),
                game_kind: GameKind::Manual,
                commercial_origin: Some("itch.io".into()),
                entitlement_type: EntitlementType::LocalUnmanaged,
                install_path: temp.path().to_string_lossy().to_string(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Installed,
                discovery_source: "manual".into(),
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
                    target_value: temp
                        .path()
                        .join("Celeste.exe")
                        .to_string_lossy()
                        .to_string(),
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: "{}".into(),
            })
            .await?;

        let service = ArtworkService::new(db, paths.clone())?;

        // Valid PNG magic header
        let valid_png = temp.path().join("custom_logo.png");
        std::fs::write(
            &valid_png,
            [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01],
        )?;

        let updated = service
            .apply_local_artwork(game_id, ArtworkKind::Logo, &valid_png.to_string_lossy())
            .await?;
        assert!(updated.logo_cache_path.is_some());
        assert!(updated.locked_fields.iter().any(|f| f == "logo_cache_path"));
        assert!(paths.logos_dir.join(format!("{game_id}.png")).is_file());

        // Reject fake image file
        let bad_file = temp.path().join("fake.png");
        std::fs::write(&bad_file, b"not a real image")?;
        assert!(
            service
                .apply_local_artwork(game_id, ArtworkKind::Cover, &bad_file.to_string_lossy())
                .await
                .is_err()
        );

        // Reset unlocks and removes cached file
        let reset = service.reset_artwork(game_id, ArtworkKind::Logo).await?;
        assert!(reset.logo_cache_path.is_none());
        assert!(!reset.locked_fields.iter().any(|f| f == "logo_cache_path"));
        assert!(!paths.logos_dir.join(format!("{game_id}.png")).exists());
        Ok(())
    }
}
