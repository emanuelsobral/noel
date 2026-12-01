# CONTINUAR_AMANHA.md — Guia Rápido de Retomada (NEXUS Gaming Hub)

**Data do checkpoint:** `2026-12-01`  
**Branch:** `main` (working tree limpo)  
**Último commit:** `8fbc455` (`feat(horizon): display read-only Minecraft worlds, mods, resource packs, shaders, and disk size`)

---

## 1. Onde Paramos Hoje

Concluímos e validamos com dados reais **todas as Fases 0, 1, 2A, 2B e 2C**, além de melhorias importantes de biblioteca completa e detalhes locais:

| Commit | Entrega |
|---|---|
| `f40f4c2` | **Fase 2B:** Hydra (`/hydra`), Hytale, GameWave (`/gamewave`), Horizon + `write_lock` WAL no SQLite |
| `79b3929` / `8d55ac7` | Limite unificado de artes em **`100 MB`** (`nexus-domain`, `nexus-core`) + capas no catálogo GameWave |
| `5610e3e` | **Hydra 4.2 LevelDB** em Rust puro (`%APPDATA%\hydralauncher\hydra-db`, `1` jogo ativo: *Cities: Skylines II*) + limpeza automática de obsoletos |
| `a37532a` | **GameWave `library.json`** (`1` port instalado: *Conker's Bad Fur Day · CBFD-Recompiled*) + auto-capa SteamGridDB |
| `458ff9e` | **Fase 2C (Amazon Games)** + protocolo `nexusart://` com limite `100 MB` e HTTP `Range` / `206 Partial Content` (corrige `.webm` > 25 MB) |
| `0ddb2ec` | **Amazon Biblioteca Completa:** leitura autorizada de `Entitlements.sqlite` via DPAPI (**`485` jogos únicos** em `1,99 s`) + cache automático de capas oficiais `m.media-amazon.com` (`secure.sqlite` 100% ignorado) |
| `2bb0142` | **Epic Biblioteca Offline (`catcache.bin`):** **`507` jogos base** sem login extra + cache automático de capas/banners oficiais `cdn1.epicgames.com` |
| `609a7af` | **Hytale Detalhes:** card somente leitura com mundos salvos (`Chap1`), `45` mods filtráveis, tamanho real no disco `C:` e auto-arte |
| `8fbc455` | **Horizon Detalhes:** card somente leitura com mundos salvos (`Save The`), mods (`OptiFine`), `20` resource packs filtráveis, `3` shaders e tamanho real no disco `C:` |

### Estado Atual dos 9 Provedores Ativos
1. **Steam** — instalado + bibliotecas `H:\` e `D:\` + Steam Web API opt-in + `steam://install` / `uninstall`
2. **Epic Games** — `507` jogos da biblioteca local (`catcache.bin` + `.item`) + capas/banners oficiais + `com.epicgames.launcher://`
3. **GOG GALAXY** — `galaxy-2.0.db` somente leitura + `WebCache` + aliases multiplataforma
4. **Amazon Games** — `485` jogos (`Entitlements.sqlite` + `GameInstallInfo` + `ProductDetails`) + capas oficiais + `amazon-games://play/<id>`
5. **Hydra Launcher** (`/hydra`) — LevelDB Hydra 4.x (`1` instalado)
6. **Hytale Launcher** — instalado + mundos salvos (`Chap1`) + `45` mods + tamanho real no `C:`
7. **GameWave** (`/gamewave`) — `library.json` (`1` port instalado) + catálogo com capas + jogos web no navegador padrão
8. **Horizon Launcher** — instalado + mundos (`Save The`), mods, `20` resource packs, `3` shaders + tamanho real no `C:`
9. **Manual Provider** — CRUD completo + execução direta validada

---

## 2. Primeira Coisa ao Abrir o App Amanhã

Antes de começar a nova fase, vale testar rapidamente no app o que acabamos de commitar hoje no final:

```powershell
.\scripts\dev.ps1
```

1. Clique em **Atualizar** (topo da barra) para popular os novos metadados no SQLite.
2. Abra os detalhes de **Hytale** → confirmar card de **Mundos salvos (`Chap1`)**, **45 mods** e **Tamanho em disco**.
3. Abra os detalhes de **Minecraft (Horizon)** → confirmar card de **Mundos salvos (`Save The`)**, **Mods (`OptiFine`)**, **20 Resource Packs**, **3 Shaders** e **Tamanho em disco**.
4. Conferir **Início → Jogos por plataforma** (agora com **Epic Games** e **Amazon Games** povoados) e capas carregando em segundo plano.

*(Opcional / melhoria rápida se notar algo na hora: melhorar a busca automática do SteamGridDB para remover sufixos como `(Horizon)` ou `· CBFD-Recompiled` do título quando a busca exata não retornar resultado.)*

---

## 3. Próxima Fase Planejada — FASE 2D (Ecossistemas de Distribuidoras)

**Escopo oficial (`ROADMAP.md`):**
1. **Inspeção somente leitura** dos registros e diretórios reais locais de:
   - **EA App** (`EA Desktop`)
   - **Ubisoft Connect** (`Ubisoft Game Launcher`)
   - **Rockstar Games Launcher**
2. **Implementar os 3 novos provedores** em `crates/nexus-providers`:
   - `EaProvider` (`ea`)
   - `UbisoftProvider` (`ubisoft`)
   - `RockstarProvider` (`rockstar`) — com detecção multifatorial via `VersionInfo` PE / registro (evitando falsos positivos)
3. **Dependências cruzadas (`launcher_dependencies`):**
   - Detectar e persistir dependências de launcher secundário em jogos Steam/Epic sem criar duplicatas na biblioteca (ex.: *The Division 2* → `ubisoft`, *GTA: San Andreas DE* → `rockstar`).
   - Exibir o aviso/badge de dependência na página de detalhes do jogo (`GameDetailPage.tsx`).
4. **Quality Gates + validação real + docs vivos** (`PROJECT_STATE.md`, `ROADMAP.md`, `CAPABILITIES.md`, `INTEGRATIONS.md`, `CHANGELOG.md`).

### Próximas Fases Depois da 2D
- **Fase 2E:** Battle.net (`product.db`, `Battle.net.config`, `.build.info`/`.flavor.info`, WoW `wowf`, `battlenet://`)
- **Fase 2F:** Xbox / Microsoft Store (WinRT `PackageManager` + `GamingServices` + `XboxGames`, sem alterar ACLs de `WindowsApps`, lançamento AUMID)
- **Fase 3:** Contas & Bibliotecas Completas (OAuth2 + PKCE no navegador padrão + Credential Manager, Sync Manager)
- **Fase 4:** Conquistas Universais + Monitor de Sessões Rust + Estatísticas ECharts

---

## 4. Regras e Lembretes Técnicos Importantes para a Próxima Sessão

- **Protocolo de início (`AGENTS.md`):** ler `PROJECT_STATE.md`, `ROADMAP.md`, `ARCHITECTURE.md`, `CAPABILITIES.md`, `INTEGRATIONS.md`, `DATA_MODEL.md`, `SECURITY.md`, `DESIGN_SYSTEM.md`.
- **Espaço no disco `C:` durante testes Cargo:** para testes/clippy de crates (`nexus-domain`, `nexus-database`, `nexus-providers`, `nexus-core`), usar `CARGO_TARGET_DIR = .\target-check` no drive **`H:`** (com `CARGO_INCREMENTAL=0`, `CARGO_PROFILE_TEST_DEBUG=0`, `CARGO_PROFILE_DEV_DEBUG=0`) e **sempre apagar `.\target-check` ao terminar**. Para o app desktop (`nexus-desktop`), `scripts/dev.ps1` usa `$env:TEMP\nexus-gaming-hub-target` (sem espaços no caminho, exigido pelo `windres` GNU).
- **Não rodar `vitest` em paralelo com `cargo`:** rodar frontend e backend em sequência evita timeout dos workers do Vitest.
- **Lints obrigatórios Rust:** `#![forbid(unsafe_code)]`, zero `.unwrap()` / `.expect()` / `panic!` em produção, `cargo clippy --workspace --all-targets -- -D warnings`.
- **Privacidade/Segurança:** nunca ler `secure.sqlite` (Amazon), `.keys` / `account.dat` (Hytale), `accounts.json` / `account-session.lock` / `launcher_msa_credentials*` (Horizon/Minecraft) ou credenciais/cookies de EA/Ubisoft/Rockstar.

---

## 5. Comando de Abertura para Amanhã

Quando quiser retomar amanhã, basta abrir o chat e mandar:

> `Leia CONTINUAR_AMANHA.md e PROJECT_STATE.md. Vamos iniciar a Fase 2D (EA App, Ubisoft Connect e Rockstar Games Launcher).`
