use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use nexus_database::NexusDatabase;
use nexus_domain::{ActiveSessionEvent, MonitoredInstallation, normalize_windows_path};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tokio_util::sync::CancellationToken;
use tracing::{debug, info, warn};
use uuid::Uuid;

use crate::events::EventSink;

const POLL_INTERVAL_SECS: u64 = 5;
const CHECKPOINT_INTERVAL_SECS: i64 = 60;
const UI_TICK_EMIT_INTERVAL_SECS: i64 = 15;
const MAX_NORMAL_TICK_SECS: i64 = 15;
const INSTALLATIONS_REFRESH_TICKS: u32 = 12; // every ~60s

/// Known launcher bootstrappers, web helpers, anticheat services, and uninstallers
/// that MUST NEVER be mistaken for an active game session.
const IGNORED_PROCESS_NAMES: &[&str] = &[
    "steam.exe",
    "steamwebhelper.exe",
    "steamservice.exe",
    "gameoverlayui.exe",
    "eadesktop.exe",
    "ealauncher.exe",
    "eabackgroundservice.exe",
    "easteamproxy.exe",
    "origin.exe",
    "ubisoftconnect.exe",
    "upc.exe",
    "ubisoftgamelauncher.exe",
    "ubisoftgamelauncher64.exe",
    "battle.net.exe",
    "agent.exe",
    "blizzarderror.exe",
    "galaxyclient.exe",
    "galaxyclientservice.exe",
    "galaxycommunication.exe",
    "epicgameslauncher.exe",
    "epicwebhelper.exe",
    "eosoverlayrenderer-win64-shipping.exe",
    "amazongames.exe",
    "amazon games.exe",
    "amazon games ui.exe",
    "riotclientservices.exe",
    "riotclientux.exe",
    "riotclientcrashhandler.exe",
    "launcher.exe",
    "socialclubhelper.exe",
    "rockstarservice.exe",
    "hydra.exe",
    "playnitedesktopapp.exe",
    "nexus-desktop.exe",
    "explorer.exe",
    "svchost.exe",
    "runtimebroker.exe",
    "crashpad_handler.exe",
    "crashreporter.exe",
    "ue4prereqsetup_x64.exe",
    "easyanticheat.exe",
    "easyanticheat_eos.exe",
    "beservice.exe",
    "vgc.exe",
    "unins000.exe",
    "uninstall.exe",
    "vcredist_x64.exe",
    "vcredist_x86.exe",
    "dxsetup.exe",
    // Background Steam utilities / overlays that run continuously on desktop
    "wallpaper32.exe",
    "wallpaper64.exe",
    "ui32.exe",
    "webwallpaper32.exe",
    "applicationwallpaperinject32.exe",
    "applicationwallpaperinject64.exe",
    "losslessscaling.exe",
    "borderlessgaming.exe",
    "obs64.exe",
    "soundpad.exe",
];

#[derive(Debug, Clone)]
struct TrackedSession {
    session_id: Uuid,
    game_id: Uuid,
    game_title: String,
    provider_id: String,
    exe_name: String,
    pid: Pid,
    process_start_time: u64,
    remainder: Duration,
    accumulated_secs: i64,
    last_checkpoint_secs: i64,
    last_emit_secs: i64,
}

/// Passive, non-invasive process monitor for NEXUS Gaming Hub.
///
/// Strictly read-only via `sysinfo` metadata: zero DLL injection, zero hooks,
/// zero process memory reads, zero priority/affinity tampering (100% anticheat safe).
pub struct SessionMonitor {
    cancel: CancellationToken,
}

impl SessionMonitor {
    /// Recovers orphaned sessions from any prior crash and spawns the passive background monitor.
    pub async fn start(db: NexusDatabase, events: Arc<dyn EventSink>) -> Self {
        Self::start_with_activity(db, events, Default::default()).await
    }

    pub(crate) async fn start_with_activity(
        db: NexusDatabase,
        events: Arc<dyn EventSink>,
        activity: crate::background::Activity,
    ) -> Self {
        match db.recover_orphaned_sessions().await {
            Ok(0) => {}
            Ok(count) => info!(count, "Sessões de jogo órfãs recuperadas na inicialização"),
            Err(err) => warn!(error = %err, "Falha ao recuperar sessões órfãs na inicialização"),
        }

        let cancel = CancellationToken::new();
        let loop_cancel = cancel.clone();

        tokio::spawn(async move {
            run_monitor_loop(db, events, loop_cancel, activity).await;
        });

        Self { cancel }
    }

    pub fn stop(&self) {
        self.cancel.cancel();
    }
}

async fn run_monitor_loop(
    db: NexusDatabase,
    events: Arc<dyn EventSink>,
    cancel: CancellationToken,
    activity: crate::background::Activity,
) {
    let mut sys = System::new();
    let refresh_kind = ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet);

    let mut installs = db
        .list_installations_for_session_monitor()
        .await
        .unwrap_or_default();
    let mut ticks_since_refresh: u32 = 0;

    let mut active: Option<TrackedSession> = None;
    let mut last_instant = Instant::now();
    let mut last_wall: DateTime<Utc> = Utc::now();

    let mut interval = tokio::time::interval(Duration::from_secs(POLL_INTERVAL_SECS));
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);

    loop {
        tokio::select! {
            _ = cancel.cancelled() => {
                if let Some(sess) = active.take() {
                    let _ = db.finish_play_session(sess.session_id, sess.accumulated_secs).await;
                    events.emit_session_updated(ActiveSessionEvent {
                        session_id: sess.session_id,
                        game_id: sess.game_id,
                        game_title: sess.game_title,
                        provider_id: sess.provider_id,
                        exe_name: Some(sess.exe_name),
                        duration_seconds: sess.accumulated_secs,
                        active: false,
                    });
                }
                activity.playing(false);
                debug!("Monitor passivo de sessões encerrado com segurança");
                break;
            }
            _ = interval.tick() => {
                let now_instant = Instant::now();
                let now_wall = Utc::now();
                let elapsed = now_instant.saturating_duration_since(last_instant);
                let wall = now_wall.signed_duration_since(last_wall);
                last_instant = now_instant;
                last_wall = now_wall;

                // 1. Check if current tracked session is still alive (matching PID + start_time)
                if let Some(mut sess) = active.take() {
                    sys.refresh_processes_specifics(ProcessesToUpdate::Some(&[sess.pid]), true, refresh_kind);
                    let still_running = sys.process(sess.pid).is_some_and(|p| {
                        p.start_time() == sess.process_start_time
                    });

                    if still_running {
                        sess.accumulated_secs += credit_tick(&mut sess.remainder, elapsed, wall);

                        if sess.accumulated_secs - sess.last_checkpoint_secs >= CHECKPOINT_INTERVAL_SECS {
                            if let Err(err) = db
                                .checkpoint_play_session(sess.session_id, sess.accumulated_secs)
                                .await
                            {
                                warn!(error = %err, "Falha ao salvar checkpoint de sessão ativa");
                            } else {
                                sess.last_checkpoint_secs = sess.accumulated_secs;
                            }
                        }

                        if sess.accumulated_secs - sess.last_emit_secs >= UI_TICK_EMIT_INTERVAL_SECS {
                            sess.last_emit_secs = sess.accumulated_secs;
                            events.emit_session_updated(ActiveSessionEvent {
                                session_id: sess.session_id,
                                game_id: sess.game_id,
                                game_title: sess.game_title.clone(),
                                provider_id: sess.provider_id.clone(),
                                exe_name: Some(sess.exe_name.clone()),
                                duration_seconds: sess.accumulated_secs,
                                active: true,
                            });
                        }

                        active = Some(sess);
                        continue;
                    } else {
                        // Process exited (or PID reused by another process)
                        info!(
                            game = %sess.game_title,
                            duration_seconds = sess.accumulated_secs,
                            "Sessão de jogo encerrada"
                        );
                        if let Err(err) = db
                            .finish_play_session(sess.session_id, sess.accumulated_secs)
                            .await
                        {
                            warn!(error = %err, "Falha ao finalizar sessão de jogo no SQLite");
                        }
                        activity.playing(false);
                        ticks_since_refresh = INSTALLATIONS_REFRESH_TICKS;
                        events.emit_session_updated(ActiveSessionEvent {
                            session_id: sess.session_id,
                            game_id: sess.game_id,
                            game_title: sess.game_title,
                            provider_id: sess.provider_id,
                            exe_name: Some(sess.exe_name),
                            duration_seconds: sess.accumulated_secs,
                            active: false,
                        });
                    }
                }

                ticks_since_refresh += 1;
                if ticks_since_refresh >= INSTALLATIONS_REFRESH_TICKS {
                    ticks_since_refresh = 0;
                    if let Ok(fresh) = db.list_installations_for_session_monitor().await {
                        installs = fresh;
                    }
                }

                sys.refresh_processes_specifics(ProcessesToUpdate::All, true, refresh_kind);

                // 2. Scan running processes for a known installed game
                if installs.is_empty() {
                    continue;
                }

                let mut matched: Option<(Pid, u64, String, MonitoredInstallation)> = None;
                for (pid, proc_info) in sys.processes() {
                    let exe_name = proc_info.name().to_string_lossy().to_string();
                    if is_ignored_launcher_process(&exe_name) {
                        continue;
                    }
                    let exe_path = proc_info
                        .exe()
                        .map(|p| p.to_string_lossy().to_string())
                        .unwrap_or_default();
                    if let Some(inst) = match_process_to_installation(&exe_path, &exe_name, &installs) {
                        matched = Some((*pid, proc_info.start_time(), exe_name, inst.clone()));
                        break;
                    }
                }

                if let Some((pid, start_time, exe_name, inst)) = matched {
                    match db
                        .start_play_session(
                            inst.game_id,
                            Some(inst.installation_id),
                            &inst.provider_id,
                            Some(&exe_name),
                            Some(pid.as_u32()),
                        )
                        .await
                    {
                        Ok(session_id) => {
                            activity.playing(true);
                            info!(
                                game = %inst.canonical_title,
                                provider = %inst.provider_id,
                                exe = %exe_name,
                                "Sessão de jogo detectada pelo monitor passivo"
                            );
                            events.emit_session_updated(ActiveSessionEvent {
                                session_id,
                                game_id: inst.game_id,
                                game_title: inst.canonical_title.clone(),
                                provider_id: inst.provider_id.clone(),
                                exe_name: Some(exe_name.clone()),
                                duration_seconds: 0,
                                active: true,
                            });
                            active = Some(TrackedSession {
                                session_id,
                                game_id: inst.game_id,
                                game_title: inst.canonical_title,
                                provider_id: inst.provider_id,
                                exe_name,
                                pid,
                                process_start_time: start_time,
                                remainder: Duration::ZERO,
                                accumulated_secs: 0,
                                last_checkpoint_secs: 0,
                                last_emit_secs: 0,
                            });
                        }
                        Err(err) => {
                            warn!(error = %err, "Falha ao registrar início de sessão no SQLite");
                        }
                    }
                }
            }
        }
    }
}

/// Returns `true` for launcher bootstrappers, crash handlers, anticheats, and OS processes.
pub fn is_ignored_launcher_process(exe_name: &str) -> bool {
    let lower = exe_name.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return true;
    }
    if IGNORED_PROCESS_NAMES.contains(&lower.as_str()) {
        return true;
    }
    lower.contains("crashhandler")
        || lower.contains("crashreport")
        || lower.contains("unins")
        || lower.contains("redist")
        || lower.contains("webhelper")
}

/// Correlates a running process executable path / file name against installed games in NEXUS.
/// Prefers explicit `monitor_process_name`, then longest matching normalized `install_path`.
pub fn match_process_to_installation<'a>(
    exe_path: &str,
    exe_name: &str,
    installs: &'a [MonitoredInstallation],
) -> Option<&'a MonitoredInstallation> {
    if is_ignored_launcher_process(exe_name) {
        return None;
    }

    let exe_name_lower = exe_name.trim().to_ascii_lowercase();

    // 1. Exact configured monitor process name
    for inst in installs {
        if let Some(ref expected) = inst.monitor_process_name {
            let exp_clean = expected.trim().to_ascii_lowercase();
            if !exp_clean.is_empty()
                && !is_ignored_launcher_process(&exp_clean)
                && exp_clean == exe_name_lower
            {
                return Some(inst);
            }
        }
    }

    // 2. Normalized executable path inside an installation directory (longest prefix wins)
    let exe_norm = normalize_windows_path(exe_path);
    if exe_norm.len() < 4 {
        return None;
    }

    let mut best: Option<(usize, &'a MonitoredInstallation)> = None;
    for inst in installs {
        let inst_norm = inst.normalized_path.trim_end_matches('\\');
        if inst_norm.len() < 4 {
            continue;
        }
        let matches_dir = exe_norm.starts_with(inst_norm)
            && exe_norm
                .as_bytes()
                .get(inst_norm.len())
                .is_some_and(|b| *b == b'\\');
        if matches_dir && best.is_none_or(|(len, _)| inst_norm.len() > len) {
            best = Some((inst_norm.len(), inst));
        }
    }

    best.map(|(_, inst)| inst)
}

// Keep fractional time across polls. Ignore long gaps and wall-clock reversals.
fn credit_tick(remainder: &mut Duration, elapsed: Duration, wall: chrono::TimeDelta) -> i64 {
    let Ok(wall) = wall.to_std() else {
        return 0;
    };
    let limit = Duration::from_secs(MAX_NORMAL_TICK_SECS as u64);
    if elapsed > limit || wall > limit || wall.is_zero() {
        return 0;
    }
    *remainder += elapsed;
    let seconds = remainder.as_secs();
    *remainder -= Duration::from_secs(seconds);
    seconds as i64
}

/// Guards session elapsed time against Windows sleep/hibernate/clock jumps.
/// Any tick whose wall-clock or monotonic delta exceeds `max_normal_tick_secs` returns `0`.
pub fn compute_safe_tick_delta(
    monotonic_secs: i64,
    wall_secs: i64,
    max_normal_tick_secs: i64,
) -> i64 {
    if monotonic_secs <= 0 || wall_secs <= 0 {
        return 0;
    }
    if monotonic_secs > max_normal_tick_secs || wall_secs > max_normal_tick_secs {
        return 0;
    }
    monotonic_secs.min(wall_secs)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_monitored(title: &str, path: &str, proc_name: Option<&str>) -> MonitoredInstallation {
        MonitoredInstallation {
            game_id: Uuid::new_v4(),
            installation_id: Uuid::new_v4(),
            canonical_title: title.into(),
            provider_id: "steam".into(),
            install_path: path.into(),
            normalized_path: normalize_windows_path(path),
            monitor_process_name: proc_name.map(str::to_string),
        }
    }

    #[test]
    fn ignores_launcher_bootstrappers_and_system_helpers() {
        assert!(is_ignored_launcher_process("steam.exe"));
        assert!(is_ignored_launcher_process("EADesktop.exe"));
        assert!(is_ignored_launcher_process("UbisoftConnect.exe"));
        assert!(is_ignored_launcher_process("Battle.net.exe"));
        assert!(is_ignored_launcher_process("GalaxyClient.exe"));
        assert!(is_ignored_launcher_process("EpicGamesLauncher.exe"));
        assert!(is_ignored_launcher_process("CrashReporter.exe"));
        assert!(!is_ignored_launcher_process("Terraria.exe"));
        assert!(!is_ignored_launcher_process("witcher3.exe"));
    }

    #[test]
    fn matches_game_by_install_directory_and_prefers_longest_prefix() {
        let installs = vec![
            sample_monitored("Steam Root", "H:\\SteamLibrary\\steamapps\\common", None),
            sample_monitored(
                "Cyberpunk 2077",
                "H:\\SteamLibrary\\steamapps\\common\\Cyberpunk 2077",
                None,
            ),
            sample_monitored("Hades II", "D:\\Games\\Hades II", Some("Hades2.exe")),
        ];

        let m1 = match_process_to_installation(
            "H:\\SteamLibrary\\steamapps\\common\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe",
            "Cyberpunk2077.exe",
            &installs,
        );
        assert_eq!(
            m1.map(|m| m.canonical_title.as_str()),
            Some("Cyberpunk 2077")
        );

        let m2 = match_process_to_installation("", "Hades2.exe", &installs);
        assert_eq!(m2.map(|m| m.canonical_title.as_str()), Some("Hades II"));

        // Launcher inside a game folder or elsewhere must never match
        let m3 = match_process_to_installation(
            "H:\\SteamLibrary\\steamapps\\common\\Cyberpunk 2077\\Launcher.exe",
            "Launcher.exe",
            &installs,
        );
        assert!(m3.is_none());
    }

    #[test]
    fn preserves_fractional_polls_and_excludes_suspension() {
        let mut rest = Duration::ZERO;
        let mut total = 0;
        for ms in [4990, 5010, 4990, 5010] {
            total += credit_tick(
                &mut rest,
                Duration::from_millis(ms),
                chrono::TimeDelta::milliseconds(ms as i64),
            );
        }
        assert_eq!(total, 20);
        for gap in [30, 3600, -20] {
            assert_eq!(
                credit_tick(
                    &mut rest,
                    Duration::from_secs(5),
                    chrono::TimeDelta::seconds(gap)
                ),
                0
            );
        }
        assert_eq!(rest, Duration::ZERO);
    }

    #[test]
    fn sleep_and_clock_jump_guard_caps_anomalous_deltas_to_zero() {
        assert_eq!(compute_safe_tick_delta(5, 5, 90), 5);
        assert_eq!(compute_safe_tick_delta(6, 5, 90), 5);
        // 4 hours of Windows sleep -> 0s credited!
        assert_eq!(compute_safe_tick_delta(5, 14_400, 90), 0);
        assert_eq!(compute_safe_tick_delta(14_400, 14_400, 90), 0);
        // Negative wall clock jump (NTP correction) -> 0s credited!
        assert_eq!(compute_safe_tick_delta(5, -120, 90), 0);
    }
}
