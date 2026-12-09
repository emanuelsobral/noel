# ROADMAP.md — Plano Progressivo de Implementação

## Big Picture · etapa 6 · 05/12/2026

A revisão do armazenamento por unidade está implementada. A próxima tela do roteiro é Wishlist. [Roteiro e capturas](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 5 · 05/12/2026

Estatísticas e NEXUS Replay implementada para revisão. A próxima tela planejada é Armazenamento. [Prévia e roteiro](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 4 · 05/12/2026

A galeria de Conquistas está implementada e em revisão. A próxima tela prevista é Estatísticas e NEXUS Replay. [Roteiro e capturas](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 8 · 05/12/2026

Emuladores e Recomps recebeu a grade responsiva com memória por filtro, cadastro e acesso à descoberta de ROMs e de ports GameWave. Build Vite, TypeScript e 32 testes passaram. [Atalhos e capturas no palácio de memórias](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Biblioteca do Big Picture · etapa 3 · 05/12/2026

Grade responsiva com catálogo completo, foco por filtro e retorno ao mesmo jogo. TypeScript, build de produção e 27 testes passaram. Prévia com 157 itens em 720p e 1080p; validação nativa com controle físico pendente. [Roteiro e capturas](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 2 da página do jogo · 04/12/2026

Home aprovada. Página do jogo implementada e em revisão, com ação principal junto ao logo e acesso direto à galeria pelo direcional. O roteiro por aba, o método de trabalho, as validações e os exemplos visuais estão no [Palácio de memórias do Big Picture](docs/big-picture/PALACIO_DE_MEMORIAS.md).

**Versão:** 2.0 (Atualizado ao encerrar Fase 0 — `2026-11-30`)

---

## Visão Geral das Fases

**Manutenção Big Picture — 2026-12-03:** fileiras reais contínuas com posição preservada, página do jogo com instalação e gerenciamento, conquistas Steam isoladas com filtros/ícones/solicitação pt-BR, Estatísticas e Replay reorganizados, disco filtrado em largura total e cores dos temas aplicadas. Verificado em navegador com fixtures de teste, TypeScript/Biome, 8 testes frontend e 35 testes core. Controle físico e instalação real não executados. Não inicia a Fase 7.

| Fase | Nome | Status | Foco Principal |
|---|---|---|---|
| **Fase 0** | Investigação e Arquitetura | **Concluída** | Inspeção real dos 13 launchers, ferramentas, matriz de capacidades, arquitetura, modelo de dados, ADRs e plano da Fase 1 |
| **Fase 1** | Fundação Funcional (MVP) | **Concluída** | Workspace Rust + Tauri 2 + React/TS, Design System, SQLite/SQLx/FTS5, IPC tipado, Provider Registry, Discovery Engine, Steam real + Manual Provider, Biblioteca virtualizada, Detalhes do Jogo, Launch Engine v1, SteamGridDB + artes animadas |
| **Fase 2A** | Epic Games, GOG Galaxy e Deduplicação | **Concluída** | Epic (64-bit + regressão falso negativo + `.item`), GOG (`galaxy-2.0.db` anti-duplicação + `WebCache` + metadados + aliases), deduplicação multiplataforma + desagrupamento, Steam Web API + install/uninstall, edição/remoção manual, lote SteamGridDB, hover `.webm`, tela Início, armazenamento por unidade (`/storage`) |
| **Fase 2B** | Descoberta Local Especializada | **Concluída** | Hydra (aba dedicada `/hydra`, LevelDB Hydra 4.x + limpeza automática + auto-capa SteamGridDB), GameWave (aba dedicada `/gamewave`, `library.json` instalados + catálogo 2.941 ports c/ capas + 223 jogos web externos), Hytale (`patchline.json` + saves/mods read-only), Horizon (`instances.json`) |
| **Fase 2C** | Amazon Games | **Concluída** | Detecção via `amazon-games://` + `Amazon Games.exe`, leitura autorizada de `Entitlements.sqlite` DPAPI (`485` jogos) + `GameInstallInfo`/`ProductDetails`, capas oficiais `m.media-amazon.com`, protocolo `amazon-games://play/<id>`, Epic `catcache.bin` (`507` jogos), detalhes Hytale/Horizon e `nexusart://` `100 MB` com `Range`/`206` |
| **Fase 2D** | Ecossistemas de Distribuidoras | **Concluída** | EA App (`13.735.2.6250`, `34` jogos offline + `.mfst`/`installerdata.xml`), Ubisoft Connect (`172.0.13225`, `46` jogos via protobuf/YAML nativo + CDN oficial + `uplay://`), Rockstar Games Launcher (`1.0.106.2879`, identificação multifatorial PE `VersionInfo` em Rust puro) + detecção/persistência de `launcher_dependencies` (`The Division 2 → ubisoft`, `GTA SA DE → rockstar`) sem duplicatas |
| **Fase 2E** | Battle.net | **Concluída** | Parser protobuf puro de `product.db` + `Battle.net.config` + `.build.info`/`.flavor.info` (`World of Warcraft` `wowf` real `48,1 GB` em `H:\`), persistência de edições/flavors em `game_editions`, card `BattleNetDetailsCard` e lançamento autorizado `battlenet://` |
| **Fase 2F** | Xbox / Microsoft Store | **Concluída** | AppModel + `GamingServices` registry + `XboxGames\*\MicrosoftGame.config` (zero mexida em ACLs `WindowsApps`), `AsyncCache.db` separando `15` adquiridos de `61` ex-Game Pass (`FormerSubscription`) com capas oficiais Microsoft Store e lançamento WinRT AUMID (`shell:AppsFolder\<PFN>!<AppId>`) |
| **Fase 3** | Contas e Bibliotecas Completas | **Concluída** | Migration `0003` (`accounts` + `sync_runs`), OAuth2 + PKCE (`S256` RFC 7636) + loopback callback validado (`127.0.0.1:0`), Steam OpenID 2.0 + Web API, GOG OAuth 2.0 + filtro `game_type=="game"`, importação automática Battle.net em janela anônima isolada, Sync Manager com backoff/jitter/rate limits e Central de Integrações completa |
| **Fase 4** | Conquistas e Sessões | **Concluída** | Migration `0004`–`0006`, Central Universal de Conquistas (4 níveis estilo galeria + Steam Web API + `galaxy-2.0.db` + RetroAchievements + troféus locais), Monitor Passivo Rust (`sysinfo`), Estatísticas + Perfil Gamer (Apache ECharts), Recomps (`.exe`/`.py`/`.bat` + verificação/realocação/remoção segura), ROMs Multi-Disco (agrupamento + M3U), Home Netflix (`Continuar`, `Recém-adicionados`, `Porque você jogou muito...` 4h, gêneros dinâmicos + disco instalado) |
| **Fase 5** | Organização Avançada & Steam Experience | **Concluída (Aguardando Revisão)** | Migration `0007` (`collections`, `collection_games`, `tags`, `game_tags`, `wishlist_items`), Biblioteca Split-View estilo Steam + tamanho de capas P/M/G + toggle rápido "Pronto para jogar", Página de Detalhes estilo Steam (`GameDetailContent` com Hero/Ambient Glow, Action Bar, Vitrine de Conquistas, Tags/Coleções e Diário de Sessões), Coleções Manuais e Dinâmicas, Tags personalizadas, Sorteador determinístico ("O que jogar agora?"), Wishlist Local (`/wishlist`), Barra Segmentada de Armazenamento estilo Steam e Export/Backup JSON/SQLite (`VACUUM INTO`) |
| **Fase 6** | Experiência Premium | **Planejada (Próxima)** | Console Mode (XInput + foco direcional), Game Mode + Sleep Mode, Bandeja do Windows, Personalização avançada / Temas, NEXUS Wrapped / Replay, Gamificação opcional desativável |
| **Fase 7** | Distribuição e Benchmarks | Pendente | Build de produção, instalador NSIS, estratégia de assinatura (honesta se sem certificado), Central de Diagnósticos completa, benchmarks reais Rust vs WebView2 |
| **Fase 8** | Ecossistema e Expansões | Pendente | Avaliação individual: Saves/backup de mundos Hytale, Ofertas/ITAD, Biblioteca de consoles (manual), Emuladores, Mods, Custom Provider Engine avançado, Discord Rich Presence, SDK |

---

## Plano Detalhado da FASE 1 — Fundação Funcional (MVP)

### Pré-requisitos de Ambiente (antes do primeiro `cargo build` / `pnpm install`)
1. Autorização do usuário para configurar **MSVC Build Tools + `stable-x86_64-pc-windows-msvc`** (ou decisão explícita pelo caminho temporário GNU — ver [ADR-0002](docs/decisions/ADR-0002-windows-toolchain-msvc-vs-gnu.md)).
2. Autorização do usuário para ativar **pnpm** via `corepack enable && corepack prepare pnpm@latest --activate`.
3. Opcional recomendado: instalar `cargo-audit` para o gate de segurança.

### Escopo Fechado do MVP da Fase 1

#### Bloco 1.1 — Scaffolding e Infraestrutura Base
- Inicializar Cargo Workspace na raiz (`crates/nexus-domain`, `crates/nexus-database`, `crates/nexus-providers`, `crates/nexus-core`, `apps/desktop/src-tauri`).
- Inicializar frontend em `apps/desktop` com **pnpm**, React, TypeScript (`strict`), Vite, Tailwind CSS v4, Biome, Vitest, Lucide Icons, React Router, Zustand, TanStack Query, TanStack Virtual.
- Configurar `tracing` + `tracing-appender` com logs rotativos sanitizados em `%LOCALAPPDATA%\NEXUS\logs\`.
- Configurar capabilities restritivas do Tauri 2 e CSP (`SECURITY.md`).

#### Bloco 1.2 — Domínio e Banco de Dados SQLite/SQLx
- Implementar modelo de domínio em `nexus-domain`: `Game`, `GameEdition`, `ProviderGame`, `Installation`, `LaunchTarget`, `LauncherDependency`, `ProviderDescriptor`, `CapabilityStatus`, `BacklogStatus`, `GameKind`, erros tipados (`thiserror`).
- Implementar `nexus-database`: inicialização do SQLite em `%LOCALAPPDATA%\NEXUS\data\nexus.db` (WAL, `foreign_keys = ON`), migration `0001_initial_schema.sql` + índice FTS5 (`games_fts`) + repositórios com testes completos em memória/tempfile.

#### Bloco 1.3 — Provider Registry, Discovery Engine, Steam Real e Manual Provider
- Implementar `ProviderRegistry` e trait `GameProvider` em `nexus-providers`.
- Implementar **Steam Provider (Local/Offline)**:
  - Detecção via `HKCU`/`HKLM`/`steam://` (sem caminhos hardcoded).
  - Parser VDF/ACF puro para `libraryfolders.vdf` e `appmanifest_*.acf` (com fixtures anonimizadas + validação real nas 2 bibliotecas `H:\Games\Steam` e `D:\SteamLibrary`, 37 jogos).
  - Resolução de `LaunchTarget` via `steam://rungameid/<appid>` e leitura somente leitura de capas locais já cacheadas pela Steam (`appcache/librarycache`) quando existentes (zero requisições de rede obrigatórias na Fase 1).
- Implementar **Manual Provider**:
  - Cadastro de executável/atalho local com validação estrita de caminho, diretório de trabalho, argumentos estruturados (`Vec<String>`) e plataforma de origem.
- Implementar **Discovery Engine v1**:
  - Execução assíncrona com `CancellationToken`, timeout por provedor, eventos de progresso tipados e importação idempotente que preserva edições/status/favoritos do usuário.
  - Registrar também os detectores passivos (ou metadata de status "Planejado/Não implementado") no painel de Integrações de forma 100% honesta (sem fingir suporte onde ainda não há adaptador).

#### Bloco 1.4 — NEXUS Launch Engine v1
- Implementar resolução de `Game → Installation → LaunchTarget` validado no backend por UUID.
- Execução segura via protocolo registrado (`steam://rungameid/...`) ou `Command::new(exe).args(allowed_args)` para jogos manuais (sem `cmd.exe`).
- Máquina de estados observáveis emitida via eventos Tauri (`Preparing → ValidatingInstallation → StartingGame → Running/UnknownState → Ended/Failed`).

#### Bloco 1.5 — Interface Desktop Premium (Design System v1)
- Aplicar tokens de cor, tipografia (`Plus Jakarta Sans` + `Inter`), sidebar recolhível, barra superior com busca global (`Ctrl+K`) e acessibilidade (`DESIGN_SYSTEM.md`).
- **Biblioteca Universal:** grade de capas virtualizada (`@tanstack/react-virtual`) + lista compacta, pesquisa instantânea via FTS5, filtros (plataforma, instalados, favoritos, status de backlog), ordenação, favoritos e ocultação persistidos no SQLite.
- **Página Individual do Jogo:** banner/capa (ou fallback tipográfico limpo), plataforma, caminho de instalação, tamanho em disco, status de backlog editável, favorito, notas pessoais persistidas, botões `Jogar` e `Abrir pasta do jogo` (validado no backend).
- **Modal/Fluxo "Adicionar Jogo Manual":** formulário validado com seleção segura de executável.
- **Página Integrações v1:** estado real da Steam e Manual Provider + visão transparente dos provedores das fases seguintes.

### Critérios Objetivos de Aceitação da Fase 1
1. O aplicativo compila e abre no Windows x64 como app Tauri 2 nativo sem erros de console ou violações CSP.
2. A descoberta detecta automaticamente a Steam real na máquina e importa as bibliotecas `H:\Games\Steam` e `D:\SteamLibrary` (37 jogos reais esperados) de forma idempotente (executar duas vezes não cria duplicatas).
3. É possível cadastrar um jogo manualmente, editá-lo (status, favorito, notas), reiniciar o aplicativo e ver todos os dados preservados no SQLite.
4. A pesquisa FTS5 e os filtros combinados respondem instantaneamente; teste automatizado de virtualização comprova renderização fluida com 5.000 itens.
5. O Launch Engine valida o alvo no backend e dispara inicialização autorizada (teste real de lançamento mediante autorização do usuário; testes automatizados validam toda a resolução e bloqueio de entradas inválidas).
6. Todos os Quality Gates passam: `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test`, `tsc --noEmit`, `biome check`, `vitest run` e build de produção.
7. Primeira medição real de desempenho (Cold Start, Rust RAM, WebView2 RAM, tempo de descoberta Steam e busca FTS5) registrada em `PERFORMANCE.md`.

### Ajustes após revisão dos prints — 2026-12-03

- Home do Big Picture reformulada com destaque no jogo, capas sem metadados repetidos, fileiras reais e transição vertical; posições horizontais preservadas. Franquias com altura natural e mosaico maior, sem esticamento.
- Página do jogo usa seleção explícita e navegação espacial pelo controle, independente do foco nativo da WebView; ações continuam usando os comandos existentes.
- Conquistas priorizam Steam quando há dados; sem dados Steam, mostram uma loja disponível identificada, sem somar contagens entre lojas. Nenhuma nova integração ou alteração de banco nesta revisão.
- Validação desta revisão: TypeScript, Biome (55 arquivos), 11 testes Vitest e build Vite; Playwright com fixtures em 1440×900/1280×720, incluindo D-pad/A/B via Gamepad API, foco nativo removido e preservação de rolagem. Controle físico não validado. Nenhum jogo ou instalação real executado. Aviso de bundle >500 kB permanece.

**Manutenção adicional 2026-12-03:** navegação de conquistas/ranking, artes e CRUD de Recomps no Console, descrições Steam/GOG sob demanda. Não inicia nova fase. Validação e pendência do check nativo em PROJECT_STATE.md.

**Manutenção autorizada 2026-12-03:** descrições complementares, teclado virtual do Console e cinco novos temas implementados. Validação core/frontend concluída; validação nativa e provedores com credenciais pendentes. Não inicia nem encerra uma fase; ver PROJECT_STATE.md.

**Manutenção adicional autorizada 2026-12-03:** APIs em Configurações, recorte do seletor de arte, softwares Steam e imagens/avaliações para referências de jogos locais. Implementação core/frontend e regressões realizadas; shell nativo e serviços autenticados pendentes conforme PROJECT_STATE.md. Não constitui encerramento de fase.

### Galerias automáticas — 2026-12-04

Manutenção pós-Fase 6 implementou a busca automática da galeria, o cache por instalação e a identificação de referências IGDB/RAWG para ISOs e Recomps.
