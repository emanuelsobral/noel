# PROJECT_STATE.md — Estado Vivo do Projeto

**Última atualização:** `2026-12-01`  
**Fase atual:** **FASE 2F — Xbox / Microsoft Store (FASE 2 100% CONCLUÍDA!)** (**Aguardando revisão e autorização para Fase 3**)

---

## 1. Objetivos da Fase Atual (Fase 2F — Concluída)
- [x] Inspecionar somente leitura `HKCU\...\AppModel\Repository\Packages`, `HKLM\SOFTWARE\Microsoft\GamingServices\PackageRepository\Root`, `GameConfig`, `C:\XboxGames` (`MicrosoftGame.Config` + `appxmanifest.xml`) e `galaxy-2.0.db` (`xboxone_*`), **sem jamais tocar em ACLs ou posse de `WindowsApps`**.
- [x] Implementar **Xbox / Microsoft Store Provider** (`crates/nexus-providers/src/xbox/mod.rs`) em Rust puro (`winreg` + parser XML seguro de `MicrosoftGame.config` e `AppxManifest.xml` + `galaxy_cache` `xboxone_*`), descobrindo jogos instalados no disco e a biblioteca Xbox adquirida/jogada (`66` jogos únicos, `1` instalado: `Minecraft Launcher`).
- [x] Implementar validador `validate_winrt_aumid` (`nexus-domain`) e execução segura `LaunchTargetKind::WinrtAumid` via `explorer.exe shell:AppsFolder\<PackageFamilyName>!<AppId>` + abertura oficial da Microsoft Store (`ms-windows-store://pdp/?ProductId=<StoreId>`) em `LaunchEngine`.
- [x] Registrar todos os **14 ecossistemas ativos** em `ProviderRegistry::with_phase2f_defaults()` (zero provedores planejados restantes na Fase 2!), executar todos os Quality Gates + `integration_phase2f` real e atualizar documentação viva.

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
9. **Xbox / Microsoft Store (Fase 2F):** `client_detected = true` (`v2701.1001.24.0`, `493 ms`), **`66` jogos únicos** (`1` instalado: `Minecraft Launcher` em `C:\XboxGames\Minecraft Launcher` com `WinrtAumid` `Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft` + `65` biblioteca adquirida/jogada `xboxone_*` com capas `WebCache` locais e horas jogadas), zero alterações em `WindowsApps`.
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
- `cargo test --workspace --exclude nexus-desktop`: **PASSOU** (`45/45` testes unitários, regressão e integração aprovados)
- `integration_phase2f --ignored --nocapture` (dados reais): **PASSOU** (`xbox` `v2701.1001.24.0` em `493 ms`, `66` jogos únicos, `1` instalado `Minecraft Launcher` com `WinrtAumid`, idempotência confirmada, `0,86 s`)
- `pnpm --filter @nexus/desktop typecheck`: **PASSOU** (0 erros)
- `pnpm --filter @nexus/desktop exec biome check .`: **PASSOU** (`28` arquivos, 0 erros)
- `pnpm --filter @nexus/desktop test -- --run` (Vitest): **PASSOU** (`2/2` testes)
- `pnpm --filter @nexus/desktop build` (Vite): **PASSOU** (`dist/` gerado em `4,35 s`)

---

## 5. Próximas Tarefas (FASE 3 — Contas e Bibliotecas Completas · Aguardando Autorização)
1. Fluxos OAuth2 + PKCE no navegador padrão com callback loopback validado e armazenamento exclusivo no Windows Credential Manager (`keyring`).
2. Sync Manager com backoff exponencial, rate limits e sincronização unificada de contas conectadas (Steam Web API, GOG OAuth, etc.).
3. Central de Integrações com status detalhado de conta conectada vs cliente detectado vs biblioteca sincronizada.
