use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use nexus_core::auth::{LoopbackCallbackServer, generate_pkce_session};
use nexus_core::events::{DiscoveryProgressEvent, EventSink};
use nexus_core::logging::init_logging;
use nexus_core::{NexusCore, NexusPaths};
use nexus_domain::{
    AccountView, AchievementSyncProgressEvent, AchievementSyncSummary, AchievementsOverview,
    ActiveSessionEvent, AddRecompInput, AddRomFolderInput, ArtworkKind, BatchArtworkProgressEvent,
    BatchArtworkSummary, BatchImportLocalGameItem, BatchImportSummary, ClassicsOverview,
    CollectionView, ConflictResolutionAction, CreateCollectionInput, CreateTagInput,
    CreateWishlistItemInput, DashboardSummary, DiscoverySummary, EmulatorView, ExportBackupResult,
    GameAchievementSummary, GameCardSummary, GameDetail, GameDlcsView, GameWaveCatalogView,
    GamerStatisticsOverview, ImportConflictView, LaunchStatusEvent, LibraryFilter,
    MAX_ARTWORK_BYTES, ManualGameInput, OAuthStartResult, PlaySessionView, ProviderStatusView,
    RandomizerInput, RandomizerResult, RecompVerificationSummary, ReimportExclusionView,
    RelocateRecompResult, RemoveRecompResult, RetroAchievementsStatus, RomFolderView,
    RomScanSummary, SaveBackupRecord, ScannedLocalGameCandidate, SteamGridDbAsset, SteamGridDbGame,
    SteamGridDbStatus, SteamWebApiStatus, SteamWebApiSyncSummary, StorageOverview,
    SyncProgressEvent, SyncProviderResult, SyncRunView, SyncSummary, TagView, UpdateGameUserData,
    UpdateLocalLaunchInput, WishlistItemView, WishlistSyncSummary, detect_valid_image_extension,
};
use serde::Serialize;
use tauri::http::{Response, StatusCode};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tracing::{error, info};
use uuid::Uuid;

struct AppState {
    core: Arc<NexusCore>,
    minimize_to_tray_on_close: Arc<AtomicBool>,
    minimize_to_tray_on_launch: Arc<AtomicBool>,
    _log_guard: Option<tracing_appender::non_blocking::WorkerGuard>,
}

fn parse_bool_pref(raw: Option<&str>) -> bool {
    matches!(
        raw.map(str::trim),
        Some("true") | Some("TRUE") | Some("1") | Some("\"true\"")
    )
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

struct TauriEventSink {
    app: AppHandle,
}

impl EventSink for TauriEventSink {
    fn emit_discovery_progress(&self, event: DiscoveryProgressEvent) {
        let _ = self.app.emit("nexus://discovery-progress", event);
    }

    fn emit_discovery_completed(&self, summary: DiscoverySummary) {
        let _ = self.app.emit("nexus://discovery-completed", summary);
    }

    fn emit_launch_status(&self, event: LaunchStatusEvent) {
        let _ = self.app.emit("nexus://launch-status", event);
    }

    fn emit_batch_artwork_progress(&self, event: BatchArtworkProgressEvent) {
        let _ = self.app.emit("nexus://batch-artwork-progress", event);
    }

    fn emit_sync_progress(&self, event: SyncProgressEvent) {
        let _ = self.app.emit("nexus://sync-progress", event);
    }

    fn emit_sync_completed(&self, summary: SyncSummary) {
        let _ = self.app.emit("nexus://sync-completed", summary);
    }

    fn emit_session_updated(&self, event: ActiveSessionEvent) {
        let _ = self.app.emit("nexus://session-updated", event);
    }

    fn emit_achievement_sync_progress(&self, event: AchievementSyncProgressEvent) {
        let _ = self.app.emit("nexus://achievement-sync-progress", event);
    }
}

#[derive(Debug, Serialize)]
struct DiagnosticsSnapshot {
    app_version: String,
    data_dir: String,
    logs_dir: String,
    db_path: String,
    total_games: usize,
    installed_games: usize,
    providers_count: usize,
}

fn parse_uuid(raw: &str) -> Result<Uuid, String> {
    Uuid::parse_str(raw.trim()).map_err(|_| format!("ID inválido: {raw}"))
}

#[tauri::command]
async fn get_dashboard_summary(state: State<'_, AppState>) -> Result<DashboardSummary, String> {
    state
        .core
        .get_dashboard_summary()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_games(
    state: State<'_, AppState>,
    filter: Option<LibraryFilter>,
) -> Result<Vec<GameCardSummary>, String> {
    state
        .core
        .list_games(&filter.unwrap_or_default())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_game_media(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<Option<nexus_core::game_media::GameMedia>, String> {
    nexus_core::game_media::get(state.core.db(), parse_uuid(&game_id)?)
        .await
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn refresh_game_media(
    state: State<'_, AppState>,
    game_id: String,
    candidate_id: Option<String>,
) -> Result<nexus_core::game_media::GameMedia, String> {
    let candidate = candidate_id.as_deref().map(parse_uuid).transpose()?;
    nexus_core::game_media::refresh(
        state.core.db(),
        state.core.paths(),
        parse_uuid(&game_id)?,
        candidate,
    )
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn classify_steam_software(state: State<'_, AppState>) -> Result<u64, String> {
    state
        .core
        .classify_steam_software()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_game_descriptions(
    state: State<'_, AppState>,
    game_id: String,
    query: String,
) -> Result<nexus_core::descriptions::DescriptionSearch, String> {
    nexus_core::descriptions::search_descriptions(state.core.db(), parse_uuid(&game_id)?, &query)
        .await
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn get_description_provenance(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<Option<nexus_core::descriptions::DescriptionProvenance>, String> {
    nexus_core::descriptions::description_provenance(state.core.db(), parse_uuid(&game_id)?)
        .await
        .map_err(|e| e.to_string())
}
#[tauri::command]
async fn apply_game_description(
    state: State<'_, AppState>,
    game_id: String,
    candidate_id: String,
    translate: bool,
) -> Result<GameDetail, String> {
    nexus_core::descriptions::apply_description(
        state.core.db(),
        parse_uuid(&game_id)?,
        parse_uuid(&candidate_id)?,
        translate,
    )
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
async fn save_manual_description(
    state: State<'_, AppState>,
    game_id: String,
    text: String,
) -> Result<GameDetail, String> {
    nexus_core::descriptions::save_manual_description(state.core.db(), parse_uuid(&game_id)?, &text)
        .await
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn description_credentials_status() -> Result<Vec<String>, String> {
    nexus_core::descriptions::description_credentials_status().map_err(|e| e.to_string())
}
#[tauri::command]
fn set_description_credential(name: String, value: String) -> Result<(), String> {
    nexus_core::descriptions::set_description_credential(&name, &value).map_err(|e| e.to_string())
}

#[tauri::command]
async fn fill_missing_game_description(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<GameDetail, String> {
    state
        .core
        .fill_missing_game_description(parse_uuid(&game_id)?)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_game_detail(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<GameDetail, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .get_game_detail(id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_game_user_data(
    state: State<'_, AppState>,
    game_id: String,
    patch: UpdateGameUserData,
) -> Result<GameDetail, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .update_game_user_data(id, &patch)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_manual_game(
    state: State<'_, AppState>,
    input: ManualGameInput,
) -> Result<GameDetail, String> {
    state
        .core
        .add_manual_game(&input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_manual_game(
    state: State<'_, AppState>,
    game_id: String,
    input: ManualGameInput,
) -> Result<GameDetail, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .update_manual_game(id, &input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_manual_game(state: State<'_, AppState>, game_id: String) -> Result<(), String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .delete_manual_game(id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_preferred_platform(
    state: State<'_, AppState>,
    game_id: String,
    provider_id: String,
    installation_id: Option<String>,
) -> Result<GameDetail, String> {
    let g_id = parse_uuid(&game_id)?;
    let inst_id = match installation_id {
        Some(raw) => Some(parse_uuid(&raw)?),
        None => None,
    };
    state
        .core
        .set_preferred_platform(g_id, provider_id.trim(), inst_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn merge_games(
    state: State<'_, AppState>,
    target_game_id: String,
    source_game_id: String,
) -> Result<GameDetail, String> {
    let target = parse_uuid(&target_game_id)?;
    let source = parse_uuid(&source_game_id)?;
    state
        .core
        .merge_games(target, source)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn ungroup_provider_game(
    state: State<'_, AppState>,
    provider_game_id: String,
) -> Result<GameDetail, String> {
    let pg_id = parse_uuid(&provider_game_id)?;
    state
        .core
        .ungroup_provider_game(pg_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_import_conflicts(
    state: State<'_, AppState>,
) -> Result<Vec<ImportConflictView>, String> {
    state
        .core
        .list_import_conflicts()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn resolve_import_conflict(
    state: State<'_, AppState>,
    conflict_id: String,
    action: ConflictResolutionAction,
) -> Result<(), String> {
    let id = parse_uuid(&conflict_id)?;
    state
        .core
        .resolve_import_conflict(id, action)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_providers(state: State<'_, AppState>) -> Result<Vec<ProviderStatusView>, String> {
    state.core.list_providers().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_volumes(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state.core.list_volumes().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_storage_overview(state: State<'_, AppState>) -> Result<StorageOverview, String> {
    state
        .core
        .get_storage_overview()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn recalculate_missing_sizes(state: State<'_, AppState>) -> Result<StorageOverview, String> {
    state
        .core
        .recalculate_missing_sizes()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn run_discovery(
    state: State<'_, AppState>,
    provider_filter: Option<String>,
) -> Result<DiscoverySummary, String> {
    state
        .core
        .run_discovery("manual", provider_filter.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn cancel_discovery(state: State<'_, AppState>) -> Result<(), String> {
    state.core.cancel_discovery().await;
    Ok(())
}

#[tauri::command]
async fn launch_game(
    app: AppHandle,
    state: State<'_, AppState>,
    game_id: String,
    installation_id: Option<String>,
) -> Result<LaunchStatusEvent, String> {
    let g_id = parse_uuid(&game_id)?;
    let inst_id = match installation_id {
        Some(raw) => Some(parse_uuid(&raw)?),
        None => None,
    };
    let result = state
        .core
        .launch_game(g_id, inst_id)
        .await
        .map_err(|e| e.to_string())?;
    if state.minimize_to_tray_on_launch.load(Ordering::Relaxed)
        && let Some(win) = app.get_webview_window("main")
    {
        let _ = win.hide();
    }
    Ok(result)
}

#[tauri::command]
async fn request_install_game(
    state: State<'_, AppState>,
    game_id: String,
    provider_id: String,
) -> Result<String, String> {
    let g_id = parse_uuid(&game_id)?;
    state
        .core
        .request_install_game(g_id, provider_id.trim())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn request_uninstall_game(
    state: State<'_, AppState>,
    game_id: String,
    provider_id: String,
) -> Result<String, String> {
    let g_id = parse_uuid(&game_id)?;
    state
        .core
        .request_uninstall_game(g_id, provider_id.trim())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_installation_folder(
    state: State<'_, AppState>,
    game_id: String,
    installation_id: Option<String>,
) -> Result<String, String> {
    let g_id = parse_uuid(&game_id)?;
    let inst_id = match installation_id {
        Some(raw) => Some(parse_uuid(&raw)?),
        None => None,
    };
    state
        .core
        .open_installation_folder(g_id, inst_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_external_url(state: State<'_, AppState>, url: String) -> Result<String, String> {
    state
        .core
        .open_external_url(&url)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn launch_provider_client(
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<u32, String> {
    state
        .core
        .launch_provider_client(provider_id.trim())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_gamewave_catalog(state: State<'_, AppState>) -> Result<GameWaveCatalogView, String> {
    state
        .core
        .get_gamewave_catalog()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_preference(state: State<'_, AppState>, key: String) -> Result<Option<String>, String> {
    state
        .core
        .get_preference(key.trim())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_preference(
    state: State<'_, AppState>,
    key: String,
    value_json: String,
) -> Result<(), String> {
    let trimmed = key.trim();
    state
        .core
        .set_preference(trimmed, &value_json)
        .await
        .map_err(|e| e.to_string())?;
    if trimmed == "minimize_to_tray_on_close" {
        state
            .minimize_to_tray_on_close
            .store(parse_bool_pref(Some(&value_json)), Ordering::Relaxed);
    } else if trimmed == "minimize_to_tray_on_launch" {
        state
            .minimize_to_tray_on_launch
            .store(parse_bool_pref(Some(&value_json)), Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
async fn get_steam_web_api_status(state: State<'_, AppState>) -> Result<SteamWebApiStatus, String> {
    state
        .core
        .steam_web_api_status()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn configure_steam_web_api(
    state: State<'_, AppState>,
    api_key: Option<String>,
    steam_id: Option<String>,
) -> Result<SteamWebApiStatus, String> {
    state
        .core
        .configure_steam_web_api(api_key.as_deref(), steam_id.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_steam_web_api_key(state: State<'_, AppState>) -> Result<SteamWebApiStatus, String> {
    state
        .core
        .delete_steam_web_api_key()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_steam_owned_games(
    state: State<'_, AppState>,
) -> Result<SteamWebApiSyncSummary, String> {
    state
        .core
        .sync_steam_owned_games()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_steamgriddb_status(state: State<'_, AppState>) -> Result<SteamGridDbStatus, String> {
    state.core.steamgriddb_status().map_err(|e| e.to_string())
}

fn start_logo_lookup(core: Arc<NexusCore>, app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        if core
            .fill_library_logos(|id| {
                let _ = app.emit("nexus://logo-updated", id.to_string());
            })
            .await
            .is_err()
        {
            error!("Não foi possível concluir a busca automática de logos");
        }
    });
}

#[tauri::command]
async fn set_steamgriddb_api_key(
    state: State<'_, AppState>,
    app: AppHandle,
    api_key: String,
) -> Result<SteamGridDbStatus, String> {
    let status = state
        .core
        .set_steamgriddb_api_key(&api_key)
        .map_err(|e| e.to_string())?;
    start_logo_lookup(Arc::clone(&state.core), app);
    Ok(status)
}

#[tauri::command]
async fn delete_steamgriddb_api_key(
    state: State<'_, AppState>,
) -> Result<SteamGridDbStatus, String> {
    state
        .core
        .delete_steamgriddb_api_key()
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_steamgriddb_games(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<SteamGridDbGame>, String> {
    state
        .core
        .search_steamgriddb_games(&query)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn resolve_steamgriddb_games_for_game(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<Vec<SteamGridDbGame>, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .resolve_steamgriddb_games_for_game(id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_steamgriddb_assets(
    state: State<'_, AppState>,
    sgdb_game_id: u64,
    kind: ArtworkKind,
    media_filter: Option<String>,
) -> Result<Vec<SteamGridDbAsset>, String> {
    state
        .core
        .list_steamgriddb_assets(sgdb_game_id, kind, media_filter.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn apply_remote_artwork(
    state: State<'_, AppState>,
    game_id: String,
    kind: ArtworkKind,
    image_url: String,
) -> Result<GameDetail, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .apply_remote_artwork(id, kind, &image_url)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn apply_local_artwork(
    state: State<'_, AppState>,
    game_id: String,
    kind: ArtworkKind,
    local_path: String,
) -> Result<GameDetail, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .apply_local_artwork(id, kind, &local_path)
        .await
        .map_err(|e| e.to_string())
}

const SHELF_ARTWORK_EXTS: &[&str] = &["png", "jpg", "webp", "gif", "webm"];

fn sanitize_shelf_key(shelf_id: &str) -> Result<String, String> {
    let key: String = shelf_id
        .trim()
        .chars()
        .take(96)
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect();
    if key.is_empty() || key.chars().all(|c| c == '_') {
        return Err("identificador de franquia/coleção inválido".into());
    }
    Ok(key)
}

#[tauri::command]
async fn save_shelf_local_artwork(
    state: State<'_, AppState>,
    shelf_id: String,
    local_path: String,
) -> Result<String, String> {
    let key = sanitize_shelf_key(&shelf_id)?;
    let src = Path::new(local_path.trim());
    if !src.is_absolute() || !src.is_file() {
        return Err("arquivo de imagem local inválido ou inexistente".into());
    }
    let meta = std::fs::metadata(src).map_err(|e| format!("falha ao ler arquivo: {e}"))?;
    if meta.len() > MAX_ARTWORK_BYTES as u64 {
        return Err("imagem selecionada excede o limite seguro de 100 MB".into());
    }
    let bytes = std::fs::read(src).map_err(|e| format!("falha ao ler imagem: {e}"))?;
    let ext = detect_valid_image_extension(&bytes).map_err(|e| e.to_string())?;

    let dir = state.core.paths().cache_dir.join("shelves");
    std::fs::create_dir_all(&dir).map_err(|e| format!("falha ao criar pasta de cache: {e}"))?;
    for old_ext in SHELF_ARTWORK_EXTS {
        let old = dir.join(format!("{key}.{old_ext}"));
        if old.is_file() {
            let _ = std::fs::remove_file(old);
        }
    }
    let dest = dir.join(format!("{key}.{ext}"));
    std::fs::write(&dest, &bytes).map_err(|e| format!("falha ao salvar arte da franquia: {e}"))?;
    Ok(key)
}

#[tauri::command]
async fn clear_shelf_local_artwork(
    state: State<'_, AppState>,
    shelf_id: String,
) -> Result<(), String> {
    let key = sanitize_shelf_key(&shelf_id)?;
    let dir = state.core.paths().cache_dir.join("shelves");
    for old_ext in SHELF_ARTWORK_EXTS {
        let old = dir.join(format!("{key}.{old_ext}"));
        if old.is_file() {
            let _ = std::fs::remove_file(old);
        }
    }
    Ok(())
}

#[tauri::command]
async fn reset_artwork(
    state: State<'_, AppState>,
    game_id: String,
    kind: ArtworkKind,
) -> Result<GameDetail, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .reset_artwork(id, kind)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn fill_missing_artwork(state: State<'_, AppState>) -> Result<BatchArtworkSummary, String> {
    state
        .core
        .fill_missing_artwork()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn cancel_batch_artwork(state: State<'_, AppState>) -> Result<(), String> {
    state.core.cancel_batch_artwork().await;
    Ok(())
}

#[tauri::command]
async fn list_accounts(state: State<'_, AppState>) -> Result<Vec<AccountView>, String> {
    state.core.list_accounts().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn connect_steam_openid(state: State<'_, AppState>) -> Result<AccountView, String> {
    state
        .core
        .connect_steam_openid()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn start_gog_oauth(state: State<'_, AppState>) -> Result<OAuthStartResult, String> {
    state
        .core
        .start_gog_oauth()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn complete_gog_oauth(
    state: State<'_, AppState>,
    code_or_url: String,
) -> Result<AccountView, String> {
    state
        .core
        .complete_gog_oauth(&code_or_url)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn cancel_pending_auth(state: State<'_, AppState>) -> Result<(), String> {
    state.core.cancel_pending_auth().await;
    Ok(())
}

#[tauri::command]
async fn disconnect_account(state: State<'_, AppState>, provider_id: String) -> Result<(), String> {
    state
        .core
        .disconnect_account(&provider_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_provider(
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<SyncProviderResult, String> {
    state
        .core
        .sync_provider(&provider_id, "manual")
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_all_accounts(state: State<'_, AppState>) -> Result<SyncSummary, String> {
    state
        .core
        .sync_all_accounts("sync_all")
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn cancel_sync(state: State<'_, AppState>) -> Result<(), String> {
    state.core.cancel_sync().await;
    Ok(())
}

#[tauri::command]
async fn list_recent_sync_runs(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> Result<Vec<SyncRunView>, String> {
    state
        .core
        .list_recent_sync_runs(limit.unwrap_or(20))
        .await
        .map_err(|e| e.to_string())
}

/// Opens an isolated, incognito secondary window (ZERO Tauri IPC capabilities, ZERO persistent
/// cookies) at `https://account.battle.net/games`. Right after the user finishes logging in on
/// Blizzard's real HTTPS site (with MFA/Authenticator), automatically fetches the same-origin
/// `/api/games-and-subs` JSON, posts it to our one-shot loopback receiver (`127.0.0.1:<port>`
/// with CSPRNG `state`), closes the incognito window, and imports all owned Battle.net games.
#[tauri::command]
async fn connect_battlenet_auto(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SyncProviderResult, String> {
    // Close any lingering previous isolated login window
    if let Some(prev) = app.get_webview_window("battlenet-sync") {
        let _ = prev.close();
    }

    let server = LoopbackCallbackServer::bind()
        .await
        .map_err(|e| e.to_string())?;
    let port = server.port();
    let nonce = generate_pkce_session().state;
    let cancel = tokio_util::sync::CancellationToken::new();

    let post_url = format!("http://127.0.0.1:{port}/battlenet-import?state={nonce}");
    let inject_script = format!(
        r#"(async () => {{
            try {{
                if (window.__nexusBnetSent) return;
                const resp = await fetch('https://account.battle.net/api/games-and-subs', {{ credentials: 'include' }});
                if (!resp.ok) return;
                const txt = await resp.text();
                if (!txt || (!txt.includes('gameAccounts') && !txt.includes('classicGames'))) return;
                window.__nexusBnetSent = true;
                const form = document.createElement('form');
                form.method = 'POST';
                form.action = '{post_url}';
                const inp = document.createElement('input');
                inp.type = 'hidden';
                inp.name = 'payload';
                inp.value = txt;
                form.appendChild(inp);
                document.body.appendChild(form);
                form.submit();
            }} catch (_) {{}}
        }})();"#
    );

    let target_url = tauri::Url::parse("https://account.battle.net/games")
        .map_err(|e| format!("URL Battle.net inválida: {e}"))?;

    let win = tauri::WebviewWindowBuilder::new(
        &app,
        "battlenet-sync",
        tauri::WebviewUrl::External(target_url),
    )
    .title("Conectar Battle.net (Anônimo e Isolado) — NEXUS")
    .inner_size(980.0, 760.0)
    .incognito(true)
    .on_page_load(move |window, payload| {
        if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
            && payload.url().host_str() == Some("account.battle.net")
            && payload.url().path().starts_with("/games")
        {
            let _ = window.eval(&inject_script);
        }
    })
    .build()
    .map_err(|e| format!("falha ao abrir janela isolada Battle.net: {e}"))?;

    let cancel_on_close = cancel.clone();
    win.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            cancel_on_close.cancel();
        }
    });

    let payload_res = server
        .wait_for_post_payload(
            "/battlenet-import",
            &nonce,
            std::time::Duration::from_secs(300),
            cancel,
        )
        .await;

    if let Some(open_win) = app.get_webview_window("battlenet-sync") {
        let _ = open_win.close();
    }

    let raw_json = payload_res.map_err(|e| e.to_string())?;
    state
        .core
        .import_battlenet_games_json(&raw_json)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn import_battlenet_json(
    state: State<'_, AppState>,
    raw_json: String,
) -> Result<SyncProviderResult, String> {
    state
        .core
        .import_battlenet_games_json(&raw_json)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_game_achievements(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<GameAchievementSummary, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .get_game_achievements(id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_achievements_overview(
    state: State<'_, AppState>,
    provider_id: Option<String>,
) -> Result<AchievementsOverview, String> {
    state
        .core
        .get_achievements_overview(provider_id.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_local_achievements(
    state: State<'_, AppState>,
) -> Result<AchievementSyncSummary, String> {
    state
        .core
        .sync_local_achievements()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_steam_game_achievements(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<AchievementSyncSummary, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .sync_steam_game_achievements(id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_all_achievements(
    state: State<'_, AppState>,
) -> Result<AchievementSyncSummary, String> {
    state
        .core
        .sync_all_achievements()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn cancel_achievement_sync(state: State<'_, AppState>) -> Result<(), String> {
    state.core.cancel_achievement_sync().await;
    Ok(())
}

#[tauri::command]
async fn get_gamer_statistics(
    state: State<'_, AppState>,
) -> Result<GamerStatisticsOverview, String> {
    state
        .core
        .get_gamer_statistics()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_recent_sessions(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> Result<Vec<PlaySessionView>, String> {
    state
        .core
        .list_recent_sessions(limit.unwrap_or(25))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_active_session(state: State<'_, AppState>) -> Result<Option<PlaySessionView>, String> {
    state
        .core
        .get_active_session()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_classics_overview(state: State<'_, AppState>) -> Result<ClassicsOverview, String> {
    state
        .core
        .get_classics_overview()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn configure_emulator_exe(
    state: State<'_, AppState>,
    emulator_id: String,
    exe_path: Option<String>,
) -> Result<EmulatorView, String> {
    state
        .core
        .configure_emulator_exe(emulator_id.trim(), exe_path.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn launch_emulator(state: State<'_, AppState>, emulator_id: String) -> Result<u32, String> {
    state
        .core
        .launch_emulator(emulator_id.trim())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_rom_folder(
    state: State<'_, AppState>,
    input: AddRomFolderInput,
) -> Result<RomFolderView, String> {
    state
        .core
        .add_rom_folder(&input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn remove_rom_folder(state: State<'_, AppState>, folder_id: String) -> Result<(), String> {
    let id = parse_uuid(&folder_id)?;
    state
        .core
        .remove_rom_folder(id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn scan_rom_folders(
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<RomScanSummary, String> {
    let summary = state
        .core
        .scan_rom_folders()
        .await
        .map_err(|e| e.to_string())?;
    if summary.roms_discovered > 0 {
        let core = Arc::clone(&state.core);
        tauri::async_runtime::spawn(async move {
            if nexus_core::game_media::refresh_scanned_isos(&core, |id| {
                let _ = app.emit("nexus://game-media-updated", id.to_string());
            })
            .await
            .is_err()
            {
                error!("Falha ao atualizar as galerias após varrer as pastas de ROMs");
            }
        });
    }
    Ok(summary)
}

#[tauri::command]
async fn create_save_backup(
    state: State<'_, AppState>,
    source_id: String,
    custom_destination_dir: Option<String>,
) -> Result<SaveBackupRecord, String> {
    state
        .core
        .create_save_backup(source_id.trim(), custom_destination_dir.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_retroachievements_status(
    state: State<'_, AppState>,
) -> Result<RetroAchievementsStatus, String> {
    state
        .core
        .get_retroachievements_status()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn configure_retroachievements(
    state: State<'_, AppState>,
    username: String,
    api_key: Option<String>,
) -> Result<RetroAchievementsStatus, String> {
    state
        .core
        .configure_retroachievements(&username, api_key.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_retroachievements_key(
    state: State<'_, AppState>,
) -> Result<RetroAchievementsStatus, String> {
    state
        .core
        .delete_retroachievements_key()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_retroachievements(
    state: State<'_, AppState>,
) -> Result<AchievementSyncSummary, String> {
    state
        .core
        .sync_retroachievements()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_emulator_local_trophies(
    state: State<'_, AppState>,
) -> Result<AchievementSyncSummary, String> {
    state
        .core
        .sync_emulator_local_trophies()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn scan_local_games_folder(
    state: State<'_, AppState>,
    folder_path: String,
    include_scripts: Option<bool>,
) -> Result<Vec<ScannedLocalGameCandidate>, String> {
    state
        .core
        .scan_local_games_folder(&folder_path, include_scripts.unwrap_or(false))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn import_scanned_local_games(
    state: State<'_, AppState>,
    provider_id: String,
    items: Vec<BatchImportLocalGameItem>,
) -> Result<BatchImportSummary, String> {
    state
        .core
        .import_scanned_local_games(provider_id.trim(), &items)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_local_game_launch(
    state: State<'_, AppState>,
    game_id: String,
    input: UpdateLocalLaunchInput,
) -> Result<GameDetail, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .update_local_game_launch(id, &input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_recomp_game(
    state: State<'_, AppState>,
    input: AddRecompInput,
) -> Result<GameDetail, String> {
    state
        .core
        .add_recomp_game(&input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_recomp_game(state: State<'_, AppState>, game_id: String) -> Result<(), String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .delete_recomp_game(id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn remove_recomp_from_launcher(
    state: State<'_, AppState>,
    game_id: String,
    delete_local_history: bool,
) -> Result<RemoveRecompResult, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .remove_recomp_from_launcher(id, delete_local_history)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn verify_recomps_installations(
    state: State<'_, AppState>,
) -> Result<RecompVerificationSummary, String> {
    state
        .core
        .verify_recomps_installations()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn relocate_recomp_installation(
    state: State<'_, AppState>,
    game_id: String,
    new_folder_path: String,
    explicit_exe_path: Option<String>,
) -> Result<RelocateRecompResult, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .relocate_recomp_installation(id, &new_folder_path, explicit_exe_path.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_reimport_exclusions(
    state: State<'_, AppState>,
    provider_id: Option<String>,
) -> Result<Vec<ReimportExclusionView>, String> {
    state
        .core
        .list_reimport_exclusions(provider_id.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_reimport_exclusion(
    state: State<'_, AppState>,
    exclusion_id: String,
) -> Result<(), String> {
    let id = parse_uuid(&exclusion_id)?;
    state
        .core
        .delete_reimport_exclusion(id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn launch_classic_disc(
    state: State<'_, AppState>,
    game_id: String,
    disc_number: Option<i32>,
    use_m3u: Option<bool>,
) -> Result<LaunchStatusEvent, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .launch_classic_disc(id, disc_number, use_m3u.unwrap_or(false))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_collections(state: State<'_, AppState>) -> Result<Vec<CollectionView>, String> {
    state
        .core
        .list_collections()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_collection(
    state: State<'_, AppState>,
    input: CreateCollectionInput,
) -> Result<CollectionView, String> {
    state
        .core
        .create_collection(&input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_collection(
    state: State<'_, AppState>,
    collection_id: String,
) -> Result<(), String> {
    let id = parse_uuid(&collection_id)?;
    state
        .core
        .delete_collection(id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_game_to_collection(
    state: State<'_, AppState>,
    collection_id: String,
    game_id: String,
) -> Result<(), String> {
    let cid = parse_uuid(&collection_id)?;
    let gid = parse_uuid(&game_id)?;
    state
        .core
        .add_game_to_collection(cid, gid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn remove_game_from_collection(
    state: State<'_, AppState>,
    collection_id: String,
    game_id: String,
) -> Result<(), String> {
    let cid = parse_uuid(&collection_id)?;
    let gid = parse_uuid(&game_id)?;
    state
        .core
        .remove_game_from_collection(cid, gid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn import_epic_v2_collections(
    state: State<'_, AppState>,
) -> Result<nexus_domain::EpicCollectionImportSummary, String> {
    state
        .core
        .import_epic_v2_collections()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_game_screenshots(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<Vec<nexus_domain::GameScreenshotView>, String> {
    let gid = parse_uuid(&game_id)?;
    state
        .core
        .list_game_screenshots(gid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn ensure_game_features(
    state: State<'_, AppState>,
    game_id: String,
) -> Result<bool, String> {
    let gid = parse_uuid(&game_id)?;
    state
        .core
        .ensure_game_features(gid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_tags(state: State<'_, AppState>) -> Result<Vec<TagView>, String> {
    state.core.list_tags().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_tag(state: State<'_, AppState>, input: CreateTagInput) -> Result<TagView, String> {
    state
        .core
        .create_tag(&input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_tag(state: State<'_, AppState>, tag_id: String) -> Result<(), String> {
    let id = parse_uuid(&tag_id)?;
    state.core.delete_tag(id).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_tag_to_game(
    state: State<'_, AppState>,
    game_id: String,
    tag_id: String,
) -> Result<(), String> {
    let gid = parse_uuid(&game_id)?;
    let tid = parse_uuid(&tag_id)?;
    state
        .core
        .add_tag_to_game(gid, tid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn remove_tag_from_game(
    state: State<'_, AppState>,
    game_id: String,
    tag_id: String,
) -> Result<(), String> {
    let gid = parse_uuid(&game_id)?;
    let tid = parse_uuid(&tag_id)?;
    state
        .core
        .remove_tag_from_game(gid, tid)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_wishlist_items(state: State<'_, AppState>) -> Result<Vec<WishlistItemView>, String> {
    state
        .core
        .list_wishlist_items()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_wishlist_item(
    state: State<'_, AppState>,
    input: CreateWishlistItemInput,
) -> Result<WishlistItemView, String> {
    state
        .core
        .create_wishlist_item(&input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_wishlist_item(state: State<'_, AppState>, item_id: String) -> Result<(), String> {
    let id = parse_uuid(&item_id)?;
    state
        .core
        .delete_wishlist_item(id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_steam_wishlist(state: State<'_, AppState>) -> Result<WishlistSyncSummary, String> {
    state
        .core
        .sync_steam_wishlist()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn refresh_wishlist_deals(state: State<'_, AppState>) -> Result<WishlistSyncSummary, String> {
    state
        .core
        .refresh_wishlist_deals()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_game_dlcs(
    state: State<'_, AppState>,
    game_id: String,
    provider_id: Option<String>,
) -> Result<GameDlcsView, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .get_game_dlcs(id, provider_id.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_game_play_sessions(
    state: State<'_, AppState>,
    game_id: String,
    limit: Option<i64>,
) -> Result<Vec<PlaySessionView>, String> {
    let id = parse_uuid(&game_id)?;
    state
        .core
        .list_game_play_sessions(id, limit.unwrap_or(15))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pick_random_game(
    state: State<'_, AppState>,
    input: RandomizerInput,
) -> Result<RandomizerResult, String> {
    state
        .core
        .pick_random_game(&input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn export_library_json(
    state: State<'_, AppState>,
    custom_dir: Option<String>,
) -> Result<ExportBackupResult, String> {
    state
        .core
        .export_library_json(custom_dir.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn backup_database_sqlite(
    state: State<'_, AppState>,
    custom_dir: Option<String>,
) -> Result<ExportBackupResult, String> {
    state
        .core
        .backup_database_sqlite(custom_dir.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_app_diagnostics(state: State<'_, AppState>) -> Result<DiagnosticsSnapshot, String> {
    let all_games = state
        .core
        .list_games(&LibraryFilter {
            include_hidden: true,
            include_software: true,
            ..Default::default()
        })
        .await
        .map_err(|e| e.to_string())?;
    let installed_games = all_games.iter().filter(|g| g.is_installed).count();
    let providers = state
        .core
        .list_providers()
        .await
        .map_err(|e| e.to_string())?;

    Ok(DiagnosticsSnapshot {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        data_dir: state.core.paths().data_dir.to_string_lossy().to_string(),
        logs_dir: state.core.paths().logs_dir.to_string_lossy().to_string(),
        db_path: state.core.paths().db_path.to_string_lossy().to_string(),
        total_games: all_games.len(),
        installed_games,
        providers_count: providers.len(),
    })
}

fn empty_response(status: StatusCode) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .body(Vec::new())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn mime_for_image_path(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        "ico" => Some("image/x-icon"),
        "webm" => Some("video/webm"),
        _ => None,
    }
}

pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // Validated read-only artwork protocol: serves ONLY cover/banner/logo/icon files registered in SQLite for a known game UUID.
        .register_asynchronous_uri_scheme_protocol("nexusart", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let uri_path = request.uri().path().trim_matches('/').to_string();
            let range_header = request
                .headers()
                .get("range")
                .and_then(|v| v.to_str().ok())
                .map(str::to_string);

            tauri::async_runtime::spawn(async move {
                let mut parts = uri_path.split('/');
                let Some(game_id_str) = parts.next() else {
                    responder.respond(empty_response(StatusCode::BAD_REQUEST));
                    return;
                };
                let Some(kind) = parts.next() else {
                    responder.respond(empty_response(StatusCode::BAD_REQUEST));
                    return;
                };

                if game_id_str == "screenshot" {
                    let Some(filename) = parts.next() else {
                        responder.respond(empty_response(StatusCode::BAD_REQUEST));
                        return;
                    };
                    let Ok(gid) = Uuid::parse_str(kind) else {
                        responder.respond(empty_response(StatusCode::BAD_REQUEST));
                        return;
                    };
                    let Some(state) = app.try_state::<AppState>() else {
                        responder.respond(empty_response(StatusCode::SERVICE_UNAVAILABLE));
                        return;
                    };
                    let Ok(Some(path)) = state
                        .core
                        .resolve_game_screenshot_path(gid, filename)
                        .await
                    else {
                        responder.respond(empty_response(StatusCode::NOT_FOUND));
                        return;
                    };
                    let Some(mime) = mime_for_image_path(&path) else {
                        responder.respond(empty_response(StatusCode::UNSUPPORTED_MEDIA_TYPE));
                        return;
                    };
                    match tokio::fs::read(&path).await {
                        Ok(bytes) => {
                            responder.respond(
                                Response::builder()
                                    .status(StatusCode::OK)
                                    .header("Content-Type", mime)
                                    .header("Cache-Control", "public, max-age=3600")
                                    .body(bytes)
                                    .unwrap_or_else(|_| {
                                        empty_response(StatusCode::INTERNAL_SERVER_ERROR)
                                    }),
                            );
                        }
                        Err(_) => responder.respond(empty_response(StatusCode::NOT_FOUND)),
                    }
                    return;
                }

                if game_id_str == "shelf" {
                    let valid_key = !kind.is_empty()
                        && kind.len() <= 96
                        && kind
                            .chars()
                            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
                    if !valid_key {
                        responder.respond(empty_response(StatusCode::BAD_REQUEST));
                        return;
                    }
                    let Some(state) = app.try_state::<AppState>() else {
                        responder.respond(empty_response(StatusCode::SERVICE_UNAVAILABLE));
                        return;
                    };
                    let dir = state.core.paths().cache_dir.join("shelves");
                    let found = SHELF_ARTWORK_EXTS
                        .iter()
                        .map(|ext| dir.join(format!("{kind}.{ext}")))
                        .find(|p| p.is_file());
                    let Some(path) = found else {
                        responder.respond(empty_response(StatusCode::NOT_FOUND));
                        return;
                    };
                    let Some(mime) = mime_for_image_path(&path) else {
                        responder.respond(empty_response(StatusCode::UNSUPPORTED_MEDIA_TYPE));
                        return;
                    };
                    match tokio::fs::read(&path).await {
                        Ok(bytes) => {
                            responder.respond(
                                Response::builder()
                                    .status(StatusCode::OK)
                                    .header("Content-Type", mime)
                                    .header("Cache-Control", "public, max-age=3600")
                                    .body(bytes)
                                    .unwrap_or_else(|_| {
                                        empty_response(StatusCode::INTERNAL_SERVER_ERROR)
                                    }),
                            );
                        }
                        Err(_) => responder.respond(empty_response(StatusCode::NOT_FOUND)),
                    }
                    return;
                }

                let Ok(game_id) = Uuid::parse_str(game_id_str) else {
                    responder.respond(empty_response(StatusCode::BAD_REQUEST));
                    return;
                };

                let Some(state) = app.try_state::<AppState>() else {
                    responder.respond(empty_response(StatusCode::SERVICE_UNAVAILABLE));
                    return;
                };

                let art_path = match ArtworkKind::from_uri_segment(kind) {
                    Some(art_kind) => match state.core.get_game_artwork_path(game_id, art_kind).await
                    {
                        Ok(path) => path,
                        Err(_) => {
                            responder.respond(empty_response(StatusCode::NOT_FOUND));
                            return;
                        }
                    },
                    None => {
                        if let Some(index) = kind
                            .strip_prefix("screenshot-")
                            .and_then(|v| v.parse::<usize>().ok())
                            .filter(|i| *i < 6)
                        {
                            match nexus_core::game_media::screenshot(
                                state.core.db(),
                                state.core.paths(),
                                game_id,
                                index,
                            )
                            .await
                            {
                                Ok(bytes) => {
                                    let mime = nexus_core::game_media::image_mime(&bytes)
                                        .unwrap_or("application/octet-stream");
                                    responder.respond(
                                        Response::builder()
                                            .status(StatusCode::OK)
                                            .header("Content-Type", mime)
                                            .header("Cache-Control", "public, max-age=3600")
                                            .body(bytes)
                                            .unwrap_or_else(|_| {
                                                empty_response(StatusCode::INTERNAL_SERVER_ERROR)
                                            }),
                                    );
                                }
                                Err(_) => responder.respond(empty_response(StatusCode::NOT_FOUND)),
                            }
                            return;
                        }
                        None
                    }
                };

                let Some(path_str) = art_path else {
                    responder.respond(empty_response(StatusCode::NOT_FOUND));
                    return;
                };

                let path = Path::new(&path_str);
                let Some(mime) = mime_for_image_path(path) else {
                    responder.respond(empty_response(StatusCode::UNSUPPORTED_MEDIA_TYPE));
                    return;
                };

                let Ok(meta) = tokio::fs::metadata(path).await else {
                    responder.respond(empty_response(StatusCode::NOT_FOUND));
                    return;
                };
                let max_bytes = MAX_ARTWORK_BYTES as u64;
                if !meta.is_file() || meta.len() > max_bytes {
                    responder.respond(empty_response(StatusCode::PAYLOAD_TOO_LARGE));
                    return;
                }

                match tokio::fs::read(path).await {
                    Ok(bytes) => {
                        let total_len = bytes.len();
                        if let Some(ref rh) = range_header
                            && let Some(spec) = rh.strip_prefix("bytes=")
                            && total_len > 0
                        {
                            let mut range_parts = spec.split('-');
                            let start = range_parts
                                .next()
                                .and_then(|s| s.trim().parse::<usize>().ok())
                                .unwrap_or(0);
                            let end = range_parts
                                .next()
                                .and_then(|s| s.trim().parse::<usize>().ok())
                                .map(|e| e.min(total_len - 1))
                                .unwrap_or(total_len - 1);

                            if start <= end && start < total_len {
                                let slice = bytes[start..=end].to_vec();
                                let response = Response::builder()
                                    .status(StatusCode::PARTIAL_CONTENT)
                                    .header("Content-Type", mime)
                                    .header("Accept-Ranges", "bytes")
                                    .header(
                                        "Content-Range",
                                        format!("bytes {start}-{end}/{total_len}"),
                                    )
                                    .header("Content-Length", slice.len().to_string())
                                    .header("Cache-Control", "public, max-age=3600")
                                    .body(slice)
                                    .unwrap_or_else(|_| {
                                        empty_response(StatusCode::INTERNAL_SERVER_ERROR)
                                    });
                                responder.respond(response);
                                return;
                            }
                        }

                        let response = Response::builder()
                            .status(StatusCode::OK)
                            .header("Content-Type", mime)
                            .header("Accept-Ranges", "bytes")
                            .header("Content-Length", total_len.to_string())
                            .header("Cache-Control", "public, max-age=3600")
                            .body(bytes)
                            .unwrap_or_else(|_| empty_response(StatusCode::INTERNAL_SERVER_ERROR));
                        responder.respond(response);
                    }
                    Err(_) => responder.respond(empty_response(StatusCode::NOT_FOUND)),
                }
            });
        })
        .setup(|app| {
            let paths = NexusPaths::resolve_default()
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;
            let log_guard = init_logging(&paths.logs_dir);
            info!(root = %paths.root.display(), "Inicializando N.o.e.L — Núcleo Organizado de Entretenimento Local");

            let events: Arc<dyn EventSink> = Arc::new(TauriEventSink {
                app: app.handle().clone(),
            });

            let core = tauri::async_runtime::block_on(NexusCore::initialize(paths, events))
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;
            let core = Arc::new(core);

            // Trigger initial incremental discovery + automatic account sync + passive session monitor asynchronously
            let bg_core = Arc::clone(&core);
            let media_app = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                // Start passive non-invasive session monitor immediately (recovers orphaned sessions first)
                bg_core.start_session_monitor().await;

                if let Err(err) = bg_core.verify_recomps_installations().await {
                    error!(error = %err, "Erro durante verificação inicial de Recomps");
                }
                if let Err(err) = bg_core.run_discovery("startup", None).await {
                    error!(error = %err, "Erro durante descoberta inicial em segundo plano");
                }
                start_logo_lookup(Arc::clone(&bg_core),media_app.clone());
                let media_core = Arc::clone(&bg_core);
                tauri::async_runtime::spawn(async move {
                    if nexus_core::game_media::refresh_library(&media_core, |id| {
                        let _ = media_app.emit("nexus://game-media-updated", id.to_string());
                    }).await.is_err() {
                        error!("Não foi possível concluir a atualização automática das galerias");
                    }
                });
                if let Err(err) = bg_core.sync_local_achievements().await {
                    error!(error = %err, "Erro durante importação offline inicial de conquistas");
                }
                if let Err(err) = bg_core.sync_all_accounts("startup").await {
                    error!(error = %err, "Erro durante sincronização automática de contas no boot");
                }
                if let Err(err) = bg_core.sync_missing_played_achievements().await {
                    error!(error = %err, "Erro durante sincronização automática de conquistas Steam no boot");
                }

                // Periodic automatic account synchronization every 30 minutes while running
                let mut ticker = tokio::time::interval(std::time::Duration::from_secs(30 * 60));
                ticker.tick().await; // consume immediate initial tick
                loop {
                    ticker.tick().await;
                    if let Err(err) = bg_core.sync_all_accounts("scheduled").await {
                        error!(error = %err, "Erro durante sincronização automática periódica");
                    }
                }
            });

            let close_pref = tauri::async_runtime::block_on(
                core.get_preference("minimize_to_tray_on_close"),
            )
            .ok()
            .flatten();
            let launch_pref = tauri::async_runtime::block_on(
                core.get_preference("minimize_to_tray_on_launch"),
            )
            .ok()
            .flatten();
            let minimize_to_tray_on_close =
                Arc::new(AtomicBool::new(parse_bool_pref(close_pref.as_deref())));
            let minimize_to_tray_on_launch =
                Arc::new(AtomicBool::new(parse_bool_pref(launch_pref.as_deref())));

            // Configure native Windows System Tray icon and menu
            let open_item = MenuItem::with_id(app, "open", "Abrir N.o.e.L", true, None::<&str>)?;
            let console_item = MenuItem::with_id(
                app,
                "console",
                "Modo Console (Big Picture)",
                true,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(app, "quit", "Sair do N.o.e.L", true, None::<&str>)?;
            let tray_menu = Menu::with_items(app, &[&open_item, &console_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("nexus-tray")
                .tooltip("N.o.e.L — Núcleo Organizado de Entretenimento Local")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show_main_window(app),
                    "console" => {
                        show_main_window(app);
                        let _ = app.emit("nexus://open-console-mode", ());
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            if let Err(err) = tray_builder.build(app) {
                error!(error = %err, "Falha ao inicializar ícone na bandeja do Windows");
            }

            app.manage(AppState {
                core,
                minimize_to_tray_on_close,
                minimize_to_tray_on_launch,
                _log_guard: log_guard,
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && let Some(state) = window.try_state::<AppState>()
                && state.minimize_to_tray_on_close.load(Ordering::Relaxed)
            {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_dashboard_summary,
            list_games,
            get_game_detail,
            fill_missing_game_description,
            search_game_descriptions,
            classify_steam_software,
            get_game_media,
            refresh_game_media,
            get_description_provenance,
            apply_game_description,
            save_manual_description,
            description_credentials_status,
            set_description_credential,
            update_game_user_data,
            add_manual_game,
            update_manual_game,
            delete_manual_game,
            set_preferred_platform,
            merge_games,
            ungroup_provider_game,
            list_import_conflicts,
            resolve_import_conflict,
            list_providers,
            list_volumes,
            get_storage_overview,
            recalculate_missing_sizes,
            run_discovery,
            cancel_discovery,
            launch_game,
            request_install_game,
            request_uninstall_game,
            open_installation_folder,
            open_external_url,
            launch_provider_client,
            get_gamewave_catalog,
            get_preference,
            set_preference,
            get_steam_web_api_status,
            configure_steam_web_api,
            delete_steam_web_api_key,
            sync_steam_owned_games,
            get_steamgriddb_status,
            set_steamgriddb_api_key,
            delete_steamgriddb_api_key,
            search_steamgriddb_games,
            resolve_steamgriddb_games_for_game,
            list_steamgriddb_assets,
            apply_remote_artwork,
            apply_local_artwork,
            save_shelf_local_artwork,
            clear_shelf_local_artwork,
            reset_artwork,
            fill_missing_artwork,
            cancel_batch_artwork,
            list_accounts,
            connect_steam_openid,
            start_gog_oauth,
            complete_gog_oauth,
            cancel_pending_auth,
            disconnect_account,
            sync_provider,
            sync_all_accounts,
            cancel_sync,
            list_recent_sync_runs,
            connect_battlenet_auto,
            import_battlenet_json,
            get_game_achievements,
            get_achievements_overview,
            sync_local_achievements,
            sync_steam_game_achievements,
            sync_all_achievements,
            cancel_achievement_sync,
            get_gamer_statistics,
            list_recent_sessions,
            get_active_session,
            get_classics_overview,
            configure_emulator_exe,
            launch_emulator,
            add_rom_folder,
            remove_rom_folder,
            scan_rom_folders,
            create_save_backup,
            get_retroachievements_status,
            configure_retroachievements,
            delete_retroachievements_key,
            sync_retroachievements,
            sync_emulator_local_trophies,
            scan_local_games_folder,
            import_scanned_local_games,
            update_local_game_launch,
            add_recomp_game,
            delete_recomp_game,
            remove_recomp_from_launcher,
            verify_recomps_installations,
            relocate_recomp_installation,
            list_reimport_exclusions,
            delete_reimport_exclusion,
            launch_classic_disc,
            list_collections,
            create_collection,
            delete_collection,
            add_game_to_collection,
            remove_game_from_collection,
            import_epic_v2_collections,
            list_game_screenshots,
            ensure_game_features,
            list_tags,
            create_tag,
            delete_tag,
            add_tag_to_game,
            remove_tag_from_game,
            list_wishlist_items,
            create_wishlist_item,
            delete_wishlist_item,
            sync_steam_wishlist,
            refresh_wishlist_deals,
            get_game_dlcs,
            list_game_play_sessions,
            pick_random_game,
            export_library_json,
            backup_database_sqlite,
            get_app_diagnostics,
        ]);

    if let Err(err) = builder.run(tauri::generate_context!()) {
        error!(error = %err, "Erro fatal ao executar NEXUS Gaming Hub");
    }
}
