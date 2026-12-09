use std::collections::HashMap;
use std::time::Duration;

use nexus_domain::{WishlistDealsPatch, WishlistItemView, WishlistSyncSummary};
use serde::Deserialize;
use uuid::Uuid;

use crate::CoreError;
use crate::service::NexusCore;

const STEAM_WISHLIST_URL: &str = "https://api.steampowered.com/IWishlistService/GetWishlist/v1/";
const STEAM_APPDETAILS_URL: &str = "https://store.steampowered.com/api/appdetails";
const ITAD_LOOKUP_URL: &str = "https://api.isthereanydeal.com/games/lookup/v1";
const ITAD_SEARCH_URL: &str = "https://api.isthereanydeal.com/games/search/v1";
const ITAD_PRICES_URL: &str = "https://api.isthereanydeal.com/games/prices/v3";

#[derive(Debug, Deserialize)]
struct SteamWishlistEnvelope {
    response: Option<SteamWishlistResponse>,
}

#[derive(Debug, Deserialize)]
struct SteamWishlistResponse {
    #[serde(default)]
    items: Vec<SteamWishlistEntry>,
}

#[derive(Debug, Deserialize)]
struct SteamWishlistEntry {
    appid: i64,
    #[serde(default)]
    priority: i32,
}

#[derive(Debug, Deserialize)]
struct ItadLookupResponse {
    found: Option<bool>,
    game: Option<ItadGameRef>,
}

#[derive(Debug, Deserialize)]
struct ItadGameRef {
    id: String,
}

#[derive(Debug, Deserialize)]
struct ItadPriceEntry {
    id: String,
    #[serde(rename = "historyLow")]
    history_low: Option<ItadHistoryLow>,
    #[serde(default)]
    deals: Vec<ItadDeal>,
}

#[derive(Debug, Deserialize)]
struct ItadHistoryLow {
    all: Option<ItadAmount>,
}

#[derive(Debug, Deserialize)]
struct ItadDeal {
    shop: Option<ItadShop>,
    price: Option<ItadAmount>,
    cut: Option<i32>,
    url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ItadShop {
    name: String,
}

#[derive(Debug, Deserialize)]
struct ItadAmount {
    #[serde(rename = "amountInt")]
    amount_int: Option<i64>,
    currency: Option<String>,
}

fn http_client() -> Result<reqwest::Client, CoreError> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("NEXUS-Gaming-Hub/0.1")
        .build()
        .map_err(|e| CoreError::Config(format!("Erro ao criar cliente HTTP: {e}")))
}

fn map_steam_priority(raw: i32) -> i32 {
    if raw <= 0 {
        2
    } else if raw <= 5 {
        1
    } else if raw <= 20 {
        2
    } else {
        3
    }
}

impl NexusCore {
    /// Synchronizes the user's Steam Wishlist (official `IWishlistService/GetWishlist/v1`)
    /// and refreshes BRL prices from Steam Store + multi-store deals from IsThereAnyDeal.
    pub async fn sync_steam_wishlist(&self) -> Result<WishlistSyncSummary, CoreError> {
        let steam_status = self.steam_web_api_status().await?;
        let steam_id = steam_status.steam_id.ok_or_else(|| {
            CoreError::Config(
                "Configure seu SteamID64 em Configurações → APIs e credenciais de provedores."
                    .into(),
            )
        })?;

        let client = http_client()?;
        let mut params = vec![("steamid", steam_id.as_str())];
        let api_key = self.steam_api.load_api_key().ok().flatten();
        if let Some(ref key) = api_key {
            params.push(("key", key.as_str()));
        }

        let resp = client
            .get(STEAM_WISHLIST_URL)
            .query(&params)
            .send()
            .await
            .map_err(|e| CoreError::Config(format!("Falha ao consultar Wishlist da Steam: {e}")))?;

        if !resp.status().is_success() {
            return Err(CoreError::Config(format!(
                "Steam retornou HTTP {} ao consultar a Wishlist (verifique se a lista de desejos está pública ou se a Steam Web API Key está configurada).",
                resp.status()
            )));
        }

        let envelope: SteamWishlistEnvelope = resp.json().await.map_err(|e| {
            CoreError::Config(format!("Resposta inválida da Wishlist da Steam: {e}"))
        })?;
        let mut entries = envelope.response.map(|r| r.items).unwrap_or_default();
        entries.sort_by_key(|e| {
            if e.priority == 0 {
                i32::MAX
            } else {
                e.priority
            }
        });

        let existing_items = self.db().list_wishlist_items().await?;
        let existing_titles: HashMap<i64, String> = existing_items
            .iter()
            .filter_map(|item| item.steam_appid.map(|id| (id, item.title.clone())))
            .collect();

        // Batch-fetch missing titles via official Steam IStoreBrowseService/GetItems/v1 (50 per request)
        let missing_ids: Vec<i64> = entries
            .iter()
            .map(|e| e.appid)
            .filter(|id| !existing_titles.contains_key(id))
            .collect();
        let fetched_titles = fetch_steam_titles_batch(&client, &missing_ids).await;

        let mut synced = 0usize;
        for entry in &entries {
            let title = existing_titles
                .get(&entry.appid)
                .or_else(|| fetched_titles.get(&entry.appid))
                .cloned()
                .unwrap_or_else(|| format!("Steam App {}", entry.appid));
            let priority = map_steam_priority(entry.priority);
            self.db()
                .upsert_steam_wishlist_item(entry.appid, &title, priority)
                .await?;
            synced += 1;
        }

        let mut summary = self.refresh_wishlist_deals().await?;
        summary.steam_synced = synced;
        if entries.is_empty() {
            summary.notices.push(
                "Nenhum item retornado pela Wishlist da Steam. Verifique a privacidade da lista de desejos na conta Steam."
                    .into(),
            );
        }
        Ok(summary)
    }

    /// Refreshes current BRL prices/discounts from Steam Store (for Steam items)
    /// and multi-store best deals + historical lows from IsThereAnyDeal API v2 (for all items).
    pub async fn refresh_wishlist_deals(&self) -> Result<WishlistSyncSummary, CoreError> {
        let items = self.db().list_wishlist_items().await?;
        let client = http_client()?;
        let mut patches: HashMap<Uuid, WishlistDealsPatch> = HashMap::new();
        let mut notices = Vec::new();

        // 1. Steam Store BRL prices in batches of 25
        let steam_items: Vec<&WishlistItemView> =
            items.iter().filter(|i| i.steam_appid.is_some()).collect();
        for chunk in steam_items.chunks(25) {
            let ids: Vec<String> = chunk
                .iter()
                .filter_map(|i| i.steam_appid.map(|id| id.to_string()))
                .collect();
            if ids.is_empty() {
                continue;
            }
            if let Ok(resp) = client
                .get(STEAM_APPDETAILS_URL)
                .query(&[
                    ("appids", ids.join(",").as_str()),
                    ("cc", "br"),
                    ("filters", "price_overview"),
                ])
                .send()
                .await
                && let Ok(map) = resp.json::<HashMap<String, serde_json::Value>>().await
            {
                for item in chunk {
                    if let Some(appid) = item.steam_appid
                        && let Some(env) = map.get(&appid.to_string())
                        && env.get("success").and_then(serde_json::Value::as_bool) == Some(true)
                        && let Some(price) = env.get("data").and_then(|d| d.get("price_overview"))
                    {
                        let final_price = price.get("final").and_then(serde_json::Value::as_i64);
                        if final_price.is_none() {
                            continue;
                        }
                        let patch = patches.entry(item.id).or_default();
                        patch.current_price_cents = final_price;
                        patch.original_price_cents =
                            price.get("initial").and_then(serde_json::Value::as_i64);
                        patch.discount_percent = price
                            .get("discount_percent")
                            .and_then(serde_json::Value::as_i64)
                            .map(|v| v as i32);
                        patch.currency = price
                            .get("currency")
                            .and_then(serde_json::Value::as_str)
                            .map(str::to_string)
                            .or_else(|| Some("BRL".to_string()));
                    }
                }
            }
        }

        // 2. IsThereAnyDeal API v2 (best multi-store deal + historical low)
        let itad_key = crate::descriptions::secret("itad_key").ok().flatten();
        let itad_configured = itad_key.as_deref().is_some_and(|k| !k.trim().is_empty());
        if let Some(key) = itad_key.filter(|k| !k.trim().is_empty()) {
            let mut itad_id_by_item: HashMap<String, Uuid> = HashMap::new();
            for item in &items {
                let itad_id = if let Some(appid) = item.steam_appid {
                    lookup_itad_by_appid(&client, &key, appid).await
                } else {
                    search_itad_by_title(&client, &key, &item.title).await
                };
                if let Some(id) = itad_id {
                    itad_id_by_item.insert(id, item.id);
                }
            }

            let all_ids: Vec<String> = itad_id_by_item.keys().cloned().collect();
            for chunk in all_ids.chunks(25) {
                if let Ok(resp) = client
                    .post(ITAD_PRICES_URL)
                    .query(&[("key", key.as_str()), ("country", "BR")])
                    .json(&chunk)
                    .send()
                    .await
                    && let Ok(entries) = resp.json::<Vec<ItadPriceEntry>>().await
                {
                    for entry in entries {
                        let Some(&item_id) = itad_id_by_item.get(&entry.id) else {
                            continue;
                        };
                        let patch = patches.entry(item_id).or_default();
                        if let Some(low) = entry
                            .history_low
                            .as_ref()
                            .and_then(|h| h.all.as_ref())
                            .and_then(|a| a.amount_int)
                        {
                            patch.historical_low_cents = Some(low);
                        }
                        if let Some(best) = entry
                            .deals
                            .iter()
                            .filter(|d| d.price.as_ref().and_then(|p| p.amount_int).is_some())
                            .min_by_key(|d| {
                                d.price
                                    .as_ref()
                                    .and_then(|p| p.amount_int)
                                    .unwrap_or(i64::MAX)
                            })
                        {
                            patch.best_deal_store = best.shop.as_ref().map(|s| s.name.clone());
                            patch.best_deal_price_cents =
                                best.price.as_ref().and_then(|p| p.amount_int);
                            patch.best_deal_discount_percent = best.cut;
                            patch.best_deal_url = best.url.clone();
                            if patch.currency.is_none() {
                                patch.currency = best
                                    .price
                                    .as_ref()
                                    .and_then(|p| p.currency.clone())
                                    .or_else(|| Some("BRL".to_string()));
                            }
                        }
                    }
                }
            }
        } else {
            notices.push(
                "Configure sua chave gratuita do IsThereAnyDeal em Configurações → APIs para ver descontos em outras lojas e menor preço histórico."
                    .into(),
            );
        }

        let mut updated = 0usize;
        for (item_id, patch) in &patches {
            self.db().update_wishlist_deals(*item_id, patch).await?;
            updated += 1;
        }

        Ok(WishlistSyncSummary {
            steam_synced: 0,
            deals_updated: updated,
            itad_configured,
            notices,
        })
    }
}

const STEAM_STORE_BROWSE_URL: &str =
    "https://api.steampowered.com/IStoreBrowseService/GetItems/v1/";

#[derive(Debug, Deserialize)]
struct StoreBrowseEnvelope {
    response: Option<StoreBrowseResponse>,
}

#[derive(Debug, Deserialize)]
struct StoreBrowseResponse {
    #[serde(default)]
    store_items: Vec<StoreBrowseItem>,
}

#[derive(Debug, Deserialize)]
struct StoreBrowseItem {
    appid: Option<i64>,
    name: Option<String>,
}

async fn fetch_steam_titles_batch(
    client: &reqwest::Client,
    appids: &[i64],
) -> HashMap<i64, String> {
    let mut titles = HashMap::new();
    for chunk in appids.chunks(50) {
        let ids_json: Vec<serde_json::Value> = chunk
            .iter()
            .map(|id| serde_json::json!({ "appid": id }))
            .collect();
        let input = serde_json::json!({
            "ids": ids_json,
            "context": { "language": "brazilian", "country_code": "BR" },
            "data_request": { "include_basic_info": true }
        });
        if let Ok(input_str) = serde_json::to_string(&input)
            && let Ok(resp) = client
                .get(STEAM_STORE_BROWSE_URL)
                .query(&[("input_json", input_str.as_str())])
                .send()
                .await
            && let Ok(env) = resp.json::<StoreBrowseEnvelope>().await
            && let Some(body) = env.response
        {
            for item in body.store_items {
                if let (Some(id), Some(name)) = (item.appid, item.name)
                    && !name.trim().is_empty()
                {
                    titles.insert(id, name);
                }
            }
        }
    }
    titles
}

async fn lookup_itad_by_appid(client: &reqwest::Client, key: &str, appid: i64) -> Option<String> {
    let resp = client
        .get(ITAD_LOOKUP_URL)
        .query(&[("key", key), ("appid", appid.to_string().as_str())])
        .send()
        .await
        .ok()?;
    let body: ItadLookupResponse = resp.json().await.ok()?;
    if body.found.unwrap_or(false) {
        body.game.map(|g| g.id)
    } else {
        None
    }
}

async fn search_itad_by_title(client: &reqwest::Client, key: &str, title: &str) -> Option<String> {
    let resp = client
        .get(ITAD_SEARCH_URL)
        .query(&[("key", key), ("title", title), ("results", "1")])
        .send()
        .await
        .ok()?;
    let results: Vec<ItadGameRef> = resp.json().await.ok()?;
    results.into_iter().next().map(|g| g.id)
}
