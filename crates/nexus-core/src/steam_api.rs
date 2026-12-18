use std::time::Duration;

use chrono::{DateTime, Utc};
use nexus_database::NexusDatabase;
use nexus_domain::{
    AccountConnectionStatus, AuthMethod, DiscoveredInstallation, DiscoveredLaunchTarget,
    EntitlementType, GameKind, InstallState, LaunchTargetKind, SteamWebApiStatus,
    SteamWebApiSyncSummary, UpsertAccountRecord, validate_launcher_uri,
};
use nexus_providers::SteamProvider;
use reqwest::Client;
use serde::Deserialize;
use tracing::{info, warn};

use crate::CoreError;

const STEAM_KEYRING_SERVICE: &str = "com.nexus.gaminghub.steam";
const STEAM_KEYRING_ACCOUNT: &str = "web_api_key";
const STEAM_ID_PREF_KEY: &str = "steam_web_api_steam_id";
const STEAM_OWNED_GAMES_ENDPOINT: &str =
    "https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/";

#[derive(Debug, Deserialize)]
struct SteamOwnedGamesEnvelope {
    response: Option<SteamOwnedGamesResponse>,
}

#[derive(Debug, Deserialize)]
struct SteamOwnedGamesResponse {
    #[serde(default)]
    games: Vec<SteamOwnedGameEntry>,
}

#[derive(Debug, Deserialize)]
struct SteamOwnedGameEntry {
    appid: u64,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    playtime_forever: i64,
    #[serde(default)]
    rtime_last_played: i64,
}

pub struct SteamWebApiService {
    db: NexusDatabase,
    http: Client,
}

impl SteamWebApiService {
    pub fn new(db: NexusDatabase) -> Result<Self, CoreError> {
        let http = Client::builder()
            .timeout(Duration::from_secs(20))
            .user_agent(concat!("NEXUS-Gaming-Hub/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| {
                CoreError::Config(format!("falha ao inicializar cliente HTTP Steam: {e}"))
            })?;
        Ok(Self { db, http })
    }

    fn keyring_entry() -> Result<keyring::Entry, CoreError> {
        keyring::Entry::new(STEAM_KEYRING_SERVICE, STEAM_KEYRING_ACCOUNT).map_err(|e| {
            CoreError::Credentials(format!("falha ao acessar Credential Manager: {e}"))
        })
    }

    pub(crate) fn load_api_key(&self) -> Result<Option<String>, CoreError> {
        let entry = Self::keyring_entry()?;
        match entry.get_password() {
            Ok(secret) => {
                let trimmed = secret.trim().to_string();
                if trimmed.is_empty() {
                    Ok(None)
                } else {
                    Ok(Some(trimmed))
                }
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(CoreError::Credentials(format!(
                "falha ao ler chave Steam Web API: {err}"
            ))),
        }
    }

    async fn load_saved_steam_id(&self) -> Result<Option<String>, CoreError> {
        let raw = self.db.get_preference(STEAM_ID_PREF_KEY).await?;
        Ok(raw.and_then(|json| {
            serde_json::from_str::<String>(&json)
                .ok()
                .filter(|s| !s.trim().is_empty())
        }))
    }

    pub async fn status(&self) -> Result<SteamWebApiStatus, CoreError> {
        let configured = self.load_api_key()?.is_some();
        let saved = self.load_saved_steam_id().await?;
        let detected = SteamProvider::new().detect_local_steam_id64();
        Ok(SteamWebApiStatus {
            configured,
            steam_id: saved.or_else(|| detected.clone()),
            detected_steam_id: detected,
            storage_backend: "Windows Credential Manager".into(),
        })
    }

    pub async fn configure(
        &self,
        raw_key: Option<&str>,
        raw_steam_id: Option<&str>,
    ) -> Result<SteamWebApiStatus, CoreError> {
        if let Some(key) = raw_key {
            let trimmed = key.trim();
            if trimmed.len() < 16 || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
                return Err(CoreError::Config(
                    "Chave Steam Web API inválida (verifique se copiou a chave hexadecimal de 32 caracteres).".into(),
                ));
            }
            let entry = Self::keyring_entry()?;
            entry.set_password(trimmed).map_err(|e| {
                CoreError::Credentials(format!("falha ao salvar chave Steam Web API: {e}"))
            })?;
            info!("Chave Steam Web API salva no Windows Credential Manager");
        }

        if let Some(sid) = raw_steam_id {
            let trimmed = sid.trim();
            if !trimmed.is_empty() {
                if trimmed.len() < 15 || !trimmed.chars().all(|c| c.is_ascii_digit()) {
                    return Err(CoreError::Config(
                        "SteamID64 inválido (deve conter apenas dígitos, ex.: 76561198000000000)."
                            .into(),
                    ));
                }
                let encoded = serde_json::to_string(trimmed)?;
                self.db.set_preference(STEAM_ID_PREF_KEY, &encoded).await?;
            }
        }

        let st = self.status().await?;
        if st.configured
            && let Some(ref sid) = st.steam_id
        {
            // Keep `accounts` table synchronized without downgrading an OpenID-verified Steam account
            let existing = self.db.get_account_for_provider("steam").await?;
            let is_openid = existing
                .as_ref()
                .is_some_and(|(a, _)| a.auth_method == AuthMethod::OpenId);
            if !is_openid {
                let _ = self
                    .db
                    .upsert_account(&UpsertAccountRecord {
                        provider_id: "steam".into(),
                        external_account_id: sid.clone(),
                        display_name: format!("Steam {sid}"),
                        avatar_url: None,
                        auth_method: AuthMethod::ApiKey,
                        credential_ref: STEAM_KEYRING_ACCOUNT.into(),
                        status: AccountConnectionStatus::Connected,
                        scopes: vec!["owned_games:read".into()],
                        expires_at: None,
                    })
                    .await;
            }
        }
        Ok(st)
    }

    pub async fn delete_credentials(&self) -> Result<SteamWebApiStatus, CoreError> {
        let entry = Self::keyring_entry()?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {
                info!("Chave Steam Web API removida do Windows Credential Manager");
            }
            Err(err) => {
                return Err(CoreError::Credentials(format!(
                    "falha ao remover chave Steam Web API: {err}"
                )));
            }
        }
        // Only remove the `accounts` row if it was backed purely by ApiKey (preserve OpenID if connected)
        if let Ok(Some((acc, _))) = self.db.get_account_for_provider("steam").await
            && acc.auth_method == AuthMethod::ApiKey
        {
            let _ = self.db.delete_account_for_provider("steam").await;
        }
        self.status().await
    }

    /// Fetches all owned Steam games (installed and uninstalled) + official playtime via
    /// `IPlayerService/GetOwnedGames/v1` and merges them idempotently into SQLite.
    /// Official Store classification: never guess whether an application is a game by its name.
    pub async fn classify_software(&self) -> Result<u64, CoreError> {
        let key = self.load_api_key()?.ok_or_else(|| {
            CoreError::Config(
                "Configure a Steam Web API em Configurações para classificar os softwares.".into(),
            )
        })?;
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|_| CoreError::Config("Falha ao preparar classificação Steam.".into()))?;
        let mut ids = Vec::new();
        let mut last = 0u64;
        let mut complete = false;
        for _ in 0..20 {
            let input = serde_json::json!({"include_games":false,"include_dlc":false,"include_software":true,"include_videos":false,"include_hardware":false,"max_results":1000,"last_appid":last});
            let value = crate::descriptions::fetch_payload(
                client
                    .get("https://api.steampowered.com/IStoreService/GetAppList/v1/")
                    .query(&[
                        ("key", key.as_str()),
                        ("input_json", input.to_string().as_str()),
                    ]),
            )
            .await?;
            let apps = value
                .pointer("/response/apps")
                .and_then(serde_json::Value::as_array)
                .ok_or_else(|| {
                    CoreError::Config("Resposta Steam sem classificação válida.".into())
                })?;
            for app in apps {
                if let Some(id) = app.get("appid").and_then(serde_json::Value::as_u64) {
                    ids.push(id);
                }
            }
            if value
                .pointer("/response/have_more_results")
                .and_then(serde_json::Value::as_bool)
                != Some(true)
            {
                complete = true;
                break;
            }
            let next = value
                .pointer("/response/last_appid")
                .and_then(serde_json::Value::as_u64)
                .or_else(|| ids.last().copied())
                .unwrap_or(0);
            if next <= last {
                break;
            }
            last = next;
        }
        if !complete || ids.is_empty() {
            return Err(CoreError::Config(
                "Catálogo de softwares incompleto; classificação anterior preservada.".into(),
            ));
        }
        let count = self.db.classify_steam_software(&ids).await?;
        self.db
            .set_preference(
                "steam_software_checked_at",
                &Utc::now().timestamp().to_string(),
            )
            .await?;
        Ok(count)
    }

    async fn refresh_software_if_due(&self) -> Result<(), CoreError> {
        let now = Utc::now().timestamp();
        if self
            .db
            .get_preference("steam_software_checked_at")
            .await?
            .and_then(|stamp| stamp.parse::<i64>().ok())
            .is_some_and(|stamp| (now - 86400..=now).contains(&stamp))
        {
            return Ok(());
        }
        self.classify_software().await.map(|_| ())
    }

    pub async fn sync_owned_games(
        &self,
        cancel: &tokio_util::sync::CancellationToken,
    ) -> Result<SteamWebApiSyncSummary, CoreError> {
        let api_key = self.load_api_key()?.ok_or_else(|| {
            CoreError::Config(
                "Chave da Steam Web API não configurada. Adicione sua chave em Configurações."
                    .into(),
            )
        })?;

        let steam_id = self
            .load_saved_steam_id()
            .await?
            .or_else(|| SteamProvider::new().detect_local_steam_id64())
            .ok_or_else(|| {
                CoreError::Config(
                    "SteamID64 não informado nem detectado em config/loginusers.vdf.".into(),
                )
            })?;

        let resp = self
            .http
            .get(STEAM_OWNED_GAMES_ENDPOINT)
            .query(&[
                ("key", api_key.as_str()),
                ("steamid", steam_id.as_str()),
                ("include_appinfo", "true"),
                ("include_played_free_games", "true"),
                ("format", "json"),
            ])
            .send()
            .await
            .map_err(|e| {
                CoreError::Config(format!("Falha de rede ao consultar Steam Web API: {e}"))
            })?;

        let status = resp.status();
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return Err(CoreError::Config(
                "Chave da Steam Web API rejeitada (401/403). Verifique a chave em Configurações."
                    .into(),
            ));
        }
        if status.as_u16() == 429 {
            return Err(CoreError::Config(
                "Limite de requisições da Steam Web API atingido (429). Tente novamente em alguns instantes."
                    .into(),
            ));
        }
        if !status.is_success() {
            return Err(CoreError::Config(format!(
                "Steam Web API retornou status HTTP {status}"
            )));
        }

        let envelope: SteamOwnedGamesEnvelope = resp.json().await.map_err(|e| {
            CoreError::Config(format!("Resposta JSON inválida da Steam Web API: {e}"))
        })?;

        let games = envelope.response.map(|r| r.games).unwrap_or_default();
        if games.is_empty() {
            self.db
                .mark_provider_synced("steam", Some("A Steam retornou uma biblioteca vazia."))
                .await?;
            return Ok(SteamWebApiSyncSummary {
                total_owned: 0,
                newly_imported: 0,
                updated: 0,
                playtime_updated: 0,
                warning: Some(
                    "A Steam retornou 0 jogos. Verifique se o perfil e 'Detalhes de jogos' estão configurados como Públicos nas opções de privacidade da Steam."
                        .into(),
                ),
            });
        }

        let steam_provider = SteamProvider::new();
        let existing_steam_ids = self.db.list_external_ids_for_provider("steam").await?;

        let mut newly_imported = 0usize;
        let mut updated = 0usize;
        let mut playtime_updated = 0usize;

        let mut pending = Vec::with_capacity(games.len());
        for entry in &games {
            if cancel.is_cancelled() {
                return Err(CoreError::Config("Sincronização cancelada.".into()));
            }
            let appid = entry.appid.to_string();
            let title = entry
                .name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("Steam App {appid}"));

            let (cover_local_path, banner_local_path) =
                steam_provider.resolve_cached_art_for_appid(&appid);
            let last_played_at = (entry.rtime_last_played > 0)
                .then(|| DateTime::<Utc>::from_timestamp(entry.rtime_last_played, 0))
                .flatten();
            let playtime_seconds =
                (entry.playtime_forever > 0).then_some(entry.playtime_forever * 60);
            let uri = validate_launcher_uri(&format!("steam://rungameid/{appid}"))?;

            let item = DiscoveredInstallation {
                provider_id: "steam".into(),
                external_id: appid.clone(),
                title,
                game_kind: GameKind::LauncherDependent,
                commercial_origin: Some("steam".into()),
                entitlement_type: EntitlementType::OwnedPermanent,
                install_path: String::new(),
                volume_root: None,
                size_bytes: None,
                install_state: InstallState::Uninstalled,
                discovery_source: "steam_web_api:GetOwnedGames".into(),
                cover_local_path,
                banner_local_path,
                icon_local_path: None,
                description: None,
                developer: None,
                publisher: None,
                release_date: None,
                genres: vec![],
                playtime_seconds,
                cross_platform_aliases: vec![],
                last_played_at,
                launch_target: DiscoveredLaunchTarget {
                    target_kind: LaunchTargetKind::ProtocolUri,
                    target_value: uri,
                    working_dir: None,
                    allowed_args: vec![],
                    monitor_process_name: None,
                },
                source_metadata_json: serde_json::json!({
                    "steam_appid": appid,
                    "source": "steam_web_api",
                    "playtime_forever_minutes": entry.playtime_forever,
                })
                .to_string(),
            };

            pending.push(item);
        }
        for chunk in pending.chunks(32) {
            if !crate::background::proceed(cancel).await {
                return Err(CoreError::Config("Sincronização cancelada.".into()));
            }
            let retry_individually = self.db.import_chunk(chunk, true).await.is_err();
            for item in chunk {
                if retry_individually {
                    if cancel.is_cancelled() {
                        return Err(CoreError::Config("Sincronização cancelada.".into()));
                    }
                    if self.db.upsert_discovered_installation(item).await.is_err() {
                        warn!(appid = %item.external_id, "Falha ao sincronizar jogo da Steam Web API");
                        continue;
                    }
                }
                if existing_steam_ids.contains(&item.external_id) {
                    updated += 1;
                } else {
                    newly_imported += 1;
                }
                if item.playtime_seconds.is_some() {
                    playtime_updated += 1;
                }
            }
        }

        let persisted = updated + newly_imported;
        let failed = games.len().saturating_sub(persisted);
        let warning = if failed > 0 {
            Some(format!(
                "Steam: {failed} de {} jogos não foram salvos. Tente sincronizar novamente.",
                games.len()
            ))
        } else {
            tokio::select! {
                _ = cancel.cancelled() => return Err(CoreError::Config("Sincronização cancelada.".into())),
                result = self.refresh_software_if_due() => result.err().map(|_| "Biblioteca sincronizada, mas a classificação de softwares falhou.".to_owned()),
            }
        };
        if cancel.is_cancelled() {
            return Err(CoreError::Config("Sincronização cancelada.".into()));
        }
        self.db
            .mark_provider_synced("steam", warning.as_deref())
            .await?;
        info!(
            total_owned = games.len(),
            newly_imported, updated, playtime_updated, failed, "Resultado da sincronização Steam"
        );

        Ok(SteamWebApiSyncSummary {
            total_owned: games.len(),
            newly_imported,
            updated,
            playtime_updated,
            warning,
        })
    }
}
