use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use nexus_domain::{
    CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, validate_launcher_uri,
};
use serde::{Deserialize, Serialize};

use crate::pe_version::read_pe_version_info;
use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Synthetic test environment override for Battle.net adapter.
#[derive(Debug, Clone, Default)]
pub struct BattlenetEnvironmentOverride {
    pub exe_path: Option<PathBuf>,
    pub version: Option<String>,
    pub product_db_path: Option<PathBuf>,
    pub config_path: Option<PathBuf>,
}

/// Decoded product entry from Blizzard's `C:\ProgramData\Battle.net\Agent\product.db` protobuf.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BattlenetProductInstall {
    pub uid: String,
    pub product_code: String,
    pub install_path: Option<String>,
    pub play_region: Option<String>,
    pub language: Option<String>,
    pub flavor_dir: Option<String>,
    pub version: Option<String>,
    pub family: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BattlenetFlavorInfo {
    pub code: String,
    pub edition_name: String,
    pub folder: Option<String>,
    pub version: Option<String>,
    pub branch: Option<String>,
    pub region: Option<String>,
    pub language: Option<String>,
    pub executable: Option<String>,
}

#[derive(Debug, Clone)]
struct ProductCatalogMeta {
    family_id: &'static str,
    canonical_title: &'static str,
    edition_name: &'static str,
    launch_code: &'static str,
    default_exe: Option<&'static str>,
}

#[derive(Debug, Default, Deserialize)]
struct BattlenetConfigFile {
    #[serde(rename = "Games", default)]
    games: HashMap<String, BattlenetConfigGameEntry>,
}

#[derive(Debug, Default, Deserialize)]
struct BattlenetConfigGameEntry {
    #[serde(rename = "LastPlayed")]
    last_played: Option<String>,
    #[serde(rename = "LastActioned")]
    last_actioned: Option<String>,
    #[serde(rename = "ServerUid")]
    server_uid: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct BuildInfoRow {
    pub branch: Option<String>,
    pub active: bool,
    pub version: Option<String>,
    pub product: Option<String>,
}

/// Read-only adapter for Battle.net (`product.db` protobuf + `Battle.net.config` + `.build.info` + `.flavor.info`).
/// Strictly ignores `SavedAccountNames`, `Client` session keys, and authentication tokens.
#[derive(Debug, Default)]
pub struct BattlenetProvider {
    override_env: Option<BattlenetEnvironmentOverride>,
}

impl BattlenetProvider {
    pub fn new() -> Self {
        Self { override_env: None }
    }

    pub fn with_override_for_tests(env: BattlenetEnvironmentOverride) -> Self {
        Self {
            override_env: Some(env),
        }
    }

    fn resolve_product_db_path(&self) -> Option<PathBuf> {
        if let Some(ref ov) = self.override_env {
            return ov.product_db_path.clone();
        }
        std::env::var("PROGRAMDATA")
            .ok()
            .map(|pd| {
                PathBuf::from(pd)
                    .join("Battle.net")
                    .join("Agent")
                    .join("product.db")
            })
            .filter(|p| p.is_file())
    }

    fn resolve_config_path(&self) -> Option<PathBuf> {
        if let Some(ref ov) = self.override_env {
            return ov.config_path.clone();
        }
        std::env::var("APPDATA")
            .ok()
            .map(|ad| {
                PathBuf::from(ad)
                    .join("Battle.net")
                    .join("Battle.net.config")
            })
            .filter(|p| p.is_file())
    }

    fn resolve_client(&self) -> ClientDetection {
        if let Some(ref ov) = self.override_env {
            let detected = ov.exe_path.as_ref().is_some_and(|p| p.is_file())
                || ov.product_db_path.as_ref().is_some_and(|p| p.is_file());
            let mut version = ov.version.clone();
            if version.is_none()
                && let Some(ref pdb) = ov.product_db_path
                && let Ok(bytes) = std::fs::read(pdb)
            {
                version = parse_product_db(&bytes)
                    .into_iter()
                    .find(|p| p.uid == "battle.net" || p.product_code == "bna")
                    .and_then(|p| p.version);
            }
            return ClientDetection {
                detected,
                exe_path: ov
                    .exe_path
                    .as_ref()
                    .filter(|p| p.is_file())
                    .map(|p| p.to_string_lossy().to_string()),
                version,
                detection_source: detected.then(|| "test_override".into()),
                notes: Some(if detected {
                    "Battle.net detectado (fixture de teste)".into()
                } else {
                    "Battle.net não encontrado".into()
                }),
            };
        }

        let mut exe_path: Option<PathBuf> = None;
        let mut version: Option<String> = None;
        let mut sources: Vec<String> = Vec::new();

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{
                HKEY_CLASSES_ROOT, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
            };

            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            for (label, flags) in [
                ("HKLM32\\Uninstall\\Battle.net", KEY_READ | KEY_WOW64_32KEY),
                ("HKLM64\\Uninstall\\Battle.net", KEY_READ | KEY_WOW64_64KEY),
            ] {
                if let Ok(sk) = hklm.open_subkey_with_flags(
                    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Battle.net",
                    flags,
                ) {
                    if let Ok(loc) = sk.get_value::<String, _>("InstallLocation") {
                        let cand =
                            PathBuf::from(loc.trim().trim_matches('"')).join("Battle.net.exe");
                        if cand.is_file() {
                            if exe_path.is_none() {
                                exe_path = Some(cand);
                            }
                            if !sources.iter().any(|s| s == label) {
                                sources.push(label.to_string());
                            }
                        }
                    }
                    if version.is_none()
                        && let Ok(dv) = sk.get_value::<String, _>("DisplayVersion")
                        && !dv.trim().is_empty()
                    {
                        version = Some(dv.trim().to_string());
                    }
                }
            }

            let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
            if let Ok(cmd_key) =
                hkcr.open_subkey_with_flags("battlenet\\shell\\open\\command", KEY_READ)
                && let Ok(cmd) = cmd_key.get_value::<String, _>("")
                && let Some(p) = extract_exe_from_command(&cmd)
                && p.is_file()
            {
                if exe_path.is_none() {
                    exe_path = Some(p);
                }
                sources.push("protocol:battlenet://".into());
            }
        }

        // Check product.db for exact client version (e.g. `2.53.8.17986`) and install path
        if let Some(pdb_path) = self.resolve_product_db_path()
            && let Ok(bytes) = std::fs::read(&pdb_path)
        {
            let products = parse_product_db(&bytes);
            if let Some(bna) = products
                .into_iter()
                .find(|p| p.uid == "battle.net" || p.product_code == "bna")
            {
                if version.is_none() && bna.version.is_some() {
                    version = bna.version;
                }
                if exe_path.is_none()
                    && let Some(ref dir) = bna.install_path
                {
                    let cand = PathBuf::from(dir.replace('/', "\\")).join("Battle.net.exe");
                    if cand.is_file() {
                        exe_path = Some(cand);
                    }
                }
                sources.push("file:%PROGRAMDATA%\\Battle.net\\Agent\\product.db".into());
            }
        }

        if exe_path.is_none()
            && let Ok(pf86) = std::env::var("ProgramFiles(x86)")
        {
            let cand = PathBuf::from(pf86)
                .join("Battle.net")
                .join("Battle.net.exe");
            if cand.is_file() {
                exe_path = Some(cand);
                sources.push("env:%ProgramFiles(x86)%\\Battle.net".into());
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
                "Battle.net detectado (product.db + Battle.net.config + .build.info/.flavor.info)"
                    .into()
            } else {
                "Battle.net não encontrado".into()
            }),
        }
    }
}

#[async_trait]
impl GameProvider for BattlenetProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "battlenet".into(),
            display_name: "Battle.net".into(),
            category: ProviderCategory::Publisher,
            adapter_version: "0.1.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("Uninstall\\Battle.net, protocolo battlenet:// e product.db".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some("Parser protobuf em Rust puro de product.db + Battle.net.config + .build.info/.flavor.info com modelagem de flavors/edições".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::Unsupported,
                    notes: Some("Battle.net não expõe endpoint universal público de biblioteca não instalada".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some("Inicialização autorizada via protocolo battlenet://<product_code>".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Metadata,
                    status: CapabilityStatus::Partial,
                    notes: Some("Versão, branch, região, idioma, flavors/edições locais e último acesso via Battle.net.config".into()),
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
                provider: "battlenet".into(),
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
                provider: "battlenet".into(),
            });
        }

        let Some(pdb_path) = self.resolve_product_db_path() else {
            return Ok(OperationOutcome::Supported(Vec::new()));
        };

        let bytes = std::fs::read(&pdb_path).map_err(|source| ProviderError::Io {
            provider: "battlenet".into(),
            source,
        })?;
        let products = parse_product_db(&bytes);

        let config: BattlenetConfigFile = self
            .resolve_config_path()
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();

        // Group installed flavors under their canonical Blizzard game family (e.g. `wowf` + `wow` -> `wow`)
        // so multiple World of Warcraft flavors become `game_editions` under one canonical game without duplicates.
        struct GroupedGame {
            family_id: String,
            canonical_title: String,
            launch_code: String,
            install_dir: PathBuf,
            monitor_exe: Option<String>,
            last_played_at: Option<DateTime<Utc>>,
            flavors: Vec<BattlenetFlavorInfo>,
            editions_json: Vec<serde_json::Value>,
        }

        let mut grouped: BTreeMap<String, GroupedGame> = BTreeMap::new();

        for prod in products {
            if ctx.cancel.is_cancelled() {
                return Err(ProviderError::Cancelled {
                    provider: "battlenet".into(),
                });
            }
            if is_internal_battlenet_component(&prod.uid, &prod.product_code) {
                continue;
            }
            let Some(raw_install_path) = prod.install_path.as_deref() else {
                continue;
            };
            let install_dir = PathBuf::from(raw_install_path.replace('/', "\\"));
            if !install_dir.is_dir() {
                continue;
            }

            let code_key = if !prod.uid.is_empty() {
                prod.uid.as_str()
            } else {
                prod.product_code.as_str()
            };
            let meta = resolve_catalog_meta(code_key, prod.family.as_deref());

            // Enrich from `.build.info` and `<flavor_dir>\.flavor.info` on disk
            let build_rows = read_build_info(&install_dir);
            let matching_build = build_rows
                .iter()
                .find(|r| {
                    r.product
                        .as_deref()
                        .is_some_and(|p| p.eq_ignore_ascii_case(code_key))
                })
                .or_else(|| build_rows.iter().find(|r| r.active))
                .or_else(|| build_rows.first());

            let flavor_dir = prod
                .flavor_dir
                .clone()
                .or_else(|| detect_flavor_subdir_on_disk(&install_dir, code_key));

            let disk_flavor_code = flavor_dir
                .as_deref()
                .and_then(|fd| read_flavor_info(&install_dir.join(fd)));

            let effective_code = disk_flavor_code.as_deref().unwrap_or(code_key).to_string();

            let flavor_exe =
                find_flavor_executable(&install_dir, flavor_dir.as_deref(), meta.default_exe);

            // Last played timestamp from Battle.net.config (Games.<uid>.LastPlayed)
            let last_played = config
                .games
                .get(code_key)
                .or_else(|| {
                    config.games.values().find(|g| {
                        g.server_uid
                            .as_deref()
                            .is_some_and(|s| s.eq_ignore_ascii_case(code_key))
                    })
                })
                .and_then(|g| g.last_played.as_deref().or(g.last_actioned.as_deref()))
                .and_then(|ts_str| ts_str.trim().parse::<i64>().ok())
                .filter(|&ts| ts > 0)
                .and_then(|ts| DateTime::<Utc>::from_timestamp(ts, 0));

            let version = prod
                .version
                .clone()
                .or_else(|| matching_build.and_then(|b| b.version.clone()));
            let branch = matching_build.and_then(|b| b.branch.clone());

            let edition_name = if let Some(ref fd) = flavor_dir {
                format!("{} ({fd})", meta.edition_name)
            } else {
                meta.edition_name.to_string()
            };

            let flavor_info = BattlenetFlavorInfo {
                code: effective_code.clone(),
                edition_name: edition_name.clone(),
                folder: flavor_dir,
                version,
                branch,
                region: prod.play_region.clone(),
                language: prod.language.clone(),
                executable: flavor_exe.clone(),
            };

            let entry = grouped
                .entry(meta.family_id.to_string())
                .or_insert_with(|| GroupedGame {
                    family_id: meta.family_id.to_string(),
                    canonical_title: meta.canonical_title.to_string(),
                    launch_code: meta.launch_code.to_string(),
                    install_dir: install_dir.clone(),
                    monitor_exe: flavor_exe.clone(),
                    last_played_at: last_played,
                    flavors: Vec::new(),
                    editions_json: Vec::new(),
                });

            if entry.monitor_exe.is_none() {
                entry.monitor_exe = flavor_exe;
            }
            if let Some(lp) = last_played
                && entry.last_played_at.is_none_or(|cur| lp > cur)
            {
                entry.last_played_at = Some(lp);
            }
            if !entry
                .flavors
                .iter()
                .any(|f| f.code.eq_ignore_ascii_case(&flavor_info.code))
            {
                entry.editions_json.push(serde_json::json!({
                    "code": flavor_info.code,
                    "name": flavor_info.edition_name,
                }));
                entry.flavors.push(flavor_info);
            }
        }

        let mut results = Vec::with_capacity(grouped.len());
        for (_, g) in grouped {
            let uri = format!("battlenet://{}", g.launch_code);
            if validate_launcher_uri(&uri).is_err() {
                continue;
            }
            let install_path = g.install_dir.to_string_lossy().to_string();
            let size_bytes = compute_dir_size_bytes(&g.install_dir);

            let meta_json = serde_json::json!({
                "family": g.family_id,
                "launch_code": g.launch_code,
                "flavors": g.flavors,
                "editions": g.editions_json,
            })
            .to_string();

            results.push(DiscoveredInstallation {
                provider_id: "battlenet".into(),
                external_id: g.family_id.clone(),
                title: g.canonical_title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("battlenet".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                volume_root: extract_volume_root(&install_path),
                install_path,
                size_bytes: (size_bytes > 0).then_some(size_bytes as i64),
                install_state: InstallState::Installed,
                discovery_source: format!("battlenet_product_db:{}", g.family_id),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description: None,
                developer: Some("Blizzard Entertainment".into()),
                publisher: Some("Blizzard Entertainment".into()),
                release_date: None,
                genres: vec![],
                playtime_seconds: None,
                cross_platform_aliases: vec![],
                last_played_at: g.last_played_at,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value: uri,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: g.monitor_exe,
                },
                source_metadata_json: meta_json,
            });
        }

        Ok(OperationOutcome::Supported(results))
    }
}

/// Pure safe Rust protobuf decoder for Blizzard's `product.db` (`Database.product_install[]`).
pub fn parse_product_db(data: &[u8]) -> Vec<BattlenetProductInstall> {
    let mut products = Vec::new();
    let mut i = 0usize;

    while i < data.len() {
        let Some((tag, next_i)) = read_varint(data, i) else {
            break;
        };
        i = next_i;
        let wire = tag & 7;
        let field = tag >> 3;
        match wire {
            2 => {
                let Some((len, body_start)) = read_varint(data, i) else {
                    break;
                };
                let body_end = body_start.saturating_add(len as usize);
                if body_end > data.len() {
                    break;
                }
                if field == 1
                    && let Some(prod) = parse_product_install_msg(&data[body_start..body_end])
                {
                    products.push(prod);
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

    products
}

fn parse_product_install_msg(buf: &[u8]) -> Option<BattlenetProductInstall> {
    let mut out = BattlenetProductInstall::default();
    let mut i = 0usize;

    while i < buf.len() {
        let (tag, next_i) = read_varint(buf, i)?;
        i = next_i;
        let wire = tag & 7;
        let field = tag >> 3;
        match wire {
            2 => {
                let (len, start) = read_varint(buf, i)?;
                let end = start.saturating_add(len as usize);
                if end > buf.len() {
                    break;
                }
                let slice = &buf[start..end];
                match field {
                    1 => {
                        if let Ok(s) = std::str::from_utf8(slice) {
                            out.uid = s.trim().to_string();
                        }
                    }
                    2 => {
                        if let Ok(s) = std::str::from_utf8(slice) {
                            out.product_code = s.trim().to_string();
                        }
                    }
                    3 => parse_settings_msg(slice, &mut out),
                    4 => parse_cached_state_msg(slice, &mut out),
                    6 => {
                        if let Ok(s) = std::str::from_utf8(slice)
                            && !s.trim().is_empty()
                        {
                            out.family = Some(s.trim().to_string());
                        }
                    }
                    _ => {}
                }
                i = end;
            }
            0 => {
                let (_, next_i) = read_varint(buf, i)?;
                i = next_i;
            }
            1 => i = i.saturating_add(8),
            5 => i = i.saturating_add(4),
            _ => break,
        }
    }

    (!out.uid.is_empty() || !out.product_code.is_empty()).then_some(out)
}

fn parse_settings_msg(buf: &[u8], out: &mut BattlenetProductInstall) {
    let mut i = 0usize;
    while i < buf.len() {
        let Some((tag, next_i)) = read_varint(buf, i) else {
            break;
        };
        i = next_i;
        let wire = tag & 7;
        let field = tag >> 3;
        match wire {
            2 => {
                let Some((len, start)) = read_varint(buf, i) else {
                    break;
                };
                let end = start.saturating_add(len as usize);
                if end > buf.len() {
                    break;
                }
                if let Ok(s) = std::str::from_utf8(&buf[start..end])
                    && !s.trim().is_empty()
                {
                    match field {
                        1 => out.install_path = Some(s.trim().to_string()),
                        2 => out.play_region = Some(s.trim().to_string()),
                        6 => out.language = Some(s.trim().to_string()),
                        13 => out.flavor_dir = Some(s.trim().to_string()),
                        _ => {}
                    }
                }
                i = end;
            }
            0 => {
                let Some((_, next_i)) = read_varint(buf, i) else {
                    break;
                };
                i = next_i;
            }
            1 => i = i.saturating_add(8),
            5 => i = i.saturating_add(4),
            _ => break,
        }
    }
}

fn parse_cached_state_msg(buf: &[u8], out: &mut BattlenetProductInstall) {
    let mut i = 0usize;
    while i < buf.len() {
        let Some((tag, next_i)) = read_varint(buf, i) else {
            break;
        };
        i = next_i;
        let wire = tag & 7;
        let field = tag >> 3;
        match wire {
            2 => {
                let Some((len, start)) = read_varint(buf, i) else {
                    break;
                };
                let end = start.saturating_add(len as usize);
                if end > buf.len() {
                    break;
                }
                if field == 1 {
                    parse_base_product_state_msg(&buf[start..end], out);
                }
                i = end;
            }
            0 => {
                let Some((_, next_i)) = read_varint(buf, i) else {
                    break;
                };
                i = next_i;
            }
            1 => i = i.saturating_add(8),
            5 => i = i.saturating_add(4),
            _ => break,
        }
    }
}

fn parse_base_product_state_msg(buf: &[u8], out: &mut BattlenetProductInstall) {
    let mut i = 0usize;
    while i < buf.len() {
        let Some((tag, next_i)) = read_varint(buf, i) else {
            break;
        };
        i = next_i;
        let wire = tag & 7;
        let field = tag >> 3;
        match wire {
            2 => {
                let Some((len, start)) = read_varint(buf, i) else {
                    break;
                };
                let end = start.saturating_add(len as usize);
                if end > buf.len() {
                    break;
                }
                if field == 7
                    && let Ok(s) = std::str::from_utf8(&buf[start..end])
                    && !s.trim().is_empty()
                {
                    out.version = Some(s.trim().to_string());
                }
                i = end;
            }
            0 => {
                let Some((_, next_i)) = read_varint(buf, i) else {
                    break;
                };
                i = next_i;
            }
            1 => i = i.saturating_add(8),
            5 => i = i.saturating_add(4),
            _ => break,
        }
    }
}

/// Parses Blizzard's pipe-delimited `.build.info` file.
pub fn parse_build_info(contents: &str) -> Vec<BuildInfoRow> {
    let mut lines = contents.lines().filter(|l| !l.trim().is_empty());
    let Some(header_line) = lines.next() else {
        return Vec::new();
    };

    let headers: Vec<String> = header_line
        .split('|')
        .map(|h| {
            h.split('!')
                .next()
                .unwrap_or("")
                .trim()
                .to_ascii_lowercase()
        })
        .collect();

    let branch_idx = headers.iter().position(|h| h == "branch");
    let active_idx = headers.iter().position(|h| h == "active");
    let version_idx = headers.iter().position(|h| h == "version");
    let product_idx = headers.iter().position(|h| h == "product");

    let mut rows = Vec::new();
    for line in lines {
        let cols: Vec<&str> = line.split('|').collect();
        let get_col = |idx: Option<usize>| {
            idx.and_then(|i| cols.get(i))
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        };
        let active = get_col(active_idx).is_some_and(|v| v == "1");
        rows.push(BuildInfoRow {
            branch: get_col(branch_idx),
            active,
            version: get_col(version_idx),
            product: get_col(product_idx),
        });
    }
    rows
}

fn read_build_info(install_dir: &Path) -> Vec<BuildInfoRow> {
    let path = install_dir.join(".build.info");
    std::fs::read_to_string(path)
        .map(|s| parse_build_info(&s))
        .unwrap_or_default()
}

/// Parses Blizzard's `.flavor.info` (e.g. `Product Flavor!STRING:0\nwowf`).
pub fn read_flavor_info(flavor_dir: &Path) -> Option<String> {
    let path = flavor_dir.join(".flavor.info");
    let text = std::fs::read_to_string(path).ok()?;
    text.lines()
        .skip(1)
        .map(str::trim)
        .find(|l| !l.is_empty())
        .map(str::to_string)
}

fn detect_flavor_subdir_on_disk(install_dir: &Path, expected_code: &str) -> Option<String> {
    let entries = std::fs::read_dir(install_dir).ok()?;
    let mut fallback = None;
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        if let Some(code) = read_flavor_info(&p)
            && let Some(name) = entry.file_name().to_str()
        {
            if code.eq_ignore_ascii_case(expected_code) {
                return Some(name.to_string());
            }
            if fallback.is_none() {
                fallback = Some(name.to_string());
            }
        }
    }
    fallback
}

fn find_flavor_executable(
    install_dir: &Path,
    flavor_dir: Option<&str>,
    preferred_exe: Option<&str>,
) -> Option<String> {
    let search_dir = flavor_dir
        .map(|fd| install_dir.join(fd))
        .filter(|p| p.is_dir())
        .unwrap_or_else(|| install_dir.to_path_buf());

    if let Some(pref) = preferred_exe
        && search_dir.join(pref).is_file()
    {
        return Some(pref.to_string());
    }

    let entries = std::fs::read_dir(&search_dir).ok()?;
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
            && !lc.contains("error")
            && !lc.contains("crash")
            && !lc.contains("unins")
            && !lc.contains("launcher")
            && !lc.contains("agent")
        {
            return Some(name.to_string());
        }
    }
    None
}

fn is_internal_battlenet_component(uid: &str, product_code: &str) -> bool {
    let u = uid.to_ascii_lowercase();
    let p = product_code.to_ascii_lowercase();
    matches!(
        u.as_str(),
        "agent" | "battle.net" | "bna" | "bdko" | "bdk" | "bnt"
    ) || matches!(
        p.as_str(),
        "agent" | "battle.net" | "bna" | "bdko" | "bdk" | "bnt"
    )
}

fn resolve_catalog_meta(code: &str, family: Option<&str>) -> ProductCatalogMeta {
    let lc = code.to_ascii_lowercase();
    match lc.as_str() {
        "wow" => ProductCatalogMeta {
            family_id: "wow",
            canonical_title: "World of Warcraft",
            edition_name: "Retail",
            launch_code: "WoW",
            default_exe: Some("Wow.exe"),
        },
        "wowf" => ProductCatalogMeta {
            family_id: "wow",
            canonical_title: "World of Warcraft",
            edition_name: "Classic Era / Forever",
            launch_code: "WoW",
            default_exe: Some("Wow.exe"),
        },
        "wow_classic" => ProductCatalogMeta {
            family_id: "wow",
            canonical_title: "World of Warcraft",
            edition_name: "Classic Progression",
            launch_code: "WoW",
            default_exe: Some("WowClassic.exe"),
        },
        "wow_classic_era" => ProductCatalogMeta {
            family_id: "wow",
            canonical_title: "World of Warcraft",
            edition_name: "Classic Era",
            launch_code: "WoW",
            default_exe: Some("WowClassic.exe"),
        },
        "wow_anniversary" => ProductCatalogMeta {
            family_id: "wow",
            canonical_title: "World of Warcraft",
            edition_name: "20th Anniversary Classic",
            launch_code: "WoW",
            default_exe: Some("WowClassic.exe"),
        },
        "wowt" | "wowxptr" | "wow_classic_ptr" => ProductCatalogMeta {
            family_id: "wow",
            canonical_title: "World of Warcraft",
            edition_name: "Public Test Realm (PTR)",
            launch_code: "WoW",
            default_exe: Some("WowT.exe"),
        },
        "wow_beta" => ProductCatalogMeta {
            family_id: "wow",
            canonical_title: "World of Warcraft",
            edition_name: "Beta",
            launch_code: "WoW",
            default_exe: Some("WowB.exe"),
        },
        "fenris" | "fen" => ProductCatalogMeta {
            family_id: "fenris",
            canonical_title: "Diablo IV",
            edition_name: "Standard",
            launch_code: "Fen",
            default_exe: Some("Diablo IV.exe"),
        },
        "d3" => ProductCatalogMeta {
            family_id: "d3",
            canonical_title: "Diablo III",
            edition_name: "Standard",
            launch_code: "D3",
            default_exe: Some("Diablo III64.exe"),
        },
        "osi" => ProductCatalogMeta {
            family_id: "osi",
            canonical_title: "Diablo II: Resurrected",
            edition_name: "Standard",
            launch_code: "OSI",
            default_exe: Some("D2R.exe"),
        },
        "anbs" => ProductCatalogMeta {
            family_id: "anbs",
            canonical_title: "Diablo Immortal",
            edition_name: "Standard",
            launch_code: "ANBS",
            default_exe: Some("DiabloImmortal.exe"),
        },
        "pro" => ProductCatalogMeta {
            family_id: "pro",
            canonical_title: "Overwatch 2",
            edition_name: "Standard",
            launch_code: "Pro",
            default_exe: Some("Overwatch.exe"),
        },
        "wtcg" => ProductCatalogMeta {
            family_id: "wtcg",
            canonical_title: "Hearthstone",
            edition_name: "Standard",
            launch_code: "WTCG",
            default_exe: Some("Hearthstone.exe"),
        },
        "s1" => ProductCatalogMeta {
            family_id: "s1",
            canonical_title: "StarCraft Remastered",
            edition_name: "Standard",
            launch_code: "S1",
            default_exe: Some("StarCraft.exe"),
        },
        "s2" => ProductCatalogMeta {
            family_id: "s2",
            canonical_title: "StarCraft II",
            edition_name: "Standard",
            launch_code: "S2",
            default_exe: Some("SC2_x64.exe"),
        },
        "hero" => ProductCatalogMeta {
            family_id: "hero",
            canonical_title: "Heroes of the Storm",
            edition_name: "Standard",
            launch_code: "Hero",
            default_exe: Some("HeroesOfTheStorm_x64.exe"),
        },
        "w3" => ProductCatalogMeta {
            family_id: "w3",
            canonical_title: "Warcraft III: Reforged",
            edition_name: "Standard",
            launch_code: "W3",
            default_exe: Some("Warcraft III.exe"),
        },
        "auks" | "odin" | "fore" | "zeus" | "lazr" | "viper" => ProductCatalogMeta {
            family_id: "cod",
            canonical_title: "Call of Duty",
            edition_name: "Battle.net",
            launch_code: "AUKS",
            default_exe: Some("cod.exe"),
        },
        _ => {
            if family.is_some_and(|f| f.eq_ignore_ascii_case("wow")) || lc.starts_with("wow") {
                ProductCatalogMeta {
                    family_id: "wow",
                    canonical_title: "World of Warcraft",
                    edition_name: "Custom Flavor",
                    launch_code: "WoW",
                    default_exe: Some("Wow.exe"),
                }
            } else {
                ProductCatalogMeta {
                    family_id: "battlenet_unknown",
                    canonical_title: "Battle.net Title",
                    edition_name: "Standard",
                    launch_code: "App",
                    default_exe: None,
                }
            }
        }
    }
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

/// Bounded read-only recursive directory size calculation for Blizzard game folders.
fn compute_dir_size_bytes(root: &Path) -> u64 {
    if !root.is_dir() {
        return 0;
    }
    let mut total = 0u64;
    let mut stack = vec![root.to_path_buf()];
    let mut visited = 0usize;
    const MAX_ENTRIES: usize = 30_000;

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

#[cfg(test)]
mod tests {
    use tempfile::TempDir;
    use tokio_util::sync::CancellationToken;

    use super::*;

    fn enc_varint(mut v: u64, out: &mut Vec<u8>) {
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

    fn enc_bytes(field: u64, bytes: &[u8], out: &mut Vec<u8>) {
        enc_varint((field << 3) | 2, out);
        enc_varint(bytes.len() as u64, out);
        out.extend_from_slice(bytes);
    }

    fn build_product_entry(spec: &BattlenetProductInstall) -> Vec<u8> {
        let mut settings = Vec::new();
        if let Some(ref p) = spec.install_path {
            enc_bytes(1, p.as_bytes(), &mut settings);
        }
        if let Some(ref r) = spec.play_region {
            enc_bytes(2, r.as_bytes(), &mut settings);
        }
        if let Some(ref l) = spec.language {
            enc_bytes(6, l.as_bytes(), &mut settings);
        }
        if let Some(ref fd) = spec.flavor_dir {
            enc_bytes(13, fd.as_bytes(), &mut settings);
        }

        let mut base_state = Vec::new();
        if let Some(ref v) = spec.version {
            enc_bytes(7, v.as_bytes(), &mut base_state);
        }
        let mut cached_state = Vec::new();
        enc_bytes(1, &base_state, &mut cached_state);

        let mut prod = Vec::new();
        enc_bytes(1, spec.uid.as_bytes(), &mut prod);
        enc_bytes(2, spec.product_code.as_bytes(), &mut prod);
        enc_bytes(3, &settings, &mut prod);
        enc_bytes(4, &cached_state, &mut prod);
        if let Some(ref fam) = spec.family {
            enc_bytes(6, fam.as_bytes(), &mut prod);
        }

        let mut db_field = Vec::new();
        enc_bytes(1, &prod, &mut db_field);
        db_field
    }

    #[tokio::test]
    async fn parses_product_db_config_build_info_and_groups_multiple_wow_flavors_without_duplicates()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let bnet_exe = tmp.path().join("Battle.net.exe");
        std::fs::write(&bnet_exe, b"MZ")?;

        let wow_dir = tmp.path().join("World of Warcraft");
        std::fs::create_dir_all(wow_dir.join("_forever_"))?;
        std::fs::create_dir_all(wow_dir.join("_retail_"))?;
        std::fs::write(
            wow_dir.join("_forever_").join(".flavor.info"),
            "Product Flavor!STRING:0\nwowf\n",
        )?;
        std::fs::write(
            wow_dir.join("_forever_").join("Wow.exe"),
            b"MZ-wowf-payload",
        )?;
        std::fs::write(
            wow_dir.join("_retail_").join(".flavor.info"),
            "Product Flavor!STRING:0\nwow\n",
        )?;
        std::fs::write(wow_dir.join("_retail_").join("Wow.exe"), b"MZ-wow-retail")?;
        std::fs::write(
            wow_dir.join(".build.info"),
            "Branch!STRING:0|Active!DEC:1|Version!STRING:0|Product!STRING:0\nus|1|1.60.1.70862|wowf\nus|1|11.1.0.59000|wow\n",
        )?;

        let mut pdb = Vec::new();
        pdb.extend_from_slice(&build_product_entry(&BattlenetProductInstall {
            uid: "battle.net".into(),
            product_code: "bna".into(),
            install_path: Some(tmp.path().to_string_lossy().to_string()),
            play_region: Some("us".into()),
            language: Some("ptBR".into()),
            flavor_dir: None,
            version: Some("2.53.8.17986".into()),
            family: None,
        }));
        pdb.extend_from_slice(&build_product_entry(&BattlenetProductInstall {
            uid: "wowf".into(),
            product_code: "wowf".into(),
            install_path: Some(wow_dir.to_string_lossy().to_string()),
            play_region: Some("us".into()),
            language: Some("ptBR".into()),
            flavor_dir: Some("_forever_".into()),
            version: Some("1.60.1.70862".into()),
            family: Some("wow".into()),
        }));
        pdb.extend_from_slice(&build_product_entry(&BattlenetProductInstall {
            uid: "wow".into(),
            product_code: "wow".into(),
            install_path: Some(wow_dir.to_string_lossy().to_string()),
            play_region: Some("us".into()),
            language: Some("ptBR".into()),
            flavor_dir: Some("_retail_".into()),
            version: Some("11.1.0.59000".into()),
            family: Some("wow".into()),
        }));
        let pdb_path = tmp.path().join("product.db");
        std::fs::write(&pdb_path, pdb)?;

        let cfg_path = tmp.path().join("Battle.net.config");
        std::fs::write(
            &cfg_path,
            r#"{"Client":{"SavedAccountNames":"secret@example.com"},"Games":{"battle_net":{"ServerUid":"battle.net"},"wowf":{"ServerUid":"wowf","LastPlayed":"1794189448"}}}"#,
        )?;

        let provider = BattlenetProvider::with_override_for_tests(BattlenetEnvironmentOverride {
            exe_path: Some(bnet_exe),
            version: None,
            product_db_path: Some(pdb_path),
            config_path: Some(cfg_path),
        });

        let ctx = DiscoveryContext::new(CancellationToken::new());
        let det = provider.detect_client(&ctx).await?;
        assert!(det.detected);
        assert_eq!(det.version.as_deref(), Some("2.53.8.17986"));

        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("expected supported Battle.net outcome".into());
        };
        // Both `wowf` and `wow` must group into ONE canonical World of Warcraft entry with 2 editions!
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].external_id, "wow");
        assert_eq!(items[0].title, "World of Warcraft");
        assert_eq!(items[0].launch_target.target_value, "battlenet://WoW");
        assert!(items[0].last_played_at.is_some());
        assert!(items[0].size_bytes.unwrap_or(0) > 0);
        assert!(items[0].source_metadata_json.contains("wowf"));
        assert!(items[0].source_metadata_json.contains("_forever_"));
        assert!(items[0].source_metadata_json.contains("_retail_"));
        assert!(!items[0].source_metadata_json.contains("secret@example.com"));
        Ok(())
    }
}
