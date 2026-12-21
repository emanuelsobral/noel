#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::File;
use std::io::{Read, Write};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use flate2::read::ZlibDecoder;
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use winreg::RegKey;
use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
const PAYLOAD_ZLIB: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/noel.zlib"));
const WEBVIEW2_LOADER: &[u8] =
    include_bytes!(concat!(env!("OUT_DIR"), "/noel-webview2-loader.dll"));
const PAYLOAD_UNCOMPRESSED_SIZE_STR: &str = env!("NOEL_PAYLOAD_UNCOMPRESSED_SIZE");
const UNINSTALL_REG_PATH: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Noel";

#[derive(Debug, Clone, Serialize)]
struct InstallerInfo {
    version: String,
    default_install_dir: String,
    is_uninstall: bool,
    payload_size_bytes: u64,
    is_update: bool,
}

#[derive(Debug, Clone, Serialize)]
struct InstallProgressEvent {
    percent: u8,
    message: String,
}

fn sanitize_dir_path(raw: &str) -> String {
    raw.trim().trim_matches('"').trim().to_string()
}

fn read_existing_install_dir() -> Option<PathBuf> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let key = hkcu
        .open_subkey_with_flags(UNINSTALL_REG_PATH, KEY_READ)
        .ok()?;
    let raw: String = key.get_value("InstallLocation").ok()?;
    let cleaned = sanitize_dir_path(&raw);
    if cleaned.is_empty() {
        return None;
    }
    Some(PathBuf::from(cleaned))
}

fn default_install_dir() -> PathBuf {
    if let Some(existing) = read_existing_install_dir() {
        return existing;
    }
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        return PathBuf::from(local_app_data).join("Programs").join("Noel");
    }
    PathBuf::from("C:\\Program Files\\Noel")
}

fn escape_ps_single_quoted(s: &str) -> String {
    s.replace('\'', "''")
}

fn create_windows_shortcut(
    lnk_path: &Path,
    target_exe: &Path,
    description: &str,
) -> Result<(), String> {
    if let Some(parent) = lnk_path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let work_dir = target_exe
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let script = format!(
        "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('{}'); $s.TargetPath = '{}'; $s.WorkingDirectory = '{}'; $s.IconLocation = '{},0'; $s.Description = '{}'; $s.Save()",
        escape_ps_single_quoted(&lnk_path.to_string_lossy()),
        escape_ps_single_quoted(&target_exe.to_string_lossy()),
        escape_ps_single_quoted(&work_dir),
        escape_ps_single_quoted(&target_exe.to_string_lossy()),
        escape_ps_single_quoted(description),
    );
    let status = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            &script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Falha ao executar PowerShell para criar atalho: {e}"))?;
    if !status.success() {
        return Err(format!("Falha ao criar atalho em {}", lnk_path.display()));
    }
    Ok(())
}

fn stop_running_noel() {
    for exe_name in ["Noel.exe", "nexus-desktop.exe"] {
        let _ = Command::new("taskkill")
            .args(["/IM", exe_name, "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }
    std::thread::sleep(std::time::Duration::from_millis(250));
}

fn desktop_shortcut_path() -> Option<PathBuf> {
    std::env::var("USERPROFILE")
        .ok()
        .map(|u| PathBuf::from(u).join("Desktop").join("Noel.lnk"))
}

fn start_menu_shortcut_path() -> Option<PathBuf> {
    std::env::var("APPDATA").ok().map(|ad| {
        PathBuf::from(ad)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Noel.lnk")
    })
}

fn emit_progress(app: &AppHandle, percent: u8, message: &str) {
    let _ = app.emit(
        "install-progress",
        InstallProgressEvent {
            percent,
            message: message.to_string(),
        },
    );
}

#[tauri::command]
fn get_installer_info() -> InstallerInfo {
    let is_uninstall = std::env::args().any(|a| a.eq_ignore_ascii_case("--uninstall"));
    let existing = read_existing_install_dir();
    let dir = existing.clone().unwrap_or_else(default_install_dir);
    let payload_size_bytes = PAYLOAD_UNCOMPRESSED_SIZE_STR.parse::<u64>().unwrap_or(0);
    InstallerInfo {
        version: APP_VERSION.to_string(),
        default_install_dir: dir.to_string_lossy().to_string(),
        is_uninstall,
        payload_size_bytes,
        is_update: existing.is_some(),
    }
}

#[tauri::command]
async fn start_install(
    app: AppHandle,
    install_dir: String,
    create_desktop_shortcut: bool,
) -> Result<String, String> {
    let trimmed = sanitize_dir_path(&install_dir);
    if trimmed.is_empty() {
        return Err("Informe uma pasta de instalação válida.".into());
    }
    if PAYLOAD_ZLIB.is_empty() {
        return Err("Este instalador foi compilado sem o binário embutido do N.o.e.L.".into());
    }

    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || -> Result<String, String> {
        let target_dir = PathBuf::from(&trimmed);
        emit_progress(&app_clone, 8, "Verificando se o N.o.e.L está aberto...");
        stop_running_noel();

        emit_progress(&app_clone, 16, "Preparando pasta de instalação...");
        std::fs::create_dir_all(&target_dir)
            .map_err(|e| format!("Não foi possível criar a pasta de instalação: {e}"))?;

        let target_exe = target_dir.join("Noel.exe");
        emit_progress(&app_clone, 22, "Extraindo N.o.e.L...");

        let expected_total = PAYLOAD_UNCOMPRESSED_SIZE_STR
            .parse::<u64>()
            .unwrap_or(20_000_000)
            .max(1);
        let mut decoder = ZlibDecoder::new(PAYLOAD_ZLIB);
        let mut out_file = File::create(&target_exe).map_err(|e| {
            format!("Falha ao gravar Noel.exe (feche o app se estiver aberto): {e}")
        })?;

        let mut buf = vec![0u8; 256 * 1024];
        let mut written: u64 = 0;
        let mut last_pct: u8 = 22;

        loop {
            let n = decoder
                .read(&mut buf)
                .map_err(|e| format!("Falha ao descompactar payload do N.o.e.L: {e}"))?;
            if n == 0 {
                break;
            }
            out_file
                .write_all(&buf[..n])
                .map_err(|e| format!("Falha ao gravar dados de Noel.exe: {e}"))?;
            written = written.saturating_add(n as u64);
            let pct = (22 + ((written.min(expected_total) * 56) / expected_total)) as u8;
            if pct > last_pct {
                last_pct = pct;
                emit_progress(&app_clone, pct, "Extraindo N.o.e.L...");
            }
        }
        out_file
            .flush()
            .map_err(|e| format!("Falha ao finalizar Noel.exe: {e}"))?;
        drop(out_file);
        if written != expected_total {
            return Err("O tamanho do aplicativo extraído não corresponde ao pacote.".into());
        }
        if !WEBVIEW2_LOADER.is_empty() {
            std::fs::write(target_dir.join("WebView2Loader.dll"), WEBVIEW2_LOADER)
                .map_err(|e| format!("Falha ao instalar WebView2Loader.dll: {e}"))?;
        }

        emit_progress(&app_clone, 82, "Preparando desinstalador...");
        let uninstaller_exe = target_dir.join("Noel-Uninstall.exe");
        if let Ok(current_exe) = std::env::current_exe()
            && current_exe != uninstaller_exe
        {
            let _ = std::fs::copy(&current_exe, &uninstaller_exe);
        }

        emit_progress(&app_clone, 90, "Criando atalhos no Windows...");
        if let Some(sm_lnk) = start_menu_shortcut_path() {
            let _ = create_windows_shortcut(
                &sm_lnk,
                &target_exe,
                "N.o.e.L — Núcleo Organizado de Entretenimento Local",
            );
        }
        if create_desktop_shortcut && let Some(dt_lnk) = desktop_shortcut_path() {
            let _ = create_windows_shortcut(
                &dt_lnk,
                &target_exe,
                "N.o.e.L — Núcleo Organizado de Entretenimento Local",
            );
        }

        emit_progress(&app_clone, 96, "Registrando em Aplicativos Instalados...");
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey(UNINSTALL_REG_PATH)
            .map_err(|e| format!("Falha ao registrar desinstalador no Windows: {e}"))?;
        let exe_str = target_exe.to_string_lossy().to_string();
        let dir_str = target_dir.to_string_lossy().to_string();
        let uninst_cmd = format!("\"{}\" --uninstall", uninstaller_exe.to_string_lossy());
        let est_kb = (written / 1024).max(1) as u32;

        let _ = key.set_value("DisplayName", &"Noel");
        let _ = key.set_value("DisplayVersion", &APP_VERSION);
        let _ = key.set_value("Publisher", &"N.o.e.L");
        let _ = key.set_value("DisplayIcon", &format!("{exe_str},0"));
        let _ = key.set_value("InstallLocation", &dir_str);
        let _ = key.set_value("UninstallString", &uninst_cmd);
        let _ = key.set_value("EstimatedSize", &est_kb);
        let _ = key.set_value("NoModify", &1u32);
        let _ = key.set_value("NoRepair", &1u32);

        emit_progress(&app_clone, 100, "Instalação concluída!");
        Ok(exe_str)
    })
    .await
    .map_err(|e| format!("Erro interno do instalador: {e}"))?
}

#[tauri::command]
async fn start_uninstall(app: AppHandle, install_dir: String) -> Result<(), String> {
    let app_clone = app.clone();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        emit_progress(&app_clone, 20, "Fechando N.o.e.L...");
        stop_running_noel();

        emit_progress(&app_clone, 45, "Removendo atalhos...");
        if let Some(dt) = desktop_shortcut_path() {
            let _ = std::fs::remove_file(dt);
        }
        if let Some(sm) = start_menu_shortcut_path() {
            let _ = std::fs::remove_file(sm);
        }

        emit_progress(&app_clone, 70, "Removendo registro do Windows...");
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let _ = hkcu.delete_subkey_all(UNINSTALL_REG_PATH);

        emit_progress(&app_clone, 90, "Removendo arquivos do programa...");
        let dir = PathBuf::from(sanitize_dir_path(&install_dir));
        let _ = std::fs::remove_file(dir.join("Noel.exe"));

        emit_progress(&app_clone, 100, "N.o.e.L removido com sucesso.");
        Ok(())
    })
    .await
    .map_err(|e| format!("Erro interno na desinstalação: {e}"))?
}

#[tauri::command]
fn launch_installed_app(app: AppHandle, install_dir: String) -> Result<(), String> {
    let exe = PathBuf::from(sanitize_dir_path(&install_dir)).join("Noel.exe");
    if !exe.is_file() {
        return Err("Noel.exe não encontrado na pasta de instalação.".into());
    }
    Command::new(&exe)
        .current_dir(exe.parent().unwrap_or_else(|| Path::new(".")))
        .spawn()
        .map_err(|e| format!("Falha ao iniciar o N.o.e.L: {e}"))?;
    app.exit(0);
    Ok(())
}

fn main() -> Result<(), tauri::Error> {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_installer_info,
            start_install,
            start_uninstall,
            launch_installed_app,
        ])
        .run(tauri::generate_context!())
}
