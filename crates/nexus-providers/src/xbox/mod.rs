use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use nexus_domain::{
    CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, normalize_dedup_title, validate_winrt_aumid,
};

use crate::galaxy_cache::{default_galaxy_db_paths, read_galaxy_platform_entries};
use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Synthetic test environment override for Xbox / Microsoft Store adapter.
#[derive(Debug, Clone, Default)]
pub struct XboxEnvironmentOverride {
    pub detected: bool,
    pub version: Option<String>,
    pub xbox_games_dirs: Vec<PathBuf>,
    pub package_family_by_identity: HashMap<String, String>,
    pub galaxy_db_path: Option<PathBuf>,
    pub galaxy_webcache_root: Option<PathBuf>,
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
                    notes: Some("Biblioteca adquirida/jogada Xbox lida offline via cache local sincronizado (galaxy-2.0.db xboxone_*, quando presente), com capas WebCache e horas jogadas".into()),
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

        // 3. Full owned / played Xbox library cached locally (`xboxone_*` in galaxy-2.0.db when present)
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

                // Merge into already-installed Xbox title (matching by TitleId or normalized title)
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

                results.push(DiscoveredInstallation {
                    provider_id: "xbox".into(),
                    external_id: cg.external_id.clone(),
                    title: cg.title,
                    game_kind: GameKind::LauncherDependent,
                    commercial_origin: Some("xbox".into()),
                    entitlement_type: EntitlementType::OwnedPermanent,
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
                    })
                    .to_string(),
                });
            }
        }

        Ok(OperationOutcome::Supported(results))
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
}
