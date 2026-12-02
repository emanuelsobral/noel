# CONTINUAR_AMANHA.md — Checkpoint Completo & Palácio de Memória (NEXUS Gaming Hub)

**Data do checkpoint:** `2026-12-02`  
**Branch:** `main` (working tree limpo)  
**Último commit de código:** `2e36513` (`fix(statistics): preserve original aspect ratio for vertical and horizontal covers in Hall of Fame gallery`)

---

## 1. Onde Paramos (Fases 0 a 5 Concluídas!)

Todas as **Fases 0, 1, 2A–2F, 3, 4 e 5 (Steam Experience)** foram implementadas, validadas nos Quality Gates (Rust + Frontend) e testadas com dados reais.

### Entregas Recentes Mais Importantes
| Commit | Entrega |
|---|---|
| `6732a94` | **Recomps:** suporte seguro a `.py`/`.pyw`/`.bat`/`.cmd` + opções de console PS4/PS5/PS3/Switch/Xbox |
| `9c1d930` | **Classics:** correção de overflow, caixa de pastas colapsável e filtros por Sistema/Emulador/Status |
| `e40299c` | **Overhaul UX 6 etapas:** ROMs Multi-Disco (`multidisc.rs` + `.m3u`), Galeria de Conquistas 4 níveis (`100%`, `75–99%`, `<75%`, Recentes), correção global de rolagem (mantendo `StatisticsPage` unificada), Recomps FS verify/relocate/soft-remove + `reimport_exclusions`, e Home estilo Netflix (`Continuar`, `Recém-adicionados`, `Porque você jogou muito...` 4h, gêneros dinâmicos) |
| `3a1a7fc` | **Home:** selo da unidade instalada (`Disco H:`, `D:`, `C:`) no Hero e em todos os carrosséis |
| `022311c` | **Fase 5 + Steam Experience:** Migration `0007` (`collections`, `collection_games`, `tags`, `game_tags`, `wishlist_items`), Biblioteca Split-View estilo Steam (`SteamSplitView.tsx`), capas `P/M/G`, toggle "Pronto para jogar", `GameDetailContent.tsx` estilo Steam (Hero + Ambient Glow, Action Bar, Vitrine de Conquistas, Tags/Coleções, Diário de Sessões), Coleções Manuais/Dinâmicas (`CollectionModal.tsx`), Sorteador `SplitMix64` (`RandomizerModal.tsx`), Wishlist Local (`/wishlist`), Barra Segmentada de Armazenamento estilo Steam (`StoragePage.tsx`) e Export JSON / Backup SQLite `VACUUM INTO` (`SettingsPage.tsx`) |
| `ff7d4e1` | **Fix Domain Serde:** `BacklogStatus::Completed100` → `"completed_100"` (alias `"completed100"`) e `AuthMethod::OpenId` → `"openid"` (corrige filtro "Completado 100%") |
| `e9b78e8` | **Redesign Estatísticas e Perfil Gamer (`StatisticsPage.tsx`):** Hero com ambient glow do #1, 4 KPIs com barras de progresso, Hall da Fama com capas reais, Plataformas interativas (`Horas`/`Jogos`/`Instalados`), DNA Gamer por gêneros, Status da Coleção clicável sem distorção de escala e timeline de sessões (bundle JS reduzido em ~60%) |
| `2e36513` | **Hall da Fama sem cortes:** `GameArtwork.tsx` com `fit="contain"` + ambient blur em containers `aspect-[2/3]`, tratando capas verticais e horizontais sem cortar títulos nem bordas |

---

## 2. Estado Atual da Curadoria da Biblioteca Real (`1.878` jogos ativos)

A biblioteca real em `%LOCALAPPDATA%\NEXUS\data\nexus.db` foi auditada com backup completo prévio e sincronização total de conquistas (`32.758` Steam + `8.623` GOG Galaxy + `5.505` GOG OAuth + `579` Xbox).

### Distribuição Atual dos Status no Banco
| Status | Quantidade |
|---|---:|
| **Completado 100% (`completed_100`)** | **`23`** *(todos os jogos com 100% de troféus/conquistas atualizados!)* |
| **Jogando (`playing`)** | **`12`** *(11 alta confiança instalados/recentes + `Wallpaper Engine` preservado)* |
| **Pausado (`paused`)** | **`147`** *(alta confiança: `2h–15h`, desinstalados há > 60d, sem 100%)* |
| **Nunca jogado (`never_played`)** | **`1.696`** |

### Lotes Pendentes de Aprovação (se quiser continuar a curadoria)
- **Lote 2 (`15` jogos):** Instalados no PC com `≥ 2h`, parados há `> 45d` (`Terraria`, `Path of Exile 2`, `The Division 2`, `Stardew Valley`, `Palworld`, `Hollow Knight: Silksong`, `No Man's Sky`, `DAVE THE DIVER`, etc.) → sugerido `Pausado` ou `Jogando`.
- **Lote 3 (`44` jogos):** Campanhas longas `≥ 15h`, desinstaladas há `> 60d` (`Cyberpunk 2077`, `RDR2`, `Fallout 4`, `MGSV`, `Persona 5 Royal`, `Arkham Knight`, `Hogwarts Legacy`, etc.) → sugerido `Pausado` ou separar os `Zerados`.
- **Lote 4 (`12` jogos):** Multiplayer/Sandbox `≥ 25h`, desinstalados há `> 90d` (`GTA V`, `Fallout 76`, `Garry's Mod`, `Valheim`, `Marvel Rivals`, `New World`, `Forza Horizon 4`, etc.) → sugerido `Pausado`.
- **Lote 5 (`3` jogos):** Jogados `< 60d` mas já desinstalados (`The Witcher 3`, `Deadlock`, `Escape the Backrooms`) → confirmar `Zerado` vs `Pausado`.
- **Lote 6 (`207` jogos):** Pouco explorados (`> 0h e < 2h`) — `6` instalados, `7` recentes desinstalados, `194` antigos desinstalados → sugerido `Na fila` ou `Pausado`.
- **Lote 7 (`11` jogos):** Atividade detectada sem horas oficiais (`World of Warcraft` instalado há 22d, `Conker's Bad Fur Day` hoje, `Jackie Chan Stuntmaster` hoje, etc.).
- **Utilitários Steam detectados:** `Wallpaper Engine`, `Soundpad`, `Lossless Scaling`, `Action!`.

*(Backups e scripts de reversão salvos em `C:\Users\gamer\.gemini\antigravity\brain\d3005548-9611-4cc8-8e94-8a5264d220cd\scratch\`.)*

---

## 3. Próxima Fase Planejada — FASE 6 (Experiência Premium)

1. **Console Mode (Big Picture / XInput):** navegação em tela cheia por controle Xbox/DualSense com foco direcional.
2. **NEXUS Replay / Wrapped:** retrospectiva visual interativa de horas, jogos, gêneros e troféus.
3. **Personalização Visual (Temas & Paletas):** troca de paleta de destaque (*NEXUS Blue*, *Emerald*, *Steam Slate*, *OLED Pure Black*, etc.) persistida no SQLite.
4. **Bandeja do Windows (System Tray) & Sleep Mode:** minimizar para bandeja e reduzir uso de recursos enquanto um jogo está aberto.
5. **Gamificação Opcional (desativável):** nível de perfil e metas locais.

*(Depois: **Fase 7** — Build de produção / instalador Windows NSIS + benchmarks `PERFORMANCE.md`.)*

---

## 4. Lembretes Técnicos Importantes

- **Protocolo de início (`AGENTS.md`):** ler `PROJECT_STATE.md`, `ROADMAP.md`, `ARCHITECTURE.md`, `CAPABILITIES.md`, `INTEGRATIONS.md`, `DATA_MODEL.md`, `SECURITY.md`, `DESIGN_SYSTEM.md`.
- **Espaço no disco `C:`:** para `cargo clippy` / `cargo test`, usar `$env:CARGO_TARGET_DIR = Join-Path (Get-Location).Path "target-check"` no drive **`H:`** com MinGW no `PATH` e remover `target-check` no bloco `finally`. Excluir `nexus-desktop` nos checks de workspace (`--workspace --exclude nexus-desktop`).
- **Não rodar `vitest` em paralelo com `cargo`.**
- **Regra fixa de navegação:** **Estatísticas e Perfil Gamer** deve permanecer sempre como **uma única página integrada** (`/statistics`).
- **Quality Gates atuais:** `cargo fmt --check`, `cargo clippy -- -D warnings`, **`87/87`** testes Rust (`10` domain + `12` database + `29` providers + `35` core + `1` integration), `biome check` (`40` arquivos), `tsc --noEmit`, `2/2` Vitest e `vite build` — todos **PASSANDO**.

---

## 5. Comando de Abertura para Próxima Sessão

> `Leia CONTINUAR_AMANHA.md e PROJECT_STATE.md. Vamos continuar de onde paramos (Fase 6 ou lotes restantes da biblioteca).`
