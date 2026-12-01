use std::collections::HashSet;

use chrono::{DateTime, Utc};
use nexus_domain::{
    DiscoveredInstallation, DiscoveredLaunchTarget, EntitlementType, GameKind, InstallState,
    LaunchTargetKind, normalize_dedup_title, validate_launcher_uri,
};
use serde::Deserialize;

use crate::CoreError;

const MAX_BATTLENET_JSON_BYTES: usize = 5 * 1024 * 1024;

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BattleNetGamesAndSubs {
    #[serde(default)]
    game_accounts: Vec<BattleNetGameAccount>,
    #[serde(default)]
    classic_games: Vec<BattleNetClassicGame>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BattleNetGameAccount {
    #[serde(default)]
    title_id: Option<u64>,
    #[serde(default)]
    localized_game_name: Option<String>,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    program: Option<String>,
    #[serde(default)]
    game_account_status: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    last_played_date_millis: Option<i64>,
    #[serde(default)]
    is_trial: Option<bool>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BattleNetClassicGame {
    #[serde(default)]
    title_id: Option<u64>,
    #[serde(default)]
    localized_game_name: Option<String>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    game_name: Option<String>,
}

/// Maps well-known Blizzard `titleId` values to the canonical Battle.net `external_id` and
/// `battlenet://<code/>` URI code used by `BattlenetProvider` so installed and cloud-imported
/// games merge deterministically without duplicates.
fn map_battlenet_title_id(title_id: u64) -> Option<(&'static str, &'static str)> {
    match title_id {
        // World of Warcraft (Retail / Classic / Era share canonical `wow`)
        5730135 | 5730136 | 21297 => Some(("wow", "WoW")),
        // Diablo III
        17459 => Some(("d3", "D3")),
        // Diablo II: Resurrected
        5198665 | 4613485 => Some(("osi", "OSI")),
        // Diablo IV
        4613486 => Some(("fenris", "Fenris")),
        // Diablo Immortal
        5198666 => Some(("anbs", "ANBS")),
        // Overwatch / Overwatch 2
        5272175 => Some(("pro", "Pro")),
        // Hearthstone
        1465140039 => Some(("wtcg", "WTCG")),
        // StarCraft II
        21298 => Some(("s2", "S2")),
        // StarCraft: Remastered
        1146311730 => Some(("s1", "S1")),
        // Heroes of the Storm
        1214607983 => Some(("hero", "Hero")),
        // Warcraft III: Reforged
        22323 | 1464615514 => Some(("w3", "W3")),
        // Call of Duty: Black Ops 4
        1447645266 => Some(("viper", "VIPR")),
        // Call of Duty: Modern Warfare (2019)
        1329875278 => Some(("odin", "ODIN")),
        // Call of Duty: Black Ops Cold War
        1514493267 => Some(("zeus", "ZEUS")),
        // Call of Duty: Vanguard
        1179603525 => Some(("fore", "FORE")),
        // Call of Duty (HQ / MWII / MWIII / BO6)
        1096107859 => Some(("auks", "AUKS")),
        // Crash Bandicoot 4: It's About Time
        1464615513 => Some(("wlby", "WLBY")),
        // Blizzard Arcade Collection
        1381257812 => Some(("rtro", "RTRO")),
        // Avowed / Doom / other modern Battle.net titles use numeric fallback
        _ => None,
    }
}

fn map_program_code(program: &str) -> Option<(&'static str, &'static str)> {
    match program.trim().to_ascii_lowercase().as_str() {
        "wow" | "wow_classic" | "wow_classic_era" => Some(("wow", "WoW")),
        "d3" => Some(("d3", "D3")),
        "osi" | "d2r" => Some(("osi", "OSI")),
        "fenris" | "d4" => Some(("fenris", "Fenris")),
        "pro" | "prometheus" | "ow" => Some(("pro", "Pro")),
        "wtcg" | "hs" => Some(("wtcg", "WTCG")),
        "s2" | "sc2" => Some(("s2", "S2")),
        "s1" | "scr" => Some(("s1", "S1")),
        "hero" | "hots" => Some(("hero", "Hero")),
        "w3" => Some(("w3", "W3")),
        "viper" => Some(("viper", "VIPR")),
        "odin" => Some(("odin", "ODIN")),
        "zeus" => Some(("zeus", "ZEUS")),
        "fore" => Some(("fore", "FORE")),
        "auks" => Some(("auks", "AUKS")),
        "wlby" => Some(("wlby", "WLBY")),
        "rtro" => Some(("rtro", "RTRO")),
        _ => None,
    }
}

fn infer_mapping_from_title(title: &str) -> Option<(&'static str, &'static str)> {
    let lower = title.to_ascii_lowercase();
    if lower.contains("world of warcraft") {
        return Some(("wow", "WoW"));
    }
    if lower.contains("diablo iv") || lower.contains("diablo 4") {
        return Some(("fenris", "Fenris"));
    }
    if lower.contains("diablo ii: resurrected") || lower.contains("diablo 2: resurrected") {
        return Some(("osi", "OSI"));
    }
    if lower.contains("diablo iii") || lower.contains("diablo 3") {
        return Some(("d3", "D3"));
    }
    if lower.contains("overwatch") {
        return Some(("pro", "Pro"));
    }
    if lower.contains("hearthstone") {
        return Some(("wtcg", "WTCG"));
    }
    if lower.contains("starcraft ii") || lower.contains("starcraft 2") {
        return Some(("s2", "S2"));
    }
    if lower.contains("starcraft") {
        return Some(("s1", "S1"));
    }
    if lower.contains("heroes of the storm") {
        return Some(("hero", "Hero"));
    }
    if lower.contains("warcraft iii") || lower.contains("warcraft 3") {
        return Some(("w3", "W3"));
    }
    if lower.contains("crash bandicoot") {
        return Some(("wlby", "WLBY"));
    }
    None
}

/// Parses the JSON payload returned by Blizzard's `https://account.battle.net/api/games-and-subs`
/// into deduplicated, owned Battle.net `DiscoveredInstallation` records (never stores cookies or
/// session identifiers).
pub fn parse_battlenet_games_and_subs_json(
    raw_json: &str,
) -> Result<Vec<DiscoveredInstallation>, CoreError> {
    let trimmed = raw_json.trim();
    if trimmed.is_empty() {
        return Err(CoreError::Config("JSON da conta Battle.net vazio.".into()));
    }
    if trimmed.len() > MAX_BATTLENET_JSON_BYTES {
        return Err(CoreError::Config(
            "Payload JSON Battle.net excede o limite seguro de 5 MB.".into(),
        ));
    }

    let parsed: BattleNetGamesAndSubs = serde_json::from_str(trimmed).map_err(|_| {
        CoreError::Config(
            "JSON Battle.net inválido. Certifique-se de que o login em account.battle.net foi concluído."
                .into(),
        )
    })?;

    let mut results: Vec<DiscoveredInstallation> = Vec::new();
    let mut seen_ext_ids: HashSet<String> = HashSet::new();
    let mut seen_titles: HashSet<String> = HashSet::new();

    for acc in parsed.game_accounts {
        let status = acc
            .game_account_status
            .as_deref()
            .or(acc.status.as_deref())
            .unwrap_or("Good");
        let status_lower = status.to_ascii_lowercase();
        if status_lower.contains("banned") || status_lower.contains("suspended") {
            continue;
        }
        if acc.is_trial == Some(true) || status_lower == "trial" {
            continue;
        }

        let Some(title) = acc
            .localized_game_name
            .as_deref()
            .or(acc.name.as_deref())
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_string)
        else {
            continue;
        };

        // Ignore PTR / Beta / Test Realm entries so the library stays clean
        let lower_title = title.to_ascii_lowercase();
        if lower_title.contains("public test")
            || lower_title.contains("ptr")
            || lower_title.ends_with(" beta")
        {
            continue;
        }

        let mapped = acc
            .title_id
            .and_then(map_battlenet_title_id)
            .or_else(|| acc.program.as_deref().and_then(map_program_code))
            .or_else(|| infer_mapping_from_title(&title));

        let (external_id, launch_code) = match mapped {
            Some((ext, code)) => (ext.to_string(), Some(code.to_string())),
            None => {
                let fallback_id = acc
                    .title_id
                    .map(|id| format!("bnet-{id}"))
                    .unwrap_or_else(|| format!("bnet-{}", normalize_dedup_title(&title)));
                (fallback_id, None)
            }
        };

        let last_played_at = acc
            .last_played_date_millis
            .filter(|&ms| ms > 0)
            .and_then(DateTime::<Utc>::from_timestamp_millis);

        let norm_title = normalize_dedup_title(&title);

        // Merge multiple sub-accounts of the same game (e.g. WoW1 + WoW2) keeping the most recent last_played_at
        if let Some(existing) = results.iter_mut().find(|r| {
            r.external_id.eq_ignore_ascii_case(&external_id)
                || normalize_dedup_title(&r.title) == norm_title
        }) {
            if let Some(lp) = last_played_at
                && existing.last_played_at.is_none_or(|prev| lp > prev)
            {
                existing.last_played_at = Some(lp);
            }
            continue;
        }

        if !seen_ext_ids.insert(external_id.to_ascii_lowercase()) || !seen_titles.insert(norm_title)
        {
            continue;
        }

        let launch_uri = launch_code
            .as_deref()
            .and_then(|code| validate_launcher_uri(&format!("battlenet://{code}")).ok())
            .unwrap_or_else(|| "battlenet://".into());

        results.push(DiscoveredInstallation {
            provider_id: "battlenet".into(),
            external_id: external_id.clone(),
            title,
            game_kind: GameKind::LauncherDependent,
            commercial_origin: Some("battlenet".into()),
            entitlement_type: EntitlementType::OwnedPermanent,
            install_path: String::new(),
            volume_root: None,
            size_bytes: None,
            install_state: InstallState::Uninstalled,
            discovery_source: "battlenet_account_games_and_subs".into(),
            cover_local_path: None,
            banner_local_path: None,
            icon_local_path: None,
            description: None,
            developer: Some("Blizzard Entertainment".into()),
            publisher: Some("Blizzard Entertainment".into()),
            release_date: None,
            genres: vec![],
            playtime_seconds: None,
            cross_platform_aliases: vec![],
            last_played_at,
            launch_target: DiscoveredLaunchTarget {
                target_kind: LaunchTargetKind::ProtocolUri,
                target_value: launch_uri,
                working_dir: None,
                allowed_args: vec![],
                monitor_process_name: None,
            },
            source_metadata_json: serde_json::json!({
                "title_id": acc.title_id,
                "product_code": launch_code,
                "source": "battlenet_games_and_subs",
            })
            .to_string(),
        });
    }

    for classic in parsed.classic_games {
        let Some(title) = classic
            .localized_game_name
            .as_deref()
            .or(classic.title.as_deref())
            .or(classic.game_name.as_deref())
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_string)
        else {
            continue;
        };

        let norm_title = normalize_dedup_title(&title);
        let mapped = classic
            .title_id
            .and_then(map_battlenet_title_id)
            .or_else(|| infer_mapping_from_title(&title));
        let (external_id, launch_code) = match mapped {
            Some((ext, code)) => (ext.to_string(), Some(code.to_string())),
            None => (
                classic
                    .title_id
                    .map(|id| format!("bnet-classic-{id}"))
                    .unwrap_or_else(|| format!("bnet-classic-{norm_title}")),
                None,
            ),
        };

        if !seen_ext_ids.insert(external_id.to_ascii_lowercase()) || !seen_titles.insert(norm_title)
        {
            continue;
        }

        let launch_uri = launch_code
            .as_deref()
            .and_then(|code| validate_launcher_uri(&format!("battlenet://{code}")).ok())
            .unwrap_or_else(|| "battlenet://".into());

        results.push(DiscoveredInstallation {
            provider_id: "battlenet".into(),
            external_id,
            title,
            game_kind: GameKind::LauncherDependent,
            commercial_origin: Some("battlenet".into()),
            entitlement_type: EntitlementType::OwnedPermanent,
            install_path: String::new(),
            volume_root: None,
            size_bytes: None,
            install_state: InstallState::Uninstalled,
            discovery_source: "battlenet_account_classic_games".into(),
            cover_local_path: None,
            banner_local_path: None,
            icon_local_path: None,
            description: None,
            developer: Some("Blizzard Entertainment".into()),
            publisher: Some("Blizzard Entertainment".into()),
            release_date: None,
            genres: vec![],
            playtime_seconds: None,
            cross_platform_aliases: vec![],
            last_played_at: None,
            launch_target: DiscoveredLaunchTarget {
                target_kind: LaunchTargetKind::ProtocolUri,
                target_value: launch_uri,
                working_dir: None,
                allowed_args: vec![],
                monitor_process_name: None,
            },
            source_metadata_json: serde_json::json!({
                "title_id": classic.title_id,
                "classic": true,
                "source": "battlenet_games_and_subs",
            })
            .to_string(),
        });
    }

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_battlenet_games_and_subs_deduplicating_wow_and_filtering_trials_and_ptr()
    -> Result<(), Box<dyn std::error::Error>> {
        let sample = r#"{
            "gameAccounts": [
                {
                    "titleId": 5730135,
                    "localizedGameName": "World of Warcraft",
                    "gameAccountStatus": "Good",
                    "lastPlayedDateMillis": 1730000000000
                },
                {
                    "titleId": 5730135,
                    "localizedGameName": "World of Warcraft",
                    "gameAccountStatus": "Good",
                    "lastPlayedDateMillis": 1731000000000
                },
                {
                    "titleId": 4613486,
                    "localizedGameName": "Diablo IV",
                    "gameAccountStatus": "Good",
                    "lastPlayedDateMillis": null
                },
                {
                    "titleId": 5272175,
                    "localizedGameName": "Overwatch 2",
                    "gameAccountStatus": "Good"
                },
                {
                    "titleId": 9999999,
                    "localizedGameName": "World of Warcraft Public Test Realm (PTR)",
                    "gameAccountStatus": "Good"
                },
                {
                    "titleId": 8888888,
                    "localizedGameName": "Diablo III Trial",
                    "gameAccountStatus": "Trial",
                    "isTrial": true
                }
            ],
            "classicGames": [
                {
                    "titleId": 1111,
                    "localizedGameName": "Diablo II (2000)"
                }
            ]
        }"#;

        let games = parse_battlenet_games_and_subs_json(sample)?;
        assert_eq!(games.len(), 4);

        let wow = games
            .iter()
            .find(|g| g.external_id == "wow")
            .ok_or("wow missing")?;
        assert_eq!(wow.launch_target.target_value, "battlenet://WoW");
        assert_eq!(
            wow.last_played_at,
            DateTime::<Utc>::from_timestamp_millis(1731000000000)
        );

        let d4 = games
            .iter()
            .find(|g| g.external_id == "fenris")
            .ok_or("Diablo IV missing")?;
        assert_eq!(d4.title, "Diablo IV");
        assert_eq!(d4.launch_target.target_value, "battlenet://Fenris");

        let ow = games
            .iter()
            .find(|g| g.external_id == "pro")
            .ok_or("Overwatch 2 missing")?;
        assert_eq!(ow.launch_target.target_value, "battlenet://Pro");

        assert!(games.iter().any(|g| g.title == "Diablo II (2000)"));
        Ok(())
    }
}
