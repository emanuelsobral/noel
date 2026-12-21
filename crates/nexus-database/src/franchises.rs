use std::collections::{HashMap, HashSet};

use nexus_domain::{BacklogStatus, FranchiseShelf, FranchiseSubSeries, GameCardSummary, GameKind};

/// Input item with extra chronological hint (`release_date`) and Steam AppIDs for edition/remake detection.
#[derive(Debug, Clone)]
pub struct FranchiseCandidate {
    pub card: GameCardSummary,
    pub release_date: Option<String>,
    pub steam_app_ids: Vec<String>,
}

/// Matched franchise identity (broad franchise + optional sub-series).
#[derive(Debug, Clone)]
struct FranchiseMatch {
    franchise_name: String,
    sub_series: Option<String>,
}

/// Filters out extras, soundtracks, artbooks, staging/test branches, SDKs, and DLC packs
/// that should never inflate a franchise shelf or create fake 2-item "franchises".
pub fn is_non_game_extra_or_dlc(title: &str) -> bool {
    let lower = clean_symbols(title).to_lowercase();
    const NOISE_MARKERS: &[&str] = &[
        "digital goodies",
        "staging branch",
        "public test",
        "soundtrack",
        "original ost",
        "artbook",
        "art book",
        "dedicated server",
        "mod tools",
        "creation kit",
        "benchmark",
        "bonus content",
        "season pass",
        "expansion pass",
        "upgrade pack",
        "cosmetic pack",
        "starter pack",
        "bounty of blood",
        "guns, love, and tentacles",
        "moxxi's heist",
        "designer's cut",
        "director's cut dlc",
        "deleted scenes",
    ];
    if crate::extras::is_extra(title) || NOISE_MARKERS.iter().any(|m| lower.contains(m)) {
        return true;
    }
    lower.ends_with(" sdk")
        || lower.ends_with(" pts")
        || lower.ends_with(" beta")
        || lower.ends_with(" demo")
        || lower.ends_with(" ost")
}

type FranchiseBucket = (String, Vec<(Option<String>, FranchiseCandidate)>);

/// Builds all clean, ranked `FranchiseShelf` rows, without dropping lower-ranked franchises.
pub fn build_franchise_shelves(candidates: Vec<FranchiseCandidate>) -> Vec<FranchiseShelf> {
    build_registered_shelves(candidates, &HashSet::new())
}

pub(crate) fn build_registered_shelves(
    candidates: Vec<FranchiseCandidate>,
    registered: &HashSet<String>,
) -> Vec<FranchiseShelf> {
    // Map normalized franchise slug -> (display_name, list of (sub_series, candidate))
    let mut grouped: HashMap<String, FranchiseBucket> = HashMap::new();

    for mut cand in candidates {
        if is_non_game_extra_or_dlc(&cand.card.canonical_title) {
            continue;
        }
        let Some(matched) = classify_franchise(&cand.card.canonical_title) else {
            continue;
        };
        let slug = slugify(&matched.franchise_name);
        if slug.len() < 3 {
            continue;
        }
        cand.card.release_year = resolve_release_year(&cand);
        let effective_sub = resolve_sub_series(&cand, matched.sub_series);
        let entry = grouped
            .entry(slug)
            .or_insert_with(|| (matched.franchise_name.clone(), Vec::new()));
        entry.1.push((effective_sub, cand));
    }

    let mut shelves: Vec<FranchiseShelf> = Vec::new();

    for (slug, (display_name, mut items)) in grouped {
        // Must have at least 2 distinct games (not just 2 editions of the exact same title, e.g. Metro Exodus + Enhanced Edition)
        let distinct_bases: HashSet<String> = items
            .iter()
            .map(|(_, c)| strip_edition_suffixes(&c.card.canonical_title))
            .collect();
        if distinct_bases.len() < 2 && !registered.contains(&slug) {
            continue;
        }

        // Sort chronologically / sequentially within the franchise using a strict total-order key
        items.sort_by_cached_key(|(_, c)| chronological_sort_key(c));

        // If a franchise has both an original game and its Remastered/Remake counterpart
        // (e.g. "BioShock" + "BioShock Remastered"), promote the original into "Clássicos".
        let remastered_bases: HashSet<String> = items
            .iter()
            .filter(|(sub, _)| sub.as_deref() == Some("Remakes / Remasters"))
            .map(|(_, c)| strip_edition_suffixes(&c.card.canonical_title))
            .collect();
        if !remastered_bases.is_empty() {
            for (sub_opt, cand) in &mut items {
                let is_special = matches!(
                    sub_opt.as_deref(),
                    Some("Emuladores")
                        | Some("Recomps")
                        | Some("Remakes / Remasters")
                        | Some("Clássicos")
                );
                if !is_special
                    && remastered_bases
                        .contains(&strip_edition_suffixes(&cand.card.canonical_title))
                {
                    *sub_opt = Some("Clássicos".to_string());
                }
            }
        }

        // If some items in this franchise have a special sub-series (e.g. Emuladores, Recomps,
        // Remakes / Remasters, Clássicos) and others have None, place the uncategorized regular
        // entries into "Série Principal" so every game belongs to a sub-series pill.
        let has_named_sub = items.iter().any(|(s, _)| s.is_some());
        let mut sub_map: HashMap<String, Vec<FranchiseCandidate>> = HashMap::new();
        for (sub_opt, cand) in &items {
            if let Some(sub_name) = sub_opt {
                sub_map
                    .entry(sub_name.clone())
                    .or_default()
                    .push(cand.clone());
            } else if has_named_sub {
                sub_map
                    .entry("Série Principal".to_string())
                    .or_default()
                    .push(cand.clone());
            }
        }

        let single_is_special = sub_map.len() == 1
            && sub_map.keys().next().is_some_and(|k| {
                matches!(
                    k.as_str(),
                    "Emuladores" | "Recomps" | "Remakes / Remasters" | "Clássicos"
                )
            });

        let sub_series: Vec<FranchiseSubSeries> = if sub_map.len() >= 2 || single_is_special {
            let mut list: Vec<(i64, usize, FranchiseSubSeries)> = sub_map
                .into_iter()
                .map(|(sub_name, mut sub_items)| {
                    sub_items.sort_by_cached_key(chronological_sort_key);
                    let pt: i64 = sub_items
                        .iter()
                        .map(|c| c.card.total_playtime_seconds)
                        .sum();
                    let cnt = sub_items.len();
                    let games = sub_items.into_iter().map(|c| c.card).collect();
                    (
                        pt,
                        cnt,
                        FranchiseSubSeries {
                            name: sub_name,
                            games,
                        },
                    )
                })
                .collect();
            // Primary sub-series first (most playtime, then most games, then alphabetical)
            list.sort_by(|a, b| {
                b.0.cmp(&a.0)
                    .then_with(|| b.1.cmp(&a.1))
                    .then_with(|| a.2.name.cmp(&b.2.name))
            });
            list.into_iter().map(|(_, _, s)| s).collect()
        } else {
            Vec::new()
        };

        let games: Vec<GameCardSummary> = items.into_iter().map(|(_, c)| c.card).collect();
        let games_count = games.len();
        let installed_count = games.iter().filter(|g| g.is_installed).count();
        let completed_count = games
            .iter()
            .filter(|g| {
                matches!(
                    g.backlog_status,
                    BacklogStatus::Completed | BacklogStatus::Completed100
                )
            })
            .count();
        let total_playtime_seconds: i64 = games.iter().map(|g| g.total_playtime_seconds).sum();

        shelves.push(FranchiseShelf {
            id: slug,
            name: display_name,
            games_count,
            installed_count,
            completed_count,
            total_playtime_seconds,
            sub_series,
            games,
        });
    }

    // Rank shelves for the Home row: playtime + installed activity + size of saga
    shelves.sort_by(|a, b| {
        let score_a = shelf_relevance_score(a);
        let score_b = shelf_relevance_score(b);
        score_b
            .cmp(&score_a)
            .then_with(|| b.games_count.cmp(&a.games_count))
            .then_with(|| a.name.cmp(&b.name))
    });

    shelves
}

pub(crate) fn shelf_relevance_score(s: &FranchiseShelf) -> i64 {
    let playtime_hours = s.total_playtime_seconds / 3600;
    let installed_bonus = (s.installed_count as i64) * 25;
    let completed_bonus = (s.completed_count as i64) * 15;
    let size_bonus = (s.games_count as i64).min(10) * 5;
    let has_retro_or_recomp = s.games.iter().any(|g| {
        matches!(
            g.primary_provider_id.as_deref(),
            Some("recomps") | Some("classics")
        ) || g.game_kind == GameKind::Emulated
    });
    let retro_bonus = if has_retro_or_recomp { 45 } else { 0 };
    playtime_hours * 10 + installed_bonus + completed_bonus + size_bonus + retro_bonus
}

/// Resolves the sub-series bucket for a game across ALL franchises, giving priority to
/// Emuladores, Recomps, Remakes / Remasters, and Clássicos before franchise-specific sub-series.
fn resolve_sub_series(cand: &FranchiseCandidate, base_sub: Option<String>) -> Option<String> {
    let lower = clean_symbols(&cand.card.canonical_title).to_lowercase();
    if cand.card.primary_provider_id.as_deref() == Some("classics")
        || cand.card.game_kind == GameKind::Emulated
    {
        return Some("Emuladores".into());
    }
    if cand.card.primary_provider_id.as_deref() == Some("recomps") || lower.contains("recompiled") {
        return Some("Recomps".into());
    }
    if is_remake_or_remaster_entry(cand) {
        return Some("Remakes / Remasters".into());
    }
    if is_classic_entry(cand) {
        return Some("Clássicos".into());
    }
    base_sub
}

fn is_remake_or_remaster_entry(cand: &FranchiseCandidate) -> bool {
    // Known Steam Remake/Remaster AppIDs whose titles don't explicitly include "Remake"/"Remastered"
    const KNOWN_REMAKE_STEAM_IDS: &[&str] = &[
        "304240",  // Resident Evil (HD Remaster of 2002 Remake)
        "883710",  // Resident Evil 2 (2019 Remake)
        "952060",  // Resident Evil 3 (2020 Remake)
        "2050650", // Resident Evil 4 (2023 Remake)
        "2124490", // Silent Hill 2 (2024 Remake)
        "1693980", // Dead Space (2023 Remake)
        "1030840", // Mafia: Definitive Edition (2020 Remake)
        "2161700", // Persona 3 Reload
        "1462040", // Final Fantasy VII Remake Intergrade
        "2909400", // Final Fantasy VII Rebirth
        "482400",  // System Shock (2023 Remake)
        "1238860", // Destroy All Humans! Remake
        "1546970", // GTA III - The Definitive Edition
        "1546990", // GTA Vice City - The Definitive Edition
        "1547000", // GTA San Andreas - The Definitive Edition
    ];
    if cand
        .steam_app_ids
        .iter()
        .any(|id| KNOWN_REMAKE_STEAM_IDS.contains(&id.as_str()))
    {
        return true;
    }
    let lower = clean_symbols(&cand.card.canonical_title).to_lowercase();
    lower.contains("remake")
        || lower.contains("remastered")
        || lower.contains("hd remaster")
        || lower.contains("hd collection")
        || lower.contains("kiwami")
        || lower.contains("reimagined")
        || lower.contains("persona 3 reload")
        || lower.contains("n. sane trilogy")
        || lower.contains("reignited trilogy")
        || lower.contains("- the definitive edition")
}

fn is_classic_entry(cand: &FranchiseCandidate) -> bool {
    // Known Steam Classic PS1/PS2/PC re-release AppIDs
    const KNOWN_CLASSIC_STEAM_IDS: &[&str] = &[
        "4249110", // Resident Evil 2 (1998)
        "4249120", // Resident Evil 3 Nemesis (1999)
        "254700",  // Resident Evil 4 (2005)
        "12100",   // Grand Theft Auto III
        "12110",   // Grand Theft Auto: Vice City
        "12120",   // Grand Theft Auto: San Andreas
        "224960",  // Tomb Raider I
        "225300",  // Tomb Raider II
        "225320",  // Tomb Raider III
        "224980",  // Tomb Raider: The Last Revelation
        "225000",  // Tomb Raider: Chronicles
        "225020",  // Tomb Raider: The Angel of Darkness
        "39140",   // Final Fantasy VII (2013)
        "3837340", // Final Fantasy VII
    ];
    if cand
        .steam_app_ids
        .iter()
        .any(|id| KNOWN_CLASSIC_STEAM_IDS.contains(&id.as_str()))
    {
        return true;
    }
    let lower = clean_symbols(&cand.card.canonical_title).to_lowercase();
    if lower.contains("classic")
        || lower.contains("(original)")
        || lower.contains("original edition")
    {
        return true;
    }
    // Any game whose resolved release year (DB, title, or local catalog) is <= 2005
    if let Some(y) = cand.card.release_year
        && (1975..=2005).contains(&y)
    {
        return true;
    }
    false
}

/// Strict total-order sort key (mathematically guaranteed transitive; never panics in `slice::sort`).
fn chronological_sort_key(c: &FranchiseCandidate) -> (u8, i32, u32, String) {
    let year = resolve_release_year(c);
    let seq = extract_sequence_number(&c.card.canonical_title);
    match (year, seq) {
        (Some(y), Some(s)) => (0, y, s, c.card.sort_title.clone()),
        (Some(y), None) => (0, y, 0, c.card.sort_title.clone()),
        (None, Some(s)) => (1, s as i32, s, c.card.sort_title.clone()),
        (None, None) => (2, 0, 0, c.card.sort_title.clone()),
    }
}

/// Resolves the best release year for a game:
/// 1. User-edited or store `games.release_date`
/// 2. Parenthetical year in title, e.g. `(1998)`
/// 3. Local curated release-year catalog (for classics, emulators, recomps, and franchises missing store dates)
pub(crate) fn resolve_release_year(c: &FranchiseCandidate) -> Option<i32> {
    if let Some(rd) = c.release_date.as_deref()
        && let Some(prefix) = rd.trim().get(..4)
        && let Ok(y) = prefix.parse::<i32>()
        && (1975..=2035).contains(&y)
    {
        return Some(y);
    }
    if let Some(y) = extract_parenthetical_year(&c.card.canonical_title) {
        return Some(y);
    }
    known_release_year(
        &c.card.canonical_title,
        &c.steam_app_ids,
        c.card.primary_provider_id.as_deref(),
    )
}

fn extract_parenthetical_year(title: &str) -> Option<i32> {
    let bytes = title.as_bytes();
    for i in 0..bytes.len().saturating_sub(5) {
        if bytes[i] == b'('
            && bytes[i + 5] == b')'
            && let Ok(s) = std::str::from_utf8(&bytes[i + 1..i + 5])
            && let Ok(y) = s.parse::<i32>()
            && (1975..=2035).contains(&y)
        {
            return Some(y);
        }
    }
    None
}

/// Local release-year catalog used as a clean fallback when `games.release_date` is absent
/// (especially for emulator ROMs, recomps, and Steam entries without synced store dates).
fn known_release_year(
    title: &str,
    steam_app_ids: &[String],
    provider_id: Option<&str>,
) -> Option<i32> {
    // 1. Exact Steam AppID overrides where the same title had multiple releases
    for id in steam_app_ids {
        let y = match id.as_str() {
            "304240" => Some(2002),  // Resident Evil HD (2002 Remake)
            "339340" => Some(2002),  // Resident Evil 0
            "4249110" => Some(1998), // Resident Evil 2 (1998)
            "883710" => Some(2019),  // Resident Evil 2 Remake
            "4249120" => Some(1999), // Resident Evil 3 Nemesis (1999)
            "952060" => Some(2020),  // Resident Evil 3 Remake
            "254700" => Some(2005),  // Resident Evil 4 (2005)
            "2050650" => Some(2023), // Resident Evil 4 Remake
            "21690" => Some(2009),   // Resident Evil 5
            "221040" => Some(2012),  // Resident Evil 6
            "222480" => Some(2012),  // Resident Evil Revelations
            "287290" => Some(2015),  // Resident Evil Revelations 2
            "418370" => Some(2017),  // Resident Evil 7 Biohazard
            "952070" => Some(2020),  // Resident Evil Resistance
            "1196590" => Some(2021), // Resident Evil Village
            "3764200" => Some(2026), // Resident Evil Requiem
            "2124490" => Some(2024), // Silent Hill 2 Remake
            "1693980" => Some(2023), // Dead Space Remake
            "12100" => Some(2001),   // GTA III
            "12110" => Some(2002),   // GTA Vice City
            "12120" => Some(2004),   // GTA San Andreas
            "12210" => Some(2008),   // GTA IV Complete
            "271590" => Some(2015),  // GTA V Legacy (PC)
            "3240220" => Some(2025), // GTA V Enhanced
            "1546970" | "1546990" | "1547000" => Some(2021), // GTA Definitive Edition Trilogy
            _ => None,
        };
        if y.is_some() {
            return y;
        }
    }

    let lower = clean_symbols(title).to_lowercase();
    let is_retro = matches!(provider_id, Some("classics") | Some("recomps"));

    // 2. Context-aware retro/recomp vs modern PC titles with identical names
    if is_retro {
        if lower == "spider-man" || lower == "spider man" {
            return Some(2000);
        }
        if lower == "spider-man 2" || lower == "spider man 2" {
            return Some(2004);
        }
    }

    // 3. Curated local catalog (more specific patterns first)
    const LOCAL_YEAR_CATALOG: &[(&str, i32)] = &[
        // The Legend of Zelda
        ("ocarina of time", 1998),
        ("majora's mask", 2000),
        ("the wind waker", 2002),
        ("wind waker", 2002),
        ("twilight princess", 2006),
        ("skyward sword", 2011),
        ("breath of the wild", 2017),
        ("tears of the kingdom", 2023),
        // Resident Evil
        ("code - veronica", 2001),
        ("code: veronica", 2001),
        ("code veronica", 2001),
        ("resident evil 0", 2002),
        ("resident evil zero", 2002),
        ("resident evil 5", 2009),
        ("resident evil 6", 2012),
        ("resident evil revelations 2", 2015),
        ("resident evil revelations", 2012),
        ("resident evil 7", 2017),
        ("resident evil resistance", 2020),
        ("resident evil village", 2021),
        ("resident evil requiem", 2026),
        // Metal Gear
        ("the twin snakes", 2004),
        ("metal gear solid 2", 2001),
        ("metal gear solid 3", 2004),
        ("metal gear solid 4", 2008),
        ("peace walker", 2010),
        ("metal gear rising", 2013),
        ("ground zeroes", 2014),
        ("the phantom pain", 2015),
        ("metal gear solid", 1998),
        // Silent Hill
        ("silent hill 1", 1999),
        ("silent hill 3", 2003),
        ("silent hill 4", 2004),
        ("silent hill homecoming", 2008),
        ("silent hill downpour", 2012),
        // Spider-Man (modern)
        ("spider-man remastered", 2018),
        ("miles morales", 2020),
        ("marvel's spider-man 2", 2023),
        // Grand Theft Auto
        ("grand theft auto iii - the definitive", 2021),
        ("vice city - the definitive", 2021),
        ("san andreas - the definitive", 2021),
        ("grand theft auto iii", 2001),
        ("vice city", 2002),
        ("san andreas", 2004),
        ("grand theft auto iv", 2008),
        ("grand theft auto v enhanced", 2025),
        ("grand theft auto v", 2013),
        // Uncharted
        ("uncharted drake collection", 2015),
        ("nathan drake collection", 2015),
        ("legacy of thieves", 2022),
        // Batman
        ("arkham asylum", 2009),
        ("arkham city", 2011),
        ("arkham origins", 2013),
        ("arkham knight", 2015),
        ("the enemy within", 2017),
        ("batman - the telltale", 2016),
        ("lego batman 3", 2014),
        ("lego batman 2", 2012),
        ("lego batman", 2008),
        // Fallout
        ("fallout: new vegas", 2010),
        ("fallout new vegas", 2010),
        ("fallout tactics", 2001),
        ("fallout shelter", 2015),
        ("fallout 76", 2018),
        ("fallout 4", 2015),
        ("fallout 3", 2008),
        ("fallout 2", 1998),
        // The Elder Scrolls
        ("morrowind", 2002),
        ("oblivion", 2006),
        ("skyrim", 2011),
        ("elder scrolls online", 2014),
        // The Witcher
        ("the witcher 3", 2015),
        ("the witcher 2", 2011),
        ("the witcher: enhanced", 2007),
        ("thronebreaker", 2018),
        // Soulsborne
        ("demon's souls", 2009),
        ("dark souls iii", 2016),
        ("dark souls ii", 2014),
        ("dark souls", 2011),
        ("bloodborne", 2015),
        ("sekiro", 2019),
        ("elden ring", 2022),
        // Classic PS1 / PS2 / N64 / GC / Recomp favorites
        ("symphony of the night", 1997),
        ("medievil", 1998),
        ("forbidden memories", 1999),
        ("jackie chan stuntmaster", 2000),
        ("chicken run", 2000),
        ("sheep raider", 2001),
        ("infamous", 2009),
        ("timesplitters rewind", 2025),
        ("super mario 64", 1996),
        ("sonic adventure 2", 2001),
        ("sonic adventure", 1998),
        ("sonic unleashed", 2008),
        ("jak and daxter", 2001),
        ("hollow knight: silksong", 2025),
        ("hollow knight", 2017),
        ("death stranding 2", 2025),
        ("death stranding", 2019),
        ("red dead redemption 2", 2018),
        ("red dead redemption", 2010),
        // Tomb Raider
        ("tomb raider i-iii remastered", 2024),
        ("tomb raider iv-vi remastered", 2025),
        ("tomb raider: the angel of darkness", 2003),
        ("tomb raider: chronicles", 2000),
        ("tomb raider: the last revelation", 1999),
        ("tomb raider iii", 1998),
        ("tomb raider ii", 1997),
        ("tomb raider i", 1996),
        ("tomb raider: legend", 2006),
        ("tomb raider: anniversary", 2007),
        ("tomb raider: underworld", 2008),
        ("rise of the tomb raider", 2015),
        ("shadow of the tomb raider", 2018),
        // BioShock
        ("bioshock infinite", 2013),
        ("bioshock 2 remastered", 2016),
        ("bioshock 2", 2010),
        ("bioshock remastered", 2016),
        ("bioshock", 2007),
        // Counter-Strike & Half-Life
        ("counter-strike: condition zero", 2004),
        ("counter-strike: source", 2004),
        ("counter-strike 2", 2023),
        ("counter-strike", 2000),
        ("half-life 2", 2004),
        ("half-life", 1998),
        // DOOM & Quake
        ("doom eternal", 2020),
        ("doom (2016)", 2016),
        ("doom 3: bfg", 2012),
        ("doom 3", 2004),
        ("quake live", 2010),
        ("quake ii", 1997),
        // Final Fantasy
        ("final fantasy vii remake", 2020),
        ("final fantasy vii rebirth", 2024),
        ("final fantasy vii", 1997),
        ("final fantasy x/x-2", 2013),
        ("final fantasy xii", 2017),
        ("final fantasy xvi", 2023),
        // Dead Space
        ("dead space 2", 2011),
        ("dead space 3", 2013),
    ];

    for (needle, year) in LOCAL_YEAR_CATALOG {
        if lower.contains(needle) {
            return Some(*year);
        }
    }
    None
}

fn extract_sequence_number(title: &str) -> Option<u32> {
    let cleaned = clean_symbols(title);
    // Strip parenthetical years so "(2005)" isn't mistaken for sequel 2005
    let no_parens = strip_parenthetical_years(&cleaned);
    let tokens: Vec<&str> = no_parens
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| !t.is_empty())
        .collect();

    for (idx, tok) in tokens.iter().enumerate() {
        // Skip first token if it's a number like "7 Days to Die" or "20XX"
        if idx == 0 {
            continue;
        }
        if let Ok(n) = tok.parse::<u32>()
            && n <= 20
        {
            return Some(n);
        }
        if let Some(r) = parse_roman_numeral(tok) {
            return Some(r);
        }
    }
    None
}

fn parse_roman_numeral(tok: &str) -> Option<u32> {
    match tok.to_ascii_uppercase().as_str() {
        "I" => Some(1),
        "II" => Some(2),
        "III" => Some(3),
        "IV" => Some(4),
        "V" => Some(5),
        "VI" => Some(6),
        "VII" => Some(7),
        "VIII" => Some(8),
        "IX" => Some(9),
        "X" => Some(10),
        "XI" => Some(11),
        "XII" => Some(12),
        "XIII" => Some(13),
        "XIV" => Some(14),
        "XV" => Some(15),
        "XVI" => Some(16),
        "XVII" => Some(17),
        "XVIII" => Some(18),
        "XIX" => Some(19),
        "XX" => Some(20),
        _ => None,
    }
}

/// Classifies a game title into its canonical franchise (+ optional sub-series),
/// falling back to clean automatic normalized-prefix grouping for unlisted series.
fn classify_franchise(title: &str) -> Option<FranchiseMatch> {
    let cleaned = clean_symbols(title);
    let lower = cleaned.to_lowercase();

    // =========================================================================
    // LAYER 1 — Canonical Franchise & Sub-Series Map (75+ major sagas)
    // Handles prefix changes (Tomb Raider / Rise / Shadow, The Forest / Sons of
    // the Forest, Yakuza / Like a Dragon, Middle-earth) & clean sub-series.
    // =========================================================================

    // --- Batman (with Arkham / Telltale / LEGO sub-series) ---
    if lower.contains("batman") {
        let sub = if lower.contains("arkham") {
            Some("Arkham".into())
        } else if lower.contains("telltale") {
            Some("Telltale".into())
        } else if lower.contains("lego") {
            Some("LEGO".into())
        } else {
            Some("Outros".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "Batman".into(),
            sub_series: sub,
        });
    }

    // --- Tomb Raider (Survivor Trilogy vs Classics) ---
    if lower.contains("tomb raider") || lower.starts_with("lara croft") {
        let sub = if lower.contains("rise of the tomb raider")
            || lower.contains("shadow of the tomb raider")
            || lower.trim() == "tomb raider"
            || lower.contains("tomb raider (2013)")
            || lower.contains("tomb raider goty")
        {
            Some("Trilogia Survivor".into())
        } else {
            Some("Clássicos & Spin-offs".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "Tomb Raider".into(),
            sub_series: sub,
        });
    }

    // --- Tom Clancy's (The Division / Rainbow Six / Ghost Recon / Splinter Cell) ---
    if lower.contains("the division") {
        return Some(FranchiseMatch {
            franchise_name: "Tom Clancy's".into(),
            sub_series: Some("The Division".into()),
        });
    }
    if lower.contains("rainbow six") {
        return Some(FranchiseMatch {
            franchise_name: "Tom Clancy's".into(),
            sub_series: Some("Rainbow Six".into()),
        });
    }
    if lower.contains("ghost recon") {
        return Some(FranchiseMatch {
            franchise_name: "Tom Clancy's".into(),
            sub_series: Some("Ghost Recon".into()),
        });
    }
    if lower.contains("splinter cell") {
        return Some(FranchiseMatch {
            franchise_name: "Tom Clancy's".into(),
            sub_series: Some("Splinter Cell".into()),
        });
    }

    // --- Star Wars (Jedi / Battlefront / KOTOR / LEGO / Outros) ---
    if lower.contains("star wars") {
        let sub = if lower.contains("jedi") {
            Some("Star Wars Jedi".into())
        } else if lower.contains("battlefront") {
            Some("Battlefront".into())
        } else if lower.contains("knights of the old republic") || lower.contains("kotor") {
            Some("Old Republic".into())
        } else if lower.contains("lego") {
            Some("LEGO Star Wars".into())
        } else {
            Some("Outros".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "Star Wars".into(),
            sub_series: sub,
        });
    }

    // --- Mega Man (Clássico / X / Zero / Battle Network) ---
    if lower.starts_with("mega man") || lower.starts_with("megaman") {
        let sub = if lower.contains("mega man x") || lower.contains("megaman x") {
            Some("Mega Man X".into())
        } else if lower.contains("zero") || lower.contains("zx") {
            Some("Zero / ZX".into())
        } else if lower.contains("battle network") {
            Some("Battle Network".into())
        } else {
            Some("Clássico".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "Mega Man".into(),
            sub_series: sub,
        });
    }

    // --- Resident Evil / Biohazard (Principais & Remakes vs Spin-offs) ---
    if lower.starts_with("resident evil") || lower.starts_with("biohazard") {
        let sub = if lower.contains("revelations")
            || lower.contains("code: veronica")
            || lower.contains("code veronica")
            || lower.contains("outbreak")
            || lower.contains("resistance")
            || lower.contains("re:verse")
            || lower.contains("umbrella")
        {
            Some("Spin-offs".into())
        } else {
            Some("Série Principal".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "Resident Evil".into(),
            sub_series: sub,
        });
    }

    // --- The Forest / Sons of the Forest ---
    if lower == "the forest" || lower.contains("sons of the forest") {
        return Some(FranchiseMatch {
            franchise_name: "The Forest".into(),
            sub_series: None,
        });
    }

    // --- Yakuza / Like a Dragon / Judgment ---
    if lower.starts_with("yakuza")
        || lower.starts_with("like a dragon")
        || lower == "judgment"
        || lower == "lost judgment"
    {
        let sub = if lower.contains("judgment") {
            Some("Judgment".into())
        } else if lower.starts_with("like a dragon") || lower.contains("like a dragon") {
            Some("Like a Dragon".into())
        } else {
            Some("Yakuza".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "Yakuza / Like a Dragon".into(),
            sub_series: sub,
        });
    }

    // --- Middle-earth (Shadow of Mordor / Shadow of War) ---
    if lower.contains("shadow of mordor") || lower.contains("shadow of war") {
        return Some(FranchiseMatch {
            franchise_name: "Middle-earth".into(),
            sub_series: None,
        });
    }

    // --- Metal Gear (Solid vs Rising / Outros) ---
    if lower.starts_with("metal gear") {
        let sub = if lower.contains("rising") {
            Some("Rising".into())
        } else if lower.contains("solid") {
            Some("Metal Gear Solid".into())
        } else {
            Some("Clássicos".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "Metal Gear".into(),
            sub_series: sub,
        });
    }

    // --- The Witcher (Trilogia vs Spin-offs) ---
    if lower.starts_with("the witcher") || lower.starts_with("thronebreaker") || lower == "gwent" {
        let sub = if lower.contains("gwent") || lower.contains("thronebreaker") {
            Some("Spin-offs".into())
        } else {
            Some("Trilogia Principal".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "The Witcher".into(),
            sub_series: sub,
        });
    }

    // --- Warhammer (40,000 vs Fantasy / Total War) ---
    if lower.contains("warhammer") {
        let sub = if lower.contains("40,000") || lower.contains("40000") || lower.contains("40k") {
            Some("Warhammer 40,000".into())
        } else if lower.contains("total war") {
            Some("Total War: Warhammer".into())
        } else {
            Some("Warhammer Fantasy".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "Warhammer".into(),
            sub_series: sub,
        });
    }

    // --- Forza (Horizon vs Motorsport) ---
    if lower.starts_with("forza ") {
        let sub = if lower.contains("horizon") {
            Some("Horizon".into())
        } else if lower.contains("motorsport") {
            Some("Motorsport".into())
        } else {
            None
        };
        return Some(FranchiseMatch {
            franchise_name: "Forza".into(),
            sub_series: sub,
        });
    }

    // --- Borderlands (Principais vs Tales / Tiny Tina) ---
    if lower.contains("borderlands") || lower.contains("tiny tina") {
        let sub = if lower.contains("tales from") || lower.contains("tiny tina") {
            Some("Spin-offs".into())
        } else {
            Some("Série Principal".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "Borderlands".into(),
            sub_series: sub,
        });
    }

    // --- Fallout (Principais vs Spin-offs) ---
    if lower.starts_with("fallout") {
        let sub = if lower.contains("new vegas")
            || lower.contains("76")
            || lower.contains("tactics")
            || lower.contains("shelter")
        {
            Some("Spin-offs".into())
        } else {
            Some("Série Principal".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "Fallout".into(),
            sub_series: sub,
        });
    }

    // --- Grand Theft Auto (Série Principal vs The Definitive Edition) ---
    if lower.starts_with("grand theft auto") || lower.starts_with("gta ") {
        let sub = if lower.contains("definitive edition") {
            Some("The Definitive Edition".into())
        } else {
            Some("Série Principal".into())
        };
        return Some(FranchiseMatch {
            franchise_name: "Grand Theft Auto".into(),
            sub_series: sub,
        });
    }

    // --- Simple Canonical Prefix/Contains Table (60+ major franchises) ---
    const CANONICAL_RULES: &[(&str, &str)] = &[
        ("the elder scrolls", "The Elder Scrolls"),
        ("final fantasy", "Final Fantasy"),
        ("hollow knight", "Hollow Knight"),
        ("dark souls", "Dark Souls"),
        ("armored core", "Armored Core"),
        ("red dead", "Red Dead"),
        ("god of war", "God of War"),
        ("spider-man", "Spider-Man"),
        ("the last of us", "The Last of Us"),
        ("uncharted", "Uncharted"),
        ("horizon zero dawn", "Horizon"),
        ("horizon forbidden west", "Horizon"),
        ("death stranding", "Death Stranding"),
        ("assassin's creed", "Assassin's Creed"),
        ("far cry", "Far Cry"),
        ("watch dogs", "Watch Dogs"),
        ("prince of persia", "Prince of Persia"),
        ("rayman", "Rayman"),
        ("bioshock", "BioShock"),
        ("metro 2033", "Metro"),
        ("metro: last light", "Metro"),
        ("metro last light", "Metro"),
        ("metro exodus", "Metro"),
        ("half-life", "Half-Life"),
        ("portal", "Portal"),
        ("counter-strike", "Counter-Strike"),
        ("left 4 dead", "Left 4 Dead"),
        ("team fortress", "Team Fortress"),
        ("max payne", "Max Payne"),
        ("mafia", "Mafia"),
        ("deus ex", "Deus Ex"),
        ("hitman", "Hitman"),
        ("dishonored", "Dishonored"),
        ("doom", "DOOM"),
        ("wolfenstein", "Wolfenstein"),
        ("quake", "Quake"),
        ("the evil within", "The Evil Within"),
        ("silent hill", "Silent Hill"),
        ("castlevania", "Castlevania"),
        ("devil may cry", "Devil May Cry"),
        ("monster hunter", "Monster Hunter"),
        ("street fighter", "Street Fighter"),
        ("tekken", "Tekken"),
        ("mortal kombat", "Mortal Kombat"),
        ("injustice", "Injustice"),
        ("persona ", "Persona"),
        ("shin megami tensei", "Shin Megami Tensei"),
        ("dragon quest", "Dragon Quest"),
        ("kingdom hearts", "Kingdom Hearts"),
        ("nier", "NieR"),
        ("halo", "Halo"),
        ("gears of war", "Gears of War"),
        ("gears 5", "Gears of War"),
        ("gears tactics", "Gears of War"),
        ("age of empires", "Age of Empires"),
        ("civilization", "Sid Meier's Civilization"),
        ("total war", "Total War"),
        ("diablo", "Diablo"),
        ("world of warcraft", "Warcraft"),
        ("warcraft", "Warcraft"),
        ("starcraft", "StarCraft"),
        ("mass effect", "Mass Effect"),
        ("dragon age", "Dragon Age"),
        ("dead space", "Dead Space"),
        ("battlefield", "Battlefield"),
        ("need for speed", "Need for Speed"),
        ("mirror's edge", "Mirror's Edge"),
        ("crysis", "Crysis"),
        ("call of duty", "Call of Duty"),
        ("crash bandicoot", "Crash Bandicoot"),
        ("spyro", "Spyro"),
        ("sonic ", "Sonic the Hedgehog"),
        ("super mario", "Super Mario"),
        ("the legend of zelda", "The Legend of Zelda"),
        ("metroid", "Metroid"),
        ("pokémon", "Pokémon"),
        ("pokemon", "Pokémon"),
        ("donkey kong", "Donkey Kong"),
        ("ori and the", "Ori"),
        ("subnautica", "Subnautica"),
        ("dying light", "Dying Light"),
        ("dead island", "Dead Island"),
        ("dead rising", "Dead Rising"),
        ("life is strange", "Life is Strange"),
        ("the walking dead", "The Walking Dead"),
        ("alan wake", "Alan Wake"),
        ("a plague tale", "A Plague Tale"),
        ("little nightmares", "Little Nightmares"),
        ("amnesia", "Amnesia"),
        ("outlast", "Outlast"),
        ("blasphemous", "Blasphemous"),
        ("hades", "Hades"),
        ("risk of rain", "Risk of Rain"),
        ("hotline miami", "Hotline Miami"),
        ("psychonauts", "Psychonauts"),
        ("baldur's gate", "Baldur's Gate"),
        ("divinity:", "Divinity"),
        ("pillars of eternity", "Pillars of Eternity"),
        ("pathfinder:", "Pathfinder"),
        ("path of exile", "Path of Exile"),
        ("remnant", "Remnant"),
        ("s.t.a.l.k.e.r.", "S.T.A.L.K.E.R."),
        ("xcom", "XCOM"),
        ("arma ", "Arma"),
        ("arma:", "Arma"),
        ("payday", "PAYDAY"),
        ("killing floor", "Killing Floor"),
        ("sniper elite", "Sniper Elite"),
        ("just cause", "Just Cause"),
        ("saints row", "Saints Row"),
        ("darksiders", "Darksiders"),
        ("bayonetta", "Bayonetta"),
        ("ninja gaiden", "Ninja Gaiden"),
        ("nioh", "Nioh"),
        ("legacy of kain", "Legacy of Kain"),
        ("f.e.a.r.", "F.E.A.R."),
        ("overcooked", "Overcooked"),
        ("the binding of isaac", "The Binding of Isaac"),
        ("graveyard keeper", "Graveyard Keeper"),
        ("kingdom come: deliverance", "Kingdom Come: Deliverance"),
        ("mount & blade", "Mount & Blade"),
        ("frostpunk", "Frostpunk"),
        ("cities: skylines", "Cities: Skylines"),
        ("tropico", "Tropico"),
        ("anno ", "Anno"),
        ("company of heroes", "Company of Heroes"),
        ("call of juarez", "Call of Juarez"),
        ("bloons td", "Bloons TD"),
        ("destiny", "Destiny"),
        ("shadowrun", "Shadowrun"),
        ("torchlight", "Torchlight"),
        ("trine", "Trine"),
        ("guacamelee", "Guacamelee!"),
        ("katamari", "Katamari"),
        ("ace attorney", "Ace Attorney"),
        ("danganronpa", "Danganronpa"),
        ("zero escape", "Zero Escape"),
        ("xenoblade", "Xenoblade Chronicles"),
        ("fire emblem", "Fire Emblem"),
        ("bayonetta", "Bayonetta"),
        ("tales of ", "Tales of"),
    ];

    for (needle, canonical) in CANONICAL_RULES {
        if matches_canonical_rule(&lower, needle) {
            return Some(FranchiseMatch {
                franchise_name: (*canonical).to_string(),
                sub_series: None,
            });
        }
    }

    // =========================================================================
    // LAYER 2 — Automatic Normalized Prefix Fallback (for all other series)
    // =========================================================================
    let auto_base = extract_auto_franchise_base(&cleaned);
    if auto_base.len() >= 4 {
        Some(FranchiseMatch {
            franchise_name: auto_base,
            sub_series: None,
        })
    } else {
        None
    }
}

fn matches_canonical_rule(lower_title: &str, needle: &str) -> bool {
    // Rules ending with space or colon match prefix or word-boundary cleanly
    if needle.ends_with(' ') || needle.ends_with(':') {
        return lower_title.starts_with(needle) || lower_title.contains(&format!(" {needle}"));
    }
    if let Some(rest) = lower_title.strip_prefix(needle) {
        return rest.is_empty()
            || !rest
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_alphanumeric());
    }
    // Also check word-bounded contains for cases like "Marvel's Spider-Man" or "Sid Meier's Civilization"
    if let Some(pos) = lower_title.find(needle) {
        let before_ok = pos == 0
            || !lower_title[..pos]
                .chars()
                .next_back()
                .is_some_and(|c| c.is_ascii_alphanumeric());
        let after_pos = pos + needle.len();
        let after_ok = after_pos == lower_title.len()
            || !lower_title[after_pos..]
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_alphanumeric());
        return before_ok && after_ok;
    }
    false
}

fn extract_auto_franchise_base(cleaned: &str) -> String {
    let no_parens = strip_parenthetical_years(cleaned);
    // Split at subtitle separators (`:`, `—`, `–`, ` - `)
    let head = no_parens
        .split([':', '—', '–'])
        .next()
        .unwrap_or(&no_parens)
        .split(" - ")
        .next()
        .unwrap_or(&no_parens)
        .trim();

    // Strip trailing sequel numbers / roman numerals / "Part X" / common edition tokens
    let mut words: Vec<&str> = head.split_whitespace().collect();
    while words.len() > 1 {
        let Some(&last) = words.last() else {
            break;
        };
        let last_lower = last.to_ascii_lowercase();
        let is_seq_num = last.parse::<u32>().is_ok_and(|n| n <= 20);
        let is_roman = parse_roman_numeral(last).is_some();
        let is_edition = matches!(
            last_lower.as_str(),
            "remastered"
                | "definitive"
                | "enhanced"
                | "special"
                | "edition"
                | "goty"
                | "classic"
                | "legacy"
                | "complete"
                | "ultimate"
                | "reloaded"
                | "part"
                | "episode"
                | "chapter"
        );
        if is_seq_num || is_roman || is_edition {
            words.pop();
        } else {
            break;
        }
    }
    words.join(" ")
}

fn strip_edition_suffixes(title: &str) -> String {
    let cleaned = clean_symbols(title).to_lowercase();
    let no_parens = strip_parenthetical_years(&cleaned);
    let mut s = no_parens.trim().to_string();
    for suffix in [
        " - enhanced edition",
        " enhanced edition",
        " - definitive edition",
        " definitive edition",
        " - game of the year edition",
        " game of the year edition",
        " goty edition",
        " goty",
        " - remastered",
        " remastered",
        " - complete edition",
        " complete edition",
        " - special edition",
        " special edition",
        " - director's cut",
        " director's cut",
        " deluxe edition",
        " legacy",
    ] {
        if let Some(stripped) = s.strip_suffix(suffix) {
            s = stripped.trim().to_string();
        }
    }
    s
}

fn clean_symbols(input: &str) -> String {
    input
        .chars()
        .filter(|&c| !matches!(c, '™' | '®' | '©'))
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn strip_parenthetical_years(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '(' && i + 5 < chars.len() && chars[i + 5] == ')' {
            let mid: String = chars[i + 1..i + 5].iter().collect();
            if mid.parse::<i32>().is_ok_and(|y| (1975..=2035).contains(&y)) {
                i += 6;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn slugify(name: &str) -> String {
    name.to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .split('-')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-")
}

#[cfg(test)]
mod tests {
    use nexus_domain::{GameKind, InstallState};
    use uuid::Uuid;

    use super::*;

    fn cand(title: &str, playtime_hrs: i64, year: Option<&str>) -> FranchiseCandidate {
        FranchiseCandidate {
            card: GameCardSummary {
                id: Uuid::new_v4(),
                canonical_title: title.into(),
                sort_title: title.to_lowercase(),
                game_kind: GameKind::LauncherDependent,
                backlog_status: BacklogStatus::NeverPlayed,
                is_favorite: false,
                is_pinned: false,
                is_hidden: false,
                primary_provider_id: Some("steam".into()),
                provider_ids: vec!["steam".into()],
                is_installed: false,
                install_state: InstallState::Uninstalled,
                size_bytes: None,
                volume_root: None,
                cover_cache_path: None,
                banner_cache_path: None,
                logo_cache_path: None,
                icon_cache_path: None,
                total_playtime_seconds: playtime_hrs * 3600,
                last_played_at: None,
                is_former_subscription: false,
                system_name: None,
                emulator_id: None,
                emulator_name: None,
                disc_count: 1,
                achievement_unlocked: None,
                achievement_total: None,
                release_year: None,
            },
            release_date: year.map(str::to_string),
            steam_app_ids: Vec::new(),
        }
    }

    #[test]
    fn groups_batman_with_arkham_and_telltale_subseries() {
        let shelves = build_franchise_shelves(vec![
            cand("Batman: Arkham Knight", 56, Some("2015-06-23")),
            cand("Batman: Arkham Asylum GOTY Edition", 18, Some("2009-08-25")),
            cand("Batman: Arkham City GOTY", 67, Some("2011-10-18")),
            cand("Batman: The Telltale Series", 4, Some("2016-08-02")),
        ]);
        assert_eq!(shelves.len(), 1);
        let batman = &shelves[0];
        assert_eq!(batman.name, "Batman");
        assert_eq!(batman.games_count, 4);
        assert_eq!(batman.sub_series.len(), 2);
        assert_eq!(batman.sub_series[0].name, "Arkham");
        assert_eq!(batman.sub_series[0].games.len(), 3);
        assert_eq!(
            batman.sub_series[0].games[0].canonical_title,
            "Batman: Arkham Asylum GOTY Edition"
        );
        assert_eq!(batman.sub_series[1].name, "Telltale");
    }

    #[test]
    fn groups_changing_prefix_sequels_and_roman_xvi() {
        let shelves = build_franchise_shelves(vec![
            cand("Tomb Raider (2013)", 23, Some("2013-03-05")),
            cand("Rise of the Tomb Raider", 15, Some("2015-11-10")),
            cand("Shadow of the Tomb Raider", 12, Some("2018-09-14")),
            cand("Tomb Raider II", 2, Some("1997-11-18")),
            cand("The Forest", 20, Some("2018-04-30")),
            cand("Sons Of The Forest", 10, Some("2024-02-22")),
            cand(
                "FINAL FANTASY VII REMAKE INTERGRADE",
                40,
                Some("2020-04-10"),
            ),
            cand("FINAL FANTASY XVI", 20, Some("2023-06-22")),
        ]);
        let names: Vec<&str> = shelves.iter().map(|s| s.name.as_str()).collect();
        assert!(names.contains(&"Tomb Raider"));
        assert!(names.contains(&"The Forest"));
        assert!(names.contains(&"Final Fantasy"));

        let tr = shelves
            .iter()
            .find(|s| s.name == "Tomb Raider")
            .ok_or("missing Tomb Raider");
        assert!(tr.is_ok());
        if let Ok(tr) = tr {
            assert_eq!(tr.games_count, 4);
            assert_eq!(tr.sub_series.len(), 2);
        }
    }

    #[test]
    fn filters_out_digital_goodies_staging_branches_and_single_game_editions() {
        let shelves = build_franchise_shelves(vec![
            cand("Cyberpunk 2077", 200, Some("2020-12-10")),
            cand("Cyberpunk 2077 Digital Goodies", 0, None),
            cand("Rust", 25, Some("2018-02-08")),
            cand("Rust - Staging Branch", 0, None),
            cand("Metro Exodus", 14, Some("2019-02-15")),
            cand("Metro Exodus Enhanced Edition", 1, Some("2021-05-06")),
        ]);
        assert!(shelves.is_empty());
    }

    #[test]
    fn splits_gta_into_main_series_and_definitive_edition() {
        let shelves = build_franchise_shelves(vec![
            cand("Grand Theft Auto III", 5, Some("2001-10-22")),
            cand(
                "Grand Theft Auto III - The Definitive Edition",
                2,
                Some("2021-11-11"),
            ),
            cand("Grand Theft Auto: San Andreas", 40, Some("2004-10-26")),
            cand(
                "Grand Theft Auto: San Andreas - The Definitive Edition",
                3,
                Some("2021-11-11"),
            ),
            cand("Grand Theft Auto V Legacy", 120, Some("2015-04-14")),
        ]);
        assert_eq!(shelves.len(), 1);
        assert_eq!(shelves[0].name, "Grand Theft Auto");
        assert_eq!(shelves[0].games_count, 5);
        assert_eq!(shelves[0].sub_series.len(), 3);
        let sub_names: Vec<&str> = shelves[0]
            .sub_series
            .iter()
            .map(|s| s.name.as_str())
            .collect();
        assert!(sub_names.contains(&"Clássicos"));
        assert!(sub_names.contains(&"Remakes / Remasters"));
        assert!(sub_names.contains(&"Série Principal"));
    }

    #[test]
    fn splits_remakes_classics_emulators_and_recomps_ordered_by_release_year() {
        let mut re2_remake = cand("Resident Evil 2", 20, None);
        re2_remake.steam_app_ids = vec!["883710".into()];

        let mut re2_classic = cand("Resident Evil 2 (1998)", 5, None);
        re2_classic.steam_app_ids = vec!["4249110".into()];

        let mut re_cvx_emu = cand("Resident Evil - Code - Veronica X", 2, None);
        re_cvx_emu.card.primary_provider_id = Some("classics".into());
        re_cvx_emu.card.game_kind = GameKind::Emulated;

        let re5 = cand("Resident Evil 5", 15, None);

        let mut zelda_tp = cand("The Legend of Zelda: Twilight Princess", 0, None);
        zelda_tp.card.primary_provider_id = Some("recomps".into());
        zelda_tp.card.is_installed = true;

        let mut zelda_ww = cand("The Legend of Zelda: The Wind Waker", 0, None);
        zelda_ww.card.primary_provider_id = Some("recomps".into());
        zelda_ww.card.is_installed = true;

        let bioshock_orig = cand("BioShock", 10, None);
        let bioshock_rem = cand("BioShock Remastered", 5, None);
        let bioshock_inf = cand("BioShock Infinite", 20, None);

        let shelves = build_franchise_shelves(vec![
            re2_remake,
            re2_classic,
            re_cvx_emu,
            re5,
            zelda_tp,
            zelda_ww,
            bioshock_orig,
            bioshock_rem,
            bioshock_inf,
        ]);

        let re = shelves.iter().find(|s| s.name == "Resident Evil");
        assert!(re.is_some());
        if let Some(re) = re {
            let sub_names: Vec<&str> = re.sub_series.iter().map(|s| s.name.as_str()).collect();
            assert!(sub_names.contains(&"Remakes / Remasters"));
            assert!(sub_names.contains(&"Clássicos"));
            assert!(sub_names.contains(&"Emuladores"));
            assert!(sub_names.contains(&"Série Principal"));
            // Chronological order: 1998 -> 2001 -> 2009 -> 2019
            let years: Vec<Option<i32>> = re.games.iter().map(|g| g.release_year).collect();
            assert_eq!(years, vec![Some(1998), Some(2001), Some(2009), Some(2019)]);
        }

        let zelda = shelves.iter().find(|s| s.name == "The Legend of Zelda");
        assert!(zelda.is_some());
        if let Some(zelda) = zelda {
            // Single special sub-series "Recomps" is preserved on the card
            assert_eq!(zelda.sub_series.len(), 1);
            assert_eq!(zelda.sub_series[0].name, "Recomps");
            // Wind Waker (2002) must come before Twilight Princess (2006)
            assert_eq!(
                zelda.games[0].canonical_title,
                "The Legend of Zelda: The Wind Waker"
            );
            assert_eq!(zelda.games[0].release_year, Some(2002));
            assert_eq!(
                zelda.games[1].canonical_title,
                "The Legend of Zelda: Twilight Princess"
            );
            assert_eq!(zelda.games[1].release_year, Some(2006));
        }

        let bio = shelves.iter().find(|s| s.name == "BioShock");
        assert!(bio.is_some());
        if let Some(bio) = bio {
            let sub_names: Vec<&str> = bio.sub_series.iter().map(|s| s.name.as_str()).collect();
            assert!(sub_names.contains(&"Clássicos"));
            assert!(sub_names.contains(&"Remakes / Remasters"));
            assert!(sub_names.contains(&"Série Principal"));
        }
    }

    #[tokio::test]
    async fn dashboard_keeps_franchises_beyond_the_previous_limit()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = crate::NexusDatabase::connect_in_memory().await?;
        let now = chrono::Utc::now().to_rfc3339();
        sqlx::query(
            "INSERT OR IGNORE INTO providers (id, display_name, category, adapter_version, updated_at)
             VALUES ('steam', 'Steam', 'storefront', '1.0.0', ?1)",
        )
        .bind(&now)
        .execute(db.pool())
        .await?;

        let mut games = Vec::new();
        for series in 0..30 {
            for sequel in 1..=2 {
                games.push((format!("FixtureSaga{series:02} {sequel}"), 360_000));
            }
        }
        games.push(("Yakuza Kiwami".to_string(), 0));
        games.push(("Yakuza Kiwami 2".to_string(), 0));

        for (index, (title, playtime)) in games.iter().enumerate() {
            let game_id = Uuid::new_v4().to_string();
            sqlx::query(
                "INSERT INTO games (id, canonical_title, sort_title, game_kind, backlog_status, total_playtime_seconds, data_source, created_at, updated_at)
                 VALUES (?1, ?2, ?2, 'native', 'never_played', ?3, 'real', ?4, ?4)",
            )
            .bind(&game_id)
            .bind(title)
            .bind(playtime)
            .bind(&now)
            .execute(db.pool())
            .await?;
            sqlx::query(
                "INSERT INTO provider_games (id, game_id, provider_id, external_id, raw_title, entitlement_type, grouping_origin, last_seen_at, created_at, updated_at)
                 VALUES (?1, ?2, 'steam', ?3, ?4, 'owned', 'automatic', ?5, ?5, ?5)",
            )
            .bind(Uuid::new_v4().to_string())
            .bind(&game_id)
            .bind((9_000_000 + index).to_string())
            .bind(title)
            .bind(&now)
            .execute(db.pool())
            .await?;
        }

        let summary = db.get_dashboard_summary().await?;
        assert_eq!(summary.franchise_shelves.len(), 31);
        let last = summary
            .franchise_shelves
            .last()
            .ok_or("missing franchise")?;
        assert_eq!(last.name, "Yakuza / Like a Dragon");
        assert_eq!(last.games_count, 2);
        Ok(())
    }

    #[tokio::test]
    async fn hides_legacy_mac_steam_app_ids_by_default_and_respects_preference()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = crate::NexusDatabase::connect_in_memory().await?;
        let now = chrono::Utc::now().to_rfc3339();
        let win_id = Uuid::new_v4().to_string();
        let mac_id = Uuid::new_v4().to_string();

        sqlx::query(
            "INSERT OR IGNORE INTO providers (id, display_name, category, adapter_version, updated_at)
             VALUES ('steam', 'Steam', 'storefront', '1.0.0', ?1)",
        )
        .bind(&now)
        .execute(db.pool())
        .await?;

        for (gid, title, ext_id) in [
            (&win_id, "Grand Theft Auto III", "12100"),
            (&mac_id, "Grand Theft Auto III", "12230"),
        ] {
            sqlx::query(
                "INSERT INTO games (id, canonical_title, sort_title, game_kind, backlog_status, is_favorite, is_pinned, is_hidden, is_removed_from_launcher, total_playtime_seconds, data_source, created_at, updated_at)
                 VALUES (?1, ?2, ?2, 'native', 'never_played', 0, 0, 0, 0, 0, 'real', ?3, ?3)",
            )
            .bind(gid)
            .bind(title)
            .bind(&now)
            .execute(db.pool())
            .await?;

            sqlx::query(
                "INSERT INTO provider_games (id, game_id, provider_id, external_id, raw_title, entitlement_type, grouping_origin, last_seen_at, created_at, updated_at)
                 VALUES (?1, ?2, 'steam', ?3, ?4, 'owned', 'automatic', ?5, ?5, ?5)",
            )
            .bind(Uuid::new_v4().to_string())
            .bind(gid)
            .bind(ext_id)
            .bind(title)
            .bind(&now)
            .execute(db.pool())
            .await?;
        }

        // Default preference is ON -> Mac AppID 12230 is hidden
        let default_games = db
            .list_games(&nexus_domain::LibraryFilter::default())
            .await?;
        assert_eq!(default_games.len(), 1);
        assert_eq!(default_games[0].id.to_string(), win_id);

        // Toggle OFF -> both Windows and Mac AppIDs are visible
        db.set_preference(crate::repository::PREF_HIDE_MAC_ONLY_STEAM_APPS, "false")
            .await?;
        let all_games = db
            .list_games(&nexus_domain::LibraryFilter::default())
            .await?;
        assert_eq!(all_games.len(), 2);

        Ok(())
    }

    #[tokio::test]
    #[ignore = "real_machine_validation"]
    async fn smoke_test_dashboard_summary_on_real_backup() -> Result<(), Box<dyn std::error::Error>>
    {
        let Ok(raw_path) = std::env::var("NEXUS_REAL_DB_TEST_PATH") else {
            return Ok(());
        };
        let backup = std::path::Path::new(&raw_path);
        if !backup.is_file() {
            return Ok(());
        }
        let db = crate::NexusDatabase::connect_file(backup).await?;
        let summary = db.get_dashboard_summary().await?;
        assert!(summary.total_games > 0);
        assert!(!summary.franchise_shelves.is_empty());
        Ok(())
    }
}
