use std::collections::HashMap;

use nexus_domain::GameExtra;
use sqlx::SqlitePool;

use crate::DatabaseError;

fn words(title: &str) -> String {
    title
        .to_lowercase()
        .replace(['™', '®', '©'], "")
        .replace(['(', ')', '[', ']', '-', ':', '–', '—', '_'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn parent(key: &str) -> Option<&str> {
    [
        "public test server",
        "technical test server",
        "public testing server",
        "test servers",
        "server tests",
        "test server",
        "server test",
        "public test realm",
        "public test branch",
        "test branch",
        "staging branch",
        "test build",
        "open test",
        "public test",
        "playtest",
        "dedicated server",
        "original game soundtrack",
        "original motion picture soundtrack",
        "trilha sonora original",
        "trilha sonora",
        "official game soundtrack",
        "original soundtrack",
        "official soundtrack",
        "digital soundtrack",
        "soundtrack",
        "original ost",
        "ost",
        "digital artbook",
        "artbook",
        "digital goodies",
        "mod tools",
        "modding tools",
        "developer tools",
        "level editor",
        "creation kit",
        "benchmark",
        "sdk",
        "pts",
        "technical beta",
        "tech beta",
        "open beta",
        "closed beta",
        "beta",
    ]
    .iter()
    .find_map(|suffix| key.strip_suffix(suffix)?.strip_suffix(' '))
    .filter(|s| !s.is_empty())
}

pub fn is_extra(title: &str) -> bool {
    parent(&words(title)).is_some()
}

#[derive(Default)]
pub struct Extras {
    pub links: HashMap<String, Vec<GameExtra>>,
    pub titles: HashMap<String, String>,
}

impl Extras {
    // Match the provider's own title, never the mutable title of a merged game.
    pub async fn load(pool: &SqlitePool, owner: Option<&str>) -> Result<Self, DatabaseError> {
        type Link = (
            String,
            String,
            String,
            String,
            String,
            String,
            Option<String>,
        );
        let rows: Vec<Link> = sqlx::query_as(
            "SELECT pg.provider_id,pg.raw_title,pg.game_id,pg.id,
                    CASE WHEN instr(g.locked_fields_json,'canonical_title')>0 THEN pg.raw_title
                         ELSE g.canonical_title END,pg.external_id,installed.id
             FROM active_provider_games pg JOIN games g ON g.id=pg.game_id
             LEFT JOIN (SELECT provider_game_id, MIN(id) AS id FROM installations
                 WHERE install_state='installed' GROUP BY provider_game_id) installed ON installed.provider_game_id=pg.id
             WHERE g.is_removed_from_launcher=0 AND g.game_kind!='software'
             AND pg.provider_id IN ('steam','epic','ubisoft','gog','ea','amazon','xbox')
             AND (?1 IS NULL OR (pg.provider_id, lower(substr(ltrim(pg.raw_title, ' ()[]-:–—_™®©'),1,1))) IN (
                 SELECT provider_id, lower(substr(ltrim(raw_title, ' ()[]-:–—_™®©'),1,1))
                 FROM active_provider_games WHERE game_id=?1
             )) ORDER BY pg.id"
        ).bind(owner).fetch_all(pool).await?;
        let mut bases = HashMap::new();
        let mut candidates = Vec::new();
        let mut result = Self::default();
        for (provider, title, game, link, canonical, external, installation) in rows {
            let key = words(&title);
            if let Some(base) = parent(&key) {
                candidates.push((
                    (provider, base.to_owned()),
                    game,
                    link,
                    title,
                    external,
                    installation,
                ));
            } else {
                if title != canonical && parent(&words(&canonical)) == Some(key.as_str()) {
                    result.titles.insert(game.clone(), title.clone());
                }
                bases
                    .entry((provider, key))
                    .and_modify(|v: &mut Option<String>| {
                        if v.as_ref() != Some(&game) {
                            *v = None;
                        }
                    })
                    .or_insert(Some(game));
            }
        }
        for ((provider_id, key), game_id, id, title, external_id, installation_id) in candidates {
            let Some(Some(owner)) = bases.get(&(provider_id.clone(), key)) else {
                continue;
            };
            result
                .links
                .entry(owner.clone())
                .or_default()
                .push(GameExtra {
                    id,
                    game_id,
                    provider_id,
                    title,
                    external_id,
                    installation_id,
                });
        }
        Ok(result)
    }
}
