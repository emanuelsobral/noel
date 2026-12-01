use std::sync::Arc;

use nexus_core::{NexusCore, NexusPaths, NoopEventSink};
use nexus_domain::LibraryFilter;
use tempfile::TempDir;

/// End-to-end Phase 2D verification on the real local Windows machine (100% read-only).
/// Run explicitly with: `cargo test -p nexus-core --test integration_phase2d -- --ignored --nocapture`
#[tokio::test]
#[ignore = "Reads real local Windows EA App, Ubisoft Connect, Rockstar Games Launcher, and Steam installations"]
async fn validates_real_phase2d_providers_and_cross_launcher_dependencies()
-> Result<(), Box<dyn std::error::Error>> {
    let temp = TempDir::new()?;
    let paths = NexusPaths::from_root(temp.path().join("NEXUS"))?;
    let core = NexusCore::initialize(paths, Arc::new(NoopEventSink)).await?;

    // Discover Steam + Phase 2D publisher launchers in a clean isolated DB
    for prov in ["steam", "ea", "ubisoft", "rockstar"] {
        let summary = core.run_discovery("real_validation", Some(prov)).await?;
        let outcome = summary
            .providers
            .iter()
            .find(|p| p.provider_id == prov)
            .ok_or("missing provider outcome")?;
        println!(
            "PHASE2D_PROVIDER id={} detected={} discovered={} duration_ms={} err={:?}",
            outcome.provider_id,
            outcome.client_detected,
            outcome.discovered_count,
            outcome.duration_ms,
            outcome.error
        );
        assert!(outcome.error.is_none(), "provider {prov} returned error");
    }

    let providers = core.list_providers().await?;
    for id in ["ea", "ubisoft", "rockstar"] {
        let p = providers
            .iter()
            .find(|v| v.id == id)
            .ok_or("missing provider status")?;
        println!(
            "PROVIDER_STATUS id={} detected={} version={:?} exe={:?} total={} installed={} source={:?}",
            p.id,
            p.client_detected,
            p.client_version,
            p.client_exe_path,
            p.total_games_count,
            p.installed_games_count,
            p.detection_source
        );
        assert!(
            p.client_detected,
            "expected {id} client to be detected on real machine"
        );
        assert!(p.client_exe_path.is_some(), "expected {id} exe_path");
    }

    let ea_status = providers
        .iter()
        .find(|v| v.id == "ea")
        .ok_or("missing ea")?;
    let ubi_status = providers
        .iter()
        .find(|v| v.id == "ubisoft")
        .ok_or("missing ubisoft")?;
    assert!(
        ea_status.total_games_count >= 30,
        "expected EA owned library from local cache (>= 30), got {}",
        ea_status.total_games_count
    );
    assert!(
        ubi_status.total_games_count >= 35,
        "expected Ubisoft owned library from native configurations (>= 35), got {}",
        ubi_status.total_games_count
    );

    // Verify cross-launcher dependencies were detected and persisted without duplicating Steam games
    let all_games = core.list_games(&LibraryFilter::default()).await?;
    let mut found_division2_ubi = false;
    let mut found_gta_rockstar = false;

    for card in &all_games {
        let detail = core.get_game_detail(card.id).await?;
        for inst in &detail.installations {
            for dep in &inst.launcher_dependencies {
                println!(
                    "CROSS_DEP game=\"{}\" owner={} requires={} detected={} notes={:?}",
                    detail.canonical_title,
                    inst.provider_id,
                    dep.required_provider_id,
                    dep.client_detected,
                    dep.notes
                );
                if detail
                    .canonical_title
                    .to_ascii_lowercase()
                    .contains("division 2")
                    && dep.required_provider_id == "ubisoft"
                {
                    found_division2_ubi = true;
                }
                if detail
                    .canonical_title
                    .to_ascii_lowercase()
                    .contains("san andreas")
                    && dep.required_provider_id == "rockstar"
                {
                    found_gta_rockstar = true;
                }
            }
        }
    }

    assert!(
        found_division2_ubi,
        "expected The Division 2 to persist Ubisoft Connect cross-dependency"
    );
    assert!(
        found_gta_rockstar,
        "expected GTA San Andreas DE to persist Rockstar Games Launcher cross-dependency"
    );

    // Verify zero duplicate entries for The Division 2 or GTA San Andreas DE
    let div2_count = all_games
        .iter()
        .filter(|g| {
            g.canonical_title
                .to_ascii_lowercase()
                .contains("division 2")
        })
        .count();
    let gta_count = all_games
        .iter()
        .filter(|g| {
            g.canonical_title
                .to_ascii_lowercase()
                .contains("san andreas")
        })
        .count();
    assert_eq!(div2_count, 1, "The Division 2 must not be duplicated");
    assert_eq!(gta_count, 1, "GTA San Andreas DE must not be duplicated");

    Ok(())
}
