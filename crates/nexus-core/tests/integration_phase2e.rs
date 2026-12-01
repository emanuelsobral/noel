use std::sync::Arc;

use nexus_core::{NexusCore, NexusPaths, NoopEventSink};
use nexus_domain::{InstallState, LibraryFilter};
use tempfile::TempDir;

/// End-to-end Phase 2E verification on the real local Windows machine (100% read-only).
/// Run explicitly with: `cargo test -p nexus-core --test integration_phase2e -- --ignored --nocapture`
#[tokio::test]
#[ignore = "Reads real local Windows Battle.net product.db, Battle.net.config, and World of Warcraft installation"]
async fn validates_real_phase2e_battlenet_and_wow_flavors() -> Result<(), Box<dyn std::error::Error>>
{
    let temp = TempDir::new()?;
    let paths = NexusPaths::from_root(temp.path().join("NEXUS"))?;
    let core = NexusCore::initialize(paths, Arc::new(NoopEventSink)).await?;

    let summary = core
        .run_discovery("real_validation", Some("battlenet"))
        .await?;
    let outcome = summary
        .providers
        .iter()
        .find(|p| p.provider_id == "battlenet")
        .ok_or("missing battlenet outcome")?;

    println!(
        "PHASE2E_BATTLENET detected={} discovered={} duration_ms={} err={:?}",
        outcome.client_detected, outcome.discovered_count, outcome.duration_ms, outcome.error
    );
    assert!(
        outcome.client_detected,
        "Battle.net client should be detected"
    );
    assert!(
        outcome.error.is_none(),
        "Battle.net discovery returned error"
    );
    assert!(
        outcome.discovered_count >= 1,
        "expected at least World of Warcraft"
    );

    let providers = core.list_providers().await?;
    let bnet = providers
        .iter()
        .find(|p| p.id == "battlenet")
        .ok_or("missing battlenet status")?;
    println!(
        "BATTLENET_STATUS version={:?} exe={:?} installed={} total={} source={:?}",
        bnet.client_version,
        bnet.client_exe_path,
        bnet.installed_games_count,
        bnet.total_games_count,
        bnet.detection_source
    );
    assert!(bnet.client_exe_path.is_some());

    let games = core
        .list_games(&LibraryFilter {
            provider_id: Some("battlenet".into()),
            ..Default::default()
        })
        .await?;
    assert_eq!(games.len(), 1, "expected 1 canonical Battle.net game");

    let detail = core.get_game_detail(games[0].id).await?;
    println!(
        "BATTLENET_GAME title=\"{}\" editions={:?} size={:?} last_played={:?}",
        detail.canonical_title,
        detail.editions,
        detail.installations.first().and_then(|i| i.size_bytes),
        detail.last_played_at
    );
    assert_eq!(detail.canonical_title, "World of Warcraft");
    assert!(
        detail.editions.iter().any(|e| e.edition_code == "wowf"),
        "expected wowf flavor persisted in game_editions"
    );
    let inst = detail
        .installations
        .first()
        .ok_or("missing WoW installation")?;
    assert_eq!(inst.install_state, InstallState::Installed);
    assert!(
        inst.size_bytes.unwrap_or(0) > 0,
        "expected real disk size for WoW"
    );
    assert_eq!(
        inst.launch_targets.first().map(|t| t.target_value.as_str()),
        Some("battlenet://WoW")
    );

    // Idempotency check: rescanning Battle.net must not duplicate game or editions
    let _ = core
        .run_discovery("real_validation", Some("battlenet"))
        .await?;
    let games_after = core
        .list_games(&LibraryFilter {
            provider_id: Some("battlenet".into()),
            ..Default::default()
        })
        .await?;
    assert_eq!(games_after.len(), 1);
    let detail_after = core.get_game_detail(games_after[0].id).await?;
    assert_eq!(detail_after.editions.len(), detail.editions.len());

    Ok(())
}
