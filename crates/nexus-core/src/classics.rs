use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use chrono::{DateTime, Utc};
use nexus_database::NexusDatabase;
use nexus_domain::{
    AchievementSource, AchievementSyncSummary, AddRecompInput, AddRomFolderInput,
    BatchImportLocalGameItem, BatchImportSummary, ClassicsOverview, DiscoveredInstallation,
    DiscoveredLaunchTarget, EmulatorView, EntitlementType, GameDetail, GameKind, InstallState,
    LaunchState, LaunchStatusEvent, LaunchTargetKind, RecompVerificationSummary,
    ReimportExclusionView, RelocateRecompResult, RemoveRecompResult, RetroAchievementsStatus,
    RomFolderView, RomScanSummary, SaveBackupRecord, SaveBackupTarget, ScannedLocalGameCandidate,
    UpdateLocalLaunchInput, UpsertAchievementRecord, UpsertGameDiscInput, extract_volume_root,
    normalize_dedup_title, normalize_windows_path, validate_executable_path, validate_launch_args,
    validate_recomp_launch_path, validate_script_safe_args,
};
use reqwest::Client;
use serde::Deserialize;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tracing::info;
use uuid::Uuid;

use crate::CoreError;
use crate::multidisc::{
    ParsedRomIdentity, compute_rom_entry_size, emulator_supports_m3u, parse_rom_identity,
};
use crate::paths::NexusPaths;

const RA_KEYRING_SERVICE: &str = "com.nexus.gaminghub.retroachievements";
const RA_KEYRING_ACCOUNT: &str = "web_api_key";
const RA_USER_PREF_KEY: &str = "retroachievements_username";

const RA_USER_COMPLETION_URL: &str =
    "https://retroachievements.org/API/API_GetUserCompletionProgress.php";
const RA_GAME_INFO_PROGRESS_URL: &str =
    "https://retroachievements.org/API/API_GetGameInfoAndUserProgress.php";
const RA_BADGE_CDN: &str = "https://media.retroachievements.org/Badge";

const IGNORED_SCAN_EXE_SUBSTRINGS: &[&str] = &[
    "unins",
    "uninstall",
    "setup",
    "redist",
    "vcredist",
    "dxsetup",
    "crashhandler",
    "crashreport",
    "unitycrashhandler",
    "ue4prereq",
    "ueprereq",
    "easyanticheat",
    "beservice",
    "dotnet",
    "webview2",
    "vc_redist",
    "7za",
    "updater",
    "patcher",
];

const IGNORED_SCAN_SCRIPT_SUBSTRINGS: &[&str] = &[
    "setup",
    "install",
    "uninstall",
    "build",
    "compile",
    "update",
    "pip",
    "requirements",
    "clean",
    "test",
    "config",
    "__init__",
];

const PREFERRED_SCRIPT_LAUNCH_KEYWORDS: &[&str] = &["run", "play", "launch", "start", "main"];

struct EmulatorSpec {
    id: &'static str,
    display_name: &'static str,
    exe_names: &'static [&'static str],
    supported_systems: &'static [&'static str],
    default_args: &'static [&'static str],
}

const KNOWN_EMULATORS: &[EmulatorSpec] = &[
    EmulatorSpec {
        id: "dolphin",
        display_name: "Dolphin Emulator",
        exe_names: &["Dolphin.exe"],
        supported_systems: &["GameCube", "Wii"],
        default_args: &["-b", "-e", "{rom}"],
    },
    EmulatorSpec {
        id: "shadps4",
        display_name: "shadPS4",
        exe_names: &["shadPS4.exe", "shadps4.exe"],
        supported_systems: &["PlayStation 4"],
        default_args: &["{rom}"],
    },
    EmulatorSpec {
        id: "pcsx2",
        display_name: "PCSX2",
        exe_names: &["pcsx2-qt.exe", "pcsx2.exe"],
        supported_systems: &["PlayStation 2"],
        default_args: &["-batch", "-fullscreen", "{rom}"],
    },
    EmulatorSpec {
        id: "duckstation",
        display_name: "DuckStation",
        exe_names: &[
            "duckstation-qt-x64-ReleaseLTCG.exe",
            "duckstation-nogui-x64-ReleaseLTCG.exe",
            "duckstation.exe",
        ],
        supported_systems: &["PlayStation 1"],
        default_args: &["-batch", "{rom}"],
    },
    EmulatorSpec {
        id: "rpcs3",
        display_name: "RPCS3",
        exe_names: &["rpcs3.exe"],
        supported_systems: &["PlayStation 3"],
        default_args: &["--no-gui", "{rom}"],
    },
    EmulatorSpec {
        id: "ppsspp",
        display_name: "PPSSPP",
        exe_names: &["PPSSPPWindows64.exe", "PPSSPPWindows.exe"],
        supported_systems: &["PSP"],
        default_args: &["{rom}"],
    },
    EmulatorSpec {
        id: "retroarch",
        display_name: "RetroArch",
        exe_names: &["retroarch.exe"],
        supported_systems: &["Multi-sistema (SNES, N64, GBA, Mega Drive, NES, NDS)"],
        default_args: &["{rom}"],
    },
];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RaUserCompletionResponse {
    #[serde(default)]
    results: Vec<RaUserCompletionItem>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RaUserCompletionItem {
    #[serde(rename = "GameID")]
    game_id: u64,
    #[serde(default)]
    title: String,
    #[serde(default)]
    console_name: String,
    #[serde(default)]
    max_possible: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RaGameInfoProgressResponse {
    #[serde(default)]
    title: String,
    #[serde(default)]
    console_name: String,
    #[serde(default)]
    developer: Option<String>,
    #[serde(default)]
    publisher: Option<String>,
    #[serde(default)]
    genre: Option<String>,
    #[serde(default)]
    released: Option<String>,
    #[serde(default)]
    num_distinct_players_casual: Option<i64>,
    #[serde(default)]
    achievements: HashMap<String, RaAchievementEntry>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RaAchievementEntry {
    #[serde(rename = "ID")]
    id: u64,
    #[serde(default)]
    title: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    points: i64,
    #[serde(default)]
    num_awarded: i64,
    #[serde(default)]
    badge_name: Option<String>,
    #[serde(default)]
    date_earned: Option<String>,
    #[serde(default)]
    date_earned_hardcore: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ClassicsService {
    db: NexusDatabase,
    paths: NexusPaths,
    http: Client,
}

impl ClassicsService {
    pub fn new(db: NexusDatabase, paths: NexusPaths) -> Result<Self, CoreError> {
        let http = Client::builder()
            .timeout(Duration::from_secs(20))
            .user_agent(concat!("NEXUS-Gaming-Hub/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| {
                CoreError::Config(format!("falha ao inicializar cliente HTTP Classics: {e}"))
            })?;
        Ok(Self { db, paths, http })
    }

    /// Ensures the internal `"classics"` provider exists and refreshes auto-detected local emulators.
    pub async fn refresh_emulators(&self) -> Result<Vec<EmulatorView>, CoreError> {
        self.db.ensure_classics_provider().await?;

        for spec in KNOWN_EMULATORS {
            let user_data = detect_emulator_user_data_dir(spec.id);
            let exe = detect_emulator_executable(spec.id, spec.exe_names);
            let is_detected = exe.is_some() || user_data.is_some();

            let systems: Vec<String> = spec
                .supported_systems
                .iter()
                .map(|s| (*s).to_string())
                .collect();
            let args: Vec<String> = spec.default_args.iter().map(|s| (*s).to_string()).collect();

            self.db
                .upsert_emulator(
                    spec.id,
                    spec.display_name,
                    exe.as_deref().and_then(|p| p.to_str()),
                    user_data.as_deref().and_then(|p| p.to_str()),
                    &systems,
                    &args,
                    is_detected,
                )
                .await?;
        }

        Ok(self.db.list_emulators().await?)
    }

    pub async fn get_overview(&self) -> Result<ClassicsOverview, CoreError> {
        let emulators = self.refresh_emulators().await?;
        let rom_folders = self.db.list_rom_folders().await?;
        let save_targets = collect_save_backup_targets(&emulators);
        let recent_backups = self.db.list_save_backups(25).await?;
        let retroachievements = self.get_retroachievements_status().await?;
        let emulated_games_count = self.db.count_classics_games().await?;

        Ok(ClassicsOverview {
            emulators,
            rom_folders,
            save_targets,
            recent_backups,
            retroachievements,
            emulated_games_count,
        })
    }

    pub async fn configure_emulator_exe(
        &self,
        emulator_id: &str,
        exe_path: Option<&str>,
    ) -> Result<EmulatorView, CoreError> {
        self.refresh_emulators().await?;
        if let Some(raw) = exe_path
            && !raw.trim().is_empty()
        {
            validate_executable_path(raw.trim())?;
            if !Path::new(raw.trim()).is_file() {
                return Err(CoreError::Config(format!(
                    "Executável do emulador não encontrado no disco: {}",
                    raw.trim()
                )));
            }
        }
        Ok(self.db.set_emulator_exe_path(emulator_id, exe_path).await?)
    }

    pub async fn launch_emulator(&self, emulator_id: &str) -> Result<u32, CoreError> {
        let emus = self.db.list_emulators().await?;
        let emu = emus
            .into_iter()
            .find(|e| e.id == emulator_id)
            .ok_or_else(|| CoreError::Config(format!("Emulador desconhecido: {emulator_id}")))?;
        let Some(exe) = emu.exe_path.filter(|s| !s.trim().is_empty()) else {
            return Err(CoreError::Config(format!(
                "Configure o executável (.exe) do {} antes de iniciá-lo.",
                emu.display_name
            )));
        };
        validate_executable_path(&exe)?;
        let exe_path = Path::new(&exe);
        if !exe_path.is_file() {
            return Err(CoreError::Config(format!(
                "Executável do {} não existe mais em: {exe}",
                emu.display_name
            )));
        }

        let mut cmd = Command::new(exe_path);
        if let Some(parent) = exe_path.parent() {
            cmd.current_dir(parent);
        }
        let child = cmd.spawn()?;
        info!(emulator = %emu.display_name, pid = child.id(), "Emulador iniciado diretamente");
        Ok(child.id())
    }

    pub async fn add_rom_folder(
        &self,
        input: &AddRomFolderInput,
    ) -> Result<RomFolderView, CoreError> {
        self.refresh_emulators().await?;
        let trimmed = input.folder_path.trim();
        if trimmed.is_empty() || trimmed.contains("..") {
            return Err(CoreError::Config("Pasta de ROMs inválida.".into()));
        }
        if !Path::new(trimmed).is_dir() {
            return Err(CoreError::Config(format!(
                "A pasta selecionada não existe: {trimmed}"
            )));
        }

        let mut clean_input = input.clone();
        if clean_input.extensions.is_empty() {
            clean_input.extensions = default_extensions_for_system(&clean_input.system_code);
        }
        Ok(self.db.add_rom_folder(&clean_input).await?)
    }

    pub async fn remove_rom_folder(&self, folder_id: Uuid) -> Result<(), CoreError> {
        Ok(self.db.remove_rom_folder(folder_id).await?)
    }

    /// Scans all configured ROM folders read-only (bounded depth 3) and registers discovered
    /// titles as `GameKind::Emulated` under `provider_id = "classics"`, automatically grouping
    /// multi-disc ROMs by normalized title + region/language/revision/mod signature.
    pub async fn scan_rom_folders(&self) -> Result<RomScanSummary, CoreError> {
        self.db.ensure_classics_provider().await?;
        let emulators = self.db.list_emulators().await?;
        let emu_map: HashMap<String, EmulatorView> =
            emulators.into_iter().map(|e| (e.id.clone(), e)).collect();
        let folders = self.db.list_rom_folders().await?;
        let existing_ids = self.db.list_external_ids_for_provider("classics").await?;

        let mut roms_discovered = 0usize;
        let mut newly_added = 0usize;
        let mut updated = 0usize;

        struct DiscCandidate {
            rom_path: PathBuf,
            identity: ParsedRomIdentity,
            size_bytes: Option<i64>,
            legacy_ext_id: String,
        }

        for folder in &folders {
            let root = Path::new(&folder.folder_path);
            if !root.is_dir() {
                continue;
            }
            let Some(emu) = emu_map.get(&folder.emulator_id) else {
                continue;
            };

            let exts: HashSet<String> = folder
                .extensions
                .iter()
                .map(|e| e.trim().trim_start_matches('.').to_ascii_lowercase())
                .filter(|e| !e.is_empty())
                .collect();

            let mut files = Vec::new();
            collect_rom_files(root, &exts, 0, &mut files);

            // Deduplicate `.bin` companion files when a `.cue` sheet exists in the same folder
            let cue_dirs: HashSet<PathBuf> = files
                .iter()
                .filter(|p| {
                    p.extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| e.eq_ignore_ascii_case("cue"))
                })
                .filter_map(|p| p.parent().map(Path::to_path_buf))
                .collect();

            let mut multidisc_groups: HashMap<String, Vec<DiscCandidate>> = HashMap::new();
            let mut single_roms: Vec<DiscCandidate> = Vec::new();

            for rom_path in files {
                let ext = rom_path
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if ext == "bin" && rom_path.parent().is_some_and(|dir| cue_dirs.contains(dir)) {
                    continue;
                }

                let raw_stem = rom_path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or_default();
                let identity = parse_rom_identity(raw_stem);
                if identity.display_title.is_empty() {
                    continue;
                }

                let rom_str = rom_path.to_string_lossy().to_string();
                let norm_rom = normalize_windows_path(&rom_str);
                let legacy_ext_id = format!("rom:{}:{}", folder.system_code, norm_rom);
                let size_bytes = compute_rom_entry_size(&rom_path);

                let candidate = DiscCandidate {
                    rom_path,
                    identity,
                    size_bytes,
                    legacy_ext_id,
                };

                if candidate.identity.disc_number.is_some() {
                    let gkey = candidate.identity.group_key(&folder.system_code, &emu.id);
                    multidisc_groups.entry(gkey).or_default().push(candidate);
                } else {
                    single_roms.push(candidate);
                }
            }

            // 1. Persist grouped multi-disc ROMs as ONE canonical game entry with individual disc records
            for (group_key, mut members) in multidisc_groups {
                members.sort_by_key(|m| m.identity.disc_number.unwrap_or(1));
                // Deduplicate identical disc numbers (e.g. if both .cue and .chd exist for Disc 1)
                let mut seen_discs: HashSet<i32> = HashSet::new();
                members.retain(|m| seen_discs.insert(m.identity.disc_number.unwrap_or(1)));
                if members.is_empty() {
                    continue;
                }

                let first = &members[0];
                let title = first.identity.display_title.clone();
                let max_disc_num = members
                    .iter()
                    .filter_map(|m| m.identity.disc_number)
                    .max()
                    .unwrap_or(1);
                let declared_total = members
                    .iter()
                    .filter_map(|m| m.identity.disc_total)
                    .max()
                    .map(|t| t.max(max_disc_num));
                let expected_total = declared_total.unwrap_or(max_disc_num);

                let external_id = format!("rom_group:{}:{}", folder.system_code, group_key);
                let total_size: i64 = members.iter().filter_map(|m| m.size_bytes).sum();
                let size_bytes = (total_size > 0).then_some(total_size);
                let install_dir = first
                    .rom_path
                    .parent()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| folder.folder_path.clone());

                // Build NEXUS-managed `.m3u` playlist inside `%LOCALAPPDATA%\NEXUS\data\playlists\`
                // (never modifies user's ROM directory) when emulator supports M3U disc swapping.
                let m3u_playlist_path: Option<String> =
                    if emulator_supports_m3u(&emu.id) && members.len() >= 2 {
                        write_m3u_playlist(
                            &self.paths.data_dir,
                            &external_id,
                            &members
                                .iter()
                                .map(|m| m.rom_path.to_string_lossy().to_string())
                                .collect::<Vec<_>>(),
                        )
                    } else {
                        None
                    };

                let primary_launch_rom = m3u_playlist_path
                    .clone()
                    .unwrap_or_else(|| first.rom_path.to_string_lossy().to_string());

                let (target_value, allowed_args, working_dir, monitor_proc) =
                    if let Some(ref exe) = emu.exe_path {
                        let args: Vec<String> = emu
                            .default_args
                            .iter()
                            .map(|a| a.replace("{rom}", &primary_launch_rom))
                            .collect();
                        let wd = Path::new(exe)
                            .parent()
                            .map(|p| p.to_string_lossy().to_string());
                        let proc_name = Path::new(exe)
                            .file_name()
                            .and_then(|f| f.to_str())
                            .map(str::to_string);
                        (exe.clone(), args, wd, proc_name)
                    } else {
                        (String::new(), vec![], None, None)
                    };

                let meta = serde_json::json!({
                    "emulator_id": emu.id,
                    "emulator_name": emu.display_name,
                    "system_code": folder.system_code,
                    "system_name": folder.system_name,
                    "rom_path": first.rom_path.to_string_lossy(),
                    "version_signature": first.identity.version_signature,
                    "disc_count": expected_total.max(members.len() as i32),
                    "m3u_playlist_path": m3u_playlist_path,
                });

                let item = DiscoveredInstallation {
                    provider_id: "classics".into(),
                    external_id: external_id.clone(),
                    title,
                    game_kind: GameKind::Emulated,
                    commercial_origin: Some(folder.system_name.clone()),
                    entitlement_type: EntitlementType::LocalUnmanaged,
                    install_path: install_dir.clone(),
                    volume_root: extract_volume_root(&install_dir),
                    size_bytes,
                    install_state: InstallState::Installed,
                    discovery_source: format!("classics_rom_scan:{}", emu.id),
                    cover_local_path: None,
                    banner_local_path: None,
                    icon_local_path: None,
                    description: Some(format!(
                        "Jogo clássico multidisco ({} discos · {}) configurado via {}.",
                        expected_total.max(members.len() as i32),
                        folder.system_name,
                        emu.display_name
                    )),
                    developer: None,
                    publisher: None,
                    release_date: None,
                    genres: vec![folder.system_name.clone()],
                    playtime_seconds: None,
                    cross_platform_aliases: vec![],
                    last_played_at: None,
                    launch_target: DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::ValidatedExecutable,
                        target_value,
                        working_dir,
                        allowed_args,
                        monitor_process_name: monitor_proc,
                    },
                    source_metadata_json: meta.to_string(),
                };

                let is_new = !existing_ids.contains(&external_id);
                if let Ok(game_id) = self.db.upsert_discovered_installation(&item).await {
                    let legacy_ids: Vec<String> =
                        members.iter().map(|m| m.legacy_ext_id.clone()).collect();
                    let _ = self
                        .db
                        .merge_legacy_single_disc_entries(game_id, &legacy_ids)
                        .await;

                    if let Ok(Some(pg_id)) = self
                        .db
                        .find_provider_game_id("classics", &external_id)
                        .await
                    {
                        let mut disc_inputs: Vec<UpsertGameDiscInput> = Vec::new();
                        let by_num: HashMap<i32, &DiscCandidate> = members
                            .iter()
                            .filter_map(|m| m.identity.disc_number.map(|n| (n, m)))
                            .collect();

                        let upper_bound = expected_total.max(max_disc_num);
                        for num in 1..=upper_bound {
                            if let Some(m) = by_num.get(&num) {
                                let label = m
                                    .identity
                                    .disc_label
                                    .clone()
                                    .unwrap_or_else(|| format!("Disco {num}"));
                                disc_inputs.push(UpsertGameDiscInput {
                                    disc_number: num,
                                    disc_total: declared_total.or(Some(upper_bound)),
                                    disc_label: label,
                                    rom_path: m.rom_path.to_string_lossy().to_string(),
                                    size_bytes: m.size_bytes,
                                    is_available: true,
                                    external_disc_id: Some(m.legacy_ext_id.clone()),
                                });
                            } else {
                                disc_inputs.push(UpsertGameDiscInput {
                                    disc_number: num,
                                    disc_total: declared_total.or(Some(upper_bound)),
                                    disc_label: format!("Disco {num} (Ausente)"),
                                    rom_path: String::new(),
                                    size_bytes: None,
                                    is_available: false,
                                    external_disc_id: None,
                                });
                            }
                        }
                        let _ = self
                            .db
                            .replace_game_discs(game_id, pg_id, &disc_inputs)
                            .await;
                    }

                    roms_discovered += 1;
                    if is_new {
                        newly_added += 1;
                    } else {
                        updated += 1;
                    }
                }
            }

            // 2. Persist standard single-disc ROMs
            for cand in single_roms {
                let rom_str = cand.rom_path.to_string_lossy().to_string();
                let external_id = cand.legacy_ext_id;
                let install_dir = cand
                    .rom_path
                    .parent()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| folder.folder_path.clone());

                let (target_value, allowed_args, working_dir, monitor_proc) =
                    if let Some(ref exe) = emu.exe_path {
                        let args: Vec<String> = emu
                            .default_args
                            .iter()
                            .map(|a| a.replace("{rom}", &rom_str))
                            .collect();
                        let wd = Path::new(exe)
                            .parent()
                            .map(|p| p.to_string_lossy().to_string());
                        let proc_name = Path::new(exe)
                            .file_name()
                            .and_then(|f| f.to_str())
                            .map(str::to_string);
                        (exe.clone(), args, wd, proc_name)
                    } else {
                        (String::new(), vec![], None, None)
                    };

                let meta = serde_json::json!({
                    "emulator_id": emu.id,
                    "emulator_name": emu.display_name,
                    "system_code": folder.system_code,
                    "system_name": folder.system_name,
                    "rom_path": rom_str,
                    "version_signature": cand.identity.version_signature,
                });

                let item = DiscoveredInstallation {
                    provider_id: "classics".into(),
                    external_id: external_id.clone(),
                    title: cand.identity.display_title,
                    game_kind: GameKind::Emulated,
                    commercial_origin: Some(folder.system_name.clone()),
                    entitlement_type: EntitlementType::LocalUnmanaged,
                    install_path: install_dir.clone(),
                    volume_root: extract_volume_root(&install_dir),
                    size_bytes: cand.size_bytes,
                    install_state: InstallState::Installed,
                    discovery_source: format!("classics_rom_scan:{}", emu.id),
                    cover_local_path: None,
                    banner_local_path: None,
                    icon_local_path: None,
                    description: Some(format!(
                        "Jogo clássico ({}) configurado via {}.",
                        folder.system_name, emu.display_name
                    )),
                    developer: None,
                    publisher: None,
                    release_date: None,
                    genres: vec![folder.system_name.clone()],
                    playtime_seconds: None,
                    cross_platform_aliases: vec![],
                    last_played_at: None,
                    launch_target: DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::ValidatedExecutable,
                        target_value,
                        working_dir,
                        allowed_args,
                        monitor_process_name: monitor_proc,
                    },
                    source_metadata_json: meta.to_string(),
                };

                let is_new = !existing_ids.contains(&external_id);
                if self.db.upsert_discovered_installation(&item).await.is_ok() {
                    roms_discovered += 1;
                    if is_new {
                        newly_added += 1;
                    } else {
                        updated += 1;
                    }
                }
            }

            let _ = self.db.mark_rom_folder_scanned(folder.id).await;
        }

        info!(
            folders_scanned = folders.len(),
            roms_discovered, newly_added, updated, "Varredura de pastas de ROMs Classics concluída"
        );

        Ok(RomScanSummary {
            folders_scanned: folders.len(),
            roms_discovered,
            newly_added,
            updated,
        })
    }

    /// Launches a specific disc (or M3U playlist / last played disc / Disc 1) of a multi-disc Classic ROM.
    pub async fn launch_classic_disc(
        &self,
        game_id: Uuid,
        disc_number: Option<i32>,
        use_m3u: bool,
    ) -> Result<LaunchStatusEvent, CoreError> {
        let detail = self.db.get_game_detail(game_id).await?;
        let installation = detail
            .installations
            .iter()
            .find(|i| i.provider_id == "classics")
            .or_else(|| detail.installations.first())
            .ok_or_else(|| CoreError::Launch("Nenhuma instalação clássica encontrada.".into()))?;

        // Resolve emulator from metadata or default launch target
        let emulator_id = detail
            .provider_games
            .iter()
            .find(|pg| pg.provider_id == "classics")
            .and_then(|pg| pg.source_metadata_json.as_deref())
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(raw).ok())
            .and_then(|v| {
                v.get("emulator_id")
                    .and_then(|e| e.as_str())
                    .map(str::to_string)
            });

        let emulators = self.db.list_emulators().await?;
        let emu = emulator_id
            .as_deref()
            .and_then(|eid| emulators.iter().find(|e| e.id == eid));

        let exe_str = emu
            .and_then(|e| e.exe_path.clone())
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                installation
                    .launch_targets
                    .first()
                    .map(|t| t.target_value.clone())
                    .filter(|s| !s.trim().is_empty())
            })
            .ok_or_else(|| {
                CoreError::Launch(
                    "Configure o executável (.exe) do emulador na aba Classics & Emuladores antes de iniciar."
                        .into(),
                )
            })?;

        let exe_path = validate_executable_path(&exe_str)?;
        if !exe_path.is_file() {
            return Err(CoreError::Launch(format!(
                "Executável do emulador não encontrado no disco: {}",
                exe_path.display()
            )));
        }

        let (rom_target, launched_disc_num, label) = if use_m3u {
            let m3u = detail
                .m3u_playlist_path
                .as_deref()
                .filter(|p| Path::new(p).is_file())
                .ok_or_else(|| {
                    CoreError::Launch("Playlist M3U não disponível para este jogo/emulador.".into())
                })?;
            (
                m3u.to_string(),
                detail.last_played_disc_number.or(Some(1)),
                "Playlist M3U (multidisco)".to_string(),
            )
        } else {
            let selected_disc = if let Some(req_num) = disc_number {
                detail
                    .discs
                    .iter()
                    .find(|d| d.disc_number == req_num)
                    .ok_or_else(|| {
                        CoreError::Launch(format!("Disco {req_num} não encontrado neste jogo."))
                    })?
            } else if let Some(last_num) = detail.last_played_disc_number {
                detail
                    .discs
                    .iter()
                    .find(|d| d.disc_number == last_num && d.is_available)
                    .or_else(|| detail.discs.iter().find(|d| d.is_available))
                    .ok_or_else(|| {
                        CoreError::Launch("Nenhum disco disponível no disco local.".into())
                    })?
            } else {
                detail
                    .discs
                    .iter()
                    .find(|d| d.is_available)
                    .ok_or_else(|| {
                        CoreError::Launch("Nenhum disco disponível no disco local.".into())
                    })?
            };

            if !selected_disc.is_available || !Path::new(&selected_disc.rom_path).is_file() {
                return Err(CoreError::Launch(format!(
                    "{} está ausente ou inacessível no disco.",
                    selected_disc.disc_label
                )));
            }
            (
                selected_disc.rom_path.clone(),
                Some(selected_disc.disc_number),
                selected_disc.disc_label.clone(),
            )
        };

        let args: Vec<String> = if let Some(emu_view) = emu {
            emu_view
                .default_args
                .iter()
                .map(|a| a.replace("{rom}", &rom_target))
                .collect()
        } else {
            vec![rom_target]
        };
        let clean_args = validate_launch_args(&args)?;

        let mut cmd = Command::new(&exe_path);
        if let Some(parent) = exe_path.parent() {
            cmd.current_dir(parent);
        }
        cmd.args(&clean_args);
        let child = cmd
            .spawn()
            .map_err(|e| CoreError::Launch(format!("Falha ao iniciar emulador: {e}")))?;

        if let Some(num) = launched_disc_num {
            let _ = self.db.mark_game_disc_played(game_id, num).await;
        } else {
            let _ = self.db.mark_game_launched(game_id).await;
        }

        info!(
            game = %detail.canonical_title,
            disc = %label,
            pid = child.id(),
            "Disco clássico iniciado com sucesso"
        );

        Ok(LaunchStatusEvent {
            game_id,
            installation_id: installation.id,
            state: LaunchState::Running,
            message: format!(
                "{} — {} iniciado (PID {})",
                detail.canonical_title,
                label,
                child.id()
            ),
            pid: Some(child.id()),
            timestamp: Utc::now(),
        })
    }

    /// Creates a safe local snapshot backup of an emulator's saves/memory cards folder.
    pub async fn create_save_backup(
        &self,
        source_id: &str,
        custom_destination_dir: Option<&str>,
    ) -> Result<SaveBackupRecord, CoreError> {
        let emulators = self.db.list_emulators().await?;
        let targets = collect_save_backup_targets(&emulators);
        let target = targets
            .into_iter()
            .find(|t| t.source_id == source_id)
            .ok_or_else(|| {
                CoreError::Config(format!(
                    "Pasta de saves/Memory Cards não encontrada para '{source_id}'."
                ))
            })?;

        let src_path = Path::new(&target.source_path);
        if !src_path.is_dir() {
            return Err(CoreError::Config(format!(
                "Diretório de origem indisponível: {}",
                target.source_path
            )));
        }

        let base_dest = if let Some(custom) = custom_destination_dir
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if custom.contains("..") {
                return Err(CoreError::Config("Diretório de backup inválido.".into()));
            }
            PathBuf::from(custom)
        } else {
            self.paths.root.join("backups").join("classics")
        };

        let ts = Utc::now().format("%Y%m%d_%H%M%S");
        let safe_id: String = source_id
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        let snapshot_dir = base_dest.join(format!("{safe_id}_{ts}"));
        std::fs::create_dir_all(&snapshot_dir)?;

        let mut file_count = 0usize;
        let mut total_bytes = 0u64;
        copy_dir_safe(
            src_path,
            &snapshot_dir,
            0,
            &mut file_count,
            &mut total_bytes,
        )?;

        let record = self
            .db
            .record_save_backup(
                "emulator",
                &target.source_id,
                &target.source_label,
                &target.source_path,
                &snapshot_dir.to_string_lossy(),
                file_count as i64,
                total_bytes as i64,
            )
            .await?;

        info!(
            source = %target.source_label,
            files = file_count,
            bytes = total_bytes,
            "Backup local de saves/Memory Cards criado com sucesso"
        );
        Ok(record)
    }

    // ─── RetroAchievements Official Web API (Opt-in, Credential Manager) ───

    fn ra_keyring_entry() -> Result<keyring::Entry, CoreError> {
        keyring::Entry::new(RA_KEYRING_SERVICE, RA_KEYRING_ACCOUNT).map_err(|e| {
            CoreError::Credentials(format!(
                "falha ao acessar Windows Credential Manager (RetroAchievements): {e}"
            ))
        })
    }

    fn load_ra_api_key() -> Result<Option<String>, CoreError> {
        let entry = Self::ra_keyring_entry()?;
        match entry.get_password() {
            Ok(secret) => {
                let t = secret.trim().to_string();
                Ok((!t.is_empty()).then_some(t))
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(CoreError::Credentials(format!(
                "falha ao ler chave RetroAchievements: {e}"
            ))),
        }
    }

    pub async fn get_retroachievements_status(&self) -> Result<RetroAchievementsStatus, CoreError> {
        let configured = Self::load_ra_api_key()?.is_some();
        let username = self
            .db
            .get_preference(RA_USER_PREF_KEY)
            .await?
            .and_then(|j| serde_json::from_str::<String>(&j).ok())
            .filter(|s| !s.trim().is_empty());
        Ok(RetroAchievementsStatus {
            configured: configured && username.is_some(),
            username,
            storage_backend: "Windows Credential Manager".into(),
        })
    }

    pub async fn configure_retroachievements(
        &self,
        username: &str,
        api_key: Option<&str>,
    ) -> Result<RetroAchievementsStatus, CoreError> {
        let clean_user = username.trim();
        if clean_user.len() < 2
            || clean_user
                .chars()
                .any(|c| c.is_control() || c.is_whitespace())
        {
            return Err(CoreError::Config(
                "Nome de usuário RetroAchievements inválido.".into(),
            ));
        }

        if let Some(key) = api_key {
            let trimmed = key.trim();
            if trimmed.len() < 16 || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
                return Err(CoreError::Config(
                    "Chave Web API do RetroAchievements inválida.".into(),
                ));
            }
            let entry = Self::ra_keyring_entry()?;
            entry.set_password(trimmed).map_err(|e| {
                CoreError::Credentials(format!("falha ao salvar chave RetroAchievements: {e}"))
            })?;
        }

        let encoded = serde_json::to_string(clean_user)?;
        self.db.set_preference(RA_USER_PREF_KEY, &encoded).await?;
        info!("Credenciais RetroAchievements configuradas (chave salva no Credential Manager)");
        self.get_retroachievements_status().await
    }

    pub async fn delete_retroachievements_key(&self) -> Result<RetroAchievementsStatus, CoreError> {
        if let Ok(entry) = Self::ra_keyring_entry() {
            let _ = entry.delete_credential();
        }
        let _ = self.db.set_preference(RA_USER_PREF_KEY, "\"\"").await;
        self.get_retroachievements_status().await
    }

    /// Synchronizes classic game achievements via the official RetroAchievements Web API.
    pub async fn sync_retroachievements(&self) -> Result<AchievementSyncSummary, CoreError> {
        let Some(api_key) = Self::load_ra_api_key()? else {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: Some(
                    "Configure seu usuário e Web API Key do RetroAchievements na aba Classics para sincronizar conquistas retrô."
                        .into(),
                ),
            });
        };
        let status = self.get_retroachievements_status().await?;
        let Some(username) = status.username else {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: Some("Informe seu usuário RetroAchievements na aba Classics.".into()),
            });
        };

        self.db.ensure_classics_provider().await?;

        let resp = self
            .http
            .get(RA_USER_COMPLETION_URL)
            .query(&[
                ("y", api_key.as_str()),
                ("u", username.as_str()),
                ("c", "150"),
                ("o", "0"),
            ])
            .send()
            .await
            .map_err(|e| CoreError::Config(format!("erro de rede no RetroAchievements: {e}")))?;

        if !resp.status().is_success() {
            return Err(CoreError::Config(format!(
                "RetroAchievements retornou HTTP {} (verifique usuário e Web API Key).",
                resp.status()
            )));
        }

        let progress: RaUserCompletionResponse = resp.json().await.map_err(|e| {
            CoreError::Config(format!("resposta inválida do RetroAchievements: {e}"))
        })?;

        let targets: Vec<RaUserCompletionItem> = progress
            .results
            .into_iter()
            .filter(|g| g.max_possible > 0)
            .take(60)
            .collect();

        if targets.is_empty() {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: Some(
                    "Nenhum jogo com conquistas encontrado nesta conta RetroAchievements.".into(),
                ),
            });
        }

        let sem = Arc::new(Semaphore::new(4));
        let key_arc = Arc::new(api_key);
        let user_arc = Arc::new(username);
        let mut join_set = JoinSet::new();

        for item in targets {
            let svc = self.clone();
            let sem_clone = Arc::clone(&sem);
            let k = Arc::clone(&key_arc);
            let u = Arc::clone(&user_arc);
            join_set.spawn(async move {
                let Ok(permit) = sem_clone.acquire_owned().await else {
                    return None;
                };
                let res = svc
                    .sync_single_ra_game(item.game_id, &item.title, &item.console_name, &u, &k)
                    .await;
                drop(permit);
                Some(res)
            });
        }

        let mut games_synced = 0usize;
        let mut achievements_upserted = 0usize;
        let mut unlocked_found = 0usize;

        while let Some(joined) = join_set.join_next().await {
            if let Ok(Some(Ok(sum))) = joined {
                games_synced += sum.games_synced;
                achievements_upserted += sum.achievements_upserted;
                unlocked_found += sum.unlocked_found;
            }
        }

        info!(
            games_synced,
            achievements_upserted, unlocked_found, "Sincronização RetroAchievements concluída"
        );

        Ok(AchievementSyncSummary {
            games_synced,
            achievements_upserted,
            unlocked_found,
            warning: None,
        })
    }

    async fn sync_single_ra_game(
        &self,
        ra_game_id: u64,
        fallback_title: &str,
        fallback_console: &str,
        username: &str,
        api_key: &str,
    ) -> Result<AchievementSyncSummary, CoreError> {
        let gid_str = ra_game_id.to_string();
        let resp = self
            .http
            .get(RA_GAME_INFO_PROGRESS_URL)
            .query(&[("y", api_key), ("u", username), ("g", gid_str.as_str())])
            .send()
            .await
            .map_err(|e| {
                CoreError::Config(format!("erro RetroAchievements game {ra_game_id}: {e}"))
            })?;

        if !resp.status().is_success() {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        let detail: RaGameInfoProgressResponse = match resp.json().await {
            Ok(d) => d,
            Err(_) => {
                return Ok(AchievementSyncSummary {
                    games_synced: 0,
                    achievements_upserted: 0,
                    unlocked_found: 0,
                    warning: None,
                });
            }
        };

        if detail.achievements.is_empty() {
            return Ok(AchievementSyncSummary {
                games_synced: 0,
                achievements_upserted: 0,
                unlocked_found: 0,
                warning: None,
            });
        }

        let title = if detail.title.trim().is_empty() {
            fallback_title.to_string()
        } else {
            detail.title.trim().to_string()
        };
        let console = if detail.console_name.trim().is_empty() {
            fallback_console.to_string()
        } else {
            detail.console_name.trim().to_string()
        };

        let ext_id = format!("ra:{ra_game_id}");
        let game_id = self
            .db
            .upsert_discovered_installation(&DiscoveredInstallation {
                provider_id: "classics".into(),
                external_id: ext_id.clone(),
                title: format!("{title} ({console})"),
                game_kind: GameKind::Emulated,
                commercial_origin: Some(console.clone()),
                entitlement_type: EntitlementType::LocalUnmanaged,
                install_path: String::new(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Uninstalled,
                discovery_source: "retroachievements_api".into(),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description: Some(format!(
                    "Clássico ({console}) sincronizado via RetroAchievements."
                )),
                developer: detail.developer.filter(|s| !s.trim().is_empty()),
                publisher: detail.publisher.filter(|s| !s.trim().is_empty()),
                release_date: detail.released.filter(|s| !s.trim().is_empty()),
                genres: detail
                    .genre
                    .filter(|s| !s.trim().is_empty())
                    .map(|g| vec![g])
                    .unwrap_or_else(|| vec![console]),
                playtime_seconds: None,
                cross_platform_aliases: vec![],
                last_played_at: None,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ValidatedExecutable,
                    target_value: String::new(),
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: serde_json::json!({ "ra_game_id": ra_game_id }).to_string(),
            })
            .await?;

        let players_total = detail.num_distinct_players_casual.unwrap_or(0);
        let mut records = Vec::with_capacity(detail.achievements.len());
        let mut unlocked_found = 0usize;

        for ach in detail.achievements.into_values() {
            let is_hardcore = ach
                .date_earned_hardcore
                .as_deref()
                .is_some_and(|s| !s.trim().is_empty());
            let is_unlocked = is_hardcore
                || ach
                    .date_earned
                    .as_deref()
                    .is_some_and(|s| !s.trim().is_empty());
            if is_unlocked {
                unlocked_found += 1;
            }

            let unlocked_at = ach
                .date_earned_hardcore
                .as_deref()
                .or(ach.date_earned.as_deref())
                .and_then(parse_ra_timestamp);

            let badge = ach
                .badge_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let icon_unlocked_url = badge.map(|b| format!("{RA_BADGE_CDN}/{b}.png"));
            let icon_locked_url = badge.map(|b| format!("{RA_BADGE_CDN}/{b}_lock.png"));

            let desc_base = ach
                .description
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty());
            let prefix = if is_hardcore {
                format!("[Hardcore · {} pts]", ach.points)
            } else {
                format!("[{} pts]", ach.points)
            };
            let description = Some(match desc_base {
                Some(d) => format!("{prefix} {d}"),
                None => prefix,
            });

            let rarity_percent = if players_total > 0 && ach.num_awarded > 0 {
                let pct = ((ach.num_awarded as f64) / (players_total as f64)) * 100.0;
                (pct.is_finite() && pct > 0.0 && pct <= 100.0).then_some(pct)
            } else {
                None
            };

            records.push(UpsertAchievementRecord {
                game_id,
                provider_id: "classics".into(),
                external_game_id: ext_id.clone(),
                api_key: ach.id.to_string(),
                name: if ach.title.trim().is_empty() {
                    format!("Achievement #{}", ach.id)
                } else {
                    ach.title.trim().to_string()
                },
                description,
                icon_unlocked_url,
                icon_locked_url,
                is_hidden: false,
                is_unlocked,
                unlocked_at,
                rarity_percent,
                source: AchievementSource::RetroAchievements,
            });
        }

        let upserted = self.db.upsert_achievements_batch(&records).await?;
        Ok(AchievementSyncSummary {
            games_synced: usize::from(upserted > 0),
            achievements_upserted: upserted,
            unlocked_found,
            warning: None,
        })
    }

    // ─── Local Emulator Trophies (shadPS4 & RPCS3) ───

    pub async fn sync_emulator_local_trophies(&self) -> Result<AchievementSyncSummary, CoreError> {
        self.db.ensure_classics_provider().await?;
        let mut trophy_xml_files: Vec<(String, PathBuf)> = Vec::new();

        if let Some(shad_dir) = detect_emulator_user_data_dir("shadps4") {
            collect_trophy_xml_files(&shad_dir, "shadPS4", 0, &mut trophy_xml_files);
        }
        if let Some(rpcs3_dir) = detect_emulator_user_data_dir("rpcs3") {
            collect_trophy_xml_files(&rpcs3_dir, "RPCS3", 0, &mut trophy_xml_files);
        }

        self.import_emulator_trophy_files(&trophy_xml_files).await
    }

    pub async fn import_emulator_trophy_files(
        &self,
        files: &[(String, PathBuf)],
    ) -> Result<AchievementSyncSummary, CoreError> {
        self.db.ensure_classics_provider().await?;
        let mut games_synced = 0usize;
        let mut achievements_upserted = 0usize;
        let mut unlocked_found = 0usize;

        for (emu_label, xml_path) in files {
            let Ok(content) = std::fs::read_to_string(xml_path) else {
                continue;
            };
            let parsed = parse_playstation_trophy_xml(&content);
            if parsed.trophies.is_empty() {
                continue;
            }

            let game_title = parsed.title_name.unwrap_or_else(|| {
                xml_path
                    .parent()
                    .and_then(|p| p.file_name())
                    .and_then(|n| n.to_str())
                    .unwrap_or("Jogo Emulado")
                    .to_string()
            });
            let ext_id = format!(
                "emu_trophy:{}:{}",
                emu_label.to_ascii_lowercase(),
                parsed
                    .npcommid
                    .unwrap_or_else(|| normalize_windows_path(&xml_path.to_string_lossy()))
            );

            let game_id = self
                .db
                .upsert_discovered_installation(&DiscoveredInstallation {
                    provider_id: "classics".into(),
                    external_id: ext_id.clone(),
                    title: game_title,
                    game_kind: GameKind::Emulated,
                    commercial_origin: Some(emu_label.clone()),
                    entitlement_type: EntitlementType::LocalUnmanaged,
                    install_path: String::new(),
                    volume_root: None,
                    size_bytes: None,
                    install_state: InstallState::Uninstalled,
                    discovery_source: format!("emulator_trophy:{}", emu_label.to_ascii_lowercase()),
                    cover_local_path: None,
                    banner_local_path: None,
                    icon_local_path: None,
                    description: Some(format!(
                        "Troféus locais detectados no emulador {emu_label}."
                    )),
                    developer: None,
                    publisher: None,
                    release_date: None,
                    genres: vec![emu_label.clone()],
                    playtime_seconds: None,
                    cross_platform_aliases: vec![],
                    last_played_at: None,
                    launch_target: DiscoveredLaunchTarget {
                        target_kind: LaunchTargetKind::ValidatedExecutable,
                        target_value: String::new(),
                        working_dir: None,
                        allowed_args: vec![],
                        monitor_process_name: None,
                    },
                    source_metadata_json: serde_json::json!({ "emulator": emu_label }).to_string(),
                })
                .await?;

            let mut records = Vec::with_capacity(parsed.trophies.len());
            for t in parsed.trophies {
                if t.is_unlocked {
                    unlocked_found += 1;
                }
                let grade_label = match t.grade.as_str() {
                    "P" => "Platina",
                    "G" => "Ouro",
                    "S" => "Prata",
                    _ => "Bronze",
                };
                let description = match t.detail {
                    Some(d) if !d.is_empty() => Some(format!("[{grade_label} · {emu_label}] {d}")),
                    _ => Some(format!("[{grade_label} · {emu_label}]")),
                };
                records.push(UpsertAchievementRecord {
                    game_id,
                    provider_id: "classics".into(),
                    external_game_id: ext_id.clone(),
                    api_key: t.id,
                    name: t.name,
                    description,
                    icon_unlocked_url: None,
                    icon_locked_url: None,
                    is_hidden: t.is_hidden,
                    is_unlocked: t.is_unlocked,
                    unlocked_at: t.unlocked_at,
                    rarity_percent: None,
                    source: AchievementSource::EmulatorLocal,
                });
            }

            let upserted = self.db.upsert_achievements_batch(&records).await?;
            if upserted > 0 {
                games_synced += 1;
                achievements_upserted += upserted;
            }
        }

        if achievements_upserted > 0 {
            info!(
                games_synced,
                achievements_upserted,
                unlocked_found,
                "Importação de troféus locais de emuladores (shadPS4/RPCS3) concluída"
            );
        }

        Ok(AchievementSyncSummary {
            games_synced,
            achievements_upserted,
            unlocked_found,
            warning: None,
        })
    }

    // ─── Hydra Usability: Batch Local Folder Scanner & Quick Launch Edit ───

    /// Scans a user-chosen directory (bounded depth 3) for pre-installed local games,
    /// returning candidate executables (and optionally `.bat`/`.cmd`/`.py`/`.pyw` launch scripts
    /// for Recomps) for interactive preview before importing.
    pub async fn scan_local_games_folder(
        &self,
        folder_path: &str,
        include_scripts: bool,
    ) -> Result<Vec<ScannedLocalGameCandidate>, CoreError> {
        let trimmed = folder_path.trim();
        if trimmed.is_empty() || trimmed.contains("..") {
            return Err(CoreError::Config(
                "Pasta inválida para escaneamento.".into(),
            ));
        }
        let root = Path::new(trimmed);
        if !root.is_dir() {
            return Err(CoreError::Config(format!(
                "A pasta informada não existe: {trimmed}"
            )));
        }

        let existing_paths = self.db.list_installed_normalized_paths().await?;
        let mut candidates = Vec::new();

        let entries = std::fs::read_dir(root)?;
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let dir_name = entry.file_name().to_string_lossy().to_string();
            if dir_name.starts_with('.') {
                continue;
            }

            let Some(best_exe) = pick_best_game_executable(&path, &dir_name, include_scripts)
            else {
                continue;
            };
            let exe_str = best_exe.to_string_lossy().to_string();
            let dir_str = path.to_string_lossy().to_string();
            let norm_dir = normalize_windows_path(&dir_str);
            let already_in_library = existing_paths.contains(&norm_dir);
            let title = clean_rom_title(&dir_name);
            let excluded_from_auto_import = include_scripts
                && self
                    .db
                    .is_excluded_from_reimport("recomps", &title, &dir_str)
                    .await
                    .unwrap_or(false);

            candidates.push(ScannedLocalGameCandidate {
                title,
                executable_path: exe_str,
                install_dir: dir_str,
                size_bytes: std::fs::metadata(&best_exe).ok().map(|m| m.len()),
                already_in_library,
                excluded_from_auto_import,
            });
        }

        candidates.sort_by_key(|a| a.title.to_lowercase());
        Ok(candidates)
    }

    /// Imports user-confirmed local games from the batch folder scanner into `hydra`, `recomps`, or `manual`.
    pub async fn import_scanned_local_games(
        &self,
        target_provider_id: &str,
        items: &[BatchImportLocalGameItem],
    ) -> Result<BatchImportSummary, CoreError> {
        let provider_id = match target_provider_id.trim() {
            "hydra" => "hydra",
            "recomps" => {
                self.db.ensure_recomps_provider().await?;
                "recomps"
            }
            _ => "manual",
        };

        let mut imported = 0usize;
        let mut skipped = 0usize;

        for item in items {
            let title = item.title.trim();
            let exe = item.executable_path.trim();
            let path_valid = if provider_id == "recomps" {
                validate_recomp_launch_path(exe).is_ok()
            } else {
                validate_executable_path(exe).is_ok()
            };
            if title.is_empty() || !path_valid || !Path::new(exe).is_file() {
                skipped += 1;
                continue;
            }
            let is_shell_script = is_batch_script_path(Path::new(exe));
            let args_valid = if is_shell_script {
                validate_script_safe_args(&item.args).is_ok()
            } else {
                validate_launch_args(&item.args).is_ok()
            };
            if !args_valid {
                skipped += 1;
                continue;
            }

            let install_dir = Path::new(exe)
                .parent()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|| exe.to_string());
            let working_dir = item
                .working_dir
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .or_else(|| Some(install_dir.clone()));
            let monitor_proc = item
                .monitor_process_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .or_else(|| {
                    Path::new(exe)
                        .file_name()
                        .and_then(|f| f.to_str())
                        .map(str::to_string)
                });

            let ext_id = format!("scan:{}:{}", provider_id, normalize_windows_path(exe));
            let discovered = DiscoveredInstallation {
                provider_id: provider_id.into(),
                external_id: ext_id,
                title: title.to_string(),
                game_kind: if matches!(provider_id, "hydra" | "recomps") {
                    GameKind::Portable
                } else {
                    GameKind::Manual
                },
                commercial_origin: Some(match provider_id {
                    "hydra" => "Pasta Local (Hydra)".into(),
                    "recomps" => "Recomp / Port Nativo PC".into(),
                    _ => "Pasta Local".into(),
                }),
                entitlement_type: EntitlementType::LocalUnmanaged,
                install_path: install_dir.clone(),
                volume_root: extract_volume_root(&install_dir),
                size_bytes: None,
                install_state: InstallState::Installed,
                discovery_source: format!("{provider_id}_batch_folder_scan"),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description: if provider_id == "recomps" {
                    Some("Recomp / Port nativo de PC adicionado localmente.".into())
                } else {
                    None
                },
                developer: None,
                publisher: None,
                release_date: None,
                genres: if provider_id == "recomps" {
                    vec!["Recomp".into()]
                } else {
                    vec![]
                },
                playtime_seconds: None,
                cross_platform_aliases: vec![],
                last_played_at: None,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ValidatedExecutable,
                    target_value: exe.to_string(),
                    working_dir,
                    allowed_args: item.args.clone(),
                    monitor_process_name: monitor_proc,
                },
                source_metadata_json: serde_json::json!({ "imported_via": "batch_folder_scan" })
                    .to_string(),
            };

            if self
                .db
                .upsert_discovered_installation(&discovered)
                .await
                .is_ok()
            {
                imported += 1;
            } else {
                skipped += 1;
            }
        }

        Ok(BatchImportSummary { imported, skipped })
    }

    /// Adds a user-owned native PC Recomp / Decomp / Port directly under `provider_id = "recomps"`.
    pub async fn add_recomp_game(&self, input: &AddRecompInput) -> Result<GameDetail, CoreError> {
        let title = input.title.trim();
        if title.is_empty() {
            return Err(CoreError::Config("Informe o nome do Recomp / Port.".into()));
        }
        let exe = input.executable_path.trim();
        let validated_path = validate_recomp_launch_path(exe)?;
        if !validated_path.is_file() {
            return Err(CoreError::Config(format!(
                "Arquivo de inicialização não encontrado no disco: {exe}"
            )));
        }
        if is_batch_script_path(&validated_path) {
            validate_script_safe_args(&input.args)?;
        } else {
            validate_launch_args(&input.args)?;
        }

        self.db.ensure_recomps_provider().await?;

        let install_dir = Path::new(exe)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| exe.to_string());
        let working_dir = input
            .working_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| Some(install_dir.clone()));
        let monitor_proc = input
            .monitor_process_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                Path::new(exe)
                    .file_name()
                    .and_then(|f| f.to_str())
                    .map(str::to_string)
            });
        let source_platform = input
            .source_platform
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("Port Nativo PC")
            .to_string();
        let project_url = input
            .project_url
            .as_deref()
            .map(str::trim)
            .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
            .map(str::to_string);

        // First attempt to recover any previously soft-removed Recomp with the same title,
        // preserving playtime, sessions, favorites, notes, and covers without duplicates.
        if let Some(restored_id) = self
            .db
            .restore_removed_recomp_if_exists(
                title,
                &install_dir,
                exe,
                working_dir.as_deref(),
                &input.args,
                monitor_proc.as_deref(),
            )
            .await?
        {
            info!(title = %title, game_id = %restored_id, "Recomp removido anteriormente restaurado com histórico preservado");
            return Ok(self.db.get_game_detail(restored_id).await?);
        }

        // Use title-derived stable external_id so relocating folders never duplicates the game
        let title_key = normalize_dedup_title(title);
        let ext_id = if title_key.is_empty() {
            format!("recomp:{}", normalize_windows_path(exe))
        } else {
            format!("recomp:title:{title_key}")
        };
        let discovered = DiscoveredInstallation {
            provider_id: "recomps".into(),
            external_id: ext_id,
            title: title.to_string(),
            game_kind: GameKind::Portable,
            commercial_origin: Some(source_platform.clone()),
            entitlement_type: EntitlementType::LocalUnmanaged,
            install_path: install_dir.clone(),
            volume_root: extract_volume_root(&install_dir),
            size_bytes: None,
            install_state: InstallState::Installed,
            discovery_source: "recomps_manual_add".into(),
            cover_local_path: None,
            banner_local_path: None,
            icon_local_path: None,
            description: Some(format!(
                "Recomp / Port nativo de PC (origem: {source_platform})."
            )),
            developer: None,
            publisher: None,
            release_date: None,
            genres: vec!["Recomp".into(), source_platform.clone()],
            playtime_seconds: None,
            cross_platform_aliases: vec![],
            last_played_at: None,
            launch_target: DiscoveredLaunchTarget {
                target_kind: LaunchTargetKind::ValidatedExecutable,
                target_value: exe.to_string(),
                working_dir,
                allowed_args: input.args.clone(),
                monitor_process_name: monitor_proc,
            },
            source_metadata_json: serde_json::json!({
                "source_platform": source_platform,
                "project_url": project_url,
            })
            .to_string(),
        };

        let game_id = self.db.upsert_discovered_installation(&discovered).await?;
        info!(title = %title, "Recomp / Port nativo adicionado com sucesso");
        Ok(self.db.get_game_detail(game_id).await?)
    }

    pub async fn delete_recomp_game(&self, game_id: Uuid) -> Result<(), CoreError> {
        let _ = self.db.remove_recomp_from_launcher(game_id, false).await?;
        Ok(())
    }

    /// Removes a Recomp/GameWave entry from the launcher without touching physical files.
    pub async fn remove_recomp_from_launcher(
        &self,
        game_id: Uuid,
        delete_local_history: bool,
    ) -> Result<RemoveRecompResult, CoreError> {
        Ok(self
            .db
            .remove_recomp_from_launcher(game_id, delete_local_history)
            .await?)
    }

    /// Verifies on-disk availability of every active Recomp / GameWave installation.
    /// Differentiates disconnected external drives (`MissingVolume`) from deleted folders (`Uninstalled`),
    /// never deleting user history, favorites, or statistics.
    pub async fn verify_recomps_installations(
        &self,
    ) -> Result<RecompVerificationSummary, CoreError> {
        let rows = self.db.list_recomps_for_verification().await?;
        let mut available = 0usize;
        let mut unavailable = 0usize;
        let mut missing_volume = 0usize;
        let mut changed = 0usize;

        for row in &rows {
            let volume_offline = row
                .volume_root
                .as_deref()
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .is_some_and(|v| !Path::new(v).exists());

            let new_state = if volume_offline {
                missing_volume += 1;
                InstallState::MissingVolume
            } else {
                let dir_ok =
                    !row.install_path.trim().is_empty() && Path::new(&row.install_path).is_dir();
                let exe_ok = row.target_value.as_deref().is_some_and(|t| {
                    let trimmed = t.trim();
                    !trimmed.is_empty()
                        && validate_recomp_launch_path(trimmed).is_ok()
                        && Path::new(trimmed).is_file()
                });
                if dir_ok && exe_ok {
                    available += 1;
                    InstallState::Installed
                } else {
                    unavailable += 1;
                    InstallState::Uninstalled
                }
            };

            if new_state != row.install_state {
                self.db
                    .set_installation_state(row.installation_id, new_state)
                    .await?;
                changed += 1;
            }
        }

        if changed > 0 {
            info!(
                checked = rows.len(),
                available,
                unavailable,
                missing_volume,
                changed,
                "Sincronização de Recomps com o sistema de arquivos atualizou estados"
            );
        }

        Ok(RecompVerificationSummary {
            checked: rows.len(),
            available,
            unavailable,
            missing_volume,
            changed,
        })
    }

    /// Relocates an existing Recomp / GameWave installation to a new folder without moving
    /// physical files or creating duplicate records, preserving all user data and history.
    pub async fn relocate_recomp_installation(
        &self,
        game_id: Uuid,
        new_folder_path: &str,
        explicit_exe_path: Option<&str>,
    ) -> Result<RelocateRecompResult, CoreError> {
        let trimmed_dir = new_folder_path.trim();
        if trimmed_dir.is_empty() || trimmed_dir.contains("..") {
            return Err(CoreError::Config("Pasta selecionada é inválida.".into()));
        }
        let dir_path = Path::new(trimmed_dir);
        if !dir_path.is_dir() {
            return Err(CoreError::Config(format!(
                "A pasta informada não existe: {trimmed_dir}"
            )));
        }

        if let Some(raw_exe) = explicit_exe_path.map(str::trim).filter(|s| !s.is_empty()) {
            let valid_exe = validate_recomp_launch_path(raw_exe)?;
            if !valid_exe.is_file() {
                return Err(CoreError::Config(format!(
                    "Arquivo de inicialização não encontrado: {raw_exe}"
                )));
            }
            let updated = self
                .db
                .relocate_recomp_installation(game_id, trimmed_dir, raw_exe)
                .await?;
            return Ok(RelocateRecompResult {
                updated: true,
                needs_executable_selection: false,
                candidate_executables: vec![raw_exe.to_string()],
                game: Some(updated),
                message: "Pasta e executável atualizados com sucesso (histórico preservado)."
                    .into(),
            });
        }

        let mut candidates = Vec::new();
        collect_candidate_exes(dir_path, 0, true, &mut candidates);
        let folder_name = dir_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default();

        if let Some(best) = pick_best_game_executable(dir_path, folder_name, true) {
            let best_str = best.to_string_lossy().to_string();
            let updated = self
                .db
                .relocate_recomp_installation(game_id, trimmed_dir, &best_str)
                .await?;
            return Ok(RelocateRecompResult {
                updated: true,
                needs_executable_selection: false,
                candidate_executables: candidates
                    .into_iter()
                    .map(|p| p.to_string_lossy().to_string())
                    .collect(),
                game: Some(updated),
                message: format!(
                    "Pasta atualizada com sucesso usando '{}'. Todo o histórico foi preservado.",
                    best.file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("executável")
                ),
            });
        }

        Ok(RelocateRecompResult {
            updated: false,
            needs_executable_selection: true,
            candidate_executables: Vec::new(),
            game: None,
            message: "Nenhum executável ou script (.exe, .bat, .cmd, .py) foi encontrado automaticamente nessa pasta. Selecione o arquivo principal manualmente.".into(),
        })
    }

    pub async fn list_reimport_exclusions(
        &self,
        provider_id: Option<&str>,
    ) -> Result<Vec<ReimportExclusionView>, CoreError> {
        Ok(self.db.list_reimport_exclusions(provider_id).await?)
    }

    pub async fn delete_reimport_exclusion(&self, exclusion_id: Uuid) -> Result<(), CoreError> {
        Ok(self.db.delete_reimport_exclusion(exclusion_id).await?)
    }

    pub async fn update_local_game_launch(
        &self,
        game_id: Uuid,
        input: &UpdateLocalLaunchInput,
    ) -> Result<GameDetail, CoreError> {
        let detail = self.db.get_game_detail(game_id).await?;
        let allow_recomp_scripts = detail
            .installations
            .iter()
            .any(|i| matches!(i.provider_id.as_str(), "recomps" | "gamewave"));

        let trimmed_exe = input.executable_path.trim();
        let validated_path = if allow_recomp_scripts {
            validate_recomp_launch_path(trimmed_exe)?
        } else {
            validate_executable_path(trimmed_exe)?
        };
        if is_batch_script_path(&validated_path) {
            validate_script_safe_args(&input.args)?;
        } else {
            validate_launch_args(&input.args)?;
        }
        if !validated_path.is_file() {
            return Err(CoreError::Config(format!(
                "Arquivo de inicialização não encontrado: {trimmed_exe}"
            )));
        }
        Ok(self.db.update_local_game_launch(game_id, input).await?)
    }
}

// ─── Helper functions (pure safe Rust, zero hardcoded user paths) ───

fn detect_emulator_user_data_dir(emulator_id: &str) -> Option<PathBuf> {
    let roaming = std::env::var_os("APPDATA").map(PathBuf::from);
    let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
    let profile = std::env::var_os("USERPROFILE").map(PathBuf::from);
    let docs = profile.as_ref().map(|p| p.join("Documents"));

    let candidates: Vec<PathBuf> = match emulator_id {
        "dolphin" => [
            roaming.as_ref().map(|p| p.join("Dolphin Emulator")),
            docs.as_ref().map(|p| p.join("Dolphin Emulator")),
        ]
        .into_iter()
        .flatten()
        .collect(),
        "shadps4" => [
            roaming.as_ref().map(|p| p.join("shadPS4")),
            local.as_ref().map(|p| p.join("shadPS4")),
        ]
        .into_iter()
        .flatten()
        .collect(),
        "pcsx2" => [
            roaming.as_ref().map(|p| p.join("PCSX2")),
            docs.as_ref().map(|p| p.join("PCSX2")),
        ]
        .into_iter()
        .flatten()
        .collect(),
        "duckstation" => [
            docs.as_ref().map(|p| p.join("DuckStation")),
            roaming.as_ref().map(|p| p.join("DuckStation")),
        ]
        .into_iter()
        .flatten()
        .collect(),
        "rpcs3" => [
            roaming.as_ref().map(|p| p.join("rpcs3")),
            local.as_ref().map(|p| p.join("rpcs3")),
        ]
        .into_iter()
        .flatten()
        .collect(),
        "ppsspp" => [
            docs.as_ref().map(|p| p.join("PPSSPP")),
            roaming.as_ref().map(|p| p.join("PPSSPP")),
        ]
        .into_iter()
        .flatten()
        .collect(),
        "retroarch" => [
            roaming.as_ref().map(|p| p.join("RetroArch")),
            Some(PathBuf::from("C:\\RetroArch-Win64")),
        ]
        .into_iter()
        .flatten()
        .collect(),
        _ => Vec::new(),
    };

    candidates.into_iter().find(|p| p.is_dir())
}

fn detect_emulator_executable(emulator_id: &str, exe_names: &[&str]) -> Option<PathBuf> {
    let mut search_dirs: Vec<PathBuf> = Vec::new();
    if let Some(pf) = std::env::var_os("ProgramFiles").map(PathBuf::from) {
        search_dirs.push(pf.join(match emulator_id {
            "dolphin" => "Dolphin",
            "shadps4" => "shadPS4",
            "pcsx2" => "PCSX2",
            "duckstation" => "DuckStation",
            "rpcs3" => "RPCS3",
            "ppsspp" => "PPSSPP",
            "retroarch" => "RetroArch",
            _ => emulator_id,
        }));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        let programs = local.join("Programs");
        for sub in [
            emulator_id,
            "Dolphin",
            "Dolphin-x64",
            "shadPS4",
            "PCSX2",
            "DuckStation",
            "RPCS3",
            "PPSSPP",
            "RetroArch",
        ] {
            let dir = programs.join(sub);
            if dir.is_dir() {
                search_dirs.push(dir);
            }
        }
    }
    if emulator_id == "retroarch" {
        search_dirs.push(PathBuf::from("C:\\RetroArch-Win64"));
    }

    for dir in search_dirs {
        for exe in exe_names {
            let candidate = dir.join(exe);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn collect_save_backup_targets(emulators: &[EmulatorView]) -> Vec<SaveBackupTarget> {
    let mut targets = Vec::new();
    for emu in emulators {
        let Some(ref data_dir_str) = emu.user_data_dir else {
            continue;
        };
        let root = Path::new(data_dir_str);
        if !root.is_dir() {
            continue;
        }

        let sub_candidates: &[(&str, &str)] = match emu.id.as_str() {
            "dolphin" => &[
                ("GC", "Dolphin · Memory Cards GameCube"),
                ("Wii\\title", "Dolphin · Saves Wii"),
                ("StateSaves", "Dolphin · Save States"),
                ("GBA\\Saves", "Dolphin · Saves GBA"),
            ],
            "shadps4" => &[
                ("user\\savedata", "shadPS4 · Savedata PS4"),
                ("savedata", "shadPS4 · Savedata PS4"),
                ("game_data", "shadPS4 · Game Data & Troféus"),
            ],
            "pcsx2" => &[
                ("memcards", "PCSX2 · Memory Cards PS2"),
                ("sstates", "PCSX2 · Save States"),
            ],
            "duckstation" => &[
                ("memcards", "DuckStation · Memory Cards PS1"),
                ("savestates", "DuckStation · Save States"),
            ],
            "rpcs3" => &[
                ("dev_hdd0\\home\\00000001\\savedata", "RPCS3 · Savedata PS3"),
                ("dev_hdd0\\home\\00000001\\trophy", "RPCS3 · Troféus PS3"),
            ],
            "ppsspp" => &[("PSP\\SAVEDATA", "PPSSPP · Savedata PSP")],
            "retroarch" => &[
                ("saves", "RetroArch · Saves"),
                ("states", "RetroArch · Save States"),
            ],
            _ => &[],
        };

        for (rel, label) in sub_candidates {
            let full = root.join(rel);
            if full.is_dir() {
                let (file_count, size_bytes) = count_dir_files_safe(&full, 0);
                targets.push(SaveBackupTarget {
                    source_id: format!(
                        "{}:{}",
                        emu.id,
                        rel.replace('\\', "_").to_ascii_lowercase()
                    ),
                    source_label: (*label).to_string(),
                    source_path: full.to_string_lossy().to_string(),
                    file_count,
                    size_bytes,
                });
            }
        }
    }
    targets
}

fn default_extensions_for_system(system_code: &str) -> Vec<String> {
    match system_code.to_ascii_lowercase().as_str() {
        "ps1" => vec!["chd", "cue", "pbp", "bin", "iso"],
        "ps2" => vec!["iso", "chd", "gz", "cso", "bin"],
        "ps3" => vec!["iso", "bin"],
        "ps4" => vec!["pkg", "bin"],
        "psp" => vec!["iso", "cso", "chd", "pbp"],
        "gc" | "wii" => vec!["rvz", "iso", "gcz", "wbfs", "ciso", "dol", "wad"],
        "snes" => vec!["sfc", "smc", "zip"],
        "n64" => vec!["z64", "n64", "v64", "zip"],
        "gba" => vec!["gba", "zip"],
        "nds" => vec!["nds", "zip"],
        "md" => vec!["md", "gen", "bin", "zip"],
        "nes" => vec!["nes", "zip"],
        _ => vec!["iso", "chd", "rvz", "cso", "cue", "zip"],
    }
    .into_iter()
    .map(str::to_string)
    .collect()
}

fn collect_rom_files(dir: &Path, exts: &HashSet<String>, depth: u8, out: &mut Vec<PathBuf>) {
    if depth > 3 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        let path = entry.path();
        if ft.is_dir() {
            collect_rom_files(&path, exts, depth + 1, out);
        } else if ft.is_file()
            && let Some(ext) = path.extension().and_then(|e| e.to_str())
            && exts.contains(&ext.to_ascii_lowercase())
        {
            out.push(path);
        }
    }
}

/// Cleans common ROM region/revision tags like `(USA)`, `(En,Pt)`, `[!]` into a neat display title.
pub fn clean_rom_title(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut paren_depth = 0u32;
    let mut bracket_depth = 0u32;

    for ch in raw.chars() {
        match ch {
            '(' => paren_depth += 1,
            ')' => paren_depth = paren_depth.saturating_sub(1),
            '[' => bracket_depth += 1,
            ']' => bracket_depth = bracket_depth.saturating_sub(1),
            _ if paren_depth == 0 && bracket_depth == 0 => {
                if ch == '_' {
                    out.push(' ');
                } else {
                    out.push(ch);
                }
            }
            _ => {}
        }
    }

    let cleaned = out.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.is_empty() {
        raw.trim().to_string()
    } else {
        cleaned
    }
}

fn is_batch_script_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("bat") || e.eq_ignore_ascii_case("cmd"))
}

fn write_m3u_playlist(data_dir: &Path, stable_key: &str, disc_paths: &[String]) -> Option<String> {
    use std::fmt::Write as _;

    use sha2::{Digest, Sha256};

    if disc_paths.len() < 2 {
        return None;
    }
    let playlists_dir = data_dir.join("playlists");
    std::fs::create_dir_all(&playlists_dir).ok()?;
    let mut hasher = Sha256::new();
    hasher.update(stable_key.as_bytes());
    let bytes = hasher.finalize();
    let mut hex_slug = String::with_capacity(20);
    for b in bytes.iter().take(10) {
        let _ = write!(&mut hex_slug, "{b:02x}");
    }
    let m3u_path = playlists_dir.join(format!("{hex_slug}.m3u"));
    let content = format!("{}\r\n", disc_paths.join("\r\n"));
    std::fs::write(&m3u_path, content).ok()?;
    Some(m3u_path.to_string_lossy().to_string())
}

fn pick_best_game_executable(
    game_dir: &Path,
    folder_name: &str,
    include_scripts: bool,
) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    collect_candidate_exes(game_dir, 0, include_scripts, &mut candidates);
    if candidates.is_empty() {
        return None;
    }

    let folder_norm = folder_name
        .to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect::<String>();

    candidates.sort_by(|a, b| {
        let score = |p: &Path| -> (u8, u8, u64) {
            let depth = p
                .strip_prefix(game_dir)
                .map(|r| r.components().count())
                .unwrap_or(9);
            let is_exe = p
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("exe"));
            let stem = p
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or_default()
                .to_ascii_lowercase()
                .chars()
                .filter(|c| c.is_alphanumeric())
                .collect::<String>();
            let matches_folder = !folder_norm.is_empty()
                && !stem.is_empty()
                && (folder_norm.contains(&stem) || stem.contains(&folder_norm));
            let matches_launch_kw = PREFERRED_SCRIPT_LAUNCH_KEYWORDS
                .iter()
                .any(|kw| stem == *kw || stem.starts_with(kw) || stem.ends_with(kw));

            let tier = if is_exe && depth <= 1 {
                3u8
            } else if is_exe || (depth <= 1 && (matches_folder || matches_launch_kw)) {
                2u8
            } else if depth <= 1 {
                1u8
            } else {
                0u8
            };

            let name_match = if matches_folder {
                2u8
            } else if matches_launch_kw || depth <= 1 {
                1u8
            } else {
                0u8
            };
            let size = std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
            (tier, name_match, size)
        };
        score(b).cmp(&score(a))
    });

    candidates.into_iter().next()
}

fn collect_candidate_exes(dir: &Path, depth: u8, include_scripts: bool, out: &mut Vec<PathBuf>) {
    if depth > 2 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        let path = entry.path();
        if ft.is_dir() {
            let dname = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if dname.contains("redist")
                || dname.contains("directx")
                || dname.contains("crash")
                || matches!(
                    dname.as_str(),
                    "venv" | ".venv" | "__pycache__" | "node_modules" | ".git" | "site-packages"
                )
            {
                continue;
            }
            collect_candidate_exes(&path, depth + 1, include_scripts, out);
        } else if ft.is_file() {
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map(str::to_ascii_lowercase)
                .unwrap_or_default();
            let lower = entry.file_name().to_string_lossy().to_ascii_lowercase();

            if ext == "exe" {
                if IGNORED_SCAN_EXE_SUBSTRINGS
                    .iter()
                    .any(|bad| lower.contains(bad))
                {
                    continue;
                }
                out.push(path);
            } else if include_scripts && matches!(ext.as_str(), "bat" | "cmd" | "py" | "pyw") {
                if IGNORED_SCAN_SCRIPT_SUBSTRINGS
                    .iter()
                    .any(|bad| lower.contains(bad))
                {
                    continue;
                }
                if validate_recomp_launch_path(&path.to_string_lossy()).is_ok() {
                    out.push(path);
                }
            }
        }
    }
}

fn count_dir_files_safe(dir: &Path, depth: u8) -> (usize, u64) {
    if depth > 8 {
        return (0, 0);
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return (0, 0);
    };
    let mut files = 0usize;
    let mut bytes = 0u64;
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        if ft.is_file() {
            files += 1;
            if let Ok(m) = entry.metadata() {
                bytes = bytes.saturating_add(m.len());
            }
        } else if ft.is_dir() {
            let (cf, cb) = count_dir_files_safe(&entry.path(), depth + 1);
            files += cf;
            bytes = bytes.saturating_add(cb);
        }
    }
    (files, bytes)
}

fn copy_dir_safe(
    src: &Path,
    dst: &Path,
    depth: u8,
    file_count: &mut usize,
    total_bytes: &mut u64,
) -> Result<(), CoreError> {
    if depth > 8 {
        return Ok(());
    }
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)?.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        let s = entry.path();
        let d = dst.join(entry.file_name());
        if ft.is_dir() {
            copy_dir_safe(&s, &d, depth + 1, file_count, total_bytes)?;
        } else if ft.is_file() {
            let copied = std::fs::copy(&s, &d)?;
            *file_count += 1;
            *total_bytes = total_bytes.saturating_add(copied);
        }
    }
    Ok(())
}

fn parse_ra_timestamp(raw: &str) -> Option<DateTime<Utc>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.with_timezone(&Utc));
    }
    if let Ok(naive) = chrono::NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S") {
        return Some(naive.and_utc());
    }
    None
}

fn collect_trophy_xml_files(
    dir: &Path,
    emu_label: &str,
    depth: u8,
    out: &mut Vec<(String, PathBuf)>,
) {
    if depth > 6 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        let path = entry.path();
        if ft.is_dir() {
            collect_trophy_xml_files(&path, emu_label, depth + 1, out);
        } else if ft.is_file() {
            let fname = entry.file_name().to_string_lossy().to_ascii_uppercase();
            if fname == "TROP.XML"
                || fname == "TROPCONF.SFM"
                || (fname.starts_with("NPWR") && fname.ends_with(".XML"))
            {
                out.push((emu_label.to_string(), path));
            }
        }
    }
}

#[derive(Debug, Default)]
struct ParsedTrophyFile {
    npcommid: Option<String>,
    title_name: Option<String>,
    trophies: Vec<ParsedTrophy>,
}

#[derive(Debug)]
struct ParsedTrophy {
    id: String,
    name: String,
    detail: Option<String>,
    grade: String,
    is_hidden: bool,
    is_unlocked: bool,
    unlocked_at: Option<DateTime<Utc>>,
}

/// Safe, zero-dependency pure-Rust parser for shadPS4 `TROP.XML` / `NPWR*_00.XML` and RPCS3 `TROPCONF.SFM`.
fn parse_playstation_trophy_xml(xml: &str) -> ParsedTrophyFile {
    let mut out = ParsedTrophyFile {
        npcommid: extract_xml_tag_text(xml, "npcommid"),
        title_name: extract_xml_tag_text(xml, "title-name"),
        trophies: Vec::new(),
    };

    let mut rest = xml;
    while let Some(start) = rest.find("<trophy ") {
        let after_start = &rest[start..];
        let Some(open_end) = after_start.find('>') else {
            break;
        };
        let open_tag = &after_start[..=open_end];
        let is_self_closing = open_tag.ends_with("/>");

        let (body, advance_by) = if is_self_closing {
            ("", open_end + 1)
        } else if let Some(close_idx) = after_start[open_end + 1..].find("</trophy>") {
            let b = &after_start[open_end + 1..open_end + 1 + close_idx];
            (b, open_end + 1 + close_idx + "</trophy>".len())
        } else {
            ("", open_end + 1)
        };

        let id = extract_xml_attr(open_tag, "id").unwrap_or_default();
        if !id.is_empty() {
            let grade = extract_xml_attr(open_tag, "ttype").unwrap_or_else(|| "B".into());
            let is_hidden = extract_xml_attr(open_tag, "hidden")
                .is_some_and(|v| v.eq_ignore_ascii_case("yes") || v.eq_ignore_ascii_case("true"));
            let is_unlocked = extract_xml_attr(open_tag, "unlockstate")
                .is_some_and(|v| v.eq_ignore_ascii_case("true") || v == "1");
            let unlocked_at = if is_unlocked {
                extract_xml_attr(open_tag, "timestamp")
                    .and_then(|s| s.parse::<i64>().ok())
                    .filter(|&ts| ts > 0)
                    .and_then(|ts| DateTime::<Utc>::from_timestamp(ts, 0))
            } else {
                None
            };
            let name =
                extract_xml_tag_text(body, "name").unwrap_or_else(|| format!("Troféu #{id}"));
            let detail = extract_xml_tag_text(body, "detail");

            out.trophies.push(ParsedTrophy {
                id,
                name,
                detail,
                grade,
                is_hidden,
                is_unlocked,
                unlocked_at,
            });
        }

        rest = &after_start[advance_by..];
    }

    out
}

fn extract_xml_attr(tag: &str, attr_name: &str) -> Option<String> {
    let needle = format!("{attr_name}=\"");
    let idx = tag.find(&needle)?;
    let after = &tag[idx + needle.len()..];
    let end = after.find('"')?;
    Some(xml_unescape(after[..end].trim()))
}

fn extract_xml_tag_text(xml: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = xml.find(&open)?;
    let after = &xml[start + open.len()..];
    let end = after.find(&close)?;
    let text = xml_unescape(after[..end].trim());
    (!text.is_empty()).then_some(text)
}

fn xml_unescape(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;

    #[test]
    fn cleans_rom_filenames_into_readable_titles() {
        assert_eq!(
            clean_rom_title("Super_Mario_Sunshine (USA) [!].rvz"),
            "Super Mario Sunshine .rvz"
        );
        assert_eq!(
            clean_rom_title("Shadow of the Colossus (USA) (En,Fr,Es)"),
            "Shadow of the Colossus"
        );
    }

    #[test]
    fn parses_shadps4_trop_xml_with_unlockstate_and_timestamp() {
        let xml = r#"<?xml version="1.0" encoding="utf-8"?>
        <trophyconf version="1.1">
            <npcommid>NPWR06399_00</npcommid>
            <title-name>Bloodborne</title-name>
            <trophy id="000" hidden="no" ttype="P" pid="000" unlockstate="false">
                <name>Bloodborne</name>
                <detail>All trophies acquired. Hats off!</detail>
            </trophy>
            <trophy id="021" hidden="yes" ttype="B" pid="000" unlockstate="true" timestamp="1743857482">
                <name>Cleric Beast</name>
                <detail>Defeat Cleric Beast</detail>
            </trophy>
        </trophyconf>"#;

        let parsed = parse_playstation_trophy_xml(xml);
        assert_eq!(parsed.npcommid.as_deref(), Some("NPWR06399_00"));
        assert_eq!(parsed.title_name.as_deref(), Some("Bloodborne"));
        assert_eq!(parsed.trophies.len(), 2);
        assert!(!parsed.trophies[0].is_unlocked);
        assert_eq!(parsed.trophies[0].grade, "P");
        assert!(parsed.trophies[1].is_unlocked);
        assert!(parsed.trophies[1].is_hidden);
        assert!(parsed.trophies[1].unlocked_at.is_some());
    }

    #[tokio::test]
    async fn scans_local_games_folder_ignoring_uninstallers_and_imports_batch()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let db = NexusDatabase::connect_in_memory().await?;
        let paths = NexusPaths::from_root(tmp.path().join("nexus_data"))?;
        db.upsert_provider_descriptor(&nexus_domain::ProviderDescriptor {
            id: "hydra".into(),
            display_name: "Hydra".into(),
            category: nexus_domain::ProviderCategory::Specialized,
            adapter_version: "0.4.0".into(),
            implementation_status: nexus_domain::ImplementationStatus::Implemented,
            validation_status: nexus_domain::ValidationStatus::ValidatedWithRealData,
            capabilities: vec![],
        })
        .await?;

        let games_root = tmp.path().join("LocalGames");
        let g1_dir = games_root.join("Hollow Knight");
        std::fs::create_dir_all(&g1_dir)?;
        std::fs::write(g1_dir.join("unins000.exe"), b"MZuninstaller")?;
        std::fs::write(
            g1_dir.join("hollow_knight.exe"),
            b"MZgamebinarypayload123456",
        )?;

        let svc = ClassicsService::new(db.clone(), paths)?;
        let scanned = svc
            .scan_local_games_folder(&games_root.to_string_lossy(), false)
            .await?;
        assert_eq!(scanned.len(), 1);
        assert_eq!(scanned[0].title, "Hollow Knight");
        assert!(scanned[0].executable_path.ends_with("hollow_knight.exe"));

        let res = svc
            .import_scanned_local_games(
                "hydra",
                &[BatchImportLocalGameItem {
                    title: scanned[0].title.clone(),
                    executable_path: scanned[0].executable_path.clone(),
                    working_dir: None,
                    args: vec![],
                    monitor_process_name: None,
                }],
            )
            .await?;
        assert_eq!(res.imported, 1);
        assert_eq!(res.skipped, 0);
        Ok(())
    }

    #[tokio::test]
    async fn imports_emulator_local_trophy_xml_into_sqlite()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let db = NexusDatabase::connect_in_memory().await?;
        let paths = NexusPaths::from_root(tmp.path().join("nexus_data"))?;
        let xml_path = tmp.path().join("TROP.XML");
        std::fs::write(
            &xml_path,
            r#"<trophyconf><npcommid>NPWR99999_00</npcommid><title-name>Bloodborne</title-name><trophy id="001" hidden="no" ttype="G" unlockstate="true" timestamp="1743857482"><name>Yharnam Sunrise</name><detail>Live another day.</detail></trophy></trophyconf>"#,
        )?;

        let svc = ClassicsService::new(db.clone(), paths)?;
        let summary = svc
            .import_emulator_trophy_files(&[("shadPS4".into(), xml_path)])
            .await?;
        assert_eq!(summary.games_synced, 1);
        assert_eq!(summary.achievements_upserted, 1);
        assert_eq!(summary.unlocked_found, 1);

        let overview = db.get_achievements_overview(Some("classics")).await?;
        assert_eq!(overview.games_with_achievements, 1);
        assert_eq!(overview.perfect_games_count, 1);
        assert_eq!(overview.by_game[0].source, AchievementSource::EmulatorLocal);
        Ok(())
    }

    #[tokio::test]
    async fn adds_lists_and_deletes_user_recomp_alongside_gamewave_ports()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let db = NexusDatabase::connect_in_memory().await?;
        let paths = NexusPaths::from_root(tmp.path().join("nexus_data"))?;
        let exe_path = tmp.path().join("Zelda64Recompiled.exe");
        std::fs::write(&exe_path, b"MZrecompbinary")?;

        let svc = ClassicsService::new(db.clone(), paths)?;
        let created = svc
            .add_recomp_game(&AddRecompInput {
                title: "Majora's Mask Recompiled".into(),
                executable_path: exe_path.to_string_lossy().to_string(),
                source_platform: Some("Nintendo 64".into()),
                working_dir: None,
                args: vec!["--fullscreen".into()],
                project_url: Some("https://github.com/Zelda64Recomp/Zelda64Recomp".into()),
                monitor_process_name: None,
            })
            .await?;

        assert_eq!(created.canonical_title, "Majora's Mask Recompiled");
        assert_eq!(created.installations.len(), 1);
        assert_eq!(
            created.installations[0].launch_targets[0].target_value,
            exe_path.to_string_lossy()
        );

        let listed = db
            .list_games(&nexus_domain::LibraryFilter {
                provider_ids: vec!["recomps".into(), "gamewave".into()],
                ..Default::default()
            })
            .await?;
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].canonical_title, "Majora's Mask Recompiled");

        svc.delete_recomp_game(created.id).await?;
        let after = db
            .list_games(&nexus_domain::LibraryFilter {
                provider_ids: vec!["recomps".into()],
                ..Default::default()
            })
            .await?;
        assert!(after.is_empty());
        Ok(())
    }

    #[tokio::test]
    async fn supports_py_and_bat_recomps_in_manual_add_edit_and_batch_scan()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let db = NexusDatabase::connect_in_memory().await?;
        let paths = NexusPaths::from_root(tmp.path().join("nexus_data"))?;

        let recomps_root = tmp.path().join("Recomps");
        let py_dir = recomps_root.join("Bloodborne PS4 Tool");
        let bat_dir = recomps_root.join("Astro PS5 Port");
        std::fs::create_dir_all(py_dir.join("venv"))?;
        std::fs::create_dir_all(&bat_dir)?;
        std::fs::write(py_dir.join("setup.py"), b"# setup ignored")?;
        std::fs::write(py_dir.join("venv").join("activate.py"), b"# venv ignored")?;
        let py_main = py_dir.join("run_recomp.py");
        std::fs::write(&py_main, b"print('ok')")?;
        std::fs::write(bat_dir.join("install.bat"), b"@echo off")?;
        let bat_launch = bat_dir.join("play.bat");
        std::fs::write(&bat_launch, b"@echo off\r\necho play\r\n")?;

        let svc = ClassicsService::new(db.clone(), paths)?;

        // Without include_scripts (Hydra mode), scripts are ignored.
        let without_scripts = svc
            .scan_local_games_folder(&recomps_root.to_string_lossy(), false)
            .await?;
        assert!(without_scripts.is_empty());

        // With include_scripts (Recomps mode), both .py and .bat entrypoints are discovered.
        let with_scripts = svc
            .scan_local_games_folder(&recomps_root.to_string_lossy(), true)
            .await?;
        assert_eq!(with_scripts.len(), 2);
        assert!(
            with_scripts
                .iter()
                .any(|c| c.executable_path.ends_with("run_recomp.py"))
        );
        assert!(
            with_scripts
                .iter()
                .any(|c| c.executable_path.ends_with("play.bat"))
        );

        // Manual add with .py and PS4 origin
        let added = svc
            .add_recomp_game(&AddRecompInput {
                title: "Bloodborne PC Launcher".into(),
                executable_path: py_main.to_string_lossy().to_string(),
                source_platform: Some("PlayStation 4".into()),
                working_dir: None,
                args: vec!["--fps".into(), "60".into()],
                project_url: None,
                monitor_process_name: None,
            })
            .await?;
        assert_eq!(
            added.installations[0].launch_targets[0].target_value,
            py_main.to_string_lossy()
        );

        // Quick launch edit swapping to .bat
        let edited = svc
            .update_local_game_launch(
                added.id,
                &UpdateLocalLaunchInput {
                    executable_path: bat_launch.to_string_lossy().to_string(),
                    working_dir: Some(bat_dir.to_string_lossy().to_string()),
                    args: vec!["--windowed".into()],
                    monitor_process_name: None,
                },
            )
            .await?;
        assert_eq!(
            edited.installations[0].launch_targets[0].target_value,
            bat_launch.to_string_lossy()
        );

        // Batch import of .bat into recomps succeeds
        let imported = svc
            .import_scanned_local_games(
                "recomps",
                &[BatchImportLocalGameItem {
                    title: "Astro PS5 Port".into(),
                    executable_path: bat_launch.to_string_lossy().to_string(),
                    working_dir: Some(bat_dir.to_string_lossy().to_string()),
                    args: vec![],
                    monitor_process_name: None,
                }],
            )
            .await?;
        assert_eq!(imported.imported, 1);
        assert_eq!(imported.skipped, 0);
        Ok(())
    }

    #[tokio::test]
    async fn groups_multidisc_roms_preserving_versions_and_generates_m3u()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let db = NexusDatabase::connect_in_memory().await?;
        let paths = NexusPaths::from_root(tmp.path().join("nexus_data"))?;
        let svc = ClassicsService::new(db.clone(), paths)?;
        svc.refresh_emulators().await?;

        let ps1_dir = tmp.path().join("PS1");
        std::fs::create_dir_all(&ps1_dir)?;
        std::fs::write(
            ps1_dir.join("Metal Gear Solid (Disco 1) (BR).chd"),
            b"disc1payload",
        )?;
        std::fs::write(
            ps1_dir.join("Metal Gear Solid (Disco 2) (BR).chd"),
            b"disc2payload",
        )?;
        std::fs::write(
            ps1_dir.join("Metal Gear Solid (Disc 1) (USA).chd"),
            b"usadisc1",
        )?;
        std::fs::write(ps1_dir.join("Spider-Man (USA).chd"), b"spidey1")?;
        std::fs::write(ps1_dir.join("Spider-Man 2 (USA).chd"), b"spidey2")?;

        svc.add_rom_folder(&AddRomFolderInput {
            emulator_id: "duckstation".into(),
            system_code: "ps1".into(),
            system_name: "PlayStation 1".into(),
            folder_path: ps1_dir.to_string_lossy().to_string(),
            extensions: vec!["chd".into()],
        })
        .await?;

        let summary = svc.scan_rom_folders().await?;
        // 4 distinct games: MGS (BR 2-disc), MGS (USA 1-disc), Spider-Man, Spider-Man 2
        assert_eq!(summary.roms_discovered, 4);

        let games = db
            .list_games(&nexus_domain::LibraryFilter {
                provider_id: Some("classics".into()),
                ..Default::default()
            })
            .await?;
        assert_eq!(games.len(), 4);

        let mgs_br = games
            .iter()
            .find(|g| g.canonical_title == "Metal Gear Solid" && g.disc_count == 2)
            .ok_or("MGS BR 2-disc game missing")?;
        let detail = db.get_game_detail(mgs_br.id).await?;
        assert_eq!(detail.discs.len(), 2);
        assert_eq!(detail.discs[0].disc_number, 1);
        assert_eq!(detail.discs[1].disc_number, 2);
        assert!(detail.discs[0].is_available);
        assert!(detail.discs[1].is_available);
        assert!(detail.m3u_playlist_path.is_some());
        Ok(())
    }

    #[tokio::test]
    async fn verifies_relocates_soft_removes_and_recovers_recomp_with_history()
    -> Result<(), Box<dyn std::error::Error>> {
        let tmp = TempDir::new()?;
        let db = NexusDatabase::connect_in_memory().await?;
        let paths = NexusPaths::from_root(tmp.path().join("nexus_data"))?;
        let svc = ClassicsService::new(db.clone(), paths)?;

        let dir_v1 = tmp.path().join("RecompV1");
        let dir_v2 = tmp.path().join("RecompV2");
        std::fs::create_dir_all(&dir_v1)?;
        std::fs::create_dir_all(&dir_v2)?;
        let exe_v1 = dir_v1.join("PortGame.exe");
        let exe_v2 = dir_v2.join("PortGame.exe");
        std::fs::write(&exe_v1, b"MZrecompv1")?;
        std::fs::write(&exe_v2, b"MZrecompv2")?;

        let created = svc
            .add_recomp_game(&AddRecompInput {
                title: "Shadow Port".into(),
                executable_path: exe_v1.to_string_lossy().to_string(),
                source_platform: Some("PlayStation 4".into()),
                working_dir: None,
                args: vec!["--60fps".into()],
                project_url: None,
                monitor_process_name: None,
            })
            .await?;

        // Mark favorite and record play session
        db.update_game_user_data(
            created.id,
            &nexus_domain::UpdateGameUserData {
                is_favorite: Some(true),
                personal_notes: Some("Roda perfeito!".into()),
                ..Default::default()
            },
        )
        .await?;
        let sess_id = db
            .start_play_session(
                created.id,
                None,
                "recomps",
                Some("PortGame.exe"),
                Some(1234),
            )
            .await?;
        db.finish_play_session(sess_id, 5400).await?;

        // 1. Delete folder physically -> verification marks unavailable without deleting history
        std::fs::remove_dir_all(&dir_v1)?;
        let verif = svc.verify_recomps_installations().await?;
        assert_eq!(verif.unavailable, 1);
        assert_eq!(verif.changed, 1);

        let after_del = db.get_game_detail(created.id).await?;
        assert_eq!(
            after_del.installations[0].install_state,
            InstallState::Uninstalled
        );
        assert!(after_del.is_favorite);
        assert_eq!(after_del.total_playtime_seconds, 5400);

        // 2. Relocate to dir_v2 -> becomes available again, preserves game ID, favorite, notes, args & playtime
        let relocated = svc
            .relocate_recomp_installation(created.id, &dir_v2.to_string_lossy(), None)
            .await?;
        assert!(relocated.updated);
        let rel_game = relocated.game.ok_or("missing relocated game")?;
        assert_eq!(rel_game.id, created.id);
        assert_eq!(
            rel_game.installations[0].install_state,
            InstallState::Installed
        );
        assert_eq!(
            rel_game.installations[0].launch_targets[0].allowed_args,
            vec!["--60fps"]
        );
        assert!(rel_game.is_favorite);
        assert_eq!(rel_game.total_playtime_seconds, 5400);

        // 3. Soft remove -> disappears from active library, records exclusion, preserves sessions in statistics
        let removed = svc.remove_recomp_from_launcher(created.id, false).await?;
        assert!(removed.history_preserved);
        assert!(removed.exclusion_recorded);
        assert!(exe_v2.is_file()); // physical file NEVER deleted!

        let active = db
            .list_games(&nexus_domain::LibraryFilter {
                provider_ids: vec!["recomps".into()],
                ..Default::default()
            })
            .await?;
        assert!(active.is_empty());

        let stats = db.get_gamer_statistics_overview().await?;
        assert_eq!(stats.total_sessions_count, 1);
        assert_eq!(stats.nexus_tracked_seconds, 5400);

        // Reimport exclusion prevents auto-import
        assert!(
            db.is_excluded_from_reimport("recomps", "Shadow Port", &dir_v2.to_string_lossy())
                .await?
        );

        // 4. Re-adding manually recovers original game ID & preserved history without duplicates!
        let recovered = svc
            .add_recomp_game(&AddRecompInput {
                title: "Shadow Port".into(),
                executable_path: exe_v2.to_string_lossy().to_string(),
                source_platform: Some("PlayStation 4".into()),
                working_dir: None,
                args: vec![],
                project_url: None,
                monitor_process_name: None,
            })
            .await?;
        assert_eq!(recovered.id, created.id);
        assert!(recovered.is_favorite);
        assert_eq!(recovered.total_playtime_seconds, 5400);
        assert_eq!(recovered.personal_notes.as_deref(), Some("Roda perfeito!"));
        Ok(())
    }
}
