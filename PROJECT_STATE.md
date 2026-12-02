# PROJECT_STATE.md — Estado Vivo do Projeto

**Última atualização:** `2026-12-02`  
**Fase atual:** **FASE 5 — Organização Avançada & Experiência Steam (CONCLUÍDA!)** + **Redesign Estatísticas/Hall da Fama & Curadoria Real** (**Pronto para Fase 6**)

---

## 1. Objetivos da Fase Atual (Fase 5 — Concluída)
- [x] Criar migration `0007_phase5_collections_tags_wishlist.sql` (`collections`, `collection_games`, `tags`, `game_tags`, `wishlist_items` + índices) e modelos de domínio em `crates/nexus-domain/src/organization.rs` (`DynamicCollectionRules`, `CollectionView`, `TagView`, `WishlistItemView`, `RandomizerInput`/`Result`, `ExportBackupResult`).
- [x] Implementar **Coleções Manuais e Coleções Dinâmicas** (regras auto-atualizáveis estilo Steam por plataforma, instalado, favoritos, backlog, unidade/disco, gênero, tag, horas jogadas e % conquistas) + **Tags Personalizadas** com cores em `OrganizationService` (`crates/nexus-core/src/organization.rs`) + 17 comandos IPC tipados em Tauri.
- [x] Implementar **Biblioteca em Modo Split-View (Painel Steam)** (`SteamSplitView.tsx` + `LibraryPage.tsx`): coluna lateral virtualizada com acordeão de coleções e lista compacta navegável por teclado (`↑`/`↓`) + painel direito ao vivo, **Tamanho de capas P/M/G**, toggle rápido **"Pronto para jogar"** e ordenações por **% de Conquistas** e **Recém-adicionados**.
- [x] Implementar **Redesign estilo Steam da Página de Detalhes** (`GameDetailContent.tsx` reutilizável em `/game/:gameId` e no Split-View): Hero Banner full-bleed com ambient glow, **Action Bar** fixa (`▶ JOGAR`, `TEMPO DE JOGO`, `ÚLTIMA SESSÃO`, `ARMAZENAMENTO`, `CONQUISTAS`, popover `Coleções` e menu `⚙ Gerenciar`), **Vitrine de Conquistas** (últimas desbloqueadas + próxima conquista recomendada), **Tags & Coleções** editáveis no local e **Diário de Sessões do Jogo** (`list_game_play_sessions`).
- [x] Implementar **Sorteador Determinístico ("O que jogar agora?" / Play Next)** (`RandomizerModal.tsx` + `SplitMix64`): filtros combináveis (instalados, nunca jogados, limite de tempo, coleção, tag, disco), semente reproduzível e 3 sugestões alternativas.
- [x] Implementar **Wishlist Local (`/wishlist`)** (`WishlistPage.tsx`), **Barra Segmentada de Armazenamento estilo Steam** em `StoragePage.tsx` (barra proporcional colorida por plataforma por disco) e **Exportação & Backup Seguro** em `SettingsPage.tsx` (JSON legível sem credenciais/tokens + backup online SQLite via `VACUUM INTO`).
- [x] Melhorias pós-Fase 5 concluídas: correção de serialização `BacklogStatus::Completed100` (`completed_100` + alias `completed100`) e `AuthMethod::OpenId` (`openid`), **redesign completo de Estatísticas e Perfil Gamer (`StatisticsPage.tsx`)** com Hall da Fama em proporção `2:3` sem cortes (`GameArtwork fit="contain"` + ambient blur), plataformas interativas, DNA Gamer e curadoria real inicial da biblioteca (`23` em `completed_100`, `12` em `playing`, `147` em `paused`, com backups e logs de reversão).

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
- `cargo test --workspace --exclude nexus-desktop`: **PASSOU** (`86/86` testes unitários, regressão e integração aprovados — incluindo coleções manuais e dinâmicas, tags, sorteador determinístico `SplitMix64`, wishlist local, exportação JSON sem credenciais, backup SQLite `VACUUM INTO`, ROMs multi-disco + M3U, Recomps `.py`/`.bat`/realocação/remoção segura e recomendações Home 4h)
- `pnpm --filter @nexus/desktop exec tsc --noEmit`: **PASSOU** (0 erros)
- `pnpm --filter @nexus/desktop exec biome check .`: **PASSOU** (`40` arquivos, 0 erros, 0 warnings)
- `pnpm --filter @nexus/desktop test -- --run` (Vitest): **PASSOU** (`2/2` testes)
- `pnpm --filter @nexus/desktop build` (Vite + Apache ECharts): **PASSOU** (`dist/` gerado em `12,49 s`)

---

## 5. Próximas Tarefas (FASE 6 — Experiência Premium · Aguardando Autorização)
1. **Console Mode (Big Picture / XInput):** navegação completa por controle Xbox/DualSense com foco direcional.
2. **NEXUS Replay / Wrapped:** retrospectiva anual visual de jogos mais jogados, horas, gêneros e troféus.
3. **Temas / Paletas de Cor + Game Mode / Bandeja do Windows** (minimização opcional para systray com recursos leves).
