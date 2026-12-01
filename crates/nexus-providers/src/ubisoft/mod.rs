use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use nexus_domain::{
    CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, normalize_dedup_title, normalize_windows_path, validate_launcher_uri,
};

use crate::galaxy_cache::{
    GalaxyCachedGame, default_galaxy_db_paths, read_galaxy_platform_entries,
};
use crate::pe_version::read_pe_version_info;
use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

const UBISOFT_CDN_ASSETS_BASE: &str =
    "https://ubistatic3-a.akamaihd.net/orbit/uplay_launcher_3_0/assets";

/// Synthetic test environment override for Ubisoft Connect adapter.
#[derive(Debug, Clone, Default)]
pub struct UbisoftEnvironmentOverride {
    pub exe_path: Option<PathBuf>,
    pub version: Option<String>,
    pub installs: Vec<UbisoftInstallHint>,
    pub configurations_path: Option<PathBuf>,
    pub galaxy_db_path: Option<PathBuf>,
    pub galaxy_webcache_root: Option<PathBuf>,
}

#[derive(Debug, Clone)]
pub struct UbisoftInstallHint {
    pub uplay_id: String,
    pub display_name: Option<String>,
    pub install_dir: PathBuf,
}

#[derive(Debug, Clone)]
pub struct UbisoftConfigEntry {
    pub uplay_id: String,
    pub title: String,
    pub space_id: Option<String>,
    pub thumb_image: Option<String>,
    pub background_image: Option<String>,
    pub is_third_party_steam: bool,
}

/// Read-only adapter for Ubisoft Connect:
/// - Client detection via `HKLM\...\Ubisoft\Launcher`, `uplay://`, and `Uninstall\Uplay`
/// - Installed direct games via `HKLM\...\Ubisoft\Launcher\Installs`
/// - Full owned offline library via `%LOCALAPPDATA%\Ubisoft Game Launcher\cache\configuration\configurations`
///   (pure safe Rust protobuf + YAML parser), enriched with local `galaxy-2.0.db` (`uplay_*`)
///   playtime/descriptions/WebCache artwork when present.
///
/// Strictly ignores `%LOCALAPPDATA%\Ubisoft Game Launcher\user.dat`, tokens, and spool files.
#[derive(Debug, Default)]
pub struct UbisoftProvider {
    override_env: Option<UbisoftEnvironmentOverride>,
}

impl UbisoftProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    pub fn with_override_for_tests(env: UbisoftEnvironmentOverride) -> Self {
        Self {
            override_env: Some(env),
        }
    }

    fn resolve_client(&self) -> ClientDetection {
        if let Some(ref ov) = self.override_env {
            let detected = ov.exe_path.as_ref().is_some_and(|p| p.is_file());
            return ClientDetection {
                detected,
                exe_path: ov
                    .exe_path
                    .as_ref()
                    .filter(|p| p.is_file())
                    .map(|p| p.to_string_lossy().to_string()),
                version: ov.version.clone(),
                detection_source: detected.then(|| "test_override".into()),
                notes: Some(if detected {
                    "Ubisoft Connect detectado (fixture de teste)".into()
                } else {
                    "Ubisoft Connect não encontrado".into()
                }),
            };
        }

        let mut exe_path: Option<PathBuf> = None;
        let mut version: Option<String> = None;
        let mut sources = Vec::new();

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{
                HKEY_CLASSES_ROOT, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
            };

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            for (label, flags) in [
                ("HKLM32\\Ubisoft\\Launcher", KEY_READ | KEY_WOW64_32KEY),
                ("HKLM64\\Ubisoft\\Launcher", KEY_READ | KEY_WOW64_64KEY),
            ] {
                if let Ok(key) = hklm.open_subkey_with_flags("SOFTWARE\\Ubisoft\\Launcher", flags) {
                    if let Ok(install_dir) = key.get_value::<String, _>("InstallDir") {
                        let root = PathBuf::from(install_dir.trim().trim_matches('"'));
                        for candidate_name in ["UbisoftConnect.exe", "upc.exe"] {
                            let cand = root.join(candidate_name);
                            if cand.is_file() {
                                if exe_path.is_none() {
                                    exe_path = Some(cand);
                                }
                                if !sources.iter().any(|s| s == label) {
                                    sources.push(label.to_string());
                                }
                                break;
                            }
                        }
                    }
                    if version.is_none()
                        && let Ok(ver) = key.get_value::<String, _>("Version")
                        && !ver.trim().is_empty()
                    {
                        version = Some(ver.trim().to_string());
                    }
                }
            }

            let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
            if let Ok(cmd_key) =
                hkcr.open_subkey_with_flags("uplay\\shell\\open\\command", KEY_READ)
                && let Ok(cmd) = cmd_key.get_value::<String, _>("")
                && let Some(p) = extract_exe_from_command(&cmd)
                && p.is_file()
            {
                if exe_path.is_none() {
                    exe_path = Some(p);
                }
                sources.push("protocol:uplay://".into());
            }

            for flags in [KEY_READ | KEY_WOW64_32KEY, KEY_READ | KEY_WOW64_64KEY] {
                if let Ok(sk) = hklm.open_subkey_with_flags(
                    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Uplay",
                    flags,
                ) && let Ok(dv) = sk.get_value::<String, _>("DisplayVersion")
                    && !dv.trim().is_empty()
                {
                    version = Some(dv.trim().to_string());
                    break;
                }
            }
        }

        if exe_path.is_none()
            && let Ok(pf86) = std::env::var("ProgramFiles(x86)")
        {
            let cand = PathBuf::from(pf86)
                .join("Ubisoft")
                .join("Ubisoft Game Launcher")
                .join("UbisoftConnect.exe");
            if cand.is_file() {
                exe_path = Some(cand);
                sources.push("env:%ProgramFiles(x86)%\\Ubisoft\\Ubisoft Game Launcher".into());
            }
        }

        if version.is_none()
            && let Some(ref exe) = exe_path
            && let Some(vi) = read_pe_version_info(exe)
        {
            version = vi.product_version.or(vi.file_version);
        }

        let detected = exe_path.is_some() || !sources.is_empty();
        ClientDetection {
            detected,
            exe_path: exe_path.map(|p| p.to_string_lossy().to_string()),
            version,
            detection_source: detected.then(|| sources.join(" + ")),
            notes: Some(if detected {
                "Ubisoft Connect detectado (instalações via registro + biblioteca offline em cache\\configuration\\configurations)".into()
            } else {
                "Ubisoft Connect não encontrado".into()
            }),
        }
    }

    fn resolve_configurations_path(&self) -> Option<PathBuf> {
        if let Some(ref ov) = self.override_env {
            return ov.configurations_path.clone();
        }
        std::env::var("LOCALAPPDATA")
            .ok()
            .map(|la| {
                PathBuf::from(la)
                    .join("Ubisoft Game Launcher")
                    .join("cache")
                    .join("configuration")
                    .join("configurations")
            })
            .filter(|p| p.is_file())
    }

    fn collect_install_hints(&self) -> Vec<UbisoftInstallHint> {
        if let Some(ref ov) = self.override_env {
            return ov.installs.clone();
        }

        let mut hints = Vec::new();
        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            let mut uninstall_names: HashMap<String, String> = HashMap::new();

            for flags in [KEY_READ | KEY_WOW64_32KEY, KEY_READ | KEY_WOW64_64KEY] {
                if let Ok(uninst) = hklm.open_subkey_with_flags(
                    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
                    flags,
                ) {
                    for sub_name in uninst.enum_keys().flatten() {
                        if let Some(id) = sub_name.strip_prefix("Uplay Install ")
                            && let Ok(sk) = uninst.open_subkey_with_flags(&sub_name, flags)
                            && let Ok(dn) = sk.get_value::<String, _>("DisplayName")
                            && !dn.trim().is_empty()
                        {
                            uninstall_names
                                .entry(id.trim().to_string())
                                .or_insert_with(|| dn.trim().to_string());
                        }
                    }
                }
            }

            for flags in [KEY_READ | KEY_WOW64_32KEY, KEY_READ | KEY_WOW64_64KEY] {
                if let Ok(installs_key) =
                    hklm.open_subkey_with_flags("SOFTWARE\\Ubisoft\\Launcher\\Installs", flags)
                {
                    for sub_name in installs_key.enum_keys().flatten() {
                        if let Ok(sk) = installs_key.open_subkey_with_flags(&sub_name, flags)
                            && let Ok(raw_dir) = sk.get_value::<String, _>("InstallDir")
                        {
                            let trimmed = raw_dir.trim().trim_matches('"');
                            if trimmed.is_empty() {
                                continue;
                            }
                            let dir = PathBuf::from(trimmed.replace('/', "\\"));
                            hints.push(UbisoftInstallHint {
                                uplay_id: sub_name.trim().to_string(),
                                display_name: uninstall_names.get(sub_name.trim()).cloned(),
                                install_dir: dir,
                            });
                        }
                    }
                }
            }
        }
        hints
    }
}

#[async_trait]
impl GameProvider for UbisoftProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "ubisoft".into(),
            display_name: "Ubisoft Connect".into(),
            category: ProviderCategory::Publisher,
            adapter_version: "0.2.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("Registro Ubisoft\\Launcher, protocolo uplay:// e UbisoftConnect.exe".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some("Leitura somente leitura de Ubisoft\\Launcher\\Installs com validação no disco (evita duplicatas de jogos Steam)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::Supported,
                    notes: Some("Leitura offline do protobuf nativo cache\\configuration\\configurations + enriquecimento local WebCache/horas quando disponível".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some("Inicialização autorizada via uplay://launch/<id>/0 e instalação via uplay://install/<id>".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::CrossDependencies,
                    status: CapabilityStatus::Supported,
                    notes: Some("Detecção de dependência Ubisoft Connect em jogos Steam/Epic (ex.: The Division 2)".into()),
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
                provider: "ubisoft".into(),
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
                provider: "ubisoft".into(),
            });
        }

        // Load optional local Galaxy DB uplay_* cache for offline WebCache covers, descriptions, and playtime
        let galaxy_paths = if let Some(ref ov) = self.override_env {
            ov.galaxy_db_path
                .as_ref()
                .map(|db| (db.clone(), ov.galaxy_webcache_root.clone()))
        } else {
            default_galaxy_db_paths()
        };

        let galaxy_entries: Vec<GalaxyCachedGame> = if let Some((db_path, wc_root)) = galaxy_paths {
            read_galaxy_platform_entries("uplay", &db_path, wc_root.as_deref(), &ctx.cancel)
                .await
                .unwrap_or_default()
        } else {
            Vec::new()
        };

        // Index Galaxy enrichment by external_id (uplay_id or space_id) and by normalized title
        let mut galaxy_by_id: HashMap<String, usize> = HashMap::new();
        let mut galaxy_by_title: HashMap<String, usize> = HashMap::new();
        for (idx, g) in galaxy_entries.iter().enumerate() {
            galaxy_by_id.insert(g.external_id.to_ascii_lowercase(), idx);
            galaxy_by_title.insert(normalize_dedup_title(&g.title), idx);
        }
        let mut used_galaxy_indices: HashSet<usize> = HashSet::new();

        // 1. Direct local installations from HKLM\...\Ubisoft\Launcher\Installs
        let mut installed_by_id: HashMap<String, (String, PathBuf)> = HashMap::new();
        let mut seen_install_paths: HashSet<String> = HashSet::new();
        for hint in self.collect_install_hints() {
            if ctx.cancel.is_cancelled() {
                return Err(ProviderError::Cancelled {
                    provider: "ubisoft".into(),
                });
            }
            if hint.uplay_id.is_empty()
                || !hint
                    .uplay_id
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            {
                continue;
            }
            if !hint.install_dir.is_dir() || is_storefront_managed_path(&hint.install_dir) {
                continue;
            }
            let norm = normalize_windows_path(&hint.install_dir.to_string_lossy());
            if !seen_install_paths.insert(norm) {
                continue;
            }
            let title = hint
                .display_name
                .filter(|s| !s.trim().is_empty())
                .or_else(|| {
                    hint.install_dir
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(str::to_string)
                })
                .unwrap_or_else(|| format!("Ubisoft Game {}", hint.uplay_id));
            installed_by_id.insert(hint.uplay_id, (title, hint.install_dir));
        }

        // 2. Native Ubisoft offline library from `cache\configuration\configurations`
        let mut config_entries = self
            .resolve_configurations_path()
            .and_then(|p| std::fs::read(&p).ok())
            .map(|bytes| parse_ubisoft_configurations(&bytes))
            .unwrap_or_default();

        // Sort native Ubisoft entries before third-party Steam-linked duplicates so native IDs always win
        config_entries.sort_by_key(|e| e.is_third_party_steam);

        let mut results = Vec::new();
        let mut seen_ids = HashSet::new();
        let mut seen_norm_titles = HashSet::new();

        // Emit installed games first (merging config & Galaxy metadata when available)
        let mut config_by_id: HashMap<String, UbisoftConfigEntry> = config_entries
            .iter()
            .map(|c| (c.uplay_id.clone(), c.clone()))
            .collect();

        for (uplay_id, (fallback_title, install_dir)) in installed_by_id {
            let cfg = config_by_id.remove(&uplay_id);
            let title = cfg
                .as_ref()
                .map(|c| c.title.clone())
                .filter(|t| !t.is_empty())
                .unwrap_or(fallback_title);
            let norm_title = normalize_dedup_title(&title);

            let gal = find_galaxy_match(
                &uplay_id,
                cfg.as_ref().and_then(|c| c.space_id.as_deref()),
                &norm_title,
                &galaxy_by_id,
                &galaxy_by_title,
                &galaxy_entries,
                &mut used_galaxy_indices,
            );

            let uri = format!("uplay://launch/{uplay_id}/0");
            if validate_launcher_uri(&uri).is_err() {
                continue;
            }
            let install_path = install_dir.to_string_lossy().to_string();
            seen_ids.insert(uplay_id.clone());
            seen_norm_titles.insert(norm_title);

            let (cover_url, banner_url) = build_ubisoft_cdn_urls(cfg.as_ref());
            results.push(DiscoveredInstallation {
                provider_id: "ubisoft".into(),
                external_id: uplay_id.clone(),
                title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("ubisoft".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                volume_root: extract_volume_root(&install_path),
                install_path,
                size_bytes: None,
                install_state: InstallState::Installed,
                discovery_source: format!("ubisoft_registry:Installs\\{uplay_id}"),
                cover_local_path: gal.and_then(|g| g.cover_local_path.clone()),
                banner_local_path: gal.and_then(|g| g.banner_local_path.clone()),
                icon_local_path: gal.and_then(|g| g.icon_local_path.clone()),
                description: gal.and_then(|g| g.description.clone()),
                developer: gal.and_then(|g| g.developer.clone()),
                publisher: gal
                    .and_then(|g| g.publisher.clone())
                    .or_else(|| Some("Ubisoft".into())),
                release_date: gal.and_then(|g| g.release_date.clone()),
                genres: gal.map(|g| g.genres.clone()).unwrap_or_default(),
                playtime_seconds: gal.and_then(|g| g.playtime_seconds),
                cross_platform_aliases: gal
                    .map(|g| g.cross_platform_aliases.clone())
                    .unwrap_or_default(),
                last_played_at: gal.and_then(|g| g.last_played_at),
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value: uri,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: serde_json::json!({
                    "uplay_id": uplay_id,
                    "space_id": cfg.as_ref().and_then(|c| c.space_id.clone()),
                    "ubisoft_cover_url": cover_url,
                    "ubisoft_banner_url": banner_url,
                })
                .to_string(),
            });
        }

        // Emit remaining owned-uninstalled games from Ubisoft native `configurations`
        for cfg in config_entries {
            if ctx.cancel.is_cancelled() {
                return Err(ProviderError::Cancelled {
                    provider: "ubisoft".into(),
                });
            }
            if is_test_or_pts_title(&cfg.title) {
                continue;
            }
            let clean_title = clean_ubisoft_title(&cfg.title);
            let norm_title = normalize_dedup_title(&clean_title);
            if norm_title.is_empty()
                || seen_ids.contains(&cfg.uplay_id)
                || !seen_norm_titles.insert(norm_title.clone())
            {
                continue;
            }
            seen_ids.insert(cfg.uplay_id.clone());

            let gal = find_galaxy_match(
                &cfg.uplay_id,
                cfg.space_id.as_deref(),
                &norm_title,
                &galaxy_by_id,
                &galaxy_by_title,
                &galaxy_entries,
                &mut used_galaxy_indices,
            );

            let uri = format!("uplay://launch/{}/0", cfg.uplay_id);
            let target_value = if validate_launcher_uri(&uri).is_ok() {
                uri
            } else {
                String::new()
            };
            let (cover_url, banner_url) = build_ubisoft_cdn_urls(Some(&cfg));

            results.push(DiscoveredInstallation {
                provider_id: "ubisoft".into(),
                external_id: cfg.uplay_id.clone(),
                title: clean_title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some(if cfg.is_third_party_steam {
                    "steam".into()
                } else {
                    "ubisoft".into()
                }),
                entitlement_type: EntitlementType::OwnedPermanent,
                install_path: String::new(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Uninstalled,
                discovery_source: "ubisoft_configurations_cache".into(),
                cover_local_path: gal.and_then(|g| g.cover_local_path.clone()),
                banner_local_path: gal.and_then(|g| g.banner_local_path.clone()),
                icon_local_path: gal.and_then(|g| g.icon_local_path.clone()),
                description: gal.and_then(|g| g.description.clone()),
                developer: gal.and_then(|g| g.developer.clone()),
                publisher: gal
                    .and_then(|g| g.publisher.clone())
                    .or_else(|| Some("Ubisoft".into())),
                release_date: gal.and_then(|g| g.release_date.clone()),
                genres: gal.map(|g| g.genres.clone()).unwrap_or_default(),
                playtime_seconds: gal.and_then(|g| g.playtime_seconds),
                cross_platform_aliases: gal
                    .map(|g| g.cross_platform_aliases.clone())
                    .unwrap_or_default(),
                last_played_at: gal.and_then(|g| g.last_played_at),
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: serde_json::json!({
                    "uplay_id": cfg.uplay_id,
                    "space_id": cfg.space_id,
                    "third_party_steam": cfg.is_third_party_steam,
                    "ubisoft_cover_url": cover_url,
                    "ubisoft_banner_url": banner_url,
                })
                .to_string(),
            });
        }

        // Emit any remaining unique uplay_* games from Galaxy local cache not already in configurations
        for (idx, g) in galaxy_entries.into_iter().enumerate() {
            if used_galaxy_indices.contains(&idx) {
                continue;
            }
            if is_test_or_pts_title(&g.title) {
                continue;
            }
            let norm_title = normalize_dedup_title(&g.title);
            if norm_title.is_empty()
                || !seen_ids.insert(g.external_id.clone())
                || !seen_norm_titles.insert(norm_title)
            {
                continue;
            }

            let uri = if g.external_id.chars().all(|c| c.is_ascii_digit()) {
                format!("uplay://launch/{}/0", g.external_id)
            } else {
                String::new()
            };
            let target_value = if !uri.is_empty() && validate_launcher_uri(&uri).is_ok() {
                uri
            } else {
                String::new()
            };

            results.push(DiscoveredInstallation {
                provider_id: "ubisoft".into(),
                external_id: g.external_id.clone(),
                title: g.title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("ubisoft".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                install_path: String::new(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Uninstalled,
                discovery_source: "ubisoft_galaxy_cache:uplay".into(),
                cover_local_path: g.cover_local_path,
                banner_local_path: g.banner_local_path,
                icon_local_path: g.icon_local_path,
                description: g.description,
                developer: g.developer,
                publisher: g.publisher.or_else(|| Some("Ubisoft".into())),
                release_date: g.release_date,
                genres: g.genres,
                playtime_seconds: g.playtime_seconds,
                cross_platform_aliases: g.cross_platform_aliases,
                last_played_at: g.last_played_at,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: serde_json::json!({
                    "uplay_id": g.external_id,
                    "library_source": "galaxy_local_cache_uplay",
                })
                .to_string(),
            });
        }

        Ok(OperationOutcome::Supported(results))
    }
}

fn find_galaxy_match<'a>(
    uplay_id: &str,
    space_id: Option<&str>,
    norm_title: &str,
    by_id: &HashMap<String, usize>,
    by_title: &HashMap<String, usize>,
    entries: &'a [GalaxyCachedGame],
    used: &mut HashSet<usize>,
) -> Option<&'a GalaxyCachedGame> {
    let idx = by_id
        .get(&uplay_id.to_ascii_lowercase())
        .or_else(|| space_id.and_then(|s| by_id.get(&s.to_ascii_lowercase())))
        .or_else(|| by_title.get(norm_title))
        .copied()?;
    used.insert(idx);
    entries.get(idx)
}

fn build_ubisoft_cdn_urls(cfg: Option<&UbisoftConfigEntry>) -> (Option<String>, Option<String>) {
    let Some(c) = cfg else {
        return (None, None);
    };
    let make = |img: &Option<String>| {
        img.as_deref()
            .filter(|s| {
                !s.is_empty()
                    && !s.contains('/')
                    && !s.contains('\\')
                    && (s.ends_with(".jpg") || s.ends_with(".png") || s.ends_with(".webp"))
            })
            .map(|file| format!("{UBISOFT_CDN_ASSETS_BASE}/{file}"))
    };
    (make(&c.thumb_image), make(&c.background_image))
}

/// Parses Ubisoft Connect's `cache\configuration\configurations` protobuf file in pure safe Rust,
/// returning playable base games (`start_game:` present and visible).
pub fn parse_ubisoft_configurations(data: &[u8]) -> Vec<UbisoftConfigEntry> {
    let mut entries = Vec::new();
    let mut i = 0usize;

    while i < data.len() {
        let Some((tag, next_i)) = read_varint(data, i) else {
            break;
        };
        i = next_i;
        let wire = tag & 7;
        match wire {
            2 => {
                let Some((len, body_start)) = read_varint(data, i) else {
                    break;
                };
                let body_end = body_start.saturating_add(len as usize);
                if body_end > data.len() {
                    break;
                }
                if let Some(entry) = parse_ubisoft_config_record(&data[body_start..body_end]) {
                    entries.push(entry);
                }
                i = body_end;
            }
            0 => {
                let Some((_, next_i)) = read_varint(data, i) else {
                    break;
                };
                i = next_i;
            }
            1 => i = i.saturating_add(8),
            5 => i = i.saturating_add(4),
            _ => break,
        }
    }

    entries
}

fn parse_ubisoft_config_record(sub: &[u8]) -> Option<UbisoftConfigEntry> {
    let mut j = 0usize;
    let mut uplay_id: Option<u64> = None;
    let mut yaml_text: Option<&str> = None;

    while j < sub.len() {
        let (tag, next_j) = read_varint(sub, j)?;
        j = next_j;
        let wire = tag & 7;
        let field = tag >> 3;
        match wire {
            0 => {
                let (val, next_j) = read_varint(sub, j)?;
                j = next_j;
                if field == 1 {
                    uplay_id = Some(val);
                }
            }
            2 => {
                let (len, body_start) = read_varint(sub, j)?;
                let body_end = body_start.saturating_add(len as usize);
                if body_end > sub.len() {
                    break;
                }
                if field == 3 {
                    yaml_text = std::str::from_utf8(&sub[body_start..body_end]).ok();
                }
                j = body_end;
            }
            1 => j = j.saturating_add(8),
            5 => j = j.saturating_add(4),
            _ => break,
        }
    }

    let uid = uplay_id?;
    let yaml = yaml_text?;

    // Only base playable games have `start_game:` in Ubisoft Connect's configuration YAML;
    // DLCs, skins, season passes, and soundtracks omit `start_game:`.
    if !yaml.contains("start_game:") {
        return None;
    }

    let mut raw_name: Option<String> = None;
    let mut space_id: Option<String> = None;
    let mut raw_thumb: Option<String> = None;
    let mut raw_bg: Option<String> = None;
    let mut is_visible = true;
    let mut is_third_party_steam = false;
    let mut loc_default: HashMap<String, String> = HashMap::new();

    let mut in_default_loc = false;
    let mut in_third_party = false;

    for raw_line in yaml.lines() {
        let line = raw_line.trim_end_matches('\r');
        let indent = line.bytes().take_while(|&b| b == b' ').count();
        let trimmed = line.trim();

        if indent == 2 {
            in_default_loc = trimmed == "default:";
            in_third_party = trimmed == "third_party_platform:";

            if let Some((k, v)) = trimmed.split_once(':') {
                let val = strip_yaml_quotes(v.trim());
                match k.trim() {
                    "name" if raw_name.is_none() && !val.is_empty() => {
                        raw_name = Some(val);
                    }
                    "space_id" if !val.is_empty() => {
                        space_id = Some(val);
                    }
                    "thumb_image" if raw_thumb.is_none() && !val.is_empty() => {
                        raw_thumb = Some(val);
                    }
                    "background_image" if raw_bg.is_none() && !val.is_empty() => {
                        raw_bg = Some(val);
                    }
                    "is_visible"
                        if val.eq_ignore_ascii_case("no") || val.eq_ignore_ascii_case("false") =>
                    {
                        is_visible = false;
                    }
                    _ => {}
                }
            }
        } else if indent == 4 && in_default_loc {
            if let Some((k, v)) = trimmed.split_once(':') {
                let key = k.trim().to_string();
                let val = strip_yaml_quotes(v.trim());
                if !key.is_empty() && !val.is_empty() {
                    loc_default.entry(key).or_insert(val);
                }
            }
        } else if indent == 4 && in_third_party {
            if let Some((k, v)) = trimmed.split_once(':')
                && k.trim() == "name"
                && strip_yaml_quotes(v.trim()).eq_ignore_ascii_case("steam")
            {
                is_third_party_steam = true;
            }
        } else if indent < 4 {
            in_default_loc = false;
            in_third_party = false;
        }
    }

    if !is_visible {
        return None;
    }

    let resolve_loc = |raw: Option<String>| -> Option<String> {
        let val = raw?;
        let resolved = loc_default.get(&val).cloned().unwrap_or(val);
        let cleaned = strip_yaml_quotes(&resolved);
        (!cleaned.is_empty()).then_some(cleaned)
    };

    let title = resolve_loc(raw_name)?;
    Some(UbisoftConfigEntry {
        uplay_id: uid.to_string(),
        title,
        space_id,
        thumb_image: resolve_loc(raw_thumb),
        background_image: resolve_loc(raw_bg),
        is_third_party_steam,
    })
}

fn read_varint(buf: &[u8], mut i: usize) -> Option<(u64, usize)> {
    let mut val = 0u64;
    let mut shift = 0u32;
    while i < buf.len() && shift < 64 {
        let b = buf[i];
        i += 1;
        val |= u64::from(b & 0x7F) << shift;
        if (b & 0x80) == 0 {
            return Some((val, i));
        }
        shift += 7;
    }
    None
}

fn strip_yaml_quotes(s: &str) -> String {
    let mut cur = s.trim();
    loop {
        if let Some(inner) = cur.strip_prefix('"').and_then(|x| x.strip_suffix('"')) {
            cur = inner.trim();
            continue;
        }
        if let Some(inner) = cur.strip_prefix('\'').and_then(|x| x.strip_suffix('\'')) {
            cur = inner.trim();
            continue;
        }
        break;
    }
    cur.to_string()
}

fn is_test_or_pts_title(title: &str) -> bool {
    let lc = title.to_ascii_lowercase();
    lc.ends_with(" pts")
        || lc.ends_with("- pts")
        || lc.ends_with(" pps")
        || lc.ends_with("- pps")
        || lc.contains("test server")
        || lc.contains("open test")
}

fn clean_ubisoft_title(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(stripped) = trimmed.strip_suffix(" Steam") {
        stripped.trim().to_string()
    } else {
        trimmed.to_string()
    }
}

#[cfg(windows)]
fn extract_exe_from_command(cmd: &str) -> Option<PathBuf> {
    let trimmed = cmd.trim();
    if let Some(rest) = trimmed.strip_prefix('"') {
        let end = rest.find('"')?;
        return Some(PathBuf::from(&rest[..end]));
    }
    let lower = trimmed.to_ascii_lowercase();
    let idx = lower.find(".exe")?;
    Some(PathBuf::from(trimmed[..idx + 4].trim()))
}

fn is_storefront_managed_path(path: &Path) -> bool {
    let lc = path.to_string_lossy().to_ascii_lowercase();
    lc.contains("\\steamapps\\common\\") || lc.contains("/steamapps/common/")
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;
    use tokio_util::sync::CancellationToken;

    use super::*;

    fn encode_varint(mut v: u64, out: &mut Vec<u8>) {
        loop {
            let mut b = (v & 0x7F) as u8;
            v >>= 7;
            if v != 0 {
                b |= 0x80;
            }
            out.push(b);
            if v == 0 {
                break;
            }
        }
    }

    fn build_ubi_config_entry(uid: u64, yaml: &str) -> Vec<u8> {
        let mut inner = Vec::new();
        // field 1 (varint) = uplay_id
        inner.push(0x08);
        encode_varint(uid, &mut inner);
        // field 3 (len-delimited) = yaml
        inner.push(0x1A);
        encode_varint(yaml.len() as u64, &mut inner);
        inner.extend_from_slice(yaml.as_bytes());

        let mut outer = Vec::new();
        outer.push(0x0A);
        encode_varint(inner.len() as u64, &mut outer);
        outer.extend_from_slice(&inner);
        outer
    }

    #[tokio::test]
    async fn discovers_direct_ubisoft_installs_and_parses_native_configurations_without_duplicates()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let ubi_exe = tmp.path().join("UbisoftConnect.exe");
        std::fs::write(&ubi_exe, b"MZ")?;

        let direct_dir = tmp.path().join("Ubisoft Games").join("Anno 1800");
        std::fs::create_dir_all(&direct_dir)?;

        let steam_dir = tmp
            .path()
            .join("SteamLibrary")
            .join("steamapps")
            .join("common")
            .join("Tom Clancy's The Division 2");
        std::fs::create_dir_all(&steam_dir)?;

        // Synthetic configurations protobuf: 1 playable game, 1 Steam duplicate, 1 DLC (no start_game), 1 PTS
        let mut cfg_bytes = Vec::new();
        cfg_bytes.extend_from_slice(&build_ubi_config_entry(
            4932,
            "version: 2.0\nroot:\n  name: l1\n  thumb_image: l2\n  background_image: bg.png\n  start_game:\n    online:\n      executables: []\nlocalizations:\n  default:\n    l1: \"Tom Clancy's The Division 2\"\n    l2: \"div2_cover.jpg\"\n",
        ));
        cfg_bytes.extend_from_slice(&build_ubi_config_entry(
            4933,
            "version: 2.0\nroot:\n  name: \"Tom Clancy's The Division 2\"\n  third_party_platform:\n    name: Steam\n  start_game:\n    online: {}\n",
        ));
        cfg_bytes.extend_from_slice(&build_ubi_config_entry(
            5049,
            "version: 2.0\nroot:\n  name: \"Tom Clancy's The Division 2 - Season Pass\"\n",
        ));
        cfg_bytes.extend_from_slice(&build_ubi_config_entry(
            5406,
            "version: 2.0\nroot:\n  name: \"Tom Clancy's The Division 2 PTS\"\n  start_game:\n    online: {}\n",
        ));
        let cfg_path = tmp.path().join("configurations");
        std::fs::write(&cfg_path, cfg_bytes)?;

        let provider = UbisoftProvider::with_override_for_tests(UbisoftEnvironmentOverride {
            exe_path: Some(ubi_exe),
            version: Some("172.0.13225".into()),
            installs: vec![
                UbisoftInstallHint {
                    uplay_id: "4553".into(),
                    display_name: Some("Anno 1800".into()),
                    install_dir: direct_dir,
                },
                UbisoftInstallHint {
                    uplay_id: "4932".into(),
                    display_name: Some("Tom Clancy's The Division 2".into()),
                    install_dir: steam_dir,
                },
                UbisoftInstallHint {
                    uplay_id: "9999".into(),
                    display_name: Some("Missing Game".into()),
                    install_dir: tmp.path().join("NonExistent"),
                },
            ],
            configurations_path: Some(cfg_path),
            galaxy_db_path: None,
            galaxy_webcache_root: None,
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let det = provider.detect_client(&ctx).await?;
        assert!(det.detected);
        assert_eq!(det.version.as_deref(), Some("172.0.13225"));

        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("expected supported Ubisoft outcome".into());
        };
        // Expect 2 unique games: installed Anno 1800 + owned-uninstalled The Division 2 (no DLC, no PTS, no 4933 duplicate)
        assert_eq!(items.len(), 2);
        let anno = items
            .iter()
            .find(|i| i.external_id == "4553")
            .ok_or("missing Anno 1800")?;
        assert_eq!(anno.install_state, InstallState::Installed);
        assert_eq!(anno.launch_target.target_value, "uplay://launch/4553/0");

        let div2 = items
            .iter()
            .find(|i| i.external_id == "4932")
            .ok_or("missing The Division 2")?;
        assert_eq!(div2.install_state, InstallState::Uninstalled);
        assert!(div2.source_metadata_json.contains("div2_cover.jpg"));
        Ok(())
    }
}
