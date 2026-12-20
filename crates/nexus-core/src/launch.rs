use std::path::Path;
use std::process::Command;
use std::sync::Arc;

use chrono::Utc;
use nexus_database::NexusDatabase;
use nexus_domain::{
    InstallState, LaunchState, LaunchStatusEvent, LaunchTargetKind, validate_executable_path,
    validate_external_https_url, validate_launch_args, validate_launcher_uri,
    validate_recomp_launch_path, validate_script_safe_args, validate_winrt_aumid,
};
use tracing::info;
use uuid::Uuid;

use crate::CoreError;
use crate::events::EventSink;

/// Abstraction over OS process/URI spawning so launch logic is 100% unit-testable without side effects.
pub trait ProcessSpawner: Send + Sync {
    fn open_protocol_uri(&self, uri: &str) -> Result<(), CoreError>;
    fn spawn_executable(
        &self,
        exe_path: &Path,
        working_dir: Option<&Path>,
        args: &[String],
    ) -> Result<u32, CoreError>;
    fn open_folder(&self, dir_path: &Path) -> Result<(), CoreError>;
}

#[derive(Debug, Default)]
pub struct WindowsProcessSpawner;

impl ProcessSpawner for WindowsProcessSpawner {
    fn open_protocol_uri(&self, uri: &str) -> Result<(), CoreError> {
        let trimmed = uri.trim();
        // On Windows, `explorer.exe` frequently misinterprets long `https://` URLs containing
        // query strings (`?`, `&`, `=`) and opens File Explorer instead of the default browser.
        // Resolve the real default browser executable from `UrlAssociations\https\UserChoice`
        // and launch it directly via `CreateProcessW` (never `cmd.exe /C`).
        if trimmed.starts_with("https://") || trimmed.starts_with("http://") {
            if let Some(browser_exe) = resolve_default_windows_browser() {
                Command::new(&browser_exe)
                    .arg(trimmed)
                    .spawn()
                    .map_err(|e| {
                        CoreError::Launch(format!("falha ao abrir URL no navegador padrão: {e}"))
                    })?;
                return Ok(());
            }
            Command::new("rundll32.exe")
                .arg("url.dll,FileProtocolHandler")
                .arg(trimmed)
                .spawn()
                .map_err(|e| {
                    CoreError::Launch(format!("falha ao abrir URL no navegador padrão: {e}"))
                })?;
            return Ok(());
        }

        // Launcher protocols (`steam://`, `uplay://`, `shell:AppsFolder\...`, etc.)
        Command::new("explorer.exe")
            .arg(trimmed)
            .spawn()
            .map_err(|e| {
                CoreError::Launch(format!("falha ao acionar protocolo autorizado: {e}"))
            })?;
        Ok(())
    }

    fn spawn_executable(
        &self,
        exe_path: &Path,
        working_dir: Option<&Path>,
        args: &[String],
    ) -> Result<u32, CoreError> {
        let ext = exe_path
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_default();
        let effective_wd = working_dir.or_else(|| exe_path.parent());

        match ext.as_str() {
            "py" => spawn_with_fallback(
                &["python", "py"],
                exe_path,
                effective_wd,
                args,
                "Python não encontrado no PATH do Windows (instale Python 3 para iniciar scripts .py)",
            ),
            "pyw" => spawn_with_fallback(
                &["pythonw", "pyw", "python", "py"],
                exe_path,
                effective_wd,
                args,
                "Python não encontrado no PATH do Windows (instale Python 3 para iniciar scripts .pyw)",
            ),
            "bat" | "cmd" => {
                let mut cmd = Command::new("cmd.exe");
                cmd.arg("/C").arg(exe_path).args(args);
                if let Some(wd) = effective_wd {
                    cmd.current_dir(wd);
                }
                let child = cmd.spawn().map_err(|e| {
                    CoreError::Launch(format!("falha ao iniciar script .{ext}: {e}"))
                })?;
                Ok(child.id())
            }
            "lnk" => {
                let mut cmd = Command::new("explorer.exe");
                cmd.arg(exe_path);
                if let Some(wd) = effective_wd {
                    cmd.current_dir(wd);
                }
                let child = cmd
                    .spawn()
                    .map_err(|e| CoreError::Launch(format!("falha ao abrir atalho .lnk: {e}")))?;
                Ok(child.id())
            }
            _ => {
                let mut cmd = Command::new(exe_path);
                if let Some(wd) = effective_wd {
                    cmd.current_dir(wd);
                }
                cmd.args(args);
                let child = cmd
                    .spawn()
                    .map_err(|e| CoreError::Launch(format!("falha ao iniciar executável: {e}")))?;
                Ok(child.id())
            }
        }
    }

    fn open_folder(&self, dir_path: &Path) -> Result<(), CoreError> {
        Command::new("explorer.exe")
            .arg(dir_path)
            .spawn()
            .map_err(|e| CoreError::Launch(format!("falha ao abrir pasta no Explorer: {e}")))?;
        Ok(())
    }
}

fn spawn_with_fallback(
    interpreters: &[&str],
    script_path: &Path,
    working_dir: Option<&Path>,
    args: &[String],
    not_found_msg: &str,
) -> Result<u32, CoreError> {
    for bin in interpreters {
        let mut cmd = Command::new(bin);
        cmd.arg(script_path).args(args);
        if let Some(wd) = working_dir {
            cmd.current_dir(wd);
        }
        match cmd.spawn() {
            Ok(child) => return Ok(child.id()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            Err(err) => {
                return Err(CoreError::Launch(format!(
                    "falha ao iniciar script com {bin}: {err}"
                )));
            }
        }
    }
    Err(CoreError::Launch(not_found_msg.to_string()))
}

/// Resolves the user's configured default HTTPS browser executable on Windows via
/// `HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice`.
fn resolve_default_windows_browser() -> Option<std::path::PathBuf> {
    #[cfg(windows)]
    {
        use winreg::RegKey;
        use winreg::enums::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, KEY_READ};

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let prog_id: String = hkcu
            .open_subkey_with_flags(
                "Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice",
                KEY_READ,
            )
            .ok()?
            .get_value("ProgId")
            .ok()?;

        let hkcr = RegKey::predef(HKEY_CLASSES_ROOT);
        let cmd_template: String = hkcr
            .open_subkey_with_flags(format!("{prog_id}\\shell\\open\\command"), KEY_READ)
            .ok()?
            .get_value("")
            .ok()?;

        let exe = parse_command_executable(&cmd_template)?;
        let path = std::path::PathBuf::from(exe);
        if path.is_file()
            && path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
        {
            return Some(path);
        }
    }
    None
}

/// Extracts the leading executable path from a Windows registry shell open command template
/// such as `"C:\Users\gamer\AppData\Local\Programs\Opera\opera.exe" -noautoupdate -- "%1"`.
pub fn parse_command_executable(template: &str) -> Option<String> {
    let trimmed = template.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(rest) = trimmed.strip_prefix('"') {
        let end = rest.find('"')?;
        let exe = rest[..end].trim();
        return (!exe.is_empty()).then(|| exe.to_string());
    }
    let end = trimmed.find(char::is_whitespace).unwrap_or(trimmed.len());
    let exe = trimmed[..end].trim();
    (!exe.is_empty()).then(|| exe.to_string())
}

pub struct LaunchEngine {
    db: NexusDatabase,
    events: Arc<dyn EventSink>,
    spawner: Arc<dyn ProcessSpawner>,
}

impl LaunchEngine {
    pub fn new(
        db: NexusDatabase,
        events: Arc<dyn EventSink>,
        spawner: Arc<dyn ProcessSpawner>,
    ) -> Self {
        Self {
            db,
            events,
            spawner,
        }
    }

    fn emit(
        &self,
        game_id: Uuid,
        installation_id: Uuid,
        state: LaunchState,
        message: impl Into<String>,
        pid: Option<u32>,
    ) -> LaunchStatusEvent {
        let event = LaunchStatusEvent {
            game_id,
            installation_id,
            state,
            message: message.into(),
            pid,
            timestamp: Utc::now(),
        };
        self.events.emit_launch_status(event.clone());
        event
    }

    /// Resolves a canonical game and installation from SQLite, validates the launch target,
    /// and dispatches authorized execution while emitting observable state transitions.
    pub async fn launch_game(
        &self,
        game_id: Uuid,
        installation_id: Option<Uuid>,
    ) -> Result<LaunchStatusEvent, CoreError> {
        let detail = self
            .db
            .detail_for_installation(game_id, installation_id)
            .await?;

        let installation = if let Some(req_id) = installation_id {
            detail
                .installations
                .iter()
                .find(|i| i.id == req_id)
                .ok_or_else(|| {
                    CoreError::Launch("instalação selecionada não pertence a este jogo".into())
                })?
        } else {
            detail
                .preferred_installation_id
                .and_then(|pref_id| {
                    detail
                        .installations
                        .iter()
                        .find(|i| i.id == pref_id && i.install_state == InstallState::Installed)
                })
                .or_else(|| {
                    detail
                        .preferred_provider_id
                        .as_deref()
                        .and_then(|pref_prov| {
                            detail.installations.iter().find(|i| {
                                i.provider_id == pref_prov
                                    && i.install_state == InstallState::Installed
                            })
                        })
                })
                .or_else(|| {
                    detail
                        .installations
                        .iter()
                        .find(|i| i.install_state == InstallState::Installed)
                })
                .or_else(|| detail.installations.first())
                .ok_or_else(|| {
                    CoreError::Launch("nenhuma instalação disponível para este jogo".into())
                })?
        };

        let inst_id = installation.id;
        self.emit(
            game_id,
            inst_id,
            LaunchState::Preparing,
            format!("Preparando inicialização de {}", detail.canonical_title),
            None,
        );

        self.emit(
            game_id,
            inst_id,
            LaunchState::ValidatingInstallation,
            "Validando instalação e método de inicialização",
            None,
        );

        if installation.install_state != InstallState::Installed {
            let msg = "Instalação indisponível ou incompleta no disco";
            self.emit(game_id, inst_id, LaunchState::Failed, msg, None);
            return Err(CoreError::Launch(msg.into()));
        }

        let target = installation
            .launch_targets
            .iter()
            .find(|t| t.is_default)
            .or_else(|| installation.launch_targets.first())
            .ok_or_else(|| {
                let msg = "Nenhum alvo de inicialização configurado para esta instalação";
                self.emit(game_id, inst_id, LaunchState::Failed, msg, None);
                CoreError::Launch(msg.into())
            })?;

        self.emit(
            game_id,
            inst_id,
            LaunchState::StartingGame,
            format!("Iniciando {}", detail.canonical_title),
            None,
        );

        let final_event = match target.target_kind {
            LaunchTargetKind::ProtocolUri => {
                let uri = validate_launcher_uri(&target.target_value)?;
                self.spawner.open_protocol_uri(&uri)?;
                self.db.mark_game_launched(game_id).await?;
                info!(game_id = %game_id, uri = %uri, "Protocolo autorizado disparado");
                self.emit(
                    game_id,
                    inst_id,
                    LaunchState::UnknownState,
                    "Comando enviado ao launcher original (aguardando início pelo ecossistema)",
                    None,
                )
            }
            LaunchTargetKind::ValidatedExecutable => {
                let is_recomp = matches!(installation.provider_id.as_str(), "recomps" | "gamewave");
                let exe = if is_recomp {
                    validate_recomp_launch_path(&target.target_value)?
                } else {
                    validate_executable_path(&target.target_value)?
                };
                if !exe.is_file() {
                    if is_recomp {
                        let volume_offline = installation
                            .volume_root
                            .as_deref()
                            .map(str::trim)
                            .filter(|v| !v.is_empty())
                            .is_some_and(|v| !Path::new(v).exists());
                        let new_state = if volume_offline {
                            InstallState::MissingVolume
                        } else {
                            InstallState::Uninstalled
                        };
                        let _ = self.db.set_installation_state(inst_id, new_state).await;
                    }
                    let msg = format!(
                        "Arquivo de inicialização não encontrado no disco (instalação marcada como indisponível): {}",
                        exe.display()
                    );
                    self.emit(game_id, inst_id, LaunchState::Failed, &msg, None);
                    return Err(CoreError::Launch(msg));
                }
                let is_shell_script = exe.extension().and_then(|e| e.to_str()).is_some_and(|e| {
                    e.eq_ignore_ascii_case("bat") || e.eq_ignore_ascii_case("cmd")
                });
                let args = if is_shell_script {
                    validate_script_safe_args(&target.allowed_args)?
                } else {
                    validate_launch_args(&target.allowed_args)?
                };
                let wd = target.working_dir.as_deref().map(Path::new);
                let pid = self.spawner.spawn_executable(&exe, wd, &args)?;
                self.db.mark_game_launched(game_id).await?;
                info!(game_id = %game_id, pid, "Executável ou script local iniciado com sucesso");
                self.emit(
                    game_id,
                    inst_id,
                    LaunchState::Running,
                    format!("Em execução (PID {pid})"),
                    Some(pid),
                )
            }
            LaunchTargetKind::ExternalBrowserUrl => {
                let url = validate_external_https_url(&target.target_value)?;
                self.spawner.open_protocol_uri(&url)?;
                self.db.mark_game_launched(game_id).await?;
                self.emit(
                    game_id,
                    inst_id,
                    LaunchState::UnknownState,
                    "Aberto no navegador padrão fora da WebView do NEXUS",
                    None,
                )
            }
            LaunchTargetKind::WinrtAumid => {
                let aumid = validate_winrt_aumid(&target.target_value)?;
                let shell_target = format!("shell:AppsFolder\\{aumid}");
                self.spawner.open_protocol_uri(&shell_target)?;
                self.db.mark_game_launched(game_id).await?;
                info!(game_id = %game_id, aumid = %aumid, "Aplicativo WinRT/Xbox iniciado via AppsFolder");
                self.emit(
                    game_id,
                    inst_id,
                    LaunchState::UnknownState,
                    "Iniciado via Windows AppModel (Xbox / Microsoft Store)",
                    None,
                )
            }
        };

        Ok(final_event)
    }

    /// Opens the validated installation directory of a known canonical game in Windows Explorer.
    pub async fn open_installation_folder(
        &self,
        game_id: Uuid,
        installation_id: Option<Uuid>,
    ) -> Result<String, CoreError> {
        let detail = self.db.get_game_detail(game_id).await?;
        let installation = if let Some(req_id) = installation_id {
            detail
                .installations
                .iter()
                .find(|i| i.id == req_id)
                .ok_or_else(|| CoreError::Launch("instalação não encontrada".into()))?
        } else {
            detail
                .installations
                .first()
                .ok_or_else(|| CoreError::Launch("jogo sem instalação local".into()))?
        };

        let path = Path::new(&installation.install_path);
        if !path.is_dir() {
            return Err(CoreError::Launch(format!(
                "pasta de instalação não encontrada no disco: {}",
                path.display()
            )));
        }

        self.spawner.open_folder(path)?;
        Ok(installation.install_path.clone())
    }

    /// Triggers the official launcher install flow for an owned, non-installed game.
    pub async fn request_install_game(
        &self,
        game_id: Uuid,
        provider_id: &str,
        extra_id: Option<Uuid>,
    ) -> Result<String, CoreError> {
        let detail = self.db.get_game_detail(game_id).await?;
        let extra = if let Some(id) = extra_id {
            Some(
                detail
                    .extras
                    .iter()
                    .find(|e| e.id == id.to_string() && e.provider_id == provider_id)
                    .ok_or_else(|| {
                        CoreError::Launch("Complemento não pertence a esta plataforma".into())
                    })?,
            )
        } else {
            None
        };
        let pg = detail
            .provider_games
            .iter()
            .find(|pg| pg.provider_id == provider_id)
            .ok_or_else(|| {
                CoreError::Launch(format!(
                    "este jogo não está associado ao provedor '{provider_id}'"
                ))
            })?;

        let external = extra.map_or(&pg.external_id, |e| &e.external_id);
        let raw_uri = match provider_id {
            "steam" => format!("steam://install/{}", external),
            "gog" => format!("goggalaxy://openGameView/{}", external),
            "epic" => format!("com.epicgames.launcher://apps/{}?action=install", external),
            "ubisoft" => format!("uplay://install/{}", external),
            "ea" => format!("origin2://game/launch?offerIds={}", external),
            "xbox" => {
                let store_id = pg
                    .source_metadata_json
                    .as_deref()
                    .and_then(|s| serde_json::from_str::<serde_json::Value>(s).ok())
                    .and_then(|v| {
                        v.get("store_id")
                            .and_then(|s| s.as_str())
                            .map(str::to_string)
                    });
                if let Some(sid) = store_id.filter(|s| !s.trim().is_empty()) {
                    format!("ms-windows-store://pdp/?ProductId={sid}")
                } else {
                    "ms-windows-store://home".to_string()
                }
            }
            _ => {
                return Err(CoreError::Launch(format!(
                    "instalação remota não suportada pelo provedor '{provider_id}'"
                )));
            }
        };

        let uri = validate_launcher_uri(&raw_uri)?;
        self.spawner.open_protocol_uri(&uri)?;
        info!(game_id = %game_id, provider_id, "Solicitação oficial de instalação enviada ao launcher");
        Ok(uri)
    }

    /// Triggers the official launcher uninstall dialog (requires explicit confirmation in UI first).
    pub async fn request_uninstall_game(
        &self,
        game_id: Uuid,
        provider_id: &str,
    ) -> Result<String, CoreError> {
        let detail = self.db.get_game_detail(game_id).await?;
        let pg = detail
            .provider_games
            .iter()
            .find(|pg| pg.provider_id == provider_id)
            .ok_or_else(|| {
                CoreError::Launch(format!(
                    "este jogo não está associado ao provedor '{provider_id}'"
                ))
            })?;

        let raw_uri = match provider_id {
            "steam" => format!("steam://uninstall/{}", pg.external_id),
            "gog" => format!("goggalaxy://openGameView/{}", pg.external_id),
            _ => {
                return Err(CoreError::Launch(format!(
                    "desinstalação via protocolo não suportada pelo provedor '{provider_id}'"
                )));
            }
        };

        let uri = validate_launcher_uri(&raw_uri)?;
        self.spawner.open_protocol_uri(&uri)?;
        info!(game_id = %game_id, provider_id, "Solicitação oficial de desinstalação enviada ao launcher");
        Ok(uri)
    }

    /// Opens a validated external `https://` URL (e.g. a GameWave web game or project page)
    /// strictly in the user's default browser — NEVER inside NEXUS's privileged WebView.
    pub fn open_external_url(&self, raw_url: &str) -> Result<String, CoreError> {
        let validated = validate_external_https_url(raw_url)?;
        self.spawner.open_protocol_uri(&validated)?;
        info!(url = %validated, "URL HTTPS externa aberta no navegador padrão");
        Ok(validated)
    }

    /// Launches the detected client executable of a registered provider (e.g., `gamewave`, `hydra`),
    /// strictly resolved from SQLite (`providers.client_exe_path`) and validated as an `.exe`.
    pub async fn launch_provider_client(&self, provider_id: &str) -> Result<u32, CoreError> {
        let providers = self.db.list_provider_statuses().await?;
        let provider = providers
            .into_iter()
            .find(|p| p.id == provider_id)
            .ok_or_else(|| CoreError::Launch(format!("provedor desconhecido: {provider_id}")))?;

        let exe_raw = provider.client_exe_path.ok_or_else(|| {
            CoreError::Launch(format!(
                "executável do cliente {} não foi detectado",
                provider.display_name
            ))
        })?;
        let exe = validate_executable_path(&exe_raw)?;
        if !exe.is_file() {
            return Err(CoreError::Launch(format!(
                "executável do cliente não encontrado no disco: {}",
                exe.display()
            )));
        }
        let wd = exe.parent();
        let pid = self.spawner.spawn_executable(&exe, wd, &[])?;
        info!(
            provider_id,
            pid, "Cliente do provedor iniciado com segurança"
        );
        Ok(pid)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use nexus_domain::{
        DiscoveredInstallation, DiscoveredLaunchTarget, EntitlementType, GameKind,
        ImplementationStatus, ProviderCategory, ProviderDescriptor, ValidationStatus,
    };

    use super::*;
    use crate::NoopEventSink;

    #[derive(Default)]
    struct MockSpawner {
        uris: Mutex<Vec<String>>,
        exes: Mutex<Vec<String>>,
    }

    impl ProcessSpawner for MockSpawner {
        fn open_protocol_uri(&self, uri: &str) -> Result<(), CoreError> {
            if let Ok(mut guard) = self.uris.lock() {
                guard.push(uri.to_string());
            }
            Ok(())
        }

        fn spawn_executable(
            &self,
            exe_path: &Path,
            _working_dir: Option<&Path>,
            _args: &[String],
        ) -> Result<u32, CoreError> {
            if let Ok(mut guard) = self.exes.lock() {
                guard.push(exe_path.to_string_lossy().to_string());
            }
            Ok(4242)
        }

        fn open_folder(&self, _dir_path: &Path) -> Result<(), CoreError> {
            Ok(())
        }
    }

    #[tokio::test]
    async fn launches_steam_protocol_through_validated_spawner()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        db.upsert_provider_descriptor(&ProviderDescriptor {
            id: "steam".into(),
            display_name: "Steam".into(),
            category: ProviderCategory::Storefront,
            adapter_version: "0.1.0".into(),
            implementation_status: ImplementationStatus::Implemented,
            validation_status: ValidationStatus::ValidatedWithRealData,
            capabilities: vec![],
        })
        .await?;

        let game_id = db
            .upsert_discovered_installation(&DiscoveredInstallation {
                provider_id: "steam".into(),
                external_id: "105600".into(),
                title: "Terraria".into(),
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("steam".into()),
                entitlement_type: EntitlementType::Unknown,
                install_path: "H:\\Games\\Steam\\steamapps\\common\\Terraria".into(),
                volume_root: Some("H:\\".into()),
                size_bytes: Some(800_000_000),
                install_state: InstallState::Installed,
                discovery_source: "test".into(),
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
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value: "steam://rungameid/105600".into(),
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: "{}".into(),
            })
            .await?;

        let spawner = Arc::new(MockSpawner::default());
        let engine = LaunchEngine::new(
            db,
            Arc::new(NoopEventSink),
            Arc::clone(&spawner) as Arc<dyn ProcessSpawner>,
        );

        let status = engine.launch_game(game_id, None).await?;
        assert_eq!(status.state, LaunchState::UnknownState);
        let recorded = spawner.uris.lock().map_err(|_| "lock poisoned")?;
        assert_eq!(recorded.as_slice(), &["steam://rungameid/105600"]);
        Ok(())
    }

    #[test]
    fn parses_default_browser_command_templates() {
        assert_eq!(
            parse_command_executable(
                "\"C:\\Users\\gamer\\AppData\\Local\\Programs\\Opera\\opera.exe\" -noautoupdate -- \"%1\""
            )
            .as_deref(),
            Some("C:\\Users\\gamer\\AppData\\Local\\Programs\\Opera\\opera.exe")
        );
        assert_eq!(
            parse_command_executable(
                "\"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\" --single-argument %1"
            )
            .as_deref(),
            Some("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe")
        );
        assert_eq!(
            parse_command_executable("C:\\Browser\\firefox.exe -url %1").as_deref(),
            Some("C:\\Browser\\firefox.exe")
        );
        assert_eq!(parse_command_executable("   "), None);
    }

    #[tokio::test]
    async fn launches_recomp_py_and_bat_scripts_safely() -> Result<(), Box<dyn std::error::Error>> {
        let tmp = tempfile::TempDir::new()?;
        let py_path = tmp.path().join("play.py");
        let bat_path = tmp.path().join("launch.bat");
        std::fs::write(&py_path, b"print('recomp')")?;
        std::fs::write(&bat_path, b"@echo off\r\necho recomp\r\n")?;

        let db = NexusDatabase::connect_in_memory().await?;
        db.ensure_recomps_provider().await?;

        let py_game_id = db
            .upsert_discovered_installation(&DiscoveredInstallation {
                provider_id: "recomps".into(),
                external_id: "recomp:py-test".into(),
                title: "Python Recomp".into(),
                game_kind: GameKind::Portable,
                commercial_origin: Some("PlayStation 4".into()),
                entitlement_type: EntitlementType::LocalUnmanaged,
                install_path: tmp.path().to_string_lossy().to_string(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Installed,
                discovery_source: "recomps_manual_add".into(),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description: None,
                developer: None,
                publisher: None,
                release_date: None,
                genres: vec!["Recomp".into()],
                playtime_seconds: None,
                cross_platform_aliases: vec![],
                last_played_at: None,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ValidatedExecutable,
                    target_value: py_path.to_string_lossy().to_string(),
                    working_dir: Some(tmp.path().to_string_lossy().to_string()),
                    allowed_args: vec!["--fullscreen".into()],
                    monitor_process_name: None,
                },
                source_metadata_json: "{}".into(),
            })
            .await?;

        let bat_game_id = db
            .upsert_discovered_installation(&DiscoveredInstallation {
                provider_id: "recomps".into(),
                external_id: "recomp:bat-test".into(),
                title: "Batch Recomp".into(),
                game_kind: GameKind::Portable,
                commercial_origin: Some("PlayStation 5".into()),
                entitlement_type: EntitlementType::LocalUnmanaged,
                install_path: tmp.path().to_string_lossy().to_string(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Installed,
                discovery_source: "recomps_manual_add".into(),
                cover_local_path: None,
                banner_local_path: None,
                icon_local_path: None,
                description: None,
                developer: None,
                publisher: None,
                release_date: None,
                genres: vec!["Recomp".into()],
                playtime_seconds: None,
                cross_platform_aliases: vec![],
                last_played_at: None,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ValidatedExecutable,
                    target_value: bat_path.to_string_lossy().to_string(),
                    working_dir: Some(tmp.path().to_string_lossy().to_string()),
                    allowed_args: vec!["--60fps".into()],
                    monitor_process_name: None,
                },
                source_metadata_json: "{}".into(),
            })
            .await?;

        let spawner = Arc::new(MockSpawner::default());
        let engine = LaunchEngine::new(
            db,
            Arc::new(NoopEventSink),
            Arc::clone(&spawner) as Arc<dyn ProcessSpawner>,
        );

        let py_status = engine.launch_game(py_game_id, None).await?;
        assert_eq!(py_status.state, LaunchState::Running);

        let bat_status = engine.launch_game(bat_game_id, None).await?;
        assert_eq!(bat_status.state, LaunchState::Running);

        let spawned = spawner.exes.lock().map_err(|_| "lock poisoned")?;
        assert_eq!(spawned.len(), 2);
        assert!(spawned[0].ends_with("play.py"));
        assert!(spawned[1].ends_with("launch.bat"));
        Ok(())
    }
}
