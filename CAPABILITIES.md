# CAPABILITIES.md — Matriz Obrigatória de Capacidades dos Provedores

## D2 · Cadastro manual · 14/12/2026

O provedor manual aceita jogos e aplicativos, inclusive a mudança de tipo em registros exclusivamente manuais. A seleção de executáveis e atalhos mantém as validações existentes. O cadastro não abre o programa.

## 14/12/2026 · Lote 3

O monitor passivo sinaliza partidas ao agendador local. A pausa depende de uma sessão reconhecida. Consultas manuais continuam disponíveis. Nenhum novo provedor, permissão ou comando IPC.

## Lote 2 · 14/12/2026

Steam e GOG passam a gravar grupos de registros. A fila automática de conquistas Steam respeita prazos por conta. A leitura da Epic v2 possui validação de JSON e nova tentativa. Essas mudanças locais não alteram o estado das contas nem comprovam sincronização autenticada.

## Integridade na descoberta e sincronização · 13/12/2026

Hydra, GameWave, GOG e Epic têm arquivamento reversível de vínculos implementado e testado em fixtures. Steam e GOG propagam importações parciais. Nenhum estado de conexão ou de validação online mudou nesta revisão.

**Data da verificação empírica:** `2026-11-30`  
**Ambiente verificado:** Windows 11 Enterprise Insider Preview x64 (Build `26320`)  
**Escopo:** 13 launchers reais presentes na máquina + Manual Provider + Custom Provider Engine.

---

## Legenda de Classificação

| Código | Significado |
|---|---|
| **Validada** | Comprovada com evidência real na máquina atual (na Fase 0, apenas descoberta/inspeção de caminhos e formatos locais foram validadas; nenhuma integração de runtime foi implementada ainda). |
| **Viável (n/impl.)** | Tecnicamente viável via fonte local verificada ou API pública/autorizada; pronta para implementação na fase correspondente. |
| **Parcial** | Suporte apenas a um subconjunto dos dados (ex.: somente instalados, ou somente jogos selecionados, ou exige API/configuração extra). |
| **Experimental** | Depende de formato local sujeito a mudanças frequentes de versão ou comportamento ainda em evolução. |
| **Requer autorização** | Exige consentimento explícito/OAuth/chave de API do usuário ou ação interativa externa para operar. |
| **Indisponível** | Não existe interface oficial/local legítima e segura, ou é bloqueada por restrições da plataforma/DRM. |
| **Desconhecida** | Requer inspeção adicional durante a fase específica (ex.: schema interno de banco proprietário ou conta ativa com jogos instalados). |

> **Regra de honestidade:** Nenhum provedor recebe status "Integrado" ou "Suporte completo" apenas porque o executável foi encontrado. Detecção local ≠ integração implementada ≠ conta conectada ≠ biblioteca sincronizada.

---

## 1. Resumo Executivo dos 13 Launchers Reais

| # | Provedor | Instalado? | Versão Detectada | Método de Detecção Confirmado | Jogos/Dados Locais Observados (2026-11-30) | Confiança | Fase Alvo |
|---|---|---|---|---|---|---|---|
| 1 | **Steam** | Sim (Validada) | `01.00.00.02` (`steam.exe`) | `HKCU\Software\Valve\Steam`, `HKLM\WOW6432Node\Valve\Steam`, `steam://`, `libraryfolders.vdf` | **37 jogos instalados** (31 em `H:\Games\Steam`, 6 em `D:\SteamLibrary`), `loginusers.vdf`, 2 `userdata` | Alta | Fase 1 / 3 / 4 |
| 2 | **Epic Games** | Sim (Validada) | `20.3.10-0+UE5` (Win64) | `HKLM\SOFTWARE\Epic Games\EpicGamesLauncher` (64-bit!), `com.epicgames.launcher://`, `Program Files\...\Win64\EpicGamesLauncher.exe` (EOS separado) | **0 `.item` ativos atualmente** (`H:\Games\BloonsTD6` ausente hoje; `catcache.bin` e `LauncherInstalled.dat` presentes) | Alta | Fase 2A / 3 |
| 3 | **Amazon Games** | Sim (Validada) | `3.0.9778.3` | `%LOCALAPPDATA%\Amazon Games\App\Amazon Games.exe`, `amazon-games://` | `Data\Games`, `Global.settings`, `User.settings` (SQLite de jogos não populado no momento) | Média-Alta | Fase 2C |
| 4 | **Ubisoft Connect** | Sim (Validada) | `3.0.0` | `HKLM\WOW6432Node\Ubisoft\Launcher`, `uplay://`, `UbisoftConnect.exe` | 0 instalações diretas em `Installs`; **The Division 2** presente via Steam (dependência cruzada real) | Média-Alta | Fase 2D |
| 5 | **Battle.net** | Sim (Validada) | `2.53.8.17986` | `HKLM\...\Uninstall\Battle.net`, `battlenet://`, `Battle.net.config`, `product.db` | **World of Warcraft** (`wowf` — `_forever_`, v`1.60.1.70862`) em `H:\Games\World of Warcraft` | Alta | Fase 2E |
| 6 | **GOG GALAXY** | Sim (Validada) | `2.0.86.13` | `HKLM\WOW6432Node\GOG.com\GalaxyClient\paths`, `goggalaxy://`, `GalaxyClient.exe` | 0 jogos em `GOG.com\Games`; `galaxy-2.0.db` SQLite 3 presente (**17,9 MB**) | Alta | Fase 2A / 3 |
| 7 | **EA App** | Sim (Validada) | `13.735.2.6250` | `HKLM\SOFTWARE\Electronic Arts\EA Desktop` (+ WOW6432), `origin2://`, `EADesktop.exe`/`EALauncher.exe` | `C:\ProgramData\EA Desktop`, `%LOCALAPPDATA%\Electronic Arts\EA Desktop` (`cloudsync`, `OfflineCache`), 0 jogos EA instalados hoje | Média | Fase 2D |
| 8 | **Xbox / Microsoft Store** | Sim (Validada) | `GamingApp 2701.1001.24.0` / `GamingServices 39.118.30001.0` | WinRT/AppX (`Get-AppxPackage`), `HKLM\SOFTWARE\Microsoft\GamingServices\PackageRepository\Root` & `GameConfig` | `Microsoft.4297127D64EC6` (**Minecraft Launcher** em `C:\XboxGames`), 3 entradas em `GameConfig` | Alta (local) / Restrita (cloud) | Fase 2F / 3 |
| 9 | **Rockstar Games Launcher** | Sim (Validada) | `1.0.106.2879` | PE `VersionInfo` (`CompanyName=Rockstar Games`, `ProductName=Rockstar Games Launcher`) + `rockstar://` + `ProgramData\Rockstar Games\Launcher` | `titles.dat` (6.256 B binário/cifrado); **GTA: San Andreas DE** instalado via Steam (dependência cruzada real) | Média | Fase 2D |
| 10 | **Hydra Launcher** | Sim (Validada) | `4.2.0.0` | `Uninstall` (`DisplayIcon=C:\Program Files\Hydra\Hydra.exe`), `%APPDATA%\hydra\hydra.db` | `hydra.db` (1,47 MB), `logs\achievements.txt`, **Mega Man 8-Bit Deathmatch** em `D:\Hydra` | Média | Fase 2B |
| 11 | **Hytale Launcher** | Sim (Validada) | `2026.10.09-4e41671` | `C:\Program Files\Hypixel Studios\Hytale Launcher\hytale-launcher.exe`, `%APPDATA%\Hytale` | Cliente instalado (`HytaleClient.exe` + `HytaleServer.jar`), `manifest.json`, `patchline.json`, **1 save**, **45 mods** | Alta | Fase 2B |
| 12 | **GameWave** | Sim (Validada) | `1.3.0-alpha16` | `%LOCALAPPDATA%\Programs\GameWave\GameWave.exe` (Avalonia/.NET) + `%LOCALAPPDATA%\GameWave\Launcher\preferences.json` | Catálogo de **2.943 ports** (`catalog.json`) + **237 web games** (`webgames-cache.json`); `gamesFolder` configurável; `GameWave.WebGameHost.exe` | Média-Alta (Experimental) | Fase 2B |
| 13 | **Horizon Launcher** | Sim (Validada) | `0.2.0` | `%LOCALAPPDATA%\Programs\Horizon Launcher\horizon-launcher.exe`, `%APPDATA%\horizon-launcher` | Launcher Minecraft em Rust: **1 instância** (`instances.json`), `settings.json`, `versions/` (`native-*`, `nightly-*`), benchmarks de sessão | Média (Experimental) | Fase 2B |
| 14 | **Manual Provider** | N/A | Interno | Cadastro explícito de executável/atalho validado pelo usuário | N/A | Alta | Fase 1 |
| 15 | **Custom Provider Engine** | N/A | Interno | Schema JSON versionado declarativo (sem scripts arbitrários) | N/A | Média | Fase 8 (base Fase 1) |

---

## 2. Matriz Detalhada de Capacidades por Provedor

| Provedor | Detecção Cliente | Jogos Instalados | Biblioteca Adquirida / Não Instalados | Autenticação | Conquistas | Horas Jogadas | DLCs | Assinaturas | Metadados | Inicialização | Instalação / Desinstalação | Saves (Locais/Cloud) | Dependências Cruzadas |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Steam** | Validada (implementada) | Validada (implementada — 36 jogos reais em `H:\` e `D:\`) | Implementada (Steam Web API `GetOwnedGames` via Sync Manager com backoff/rate-limit — chave no Credential Manager + SteamID64 OpenID/autodetectado) | Implementada (Steam OpenID 2.0 via navegador padrão + loopback `127.0.0.1:0` + Web API Key no Credential Manager) | Implementada (`ISteamUserStats/GetPlayerAchievements` + Schema + Raridade Global + cache Galaxy — rótulo `OfficialSteam`) | Validada (implementada: snapshots oficiais Steam Web API + sessões passivas NEXUS conciliadas sem dupla contagem) | Parcial (API/store/appmanifest) | Parcial (EA Play via Steam difícil distinguir sem API) | Parcial (implementado: capas locais `appcache/librarycache` + SteamGridDB) | Validada (implementada: `steam://rungameid/<id>`) | Implementada (`steam://install/<id>`, `steam://uninstall/<id>` com confirmação) | Parcial (PCGamingWiki / `userdata` somente leitura) | Validada (implementada: deps Rockstar/Ubisoft/EA) |
| **Epic Games** | Validada (implementada — visão 64-bit + 32-bit, EOS excluído, regressão validada) | Validada (implementada — `.item` + `LauncherInstalled.dat`, fixture `Bloons TD 6` validada) | Validada (implementada — leitura offline de `catcache.bin` Base64-JSON em `ProgramData`: **507 jogos base reais**, DLCs/engines filtrados, sem captura de tokens) | Indisponível (sem OAuth desktop público oficial) | Parcial (EOS API restrita a clientes autorizados) | Parcial (local NEXUS; remoto limitado) | Parcial (`.item` `MainGameAppName` e categoria `addons` filtrados) | Indisponível (sem assinatura própria) | Validada (implementada — `catcache.bin` + cache automático em segundo plano de capas `DieselGameBoxTall` e banners `DieselGameBox` de `cdn1.epicgames.com`) | Implementada (`com.epicgames.launcher://apps/...?action=launch`) | Implementada (`com.epicgames.launcher://apps/...?action=install`) | Desconhecida (por jogo) | Viável (Ubisoft/Rockstar/EA) |
| **Amazon Games** | Validada (implementada — `amazon-games://`, `Amazon Games.exe`, `%LOCALAPPDATA%\Amazon Games\Data\Games\Sql`) | Validada (implementada — cópia temporária somente leitura de `GameInstallInfo.sqlite` + `GameInstallMetadataInfo.sqlite`; verifica `Installed = 1` + pasta existente) | Validada (implementada — leitura autorizada da biblioteca local `Entitlements.sqlite` via DPAPI do usuário Windows: **485 jogos únicos `Sonic:Game` / `LIVE`**; `secure.sqlite` estritamente ignorado) | Indisponível (sem API pública oficial de terceiros) | Indisponível (sem sistema universal de conquistas) | Parcial (local NEXUS + `LastPlayed` real filtrando sentinela `0001-01-01`) | Indisponível | Parcial (filtra `ProductLine = Sonic:Game` e `State = LIVE`, não confunde resgates externos GOG/Epic/EA) | Validada (implementada — metadados de `Entitlements.sqlite` + `ProductDetails.sqlite` + cache automático em segundo plano das capas oficiais `m.media-amazon.com`) | Validada (implementada — `amazon-games://play/<product_id>`) | Indisponível (delegar ao launcher) | Desconhecida | Baixa |
| **Ubisoft Connect** | Validada (implementada — `Ubisoft\Launcher`, `uplay://`, `UbisoftConnect.exe` v`172.0.13225`) | Validada (implementada — `HKLM\...\Ubisoft\Launcher\Installs` + `Uninstall\Uplay Install`, filtra caminhos Steam) | Validada (implementada — protobuf/YAML nativo `cache\configuration\configurations` em Rust puro + enriquecimento `galaxy-2.0.db`: **46 jogos base reais**, DLCs/PTS/duplicatas Steam filtrados) | Indisponível via API pública oficial | Indisponível (sem API pública oficial) | Parcial (horas locais `GameTimes` + NEXUS) | Filtrado (entradas sem `start_game:` excluídas) | Parcial (Ubisoft+ — sem API oficial) | Validada (implementada — `WebCache` offline + cache em segundo plano de capas/banners oficiais `ubistatic3-a.akamaihd.net`) | Validada (implementada — `uplay://launch/<id>/0`) | Implementada (`uplay://install/<id>`) | Parcial (local `savegames` somente leitura futura) | Validada (implementada — `launcher_dependencies` validado em `The Division 2` via `uplay_r2_loader64.dll`, 0 duplicatas) |
| **Battle.net** | Validada (implementada — `Uninstall\Battle.net`, `battlenet://`, `product.db` v`2.53.8.17986`) | Validada (implementada — parser protobuf puro de `product.db` + `Battle.net.config` + `.build.info`/`.flavor.info`: `World of Warcraft` `wowf` `48,1 GB` em `H:\`) | Indisponível (Blizzard não expõe endpoint universal público de biblioteca não instalada) | Requer autorização (Blizzard OAuth 2.0 oficial p/ APIs de jogo — Fase 4) | Parcial (por jogo via API oficial: WoW, D3, SC2 — Fase 4) | Parcial (local NEXUS + `LastPlayed` real via `Battle.net.config`) | Validada (implementada — flavors/edições persistidos em `game_editions` sem duplicatas: `wowf`, `_retail_`, `_classic_`) | Parcial (WoW sub não exposta diretamente em API pública) | Parcial (`product.db`, `.build.info`, `.flavor.info`, `BattleNetDetailsCard` + SteamGridDB) | Validada (implementada — `battlenet://<product_code>`, ex. `battlenet://WoW`) | Indisponível (delegar ao launcher) | N/A (server-side na maioria) | Baixa |
| **GOG GALAXY** | Validada (implementada — `GOG.com\GalaxyClient`, `goggalaxy://`, `galaxy-2.0.db`) | Validada (implementada — `GOG.com\Games`, `InstalledBaseProducts`, `PlayTasks` validados) | Validada (implementada — leitura local segura de `galaxy-2.0.db` `gog_*` + sincronização OAuth 2.0 filtrada por `game_type == "game"` via `api.gog.com/products`) | Implementada (OAuth 2.0 + PKCE `S256` no navegador padrão, tokens + refresh automático no Windows Credential Manager) | Validada (implementada — importação offline somente leitura de `Achievements`/`UserAchievements`/`LocalizedAchievements` do `galaxy-2.0.db`: **8.579 conquistas reais** em **141 jogos**, rótulo `OfficialGalaxyCache`) | Validada (implementada — snapshots oficiais de `GameTimes` + sessões passivas NEXUS conciliadas) | Filtrado (`ReleaseProperties.isDlc = 1` excluído da grade base) | Indisponível | Validada (implementada — `GamePieces`, capas/banners/ícones `WebCache` locais e aliases `allGameReleases`) | Implementada (executável DRM-free validado ou `goggalaxy://openGameView/<id>`) | Parcial (`goggalaxy://openGameView/<id>`) | Viável Fase 5 (`CloudSavesLocations` inspecionado) | Validada: filtro estrito `gog_*` impede duplicação de Steam/Epic/Xbox/EA/Ubisoft |
| **EA App** | Validada (implementada — `EA Desktop` 64/32-bit, `origin2://`, `EADesktop.exe` v`13.735.2.6250`) | Validada (implementada — `Origin Games`/`EA Games`/`Uninstall` + `LocalContent\*.mfst` + `__Installer\installerdata.xml`, ignora chaves obsoletas e caminhos Steam) | Parcial (implementada — biblioteca adquirida lida offline via cache local `galaxy-2.0.db` `origin_*` quando presente: **34 jogos base reais**, `@steam` filtrados; EA não oferece API pública oficial) | Indisponível via API pública oficial | Indisponível (sem API pública oficial) | Parcial (horas locais `GameTimes` + NEXUS) | Filtrado (`isDlc = 1` excluído) | Parcial (EA Play sem API oficial) | Validada (implementada — `installerdata.xml` + `GamePieces` + capas/banners/ícones `WebCache` offline) | Implementada (`origin2://game/launch?offerIds=<id>` ou executável validado) | Parcial (`origin2://game/launch?offerIds=<id>`) | Desconhecida | Validada (implementada — `launcher_dependencies` via `__Installer\installerdata.xml`, `EADesktopInstaller`, `Core\Activation`) |
| **Xbox / MS Store** | Validada (implementada — `AppModel\Repository\Packages` `Microsoft.GamingApp` v`2701.1001.24.0` + `GamingServices`, zero alteração em `WindowsApps`) | Validada (implementada — `GamingServices\PackageRepository` + `XboxGames\*\MicrosoftGame.config` + `appxmanifest.xml`: `Minecraft Launcher` em `C:\XboxGames`) | Validada (implementada — biblioteca adquirida lida offline via `Microsoft.GamingApp` `AsyncCache.db` `entitlement_data`/`product_summary`: **15 jogos adquiridos** com `StoreId`, separados automaticamente de **61 jogos do Histórico Game Pass** em `galaxy-2.0.db` via `FormerSubscription`) | Requer autorização (MSA / Xbox Live — Fase 3) | Requer autorização (Xbox Live REST / Gamerscore — Fase 4) | Parcial (horas locais `GameTimes` + NEXUS) | Filtrado (`productKind != "GAME"` e bundles redundantes removidos) | Validada (distingue `OwnedPermanent` vs `Subscription` ativo vs `FormerSubscription` histórico Game Pass) | Validada (implementada — `product_summary` pt-BR + `MicrosoftGame.config` + `WebCache` + cache oficial `store-images.s-microsoft.com`) | Validada (implementada — WinRT AUMID via `explorer.exe shell:AppsFolder\<PFN>!<AppId>`) | Implementada (`ms-windows-store://pdp/?ProductId=<StoreId>`) | Parcial (`XboxGames\GameSave` / cloud gerenciado pelo OS) | Média (EA Play / Ubisoft via Game Pass) |
| **Rockstar** | Validada (implementada — identificação multifatorial PE `VersionInfo` em Rust puro + `rockstar://` + Uninstall + `ProgramData`, v`1.0.106.2879`) | Validada (implementada — instalações standalone em `HKLM\...\Rockstar Games\*`; ignora `titles.dat` cifrado e não duplica `InstallFolderSteam`/`InstallFolderEpic`) | Indisponível (sem API pública oficial) | Indisponível via API pública oficial | Indisponível (sem API pública oficial) | Parcial (local NEXUS) | Indisponível | Indisponível (GTA+ sem API pública) | Parcial (SteamGridDB) | Implementada (executável validado ou `rockstar://` / via loja de origem Steam/Epic) | Indisponível (delegar ao launcher) | Parcial (Documentos/Rockstar somente leitura futura) | Validada (implementada — `launcher_dependencies` validado em `GTA San Andreas DE` via `title.rgl` / `Rockstar-Games-Launcher.exe`, 0 duplicatas) |
| **Hydra** | Validada (implementada — aba dedicada `/hydra`) | Validada (implementada — leitor LevelDB/Snappy somente leitura de `%APPDATA%\hydralauncher\hydra-db` + fallback SQLite legado; `1` jogo ativo e instalado real: `Cities: Skylines II`) | Indisponível (`LocalUnmanaged` — não comprova licença comercial; zero fontes de pirataria) | N/A (apenas organização local) | Experimental (conquistas Hydra reservadas para Fase 4 com rótulo `ThirdPartyHydra`) | Implementada (`playTimeInMilliseconds` local + NEXUS) | Indisponível | N/A | Parcial (`hydra-db` + SteamGridDB) | Validada (implementada — executável local validado sem shell) | Indisponível | Indisponível | Nenhuma |
| **Hytale** | Validada (implementada) | Validada (implementada — `patchline.json` + `HytaleClient.exe` em `%APPDATA%\Hytale`) | Parcial (título único; presença local indica instalação) | Indisponível (`.keys\` e `account.dat` estritamente ignorados) | Indisponível (não observado localmente) | Parcial (local NEXUS) | Parcial (`UserData\Mods` — 45 mods indexados somente leitura) | N/A | Parcial (`patchline.json`, mundos/mods + SteamGridDB) | Validada (implementada — `hytale-launcher.exe` validado) | Indisponível (delegar ao launcher) | Parcial (`UserData\Saves` — 1 mundo `Chap1` indexado somente leitura; backup Fase 8) | Nenhuma |
| **GameWave** | Validada (implementada — aba dedicada `/gamewave`, v1.3.0-alpha16) | Validada (implementada — somente pastas em `preferences.json -> gamesFolder` com `.exe` válido; 0 falsos instalados) | N/A (Catálogo separado de **2.941 ports ativos** + **223 jogos web ativos** ≠ propriedade/instalação — regressão #4 validada) | N/A | Indisponível | Parcial (local NEXUS) | Indisponível | N/A | Validada (implementada — `catalog.json` + `webgames-cache.json`) | Validada (implementada — ports nativos via `.exe` validado; jogos web abrem `https://` exclusivamente no navegador padrão externo — NUNCA na WebView do NEXUS) | Indisponível (delegar ao `GameWave.exe`) | Desconhecida | Nenhuma |
| **Horizon Launcher** | Validada (implementada — Experimental, v0.2.0) | Validada (implementada — parser JSON defensivo de `%APPDATA%\horizon-launcher\instances.json` + `settings.json`; 1 instância real `Horizon`) | N/A (instâncias Minecraft locais; `accounts.json` e `account-session.lock` estritamente ignorados) | N/A (tokens locais ignorados) | Indisponível | Implementada (`played_secs` por instância + local NEXUS) | Parcial (versões Minecraft) | N/A | Parcial (`instances.json` + SteamGridDB) | Validada (implementada — delegada a `horizon-launcher.exe` validado) | Indisponível (delegar ao launcher) | Parcial (`minecraft_dir\saves` somente leitura futura) | Minecraft (conta gerenciada pelo Horizon) |
| **Manual** | N/A | Validada (implementada — cadastro validado `.exe`/`.lnk`) | N/A | N/A | Parcial (registro manual rotulado explicitamente) | Viável (n/impl.) (local NEXUS) | Parcial (cadastro manual) | N/A | Viável (n/impl.) (Metadata Engine + custom) | Validada (implementada — execução direta sem shell) | Indisponível | Parcial (caminho informado pelo usuário) | Configurável |
| **Custom Engine** | N/A | Viável (Fase 8 — JSON declarativo) | N/A | Indisponível (sem scripts arbitrários) | Indisponível | Viável (local NEXUS) | Indisponível | N/A | Parcial (JSON + Metadata Engine) | Viável (protocolo/exe validado) | Indisponível | Opcional | Configurável |

---

## 3. Riscos de Manutenção e Restrições Críticas

| Provedor | Principais Riscos de Manutenção e Restrições | Alternativa Legítima Adotada pelo NEXUS |
|---|---|---|
| **Steam** | Perfis privados ou "Detalhes de jogos" ocultos retornam listas vazias; limite de ~100k req/dia sem header `Retry-After` | Descoberta local funciona 100% offline; backoff exponencial + aviso claro sobre privacidade do perfil |
| **Epic Games** | Falso negativo histórico se consultar apenas `WOW6432Node` ou `Program Files (x86)`; API de biblioteca não é aberta para apps desktop arbitrários sem acordo EOS | Descoberta multi-visão (64-bit + 32-bit + protocolo + caminho) separando EOS; importação local via `.item` e `LauncherInstalled.dat` |
| **GOG GALAXY** | `galaxy-2.0.db` pode estar travado durante uso do GOG e mistura jogos de Steam/Epic/Xbox importados pelo usuário | Leitura segura (read-only / cópia temporária se locked) filtrando `releaseKey` por plataforma nativa `gog_*` |
| **Xbox / MS Store** | Pastas `WindowsApps` são protegidas pelo sistema; APIs Xbox Live de biblioteca/conquistas exigem credenciais/aprovação de app Microsoft | Usar exclusivamente WinRT `PackageManager` + `GamingServices` registry + `shell:AppsFolder`; documentar limitações de nuvem |
| **EA / Ubisoft / Rockstar** | Ausência de APIs públicas oficiais de terceiros para biblioteca completa e conquistas; formatos binários/cifrados (`titles.dat`) | Foco em detecção confiável, jogos instalados, resolução de dependências cruzadas (Steam/Epic) e monitoramento local de sessões |
| **Battle.net** | `product.db` usa Protobuf não documentado oficialmente; múltiplos flavors de um mesmo jogo (ex.: WoW `wowf` vs `_retail_` vs `_classic_`) | Combinar `Battle.net.config` (JSON), `.build.info`/`.flavor.info` (texto estruturado) e parser resiliente de `product.db` |
| **Hydra / GameWave / Horizon** | Versões alpha/early (`GameWave 1.3.0-alpha16`, `Horizon 0.2.0`), schemas sujeitos a quebra | Parsers tolerantes a campos ausentes/desconhecidos, versionamento defensivo, isolamento de jogos web e limite ético estrito |


## Ajuste Steam / Big Picture — 2026-12-03

- Consulta da galeria do Console usa o filtro Steam já existente; detalhes separam as conquistas Steam de caches Xbox/Galaxy. Evidência local somente leitura: Batman Arkham Knight = 113 Steam, 90 desbloqueadas; mais 113 Xbox separadas. Isso não altera a matriz de suporte das demais lojas.
- `GetPlayerAchievements` e `GetSchemaForGame` agora solicitam `l=brazilian`, conforme [documentação oficial Steamworks](https://partner.steamgames.com/doc/webapi/ISteamUserStats?l=brazilian). Implementado e compilado/testado; tradução ao vivo não validada nesta sessão. Requer chave Steam previamente configurada, perfil acessível e tradução fornecida pelo jogo; atualização pelo botão explícito “Atualizar Steam (pt-BR)”.
- Instalação no Console reutiliza o fluxo oficial já implementado de Steam/GOG/Epic/Ubisoft/EA/Xbox e exclui direitos `former_subscription`. UI testada com chamadas simuladas; nenhum launcher, download ou instalação real foi acionado nesta sessão.

### Ajustes após revisão dos prints — 2026-12-03

- Home do Big Picture reformulada com destaque no jogo, capas sem metadados repetidos, fileiras reais e transição vertical; posições horizontais preservadas. Franquias com altura natural e mosaico maior, sem esticamento.
- Página do jogo usa seleção explícita e navegação espacial pelo controle, independente do foco nativo da WebView; ações continuam usando os comandos existentes.
- Conquistas priorizam Steam quando há dados; sem dados Steam, mostram uma loja disponível identificada, sem somar contagens entre lojas. Nenhuma nova integração ou alteração de banco nesta revisão.
- Validação desta revisão: TypeScript, Biome (55 arquivos), 11 testes Vitest e build Vite; Playwright com fixtures em 1440×900/1280×720, incluindo D-pad/A/B via Gamepad API, foco nativo removido e preservação de rolagem. Controle físico não validado. Nenhum jogo ou instalação real executado. Aviso de bundle >500 kB permanece.

### Descrições sob demanda — 2026-12-03

Implementado em `nexus-core::descriptions`, exposto por `fill_missing_game_description` com UUID validado. Steam Store `/api/appdetails` (`l=brazilian`, `filters=basic`) e GOG `/products/{id}?expand=description`, exclusivamente IDs ou aliases já associados ao jogo. Não autentica nem conecta contas; não altera os estados de detecção/conexão/sincronização de biblioteca. Textos existentes preservados; respostas limitadas a 2 MiB e 12 s por requisição, sem redirecionamento, saída como texto e cache SQLite. Idioma conforme disponibilidade. Retorno público real de ambos os endpoints conferido; parsers testados. Integração no executável ainda depende do check nativo bloqueado pelo ambiente (PROJECT_STATE.md). Nenhuma nova API para outras lojas.

### Fontes complementares de descrição — 2026-12-03

Metadados independentes dos cinco estados de integração de launchers/contas/bibliotecas. Implementados no core Rust e disponíveis no editor PC/Console. Não criam conta conectada nem sincronizam biblioteca.

| Fonte | Estado implementado / evidência | Configuração / limites |
|---|---|---|
| Wikipedia PT | Busca e extrato via Action API; consulta pública real de Majora's Mask conferida; parser testado | Sem chave; português não garante variante brasileira. Seleção explícita e atribuição com link ao artigo. |
| ScreenScraper | `jeuRecherche.php`, seleção de sinopse pt/en/fr e plataforma; parser com fixture | Credenciais de desenvolvedor e condições de distribuição do provedor. Não validado com credenciais reais. |
| IGDB | OAuth client credentials Twitch, busca games/summary/storyline/platforms; parser com fixture | Client ID/Secret próprios; geralmente inglês. Não validado com credenciais reais. |
| DeepL API Free | Tradução explícita do candidato para PT-BR; texto identificado como traduzido | Chave própria, consome cota; nunca automático. Não validado com chave real. |

Chaves no Windows Credential Manager; timeout 15 s e limite 2 MiB por resposta, sem redirecionamentos, mensagens de erro sem URL/segredos. Falha de uma fonte não impede as demais. Candidatos guardados no SQLite por até 24 h para aplicação validada no jogo correto; proveniência persistente e cache offline do texto aplicado. Wikipedia/ScreenScraper podem trazer outras edições: usuário confirma resultado. Não há garantia de cobertura de todos os jogos. Check do shell nativo pendente conforme PROJECT_STATE.md.

Documentação consultada: [ScreenScraper API](https://www.screenscraper.fr/webapi2.php), [IGDB API](https://api-docs.igdb.com/), [MediaWiki TextExtracts](https://www.mediawiki.org/wiki/Extension:TextExtracts), [DeepL tradução](https://developers.deepl.com/api-reference/translate/request-translation).

### Organização de apps e mídia — 2026-12-03

- Credenciais de ScreenScraper/IGDB/DeepL agora em Configurações PC/Console; slots do Windows Credential Manager preservados. Não altera estado de contas/bibliotecas sincronizadas.
- Steam Software: [IStoreService/GetAppList](https://partner.steamgames.com/doc/webapi/IStoreService), filtro exclusivo `include_software`, paginação limitada e cache de AppIDs. Implementado, testes de aplicação no SQLite aprovados; requisição autenticada real ainda não validada. Reutiliza chave Steam existente; falha mantém classificação anterior e avisa.
- Imagens Steam: `appdetails` por vínculo conhecido, screenshots cacheadas. Metacritic PC opcional fornecido pela mesma resposta, com URL original; resposta real 620=95, 208650 sem nota. Nenhum scraper direto do Metacritic, sem promessa de cobertura universal.
- IGDB: busca inclui screenshots, aggregated_rating/count e external_games.url. Referência escolhida explicitamente por usuário, inclusive para ISO/Recomp; atualização futura por ID. Crítica IGDB nunca rotulada Metacritic. Implementado/testado com fixtures; validação autenticada real pendente.
- Screenshots servidas pelo protocolo local nexusart/UUID/screenshot-N após validação do registro e diretório. HTTPS allowlist, sem redirecionamento, seis JPEGs de até 4 MiB e timeout 15 s por download. Cache SQLite 0009 e arquivos locais; revisão nativa ainda bloqueada conforme PROJECT_STATE.md.

### Galerias automáticas — 2026-12-04

A galeria no PC e Big Picture busca as referências ao iniciar. Jogos instalados mantêm imagens offline e jogos desinstalados usam imagens remotas sob demanda.

Na associação de mídia, as origens genéricas de importação de Recomps permitem busca pelo título. A busca reconhece rótulos de launcher, shadPS4/RPCS3/PCSX2 e marcações de disco e idioma em ISOs.

Ao varrer as pastas de ROMs, o NEXUS agenda as galerias dos clássicos em segundo plano. Para ISOs importadas, consulta IGDB com o sistema registrado e usa o título extraído do arquivo como alternativa.

IGDB consulta primeiro o slug normalizado, depois busca títulos e nomes alternativos. Subtítulos exigem plataforma compatível. Recomps podem recuperar uma referência única mesmo com origem legada incorreta.

### Home e logos — 2026-12-04

A Home usa o logo escolhido quando disponível. Com a chave SteamGridDB, o app busca logos estáticos ausentes em segundo plano, priorizando instalados e jogos recentes. Uma correspondência única por título é necessária para aplicar a arte automaticamente.

Big Picture · Emuladores & Recomps associa automaticamente sistemas do catálogo local a pixel art, logos e ícones disponíveis. A navegação por plataforma funciona mesmo sem acesso às imagens remotas.
