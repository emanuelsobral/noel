use std::path::Path;
use std::sync::Arc;

use nexus_core::events::{DiscoveryProgressEvent, EventSink};
use nexus_core::logging::init_logging;
use nexus_core::{NexusCore, NexusPaths};
use nexus_domain::{
    ArtworkKind, DiscoverySummary, GameCardSummary, GameDetail, LaunchStatusEvent, LibraryFilter,
    ManualGameInput, ProviderStatusView, SteamGridDbAsset, SteamGridDbGame, SteamGridDbStatus,
    UpdateGameUserData,
};
use serde::Serialize;
use tauri::http::{Response, StatusCode};
use tauri::{AppHandle, Emitter, Manager, State};
use tracing::{error, info};
use uuid::Uuid;

struct AppState {
    core: Arc<NexusCore>,
    _log_guard: Option<tracing_appender::non_blocking::WorkerGuard>,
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
async fn list_providers(state: State<'_, AppState>) -> Result<Vec<ProviderStatusView>, String> {
    state.core.list_providers().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_volumes(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    state.core.list_volumes().await.map_err(|e| e.to_string())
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
    state: State<'_, AppState>,
    game_id: String,
    installation_id: Option<String>,
) -> Result<LaunchStatusEvent, String> {
    let g_id = parse_uuid(&game_id)?;
    let inst_id = match installation_id {
        Some(raw) => Some(parse_uuid(&raw)?),
        None => None,
    };
    state
        .core
        .launch_game(g_id, inst_id)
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
async fn get_steamgriddb_status(state: State<'_, AppState>) -> Result<SteamGridDbStatus, String> {
    state.core.steamgriddb_status().map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_steamgriddb_api_key(
    state: State<'_, AppState>,
    api_key: String,
) -> Result<SteamGridDbStatus, String> {
    state
        .core
        .set_steamgriddb_api_key(&api_key)
        .map_err(|e| e.to_string())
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
async fn get_app_diagnostics(state: State<'_, AppState>) -> Result<DiagnosticsSnapshot, String> {
    let all_games = state
        .core
        .list_games(&LibraryFilter {
            include_hidden: true,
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
        // Validated read-only artwork protocol: serves ONLY cover/banner files registered in SQLite for a known game UUID.
        .register_asynchronous_uri_scheme_protocol("nexusart", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let uri_path = request.uri().path().trim_matches('/').to_string();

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
                let Ok(game_id) = Uuid::parse_str(game_id_str) else {
                    responder.respond(empty_response(StatusCode::BAD_REQUEST));
                    return;
                };

                let Some(state) = app.try_state::<AppState>() else {
                    responder.respond(empty_response(StatusCode::SERVICE_UNAVAILABLE));
                    return;
                };

                let Ok(detail) = state.core.get_game_detail(game_id).await else {
                    responder.respond(empty_response(StatusCode::NOT_FOUND));
                    return;
                };

                let art_path = match ArtworkKind::from_uri_segment(kind) {
                    Some(ArtworkKind::Cover) => detail.cover_cache_path,
                    Some(ArtworkKind::Banner) => detail.banner_cache_path,
                    Some(ArtworkKind::Logo) => detail.logo_cache_path,
                    Some(ArtworkKind::Icon) => detail.icon_cache_path,
                    None => None,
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

                const MAX_IMAGE_BYTES: u64 = 25 * 1024 * 1024;
                let Ok(meta) = tokio::fs::metadata(path).await else {
                    responder.respond(empty_response(StatusCode::NOT_FOUND));
                    return;
                };
                if !meta.is_file() || meta.len() > MAX_IMAGE_BYTES {
                    responder.respond(empty_response(StatusCode::PAYLOAD_TOO_LARGE));
                    return;
                }

                match tokio::fs::read(path).await {
                    Ok(bytes) => {
                        let response = Response::builder()
                            .status(StatusCode::OK)
                            .header("Content-Type", mime)
                            .header("Cache-Control", "no-cache")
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
            info!(root = %paths.root.display(), "Inicializando NEXUS Gaming Hub");

            let events: Arc<dyn EventSink> = Arc::new(TauriEventSink {
                app: app.handle().clone(),
            });

            let core = tauri::async_runtime::block_on(NexusCore::initialize(paths, events))
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;
            let core = Arc::new(core);

            // Trigger initial incremental discovery asynchronously so UI opens without blocking
            let bg_core = Arc::clone(&core);
            tauri::async_runtime::spawn(async move {
                if let Err(err) = bg_core.run_discovery("startup", None).await {
                    error!(error = %err, "Erro durante descoberta inicial em segundo plano");
                }
            });

            app.manage(AppState {
                core,
                _log_guard: log_guard,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_games,
            get_game_detail,
            update_game_user_data,
            add_manual_game,
            list_providers,
            list_volumes,
            run_discovery,
            cancel_discovery,
            launch_game,
            open_installation_folder,
            get_steamgriddb_status,
            set_steamgriddb_api_key,
            delete_steamgriddb_api_key,
            search_steamgriddb_games,
            resolve_steamgriddb_games_for_game,
            list_steamgriddb_assets,
            apply_remote_artwork,
            apply_local_artwork,
            reset_artwork,
            get_app_diagnostics,
        ]);

    if let Err(err) = builder.run(tauri::generate_context!()) {
        error!(error = %err, "Erro fatal ao executar NEXUS Gaming Hub");
    }
}
