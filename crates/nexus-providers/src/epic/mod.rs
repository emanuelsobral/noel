use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use nexus_domain::{
    AuthStatus, CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, validate_launcher_uri,
};
use serde::Deserialize;
use tracing::{debug, warn};

use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Environment/registry probe results used to make EGL v2 (`com.epicgames.eglv2`) and
/// legacy 64-bit/32-bit Epic detection deterministically testable
/// (including regression against the 64-bit false negative & EOS noise).
#[derive(Debug, Clone, Default)]
pub struct EpicEnvironmentSnapshot {
    /// Epic Games Launcher v2 (2026 rewrite): `HKCU\SOFTWARE\Epic Games\EpicGamesLauncher` -> `AppDataPath`
    /// (typically `%LOCALAPPDATA%\com.epicgames.eglv2`).
    pub hkcu_v2_app_data_path: Option<PathBuf>,
    /// Version read from `<v2_app_data_path>\last-version.txt` or Uninstall registry.
    pub v2_launcher_version: Option<String>,
    pub hklm_64_app_data_path: Option<PathBuf>,
    pub hklm_32_app_data_path: Option<PathBuf>,
    /// Explicitly captured ONLY to assert EOS alone must NEVER be treated as Epic Games Launcher.
    pub hklm_32_eos_present: bool,
    pub protocol_registered: bool,
    pub launcher_exe_path: Option<PathBuf>,
    pub launcher_installed_dat_path: Option<PathBuf>,
}

/// Collection exported read-only from Epic Games Launcher v2 (`collections-cache.json`).
#[derive(Debug, Clone)]
pub struct EpicV2Collection {
    pub collection_id: String,
    pub name: String,
    pub is_favorites: bool,
    pub app_names: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct EpicItemManifest {
    display_name: Option<String>,
    app_name: Option<String>,
    catalog_namespace: Option<String>,
    catalog_item_id: Option<String>,
    install_location: Option<String>,
    launch_executable: Option<String>,
    install_size: Option<i64>,
    #[serde(rename = "bIsIncompleteInstall", default)]
    is_incomplete_install: bool,
    main_game_app_name: Option<String>,
    #[serde(default)]
    app_categories: Vec<String>,
    app_version_string: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct LauncherInstalledFile {
    #[serde(default)]
    installation_list: Vec<LauncherInstalledEntry>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct LauncherInstalledEntry {
    install_location: Option<String>,
    namespace_id: Option<String>,
    item_id: Option<String>,
    app_name: Option<String>,
    app_version: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatCacheCategory {
    path: Option<String>,
}

fn deserialize_null_default<'de, D, T>(deserializer: D) -> Result<T, D::Error>
where
    T: Default + Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Ok(Option::deserialize(deserializer)?.unwrap_or_default())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatCacheReleaseInfo {
    app_id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    platform: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatCacheKeyImage {
    #[serde(rename = "type")]
    kind: Option<String>,
    url: Option<String>,
}

#[derive(Debug, Clone)]
pub struct EpicOwnedDlc {
    pub app_id: String,
    pub title: String,
    pub header_url: String,
    pub installed: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatCacheMainGameItem {
    id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatCacheDlcRef {
    id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatCacheItem {
    id: Option<String>,
    namespace: Option<String>,
    title: Option<String>,
    description: Option<String>,
    long_description: Option<String>,
    developer: Option<String>,
    main_game_item: Option<CatCacheMainGameItem>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    dlc_item_list: Vec<CatCacheDlcRef>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    categories: Vec<CatCacheCategory>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    release_info: Vec<CatCacheReleaseInfo>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    key_images: Vec<CatCacheKeyImage>,
}

// ── Epic Games Launcher v2 (`com.epicgames.eglv2`) JSON schemas ─────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2CatalogCache {
    items: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2CatalogWrapper {
    item: CatCacheItem,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2LibraryCache {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    items: Vec<EglV2LibraryItem>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2LibraryItem {
    app_id: Option<EglV2AppId>,
    record_type: Option<String>,
    acquisition_date: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    tags: Vec<EglV2Tag>,
    title: Option<String>,
    owned: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2AppId {
    namespace_id: Option<String>,
    item_id: Option<String>,
    app_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2Tag {
    name: Option<String>,
    group_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2PlaytimeCache {
    #[serde(default)]
    items: Vec<EglV2PlaytimeItem>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2PlaytimeItem {
    artifact_id: Option<String>,
    total_time: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2ProductArtCache {
    #[serde(default)]
    entries: HashMap<String, EglV2ProductArtEntry>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2ProductArtEntry {
    art: Option<EglV2ProductArt>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2ProductArt {
    logo_url: Option<String>,
    landscape_url: Option<String>,
    portrait_url: Option<String>,
    release_date: Option<String>,
    developer: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2CollectionsCache {
    #[serde(default)]
    items: Vec<EglV2CollectionMeta>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2CollectionMeta {
    collection_id: Option<String>,
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2CollectionItemsCache {
    #[serde(default)]
    items: Vec<EglV2CollectionItemRef>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2CollectionItemRef {
    sandbox: Option<String>,
    catalog_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2LibrarySettings {
    #[serde(default)]
    hidden_items: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EglV2AppSettings {
    default_install_dir: Option<String>,
}

fn is_epic_catcache_dlc_or_extra(item: &CatCacheItem) -> bool {
    let item_id = item.id.as_deref().map(str::trim).unwrap_or_default();
    if let Some(main_id) = item
        .main_game_item
        .as_ref()
        .and_then(|m| m.id.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        && main_id != item_id
    {
        return true;
    }

    item.categories
        .iter()
        .filter_map(|c| c.path.as_deref())
        .any(|c| {
            c.eq_ignore_ascii_case("addons")
                || c.eq_ignore_ascii_case("dlc")
                || c.eq_ignore_ascii_case("digitalextras")
                || c.eq_ignore_ascii_case("engines")
                || c.eq_ignore_ascii_case("software")
                || c.eq_ignore_ascii_case("plugins")
        })
}

#[derive(Debug, Default)]
pub struct EpicProvider {
    override_snapshot: Option<EpicEnvironmentSnapshot>,
}

impl EpicProvider {
    pub fn new() -> Self {
        Self {
            override_snapshot: None,
        }
    }

    /// Creates an EpicProvider bound to a synthetic environment snapshot (for regression & unit tests).
    pub fn with_snapshot_for_tests(snapshot: EpicEnvironmentSnapshot) -> Self {
        Self {
            override_snapshot: Some(snapshot),
        }
    }

    /// Resolves Epic Games Launcher v2's local data directory (`%LOCALAPPDATA%\com.epicgames.eglv2`)
    /// via HKCU registry first, falling back to `%LOCALAPPDATA%\com.epicgames.eglv2`.
    pub fn resolve_default_v2_data_dir() -> Option<PathBuf> {
        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};

            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            if let Ok(key) =
                hkcu.open_subkey_with_flags("SOFTWARE\\Epic Games\\EpicGamesLauncher", KEY_READ)
                && let Ok(val) = key.get_value::<String, _>("AppDataPath")
            {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    let pb = PathBuf::from(trimmed);
                    if pb.is_dir() {
                        return Some(pb);
                    }
                }
            }
        }
        std::env::var_os("LOCALAPPDATA")
            .map(|la| PathBuf::from(la).join("com.epicgames.eglv2"))
            .filter(|p| p.is_dir())
    }

    fn read_v2_cache<T: serde::de::DeserializeOwned>(
        path: &Path,
        name: &str,
    ) -> Result<Option<T>, ProviderError> {
        let bytes = match std::fs::read(path) {
            Ok(bytes) => bytes,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(err) => {
                return Err(ProviderError::Parse {
                    path: name.to_owned(),
                    reason: format!("cache indisponível ({:?})", err.kind()),
                });
            }
        };
        let json = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(&bytes);
        serde_json::from_slice(json)
            .map(Some)
            .map_err(|err| ProviderError::Parse {
                path: name.to_owned(),
                reason: format!(
                    "JSON {:?}, linha {}, coluna {}",
                    err.classify(),
                    err.line(),
                    err.column()
                ),
            })
    }

    fn try_v2_catalog(v2_dir: &Path) -> Result<Vec<CatCacheItem>, ProviderError> {
        let name = "catalog-cache.json";
        let path = v2_dir.join("cache").join("prod").join(name);
        let Some(parsed) = Self::read_v2_cache::<EglV2CatalogCache>(&path, name)? else {
            return Ok(Vec::new());
        };
        let count = parsed.items.len();
        let items: Vec<_> = parsed
            .items
            .into_values()
            .filter_map(|val| serde_json::from_value::<EglV2CatalogWrapper>(val).ok())
            .map(|w| w.item)
            .collect();
        if count > 0 && items.is_empty() {
            return Err(ProviderError::Parse {
                path: name.into(),
                reason: "Nenhum registro do catálogo foi reconhecido".into(),
            });
        }
        if items.len() < count {
            warn!(
                skipped = count - items.len(),
                "Registros inválidos no catálogo Epic v2"
            );
        }
        Ok(items)
    }

    fn load_v2_catalog_items(v2_dir: &Path) -> Vec<CatCacheItem> {
        Self::try_v2_catalog(v2_dir).unwrap_or_else(|err| {
            warn!(error = %err, "Catálogo complementar Epic v2 indisponível");
            Vec::new()
        })
    }

    fn load_v1_catcache_items(catcache_path: &Path) -> Vec<CatCacheItem> {
        let Ok(raw_text) = std::fs::read_to_string(catcache_path) else {
            return Vec::new();
        };
        let trimmed = raw_text.trim();
        let json_bytes = if trimmed.starts_with('[') {
            trimmed.as_bytes().to_vec()
        } else {
            let Some(decoded) = Self::decode_base64(trimmed) else {
                return Vec::new();
            };
            decoded
        };
        serde_json::from_slice::<Vec<CatCacheItem>>(&json_bytes).unwrap_or_default()
    }

    fn load_any_catalog_items() -> Vec<CatCacheItem> {
        if let Some(v2_dir) = Self::resolve_default_v2_data_dir() {
            let v2_items = Self::load_v2_catalog_items(&v2_dir);
            if !v2_items.is_empty() {
                return v2_items;
            }
        }
        if let Some(program_data) = std::env::var_os("PROGRAMDATA").map(PathBuf::from) {
            let catcache_path = program_data
                .join("Epic")
                .join("EpicGamesLauncher")
                .join("Data")
                .join("Catalog")
                .join("catcache.bin");
            return Self::load_v1_catcache_items(&catcache_path);
        }
        Vec::new()
    }

    /// Reads Epic's local catalog (`catalog-cache.json` in EGL v2, fallback `catcache.bin` in v1)
    /// and returns `appId`s of items officially flagged as DLCs (`mainGameItem.id != item.id`,
    /// referenced in any base game's `dlcItemList`) or digital extras (`digitalextras`/`addons`/`dlc`),
    /// allowing safe cleanup of previously imported DLC rows from SQLite.
    pub fn collect_dlc_app_ids() -> Vec<String> {
        let items = Self::load_any_catalog_items();
        Self::collect_dlc_app_ids_from_items(&items)
    }

    fn collect_dlc_app_ids_from_items(items: &[CatCacheItem]) -> Vec<String> {
        let mut referenced_dlc_ids: HashSet<String> = HashSet::new();
        for item in items {
            for dlc in &item.dlc_item_list {
                if let Some(id) = dlc.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    referenced_dlc_ids.insert(id.to_string());
                }
            }
        }

        let mut ids = Vec::new();
        for item in items {
            let item_id = item.id.as_deref().map(str::trim).unwrap_or_default();
            if !is_epic_catcache_dlc_or_extra(item) && !referenced_dlc_ids.contains(item_id) {
                continue;
            }
            for rel in &item.release_info {
                if let Some(app_id) = rel
                    .app_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    ids.push(app_id.to_string());
                }
            }
        }
        ids
    }

    /// Reads Epic's local catalog (EGL v2 `catalog-cache.json` with fallback to v1 `catcache.bin`)
    /// and installed manifests (read-only) to list all owned DLCs & digital extras belonging to
    /// a specific Epic base game `app_name`.
    pub fn list_owned_dlcs_for_game(app_name: &str) -> Vec<EpicOwnedDlc> {
        let items = Self::load_any_catalog_items();
        if items.is_empty() {
            return Vec::new();
        }

        // Collect locally installed Epic manifest AppNames (read-only, v1 manifests if present)
        let mut installed_apps: HashSet<String> = HashSet::new();
        if let Some(program_data) = std::env::var_os("PROGRAMDATA").map(PathBuf::from) {
            let manifests_dir = program_data
                .join("Epic")
                .join("EpicGamesLauncher")
                .join("Data")
                .join("Manifests");
            if let Ok(entries) = std::fs::read_dir(&manifests_dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if !path
                        .extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| e.eq_ignore_ascii_case("item"))
                    {
                        continue;
                    }
                    if let Ok(content) = std::fs::read_to_string(&path)
                        && let Ok(manifest) = serde_json::from_str::<EpicItemManifest>(&content)
                        && !manifest.is_incomplete_install
                        && let Some(name) = manifest
                            .app_name
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                    {
                        installed_apps.insert(name.to_ascii_lowercase());
                    }
                }
            }
        }

        Self::list_owned_dlcs_from_items(app_name, &items, &installed_apps)
    }

    fn list_owned_dlcs_from_items(
        app_name: &str,
        items: &[CatCacheItem],
        installed_apps: &HashSet<String>,
    ) -> Vec<EpicOwnedDlc> {
        let target_app = app_name.trim();
        if target_app.is_empty() {
            return Vec::new();
        }

        let base = items.iter().find(|it| {
            it.release_info.iter().any(|r| {
                r.app_id
                    .as_deref()
                    .map(str::trim)
                    .is_some_and(|a| a.eq_ignore_ascii_case(target_app))
            })
        });
        let Some(base) = base else {
            return Vec::new();
        };
        let base_id = base.id.as_deref().map(str::trim).unwrap_or_default();
        let base_ns = base.namespace.as_deref().map(str::trim).unwrap_or_default();
        if base_id.is_empty() {
            return Vec::new();
        }

        let direct_dlc_ids: HashSet<&str> = base
            .dlc_item_list
            .iter()
            .filter_map(|d| d.id.as_deref().map(str::trim))
            .filter(|s| !s.is_empty())
            .collect();

        let mut seen_titles: HashSet<String> = HashSet::new();
        let mut dlcs = Vec::new();
        for item in items {
            let item_id = item.id.as_deref().map(str::trim).unwrap_or_default();
            if item_id == base_id {
                continue;
            }
            let in_dlc_list = direct_dlc_ids.contains(item_id);
            if !in_dlc_list && !is_epic_catcache_dlc_or_extra(item) {
                continue;
            }
            let main_id = item
                .main_game_item
                .as_ref()
                .and_then(|m| m.id.as_deref())
                .map(str::trim)
                .unwrap_or_default();
            let item_ns = item.namespace.as_deref().map(str::trim).unwrap_or_default();
            let is_digital_extra_same_ns = !base_ns.is_empty()
                && item_ns == base_ns
                && item
                    .categories
                    .iter()
                    .filter_map(|c| c.path.as_deref())
                    .any(|c| c.eq_ignore_ascii_case("digitalextras"));

            if !in_dlc_list && main_id != base_id && !is_digital_extra_same_ns {
                continue;
            }

            let Some(title) = item
                .title
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            if !seen_titles.insert(title.to_ascii_lowercase()) {
                continue;
            }

            let dlc_app_id = item
                .release_info
                .iter()
                .filter_map(|r| r.app_id.as_deref().map(str::trim))
                .find(|s| !s.is_empty())
                .unwrap_or(item_id)
                .to_string();

            let installed = installed_apps.contains(&dlc_app_id.to_ascii_lowercase());

            let header_url = ["DieselGameBox", "OfferImageWide", "DieselGameBoxTall"]
                .iter()
                .find_map(|preferred| {
                    item.key_images.iter().find_map(|ki| {
                        if ki
                            .kind
                            .as_deref()
                            .is_some_and(|k| k.eq_ignore_ascii_case(preferred))
                        {
                            ki.url.as_deref().map(str::trim).filter(|u| !u.is_empty())
                        } else {
                            None
                        }
                    })
                })
                .or_else(|| {
                    item.key_images
                        .iter()
                        .find_map(|ki| ki.url.as_deref().map(str::trim).filter(|u| !u.is_empty()))
                })
                .unwrap_or_default()
                .to_string();

            dlcs.push(EpicOwnedDlc {
                app_id: dlc_app_id,
                title: title.to_string(),
                header_url,
                installed,
            });
        }

        dlcs.sort_by(|a, b| {
            b.installed
                .cmp(&a.installed)
                .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
        });
        dlcs
    }

    /// Reads user-created collections and Favorites from Epic Games Launcher v2
    /// (`collections-cache.json` + `collection-items-*.json`, read-only).
    pub fn read_v2_collections() -> Vec<EpicV2Collection> {
        let Some(v2_dir) = Self::resolve_default_v2_data_dir() else {
            return Vec::new();
        };
        Self::read_v2_collections_from_dir(&v2_dir)
    }

    pub fn read_v2_collections_from_dir(v2_dir: &Path) -> Vec<EpicV2Collection> {
        let acct_root = v2_dir.join("cache").join("prod").join("account");
        let Ok(acct_entries) = std::fs::read_dir(&acct_root) else {
            return Vec::new();
        };

        // Build (namespace, itemId) -> appName lookup from catalog-cache.json + library-cache.json
        let mut id_to_app: HashMap<(String, String), String> = HashMap::new();
        let mut item_id_to_app: HashMap<String, String> = HashMap::new();

        for cat_item in Self::load_v2_catalog_items(v2_dir) {
            let ns = cat_item
                .namespace
                .as_deref()
                .map(str::trim)
                .unwrap_or_default();
            let iid = cat_item.id.as_deref().map(str::trim).unwrap_or_default();
            let app = cat_item
                .release_info
                .iter()
                .filter_map(|r| r.app_id.as_deref().map(str::trim))
                .find(|s| !s.is_empty());
            if let Some(app_name) = app
                && !iid.is_empty()
            {
                if !ns.is_empty() {
                    id_to_app.insert((ns.to_string(), iid.to_string()), app_name.to_string());
                }
                item_id_to_app.insert(iid.to_string(), app_name.to_string());
            }
        }

        let mut collections = Vec::new();
        for entry in acct_entries.flatten() {
            let acct_dir = entry.path();
            if !acct_dir.is_dir() {
                continue;
            }
            if let Ok(lib_raw) = std::fs::read_to_string(acct_dir.join("library-cache.json"))
                && let Ok(lib) = serde_json::from_str::<EglV2LibraryCache>(&lib_raw)
            {
                for it in lib.items {
                    if let Some(aid) = it.app_id
                        && let Some(app_name) = aid
                            .app_name
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                        && let Some(iid) = aid
                            .item_id
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                    {
                        if let Some(ns) = aid
                            .namespace_id
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                        {
                            id_to_app
                                .insert((ns.to_string(), iid.to_string()), app_name.to_string());
                        }
                        item_id_to_app.insert(iid.to_string(), app_name.to_string());
                    }
                }
            }

            let Ok(col_raw) = std::fs::read_to_string(acct_dir.join("collections-cache.json"))
            else {
                continue;
            };
            let Ok(col_cache) = serde_json::from_str::<EglV2CollectionsCache>(&col_raw) else {
                continue;
            };

            for meta in col_cache.items {
                let Some(cid) = meta
                    .collection_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    continue;
                };
                let name = meta
                    .name
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(cid)
                    .to_string();
                let is_favorites = cid.eq_ignore_ascii_case("EGS_STATIC_FAV_COLLECTION");

                let items_path = acct_dir.join(format!("collection-items-{cid}.json"));
                let mut app_names = Vec::new();
                let mut seen = HashSet::new();
                if let Ok(items_raw) = std::fs::read_to_string(&items_path)
                    && let Ok(items_cache) =
                        serde_json::from_str::<EglV2CollectionItemsCache>(&items_raw)
                {
                    for ci in items_cache.items {
                        let ns = ci.sandbox.as_deref().map(str::trim).unwrap_or_default();
                        let iid = ci.catalog_id.as_deref().map(str::trim).unwrap_or_default();
                        let resolved = id_to_app
                            .get(&(ns.to_string(), iid.to_string()))
                            .or_else(|| item_id_to_app.get(iid));
                        if let Some(app) = resolved
                            && seen.insert(app.clone())
                        {
                            app_names.push(app.clone());
                        }
                    }
                }

                collections.push(EpicV2Collection {
                    collection_id: cid.to_string(),
                    name,
                    is_favorites,
                    app_names,
                });
            }
        }

        collections
    }

    fn probe_environment(&self) -> EpicEnvironmentSnapshot {
        if let Some(ref snap) = self.override_snapshot {
            return snap.clone();
        }

        let mut snap = EpicEnvironmentSnapshot::default();

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{
                HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ,
                KEY_WOW64_32KEY, KEY_WOW64_64KEY,
            };

            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);

            // 0. Epic Games Launcher v2 (2026 rewrite — per-user HKCU + %LOCALAPPDATA%\com.epicgames.eglv2)
            if let Ok(key_v2) =
                hkcu.open_subkey_with_flags("SOFTWARE\\Epic Games\\EpicGamesLauncher", KEY_READ)
                && let Ok(val) = key_v2.get_value::<String, _>("AppDataPath")
            {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    let pb = PathBuf::from(trimmed);
                    if pb.is_dir() {
                        snap.hkcu_v2_app_data_path = Some(pb);
                    }
                }
            }
            if snap.hkcu_v2_app_data_path.is_none()
                && let Ok(la) = std::env::var("LOCALAPPDATA")
            {
                let fallback_v2 = PathBuf::from(la).join("com.epicgames.eglv2");
                if fallback_v2.is_dir() {
                    snap.hkcu_v2_app_data_path = Some(fallback_v2);
                }
            }
            if let Some(ref v2_dir) = snap.hkcu_v2_app_data_path
                && let Ok(ver) = std::fs::read_to_string(v2_dir.join("last-version.txt"))
            {
                let trimmed = ver.trim();
                if !trimmed.is_empty() {
                    snap.v2_launcher_version = Some(trimmed.to_string());
                }
            }

            // 1. 64-bit native registry view (legacy v1 x64!)
            if let Ok(key64) = hklm.open_subkey_with_flags(
                "SOFTWARE\\Epic Games\\EpicGamesLauncher",
                KEY_READ | KEY_WOW64_64KEY,
            ) && let Ok(val) = key64.get_value::<String, _>("AppDataPath")
            {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    snap.hklm_64_app_data_path = Some(PathBuf::from(trimmed));
                }
            }

            // 2. 32-bit WOW6432Node view (legacy installations)
            if let Ok(key32) = hklm.open_subkey_with_flags(
                "SOFTWARE\\Epic Games\\EpicGamesLauncher",
                KEY_READ | KEY_WOW64_32KEY,
            ) && let Ok(val) = key32.get_value::<String, _>("AppDataPath")
            {
                let trimmed = val.trim();
                if !trimmed.is_empty() {
                    snap.hklm_32_app_data_path = Some(PathBuf::from(trimmed));
                }
            }

            // 3. Check EOS explicitly ONLY to distinguish it (EOS != Epic Games Launcher)
            snap.hklm_32_eos_present = hklm
                .open_subkey_with_flags("SOFTWARE\\Epic Games\\EOS", KEY_READ | KEY_WOW64_32KEY)
                .is_ok();

            // 4. Protocol registration `com.epicgames.launcher://` (HKCU for v2, HKCR for v1)
            let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
            snap.protocol_registered = hkcu
                .open_subkey_with_flags("SOFTWARE\\Classes\\com.epicgames.launcher", KEY_READ)
                .is_ok()
                || hkcr
                    .open_subkey_with_flags("com.epicgames.launcher", KEY_READ)
                    .is_ok();

            // 5. Standard executable locations (v2 per-user LocalAppData first, then legacy Program Files)
            let mut candidates = Vec::new();
            if let Ok(la) = std::env::var("LOCALAPPDATA") {
                candidates
                    .push(PathBuf::from(la).join("Epic Games\\Launcher\\EpicGamesLauncher.exe"));
            }
            for env_var in ["ProgramFiles", "ProgramFiles(x86)"] {
                if let Ok(pf) = std::env::var(env_var) {
                    let base = PathBuf::from(pf).join("Epic Games\\Launcher\\Portal\\Binaries");
                    candidates.push(base.join("Win64\\EpicGamesLauncher.exe"));
                    candidates.push(base.join("Win32\\EpicGamesLauncher.exe"));
                }
            }
            for cand in candidates {
                if cand.is_file() {
                    snap.launcher_exe_path = Some(cand);
                    break;
                }
            }

            // 6. Standard ProgramData paths (dynamic via %PROGRAMDATA%)
            if let Ok(pd) = std::env::var("ProgramData") {
                let pd_path = PathBuf::from(pd);
                let installed_dat =
                    pd_path.join("Epic\\UnrealEngineLauncher\\LauncherInstalled.dat");
                if installed_dat.is_file() {
                    snap.launcher_installed_dat_path = Some(installed_dat);
                }
            }
        }

        snap
    }

    /// Evaluates an environment snapshot without treating EOS-only presence as an installed launcher.
    pub fn evaluate_detection(snap: &EpicEnvironmentSnapshot) -> ClientDetection {
        let mut sources = Vec::new();

        if snap.hkcu_v2_app_data_path.is_some() {
            sources.push("eglv2:HKCU\\com.epicgames.eglv2");
        }
        if snap.hklm_64_app_data_path.is_some() {
            sources.push("registry64:HKLM\\SOFTWARE\\Epic Games\\EpicGamesLauncher");
        }
        if snap.hklm_32_app_data_path.is_some() {
            sources.push("registry32:HKLM\\SOFTWARE\\WOW6432Node\\Epic Games\\EpicGamesLauncher");
        }
        if snap.launcher_exe_path.is_some() {
            sources.push("exe:EpicGamesLauncher.exe");
        }
        if snap.protocol_registered {
            sources.push("protocol:com.epicgames.launcher://");
        }

        let detected = !sources.is_empty();
        let notes = if snap.hkcu_v2_app_data_path.is_some() {
            Some("Epic Games Launcher v2 (com.epicgames.eglv2) detectado com biblioteca, playtime e DLCs offline".into())
        } else if detected {
            Some("Cliente Epic Games Launcher detectado (visões 64-bit/32-bit verificadas; EOS ignorado)".into())
        } else if snap.hklm_32_eos_present {
            Some("Apenas Epic Online Services (EOS) encontrado — Epic Games Launcher não está instalado".into())
        } else {
            Some("Epic Games Launcher não encontrado no registro ou caminhos padrão".into())
        };

        ClientDetection {
            detected,
            exe_path: snap
                .launcher_exe_path
                .as_ref()
                .map(|p| p.to_string_lossy().to_string()),
            version: snap.v2_launcher_version.clone(),
            detection_source: if detected {
                Some(sources.join(" + "))
            } else {
                None
            },
            notes,
        }
    }

    fn resolve_manifests_dir(snap: &EpicEnvironmentSnapshot) -> Option<PathBuf> {
        for data_root in [&snap.hklm_64_app_data_path, &snap.hklm_32_app_data_path]
            .into_iter()
            .flatten()
        {
            let manifests = data_root.join("Manifests");
            if manifests.is_dir() {
                return Some(manifests);
            }
        }

        if let Ok(pd) = std::env::var("ProgramData") {
            let fallback = PathBuf::from(pd).join("Epic\\EpicGamesLauncher\\Data\\Manifests");
            if fallback.is_dir() {
                return Some(fallback);
            }
        }

        None
    }

    /// Parses a single Epic `.item` JSON manifest into a canonical `DiscoveredInstallation`.
    pub fn parse_item_manifest(
        content: &str,
        source_path: &Path,
    ) -> Result<Option<DiscoveredInstallation>, ProviderError> {
        let manifest: EpicItemManifest =
            serde_json::from_str(content).map_err(|e| ProviderError::Parse {
                path: source_path.to_string_lossy().to_string(),
                reason: e.to_string(),
            })?;

        let Some(app_name) = manifest
            .app_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Ok(None);
        };

        // Skip DLC / add-on manifests whose MainGameAppName differs from AppName
        if let Some(main_app) = manifest
            .main_game_app_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            && main_app != app_name
        {
            debug!(app_name, main_app, "Ignorando DLC/complemento Epic");
            return Ok(None);
        }

        // Skip Unreal Engine / editor toolkits that are not games
        let is_engine = manifest
            .app_categories
            .iter()
            .any(|c| c.eq_ignore_ascii_case("engines") || c.eq_ignore_ascii_case("plugins"));
        let is_game = manifest
            .app_categories
            .iter()
            .any(|c| c.eq_ignore_ascii_case("games"));
        if is_engine && !is_game {
            debug!(app_name, "Ignorando ferramenta/engine Epic não-jogo");
            return Ok(None);
        }

        let Some(title) = manifest
            .display_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Ok(None);
        };

        let Some(install_location) = manifest
            .install_location
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Ok(None);
        };

        let install_dir = PathBuf::from(install_location);
        let install_state = if manifest.is_incomplete_install {
            InstallState::Incomplete
        } else if install_dir.exists() {
            InstallState::Installed
        } else {
            InstallState::MissingVolume
        };

        let namespace = manifest
            .catalog_namespace
            .as_deref()
            .unwrap_or_default()
            .trim();
        let catalog_item = manifest
            .catalog_item_id
            .as_deref()
            .unwrap_or_default()
            .trim();

        let launch_uri_raw = if !namespace.is_empty() && !catalog_item.is_empty() {
            format!(
                "com.epicgames.launcher://apps/{namespace}%3A{catalog_item}%3A{app_name}?action=launch&silent=true"
            )
        } else {
            format!("com.epicgames.launcher://apps/{app_name}?action=launch&silent=true")
        };
        let uri = validate_launcher_uri(&launch_uri_raw)?;

        let monitor_process_name = manifest
            .launch_executable
            .as_deref()
            .and_then(|rel| Path::new(rel).file_name())
            .and_then(|n| n.to_str())
            .map(str::to_string);

        let metadata = serde_json::json!({
            "epic_app_name": app_name,
            "catalog_namespace": namespace,
            "catalog_item_id": catalog_item,
            "app_version": manifest.app_version_string,
            "launch_executable": manifest.launch_executable,
        });

        Ok(Some(DiscoveredInstallation {
            provider_id: "epic".into(),
            external_id: app_name.to_string(),
            title: title.to_string(),
            game_kind: GameKind::LauncherDependent,
            commercial_origin: Some("epic".into()),
            entitlement_type: EntitlementType::Unknown,
            install_path: install_location.to_string(),
            volume_root: extract_volume_root(install_location),
            size_bytes: manifest.install_size.filter(|&s| s > 0),
            install_state,
            discovery_source: format!("epic_manifest:{}", source_path.display()),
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
                target_value: uri,
                working_dir: None,
                allowed_args: vec![],
                monitor_process_name,
            },
            source_metadata_json: metadata.to_string(),
        }))
    }

    fn resolve_catcache_path(
        snap: &EpicEnvironmentSnapshot,
        allow_env_fallback: bool,
    ) -> Option<PathBuf> {
        for base in [&snap.hklm_64_app_data_path, &snap.hklm_32_app_data_path]
            .into_iter()
            .flatten()
        {
            let cand = base.join("Catalog").join("catcache.bin");
            if cand.is_file() {
                return Some(cand);
            }
        }
        if allow_env_fallback && let Ok(program_data) = std::env::var("ProgramData") {
            let cand = PathBuf::from(program_data)
                .join("Epic")
                .join("EpicGamesLauncher")
                .join("Data")
                .join("Catalog")
                .join("catcache.bin");
            if cand.is_file() {
                return Some(cand);
            }
        }
        None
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

    /// Parses Epic Games Launcher's local `catcache.bin` (Base64-encoded JSON catalog synced by
    /// the Epic client) to discover owned-uninstalled base games without touching credentials.
    fn parse_catcache_bin(
        catcache_path: &Path,
        already_seen: &mut HashSet<String>,
    ) -> Vec<DiscoveredInstallation> {
        let Ok(raw_text) = std::fs::read_to_string(catcache_path) else {
            return Vec::new();
        };
        let trimmed = raw_text.trim();
        let json_bytes = if trimmed.starts_with('[') {
            trimmed.as_bytes().to_vec()
        } else {
            let Some(decoded) = Self::decode_base64(trimmed) else {
                warn!(path = %catcache_path.display(), "Falha ao decodificar Base64 do catcache.bin da Epic");
                return Vec::new();
            };
            decoded
        };

        let items = match serde_json::from_slice::<Vec<CatCacheItem>>(&json_bytes) {
            Ok(v) => v,
            Err(err) => {
                warn!(path = %catcache_path.display(), error = %err, "Falha ao analisar JSON do catcache.bin da Epic");
                return Vec::new();
            }
        };

        let mut owned = Vec::new();
        for item in items {
            let cats: Vec<&str> = item
                .categories
                .iter()
                .filter_map(|c| c.path.as_deref())
                .collect();

            let is_game = cats.iter().any(|c| c.eq_ignore_ascii_case("games"));
            if !is_game || is_epic_catcache_dlc_or_extra(&item) {
                continue;
            }

            let app_id = item
                .release_info
                .iter()
                .find(|r| {
                    r.app_id.as_deref().is_some_and(|a| !a.trim().is_empty())
                        && (r.platform.is_empty()
                            || r.platform.iter().any(|p| p.eq_ignore_ascii_case("Windows")))
                })
                .or_else(|| {
                    item.release_info
                        .iter()
                        .find(|r| r.app_id.as_deref().is_some_and(|a| !a.trim().is_empty()))
                })
                .and_then(|r| r.app_id.as_deref())
                .map(str::trim);

            let Some(app_name) = app_id else {
                continue;
            };
            if !already_seen.insert(app_name.to_string()) {
                continue;
            }

            let Some(title) = item
                .title
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
            else {
                continue;
            };

            let ns = item.namespace.as_deref().unwrap_or_default().trim();
            let item_id = item.id.as_deref().unwrap_or_default().trim();
            let raw_uri = if !ns.is_empty() && !item_id.is_empty() {
                format!(
                    "com.epicgames.launcher://apps/{ns}%3A{item_id}%3A{app_name}?action=install"
                )
            } else {
                format!("com.epicgames.launcher://apps/{app_name}?action=install")
            };
            let Ok(uri) = validate_launcher_uri(&raw_uri) else {
                continue;
            };

            let cover_url = item
                .key_images
                .iter()
                .find(|img| {
                    img.kind
                        .as_deref()
                        .is_some_and(|k| k.eq_ignore_ascii_case("DieselGameBoxTall"))
                })
                .and_then(|img| img.url.clone());
            let banner_url = item
                .key_images
                .iter()
                .find(|img| {
                    img.kind
                        .as_deref()
                        .is_some_and(|k| k.eq_ignore_ascii_case("DieselGameBox"))
                })
                .and_then(|img| img.url.clone());

            let description = item
                .description
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let developer = item
                .developer
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);

            owned.push(DiscoveredInstallation {
                provider_id: "epic".into(),
                external_id: app_name.to_string(),
                title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("epic".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                install_path: String::new(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Uninstalled,
                discovery_source: "epic:catcache.bin".into(),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description,
                developer,
                publisher: None,
                release_date: None,
                genres: vec![],
                playtime_seconds: None,
                cross_platform_aliases: vec![],
                last_played_at: None,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value: uri,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: serde_json::json!({
                    "epic_app_name": app_name,
                    "catalog_namespace": ns,
                    "catalog_item_id": item_id,
                    "epic_cover_url": cover_url,
                    "epic_banner_url": banner_url,
                })
                .to_string(),
            });
        }

        owned
    }

    /// Discovers Epic Games Launcher v2 (`com.epicgames.eglv2`) library, offline playtime,
    /// genres/features (`Controller Support`, `Co-op`, etc.), acquisition dates, artwork URLs,
    /// cloud-save status, hidden status, and `.egstore` installed folders — 100% read-only.
    fn discover_v2_library(
        v2_dir: &Path,
        already_seen: &mut HashSet<String>,
    ) -> Result<Vec<DiscoveredInstallation>, ProviderError> {
        let catalog_items = Self::try_v2_catalog(v2_dir)?;

        // Index catalog items by `itemId` and by `appId` (lowercase)
        let mut cat_by_item_id: HashMap<String, &CatCacheItem> = HashMap::new();
        let mut cat_by_app: HashMap<String, &CatCacheItem> = HashMap::new();
        let mut referenced_dlc_ids: HashSet<String> = HashSet::new();

        for ci in &catalog_items {
            for dlc in &ci.dlc_item_list {
                if let Some(id) = dlc.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    referenced_dlc_ids.insert(id.to_string());
                }
            }
            if let Some(id) = ci.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                cat_by_item_id.insert(id.to_string(), ci);
            }
            for rel in &ci.release_info {
                if let Some(app) = rel
                    .app_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    cat_by_app.insert(app.to_ascii_lowercase(), ci);
                }
            }
        }

        // Load product-art-cache.json indexed by namespace (preferring `pt-BR:ns:<ns>`)
        let mut art_by_ns: HashMap<String, EglV2ProductArt> = HashMap::new();
        let art_path = v2_dir
            .join("cache")
            .join("prod")
            .join("product-art-cache.json");
        if let Ok(raw) = std::fs::read_to_string(&art_path)
            && let Ok(parsed) = serde_json::from_str::<EglV2ProductArtCache>(&raw)
        {
            for (key, entry) in parsed.entries {
                let Some(art) = entry.art else {
                    continue;
                };
                if let Some((_, ns)) = key.split_once(":ns:") {
                    let is_ptbr = key.starts_with("pt-BR:");
                    let ns_key = ns.trim().to_string();
                    if is_ptbr || !art_by_ns.contains_key(&ns_key) {
                        art_by_ns.insert(ns_key, art);
                    }
                }
            }
        }

        // Load per-account playtime, library items, hidden items, and cloud-save app names
        let mut playtime_by_app: HashMap<String, i64> = HashMap::new();
        let mut library_items: Vec<EglV2LibraryItem> = Vec::new();
        let mut hidden_ids: HashSet<String> = HashSet::new();
        let mut cloud_save_apps: HashSet<String> = HashSet::new();

        let acct_cache_root = v2_dir.join("cache").join("prod").join("account");
        if let Ok(accts) = std::fs::read_dir(&acct_cache_root) {
            for entry in accts.flatten() {
                let acct_dir = entry.path();
                if !acct_dir.is_dir() {
                    continue;
                }
                if let Ok(pt_raw) = std::fs::read_to_string(acct_dir.join("playtime-cache.json"))
                    && let Ok(pt) = serde_json::from_str::<EglV2PlaytimeCache>(&pt_raw)
                {
                    for item in pt.items {
                        if let (Some(app), Some(secs)) = (
                            item.artifact_id
                                .as_deref()
                                .map(str::trim)
                                .filter(|s| !s.is_empty()),
                            item.total_time.filter(|&t| t > 0),
                        ) {
                            let k = app.to_ascii_lowercase();
                            playtime_by_app
                                .entry(k)
                                .and_modify(|prev| *prev = (*prev).max(secs))
                                .or_insert(secs);
                        }
                    }
                }
                if let Some(lib) = Self::read_v2_cache::<EglV2LibraryCache>(
                    &acct_dir.join("library-cache.json"),
                    "library-cache.json",
                )? {
                    library_items.extend(lib.items);
                }
            }
        }

        // Hidden items from settings/account/<accountId>/library-settings.json
        let acct_settings_root = v2_dir.join("settings").join("account");
        if let Ok(accts) = std::fs::read_dir(&acct_settings_root) {
            for entry in accts.flatten() {
                let path = entry.path().join("library-settings.json");
                if let Ok(raw) = std::fs::read_to_string(&path)
                    && let Ok(cfg) = serde_json::from_str::<EglV2LibrarySettings>(&raw)
                {
                    for h in cfg.hidden_items {
                        let trimmed = h.trim();
                        if !trimmed.is_empty() {
                            hidden_ids.insert(trimmed.to_ascii_lowercase());
                        }
                    }
                }
            }
        }

        // Cloud saves presence from cloud-saves/state/<accountId>/<appName>/sync.json
        let cloud_root = v2_dir.join("cloud-saves").join("state");
        if let Ok(accts) = std::fs::read_dir(&cloud_root) {
            for acct_entry in accts.flatten() {
                let acct_dir = acct_entry.path();
                if !acct_dir.is_dir() {
                    continue;
                }
                if let Ok(apps) = std::fs::read_dir(&acct_dir) {
                    for app_entry in apps.flatten() {
                        let app_dir = app_entry.path();
                        if app_dir.is_dir()
                            && app_dir.join("sync.json").is_file()
                            && let Some(name) = app_dir.file_name().and_then(|n| n.to_str())
                        {
                            cloud_save_apps.insert(name.to_ascii_lowercase());
                        }
                    }
                }
            }
        }

        // Scan defaultInstallDir for `.egstore` installed game folders (v2 install detection)
        let mut installed_by_folder_lower: HashMap<String, PathBuf> = HashMap::new();
        if let Ok(raw) = std::fs::read_to_string(v2_dir.join("settings").join("app-settings.json"))
            && let Ok(cfg) = serde_json::from_str::<EglV2AppSettings>(&raw)
            && let Some(dir_str) = cfg
                .default_install_dir
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
        {
            let install_root = PathBuf::from(dir_str);
            if let Ok(entries) = std::fs::read_dir(&install_root) {
                for entry in entries.flatten() {
                    let sub = entry.path();
                    if sub.is_dir()
                        && sub.join(".egstore").is_dir()
                        && let Some(name) = sub.file_name().and_then(|n| n.to_str())
                    {
                        installed_by_folder_lower.insert(
                            name.chars()
                                .filter(|c| c.is_ascii_alphanumeric())
                                .collect::<String>()
                                .to_ascii_lowercase(),
                            sub,
                        );
                    }
                }
            }
        }

        let mut discovered = Vec::new();

        for lib_item in library_items {
            if lib_item.owned == Some(false) {
                continue;
            }
            if let Some(rt) = lib_item.record_type.as_deref()
                && !rt.eq_ignore_ascii_case("APPLICATION")
            {
                continue;
            }
            let Some(app_id) = lib_item.app_id else {
                continue;
            };
            let Some(app_name) = app_id
                .app_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let ns = app_id
                .namespace_id
                .as_deref()
                .map(str::trim)
                .unwrap_or_default();
            let item_id = app_id.item_id.as_deref().map(str::trim).unwrap_or_default();

            let cat = (!item_id.is_empty())
                .then(|| cat_by_item_id.get(item_id).copied())
                .flatten()
                .or_else(|| cat_by_app.get(&app_name.to_ascii_lowercase()).copied());

            if let Some(ci) = cat {
                let ci_id = ci.id.as_deref().map(str::trim).unwrap_or_default();
                if is_epic_catcache_dlc_or_extra(ci) || referenced_dlc_ids.contains(ci_id) {
                    continue;
                }
            } else if !item_id.is_empty() && referenced_dlc_ids.contains(item_id) {
                continue;
            }

            if !already_seen.insert(app_name.to_string()) {
                continue;
            }

            let title = lib_item
                .title
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    cat.and_then(|c| c.title.as_deref())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                })
                .unwrap_or(app_name)
                .to_string();

            let mut genres: Vec<String> = Vec::new();
            let mut features: Vec<String> = Vec::new();
            let mut seen_genre = HashSet::new();
            let mut seen_feat = HashSet::new();
            for tag in &lib_item.tags {
                let Some(tname) = tag.name.as_deref().map(str::trim).filter(|s| !s.is_empty())
                else {
                    continue;
                };
                match tag.group_name.as_deref().unwrap_or_default() {
                    "genre" if seen_genre.insert(tname.to_ascii_lowercase()) => {
                        genres.push(tname.to_string());
                    }
                    "feature" if seen_feat.insert(tname.to_ascii_lowercase()) => {
                        features.push(tname.to_string());
                    }
                    _ => {}
                }
            }
            let controller_support = features
                .iter()
                .any(|f| f.to_ascii_lowercase().contains("controller"));

            let art = (!ns.is_empty()).then(|| art_by_ns.get(ns)).flatten();

            let cover_url = art
                .and_then(|a| a.portrait_url.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .or_else(|| {
                    cat.and_then(|c| {
                        ["DieselGameBoxTall", "DieselStoreFrontTall", "Thumbnail"]
                            .iter()
                            .find_map(|preferred| {
                                c.key_images
                                    .iter()
                                    .find(|img| {
                                        img.kind
                                            .as_deref()
                                            .is_some_and(|k| k.eq_ignore_ascii_case(preferred))
                                    })
                                    .and_then(|img| img.url.clone())
                            })
                    })
                });
            let banner_url = art
                .and_then(|a| a.landscape_url.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .or_else(|| {
                    cat.and_then(|c| {
                        [
                            "DieselGameBox",
                            "DieselGameBoxWide",
                            "DieselStoreFrontWide",
                            "Featured",
                        ]
                        .iter()
                        .find_map(|preferred| {
                            c.key_images
                                .iter()
                                .find(|img| {
                                    img.kind
                                        .as_deref()
                                        .is_some_and(|k| k.eq_ignore_ascii_case(preferred))
                                })
                                .and_then(|img| img.url.clone())
                        })
                    })
                });
            let logo_url = art
                .and_then(|a| a.logo_url.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .or_else(|| {
                    cat.and_then(|c| {
                        c.key_images
                            .iter()
                            .find(|img| {
                                img.kind
                                    .as_deref()
                                    .is_some_and(|k| k.eq_ignore_ascii_case("DieselGameBoxLogo"))
                            })
                            .and_then(|img| img.url.clone())
                    })
                });

            let description = cat
                .and_then(|c| c.description.as_deref().or(c.long_description.as_deref()))
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let developer = cat
                .and_then(|c| c.developer.as_deref())
                .or_else(|| art.and_then(|a| a.developer.as_deref()))
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let release_date = art
                .and_then(|a| a.release_date.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.get(..10).unwrap_or(s).to_string());

            let playtime_seconds = playtime_by_app.get(&app_name.to_ascii_lowercase()).copied();
            let has_cloud_saves = cloud_save_apps.contains(&app_name.to_ascii_lowercase());
            let is_hidden = hidden_ids.contains(&app_name.to_ascii_lowercase())
                || (!item_id.is_empty() && hidden_ids.contains(&item_id.to_ascii_lowercase()));

            let title_alnum: String = title
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .collect::<String>()
                .to_ascii_lowercase();
            let matched_install_dir = installed_by_folder_lower
                .get(&title_alnum)
                .or_else(|| installed_by_folder_lower.get(&app_name.to_ascii_lowercase()));

            let (install_path, volume_root, install_state, action) =
                if let Some(dir) = matched_install_dir {
                    let dir_str = dir.to_string_lossy().to_string();
                    let vol = extract_volume_root(&dir_str);
                    (dir_str, vol, InstallState::Installed, "launch&silent=true")
                } else {
                    (String::new(), None, InstallState::Uninstalled, "install")
                };

            let raw_uri = if !ns.is_empty() && !item_id.is_empty() {
                format!(
                    "com.epicgames.launcher://apps/{ns}%3A{item_id}%3A{app_name}?action={action}"
                )
            } else {
                format!("com.epicgames.launcher://apps/{app_name}?action={action}")
            };
            let Ok(uri) = validate_launcher_uri(&raw_uri) else {
                continue;
            };

            discovered.push(DiscoveredInstallation {
                provider_id: "epic".into(),
                external_id: app_name.to_string(),
                title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("epic".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                install_path,
                volume_root,
                size_bytes: None,
                install_state,
                discovery_source: "epic_v2:library-cache.json".into(),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description,
                developer,
                publisher: None,
                release_date,
                genres,
                playtime_seconds,
                cross_platform_aliases: vec![],
                last_played_at: None,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value: uri,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: serde_json::json!({
                    "epic_app_name": app_name,
                    "catalog_namespace": ns,
                    "catalog_item_id": item_id,
                    "epic_cover_url": cover_url,
                    "epic_banner_url": banner_url,
                    "epic_logo_url": logo_url,
                    "acquisition_date": lib_item.acquisition_date,
                    "features": features,
                    "controller_support": controller_support,
                    "epic_cloud_saves": has_cloud_saves,
                    "epic_hidden": is_hidden,
                })
                .to_string(),
            });
        }

        Ok(discovered)
    }

    fn parse_launcher_installed_dat(
        dat_path: &Path,
        already_seen: &mut HashSet<String>,
    ) -> Vec<DiscoveredInstallation> {
        let Ok(content) = std::fs::read_to_string(dat_path) else {
            return Vec::new();
        };
        let Ok(parsed) = serde_json::from_str::<LauncherInstalledFile>(&content) else {
            warn!(path = %dat_path.display(), "Falha ao analisar LauncherInstalled.dat");
            return Vec::new();
        };

        let mut extras = Vec::new();
        for entry in parsed.installation_list {
            let Some(app_name) = entry
                .app_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            if !already_seen.insert(app_name.to_string()) {
                continue;
            }
            let Some(location) = entry
                .install_location
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let title = Path::new(location)
                .file_name()
                .and_then(|n| n.to_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(app_name)
                .to_string();

            let ns = entry.namespace_id.as_deref().unwrap_or_default().trim();
            let item = entry.item_id.as_deref().unwrap_or_default().trim();
            let raw_uri = if !ns.is_empty() && !item.is_empty() {
                format!(
                    "com.epicgames.launcher://apps/{ns}%3A{item}%3A{app_name}?action=launch&silent=true"
                )
            } else {
                format!("com.epicgames.launcher://apps/{app_name}?action=launch&silent=true")
            };
            let Ok(uri) = validate_launcher_uri(&raw_uri) else {
                continue;
            };

            let install_state = if Path::new(location).exists() {
                InstallState::Installed
            } else {
                InstallState::MissingVolume
            };

            extras.push(DiscoveredInstallation {
                provider_id: "epic".into(),
                external_id: app_name.to_string(),
                title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("epic".into()),
                entitlement_type: EntitlementType::Unknown,
                install_path: location.to_string(),
                volume_root: extract_volume_root(location),
                size_bytes: None,
                install_state,
                discovery_source: format!("epic_installed_dat:{}", dat_path.display()),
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
                    target_value: uri,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: serde_json::json!({
                    "epic_app_name": app_name,
                    "app_version": entry.app_version,
                })
                .to_string(),
            });
        }
        extras
    }
}

#[async_trait]
impl GameProvider for EpicProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "epic".into(),
            display_name: "Epic Games Launcher".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.3.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some(
                        "Suporte nativo ao Epic Games Launcher v2 (HKCU/com.epicgames.eglv2) e v1 legado (HKLM 64/32-bit; EOS ignorado)".into(),
                    ),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some(
                        "Detecção de jogos instalados via EGL v2 (.egstore) e fallback v1 (manifestos .item e LauncherInstalled.dat)".into(),
                    ),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some(
                        "Inicialização autorizada via com.epicgames.launcher://apps/...?action=launch".into(),
                    ),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::Supported,
                    notes: Some(
                        "Leitura offline do catálogo EGL v2 (library-cache.json + catalog-cache.json + product-art-cache.json) com fallback catcache.bin".into(),
                    ),
                },
                ProviderCapability {
                    key: CapabilityKey::Playtime,
                    status: CapabilityStatus::Supported,
                    notes: Some(
                        "Leitura offline de playtime-cache.json do Epic Games Launcher v2 (sem captura de tokens)".into(),
                    ),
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
                provider: "epic".into(),
            });
        }
        let snap = self.probe_environment();
        Ok(Self::evaluate_detection(&snap))
    }

    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "epic".into(),
            });
        }

        let snap = self.probe_environment();
        let mut discovered = Vec::new();
        let mut seen_apps = HashSet::new();

        if let Some(manifests_dir) = Self::resolve_manifests_dir(&snap)
            && let Ok(entries) = std::fs::read_dir(&manifests_dir)
        {
            for entry in entries.flatten() {
                if ctx.cancel.is_cancelled() {
                    return Err(ProviderError::Cancelled {
                        provider: "epic".into(),
                    });
                }
                let path = entry.path();
                if path
                    .extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("item"))
                {
                    match std::fs::read_to_string(&path) {
                        Ok(content) => match Self::parse_item_manifest(&content, &path) {
                            Ok(Some(item)) => {
                                if seen_apps.insert(item.external_id.clone()) {
                                    discovered.push(item);
                                }
                            }
                            Ok(None) => {}
                            Err(err) => {
                                warn!(error = %err, file = %path.display(), "Falha ao processar manifesto .item da Epic");
                            }
                        },
                        Err(err) => {
                            warn!(error = %err, file = %path.display(), "Não foi possível ler manifesto .item da Epic");
                        }
                    }
                }
            }
        }

        if let Some(ref dat_path) = snap.launcher_installed_dat_path {
            discovered.extend(Self::parse_launcher_installed_dat(dat_path, &mut seen_apps));
        }

        // Epic Games Launcher v2 (`com.epicgames.eglv2`) — authoritative when present
        if let Some(ref v2_dir) = snap.hkcu_v2_app_data_path
            && v2_dir.is_dir()
        {
            // The launcher can replace a cache during the scan. Never reconcile
            // a partial result if the second read also fails.
            let mut candidate = seen_apps.clone();
            let items = match Self::discover_v2_library(v2_dir, &mut candidate) {
                Ok(items) => items,
                Err(_) => {
                    tokio::select! {
                        _ = ctx.cancel.cancelled() => return Err(ProviderError::Cancelled { provider: "epic".into() }),
                        _ = tokio::time::sleep(std::time::Duration::from_millis(120)) => {}
                    }
                    candidate.clone_from(&seen_apps);
                    Self::discover_v2_library(v2_dir, &mut candidate)?
                }
            };
            seen_apps = candidate;
            discovered.extend(items);
        }

        if let Some(catcache_path) =
            Self::resolve_catcache_path(&snap, self.override_snapshot.is_none())
        {
            discovered.extend(Self::parse_catcache_bin(&catcache_path, &mut seen_apps));
        }

        Ok(OperationOutcome::Supported(discovered))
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

    #[test]
    fn truncated_v2_cache_cannot_replace_a_library() -> Result<(), Box<dyn std::error::Error>> {
        let temp = TempDir::new()?;
        let prod = temp.path().join("cache/prod");
        std::fs::create_dir_all(prod.join("account/test"))?;
        let path = prod.join("catalog-cache.json");
        std::fs::write(&path, br#"{"items":{"id":"#)?;
        assert!(EpicProvider::discover_v2_library(temp.path(), &mut HashSet::new()).is_err());
        let json = br#"{"items":{"id":{"item":{"id":"42"}}}}"#;
        std::fs::write(&path, [&[0xef, 0xbb, 0xbf][..], json].concat())?;
        assert_eq!(EpicProvider::try_v2_catalog(temp.path())?.len(), 1);
        std::fs::write(prod.join("account/test/library-cache.json"), b"{")?;
        assert!(EpicProvider::discover_v2_library(temp.path(), &mut HashSet::new()).is_err());
        Ok(())
    }

    #[test]
    #[ignore = "real_machine_validation"]
    fn validates_local_v2_catalog() -> Result<(), Box<dyn std::error::Error>> {
        let dir = PathBuf::from(std::env::var_os("USERPROFILE").ok_or("no profile")?)
            .join("AppData/Local/com.epicgames.eglv2");
        let raw = std::fs::read(dir.join("cache/prod/catalog-cache.json"))?;
        let parsed = serde_json::from_slice::<EglV2CatalogCache>(&raw)?;
        let loaded = EpicProvider::load_v2_catalog_items(&dir);
        println!(
            "Epic v2 entries={} loaded={}",
            parsed.items.len(),
            loaded.len()
        );
        assert!(!loaded.is_empty());
        assert_eq!(loaded.len(), parsed.items.len());
        let library = EpicProvider::discover_v2_library(&dir, &mut HashSet::new())?;
        println!("Epic v2 base games={}", library.len());
        Ok(())
    }

    /// Mandatory Phase 2A regression test:
    /// Epic Games Launcher on Windows x64 writes to 64-bit HKLM (`SOFTWARE\Epic Games\EpicGamesLauncher`),
    /// while WOW6432Node only contains `EOS`. Detection MUST succeed via 64-bit view and NEVER mistake
    /// EOS-only machines for an installed Epic Games Launcher.
    #[tokio::test]
    async fn regression_64bit_epic_detection_and_eos_exclusion()
    -> Result<(), Box<dyn std::error::Error>> {
        let ctx = DiscoveryContext::new(CancellationToken::new());

        // Case 1: Only 64-bit HKLM key exists + WOW6432Node only has EOS (exact real machine scenario!)
        let x64_only = EpicProvider::with_snapshot_for_tests(EpicEnvironmentSnapshot {
            hklm_64_app_data_path: Some(PathBuf::from(
                "C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data",
            )),
            hklm_32_app_data_path: None,
            hklm_32_eos_present: true,
            protocol_registered: true,
            launcher_exe_path: Some(PathBuf::from(
                "C:\\Program Files\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe",
            )),
            launcher_installed_dat_path: None,
            ..Default::default()
        });
        let det = x64_only.detect_client(&ctx).await?;
        assert!(
            det.detected,
            "Epic x64 must be detected via 64-bit registry view"
        );
        assert!(
            det.detection_source
                .as_deref()
                .is_some_and(|s| s.contains("registry64"))
        );

        // Case 2: Only Epic Online Services (EOS) present — MUST NOT false-positive as Epic Launcher
        let eos_only = EpicProvider::with_snapshot_for_tests(EpicEnvironmentSnapshot {
            hklm_64_app_data_path: None,
            hklm_32_app_data_path: None,
            hklm_32_eos_present: true,
            protocol_registered: false,
            launcher_exe_path: None,
            launcher_installed_dat_path: None,
            ..Default::default()
        });
        let eos_det = eos_only.detect_client(&ctx).await?;
        assert!(
            !eos_det.detected,
            "Epic Online Services (EOS) alone must NOT be reported as Epic Games Launcher"
        );
        Ok(())
    }

    #[tokio::test]
    async fn parses_anonymized_bloons_td_6_item_manifest_fixture()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let data_dir = dir.path().join("EpicData");
        let manifests_dir = data_dir.join("Manifests");
        let fake_game_dir = dir.path().join("BloonsTD6");
        std::fs::create_dir_all(&manifests_dir)?;
        std::fs::create_dir_all(&fake_game_dir)?;

        let raw_fixture = include_str!("../../tests/fixtures/epic/bloons_td_6.item");
        let patched = raw_fixture.replace(
            "H:\\\\Games\\\\BloonsTD6",
            &fake_game_dir.to_string_lossy().replace('\\', "\\\\"),
        );
        std::fs::write(
            manifests_dir.join("076207fa2b5c4803a636af606c3c28b7.item"),
            patched,
        )?;

        // Also write a DLC item that must be filtered out
        std::fs::write(
            manifests_dir.join("dlc_pack.item"),
            r#"{
                "DisplayName": "Bloons TD 6 DLC Pack",
                "AppName": "dlc123",
                "MainGameAppName": "076207fa2b5c4803a636af606c3c28b7",
                "InstallLocation": "H:\\Games\\BloonsTD6",
                "AppCategories": ["games"]
            }"#,
        )?;

        let provider = EpicProvider::with_snapshot_for_tests(EpicEnvironmentSnapshot {
            hklm_64_app_data_path: Some(data_dir),
            ..Default::default()
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("Epic discovery returned Unsupported".into());
        };

        assert_eq!(items.len(), 1);
        let btd6 = &items[0];
        assert_eq!(btd6.title, "Bloons TD 6");
        assert_eq!(btd6.provider_id, "epic");
        assert_eq!(btd6.install_state, InstallState::Installed);
        assert_eq!(btd6.size_bytes, Some(4_912_345_678));
        assert!(
            btd6.launch_target
                .target_value
                .starts_with("com.epicgames.launcher://apps/6a8dfa6e441e4f2f9048a98776c6077d%3A2385966a381140848a0d55e185b35761%3A076207fa2b5c4803a636af606c3c28b7?action=launch")
        );
        Ok(())
    }

    #[tokio::test]
    async fn parses_epic_catcache_owned_games_and_filters_addons_and_engines()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let data_dir = dir.path().join("EpicData");
        let catalog_dir = data_dir.join("Catalog");
        std::fs::create_dir_all(&catalog_dir)?;

        let json = r#"[
            {
                "id": "26f79209063d435d8988647a5e2e14c2",
                "namespace": "5c0d568c71174cff8026db2606771d96",
                "title": "Into The Breach",
                "developer": "Subset Games",
                "categories": [{"path": "games"}, {"path": "applications"}],
                "releaseInfo": [{"appId": "Blobfish", "platform": ["Windows"]}],
                "keyImages": [
                    {"type": "DieselGameBoxTall", "url": "https://cdn1.epicgames.com/item/tall.jpg"},
                    {"type": "DieselGameBox", "url": "https://cdn1.epicgames.com/item/wide.jpg"}
                ]
            },
            {
                "id": "dlc-1",
                "namespace": "ns-dlc",
                "title": "Some DLC",
                "categories": [{"path": "games"}, {"path": "addons"}],
                "releaseInfo": [{"appId": "DlcApp", "platform": ["Windows"]}]
            },
            {
                "id": "dlc-main-item",
                "namespace": "ns-base",
                "title": "Borderlands 3 Bounty of Blood",
                "mainGameItem": {"id": "base-game-id"},
                "categories": [{"path": "public"}, {"path": "games"}, {"path": "applications"}],
                "releaseInfo": [{"appId": "BountyDlcApp", "platform": ["Windows"]}]
            },
            {
                "id": "extra-1",
                "namespace": "ns-extra",
                "title": "Death Stranding Content",
                "mainGameItem": {"id": ""},
                "categories": [{"path": "public"}, {"path": "digitalextras"}, {"path": "games"}],
                "releaseInfo": [{"appId": "DsExtraApp", "platform": ["Windows"]}]
            },
            {
                "id": "ue5",
                "namespace": "ue",
                "title": "Unreal Engine 5",
                "categories": [{"path": "engines"}],
                "releaseInfo": [{"appId": "UE_5.4", "platform": ["Windows"]}]
            }
        ]"#;
        std::fs::write(catalog_dir.join("catcache.bin"), json)?;

        let provider = EpicProvider::with_snapshot_for_tests(EpicEnvironmentSnapshot {
            hklm_64_app_data_path: Some(data_dir),
            ..Default::default()
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("Epic discovery returned Unsupported".into());
        };

        assert_eq!(items.len(), 1);
        assert_eq!(items[0].external_id, "Blobfish");
        assert_eq!(items[0].title, "Into The Breach");
        assert_eq!(items[0].install_state, InstallState::Uninstalled);
        assert_eq!(items[0].developer.as_deref(), Some("Subset Games"));
        assert!(items[0].source_metadata_json.contains("tall.jpg"));
        assert!(items[0].source_metadata_json.contains("wide.jpg"));
        Ok(())
    }

    #[tokio::test]
    async fn parses_epic_v2_eglv2_library_playtime_art_dlcs_and_collections()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let v2_dir = dir.path().join("com.epicgames.eglv2");
        let prod_dir = v2_dir.join("cache").join("prod");
        let acct_dir = prod_dir.join("account").join("acct123");
        let cloud_dir = v2_dir
            .join("cloud-saves")
            .join("state")
            .join("acct123")
            .join("CryingSunsApp");
        let games_dir = dir.path().join("EpicGames");
        let installed_game_dir = games_dir.join("Crying Suns");
        std::fs::create_dir_all(&acct_dir)?;
        std::fs::create_dir_all(&cloud_dir)?;
        std::fs::create_dir_all(v2_dir.join("settings"))?;
        std::fs::create_dir_all(installed_game_dir.join(".egstore"))?;
        std::fs::write(cloud_dir.join("sync.json"), "{}")?;
        std::fs::write(v2_dir.join("last-version.txt"), "0.134.0")?;
        std::fs::write(
            v2_dir.join("settings").join("app-settings.json"),
            serde_json::json!({
                "defaultInstallDir": games_dir.to_string_lossy()
            })
            .to_string(),
        )?;

        std::fs::write(
            acct_dir.join("library-cache.json"),
            r#"{
                "items": [
                    {
                        "relationshipId": "ns1:item1:CryingSunsApp",
                        "appId": {"namespaceId": "ns1", "itemId": "item1", "appName": "CryingSunsApp"},
                        "recordType": "APPLICATION",
                        "acquisitionDate": "2024-01-15T10:00:00.000Z",
                        "tags": [
                            {"id": "1", "name": "Strategy", "groupName": "genre"},
                            {"id": "2", "name": "Controller Support", "groupName": "feature"},
                            {"id": "3", "name": "Single Player", "groupName": "feature"}
                        ],
                        "title": "Crying Suns",
                        "owned": true
                    },
                    {
                        "relationshipId": "ns1:dlc1:CryingSunsDlc",
                        "appId": {"namespaceId": "ns1", "itemId": "dlc1", "appName": "CryingSunsDlc"},
                        "recordType": "APPLICATION",
                        "tags": [],
                        "title": "Crying Suns Soundtrack",
                        "owned": true
                    }
                ]
            }"#,
        )?;

        std::fs::write(
            acct_dir.join("playtime-cache.json"),
            r#"{
                "items": [
                    {"accountId": "acct123", "artifactId": "CryingSunsApp", "totalTime": 7200}
                ]
            }"#,
        )?;

        std::fs::write(
            prod_dir.join("catalog-cache.json"),
            r#"{
                "items": {
                    "item1": {
                        "item": {
                            "id": "item1",
                            "namespace": "ns1",
                            "title": "Crying Suns",
                            "description": "Tactical rogue-lite.",
                            "developer": "Alt Shift",
                            "categories": [{"path": "games"}],
                            "releaseInfo": [{"appId": "CryingSunsApp", "platform": ["Windows"]}],
                            "dlcItemList": [{"id": "dlc1"}],
                            "keyImages": [
                                {"type": "DieselGameBoxTall", "url": "https://cdn.example/tall.jpg"},
                                {"type": "DieselGameBox", "url": "https://cdn.example/wide.jpg"}
                            ]
                        }
                    },
                    "dlc1": {
                        "item": {
                            "id": "dlc1",
                            "namespace": "ns1",
                            "title": "Crying Suns Soundtrack",
                            "mainGameItem": {"id": "item1"},
                            "dlcItemList": null,
                            "categories": [{"path": "addons"}],
                            "releaseInfo": [{"appId": "CryingSunsDlc", "platform": ["Windows"]}],
                            "keyImages": []
                        }
                    }
                }
            }"#,
        )?;

        std::fs::write(
            prod_dir.join("product-art-cache.json"),
            r#"{
                "entries": {
                    "pt-BR:ns:ns1": {
                        "art": {
                            "logoUrl": "https://cdn.example/logo.png",
                            "landscapeUrl": null,
                            "portraitUrl": null,
                            "releaseDate": "2019-09-19T00:00:00.000Z",
                            "developer": "Alt Shift"
                        }
                    }
                }
            }"#,
        )?;

        std::fs::write(
            acct_dir.join("collections-cache.json"),
            r#"{
                "items": [
                    {"collectionId": "EGS_STATIC_FAV_COLLECTION", "name": "Favorites"}
                ]
            }"#,
        )?;
        std::fs::write(
            acct_dir.join("collection-items-EGS_STATIC_FAV_COLLECTION.json"),
            r#"{
                "items": [{"sandbox": "ns1", "catalogId": "item1"}]
            }"#,
        )?;

        let provider = EpicProvider::with_snapshot_for_tests(EpicEnvironmentSnapshot {
            hkcu_v2_app_data_path: Some(v2_dir.clone()),
            v2_launcher_version: Some("0.134.0".into()),
            protocol_registered: true,
            ..Default::default()
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let det = provider.detect_client(&ctx).await?;
        assert!(det.detected);
        assert_eq!(det.version.as_deref(), Some("0.134.0"));

        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("Epic v2 discovery returned Unsupported".into());
        };
        assert_eq!(items.len(), 1, "DLC must be excluded from base games");
        let game = &items[0];
        assert_eq!(game.external_id, "CryingSunsApp");
        assert_eq!(game.install_state, InstallState::Installed);
        assert_eq!(game.playtime_seconds, Some(7200));
        assert_eq!(game.genres, vec!["Strategy"]);
        assert_eq!(game.release_date.as_deref(), Some("2019-09-19"));
        assert!(
            game.source_metadata_json
                .contains("\"controller_support\":true")
        );
        assert!(
            game.source_metadata_json
                .contains("\"epic_cloud_saves\":true")
        );
        assert!(game.source_metadata_json.contains("logo.png"));

        // Verify DLC list & collections from v2 dir
        let cat_items = EpicProvider::load_v2_catalog_items(&v2_dir);
        let dlcs =
            EpicProvider::list_owned_dlcs_from_items("CryingSunsApp", &cat_items, &HashSet::new());
        assert_eq!(dlcs.len(), 1);
        assert_eq!(dlcs[0].title, "Crying Suns Soundtrack");

        let cols = EpicProvider::read_v2_collections_from_dir(&v2_dir);
        assert_eq!(cols.len(), 1);
        assert!(cols[0].is_favorites);
        assert_eq!(cols[0].app_names, vec!["CryingSunsApp"]);
        Ok(())
    }
}
