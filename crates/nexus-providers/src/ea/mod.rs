use std::collections::HashSet;
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use nexus_domain::{
    CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, normalize_dedup_title, normalize_windows_path, validate_executable_path,
    validate_launcher_uri,
};

use crate::galaxy_cache::{default_galaxy_db_paths, read_galaxy_platform_entries};
use crate::pe_version::read_pe_version_info;
use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Synthetic test environment override for EA App adapter.
#[derive(Debug, Clone, Default)]
pub struct EaEnvironmentOverride {
    pub exe_path: Option<PathBuf>,
    pub version: Option<String>,
    pub local_content_dir: Option<PathBuf>,
    pub registry_games: Vec<EaRegistryGameHint>,
    pub galaxy_db_path: Option<PathBuf>,
    pub galaxy_webcache_root: Option<PathBuf>,
}

#[derive(Debug, Clone)]
pub struct EaRegistryGameHint {
    pub external_id: String,
    pub display_name: String,
    pub install_dir: PathBuf,
}

#[derive(Debug, Clone, Default)]
pub struct EaInstallerData {
    pub content_id: Option<String>,
    pub display_name: Option<String>,
    pub launch_exe_rel: Option<String>,
}

/// Read-only adapter for EA App (EA Desktop / legacy Origin installs).
/// Strictly ignores EA Desktop session/cache blobs and credentials.
#[derive(Debug, Default)]
pub struct EaProvider {
    override_env: Option<EaEnvironmentOverride>,
}

impl EaProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    pub fn with_override_for_tests(env: EaEnvironmentOverride) -> Self {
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
                    "EA App detectado (fixture de teste)".into()
                } else {
                    "EA App não encontrado".into()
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
                (
                    "HKLM64\\Electronic Arts\\EA Desktop",
                    KEY_READ | KEY_WOW64_64KEY,
                ),
                (
                    "HKLM32\\Electronic Arts\\EA Desktop",
                    KEY_READ | KEY_WOW64_32KEY,
                ),
            ] {
                if let Ok(key) =
                    hklm.open_subkey_with_flags("SOFTWARE\\Electronic Arts\\EA Desktop", flags)
                {
                    for val_name in ["DesktopAppPath", "ClientPath", "LauncherAppPath"] {
                        if let Ok(raw) = key.get_value::<String, _>(val_name) {
                            let cand = PathBuf::from(raw.trim().trim_matches('"'));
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
                        && let Ok(sub) = key.open_subkey_with_flags("DestagerLoopCheck", flags)
                        && let Ok(ver) = sub.get_value::<String, _>("UpdateTargetVersion")
                        && !ver.trim().is_empty()
                    {
                        version = Some(ver.trim().to_string());
                    }
                }
            }

            // Protocol origin2://
            let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
            if let Ok(cmd_key) =
                hkcr.open_subkey_with_flags("origin2\\shell\\open\\command", KEY_READ)
                && let Ok(cmd) = cmd_key.get_value::<String, _>("")
                && let Some(p) = extract_exe_from_command(&cmd)
                && p.is_file()
            {
                if exe_path.is_none() {
                    exe_path = Some(p);
                }
                sources.push("protocol:origin2://".into());
            }

            // Fallback Uninstall version
            if version.is_none() {
                for flags in [KEY_READ | KEY_WOW64_64KEY, KEY_READ | KEY_WOW64_32KEY] {
                    if let Ok(uninst) = hklm.open_subkey_with_flags(
                        "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
                        flags,
                    ) {
                        for sub_name in uninst.enum_keys().flatten() {
                            if let Ok(sk) = uninst.open_subkey_with_flags(&sub_name, flags)
                                && let Ok(dn) = sk.get_value::<String, _>("DisplayName")
                                && dn.eq_ignore_ascii_case("EA app")
                                && let Ok(dv) = sk.get_value::<String, _>("DisplayVersion")
                                && !dv.trim().is_empty()
                            {
                                version = Some(dv.trim().to_string());
                                break;
                            }
                        }
                    }
                    if version.is_some() {
                        break;
                    }
                }
            }
        }

        // Fallback via ProgramFiles env var (portable, zero hardcoded drives)
        if exe_path.is_none()
            && let Ok(pf) = std::env::var("ProgramFiles")
        {
            let cand = PathBuf::from(pf)
                .join("Electronic Arts")
                .join("EA Desktop")
                .join("EA Desktop")
                .join("EADesktop.exe");
            if cand.is_file() {
                exe_path = Some(cand);
                sources.push("env:%ProgramFiles%\\Electronic Arts\\EA Desktop".into());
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
                "EA App detectado (somente jogos instalados no disco; sem API pública oficial de biblioteca)".into()
            } else {
                "EA App não encontrado".into()
            }),
        }
    }

    fn collect_registry_hints(&self) -> Vec<EaRegistryGameHint> {
        if let Some(ref ov) = self.override_env {
            return ov.registry_games.clone();
        }

        let mut hints = Vec::new();
        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            for (base, flags) in [
                ("SOFTWARE\\Origin Games", KEY_READ | KEY_WOW64_64KEY),
                ("SOFTWARE\\Origin Games", KEY_READ | KEY_WOW64_32KEY),
                ("SOFTWARE\\EA Games", KEY_READ | KEY_WOW64_64KEY),
                ("SOFTWARE\\EA Games", KEY_READ | KEY_WOW64_32KEY),
            ] {
                if let Ok(root) = hklm.open_subkey_with_flags(base, flags) {
                    for sub_name in root.enum_keys().flatten() {
                        if let Ok(sk) = root.open_subkey_with_flags(&sub_name, flags) {
                            let dir_opt = sk
                                .get_value::<String, _>("Install Dir")
                                .or_else(|_| sk.get_value::<String, _>("InstallDir"))
                                .or_else(|_| sk.get_value::<String, _>("InstallPath"))
                                .ok()
                                .map(|s| s.trim().trim_matches('"').to_string())
                                .filter(|s| !s.is_empty());
                            let Some(raw_dir) = dir_opt else {
                                continue;
                            };
                            let install_dir = PathBuf::from(&raw_dir);
                            if !install_dir.is_dir() {
                                continue;
                            }
                            let display_name = sk
                                .get_value::<String, _>("DisplayName")
                                .ok()
                                .map(|s| s.trim().to_string())
                                .filter(|s| !s.is_empty())
                                .unwrap_or_else(|| sub_name.clone());
                            hints.push(EaRegistryGameHint {
                                external_id: sub_name,
                                display_name,
                                install_dir,
                            });
                        }
                    }
                }
            }

            // Uninstall entries published by Electronic Arts whose folder contains __Installer\installerdata.xml
            for flags in [KEY_READ | KEY_WOW64_64KEY, KEY_READ | KEY_WOW64_32KEY] {
                if let Ok(uninst) = hklm.open_subkey_with_flags(
                    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
                    flags,
                ) {
                    for sub_name in uninst.enum_keys().flatten() {
                        let Ok(sk) = uninst.open_subkey_with_flags(&sub_name, flags) else {
                            continue;
                        };
                        let pub_name = sk.get_value::<String, _>("Publisher").unwrap_or_default();
                        if !pub_name.to_ascii_lowercase().contains("electronic arts") {
                            continue;
                        }
                        let display_name = sk
                            .get_value::<String, _>("DisplayName")
                            .unwrap_or_default()
                            .trim()
                            .to_string();
                        if display_name.is_empty() || is_ea_runtime_or_client(&display_name) {
                            continue;
                        }
                        let loc = sk
                            .get_value::<String, _>("InstallLocation")
                            .unwrap_or_default()
                            .trim()
                            .trim_matches('"')
                            .to_string();
                        if loc.is_empty() {
                            continue;
                        }
                        let install_dir = PathBuf::from(&loc);
                        if install_dir
                            .join("__Installer")
                            .join("installerdata.xml")
                            .is_file()
                        {
                            hints.push(EaRegistryGameHint {
                                external_id: sub_name,
                                display_name,
                                install_dir,
                            });
                        }
                    }
                }
            }
        }
        hints
    }

    fn resolve_local_content_dir(&self) -> Option<PathBuf> {
        if let Some(ref ov) = self.override_env {
            return ov.local_content_dir.clone();
        }
        std::env::var("PROGRAMDATA")
            .ok()
            .map(|pd| PathBuf::from(pd).join("Origin").join("LocalContent"))
            .filter(|p| p.is_dir())
    }
}

#[async_trait]
impl GameProvider for EaProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "ea".into(),
            display_name: "EA App".into(),
            category: ProviderCategory::Publisher,
            adapter_version: "0.1.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("Registro EA Desktop (64/32-bit), protocolo origin2:// e EADesktop.exe".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Partial,
                    notes: Some("Leitura somente leitura de Origin Games/Uninstall + LocalContent (.mfst) e __Installer\\installerdata.xml com verificação real no disco".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::Partial,
                    notes: Some("Biblioteca adquirida EA lida localmente via cache offline sincronizado (galaxy-2.0.db origin_*, quando presente), com capas locais WebCache e horas jogadas".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Partial,
                    notes: Some("Inicialização via protocolo origin2://game/launch ou executável validado".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::CrossDependencies,
                    status: CapabilityStatus::Supported,
                    notes: Some("Detecção de dependência EA App em instalações Steam/Epic via __Installer e marcadores EA".into()),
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
                provider: "ea".into(),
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
                provider: "ea".into(),
            });
        }

        let mut results = Vec::new();
        let mut seen_paths = HashSet::new();
        let mut seen_ids = HashSet::new();

        // 1. Origin/EA LocalContent .mfst files (only when dipinstallpath exists on disk)
        if let Some(lc_dir) = self.resolve_local_content_dir()
            && let Ok(entries) = std::fs::read_dir(&lc_dir)
        {
            for dir_entry in entries.flatten() {
                if ctx.cancel.is_cancelled() {
                    return Err(ProviderError::Cancelled {
                        provider: "ea".into(),
                    });
                }
                let sub = dir_entry.path();
                if !sub.is_dir() {
                    continue;
                }
                let Ok(files) = std::fs::read_dir(&sub) else {
                    continue;
                };
                for f in files.flatten() {
                    let path = f.path();
                    if path.extension().and_then(|e| e.to_str()) != Some("mfst") {
                        continue;
                    }
                    let Ok(raw) = std::fs::read_to_string(&path) else {
                        continue;
                    };
                    let Some((content_id, install_dir)) = parse_origin_mfst(&raw) else {
                        continue;
                    };
                    if !install_dir.is_dir() || is_storefront_managed_path(&install_dir) {
                        continue;
                    }
                    let folder_name = sub
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or(&content_id);
                    if let Some(item) = build_ea_installation(
                        &content_id,
                        folder_name,
                        &install_dir,
                        &format!("ea_mfst:{}", path.display()),
                        &mut seen_paths,
                        &mut seen_ids,
                    ) {
                        results.push(item);
                    }
                }
            }
        }

        // 2. Validated registry entries (Origin Games / EA Games / EA Uninstall)
        for hint in self.collect_registry_hints() {
            if ctx.cancel.is_cancelled() {
                return Err(ProviderError::Cancelled {
                    provider: "ea".into(),
                });
            }
            if !hint.install_dir.is_dir() || is_storefront_managed_path(&hint.install_dir) {
                continue;
            }
            if let Some(item) = build_ea_installation(
                &hint.external_id,
                &hint.display_name,
                &hint.install_dir,
                "ea_registry",
                &mut seen_paths,
                &mut seen_ids,
            ) {
                results.push(item);
            }
        }

        // 3. Owned EA library cached locally (origin_* in galaxy-2.0.db when present on machine)
        //    Enriches installed games with playtime/covers/metadata and adds owned-uninstalled games without duplicates.
        let galaxy_paths = if let Some(ref ov) = self.override_env {
            ov.galaxy_db_path
                .as_ref()
                .map(|db| (db.clone(), ov.galaxy_webcache_root.clone()))
        } else {
            default_galaxy_db_paths()
        };

        if let Some((db_path, wc_root)) = galaxy_paths
            && let Ok(cached_games) =
                read_galaxy_platform_entries("origin", &db_path, wc_root.as_deref(), &ctx.cancel)
                    .await
        {
            let mut seen_norm_titles: HashSet<String> = results
                .iter()
                .map(|r| normalize_dedup_title(&r.title))
                .collect();

            for cg in cached_games {
                if ctx.cancel.is_cancelled() {
                    return Err(ProviderError::Cancelled {
                        provider: "ea".into(),
                    });
                }
                // Skip Steam-linked origin mirrors (e.g. `OFB-EAST:109552299@steam`) to avoid duplicating Steam titles
                if cg.external_id.to_ascii_lowercase().ends_with("@steam") {
                    continue;
                }

                let norm_title = normalize_dedup_title(&cg.title);
                // If this game is already discovered as installed on disk, enrich it in-place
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

                let protocol_uri = format!("origin2://game/launch?offerIds={}", cg.external_id);
                let target_value = if validate_launcher_uri(&protocol_uri).is_ok() {
                    protocol_uri
                } else {
                    String::new()
                };

                results.push(DiscoveredInstallation {
                    provider_id: "ea".into(),
                    external_id: cg.external_id.clone(),
                    title: cg.title,
                    game_kind: GameKind::LauncherDependent,
                    commercial_origin: Some("ea".into()),
                    entitlement_type: EntitlementType::OwnedPermanent,
                    install_path: String::new(),
                    volume_root: None,
                    size_bytes: None,
                    install_state: InstallState::Uninstalled,
                    discovery_source: "ea_galaxy_cache:origin".into(),
                    cover_local_path: cg.cover_local_path,
                    banner_local_path: cg.banner_local_path,
                    icon_local_path: cg.icon_local_path,
                    description: cg.description,
                    developer: cg.developer,
                    publisher: cg.publisher.or_else(|| Some("Electronic Arts".into())),
                    release_date: cg.release_date,
                    genres: cg.genres,
                    playtime_seconds: cg.playtime_seconds,
                    cross_platform_aliases: cg.cross_platform_aliases,
                    last_played_at: cg.last_played_at,
                    launch_target: DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::ProtocolUri,
                        target_value,
                        working_dir: None,
                        allowed_args: vec![],
                        monitor_process_name: None,
                    },
                    source_metadata_json: serde_json::json!({
                        "content_id": cg.external_id,
                        "library_source": "galaxy_local_cache_origin",
                    })
                    .to_string(),
                });
            }
        }

        Ok(OperationOutcome::Supported(results))
    }
}

fn build_ea_installation(
    raw_id: &str,
    fallback_title: &str,
    install_dir: &Path,
    discovery_source: &str,
    seen_paths: &mut HashSet<String>,
    seen_ids: &mut HashSet<String>,
) -> Option<DiscoveredInstallation> {
    let inst_data = read_ea_installerdata(install_dir);
    let has_installer_xml = inst_data.is_some();
    let inst_data = inst_data.unwrap_or_default();

    // Guard against stale leftover folders: require either __Installer\installerdata.xml or an executable in the directory
    let resolved_exe = inst_data
        .launch_exe_rel
        .as_deref()
        .map(|rel| install_dir.join(rel.trim_start_matches(['\\', '/'])))
        .filter(|p| p.is_file())
        .or_else(|| find_primary_exe_in_dir(install_dir));

    if !has_installer_xml && resolved_exe.is_none() {
        return None;
    }

    let install_path = install_dir.to_string_lossy().to_string();
    let norm_path = normalize_windows_path(&install_path);
    if !seen_paths.insert(norm_path) {
        return None;
    }

    let content_id = inst_data
        .content_id
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| raw_id.trim().to_string());
    if content_id.is_empty() || !seen_ids.insert(content_id.to_ascii_lowercase()) {
        return None;
    }

    let title = inst_data
        .display_name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| fallback_title.trim().to_string());

    let protocol_uri = format!("origin2://game/launch?offerIds={content_id}");
    let launch_target = if validate_launcher_uri(&protocol_uri).is_ok() {
        DiscoveredLaunchTarget {
            target_kind: LaunchTargetKind::ProtocolUri,
            target_value: protocol_uri,
            working_dir: Some(install_path.clone()),
            allowed_args: vec![],
            monitor_process_name: resolved_exe
                .as_ref()
                .and_then(|p| p.file_name())
                .and_then(|n| n.to_str())
                .map(str::to_string),
        }
    } else if let Some(ref exe) = resolved_exe
        && validate_executable_path(&exe.to_string_lossy()).is_ok()
    {
        DiscoveredLaunchTarget {
            target_kind: LaunchTargetKind::ValidatedExecutable,
            target_value: exe.to_string_lossy().to_string(),
            working_dir: Some(install_path.clone()),
            allowed_args: vec![],
            monitor_process_name: exe.file_name().and_then(|n| n.to_str()).map(str::to_string),
        }
    } else {
        return None;
    };

    Some(DiscoveredInstallation {
        provider_id: "ea".into(),
        external_id: content_id.clone(),
        title,
        game_kind: GameKind::LauncherDependent,
        commercial_origin: Some("ea".into()),
        entitlement_type: EntitlementType::Unknown,
        volume_root: extract_volume_root(&install_path),
        install_path,
        size_bytes: None,
        install_state: InstallState::Installed,
        discovery_source: discovery_source.into(),
        cover_local_path: None,
        banner_local_path: None,
        icon_local_path: None,
        description: None,
        developer: None,
        publisher: Some("Electronic Arts".into()),
        release_date: None,
        genres: vec![],
        playtime_seconds: None,
        cross_platform_aliases: vec![],
        last_played_at: None,
        launch_target,
        source_metadata_json: serde_json::json!({
            "content_id": content_id,
            "has_installer_xml": has_installer_xml,
        })
        .to_string(),
    })
}

/// Parses URL-encoded query fields from an Origin/EA `.mfst` manifest file.
pub fn parse_origin_mfst(contents: &str) -> Option<(String, PathBuf)> {
    let query = contents.trim().trim_start_matches('?');
    let mut id: Option<String> = None;
    let mut install_path: Option<String> = None;
    let mut state: Option<String> = None;

    for pair in query.split('&') {
        let Some((k, v)) = pair.split_once('=') else {
            continue;
        };
        let key_lc = k.trim().to_ascii_lowercase();
        let decoded = percent_decode(v.trim());
        match key_lc.as_str() {
            "id" => {
                if !decoded.is_empty() {
                    id = Some(decoded);
                }
            }
            "dipinstallpath" => {
                if !decoded.is_empty() {
                    install_path = Some(decoded);
                }
            }
            "currentstate" => {
                state = Some(decoded);
            }
            _ => {}
        }
    }

    if let Some(ref st) = state
        && st.eq_ignore_ascii_case("kUninstalled")
    {
        return None;
    }

    Some((id?, PathBuf::from(install_path?)))
}

fn read_ea_installerdata(install_dir: &Path) -> Option<EaInstallerData> {
    let xml_path = install_dir.join("__Installer").join("installerdata.xml");
    if !xml_path.is_file() {
        return None;
    }
    let meta = std::fs::metadata(&xml_path).ok()?;
    if meta.len() > 2 * 1024 * 1024 {
        return None;
    }
    let xml = std::fs::read_to_string(&xml_path).ok()?;
    Some(parse_ea_installerdata_xml(&xml))
}

/// Lightweight, allocation-safe XML extractor for EA `__Installer\installerdata.xml`.
pub fn parse_ea_installerdata_xml(xml: &str) -> EaInstallerData {
    let content_id = extract_xml_tag_text(xml, "contentID");
    let display_name =
        extract_xml_tag_text(xml, "gameTitle").or_else(|| extract_xml_tag_text(xml, "displayName"));
    let launch_exe_rel = extract_xml_tag_text(xml, "filePath").map(|raw| {
        // EA installerdata often wraps install root as `[HKEY_LOCAL_MACHINE\...\Install Dir]game.exe`
        if let Some(idx) = raw.rfind(']') {
            raw[idx + 1..].trim().to_string()
        } else {
            raw
        }
    });

    EaInstallerData {
        content_id,
        display_name,
        launch_exe_rel,
    }
}

fn extract_xml_tag_text(xml: &str, tag: &str) -> Option<String> {
    let open_prefix = format!("<{tag}");
    let close_tag = format!("</{tag}>");
    let mut search_from = 0usize;

    while let Some(rel_start) = xml[search_from..].find(&open_prefix) {
        let start = search_from + rel_start;
        let after_name = start + open_prefix.len();
        let next_byte = xml.as_bytes().get(after_name).copied();
        if !matches!(next_byte, Some(b'>' | b' ' | b'\t' | b'\r' | b'\n')) {
            search_from = after_name;
            continue;
        }
        let Some(gt_rel) = xml[after_name..].find('>') else {
            break;
        };
        let content_start = after_name + gt_rel + 1;
        let Some(end_rel) = xml[content_start..].find(&close_tag) else {
            break;
        };
        let raw = xml[content_start..content_start + end_rel].trim();
        if !raw.is_empty() && !raw.contains('<') {
            return Some(decode_basic_xml_entities(raw));
        }
        search_from = content_start + end_rel + close_tag.len();
    }
    None
}

fn decode_basic_xml_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2]))
        {
            out.push((hi << 4) | lo);
            i += 3;
            continue;
        }
        if bytes[i] == b'+' {
            out.push(b' ');
        } else {
            out.push(bytes[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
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

#[cfg(windows)]
fn is_ea_runtime_or_client(name: &str) -> bool {
    let lc = name.to_ascii_lowercase();
    lc == "ea app"
        || lc == "origin"
        || lc.contains("ea anticheat")
        || lc.contains("ea javelin")
        || lc.contains("redistributable")
}

fn is_storefront_managed_path(path: &Path) -> bool {
    let lc = path.to_string_lossy().to_ascii_lowercase();
    lc.contains("\\steamapps\\common\\") || lc.contains("/steamapps/common/")
}

fn find_primary_exe_in_dir(dir: &Path) -> Option<PathBuf> {
    let entries = std::fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let Some(name) = p.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let lc = name.to_ascii_lowercase();
        if lc.ends_with(".exe")
            && !lc.contains("unins")
            && !lc.contains("crash")
            && !lc.contains("cleanup")
            && !lc.contains("touchup")
            && !lc.contains("redist")
        {
            return Some(p);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;
    use tokio_util::sync::CancellationToken;

    use super::*;

    #[tokio::test]
    async fn discovers_ea_game_from_mfst_and_installerdata_while_ignoring_stale_and_steam_paths()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let ea_exe = tmp.path().join("EADesktop.exe");
        std::fs::write(&ea_exe, b"MZ")?;

        // Real standalone EA game
        let game_dir = tmp.path().join("EA Games").join("Titanfall2");
        std::fs::create_dir_all(game_dir.join("__Installer"))?;
        std::fs::write(game_dir.join("Titanfall2.exe"), b"MZ")?;
        std::fs::write(
            game_dir.join("__Installer").join("installerdata.xml"),
            r#"<DiPManifest>
                <contentIDs><contentID>Origin.OFR.50.0001452</contentID></contentIDs>
                <gameTitles><gameTitle locale="pt_BR">Titanfall 2</gameTitle></gameTitles>
                <runtime><launcher><filePath>[HKEY_LOCAL_MACHINE\SOFTWARE\Respawn\Titanfall2\Install Dir]Titanfall2.exe</filePath></launcher></runtime>
            </DiPManifest>"#,
        )?;

        let lc_dir = tmp.path().join("LocalContent");
        std::fs::create_dir_all(lc_dir.join("Titanfall2"))?;
        let encoded_path = game_dir
            .to_string_lossy()
            .replace('\\', "%5C")
            .replace(':', "%3A")
            .replace(' ', "%20");
        std::fs::write(
            lc_dir.join("Titanfall2").join("Origin.OFR.50.0001452.mfst"),
            format!(
                "?id=Origin.OFR.50.0001452&currentstate=kReadyToStart&dipinstallpath={encoded_path}"
            ),
        )?;

        // Steam-managed EA game (must NOT duplicate as standalone EA game)
        let steam_ea_dir = tmp
            .path()
            .join("steamapps")
            .join("common")
            .join("Jedi Fallen Order");
        std::fs::create_dir_all(steam_ea_dir.join("__Installer"))?;
        std::fs::write(steam_ea_dir.join("SwGame.exe"), b"MZ")?;
        std::fs::write(
            steam_ea_dir.join("__Installer").join("installerdata.xml"),
            "<DiPManifest><contentIDs><contentID>123456</contentID></contentIDs></DiPManifest>",
        )?;

        let provider = EaProvider::with_override_for_tests(EaEnvironmentOverride {
            exe_path: Some(ea_exe),
            version: Some("13.735.2.6250".into()),
            local_content_dir: Some(lc_dir),
            registry_games: vec![
                EaRegistryGameHint {
                    external_id: "999999".into(),
                    display_name: "Uninstalled Stale Game".into(),
                    install_dir: tmp.path().join("DoesNotExist"),
                },
                EaRegistryGameHint {
                    external_id: "123456".into(),
                    display_name: "STAR WARS Jedi: Fallen Order".into(),
                    install_dir: steam_ea_dir,
                },
            ],
            galaxy_db_path: None,
            galaxy_webcache_root: None,
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let det = provider.detect_client(&ctx).await?;
        assert!(det.detected);
        assert_eq!(det.version.as_deref(), Some("13.735.2.6250"));

        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("expected supported EA outcome".into());
        };
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "Titanfall 2");
        assert_eq!(items[0].external_id, "Origin.OFR.50.0001452");
        assert_eq!(
            items[0].launch_target.target_value,
            "origin2://game/launch?offerIds=Origin.OFR.50.0001452"
        );
        Ok(())
    }
}
