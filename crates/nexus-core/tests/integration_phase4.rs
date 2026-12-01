use std::sync::Arc;

use nexus_core::{NexusCore, NexusPaths, NoopEventSink};
use tempfile::TempDir;

/// Real-machine read-only validation for Phase 4:
/// 1. Runs discovery into an isolated temporary SQLite database.
/// 2. Imports real offline achievements from `%PROGRAMDATA%\GOG.com\Galaxy\storage\galaxy-2.0.db`.
/// 3. Computes `get_achievements_overview` and `get_gamer_statistics` and verifies honesty invariants.
#[tokio::test]
#[ignore = "Requires real local Windows gaming environment with galaxy-2.0.db"]
async fn real_machine_phase4_achievements_and_statistics() -> Result<(), Box<dyn std::error::Error>>
{
    let tmp = TempDir::new()?;
    let paths = NexusPaths::from_root(tmp.path().to_path_buf())?;
    let core = NexusCore::initialize(paths, Arc::new(NoopEventSink)).await?;

    let discovery = core.run_discovery("real_validation_phase4", None).await?;
    println!(
        "Discovery: {} games discovered in {} ms",
        discovery.total_discovered, discovery.duration_ms
    );

    let ach_sync = core.sync_local_achievements().await?;
    println!(
        "Galaxy local achievements sync: {} achievements across {} games ({} unlocked) | warning={:?}",
        ach_sync.achievements_upserted,
        ach_sync.games_synced,
        ach_sync.unlocked_found,
        ach_sync.warning
    );

    let overview = core.get_achievements_overview(None).await?;
    println!(
        "Achievements overview: {} games, {}/{} unlocked, {} perfect (100%), {} rare (<=10%), {} recent",
        overview.games_with_achievements,
        overview.unlocked_achievements,
        overview.total_achievements,
        overview.perfect_games_count,
        overview.rare_unlocked_count,
        overview.recent_unlocked.len()
    );
    for item in overview.by_game.iter().take(8) {
        println!(
            "  - {} [{}]: {}/{} ({:.1}%)",
            item.canonical_title,
            item.provider_id,
            item.unlocked_count,
            item.total_count,
            item.completion_percent
        );
    }

    let stats = core.get_gamer_statistics().await?;
    println!(
        "Gamer statistics: {} owned, {} installed, {} played, {:.1}h total playtime, {} platforms, {} backlog buckets",
        stats.total_owned_games,
        stats.installed_games,
        stats.played_games_count,
        (stats.total_playtime_seconds as f64) / 3600.0,
        stats.platform_breakdown.len(),
        stats.backlog_breakdown.len()
    );
    for top in stats.top_played_games.iter().take(5) {
        println!(
            "  * Top played: {} = {:.1}h (official={:.1}h, nexus={:.1}h)",
            top.canonical_title,
            (top.total_playtime_seconds as f64) / 3600.0,
            (top.official_playtime_seconds as f64) / 3600.0,
            (top.nexus_tracked_seconds as f64) / 3600.0
        );
    }

    assert!(stats.total_owned_games > 0);
    assert!(ach_sync.achievements_upserted > 0);
    assert!(overview.games_with_achievements > 0);
    assert!(overview.total_achievements > 0);
    Ok(())
}

/// Synchronizes ALL achievements (GOG Galaxy local cache + ALL Steam games via Steam Web API)
/// directly into the user's live NEXUS database (`%LOCALAPPDATA%\NEXUS\data\nexus.db`).
#[tokio::test]
#[ignore = "Runs full live achievement sync against user's local NEXUS database"]
async fn sync_all_live_achievements_now() -> Result<(), Box<dyn std::error::Error>> {
    let paths = NexusPaths::resolve_default()?;
    let core = NexusCore::initialize(paths, Arc::new(NoopEventSink)).await?;

    let summary = core.sync_all_achievements().await?;
    println!(
        "FULL LIVE ACHIEVEMENT SYNC DONE: games_synced={}, achievements_upserted={}, unlocked_found={}, warning={:?}",
        summary.games_synced,
        summary.achievements_upserted,
        summary.unlocked_found,
        summary.warning
    );

    let overview = core.get_achievements_overview(None).await?;
    println!(
        "LIVE OVERVIEW NOW: games_with_achievements={}, unlocked={}/{}, perfect_games={}, rare_unlocked={}",
        overview.games_with_achievements,
        overview.unlocked_achievements,
        overview.total_achievements,
        overview.perfect_games_count,
        overview.rare_unlocked_count
    );
    Ok(())
}
