use std::sync::Arc;
use std::time::Instant;

use nexus_core::{NexusCore, NexusPaths, NoopEventSink};
use nexus_domain::LibraryFilter;
use tempfile::TempDir;

/// Read-only Phase 2B real-machine validation across Hydra, Hytale, GameWave, and Horizon.
/// Uses an isolated TempDir SQLite database (never writes to launchers or user AppData).
#[tokio::test]
#[ignore = "real_machine_validation"]
async fn validates_real_phase2b_specialized_providers() -> Result<(), Box<dyn std::error::Error>> {
    let temp = TempDir::new()?;
    let paths = NexusPaths::from_root(temp.path().join("NEXUS_P2B_TEST"))?;
    let core = NexusCore::initialize(paths, Arc::new(NoopEventSink)).await?;

    let t0 = Instant::now();
    let summary = core.run_discovery("real_validation_p2b", None).await?;
    let disc_ms = t0.elapsed().as_millis();

    let providers = core.list_providers().await?;
    for id in ["hydra", "hytale", "gamewave", "horizon"] {
        let p = providers
            .iter()
            .find(|p| p.id == id)
            .ok_or_else(|| format!("missing provider {id}"))?;
        println!(
            "PHASE2B_PROVIDER: id={} detected={} total={} installed={} exe={:?} err={:?}",
            p.id,
            p.client_detected,
            p.total_games_count,
            p.installed_games_count,
            p.client_exe_path,
            p.last_error
        );
    }

    let gw_catalog = core.get_gamewave_catalog().await?;
    println!(
        "GAMEWAVE_CATALOG: detected={} ports={} web_games={} installed={}",
        gw_catalog.detected,
        gw_catalog.total_ports,
        gw_catalog.total_web_games,
        gw_catalog.installed_count
    );

    let hydra_games = core
        .list_games(&LibraryFilter {
            provider_id: Some("hydra".into()),
            ..Default::default()
        })
        .await?;
    let main_library = core
        .list_games(&LibraryFilter {
            exclude_providers: vec!["hydra".into(), "gamewave".into()],
            ..Default::default()
        })
        .await?;

    println!(
        "PHASE2B_SUMMARY: discovery_ms={} total_discovered={} hydra_tab_games={} main_library_games={}",
        disc_ms,
        summary.total_discovered,
        hydra_games.len(),
        main_library.len()
    );

    assert!(gw_catalog.detected, "GameWave must be detected");
    assert!(
        gw_catalog.total_ports >= 2000,
        "Expected >= 2000 GameWave catalog ports, got {}",
        gw_catalog.total_ports
    );
    Ok(())
}
