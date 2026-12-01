use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{DateTime, Utc};
use nexus_database::NexusDatabase;
use nexus_domain::{
    AccountConnectionStatus, AccountView, AuthMethod, OAuthStartResult, UpsertAccountRecord,
    redact_sensitive_text, validate_external_https_url,
};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;
use tracing::{info, warn};
use url::Url;
use uuid::Uuid;

use crate::CoreError;
use crate::launch::{ProcessSpawner, WindowsProcessSpawner};

const GOG_CLIENT_ID: &str = "46899977096215655";
const GOG_CLIENT_SECRET: &str = "9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9";
const GOG_REDIRECT_URI: &str = "https://embed.gog.com/on_login_success?origin=client";
const GOG_AUTH_BASE: &str = "https://auth.gog.com/auth";
const GOG_TOKEN_URL: &str = "https://auth.gog.com/token";
const GOG_USER_DATA_URL: &str = "https://embed.gog.com/userData.json";

const STEAM_OPENID_ENDPOINT: &str = "https://steamcommunity.com/openid/login";
const STEAM_ID_PREF_KEY: &str = "steam_web_api_steam_id";
const STEAM_SUMMARIES_URL: &str = "https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/";

const OAUTH_SESSION_TTL_SECS: u64 = 600;
const LOOPBACK_TIMEOUT_SECS: u64 = 180;

/// RFC 7636 PKCE (`S256`) verifier/challenge pair + cryptographic CSRF `state`.
#[derive(Debug, Clone)]
pub struct PkceSession {
    pub code_verifier: String,
    pub code_challenge: String,
    pub state: String,
    pub created_at: DateTime<Utc>,
}

/// Computes RFC 7636 `S256` challenge (`BASE64URL-ENCODE(SHA256(ASCII(verifier)))`).
pub fn compute_pkce_s256(code_verifier: &str) -> String {
    let digest = Sha256::digest(code_verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

/// Generates a fresh cryptographic PKCE S256 session using OS CSPRNG via `Uuid::new_v4`.
pub fn generate_pkce_session() -> PkceSession {
    let mut verifier_bytes = Vec::with_capacity(48);
    for _ in 0..3 {
        verifier_bytes.extend_from_slice(Uuid::new_v4().as_bytes());
    }
    let code_verifier = URL_SAFE_NO_PAD.encode(&verifier_bytes);
    let code_challenge = compute_pkce_s256(&code_verifier);

    let mut state_bytes = Vec::with_capacity(32);
    for _ in 0..2 {
        state_bytes.extend_from_slice(Uuid::new_v4().as_bytes());
    }
    let state = URL_SAFE_NO_PAD.encode(&state_bytes);

    PkceSession {
        code_verifier,
        code_challenge,
        state,
        created_at: Utc::now(),
    }
}

/// OAuth token bundle stored EXCLUSIVELY inside Windows Credential Manager (NEVER in SQLite or logs).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthTokenBundle {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub token_type: Option<String>,
    pub expires_at: Option<DateTime<Utc>>,
}

/// Secure wrapper over Windows Credential Manager (`com.nexus.gaminghub.<provider>`).
#[derive(Debug, Default, Clone)]
pub struct CredentialVault;

impl CredentialVault {
    fn service_name(provider_id: &str) -> String {
        format!("com.nexus.gaminghub.{}", provider_id.trim())
    }

    pub fn store_token_bundle(
        provider_id: &str,
        credential_ref: &str,
        bundle: &OAuthTokenBundle,
    ) -> Result<(), CoreError> {
        let service = Self::service_name(provider_id);
        let entry = keyring::Entry::new(&service, credential_ref).map_err(|e| {
            CoreError::Credentials(format!(
                "falha ao inicializar cofre Windows Credential Manager: {}",
                redact_sensitive_text(&e.to_string())
            ))
        })?;
        let payload = serde_json::to_string(bundle)?;
        entry.set_password(&payload).map_err(|e| {
            CoreError::Credentials(format!(
                "falha ao gravar credencial no Windows Credential Manager: {}",
                redact_sensitive_text(&e.to_string())
            ))
        })?;
        Ok(())
    }

    pub fn load_token_bundle(
        provider_id: &str,
        credential_ref: &str,
    ) -> Result<Option<OAuthTokenBundle>, CoreError> {
        let service = Self::service_name(provider_id);
        let entry = keyring::Entry::new(&service, credential_ref).map_err(|e| {
            CoreError::Credentials(format!(
                "falha ao acessar cofre Windows Credential Manager: {}",
                redact_sensitive_text(&e.to_string())
            ))
        })?;
        match entry.get_password() {
            Ok(raw) => {
                let bundle: OAuthTokenBundle = serde_json::from_str(&raw).map_err(|_| {
                    CoreError::Credentials("formato de token armazenado inválido".into())
                })?;
                Ok(Some(bundle))
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(CoreError::Credentials(format!(
                "falha ao ler credencial no Windows Credential Manager: {}",
                redact_sensitive_text(&err.to_string())
            ))),
        }
    }

    pub fn delete_secret(provider_id: &str, credential_ref: &str) -> Result<(), CoreError> {
        let service = Self::service_name(provider_id);
        let entry = keyring::Entry::new(&service, credential_ref).map_err(|e| {
            CoreError::Credentials(format!(
                "falha ao acessar cofre Windows Credential Manager: {}",
                redact_sensitive_text(&e.to_string())
            ))
        })?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(CoreError::Credentials(format!(
                "falha ao remover credencial no Windows Credential Manager: {}",
                redact_sensitive_text(&err.to_string())
            ))),
        }
    }
}

/// Ephemeral IPv4 loopback (`127.0.0.1:0`) OAuth / OpenID callback server.
/// Never binds `0.0.0.0`; strictly validates `/callback` path and optional CSRF `state`.
pub struct LoopbackCallbackServer {
    listener: TcpListener,
    port: u16,
}

impl LoopbackCallbackServer {
    pub async fn bind() -> Result<Self, CoreError> {
        let listener = TcpListener::bind("127.0.0.1:0").await.map_err(|e| {
            CoreError::Config(format!(
                "falha ao abrir porta loopback de autenticação: {e}"
            ))
        })?;
        let port = listener
            .local_addr()
            .map_err(|e| CoreError::Config(format!("falha ao ler porta loopback: {e}")))?
            .port();
        Ok(Self { listener, port })
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn callback_url(&self) -> String {
        format!("http://127.0.0.1:{}/callback", self.port)
    }

    pub fn realm_url(&self) -> String {
        format!("http://127.0.0.1:{}/", self.port)
    }

    /// Waits for a single HTTP GET callback matching `/callback` within `timeout` or cancellation.
    /// If `expected_state` is `Some`, rejects mismatched `state` with `400 Bad Request`.
    pub async fn wait_for_callback(
        self,
        expected_state: Option<&str>,
        timeout: Duration,
        cancel: CancellationToken,
    ) -> Result<HashMap<String, String>, CoreError> {
        let deadline = tokio::time::sleep(timeout);
        tokio::pin!(deadline);

        loop {
            let accept_res = tokio::select! {
                _ = cancel.cancelled() => {
                    return Err(CoreError::Config("Autenticação cancelada pelo usuário.".into()));
                }
                _ = &mut deadline => {
                    return Err(CoreError::Config(
                        "Tempo limite de autenticação esgotado (nenhuma resposta recebida do navegador).".into()
                    ));
                }
                res = self.listener.accept() => res,
            };

            let (mut stream, _addr) = accept_res.map_err(|e| {
                CoreError::Config(format!("erro na conexão de callback local: {e}"))
            })?;

            let mut buf = vec![0u8; 8192];
            let n = match tokio::time::timeout(Duration::from_secs(5), stream.read(&mut buf)).await
            {
                Ok(Ok(bytes_read)) if bytes_read > 0 => bytes_read,
                _ => continue,
            };

            let req_text = String::from_utf8_lossy(&buf[..n]);
            let first_line = req_text.lines().next().unwrap_or_default();
            let mut parts = first_line.split_whitespace();
            let method = parts.next().unwrap_or_default();
            let raw_target = parts.next().unwrap_or_default();

            if method != "GET" {
                let _ = write_http_html(
                    &mut stream,
                    "405 Method Not Allowed",
                    "Método não permitido.",
                )
                .await;
                continue;
            }

            let parsed_url = match Url::parse(&format!("http://127.0.0.1{raw_target}")) {
                Ok(u) => u,
                Err(_) => {
                    let _ = write_http_html(&mut stream, "400 Bad Request", "Requisição inválida.")
                        .await;
                    continue;
                }
            };

            if parsed_url.path() != "/callback" {
                let _ = write_http_html(&mut stream, "404 Not Found", "Rota não encontrada.").await;
                continue;
            }

            let params: HashMap<String, String> = parsed_url
                .query_pairs()
                .map(|(k, v)| (k.into_owned(), v.into_owned()))
                .collect();

            if let Some(err_param) = params.get("error") {
                let safe_err = redact_sensitive_text(err_param);
                let _ = write_http_html(
                    &mut stream,
                    "400 Bad Request",
                    "Autenticação recusada ou cancelada. Você pode fechar esta aba.",
                )
                .await;
                return Err(CoreError::Config(format!(
                    "Autenticação recusada pelo provedor: {safe_err}"
                )));
            }

            if let Some(expected) = expected_state {
                let actual = params.get("state").map(String::as_str).unwrap_or_default();
                if actual != expected {
                    let _ = write_http_html(
                        &mut stream,
                        "400 Bad Request",
                        "Parâmetro de segurança (state) inválido. Feche esta aba e tente novamente.",
                    )
                    .await;
                    return Err(CoreError::Config(
                        "Parâmetro CSRF 'state' inválido no callback OAuth.".into(),
                    ));
                }
            }

            let _ = write_http_html(
                &mut stream,
                "200 OK",
                "Autenticação concluída no NEXUS Gaming Hub! Você já pode fechar esta aba e voltar ao aplicativo.",
            )
            .await;
            return Ok(params);
        }
    }

    /// Waits for a single validated `POST /battlenet-import?state=<expected_state>` form submission
    /// carrying `payload=<urlencoded_json>` (up to 4 MB) from the isolated incognito login window.
    pub async fn wait_for_post_payload(
        self,
        expected_path: &str,
        expected_state: &str,
        timeout: Duration,
        cancel: CancellationToken,
    ) -> Result<String, CoreError> {
        const MAX_POST_BYTES: usize = 4 * 1024 * 1024;
        let deadline = tokio::time::sleep(timeout);
        tokio::pin!(deadline);

        loop {
            let accept_res = tokio::select! {
                _ = cancel.cancelled() => {
                    return Err(CoreError::Config("Importação Battle.net cancelada.".into()));
                }
                _ = &mut deadline => {
                    return Err(CoreError::Config(
                        "Tempo limite de login Battle.net esgotado.".into(),
                    ));
                }
                res = self.listener.accept() => res,
            };

            let (mut stream, _addr) = accept_res.map_err(|e| {
                CoreError::Config(format!("erro na conexão de importação local: {e}"))
            })?;

            // Read HTTP headers + full Content-Length body up to MAX_POST_BYTES
            let mut data: Vec<u8> = Vec::with_capacity(16 * 1024);
            let mut chunk = [0u8; 8192];
            let mut header_end: Option<usize> = None;
            let mut content_length: usize = 0;

            loop {
                let n = match tokio::time::timeout(Duration::from_secs(10), stream.read(&mut chunk))
                    .await
                {
                    Ok(Ok(0)) => break,
                    Ok(Ok(n)) => n,
                    _ => break,
                };
                if data.len() + n > MAX_POST_BYTES {
                    let _ = write_http_html(
                        &mut stream,
                        "413 Payload Too Large",
                        "Payload excede o limite permitido.",
                    )
                    .await;
                    return Err(CoreError::Config(
                        "Payload recebido excede o limite de 4 MB.".into(),
                    ));
                }
                data.extend_from_slice(&chunk[..n]);

                if header_end.is_none()
                    && let Some(pos) = data.windows(4).position(|w| w == b"\r\n\r\n")
                {
                    header_end = Some(pos + 4);
                    let headers_str = String::from_utf8_lossy(&data[..pos]);
                    for line in headers_str.lines().skip(1) {
                        if let Some((k, v)) = line.split_once(':')
                            && k.trim().eq_ignore_ascii_case("content-length")
                        {
                            content_length = v.trim().parse::<usize>().unwrap_or(0);
                        }
                    }
                }
                if let Some(h_end) = header_end
                    && data.len() >= h_end.saturating_add(content_length)
                {
                    break;
                }
            }

            let Some(h_end) = header_end else {
                continue;
            };
            let header_text = String::from_utf8_lossy(&data[..h_end]);
            let first_line = header_text.lines().next().unwrap_or_default();
            let mut parts = first_line.split_whitespace();
            let method = parts.next().unwrap_or_default();
            let raw_target = parts.next().unwrap_or_default();

            if method != "POST" {
                let _ = write_http_html(
                    &mut stream,
                    "405 Method Not Allowed",
                    "Método não permitido.",
                )
                .await;
                continue;
            }

            let Ok(parsed_url) = Url::parse(&format!("http://127.0.0.1{raw_target}")) else {
                let _ =
                    write_http_html(&mut stream, "400 Bad Request", "Requisição inválida.").await;
                continue;
            };

            if parsed_url.path() != expected_path {
                let _ = write_http_html(&mut stream, "404 Not Found", "Rota não encontrada.").await;
                continue;
            }

            let actual_state = parsed_url
                .query_pairs()
                .find_map(|(k, v)| (k == "state").then(|| v.into_owned()))
                .unwrap_or_default();

            if actual_state != expected_state {
                let _ = write_http_html(
                    &mut stream,
                    "400 Bad Request",
                    "Token de segurança inválido.",
                )
                .await;
                return Err(CoreError::Config(
                    "Parâmetro de segurança (state) inválido na importação Battle.net.".into(),
                ));
            }

            let body_slice = &data[h_end..data.len().min(h_end.saturating_add(content_length))];
            let payload = url::form_urlencoded::parse(body_slice)
                .find_map(|(k, v)| (k == "payload").then(|| v.into_owned()))
                .unwrap_or_else(|| String::from_utf8_lossy(body_slice).to_string());

            let _ = write_http_html(
                &mut stream,
                "200 OK",
                "Biblioteca Battle.net recebida com sucesso! Esta janela será fechada automaticamente.",
            )
            .await;
            return Ok(payload);
        }
    }
}

async fn write_http_html(
    stream: &mut tokio::net::TcpStream,
    status_line: &str,
    message: &str,
) -> Result<(), std::io::Error> {
    let body = format!(
        "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><title>NEXUS Gaming Hub</title>\
         <style>body{{font-family:system-ui,sans-serif;background:#090B10;color:#EEF2FA;display:flex;align-items:center;\
         justify-content:center;min-height:100vh;margin:0;padding:24px;}}main{{max-width:460px;background:#11151E;\
         border:1px solid #232B3D;border-radius:12px;padding:24px;text-align:center;}}h1{{font-size:18px;margin:0 0 8px;}}\
         p{{font-size:14px;color:#94A0B8;margin:0;line-height:1.5;}}</style></head>\
         <body><main><h1>NEXUS Gaming Hub</h1><p>{message}</p></main></body></html>"
    );
    let response = format!(
        "HTTP/1.1 {status_line}\r\n\
         Content-Type: text/html; charset=utf-8\r\n\
         Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n\
         Cache-Control: no-store\r\n\
         Connection: close\r\n\
         Content-Length: {}\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(response.as_bytes()).await?;
    stream.flush().await
}

#[derive(Debug, Deserialize)]
struct GogTokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    token_type: Option<String>,
    expires_in: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct GogUserDataResponse {
    #[serde(rename = "userId")]
    user_id: Option<String>,
    username: Option<String>,
    avatar: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SteamSummariesEnvelope {
    response: Option<SteamSummariesBody>,
}

#[derive(Debug, Deserialize)]
struct SteamSummariesBody {
    #[serde(default)]
    players: Vec<SteamPlayerSummary>,
}

#[derive(Debug, Deserialize)]
struct SteamPlayerSummary {
    personaname: Option<String>,
    avatarfull: Option<String>,
}

/// Manages official external account authentication (OAuth 2.0 + PKCE, Steam OpenID) via
/// the system default browser and Windows Credential Manager.
#[derive(Clone)]
pub struct AuthService {
    db: NexusDatabase,
    http: Client,
    spawner: Arc<dyn ProcessSpawner>,
    pending_gog_pkce: Arc<Mutex<Option<PkceSession>>>,
    active_auth_cancel: Arc<Mutex<Option<CancellationToken>>>,
}

impl AuthService {
    pub fn new(db: NexusDatabase) -> Result<Self, CoreError> {
        let http = Client::builder()
            .timeout(Duration::from_secs(20))
            .user_agent(concat!("NEXUS-Gaming-Hub/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| {
                CoreError::Config(format!("falha ao inicializar cliente HTTP de auth: {e}"))
            })?;
        Ok(Self {
            db,
            http,
            spawner: Arc::new(WindowsProcessSpawner),
            pending_gog_pkce: Arc::new(Mutex::new(None)),
            active_auth_cancel: Arc::new(Mutex::new(None)),
        })
    }

    pub async fn list_accounts(&self) -> Result<Vec<AccountView>, CoreError> {
        Ok(self.db.list_accounts().await?)
    }

    pub async fn cancel_pending_auth(&self) {
        let slot = self.active_auth_cancel.lock().await;
        if let Some(ref token) = *slot {
            token.cancel();
        }
    }

    /// Authenticates the user's Steam account via official Steam OpenID 2.0 in the system default
    /// browser with an ephemeral IPv4 loopback callback (`127.0.0.1:<port>/callback`).
    /// Never prompts for passwords; verifies the Steam signature server-to-server (`is_valid:true`).
    pub async fn connect_steam_openid(&self) -> Result<AccountView, CoreError> {
        let server = LoopbackCallbackServer::bind().await?;
        let return_to = server.callback_url();
        let realm = server.realm_url();

        let mut auth_url = Url::parse(STEAM_OPENID_ENDPOINT)
            .map_err(|e| CoreError::Config(format!("URL Steam OpenID inválida: {e}")))?;
        auth_url
            .query_pairs_mut()
            .append_pair("openid.ns", "http://specs.openid.net/auth/2.0")
            .append_pair("openid.mode", "checkid_setup")
            .append_pair("openid.return_to", &return_to)
            .append_pair("openid.realm", &realm)
            .append_pair(
                "openid.identity",
                "http://specs.openid.net/auth/2.0/identifier_select",
            )
            .append_pair(
                "openid.claimed_id",
                "http://specs.openid.net/auth/2.0/identifier_select",
            );

        let validated_url = validate_external_https_url(auth_url.as_str())?;

        let cancel = CancellationToken::new();
        {
            let mut slot = self.active_auth_cancel.lock().await;
            if let Some(prev) = slot.replace(cancel.clone()) {
                prev.cancel();
            }
        }

        // Open in the system default browser (NEVER inside the privileged Tauri WebView)
        self.spawner.open_protocol_uri(&validated_url)?;
        info!(
            port = server.port(),
            "Fluxo Steam OpenID 2.0 aberto no navegador padrão"
        );

        let params = server
            .wait_for_callback(None, Duration::from_secs(LOOPBACK_TIMEOUT_SECS), cancel)
            .await?;

        {
            let mut slot = self.active_auth_cancel.lock().await;
            *slot = None;
        }

        // Verify signed OpenID assertion directly with Steam (`openid.mode=check_authentication`)
        let mut verify_form: Vec<(String, String)> = params
            .iter()
            .map(|(k, v)| {
                if k == "openid.mode" {
                    (k.clone(), "check_authentication".to_string())
                } else {
                    (k.clone(), v.clone())
                }
            })
            .collect();
        if !verify_form.iter().any(|(k, _)| k == "openid.mode") {
            verify_form.push(("openid.mode".into(), "check_authentication".into()));
        }

        let verify_resp = self
            .http
            .post(STEAM_OPENID_ENDPOINT)
            .form(&verify_form)
            .send()
            .await
            .map_err(|e| {
                CoreError::Config(format!(
                    "falha ao validar assinatura Steam OpenID: {}",
                    redact_sensitive_text(&e.to_string())
                ))
            })?;
        let verify_body = verify_resp.text().await.unwrap_or_default();
        if !verify_body.contains("is_valid:true") {
            return Err(CoreError::Config(
                "A verificação criptográfica do Steam OpenID falhou (is_valid != true).".into(),
            ));
        }

        let claimed_id = params
            .get("openid.claimed_id")
            .or_else(|| params.get("openid.identity"))
            .ok_or_else(|| {
                CoreError::Config("Steam OpenID não retornou claimed_id válido.".into())
            })?;
        let steam_id = extract_steam_id64_from_claimed_id(claimed_id)?;

        // Persist verified SteamID64 preference so Steam Web API uses it automatically
        let encoded_sid = serde_json::to_string(&steam_id)?;
        self.db
            .set_preference(STEAM_ID_PREF_KEY, &encoded_sid)
            .await?;

        // Resolve persona name/avatar if Steam Web API key is already stored in Credential Manager
        let (display_name, avatar_url) = self.fetch_steam_persona_if_available(&steam_id).await;

        let account = self
            .db
            .upsert_account(&UpsertAccountRecord {
                provider_id: "steam".into(),
                external_account_id: steam_id.clone(),
                display_name: display_name.unwrap_or_else(|| format!("Steam {steam_id}")),
                avatar_url,
                auth_method: AuthMethod::OpenId,
                credential_ref: "openid_verified".into(),
                status: AccountConnectionStatus::Connected,
                scopes: vec!["openid".into(), "steam_id".into()],
                expires_at: None,
            })
            .await?;

        info!(provider = "steam", "Conta Steam autenticada via OpenID 2.0");
        Ok(account)
    }

    pub(crate) async fn fetch_steam_persona_if_available(
        &self,
        steam_id: &str,
    ) -> (Option<String>, Option<String>) {
        let Ok(entry) = keyring::Entry::new("com.nexus.gaminghub.steam", "web_api_key") else {
            return (None, None);
        };
        let Ok(api_key) = entry.get_password() else {
            return (None, None);
        };
        if api_key.trim().is_empty() {
            return (None, None);
        }
        let Ok(resp) = self
            .http
            .get(STEAM_SUMMARIES_URL)
            .query(&[("key", api_key.trim()), ("steamids", steam_id)])
            .send()
            .await
        else {
            return (None, None);
        };
        if !resp.status().is_success() {
            return (None, None);
        }
        let Ok(env) = resp.json::<SteamSummariesEnvelope>().await else {
            return (None, None);
        };
        let Some(player) = env.response.and_then(|r| r.players.into_iter().next()) else {
            return (None, None);
        };
        (
            player.personaname.filter(|s| !s.trim().is_empty()),
            player.avatarfull.filter(|s| !s.trim().is_empty()),
        )
    }

    /// Starts official GOG OAuth 2.0 + PKCE login in the system default browser.
    /// Because GOG's official client redirect URI points to `embed.gog.com/on_login_success`,
    /// the user finishes signing in inside their browser and pastes the redirect URL (or `code`)
    /// back into `complete_gog_oauth` — NEXUS NEVER sees the user's GOG password.
    pub async fn start_gog_oauth(&self) -> Result<OAuthStartResult, CoreError> {
        let pkce = generate_pkce_session();
        let mut auth_url = Url::parse(GOG_AUTH_BASE)
            .map_err(|e| CoreError::Config(format!("URL GOG OAuth inválida: {e}")))?;
        auth_url
            .query_pairs_mut()
            .append_pair("client_id", GOG_CLIENT_ID)
            .append_pair("redirect_uri", GOG_REDIRECT_URI)
            .append_pair("response_type", "code")
            .append_pair("layout", "client2")
            .append_pair("code_challenge", &pkce.code_challenge)
            .append_pair("code_challenge_method", "S256")
            .append_pair("state", &pkce.state);

        let validated_url = validate_external_https_url(auth_url.as_str())?;
        {
            let mut slot = self.pending_gog_pkce.lock().await;
            *slot = Some(pkce);
        }

        self.spawner.open_protocol_uri(&validated_url)?;
        info!("Fluxo GOG OAuth 2.0 + PKCE aberto no navegador padrão");

        Ok(OAuthStartResult {
            provider_id: "gog".into(),
            authorize_url: validated_url,
            redirect_hint: GOG_REDIRECT_URI.into(),
            uses_loopback: false,
            expires_in_seconds: OAUTH_SESSION_TTL_SECS,
        })
    }

    /// Completes GOG OAuth 2.0 by exchanging the authorization code (or full redirect URL)
    /// for OAuth tokens stored strictly in Windows Credential Manager (`com.nexus.gaminghub.gog`).
    pub async fn complete_gog_oauth(&self, code_or_url: &str) -> Result<AccountView, CoreError> {
        let code = extract_oauth_code_from_input(code_or_url)?;

        // Check optional PKCE session expiration if started in this app session
        let verifier = {
            let mut slot = self.pending_gog_pkce.lock().await;
            slot.take().and_then(|s| {
                let age = Utc::now().signed_duration_since(s.created_at).num_seconds();
                (age <= OAUTH_SESSION_TTL_SECS as i64).then_some(s.code_verifier)
            })
        };

        let mut query_params: Vec<(&str, &str)> = vec![
            ("client_id", GOG_CLIENT_ID),
            ("client_secret", GOG_CLIENT_SECRET),
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", GOG_REDIRECT_URI),
        ];
        if let Some(ref v) = verifier {
            query_params.push(("code_verifier", v.as_str()));
        }

        let resp = self
            .http
            .get(GOG_TOKEN_URL)
            .query(&query_params)
            .send()
            .await
            .map_err(|e| {
                CoreError::Config(format!(
                    "falha de rede ao trocar código GOG OAuth: {}",
                    redact_sensitive_text(&e.to_string())
                ))
            })?;

        if !resp.status().is_success() {
            return Err(CoreError::Config(format!(
                "GOG OAuth rejeitou o código de autorização (HTTP {}). Gere um novo código tentando conectar novamente.",
                resp.status()
            )));
        }

        let token_resp: GogTokenResponse = resp
            .json()
            .await
            .map_err(|_| CoreError::Config("Resposta de token GOG OAuth inválida.".into()))?;

        let expires_at = token_resp
            .expires_in
            .filter(|&s| s > 0)
            .map(|s| Utc::now() + chrono::Duration::seconds(s));

        let bundle = OAuthTokenBundle {
            access_token: token_resp.access_token.clone(),
            refresh_token: token_resp.refresh_token,
            token_type: token_resp.token_type,
            expires_at,
        };

        // Store tokens EXCLUSIVELY in Windows Credential Manager (never in SQLite!)
        CredentialVault::store_token_bundle("gog", "oauth_bundle", &bundle)?;

        // Fetch verified GOG profile via bearer token
        let (external_id, display_name, avatar_url) =
            self.fetch_gog_profile(&bundle.access_token).await;

        let account = self
            .db
            .upsert_account(&UpsertAccountRecord {
                provider_id: "gog".into(),
                external_account_id: external_id,
                display_name,
                avatar_url,
                auth_method: AuthMethod::Oauth2Pkce,
                credential_ref: "oauth_bundle".into(),
                status: AccountConnectionStatus::Connected,
                scopes: vec!["library:read".into(), "profile:read".into()],
                expires_at,
            })
            .await?;

        info!(
            provider = "gog",
            "Conta GOG conectada via OAuth 2.0 + PKCE (tokens no Credential Manager)"
        );
        Ok(account)
    }

    async fn fetch_gog_profile(&self, access_token: &str) -> (String, String, Option<String>) {
        if let Ok(resp) = self
            .http
            .get(GOG_USER_DATA_URL)
            .bearer_auth(access_token)
            .send()
            .await
            && resp.status().is_success()
            && let Ok(profile) = resp.json::<GogUserDataResponse>().await
        {
            let uid = profile
                .user_id
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "gog-account".into());
            let name = profile
                .username
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| format!("GOG {uid}"));
            let avatar = profile
                .avatar
                .filter(|s| s.starts_with("https://") || s.starts_with("http://"));
            return (uid, name, avatar);
        }
        ("gog-account".into(), "Conta GOG".into(), None)
    }

    /// Loads a valid GOG OAuth access token from Windows Credential Manager, automatically
    /// refreshing via `refresh_token` if expired or expiring within 60 seconds.
    pub async fn ensure_valid_gog_access_token(&self) -> Result<String, CoreError> {
        let Some((_acc, cred_ref)) = self.db.get_account_for_provider("gog").await? else {
            return Err(CoreError::Config(
                "Nenhuma conta GOG conectada. Conecte sua conta na Central de Integrações.".into(),
            ));
        };

        let Some(bundle) = CredentialVault::load_token_bundle("gog", &cred_ref)? else {
            let _ = self
                .db
                .update_account_status(
                    "gog",
                    AccountConnectionStatus::Expired,
                    Some("Credencial GOG ausente no Windows Credential Manager"),
                    false,
                )
                .await;
            return Err(CoreError::Credentials(
                "Credencial GOG ausente no Windows Credential Manager. Reconecte sua conta.".into(),
            ));
        };

        let needs_refresh = bundle
            .expires_at
            .is_some_and(|exp| exp <= Utc::now() + chrono::Duration::seconds(60));

        if !needs_refresh {
            return Ok(bundle.access_token);
        }

        let Some(refresh_token) = bundle.refresh_token.as_deref() else {
            let _ = self
                .db
                .update_account_status(
                    "gog",
                    AccountConnectionStatus::Expired,
                    Some("Sessão GOG expirada; reconecte sua conta."),
                    false,
                )
                .await;
            return Err(CoreError::Credentials(
                "Sessão GOG expirada. Reconecte sua conta na Central de Integrações.".into(),
            ));
        };

        let resp = self
            .http
            .get(GOG_TOKEN_URL)
            .query(&[
                ("client_id", GOG_CLIENT_ID),
                ("client_secret", GOG_CLIENT_SECRET),
                ("grant_type", "refresh_token"),
                ("refresh_token", refresh_token),
            ])
            .send()
            .await
            .map_err(|e| {
                CoreError::Config(format!(
                    "falha de rede ao renovar sessão GOG: {}",
                    redact_sensitive_text(&e.to_string())
                ))
            })?;

        if !resp.status().is_success() {
            let msg = format!(
                "Falha ao renovar sessão GOG (HTTP {}). Reconecte sua conta.",
                resp.status()
            );
            let _ = self
                .db
                .update_account_status("gog", AccountConnectionStatus::Expired, Some(&msg), false)
                .await;
            return Err(CoreError::Credentials(msg));
        }

        let refreshed: GogTokenResponse = resp
            .json()
            .await
            .map_err(|_| CoreError::Credentials("Resposta de refresh GOG inválida.".into()))?;
        let new_expires = refreshed
            .expires_in
            .filter(|&s| s > 0)
            .map(|s| Utc::now() + chrono::Duration::seconds(s));

        let new_bundle = OAuthTokenBundle {
            access_token: refreshed.access_token.clone(),
            refresh_token: refreshed.refresh_token.or(bundle.refresh_token),
            token_type: refreshed.token_type.or(bundle.token_type),
            expires_at: new_expires,
        };
        CredentialVault::store_token_bundle("gog", &cred_ref, &new_bundle)?;
        self.db.update_account_expiry("gog", new_expires).await?;
        info!(provider = "gog", "Token GOG OAuth renovado com sucesso");
        Ok(new_bundle.access_token)
    }

    /// Disconnects a provider account, deleting BOTH the SQLite record AND its secret in
    /// Windows Credential Manager (never deletes imported games or user notes/favorites!).
    pub async fn disconnect_account(&self, provider_id: &str) -> Result<(), CoreError> {
        let pid = provider_id.trim();
        if let Some(cred_ref) = self.db.delete_account_for_provider(pid).await?
            && let Err(err) = CredentialVault::delete_secret(pid, &cred_ref)
        {
            warn!(
                provider = %pid,
                error = %redact_sensitive_text(&err.to_string()),
                "Aviso ao remover credencial no Credential Manager durante desconexão"
            );
        }
        if pid == "steam" {
            let _ = CredentialVault::delete_secret("steam", "web_api_key");
        }
        info!(provider = %pid, "Conta desconectada com segurança");
        Ok(())
    }
}

/// Extracts and validates the numeric SteamID64 from a Steam OpenID `claimed_id` URL.
pub fn extract_steam_id64_from_claimed_id(claimed_id: &str) -> Result<String, CoreError> {
    let parsed = Url::parse(claimed_id.trim())
        .map_err(|_| CoreError::Config("URL claimed_id do Steam OpenID malformada.".into()))?;
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    if host != "steamcommunity.com" {
        return Err(CoreError::Config(
            "Host claimed_id do Steam OpenID não autorizado.".into(),
        ));
    }
    let last_seg = parsed
        .path_segments()
        .and_then(|mut s| s.next_back())
        .unwrap_or_default()
        .trim();
    if last_seg.len() < 15 || !last_seg.chars().all(|c| c.is_ascii_digit()) {
        return Err(CoreError::Config(
            "SteamID64 inválido extraído do Steam OpenID.".into(),
        ));
    }
    Ok(last_seg.to_string())
}

/// Extracts an OAuth authorization `code` from either a full pasted redirect URL
/// (`https://embed.gog.com/on_login_success?origin=client&code=...`) or a raw code string.
pub fn extract_oauth_code_from_input(raw: &str) -> Result<String, CoreError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(CoreError::Config(
            "Informe o código ou a URL de retorno gerada após o login no navegador.".into(),
        ));
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err(CoreError::Config(
            "O código informado contém caracteres inválidos.".into(),
        ));
    }

    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        let parsed = Url::parse(trimmed)
            .map_err(|_| CoreError::Config("URL de retorno OAuth malformada.".into()))?;
        for (k, v) in parsed.query_pairs() {
            if k == "code" && !v.trim().is_empty() {
                return Ok(v.trim().to_string());
            }
        }
        return Err(CoreError::Config(
            "A URL colada não contém o parâmetro '?code='.".into(),
        ));
    }

    if trimmed.len() < 8 || trimmed.chars().any(char::is_whitespace) {
        return Err(CoreError::Config(
            "Código de autorização OAuth inválido.".into(),
        ));
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_s256_matches_rfc7636_appendix_b_vector() {
        // Official RFC 7636 Appendix B test vector
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let expected = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
        assert_eq!(compute_pkce_s256(verifier), expected);

        let generated = generate_pkce_session();
        assert!(generated.code_verifier.len() >= 43 && generated.code_verifier.len() <= 128);
        assert_eq!(
            compute_pkce_s256(&generated.code_verifier),
            generated.code_challenge
        );
        assert!(generated.state.len() >= 32);
    }

    #[test]
    fn extracts_steam_id64_and_rejects_untrusted_openid_hosts() {
        assert_eq!(
            extract_steam_id64_from_claimed_id(
                "https://steamcommunity.com/openid/id/76561198012345678"
            )
            .ok()
            .as_deref(),
            Some("76561198012345678")
        );
        assert!(
            extract_steam_id64_from_claimed_id(
                "https://evil.example.com/openid/id/76561198012345678"
            )
            .is_err()
        );
        assert!(
            extract_steam_id64_from_claimed_id("https://steamcommunity.com/openid/id/abc").is_err()
        );
    }

    #[test]
    fn extracts_oauth_code_from_redirect_url_or_raw_code() {
        assert_eq!(
            extract_oauth_code_from_input(
                "https://embed.gog.com/on_login_success?origin=client&code=ABC123XYZ999"
            )
            .ok()
            .as_deref(),
            Some("ABC123XYZ999")
        );
        assert_eq!(
            extract_oauth_code_from_input("RAW_CODE_123456")
                .ok()
                .as_deref(),
            Some("RAW_CODE_123456")
        );
        assert!(extract_oauth_code_from_input("https://embed.gog.com/on_login_success").is_err());
        assert!(extract_oauth_code_from_input("   ").is_err());
    }

    #[tokio::test]
    async fn loopback_callback_accepts_valid_state_and_rejects_mismatched_state()
    -> Result<(), Box<dyn std::error::Error>> {
        // 1. Valid state succeeds
        let server = LoopbackCallbackServer::bind().await?;
        let port = server.port();
        let cancel = CancellationToken::new();
        let wait_handle = tokio::spawn(async move {
            server
                .wait_for_callback(Some("expected-state-42"), Duration::from_secs(5), cancel)
                .await
        });

        let mut client = tokio::net::TcpStream::connect(("127.0.0.1", port)).await?;
        client
            .write_all(
                b"GET /callback?code=authcode999&state=expected-state-42 HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n",
            )
            .await?;
        let mut resp_buf = vec![0u8; 1024];
        let n = client.read(&mut resp_buf).await?;
        let resp_str = String::from_utf8_lossy(&resp_buf[..n]);
        assert!(resp_str.contains("200 OK"));
        assert!(resp_str.contains("Content-Security-Policy"));

        let params = wait_handle.await??;
        assert_eq!(params.get("code").map(String::as_str), Some("authcode999"));

        // 2. Mismatched state is rejected with 400
        let server2 = LoopbackCallbackServer::bind().await?;
        let port2 = server2.port();
        let cancel2 = CancellationToken::new();
        let wait_handle2 = tokio::spawn(async move {
            server2
                .wait_for_callback(Some("good-state"), Duration::from_secs(5), cancel2)
                .await
        });

        let mut client2 = tokio::net::TcpStream::connect(("127.0.0.1", port2)).await?;
        client2
            .write_all(
                b"GET /callback?code=abc&state=tampered-state HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n",
            )
            .await?;
        let mut resp_buf2 = vec![0u8; 1024];
        let n2 = client2.read(&mut resp_buf2).await?;
        assert!(String::from_utf8_lossy(&resp_buf2[..n2]).contains("400 Bad Request"));
        assert!(wait_handle2.await?.is_err());

        Ok(())
    }
}
