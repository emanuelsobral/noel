# PROJECT_STATE.md — Estado Vivo do Projeto

**Última atualização:** `2026-11-30`  
**Fase atual:** **FASE 1 — Fundação Funcional (MVP)** (**Concluída — Aguardando revisão e autorização para Fase 2A**)

---

## 1. Objetivos da Fase Atual (Fase 1)
- [x] Configurar Cargo Workspace enxuto (`nexus-domain`, `nexus-database`, `nexus-providers`, `nexus-core`, `apps/desktop/src-tauri`) + frontend React/TypeScript/Vite/Tailwind v4 com `pnpm` e Biome.
- [x] Implementar banco SQLite/SQLx (WAL, `foreign_keys = ON`, migration `0001_initial_schema.sql`, índice FTS5 `games_fts`).
- [x] Implementar `ProviderRegistry`, `GameProvider` trait, `DiscoveryEngine` assíncrono/cancelável, `SteamProvider` real offline e `ManualProvider`.
- [x] Implementar `LaunchEngine` v1 com máquina de estados observáveis, validação por UUID e zero `cmd.exe /C`.
- [x] Implementar shell Tauri 2 com capabilities mínimas, CSP estrita e protocolo de capas `nexusart://` validado no SQLite.
- [x] Implementar interface comercial premium (Design System v1): Biblioteca virtualizada (grade 2:3 + lista compacta), filtros combinados, pesquisa FTS5 (`Ctrl+K`), Página Individual do Jogo, modal Adicionar Jogo Manual, Central de Integrações honesta e Configurações/Diagnóstico.
- [x] Validar descoberta real nas 2 bibliotecas Steam locais (`H:\Games\Steam` + `D:\SteamLibrary`) e executar todos os Quality Gates.

---

## 2. Funcionalidades Implementadas e Validadas com Dados Reais (2026-11-30)

- **Steam Provider (Local/Offline — Validado com dados reais):**
  - Detecção via `HKCU\Software\Valve\Steam` / `HKLM\SOFTWARE\WOW6432Node\Valve\Steam` / `HKLM\SOFTWARE\Valve\Steam`.
  - Leitura real de `libraryfolders.vdf` + `appmanifest_*.acf` em **`H:\Games\Steam`** e **`D:\SteamLibrary`**: **36 jogos reais importados** (37 `.acf` menos `228980` Steamworks Common Redistributables filtrado automaticamente), em **`146 ms`** (quente) / **`937 ms`** (frio), com busca FTS5 em **`1,32 ms`**.
  - Resolução de capas/banners locais já cacheadas pela Steam (`appcache/librarycache`) servidas via protocolo validado `nexusart://`.
  - Lançamento autorizado via `steam://rungameid/<appid>` validado contra allowlist de esquemas URI.
- **Manual Provider (Implementado e testado):**
  - Cadastro de `.exe`/`.lnk` validados com diretório de trabalho, argumentos estruturados e persistência SQLite.
- **Biblioteca Virtualizada (Implementada e testada):**
  - Teste Vitest comprova virtualização de **5.000 jogos** renderizando apenas a fatia visível no DOM (`< 120` nós).
- **Seletor de Artes SteamGridDB + Upload Local (Implementado e testado — adiantado da Fase 5 a pedido do usuário):**
  - Suporte completo aos 4 slots de arte: **Capa (Grid)**, **Banner (Hero)**, **Logo** e **Ícone** (`%LOCALAPPDATA%\NEXUS\cache\{covers,banners,logos,icons}\`).
  - Integração oficial com **SteamGridDB API v2** (`reqwest` + `rustls`), chave de API armazenada exclusivamente no **Windows Credential Manager** (`keyring`), proteção anti-SSRF (allowlist de hosts HTTPS `*.steamgriddb.com`) e validação de magic bytes (`PNG`, `JPEG`, `WebP`, `ICO`, máximo `10 MB`).
  - Upload local offline + bloqueio automático em `locked_fields_json` para que novos rescans não sobrescrevam artes escolhidas pelo usuário + botão "Restaurar padrão".
- **Aplicação Desktop Tauri 2 (`nexus-desktop.exe`):**
  - Compilada e linkada com sucesso usando Rust `1.100.1` (`x86_64-pc-windows-gnu`) + `WinLibs MinGW-w64 MSVCRT 16.2.0` + `pnpm 10.24.0`.

---

## 3. Pendências / Bloqueios Conhecidos

- **Auditoria de dependências Cargo (`cargo-audit`):** ainda não instalado globalmente; recomenda-se `cargo install cargo-audit` quando o usuário desejar ativar esse gate.
- **Teste real de abertura de jogo pelo Launch Engine:** não disparado automaticamente (conforme regra de não abrir jogos reais sem autorização explícita do usuário); toda a máquina de estados e validação de protocolo foi validada via testes automatizados com `MockSpawner`.
- **Toolchain Windows (`x86_64-pc-windows-gnu` vs MSVC — ver `ADR-0002`):** WinLibs MinGW-w64 desbloqueou 100% da Fase 1 sem precisar de privilégios administrativos nem 8 GB em `C:`. Para a **Fase 2F (Xbox/WinRT)** e **Fase 7 (NSIS)**, continuar avaliando MSVC ou build com `CARGO_TARGET_DIR` em `D:\` (disco com 28,5 GB livres).
- **Caminho do workspace com espaços (`Area de Trabalho`):** GNU `windres` exige `CARGO_TARGET_DIR` sem espaços (automatizado em `scripts/dev.ps1`).

---

## 4. Últimos Resultados de Testes (2026-11-30)

- `cargo fmt --all -- --check`: **PASSOU** (0 diffs)
- `cargo clippy --workspace --all-targets -- -D warnings`: **PASSOU** (0 warnings, 0 erros)
- `cargo test --workspace`: **PASSOU** (`15/15` testes unitários e de integração aprovados)
- `cargo test -p nexus-core --test integration_phase1 validates_real_local_steam_discovery_and_fts5_benchmark -- --ignored`: **PASSOU** (`36` jogos reais em `D:\` e `H:\`, `146 ms` descoberta, `1,32 ms` FTS5)
- `cargo build -p nexus-desktop`: **PASSOU** (`nexus-desktop.exe` gerado com sucesso)
- `pnpm --filter @nexus/desktop typecheck`: **PASSOU** (0 erros)
- `pnpm --filter @nexus/desktop lint` (Biome): **PASSOU** (23 arquivos, 0 erros)
- `pnpm --filter @nexus/desktop test -- --run` (Vitest): **PASSOU** (`2/2` testes, incluindo virtualização de 5.000 jogos)
- `pnpm --filter @nexus/desktop build` (Vite): **PASSOU** (`dist/` gerado em `10,25 s`)

---

## 5. Próximas Tarefas (FASE 2A — Aguardando Autorização)
1. Implementar **Epic Games Provider** (registro 64-bit + 32-bit + protocolo `com.epicgames.launcher://` + exclusão de EOS + parser `.item`/`LauncherInstalled.dat` + **teste de regressão do falso negativo**).
2. Implementar **GOG GALAXY Provider** (registro `GOG.com\Games` + leitura segura de `galaxy-2.0.db` filtrando estritamente `gog_*` para evitar duplicatas de outras lojas).
3. Implementar motor inicial de **deduplicação multiplataforma** com score de confiança e resolução de conflitos (`import_conflicts`).
