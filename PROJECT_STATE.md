# PROJECT_STATE.md — Estado Vivo do Projeto

**Última atualização:** `2026-11-30`  
**Fase atual:** **FASE 2B — Descoberta Local Especializada (Hydra, Hytale, GameWave e Horizon + Abas Dedicadas)** (**Concluída — Aguardando revisão e autorização para Fase 2C**)

---

## 1. Objetivos da Fase Atual (Fase 2B + Abas Dedicadas e Armazenamento por Unidade)
- [x] Implementar **Armazenamento por Unidade (`/storage`)** + badges de unidade (`H:`, `D:`), filtro clicável por unidade na Biblioteca e recálculo assíncrono seguro de tamanhos (`3f665d6`).
- [x] Inspecionar somente leitura os schemas reais dos 4 provedores especializados da Fase 2B (`hydra.db` SQLite 3, `Hytale\patchline.json` + `Saves`/`Mods`, `GameWave\catalog.json`/`webgames-cache.json`, `horizon-launcher\instances.json`).
- [x] Implementar **Hydra Launcher Provider** (`crates/nexus-providers/src/hydra/mod.rs`) em **aba dedicada `/hydra`** (`HydraPage.tsx`), com leitura em cópia temporária somente leitura de `hydra.db`, inferência dinâmica da pasta local (sem caminhos hardcoded), `EntitlementType::LocalUnmanaged` e zero leitura de fontes de download/magnets/tokens.
- [x] Implementar **GameWave Provider** (`crates/nexus-providers/src/gamewave/mod.rs`) em **aba dedicada `/gamewave`** (`GameWavePage.tsx`), com separação estrita entre **Instalados**, **Catálogo de Ports (2.941)** e **Jogos Web (223)**, **teste de regressão #4** provando que o catálogo nunca entra como instalado e abertura de jogos web exclusivamente via `https://` validado no navegador padrão externo (nunca na WebView do Tauri).
- [x] Implementar **Hytale Launcher Provider** (`crates/nexus-providers/src/hytale/mod.rs`) com leitura somente leitura de `patchline.json`, `HytaleClient.exe`, `UserData\Saves` (`1` mundo) e `UserData\Mods` (`45` mods), ignorando `.keys\*` e `account.dat`.
- [x] Implementar **Horizon Launcher Provider** (`crates/nexus-providers/src/horizon/mod.rs`, Experimental) com parser JSON defensivo de `instances.json` + `settings.json` (`played_secs`), ignorando `accounts.json` e `account-session.lock`.
- [x] Corrigir contenção SQLite WAL (`DEFERRED -> WRITE`) durante descoberta paralela adicionando `write_lock` serializado no `NexusDatabase`.
- [x] Validar com dados reais locais (todos os 7 provedores ativos) e executar todos os Quality Gates.

---

## 2. Funcionalidades Implementadas e Validadas com Dados Reais (2026-11-30)

- **Validação Real Combinada da Fase 2B (7 Provedores Ativos — somente leitura em TempDir isolado):**
  - **Steam:** `client_detected = true`, bibliotecas `H:\` e `D:\`, capas/banners locais + Steam Web API opt-in + `steam://install` / `steam://uninstall`.
  - **Epic Games Launcher:** `client_detected = true` via registro **64-bit** + `Win64\EpicGamesLauncher.exe` (EOS excluído; fixture `Bloons TD 6` + regressão 64-bit validadas).
  - **GOG GALAXY:** `client_detected = true`, cópia temporária somente leitura de `galaxy-2.0.db` filtrada estritamente para `gog_*`, metadados ricos, `GameTimes`, capas `.webp` locais e aliases `allGameReleases`.
  - **Hydra Launcher (Aba `/hydra`):** `client_detected = true`, **`4` jogos** (`3` registros ativos do `hydra.db` + **`1` instalado**: `Mega Man 8-Bit Deathmatch` em `D:\Hydra`), marcados como `LocalUnmanaged` e isolados da biblioteca principal.
  - **Hytale Launcher (Biblioteca Principal):** `client_detected = true`, **`1` jogo instalado** (`Hytale` · canal `release` · `1` mundo salvo `Chap1` · `45` mods detectados em modo somente leitura).
  - **GameWave (Aba `/gamewave`):** `client_detected = true`, **`0` instalados** (zero contaminação do catálogo), **`2.941` ports open-source ativos** + **`223` jogos web ativos** (abertos somente em navegador externo `https://`).
  - **Horizon Launcher (Biblioteca Principal):** `client_detected = true`, **`1` instância instalada** (`Minecraft — Horizon (Horizon)`, versão `native-2b77287-c92eb0ccb802`, `3.098 s` jogados).
  - **Totais Combinados Reais:** **`225` descobertos em `1.425 ms`** → **`219` jogos canônicos** na Biblioteca Principal + **`4` jogos** na aba Hydra + **`2.941` ports / `223` web games** na aba GameWave (`0` erros).
- **Armazenamento por Unidade (`/storage`):** `H:\` (`28` jogos · `578,08 GB`), `D:\` (`6` jogos · `303,52 GB`), chips clicáveis na Biblioteca e recálculo assíncrono seguro de tamanhos.
- **Manual Provider + SteamGridDB + Tela Início:** CRUD completo de jogos manuais, artes em 4 slots (estáticas + animadas `.webm`/`.gif`/APNG), busca em lote cancelável, modo hover para `.webm` e tela Início com Hero 16:9.

---

## 3. Pendências / Bloqueios Conhecidos

- **Auditoria Cargo (`cargo-audit`):** ainda não instalado globalmente; opcional instalar via `cargo install cargo-audit`.
- **Sincronização online Steam Web API real:** opt-in via chave de API no Windows Credential Manager (em **Configurações**).
- **6 Provedores Planejados Restantes (Fases 2C–2F):** Amazon Games (`2C`), EA App / Ubisoft Connect / Rockstar (`2D`), Battle.net (`2E`), Xbox / Microsoft Store (`2F`) permanecem transparentes como `ImplementationStatus::Planned`.

---

## 4. Últimos Resultados de Testes (2026-11-30)

- `cargo fmt --all -- --check`: **PASSOU** (0 diffs)
- `cargo clippy --workspace --all-targets -- -D warnings`: **PASSOU** (0 warnings, 0 erros)
- `cargo test --workspace`: **PASSOU** (`30/30` testes unitários, regressão #4 GameWave, regressão 64-bit Epic e integração aprovados)
- `integration_phase2b --ignored --nocapture` (dados reais): **PASSOU** (`225` descobertos em `1.425 ms`, Hydra `4`/`1`, Hytale `1`/`1`, GameWave `0` instalados + `2.941` ports + `223` web games, Horizon `1`/`1`, `err=None`)
- `pnpm --filter @nexus/desktop typecheck`: **PASSOU** (0 erros)
- `pnpm --filter @nexus/desktop lint` (Biome): **PASSOU** (28 arquivos, 0 erros)
- `pnpm --filter @nexus/desktop test -- --run` (Vitest): **PASSOU** (`2/2` testes, incluindo virtualização de 5.000 jogos)
- `pnpm --filter @nexus/desktop build` (Vite): **PASSOU** (`dist/` gerado em `8,32 s`)

---

## 5. Próximas Tarefas (FASE 2C — Aguardando Autorização)
1. Inspecionar somente leitura `%LOCALAPPDATA%\Amazon Games\Data\Games\Sql\GameInstallInfo.sqlite` / `GameProductInfo.sqlite` e `Global.settings`/`User.settings`.
2. Implementar **Amazon Games Provider** (detecção local, jogos instalados e adquiridos locais quando populados, protocolo `amazon-games://play/<id>`, distinção clara de resgates externos Prime Gaming).
3. Criar testes unitários com fixtures anonimizadas + validação real na máquina.
