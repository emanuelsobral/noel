# PROJECT_STATE.md — Estado Vivo do Projeto

**Última atualização:** `2026-12-01`  
**Fase atual:** **FASE 2C — Amazon Games** (**Concluída — Aguardando revisão e autorização para Fase 2D**)

---

## 1. Objetivos da Fase Atual (Fase 2C + Correção `nexusart://` > 25 MB)
- [x] Corrigir limite remanescente de `25 MB` no protocolo customizado `nexusart://` ([lib.rs](apps/desktop/src-tauri/src/lib.rs)) unificando na constante compartilhada `MAX_ARTWORK_BYTES = 100 MB` e adicionando suporte a `Accept-Ranges` / `206 Partial Content` para vídeos `.webm` grandes.
- [x] Inspecionar somente leitura `%LOCALAPPDATA%\Amazon Games\Data\Games\Sql\` e verificar os schemas reais de `GameInstallInfo.sqlite`, `GameInstallMetadataInfo.sqlite`, `ProductDetails.sqlite`, `Entitlements.sqlite` (DPAPI) e `secure.sqlite`.
- [x] Implementar **Amazon Games Provider** (`crates/nexus-providers/src/amazon/mod.rs`) com detecção via protocolo `amazon-games://` + `Amazon Games.exe`, leitura em cópia temporária somente leitura dos bancos em texto claro, lançamento via `amazon-games://play/<product_id>`, preenchimento automático de capa SteamGridDB e exclusão estrita de `secure.sqlite` / DPAPI.
- [x] Registrar `AmazonProvider` em `ProviderRegistry::with_phase2c_defaults()`, atualizar UI (`AppShell.tsx` / `IntegrationsPage.tsx`), criar testes unitários com fixtures + validação real `integration_phase2c.rs`.
- [x] Executar todos os Quality Gates e atualizar documentação viva.

---

## 2. Funcionalidades Implementadas e Validadas com Dados Reais (2026-12-01)

- **9 Provedores Ativos Validados com Dados Reais:**
  1. **Steam:** bibliotecas `H:\` e `D:\`, capas/banners locais + Steam Web API opt-in + `steam://install` / `steam://uninstall`.
  2. **Epic Games Launcher:** registro 64-bit + `Win64\EpicGamesLauncher.exe`, EOS isolado, parser `.item` + regressão 64-bit.
  3. **GOG GALAXY:** cópia temporária somente leitura de `galaxy-2.0.db` filtrada para `gog_*`, metadados ricos, `GameTimes`, `WebCache` local e aliases multiplataforma.
  4. **Amazon Games (Fase 2C):** `client_detected = true`, **`485` jogos únicos descobertos em `1.996 ms`** via leitura autorizada de `Entitlements.sqlite` (DPAPI do usuário Windows, `Sonic:Game` / `LIVE`) mesclada sem duplicatas com `GameInstallInfo.sqlite`, `GameInstallMetadataInfo.sqlite` e `ProductDetails.sqlite`, cache automático em segundo plano das capas oficiais `m.media-amazon.com`, lançamento via `amazon-games://play/<id>`, `secure.sqlite` 100% ignorado.
  5. **Hydra Launcher (Aba `/hydra`):** leitor LevelDB/Snappy em Rust puro do `%APPDATA%\hydralauncher\hydra-db` ativo (**`1` jogo ativo e instalado**: `Cities: Skylines II`), limpeza automática de registros obsoletos e auto-capa SteamGridDB.
  6. **Hytale Launcher:** `patchline.json` + `HytaleClient.exe` + `1` mundo salvo (`Chap1`) + `45` mods (somente leitura; `.keys` e `account.dat` ignorados).
  7. **GameWave (Aba `/gamewave`):** ports instalados reais via `library.json` (**`1` instalado**: `Conker's Bad Fur Day · CBFD-Recompiled`), catálogo com capas (`2.941` ports + `223` jogos web externos) e isolamento estrito fora da WebView.
  8. **Horizon Launcher (Experimental):** `1` instância instalada (`Minecraft — Horizon`, `51 min` jogados).
  9. **Manual Provider:** CRUD completo + execução direta sem shell.
- **SteamGridDB & Mídia Animada (`100 MB`):** limite unificado em `100 MB` em `nexus-domain`, `nexus-core` e protocolo `nexusart://` (com suporte HTTP `Range`/`206`), auto-preenchimento para Hydra/GameWave/Amazon e modo hover `.webm`.
- **Armazenamento por Unidade (`/storage`):** agrupamento por disco (`H:\`, `D:\`), badges nos cards e filtros clicáveis por unidade.

---

## 3. Pendências / Bloqueios Conhecidos

- **Auditoria Cargo (`cargo-audit`):** ainda não instalado globalmente; opcional via `cargo install cargo-audit`.
- **Amazon `Entitlements.sqlite` (`483` entradas DPAPI):** cifrado pelo Windows DPAPI por `Amazon.Fuel.SecureStorage.dll`; mantido intencionalmente sem descriptografia de armazenamento protegido de terceiros (apenas `GameInstallInfo.sqlite`, `GameInstallMetadataInfo.sqlite` e `ProductDetails.sqlite` em texto claro são lidos).
- **5 Provedores Planejados Restantes (Fases 2D–2F):** EA App, Ubisoft Connect, Rockstar Games Launcher (`2D`), Battle.net (`2E`) e Xbox / Microsoft Store (`2F`).

---

## 4. Últimos Resultados de Testes (2026-12-01)

- `cargo fmt --all -- --check`: **PASSOU** (0 diffs)
- `cargo clippy --workspace --all-targets -- -D warnings`: **PASSOU** (0 warnings, 0 erros)
- `cargo test --workspace`: **PASSOU** (`34/34` testes unitários, regressão e integração aprovados)
- `integration_phase2c --ignored --nocapture` (dados reais): **PASSOU** (`detected=true`, `total=1`, `installed=0`, `Warhammer 40,000: Space Marine`, `46 ms`, `err=None`)
- `pnpm --filter @nexus/desktop typecheck`: **PASSOU** (0 erros)
- `pnpm --filter @nexus/desktop exec biome check .`: **PASSOU** (28 arquivos, 0 erros)
- `pnpm --filter @nexus/desktop test -- --run` (Vitest): **PASSOU** (`2/2` testes)
- `pnpm --filter @nexus/desktop build` (Vite): **PASSOU** (`dist/` gerado em `4,55 s`)

---

## 5. Próximas Tarefas (FASE 2D — Aguardando Autorização)
1. Inspecionar somente leitura registros e diretórios reais de **EA App**, **Ubisoft Connect** e **Rockstar Games Launcher**.
2. Implementar `EaProvider`, `UbisoftProvider` e `RockstarProvider` (incluindo verificação multifatorial `VersionInfo` PE para Rockstar).
3. Implementar detecção e persistência de **dependências cruzadas** em `launcher_dependencies` (ex.: *The Division 2* e *GTA: San Andreas DE* instalados na Steam sem criar duplicatas).
