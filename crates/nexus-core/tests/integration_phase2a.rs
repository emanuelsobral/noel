use std::sync::Arc;
use std::time::Instant;

use nexus_core::{NexusCore, NexusPaths, NoopEventSink};
use nexus_domain::LibraryFilter;
use tempfile::TempDir;

/// Read-only Phase 2A real-machine validation across Steam + Epic Games + GOG GALAXY.
/// Uses an isolated TempDir SQLite database (never writes to launchers or user AppData).
#[tokio::test]
#[ignore = "real_machine_validation"]
async fn validates_real_phase2a_steam_epic_gog_and_deduplication()
-> Result<(), Box<dyn std::error::Error>> {
    let temp = TempDir::new()?;
    let paths = NexusPaths::from_root(temp.path().join("NEXUS_P2A_TEST"))?;
    let core = NexusCore::initialize(paths, Arc::new(NoopEventSink)).await?;

    let t0 = Instant::now();
    let summary = core.run_discovery("real_validation_p2a", None).await?;
    let disc_ms = t0.elapsed().as_millis();

    let providers = core.list_providers().await?;
    let steam = providers
        .iter()
        .find(|p| p.id == "steam")
        .ok_or("steam missing")?;
    let epic = providers
        .iter()
        .find(|p| p.id == "epic")
        .ok_or("epic missing")?;
    let gog = providers
        .iter()
        .find(|p| p.id == "gog")
        .ok_or("gog missing")?;

    let all_games = core.list_games(&LibraryFilter::default()).await?;
    let multiplatform_games: Vec<_> = all_games
        .iter()
        .filter(|g| g.provider_ids.len() > 1)
        .collect();
    let with_cover = all_games
        .iter()
        .filter(|g| g.cover_cache_path.is_some())
        .count();
    let dashboard = core.get_dashboard_summary().await?;
    let storage = core.get_storage_overview().await?;
    let conflicts = core.list_import_conflicts().await?;

    for vol in &storage.volumes {
        println!(
            "STORAGE_VOLUME: {} -> {} games, {:.2} GB (top: {:?})",
            vol.volume_root,
            vol.installed_count,
            vol.total_size_bytes as f64 / (1024.0 * 1024.0 * 1024.0),
            vol.games
                .iter()
                .take(3)
                .map(|g| format!(
                    "{} ({:.2} GB)",
                    g.canonical_title,
                    g.size_bytes.unwrap_or(0) as f64 / (1024.0 * 1024.0 * 1024.0)
                ))
                .collect::<Vec<_>>()
        );
    }

    println!(
        "REAL_PHASE2A_VALIDATION: discovery_ms={} total_discovered={} canonical_games={} installed={} multiplatform_grouped={} with_cover={} conflicts={} steam_detected={} ({} games) epic_detected={} ({} games) gog_detected={} ({} games)",
        disc_ms,
        summary.total_discovered,
        all_games.len(),
        dashboard.installed_games,
        multiplatform_games.len(),
        with_cover,
        conflicts.len(),
        steam.client_detected,
        steam.total_games_count,
        epic.client_detected,
        epic.total_games_count,
        gog.client_detected,
        gog.total_games_count,
    );

    assert!(steam.client_detected, "Steam must be detected");
    assert!(epic.client_detected, "Epic x64 must be detected");
    assert!(gog.client_detected, "GOG GALAXY must be detected");
    assert!(
        gog.total_games_count >= 100,
        "Expected >= 100 native gog_* games from real galaxy-2.0.db, got {}",
        gog.total_games_count
    );
    assert!(
        dashboard.hero_game.is_some(),
        "Dashboard hero game should be populated"
    );
    Ok(())
}
