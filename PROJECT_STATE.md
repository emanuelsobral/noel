# PROJECT_STATE.md — Estado Vivo do Projeto

**Última atualização:** `2026-12-01`  
**Fase atual:** **FASE 2D — EA App, Ubisoft Connect, Rockstar Games Launcher e Dependências Cruzadas** (**Concluída — Aguardando revisão e autorização para Fase 2E**)

---

## 1. Objetivos da Fase Atual (Fase 2D — Concluída)
- [x] Inspecionar somente leitura registros, protocolos (`origin2://`, `uplay://`, `rockstar://`), pastas de dados e marcadores reais de dependência cruzada nos jogos Steam instalados (`The Division 2`, `GTA San Andreas - The Definitive Edition`).
- [x] Implementar leitor PE `VS_VERSION_INFO` (`StringFileInfo`) em **Rust puro sem `unsafe`** (`crates/nexus-providers/src/pe_version.rs`) para verificação multifatorial do executável real.
- [x] Implementar **EA App (`EaProvider`)**, **Ubisoft Connect (`UbisoftProvider`)** e **Rockstar Games Launcher (`RockstarProvider`)**, registrando em `ProviderRegistry::with_phase2d_defaults()` e mantendo apenas `battlenet` (2E) e `xbox` (2F) como planejados.
- [x] Implementar detecção e persistência idempotente de **dependências cruzadas** em `launcher_dependencies` (`crates/nexus-providers/src/dependencies.rs` + `DiscoveryEngine` + `NexusDatabase`), exibindo badges e status (*Detectado* / *Ausente*) em `GameDetailPage.tsx`.
- [x] Executar todos os Quality Gates (`cargo fmt`, `clippy -- -D warnings`, `42/42` testes Rust, `integration_phase2d` real, Biome, TypeScript, Vitest `2/2`, build Vite) e atualizar documentação viva.

---

## 2. Funcionalidades Implementadas e Validadas com Dados Reais (2026-12-01)

- **12 Provedores Ativos Validados com Dados Reais:**
  1. **Steam:** bibliotecas `H:\` e `D:\` (`36` instalados), capas/banners locais + Steam Web API opt-in + `steam://install` / `steam://uninstall` + dependências cruzadas automáticas.
  2. **Epic Games Launcher:** registro 64-bit + `Win64\EpicGamesLauncher.exe`, EOS isolado, parser `.item` + `catcache.bin` offline (`507` jogos base + capas/banners `cdn1.epicgames.com`).
  3. **GOG GALAXY:** cópia temporária somente leitura de `galaxy-2.0.db` filtrada para `gog_*`, metadados ricos, `GameTimes`, `WebCache` local e aliases multiplataforma.
  4. **Amazon Games (Fase 2C):** `client_detected = true`, `485` jogos únicos (`Entitlements.sqlite` DPAPI autorizado + `GameInstallInfo`/`ProductDetails`), capas oficiais `m.media-amazon.com`, `amazon-games://play/<id>`, `secure.sqlite` 100% ignorado.
  5. **EA App (Fase 2D):** `client_detected = true` (`v13.735.2.6250`, `EADesktop.exe`, `origin2://`, `419 ms`), **`34` jogos únicos da biblioteca adquirida** (cache local `origin_*` em `galaxy-2.0.db` com capas/banners `WebCache` offline e horas jogadas, `@steam` filtrados) + parser `.mfst` / `__Installer\installerdata.xml` para instalados no disco (`0` falsos positivos em chaves históricas sem `InstallDir`).
  6. **Ubisoft Connect (Fase 2D):** `client_detected = true` (`v172.0.13225`, `UbisoftConnect.exe`, `uplay://`, `415 ms`), **`46` jogos únicos da biblioteca adquirida** via parser protobuf/YAML nativo em Rust puro de `%LOCALAPPDATA%\Ubisoft Game Launcher\cache\configuration\configurations` + enriquecimento local `WebCache`/horas + cache automático em segundo plano de capas/banners oficiais `ubistatic3-a.akamaihd.net`, agrupado sem duplicatas com a instalação Steam de `Tom Clancy's The Division 2` (`uplay_r2_loader64.dll`).
  7. **Rockstar Games Launcher (Fase 2D):** `client_detected = true` (`v1.0.106.2879`, `Launcher.exe`, `1 ms`) via identificação multifatorial (`PE VersionInfo` em Rust puro + `rockstar://` + Uninstall + `%PROGRAMDATA%\Rockstar Games\Launcher`; `Launcher.exe` falso rejeitado em teste unitário), `titles.dat` cifrado ignorado, dependência cruzada validada em `Grand Theft Auto: San Andreas - The Definitive Edition` (`title.rgl`, `Rockstar-Games-Launcher.exe`, `Social-Club-Setup.exe`) sem duplicação.
  8. **Hydra Launcher (Aba `/hydra`):** leitor LevelDB/Snappy em Rust puro (`1` ativo instalado: `Cities: Skylines II`).
  9. **Hytale Launcher:** `patchline.json` + `HytaleClient.exe` + card somente leitura de mundos (`Chap1`), `45` mods filtráveis e tamanho real no `C:`.
  10. **GameWave (Aba `/gamewave`):** `library.json` (`1` port instalado: `Conker's Bad Fur Day · CBFD-Recompiled`), catálogo com capas (`2.941` ports + `223` jogos web externos).
  11. **Horizon Launcher (Experimental):** `1` instância instalada (`Minecraft — Horizon`) + card somente leitura de mundos (`Save The`), mods (`OptiFine`), `20` resource packs, `3` shaders e tamanho real no `C:`.
  12. **Manual Provider:** CRUD completo + execução direta sem shell.
- **Dependências Cruzadas (`launcher_dependencies`):** tabela populada automaticamente a cada descoberta, exposta em `InstallationView.launcher_dependencies` e exibida com badge e status de detecção do launcher secundário na página de detalhes do jogo.
- **SteamGridDB & Mídia Animada (`100 MB`):** limite unificado em `100 MB` + HTTP `Range`/`206` em `nexusart://`.
- **Armazenamento por Unidade (`/storage`):** agrupamento por disco (`H:\`, `D:\`, `C:\`), badges nos cards e filtros clicáveis por unidade.

---

## 3. Pendências / Bloqueios Conhecidos

- **Auditoria Cargo (`cargo-audit`):** ainda não instalado globalmente; opcional via `cargo install cargo-audit`.
- **2 Provedores Planejados Restantes (Fases 2E–2F):** Battle.net (`2E`) e Xbox / Microsoft Store (`2F`).
- **APIs de biblioteca EA / Ubisoft / Rockstar:** nenhum dos três disponibiliza API pública oficial de terceiros para biblioteca não instalada ou conquistas (documentado de forma transparente em `CAPABILITIES.md` e na Central de Integrações).

---

## 4. Últimos Resultados de Testes (2026-12-01)

- `cargo fmt --all -- --check`: **PASSOU** (0 diffs)
- `cargo clippy --workspace --exclude nexus-desktop --all-targets -- -D warnings`: **PASSOU** (0 warnings, 0 erros)
- `cargo test --workspace --exclude nexus-desktop`: **PASSOU** (`42/42` testes unitários, regressão e integração aprovados)
- `integration_phase2d --ignored --nocapture` (dados reais): **PASSOU** (`ea` `13.735.2.6250` com `34` jogos, `ubisoft` `172.0.13225` com `46` jogos, `rockstar` `1.0.106.2879` via PE `VersionInfo`, `The Division 2 → ubisoft`, `GTA San Andreas DE → rockstar`, 0 duplicatas, `2,60 s`)
- `pnpm --filter @nexus/desktop typecheck`: **PASSOU** (0 erros)
- `pnpm --filter @nexus/desktop exec biome check .`: **PASSOU** (`28` arquivos, 0 erros)
- `pnpm --filter @nexus/desktop test -- --run` (Vitest): **PASSOU** (`2/2` testes)
- `pnpm --filter @nexus/desktop build` (Vite): **PASSOU** (`dist/` gerado em `9,72 s`)

---

## 5. Próximas Tarefas (FASE 2E — Aguardando Autorização)
1. Inspecionar somente leitura `C:\ProgramData\Battle.net\Agent\product.db`, `%APPDATA%\Battle.net\Battle.net.config` e `H:\Games\World of Warcraft` (`.build.info` / `_forever_\.flavor.info`).
2. Implementar **Battle.net Provider (`BattlenetProvider`)** com suporte explícito a edições/flavors (`wowf`, `_retail_`, `_classic_`) em `game_editions` e lançamento autorizado via `battlenet://`.
3. Validar com dados reais locais (World of Warcraft `wowf` em `H:\Games\World of Warcraft`), executar todos os Quality Gates e atualizar documentação viva.
