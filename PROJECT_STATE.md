# PROJECT_STATE.md — Estado Vivo do Projeto

**Última atualização:** `2026-12-01`  
**Fase atual:** **FASE 4 — Conquistas Universais, Monitor Passivo de Sessões e Estatísticas ECharts (CONCLUÍDA!)** (**Aguardando revisão e autorização para Fase 5**)

---

## 1. Objetivos da Fase Atual (Fase 4 — Concluída)
- [x] Criar migration `0004_phase4_achievements_and_sessions.sql` (`achievements` + `play_sessions` + índices) e modelos de domínio (`crates/nexus-domain/src/stats.rs`: `AchievementSource`, `GameAchievementSummary`, `AchievementsOverview`, `PlaySessionView`, `ActiveSessionEvent`, `GamerStatisticsOverview`).
- [x] Implementar **Central Universal de Conquistas** (`crates/nexus-core/src/achievements.rs` + `AchievementsPage.tsx` + `GameAchievementsCard.tsx` em `GameDetailPage.tsx`):
  - Leitor offline em cópia temporária somente leitura de `%PROGRAMDATA%\GOG.com\Galaxy\storage\galaxy-2.0.db` (`Achievements`, `UserAchievements`, `LocalizedAchievements` via `gameReleaseKey` across GOG/Xbox/EA/Steam/Ubisoft — **8.579 conquistas reais** importadas em **141 jogos**, **179 desbloqueadas**, **35 raras <= 10%**).
  - Sincronização oficial via **Steam Web API** (`ISteamUserStats/GetPlayerAchievements/v1`, `GetSchemaForGame/v2`, `GetGlobalAchievementPercentagesForApp/v2`) utilizando a chave no Windows Credential Manager.
  - Diferenciação explícita de origem (`OfficialSteam`, `OfficialGalaxyCache`, `ThirdPartyHydra`) e regra estrita de honestidade (**nunca atribui `0%`** quando conquistas são desconhecidas/indisponíveis — `completion_percent: None`).
- [x] Implementar **Monitor Passivo de Sessões em Rust** (`crates/nexus-core/src/sessions.rs`):
  - 100% passivo via `sysinfo` (`#![forbid(unsafe_code)]`, zero injeção de DLL, zero hooks, zero leitura de memória, zero alteração de prioridade — 100% anticheat-safe).
  - Correlação por `monitor_process_name` e diretório normalizado mais específico, filtrando bootstrappers/launchers (`steam.exe`, `EADesktop.exe`, `UbisoftConnect.exe`, `Battle.net.exe`, `GalaxyClient.exe`, `EpicGamesLauncher.exe`, etc.), proteção contra reuso de PID (`start_time`), proteção contra saltos de relógio / suspensão do Windows (`compute_safe_tick_delta`), checkpoints periódicos a cada 60s no SQLite, recuperação automática de sessões órfãs após crash (`Recovered`) e indicador ao vivo **"Jogando: <Jogo>"** na barra superior via evento `nexus://session-updated`.
- [x] Implementar **Reconciliação Honesta de Tempo Jogado** em `recalculate_game_playtime_tx` (`effective = max(official_total + post_snapshot_nexus_sessions, total_nexus_sessions)` — **zero dupla contagem**).
- [x] Implementar **Estatísticas Visuais e Perfil Gamer (`/statistics`)** com **Apache ECharts (`echarts`)**: KPI cards, gráfico horizontal **Top 10 jogos mais jogados**, donut **Jogos por plataforma**, barras **Distribuição do Backlog**, banner de sessão ativa e **Histórico de sessões recentes**.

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
9. **Xbox / Microsoft Store (Fase 2F):** `client_detected = true` (`v2701.1001.24.0`, `325 ms`), **`15` jogos adquiridos** (`1` instalado: `Minecraft Launcher` em `C:\XboxGames\Minecraft Launcher` com `WinrtAumid` `Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft` + `14` adquiridos via `AsyncCache.db` com `StoreId` e capas oficiais `store-images.s-microsoft.com`) rigorosamente separados de **`61` jogos do Histórico Game Pass** (`former_subscription`, exibidos apenas no filtro **"Histórico Game Pass"**), zero alterações em `WindowsApps`.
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
- `cargo test --workspace --exclude nexus-desktop`: **PASSOU** (`65/65` testes unitários, regressão e integração aprovados — incluindo regra de honestidade de conquistas, parser sintético `galaxy-2.0.db`, correlação de processos e guarda contra suspensão do Session Monitor, recuperação de sessões órfãs e reconciliação de horas sem dupla contagem)
- `integration_phase4 --ignored --nocapture` (dados reais): **PASSOU** (`1.371` jogos descobertos; **`8.579` conquistas reais** importadas em **`141` jogos** com **`179` desbloqueadas** e **`35` raras <= 10%**; estatísticas reais com `1.225` jogos ativos, `41` instalados, `45` jogados, `168,9h` totais conciliadas em `12` plataformas)
- `pnpm --filter @nexus/desktop typecheck`: **PASSOU** (0 erros)
- `pnpm --filter @nexus/desktop exec biome check .`: **PASSOU** (`32` arquivos, 0 erros, 0 warnings)
- `pnpm --filter @nexus/desktop test -- --run` (Vitest): **PASSOU** (`2/2` testes)
- `pnpm --filter @nexus/desktop build` (Vite + Apache ECharts): **PASSOU** (`dist/` gerado em `15,27 s`)

---

## 5. Próximas Tarefas (FASE 5 — Organização Avançada · Aguardando Autorização)
1. Coleções manuais e automáticas (regras dinâmicas por plataforma, status, gênero, horas, instalação) + Tags personalizadas.
2. Sorteador determinístico ("O que jogar agora?") com filtros e semente reproduzível.
3. Wishlist local, gestão de DLCs, Metadata Engine unificado e Export/Backup JSON/SQLite completo.
