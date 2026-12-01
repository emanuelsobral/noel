# PROJECT_STATE.md — Estado Vivo do Projeto

**Última atualização:** `2026-12-01`  
**Fase atual:** **FASE 2E — Battle.net (`product.db`, `Battle.net.config`, `.build.info`/`.flavor.info` e `game_editions`)** (**Concluída — Aguardando revisão e autorização para Fase 2F**)

---

## 1. Objetivos da Fase Atual (Fase 2E — Concluída)
- [x] Inspecionar somente leitura `Uninstall\Battle.net`, `battlenet://`, `C:\ProgramData\Battle.net\Agent\product.db`, `%APPDATA%\Battle.net\Battle.net.config` e `H:\Games\World of Warcraft` (`.build.info` + `_forever_\.flavor.info`).
- [x] Implementar **Battle.net Provider** (`crates/nexus-providers/src/battlenet/mod.rs`) com parser protobuf puro em Rust (`#![forbid(unsafe_code)]`) de `product.db`, leitura defensiva de `Battle.net.config` (somente `Games`, ignorando `SavedAccountNames`/tokens), parser `.build.info`/`.flavor.info`, cálculo real do tamanho em disco e agrupamento de múltiplos flavors sob um único jogo canônico sem duplicatas.
- [x] Persistir edições/flavors na tabela `game_editions` (`NexusDatabase`), expor `GameEditionView` em `GameDetail` e renderizar badges de edição + `BattleNetDetailsCard` em `GameDetailPage.tsx`.
- [x] Registrar `BattlenetProvider` em `ProviderRegistry::with_phase2e_defaults()` (deixando apenas `xbox` na Fase 2F), executar todos os Quality Gates + `integration_phase2e` real e atualizar documentação viva.

---

## 2. Funcionalidades Implementadas e Validadas com Dados Reais (2026-12-01)

- **13 Provedores Ativos Validados com Dados Reais (apenas `xbox` restante para Fase 2F):**
  1. **Steam:** bibliotecas `H:\` e `D:\` (`36` instalados), capas/banners locais + Steam Web API opt-in + `steam://install` / `steam://uninstall` + dependências cruzadas automáticas.
  2. **Epic Games Launcher:** registro 64-bit + `Win64\EpicGamesLauncher.exe`, EOS isolado, parser `.item` + `catcache.bin` offline (`507` jogos base + capas/banners `cdn1.epicgames.com`).
  3. **GOG GALAXY:** cópia temporária somente leitura de `galaxy-2.0.db` filtrada para `gog_*`, metadados ricos, `GameTimes`, `WebCache` local e aliases multiplataforma.
  4. **Amazon Games (Fase 2C):** `client_detected = true`, `485` jogos únicos (`Entitlements.sqlite` DPAPI autorizado + `GameInstallInfo`/`ProductDetails`), capas oficiais `m.media-amazon.com`, `amazon-games://play/<id>`, `secure.sqlite` 100% ignorado.
  5. **EA App (Fase 2D):** `client_detected = true` (`v13.735.2.6250`, `419 ms`), `34` jogos únicos da biblioteca adquirida (cache local `origin_*` + `WebCache` + horas jogadas) + parser `.mfst` / `__Installer\installerdata.xml`.
  6. **Ubisoft Connect (Fase 2D):** `client_detected = true` (`v172.0.13225`, `415 ms`), `46` jogos únicos (parser protobuf/YAML nativo `cache\configuration\configurations` + `WebCache` + CDN `ubistatic3-a.akamaihd.net`) + dependência cruzada em `Tom Clancy's The Division 2` (`0` duplicatas).
  7. **Rockstar Games Launcher (Fase 2D):** `client_detected = true` (`v1.0.106.2879`, `1 ms`, identificação multifatorial PE `VersionInfo` em Rust puro), `titles.dat` cifrado ignorado, dependência cruzada validada em `GTA: San Andreas - The Definitive Edition` (`0` duplicatas).
  8. **Battle.net (Fase 2E):** `client_detected = true` (`v2.53.8.17986`, `15 ms`), **`World of Warcraft`** descoberto em `H:\Games\World of Warcraft` (`48,1 GB`, `51.635.033.429` B), edição/flavor **`wowf` (`Classic Era / Forever (_forever_)`)** persistida em `game_editions`, último acesso real (`2026-11-09`), lançamento `battlenet://WoW` e idempotência validada.
  9. **Hydra Launcher (Aba `/hydra`):** leitor LevelDB/Snappy em Rust puro (`1` ativo instalado: `Cities: Skylines II`).
  10. **Hytale Launcher:** `patchline.json` + `HytaleClient.exe` + card somente leitura de mundos (`Chap1`), `45` mods filtráveis e tamanho real no `C:`.
  11. **GameWave (Aba `/gamewave`):** `library.json` (`1` port instalado: `Conker's Bad Fur Day · CBFD-Recompiled`), catálogo com capas (`2.941` ports + `223` jogos web externos).
  12. **Horizon Launcher (Experimental):** `1` instância instalada (`Minecraft — Horizon`) + card somente leitura de mundos (`Save The`), mods (`OptiFine`), `20` resource packs, `3` shaders e tamanho real no `C:`.
  13. **Manual Provider:** CRUD completo + execução direta sem shell.

---

## 3. Pendências / Bloqueios Conhecidos

- **Auditoria Cargo (`cargo-audit`):** ainda não instalado globalmente; opcional via `cargo install cargo-audit`.
- **Último Provedor da Fase 2 (Fase 2F):** **Xbox / Microsoft Store** (WinRT `PackageManager` + `GamingServices` registry + `XboxGames`, sem alterar ACLs de `WindowsApps`, lançamento AUMID).

---

## 4. Últimos Resultados de Testes (2026-12-01)

- `cargo fmt --all -- --check`: **PASSOU** (0 diffs)
- `cargo clippy --workspace --exclude nexus-desktop --all-targets -- -D warnings`: **PASSOU** (0 warnings, 0 erros)
- `cargo test --workspace --exclude nexus-desktop`: **PASSOU** (`43/43` testes unitários, regressão e integração aprovados)
- `integration_phase2e --ignored --nocapture` (dados reais): **PASSOU** (`battlenet` `v2.53.8.17986` em `15 ms`, `World of Warcraft` com edição `wowf` em `game_editions`, `48,1 GB` em `H:\`, `battlenet://WoW`, idempotência confirmada, `0,13 s`)
- `pnpm --filter @nexus/desktop typecheck`: **PASSOU** (0 erros)
- `pnpm --filter @nexus/desktop exec biome check .`: **PASSOU** (`28` arquivos, 0 erros)
- `pnpm --filter @nexus/desktop test -- --run` (Vitest): **PASSOU** (`2/2` testes)
- `pnpm --filter @nexus/desktop build` (Vite): **PASSOU** (`dist/` gerado em `4,69 s`)

---

## 5. Próximas Tarefas (FASE 2F — Aguardando Autorização)
1. Inspecionar somente leitura `GamingServices` registry, `C:\XboxGames` e pacotes AppX/MSIX (sem jamais tocar em ACLs/posse de `WindowsApps`).
2. Implementar **Xbox / Microsoft Store Provider (`XboxProvider`)** descobrindo jogos instalados (ex.: `Minecraft Launcher` em `C:\XboxGames`) + biblioteca local Xbox (`xboxone_*` quando presente em `galaxy-2.0.db`) + lançamento via `shell:AppsFolder\<PFN>!<AppId>` (`WinrtAumid`).
3. Validar com dados reais locais, executar todos os Quality Gates e encerrar a Fase 2 completa!
