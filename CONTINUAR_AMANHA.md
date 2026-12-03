# CONTINUAR_AMANHA.md — Checkpoint Completo & Palácio de Memória (NEXUS Gaming Hub)

**Data do checkpoint:** `2026-12-02`  
**Branch:** `main`  
**Último commit de código:** `4513193` (`feat(console): add vertical indicators/animations, LT/RT sub-tab triggers, PC-grade poster grids, rich Stats/Storage, and SteamOS Settings`)

---

## 1. Onde Paramos (Fases 0 a 6 Concluídas!)

Todas as **Fases 0, 1, 2A–2F, 3, 4, 5 (Steam Experience) e 6 (Experiência Premium)** foram implementadas, validadas nos Quality Gates (Rust + Frontend) e testadas com dados reais.

### Entregas Recentes Mais Importantes (Sessão 2026-12-02)
| Commit | Entrega |
|---|---|
| `a038bc6` | **Estatísticas:** seção **"Mais jogados da semana (Últimos 7 dias)"** (`weekly_total_seconds`, `weekly_sessions_count`, `weekly_top_games`) em `StatisticsPage.tsx` |
| `4d6d899` / `41d9ea2` / `de9ad39` | **Home — Suas Franquias e Sagas:** fileira no topo da Home (acima de *Continuar jogando*) com mosaico de 3 capas, sub-séries aninhadas, gaveta cronológica, ordenação total-order segura (`sort_by_cached_key`) e estado de erro explícito |
| `d501254` | **Filtro de Mac (Steam) + GTA limpo + Hover:** preferência `hide_mac_only_steam_apps` ativada por padrão + switch em Configurações; GTA V (Epic) mesclado com GTA V Legacy (Steam) com backup; correção do corte superior no hover dos cards |
| `c8d9c87` / `62b1dfe` | **Franquias Universais + Catálogo de Anos:** divisão automática em **`Remakes / Remasters`**, **`Clássicos`**, **`Emuladores`** e **`Recomps`** para **todas** as franquias; catálogo local de anos (`known_release_year`) + edição manual de ano de lançamento em qualquer jogo/ROM/Recomp (`locked_fields_json`); badges de ano na linha do tempo |
| `a1e19a5` | **Prioridade Steam em Jogos Agrupados:** regra permanente no backend (`merge_games`, agrupamento automático, `map_card_row`, `get_game_detail`) + atualização dos **141 jogos agrupados** já existentes no banco local para priorizar a versão Steam (com backup) |
| `b12ff8d` | **Fase 6 — Experiência Premium:** **5 Temas/Paletas ao vivo** (`Obsidian Blue`, `Steam Slate`, `Midnight Emerald`, `Crimson Forge`, `OLED Pure Black`), **Bandeja do Windows (`tray-icon`)** com menu + minimizar ao fechar/jogar, **NEXUS Replay (`/replay`)** em 5 slides + modo pôster, e **Console Mode (`/console`)** |
| `a2dd823` / `306ce2b` / `4513193` | **Console Mode Completo (PS5 / SteamOS):** novo hook `useConsoleGamepad.ts` (loop `rAF` único via ref com delay `340 ms` / repetição `135 ms`, trava de eixo dominante e gatilhos **`LT`/`RT`**), todas as **8 abas** do PC adaptadas para controle (**Início** com indicadores verticais `▲ Acima`/`▼ Abaixo` + animação vertical + Franquias em mosaico, **Biblioteca** em capas `2:3` full-bleed, **Conquistas** filtráveis por `LT`/`RT`, **Estatísticas** completas em 4 sub-abas incluindo Semana/Backlog/Hall da Fama/Sessões/Replay, **Armazenamento** com barra segmentada colorida por disco, **Wishlist**, **Emuladores & Recomps** em pôsteres TV e **Configurações** em 2 colunas com preview ao vivo), além de `ConsoleGameDetailOverlay` (`Y`) e Sorteador (`Start`) |

---

## 2. Estado Atual do Banco Real (`%LOCALAPPDATA%\NEXUS\data\nexus.db`)

- **Total ativo:** `1.877` jogos (`GTA V Epic` mesclado com `GTA V Legacy Steam`, 3 AppIDs legados de Mac da Steam ocultos por padrão pelo filtro configurável).
- **Jogos agrupados multiplataforma:** todos os `141` jogos com versão Steam priorizando **Steam** como padrão.
- **Distribuição dos Status de Backlog:**
  - **Completado 100% (`completed_100`):** **`23`**
  - **Jogando (`playing`):** **`12`**
  - **Pausado (`paused`):** **`147`**
  - **Nunca jogado (`never_played`):** **`1.695`**
- **Backups salvos** em `C:\Users\gamer\.gemini\antigravity\brain\d3005548-9611-4cc8-8e94-8a5264d220cd\scratch\` (antes da curadoria, antes do merge de GTA V e antes da preferência Steam nos 141 jogos agrupados).

---

## 3. Próximos Passos Possíveis (Pós-Fase 6)

1. **Build Release & Instalador Windows (Fase 7):** gerar executável release otimizado (`pnpm tauri build`) + instalador NSIS/MSI e medir métricas em `PERFORMANCE.md`.
2. **Curadoria da Biblioteca Real (Lotes 2 a 7 — opcional):** revisar lotes pendentes de jogos pausados/zerados com conquistas altas ou muitas horas.
3. **Polimento / Performance Frontend:** code-splitting por rota (lazy-loading de `ConsoleModePage`, `ReplayPage`, `StatisticsPage`) para reduzir o bundle inicial e `cargo-audit` nas dependências Rust.

---

## 4. Lembretes Técnicos Importantes

- **Protocolo de início (`AGENTS.md`):** ler `PROJECT_STATE.md`, `ROADMAP.md`, `ARCHITECTURE.md`, `CAPABILITIES.md`, `INTEGRATIONS.md`, `DATA_MODEL.md`, `SECURITY.md`, `DESIGN_SYSTEM.md`.
- **Toolchain Rust no Windows:** MinGW no `PATH`; usar `$env:CARGO_TARGET_DIR = Join-Path (Get-Location).Path "target-check"` no drive **`H:`** para `nexus-domain`/`nexus-database`/`nexus-providers`/`nexus-core`, ou `$env:TEMP\nexus-check` (sem espaços no caminho, exigido pelo `windres`) para `cargo check -p nexus-desktop` — sempre limpar o diretório temporário no `finally`.
- **Não rodar `vitest` em paralelo com `cargo`.**
- **Regra fixa de navegação:** **Estatísticas e Perfil Gamer** (`/statistics`) permanece sempre como **uma única página unificada**.
- **Últimos Quality Gates (2026-12-02):**
  - `cargo fmt --all -- --check`: **PASSOU**
  - `cargo clippy -p nexus-domain -p nexus-database --all-targets -- -D warnings`: **PASSOU**
  - `cargo test -p nexus-database`: **18/18 PASSOU** (incluindo Franquias/Sub-séries universais, Catálogo de anos e Toggle Mac Steam AppIDs)
  - `cargo check -p nexus-desktop` (incluindo `tauri/tray-icon`): **PASSOU** (0 warnings, 0 erros)
  - `biome check .`: **47/47 arquivos**, 0 erros, 0 warnings
  - `tsc --noEmit`: **PASSOU** (0 erros)
  - `vitest --run`: **2/2 PASSOU**
  - `vite build`: **PASSOU** (`dist/` gerado em `5,24 s`)

---

## 5. Comando de Abertura para Próxima Sessão

> `Leia CONTINUAR_AMANHA.md e PROJECT_STATE.md. Vamos continuar de onde paramos (Build Release / Instalador Windows, curadoria dos lotes 2–7 ou novos ajustes).`
