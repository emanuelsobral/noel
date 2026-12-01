use std::sync::Arc;

use nexus_core::{NexusCore, NexusPaths, NoopEventSink};
use nexus_domain::{InstallState, LaunchTargetKind, LibraryFilter};
use tempfile::TempDir;

/// End-to-end Phase 2F verification on the real local Windows machine (100% read-only;
/// NEVER modifies WindowsApps ACLs or GamingServices).
/// Run explicitly with: `cargo test -p nexus-core --test integration_phase2f -- --ignored --nocapture`
#[tokio::test]
#[ignore = "Reads real local Windows Xbox / GamingServices / XboxGames / Galaxy xboxone cache"]
async fn validates_real_phase2f_xbox_installed_and_full_library()
-> Result<(), Box<dyn std::error::Error>> {
    let temp = TempDir::new()?;
    let paths = NexusPaths::from_root(temp.path().join("NEXUS"))?;
    let core = NexusCore::initialize(paths, Arc::new(NoopEventSink)).await?;

    let summary = core.run_discovery("real_validation", Some("xbox")).await?;
    let outcome = summary
        .providers
        .iter()
        .find(|p| p.provider_id == "xbox")
        .ok_or("missing xbox outcome")?;

    println!(
        "PHASE2F_XBOX detected={} discovered={} duration_ms={} err={:?}",
        outcome.client_detected, outcome.discovered_count, outcome.duration_ms, outcome.error
    );
    assert!(
        outcome.client_detected,
        "Xbox / GamingServices should be detected"
    );
    assert!(outcome.error.is_none(), "Xbox discovery returned error");

    let providers = core.list_providers().await?;
    let xbox = providers
        .iter()
        .find(|p| p.id == "xbox")
        .ok_or("missing xbox status")?;
    println!(
        "XBOX_STATUS version={:?} installed={} total={} source={:?}",
        xbox.client_version,
        xbox.installed_games_count,
        xbox.total_games_count,
        xbox.detection_source
    );
    assert!(
        xbox.installed_games_count >= 1,
        "expected at least 1 installed Xbox game (Minecraft Launcher)"
    );
    assert!(
        xbox.total_games_count >= 10 && xbox.total_games_count < 40,
        "expected owned Xbox library (separated from former Game Pass), got {}",
        xbox.total_games_count
    );

    let owned_xbox = core
        .list_games(&LibraryFilter {
            provider_id: Some("xbox".into()),
            ..Default::default()
        })
        .await?;
    println!("XBOX_OWNED count={}:", owned_xbox.len());
    for g in &owned_xbox {
        println!(
            "  [OWNED] {} (installed={}, former_sub={})",
            g.canonical_title, g.is_installed, g.is_former_subscription
        );
        assert!(
            !g.is_former_subscription,
            "owned Xbox filter must not include former Game Pass games"
        );
    }
    assert_eq!(owned_xbox.len() as i64, xbox.total_games_count);

    let former_gamepass = core
        .list_games(&LibraryFilter {
            provider_id: Some("xbox".into()),
            former_subscription_only: true,
            ..Default::default()
        })
        .await?;
    println!("XBOX_FORMER_GAMEPASS count={}", former_gamepass.len());
    for g in former_gamepass.iter().take(8) {
        println!(
            "  [EX-GAMEPASS] {} (playtime={}s, former_sub={})",
            g.canonical_title, g.total_playtime_seconds, g.is_former_subscription
        );
    }
    assert!(
        former_gamepass.len() >= 40,
        "expected separated former Game Pass history (>= 40), got {}",
        former_gamepass.len()
    );
    assert!(
        former_gamepass.iter().all(|g| g.is_former_subscription),
        "all former Game Pass entries should be flagged as is_former_subscription"
    );

    let installed = core
        .list_games(&LibraryFilter {
            provider_id: Some("xbox".into()),
            installed_only: true,
            ..Default::default()
        })
        .await?;
    assert!(
        !installed.is_empty(),
        "expected installed Xbox games in library"
    );

    let mc = installed
        .iter()
        .find(|g| g.canonical_title.to_ascii_lowercase().contains("minecraft"))
        .ok_or("expected Minecraft Launcher installed in C:\\XboxGames")?;
    let detail = core.get_game_detail(mc.id).await?;
    let inst = detail
        .installations
        .first()
        .ok_or("missing Minecraft Launcher installation")?;
    println!(
        "XBOX_INSTALLED title=\"{}\" path=\"{}\" size={:?} target={:?}",
        detail.canonical_title,
        inst.install_path,
        inst.size_bytes,
        inst.launch_targets
            .first()
            .map(|t| (&t.target_kind, &t.target_value))
    );
    assert_eq!(inst.install_state, InstallState::Installed);
    assert!(inst.size_bytes.unwrap_or(0) > 0);
    assert_eq!(
        inst.launch_targets.first().map(|t| t.target_kind),
        Some(LaunchTargetKind::WinrtAumid)
    );

    // Idempotency check
    let _ = core.run_discovery("real_validation", Some("xbox")).await?;
    let providers_after = core.list_providers().await?;
    let xbox_after = providers_after
        .iter()
        .find(|p| p.id == "xbox")
        .ok_or("missing xbox after rescan")?;
    assert_eq!(xbox_after.total_games_count, xbox.total_games_count);
    assert_eq!(xbox_after.installed_games_count, xbox.installed_games_count);

    Ok(())
}
