use std::sync::Arc;
use std::time::Instant;

use nexus_core::{NexusCore, NexusPaths, NoopEventSink};
use nexus_domain::LibraryFilter;
use tempfile::TempDir;

/// Read-only Phase 2C real-machine validation for Amazon Games alongside existing providers.
#[tokio::test]
#[ignore = "real_machine_validation"]
async fn validates_real_phase2c_amazon_games() -> Result<(), Box<dyn std::error::Error>> {
    let temp = TempDir::new()?;
    let paths = NexusPaths::from_root(temp.path().join("NEXUS_P2C_TEST"))?;
    let core = NexusCore::initialize(paths, Arc::new(NoopEventSink)).await?;

    let t0 = Instant::now();
    let summary = core
        .run_discovery("real_validation_p2c", Some("amazon"))
        .await?;
    let disc_ms = t0.elapsed().as_millis();

    let providers = core.list_providers().await?;
    let amazon = providers
        .iter()
        .find(|p| p.id == "amazon")
        .ok_or("missing amazon provider")?;

    let amazon_games = core
        .list_games(&LibraryFilter {
            provider_id: Some("amazon".into()),
            ..Default::default()
        })
        .await?;

    println!(
        "PHASE2C_AMAZON: detected={} total={} installed={} exe={:?} err={:?} ms={} discovered={}",
        amazon.client_detected,
        amazon.total_games_count,
        amazon.installed_games_count,
        amazon.client_exe_path,
        amazon.last_error,
        disc_ms,
        summary.total_discovered
    );
    for g in &amazon_games {
        println!(
            "PHASE2C_GAME: title={:?} installed={} provider={:?}",
            g.canonical_title, g.is_installed, g.primary_provider_id
        );
    }

    assert!(amazon.client_detected, "Amazon Games must be detected");
    assert!(amazon.last_error.is_none(), "Amazon discovery had error");
    Ok(())
}
