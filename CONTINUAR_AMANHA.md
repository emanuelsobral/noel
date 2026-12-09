# CONTINUAR_AMANHA.md — Checkpoint Completo & Palácio de Memória (NEXUS Gaming Hub)

## Big Picture · etapa 8 · 05/12/2026

Emuladores e Recomps recebeu a grade responsiva com memória por filtro, cadastro e acesso à descoberta de ROMs e de ports GameWave. Build Vite, TypeScript e 32 testes passaram. [Atalhos e capturas no palácio de memórias](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Biblioteca do Big Picture · etapa 3 · 05/12/2026

Grade responsiva com catálogo completo, foco por filtro e retorno ao mesmo jogo. TypeScript, build de produção e 27 testes passaram. Prévia com 157 itens em 720p e 1080p; validação nativa com controle físico pendente. [Roteiro e capturas](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 2 da página do jogo · 04/12/2026

Home aprovada. Página do jogo implementada e em revisão, com ação principal junto ao logo e acesso direto à galeria pelo direcional. O roteiro por aba, o método de trabalho, as validações e os exemplos visuais estão no [Palácio de memórias do Big Picture](docs/big-picture/PALACIO_DE_MEMORIAS.md).

**Data do checkpoint:** `2026-12-05`
**Branch:** `main`  
**Último commit de código:** `4513193` (`feat(console): add vertical indicators/animations, LT/RT sub-tab triggers, PC-grade poster grids, rich Stats/Storage, and SteamOS Settings`)

## Home do Big Picture · revisão dos estojos (04/12/2026)

As 167 sagas reconhecidas no inventário desta revisão têm cor e emblema cadastrados por ID. O estojo compõe a estampa e até três capas a partir dos jogos da saga. A Home mantém o ranking de 24 sagas do dashboard. Sagas futuras recebem o estojo padrão. A fileira **Minhas coleções** abre coleções pessoais pelo controle e exibe o mesmo leque de capas soltas.

Validação do frontend com TypeScript, build de produção e 23 testes aprovados. A prévia no Chrome verificou a abertura das duas fileiras e o retorno à coleção selecionada.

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

### Revisão Big Picture — 2026-12-03
- Home usa as fileiras reais completas em `ConsoleHomeRows`, com seleção e rolagem horizontal independentes por fileira; voltar de franquias preserva o ponto anterior. Transição vertical contínua por transform, sem remontar fileiras, respeitando movimento reduzido.
- Página do jogo com banner, capa, lojas, ação explícita de jogar/instalar, favoritos, visão geral, sessões e gerenciamento de status/loja padrão. Instalação reutiliza `request_install_game` nas lojas já suportadas, sem novos comandos IPC.
- Conquistas do Console priorizam dados Steam e mantêm uma fonte alternativa por jogo quando Steam está indisponível; detalhes usam somente a loja escolhida para conquistas (Steam prioritária), ícones, descrição/raridade e filtros Todas/Desbloqueadas/Pendentes. Banco real inspecionado por cópia temporária: Batman Arkham Knight tem 113 Steam (90 desbloqueadas) e 113 Xbox (cache Galaxy); a UI não soma mais as duas fontes.
- Sincronização Steam solicita `l=brazilian` para estado e schema; pt-BR depende da tradução disponibilizada pelo jogo e requer nova sincronização explícita. Não foram alterados manualmente dados de conquistas nem executada sincronização remota nesta sessão.
- Estatísticas separadas em semana, ranking, plataformas/sessões e Replay de quatro capítulos (protagonista, Top 5, sagas, retrato). Replay identifica o período como todo o histórico, sem apresentar totais vitalícios como dados anuais.
- Disco filtrado ocupa toda a largura superior; barra mantém proporções reais. Temas aplicados por tokens a canvas, superfícies, bordas, foco, navegação e detalhes, inclusive transparências; paletas também selecionáveis diretamente.
- Validação: TypeScript, Biome (55 arquivos), 11 testes Vitest, `cargo fmt --all -- --check`, 35 testes `cargo test -p nexus-core --lib --offline`, `cargo clippy -p nexus-core --lib --offline -- -D warnings` e Vite build aprovados. Build mantém aviso conhecido de chunk >500 kB. Conferência Playwright com fixtures exclusivas de teste em 1440×900 e 1280×720: posição horizontal preservada, transição intermediária real, movimento reduzido, contagem 90/113, instalação disponível sem execução, disco em largura total, mudança efetiva de tema e nenhum erro JS.
- Limites: controle físico, execução real de instalação e tradução retornada ao vivo pela Steam não foram testados. Alterações pré-existentes em `Cargo.lock` e `GameGrid.tsx` foram preservadas.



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

### Ajustes após revisão dos prints — 2026-12-03

- Home do Big Picture reformulada com destaque no jogo, capas sem metadados repetidos, fileiras reais e transição vertical; posições horizontais preservadas. Franquias com altura natural e mosaico maior, sem esticamento.
- Página do jogo usa seleção explícita e navegação espacial pelo controle, independente do foco nativo da WebView; ações continuam usando os comandos existentes.
- Conquistas priorizam Steam quando há dados; sem dados Steam, mostram uma loja disponível identificada, sem somar contagens entre lojas. Nenhuma nova integração ou alteração de banco nesta revisão.
- Validação desta revisão: TypeScript, Biome (55 arquivos), 11 testes Vitest e build Vite; Playwright com fixtures em 1440×900/1280×720, incluindo D-pad/A/B via Gamepad API, foco nativo removido e preservação de rolagem. Controle físico não validado. Nenhum jogo ou instalação real executado. Aviso de bundle >500 kB permanece.

### Navegação, descrições e gerenciamento no Big Picture — 2026-12-03

- Conquistas: movimento horizontal permanece na mesma linha; prioriza o card vizinho em vez dos filtros superiores. Ranking: cima/baixo navega para a linha anterior/seguinte, preservando a coluna conforme a geometria real da grade.
- Detalhes > Gerenciar: seletor de artes reutilizado do PC com suporte ao controle. Alterações de capa atualizam biblioteca, Home, conquistas e estatísticas. Recomps/GameWave podem ser removidos com confirmação e opção de preservar histórico; nenhum arquivo de jogo é apagado.
- Emuladores & Recomps: botão Adicionar Recomp e atalho X; cadastro de título, plataforma e executável/script validado pelo backend existente. Texto e seletor de arquivos ainda usam teclado/seletor nativo.
- Descrições vazias: `fill_missing_game_description` recebe apenas UUID canônico; consulta Steam e fallback GOG por IDs/aliases existentes, sem adivinhar por título. Preserva descrições já preenchidas, limita timeout/resposta, converte HTML em texto e guarda no SQLite para uso offline. Outras lojas continuam usando os dados importados disponíveis. Corrigido preenchimento de descrições vazias na descoberta.
- Validação: TypeScript, Biome (57 arquivos), 12 testes frontend, 39 testes core, 18 testes database (1 teste real ignorado), rustfmt, Clippy core e build Vite aprovados. Playwright validou os cinco fluxos com Gamepad API e mutações simuladas; respostas reais públicas Steam (208650) e GOG (1207658924) conferidas sem alterar a biblioteca real.
- Pendente: `cargo check -p nexus-desktop` falhou no windres por espaços no caminho. Tentativa de alias temporário bloqueada pelo ambiente; revisão automática da escalada não pôde concluir por limite de uso (não foi uma decisão de insegurança). Novo IPC de descrição requer recompilar/reiniciar o backend. Controle físico e operações reais de cadastro/remoção não executados. Aviso do bundle >500 kB permanece.

- Regressão adicional corrigida: ao reativar uma camada após fechar um modal, o controle amostra os botões antes de aceitar novos comandos, impedindo que o mesmo B feche também a página por trás. Teste unitário cobre pressão ocorrida entre as amostragens; fluxos Playwright repetidos após a correção.

### Descrições complementares, teclado virtual e 10 temas — 2026-12-03

- PC e Big Picture: página do jogo > Visão geral/Sobre > **Buscar ou editar descrição**. Busca ScreenScraper, Wikipedia em português e IGDB, priorizando resultados em português. Associação ao jogo original/edição é confirmada pelo usuário; nenhum resultado por título é aplicado automaticamente. Steam/GOG continuam preenchendo descrições vazias por IDs conhecidos.
- Configurar fontes: credenciais de API exclusivamente no Windows Credential Manager; Wikipedia dispensa chave. ScreenScraper exige credenciais de desenvolvedor aprovadas; IGDB usa app Twitch. DeepL API Free traduz para pt-BR somente por ação explícita, com chave própria e identificação da tradução. Português das fontes não é necessariamente pt-BR.
- Fonte, idioma, créditos e edição manual aparecem junto à descrição. Cache SQLite e proteção de texto existente; migration aditiva `0008_description_sources.sql` testada em banco temporário, não aplicada ao banco real nesta sessão. Candidatos expiram em 24 h e só podem ser aplicados ao jogo da consulta. Sem segredos no SQLite.
- Teclado virtual do Console: A em campos de texto abre letras/acento/símbolos; direcional navega, A digita, X apaga, Y insere espaço, LB/RB move cursor, LT alterna maiúsculas, RT símbolos, Start conclui e B cancela. Herda todas as cores do tema e bloqueia comandos da camada inferior. Seletor de arquivos do Windows continua nativo.
- Cinco temas novos: Amethyst Night, Amber Arcade, Arctic Teal, Sakura Dusk e Copper Studio; total 10 no PC/Console. Alteram fundo, superfícies, bordas e destaque; escolha usa a persistência existente.
- Validação: 14 testes frontend; TypeScript/Biome; build Vite; 41 testes core + 18 database (1 real ignorado); rustfmt e Clippy core. Playwright em 1280×720 com Gamepad API simulada confirmou teclado/isolamento/tema e busca/seleção/aplicação/créditos com IPC simulado. Wikipedia consultada de verdade (Majora's Mask, 2.535 caracteres), sem alterar biblioteca. ScreenScraper/IGDB/DeepL ainda não validados com credenciais reais; controle físico não testado.
- Pendente: recompilar backend Tauri para novos comandos/migration. Check nativo segue bloqueado por windres com caminhos contendo espaços; tentativa anterior de alias temporário não autorizada pelo ambiente, e revisão automática da escalada não concluiu por limite de uso. Bundle Vite continua acima de 500 kB. Não há novo executável gerado nem encerramento de fase.

### APIs em Configurações, softwares e galeria — 2026-12-03

- Configurações PC: `APIs de descrições` junto às seções Steam/SteamGridDB. Big Picture: Configurações > APIs de descrições, com navegação e teclado virtual. Mesmos nomes de credenciais no cofre, sem migração/recadastro; IGDB primeiro, ScreenScraper/DeepL opcionais. Editor do jogo agora só busca/edita/vincula referências.
- Seletor de artes do Console: margem interna de rolagem e foco desenhado dentro do card, incluindo borda sobre a imagem; não cresce para fora do viewport. Validado com 25 artes simuladas em 1280×720.
- Softwares Steam: classificação oficial `IStoreService/GetAppList` com `include_games=false`/`include_software=true`, usando a chave Steam já configurada. Executa na sincronização Steam ou botão `Separar softwares da Steam` em Configurações. AppIDs ficam em cache para novas descobertas. Sem heurística por título e sem exclusão de jogos/arquivos/histórico.
- Biblioteca PC/Console possui filtro Softwares; jogos são a visão padrão. Softwares saem da Home, recomendações, conquistas agregadas, totais/horas/rankings/plataformas/backlog/sessões semanais e NEXUS Replay. Permanecem no armazenamento, histórico individual e exportação/backup.
- Detalhes PC/Console > Imagens e avaliações: até seis screenshots locais, ampliação inline e cache offline. Jogos vinculados Steam consultam appdetails; ISOs/Recomps/qualquer item podem selecionar o jogo original no editor IGDB e usar `Vincular imagens e avaliações`, sem sobrescrever a descrição.
- Notas identificadas: Metacritic PC quando fornecido pela Steam; crítica agregada IGDB separada e com contagem. Nunca converte a nota IGDB em Metacritic nem inventa zero quando indisponível. Referência original e data visíveis; nem todas as edições possuem nota. Referência IGDB persistida por ID e atualizada explicitamente, sem adivinhação por título.
- Segurança/cache: migration aditiva 0009 `game_media`; screenshots JPEG até 4 MiB, até seis por jogo, hosts exatos autorizados, HTTPS sem redirects, protocolo local por UUID/índice apenas. Chaves nunca em SQLite ou logs. Biblioteca real não alterada nesta rodada.
- Evidências: TypeScript/Biome (63 arquivos)/14 testes frontend/build Vite; 43 testes core + 19 database (1 real ignorado), rustfmt/Clippy core. Regressão cobre exclusão de softwares de estatísticas sem apagar sessões/armazenamento, fontes/limites de notas/cache/UUID. Playwright validou Configurações, teclado/salvar API, ação de classificação, galeria/notas e foco de artes com IPC simulado. Consultas públicas reais: Portal 2 retornou Metacritic 95; Batman Arkham Knight retornou screenshots sem Metacritic.
- Limites: classificação autenticada Steam e consulta IGDB com credenciais do usuário não executadas nesta rodada. Controle físico não validado. Novo check nativo ainda falhou em windres por espaços no caminho do cache deste ambiente; frontend/core aprovados, shell novo não validado em executável. Usuário informou ter recompilado a versão anterior; estas mudanças requerem nova recompilação. Bundle ~888 kB, aviso >500 kB permanece.

### Galerias automáticas — 2026-12-04

Galeria automática e RAWG implementados. Após recompilar, conferir uma ISO e uma Recomp usando as credenciais configuradas. Sem edição única, a página permite escolher a referência. A compilação nativa no ambiente de testes encontrou falha de windres com espaços no caminho.

### Home e logos — 2026-12-04

Etapa 1 do redesign por aba: Home. Continuar jogando → Franquias → Instalados, capas 2:3, banner e logo local, A abre e Y joga quando instalado. Em 720p e 1080p o controle simulado manteve a posição horizontal após descer, subir e voltar dos detalhes. Ao abrir a versão recompilada ou salvar a chave SteamGridDB, o novo worker busca logos estáticos ausentes. Próxima etapa após revisão da Home: página do jogo.
