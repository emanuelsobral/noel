# PROJECT_STATE.md — Estado Vivo do Projeto

**Última atualização:** `2026-11-30`  
**Fase atual:** **FASE 2A — Epic Games, GOG GALAXY, Deduplicação Multiplataforma e Melhorias UX** (**Concluída — Aguardando revisão e autorização para Fase 2B**)

---

## 1. Objetivos da Fase Atual (Fase 2A + 5 Melhorias Aprovadas)
- [x] Inspecionar `C:\ProgramData\GOG.com\Galaxy\storage\galaxy-2.0.db` (`17,9 MB`) somente leitura e mapear dados nativos GOG vs dados cross-platform reservados para fases futuras em `INTEGRATIONS.md`.
- [x] Evoluir schema SQLite (`0002_phase2a_dedup_and_playtime.sql`): `import_conflicts`, `playtime_snapshots`, `game_external_aliases`.
- [x] Implementar **Epic Games Provider** (visões de registro 64-bit e 32-bit, exclusão explícita de EOS, protocolo `com.epicgames.launcher://`, parser `.item` + fallback `LauncherInstalled.dat`, fixture anonimizada `Bloons TD 6` e **teste de regressão do falso negativo 64-bit**).
- [x] Implementar **GOG GALAXY Provider** (detecção de cliente + leitura somente leitura em cópia temporária de `galaxy-2.0.db` + filtro estrito `gog_*` anti-duplicação + extração de metadados, `GameTimes`, `LastPlayedDates`, capas/banners/ícones `WebCache` locais e aliases `allGameReleases`).
- [x] Implementar **Motor de Deduplicação Multiplataforma** (caminho canônico, aliases cross-platform, título normalizado, conflitos ambíguos em `import_conflicts`, seleção de plataforma padrão e **Desagrupar** reversível).
- [x] Implementar **Steam Web API** (`IPlayerService/GetOwnedGames/v1` com chave no Windows Credential Manager + SteamID64 autodetectado de `config/loginusers.vdf`) e ações oficiais `steam://install/<id>` e `steam://uninstall/<id>` (com modal de confirmação).
- [x] Implementar **Edição e Remoção de Jogos Manuais** (com modal de confirmação sem apagar arquivos do disco) + **Menu Rápido (`...`)** nos cards da grade.
- [x] Implementar **Busca em lote de artes faltantes no SteamGridDB** (opt-in, cancelável, rate-limited, sem sobrescrever artes existentes/travadas) + preferência de **Animação apenas no hover** para `.webm`.
- [x] Implementar nova tela **Início (`HomePage`)** com Hero 16:9 + Logo SteamGridDB, prateleiras *Continuar jogando*, *Favoritos*, *Recém-adicionados* e resumo real por plataforma/disco.
- [x] Validar com dados reais locais (Steam + Epic + GOG) e executar todos os Quality Gates.

---

## 2. Funcionalidades Implementadas e Validadas com Dados Reais (2026-11-30)

- **Validação Real Combinada da Fase 2A (Steam + Epic + GOG — somente leitura em TempDir isolado):**
  - **Steam:** `client_detected = true`, **33 jogos instalados** (runtimes/Proton filtrados), `33/33` capas e banners locais resolvidos + suporte opt-in à Steam Web API (`GetOwnedGames`) e `steam://install` / `steam://uninstall`.
  - **Epic Games Launcher:** `client_detected = true` via visão **64-bit** do registro + `Win64\EpicGamesLauncher.exe` + protocolo `com.epicgames.launcher://` (EOS isolado/ignorado; 0 `.item` instalados atualmente na máquina; parser validado com fixture anonimizada `Bloons TD 6`).
  - **GOG GALAXY:** `client_detected = true`, **183 jogos base nativos `gog_*`** importados de `galaxy-2.0.db` (zero vazamento de `xboxone_*`, `origin_*`, `uplay_*`, `steam_*`), com metadados ricos (descrição, estúdio, publicadora, gêneros, data), `GameTimes` e capas/banners/ícones `.webp` locais do `WebCache`.
  - **Deduplicação Multiplataforma Real:** `216` registros descobertos consolidados em **`214` jogos canônicos** (**2 jogos agrupados automaticamente** entre Steam e GOG, `0` conflitos falsos), **`214/214` capas locais (`100%`)**, descoberta total em **`1.345 ms`**.
- **Manual Provider (Completo):** cadastro, edição completa e exclusão segura (com confirmação explícita) de jogos DRM-free/portáteis.
- **SteamGridDB & Mídia Animada:** busca individual nos 4 slots (Grids/Heroes/Logos/Icons), formatos estáticos + animados (APNG/WebP/GIF/WebM até 25 MB), busca em lote cancelável para artes faltantes e preferência "Sempre animadas" vs "Apenas no hover".
- **Tela Início (`HomePage`):** Hero cinematográfico 16:9, prateleiras reais, distribuição por plataforma e uso real por unidade de disco (zero estatísticas inventadas).

---

## 3. Pendências / Bloqueios Conhecidos

- **Auditoria Cargo (`cargo-audit`):** ainda não instalado globalmente; opcional instalar via `cargo install cargo-audit`.
- **Sincronização online Steam Web API real:** não acionada automaticamente sem chave de API do usuário (respeitando regra de não fazer chamadas autenticadas externas sem autorização). Configurável a qualquer momento em **Configurações**.
- **Dados extras do `galaxy-2.0.db` separados para fases futuras (documentados em `INTEGRATIONS.md`):**
  - `Achievements` / `UserAchievements` / `LocalizedAchievements` (`9.660` conquistas across GOG/Xbox/Origin/Steam) → **Fase 4**.
  - `GameTimes` e `LibraryReleases` de `xboxone` (69), `origin` (41), `uplay` (39) → referência secundária para **Fases 2D / 2F / 3**.
  - `CloudSavesLocations` e `ProductPurchaseDates` → **Fase 5**.

---

## 4. Últimos Resultados de Testes (2026-11-30)

- `cargo fmt --all -- --check`: **PASSOU** (0 diffs)
- `cargo clippy --workspace --all-targets -- -D warnings`: **PASSOU** (0 warnings, 0 erros)
- `cargo test --workspace`: **PASSOU** (`25/25` testes unitários, regressão e integração aprovados)
- `cargo test -p nexus-core --test integration_phase2a -- --ignored --nocapture`: **PASSOU** (`216` descobertos → `214` canônicos, `2` agrupados multiplataforma, `214/214` capas, `1.345 ms`, Steam + Epic x64 + GOG detectados)
- `pnpm --filter @nexus/desktop typecheck`: **PASSOU** (0 erros)
- `pnpm --filter @nexus/desktop lint` (Biome): **PASSOU** (25 arquivos, 0 erros)
- `pnpm --filter @nexus/desktop test -- --run` (Vitest): **PASSOU** (`2/2` testes, incluindo virtualização de 5.000 jogos)
- `pnpm --filter @nexus/desktop build` (Vite): **PASSOU** (`dist/` gerado em `6,06 s`)

---

## 5. Próximas Tarefas (FASE 2B — Aguardando Autorização)
1. Implementar **Hydra Launcher Provider** (organização local somente leitura de `hydra.db` + `D:\Hydra`, `LocalUnmanaged`, limite ético estrito).
2. Implementar **Hytale Launcher Provider** (`%APPDATA%\Hytale\manifest.json`, `patchline.json`, indexação somente leitura de saves e 45 mods).
3. Implementar **GameWave Provider** (`preferences.json`, separação estrita catálogo 2.943 ports ≠ instalados, isolamento seguro de jogos web fora da WebView).
4. Implementar **Horizon Launcher Provider** (`%APPDATA%\horizon-launcher\instances.json`, parser defensivo ignorando `accounts.json`).
