use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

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
use tracing::{debug, warn};

use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Standard Windows DPAPI blob header prefix (`CRYPTPROTECT_DATA` v1).
const DPAPI_MAGIC: &[u8] = &[0x01, 0x00, 0x00, 0x00, 0xD0, 0x8C, 0x9D, 0xDF];

#[derive(Debug, Clone, Default)]
pub struct AmazonEnvironmentOverride {
    pub exe_path: Option<PathBuf>,
    pub sql_dir: Option<PathBuf>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct AmazonProductIdObj {
    id: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct AmazonEntitlementJson {
    id: Option<String>,
    product_id_str: Option<String>,
    product_id: Option<AmazonProductIdObj>,
    product_title: Option<String>,
    product_line: Option<String>,
    product_asin: Option<String>,
    product_icon_url: Option<String>,
    state: Option<String>,
    #[serde(default)]
    genres: Option<Vec<String>>,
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
/// Reads `GameInstallInfo.sqlite`, `GameInstallMetadataInfo.sqlite`, `ProductDetails.sqlite`,
/// and (with user authorization) the local library catalog in `Entitlements.sqlite` via temporary
/// read-only copies.
/// Strictly ignores `secure.sqlite` (credentials/sessions) at all times.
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
                "Amazon Games detectado (GameInstallInfo, ProductDetails e biblioteca local Entitlements.sqlite; secure.sqlite estritamente ignorado)"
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

    fn encode_base64(input: &[u8]) -> String {
        const TABLE: &[u8; 64] =
            b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
        for chunk in input.chunks(3) {
            let b0 = u32::from(chunk[0]);
            let b1 = if chunk.len() > 1 {
                u32::from(chunk[1])
            } else {
                0
            };
            let b2 = if chunk.len() > 2 {
                u32::from(chunk[2])
            } else {
                0
            };
            let n = (b0 << 16) | (b1 << 8) | b2;
            out.push(TABLE[((n >> 18) & 0x3f) as usize] as char);
            out.push(TABLE[((n >> 12) & 0x3f) as usize] as char);
            if chunk.len() > 1 {
                out.push(TABLE[((n >> 6) & 0x3f) as usize] as char);
            } else {
                out.push('=');
            }
            if chunk.len() > 2 {
                out.push(TABLE[(n & 0x3f) as usize] as char);
            } else {
                out.push('=');
            }
        }
        out
    }

    /// Batch-unprotects Windows DPAPI blobs belonging to the current Windows user for
    /// `Entitlements.sqlite` ONLY, using built-in Windows `.NET ProtectedData::Unprotect`
    /// via temporary files in `TempDir` (100% immune to stdin/stdout pipe deadlocks, no unsafe code,
    /// no console window).
    #[cfg(windows)]
    fn unprotect_dpapi_batch(blobs: &[Vec<u8>]) -> Vec<Option<Vec<u8>>> {
        use std::os::windows::process::CommandExt;

        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const SCRIPT: &str = r#"$ErrorActionPreference='SilentlyContinue'; Add-Type -AssemblyName System.Security; $inPath=$env:NEXUS_DPAPI_IN; $outPath=$env:NEXUS_DPAPI_OUT; if (-not $inPath -or -not $outPath) { exit 1 }; $lines=[System.IO.File]::ReadAllLines($inPath); $out=New-Object System.Collections.Generic.List[string]($lines.Length); foreach ($line in $lines) { if ([string]::IsNullOrEmpty($line)) { $out.Add(''); continue }; try { $b=[Convert]::FromBase64String($line); $p=[System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); $out.Add([Convert]::ToBase64String($p)) } catch { $out.Add('') } }; [System.IO.File]::WriteAllLines($outPath,$out,[System.Text.UTF8Encoding]::new($false))"#;

        if blobs.is_empty() {
            return Vec::new();
        }

        let Ok(tmp) = TempDir::new() else {
            return vec![None; blobs.len()];
        };
        let in_path = tmp.path().join("in.b64");
        let out_path = tmp.path().join("out.b64");

        let mut content = String::new();
        for blob in blobs {
            content.push_str(&Self::encode_base64(blob));
            content.push('\n');
        }
        if std::fs::write(&in_path, content).is_err() {
            return vec![None; blobs.len()];
        }

        let status = match Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                SCRIPT,
            ])
            .env("NEXUS_DPAPI_IN", &in_path)
            .env("NEXUS_DPAPI_OUT", &out_path)
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
        {
            Ok(s) => s,
            Err(err) => {
                warn!(error = %err, "Não foi possível acionar DPAPI local para Entitlements.sqlite");
                return vec![None; blobs.len()];
            }
        };

        if !status.success() {
            return vec![None; blobs.len()];
        }

        let Ok(out_text) = std::fs::read_to_string(&out_path) else {
            return vec![None; blobs.len()];
        };

        let mut decoded = Vec::with_capacity(blobs.len());
        for line in out_text.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                decoded.push(None);
            } else {
                decoded.push(Self::decode_base64(trimmed));
            }
        }
        while decoded.len() < blobs.len() {
            decoded.push(None);
        }
        decoded
    }

    #[cfg(not(windows))]
    fn unprotect_dpapi_batch(blobs: &[Vec<u8>]) -> Vec<Option<Vec<u8>>> {
        vec![None; blobs.len()]
    }

    fn decode_base64(input: &str) -> Option<Vec<u8>> {
        fn val(b: u8) -> Option<u8> {
            match b {
                b'A'..=b'Z' => Some(b - b'A'),
                b'a'..=b'z' => Some(b - b'a' + 26),
                b'0'..=b'9' => Some(b - b'0' + 52),
                b'+' => Some(62),
                b'/' => Some(63),
                _ => None,
            }
        }
        let bytes: Vec<u8> = input.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
        if !bytes.len().is_multiple_of(4) {
            return None;
        }
        let mut out = Vec::with_capacity(bytes.len() / 4 * 3);
        for chunk in bytes.as_chunks::<4>().0 {
            let a = val(chunk[0])?;
            let b = val(chunk[1])?;
            out.push((a << 2) | (b >> 4));
            if chunk[2] != b'=' {
                let c = val(chunk[2])?;
                out.push((b << 4) | (c >> 2));
                if chunk[3] != b'=' {
                    let d = val(chunk[3])?;
                    out.push((c << 6) | d);
                }
            }
        }
        Some(out)
    }

    async fn read_entitlements_sqlite(
        sql_dir: &Path,
        tmp_dir: &Path,
    ) -> HashMap<String, AmazonEntitlementJson> {
        let mut map = HashMap::new();
        let Some(pool) = Self::open_readonly_temp_sqlite(
            &sql_dir.join("Entitlements.sqlite"),
            tmp_dir,
            "Entitlements.sqlite",
        )
        .await
        else {
            return map;
        };

        let rows = sqlx::query("SELECT value FROM game_entitlements")
            .fetch_all(&pool)
            .await
            .unwrap_or_default();
        pool.close().await;

        let mut plaintext_blobs: Vec<Vec<u8>> = Vec::new();
        let mut dpapi_blobs: Vec<Vec<u8>> = Vec::new();

        for r in rows {
            let raw: Vec<u8> = r.try_get("value").unwrap_or_default();
            if raw.is_empty() {
                continue;
            }
            if raw.starts_with(DPAPI_MAGIC) {
                dpapi_blobs.push(raw);
            } else {
                plaintext_blobs.push(raw);
            }
        }

        if !dpapi_blobs.is_empty() {
            let dpapi_count = dpapi_blobs.len();
            let unprotected =
                tokio::task::spawn_blocking(move || Self::unprotect_dpapi_batch(&dpapi_blobs))
                    .await
                    .unwrap_or_default();
            let ok_count = unprotected.iter().filter(|x| x.is_some()).count();
            debug!(
                dpapi_count,
                ok_count, "Entitlements.sqlite lido via DPAPI do usuário Windows"
            );
            for item in unprotected.into_iter().flatten() {
                plaintext_blobs.push(item);
            }
        }

        for raw_json in plaintext_blobs {
            let Ok(ent) = serde_json::from_slice::<AmazonEntitlementJson>(&raw_json) else {
                continue;
            };
            // Keep only LIVE game entitlements (ignore revoked/non-game loot)
            if let Some(ref state) = ent.state
                && !state.eq_ignore_ascii_case("LIVE")
            {
                continue;
            }
            if let Some(ref line) = ent.product_line {
                let lower = line.to_ascii_lowercase();
                if !lower.is_empty() && !lower.contains("game") {
                    continue;
                }
            }
            let product_id = ent
                .product_id_str
                .as_deref()
                .or_else(|| ent.product_id.as_ref().and_then(|p| p.id.as_deref()))
                .or(ent.id.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);

            if let Some(pid) = product_id
                && Self::clean_title(ent.product_title.as_deref()).is_some()
            {
                map.insert(pid, ent);
            }
        }

        map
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

        // 3. Read ProductDetails.sqlite (localized metadata blobs)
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

        if cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "amazon".into(),
            });
        }

        // 4. Read Entitlements.sqlite (user's owned Amazon Games library; strictly never touches secure.sqlite!)
        let entitlements_map = Self::read_entitlements_sqlite(sql_dir, tmp.path()).await;

        // 5. Combine all known canonical Amazon product IDs cleanly without duplicates
        let mut all_ids: HashSet<String> = entitlements_map.keys().cloned().collect();
        for k in installs.keys() {
            all_ids.insert(k.clone());
        }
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
            let entitlement = entitlements_map.get(&product_id);

            // Filter out non-game product lines if explicitly labeled as non-game
            if let Some(line) = detail
                .and_then(|d| d.product_line.as_deref())
                .or_else(|| entitlement.and_then(|e| e.product_line.as_deref()))
            {
                let lower = line.to_ascii_lowercase();
                if !lower.is_empty() && !lower.contains("game") {
                    continue;
                }
            }

            let title = install_row
                .and_then(|r| Self::clean_title(r.product_title.as_deref()))
                .or_else(|| detail.and_then(|d| Self::clean_title(d.product_title.as_deref())))
                .or_else(|| {
                    entitlement.and_then(|e| Self::clean_title(e.product_title.as_deref()))
                });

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
                .or_else(|| entitlement.and_then(|e| e.genres.clone()))
                .unwrap_or_default()
                .into_iter()
                .map(|g| g.trim().to_string())
                .filter(|g| !g.is_empty())
                .collect::<Vec<_>>();

            let icon_url = detail
                .and_then(|d| d.product_icon_url.clone())
                .or_else(|| entitlement.and_then(|e| e.product_icon_url.clone()));

            let discovery_source = if is_installed {
                "amazon:GameInstallInfo.sqlite"
            } else if entitlement.is_some() {
                "amazon:Entitlements.sqlite"
            } else if install_row.is_some() {
                "amazon:GameInstallInfo.sqlite"
            } else {
                "amazon:ProductDetails.sqlite"
            };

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
                discovery_source: discovery_source.into(),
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
                    "product_asin": install_row
                        .and_then(|r| r.product_asin.clone())
                        .or_else(|| entitlement.and_then(|e| e.product_asin.clone())),
                    "install_version": install_row.and_then(|r| r.install_version.clone()),
                    "install_version_name": install_row.and_then(|r| r.install_version_name.clone()),
                    "product_line": detail
                        .and_then(|d| d.product_line.clone())
                        .or_else(|| entitlement.and_then(|e| e.product_line.clone())),
                    "official_website": detail.and_then(|d| d.official_website.clone()),
                    "amazon_icon_url": icon_url,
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
            adapter_version: "0.3.0".into(),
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
                    status: CapabilityStatus::Supported,
                    notes: Some("Biblioteca local sincronizada em Entitlements.sqlite (DPAPI do usuário Windows autorizado; secure.sqlite estritamente ignorado)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Metadata,
                    status: CapabilityStatus::Supported,
                    notes: Some("Metadados de Entitlements.sqlite e ProductDetails.sqlite + capas oficiais m.media-amazon.com".into()),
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
    async fn discovers_installed_and_entitled_amazon_games_merging_metadata_without_duplicates()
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

        // 4. Entitlements.sqlite: 1 overlapping game (must merge, not duplicate), 1 owned-uninstalled game, 1 revoked entry (must skip)
        {
            let opts = SqliteConnectOptions::new()
                .filename(sql_dir.join("Entitlements.sqlite"))
                .create_if_missing(true);
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(opts)
                .await?;
            sqlx::query("CREATE TABLE game_entitlements (context TEXT, key TEXT, value BLOB)")
                .execute(&pool)
                .await?;
            let wh_ent = br#"{"ProductIdStr":"amzn1.adg.product.uninstalled","ProductTitle":"Warhammer 40,000: Space Marine","ProductLine":"Sonic:Game","State":"LIVE","ProductIconUrl":"https://m.media-amazon.com/images/I/A1Y98YRVnPL.jpg","Genres":["Shooter"]}"#;
            sqlx::query("INSERT INTO game_entitlements VALUES ('u', 'k1', ?1)")
                .bind(wh_ent.as_slice())
                .execute(&pool)
                .await?;
            let ftk_ent = br#"{"ProductIdStr":"f9b2486d-a6cc-4f2f-896e-0fef3360d068","ProductTitle":"For The King","ProductLine":"Sonic:Game","State":"LIVE","ProductIconUrl":"https://m.media-amazon.com/images/I/815xR4kdcgL.jpg","Genres":["RPG","Strategy"]}"#;
            sqlx::query("INSERT INTO game_entitlements VALUES ('u', 'k2', ?1)")
                .bind(ftk_ent.as_slice())
                .execute(&pool)
                .await?;
            let revoked_ent = br#"{"ProductIdStr":"revoked-id","ProductTitle":"Revoked Game","ProductLine":"Sonic:Game","State":"REVOKED"}"#;
            sqlx::query("INSERT INTO game_entitlements VALUES ('u', 'k3', ?1)")
                .bind(revoked_ent.as_slice())
                .execute(&pool)
                .await?;
            pool.close().await;
        }

        // 5. Plant fake secure.sqlite (must never be read)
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

        assert_eq!(
            items.len(),
            3,
            "Expected 3 unique games (active + merged Warhammer + For The King)"
        );

        let active = items
            .iter()
            .find(|g| g.external_id == "amzn1.adg.product.active")
            .ok_or("missing active game")?;
        assert_eq!(active.install_state, InstallState::Installed);
        assert!(active.last_played_at.is_some());

        let wh = items
            .iter()
            .find(|g| g.external_id == "amzn1.adg.product.uninstalled")
            .ok_or("missing warhammer")?;
        assert_eq!(wh.install_state, InstallState::Uninstalled);
        assert_eq!(wh.developer.as_deref(), Some("Relic Entertainment"));
        assert_eq!(wh.publisher.as_deref(), Some("Sega"));
        assert!(wh.source_metadata_json.contains("A1Y98YRVnPL.jpg"));

        let ftk = items
            .iter()
            .find(|g| g.external_id == "f9b2486d-a6cc-4f2f-896e-0fef3360d068")
            .ok_or("missing For The King")?;
        assert_eq!(ftk.title, "For The King");
        assert_eq!(ftk.install_state, InstallState::Uninstalled);
        assert_eq!(ftk.genres, vec!["RPG", "Strategy"]);
        assert_eq!(ftk.discovery_source, "amazon:Entitlements.sqlite");
        Ok(())
    }

    #[test]
    fn base64_roundtrip_matches_rfc4648() {
        let samples: &[&[u8]] = &[b"", b"f", b"fo", b"foo", b"foobar", DPAPI_MAGIC];
        for sample in samples {
            let enc = AmazonProvider::encode_base64(sample);
            let dec = AmazonProvider::decode_base64(&enc);
            assert_eq!(dec.as_deref(), Some(*sample));
        }
    }
}
