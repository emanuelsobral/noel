#![allow(clippy::items_after_test_module)]

use crate::{
    CoreError,
    descriptions::{DescriptionCandidate, fetch_payload},
    paths::NexusPaths,
};
use nexus_database::{DatabaseError, NexusDatabase};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

static REFRESH_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct MediaSeed {
    #[serde(default)]
    pub igdb_id: Option<u64>,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub rawg_id: Option<u64>,
    #[serde(default)]
    pub metacritic_score: Option<u64>,
    #[serde(default)]
    pub metacritic_url: Option<String>,
    pub title: String,
    pub source: String,
    pub source_url: String,
    pub image_urls: Vec<String>,
    pub critic_score: Option<f64>,
    pub critic_count: Option<u64>,
    pub steam_appid: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct GameMedia {
    pub reference: MediaSeed,
    pub images: Vec<String>,
    pub metacritic_score: Option<u64>,
    pub metacritic_url: Option<String>,
    #[serde(default)]
    pub metacritic_source: String,
    #[serde(default)]
    pub configured_sources: Vec<String>,
    pub fetched_at: String,
    pub notices: Vec<String>,
}

fn steam_id(raw: &str) -> Option<String> {
    let url = url::Url::parse(raw).ok()?;
    if url.scheme() != "https" || url.host_str() != Some("store.steampowered.com") {
        return None;
    }
    let mut parts = url.path_segments()?;
    if parts.next() != Some("app") {
        return None;
    }
    let id = parts.next()?;
    (id.len() <= 12 && !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()))
        .then(|| id.to_string())
}
pub(crate) fn igdb_seed(game: &Value, title: &str, source_url: &str) -> MediaSeed {
    let image_urls = game
        .get("screenshots")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|s| s.get("image_id").and_then(Value::as_str))
        .filter(|id| {
            !id.is_empty()
                && id.len() < 128
                && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        })
        .take(6)
        .map(|id| format!("https://images.igdb.com/igdb/image/upload/t_screenshot_big/{id}.jpg"))
        .collect();
    let steam_appid = game
        .get("external_games")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|g| g.get("url").and_then(Value::as_str))
        .find_map(steam_id);
    MediaSeed {
        aliases: game["alternative_names"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v["name"].as_str().map(str::to_owned))
            .collect(),
        igdb_id: game.get("id").and_then(Value::as_u64),
        title: title.into(),
        source: "IGDB".into(),
        source_url: source_url.into(),
        image_urls,
        critic_score: game
            .get("aggregated_rating")
            .and_then(Value::as_f64)
            .filter(|s| s.is_finite() && (0.0..=100.0).contains(s)),
        critic_count: game.get("aggregated_rating_count").and_then(Value::as_u64),
        steam_appid,
        ..Default::default()
    }
}
fn allowed_image(raw: &str) -> bool {
    url::Url::parse(raw).is_ok_and(|url| {
        url.scheme() == "https"
            && url.username().is_empty()
            && url.password().is_none()
            && url.port().is_none()
            && matches!(
                url.host_str(),
                Some(
                    "images.igdb.com"
                        | "media.rawg.io"
                        | "shared.akamai.steamstatic.com"
                        | "cdn.akamai.steamstatic.com"
                        | "cdn.cloudflare.steamstatic.com"
                        | "shared.cloudflare.steamstatic.com"
                )
            )
    })
}
fn metacritic(data: &Value) -> (Option<u64>, Option<String>) {
    let score = data
        .pointer("/metacritic/score")
        .and_then(Value::as_u64)
        .filter(|s| *s <= 100);
    let url = data
        .pointer("/metacritic/url")
        .and_then(Value::as_str)
        .filter(|raw| {
            url::Url::parse(raw).is_ok_and(|u| {
                u.scheme() == "https"
                    && matches!(u.host_str(), Some("www.metacritic.com" | "metacritic.com"))
            })
        })
        .map(str::to_owned);
    if score.is_some() && url.is_some() {
        (score, url)
    } else {
        (None, None)
    }
}
pub async fn get(db: &NexusDatabase, id: Uuid) -> Result<Option<GameMedia>, CoreError> {
    db.get_game_detail(id).await?;
    cached_media(db, id).await
}

// Internal callers already obtained the ID from the local catalog.
async fn cached_media(db: &NexusDatabase, id: Uuid) -> Result<Option<GameMedia>, CoreError> {
    let json: Option<String> =
        sqlx::query_scalar("SELECT payload_json FROM game_media WHERE game_id=?1")
            .bind(id.to_string())
            .fetch_optional(db.pool())
            .await
            .map_err(DatabaseError::from)?;
    json.map(|s| serde_json::from_str(&s).map_err(CoreError::from))
        .transpose()
}
pub async fn refresh(
    db: &NexusDatabase,
    paths: &NexusPaths,
    id: Uuid,
    candidate_id: Option<Uuid>,
) -> Result<GameMedia, CoreError> {
    let _refresh_guard = REFRESH_LOCK.lock().await;
    let detail = db.get_game_detail(id).await?;
    let previous = get(db, id).await?;
    let mut seed = if let Some(candidate_id) = candidate_id {
        let json:Option<String>=sqlx::query_scalar("SELECT payload_json FROM description_candidates WHERE id=?1 AND game_id=?2 AND created_at>=?3").bind(candidate_id.to_string()).bind(id.to_string()).bind((chrono::Utc::now()-chrono::Duration::days(1)).to_rfc3339()).fetch_optional(db.pool()).await.map_err(DatabaseError::from)?;
        let candidate: DescriptionCandidate = serde_json::from_str(&json.ok_or_else(|| {
            CoreError::Config("Referência expirada. Busque o jogo original novamente.".into())
        })?)?;
        candidate.media.ok_or_else(|| {
            CoreError::Config(
                "Selecione um resultado do IGDB ou RAWG para vincular imagens e avaliações.".into(),
            )
        })?
    } else if let Some(old) = &previous {
        old.reference.clone()
    } else {
        let appid:Option<String>=sqlx::query_scalar("SELECT external_id FROM provider_games WHERE game_id=?1 AND provider_id='steam' UNION SELECT alias_external_id FROM game_external_aliases WHERE game_id=?1 AND alias_provider_id='steam' LIMIT 1").bind(id.to_string()).fetch_optional(db.pool()).await.map_err(DatabaseError::from)?;
        MediaSeed {
            title: detail.canonical_title.clone(),
            source: "Steam".into(),
            steam_appid: appid,
            ..Default::default()
        }
    };
    let mut resolution_notice = None;
    if seed.steam_appid.is_none() && seed.igdb_id.is_none() && seed.rawg_id.is_none() {
        match resolve_original(&detail).await {
            Ok(found) => seed = found,
            Err(e) => {
                seed.source = "Sem referência".into();
                resolution_notice = Some(format!("Busca de referência: {e}"));
            }
        }
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| CoreError::Config("Falha ao preparar consulta de imagens.".into()))?;
    let mut result = GameMedia {
        reference: seed.clone(),
        images: vec![],
        metacritic_score: None,
        metacritic_url: None,
        metacritic_source: String::new(),
        configured_sources: configured_sources(),
        fetched_at: chrono::Utc::now().to_rfc3339(),
        notices: vec![],
    };
    if let Some(notice) = resolution_notice {
        result.notices.push(notice);
    }
    if let Some(rawg_id) = seed.rawg_id {
        match rawg_detail(rawg_id).await {
            Ok(updated) => seed = updated,
            Err(_) => result
                .notices
                .push("RAWG indisponível; referência anterior preservada.".into()),
        }
        result.metacritic_score = seed.metacritic_score;
        result.metacritic_url = seed.metacritic_url.clone();
        result.metacritic_source = "RAWG · edição de referência".into();
    }
    if candidate_id.is_none()
        && previous.is_some()
        && let Some(igdb_id) = seed.igdb_id
    {
        match crate::descriptions::refresh_igdb_media(igdb_id).await {
            Ok(updated) => seed = updated,
            Err(_) => result
                .notices
                .push("IGDB indisponível; referência e nota anteriores preservadas.".into()),
        }
    }
    if let Some(appid) = seed
        .steam_appid
        .clone()
        .filter(|s| !s.is_empty() && s.len() <= 12 && s.bytes().all(|b| b.is_ascii_digit()))
    {
        let response = fetch_payload(
            client
                .get("https://store.steampowered.com/api/appdetails")
                .query(&[("appids", appid.as_str()), ("l", "brazilian")]),
        )
        .await;
        match response {
            Ok(payload)
                if payload
                    .get(&appid)
                    .and_then(|v| v.get("success"))
                    .and_then(Value::as_bool)
                    == Some(true) =>
            {
                let data = &payload[&appid]["data"];
                (result.metacritic_score, result.metacritic_url) = metacritic(data);
                result.metacritic_source = "Steam · PC".into();

                // Persist controller_support & multiplayer/co-op features for library-wide filtering
                let mut steam_features: Vec<String> = Vec::new();
                let mut ctrl_support = data
                    .get("controller_support")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                if let Some(cats) = data.get("categories").and_then(Value::as_array) {
                    for cat in cats {
                        match cat.get("id").and_then(Value::as_u64) {
                            Some(28) => {
                                ctrl_support = Some("full".into());
                                steam_features.push("Controller Support".into());
                            }
                            Some(18) => {
                                if ctrl_support.is_none() {
                                    ctrl_support = Some("partial".into());
                                }
                                steam_features.push("Controller Support".into());
                            }
                            Some(2) => steam_features.push("Single Player".into()),
                            Some(9 | 38 | 39) => steam_features.push("Co-op".into()),
                            Some(1 | 36 | 37 | 49) => steam_features.push("Multiplayer".into()),
                            _ => {}
                        }
                    }
                }
                if ctrl_support.is_some() || !steam_features.is_empty() {
                    let _ = db
                        .merge_game_feature_metadata(
                            detail.id,
                            ctrl_support.as_deref(),
                            &steam_features,
                        )
                        .await;
                }
                if seed.source == "Steam" {
                    seed.source_url = format!("https://store.steampowered.com/app/{appid}/");
                    seed.image_urls = data
                        .get("screenshots")
                        .and_then(Value::as_array)
                        .into_iter()
                        .flatten()
                        .filter_map(|s| s.get("path_full").and_then(Value::as_str))
                        .filter(|s| allowed_image(s))
                        .take(6)
                        .map(str::to_owned)
                        .collect();
                }
            }
            _ => result.notices.push(
                "Steam indisponível; dados anteriores preservados quando disponíveis.".into(),
            ),
        }
    }
    if result.metacritic_score.is_none()
        && seed.source == "Steam"
        && let Ok(items) = rawg_candidates(&detail.canonical_title).await
        && let Some(rawg) = unique_match(items, &detail.canonical_title, Some("PC"))
    {
        result.metacritic_score = rawg.metacritic_score;
        result.metacritic_url = rawg.metacritic_url;
        result.metacritic_source = "RAWG · edição de referência".into();
        if seed.image_urls.is_empty() {
            seed.image_urls = rawg.image_urls;
        }
    }
    if result.metacritic_score.is_none() {
        result.notices.push("Metacritic não disponível para esta referência. A nota IGDB, quando presente, é uma avaliação diferente.".into());
    }
    let folder = paths.cache_dir.join("screenshots").join(id.to_string());
    let installed = offline_eligible(&detail);
    if installed {
        tokio::fs::create_dir_all(&folder).await?;
    }
    for (index, raw) in seed
        .image_urls
        .iter()
        .filter(|s| allowed_image(s))
        .take(6)
        .enumerate()
    {
        if !installed {
            result.images.push(raw.clone());
            continue;
        }
        match download_image(&client, raw).await {
            Ok(bytes) => {
                let file = folder.join(format!("{}-{index}.jpg", Uuid::new_v4()));
                tokio::fs::write(&file, bytes).await?;
                result.images.push(file.to_string_lossy().into_owned());
            }
            Err(_) => {
                // Keep the remote reference so a later view can retry without another API query.
                let retained = previous
                    .as_ref()
                    .filter(|old| {
                        candidate_id.is_none() && old.reference.image_urls.len() == old.images.len()
                    })
                    .and_then(|old| {
                        old.reference
                            .image_urls
                            .iter()
                            .position(|url| url == raw)
                            .and_then(|i| old.images.get(i))
                    })
                    .filter(|p| {
                        std::path::Path::new(p).parent() == Some(folder.as_path())
                            && std::path::Path::new(p).is_file()
                    });
                result
                    .images
                    .push(retained.cloned().unwrap_or_else(|| raw.clone()));
                result.notices.push(format!(
                    "Imagem {} ainda não disponível offline.",
                    index + 1
                ));
            }
        }
    }
    // A transient outage must not replace an existing offline gallery with an empty one.
    if candidate_id.is_none()
        && result.images.is_empty()
        && let Some(old) = &previous
    {
        result.images = if installed {
            old.images.clone()
        } else {
            old.reference
                .image_urls
                .iter()
                .filter(|s| allowed_image(s))
                .take(6)
                .cloned()
                .collect()
        };
    }
    if candidate_id.is_none()
        && result.metacritic_score.is_none()
        && result
            .notices
            .iter()
            .any(|n| n.starts_with("Steam indisponível"))
        && let Some(old) = &previous
    {
        result.metacritic_source = old.metacritic_source.clone();
        result.metacritic_score = old.metacritic_score;
        result.metacritic_url = old.metacritic_url.clone();
    }
    result.reference = seed;
    sqlx::query("INSERT INTO game_media(game_id,payload_json,updated_at) VALUES(?1,?2,?3) ON CONFLICT(game_id) DO UPDATE SET payload_json=excluded.payload_json,updated_at=excluded.updated_at").bind(id.to_string()).bind(serde_json::to_string(&result)?).bind(&result.fetched_at).execute(db.pool()).await.map_err(DatabaseError::from)?;
    // Only remove this game's formerly registered screenshots after the new gallery is saved.
    if let Some(old) = previous {
        for path in old.images {
            let path = std::path::PathBuf::from(path);
            if path.parent() == Some(folder.as_path())
                && !result
                    .images
                    .iter()
                    .any(|p| std::path::Path::new(p) == path)
            {
                let _ = tokio::fs::remove_file(path).await;
            }
        }
    }
    Ok(result)
}
async fn download_image(client: &reqwest::Client, raw: &str) -> Result<Vec<u8>, CoreError> {
    if !allowed_image(raw) {
        return Err(CoreError::Config("Origem de imagem não permitida.".into()));
    }
    let mut response = client
        .get(raw)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|_| CoreError::Config("Imagem indisponível.".into()))?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| CoreError::Config("Falha ao receber imagem.".into()))?
    {
        if bytes.len() + chunk.len() > 4 * 1024 * 1024 {
            return Err(CoreError::Config("Imagem acima do limite.".into()));
        }
        bytes.extend_from_slice(&chunk);
    }
    if image_mime(&bytes).is_none() {
        return Err(CoreError::Config("Formato de imagem não suportado.".into()));
    }
    Ok(bytes)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn offline_cache_and_reference_validation() -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        let id = Uuid::new_v4();
        sqlx::query("INSERT INTO games(id,canonical_title,sort_title,data_source,created_at,updated_at) VALUES(?1,'Original','original','manual',?2,?2)").bind(id.to_string()).bind(chrono::Utc::now().to_rfc3339()).execute(db.pool()).await?;
        assert!(get(&db, id).await?.is_none());
        let media = GameMedia {
            reference: MediaSeed {
                title: "Original console edition".into(),
                source: "IGDB".into(),
                critic_score: Some(89.0),
                ..Default::default()
            },
            images: vec![],
            metacritic_score: None,
            metacritic_url: None,
            metacritic_source: String::new(),
            configured_sources: vec![],
            fetched_at: chrono::Utc::now().to_rfc3339(),
            notices: vec![],
        };
        sqlx::query("INSERT INTO game_media(game_id,payload_json,updated_at) VALUES(?1,?2,?3)")
            .bind(id.to_string())
            .bind(serde_json::to_string(&media)?)
            .bind(&media.fetched_at)
            .execute(db.pool())
            .await?;
        let cached = get(&db, id).await?.ok_or("missing cache")?;
        assert!(media_fresh(&cached, &[], false));
        assert!(!media_fresh(&cached, &["changed".into()], false));
        let mut stale = cached.clone();
        stale.fetched_at = (chrono::Utc::now() - chrono::Duration::hours(25)).to_rfc3339();
        assert!(!media_fresh(&stale, &[], false));
        stale.reference.source = "Steam".into();
        stale.fetched_at = cached.fetched_at.clone();
        assert!(!media_fresh(&stale, &[], false));
        assert_eq!(cached.reference.critic_score, Some(89.0));
        assert!(cached.metacritic_score.is_none());
        assert!(get(&db, Uuid::new_v4()).await.is_err());
        // Invalid references are rejected before any filesystem access or network request.
        let root = std::env::temp_dir().join(format!("nexus-media-test-{}", Uuid::new_v4()));
        let paths = NexusPaths::from_root(root.clone())?;
        assert!(
            refresh(&db, &paths, id, Some(Uuid::new_v4()))
                .await
                .is_err()
        );
        assert!(get(&db, id).await?.is_some());
        std::fs::remove_dir_all(root)?;
        Ok(())
    }

    fn fixture_candidate(seed: MediaSeed) -> DescriptionCandidate {
        DescriptionCandidate {
            id: Uuid::new_v4().to_string(),
            source: seed.source.to_lowercase(),
            title: seed.title.clone(),
            text: String::new(),
            language: "en".into(),
            source_url: seed.source_url.clone(),
            attribution: String::new(),
            media: Some(seed),
        }
    }
    #[test]
    fn original_matching_preserves_editions_and_rejects_ambiguity()
    -> Result<(), Box<dyn std::error::Error>> {
        let seed = rawg_seed(&serde_json::json!({"id":1,"name":"Example II","slug":"example-ii","metacritic":87,"platforms":[{"platform":{"name":"PlayStation"}}]}))
            .ok_or("expected valid rawg seed")?;
        assert_eq!(search_title("Example II (USA).iso"), "Example II");
        assert_eq!(
            search_title("Conker's Bad Fur Day · CBFD-Recompiled"),
            "Conker's Bad Fur Day"
        );
        assert!(
            unique_match(
                vec![fixture_candidate(seed.clone())],
                "Example II (USA).iso",
                Some("PlayStation 1")
            )
            .is_some()
        );
        assert!(
            unique_match(
                vec![fixture_candidate(seed.clone())],
                "Example II Recomp",
                Some("PS1")
            )
            .is_some()
        );
        assert!(
            unique_match(
                vec![fixture_candidate(seed.clone())],
                "Example II Remastered",
                None
            )
            .is_none()
        );
        assert!(
            unique_match(
                vec![fixture_candidate(seed.clone())],
                "Example II",
                Some("Nintendo 64")
            )
            .is_none()
        );
        assert!(
            unique_match(
                vec![fixture_candidate(seed.clone()), fixture_candidate(seed)],
                "Example II",
                None
            )
            .is_none()
        );
        Ok(())
    }
    #[test]
    fn identifies_local_bloodborne_and_disc_variants() {
        assert_eq!(search_title("Bloodborne PC Launcher"), "Bloodborne");
        assert_eq!(search_title("Bloodborne PS4 Tool"), "Bloodborne");
        assert_eq!(
            iso_title(r"D:\ROMs\Adventure II, The (BR) (Disco 2)[!].iso").as_deref(),
            Some("The Adventure II")
        );
        assert_eq!(platform_key("GC"), platform_key("Nintendo GameCube"));
        assert_eq!(platform_key("shadPS4"), platform_key("PlayStation 4"));
        assert!(!original_platform("Recomp / Port Nativo PC"));
        assert!(!original_platform("Port Nativo PC"));
        assert!(original_platform("Nintendo 64"));
        assert_eq!(
            search_title("Example II (Europe) (En,Fr,De) (Disc 2).iso"),
            "Example II"
        );
    }
    #[test]
    fn recognizes_short_regional_title_only_for_its_platform() {
        let seed = MediaSeed {
            title: "Looney Tunes: Sheep Raider · PlayStation".into(),
            ..Default::default()
        };
        assert!(
            unique_match(
                vec![fixture_candidate(seed.clone())],
                "Sheep Raider",
                Some("PS1")
            )
            .is_some()
        );
        assert!(
            unique_match(
                vec![fixture_candidate(seed)],
                "Sheep Raider",
                Some("GameCube")
            )
            .is_none()
        );
    }
    #[test]
    fn legacy_media_payload_remains_readable() -> Result<(), Box<dyn std::error::Error>> {
        let payload = serde_json::json!({"reference":{"title":"Game","source":"Steam","source_url":"","image_urls":[],"critic_score":null,"critic_count":null,"steam_appid":"620"},"images":[],"metacritic_score":null,"metacritic_url":null,"fetched_at":"2026-12-03T00:00:00Z","notices":[]});
        let media: GameMedia = serde_json::from_value(payload)?;
        assert!(media.reference.rawg_id.is_none());
        assert!(media.configured_sources.is_empty());
        Ok(())
    }
    #[test]
    fn rawg_scores_and_binary_formats_are_validated() -> Result<(), Box<dyn std::error::Error>> {
        let seed = rawg_seed(&serde_json::json!({"id":1,"name":"Game","slug":"game","rating":4.9,"metacritic":null,"background_image":"https://evil.test/a.jpg"}))
            .ok_or("expected valid rawg seed")?;
        assert_eq!(seed.metacritic_score, None);
        assert_eq!(seed.critic_score, None);
        assert!(seed.image_urls.is_empty());
        assert!(!allowed_image("https://media.rawg.io.evil.test/a.jpg"));
        assert!(allowed_image("https://media.rawg.io/media/games/a.jpg"));
        assert_eq!(image_mime(b"\x89PNG\r\n\x1a\n..."), Some("image/png"));
        assert_eq!(image_mime(b"RIFF1234WEBP..."), Some("image/webp"));
        assert_eq!(image_mime(b"<html>broken"), None);
        Ok(())
    }
    #[tokio::test]
    async fn uninstalled_gallery_becomes_online_without_touching_other_files()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        let id = Uuid::new_v4();
        let now = chrono::Utc::now().to_rfc3339();
        sqlx::query("INSERT INTO games(id,canonical_title,sort_title,data_source,created_at,updated_at) VALUES(?1,'Original','original','manual',?2,?2)").bind(id.to_string()).bind(&now).execute(db.pool()).await?;
        let temp = tempfile::tempdir()?;
        let paths = NexusPaths::from_root(temp.path().join("nexus"))?;
        let folder = paths.cache_dir.join("screenshots").join(id.to_string());
        tokio::fs::create_dir_all(&folder).await?;
        let cached = folder.join("old.jpg");
        let unrelated = paths.root.join("user.jpg");
        tokio::fs::write(&cached, b"fake test").await?;
        tokio::fs::write(&unrelated, b"preserve").await?;
        let remote = "https://media.rawg.io/media/games/example.jpg".to_string();
        let media = GameMedia {
            reference: MediaSeed {
                image_urls: vec![remote.clone()],
                ..Default::default()
            },
            images: vec![
                cached.to_string_lossy().into_owned(),
                unrelated.to_string_lossy().into_owned(),
            ],
            metacritic_score: None,
            metacritic_url: None,
            metacritic_source: String::new(),
            configured_sources: vec![],
            fetched_at: now.clone(),
            notices: vec![],
        };
        sqlx::query("INSERT INTO game_media(game_id,payload_json,updated_at) VALUES(?1,?2,?3)")
            .bind(id.to_string())
            .bind(serde_json::to_string(&media)?)
            .bind(now)
            .execute(db.pool())
            .await?;
        assert!(enforce_retention(&db, &paths, id).await?);
        assert!(!cached.exists());
        assert!(unrelated.exists());
        assert_eq!(get(&db, id).await?.ok_or("missing")?.images, vec![remote]);
        assert!(!enforce_retention(&db, &paths, id).await?);
        assert!(screenshot(&db, &paths, id, 6).await.is_err());
        Ok(())
    }

    #[test]
    fn validates_sources_scores_and_does_not_confuse_igdb_with_metacritic() {
        assert!(!allowed_image("https://images.igdb.com.evil.test/x.jpg"));
        assert!(!allowed_image("http://images.igdb.com/x.jpg"));
        assert!(!allowed_image("https://user:secret@images.igdb.com/x.jpg"));
        assert_eq!(
            steam_id("https://store.steampowered.com/app/620/Portal_2"),
            Some("620".into())
        );
        let seed = igdb_seed(
            &serde_json::json!({"aggregated_rating":91,"screenshots":[{"image_id":"abc123"},{"image_id":"../bad"}]}),
            "Game",
            "https://www.igdb.com/games/game",
        );
        assert_eq!(seed.image_urls.len(), 1);
        assert_eq!(seed.critic_score, Some(91.0));
        assert_eq!(
            metacritic(&serde_json::json!({"aggregated_rating":91})),
            (None, None)
        );
        assert_eq!(metacritic(&serde_json::json!({"metacritic":{"score":95,"url":"https://www.metacritic.com/game/portal-2"}})).0,Some(95));
    }
}

fn media_client() -> Result<reqwest::Client, CoreError> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| CoreError::Config("Falha ao preparar consulta de imagens.".into()))
}
fn offline_eligible(detail: &nexus_domain::GameDetail) -> bool {
    detail.installations.iter().any(|i| {
        matches!(
            i.install_state,
            nexus_domain::InstallState::Installed | nexus_domain::InstallState::MissingVolume
        )
    })
}
pub fn image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("image/webp")
    } else {
        None
    }
}
/// Fetches only a registered screenshot. Remote images are held in memory, never WebView disk cache.
pub async fn screenshot(
    db: &NexusDatabase,
    paths: &NexusPaths,
    id: Uuid,
    index: usize,
) -> Result<Vec<u8>, CoreError> {
    if index >= 6 {
        return Err(CoreError::Config("Imagem inválida.".into()));
    }
    enforce_retention(db, paths, id).await?;
    let media = get(db, id)
        .await?
        .ok_or_else(|| CoreError::Config("Galeria indisponível.".into()))?;
    let raw = media
        .images
        .get(index)
        .ok_or_else(|| CoreError::Config("Imagem indisponível.".into()))?;
    if allowed_image(raw) {
        return download_image(&media_client()?, raw).await;
    }
    let folder = paths.cache_dir.join("screenshots").join(id.to_string());
    let file = std::path::Path::new(raw);
    if file.parent() != Some(folder.as_path())
        || tokio::fs::metadata(file).await?.len() > 4 * 1024 * 1024
    {
        return Err(CoreError::Config("Caminho de imagem inválido.".into()));
    }
    let bytes = tokio::fs::read(file).await?;
    if image_mime(&bytes).is_none() {
        return Err(CoreError::Config("Imagem inválida.".into()));
    }
    Ok(bytes)
}
fn rawg_seed(value: &Value) -> Option<MediaSeed> {
    let id = value.get("id")?.as_u64()?;
    let name = value.get("name")?.as_str()?;
    let platforms = value
        .get("platforms")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|p| p.pointer("/platform/name").and_then(Value::as_str))
        .collect::<Vec<_>>()
        .join(", ");
    let slug = value.get("slug").and_then(Value::as_str).filter(|slug| {
        !slug.is_empty()
            && slug.len() < 200
            && slug
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    });
    let source_url = format!(
        "https://rawg.io/games/{}",
        slug.map(str::to_string).unwrap_or_else(|| id.to_string())
    );
    let score = value
        .get("metacritic")
        .and_then(Value::as_u64)
        .filter(|v| *v > 0 && *v <= 100);
    // RAWG is the attribution link even when its record has no direct Metacritic URL.
    Some(MediaSeed {
        rawg_id: Some(id),
        title: format!("{name} · {platforms}"),
        source: "RAWG".into(),
        source_url: source_url.clone(),
        metacritic_score: score,
        metacritic_url: score.map(|_| source_url),
        image_urls: value
            .get("background_image")
            .and_then(Value::as_str)
            .filter(|s| allowed_image(s))
            .map(str::to_owned)
            .into_iter()
            .collect(),
        ..Default::default()
    })
}
pub(crate) async fn rawg_candidates(query: &str) -> Result<Vec<DescriptionCandidate>, CoreError> {
    let key = crate::descriptions::secret("rawg_key")?
        .ok_or_else(|| CoreError::Config("RAWG não configurado.".into()))?;
    let value = fetch_payload(
        media_client()?
            .get("https://api.rawg.io/api/games")
            .query(&[
                ("key", key.as_str()),
                ("search", query),
                ("search_precise", "true"),
                ("page_size", "8"),
            ]),
    )
    .await?;
    Ok(value
        .get("results")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(rawg_seed)
        .map(|seed| DescriptionCandidate {
            id: Uuid::new_v4().to_string(),
            source: "rawg".into(),
            title: seed.title.clone(),
            text: String::new(),
            language: "en".into(),
            source_url: seed.source_url.clone(),
            attribution: "Dados e imagens: RAWG.io".into(),
            media: Some(seed),
        })
        .collect())
}
async fn rawg_detail(id: u64) -> Result<MediaSeed, CoreError> {
    let key = crate::descriptions::secret("rawg_key")?
        .ok_or_else(|| CoreError::Config("RAWG não configurado.".into()))?;
    let client = media_client()?;
    let value = fetch_payload(
        client
            .get(format!("https://api.rawg.io/api/games/{id}"))
            .query(&[("key", &key)]),
    )
    .await?;
    let mut seed = rawg_seed(&value)
        .filter(|s| s.rawg_id == Some(id))
        .ok_or_else(|| CoreError::Config("Referência RAWG indisponível.".into()))?;
    if let Ok(screens) = fetch_payload(
        client
            .get(format!("https://api.rawg.io/api/games/{id}/screenshots"))
            .query(&[("key", key.as_str()), ("page_size", "6")]),
    )
    .await
    {
        let images: Vec<String> = screens
            .get("results")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|v| v.get("image").and_then(Value::as_str))
            .filter(|s| allowed_image(s))
            .take(6)
            .map(str::to_owned)
            .collect();
        if !images.is_empty() {
            seed.image_urls = images;
        }
    }
    Ok(seed)
}
/// Remove only storage/region suffixes; keep sequel numbers and edition/remaster names.
pub(crate) fn search_title(raw: &str) -> String {
    let raw = raw
        .split_once(" · ")
        .filter(|(_, project)| {
            let project = project.to_lowercase();
            project.contains("recompiled") || project.contains("recomp")
        })
        .map(|(title, _)| title)
        .unwrap_or(raw);
    let mut title = raw.trim().to_string();
    for extension in [
        ".iso", ".chd", ".cso", ".rvz", ".n64", ".z64", ".v64", ".nes", ".sfc", ".gba", ".bin",
    ] {
        if title.to_lowercase().ends_with(extension) {
            title.truncate(title.len() - extension.len());
            break;
        }
    }
    loop {
        let before = title.clone();
        if let Some((name, tag)) = title.strip_suffix(')').and_then(|s| s.rsplit_once(" (")) {
            let tag = tag.to_ascii_lowercase();
            if ["disc ", "disk ", "rev "].iter().any(|prefix| {
                tag.strip_prefix(prefix).is_some_and(|v| {
                    !v.is_empty() && v.chars().all(|c| c.is_ascii_digit() || c == '.')
                })
            }) || tag.split(',').all(|v| {
                matches!(
                    v.trim(),
                    "en" | "fr"
                        | "de"
                        | "es"
                        | "it"
                        | "pt"
                        | "ja"
                        | "nl"
                        | "sv"
                        | "ru"
                        | "usa"
                        | "europe"
                        | "japan"
                        | "brazil"
                )
            }) {
                title = name.trim_end().to_owned();
            }
        }
        for suffix in [
            " PC Launcher",
            " PS4 Tool",
            " (shadPS4)",
            " - shadPS4",
            " (USA)",
            " (Europe)",
            " (Japan)",
            " (World)",
            " [!]",
            " - Recomp",
            " (Recomp)",
            " Recompiled",
            " Recomp",
        ] {
            if title.to_lowercase().ends_with(&suffix.to_lowercase()) {
                title.truncate(title.len() - suffix.len());
                title = title.trim().to_string();
            }
        }
        if title == before {
            break;
        }
    }
    title
}
fn title_key(raw: &str) -> String {
    search_title(raw)
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}
fn unique_match(
    items: Vec<DescriptionCandidate>,
    title: &str,
    platform: Option<&str>,
) -> Option<MediaSeed> {
    let key = title_key(title);
    let mut exact = items.into_iter().filter_map(|c| c.media).filter(|s| {
        let (name, platforms) = s.title.split_once(" · ").unwrap_or((&s.title, ""));
        let subtitle = name.rsplit_once(':').map(|(_, s)| s.trim());
        (title_key(name) == key
            || s.aliases.iter().any(|a| title_key(a) == key)
            || (platform.is_some()
                && title.split_whitespace().count() >= 2
                && subtitle.is_some_and(|sub| title_key(sub) == key)))
            && platform.is_none_or(|p| {
                platforms
                    .split(", ")
                    .any(|candidate| platform_key(candidate) == platform_key(p))
            })
    });
    let first = exact.next()?;
    if exact.next().is_some() {
        None
    } else {
        Some(first)
    }
}
fn iso_title(path: &str) -> Option<String> {
    let filename = path.rsplit(['/', '\\']).next()?;
    let stem = std::path::Path::new(filename).file_stem()?.to_str()?;
    let title = crate::multidisc::parse_rom_identity(stem).display_title;
    // Disc catalogs frequently store the English article after the title.
    Some(match title.strip_suffix(", The") {
        Some(rest) => format!("The {rest}"),
        None => title,
    })
}

async fn resolve_original(detail: &nexus_domain::GameDetail) -> Result<MediaSeed, CoreError> {
    let title = search_title(&detail.canonical_title);
    let platform = detail
        .provider_games
        .iter()
        .filter(|p| p.provider_id == "classics" || p.provider_id == "recomps")
        .find_map(|p| p.commercial_origin.clone())
        .filter(|s| original_platform(s));
    let mut titles = vec![title];
    let mut platform = platform;
    if let Some(metadata) = detail
        .provider_games
        .iter()
        .filter(|p| p.provider_id == "classics")
        .filter_map(|p| serde_json::from_str::<Value>(p.source_metadata_json.as_deref()?).ok())
        .find(|m| m.get("rom_path").is_some())
    {
        if let Some(system) = metadata["system_name"]
            .as_str()
            .filter(|s| original_platform(s))
        {
            platform = Some(system.to_owned());
        }
        if let Some(title) = metadata["rom_path"].as_str().and_then(iso_title)
            && !titles.iter().any(|t| t == &title)
        {
            titles.push(title);
        }
    }
    let recomp = detail
        .provider_games
        .iter()
        .any(|p| p.provider_id == "recomps");
    let mut failure = None;
    for title in titles {
        match crate::descriptions::search_igdb_media(&title).await {
            Ok(items) => {
                if let Some(seed) = unique_match(items.clone(), &title, platform.as_deref()) {
                    return Ok(seed);
                }
                if recomp && let Some(seed) = unique_match(items, &title, None) {
                    return Ok(seed);
                }
            }
            Err(e) => failure = Some(e),
        }
        if let Ok(items) = rawg_candidates(&title).await
            && let Some(seed) = unique_match(items, &title, platform.as_deref())
        {
            return Ok(seed);
        }
    }
    Err(failure.unwrap_or_else(|| {
        CoreError::Config("Nenhuma edição única encontrada para o título e a plataforma.".into())
    }))
}
/// Removes only registered gallery files; user artwork and game files are never touched.
async fn enforce_retention(
    db: &NexusDatabase,
    paths: &NexusPaths,
    id: Uuid,
) -> Result<bool, CoreError> {
    if offline_eligible(&db.get_game_detail(id).await?) {
        return Ok(false);
    }
    let _guard = REFRESH_LOCK.lock().await;
    let Some(mut media) = cached_media(db, id).await? else {
        return Ok(false);
    };
    if media.images.iter().all(|p| allowed_image(p)) {
        return Ok(false);
    }
    let old = media.images.clone();
    media.images = media
        .reference
        .image_urls
        .iter()
        .filter(|p| allowed_image(p))
        .take(6)
        .cloned()
        .collect();
    sqlx::query("UPDATE game_media SET payload_json=?1 WHERE game_id=?2")
        .bind(serde_json::to_string(&media)?)
        .bind(id.to_string())
        .execute(db.pool())
        .await
        .map_err(DatabaseError::from)?;
    let folder = paths.cache_dir.join("screenshots").join(id.to_string());
    for path in old {
        let path = std::path::Path::new(&path);
        if path.parent() == Some(folder.as_path()) {
            let _ = tokio::fs::remove_file(path).await;
        }
    }
    Ok(true)
}
fn configured_sources() -> Vec<String> {
    crate::descriptions::description_credentials_status()
        .unwrap_or_default()
        .into_iter()
        .filter(|s| matches!(s.as_str(), "rawg_key" | "igdb_id" | "igdb_secret"))
        .collect()
}
fn original_platform(origin: &str) -> bool {
    !matches!(
        title_key(origin).as_str(),
        "" | "portnativopc" | "recompportnativopc" | "pastalocal"
    )
}
fn platform_key(raw: &str) -> String {
    match title_key(raw).as_str() {
        "ps1" | "psx" | "playstation1" | "sonyplaystation" => "playstation".into(),
        "ps4" | "shadps4" => "playstation4".into(),
        "gamecube" | "gc" | "ngc" => "nintendogamecube".into(),
        "nintendowii" => "wii".into(),
        "psp" | "ppsspp" => "playstationportable".into(),
        "ps2" | "pcsx2" => "playstation2".into(),
        "ps3" | "rpcs3" => "playstation3".into(),
        "n64" => "nintendo64".into(),
        "snes" => "supernintendoentertainmentsystem".into(),
        "nes" => "nintendoentertainmentsystem".into(),
        "pc" | "pcwindows" | "windows" => "pc".into(),
        _ => title_key(raw),
    }
}
/// Refreshes references sequentially, installed titles first. Fresh metadata survives restarts.
pub async fn refresh_library(
    core: &crate::NexusCore,
    changed: impl Fn(Uuid),
) -> Result<(), CoreError> {
    refresh_queue(core, changed, false).await
}

pub async fn refresh_scanned_isos(
    core: &crate::NexusCore,
    changed: impl Fn(Uuid),
) -> Result<(), CoreError> {
    static SCAN_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = SCAN_LOCK.lock().await;
    refresh_queue(core, changed, true).await
}

fn media_fresh(media: &GameMedia, sources: &[String], installed: bool) -> bool {
    if media.configured_sources != sources
        || (media.reference.source == "Steam" && media.reference.steam_appid.is_none())
        || (installed && media.images.iter().any(|p| allowed_image(p)))
    {
        return false;
    }
    chrono::DateTime::parse_from_rfc3339(&media.fetched_at).is_ok_and(|date| {
        chrono::Utc::now().signed_duration_since(date).num_hours()
            < if media.images.is_empty() { 24 } else { 168 }
    })
}

async fn refresh_queue(
    core: &crate::NexusCore,
    changed: impl Fn(Uuid),
    isos_only: bool,
) -> Result<(), CoreError> {
    static BATCH_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = if isos_only {
        None
    } else {
        Some(BATCH_LOCK.lock().await)
    };
    let mut games = core
        .db()
        .list_games(&nexus_domain::LibraryFilter::default())
        .await?;
    if isos_only {
        games.retain(|g| g.provider_ids.iter().any(|p| p == "classics"));
    }
    let sources = configured_sources();
    games.sort_by_key(|g| (!g.is_installed, std::cmp::Reverse(g.last_played_at)));
    let installed: std::collections::HashSet<_> = games
        .iter()
        .filter(|g| g.is_installed)
        .map(|g| g.id)
        .collect();
    let mut fresh = std::collections::HashSet::new();
    // Prune first, without waiting for hundreds of provider requests.
    let mut cursor = String::new();
    loop {
        crate::background::checkpoint().await;
        let rows: Vec<(String, String)> = sqlx::query_as(
            "SELECT game_id,payload_json FROM game_media WHERE game_id > ? ORDER BY game_id LIMIT 128")
            .bind(&cursor).fetch_all(core.db().pool()).await.map_err(DatabaseError::from)?;
        if rows.is_empty() {
            break;
        }
        for (raw, json) in rows {
            cursor = raw;
            let (Ok(id), Ok(media)) = (
                Uuid::parse_str(&cursor),
                serde_json::from_str::<GameMedia>(&json),
            ) else {
                continue;
            };
            if media.images.iter().any(|p| !allowed_image(p)) {
                crate::background::checkpoint().await;
                if enforce_retention(core.db(), core.paths(), id)
                    .await
                    .unwrap_or(false)
                {
                    changed(id);
                    continue;
                }
            }
            if media_fresh(&media, &sources, installed.contains(&id)) {
                fresh.insert(id);
            }
        }
    }
    for game in games {
        if fresh.contains(&game.id) {
            continue;
        }
        crate::background::checkpoint().await;
        // A manual refresh may have populated the cache while the queue was paused.
        if cached_media(core.db(), game.id)
            .await?
            .is_some_and(|m| media_fresh(&m, &sources, game.is_installed))
        {
            continue;
        }
        if refresh(core.db(), core.paths(), game.id, None)
            .await
            .is_ok()
        {
            changed(game.id);
        }
        tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
    }
    Ok(())
}
