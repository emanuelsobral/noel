use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use chrono::{DateTime, NaiveDateTime, Utc};
use nexus_domain::{
    AuthStatus, CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, validate_launcher_uri,
};
use serde::Deserialize;
use sqlx::Row;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use tempfile::TempDir;
use tracing::warn;

use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

#[derive(Debug, Clone, Default)]
pub struct AmazonEnvironmentOverride {
    pub exe_path: Option<PathBuf>,
    pub sql_dir: Option<PathBuf>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct AmazonProductDetailJson {
    product_title: Option<String>,
    product_description: Option<String>,
    product_publisher: Option<String>,
    product_line: Option<String>,
    release_date: Option<String>,
    #[serde(default)]
    developers: Option<Vec<String>>,
    #[serde(default)]
    genres: Option<Vec<String>>,
    product_icon_url: Option<String>,
    background: Option<String>,
    product_logo_url: Option<String>,
    official_website: Option<String>,
}

#[derive(Debug, Default)]
struct AmazonInstallRow {
    product_title: Option<String>,
    install_directory: Option<String>,
    installed: bool,
    install_version: Option<String>,
    install_version_name: Option<String>,
    product_asin: Option<String>,
}

/// Read-only adapter for Amazon Games App (Windows).
/// Reads ONLY plaintext local SQLite caches (`GameInstallInfo.sqlite`, `GameInstallMetadataInfo.sqlite`,
/// `ProductDetails.sqlite`) via temporary read-only copies.
/// Strictly ignores `secure.sqlite` (credentials/sessions) and never invokes DPAPI decryption on
/// third-party encrypted caches (`Entitlements.sqlite`).
#[derive(Debug, Default)]
pub struct AmazonProvider {
    override_env: Option<AmazonEnvironmentOverride>,
}

impl AmazonProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    pub fn with_override_for_tests(env: AmazonEnvironmentOverride) -> Self {
        Self {
            override_env: Some(env),
        }
    }

    fn resolve_paths(&self) -> (ClientDetection, Option<PathBuf>) {
        if let Some(ref ov) = self.override_env {
            let detected = ov.exe_path.is_some() || ov.sql_dir.is_some();
            return (
                ClientDetection {
                    detected,
                    exe_path: ov
                        .exe_path
                        .as_ref()
                        .map(|p| p.to_string_lossy().to_string()),
                    version: None,
                    detection_source: detected.then(|| "test_override".to_string()),
                    notes: None,
                },
                ov.sql_dir.clone(),
            );
        }

        let mut exe_path: Option<PathBuf> = None;
        let mut sources = Vec::new();

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, KEY_READ};

            for (label, hive, subkey) in [
                (
                    "HKCU\\amazon-games",
                    RegKey::predef(HKEY_CURRENT_USER),
                    "Software\\Classes\\amazon-games\\shell\\open\\command",
                ),
                (
                    "HKCR\\amazon-games",
                    RegKey::predef(HKEY_CLASSES_ROOT),
                    "amazon-games\\shell\\open\\command",
                ),
            ] {
                if let Ok(key) = hive.open_subkey_with_flags(subkey, KEY_READ)
                    && let Ok(cmd) = key.get_value::<String, _>("")
                {
                    let trimmed = cmd.trim();
                    let extracted = if let Some(rest) = trimmed.strip_prefix('"') {
                        rest.split('"').next().unwrap_or("")
                    } else {
                        trimmed.split_whitespace().next().unwrap_or("")
                    };
                    let cand = PathBuf::from(extracted);
                    if cand.is_file() {
                        exe_path = Some(cand);
                        sources.push(format!("protocol:{label}"));
                        break;
                    }
                }
            }
        }

        let mut sql_dir: Option<PathBuf> = None;
        if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
            let base = PathBuf::from(&local_app).join("Amazon Games");
            if exe_path.is_none() {
                let cand = base.join("App").join("Amazon Games.exe");
                if cand.is_file() {
                    exe_path = Some(cand);
                    sources.push("env:%LOCALAPPDATA%\\Amazon Games\\App\\Amazon Games.exe".into());
                }
            }
            let cand_sql = base.join("Data").join("Games").join("Sql");
            if cand_sql.is_dir() {
                sql_dir = Some(cand_sql);
                sources.push("dir:%LOCALAPPDATA%\\Amazon Games\\Data\\Games\\Sql".into());
            }
        }

        let detected = !sources.is_empty();
        let detection = ClientDetection {
            detected,
            exe_path: exe_path.map(|p| p.to_string_lossy().to_string()),
            version: None,
            detection_source: detected.then(|| sources.join(" + ")),
            notes: Some(if detected {
                "Amazon Games detectado (leitura somente leitura de GameInstallInfo/ProductDetails; secure.sqlite e Entitlements DPAPI ignorados)"
                    .into()
            } else {
                "Amazon Games não encontrado".into()
            }),
        };

        (detection, sql_dir)
    }

    async fn open_readonly_temp_sqlite(
        src_path: &Path,
        tmp_dir: &Path,
        filename: &str,
    ) -> Option<sqlx::SqlitePool> {
        if !src_path.is_file() {
            return None;
        }
        let dest = tmp_dir.join(filename);
        std::fs::copy(src_path, &dest).ok()?;
        for suffix in ["-wal", "-shm"] {
            let sidecar = PathBuf::from(format!("{}{suffix}", src_path.display()));
            if sidecar.is_file() {
                let dest_sidecar = PathBuf::from(format!("{}{suffix}", dest.display()));
                let _ = std::fs::copy(&sidecar, &dest_sidecar);
            }
        }
        let opts = SqliteConnectOptions::new().filename(&dest).read_only(true);
        SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(opts)
            .await
            .ok()
    }

    fn parse_amazon_timestamp(raw: &str) -> Option<DateTime<Utc>> {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with("0001-01-01") {
            return None;
        }
        if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
            return Some(dt.with_timezone(&Utc));
        }
        for fmt in [
            "%Y-%m-%d %H:%M:%S%.f",
            "%Y-%m-%d %H:%M:%S",
            "%Y-%m-%dT%H:%M:%S%.f",
            "%Y-%m-%dT%H:%M:%S",
        ] {
            if let Ok(naive) = NaiveDateTime::parse_from_str(trimmed, fmt) {
                return Some(naive.and_utc());
            }
        }
        None
    }

    fn parse_release_date(raw: &str) -> Option<String> {
        let trimmed = raw.trim();
        if trimmed.len() >= 10 && !trimmed.starts_with("0001-01-01") {
            Some(trimmed[..10].to_string())
        } else {
            None
        }
    }

    fn clean_title(raw: Option<&str>) -> Option<String> {
        raw.map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    }

    async fn read_sql_caches(
        &self,
        sql_dir: &Path,
        cancel: &tokio_util::sync::CancellationToken,
    ) -> Result<Vec<DiscoveredInstallation>, ProviderError> {
        let tmp = TempDir::new().map_err(|source| ProviderError::Io {
            provider: "amazon".into(),
            source,
        })?;

        // 1. Read GameInstallInfo.sqlite (authoritative local installation state)
        let mut installs: HashMap<String, AmazonInstallRow> = HashMap::new();
        if let Some(pool) = Self::open_readonly_temp_sqlite(
            &sql_dir.join("GameInstallInfo.sqlite"),
            tmp.path(),
            "GameInstallInfo.sqlite",
        )
        .await
        {
            let rows = sqlx::query(
                "SELECT Id, InstallDirectory, InstallVersion, InstallVersionName, Installed, ProductAsin, ProductTitle FROM DbSet",
            )
            .fetch_all(&pool)
            .await
            .unwrap_or_default();

            for r in rows {
                let id: String = r.try_get("Id").unwrap_or_default();
                let id = id.trim().to_string();
                if id.is_empty() {
                    continue;
                }
                let installed_flag: i64 = r.try_get("Installed").unwrap_or(0);
                installs.insert(
                    id,
                    AmazonInstallRow {
                        product_title: r.try_get("ProductTitle").ok().flatten(),
                        install_directory: r.try_get("InstallDirectory").ok().flatten(),
                        installed: installed_flag != 0,
                        install_version: r.try_get("InstallVersion").ok().flatten(),
                        install_version_name: r.try_get("InstallVersionName").ok().flatten(),
                        product_asin: r.try_get("ProductAsin").ok().flatten(),
                    },
                );
            }
            pool.close().await;
        }

        if cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "amazon".into(),
            });
        }

        // 2. Read GameInstallMetadataInfo.sqlite (`LastPlayed`)
        let mut last_played_map: HashMap<String, DateTime<Utc>> = HashMap::new();
        if let Some(pool) = Self::open_readonly_temp_sqlite(
            &sql_dir.join("GameInstallMetadataInfo.sqlite"),
            tmp.path(),
            "GameInstallMetadataInfo.sqlite",
        )
        .await
        {
            let rows = sqlx::query("SELECT Id, LastPlayed FROM DbSet")
                .fetch_all(&pool)
                .await
                .unwrap_or_default();

            for r in rows {
                let id: String = r.try_get("Id").unwrap_or_default();
                let last_raw: Option<String> = r.try_get("LastPlayed").ok().flatten();
                if !id.trim().is_empty()
                    && let Some(dt) = last_raw.as_deref().and_then(Self::parse_amazon_timestamp)
                {
                    last_played_map.insert(id.trim().to_string(), dt);
                }
            }
            pool.close().await;
        }

        if cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "amazon".into(),
            });
        }

        // 3. Read ProductDetails.sqlite (plaintext UTF-8 JSON blobs per product)
        let mut details_map: HashMap<String, AmazonProductDetailJson> = HashMap::new();
        if let Some(pool) = Self::open_readonly_temp_sqlite(
            &sql_dir.join("ProductDetails.sqlite"),
            tmp.path(),
            "ProductDetails.sqlite",
        )
        .await
        {
            let rows = sqlx::query("SELECT key, value FROM game_product_info")
                .fetch_all(&pool)
                .await
                .unwrap_or_default();

            for r in rows {
                let key: String = r.try_get("key").unwrap_or_default();
                let key = key.trim().to_string();
                if key.is_empty() {
                    continue;
                }
                let raw_bytes: Vec<u8> = r.try_get("value").unwrap_or_default();
                if raw_bytes.is_empty() {
                    continue;
                }
                match serde_json::from_slice::<AmazonProductDetailJson>(&raw_bytes) {
                    Ok(parsed) => {
                        // Prefer entries that actually have a ProductTitle over stub cache rows
                        let incoming_has_title =
                            Self::clean_title(parsed.product_title.as_deref()).is_some();
                        let existing_has_title = details_map
                            .get(&key)
                            .and_then(|d| Self::clean_title(d.product_title.as_deref()))
                            .is_some();
                        if incoming_has_title || !existing_has_title {
                            details_map.insert(key, parsed);
                        }
                    }
                    Err(err) => {
                        warn!(product_id = %key, error = %err, "Blob ProductDetails.sqlite ignorado");
                    }
                }
            }
            pool.close().await;
        }

        // 4. Combine known product IDs (from GameInstallInfo + valid ProductDetails)
        let mut all_ids: HashSet<String> = installs.keys().cloned().collect();
        for (k, d) in &details_map {
            if Self::clean_title(d.product_title.as_deref()).is_some() {
                all_ids.insert(k.clone());
            }
        }

        let mut results = Vec::new();
        for product_id in all_ids {
            if cancel.is_cancelled() {
                return Err(ProviderError::Cancelled {
                    provider: "amazon".into(),
                });
            }

            let install_row = installs.get(&product_id);
            let detail = details_map.get(&product_id);

            // Filter out non-game product lines if explicitly labeled as non-game
            if let Some(line) = detail.and_then(|d| d.product_line.as_deref()) {
                let lower = line.to_ascii_lowercase();
                if !lower.is_empty() && !lower.contains("game") {
                    continue;
                }
            }

            let title = install_row
                .and_then(|r| Self::clean_title(r.product_title.as_deref()))
                .or_else(|| detail.and_then(|d| Self::clean_title(d.product_title.as_deref())));

            let Some(title) = title else {
                continue;
            };

            let raw_dir = install_row
                .and_then(|r| r.install_directory.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty());

            let dir_exists = raw_dir.is_some_and(|d| Path::new(d).is_dir());
            let is_installed = install_row.is_some_and(|r| r.installed) && dir_exists;

            let (install_path, volume_root, install_state) =
                if is_installed && let Some(dir) = raw_dir {
                    (
                        dir.to_string(),
                        extract_volume_root(dir),
                        InstallState::Installed,
                    )
                } else {
                    (String::new(), None, InstallState::Uninstalled)
                };

            let launch_uri = format!("amazon-games://play/{product_id}");
            let validated_uri = validate_launcher_uri(&launch_uri)
                .unwrap_or_else(|_| "amazon-games://".to_string());

            let developer = detail
                .and_then(|d| d.developers.as_ref())
                .map(|devs| {
                    devs.iter()
                        .map(|s| s.trim())
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join(", ")
                })
                .filter(|s| !s.is_empty());

            let publisher = detail.and_then(|d| Self::clean_title(d.product_publisher.as_deref()));
            let description =
                detail.and_then(|d| Self::clean_title(d.product_description.as_deref()));
            let release_date = detail
                .and_then(|d| d.release_date.as_deref())
                .and_then(Self::parse_release_date);
            let genres = detail
                .and_then(|d| d.genres.clone())
                .unwrap_or_default()
                .into_iter()
                .map(|g| g.trim().to_string())
                .filter(|g| !g.is_empty())
                .collect::<Vec<_>>();

            results.push(DiscoveredInstallation {
                provider_id: "amazon".into(),
                external_id: product_id.clone(),
                title,
                game_kind: GameKind::Native,
                commercial_origin: Some("amazon".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                install_path,
                volume_root,
                size_bytes: None,
                install_state,
                discovery_source: if install_row.is_some() {
                    "amazon:GameInstallInfo.sqlite".into()
                } else {
                    "amazon:ProductDetails.sqlite".into()
                },
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description,
                developer,
                publisher,
                release_date,
                genres,
                playtime_seconds: None,
                cross_platform_aliases: vec![],
                last_played_at: last_played_map.get(&product_id).copied(),
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value: validated_uri,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: serde_json::json!({
                    "amazon_product_id": product_id,
                    "product_asin": install_row.and_then(|r| r.product_asin.clone()),
                    "install_version": install_row.and_then(|r| r.install_version.clone()),
                    "install_version_name": install_row.and_then(|r| r.install_version_name.clone()),
                    "product_line": detail.and_then(|d| d.product_line.clone()),
                    "official_website": detail.and_then(|d| d.official_website.clone()),
                    "amazon_icon_url": detail.and_then(|d| d.product_icon_url.clone()),
                    "amazon_background_url": detail.and_then(|d| d.background.clone()),
                    "amazon_logo_url": detail.and_then(|d| d.product_logo_url.clone()),
                })
                .to_string(),
            });
        }

        results.sort_by(|a, b| a.title.cmp(&b.title));
        Ok(results)
    }
}

#[async_trait]
impl GameProvider for AmazonProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "amazon".into(),
            display_name: "Amazon Games".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.2.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("Protocolo amazon-games://, Amazon Games.exe e %LOCALAPPDATA%\\Amazon Games\\Data\\Games\\Sql".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some("Leitura somente leitura via cópia temporária de GameInstallInfo.sqlite e GameInstallMetadataInfo.sqlite".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::Partial,
                    notes: Some("Metadados locais em ProductDetails.sqlite; Entitlements.sqlite usa DPAPI protegido pelo cliente e não é descriptografado pelo NEXUS".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Metadata,
                    status: CapabilityStatus::Partial,
                    notes: Some("Descrição localizada, estúdio, publicadora, gêneros e data de lançamento de ProductDetails.sqlite".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some("Inicialização oficial via protocolo amazon-games://play/<product_id>".into()),
                },
            ],
        }
    }

    async fn detect_client(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<ClientDetection, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "amazon".into(),
            });
        }
        let (det, _) = self.resolve_paths();
        Ok(det)
    }

    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "amazon".into(),
            });
        }
        let (_, sql_dir) = self.resolve_paths();
        let Some(dir) = sql_dir else {
            return Ok(OperationOutcome::Supported(Vec::new()));
        };
        let items = self.read_sql_caches(&dir, &ctx.cancel).await?;
        Ok(OperationOutcome::Supported(items))
    }

    fn get_auth_status(&self) -> AuthStatus {
        AuthStatus::NotRequired
    }
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;
    use tokio_util::sync::CancellationToken;

    use super::*;

    #[tokio::test]
    async fn discovers_installed_and_uninstalled_amazon_games_with_product_details_metadata()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let sql_dir = dir.path().join("Sql");
        let installed_game_dir = dir.path().join("InstalledGame");
        std::fs::create_dir_all(&sql_dir)?;
        std::fs::create_dir_all(&installed_game_dir)?;

        // 1. GameInstallInfo.sqlite: 1 installed + 1 previously installed (Installed = 0)
        {
            let opts = SqliteConnectOptions::new()
                .filename(sql_dir.join("GameInstallInfo.sqlite"))
                .create_if_missing(true);
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(opts)
                .await?;
            sqlx::query(
                "CREATE TABLE DbSet (Id TEXT PRIMARY KEY, InstallDate TEXT, InstallDirectory TEXT, InstallVersion TEXT, InstallVersionName TEXT, Installed INTEGER, LastUpdated TEXT, ProductAsin TEXT, ProductTitle TEXT)",
            )
            .execute(&pool)
            .await?;
            sqlx::query(
                "INSERT INTO DbSet VALUES ('amzn1.adg.product.active', '2026-01-01T00:00:00Z', ?1, '1.0', 'v1', 1, '2026-01-02T00:00:00Z', 'B0001', 'Sample Amazon Installed')",
            )
            .bind(installed_game_dir.to_string_lossy().to_string())
            .execute(&pool)
            .await?;
            sqlx::query(
                "INSERT INTO DbSet VALUES ('amzn1.adg.product.uninstalled', '2024-12-26T03:43:00Z', 'H:\\Games\\Missing', NULL, NULL, 0, '2024-12-26T03:34:11Z', NULL, 'Warhammer 40,000: Space Marine')",
            )
            .execute(&pool)
            .await?;
            pool.close().await;
        }

        // 2. GameInstallMetadataInfo.sqlite: valid LastPlayed + sentinel 0001-01-01
        {
            let opts = SqliteConnectOptions::new()
                .filename(sql_dir.join("GameInstallMetadataInfo.sqlite"))
                .create_if_missing(true);
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(opts)
                .await?;
            sqlx::query("CREATE TABLE DbSet (Id TEXT PRIMARY KEY, LastPlayed TEXT)")
                .execute(&pool)
                .await?;
            sqlx::query(
                "INSERT INTO DbSet VALUES ('amzn1.adg.product.active', '2026-05-10 18:30:00')",
            )
            .execute(&pool)
            .await?;
            sqlx::query(
                "INSERT INTO DbSet VALUES ('amzn1.adg.product.uninstalled', '0001-01-01 00:00:00')",
            )
            .execute(&pool)
            .await?;
            pool.close().await;
        }

        // 3. ProductDetails.sqlite: localized metadata + null-title stub row (must be skipped)
        {
            let opts = SqliteConnectOptions::new()
                .filename(sql_dir.join("ProductDetails.sqlite"))
                .create_if_missing(true);
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(opts)
                .await?;
            sqlx::query("CREATE TABLE game_product_info (context TEXT, key TEXT, value BLOB)")
                .execute(&pool)
                .await?;
            let detail_json = br#"{"ProductTitle":"Warhammer 40,000: Space Marine","ProductDescription":"Acao intensa","ProductPublisher":"Sega","ProductLine":"Sonic:Game","ReleaseDate":"2011-09-05T21:00:00","Developers":["Relic Entertainment"],"Genres":["Tiro","Acao"]}"#;
            sqlx::query(
                "INSERT INTO game_product_info VALUES ('pt-BR', 'amzn1.adg.product.uninstalled', ?1)",
            )
            .bind(detail_json.as_slice())
            .execute(&pool)
            .await?;
            let stub_json = br#"{"ProductTitle":null,"ProductLine":null}"#;
            sqlx::query(
                "INSERT INTO game_product_info VALUES ('pt-BR', 'amzn1.adg.product.stub', ?1)",
            )
            .bind(stub_json.as_slice())
            .execute(&pool)
            .await?;
            pool.close().await;
        }

        // 4. Plant fake secure.sqlite (must never be read)
        std::fs::write(sql_dir.join("secure.sqlite"), b"DO_NOT_READ")?;

        let provider = AmazonProvider::with_override_for_tests(AmazonEnvironmentOverride {
            exe_path: Some(dir.path().join("Amazon Games.exe")),
            sql_dir: Some(sql_dir),
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("Amazon returned Unsupported".into());
        };

        assert_eq!(items.len(), 2, "Stub entry with null title must be skipped");

        let active = items
            .iter()
            .find(|g| g.external_id == "amzn1.adg.product.active")
            .ok_or("missing active game")?;
        assert_eq!(active.install_state, InstallState::Installed);
        assert!(active.last_played_at.is_some());
        assert_eq!(
            active.launch_target.target_value,
            "amazon-games://play/amzn1.adg.product.active"
        );

        let wh = items
            .iter()
            .find(|g| g.external_id == "amzn1.adg.product.uninstalled")
            .ok_or("missing warhammer")?;
        assert_eq!(wh.install_state, InstallState::Uninstalled);
        assert!(
            wh.last_played_at.is_none(),
            "0001-01-01 sentinel must be ignored"
        );
        assert_eq!(wh.developer.as_deref(), Some("Relic Entertainment"));
        assert_eq!(wh.publisher.as_deref(), Some("Sega"));
        assert_eq!(wh.release_date.as_deref(), Some("2011-09-05"));
        assert_eq!(wh.genres, vec!["Tiro", "Acao"]);
        Ok(())
    }
}
