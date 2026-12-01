# PROJECT_STATE.md — Estado Vivo do Projeto

**Última atualização:** `2026-12-01`  
**Fase atual:** **FASE 3 — Contas Conectadas, OAuth 2.0 + PKCE e Sync Manager (CONCLUÍDA!)** (**Aguardando revisão e autorização para Fase 4**)

---

## 1. Objetivos da Fase Atual (Fase 3 — Concluída)
- [x] Criar migration `0003_phase3_accounts_and_sync.sql` (`accounts` apenas com `credential_ref` opaco — zero segredos no SQLite; `sync_runs` para auditoria do Sync Manager) e tipos de domínio (`AccountView`, `AuthMethod`, `SyncProviderResult`, `SyncRunView`, `SyncSummary`, `SyncProgressEvent`, `OAuthStartResult`).
- [x] Implementar **OAuth 2.0 + PKCE (`S256` RFC 7636)**, servidor de callback loopback efêmero (`127.0.0.1:0` com validação CSRF `state` e CSP restrita), cofre **Windows Credential Manager** (`com.nexus.gaminghub.<provider>`) e autenticação oficial via navegador padrão para **Steam OpenID 2.0** (com verificação `check_authentication` `is_valid:true` + integração Steam Web API `GetOwnedGames`) e **GOG OAuth 2.0 + PKCE** (troca de código + renovação automática via `refresh_token`).
- [x] Implementar **Sync Manager** (`crates/nexus-core/src/sync.rs`) com concorrência global limitada (`Semaphore(3)`), trava por provedor, política de retry com backoff exponencial + jitter + respeito a `Retry-After` (HTTP `429`/`5xx`), parada imediata em `401`/`403` (marcando conta como `expired`), cancelamento limpo via `CancellationToken` e persistência em `sync_runs`.
- [x] Refletir dinamicamente os 5 estados ortogonais em `ProviderStatusView.auth_status` e evoluir a **Central de Integrações** (`IntegrationsPage.tsx`) com cards de contas conectadas (Steam OpenID/Web API e GOG OAuth), botão **Sincronizar contas**, desconexão segura (limpando SQLite + Credential Manager) e tabela de histórico recente do Sync Manager.
- [x] Reconciliação automática de jogos desinstalados/movidos (`reconcile_provider_installations`) em todos os provedores não manuais (com detecção de volume desconectado `missing_volume`).

---

## 2. Todos os 14 Provedores Implementados e Validados com Dados Reais (2026-12-01)

1. **Steam:** bibliotecas `H:\` e `D:\` (`36` instalados), capas/banners locais + Steam Web API opt-in + `steam://install` / `uninstall` + dependências cruzadas automáticas.
2. **Epic Games Launcher:** registro 64-bit + `Win64\EpicGamesLauncher.exe`, EOS isolado, parser `.item` + `catcache.bin` offline (`507` jogos base + capas/banners `cdn1.epicgames.com`).
3. **GOG GALAXY:** cópia temporária somente leitura de `galaxy-2.0.db` filtrada para `gog_*`, metadados ricos, `GameTimes`, `WebCache` local e aliases multiplataforma.
4. **Amazon Games (Fase 2C):** `client_detected = true`, `485` jogos únicos (`Entitlements.sqlite` DPAPI autorizado + `GameInstallInfo`/`ProductDetails`), capas oficiais `m.media-amazon.com`, `amazon-games://play/<id>`, `secure.sqlite` 100% ignorado.
5. **EA App (Fase 2D):** `client_detected = true` (`v13.735.2.6250`), `34` jogos únicos da biblioteca adquirida (`origin_*` + `WebCache` + horas jogadas) + parser `.mfst` / `__Installer\installerdata.xml`.
6. **Ubisoft Connect (Fase 2D):** `client_detected = true` (`v172.0.13225`), `46` jogos únicos (parser protobuf/YAML nativo `cache\configuration\configurations` + `WebCache` + CDN `ubistatic3-a.akamaihd.net`) + dependência cruzada em `Tom Clancy's The Division 2` (`0` duplicatas).
7. **Rockstar Games Launcher (Fase 2D):** `client_detected = true` (`v1.0.106.2879`, identificação multifatorial PE `VersionInfo` em Rust puro), `titles.dat` cifrado ignorado, dependência cruzada validada em `GTA: San Andreas - The Definitive Edition` (`0` duplicatas).
8. **Battle.net (Fase 2E):** `client_detected = true` (`v2.53.8.17986`), `World of Warcraft` em `H:\Games\World of Warcraft` (`48,1 GB`), edição/flavor `wowf` (`Classic Era / Forever (_forever_)`) em `game_editions`, `battlenet://WoW`.
9. **Xbox / Microsoft Store (Fase 2F):** `client_detected = true` (`v2701.1001.24.0`, `325 ms`), **`15` jogos adquiridos** (`1` instalado: `Minecraft Launcher` em `C:\XboxGames\Minecraft Launcher` com `WinrtAumid` `Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft` + `14` adquiridos via `AsyncCache.db` com `StoreId` e capas oficiais `store-images.s-microsoft.com`) rigorosamente separados de **`61` jogos do Histórico Game Pass** (`former_subscription`, exibidos apenas no filtro **"Histórico Game Pass"**), zero alterações em `WindowsApps`.
10. **Hydra Launcher (Aba `/hydra`):** leitor LevelDB/Snappy em Rust puro (`1` ativo instalado: `Cities: Skylines II`).
11. **Hytale Launcher:** `patchline.json` + `HytaleClient.exe` + card somente leitura de mundos (`Chap1`), `45` mods filtráveis e tamanho real no `C:`.
12. **GameWave (Aba `/gamewave`):** `library.json` (`1` port instalado: `Conker's Bad Fur Day · CBFD-Recompiled`), catálogo com capas (`2.941` ports + `223` jogos web externos).
13. **Horizon Launcher (Experimental):** `1` instância instalada (`Minecraft — Horizon`) + card somente leitura de mundos (`Save The`), mods (`OptiFine`), `20` resource packs, `3` shaders e tamanho real no `C:`.
14. **Manual Provider:** CRUD completo + execução direta sem shell.

---

## 3. Pendências / Bloqueios Conhecidos

- **Auditoria Cargo (`cargo-audit`):** ainda não instalado globalmente; opcional via `cargo install cargo-audit`.
- **Limitações honestas de APIs externas:** Battle.net (`CachedData.db` não armazena biblioteca não instalada) e Rockstar (`titles.dat` cifrado) não possuem catálogo local em texto claro nem API pública oficial de biblioteca completa.

---

## 4. Últimos Resultados de Testes (2026-12-01)

- `cargo fmt --all -- --check`: **PASSOU** (0 diffs)
- `cargo clippy --workspace --exclude nexus-desktop --all-targets -- -D warnings`: **PASSOU** (0 warnings, 0 erros)
- `cargo test --workspace --exclude nexus-desktop`: **PASSOU** (`54/54` testes unitários, regressão e integração aprovados — incluindo PKCE RFC 7636, callback loopback com validação CSRF `state`, backoff/retry `429`/`401`/cancelamento, `accounts`/`sync_runs` e reconciliação de jogos desinstalados)
- `integration_phase2f --ignored --nocapture` (dados reais): **PASSOU** (`xbox` `v2701.1001.24.0` em `325 ms`, `15` adquiridos separados de `61` ex-Game Pass, `1` instalado `Minecraft Launcher` com `WinrtAumid`, idempotência confirmada, `0,68 s`)
- `pnpm --filter @nexus/desktop typecheck`: **PASSOU** (0 erros)
- `pnpm --filter @nexus/desktop exec biome check .`: **PASSOU** (`28` arquivos, 0 erros, 0 warnings)
- `pnpm --filter @nexus/desktop test -- --run` (Vitest): **PASSOU** (`2/2` testes)
- `pnpm --filter @nexus/desktop build` (Vite): **PASSOU** (`dist/` gerado em `5,29 s`)

---

## 5. Próximas Tarefas (FASE 4 — Conquistas, Sessões e Estatísticas · Aguardando Autorização)
1. Central Universal de Conquistas (Steam `ISteamUserStats` + conquistas locais `galaxy-2.0.db` + diferenciação explícita de fontes oficiais vs terceiros).
2. Session Monitor Rust não invasivo (`sysinfo`, detecção de suspensão, checkpoints no SQLite, zero interferência com anticheat) + reconciliação honesta de horas (`play_sessions` + `playtime_snapshots`).
3. Estatísticas visuais com Apache ECharts, Perfil Gamer e notificações discretas.
