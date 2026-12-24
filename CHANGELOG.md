# CHANGELOG.md — Histórico de Alterações

## NOEL v0.1.12 — Xbox Series X|S com arte própria em Recomps — 24/12/2026

- Recomps: Xbox Series X|S agora é uma plataforma separada do Xbox One, com nome próprio e imagem de destaque das duas torres (Series X e Series S). O rótulo "64 bits" foi mantido.
- Os chips de seleção do Series reaproveitam o ícone de marca do Xbox One, porque o conjunto público de ícones não tem uma versão específica.
- Sem migração de banco. Nenhum arquivo de migração foi alterado.
- Validação: `cargo fmt` sem diferenças, clippy com `-D warnings`, 124 testes Rust aprovados (13 ignorados), 100 testes Vitest, TypeScript e Biome aprovados. Build de release com toolchain GNU. Teste isolado com cópia do banco: as 15 migrações conferem com os checksums gravados, e o app ficou ativo por 30 s. Banco real não alterado.

## NOEL v0.1.11 — Rótulo de 64 bits em Recomps — 24/12/2026

- Recomps: o cabeçalho da plataforma selecionada mostra o rótulo "64 bits" ao lado de Xbox Series S/X. A chave `xboxone` cobre Series S e Series X, que são sistemas de 64 bits.
- Documentação: runbook de release Windows (`docs/runbooks/RELEASE_WINDOWS.md`) e ADR-0007, instalador de arquivo único e distribuição Windows.
- Sem migração de banco. As migrações 0012 e 0013 seguem byte a byte iguais ao blob do Git.
- Validação: `cargo fmt` sem diferenças, clippy com `-D warnings`, 124 testes Rust aprovados (13 ignorados), 98 testes Vitest, TypeScript e Biome aprovados. Build de release com toolchain GNU. Teste isolado com cópia do banco: app ativo por 30 s, sem erro de checksum. Banco real não alterado.

## NOEL v0.1.10 — Remoção do GameWave e Xbox Series S/X em Recomps — 24/12/2026

- Removida a integração GameWave: rota e aba `/gamewave`, item de navegação, catálogo, botões de sincronização (Recomps, Biblioteca e modo Console), filtros, cores, rótulos e tipos IPC. A migração 0015 é mantida para que os vínculos já importados continuem arquivados.
- Recomps: adicionadas as opções Xbox Series S e Xbox Series X em Console / Plataforma original. No modo Console, ambas usam o ícone do Xbox One.

## NOEL v0.1.9 — Central de Franquias Console — 21/12/2026

- Home Console: até 25 franquias e card final Ver todas as franquias.
- Biblioteca Console: filtro Franquias, catálogo completo em grade virtualizada, abertura da timeline e retorno à seleção anterior por controle/teclado.
- Builds release com custom-protocol, validação de abertura nativa do Console e do instalador final, ZIP portátil, release notes e SHA-256 concluídos. Sem instalação ou publicação externa.

## NOEL v0.1.8 — Correção de inicialização — 21/12/2026

- Corrigida a tentativa de acessar localhost:1420 ao abrir a versão instalada 0.1.7. Builds release do launcher e instalador agora exigem custom-protocol para incorporar a interface.
- Script reproduzível de build e bloqueio preventivo do empacotamento sem o feature de produção.
- Executável e instalador final validados no WebView2 nativo com perfil de teste isolado. Sem nova migração de banco; Central de Franquias PC mantida.

## NOEL v0.1.7 — Central de Franquias PC — 20/12/2026

- Adicionada a Central dentro de Biblioteca, com acesso Mostrar todas da Home e reutilização da timeline existente.
- Busca por franquia ou jogo, filtros combinados, ordenação e carregamento incremental da grade sem limite de catálogo.
- Gerenciamento de franquias personalizadas, ocultação e edição de associações persistidas no SQLite, com restauração automática.
- Builds Windows x64 concluídos com empacotador de arquivo único e DLL WebView2 incluída. Testes Rust e frontend e migração em cópia da biblioteca aprovados. Auditoria, validação visual nativa e Central Console pendentes. Artefatos locais, sem publicação externa.

## NOEL v0.1.6 — 20/12/2026

- Removido o limite de 24 franquias na Home do PC e Console, preservando o ranking e os filtros de extras.
- Corrigidos os erros de lint e a formatação Rust; refinamentos da Home e navegação posteriores à v0.1.5 incluídos.
- Validação com 124 testes Rust e 89 testes frontend aprovados e 162 franquias na Home nativa em cópia da biblioteca.
- A Central de Franquias F1–F3 permanece no planejamento futuro. Auditoria de dependências e parte da validação nativa do Console permanecem pendentes.

## Manutenção técnica — 20/12/2026

Formatação Rust global normalizada e erros de lint nos testes e scripts de inicialização/compilação corrigidos. Adicionado modo de diagnóstico local exclusivo de builds debug, sem tarefas automáticas, para testar a Home com cópias do banco sem autenticação ou sincronização.

## Franquias na Home — 20/12/2026

Removido o limite fixo de 24 franquias no dashboard compartilhado pelos modos PC e Console. Todas as franquias reconhecidas permanecem acessíveis na ordem de relevância, inclusive as recém-adquiridas. As regras de agrupamento e exclusão de extras não mudaram.

## Revisão da Home e navegação · 18/12/2026

O indicador acompanha a aba ativa. A volta à página anterior tem animação própria. A Home ganhou um banner maior com ações arredondadas na base. As fileiras reservam espaço para a iluminação e para duas linhas de título.

## P6 · Ambientação dinâmica · 15/12/2026

A iluminação usa as cores das artes na Home, na Biblioteca e nas fichas. Escolha Desligada, Suave, Equilibrada ou Intensa em Aparência ou nas configurações do Console. As sagas mantêm o próprio fundo.

## P4 · Busca global · 15/12/2026

Ctrl + K abre a busca sobre a tela atual. Use > para comandos ou Ctrl + Enter para filtrar a Biblioteca. A lupa no início do Console também responde a View / Create. O histórico local guarda até oito termos e pode ser apagado.

## P3 · Início personalizável · 15/12/2026

Personalizar no início permite escolher fileiras, fixar jogos, priorizar franquias e definir o banner no PC ou o fundo de jogos no Console. RS/R3 abre o editor no Console. Restaurar padrão afeta apenas o modo atual depois de salvar.

## P2 · Microinterações e transições · 15/12/2026

A ficha no PC abre a partir do clique na capa. Páginas, abas do Console, favoritos, conquistas e ações da grade receberam transições com suporte a movimento reduzido. Escape no menu da grade devolve o foco ao botão de ações.

## P1.1 · Avisos e carregamentos · 14/12/2026

Avisos de erro, atenção e sucesso agora têm ícones próprios no Console. A ficha evita mensagens duplicadas. Modais e páginas usam os componentes comuns e respeitam a preferência por movimento reduzido nos indicadores de atividade.

## P1 · Abertura e avisos · 14/12/2026

A marca NOEL aparece em sequência na abertura. Avisos e carregamentos compartilham ícones, cores do tema e tratamento de movimento reduzido no PC e Console.

## Apresentação · Marca e instalador · 14/12/2026

Marca vetorial NOEL com o N original no PC, Console e abertura. Ícones do Windows e imagens do NSIS atualizados. Instalador Tauri animado em apps/installer/ui com suporte a movimento reduzido.

## C4 · Revisão visual · 14/12/2026

Foco destacado ao voltar à linha do tempo com mouse ou teclado. A saga volta inteira quando cabe no painel. Menus da ficha seguem o tema. Rolagem de atalhos e transições respeitam movimento reduzido. Contraste de fundo reforçado no Console.

## C3 · Temas personalizados · 14/12/2026

Temas próprios no PC e no Console. Criar a partir da paleta ativa, nomear, editar, duplicar e excluir com confirmação. Controles de fundo, painéis, superfície elevada, bordas, destaque, iluminação e arredondamento.

## C3 · Temas e personalização · 14/12/2026

Prévia compartilhada com paisagem vetorial, Jogar, estado Instalado e indicação do tema ativo. Filtros de saga seguem a paleta. Mantidos os dez IDs de tema.

## C2 · Tipografia e leitura · 14/12/2026

Escala de leitura em rem para destaques, seções, ações, texto corrido, metadados e dados numéricos. Home e grade de PC com títulos de até duas linhas. No Console, anos tabulares, colunas de saga uniformes, etiquetas maiores e rodapé adaptável.

## C1 · Cor funcional · 14/12/2026

Ações sólidas usam tinta #090B10 nas dez paletas. Hover acompanha o tema e ações pressionadas, desabilitadas e com foco têm estilos próprios. Removidos os 43 usos do azul fixo de hover nos componentes TSX.

## D4 · Console e telas utilitárias · 14/12/2026

Console com foco reforçado, filtros roláveis e atalho de fundo na saga. Prévia de temas, símbolos de controle, ordenação do armazenamento, busca nas integrações e ajustes em clássicos e na lista de desejos. Vídeos de arte respeitam visibilidade e movimento reduzido.

## D3.3 · Ficha, coleções, conquistas e Replay · 14/12/2026

Ficha com navegação entre seções, edição identificada, galeria 16:9 com foco restaurado e filtros de DLC por loja, nome e instalação. Hall da Fama com capas completas em Estatísticas e Perfil Gamer. Revisados capítulos do Replay e diálogo de conquistas.
Corrigida a navegação dupla da galeria por teclado e a exibição de 0% quando o total de conquistas é desconhecido.

## D3.2 · Complementos por plataforma e capas · 14/12/2026

Na Biblioteca, os servidores de teste, trilhas sonoras e ferramentas com um jogo principal identificável na mesma loja ficam em Plataformas e instalações → Ferramentas e complementos. O botão principal ignora as instalações auxiliares. O agrupamento é calculado sem excluir cadastros. As capas da linha do tempo, do Início e da grade usam a imagem completa sobre um fundo desfocado.
A versão de testes do Rainbow Six Siege deixa de substituir o nome e a instalação principal da Steam.

## D3.2 · Linha do tempo das franquias · 14/12/2026

Linha por lançamento com datas desconhecidas ao final e categorias com texto e cor. Emuladores pode ser combinado com a categoria. O PC permite ordenar por nome e tempo jogado e recupera a seleção ao voltar da ficha.
Mantidos o wallpaper personalizável, as subdivisões específicas das franquias e o lançamento rápido.

## D3.1 · Franquias e capas · 14/12/2026

Cartões horizontais com capas em leque e fundo personalizável por franquia no PC e no modo Console. Ajustado o preenchimento das capas e o hover no Início e na grade da Biblioteca.
Preservadas as preferências de fundo existentes. Arte padrão quando a imagem personalizada falha.

## 14/12/2026 · D2

- Início com destaque reduzido, capas verticais em Continuar jogando, franquias e coleções antes de Recém-adicionados. Sem histórico, o Início oferece instalados ou acesso à Biblioteca.
- Biblioteca com atalhos, filtros em janela, controles de visualização agrupados, carregamento adaptável e preservação da posição na grade.
- O botão + permite escolher Jogo ou Aplicativo. A edição de itens exclusivamente manuais permite corrigir a categoria. Aplicativos usam Abrir na grade e nos detalhes.
- Reorganização das regras CSS de botões e capas para eliminar os seis avisos de especificidade sem suprimir verificações.

## 14/12/2026 · D1

- A navegação do PC passou da lateral para o topo. O menu Mais reúne dez destinos e a barra mantém os acessos rápidos. Jogos fixados, sessão ativa e descoberta usam uma faixa condicional.
- Ajustes de tipografia, contraste, busca por Ctrl+K e retorno de foco com Esc. Cinco novos testes de navegação.

## 14/12/2026 · Lote 4

- Corrigido o filtro de coleção na Home. Rolagem preservada no retorno aos painéis e grades. A pesquisa aguarda uma pausa na digitação.
- Atualização individual de artes por jogo, agrupamento de notificações e remoção de consultas duplicadas ao terminar a descoberta na Home e biblioteca.
- Pausa de WebM fora da área visível e com movimento reduzido. A leitura contínua do controle respeita conexão e visibilidade da janela. Cards do Console reutilizam renderizações.
- Frações acumuladas entre leituras do monitor, proteção contra duração regressiva e encerramentos duplicados. Histórico e estatísticas são atualizados no fim da sessão.

## 14/12/2026 · Lote 3

- A abertura acompanha a resposta do painel ou da biblioteca, com limite de espera em outras rotas. A limpeza de ícones antigos e a leitura de DLCs da Epic foram adiadas.
- O monitor verifica o processo ativo por PID e horário de início. A atualização do cronômetro deixou de recarregar estatísticas e painel a cada evento.
- Filas automáticas aguardam o fim da partida entre unidades de trabalho. A sincronização periódica espera 30 minutos após a rodada anterior e respeita operações manuais em andamento.
- A galeria verifica o cache em páginas de 128 registros e preserva a checagem de elegibilidade de arquivos locais.

## Em desenvolvimento · lote 2 · 14/12/2026

- Classificação de softwares Steam por índice, persistência incremental e gravações em lote.
- Removidas as repetições de conquistas locais e de verificação de Recomps no fluxo de abertura. Conquistas idênticas mantêm o registro original.
- Nova tentativa automática de conquistas Steam com prazo por motivo e conta. A atualização manual continua disponível.
- Leitura defensiva do catálogo e da biblioteca Epic v2. Migração aditiva 0013.

## Em desenvolvimento · estabilização, lote 1 · 13/12/2026

- Protegidos os vínculos de jogos e o histórico nas limpezas automáticas. A migração 0012 mantém os vínculos atuais ativos.
- Reservada a escrita SQLite antes da leitura na mesma transação, com novas tentativas limitadas para importações idempotentes.
- Corrigida a perda do controle de cancelamento ao substituir uma operação. Integrações indica quando a descoberta ou sincronização ficou incompleta.
- Desativada a fusão automática de jogos preexistentes na abertura. A associação na importação e a fusão manual permanecem disponíveis.

## Big Picture (Etapas 7 & 9), Redesign Modo PC (1–9), Wishlist Steam/ITAD, DLCs e Otimização · 09/12/2026

- **Galeria Cinema 16:9 + Filmstrip + Lightbox:** implementada no Big Picture e no Modo PC, com imagem inteira (`object-contain`), miniaturas centralizadas e tela cheia (`92vw × 88vh`).
- **Wishlist Steam & IsThereAnyDeal (Migration `0011`):** sincronização completa da Wishlist da Steam (sem limite de 60 itens), preços em R$ pela Steam Store API, melhor oferta multi-loja e menor histórico pela IsThereAnyDeal API v2, artes editáveis do SteamGridDB e cadastro/remoção manual no PC e no Big Picture.
- **Catálogo de DLCs da Steam:** nova seção nos detalhes do jogo (PC e Big Picture) consultando DLCs oficiais da Steam Store com capas, preços em R$ e detecção local somente leitura via `appmanifest_*.acf`.
- **Redesign do Modo PC (9/9 etapas):** AppShell, Home (estojos de sagas, capas `w-56`, fileira Minhas coleções), Página do jogo (status e plataforma/console estilizados), Biblioteca (filtros recolhíveis + capas `224px`), Conquistas (galeria 2:3 + modal ao vivo), Estatísticas & Replay (4 seções + `1920px`), Armazenamento (painel do disco em largura total), Wishlist visual, Clássicos/Recomps (faixa e destaque visual de consoles) e Configurações/Integrações.
- **Otimização e limpeza:** code splitting com `React.lazy` por rota + `manualChunks` no Vite, `content-visibility: auto` e `decoding="async"` em listas grandes, `purge_cached_icons` removendo ícones em cache e remoção dos avisos de `clippy` em `game_media.rs`.

## Big Picture · etapa 6 · 05/12/2026

A aba Armazenamento do Big Picture permite alternar discos pelos gatilhos ou direcional, mostra a lista completa e guarda a seleção por unidade. [Roteiro e capturas](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 5 · 05/12/2026

Resumo semanal com participação de cada jogo no tempo registrado, ranking com navegação pelas colunas visíveis e Replay em quatro capítulos navegáveis pelo controle. [Prévia e roteiro](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 4 · 05/12/2026

Conquistas ganhou capas com progresso e seleção por filtro, acesso direto à primeira conquista e detalhes que acompanham o direcional. [Roteiro e capturas](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 8 · 05/12/2026

Emuladores e Recomps recebeu a grade responsiva com memória por filtro, cadastro e acesso à descoberta de ROMs e de ports GameWave. Build Vite, TypeScript e 32 testes passaram. [Atalhos e capturas no palácio de memórias](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Biblioteca do Big Picture · etapa 3 · 05/12/2026

Grade responsiva com catálogo completo, foco por filtro e retorno ao mesmo jogo. TypeScript, build de produção e 27 testes passaram. Prévia com 157 itens em 720p e 1080p; validação nativa com controle físico pendente. [Roteiro e capturas](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 2 da página do jogo · 04/12/2026

Home aprovada. Página do jogo implementada e em revisão, com ação principal junto ao logo e acesso direto à galeria pelo direcional. O roteiro por aba, o método de trabalho, as validações e os exemplos visuais estão no [Palácio de memórias do Big Picture](docs/big-picture/PALACIO_DE_MEMORIAS.md).

Todas as alterações relevantes do **NEXUS Gaming Hub** serão registradas neste arquivo seguindo o padrão *Keep a Changelog*.

---

## [Não lançado] — 2026-12-03

### Revisão Big Picture — 2026-12-03
- Home usa as fileiras reais completas em `ConsoleHomeRows`, com seleção e rolagem horizontal independentes por fileira; voltar de franquias preserva o ponto anterior. Transição vertical contínua por transform, sem remontar fileiras, respeitando movimento reduzido.
- Página do jogo com banner, capa, lojas, ação explícita de jogar/instalar, favoritos, visão geral, sessões e gerenciamento de status/loja padrão. Instalação reutiliza `request_install_game` nas lojas já suportadas, sem novos comandos IPC.
- Conquistas do Console priorizam dados Steam e mantêm uma fonte alternativa por jogo quando Steam está indisponível; detalhes usam somente a loja escolhida para conquistas (Steam prioritária), ícones, descrição/raridade e filtros Todas/Desbloqueadas/Pendentes. Banco real inspecionado por cópia temporária: Batman Arkham Knight tem 113 Steam (90 desbloqueadas) e 113 Xbox (cache Galaxy); a UI não soma mais as duas fontes.
- Sincronização Steam solicita `l=brazilian` para estado e schema; pt-BR depende da tradução disponibilizada pelo jogo e requer nova sincronização explícita. Não foram alterados manualmente dados de conquistas nem executada sincronização remota nesta sessão.
- Estatísticas separadas em semana, ranking, plataformas/sessões e Replay de quatro capítulos (protagonista, Top 5, sagas, retrato). Replay identifica o período como todo o histórico, sem apresentar totais vitalícios como dados anuais.
- Disco filtrado ocupa toda a largura superior; barra mantém proporções reais. Temas aplicados por tokens a canvas, superfícies, bordas, foco, navegação e detalhes, inclusive transparências; paletas também selecionáveis diretamente.
- Validação: TypeScript, Biome (55 arquivos), 11 testes Vitest, `cargo fmt --all -- --check`, 35 testes `cargo test -p nexus-core --lib --offline`, `cargo clippy -p nexus-core --lib --offline -- -D warnings` e Vite build aprovados. Build mantém aviso conhecido de chunk >500 kB. Conferência Playwright com fixtures exclusivas de teste em 1440×900 e 1280×720: posição horizontal preservada, transição intermediária real, movimento reduzido, contagem 90/113, instalação disponível sem execução, disco em largura total, mudança efetiva de tema e nenhum erro JS.
- Limites: controle físico, execução real de instalação e tradução retornada ao vivo pela Steam não foram testados. Alterações pré-existentes em `Cargo.lock` e `GameGrid.tsx` foram preservadas.

## [0.10.0-phase5-steam] — 2026-12-01

### Adicionado (Fase 5 — Organização Avançada & Experiência Steam)
- **Migration SQLite `0007_phase5_collections_tags_wishlist.sql` + Domínio (`crates/nexus-domain/src/organization.rs`) + Serviço (`crates/nexus-core/src/organization.rs`):**
  - **Coleções Manuais e Coleções Dinâmicas:** regras auto-atualizáveis estilo Steam (`provider_ids`, `installed_only`, `favorites_only`, `backlog_statuses`, `volume_root`, `genre`, `tag_id`, `min/max_playtime_minutes`, `min/max_achievement_percent`) com contagem ao vivo e modelos rápidos (`CollectionModal.tsx`).
  - **Tags Personalizadas:** criação de tags coloridas, associação/remoção por jogo e filtro direto na Biblioteca.
  - **Sorteador Determinístico ("O que jogar agora?" / Steam Play Next):** algoritmo `SplitMix64` com semente reproduzível, filtros combináveis e 3 sugestões alternativas (`RandomizerModal.tsx`).
  - **Wishlist Local (`/wishlist` — `WishlistPage.tsx`):** lista de desejos offline com loja, URL segura (`openExternalUrl`), preço-alvo, prioridade e notas.
  - **Exportação & Backup Local (`SettingsPage.tsx`):** exportação JSON legível (estritamente sem credenciais/API keys/tokens) e backup online consistente do SQLite via `VACUUM INTO` com verificação de gravação.
  - **17 novos comandos IPC tipados** em `apps/desktop/src-tauri/src/lib.rs` e `apps/desktop/src/lib/ipc.ts`.
- **Biblioteca em Modo Split-View (Painel Steam — `SteamSplitView.tsx` + `LibraryPage.tsx`):**
  - 3º modo de visualização ao lado de Grade e Lista: coluna lateral virtualizada com acordeão de Coleções + lista compacta navegável por teclado (`↑`/`↓`) e painel direito ao vivo com a página do jogo.
  - **Tamanho de capas P / M / G** (`compact` / `default` / `large`) persistido em `localStorage`, selo `100%` nos cards platinados, toggle 1-clique **"Pronto para jogar"** e ordenações por **% de Conquistas** e **Recém-adicionados**.
- **Redesign estilo Steam da Página de Detalhes (`GameDetailContent.tsx` + `GameDetailPage.tsx`):**
  - Banner full-bleed com ambient glow, **Action Bar** fixa (`▶ JOGAR` verde Steam, `TEMPO DE JOGO`, `ÚLTIMA SESSÃO`, `ARMAZENAMENTO`, `CONQUISTAS`, popover `Coleções` e menu `⚙ Gerenciar`), **Vitrine de Conquistas** (últimas desbloqueadas + próxima conquista recomendada), **Tags & Coleções** na barra lateral e **Diário de Sessões do Jogo** (`list_game_play_sessions`).
- **Barra Segmentada de Armazenamento estilo Steam (`StoragePage.tsx`):** barra horizontal proporcional colorida por plataforma no topo de cada disco (`C:`, `D:`, `H:`) com legenda de uso por ecossistema.
- **Validação (2026-12-01):** `cargo fmt --check`, `cargo clippy -- -D warnings`, **`86/86`** testes Rust, `biome check` (`40` arquivos), `tsc --noEmit`, `2/2` Vitest e `vite build` aprovados.

---

## [0.9.1-phase4-classics] — 2026-12-01

### Adicionado (Aba Classics & Emuladores, Conquistas Clássicas e Melhorias da Aba Hydra)
- **Migration SQLite `0005_classics_emulators_and_pins.sql` + Domínio (`crates/nexus-domain/src/classics.rs`):** tabelas `emulators`, `rom_folders`, `save_backups` e coluna `games.is_pinned`; novas origens de conquistas `RetroAchievements` e `EmulatorLocal` (`Emulador (Local)`).
- **Aba Separada `Classics & Emuladores` (`/classics` — `ClassicsPage.tsx` + `crates/nexus-core/src/classics.rs`):**
  - **Emuladores:** detecção automática local de **Dolphin**, **shadPS4**, **PCSX2**, **DuckStation**, **RPCS3**, **PPSSPP** e **RetroArch**, seleção de executável `.exe` validado e lançamento direto sem shell.
  - **Biblioteca & Pastas de ROMs (`GameKind::Emulated`):** cadastro de pastas locais por sistema/emulador, scanner recursivo seguro (com deduplicação `.cue`/`.bin`, limpeza de tags `(USA)`/`[!]` e busca automática de capas SteamGridDB).
  - **Recomps (Portes Nativos):** exibição integrada dos portes recompilados instalados via GameWave.
  - **Saves & Memory Cards (Backup Local):** detecção automática de pastas de saves/Memory Cards (Dolphin GC/Wii/StateSaves/GBA, shadPS4, PCSX2, DuckStation, RPCS3, PPSSPP, RetroArch) com criação de snapshots locais com timestamp em pasta padrão ou pasta escolhida (ex.: OneDrive/Google Drive).
  - **RetroAchievements (API oficial, opt-in) & Troféus Locais (`shadPS4` / `RPCS3`):** credenciais RetroAchievements salvas exclusivamente no Windows Credential Manager, sincronização via `API_GetUserCompletionProgress` / `API_GetGameInfoAndUserProgress` (com badges oficiais e modo Hardcore) e parser XML puro em Rust para `TROP.XML` / `TROPCONF.SFM`, integrados à Central de Conquistas (`/achievements`) com filtro `Classics & Retro`.
- **Melhorias na Aba Hydra (`/hydra` — `HydraPage.tsx`):**
  - **Jogos fixados (Pins)** no topo da lista e faixa de acesso rápido.
  - **Scanner de pasta em lote (`scan_local_games_folder` / `import_scanned_local_games`):** prévia interativa filtrando desinstaladores/redists com edição de títulos antes de importar.
  - **Edição rápida de lançamento (`update_local_game_launch`):** alteração de executável `.exe`, argumentos, diretório de trabalho e processo monitorado direto na aba `/hydra`.
- **Validação (2026-12-01):** `cargo fmt --check`, `cargo clippy -- -D warnings`, **`73/73`** testes Rust, `biome check` (`33` arquivos), `tsc --noEmit`, `2/2` Vitest e `vite build` aprovados.

---

## [0.9.0-phase4] — 2026-12-01

### Adicionado (Fase 4 — Conquistas Universais, Monitor Passivo de Sessões e Estatísticas Apache ECharts)
- **Migration SQLite `0004_phase4_achievements_and_sessions.sql` + Domínio (`crates/nexus-domain/src/stats.rs`):** tabelas `achievements` (com chave única `(game_id, provider_id, api_key)`, raridade global, ícone bloqueado/desbloqueado e origem explícita `official_steam` / `official_galaxy_cache` / `third_party_hydra`) e `play_sessions` (com checkpoints periódicos e estados `active` / `completed` / `recovered`).
- **Central Universal de Conquistas (`crates/nexus-core/src/achievements.rs` + `AchievementsPage.tsx` + `GameAchievementsCard.tsx`):**
  - Importador offline seguro (cópia temporária somente leitura) de `%PROGRAMDATA%\GOG.com\Galaxy\storage\galaxy-2.0.db` (`Achievements`, `UserAchievements`, `LocalizedAchievements`) cobrindo GOG, Xbox, EA, Steam e Ubisoft sem travar nem modificar o banco do cliente.
  - Sincronização oficial via **Steam Web API** (`ISteamUserStats/GetPlayerAchievements/v1`, `GetSchemaForGame/v2`, `GetGlobalAchievementPercentagesForApp/v2`) utilizando a chave armazenada no Windows Credential Manager, tanto globalmente quanto sob demanda na página do jogo.
  - Regra estrita de honestidade: `completion_percent` é `None` quando `total_count == 0` (**nunca exibe 0% falso** para jogos sem suporte ou não sincronizados).
- **Monitor Passivo de Sessões em Rust (`crates/nexus-core/src/sessions.rs`):**
  - 100% passivo via `sysinfo` (`#![forbid(unsafe_code)]`, zero injeção de DLL, zero hooks, zero leitura de memória, zero modificação de prioridade/afinidade — 100% compatível com anticheats).
  - Correlação por `monitor_process_name` e prefixo mais longo do diretório de instalação normalizado, ignorando bootstrappers de launchers (`steam.exe`, `EADesktop.exe`, `UbisoftConnect.exe`, `Battle.net.exe`, `GalaxyClient.exe`, `EpicGamesLauncher.exe`, crash handlers e anticheats), com proteção contra reuso de PID (`start_time`), guarda contra suspensão/hibernação do Windows (`compute_safe_tick_delta`), checkpoints a cada 60s, recuperação automática de sessões órfãs no boot e badge ao vivo **"Jogando: <Jogo>"** no cabeçalho via `nexus://session-updated`.
- **Reconciliação Honesta de Horas Jogadas (`repository.rs`):** `recalculate_game_playtime_tx` combina `playtime_snapshots` oficiais e `play_sessions` pós-snapshot com `max(official + post_snapshot_nexus, total_nexus)` garantindo **zero dupla contagem**.
- **Estatísticas Visuais e Perfil Gamer (`/statistics` + `EChartCanvas.tsx`):** integração com **Apache ECharts (`echarts`)** em tema escuro com KPIs, **Top 10 jogos mais jogados**, **Jogos por plataforma**, **Distribuição do Backlog**, banner de sessão ativa e histórico de sessões recentes.
- **Validação Real (2026-12-01):** `cargo fmt --check`, `cargo clippy -- -D warnings`, `65/65` testes Rust, `integration_phase4` real importando **`8.579` conquistas reais** em **`141` jogos** (`179` desbloqueadas, `35` raras `<= 10%`) e calculando estatísticas reais de `1.225` jogos ativos (`168,9h`), `biome check` (`32` arquivos, 0 warnings), `tsc --noEmit`, `2/2` Vitest e `vite build` aprovados.

---

## [0.8.0-phase3] — 2026-12-01

### Adicionado (Fase 3 — Contas Conectadas, OAuth 2.0 + PKCE e Sync Manager)
- **Migration SQLite `0003_phase3_accounts_and_sync.sql` + Domínio (`nexus-domain/src/auth.rs`):** tabelas `accounts` (armazenando apenas `credential_ref` opaco, zero segredos no banco) e `sync_runs` (histórico auditável de execuções do Sync Manager); reflexo dinâmico dos 5 estados ortogonais em `ProviderStatusView.auth_status`.
- **Motor OAuth 2.0 + PKCE (`S256` RFC 7636), Steam OpenID 2.0 e Cofre Windows Credential Manager (`crates/nexus-core/src/auth.rs`):**
  - Geração criptográfica PKCE `S256` (validada com vetor oficial RFC 7636 Apêndice B) e `state` CSRF.
  - Servidor de callback loopback efêmero (`127.0.0.1:0`) com validação estrita de rota `/callback`, `state`, timeout, cancelamento e resposta HTML com CSP `default-src 'none'`.
  - **Steam OpenID 2.0:** login no navegador padrão + verificação server-to-server (`check_authentication` → `is_valid:true`) + extração de `SteamID64` + resolução de persona/avatar quando Steam Web API estiver configurada.
  - **GOG OAuth 2.0 + PKCE:** autorização no navegador padrão, troca de `authorization_code`, renovação automática de `refresh_token` e armazenamento exclusivo no Windows Credential Manager (`com.nexus.gaminghub.gog`).
  - Desconexão segura removendo conta do SQLite e credenciais do Windows Credential Manager sem perder jogos nem notas/favoritos.
- **Sync Manager (`crates/nexus-core/src/sync.rs`):** orquestrador com concorrência global limitada (`Semaphore(3)`), trava por provedor, backoff exponencial com jitter e respeito a `Retry-After` (HTTP `429`/`5xx`), parada imediata em `401`/`403` (marcando conta como `expired`), cancelamento limpo via `CancellationToken`, sincronização unificada Steam Web API + GOG OAuth + descoberta local e emissão de eventos `nexus://sync-progress` / `nexus://sync-completed`.
- **Central de Integrações Completa (`apps/desktop/src/pages/IntegrationsPage.tsx` + `src-tauri/src/lib.rs`):** 10 novos comandos IPC tipados, seção dedicada de contas conectadas (Steam OpenID/Web API e GOG OAuth), selos de 5 estados em cada provedor, ação **Sincronizar contas** e tabela de histórico recente do Sync Manager.
- **Validação (2026-12-01):** `cargo fmt --check`, `cargo clippy -- -D warnings`, `54/54` testes Rust, `biome check` (`28` arquivos, 0 warnings), `tsc --noEmit`, `2/2` Vitest e `vite build` aprovados.

---

## [0.7.1-phase2f] — 2026-12-01

### Melhorado (Xbox / Microsoft Store — Separação Adquiridos vs Histórico Game Pass)
- **Leitura Somente Leitura do `AsyncCache.db` do Xbox App (`crates/nexus-providers/src/xbox/mod.rs`):** cópia temporária segura de `%LOCALAPPDATA%\Packages\Microsoft.GamingApp_8wekyb3d8bbwe\LocalState\AsyncCache.db` lendo exclusivamente os escopos não sensíveis `entitlement_data` e `product_summary`, filtrando DLCs (`productKind != "GAME"`) e deduplicando bundles redundantes por `XBOXTITLEID`.
- **Separação Estrita `OwnedPermanent` vs `FormerSubscription` (`nexus-domain` + `nexus-database` + `LibraryPage.tsx`):** novo tipo `EntitlementType::FormerSubscription`, filtro `former_subscription_only` em `LibraryFilter` e exclusão automática de ex-Game Pass da biblioteca principal, da Home e dos contadores de provedores. Adicionado botão/filtro **"Histórico Game Pass"** na Biblioteca e selos âmbar `Ex-Game Pass` / `Jogado no Game Pass (não adquirido)` nos cards e na página de detalhes.
- **Capas e Banners Oficiais Microsoft Store (`validation.rs` + `artwork.rs`):** validador `validate_xbox_artwork_url` (`store-images.s-microsoft.com`) e `auto_fill_xbox_official_covers()` em segundo plano para jogos Xbox adquiridos.
- **Reconciliação Automática de Jogos Desinstalados (`repository.rs` + `discovery.rs` + `App.tsx`):** `reconcile_provider_installations()` reconcilia automaticamente instalações removidas ou movidas em todos os provedores (Steam, Epic, GOG, Amazon, EA, Ubisoft, Rockstar, Battle.net, Xbox, Hydra, Hytale, GameWave e Horizon), atualizando imediatamente **Jogos instalados**, **Armazenamento** e **Detalhes do Jogo** para `Não instalado` sem perder favoritos, notas, capas ou horas — e marcando `missing_volume` se uma unidade externa estiver desconectada.
- **Validação Real (2026-12-01):** `46/46` testes Rust + `2/2` Vitest + `integration_phase2f` real confirmando **`15` jogos adquiridos Xbox** (`1` instalado + `14` adquiridos com `StoreId` e artes oficiais) estritamente separados de **`61` jogos do Histórico Game Pass** (`325 ms`, idempotência validada).

---

## [0.7.0-phase2f] — 2026-12-01

### Adicionado (Fase 2F — Xbox / Microsoft Store · Encerramento Completo da Fase 2)
- **Xbox / Microsoft Store Provider (`crates/nexus-providers/src/xbox/mod.rs`):** detecção em Rust puro via `AppModel\Repository\Packages` (`Microsoft.GamingApp` v`2701.1001.24.0`, `Microsoft.GamingServices`) e `HKLM\SOFTWARE\Microsoft\GamingServices\PackageRepository\Root`, **sem jamais tocar em ACLs/posse de `WindowsApps`**; parser XML seguro de `<Drive>:\XboxGames\*\Content\MicrosoftGame.config` + `appxmanifest.xml` (extraindo `TitleId`, `StoreId`, `AUMID`, capas locais PNG e tamanho em disco); mesclagem com a biblioteca Xbox adquirida/jogada (`xboxone_*` em `galaxy-2.0.db` quando presente, com capas `WebCache` locais e horas jogadas).
- **Lançamento WinRT AUMID e Microsoft Store (`validation.rs` + `launch.rs`):** validador estrito `validate_winrt_aumid` (`<PackageFamilyName>!<AppId>`), execução autorizada via `explorer.exe shell:AppsFolder\<AUMID>` (sem `cmd.exe`) e instalação/página oficial via `ms-windows-store://pdp/?ProductId=<StoreId>`.
- **Todos os 14 Ecossistemas Implementados:** `ProviderRegistry::with_phase2f_defaults()` agora ativa integralmente os 14 provedores da Fase 1–2F (`planned_providers()` vazio; seção de planejados ocultada automaticamente na Central de Integrações).
- **Validação Real (2026-12-01):** `45/45` testes Rust + `2/2` Vitest + `integration_phase2f` real confirmando `Microsoft.GamingApp` v`2701.1001.24.0` em `493 ms`, **`66` jogos únicos Xbox** (`1` instalado: `Minecraft Launcher` em `C:\XboxGames\Minecraft Launcher` com `WinrtAumid` `Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft`, `65` biblioteca `xboxone_*`) e idempotência total (`0` duplicatas).

---

## [0.6.0-phase2e] — 2026-12-01

### Adicionado (Fase 2E — Battle.net e Edições/Flavors)
- **Battle.net Provider (`crates/nexus-providers/src/battlenet/mod.rs`):** detecção via `Uninstall\Battle.net`, protocolo `battlenet://` e `product.db` (`v2.53.8.17986`); decodificador Protobuf em Rust puro (`#![forbid(unsafe_code)]`) para `C:\ProgramData\Battle.net\Agent\product.db`; leitura defensiva de `Battle.net.config` (exclusivamente `Games`, ignorando `SavedAccountNames`/tokens); parser de `.build.info` e `<flavor>\.flavor.info`; cálculo limitado do tamanho real em disco; agrupamento de múltiplos flavors (ex.: `wowf` + `wow`) sob um único jogo canônico sem duplicatas; lançamento via `battlenet://<product_code>`.
- **Edições/Flavors (`game_editions` + `BattleNetDetailsCard`):** persistência idempotente de `game_editions` em `NexusDatabase`, exposição de `GameEditionView` em `GameDetail` (Rust e TypeScript), badges de edição no cabeçalho e card dedicado `BattleNetDetailsCard` em `GameDetailPage.tsx` exibindo flavor, versão, branch, idioma e executável.
- **Validação Real (2026-12-01):** `43/43` testes Rust + `2/2` Vitest + `integration_phase2e` real confirmando Battle.net `v2.53.8.17986` em `15 ms`, `World of Warcraft` (`H:\Games\World of Warcraft`, `48,1 GB`), edição `wowf` (`Classic Era / Forever (_forever_)`) em `game_editions`, último acesso `2026-11-09` e `battlenet://WoW` com idempotência total (`0` duplicatas).

---

## [0.5.0-phase2d] — 2026-12-01

### Adicionado (Fase 2D — EA App, Ubisoft Connect, Rockstar Games Launcher e Dependências Cruzadas)
- **Leitor PE `VS_VERSION_INFO` em Rust Puro (`crates/nexus-providers/src/pe_version.rs`):** parser seguro (`#![forbid(unsafe_code)]`, zero FFI/processos externos) da seção `.rsrc` (`StringFileInfo`) para extrair `CompanyName`, `ProductName`, `FileDescription`, `ProductVersion` e `FileVersion` de executáveis Windows PE32/PE32+.
- **EA App Provider (`crates/nexus-providers/src/ea/mod.rs`):** detecção multi-visão (64/32-bit `EA Desktop` + `origin2://` + `Uninstall`, versão `13.735.2.6250`), parser de `.mfst` (`LocalContent`) e `__Installer\installerdata.xml`, descarte de chaves históricas sem pasta real no disco e exclusão de caminhos gerenciados pela Steam.
- **Ubisoft Connect Provider (`crates/nexus-providers/src/ubisoft/mod.rs`):** detecção via `Ubisoft\Launcher`, `uplay://` e `Uninstall\Uplay` (`172.0.13225`), descoberta de instalações diretas em `Installs` com lançamento `uplay://launch/<id>/0` sem duplicar jogos Steam.
- **Rockstar Games Launcher Provider (`crates/nexus-providers/src/rockstar/mod.rs`):** detecção multifatorial estrita exigindo `PE VersionInfo` (`Rockstar Games` / `Rockstar Games Launcher`) + fator convergente (`rockstar://`, registro ou `ProgramData`), rejeitando qualquer `Launcher.exe` genérico; `titles.dat` cifrado ignorado; `InstallFolderSteam`/`InstallFolderEpic` não duplicados.
- **Dependências Cruzadas (`crates/nexus-providers/src/dependencies.rs` + `launcher_dependencies` + `GameDetailPage.tsx`):** varredura somente leitura limitada de marcadores determinísticos (`title.rgl`, `Rockstar-Games-Launcher.exe`, `uplay_r2_loader64.dll`, `__Installer\installerdata.xml`, etc.), persistência idempotente em `launcher_dependencies`, atualização de `game_kind = 'launcher_dependent'` e exibição de badges/status (*Detectado* / *Ausente*) na página de detalhes do jogo.
- **Biblioteca Completa Offline EA App (`34` jogos) e Ubisoft Connect (`46` jogos):**
  - **Ubisoft Connect (`ubisoft/mod.rs` + `artwork.rs`):** parser protobuf/YAML nativo em Rust puro de `%LOCALAPPDATA%\Ubisoft Game Launcher\cache\configuration\configurations` descobrindo **`46` jogos base reais** (filtrando DLCs, PTS/PPS e duplicatas Steam), enriquecido com `galaxy-2.0.db` (`uplay_*`) para capas/horas offline + cache automático em segundo plano de capas/banners oficiais `ubistatic3-a.akamaihd.net` + suporte a `uplay://install/<id>`.
  - **EA App (`ea/mod.rs` + `galaxy_cache.rs`):** leitura compartilhada somente leitura de `origin_*` em `galaxy-2.0.db` (quando presente) descobrindo **`34` jogos EA únicos** (`@steam` filtrados) com capas/banners/ícones `WebCache` offline, horas jogadas e mesclagem sem duplicatas com instalações locais no disco + `origin2://game/launch?offerIds=<id>`.
- **Validação Real (2026-12-01):** `42/42` testes Rust + `2/2` Vitest + `integration_phase2d` real confirmando `ea` (`13.735.2.6250`, **`34` jogos**, `419 ms`), `ubisoft` (`172.0.13225`, **`46` jogos**, `415 ms`), `rockstar` (`1.0.106.2879` via PE `VersionInfo`, `1 ms`), `Tom Clancy's The Division 2 → ubisoft` e `GTA: San Andreas - The Definitive Edition → rockstar` com `0` duplicatas e `0` falsos positivos.

---

## [0.4.0-phase2c] — 2026-12-01

### Adicionado (Fase 2C — Amazon Games + Melhorias pós-2B)
- **Amazon Games Provider (`crates/nexus-providers/src/amazon/mod.rs`):** detecção via protocolo `amazon-games://`, `Amazon Games.exe` e `%LOCALAPPDATA%\Amazon Games\Data\Games\Sql`. Leitura em cópia temporária somente leitura de `GameInstallInfo.sqlite` (`Installed` + validação de pasta existente), `GameInstallMetadataInfo.sqlite` (`LastPlayed` filtrando sentinela `0001-01-01`) e `ProductDetails.sqlite` (descrição localizada `pt-BR`, estúdio, publicadora, gêneros, data e filtro de `ProductLine` nativo `Sonic:Game`). Estritamente ignora `secure.sqlite` e o cache cifrado DPAPI `Entitlements.sqlite`. Lançamento oficial via `amazon-games://play/<product_id>` + preenchimento automático de capa SteamGridDB.
- **Protocolo `nexusart://` 100 MB + HTTP `Range`/`206` (`apps/desktop/src-tauri/src/lib.rs`):** unificado o limite de arte em `MAX_ARTWORK_BYTES` (`100 MB`) entre `nexus-domain`, `nexus-core` e o protocolo `nexusart://`, com suporte a `Accept-Ranges: bytes` e `206 Partial Content` para reprodução fluida de artes animadas `.webm` acima de 25 MB.
- **Melhorias entregues pós-2B (`79b3929`, `8d55ac7`, `5610e3e`, `a37532a`):** leitor LevelDB/Snappy em Rust puro para **Hydra 4.2** (`%APPDATA%\hydralauncher\hydra-db`) + limpeza de registros obsoletos, descoberta de ports instalados do **GameWave** via `library.json` (pastas hash) + capas `2:3` no catálogo, e preenchimento automático dos primeiros resultados do SteamGridDB para Hydra, GameWave e Amazon.
- **Validação Real (2026-12-01):** `34/34` testes Rust + `2/2` Vitest + `integration_phase2c` confirmando Amazon Games detectado em `46 ms` com `Warhammer 40,000: Space Marine` (`Uninstalled`, metadados `pt-BR` completos, `err=None`).

---

## [0.3.0-phase2b] — 2026-11-30

### Adicionado (Fase 2B — Descoberta Local Especializada + Abas Dedicadas Hydra & GameWave)
- **Hydra Launcher Provider (`crates/nexus-providers/src/hydra/mod.rs`) e Aba Dedicada `/hydra` (`HydraPage.tsx`):** detecção via Registro Uninstall/executável/`%APPDATA%\hydra\hydra.db`; cópia temporária somente leitura de `hydra.db` (SQLite 3) lendo exclusivamente `user_preferences.downloadsPath` e registros ativos (`isDeleted = 0`) da tabela `game`, com inferência dinâmica da pasta raiz local a partir de `executablePath` (sem caminhos hardcoded) e parsing de `playTimeInMilliseconds` (`f64`/`i64`). Estrito limite ético: marca `EntitlementType::LocalUnmanaged`, ignora completamente fontes de download/magnets/repacks/tokens e mantém todos os jogos isolados na aba dedicada **Hydra**.
- **GameWave Provider (`crates/nexus-providers/src/gamewave/mod.rs`) e Aba Dedicada `/gamewave` (`GameWavePage.tsx`):** detecção de `GameWave.exe`, `preferences.json`, `catalog.json` (`apps`: **2.941 ports ativos** de 2.943) e `webgames-cache.json` (`games`: **223 jogos web ativos** de 237). Separação estrita comprovada pelo **teste de regressão #4**: itens de catálogo **jamais** são importados como instalados ou adquiridos; apenas pastas reais em `gamesFolder` com executável `.exe` válido entram como instalados. Jogos web abrem sua `playUrl` (`https://` validada via `open_external_url`) **exclusivamente no navegador padrão externo do Windows** — nunca na WebView privilegiada do Tauri.
- **Hytale Launcher Provider (`crates/nexus-providers/src/hytale/mod.rs`):** detecção de `hytale-launcher.exe` e `%APPDATA%\Hytale\patchline.json` + `HytaleClient.exe`, indexação somente leitura de mundos em `UserData\Saves` (`1` mundo real: `Chap1`) e mods em `UserData\Mods` (`45` mods reais), ignorando estritamente `.keys\*` e `account.dat`.
- **Horizon Launcher Provider (`crates/nexus-providers/src/horizon/mod.rs`):** adaptador experimental defensivo para `horizon-launcher.exe` e `%APPDATA%\horizon-launcher\instances.json` + `settings.json`, importando instâncias Minecraft e `played_secs` (`3.098 s` reais), ignorando estritamente `accounts.json` e `account-session.lock`.
- **Core Rust, SQLite WAL e IPC Tauri:**
  - Adicionado `write_lock` (`Arc<tokio::sync::Mutex<()>>`) nas transações de escrita do `NexusDatabase` eliminando contenção `SQLITE_BUSY` em upgrades `DEFERRED -> WRITE` durante descoberta concorrente de múltiplos provedores, mantendo leituras paralelas intactas.
  - Adicionados comandos IPC tipados e validados: `open_external_url` (`https://` apenas), `launch_provider_client` (apenas executável detectado e validado no banco) e `get_gamewave_catalog`, além de `LibraryFilter.exclude_providers` para isolar Hydra e GameWave da biblioteca comercial principal.
  - Sidebar em `AppShell.tsx` reorganizada com seção dedicada **Especializados** (`Hydra` `/hydra`, `GameWave` `/gamewave`).
- **Armazenamento por Unidade (`/storage`, commit `3f665d6`):** tela dedicada `StoragePage.tsx` agrupando jogos instalados por unidade (`H:\`, `D:\`), tamanho total em GB por unidade, recálculo assíncrono seguro de tamanhos ausentes, chips clicáveis de filtro por unidade na Biblioteca e badges de unidade nos cards.
- **Validação Real (2026-11-30):** `30/30` testes Rust + `2/2` Vitest + validação real combinada com **7 provedores ativos**: **`225` descobertos em `1.425 ms`** → **`219` canônicos** na Biblioteca principal (`Hytale` + `Horizon` + Steam + Epic x64 + GOG deduplicado), **`4` jogos na aba Hydra** (`1` instalado: `Mega Man 8-Bit Deathmatch`), e **`2.941` ports + `223` jogos web** na aba GameWave (`0` falsos instalados).

---

## [0.2.0-phase2a] — 2026-11-30

### Adicionado (Fase 2A — Epic Games, GOG GALAXY, Deduplicação Multiplataforma e Melhorias UX)
- **Epic Games Provider (`crates/nexus-providers/src/epic/mod.rs`):** detecção em ambas as visões do registro Windows (`KEY_WOW64_64KEY` + `KEY_WOW64_32KEY`), protocolo `com.epicgames.launcher://`, binários `Win64`/`Win32`, exclusão explícita de `Epic Online Services` (EOS), parser `.item` (filtrando DLCs e engines) + fallback `LauncherInstalled.dat`, fixture anonimizada `Bloons TD 6` e teste de regressão permanente contra o falso negativo 64-bit.
- **GOG GALAXY Provider (`crates/nexus-providers/src/gog/mod.rs`):** detecção de cliente + leitura segura em cópia temporária somente leitura de `galaxy-2.0.db` (evitando lock e erro de `-shm` em `ProgramData`), filtro estrito anti-duplicação `gog_*` (jamais importa `steam_*`, `epic_*`, `xboxone_*`, `origin_*`, `uplay_*`), extração de metadados ricos (`GamePieces`), `GameTimes`, `LastPlayedDates`, capas/banners/ícones `.webp` locais do `WebCache` e aliases multiplataforma (`allGameReleases`).
- **Banco e Motor de Deduplicação Multiplataforma (`0002_phase2a_dedup_and_playtime.sql`):** tabelas `import_conflicts`, `playtime_snapshots` e `game_external_aliases`; agrupamento automático por caminho canônico (`1.0`), aliases externos (`0.98`) e título normalizado (`0.92`); revisão manual de conflitos ambíguos; seleção de plataforma padrão e **Desagrupar** 100% reversível.
- **Steam Web API e Instalar/Desinstalar (`crates/nexus-core/src/steam_api.rs`):** sincronização opt-in via `IPlayerService/GetOwnedGames/v1` (chave no Windows Credential Manager + SteamID64 autodetectado de `config/loginusers.vdf`) trazendo jogos não instalados e snapshots oficiais de tempo jogado, além de `steam://install/<id>` e `steam://uninstall/<id>` (com modal de confirmação).
- **Edição e Exclusão de Jogos Manuais + Menu Rápido (`...`):** modal `ManualGameModal` agora edita jogos manuais existentes; remoção com confirmação explícita (sem apagar arquivos no disco); menu rápido nos cards da grade (*Personalizar artes*, *Abrir pasta*, *Ocultar*).
- **Busca em Lote SteamGridDB + Modo Hover para `.webm`:** preenchimento opt-in, cancelável e com rate limit para jogos sem capa/banner (sem sobrescrever artes existentes ou travadas) e opção nas Configurações para reproduzir vídeos `.webm` sempre ou apenas no hover.
- **Nova Tela Início (`HomePage.tsx`):** Hero 16:9 cinematográfico com logo SteamGridDB e CTA Jogar, prateleiras *Continuar jogando*, *Favoritos*, *Recém-adicionados* e resumo real de plataformas e armazenamento por disco.
- **Validação Real (2026-11-30):** `25/25` testes Rust + `2/2` Vitest + validação real combinada com **216 jogos descobertos → 214 jogos canônicos** (`33` Steam + `183` GOG, `2` agrupados multiplataforma, `214/214` capas locais offline em `1.345 ms`, Epic 64-bit detectado).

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

### Ajustes após revisão dos prints — 2026-12-03

- Home do Big Picture reformulada com destaque no jogo, capas sem metadados repetidos, fileiras reais e transição vertical; posições horizontais preservadas. Franquias com altura natural e mosaico maior, sem esticamento.
- Página do jogo usa seleção explícita e navegação espacial pelo controle, independente do foco nativo da WebView; ações continuam usando os comandos existentes.
- Conquistas priorizam Steam quando há dados; sem dados Steam, mostram uma loja disponível identificada, sem somar contagens entre lojas. Nenhuma nova integração ou alteração de banco nesta revisão.
- Validação desta revisão: TypeScript, Biome (55 arquivos), 11 testes Vitest e build Vite; Playwright com fixtures em 1440×900/1280×720, incluindo D-pad/A/B via Gamepad API, foco nativo removido e preservação de rolagem. Controle físico não validado. Nenhum jogo ou instalação real executado. Aviso de bundle >500 kB permanece.

### Big Picture — navegação e gerenciamento (2026-12-03)

- Corrigidos movimentos horizontais nas conquistas e verticais no ranking.
- Edição de artes, cadastro de Recomps e remoção confirmada disponíveis no Console, com controle.
- Descrições ausentes preenchidas sob demanda por IDs Steam/GOG já vinculados e cacheadas localmente. Ver PROJECT_STATE.md para validação e bloqueio do check nativo.

### 2026-12-03 — Descrições e personalização

- Editor de descrições PC/Console com busca ScreenScraper/Wikipedia/IGDB, seleção explícita, tradução DeepL opcional, proveniência e edição manual preservada.
- Teclado virtual por controle com acentos, símbolos, cursor, salvar/cancelar e cores do tema.
- Cinco novas paletas, totalizando dez; cache/proveniência na migration 0008.
- Evidências e limitações de validação em PROJECT_STATE.md; backend nativo ainda precisa ser recompilado.

### 2026-12-03 — Organização e mídia

- Credenciais de descrição movidas para Configurações PC/Console, preservando o cofre existente.
- Foco do seletor de artes contido no card.
- Softwares Steam separados da biblioteca de jogos e das estatísticas; histórico, armazenamento e backups preservados.
- Galeria de screenshots com cache local e referência IGDB para Recomps/ISOs; Metacritic via Steam e crítica IGDB identificados separadamente.
- Validação e pendência do shell Windows em PROJECT_STATE.md.

### Galerias automáticas — 2026-12-04

Galerias automáticas de jogos instalados e online, identificação de ISOs e Recomps pelo título original e RAWG opcional para imagens e notas.

### Home e logos — 2026-12-04

Home do Big Picture aproxima Franquias de Continuar jogando e aproveita o espaço da primeira fileira. Logos estáticos ausentes são buscados automaticamente no SteamGridDB.
