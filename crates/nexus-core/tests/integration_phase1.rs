use std::sync::Arc;
use std::time::Instant;

use nexus_core::{NexusCore, NexusPaths, NoopEventSink};
use nexus_database::NexusDatabase;
use nexus_domain::{BacklogStatus, LibraryFilter, ManualGameInput, UpdateGameUserData};
use nexus_providers::{ManualProvider, ProviderRegistry, SteamProvider};
use tempfile::TempDir;
use tokio_util::sync::CancellationToken;

#[tokio::test]
async fn end_to_end_discovery_manual_game_and_idempotency() -> Result<(), Box<dyn std::error::Error>>
{
    let temp = TempDir::new()?;
    let steam_root = temp.path().join("Steam");
    let lib2 = temp.path().join("SteamLibD");
    std::fs::create_dir_all(steam_root.join("steamapps").join("common").join("Terraria"))?;
    std::fs::create_dir_all(lib2.join("steamapps").join("common").join("Palworld"))?;
    std::fs::write(steam_root.join("steam.exe"), b"")?;

    let root_esc = steam_root.to_string_lossy().replace('\\', "\\\\");
    let lib2_esc = lib2.to_string_lossy().replace('\\', "\\\\");
    std::fs::write(
        steam_root.join("steamapps").join("libraryfolders.vdf"),
        format!(
            r#""libraryfolders" {{ "0" {{ "path" "{root_esc}" }} "1" {{ "path" "{lib2_esc}" }} }}"#
        ),
    )?;
    std::fs::write(
        steam_root.join("steamapps").join("appmanifest_105600.acf"),
        r#""AppState" { "appid" "105600" "name" "Terraria" "StateFlags" "4" "installdir" "Terraria" "SizeOnDisk" "812345678" }"#,
    )?;
    std::fs::write(
        lib2.join("steamapps").join("appmanifest_1623730.acf"),
        r#""AppState" { "appid" "1623730" "name" "Palworld" "StateFlags" "4" "installdir" "Palworld" "SizeOnDisk" "39800000000" }"#,
    )?;

    let db = NexusDatabase::connect_in_memory().await?;
    let mut registry = ProviderRegistry::new();
    registry.register(Arc::new(SteamProvider::with_root_for_tests(steam_root)));
    registry.register(Arc::new(ManualProvider::new()));

    let engine = nexus_core::discovery::DiscoveryEngine::new(
        db.clone(),
        Arc::new(registry),
        Arc::new(NoopEventSink),
    );

    // Run discovery twice to prove idempotency
    let run1 = engine
        .run_discovery("test", None, CancellationToken::new())
        .await?;
    assert_eq!(run1.total_discovered, 2);

    let games_after_first = db.list_games(&LibraryFilter::default()).await?;
    assert_eq!(games_after_first.len(), 2);

    // Edit user metadata on Terraria
    let terraria = games_after_first
        .iter()
        .find(|g| g.canonical_title == "Terraria")
        .ok_or("Terraria not found")?;
    db.update_game_user_data(
        terraria.id,
        &UpdateGameUserData {
            backlog_status: Some(BacklogStatus::Completed),
            is_favorite: Some(true),
            personal_notes: Some("Modo Master finalizado".into()),
            ..Default::default()
        },
    )
    .await?;

    let run2 = engine
        .run_discovery("test", None, CancellationToken::new())
        .await?;
    assert_eq!(run2.total_discovered, 2);

    let games_after_second = db.list_games(&LibraryFilter::default()).await?;
    assert_eq!(games_after_second.len(), 2);

    let terraria_detail = db.get_game_detail(terraria.id).await?;
    assert!(terraria_detail.is_favorite);
    assert_eq!(terraria_detail.backlog_status, BacklogStatus::Completed);
    assert_eq!(
        terraria_detail.personal_notes.as_deref(),
        Some("Modo Master finalizado")
    );

    // Add a manual game and confirm persistence + FTS5 search
    let manual_exe = temp.path().join("IndieGame.exe");
    std::fs::write(&manual_exe, b"MZ")?;
    let manual_inst = ManualProvider::build_manual_installation(&ManualGameInput {
        title: "Celeste Portátil".into(),
        executable_path: manual_exe.to_string_lossy().to_string(),
        working_dir: None,
        args: vec![],
        origin_label: Some("itch.io".into()),
        monitor_process_name: None,
    })?;
    db.upsert_discovered_installation(&manual_inst).await?;

    let fts_hits = db
        .list_games(&LibraryFilter {
            search: Some("Celeste".into()),
            ..Default::default()
        })
        .await?;
    assert_eq!(fts_hits.len(), 1);
    assert_eq!(fts_hits[0].canonical_title, "Celeste Portátil");
    Ok(())
}

/// Read-only validation against the real local Steam libraries on this Windows machine.
/// Writes exclusively to an isolated TempDir SQLite database.
#[tokio::test]
#[ignore = "real_machine_validation"]
async fn validates_real_local_steam_discovery_and_fts5_benchmark()
-> Result<(), Box<dyn std::error::Error>> {
    let temp = TempDir::new()?;
    let paths = NexusPaths::from_root(temp.path().join("NEXUS_TEST"))?;
    let core = NexusCore::initialize(paths, Arc::new(NoopEventSink)).await?;

    let t0 = Instant::now();
    let summary = core.run_discovery("real_validation", Some("steam")).await?;
    let disc_ms = t0.elapsed().as_millis();

    let all_games = core.list_games(&LibraryFilter::default()).await?;
    let volumes = core.list_volumes().await?;

    let t_search = Instant::now();
    let search_hits = core
        .list_games(&LibraryFilter {
            search: Some("Terraria".into()),
            ..Default::default()
        })
        .await?;
    let search_us = t_search.elapsed().as_micros();

    let with_cover = all_games
        .iter()
        .filter(|g| g.cover_cache_path.is_some())
        .count();
    let with_banner = all_games
        .iter()
        .filter(|g| g.banner_cache_path.is_some())
        .count();

    println!(
        "REAL_STEAM_VALIDATION: discovered={} total_db={} with_cover={} with_banner={} volumes={:?} discovery_ms={} search_us={} terraria_hits={}",
        summary.total_discovered,
        all_games.len(),
        with_cover,
        with_banner,
        volumes,
        disc_ms,
        search_us,
        search_hits.len()
    );

    assert!(
        all_games.len() >= 30,
        "expected >= 30 real Steam games across H: and D:, got {}",
        all_games.len()
    );
    assert_eq!(
        with_cover,
        all_games.len(),
        "expected every real Steam game to resolve a local cover"
    );
    assert_eq!(
        with_banner,
        all_games.len(),
        "expected every real Steam game to resolve a local banner"
    );
    assert!(volumes.len() >= 2, "expected >= 2 volumes, got {volumes:?}");
    Ok(())
}
