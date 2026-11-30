# INTEGRATIONS.md — Estudo Técnico e Evidências dos 13 Provedores

**Data da inspeção somente leitura:** `2026-11-30`  
**Escopo:** Evidências locais reais coletadas no ambiente Windows x64, formatos estruturados, protocolos URI, APIs oficiais, restrições de segurança e checklist de aceitação por provedor.

> **Portabilidade:** Todos os caminhos abaixo representam evidências concretas observadas nesta máquina para validação e criação de fixtures anonimizadas. O código de produção **jamais** pode fixar caminhos absolutos de usuário ou letras de unidade — deve sempre resolver via Registro do Windows, Known Folders (`%LOCALAPPDATA%`, `%APPDATA%`, `%PROGRAMDATA%`, `%PROGRAMFILES%`, `%PROGRAMFILES(X86)%`) e protocolos registrados.

---

## 1. Steam (`provider_id = "steam"`)

### Evidências Locais Verificadas (2026-11-30)
- **Registro:**
  - `HKCU\Software\Valve\Steam`: `SteamPath = h:/games/steam`, `SteamExe = h:/games/steam/steam.exe`
  - `HKLM\SOFTWARE\WOW6432Node\Valve\Steam` e `HKLM\SOFTWARE\Valve\Steam`: `InstallPath = H:\Games\Steam`
- **Protocolo:** `steam://` → `"H:\Games\Steam\steam.exe" -- "%1"`
- **Bibliotecas (`libraryfolders.vdf`):**
  1. `H:\Games\Steam\steamapps` — **31** arquivos `appmanifest_*.acf` (ex.: `1030300` Hollow Knight: Silksong, `105600` Terraria, `108600` Project Zomboid, `1272080` PAYDAY 3, `1547000` GTA: San Andreas - The Definitive Edition, `1868140` DAVE THE DIVER, `203160` Tomb Raider, `220200` Kerbal Space Program).
  2. `D:\SteamLibrary\steamapps` — **6** arquivos `appmanifest_*.acf` (`1623730` Palworld, `1850570` DEATH STRANDING DIRECTOR'S CUT, `1888930` The Last of Us Part I, `2121510` Tenebris Somnia, `2221490` Tom Clancy's The Division 2, `4001890` How to Fish).
- **Arquivos auxiliares:** `config\loginusers.vdf` (presente), `userdata\` (2 perfis locais).

### Estratégia Técnica
- **Fase 1 (Local / Offline):** parser VDF/ACF puro em Rust para `libraryfolders.vdf` e `appmanifest_*.acf` (extraindo `appid`, `name`, `installdir`, `SizeOnDisk`, `StateFlags`, `LastUpdated`, `LastPlayed`, `MountedDepots`). Filtrar runtimes/ferramentas (ex.: Steamworks Common Redistributables `228980`, Proton) ou classificá-los corretamente. Lançamento via `steam://rungameid/<appid>`.
- **Fase 3 / 4 (Online — Opt-in):** Steam Web API (`IPlayerService/GetOwnedGames`, `ISteamUserStats/GetPlayerAchievements`, `ISteamUserStats/GetGlobalAchievementPercentagesForApp`) com chave/autenticação autorizada pelo usuário, backoff exponencial sem depender de `Retry-After` (limite aproximado de 100k req/dia) e tratamento explícito de perfis privados ("Game details" restrito retorna array vazio sem erro HTTP).
- **Dependências cruzadas observadas:** `2221490` (The Division 2 → Ubisoft Connect) e `1547000` (GTA San Andreas DE → Rockstar Games Launcher).

---

## 2. Epic Games Launcher (`provider_id = "epic"`)

### Evidências Locais Verificadas (2026-11-30)
- **Executáveis:**
  - `C:\Program Files\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe` (v`20.3.10-0+UE5`)
  - `C:\Program Files\Epic Games\Launcher\Portal\Binaries\Win32\EpicGamesLauncher.exe`
- **Registro (CAUSA RAIZ DO FALSO NEGATIVO ANTERIOR!):**
  - `HKLM\SOFTWARE\Epic Games\EpicGamesLauncher` (**visão 64-bit!**): `AppDataPath = C:\ProgramData\Epic\EpicGamesLauncher\Data\`
  - `HKLM\SOFTWARE\WOW6432Node\Epic Games\EpicGamesLauncher`: **NÃO EXISTE** nesta máquina.
  - `HKLM\SOFTWARE\WOW6432Node\Epic Games\EOS`: pertence exclusivamente ao **Epic Online Services** (`C:\Program Files (x86)\Epic Games\Epic Online Services`) e **não** deve ser confundido com o launcher principal.
- **Protocolo:** `com.epicgames.launcher://` → `"C:\Program Files\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe" %1`
- **Manifestos e dados:**
  - `%PROGRAMDATA%\Epic\EpicGamesLauncher\Data\Manifests\*.item` (atualmente `0` arquivos `.item` presentes na máquina; `H:\Games\BloonsTD6` não existe atualmente no disco).
  - `%PROGRAMDATA%\Epic\UnrealEngineLauncher\LauncherInstalled.dat` (presente, `InstallationList` vazia no momento).
  - `%PROGRAMDATA%\Epic\EpicGamesLauncher\Data\Catalog\catcache.bin` (presente).

### Estratégia Técnica e Teste de Regressão Obrigatório
- Consultar **ambas** as visões do registro (`KEY_WOW64_64KEY` e `KEY_WOW64_32KEY`), protocolo `com.epicgames.launcher://` e diretórios `Program Files` + `Program Files (x86)`, rejeitando entradas que apontem apenas para `Epic Online Services`.
- **Regressão obrigatória (Seção 8):** teste automatizado simulando ausência de `WOW6432Node\Epic Games\EpicGamesLauncher` e presença em 64-bit + `Program Files\...\Win64\EpicGamesLauncher.exe` + fixture anonimizada `.item` baseada em `Bloons TD 6` (`DisplayName`, `AppName`, `CatalogNamespace`, `CatalogItemId`, `InstallLocation`, `LaunchExecutable`, `bIsIncompleteInstall`, `MainGameAppName`).
- Lançamento autorizado: `com.epicgames.launcher://apps/<CatalogNamespace>%3A<CatalogItemId>%3A<AppName>?action=launch&silent=true`.

---

## 3. Amazon Games (`provider_id = "amazon"`)

### Evidências Locais Verificadas (2026-11-30)
- **Executável:** `%LOCALAPPDATA%\Amazon Games\App\Amazon Games.exe` (v`3.0.9778.3-OFFICIAL-ed2583a1`)
- **Protocolo:** `amazon-games://` → `"C:\Users\gamer\AppData\Local\Amazon Games\App\Amazon Games.exe" "%1"`
- **Dados locais:** `%LOCALAPPDATA%\Amazon Games\Data\` (`Games`, `Global.settings`, `User.settings`, `OfflineCache`). Os bancos SQLite `Data\Games\Sql\GameInstallInfo.sqlite` e `GameProductInfo.sqlite` ainda não foram gerados/populados localmente nesta máquina.

### Estratégia Técnica
- Detecção via protocolo `amazon-games://` + `%LOCALAPPDATA%\Amazon Games\App\Amazon Games.exe`.
- Quando `GameInstallInfo.sqlite` / `GameProductInfo.sqlite` existirem, ler em modo somente leitura para importar instalações e títulos nativos Amazon (diferenciando-os de chaves resgatadas para GOG/Epic/EA).
- Lançamento via protocolo `amazon-games://play/<product_id>`.

---

## 4. Ubisoft Connect (`provider_id = "ubisoft"`)

### Evidências Locais Verificadas (2026-11-30)
- **Executável:** `C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\UbisoftConnect.exe` (v`3.0.0`)
- **Registro:** `HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher` (`InstallDir`), subchave `Installs` (atualmente 0 entradas diretas).
- **Protocolo:** `uplay://` → `"C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\UbisoftConnect.exe" "%1"`
- **Dados locais:** `%LOCALAPPDATA%\Ubisoft Game Launcher\` (`settings.yaml`, `cache\configuration`, `cache\ownership`, `spool\`).

### Estratégia Técnica
- Ler `HKLM\...\Ubisoft\Launcher\Installs\<id>` (`InstallDir`) e validar caminhos existentes.
- Mapear dependências cruzadas para jogos adquiridos via Steam/Epic (ex.: `Tom Clancy's The Division 2` detectado na Steam).
- Lançamento direto via `uplay://launch/<game_id>/0` apenas para instalações diretas Ubisoft; jogos Steam+Ubisoft mantêm launch target primário via Steam com `launcher_dependency = ubisoft`.
- Limitação explícita: Ubisoft não expõe API pública oficial de terceiros para biblioteca não instalada nem conquistas.

---

## 5. Battle.net (`provider_id = "battlenet"`)

### Evidências Locais Verificadas (2026-11-30)
- **Executável:** `C:\Program Files (x86)\Battle.net\Battle.net.exe` (v`2.53.8.17986`)
- **Registro:** `HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Battle.net` (`InstallLocation`) + `Capabilities`.
- **Protocolo:** `battlenet://` → `"C:\Program Files (x86)\Battle.net\Battle.net.exe" --uri="%1"`
- **Dados locais:**
  - `C:\ProgramData\Battle.net\Agent\product.db` (formato binário Protobuf).
  - `%APPDATA%\Battle.net\Battle.net.config` (JSON contendo `Games: { battle_net, wowf }`).
- **Jogo real verificado:** `H:\Games\World of Warcraft`
  - `.build.info` (tabela delimitada por `|`): branch `us`, ativo `1`, versão `1.60.1.70862`, produto `wowf`.
  - `_forever_\.flavor.info`: `Product Flavor = wowf` (World of Warcraft Classic Era / Forever), executável `_forever_\Wow.exe`.

### Estratégia Técnica
- Combinar parser resiliente de `product.db` (Protobuf) + `Battle.net.config` (JSON) + validação de `.build.info` e `.flavor.info` na pasta de instalação.
- Modelar **flavors/edições** explicitamente (ex.: WoW Retail `wow`, Classic Era `wowf`, Classic Progression, PTR) como `game_editions` vinculadas ao jogo canônico sem gerar duplicatas confusas.
- Lançamento autorizado: `battlenet://<product_code>` (ex.: `battlenet://WoW`).
- Fase 4 (opcional): API oficial Blizzard OAuth 2.0 (`oauth.battle.net`) por jogo específico (WoW/D3/SC2), sem presumir sistema universal de conquistas Battle.net.

---

## 6. GOG GALAXY (`provider_id = "gog"`)

### Evidências Locais Verificadas (2026-11-30 — Fase 2A)
- **Executável:** `C:\Program Files (x86)\GOG Galaxy\GalaxyClient.exe` (v`2.0.86.13`)
- **Registro:** `HKLM\SOFTWARE\WOW6432Node\GOG.com\GalaxyClient\paths` (`client = C:\Program Files (x86)\GOG Galaxy`); `GOG.com\Games` (0 instalações diretas no momento).
- **Protocolo:** `goggalaxy://` → `"C:\Program Files (x86)\GOG Galaxy\GalaxyClient.exe" /urlProtocol="%1"`
- **Dados locais:** `%PROGRAMDATA%\GOG.com\Galaxy\storage\galaxy-2.0.db` (**SQLite 3, 17,9 MB** — exige cópia temporária somente leitura pois `ProgramData` bloqueia criação de `-shm` por processo não elevado!) e `%PROGRAMDATA%\GOG.com\Galaxy\webcache\<userId>\<plataforma>\<id>\<arquivo>`.

### Mapa Completo de Dados Encontrados em `galaxy-2.0.db` (Uso Atual vs Fases Futuras)
1. **Importado na Fase 2A (estritamente nativo `gog_*`, zero duplicação cross-platform):**
   - `LibraryReleases` + `ReleaseProperties`: **243** entradas `gog_*`, sendo **183 jogos base visíveis** (`isDlc = 0, isVisibleInLibrary = 1`), `9` DLCs filtradas e `51` subentradas ocultas de bundles filtradas quando não instaladas.
   - `GamePieces` (`title`, `originalTitle`, `meta`, `originalMeta`, `summary`, `allGameReleases`): títulos, descrições, estúdios, publicadoras, gêneros, data de lançamento e **mapeamento oficial multiplataforma `allGameReleases`** (ex.: `Control Ultimate Edition` mapeia `steam_870780`, `epic_Calluna`, `xboxone_951560105` → usado na tabela `game_external_aliases` para deduplicação determinística 98%!).
   - `WebCache` + `WebCacheResources` + `WebCacheResourceTypes`: capas verticais (`verticalCover`), banners (`background`) e ícones (`squareIcon`) em `.webp` já cacheados localmente no disco (0 requisições de rede!).
   - `GameTimes` + `LastPlayedDates` (filtrados para `gog_*`): snapshots oficiais de tempo jogado e última execução.
   - `InstalledBaseProducts` + `PlayTasks`/`PlayTaskLaunchParameters` (filtrados para `gog_*` com executável existente e validado no disco) + registro `GOG.com\Games\*`.
2. **Dados Ricos Preservados e Documentados para Fases Futuras (NÃO importados como jogos GOG na Fase 2A):**
   - **Outras plataformas presentes em `LibraryReleases` (referência secundária para Fases 2D/2F/3):** `xboxone` (`69` jogos, `12.211 min` em `GameTimes`), `origin`/EA (`41` jogos, `3.139 min`), `uplay`/Ubisoft (`39` jogos, `3.098 min`) e `steam` (`1` jogo). **Nunca** importados como propriedade GOG.
   - **Conquistas locais (`Achievements`, `UserAchievements`, `LocalizedAchievements` — Fase 4):** **9.660** registros de conquistas (`5.462` GOG, `3.563` Xbox, `591` Origin/EA, `44` Steam) e **20.507** traduções localizadas com ícones desbloqueados/bloqueados e raridade.
   - **Saves em nuvem e datas de aquisição (`CloudSavesLocations` — 6 entradas; `ProductPurchaseDates` — 393 entradas — Fase 5):** mapeamento de diretórios de saves e histórico de aquisição para timeline/backup.

### Estratégia Técnica Implementada (Fase 2A)
- Cópia temporária segura (`TempDir`) de `galaxy-2.0.db` (+ `-wal`/`-shm` se presentes) aberta em modo `read_only(true)` sem travar o GOG Galaxy nem gravar em `ProgramData`.
- **Regra crítica anti-duplicação (Seção 10.6):** filtro estrito `WHERE releaseKey LIKE 'gog_%'` + teste de regressão dedicado garantindo que `steam_*`, `epic_*`, `xboxone_*`, `origin_*` e `uplay_*` nunca sejam importados como jogos GOG.
- Suporte a lançamento direto do executável DRM-free (quando validado no disco) ou via protocolo `goggalaxy://openGameView/<productId>`.

---

## 7. EA App (`provider_id = "ea"`)

### Evidências Locais Verificadas (2026-11-30)
- **Executáveis:** `C:\Program Files\Electronic Arts\EA Desktop\EA Desktop\EADesktop.exe` e `EALauncher.exe` (v`13.735.2.6250`).
- **Registro:** `HKLM\SOFTWARE\Electronic Arts\EA Desktop` e `WOW6432Node` (`ClientPath`, `DesktopAppPath`, `LauncherAppPath`, `InstallLocation`), além de chave legada `Origin`.
- **Protocolo:** `origin2://` → `C:\Program Files\Electronic Arts\EA Desktop\EA Desktop\EALauncher.exe "%1"`
- **Dados locais:** `C:\ProgramData\EA Desktop\` e `%LOCALAPPDATA%\Electronic Arts\EA Desktop\` (`cloudsync`, `OfflineCache`).

### Estratégia Técnica
- Detecção via chaves `EA Desktop` (64-bit e 32-bit) + validação de `EADesktop.exe`/`EALauncher.exe`.
- Descoberta de jogos instalados via entradas de Uninstall/registro de títulos EA + manifestos locais de instalação (`__Installer\installerdata.xml` quando presentes nas pastas de jogo).
- Modelar `launcher_dependency = ea` para jogos Steam/Epic/Game Pass que exigem EA App.
- Limitação explícita: EA não disponibiliza API pública oficial para biblioteca, EA Play ou conquistas.

---

## 8. Xbox / Microsoft Store (`provider_id = "xbox"`)

### Evidências Locais Verificadas (2026-11-30)
- **Pacotes AppX/MSIX (via interface autorizada `Get-AppxPackage`):**
  - `Microsoft.GamingApp` (`Microsoft.GamingApp_8wekyb3d8bbwe`, v`2701.1001.24.0`)
  - `Microsoft.GamingServices` (`Microsoft.GamingServices_8wekyb3d8bbwe`, v`39.118.30001.0`)
  - `Microsoft.XboxGamingOverlay`, `Microsoft.XboxIdentityProvider`, `Microsoft.Xbox.TCUI`
  - `Microsoft.4297127D64EC6` (**Minecraft Launcher**, `Microsoft.4297127D64EC6_8wekyb3d8bbwe`)
- **Registro GamingServices (somente leitura):**
  - `HKLM\SOFTWARE\Microsoft\GamingServices\PackageRepository\Root` (1 raiz ativa apontando para `Microsoft.4297127D64EC6`)
  - `HKLM\SOFTWARE\Microsoft\GamingServices\GameConfig` (3 chaves registradas: `BethesdaSoftworks.ProjectRelic`, `Microsoft.4297127D64EC6`, `Microsoft.OE-Augusta`)
- **Diretórios observados:** `C:\Program Files\XboxService`, `H:\WindowsApps`, `C:\Program Files\ModifiableWindowsApps`, `C:\XboxGames` (`Minecraft Launcher`, `GameSave`).

### Estratégia Técnica e Restrições de Segurança
- **Proibição absoluta:** nunca alterar permissões/ACLs, nunca tomar posse de `WindowsApps`, nunca modificar `GamingServices`.
- Descoberta via WinRT `Windows.Management.Deployment.PackageManager` (`windows-rs`) cruzado com `GamingServices\PackageRepository\Root` e `MicrosoftGame.config` (quando legível em `XboxGames` / `ModifiableWindowsApps`).
- Lançamento suportado pelo SO: `AppListEntry::LaunchAsync` ou `ShellExecuteW` com `shell:AppsFolder\<PackageFamilyName>!<AppId>`.
- Biblioteca adquirida / Game Pass / Conquistas / Gamerscore dependem de APIs Xbox Live restritas (Fase 3/4 sob revisão de aprovação de aplicativo Microsoft/MSA).

---

## 9. Rockstar Games Launcher (`provider_id = "rockstar"`)

### Evidências Locais Verificadas (2026-11-30)
- **Executável:** `C:\Program Files\Rockstar Games\Launcher\Launcher.exe`
- **Identificação Multifatorial Verificada (jamais apenas por `Launcher.exe`!):**
  - `CompanyName = "Rockstar Games"`
  - `ProductName = "Rockstar Games Launcher"`
  - `FileDescription = "Rockstar Games Launcher"`
  - `ProductVersion = "1.0.106.2879"`
- **Protocolo:** `rockstar://` → `"C:\Program Files\Rockstar Games\Launcher\Launcher.exe" "%1"%*`
- **Dados locais:** `%PROGRAMDATA%\Rockstar Games\Launcher\` (`titles.dat` 6.256 bytes binário/cifrado, `settings_machine.dat`, `svc_events.json`).

### Estratégia Técnica
- Detecção exige no mínimo 2 evidências convergentes: protocolo `rockstar://` ou registro `HKLM\SOFTWARE\[WOW6432Node\]Rockstar Games\Launcher` **+** assinatura/metadados PE `VersionInfo` confirmando `Rockstar Games Launcher`.
- Descoberta de jogos via subchaves `HKLM\SOFTWARE\[WOW6432Node\]Rockstar Games\*` (`InstallFolder`, `InstallFolderSteam`, `InstallFolderEpic`).
- Mapeamento explícito de dependência para jogos Steam/Epic (ex.: `GTA: San Andreas - The Definitive Edition` já presente na Steam) evitando criação de entradas duplicadas.

---

## 10. Hydra Launcher (`provider_id = "hydra"`)

### Evidências Locais Verificadas (2026-11-30)
- **Executável:** `C:\Program Files\Hydra\Hydra.exe` (v`4.2.0.0`), localizado via registro `Uninstall` (`DisplayName = Hydra`, `DisplayVersion = 4.2.0`, `DisplayIcon = C:\Program Files\Hydra\Hydra.exe,0`).
- **Dados locais:** `%APPDATA%\hydra\hydra.db` (arquivo único de `1.470.464` bytes) e `%APPDATA%\hydra\logs\achievements.txt`.
- **Biblioteca local verificada:** `D:\Hydra\` contendo `Mega Man 8-Bit Deathmatch` (`Mega Man 8-Bit Deathmatch.exe`, `zandronum.exe`).

### Estratégia Técnica e Limite Ético/Legal
- Foco exclusivo em **organização de jogos locais autorizados** pelo usuário.
- Na Fase 2B, inspecionar o cabeçalho e formato somente leitura de `hydra.db` (LevelDB/SQLite/bincode) para importar jogos cadastrados, caminhos de executáveis, tempo registrado localmente e conquistas Hydra.
- **Regras obrigatórias:**
  - Marcar `entitlement_type = LocalUnmanaged` (nunca comprovação de licença comercial).
  - Marcar conquistas importadas como `source = ThirdPartyHydra` (nunca misturadas a conquistas oficiais).
  - Zero suporte a fontes de download, torrents, cracks, ativadores ou contorno de DRM.

---

## 11. Hytale Launcher (`provider_id = "hytale"`)

### Evidências Locais Verificadas (2026-11-30)
- **Executável:** `C:\Program Files\Hypixel Studios\Hytale Launcher\hytale-launcher.exe` (v`2026.10.09-4e41671`).
- **Dados locais (`%APPDATA%\Hytale\`):**
  - Metadados estruturados: `manifest.json` (`Id`, `Name`, `Version`, `Description`), `patchline.json` (`patchline`, `user_data`), `settings.json` (`language`).
  - Instalação do jogo: `install\release\package\game\latest\Client\HytaleClient.exe`, `Server\HytaleServer.jar`, `Assets.zip`, `install\release\package\jre\`.
  - Dados do jogador: `UserData\Saves\` (**1 mundo local**), `UserData\Mods\` (**45 mods instalados**), `UserData\Settings.json`.
  - Arquivos sensíveis a **IGNORAR completamente**: `.keys\*` e `account.dat`.

### Estratégia Técnica
- Descoberta 100% somente leitura de `manifest.json`, `patchline.json` e verificação de `HytaleClient.exe`.
- Indexar contagem/localização de mundos (`UserData\Saves`) e mods (`UserData\Mods`) em modo somente leitura, preparando a arquitetura para backup/gerenciamento de mundos na Fase 8.
- Nunca modificar arquivos de mundos, mods ou chaves durante a descoberta. Lançamento preferencial via `hytale-launcher.exe` (ou fluxo autorizado pelo launcher).

---

## 12. GameWave (`provider_id = "gamewave"`)

### Evidências Locais Verificadas (2026-11-30)
- **Aplicação:** `%LOCALAPPDATA%\Programs\GameWave\GameWave.exe` (v`1.3.0-alpha16`, app desktop .NET + Avalonia UI).
- **Componente auxiliar:** `%LOCALAPPDATA%\Programs\GameWave\WebGameHost\GameWave.WebGameHost.exe`.
- **Preferências (`%LOCALAPPDATA%\GameWave\Launcher\preferences.json`):**
  - `gamesFolder = C:\Users\gamer\AppData\Local\GameWave\Games`
  - `catalogUrl = https://gamewave.digital/ports/catalog.json`
  - `webGamesUrl = https://gamewave.digital/ports/webgames.json`
- **Catálogos estruturados:**
  - `%LOCALAPPDATA%\Programs\GameWave\catalog.json` (**8,8 MB**, **2.943 entradas** de ports open-source / recompilações comunitárias; campos úteis: `id`, `name`, `folderName`, `executableName`, `category`, `platforms`, `tags`, `coverUrl`, `steamGridDbGameId`, `installation`).
  - `%LOCALAPPDATA%\GameWave\Launcher\webgames-cache.json` (**237 jogos web**; campos: `id`, `name`, `playUrl`, `browserTech`, `playMode`, `coverUrl`, `steamGridDbGameId`).
  - Cache de capas: `%LOCALAPPDATA%\GameWave\Launcher\artwork-cache\`.

### Estratégia Técnica e Segurança
- **Separação rigorosa (Seção 10.12):** os 2.943 itens de `catalog.json` e 237 itens de `webgames-cache.json` são um **catálogo de descoberta**, **NÃO** jogos adquiridos nem instalados!
- Somente pastas realmente presentes em `preferences.json -> gamesFolder` com executável válido entram como `Installation` instalada. Jogos web podem ser importados opcionalmente (opt-in) como tipo `WebGame` com status `CatalogAvailable` / `Bookmarked`.
- **Isolamento de segurança:** jogos web **jamais** serão abertos na WebView privilegiada do NEXUS. Valida-se na Fase 2B se `GameWave.exe` / `GameWave.WebGameHost.exe` aceita abertura autorizada; caso contrário, abre-se a `playUrl` validada (`https://`) no navegador padrão do Windows.

---

## 13. Horizon Launcher (`provider_id = "horizon"`)

### Evidências Locais Verificadas (2026-11-30)
- **Executável:** `%LOCALAPPDATA%\Programs\Horizon Launcher\horizon-launcher.exe` (v`0.2.0`, launcher de Minecraft escrito em Rust — `horizon-rust/horizon`).
- **Dados locais:**
  - `%APPDATA%\horizon-launcher\`:
    - `instances.json` (1 instância configurada atualmente: chave `horizon`).
    - `settings.json` (`minecraft_dir`, `server_dir`, `game_architecture`, `install_new_versions`, `while_playing`, etc.).
    - `versions\` (`native-2b77287-64adaec171f6`, `native-2b77287-c92eb0ccb802`, `nightly-2026-11-22-2b77287`, `nightly-2026-11-22-f1bb66f`).
    - `minecraft\version_manifest_v2.json`, `benchmarks\launcher-*-session.json`.
    - Arquivos sensíveis a **IGNORAR completamente**: `accounts.json` e `account-session.lock`.
  - `%APPDATA%\horizon-launcher-location\`: `migration.lock` (indica suporte a migração de diretório de dados; checar se existir arquivo de redirecionamento de localização).

### Estratégia Técnica
- Parser JSON estritamente defensivo (tolerante a campos desconhecidos e mudanças de versão pós `0.2.0`).
- Importar instâncias de Minecraft gerenciadas pelo Horizon (vinculadas ao jogo canônico Minecraft ou instâncias distintas conforme preferência do usuário).
- Lançamento delegado via `horizon-launcher.exe` (respeitando a autenticação Microsoft/Minecraft gerenciada pelo próprio Horizon).

---

## 14. Checklist Padrão de Aceitação por Integração (Seção 39)

Toda integração (da Fase 1 à Fase 3) só será marcada como concluída após cumprir integralmente:

- [ ] Detecção confiável do launcher sem falsos positivos/negativos e sem caminhos hardcoded.
- [ ] Descoberta de instalações com identificadores estáveis (`provider_game_id`).
- [ ] Prevenção de duplicatas e mapeamento de dependências cruzadas quando aplicável.
- [ ] Tratamento resiliente de caminhos inválidos, arquivos ausentes e discos desconectados.
- [ ] Importação idempotente e repetível sem sobrescrever metadados/notas bloqueados pelo usuário.
- [ ] Tratamento limpo de launcher ausente, conta desconectada e falhas parciais.
- [ ] Zero exposição de credenciais ou tokens em logs, banco não protegido ou exports.
- [ ] Inicialização segura (quando suportada) ou explicação clara na UI quando indisponível.
- [ ] Suporte a cancelamento (`CancellationToken`) e timeout.
- [ ] Logs estruturados sanitizados + testes unitários/parser com fixtures anonimizadas + regressão.
- [ ] `CAPABILITIES.md` e `INTEGRATIONS.md` atualizados com data e evidência de validação.
