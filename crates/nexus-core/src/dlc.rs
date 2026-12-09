use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Duration;

use nexus_domain::{GameDlcItem, GameDlcsView};
use serde::Deserialize;
use uuid::Uuid;

use crate::CoreError;
use crate::service::NexusCore;

const STEAM_APPDETAILS_URL: &str = "https://store.steampowered.com/api/appdetails";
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
    assets: Option<StoreBrowseAssets>,
}

#[derive(Debug, Deserialize)]
struct StoreBrowseAssets {
    asset_url_format: Option<String>,
    header: Option<String>,
}

fn http_client() -> Result<reqwest::Client, CoreError> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("NEXUS-Gaming-Hub/0.1")
        .build()
        .map_err(|e| CoreError::Config(format!("Erro ao criar cliente HTTP: {e}")))
}

/// Reads Steam `appmanifest_{appid}.acf` in read-only mode to collect installed depot IDs.
/// In Steam, DLC depot IDs are frequently equal to the DLC appid or `appid + 1`.
fn detect_installed_steam_depots(install_path: &str, appid: i64) -> HashSet<i64> {
    let mut depots = HashSet::new();
    let path = Path::new(install_path);
    // Typical layout: <library>/steamapps/common/<GameFolder> -> parent().parent() is steamapps
    let Some(steamapps) = path.parent().and_then(Path::parent) else {
        return depots;
    };
    let manifest_path = steamapps.join(format!("appmanifest_{appid}.acf"));
    let Ok(content) = std::fs::read_to_string(&manifest_path) else {
        return depots;
    };

    let mut in_depots = false;
    let mut brace_depth = 0i32;
    for raw_line in content.lines() {
        let line = raw_line.trim();
        if !in_depots {
            if line.eq_ignore_ascii_case("\"InstalledDepots\"")
                || line.eq_ignore_ascii_case("\"MountedDepots\"")
            {
                in_depots = true;
                brace_depth = 0;
            }
            continue;
        }
        if line == "{" {
            brace_depth += 1;
            continue;
        }
        if line == "}" {
            brace_depth -= 1;
            if brace_depth <= 0 {
                in_depots = false;
            }
            continue;
        }
        if brace_depth == 1
            && let Some(quoted) = line.strip_prefix('"')
            && let Some(end) = quoted.find('"')
            && let Ok(depot_id) = quoted[..end].parse::<i64>()
        {
            depots.insert(depot_id);
        } else if brace_depth == 2 && line.to_ascii_lowercase().starts_with("\"dlcappid\"") {
            let parts: Vec<&str> = line.split('"').collect();
            if parts.len() >= 4
                && let Ok(dlc_id) = parts[3].trim().parse::<i64>()
            {
                depots.insert(dlc_id);
            }
        }
    }
    depots
}

impl NexusCore {
    /// Returns the DLC catalog for the requested store version of a game:
    /// - `"steam"` -> Steam Store official `appdetails` + `IStoreBrowseService` + local manifest check
    /// - `"epic"` -> Offline owned DLCs/extras from Epic's `catcache.bin` + installed manifests
    pub async fn get_game_dlcs(
        &self,
        game_id: Uuid,
        provider_id: Option<&str>,
    ) -> Result<GameDlcsView, CoreError> {
        let detail = self.db().get_game_detail(game_id).await?;

        let selected_provider = provider_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .or(detail.preferred_provider_id.as_deref())
            .or_else(|| {
                detail
                    .provider_games
                    .first()
                    .map(|p| p.provider_id.as_str())
            });

        if selected_provider == Some("epic") {
            let Some(epic_pg) = detail
                .provider_games
                .iter()
                .find(|pg| pg.provider_id == "epic")
            else {
                return Ok(GameDlcsView {
                    supported: false,
                    provider_id: Some("epic".into()),
                    installed_count: 0,
                    total_count: 0,
                    items: Vec::new(),
                    notice: None,
                });
            };

            let epic_dlcs =
                nexus_providers::EpicProvider::list_owned_dlcs_for_game(&epic_pg.external_id);
            let installed_count = epic_dlcs.iter().filter(|d| d.installed).count();
            let total_count = epic_dlcs.len();
            let items: Vec<GameDlcItem> = epic_dlcs
                .into_iter()
                .enumerate()
                .map(|(idx, dlc)| {
                    let encoded_q = dlc.title.replace(' ', "%20");
                    GameDlcItem {
                        appid: (idx as i64) + 1,
                        name: dlc.title,
                        installed: dlc.installed,
                        header_url: dlc.header_url,
                        store_url: format!(
                            "https://store.epicgames.com/pt-BR/browse?q={encoded_q}"
                        ),
                        price_cents: None,
                        discount_percent: None,
                        currency: None,
                    }
                })
                .collect();

            return Ok(GameDlcsView {
                supported: true,
                provider_id: Some("epic".into()),
                installed_count,
                total_count,
                items,
                notice: Some("DLCs e extras presentes na sua conta Epic Games.".into()),
            });
        }

        if selected_provider != Some("steam") {
            return Ok(GameDlcsView {
                supported: false,
                provider_id: selected_provider.map(str::to_string),
                installed_count: 0,
                total_count: 0,
                items: Vec::new(),
                notice: Some("Catálogo de DLCs disponível para versões Steam e Epic Games.".into()),
            });
        }

        let steam_pg = detail
            .provider_games
            .iter()
            .find(|pg| pg.provider_id == "steam");
        let Some(steam_appid) = steam_pg.and_then(|pg| pg.external_id.parse::<i64>().ok()) else {
            return Ok(GameDlcsView {
                supported: false,
                provider_id: Some("steam".into()),
                installed_count: 0,
                total_count: 0,
                items: Vec::new(),
                notice: Some("Catálogo de DLCs disponível para versões Steam e Epic Games.".into()),
            });
        };

        let client = http_client()?;
        let resp = client
            .get(STEAM_APPDETAILS_URL)
            .query(&[
                ("appids", steam_appid.to_string().as_str()),
                ("cc", "br"),
                ("l", "portuguese"),
            ])
            .send()
            .await
            .map_err(|e| CoreError::Config(format!("Falha ao consultar DLCs na Steam: {e}")))?;

        let map: HashMap<String, serde_json::Value> = resp
            .json()
            .await
            .map_err(|e| CoreError::Config(format!("Resposta inválida da Steam Store: {e}")))?;

        let dlc_ids: Vec<i64> = map
            .get(&steam_appid.to_string())
            .filter(|v| v.get("success").and_then(serde_json::Value::as_bool) == Some(true))
            .and_then(|v| v.get("data"))
            .and_then(|d| d.get("dlc"))
            .and_then(serde_json::Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(serde_json::Value::as_i64)
                    .take(40)
                    .collect()
            })
            .unwrap_or_default();

        if dlc_ids.is_empty() {
            return Ok(GameDlcsView {
                supported: true,
                provider_id: Some("steam".into()),
                installed_count: 0,
                total_count: 0,
                items: Vec::new(),
                notice: None,
            });
        }

        // Detect installed depots from local Steam appmanifest (read-only)
        let mut installed_depots = HashSet::new();
        for inst in &detail.installations {
            if inst.provider_id == "steam" {
                installed_depots.extend(detect_installed_steam_depots(
                    &inst.install_path,
                    steam_appid,
                ));
            }
        }

        // Batch-fetch DLC names & exact asset URLs via IStoreBrowseService/GetItems/v1
        let mut names: HashMap<i64, String> = HashMap::new();
        let mut headers: HashMap<i64, String> = HashMap::new();
        for chunk in dlc_ids.chunks(50) {
            let ids_json: Vec<serde_json::Value> = chunk
                .iter()
                .map(|id| serde_json::json!({ "appid": id }))
                .collect();
            let input = serde_json::json!({
                "ids": ids_json,
                "context": { "language": "brazilian", "country_code": "BR" },
                "data_request": { "include_basic_info": true, "include_assets": true }
            });
            if let Ok(input_str) = serde_json::to_string(&input)
                && let Ok(r) = client
                    .get(STEAM_STORE_BROWSE_URL)
                    .query(&[("input_json", input_str.as_str())])
                    .send()
                    .await
                && let Ok(env) = r.json::<StoreBrowseEnvelope>().await
                && let Some(body) = env.response
            {
                for item in body.store_items {
                    let Some(id) = item.appid else { continue };
                    if let Some(name) = item.name
                        && !name.trim().is_empty()
                    {
                        names.insert(id, name);
                    }
                    if let Some(assets) = item.assets
                        && let (Some(fmt), Some(header)) = (assets.asset_url_format, assets.header)
                        && !header.trim().is_empty()
                    {
                        let rel = fmt.replace("${FILENAME}", &header);
                        headers.insert(
                            id,
                            format!(
                                "https://shared.fastly.steamstatic.com/store_item_assets/{rel}"
                            ),
                        );
                    }
                }
            }
        }

        // Batch-fetch BRL prices via appdetails?filters=price_overview
        type DlcPriceInfo = (Option<i64>, Option<i32>, Option<String>);
        let mut prices: HashMap<i64, DlcPriceInfo> = HashMap::new();
        for chunk in dlc_ids.chunks(25) {
            let ids: Vec<String> = chunk.iter().map(ToString::to_string).collect();
            if let Ok(r) = client
                .get(STEAM_APPDETAILS_URL)
                .query(&[
                    ("appids", ids.join(",").as_str()),
                    ("cc", "br"),
                    ("filters", "price_overview"),
                ])
                .send()
                .await
                && let Ok(pmap) = r.json::<HashMap<String, serde_json::Value>>().await
            {
                for &id in chunk {
                    if let Some(env) = pmap.get(&id.to_string())
                        && env.get("success").and_then(serde_json::Value::as_bool) == Some(true)
                        && let Some(price) = env.get("data").and_then(|d| d.get("price_overview"))
                    {
                        let final_price = price.get("final").and_then(serde_json::Value::as_i64);
                        let discount = price
                            .get("discount_percent")
                            .and_then(serde_json::Value::as_i64)
                            .map(|v| v as i32);
                        let currency = price
                            .get("currency")
                            .and_then(serde_json::Value::as_str)
                            .map(str::to_string)
                            .or_else(|| Some("BRL".into()));
                        prices.insert(id, (final_price, discount, currency));
                    }
                }
            }
        }

        let mut items: Vec<GameDlcItem> = dlc_ids
            .iter()
            .map(|&id| {
                let installed =
                    installed_depots.contains(&id) || installed_depots.contains(&(id + 1));
                let (price_cents, discount_percent, currency) =
                    prices.get(&id).cloned().unwrap_or((None, None, None));
                GameDlcItem {
                    appid: id,
                    name: names
                        .get(&id)
                        .cloned()
                        .unwrap_or_else(|| format!("DLC Steam #{id}")),
                    installed,
                    price_cents,
                    discount_percent,
                    currency,
                    store_url: format!("https://store.steampowered.com/app/{id}/"),
                    header_url: headers.get(&id).cloned().unwrap_or_else(|| {
                        format!(
                            "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{id}/header.jpg"
                        )
                    }),
                }
            })
            .collect();

        items.sort_by(|a, b| {
            b.installed
                .cmp(&a.installed)
                .then_with(|| a.name.cmp(&b.name))
        });
        let installed_count = items.iter().filter(|i| i.installed).count();
        let total_count = items.len();
        let notice = if detail
            .installations
            .iter()
            .all(|i| i.provider_id != "steam")
        {
            Some("Jogo não instalado localmente: exibindo catálogo de DLCs da Steam.".into())
        } else {
            None
        };

        Ok(GameDlcsView {
            supported: true,
            provider_id: Some("steam".into()),
            installed_count,
            total_count,
            items,
            notice,
        })
    }
}
