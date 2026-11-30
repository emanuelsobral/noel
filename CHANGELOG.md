# CHANGELOG.md — Histórico de Alterações

Todas as alterações relevantes do **NEXUS Gaming Hub** serão registradas neste arquivo seguindo o padrão *Keep a Changelog*.

---

## [0.1.1-artwork] — 2026-11-30

### Adicionado (Seletor de Artes SteamGridDB + Upload Local)
- **SteamGridDB API v2 (`crates/nexus-core/src/artwork.rs`):** busca automática por Steam AppID ou pesquisa livre por título para qualquer jogo (Steam ou não-Steam), listagem de **Grids**, **Heroes**, **Logos** e **Icons**, download validado (`https://*.steamgriddb.com`, magic bytes PNG/JPEG/WebP/ICO, limite `10 MB`) salvo no cache local `%LOCALAPPDATA%\NEXUS\cache\`.
- **Segurança de credenciais:** chave de API do SteamGridDB armazenada exclusivamente no **Windows Credential Manager** via `keyring` (nunca em SQLite, logs ou exports).
- **Upload local e travamento (`locked_fields_json`):** envio de imagens locais 100% offline, bloqueio contra sobrescrita em rescans futuros e opção "Restaurar padrão".
- **UI e protocolo `nexusart://`:** suporte completo aos 4 slots (`cover`, `banner`, `logo`, `icon`), sobreposição de Logo e exibição de Ícone na Página do Jogo, modal `ArtworkPickerModal` com 4 abas e seção de configuração da chave nas Configurações.
- **Steam `librarycache` moderno:** suporte a subpastas com hash SHA-1 validando **36/36 capas e banners** nos jogos Steam reais.

---

## [0.1.0-phase1] — 2026-11-30

### Adicionado (Fase 1 — Fundação Funcional / MVP)
- **Workspace Rust desacoplado (`crates/`):**
  - `nexus-domain`: modelo canônico de jogos, capacidades, estados de lançamento e validadores de segurança (`validate_launcher_uri`, `validate_executable_path`, `validate_safe_relative_segment`, `redact_sensitive_text`).
  - `nexus-database`: SQLite via SQLx (`WAL`, `foreign_keys = ON`, `0001_initial_schema.sql`, `games_fts` FTS5), repositórios idempotentes com preservação de edições do usuário.
  - `nexus-providers`: `ProviderRegistry`, trait `GameProvider`, parser VDF/ACF puro em Rust, `SteamProvider` real offline (múltiplas bibliotecas + filtro de redistributables + leitura de capas locais em `appcache/librarycache`), `ManualProvider` validado e descritores honestos (`ImplementationStatus::Planned`) dos 12 provedores das fases seguintes.
  - `nexus-core`: `DiscoveryEngine` concorrente/cancelável, `LaunchEngine` v1 com máquina de estados observáveis (zero `cmd.exe`), `NexusPaths` portáveis sob `%LOCALAPPDATA%\NEXUS`, logs rotativos `tracing-appender` e fachada `NexusCore`.
- **Shell Desktop Tauri 2 (`apps/desktop/src-tauri/`):**
  - 11 comandos IPC estritamente tipados por UUID, ponte de eventos Tauri, capabilities mínimas (`core:default`, `dialog:allow-open`), CSP estrita e protocolo customizado `nexusart://` que serve apenas capas/banners registrados no SQLite.
- **Frontend React + TypeScript + Tailwind CSS v4 (`apps/desktop/src/`):**
  - Design System v1 (`#090B10` grafite frio, acento `#4C82FF`, `tabular-nums`, acessibilidade `:focus-visible` e `prefers-reduced-motion`).
  - Biblioteca virtualizada (`@tanstack/react-virtual` em grade 2:3 e lista compacta), busca instantânea (`Ctrl+K`), filtros combinados, Página Individual do Jogo (status, favorito, ocultar, notas, lançamento, abrir pasta), modal Adicionar Jogo Manual, Central de Integrações e Configurações/Diagnóstico.
- **Testes e Validação Real:**
  - 15 testes Rust (unitários + integração) + 2 testes Vitest (incluindo prova de virtualização com 5.000 jogos) + validação real somente leitura nas bibliotecas Steam (`36` jogos em `H:\` e `D:\`, `146 ms` descoberta, `1,32 ms` FTS5).
- **Script utilitário:** `scripts/dev.ps1` para iniciar/compilar no Windows lidando automaticamente com `CARGO_TARGET_DIR` sem espaços para GNU `windres`.

---

## [0.0.0-phase0] — 2026-11-30

### Investigação e Documentação (Fase 0 — Concluída)
- **Ambiente verificado (somente leitura):** Windows 11 x64 Build `26320`, Git `2.51.1`, Rust/Cargo `1.100.1` (`stable-x86_64-pc-windows-gnu`), Node `v24.11.1`, npm `11.21.1`, Corepack, WebView2 `159.0.4402.13`.
- **13 launchers reais investigados (somente leitura):** Steam, Epic Games (causa raiz do falso negativo identificada), Amazon Games, Ubisoft Connect, Battle.net (`World of Warcraft` flavor `wowf`), GOG GALAXY (`galaxy-2.0.db`), EA App, Xbox/Microsoft Store, Rockstar Games Launcher, Hydra Launcher, Hytale Launcher, GameWave, Horizon Launcher.
- **Documentação obrigatória e ADRs criados:** `README.md`, `AGENTS.md`, `ARCHITECTURE.md`, `CAPABILITIES.md`, `INTEGRATIONS.md`, `DATA_MODEL.md`, `DESIGN_SYSTEM.md`, `SECURITY.md`, `PERFORMANCE.md`, `TESTING.md`, `ROADMAP.md`, `PROJECT_STATE.md`, `CHANGELOG.md` e `ADR-0001` a `ADR-0006`.
