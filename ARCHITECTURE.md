# ARCHITECTURE.md — Arquitetura do NEXUS Gaming Hub

**Versão:** 2.0 (Fase 0 — Baseline Arquitetural)  
**Data:** 2026-11-30  
**Plataforma alvo inicial:** Windows 10/11 x64

---

## 1. Visão Arquitetural

O NEXUS Gaming Hub adota uma arquitetura **local-first, offline-first e orientada a núcleo desacoplado**. Todo o processamento crítico reside em crates Rust puros (sem dependência de UI), expostos ao frontend React exclusivamente por meio de uma camada fina de comandos e eventos IPC tipados do **Tauri 2**.

```mermaid
flowchart TB
    subgraph UI["Frontend (WebView2 — React + TypeScript)"]
        Views["Views: Dashboard, Biblioteca, Detalhes, Integrações, Conquistas, Stats"]
        State["Zustand (UI State) + TanStack Query (IPC Cache) + TanStack Virtual"]
        IPCClient["Cliente IPC Tipado (Wrapper Tauri invoke/listen)"]
    end

    subgraph Shell["Desktop Shell (apps/desktop/src-tauri)"]
        Commands["Tauri IPC Commands (Validação + Capability Checks)"]
        Events["Tauri Event Bridge (Discovery, Sync, Launch, Session)"]
        Tray["Windows System Tray + Window Lifecycle / Game Mode"]
    end

    subgraph Core["Núcleo Rust Desacoplado (crates/)"]
        Orchestrator["nexus-core (Application Services + Task Coordinator)"]
        Registry["Provider Registry (GameProvider Trait + Capabilities)"]
        Discovery["Universal Discovery Engine (Incremental + Cancelável)"]
        Launch["NEXUS Launch Engine (State Machine Observável)"]
        Session["Session Monitor (Windows Process Observer)"]
        Sync["Sync Manager (Queue + Backoff + Rate Limit)"]
        Metadata["Metadata & Artwork Cache Engine"]
        Storage["Storage Analyzer (Async + Cache)"]
        Domain["nexus-domain (Modelo Canônico + Deduplicação + Reconciliação)"]
        DB["nexus-database (SQLite + SQLx + FTS5 + Migrations)"]
        Sec["nexus-security (Credential Manager + Validators + Sanitizer)"]
    end

    subgraph External["Sistema Operacional e Ecossistemas"]
        WinOS["Windows APIs (Registry, WinRT PackageManager, Shell, Known Folders)"]
        LocalFiles["Manifestos Locais (VDF/ACF, .item, SQLite, JSON, Protobuf)"]
        APIs["APIs Oficiais Autorizadas (OAuth2/PKCE, Steam Web API, etc.)"]
        Launchers["13 Launchers Originais (Execução Autorizada)"]
    end

    Views --> State --> IPCClient
    IPCClient <-->|IPC Tipado| Commands
    Events -->|Progresso/Estado| IPCClient
    Commands --> Orchestrator
    Tray --> Orchestrator
    Orchestrator --> Registry & Discovery & Launch & Session & Sync & Metadata & Storage
    Registry & Discovery & Launch & Session & Sync --> Domain
    Orchestrator & Discovery & Sync & Session --> DB
    Orchestrator & Sync & Launch --> Sec
    Discovery --> WinOS & LocalFiles
    Launch --> WinOS & Launchers
    Session --> WinOS
    Sync --> APIs
```

---

## 2. Princípios Arquiteturais

1. **Desacoplamento total entre Core e UI:** `crates/*` nunca importam `tauri` (exceto eventual abstração de eventos via trait `EventSink`). Isso permite compilar testes de integração rápidos, futuras CLIs, ferramentas de diagnóstico e o Modo Console reutilizando 100% do backend.
2. **Fronteira IPC restritiva e tipada:** O frontend nunca envia comandos de shell, caminhos arbitrários de escrita ou argumentos não validados. O backend resolve entidades por UUID canônico (`game_id`, `installation_id`, `launch_target_id`, `provider_id`).
3. **Resiliência por isolamento de falhas:** Falhas em um provedor, arquivo corrompido, disco desconectado ou API indisponível nunca derrubam o aplicativo nem invalidam dados sincronizados de outros provedores.
4. **Evolução física controlada de crates (ADR-0005):** Divisão lógica clara desde o Dia 1; extração em crates físicos separada por fronteira real de compilação e responsabilidade à medida que as fases avançam.

---

## 3. Estrutura do Workspace (Progressiva)

### Fase 1 (Fundação Enxuta — sem módulos vazios)
```text
nexus-gaming-hub/
  Cargo.toml                     # Cargo Workspace root
  package.json                   # pnpm workspace / scripts de qualidade
  pnpm-workspace.yaml
  biome.json
  apps/
    desktop/
      src/                       # React + TypeScript + Tailwind v4
      src-tauri/                 # Tauri 2 shell (capabilities, IPC commands, setup)
  crates/
    nexus-domain/                # Entidades canônicas, CapabilityStatus, erros, regras de domínio
    nexus-database/              # SQLite + SQLx pool, WAL, FTS5, migrations, repositórios
    nexus-providers/             # Provider Registry, GameProvider trait, Steam, Manual (+ stubs só quando iniciados)
    nexus-core/                  # Discovery Engine, Launch Engine, EventSink, Logging, AppState
  docs/
    decisions/                   # ADRs
  tests/
    fixtures/                    # Fixtures anonimizadas (VDF, ACF, Epic .item, etc.)
```

### Evolução Planejada (Fases 2–6)
À medida que os subsistemas ganham volume e dependências próprias (ex.: `image`, `sysinfo`, `keyring`, `notify`, `gilrs`), extraem-se os módulos internos de `nexus-core` para crates dedicados (`nexus-discovery`, `nexus-launch`, `nexus-sessions`, `nexus-achievements`, `nexus-metadata`, `nexus-statistics`, `nexus-storage`, `nexus-security`, `nexus-notifications`, `nexus-saves`) preservando exatamente os mesmos contratos de domínio.

---

## 4. Componentes Centrais

### 4.1. Provider Registry & Contrato `GameProvider`

Registro dinâmico em tempo de inicialização (`ProviderRegistry`) indexado por `ProviderId` estável (`steam`, `epic`, `amazon`, `ubisoft`, `battlenet`, `gog`, `ea`, `xbox`, `rockstar`, `hydra`, `hytale`, `gamewave`, `horizon`, `manual`, `custom:<slug>`).

Cada provedor implementa o trait assíncrono `GameProvider` com suporte explícito a operações opcionais via `ProviderResult<T>` e `OperationOutcome<T>::Unsupported { reason }`:

- `descriptor(&self) -> ProviderDescriptor` (id, nome, categoria, versão do adaptador, capacidades declaradas)
- `detect_client(&self, ctx: &DiscoveryContext) -> Result<ClientDetection>`
- `discover_installations(&self, ctx: &DiscoveryContext) -> Result<Vec<DiscoveredInstallation>>`
- `get_auth_status(&self) -> Result<AuthStatus>`
- `connect_account(...)` / `disconnect_account(...)`
- `fetch_library(...)` / `fetch_installed_games(...)` / `fetch_entitlements(...)`
- `fetch_achievements(...)` / `fetch_playtime(...)` / `fetch_dlcs(...)` / `fetch_profile(...)`
- `resolve_launch_target(&self, install: &Installation) -> Result<LaunchTarget>`
- `launch_game(&self, target: &LaunchTarget) -> Result<LaunchHandle>`
- `request_install(...)` / `request_uninstall(...)`
- `sync(&self, req: SyncRequest, cancel: CancellationToken) -> Result<SyncReport>`
- `diagnose(&self) -> Result<ProviderDiagnostics>`

#### Separação de Estados do Provedor
Um provedor reporta 5 dimensões ortogonais (nunca fundidas em um único booleano):
1. `implementation_status`: `Planned | Implemented | Experimental`
2. `validation_status`: `Unvalidated | PartiallyValidated | ValidatedWithRealData`
3. `client_status`: `NotDetected | Detected { exe_path, version, evidence } | Ambiguous`
4. `auth_status`: `NotRequired | Disconnected | Connected { account_ref } | Expired | Error`
5. `sync_status`: `NeverSynced | Syncing | Synced { at, counts } | PartialFailure | Failed`

### 4.2. Universal Game Discovery Engine

Pipeline estruturado e incremental para detecção de launchers e instalações no Windows:

1. **Resolução de Known Folders & Ambiente:** consulta APIs Win32/variáveis (`LOCALAPPDATA`, `APPDATA`, `PROGRAMDATA`, `PROGRAMFILES`, `PROGRAMFILES(X86)`, volumes montados via Win32). Zero caminhos hardcoded por usuário.
2. **Coleta Multi-Fonte Priorizada (Structured-First):**
   - Registro Windows: `HKCU`, `HKLM` (visão 64-bit **e** `WOW6432Node` — essencial para evitar falsos negativos como a Epic Games Launcher), `Uninstall`, `HKCR` (protocolos URI).
   - Manifestos estruturados dos provedores (VDF/ACF, JSON `.item`, SQLite somente leitura em modo `immutable`/copy-on-read quando necessário, Protobuf, `.build.info`).
   - APIs WinRT (`PackageManager`) para pacotes MSIX/AppX (Xbox/Microsoft Store) sem tocar em ACLs de `WindowsApps`.
   - Verificação de metadados PE (`VersionInfo`: `CompanyName`, `ProductName`, `FileDescription`) quando o nome do executável é ambíguo (caso obrigatório do `Launcher.exe` da Rockstar).
3. **Regras de Resiliência:**
   - Execução concorrente limitada (`tokio::sync::Semaphore`), com `CancellationToken` e timeout por provedor.
   - Emissão de eventos tipados (`discovery:started`, `discovery:provider_progress`, `discovery:completed`).
   - Registro da origem exata (`discovery_source`) de cada achado para auditoria e diagnóstico.
   - Revalidação de instalações desaparecidas: se um disco estiver temporariamente desconectado (ex.: SSD externo ou unidade removida), marca-se `volume_unavailable` em vez de apagar o histórico ou metadados do usuário.

### 4.3. NEXUS Launch Engine

Máquina de estados estritamente baseada em evidências observáveis:

```mermaid
stateDiagram-v2
    [*] --> Preparing
    Preparing --> ValidatingInstallation
    ValidatingInstallation --> CheckingDependencies
    CheckingDependencies --> LaunchingRequiredClient: Launcher ausente
    CheckingDependencies --> StartingGame: Launcher pronto ou DRM-free
    LaunchingRequiredClient --> WaitingForClientReady
    WaitingForClientReady --> StartingGame: Processo/condição observada
    StartingGame --> Running: Processo do jogo identificado
    StartingGame --> UnknownState: Protocolo disparado sem PID associável
    Running --> Ended: Processo encerrado
    Ended --> PersistingSession
    PersistingSession --> SyncingPostSession: Opcional/configurado
    SyncingPostSession --> [*]
    ValidatingInstallation --> Failed
    CheckingDependencies --> Failed
    LaunchingRequiredClient --> Failed
    StartingGame --> Failed
    Failed --> [*]
```

- **Política de lançamento:** utiliza exclusivamente protocolos registrados validados (`steam://rungameid/...`, `com.epicgames.launcher://...`, `uplay://...`, `battlenet://...`, `amazon-games://...`), AUMID WinRT (`shell:AppsFolder\...`) ou executáveis locais validados dentro do diretório de instalação autorizado.
- **Nunca encerra launchers à força por padrão** e nunca interrompe downloads/atualizações/sync de saves.

### 4.4. Session Monitor (Fase 4)

Observação passiva via APIs Windows / `sysinfo`:
- Correlaciona executável + diretório de instalação + timestamp de criação do processo (proteção contra reuso de PID).
- Ignora processos de bootstrap/launcher (ex.: `steam.exe`, `EADesktop.exe`, `Launcher.exe`) para não inflar horas jogadas.
- Trata suspensão do Windows (`PBT_APMSUSPEND` / salto de clock monotônico vs wall clock), encerramentos inesperados (checkpoint periódico no SQLite) e múltiplos jogos simultâneos.

### 4.5. Sync Manager (Fase 3+)

Orquestrador central com fila priorizada por provedor:
- Concorrência controlada por provedor e global.
- Respeito a rate limits + backoff exponencial com jitter.
- Transações idempotentes: sincronização parcial ou falha nunca deleta registros previamente válidos.
- Cancelamento limpo via `CancellationToken`.

### 4.6. Game Mode, Sleep Mode e Console Mode (Fase 6)

- **Desktop Mode:** UI completa, animações discretas, sincronizações agendadas, carregamento de capas sob demanda.
- **Game Mode (ativado automaticamente quando uma sessão de jogo entra em `Running`):** pausa animações e polling de UI, adia sincronizações/downloads de capas não essenciais, reduz notificações e opcionalmente minimiza/oculta a janela WebView mantendo o núcleo Rust em baixo consumo monitorando a sessão. **Não altera afinidade de CPU, prioridade de processos do jogo nem serviços do Windows.**
- **Sleep Mode:** quando inativo na bandeja, suspende tarefas de UI e reduz cadência de verificações.
- **Console Mode:** rota/layout fullscreen na mesma aplicação Tauri (reutilizando 100% do estado e IPC), com foco direcional e entrada XInput (`gilrs`).

---

## 5. Organização dos Dados Locais

Todos os diretórios são resolvidos dinamicamente via Windows Known Folders (`FOLDERID_LocalAppData` / `FOLDERID_RoamingAppData`), mantendo total portabilidade entre usuários e máquinas:

```text
%LOCALAPPDATA%\NEXUS\
  data\
    nexus.db                  # Banco SQLite principal (WAL)
    nexus.db-wal / -shm
  cache\
    covers\                   # Capas redimensionadas e validadas (limite configurável)
    banners\
    logos\
    icons\
    metadata\                 # Cache estruturado de fontes externas
  backups\                    # Backups consistentes SQLite (.db) e snapshots pré-migration
  logs\                       # Logs rotativos sanitizados (tracing-appender)
  settings\                   # Preferências locais não-relacionais / bootstrap
  exports\                    # Exportações JSON versionadas (sem credenciais)
```

- **Credenciais e tokens:** armazenados exclusivamente no **Windows Credential Manager** (via crate `keyring`), nunca em `nexus.db`, `settings\` ou `exports\`.
- **Imagens:** armazenadas em disco sob `cache\` com metadados/hash/TTL referenciados em `image_cache` (nunca como BLOBs arbitrários no SQLite).

---

## 6. Decisões Arquiteturais Registradas (ADRs)

- [ADR-0001](docs/decisions/ADR-0001-local-first-rust-tauri-sqlite.md): Arquitetura Local-First com Rust, Tauri 2 e SQLite/SQLx
- [ADR-0002](docs/decisions/ADR-0002-windows-toolchain-msvc-vs-gnu.md): Toolchain Windows MSVC vs GNU para Tauri 2 e APIs WinRT
- [ADR-0003](docs/decisions/ADR-0003-canonical-game-model-and-deduplication.md): Modelo Canônico de Jogos e Deduplicação com Confiança
- [ADR-0004](docs/decisions/ADR-0004-provider-registry-and-capability-matrix.md): Provider Registry, Contrato `GameProvider` e Matriz de Capacidades
- [ADR-0005](docs/decisions/ADR-0005-workspace-crate-granularity.md): Granularidade Progressiva do Cargo Workspace
- [ADR-0006](docs/decisions/ADR-0006-security-isolation-external-content-and-credentials.md): Isolamento de Conteúdo Externo, Capabilities IPC e Credenciais
