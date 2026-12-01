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
- **Schemas reais verificados em `%LOCALAPPDATA%\Amazon Games\Data\Games\Sql\` (2026-12-01 — Fase 2C):**
  - `Entitlements.sqlite` (tabela `game_entitlements`, cifrado por usuário via Windows DPAPI): lido com autorização explícita do usuário em cópia temporária somente leitura (sem `unsafe_code`, via `ProtectedData::Unprotect` em lote por arquivos temporários sem deadlock). Filtra estritamente `ProductLine` contendo `game` (`Sonic:Game`) e `State = LIVE`, importando **`485` jogos únicos** com `ProductIdStr`, `ProductTitle`, `Genres` e `ProductIconUrl` (`https://m.media-amazon.com/images/I/...`).
  - `GameInstallInfo.sqlite` (tabela `DbSet`, texto claro): `Id`, `InstallDirectory`, `InstallVersion`, `Installed` (`0`/`1`), `ProductTitle`, mesclado por `ProductId` sem duplicatas.
  - `GameInstallMetadataInfo.sqlite` (tabela `DbSet`, texto claro): `Id`, `LastPlayed` (sentinela `"0001-01-01 00:00:00"` filtrada corretamente).
  - `ProductDetails.sqlite` (tabela `game_product_info`, BLOB UTF-8 JSON): enriquece descrição localizada `pt-BR`, estúdio, publicadora, gêneros e data de lançamento.
  - **Restrição estrita de segurança:** `secure.sqlite` (credenciais/sessões) permanece **100% ignorado**.
- **Implementação validada (`crates/nexus-providers/src/amazon/mod.rs`):** **`485` jogos únicos descobertos em `1.996 ms`**, lançamento via `amazon-games://play/<product_id>`, e cache automático em segundo plano das capas oficiais `m.media-amazon.com` (`validate_amazon_artwork_url`, sem consumir cota do SteamGridDB).

---

## 4. Ubisoft Connect (`provider_id = "ubisoft"`) — **Implementada e Validada (Fase 2D)**

### Evidências Locais Verificadas (2026-12-01)
- **Executável:** `C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\UbisoftConnect.exe` (v`172.0.13225` via `Uninstall\Uplay`)
- **Registro:** `HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher` (`InstallDir`, `Version = 13225`), subchave `Installs` (`0` instalações diretas atualmente).
- **Protocolo:** `uplay://` → `"C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\UbisoftConnect.exe" "%1"`
- **Implementação validada (`crates/nexus-providers/src/ubisoft/mod.rs` + `galaxy_cache.rs` + `dependencies.rs`):** **`46` jogos únicos descobertos em `415 ms`** via parser protobuf/YAML nativo em Rust puro de `%LOCALAPPDATA%\Ubisoft Game Launcher\cache\configuration\configurations` (filtrando DLCs sem `start_game:`, servidores PTS/PPS e duplicatas Steam) enriquecido com `WebCache`/horas locais e cache em segundo plano de capas/banners oficiais `ubistatic3-a.akamaihd.net`; ignora `user.dat`/tokens/spool, lança via `uplay://launch/<id>/0`, instala via `uplay://install/<id>` e persiste dependência cruzada validada em `Tom Clancy's The Division 2` (`uplay_r2_loader64.dll`) sem duplicar.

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

## 7. EA App (`provider_id = "ea"`) — **Implementada e Validada (Fase 2D)**

### Evidências Locais Verificadas (2026-12-01)
- **Executáveis:** `C:\Program Files\Electronic Arts\EA Desktop\EA Desktop\EADesktop.exe` e `EALauncher.exe` (v`13.735.2.6250`).
- **Registro:** `HKLM\SOFTWARE\Electronic Arts\EA Desktop` e `WOW6432Node` (`DesktopAppPath`, `ClientPath`, `LauncherAppPath`, `DestagerLoopCheck\UpdateTargetVersion`). Chaves históricas em `WOW6432Node\Origin Games\*` sem `InstallDir` são descartadas (zero falsos positivos).
- **Protocolo:** `origin2://` → `C:\Program Files\Electronic Arts\EA Desktop\EA Desktop\EALauncher.exe "%1"`
- **Implementação validada (`crates/nexus-providers/src/ea/mod.rs` + `galaxy_cache.rs`):** **`34` jogos únicos descobertos em `419 ms`** mesclando instalações locais (`.mfst` + `__Installer\installerdata.xml` + registro validado) com a biblioteca adquirida offline `origin_*` de `galaxy-2.0.db` (quando presente, com capas/banners/ícones `WebCache` offline, horas jogadas e aliases multiplataforma; `@steam` e chaves obsoletas sem `InstallDir` filtrados); ignora caches cifrados em `ProgramData\EA Desktop\<hash>`.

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

## 9. Rockstar Games Launcher (`provider_id = "rockstar"`) — **Implementada e Validada (Fase 2D)**

### Evidências Locais Verificadas (2026-12-01)
- **Executável:** `C:\Program Files\Rockstar Games\Launcher\Launcher.exe` (v`1.0.106.2879`)
- **Identificação Multifatorial Implementada em Rust Puro (`crates/nexus-providers/src/pe_version.rs` + `rockstar/mod.rs`):**
  - Lê `VS_VERSION_INFO` / `StringFileInfo` da seção `.rsrc` sem `unsafe`: confirma `CompanyName = "Rockstar Games"` e `ProductName = "Rockstar Games Launcher"` (`ProductVersion = "1.0.106.2879"`).
  - Exige ≥ 2 fatores convergentes (`PE VersionInfo` + `rockstar://` / `Uninstall\Rockstar Games Launcher` / `%PROGRAMDATA%\Rockstar Games\Launcher`). Teste automatizado garante rejeição de qualquer `Launcher.exe` genérico de terceiros.
- **Implementação validada:** detectado em `1 ms`, `titles.dat` cifrado estritamente ignorado, `InstallFolderSteam`/`InstallFolderEpic` nunca duplicam jogos de lojas, e dependência cruzada validada em `Grand Theft Auto: San Andreas - The Definitive Edition` (`title.rgl`, `Rockstar-Games-Launcher.exe`, `Social-Club-Setup.exe`).

---

## 10. Hydra Launcher (`provider_id = "hydra"`) — **Implementada e Validada (Fase 2B · Aba Dedicada `/hydra`)**

### Evidências Locais Verificadas (2026-12-01)
- **Executável:** `C:\Program Files\Hydra\Hydra.exe` (v`4.2.0.0`), localizado via registro `Uninstall` (`DisplayName = Hydra`, `DisplayIcon = C:\Program Files\Hydra\Hydra.exe,0`).
- **Banco ativo Hydra 4.x (`%APPDATA%\hydralauncher\hydra-db` — LevelDB com compressão Snappy):**
  - Lido em modo 100% somente leitura via leitor LevelDB/Snappy em Rust puro (`crates/nexus-providers/src/hydra/leveldb.rs`), **sem tocar no arquivo `LOCK`** (funciona mesmo com o Hydra aberto).
  - Filtra exclusivamente o prefixo `!games!` respeitando números de sequência e tombstones, ignorando qualquer registro com `isDeleted = true` e ignorando completamente `!auth!`, `!downloadSources!`, `!repacks!`, magnets e tokens.
  - Fallback automático para o formato SQLite legado (`%APPDATA%\hydra\hydra.db`) somente quando `%APPDATA%\hydralauncher\hydra-db` não existir.
- **Biblioteca local validada:** exatamente **`1` jogo ativo e instalado** (`Cities: Skylines II`) na aba dedicada `/hydra`, isolado da biblioteca comercial principal, marcado como `entitlement_type = LocalUnmanaged` e sincronizado com limpeza automática (`prune_stale_provider_games`) ao remover jogos no Hydra.

---

## 11. Hytale Launcher (`provider_id = "hytale"`) — **Implementada e Validada (Fase 2B)**

### Evidências Locais Verificadas (2026-11-30)
- **Executável:** `C:\Program Files\Hypixel Studios\Hytale Launcher\hytale-launcher.exe` (v`2026.10.09-4e41671`).
- **Dados locais (`%APPDATA%\Hytale\`):**
  - `patchline.json`: `{"patchline":"release","user_data":"...\\Hytale\\UserData"}`. *(Nota empírica: `%APPDATA%\Hytale\manifest.json` pode conter manifesto de pacote de tradução comunitário como `BrazilianTales`, portanto a detecção usa `patchline.json` + `HytaleClient.exe`.)*
  - Instalação do jogo: `install\release\package\game\latest\Client\HytaleClient.exe`.
  - Dados do jogador (somente leitura): `UserData\Saves\` (**1 mundo local**: `Chap1`), `UserData\Mods\` (**45 mods instalados**).
  - Arquivos sensíveis **estritamente ignorados**: `.keys\*` e `account.dat`.
- **Implementação validada (`crates/nexus-providers/src/hytale/mod.rs`):** importa `Hytale` (`canal release`, `1 mundo salvo`, `45 mods`, `Installed`), lançamento validado via `hytale-launcher.exe` (sem modificar saves ou mods).

---

## 12. GameWave (`provider_id = "gamewave"`) — **Implementada e Validada (Fase 2B · Aba Dedicada `/gamewave`)**

### Evidências Locais Verificadas (2026-11-30)
- **Aplicação:** `%LOCALAPPDATA%\Programs\GameWave\GameWave.exe` (v`1.3.0-alpha16`, .NET + Avalonia UI).
- **Preferências (`%LOCALAPPDATA%\GameWave\Launcher\preferences.json`):** `gamesFolder` configurável (atualmente `0` ports instalados no disco).
- **Schemas reais verificados:**
  - `%LOCALAPPDATA%\Programs\GameWave\catalog.json`: objeto raiz com array **`apps`** (**2.943 entradas totais**, **2.941 ports ativos** após filtrar `enabled = false` / `deprecated = true`; campos: `id`, `name`, `folderName`, `executableName`, `category`, `sourcePlatform`, `description`, `descriptionEn`, `projectUrl`, `coverUrl`, `tags`).
  - `%LOCALAPPDATA%\GameWave\Launcher\webgames-cache.json`: objeto raiz com array **`games`** (**237 entradas totais**, **223 jogos web ativos**; campos: `id`, `name`, `category`, `sourcePlatform`, `browserTech`, `playMode`, `playUrl`, `projectUrl`, `description`, `descriptionEn`, `coverUrl`, `tags`).
- **Separação rigorosa e isolamento de segurança validados:**
  - `discover_installations` importa **exclusivamente** subpastas reais em `gamesFolder` contendo executável `.exe` válido (`0` falsos positivos na máquina real + **teste de regressão #4** em `gamewave/mod.rs`).
  - A aba dedicada `/gamewave` separa explicitamente **Instalados**, **Catálogo de Ports (2.941)** e **Jogos Web (223)**.
  - Todo jogo web abre sua `playUrl` validada (`https://` apenas via `validate_external_https_url` + comando IPC `open_external_url`) **exclusivamente no navegador padrão externo do Windows** — **NUNCA** na WebView privilegiada do Tauri.

---

## 13. Horizon Launcher (`provider_id = "horizon"`) — **Implementada e Validada (Experimental · Fase 2B)**

### Evidências Locais Verificadas (2026-11-30)
- **Executável:** `%LOCALAPPDATA%\Programs\Horizon Launcher\horizon-launcher.exe` (v`0.2.0`, launcher de Minecraft escrito em Rust).
- **Schema real verificado em `%APPDATA%\horizon-launcher\`:**
  - `instances.json`: `{"instances":{"horizon":{"name":"Horizon","version":"native-2b77287-c92eb0ccb802","channel":"stable","played_secs":3098,"last_played":1795223242}}}`.
  - `settings.json`: `selected`, `minecraft_dir`.
  - Arquivos sensíveis **estritamente ignorados**: `accounts.json` e `account-session.lock`.
- **Implementação validada (`crates/nexus-providers/src/horizon/mod.rs`):** parser JSON defensivo tolerante a mudanças pós-`0.2.0`, importa instância `Minecraft — Horizon (Horizon)` com tempo de jogo (`played_secs = 3098` → `51 min`) e inicialização delegada ao `horizon-launcher.exe` validado.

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
