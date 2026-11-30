pub mod vdf;

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use nexus_domain::{
    AuthStatus, CapabilityKey, CapabilityStatus, ClientDetection, DiscoveredInstallation,
    DiscoveredLaunchTarget, EntitlementType, GameKind, ImplementationStatus, InstallState,
    LaunchTargetKind, ProviderCapability, ProviderCategory, ProviderDescriptor, ValidationStatus,
    extract_volume_root, normalize_windows_path, validate_launcher_uri,
    validate_safe_relative_segment,
};
use tracing::{debug, warn};

use crate::steam::vdf::{VdfValue, parse_vdf};
use crate::{DiscoveryContext, GameProvider, OperationOutcome, ProviderError};

/// Known Steam runtime/redistributable AppIDs that should not clutter the user's game library.
const IGNORED_STEAM_TOOL_APPIDS: &[&str] = &[
    "228980",  // Steamworks Common Redistributables
    "1070560", // Steam Linux Runtime - Soldier
    "1391110", // Steam Linux Runtime - Sniper
    "1628350", // Steam Linux Runtime 3.0 - Sniper
    "1493710", // Proton Experimental
];

#[derive(Debug, Default)]
pub struct SteamProvider {
    /// Optional explicit Steam root override used exclusively in tests.
    override_steam_root: Option<PathBuf>,
}

impl SteamProvider {
    pub fn new() -> Self {
        Self {
            override_steam_root: None,
        }
    }

    /// Creates a SteamProvider bound to a synthetic fixture directory (for unit/integration tests).
    pub fn with_root_for_tests(steam_root: PathBuf) -> Self {
        Self {
            override_steam_root: Some(steam_root),
        }
    }

    /// Reads the most-recently-logged-in numeric SteamID64 from `config/loginusers.vdf` (read-only).
    /// Never reads or logs tokens, account names, or emails.
    pub fn detect_local_steam_id64(&self) -> Option<String> {
        let (steam_root, _, _) = self.resolve_steam_root()?;
        let path = steam_root.join("config").join("loginusers.vdf");
        let contents = std::fs::read_to_string(&path).ok()?;
        let parsed = parse_vdf(&contents, &path.to_string_lossy()).ok()?;
        let users = parsed.get_ci("users")?.as_object()?;

        let mut fallback_id: Option<String> = None;
        for (steam_id, entry) in users {
            let trimmed = steam_id.trim();
            if trimmed.len() >= 15 && trimmed.chars().all(|c| c.is_ascii_digit()) {
                if entry.get_str_ci("MostRecent").is_some_and(|v| v == "1") {
                    return Some(trimmed.to_string());
                }
                if fallback_id.is_none() {
                    fallback_id = Some(trimmed.to_string());
                }
            }
        }
        fallback_id
    }

    /// Resolves local cached Steam artwork (cover, banner) for an AppID if Steam is detected.
    pub fn resolve_cached_art_for_appid(&self, appid: &str) -> (Option<String>, Option<String>) {
        let Some((steam_root, _, _)) = self.resolve_steam_root() else {
            return (None, None);
        };
        Self::resolve_local_steam_art(&steam_root, appid)
    }

    fn resolve_steam_root(&self) -> Option<(PathBuf, Option<PathBuf>, String)> {
        if let Some(ref custom) = self.override_steam_root {
            let exe = custom.join("steam.exe");
            return Some((
                custom.clone(),
                exe.exists().then_some(exe),
                "test_override".to_string(),
            ));
        }

        #[cfg(windows)]
        {
            use winreg::RegKey;
            use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};

            // 1. HKCU\Software\Valve\Steam (canonical per-user Steam path)
            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            if let Ok(key) = hkcu.open_subkey_with_flags("Software\\Valve\\Steam", KEY_READ) {
                let steam_path: Option<String> = key.get_value("SteamPath").ok();
                let steam_exe: Option<String> = key.get_value("SteamExe").ok();
                if let Some(raw_path) = steam_path.filter(|s| !s.trim().is_empty()) {
                    let root = PathBuf::from(raw_path.replace('/', "\\"));
                    if root.exists() {
                        let exe = steam_exe
                            .map(|e| PathBuf::from(e.replace('/', "\\")))
                            .filter(|p| p.exists())
                            .or_else(|| {
                                let candidate = root.join("steam.exe");
                                candidate.exists().then_some(candidate)
                            });
                        return Some((root, exe, "registry:HKCU\\Software\\Valve\\Steam".into()));
                    }
                }
            }

            // 2. HKLM 64-bit & WOW6432Node
            let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
            for subkey in [
                "SOFTWARE\\WOW6432Node\\Valve\\Steam",
                "SOFTWARE\\Valve\\Steam",
            ] {
                if let Ok(key) = hklm.open_subkey_with_flags(subkey, KEY_READ)
                    && let Ok(raw_path) = key.get_value::<String, _>("InstallPath")
                {
                    let root = PathBuf::from(raw_path.trim());
                    if root.exists() {
                        let exe = root.join("steam.exe");
                        return Some((
                            root,
                            exe.exists().then_some(exe),
                            format!("registry:HKLM\\{subkey}"),
                        ));
                    }
                }
            }

            // 3. Fallback standard Program Files (x86) via environment variable (no hardcoded drive)
            if let Ok(pf86) = std::env::var("ProgramFiles(x86)") {
                let candidate = PathBuf::from(pf86).join("Steam");
                let exe = candidate.join("steam.exe");
                if exe.exists() {
                    return Some((candidate, Some(exe), "env:ProgramFiles(x86)\\Steam".into()));
                }
            }
        }

        None
    }

    fn discover_library_roots(&self, steam_root: &Path) -> Vec<PathBuf> {
        let mut seen = HashSet::new();
        let mut roots = Vec::new();

        let mut push_unique = |p: PathBuf| {
            let norm = normalize_windows_path(&p.to_string_lossy());
            if seen.insert(norm) {
                roots.push(p);
            }
        };

        push_unique(steam_root.to_path_buf());

        let vdf_path = steam_root.join("steamapps").join("libraryfolders.vdf");
        if let Ok(contents) = std::fs::read_to_string(&vdf_path) {
            match parse_vdf(&contents, &vdf_path.to_string_lossy()) {
                Ok(parsed) => {
                    if let Some(folders) = parsed
                        .get_ci("libraryfolders")
                        .or_else(|| parsed.get_ci("LibraryFolders"))
                        .and_then(VdfValue::as_object)
                    {
                        for value in folders.values() {
                            if let Some(path_str) = value.get_str_ci("path") {
                                let candidate = PathBuf::from(path_str.replace('/', "\\"));
                                if candidate.exists() {
                                    push_unique(candidate);
                                }
                            } else if let Some(path_str) = value.as_str() {
                                // Legacy Steam libraryfolders.vdf format: "1" "D:\\SteamLibrary"
                                let candidate = PathBuf::from(path_str.replace('/', "\\"));
                                if candidate.exists() {
                                    push_unique(candidate);
                                }
                            }
                        }
                    }
                }
                Err(err) => {
                    warn!(error = %err, path = %vdf_path.display(), "Falha ao analisar libraryfolders.vdf");
                }
            }
        }

        roots
    }

    fn resolve_local_steam_art(steam_root: &Path, appid: &str) -> (Option<String>, Option<String>) {
        let cache = steam_root.join("appcache").join("librarycache");
        if !cache.exists() {
            return (None, None);
        }

        let mut best_cover: Option<(u8, PathBuf)> = None;
        let mut best_banner: Option<(u8, PathBuf)> = None;

        let mut consider = |path: PathBuf| {
            let Some(name_raw) = path.file_name().and_then(|n| n.to_str()) else {
                return;
            };
            let name = name_raw.to_ascii_lowercase();
            let is_image = name.ends_with(".jpg")
                || name.ends_with(".jpeg")
                || name.ends_with(".png")
                || name.ends_with(".webp");
            if !is_image {
                return;
            }

            // Strip optional legacy `{appid}_` prefix for unified ranking
            let stem_name = name
                .strip_prefix(&format!("{appid}_"))
                .unwrap_or(name.as_str());

            let cover_rank = if stem_name == "library_600x900_2x.jpg" {
                Some(100)
            } else if stem_name == "library_600x900.jpg" {
                Some(95)
            } else if stem_name == "library_capsule_2x.jpg" {
                Some(90)
            } else if stem_name == "library_capsule.jpg" {
                Some(85)
            } else if stem_name.starts_with("library_600x900")
                || stem_name.starts_with("library_capsule")
            {
                Some(80)
            } else if stem_name == "library_header.jpg" || stem_name == "header.jpg" {
                Some(30)
            } else {
                None
            };

            if let Some(rank) = cover_rank
                && best_cover.as_ref().is_none_or(|(cur, _)| rank > *cur)
            {
                best_cover = Some((rank, path.clone()));
            }

            let banner_rank = if stem_name == "library_hero.jpg" {
                Some(100)
            } else if stem_name == "library_hero_2x.jpg" {
                Some(95)
            } else if stem_name.starts_with("library_hero") && !stem_name.contains("blur") {
                Some(90)
            } else if stem_name == "library_header.jpg" {
                Some(75)
            } else if stem_name == "header.jpg" {
                Some(70)
            } else if stem_name.starts_with("library_header") || stem_name.starts_with("header") {
                Some(60)
            } else {
                None
            };

            if let Some(rank) = banner_rank
                && best_banner.as_ref().is_none_or(|(cur, _)| rank > *cur)
            {
                best_banner = Some((rank, path));
            }
        };

        // 1. Legacy flat layout directly inside `appcache/librarycache/{appid}_*.jpg`
        for flat_name in [
            format!("{appid}_library_600x900_2x.jpg"),
            format!("{appid}_library_600x900.jpg"),
            format!("{appid}_library_capsule.jpg"),
            format!("{appid}_library_hero.jpg"),
            format!("{appid}_library_header.jpg"),
            format!("{appid}_header.jpg"),
        ] {
            let candidate = cache.join(flat_name);
            if candidate.is_file() {
                consider(candidate);
            }
        }

        // 2. Modern Steam layout: `appcache/librarycache/{appid}/...` and 1-level `{hash}/...` subdirs
        let app_dir = cache.join(appid);
        if app_dir.is_dir()
            && let Ok(entries) = std::fs::read_dir(&app_dir)
        {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_file() {
                    consider(p);
                } else if p.is_dir()
                    && let Ok(sub_entries) = std::fs::read_dir(&p)
                {
                    for sub in sub_entries.flatten() {
                        let sp = sub.path();
                        if sp.is_file() {
                            consider(sp);
                        }
                    }
                }
            }
        }

        (
            best_cover.map(|(_, p)| p.to_string_lossy().to_string()),
            best_banner.map(|(_, p)| p.to_string_lossy().to_string()),
        )
    }

    fn parse_acf_file(
        &self,
        steam_root: &Path,
        steamapps_dir: &Path,
        acf_path: &Path,
    ) -> Result<Option<DiscoveredInstallation>, ProviderError> {
        let content = std::fs::read_to_string(acf_path).map_err(|source| ProviderError::Io {
            provider: "steam".into(),
            source,
        })?;
        let parsed = parse_vdf(&content, &acf_path.to_string_lossy())?;
        let Some(app_state) = parsed.get_ci("AppState") else {
            return Ok(None);
        };

        let Some(appid) = app_state.get_str_ci("appid").map(str::trim) else {
            return Ok(None);
        };
        if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) {
            return Ok(None);
        }
        if IGNORED_STEAM_TOOL_APPIDS.contains(&appid) {
            debug!(appid, "Ignorando redistributable/ferramenta Steam");
            return Ok(None);
        }

        let Some(name) = app_state
            .get_str_ci("name")
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            return Ok(None);
        };
        let Some(installdir_raw) = app_state.get_str_ci("installdir") else {
            return Ok(None);
        };

        let safe_segment = validate_safe_relative_segment(installdir_raw)?;
        let install_dir = steamapps_dir.join("common").join(safe_segment);
        let install_path = install_dir.to_string_lossy().to_string();
        let volume_root = extract_volume_root(&install_path);

        let size_bytes = app_state
            .get_str_ci("SizeOnDisk")
            .and_then(|s| s.parse::<i64>().ok())
            .filter(|&v| v > 0);

        let state_flags = app_state
            .get_str_ci("StateFlags")
            .and_then(|s| s.parse::<u32>().ok())
            .unwrap_or(0);

        let install_state = if (state_flags & 4) != 0 && install_dir.exists() {
            InstallState::Installed
        } else if !install_dir.exists() {
            InstallState::MissingVolume
        } else {
            InstallState::Incomplete
        };

        let last_played_at = app_state
            .get_str_ci("LastPlayed")
            .and_then(|s| s.parse::<i64>().ok())
            .filter(|&ts| ts > 0)
            .and_then(|ts| DateTime::<Utc>::from_timestamp(ts, 0));

        let uri = validate_launcher_uri(&format!("steam://rungameid/{appid}"))?;
        let (cover_local_path, banner_local_path) =
            Self::resolve_local_steam_art(steam_root, appid);

        let metadata = serde_json::json!({
            "steam_appid": appid,
            "state_flags": state_flags,
            "last_updated": app_state.get_str_ci("LastUpdated"),
            "library_root": steamapps_dir.parent().map(|p| p.to_string_lossy().to_string()),
        });

        Ok(Some(DiscoveredInstallation {
            provider_id: "steam".into(),
            external_id: appid.to_string(),
            title: name.to_string(),
            game_kind: GameKind::LauncherDependent,
            commercial_origin: Some("steam".into()),
            entitlement_type: EntitlementType::Unknown,
            install_path,
            volume_root,
            size_bytes,
            install_state,
            discovery_source: format!("steam_acf:{}", acf_path.display()),
            cover_local_path,
            banner_local_path,
            icon_local_path: None,
            description: None,
            developer: None,
            publisher: None,
            release_date: None,
            genres: vec![],
            playtime_seconds: None,
            cross_platform_aliases: vec![],
            last_played_at,
            launch_target: DiscoveredLaunchTarget {
                target_kind: LaunchTargetKind::ProtocolUri,
                target_value: uri,
                working_dir: None,
                allowed_args: vec![],
                monitor_process_name: None,
            },
            source_metadata_json: metadata.to_string(),
        }))
    }
}

#[async_trait]
impl GameProvider for SteamProvider {
    fn descriptor(&self) -> ProviderDescriptor {
        ProviderDescriptor {
            id: "steam".into(),
            display_name: "Steam".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.1.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![
                ProviderCapability {
                    key: CapabilityKey::DetectClient,
                    status: CapabilityStatus::Supported,
                    notes: Some("Registro HKCU/HKLM e protocolo steam://".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::DiscoverInstalled,
                    status: CapabilityStatus::Supported,
                    notes: Some("Leitura local de libraryfolders.vdf e appmanifest_*.acf".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Launch,
                    status: CapabilityStatus::Supported,
                    notes: Some("Inicialização autorizada via steam://rungameid/<appid>".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::FetchOwnedLibrary,
                    status: CapabilityStatus::RequiresConfig,
                    notes: Some(
                        "Suportado via Steam Web API (chave gratuita em Configurações + perfil público)".into(),
                    ),
                },
                ProviderCapability {
                    key: CapabilityKey::Playtime,
                    status: CapabilityStatus::RequiresConfig,
                    notes: Some("Snapshots oficiais via Steam Web API (IPlayerService/GetOwnedGames)".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Achievements,
                    status: CapabilityStatus::RequiresAuth,
                    notes: Some("Planejado para Fase 4 via ISteamUserStats".into()),
                },
                ProviderCapability {
                    key: CapabilityKey::Metadata,
                    status: CapabilityStatus::Partial,
                    notes: Some(
                        "Capas locais já cacheadas pela Steam (appcache/librarycache)".into(),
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
                provider: "steam".into(),
            });
        }

        if let Some((root, exe, source)) = self.resolve_steam_root() {
            Ok(ClientDetection {
                detected: true,
                exe_path: exe
                    .or_else(|| Some(root.join("steam.exe")))
                    .map(|p| p.to_string_lossy().to_string()),
                version: None,
                detection_source: Some(source),
                notes: Some(format!("Raiz Steam localizada em {}", root.display())),
            })
        } else {
            Ok(ClientDetection {
                detected: false,
                exe_path: None,
                version: None,
                detection_source: None,
                notes: Some("Cliente Steam não encontrado no registro ou caminhos padrão".into()),
            })
        }
    }

    async fn discover_installations(
        &self,
        ctx: &DiscoveryContext,
    ) -> Result<OperationOutcome<Vec<DiscoveredInstallation>>, ProviderError> {
        if ctx.cancel.is_cancelled() {
            return Err(ProviderError::Cancelled {
                provider: "steam".into(),
            });
        }

        let Some((steam_root, _, _)) = self.resolve_steam_root() else {
            return Ok(OperationOutcome::Supported(Vec::new()));
        };

        let libraries = self.discover_library_roots(&steam_root);
        let mut discovered = Vec::new();
        let mut seen_appids = HashSet::new();

        for lib_root in libraries {
            if ctx.cancel.is_cancelled() {
                return Err(ProviderError::Cancelled {
                    provider: "steam".into(),
                });
            }

            let steamapps = lib_root.join("steamapps");
            if !steamapps.is_dir() {
                continue;
            }

            let entries = match std::fs::read_dir(&steamapps) {
                Ok(iter) => iter,
                Err(err) => {
                    warn!(error = %err, dir = %steamapps.display(), "Não foi possível ler pasta steamapps");
                    continue;
                }
            };

            for entry in entries.flatten() {
                if ctx.cancel.is_cancelled() {
                    return Err(ProviderError::Cancelled {
                        provider: "steam".into(),
                    });
                }

                let path = entry.path();
                let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if !file_name.starts_with("appmanifest_") || !file_name.ends_with(".acf") {
                    continue;
                }

                match self.parse_acf_file(&steam_root, &steamapps, &path) {
                    Ok(Some(item)) => {
                        if seen_appids.insert(item.external_id.clone()) {
                            discovered.push(item);
                        }
                    }
                    Ok(None) => {}
                    Err(err) => {
                        warn!(error = %err, file = %path.display(), "Falha ao processar appmanifest Steam");
                    }
                }
            }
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

    #[tokio::test]
    async fn discovers_multi_library_steam_fixture_and_ignores_redistributables()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let root_a = dir.path().join("SteamMain");
        let root_b = dir.path().join("SteamLib2");

        std::fs::create_dir_all(root_a.join("steamapps").join("common").join("Terraria"))?;
        std::fs::create_dir_all(
            root_a
                .join("steamapps")
                .join("common")
                .join("Steamworks Shared"),
        )?;
        std::fs::create_dir_all(root_b.join("steamapps").join("common").join("Palworld"))?;
        std::fs::write(root_a.join("steam.exe"), b"")?;

        let root_a_esc = root_a.to_string_lossy().replace('\\', "\\\\");
        let root_b_esc = root_b.to_string_lossy().replace('\\', "\\\\");

        let vdf = format!(
            r#"
"libraryfolders"
{{
    "0" {{ "path" "{root_a_esc}" }}
    "1" {{ "path" "{root_b_esc}" }}
}}
"#
        );
        std::fs::write(root_a.join("steamapps").join("libraryfolders.vdf"), vdf)?;

        std::fs::write(
            root_a.join("steamapps").join("appmanifest_105600.acf"),
            r#"
"AppState"
{
    "appid" "105600"
    "name" "Terraria"
    "StateFlags" "4"
    "installdir" "Terraria"
    "SizeOnDisk" "812345678"
}
"#,
        )?;

        // Redistributable tool should be skipped
        std::fs::write(
            root_a.join("steamapps").join("appmanifest_228980.acf"),
            r#"
"AppState"
{
    "appid" "228980"
    "name" "Steamworks Common Redistributables"
    "StateFlags" "4"
    "installdir" "Steamworks Shared"
}
"#,
        )?;

        std::fs::write(
            root_b.join("steamapps").join("appmanifest_1623730.acf"),
            r#"
"AppState"
{
    "appid" "1623730"
    "name" "Palworld"
    "StateFlags" "4"
    "installdir" "Palworld"
    "SizeOnDisk" "39800000000"
}
"#,
        )?;

        let provider = SteamProvider::with_root_for_tests(root_a);
        let ctx = DiscoveryContext::new(CancellationToken::new());
        let detection = provider.detect_client(&ctx).await?;
        assert!(detection.detected);

        let OperationOutcome::Supported(items) = provider.discover_installations(&ctx).await?
        else {
            return Err("Steam discovery returned Unsupported".into());
        };

        assert_eq!(items.len(), 2);
        assert!(
            items
                .iter()
                .any(|g| g.external_id == "105600" && g.title == "Terraria")
        );
        assert!(
            items
                .iter()
                .any(|g| g.external_id == "1623730" && g.title == "Palworld")
        );
        Ok(())
    }

    #[test]
    fn resolves_modern_steam_hashed_librarycache_artwork() -> Result<(), Box<dyn std::error::Error>>
    {
        let dir = TempDir::new()?;
        let root = dir.path().join("Steam");
        let app_cache = root.join("appcache").join("librarycache").join("1030300");
        let hash_cover = app_cache.join("93637c34351160eaa7d7ff0cce69cb4312abb819");
        let hash_hero = app_cache.join("70d7e70ae2fd0f8a46661d4a425cd84479dc7a61");
        std::fs::create_dir_all(&hash_cover)?;
        std::fs::create_dir_all(&hash_hero)?;
        std::fs::write(hash_cover.join("library_capsule.jpg"), b"jpg")?;
        std::fs::write(hash_hero.join("library_hero_blur.jpg"), b"jpg")?;
        std::fs::write(hash_hero.join("library_hero.jpg"), b"jpg")?;

        let (cover, banner) = SteamProvider::resolve_local_steam_art(&root, "1030300");
        assert!(
            cover
                .as_deref()
                .is_some_and(|p| p.ends_with("library_capsule.jpg"))
        );
        assert!(
            banner
                .as_deref()
                .is_some_and(|p| p.ends_with("library_hero.jpg"))
        );
        Ok(())
    }
}
