use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use nexus_domain::{
    CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, normalize_dedup_title, validate_winrt_aumid, validate_xbox_artwork_url,
};
use sqlx::Row;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use tempfile::TempDir;
use tokio_util::sync::CancellationToken;

use crate::galaxy_cache::{default_galaxy_db_paths, read_galaxy_platform_entries};
use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Synthetic test environment override for Xbox / Microsoft Store adapter.
#[derive(Debug, Clone, Default)]
pub struct XboxEnvironmentOverride {
    pub detected: bool,
    pub version: Option<String>,
    pub xbox_games_dirs: Vec<PathBuf>,
    pub package_family_by_identity: HashMap<String, String>,
    pub async_cache_db_path: Option<PathBuf>,
    pub galaxy_db_path: Option<PathBuf>,
    pub galaxy_webcache_root: Option<PathBuf>,
}

#[derive(Debug, Clone)]
struct XboxAsyncCacheProduct {
    store_id: String,
    title: String,
    entitlement_type: EntitlementType,
    title_id_dec: Option<String>,
    package_family_name: Option<String>,
    child_title_ids: Vec<String>,
    description: Option<String>,
    developer: Option<String>,
    publisher: Option<String>,
    release_date: Option<String>,
    genres: Vec<String>,
    cover_url: Option<String>,
    banner_url: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct MicrosoftGameConfig {
    pub identity_name: Option<String>,
    pub version: Option<String>,
    pub display_name: Option<String>,
    pub publisher_display_name: Option<String>,
    pub description: Option<String>,
    pub executable_name: Option<String>,
    pub executable_id: Option<String>,
    pub title_id_hex: Option<String>,
    pub store_id: Option<String>,
    pub splash_image: Option<String>,
    pub square_logo: Option<String>,
    pub store_logo: Option<String>,
}

#[derive(Debug, Clone)]
struct RegisteredGamingPackage {
    package_full_name: String,
    package_family_name: String,
    identity_name: String,
    display_name: Option<String>,
    version: Option<String>,
    store_id: Option<String>,
    title_id_dec: Option<String>,
}

/// Read-only adapter for Xbox / Microsoft Store (PC).
/// Strictly respects Windows security boundaries: NEVER modifies `WindowsApps` ACLs or ownership,
/// NEVER modifies `GamingServices`, and uses read-only registry + readable `XboxGames` manifests +
/// `shell:AppsFolder\<AUMID>` launch + local `galaxy-2.0.db` (`xboxone_*`) library cache when present.
#[derive(Debug, Default)]
pub struct XboxProvider {
    override_env: Option<XboxEnvironmentOverride>,
}

impl XboxProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    pub fn with_override_for_tests(env: XboxEnvironmentOverride) -> Self {
        Self {
            override_env: Some(env),
        }
    }

    fn resolve_client(&self) -> ClientDetection {
        if let Some(ref ov) = self.override_env {
            return ClientDetection {
                detected: ov.detected,
                exe_path: None,
                version: ov.version.clone(),
                detection_source: ov.detected.then(|| "test_override".into()),
                notes: Some(if ov.detected {
                    "Xbox / Microsoft Store detectado (fixture de teste)".into()
                } else {
                    "Xbox / GamingServices não encontrado".into()
                }),
            };
        }

        let mut sources: Vec<String> = Vec::new();
        let mut version: Option<String> = None;

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};

            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            if let Ok(pkgs) = hkcu.open_subkey_with_flags(
                "Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages",
                KEY_READ,
            ) {
                let mut has_gaming_app = false;
                let mut has_gaming_services = false;

                for pkg_name in pkgs.enum_keys().flatten() {
                    if let Some(rest) = pkg_name.strip_prefix("Microsoft.GamingApp_") {
                        if let Ok(sk) = pkgs.open_subkey_with_flags(&pkg_name, KEY_READ)
                            && sk.get_value::<String, _>("PackageRootFolder").is_ok()
                        {
                            has_gaming_app = true;
                            if let Some(ver) = rest.split('_').next()
                                && !ver.is_empty()
                            {
                                version = Some(ver.to_string());
                            }
                        }
                    } else if pkg_name.starts_with("Microsoft.GamingServices_")
                        && let Ok(sk) = pkgs.open_subkey_with_flags(&pkg_name, KEY_READ)
                        && sk.get_value::<String, _>("PackageRootFolder").is_ok()
                    {
                        has_gaming_services = true;
                    }
                }

                if has_gaming_app {
                    sources.push("appx:Microsoft.GamingApp".into());
                }
                if has_gaming_services {
                    sources.push("appx:Microsoft.GamingServices".into());
                }
            }

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            if hklm
                .open_subkey_with_flags(
                    "SOFTWARE\\Microsoft\\GamingServices\\PackageRepository\\Root",
                    KEY_READ | KEY_WOW64_64KEY,
                )
                .is_ok()
            {
                sources.push("registry:HKLM\\GamingServices\\PackageRepository".into());
            }
        }

        let detected = !sources.is_empty();
        ClientDetection {
            detected,
            exe_path: detected.then(|| {
                "shell:AppsFolder\\Microsoft.GamingApp_8wekyb3d8bbwe!Microsoft.Xbox.App".into()
            }),
            version,
            detection_source: detected.then(|| sources.join(" + ")),
            notes: Some(if detected {
                "Xbox / GamingServices detectado (leitura segura sem alterar ACLs de WindowsApps)"
                    .into()
            } else {
                "Xbox App / GamingServices não detectado".into()
            }),
        }
    }

    fn collect_registered_packages(&self) -> Vec<RegisteredGamingPackage> {
        if let Some(ref ov) = self.override_env {
            return ov
                .package_family_by_identity
                .iter()
                .map(|(ident, pfn)| RegisteredGamingPackage {
                    package_full_name: pfn.clone(),
                    package_family_name: pfn.clone(),
                    identity_name: ident.clone(),
                    display_name: None,
                    version: None,
                    store_id: None,
                    title_id_dec: None,
                })
                .collect();
        }

        let mut list = Vec::new();
        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            let hkcu = RegKey::predef(HKEY_CURRENT_USER);

            // 1. Collect active package full names from GamingServices\PackageRepository\Root
            let mut active_full_names: HashSet<String> = HashSet::new();
            if let Ok(root_key) = hklm.open_subkey_with_flags(
                "SOFTWARE\\Microsoft\\GamingServices\\PackageRepository\\Root",
                KEY_READ | KEY_WOW64_64KEY,
            ) {
                for group_name in root_key.enum_keys().flatten() {
                    if let Ok(group_key) =
                        root_key.open_subkey_with_flags(&group_name, KEY_READ | KEY_WOW64_64KEY)
                    {
                        for leaf_name in group_key.enum_keys().flatten() {
                            if let Ok(leaf_key) = group_key
                                .open_subkey_with_flags(&leaf_name, KEY_READ | KEY_WOW64_64KEY)
                                && let Ok(pkg) = leaf_key.get_value::<String, _>("Package")
                                && !pkg.trim().is_empty()
                            {
                                active_full_names.insert(pkg.trim().to_string());
                            }
                        }
                    }
                }
            }

            // 2. Enrich with GamingServices\GameConfig and AppModel\Repository\Packages
            let game_config_root = hklm.open_subkey_with_flags(
                "SOFTWARE\\Microsoft\\GamingServices\\GameConfig",
                KEY_READ | KEY_WOW64_64KEY,
            );
            let appmodel_root = hkcu.open_subkey_with_flags(
                "Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages",
                KEY_READ,
            );

            for full_name in active_full_names {
                let Some(pfn) = package_full_name_to_family(&full_name) else {
                    continue;
                };
                let identity_name = full_name
                    .split('_')
                    .next()
                    .unwrap_or(&full_name)
                    .to_string();

                let mut display_name = None;
                let mut version = full_name.split('_').nth(1).map(str::to_string);
                let mut store_id = None;
                let mut title_id_dec = None;

                if let Ok(ref gc_root) = game_config_root
                    && let Ok(gc) =
                        gc_root.open_subkey_with_flags(&full_name, KEY_READ | KEY_WOW64_64KEY)
                {
                    if let Ok(v) = gc.get_value::<String, _>("Version")
                        && !v.trim().is_empty()
                    {
                        version = Some(v.trim().to_string());
                    }
                    if let Ok(s) = gc.get_value::<String, _>("StoreId")
                        && !s.trim().is_empty()
                    {
                        store_id = Some(s.trim().to_string());
                    }
                    if let Ok(tid) = gc.get_value::<u32, _>("TitleId") {
                        title_id_dec = Some(tid.to_string());
                    } else if let Ok(tid) = gc.get_value::<String, _>("TitleId")
                        && !tid.trim().is_empty()
                    {
                        title_id_dec = Some(tid.trim().to_string());
                    }
                }

                if let Ok(ref am_root) = appmodel_root
                    && let Ok(am) = am_root.open_subkey_with_flags(&full_name, KEY_READ)
                    && let Ok(dn) = am.get_value::<String, _>("DisplayName")
                    && !dn.trim().is_empty()
                    && !dn.starts_with("ms-resource:")
                {
                    display_name = Some(dn.trim().to_string());
                }

                list.push(RegisteredGamingPackage {
                    package_full_name: full_name,
                    package_family_name: pfn,
                    identity_name,
                    display_name,
                    version,
                    store_id,
                    title_id_dec,
                });
            }
        }
        list
    }

    fn discover_xbox_games_roots(&self) -> Vec<PathBuf> {
        if let Some(ref ov) = self.override_env {
            return ov.xbox_games_dirs.clone();
        }
        let mut roots = Vec::new();
        for letter in b'C'..=b'Z' {
            let candidate = PathBuf::from(format!("{}:\\XboxGames", letter as char));
            if candidate.is_dir() {
                roots.push(candidate);
            }
        }
        roots
    }
}

#[async_trait]
impl GameProvider for XboxProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "xbox".into(),
            display_name: "Xbox / Microsoft Store".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.1.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("AppModel Repository (Microsoft.GamingApp + GamingServices) e registro GamingServices sem tocar em ACLs de WindowsApps".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some("Descoberta somente leitura via GamingServices\\PackageRepository + XboxGames\\*\\MicrosoftGame.config".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::Partial,
                    notes: Some("Biblioteca adquirida Xbox lida offline via cache local do Xbox App (AsyncCache.db: entitlement_data + product_summary) com capas oficiais da Microsoft Store, separando automaticamente o histórico de jogos jogados no Game Pass (galaxy-2.0.db)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some("Lançamento oficial via WinRT AUMID (shell:AppsFolder\\<PackageFamilyName>!<AppId>)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::InstallRequest,
                    status: CapabilityStatus::Partial,
                    notes: Some("Abre página oficial na Microsoft Store (ms-windows-store://pdp/?ProductId=<StoreId>) quando disponível".into()),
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
                provider: "xbox".into(),
            });
        }
        Ok(self.resolve_client())
    }

    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "xbox".into(),
            });
        }

        let registered_pkgs = self.collect_registered_packages();
        let pkg_by_identity: HashMap<String, &RegisteredGamingPackage> = registered_pkgs
            .iter()
            .map(|p| (p.identity_name.to_ascii_lowercase(), p))
            .collect();

        let mut results = Vec::new();
        let mut seen_ids = HashSet::new();
        let mut seen_norm_titles = HashSet::new();
        let mut handled_identities = HashSet::new();

        // 1. Scan readable `<Drive>:\XboxGames\*` directories for `MicrosoftGame.config`
        for xbox_root in self.discover_xbox_games_roots() {
            let Ok(entries) = std::fs::read_dir(&xbox_root) else {
                continue;
            };
            for entry in entries.flatten() {
                if ctx.cancel.is_cancelled() {
                    return Err(ProviderError::Cancelled {
                        provider: "xbox".into(),
                    });
                }
                let game_dir = entry.path();
                if !game_dir.is_dir() {
                    continue;
                }
                let Some(folder_name) = entry.file_name().to_str().map(str::to_string) else {
                    continue;
                };
                if folder_name.eq_ignore_ascii_case("GameSave") || folder_name.starts_with('.') {
                    continue;
                }

                let Some((content_dir, cfg_path)) = find_microsoft_game_config(&game_dir) else {
                    continue;
                };
                let Ok(xml) = std::fs::read_to_string(&cfg_path) else {
                    continue;
                };
                let cfg = parse_microsoft_game_config(&xml);
                let app_id = find_appx_application_id(&content_dir)
                    .or_else(|| cfg.executable_id.clone())
                    .unwrap_or_else(|| "Game".into());

                let ident_key = cfg
                    .identity_name
                    .as_deref()
                    .map(str::to_ascii_lowercase)
                    .unwrap_or_default();
                let reg_pkg = pkg_by_identity.get(&ident_key).copied();
                if !ident_key.is_empty() {
                    handled_identities.insert(ident_key);
                }

                let title = cfg
                    .display_name
                    .clone()
                    .or_else(|| reg_pkg.and_then(|p| p.display_name.clone()))
                    .unwrap_or_else(|| folder_name.clone());

                let title_id_dec = cfg
                    .title_id_hex
                    .as_deref()
                    .and_then(|h| u32::from_str_radix(h.trim().trim_start_matches("0x"), 16).ok())
                    .map(|n| n.to_string())
                    .or_else(|| reg_pkg.and_then(|p| p.title_id_dec.clone()));

                let external_id = title_id_dec
                    .clone()
                    .or_else(|| cfg.identity_name.clone())
                    .unwrap_or_else(|| folder_name.clone());

                let pfn = reg_pkg.map(|p| p.package_family_name.clone());
                let aumid = pfn.as_deref().and_then(|family| {
                    let candidate = format!("{family}!{app_id}");
                    validate_winrt_aumid(&candidate).ok()
                });

                let launch_target = if let Some(valid_aumid) = aumid {
                    DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::WinrtAumid,
                        target_value: valid_aumid,
                        working_dir: None,
                        allowed_args: vec![],
                        monitor_process_name: cfg.executable_name.clone(),
                    }
                } else {
                    // Fallback to Store URI if PFN could not be resolved
                    let store_uri = cfg
                        .store_id
                        .as_deref()
                        .map(|s| format!("ms-windows-store://pdp/?ProductId={s}"))
                        .unwrap_or_else(|| "ms-windows-store://home".into());
                    DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::ProtocolUri,
                        target_value: store_uri,
                        working_dir: None,
                        allowed_args: vec![],
                        monitor_process_name: cfg.executable_name.clone(),
                    }
                };

                let resolve_art = |rel: Option<&str>| {
                    rel.map(|f| content_dir.join(f))
                        .filter(|p| p.is_file())
                        .map(|p| p.to_string_lossy().to_string())
                };
                let banner_local = resolve_art(cfg.splash_image.as_deref());
                let cover_local = resolve_art(cfg.square_logo.as_deref())
                    .or_else(|| resolve_art(cfg.store_logo.as_deref()));
                let icon_local = resolve_art(cfg.store_logo.as_deref());

                let install_path = game_dir.to_string_lossy().to_string();
                let size_bytes = compute_dir_size_bytes(&game_dir);

                seen_ids.insert(external_id.to_ascii_lowercase());
                seen_norm_titles.insert(normalize_dedup_title(&title));

                results.push(DiscoveredInstallation {
                    provider_id: "xbox".into(),
                    external_id: external_id.clone(),
                    title,
                    game_kind: GameKind::LauncherDependent,
                    commercial_origin: Some("xbox".into()),
                    entitlement_type: EntitlementType::OwnedPermanent,
                    volume_root: extract_volume_root(&install_path),
                    install_path,
                    size_bytes: (size_bytes > 0).then_some(size_bytes as i64),
                    install_state: InstallState::Installed,
                    discovery_source: format!("xbox_games_config:{}", cfg_path.display()),
                    cover_local_path: cover_local,
                    banner_local_path: banner_local,
                    icon_local_path: icon_local,
                    description: cfg.description,
                    developer: None,
                    publisher: cfg.publisher_display_name,
                    release_date: None,
                    genres: vec![],
                    playtime_seconds: None,
                    cross_platform_aliases: vec![],
                    last_played_at: None,
                    launch_target,
                    source_metadata_json: serde_json::json!({
                        "identity_name": cfg.identity_name,
                        "package_family_name": pfn,
                        "version": cfg.version.or_else(|| reg_pkg.and_then(|p| p.version.clone())),
                        "title_id": title_id_dec,
                        "store_id": cfg.store_id.or_else(|| reg_pkg.and_then(|p| p.store_id.clone())),
                    })
                    .to_string(),
                });
            }
        }

        // 2. Any active GamingServices package installed outside `<Drive>:\XboxGames` (metadata from registry only, never touching WindowsApps!)
        for pkg in &registered_pkgs {
            if handled_identities.contains(&pkg.identity_name.to_ascii_lowercase()) {
                continue;
            }
            let Some(ref title) = pkg.display_name else {
                continue;
            };
            let ext_id = pkg
                .title_id_dec
                .clone()
                .unwrap_or_else(|| pkg.identity_name.clone());
            let norm = normalize_dedup_title(title);
            if !seen_ids.insert(ext_id.to_ascii_lowercase()) || !seen_norm_titles.insert(norm) {
                continue;
            }
            let aumid_cand = format!("{}!Game", pkg.package_family_name);
            let launch_target = if let Ok(valid_aumid) = validate_winrt_aumid(&aumid_cand) {
                DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::WinrtAumid,
                    target_value: valid_aumid,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                }
            } else {
                continue;
            };

            results.push(DiscoveredInstallation {
                provider_id: "xbox".into(),
                external_id: ext_id,
                title: title.clone(),
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("xbox".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                install_path: String::new(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Installed,
                discovery_source: format!("xbox_gaming_services:{}", pkg.package_full_name),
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
                launch_target,
                source_metadata_json: serde_json::json!({
                    "package_full_name": pkg.package_full_name,
                    "package_family_name": pkg.package_family_name,
                    "version": pkg.version,
                    "title_id": pkg.title_id_dec,
                    "store_id": pkg.store_id,
                })
                .to_string(),
            });
        }

        // 3. Permanently owned & active Game Pass products from Xbox App's local `AsyncCache.db`
        let async_cache_path = if let Some(ref ov) = self.override_env {
            ov.async_cache_db_path.clone()
        } else {
            default_xbox_async_cache_path()
        };

        let mut async_cache_loaded = false;
        if let Some(cache_path) = async_cache_path
            && let Ok(Some(owned_products)) = read_xbox_async_cache(&cache_path, &ctx.cancel).await
        {
            async_cache_loaded = true;
            for prod in owned_products {
                if ctx.cancel.is_cancelled() {
                    return Err(ProviderError::Cancelled {
                        provider: "xbox".into(),
                    });
                }
                let ext_id = prod
                    .title_id_dec
                    .clone()
                    .unwrap_or_else(|| prod.store_id.clone());
                let norm_title = normalize_dedup_title(&prod.title);
                let ownership_tag = match prod.entitlement_type {
                    EntitlementType::Subscription => "active_gamepass",
                    _ => "owned",
                };

                // Enrich already-installed Xbox game if it matches by TitleId, PFN, or title
                if let Some(existing) = results.iter_mut().find(|r| {
                    r.external_id.eq_ignore_ascii_case(&ext_id)
                        || normalize_dedup_title(&r.title) == norm_title
                        || prod.package_family_name.as_deref().is_some_and(|pfn| {
                            r.source_metadata_json
                                .to_ascii_lowercase()
                                .contains(&pfn.to_ascii_lowercase())
                        })
                }) {
                    existing.entitlement_type = prod.entitlement_type;
                    if existing.description.is_none() {
                        existing.description = prod.description;
                    }
                    if existing.developer.is_none() {
                        existing.developer = prod.developer;
                    }
                    if existing.publisher.is_none() {
                        existing.publisher = prod.publisher;
                    }
                    if existing.release_date.is_none() {
                        existing.release_date = prod.release_date;
                    }
                    if existing.genres.is_empty() {
                        existing.genres = prod.genres;
                    }
                    if let Ok(mut meta) =
                        serde_json::from_str::<serde_json::Value>(&existing.source_metadata_json)
                        && let Some(obj) = meta.as_object_mut()
                    {
                        obj.entry("store_id")
                            .or_insert_with(|| serde_json::Value::String(prod.store_id.clone()));
                        if let Some(ref cover) = prod.cover_url {
                            obj.insert(
                                "xbox_cover_url".into(),
                                serde_json::Value::String(cover.clone()),
                            );
                        }
                        if let Some(ref banner) = prod.banner_url {
                            obj.insert(
                                "xbox_banner_url".into(),
                                serde_json::Value::String(banner.clone()),
                            );
                        }
                        obj.insert(
                            "xbox_ownership".into(),
                            serde_json::Value::String(ownership_tag.into()),
                        );
                        existing.source_metadata_json = meta.to_string();
                    }
                    continue;
                }

                if !seen_ids.insert(ext_id.to_ascii_lowercase())
                    || !seen_norm_titles.insert(norm_title)
                {
                    continue;
                }

                let store_uri = format!("ms-windows-store://pdp/?ProductId={}", prod.store_id);
                results.push(DiscoveredInstallation {
                    provider_id: "xbox".into(),
                    external_id: ext_id,
                    title: prod.title,
                    game_kind: GameKind::LauncherDependent,
                    commercial_origin: Some("xbox".into()),
                    entitlement_type: prod.entitlement_type,
                    install_path: String::new(),
                    volume_root: None,
                    size_bytes: None,
                    install_state: InstallState::Uninstalled,
                    discovery_source: format!("xbox_async_cache:{}", prod.store_id),
                    cover_local_path: None,
                    banner_local_path: None,
                    icon_local_path: None,
                    description: prod.description,
                    developer: prod.developer,
                    publisher: prod.publisher,
                    release_date: prod.release_date,
                    genres: prod.genres,
                    playtime_seconds: None,
                    cross_platform_aliases: vec![],
                    last_played_at: None,
                    launch_target: DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::ProtocolUri,
                        target_value: store_uri,
                        working_dir: None,
                        allowed_args: vec![],
                        monitor_process_name: None,
                    },
                    source_metadata_json: serde_json::json!({
                        "title_id": prod.title_id_dec,
                        "store_id": prod.store_id,
                        "package_family_name": prod.package_family_name,
                        "xbox_cover_url": prod.cover_url,
                        "xbox_banner_url": prod.banner_url,
                        "xbox_ownership": ownership_tag,
                        "library_source": "xbox_app_async_cache",
                    })
                    .to_string(),
                });
            }
        }

        // 4. Played Xbox history cached locally (`xboxone_*` in galaxy-2.0.db when present).
        // Enriches owned/installed titles with playtime & WebCache art; separates unowned past Game Pass titles.
        let galaxy_paths = if let Some(ref ov) = self.override_env {
            ov.galaxy_db_path
                .as_ref()
                .map(|db| (db.clone(), ov.galaxy_webcache_root.clone()))
        } else {
            default_galaxy_db_paths()
        };

        if let Some((db_path, wc_root)) = galaxy_paths
            && let Ok(cached_games) =
                read_galaxy_platform_entries("xboxone", &db_path, wc_root.as_deref(), &ctx.cancel)
                    .await
        {
            for cg in cached_games {
                if ctx.cancel.is_cancelled() {
                    return Err(ProviderError::Cancelled {
                        provider: "xbox".into(),
                    });
                }
                let norm_title = normalize_dedup_title(&cg.title);

                // Merge into already-installed or permanently owned Xbox title (matching by TitleId or normalized title)
                if let Some(existing) = results.iter_mut().find(|r| {
                    r.external_id.eq_ignore_ascii_case(&cg.external_id)
                        || normalize_dedup_title(&r.title) == norm_title
                }) {
                    if existing.cover_local_path.is_none() {
                        existing.cover_local_path = cg.cover_local_path;
                    }
                    if existing.banner_local_path.is_none() {
                        existing.banner_local_path = cg.banner_local_path;
                    }
                    if existing.icon_local_path.is_none() {
                        existing.icon_local_path = cg.icon_local_path;
                    }
                    if existing.description.is_none() {
                        existing.description = cg.description;
                    }
                    if existing.developer.is_none() {
                        existing.developer = cg.developer;
                    }
                    if existing.publisher.is_none() {
                        existing.publisher = cg.publisher;
                    }
                    if existing.release_date.is_none() {
                        existing.release_date = cg.release_date;
                    }
                    if existing.genres.is_empty() {
                        existing.genres = cg.genres;
                    }
                    if existing.playtime_seconds.is_none() {
                        existing.playtime_seconds = cg.playtime_seconds;
                    }
                    if existing.last_played_at.is_none() {
                        existing.last_played_at = cg.last_played_at;
                    }
                    existing
                        .cross_platform_aliases
                        .extend(cg.cross_platform_aliases);
                    continue;
                }

                if !seen_ids.insert(cg.external_id.to_ascii_lowercase())
                    || !seen_norm_titles.insert(norm_title)
                {
                    continue;
                }

                // When AsyncCache.db was loaded, any played title NOT present in active `entitlement_data`
                // is a former Game Pass / unowned played title and must be separated from owned library.
                let (entitlement_type, ownership_tag) = if async_cache_loaded {
                    (EntitlementType::FormerSubscription, "former_gamepass")
                } else {
                    (EntitlementType::Unknown, "played_history_unverified")
                };

                results.push(DiscoveredInstallation {
                    provider_id: "xbox".into(),
                    external_id: cg.external_id.clone(),
                    title: cg.title,
                    game_kind: GameKind::LauncherDependent,
                    commercial_origin: Some("xbox".into()),
                    entitlement_type,
                    install_path: String::new(),
                    volume_root: None,
                    size_bytes: None,
                    install_state: InstallState::Uninstalled,
                    discovery_source: "xbox_galaxy_cache:xboxone".into(),
                    cover_local_path: cg.cover_local_path,
                    banner_local_path: cg.banner_local_path,
                    icon_local_path: cg.icon_local_path,
                    description: cg.description,
                    developer: cg.developer,
                    publisher: cg.publisher,
                    release_date: cg.release_date,
                    genres: cg.genres,
                    playtime_seconds: cg.playtime_seconds,
                    cross_platform_aliases: cg.cross_platform_aliases,
                    last_played_at: cg.last_played_at,
                    launch_target: DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::ProtocolUri,
                        target_value: String::new(),
                        working_dir: None,
                        allowed_args: vec![],
                        monitor_process_name: None,
                    },
                    source_metadata_json: serde_json::json!({
                        "title_id": cg.external_id,
                        "library_source": "galaxy_local_cache_xboxone",
                        "xbox_ownership": ownership_tag,
                    })
                    .to_string(),
                });
            }
        }

        Ok(OperationOutcome::Supported(results))
    }
}

/// Resolves the default Xbox App local cache SQLite path via `%LOCALAPPDATA%` (never hardcoded).
fn default_xbox_async_cache_path() -> Option<PathBuf> {
    let local_app_data = std::env::var_os("LOCALAPPDATA")?;
    let candidate = PathBuf::from(local_app_data)
        .join("Packages")
        .join("Microsoft.GamingApp_8wekyb3d8bbwe")
        .join("LocalState")
        .join("AsyncCache.db");
    candidate.is_file().then_some(candidate)
}

/// Safely copies `AsyncCache.db` to a temporary directory and reads ONLY non-sensitive
/// `entitlement_data` and `product_summary` scopes in read-only mode.
/// Returns `Ok(Some(products))` when `entitlement_data` was successfully parsed, or `Ok(None)`
/// if the database does not exist or lacks `entitlement_data`.
async fn read_xbox_async_cache(
    db_path: &Path,
    cancel: &CancellationToken,
) -> Result<Option<Vec<XboxAsyncCacheProduct>>, ProviderError> {
    if !db_path.is_file() {
        return Ok(None);
    }
    if cancel.is_cancelled() {
        return Err(ProviderError::Cancelled {
            provider: "xbox".into(),
        });
    }

    let tmp_dir = TempDir::new().map_err(|source| ProviderError::Io {
        provider: "xbox".into(),
        source,
    })?;
    let tmp_db = tmp_dir.path().join("AsyncCache.db");
    std::fs::copy(db_path, &tmp_db).map_err(|source| ProviderError::Io {
        provider: "xbox".into(),
        source,
    })?;
    for suffix in ["-wal", "-shm"] {
        let sidecar = PathBuf::from(format!("{}{suffix}", db_path.display()));
        if sidecar.is_file() {
            let _ = std::fs::copy(
                &sidecar,
                tmp_dir.path().join(format!("AsyncCache.db{suffix}")),
            );
        }
    }

    let opts = SqliteConnectOptions::new()
        .filename(&tmp_db)
        .read_only(true);
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(opts)
        .await
        .map_err(|e| ProviderError::Parse {
            path: db_path.display().to_string(),
            reason: format!("falha ao abrir cópia somente leitura de AsyncCache.db: {e}"),
        })?;

    let ent_row = sqlx::query(
        "SELECT value FROM AsyncCache WHERE scope = 'entitlement_data' AND key = 'default' LIMIT 1",
    )
    .fetch_optional(&pool)
    .await
    .map_err(|e| ProviderError::Parse {
        path: db_path.display().to_string(),
        reason: format!("falha ao ler entitlement_data em AsyncCache.db: {e}"),
    })?;

    let Some(ent_row) = ent_row else {
        pool.close().await;
        return Ok(None);
    };

    let ent_raw: String = ent_row.try_get("value").unwrap_or_default();
    let ent_map: serde_json::Map<String, serde_json::Value> = match serde_json::from_str(&ent_raw) {
        Ok(serde_json::Value::Object(map)) => map,
        _ => {
            pool.close().await;
            return Ok(None);
        }
    };

    let mut active_entitlements: Vec<(String, EntitlementType)> = Vec::new();
    for (store_id, entry) in ent_map {
        let Some(data) = entry.get("data").and_then(|d| d.as_object()) else {
            continue;
        };
        let status = data
            .get("status")
            .and_then(|v| v.as_str())
            .unwrap_or_default();
        let is_trial = data
            .get("isTrial")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false);
        if !status.eq_ignore_ascii_case("Active") || is_trial {
            continue;
        }
        let is_pass = data
            .get("isSatisfiedByPass")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false);
        let entitlement = if is_pass {
            EntitlementType::Subscription
        } else {
            EntitlementType::OwnedPermanent
        };
        active_entitlements.push((store_id, entitlement));
    }

    let mut raw_products: Vec<XboxAsyncCacheProduct> = Vec::new();
    for (store_id, entitlement_type) in active_entitlements {
        if cancel.is_cancelled() {
            pool.close().await;
            return Err(ProviderError::Cancelled {
                provider: "xbox".into(),
            });
        }

        let summary_row = sqlx::query(
            "SELECT value FROM AsyncCache WHERE scope = 'product_summary' AND key = ?1 LIMIT 1",
        )
        .bind(&store_id)
        .fetch_optional(&pool)
        .await
        .ok()
        .flatten();

        let Some(summary_row) = summary_row else {
            continue;
        };
        let summary_raw: String = summary_row.try_get("value").unwrap_or_default();
        let Ok(summary_val) = serde_json::from_str::<serde_json::Value>(&summary_raw) else {
            continue;
        };
        let Some(data) = summary_val.get("data").and_then(|v| v.as_object()) else {
            continue;
        };

        // Keep only actual games (`GAME`), excluding DLCs / add-ons (`DURABLE`, etc.)
        let product_kind = data
            .get("productKind")
            .and_then(|v| v.as_str())
            .unwrap_or_default();
        if !product_kind.eq_ignore_ascii_case("GAME") {
            continue;
        }

        let Some(title) = data
            .get("title")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_string)
        else {
            continue;
        };

        let mut title_id_dec: Option<String> = None;
        let mut package_family_name: Option<String> = None;
        let mut child_title_ids: Vec<String> = Vec::new();
        if let Some(alt_ids) = data.get("alternateIds").and_then(|v| v.as_array()) {
            for item in alt_ids {
                let id_type = item
                    .get("idType")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let id_val = item.get("id");
                if id_type.eq_ignore_ascii_case("XBOXTITLEID")
                    && let Some(s) = id_val.and_then(|v| v.as_str()).map(str::trim)
                    && !s.is_empty()
                {
                    title_id_dec = Some(s.to_string());
                } else if id_type.eq_ignore_ascii_case("PACKAGEFAMILYNAME")
                    && let Some(s) = id_val.and_then(|v| v.as_str()).map(str::trim)
                    && !s.is_empty()
                {
                    package_family_name = Some(s.to_string());
                } else if id_type.eq_ignore_ascii_case("CHILDXBOXTITLEIDS") {
                    if let Some(arr) = id_val.and_then(|v| v.as_array()) {
                        for cid in arr {
                            if let Some(s) = cid.as_str().map(str::trim)
                                && !s.is_empty()
                            {
                                child_title_ids.push(s.to_string());
                            }
                        }
                    } else if let Some(s) = id_val.and_then(|v| v.as_str()).map(str::trim)
                        && !s.is_empty()
                    {
                        child_title_ids.push(s.to_string());
                    }
                }
            }
        }

        let (cover_url, banner_url) = extract_xbox_artwork_urls(data.get("artwork"));
        let description = data
            .get("shortDescription")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let developer = data
            .get("developer")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let publisher = data
            .get("publisher")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let release_date = data
            .get("releaseDate")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| s.len() >= 10)
            .map(|s| s[..10].to_string());
        let genres = data
            .get("categories")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(str::trim))
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default();

        raw_products.push(XboxAsyncCacheProduct {
            store_id,
            title,
            entitlement_type,
            title_id_dec,
            package_family_name,
            child_title_ids,
            description,
            developer,
            publisher,
            release_date,
            genres,
            cover_url,
            banner_url,
        });
    }

    pool.close().await;
    Ok(Some(deduplicate_async_cache_products(raw_products)))
}

fn extract_xbox_artwork_urls(
    artwork_val: Option<&serde_json::Value>,
) -> (Option<String>, Option<String>) {
    let Some(arr) = artwork_val.and_then(|v| v.as_array()) else {
        return (None, None);
    };

    let mut best_cover: Option<(u8, String)> = None;
    let mut best_banner: Option<(u8, String)> = None;

    for item in arr {
        let purpose = item
            .get("purpose")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_ascii_uppercase();
        let Some(raw_uri) = item.get("uri").and_then(|v| v.as_str()) else {
            continue;
        };
        let Ok(valid_uri) = validate_xbox_artwork_url(raw_uri) else {
            continue;
        };

        let cover_rank = match purpose.as_str() {
            "POSTER" => Some(3),
            "BRANDEDKEYART" => Some(2),
            "BOXART" => Some(1),
            _ => None,
        };
        if let Some(rank) = cover_rank
            && best_cover.as_ref().is_none_or(|(r, _)| rank > *r)
        {
            best_cover = Some((rank, valid_uri.clone()));
        }

        let banner_rank = match purpose.as_str() {
            "SUPERHEROART" => Some(3),
            "TITLEDHEROART" => Some(2),
            "FEATUREDPROMOTIONAL" => Some(1),
            _ => None,
        };
        if let Some(rank) = banner_rank
            && best_banner.as_ref().is_none_or(|(r, _)| rank > *r)
        {
            best_banner = Some((rank, valid_uri));
        }
    }

    (best_cover.map(|(_, u)| u), best_banner.map(|(_, u)| u))
}

fn deduplicate_async_cache_products(
    products: Vec<XboxAsyncCacheProduct>,
) -> Vec<XboxAsyncCacheProduct> {
    let known_title_ids: HashSet<String> = products
        .iter()
        .filter_map(|p| p.title_id_dec.as_ref().map(|t| t.to_ascii_lowercase()))
        .collect();

    // 1. Skip wrapper bundles that have no own XBOXTITLEID when any child title is already owned individually
    let filtered: Vec<XboxAsyncCacheProduct> = products
        .into_iter()
        .filter(|p| {
            !(p.title_id_dec.is_none()
                && !p.child_title_ids.is_empty()
                && p.child_title_ids
                    .iter()
                    .any(|cid| known_title_ids.contains(&cid.to_ascii_lowercase())))
        })
        .collect();

    // 2. Deduplicate products sharing the same XBOXTITLEID (e.g. Standard Edition vs BATTLEMODE or multi-child bundle)
    let mut by_key: HashMap<String, XboxAsyncCacheProduct> = HashMap::new();
    let mut order: Vec<String> = Vec::new();

    for prod in filtered {
        let key = prod
            .title_id_dec
            .as_deref()
            .unwrap_or(&prod.store_id)
            .to_ascii_lowercase();
        if let Some(existing) = by_key.get_mut(&key) {
            let prod_rank = xbox_product_preference_score(&prod);
            let existing_rank = xbox_product_preference_score(existing);
            if prod_rank > existing_rank {
                let old = std::mem::replace(existing, prod);
                merge_secondary_xbox_product(existing, old);
            } else {
                merge_secondary_xbox_product(existing, prod);
            }
        } else {
            order.push(key.clone());
            by_key.insert(key, prod);
        }
    }

    let mut out = Vec::with_capacity(order.len());
    for key in order {
        if let Some(prod) = by_key.remove(&key) {
            out.push(prod);
        }
    }
    out.sort_by_key(|a| a.title.to_lowercase());
    out
}

fn xbox_product_preference_score(p: &XboxAsyncCacheProduct) -> i32 {
    let mut score = 0;
    if p.entitlement_type == EntitlementType::OwnedPermanent {
        score += 100;
    }
    // Prefer single-game entries over multi-game bundle wrappers
    if p.child_title_ids.len() <= 1 {
        score += 20;
    }
    let lower = p.title.to_ascii_lowercase();
    if !lower.contains("battlemode") && !lower.contains("+ launcher") {
        score += 15;
    }
    if p.package_family_name.is_some() {
        score += 5;
    }
    if p.cover_url.is_some() {
        score += 2;
    }
    score
}

fn merge_secondary_xbox_product(
    primary: &mut XboxAsyncCacheProduct,
    secondary: XboxAsyncCacheProduct,
) {
    if primary.entitlement_type != EntitlementType::OwnedPermanent
        && secondary.entitlement_type == EntitlementType::OwnedPermanent
    {
        primary.entitlement_type = EntitlementType::OwnedPermanent;
    }
    if primary.package_family_name.is_none() {
        primary.package_family_name = secondary.package_family_name;
    }
    if primary.cover_url.is_none() {
        primary.cover_url = secondary.cover_url;
    }
    if primary.banner_url.is_none() {
        primary.banner_url = secondary.banner_url;
    }
    if primary.description.is_none() {
        primary.description = secondary.description;
    }
    if primary.developer.is_none() {
        primary.developer = secondary.developer;
    }
    if primary.publisher.is_none() {
        primary.publisher = secondary.publisher;
    }
    if primary.release_date.is_none() {
        primary.release_date = secondary.release_date;
    }
    if primary.genres.is_empty() {
        primary.genres = secondary.genres;
    }
}

/// Converts a Windows PackageFullName (e.g. `Microsoft.4297127D64EC6_2.6.2.0_x64__8wekyb3d8bbwe`)
/// to its PackageFamilyName (`Microsoft.4297127D64EC6_8wekyb3d8bbwe`).
pub fn package_full_name_to_family(full_name: &str) -> Option<String> {
    let (prefix, pub_id) = full_name.rsplit_once("__")?;
    let name = prefix.split('_').next()?;
    if name.is_empty() || pub_id.is_empty() {
        return None;
    }
    Some(format!("{name}_{pub_id}"))
}

fn find_microsoft_game_config(game_dir: &Path) -> Option<(PathBuf, PathBuf)> {
    for sub in [game_dir.join("Content"), game_dir.to_path_buf()] {
        if !sub.is_dir() {
            continue;
        }
        if let Ok(entries) = std::fs::read_dir(&sub) {
            for entry in entries.flatten() {
                if entry
                    .file_name()
                    .to_str()
                    .is_some_and(|n| n.eq_ignore_ascii_case("MicrosoftGame.config"))
                    && entry.path().is_file()
                {
                    return Some((sub, entry.path()));
                }
            }
        }
    }
    None
}

fn find_appx_application_id(content_dir: &Path) -> Option<String> {
    let entries = std::fs::read_dir(content_dir).ok()?;
    for entry in entries.flatten() {
        if entry
            .file_name()
            .to_str()
            .is_some_and(|n| n.eq_ignore_ascii_case("AppxManifest.xml"))
            && entry.path().is_file()
            && let Ok(raw) = std::fs::read_to_string(entry.path())
        {
            let clean = strip_xml_comments(&raw);
            if let Some(tag) = extract_xml_open_tag(&clean, "Application")
                && let Some(id) = extract_xml_attr(&tag, "Id")
            {
                return Some(id);
            }
        }
    }
    None
}

/// Pure safe Rust parser for GDK `MicrosoftGame.config` XML (strips comments before extracting tags/attributes).
pub fn parse_microsoft_game_config(raw_xml: &str) -> MicrosoftGameConfig {
    let xml = strip_xml_comments(raw_xml);
    let mut cfg = MicrosoftGameConfig::default();

    if let Some(tag) = extract_xml_open_tag(&xml, "Identity") {
        cfg.identity_name = extract_xml_attr(&tag, "Name");
        cfg.version = extract_xml_attr(&tag, "Version");
    }
    if let Some(tag) = extract_xml_open_tag(&xml, "Executable") {
        cfg.executable_name = extract_xml_attr(&tag, "Name");
        cfg.executable_id = extract_xml_attr(&tag, "Id");
    }
    if let Some(tag) = extract_xml_open_tag(&xml, "ShellVisuals") {
        cfg.display_name = extract_xml_attr(&tag, "DefaultDisplayName");
        cfg.publisher_display_name = extract_xml_attr(&tag, "PublisherDisplayName");
        cfg.description = extract_xml_attr(&tag, "Description");
        cfg.splash_image = extract_xml_attr(&tag, "SplashScreenImage");
        cfg.square_logo = extract_xml_attr(&tag, "Square150x150Logo");
        cfg.store_logo = extract_xml_attr(&tag, "StoreLogo");
    }
    cfg.title_id_hex = extract_xml_element_text(&xml, "TitleId");
    cfg.store_id = extract_xml_element_text(&xml, "StoreId");

    cfg
}

fn strip_xml_comments(xml: &str) -> String {
    let mut out = String::with_capacity(xml.len());
    let mut rest = xml;
    while let Some(start) = rest.find("<!--") {
        out.push_str(&rest[..start]);
        if let Some(end) = rest[start + 4..].find("-->") {
            rest = &rest[start + 4 + end + 3..];
        } else {
            return out;
        }
    }
    out.push_str(rest);
    out
}

fn extract_xml_open_tag(xml: &str, tag_name: &str) -> Option<String> {
    let needle = format!("<{tag_name}");
    let mut pos = 0;
    while let Some(rel) = xml[pos..].find(&needle) {
        let start = pos + rel;
        let after = start + needle.len();
        let next_ch = xml.as_bytes().get(after).copied();
        if matches!(next_ch, Some(b' ' | b'\t' | b'\r' | b'\n' | b'>' | b'/')) {
            let end_rel = xml[after..].find('>')?;
            return Some(xml[start..=after + end_rel].to_string());
        }
        pos = after;
    }
    None
}

fn extract_xml_attr(tag: &str, attr_name: &str) -> Option<String> {
    let needle = format!("{attr_name}=\"");
    let idx = tag.find(&needle)?;
    let val_start = idx + needle.len();
    let end = tag[val_start..].find('"')?;
    let val = tag[val_start..val_start + end].trim();
    (!val.is_empty()).then(|| val.to_string())
}

fn extract_xml_element_text(xml: &str, tag_name: &str) -> Option<String> {
    let open = format!("<{tag_name}>");
    let close = format!("</{tag_name}>");
    let start = xml.find(&open)? + open.len();
    let end = xml[start..].find(&close)?;
    let val = xml[start..start + end].trim();
    (!val.is_empty()).then(|| val.to_string())
}

fn compute_dir_size_bytes(root: &Path) -> u64 {
    if !root.is_dir() {
        return 0;
    }
    let mut total = 0u64;
    let mut stack = vec![root.to_path_buf()];
    let mut visited = 0usize;
    const MAX_ENTRIES: usize = 25_000;

    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            visited += 1;
            if visited > MAX_ENTRIES {
                return total;
            }
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.is_dir() {
                stack.push(entry.path());
            } else if meta.is_file() {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;
    use tokio_util::sync::CancellationToken;

    use super::*;

    #[tokio::test]
    async fn discovers_xbox_game_from_microsoft_game_config_and_builds_validated_aumid()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let xg_root = tmp.path().join("XboxGames");
        let content_dir = xg_root.join("Minecraft Launcher").join("Content");
        std::fs::create_dir_all(&content_dir)?;
        std::fs::create_dir_all(xg_root.join("GameSave"))?;

        std::fs::write(
            content_dir.join("MicrosoftGame.Config"),
            r#"<?xml version="1.0" encoding="utf-8"?>
            <Game configVersion="1">
                <!-- <TitleId>0A6D2730</TitleId> -->
                <Identity Name="Microsoft.4297127D64EC6" Version="2.6.2.0" />
                <ExecutableList>
                    <Executable Name="Minecraft.exe" TargetDeviceFamily="PC" />
                </ExecutableList>
                <ShellVisuals DefaultDisplayName="Minecraft Launcher"
                              PublisherDisplayName="Microsoft Studios"
                              Square150x150Logo="GraphicsLogo.png"
                              SplashScreenImage="SplashScreen.png"
                              StoreLogo="StoreLogo.png" />
                <TitleId>6AF6E7CC</TitleId>
                <StoreId>9PGW18NPBZV5</StoreId>
            </Game>"#,
        )?;
        std::fs::write(
            content_dir.join("appxmanifest.xml"),
            r#"<Package><Applications><Application Id="Minecraft" Executable="Minecraft.exe" /></Applications></Package>"#,
        )?;
        std::fs::write(content_dir.join("GraphicsLogo.png"), b"png-data")?;
        std::fs::write(content_dir.join("SplashScreen.png"), b"splash-data")?;

        let mut pfn_map = HashMap::new();
        pfn_map.insert(
            "Microsoft.4297127D64EC6".to_string(),
            "Microsoft.4297127D64EC6_8wekyb3d8bbwe".to_string(),
        );

        let provider = XboxProvider::with_override_for_tests(XboxEnvironmentOverride {
            detected: true,
            version: Some("2701.1001.24.0".into()),
            xbox_games_dirs: vec![xg_root],
            package_family_by_identity: pfn_map,
            async_cache_db_path: None,
            galaxy_db_path: None,
            galaxy_webcache_root: None,
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let det = provider.detect_client(&ctx).await?;
        assert!(det.detected);
        assert_eq!(det.version.as_deref(), Some("2701.1001.24.0"));

        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("expected supported Xbox outcome".into());
        };
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "Minecraft Launcher");
        // Hex 0x6AF6E7CC == 1794566092 decimal
        assert_eq!(items[0].external_id, "1794566092");
        assert_eq!(
            items[0].launch_target.target_kind,
            LaunchTargetKind::WinrtAumid
        );
        assert_eq!(
            items[0].launch_target.target_value,
            "Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft"
        );
        assert!(items[0].cover_local_path.is_some());
        assert!(items[0].banner_local_path.is_some());
        assert!(items[0].size_bytes.unwrap_or(0) > 0);
        Ok(())
    }

    #[test]
    fn converts_package_full_name_to_family_name() {
        assert_eq!(
            package_full_name_to_family("Microsoft.4297127D64EC6_2.6.2.0_x64__8wekyb3d8bbwe")
                .as_deref(),
            Some("Microsoft.4297127D64EC6_8wekyb3d8bbwe")
        );
    }

    #[tokio::test]
    async fn separates_owned_xbox_games_from_former_gamepass_history()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;

        // 1. Build synthetic AsyncCache.db with 1 permanently owned game, 1 active pass game, 1 DLC (ignored), and 1 expired/null entry
        let async_db_path = tmp.path().join("AsyncCache.db");
        let async_opts = SqliteConnectOptions::new()
            .filename(&async_db_path)
            .create_if_missing(true);
        let async_pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(async_opts)
            .await?;
        sqlx::query(
            "CREATE TABLE AsyncCache (scope TEXT, scopeVersion INTEGER, key TEXT, value TEXT)",
        )
        .execute(&async_pool)
        .await?;

        let entitlement_json = serde_json::json!({
            "9N26X2PMTWBT": {
                "type": 2,
                "data": { "productId": "9N26X2PMTWBT", "status": "Active", "isTrial": false, "isSatisfiedByPass": false }
            },
            "9P8M6BX9WKVS": {
                "type": 2,
                "data": { "productId": "9P8M6BX9WKVS", "status": "Active", "isTrial": false, "isSatisfiedByPass": false }
            },
            "9P5JQ1XPRGN6": {
                "type": 2,
                "data": { "productId": "9P5JQ1XPRGN6", "status": "Active", "isTrial": false, "isSatisfiedByPass": false }
            },
            "9ACTIVEPASS01": {
                "type": 2,
                "data": { "productId": "9ACTIVEPASS01", "status": "Active", "isTrial": false, "isSatisfiedByPass": true }
            },
            "9EXPIREDGP01": {
                "type": 2,
                "data": null
            }
        })
        .to_string();

        sqlx::query("INSERT INTO AsyncCache VALUES ('entitlement_data', 1, 'default', ?1)")
            .bind(&entitlement_json)
            .execute(&async_pool)
            .await?;

        let wolf_summary = serde_json::json!({
            "type": 2,
            "data": {
                "productKind": "GAME",
                "title": "Wolfenstein II: The New Colossus",
                "developer": "MachineGames",
                "publisher": "Bethesda Softworks",
                "releaseDate": "2019-06-07T00:00:00Z",
                "categories": ["Jogos de tiros"],
                "alternateIds": [{"idType": "XBOXTITLEID", "id": "2008811924"}],
                "artwork": [
                    {"purpose": "POSTER", "uri": "https://store-images.s-microsoft.com/image/apps.16870.poster"},
                    {"purpose": "SUPERHEROART", "uri": "https://store-images.s-microsoft.com/image/apps.3811.hero"}
                ]
            }
        })
        .to_string();
        let wolf_bundle = serde_json::json!({
            "type": 2,
            "data": {
                "productKind": "GAME",
                "title": "Wolfenstein II: Deluxe Edition",
                "alternateIds": [{"idType": "CHILDXBOXTITLEIDS", "id": "2008811924"}]
            }
        })
        .to_string();
        let dlc_summary = serde_json::json!({
            "type": 2,
            "data": {
                "productKind": "DURABLE",
                "title": "Some DLC Pack",
                "alternateIds": [{"idType": "XBOXTITLEID", "id": "1720633196"}]
            }
        })
        .to_string();
        let active_pass_summary = serde_json::json!({
            "type": 2,
            "data": {
                "productKind": "GAME",
                "title": "Forza Horizon Active Pass",
                "alternateIds": [{"idType": "XBOXTITLEID", "id": "555000111"}]
            }
        })
        .to_string();

        for (k, v) in [
            ("9N26X2PMTWBT", wolf_summary),
            ("9P8M6BX9WKVS", wolf_bundle),
            ("9P5JQ1XPRGN6", dlc_summary),
            ("9ACTIVEPASS01", active_pass_summary),
        ] {
            sqlx::query("INSERT INTO AsyncCache VALUES ('product_summary', 1, ?1, ?2)")
                .bind(k)
                .bind(v)
                .execute(&async_pool)
                .await?;
        }
        async_pool.close().await;

        // 2. Build synthetic galaxy-2.0.db with Wolfenstein II (owned, with playtime) + Lies of P (played on Game Pass, NOT owned!)
        let galaxy_db_path = tmp.path().join("galaxy-2.0.db");
        let g_opts = SqliteConnectOptions::new()
            .filename(&galaxy_db_path)
            .create_if_missing(true);
        let g_pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(g_opts)
            .await?;
        for ddl in [
            "CREATE TABLE LibraryReleases (releaseKey TEXT)",
            "CREATE TABLE ReleaseProperties (releaseKey TEXT, isDlc INTEGER, isVisibleInLibrary INTEGER)",
            "CREATE TABLE GamePieceTypes (id INTEGER PRIMARY KEY, type TEXT)",
            "CREATE TABLE GamePieces (releaseKey TEXT, gamePieceTypeId INTEGER, value TEXT)",
            "CREATE TABLE GameTimes (releaseKey TEXT, minutesInGame INTEGER)",
            "CREATE TABLE LastPlayedDates (releaseKey TEXT, lastPlayedDate TEXT)",
        ] {
            sqlx::query(ddl).execute(&g_pool).await?;
        }
        sqlx::query("INSERT INTO GamePieceTypes VALUES (1, 'title')")
            .execute(&g_pool)
            .await?;
        sqlx::query(
            "INSERT INTO LibraryReleases VALUES ('xboxone_2008811924'), ('xboxone_999888777')",
        )
        .execute(&g_pool)
        .await?;
        sqlx::query(
            r#"INSERT INTO GamePieces VALUES
            ('xboxone_2008811924', 1, '{"title":"Wolfenstein II: The New Colossus"}'),
            ('xboxone_999888777', 1, '{"title":"Lies of P"}')"#,
        )
        .execute(&g_pool)
        .await?;
        sqlx::query(
            "INSERT INTO GameTimes VALUES ('xboxone_2008811924', 120), ('xboxone_999888777', 900)",
        )
        .execute(&g_pool)
        .await?;
        g_pool.close().await;

        let provider = XboxProvider::with_override_for_tests(XboxEnvironmentOverride {
            detected: true,
            version: Some("2701.1001.24.0".into()),
            xbox_games_dirs: vec![],
            package_family_by_identity: HashMap::new(),
            async_cache_db_path: Some(async_db_path),
            galaxy_db_path: Some(galaxy_db_path),
            galaxy_webcache_root: None,
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("expected supported Xbox outcome".into());
        };

        // Bundle & DLC filtered out; 3 unique games remain: Wolfenstein II (Owned), Forza Active Pass (Subscription), Lies of P (FormerSubscription)
        assert_eq!(items.len(), 3);

        let wolf = items
            .iter()
            .find(|g| g.external_id == "2008811924")
            .ok_or("Wolfenstein II missing")?;
        assert_eq!(wolf.entitlement_type, EntitlementType::OwnedPermanent);
        assert_eq!(wolf.playtime_seconds, Some(120 * 60));
        assert!(
            wolf.source_metadata_json
                .contains("store-images.s-microsoft.com")
        );
        assert!(wolf.source_metadata_json.contains("9N26X2PMTWBT"));

        let active_pass = items
            .iter()
            .find(|g| g.external_id == "555000111")
            .ok_or("Active pass game missing")?;
        assert_eq!(active_pass.entitlement_type, EntitlementType::Subscription);

        let lies_of_p = items
            .iter()
            .find(|g| g.external_id == "999888777")
            .ok_or("Lies of P missing")?;
        assert_eq!(
            lies_of_p.entitlement_type,
            EntitlementType::FormerSubscription
        );
        assert_eq!(lies_of_p.playtime_seconds, Some(900 * 60));
        assert!(lies_of_p.source_metadata_json.contains("former_gamepass"));

        Ok(())
    }
}
