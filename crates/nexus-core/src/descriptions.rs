use std::time::Duration;

use nexus_database::{DatabaseError, NexusDatabase};
use nexus_domain::GameDetail;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use crate::CoreError;

#[derive(Clone, Serialize, Deserialize)]
pub struct DescriptionCandidate {
    pub id: String,
    pub source: String,
    pub title: String,
    pub text: String,
    pub language: String,
    pub source_url: String,
    pub attribution: String,
    #[serde(default)]
    pub media: Option<crate::game_media::MediaSeed>,
}

#[derive(Serialize)]
pub struct DescriptionSearch {
    pub candidates: Vec<DescriptionCandidate>,
    pub notices: Vec<String>,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct DescriptionProvenance {
    pub source: String,
    pub source_title: String,
    pub source_url: String,
    pub language: String,
    pub attribution: String,
    pub translated: bool,
    pub manual: bool,
}

const SECRET_NAMES: [&str; 7] = [
    "screenscraper_id",
    "screenscraper_secret",
    "igdb_id",
    "igdb_secret",
    "deepl_key",
    "rawg_key",
    "itad_key",
];

fn credential(name: &str) -> Result<keyring::Entry, CoreError> {
    if !SECRET_NAMES.contains(&name) {
        return Err(CoreError::Config("Configuração desconhecida.".into()));
    }
    keyring::Entry::new("com.nexus.gaminghub.descriptions", name)
        .map_err(|_| CoreError::Credentials("Não foi possível acessar o cofre do Windows.".into()))
}

pub(crate) fn secret(name: &str) -> Result<Option<String>, CoreError> {
    match credential(name)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err(CoreError::Credentials(
            "Não foi possível ler a configuração no cofre.".into(),
        )),
    }
}

pub fn description_credentials_status() -> Result<Vec<String>, CoreError> {
    SECRET_NAMES
        .iter()
        .filter_map(|name| match secret(name) {
            Ok(Some(_)) => Some(Ok(name.to_string())),
            Ok(None) => None,
            Err(err) => Some(Err(err)),
        })
        .collect()
}

pub fn set_description_credential(name: &str, value: &str) -> Result<(), CoreError> {
    if value.len() > 2048 || value.chars().any(char::is_control) {
        return Err(CoreError::Config("Credencial inválida.".into()));
    }
    let entry = credential(name)?;
    if value.trim().is_empty() {
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(CoreError::Credentials(
                "Não foi possível remover a credencial.".into(),
            )),
        }
    } else {
        entry
            .set_password(value.trim())
            .map_err(|_| CoreError::Credentials("Não foi possível salvar a credencial.".into()))
    }
}

fn http_client() -> Result<reqwest::Client, CoreError> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("NEXUSGamingHub/0.1 (personal desktop game metadata)")
        .build()
        .map_err(|_| CoreError::Config("Não foi possível preparar a consulta.".into()))
}

fn candidate(
    source: &str,
    title: &str,
    text: &str,
    language: &str,
    source_url: String,
    attribution: &str,
) -> DescriptionCandidate {
    DescriptionCandidate {
        id: Uuid::new_v4().to_string(),
        source: source.into(),
        title: title.into(),
        text: plain_description(text).chars().take(16000).collect(),
        language: language.into(),
        source_url,
        attribution: attribution.into(),
        media: None,
    }
}

fn parse_wikipedia(value: &Value) -> Vec<DescriptionCandidate> {
    value
        .pointer("/query/pages")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|page| {
            let id = page.get("pageid")?.as_u64()?;
            if page.get("missing").is_some() || page.pointer("/pageprops/disambiguation").is_some()
            {
                return None;
            }
            let text = page.get("extract")?.as_str()?;
            if text.trim().is_empty() {
                return None;
            }
            Some(candidate(
                "wikipedia",
                page.get("title")?.as_str()?,
                text,
                "pt",
                format!("https://pt.wikipedia.org/?curid={id}"),
                "Wikipedia · autores do artigo · CC BY-SA 4.0",
            ))
        })
        .collect()
}

async fn wikipedia(
    client: &reqwest::Client,
    query: &str,
) -> Result<Vec<DescriptionCandidate>, CoreError> {
    let value = fetch_payload(client.get("https://pt.wikipedia.org/w/api.php").query(&[
        ("action", "query"),
        ("generator", "search"),
        ("gsrsearch", query),
        ("gsrlimit", "6"),
        ("gsrnamespace", "0"),
        ("prop", "extracts|pageprops"),
        ("exintro", "1"),
        ("explaintext", "1"),
        ("exlimit", "max"),
        ("format", "json"),
        ("formatversion", "2"),
    ]))
    .await?;
    Ok(parse_wikipedia(&value))
}

fn parse_screenscraper(value: &Value) -> Vec<DescriptionCandidate> {
    value
        .pointer("/response/jeux")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|game| {
            let id = game.get("id").and_then(|v| {
                v.as_str()
                    .map(str::to_owned)
                    .or_else(|| v.as_u64().map(|n| n.to_string()))
            })?;
            if !valid_app_id(&id) {
                return None;
            }
            let names = game.get("noms")?.as_array()?;
            let title = names
                .iter()
                .find(|n| n.get("region").and_then(Value::as_str) == Some("wor"))
                .or_else(|| names.first())?
                .get("text")?
                .as_str()?;
            let synopsis = game.get("synopsis")?.as_array()?;
            let selected = ["pt", "en", "fr"].iter().find_map(|lang| {
                synopsis.iter().find(|s| {
                    s.get("langue").and_then(Value::as_str) == Some(lang)
                        && s.get("text")
                            .and_then(Value::as_str)
                            .is_some_and(|text| !text.trim().is_empty())
                })
            })?;
            let system = game
                .pointer("/systeme/text")
                .and_then(Value::as_str)
                .unwrap_or("");
            Some(candidate(
                "screenscraper",
                &format!("{title} · {system}"),
                selected.get("text")?.as_str()?,
                selected.get("langue")?.as_str()?,
                format!("https://www.screenscraper.fr/gameinfos.php?gameid={id}"),
                "ScreenScraper · comunidade · CC BY-NC-SA 4.0",
            ))
        })
        .take(10)
        .collect()
}

async fn screenscraper(
    client: &reqwest::Client,
    query: &str,
    id: &str,
    password: &str,
) -> Result<Vec<DescriptionCandidate>, CoreError> {
    let value = fetch_payload(
        client
            .get("https://api.screenscraper.fr/api2/jeuRecherche.php")
            .query(&[
                ("devid", id),
                ("devpassword", password),
                ("softname", "NEXUS Gaming Hub"),
                ("output", "json"),
                ("recherche", query),
            ]),
    )
    .await?;
    Ok(parse_screenscraper(&value))
}

fn parse_igdb(value: &Value) -> Vec<DescriptionCandidate> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|game| {
            game.get("id")?.as_u64()?;
            let title = game.get("name")?.as_str()?;
            let text = game
                .get("summary")
                .and_then(Value::as_str)
                .filter(|text| !text.trim().is_empty())
                .or_else(|| game.get("storyline").and_then(Value::as_str))
                .unwrap_or("");
            let platforms = game
                .get("platforms")
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|p| p.get("name").and_then(Value::as_str))
                        .collect::<Vec<_>>()
                        .join(", ")
                })
                .unwrap_or_default();
            let mut item = candidate(
                "igdb",
                &format!("{title} · {platforms}"),
                text,
                "en",
                game.get("url")
                    .and_then(Value::as_str)
                    .filter(|raw| {
                        url::Url::parse(raw).is_ok_and(|url| {
                            url.scheme() == "https" && url.host_str() == Some("www.igdb.com")
                        })
                    })
                    .unwrap_or("https://www.igdb.com")
                    .to_string(),
                "IGDB.com",
            );
            item.media = Some(crate::game_media::igdb_seed(
                game,
                &item.title,
                &item.source_url,
            ));
            Some(item)
        })
        .collect()
}

const IGDB_FIELDS: &str = "fields name,alternative_names.name,summary,storyline,platforms.name,url,screenshots.image_id,aggregated_rating,aggregated_rating_count,external_games.url;";
async fn igdb_request(
    client: &reqwest::Client,
    body: String,
    id: &str,
    password: &str,
) -> Result<Vec<DescriptionCandidate>, CoreError> {
    struct Token {
        id: String,
        password: String,
        value: String,
        expires: std::time::Instant,
    }
    static TOKEN: tokio::sync::Mutex<Option<Token>> = tokio::sync::Mutex::const_new(None);
    let mut guard = TOKEN.lock().await;
    let valid = guard.as_ref().is_some_and(|t| {
        t.id == id && t.password == password && t.expires > std::time::Instant::now()
    });
    if !valid {
        let auth = fetch_payload(client.post("https://id.twitch.tv/oauth2/token").form(&[
            ("client_id", id),
            ("client_secret", password),
            ("grant_type", "client_credentials"),
        ]))
        .await?;
        let value = auth
            .get("access_token")
            .and_then(Value::as_str)
            .ok_or_else(|| {
                CoreError::Config("Não foi possível autenticar a integração IGDB.".into())
            })?;
        let seconds = auth
            .get("expires_in")
            .and_then(Value::as_u64)
            .unwrap_or(300)
            .min(86400)
            .saturating_sub(60);
        *guard = Some(Token {
            id: id.into(),
            password: password.into(),
            value: value.into(),
            expires: std::time::Instant::now() + Duration::from_secs(seconds),
        });
    }
    let token = guard
        .as_ref()
        .map(|t| t.value.clone())
        .ok_or_else(|| CoreError::Config("IGDB não autenticado.".into()))?;
    drop(guard);
    let value = fetch_payload(
        client
            .post("https://api.igdb.com/v4/games")
            .header("Client-ID", id)
            .bearer_auth(token)
            .body(body),
    )
    .await?;
    Ok(parse_igdb(&value))
}
async fn igdb(
    client: &reqwest::Client,
    query: &str,
    id: &str,
    password: &str,
) -> Result<Vec<DescriptionCandidate>, CoreError> {
    let escaped = serde_json::to_string(query)?;
    igdb_request(
        client,
        format!("search {escaped}; {IGDB_FIELDS} limit 30;"),
        id,
        password,
    )
    .await
}
pub(crate) async fn search_igdb_media(query: &str) -> Result<Vec<DescriptionCandidate>, CoreError> {
    let id = secret("igdb_id")?.ok_or_else(|| CoreError::Config("IGDB não configurado.".into()))?;
    let password =
        secret("igdb_secret")?.ok_or_else(|| CoreError::Config("IGDB não configurado.".into()))?;
    let client = http_client()?;
    let words = query
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>();
    let slug = words.join("-").to_lowercase();
    if !slug.is_empty() {
        let slug = serde_json::to_string(&slug)?;
        let exact = igdb_request(
            &client,
            format!("where slug = {slug}; {IGDB_FIELDS} limit 1;"),
            &id,
            &password,
        )
        .await?;
        if !exact.is_empty() {
            return Ok(exact);
        }
    }
    igdb(&client, &words.join(" "), &id, &password).await
}

pub(crate) async fn refresh_igdb_media(
    game_id: u64,
) -> Result<crate::game_media::MediaSeed, CoreError> {
    let id = secret("igdb_id")?.ok_or_else(|| CoreError::Config("IGDB não configurado.".into()))?;
    let password =
        secret("igdb_secret")?.ok_or_else(|| CoreError::Config("IGDB não configurado.".into()))?;
    let items = igdb_request(
        &http_client()?,
        format!("where id = {game_id}; {IGDB_FIELDS} limit 1;"),
        &id,
        &password,
    )
    .await?;
    items
        .into_iter()
        .filter_map(|item| item.media)
        .find(|seed| seed.igdb_id == Some(game_id))
        .ok_or_else(|| CoreError::Config("Referência IGDB indisponível.".into()))
}

pub async fn search_descriptions(
    db: &NexusDatabase,
    game_id: Uuid,
    query: &str,
) -> Result<DescriptionSearch, CoreError> {
    db.get_game_detail(game_id).await?;
    if query.trim().len() < 2 || query.len() > 200 || query.chars().any(char::is_control) {
        return Err(CoreError::Config(
            "Informe de 2 a 200 caracteres para a busca.".into(),
        ));
    }
    let client = http_client()?;
    let mut result = DescriptionSearch {
        candidates: vec![],
        notices: vec![],
    };
    // Sources are independent: one outage must not hide the other results.
    if let (Ok(Some(id)), Ok(Some(password))) =
        (secret("screenscraper_id"), secret("screenscraper_secret"))
    {
        match screenscraper(&client, query, &id, &password).await {
            Ok(items) => result.candidates.extend(items),
            Err(_) => result
                .notices
                .push("ScreenScraper indisponível; verifique credenciais e cota.".into()),
        }
    } else {
        result.notices.push(
            "ScreenScraper: configure as credenciais de desenvolvedor para consultar e verifique o acesso ao cofre do Windows.".into(),
        );
    }
    match wikipedia(&client, query).await {
        Ok(items) => result.candidates.extend(items),
        Err(_) => result
            .notices
            .push("Wikipedia indisponível nesta consulta.".into()),
    }
    if let (Ok(Some(id)), Ok(Some(password))) = (secret("igdb_id"), secret("igdb_secret")) {
        match igdb(
            &client,
            &crate::game_media::search_title(query),
            &id,
            &password,
        )
        .await
        {
            Ok(items) => result.candidates.extend(items),
            Err(_) => result
                .notices
                .push("IGDB indisponível; verifique credenciais e cota.".into()),
        }
    } else {
        result
            .notices
            .push("IGDB: configure Client ID e Client Secret da Twitch para consultar e verifique o acesso ao cofre do Windows.".into());
    }
    if secret("rawg_key").ok().flatten().is_some() {
        match crate::game_media::rawg_candidates(query).await {
            Ok(items) => result.candidates.extend(items),
            Err(_) => result
                .notices
                .push("RAWG indisponível; verifique a chave e a cota.".into()),
        }
    }
    // Keep Portuguese sources ahead of English fallbacks.
    result.candidates.sort_by_key(|item| {
        (
            !item.language.starts_with("pt"),
            match item.source.as_str() {
                "screenscraper" => 0,
                "wikipedia" => 1,
                _ => 2,
            },
        )
    });
    let mut tx = db.pool().begin().await.map_err(DatabaseError::from)?;
    sqlx::query("DELETE FROM description_candidates WHERE game_id = ?1 OR created_at < ?2")
        .bind(game_id.to_string())
        .bind((chrono::Utc::now() - chrono::Duration::days(1)).to_rfc3339())
        .execute(&mut *tx)
        .await
        .map_err(DatabaseError::from)?;
    for item in &result.candidates {
        sqlx::query("INSERT INTO description_candidates (id,game_id,payload_json,created_at) VALUES (?1,?2,?3,?4)").bind(&item.id).bind(game_id.to_string()).bind(serde_json::to_string(item)?).bind(chrono::Utc::now().to_rfc3339()).execute(&mut *tx).await.map_err(DatabaseError::from)?;
    }
    tx.commit().await.map_err(DatabaseError::from)?;
    Ok(result)
}

pub async fn description_provenance(
    db: &NexusDatabase,
    game_id: Uuid,
) -> Result<Option<DescriptionProvenance>, CoreError> {
    db.get_game_detail(game_id).await?;
    Ok(sqlx::query_as("SELECT source,source_title,source_url,language,attribution,translated,manual FROM game_description_sources WHERE game_id=?1").bind(game_id.to_string()).fetch_optional(db.pool()).await.map_err(DatabaseError::from)?)
}

async fn persist_description(
    db: &NexusDatabase,
    game_id: Uuid,
    item: &DescriptionCandidate,
    text: &str,
    translated: bool,
    manual: bool,
    overwrite: bool,
) -> Result<GameDetail, CoreError> {
    let mut tx = db.pool().begin().await.map_err(DatabaseError::from)?;
    let now = chrono::Utc::now().to_rfc3339();
    let updated=sqlx::query("UPDATE games SET description=?2,updated_at=?3 WHERE id=?1 AND (?4 OR description IS NULL OR trim(description)='')").bind(game_id.to_string()).bind(text).bind(&now).bind(overwrite).execute(&mut *tx).await.map_err(DatabaseError::from)?;
    if updated.rows_affected() == 0 {
        tx.rollback().await.map_err(DatabaseError::from)?;
        return Ok(db.get_game_detail(game_id).await?);
    }
    sqlx::query("INSERT INTO game_description_sources (game_id,source,source_title,source_url,language,attribution,original_text,translated,manual,updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10) ON CONFLICT(game_id) DO UPDATE SET source=excluded.source,source_title=excluded.source_title,source_url=excluded.source_url,language=excluded.language,attribution=excluded.attribution,original_text=excluded.original_text,translated=excluded.translated,manual=excluded.manual,updated_at=excluded.updated_at")
        .bind(game_id.to_string()).bind(&item.source).bind(&item.title).bind(&item.source_url).bind(if translated{"pt-BR"}else{&item.language}).bind(&item.attribution).bind(&item.text).bind(translated).bind(manual).bind(now).execute(&mut *tx).await.map_err(DatabaseError::from)?;
    tx.commit().await.map_err(DatabaseError::from)?;
    Ok(db.get_game_detail(game_id).await?)
}

pub async fn apply_description(
    db: &NexusDatabase,
    game_id: Uuid,
    candidate_id: Uuid,
    translate: bool,
) -> Result<GameDetail, CoreError> {
    db.get_game_detail(game_id).await?;
    let json:Option<String>=sqlx::query_scalar("SELECT payload_json FROM description_candidates WHERE id=?1 AND game_id=?2 AND created_at >= ?3").bind(candidate_id.to_string()).bind(game_id.to_string()).bind((chrono::Utc::now()-chrono::Duration::days(1)).to_rfc3339()).fetch_optional(db.pool()).await.map_err(DatabaseError::from)?;
    let item: DescriptionCandidate =
        serde_json::from_str(&json.ok_or_else(|| {
            CoreError::Config("Resultado expirado. Faça uma nova busca.".into())
        })?)?;
    let text = if translate {
        let key = secret("deepl_key")?.ok_or_else(|| {
            CoreError::Config("Configure uma chave DeepL API Free para traduzir.".into())
        })?;
        let value = fetch_payload(
            http_client()?
                .post("https://api-free.deepl.com/v2/translate")
                .header("Authorization", format!("DeepL-Auth-Key {key}"))
                .json(&serde_json::json!({"text":[item.text],"target_lang":"PT-BR"})),
        )
        .await?;
        value
            .pointer("/translations/0/text")
            .and_then(Value::as_str)
            .filter(|text| !text.trim().is_empty())
            .ok_or_else(|| CoreError::Config("A tradução não retornou texto.".into()))?
            .to_owned()
    } else {
        item.text.clone()
    };
    persist_description(db, game_id, &item, &text, translate, false, true).await
}

pub async fn save_manual_description(
    db: &NexusDatabase,
    game_id: Uuid,
    text: &str,
) -> Result<GameDetail, CoreError> {
    let game = db.get_game_detail(game_id).await?;
    if text.trim().is_empty() || text.len() > 64000 {
        return Err(CoreError::Config(
            "A descrição deve ter entre 1 e 64.000 bytes.".into(),
        ));
    }
    let existing = description_provenance(db, game_id).await?;
    let mut item = candidate(
        "manual",
        &game.canonical_title,
        text,
        "pt-BR",
        String::new(),
        "Edição manual",
    );
    if let Some(source) = existing {
        item.source = source.source;
        item.source_url = source.source_url;
        item.attribution = source.attribution;
        item.title = source.source_title;
    }
    persist_description(db, game_id, &item, text.trim(), false, true, true).await
}

/// Fetch only for a canonical game with a verified store link/alias. Never guess by title.
pub async fn fill_missing_description(
    db: &NexusDatabase,
    id: Uuid,
) -> Result<GameDetail, CoreError> {
    let game = db.get_game_detail(id).await?;
    if game
        .description
        .as_deref()
        .is_some_and(|text| !text.trim().is_empty())
    {
        return Ok(game);
    }
    let links: Vec<(String, String)> = sqlx::query_as(
        "SELECT provider_id, external_id FROM provider_games WHERE game_id = ?1 AND provider_id IN ('steam', 'gog')
         UNION SELECT alias_provider_id, alias_external_id FROM game_external_aliases WHERE game_id = ?1 AND alias_provider_id IN ('steam', 'gog')",
    ).bind(id.to_string()).fetch_all(db.pool()).await.map_err(DatabaseError::from)?;
    let mut links: Vec<_> = links
        .into_iter()
        .filter(|(_, id)| valid_app_id(id))
        .collect();
    links.sort_by_key(|(provider, _)| provider != "steam");
    if links.is_empty() {
        return Ok(game);
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| {
            CoreError::Config("Não foi possível preparar a consulta de descrição.".into())
        })?;
    let mut last_error = None;
    for (provider, external_id) in links.into_iter().take(4) {
        let request = if provider == "steam" {
            client
                .get("https://store.steampowered.com/api/appdetails")
                .query(&[
                    ("appids", external_id.as_str()),
                    ("l", "brazilian"),
                    ("filters", "basic,categories"),
                ])
        } else {
            client
                .get(format!("https://api.gog.com/products/{external_id}"))
                .query(&[("expand", "description")])
        };
        let payload = match fetch_payload(request).await {
            Ok(payload) => payload,
            Err(error) => {
                last_error = Some(error);
                continue;
            }
        };
        let description = if provider == "steam" {
            if let Some(data) = payload.get(&external_id).and_then(|v| v.get("data")) {
                let mut steam_features: Vec<String> = Vec::new();
                let mut ctrl = data
                    .get("controller_support")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(str::to_string);
                if let Some(cats) = data.get("categories").and_then(Value::as_array) {
                    for cat in cats {
                        match cat.get("id").and_then(Value::as_u64) {
                            Some(28) => {
                                ctrl = Some("full".into());
                                steam_features.push("Controller Support".into());
                            }
                            Some(18) => {
                                if ctrl.is_none() {
                                    ctrl = Some("partial".into());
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
                if ctrl.is_some() || !steam_features.is_empty() {
                    let _ = db
                        .merge_game_feature_metadata(id, ctrl.as_deref(), &steam_features)
                        .await;
                }
            }
            steam_description(&payload, &external_id)
        } else {
            gog_description(&payload, &external_id)
        };
        if let Some(description) = description {
            let source_url = if provider == "steam" {
                format!("https://store.steampowered.com/app/{external_id}/")
            } else {
                format!("https://api.gog.com/products/{external_id}?expand=description")
            };
            let item = candidate(
                &provider,
                &game.canonical_title,
                &description,
                if provider == "steam" {
                    "pt-BR solicitado"
                } else {
                    "não informado"
                },
                source_url,
                &provider,
            );
            return persist_description(db, id, &item, &description, false, false, false).await;
        }
    }
    if let Some(error) = last_error {
        return Err(error);
    }
    Ok(db.get_game_detail(id).await?)
}

pub(crate) async fn fetch_payload(request: reqwest::RequestBuilder) -> Result<Value, CoreError> {
    let mut response = request
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|_| {
            CoreError::Config(
                "Loja indisponível para consultar a descrição. Tente novamente mais tarde.".into(),
            )
        })?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| CoreError::Config("Falha ao receber a descrição da loja.".into()))?
    {
        if bytes.len() + chunk.len() > 2 * 1024 * 1024 {
            return Err(CoreError::Config(
                "Resposta de descrição acima do limite permitido.".into(),
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes)
        .map_err(|_| CoreError::Config("A fonte retornou uma resposta inválida.".into()))
}

fn gog_description(payload: &Value, product_id: &str) -> Option<String> {
    if payload.get("id")?.as_u64()?.to_string() != product_id {
        return None;
    }
    let description = payload.get("description")?;
    ["lead", "full"]
        .iter()
        .filter_map(|key| description.get(key).and_then(Value::as_str))
        .map(plain_description)
        .find(|text| !text.is_empty())
}

fn valid_app_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 10
        && value.bytes().all(|b| b.is_ascii_digit())
        && value != "0"
}

fn steam_description(payload: &Value, app_id: &str) -> Option<String> {
    let entry = payload.get(app_id)?;
    if entry.get("success")?.as_bool() != Some(true) {
        return None;
    }
    let data = entry.get("data")?;
    [
        "short_description",
        "about_the_game",
        "detailed_description",
    ]
    .iter()
    .filter_map(|key| data.get(key).and_then(Value::as_str))
    .map(plain_description)
    .find(|text| !text.is_empty())
}

/// External markup is converted to text and is never rendered as privileged HTML.
fn plain_description(value: &str) -> String {
    let mut text = String::new();
    let mut inside_tag = false;
    for character in value.chars().take(64_000) {
        match character {
            '<' => {
                inside_tag = true;
                text.push(' ');
            }
            '>' => inside_tag = false,
            _ if !inside_tag => text.push(character),
            _ => {}
        }
    }
    text.replace("&nbsp;", " ")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_candidates_and_ignores_disambiguation_and_missing_text() {
        let wiki = serde_json::json!({"query":{"pages":[{"pageid":42,"title":"Original game","extract":"Uma aventura."},{"pageid":43,"title":"Ambiguous","extract":"Options","pageprops":{"disambiguation":""}},{"pageid":44,"title":"Empty"}]}});
        let results = parse_wikipedia(&wiki);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].language, "pt");
        assert!(results[0].source_url.ends_with("curid=42"));
        let ss = serde_json::json!({"response":{"jeux":[{"id":"12","noms":[{"region":"wor","text":"Original game"}],"systeme":{"text":"Nintendo 64"},"synopsis":[{"langue":"en","text":"English"},{"langue":"pt","text":"Português"}]}]}});
        let results = parse_screenscraper(&ss);
        assert_eq!(results[0].text, "Português");
        assert!(results[0].title.contains("Nintendo 64"));
        let igdb = serde_json::json!([{"id":12,"name":"Original game","summary":"English","url":"https://untrusted.example/game","platforms":[{"name":"Nintendo 64"}]}]);
        assert_eq!(parse_igdb(&igdb)[0].source_url, "https://www.igdb.com");
    }

    #[tokio::test]
    async fn caches_sources_preserves_manual_edits_and_rejects_foreign_candidates()
    -> Result<(), Box<dyn std::error::Error>> {
        let db = NexusDatabase::connect_in_memory().await?;
        let id = Uuid::new_v4();
        let other = Uuid::new_v4();
        for game in [id, other] {
            sqlx::query("INSERT INTO games (id,canonical_title,sort_title,data_source,created_at,updated_at) VALUES (?1,'Test','test','manual',?2,?2)").bind(game.to_string()).bind(chrono::Utc::now().to_rfc3339()).execute(db.pool()).await?;
        }
        let item = candidate(
            "wikipedia",
            "Original game",
            "Original",
            "pt",
            "https://pt.wikipedia.org/?curid=42".into(),
            "Wikipedia · CC BY-SA 4.0",
        );
        sqlx::query("INSERT INTO description_candidates VALUES (?1,?2,?3,?4)")
            .bind(&item.id)
            .bind(id.to_string())
            .bind(serde_json::to_string(&item)?)
            .bind(chrono::Utc::now().to_rfc3339())
            .execute(db.pool())
            .await?;
        assert!(
            apply_description(&db, other, Uuid::parse_str(&item.id)?, false)
                .await
                .is_err()
        );
        let result = apply_description(&db, id, Uuid::parse_str(&item.id)?, false).await?;
        assert_eq!(result.description.as_deref(), Some("Original"));
        save_manual_description(&db, id, "Minha descrição").await?;
        let result =
            persist_description(&db, id, &item, "Should not replace", false, false, false).await?;
        assert_eq!(result.description.as_deref(), Some("Minha descrição"));
        let provenance = description_provenance(&db, id)
            .await?
            .ok_or("missing provenance")?;
        assert!(provenance.manual);
        assert_eq!(provenance.attribution, "Wikipedia · CC BY-SA 4.0");
        sqlx::query("UPDATE description_candidates SET created_at='2000-01-01T00:00:00+00:00'")
            .execute(db.pool())
            .await?;
        assert!(
            apply_description(&db, id, Uuid::parse_str(&item.id)?, false)
                .await
                .is_err()
        );
        Ok(())
    }
    #[test]
    fn reads_gog_description_only_for_the_matching_product() {
        let payload = serde_json::json!({"id":1207658924u64,"description":{"lead":"<p>Aventura &amp; magia</p>"}});
        assert_eq!(
            gog_description(&payload, "1207658924").as_deref(),
            Some("Aventura & magia")
        );
        assert!(gog_description(&payload, "123").is_none());
    }
    #[test]
    fn rejects_noncanonical_ids() {
        for invalid in ["", "0", "208650&l=x", "../208650", "99999999999"] {
            assert!(!valid_app_id(invalid));
        }
        assert!(valid_app_id("208650"));
    }
    #[test]
    fn parses_only_matching_successful_game() {
        let payload = serde_json::json!({"208650":{"success":true,"data":{"short_description":"Batman &amp; Robin <b>juntos</b>."}}});
        assert_eq!(
            steam_description(&payload, "208650").as_deref(),
            Some("Batman & Robin juntos .")
        );
        assert!(steam_description(&payload, "123").is_none());
        assert!(steam_description(&serde_json::json!({"1":{"success":false}}), "1").is_none());
    }
    #[test]
    fn falls_back_from_empty_summary_without_html() {
        let payload = serde_json::json!({"1":{"success":true,"data":{"short_description":"  ","about_the_game":"<p>Aventura</p><br>em Gotham"}}});
        assert_eq!(
            steam_description(&payload, "1").as_deref(),
            Some("Aventura em Gotham")
        );
    }
}
