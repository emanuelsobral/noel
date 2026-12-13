# Palácio de memórias do Big Picture

## Entrada · onde estamos

**Checkpoint de 09/12/2026.** Todas as 9 etapas do Big Picture implementadas e revisadas, além do redesign completo do Modo PC (9/9 etapas), sincronização da Wishlist (Steam + IsThereAnyDeal + SteamGridDB), catálogo de DLCs da Steam e rodada de otimização (code splitting Vite + `content-visibility: auto`).

**Para retomar.** Revisar a galeria de Conquistas e o retorno à mesma capa com controle físico no executável. Em Emuladores e Recomps, ainda falta revisar o seletor de arquivos e a descoberta nas pastas de ROMs locais.

O histórico das fases, do banco e das integrações está em [PROJECT_STATE](../../PROJECT_STATE.md), [ROADMAP](../../ROADMAP.md) e [CONTINUAR_AMANHA](../../CONTINUAR_AMANHA.md).

## Sala de referências

| Exemplo guardado | O que observar |
|---|---|
| [Estudo da Home e página do jogo](exemplos/home-e-jogo-estudo.png) | Um jogo em destaque, título sobre a arte e ação principal próxima ao título. |
| [Direção aprovada da Home e galeria](exemplos/home-e-galeria-aprovadas.png) | Capas verticais, banner legível e uma prateleira inteira de imagens navegável para os lados. |
| [Estudo de menu lateral](exemplos/estudo-menu-lateral.png) | Alternativa explorada durante a comparação de layouts. |
| [Conceito dos estojos](exemplos/conceito-estojos.png) | Identidade visual da saga na caixa e capas dos jogos na frente. |
| [Home em 720p](exemplos/home-artes-1280.png) e [1080p](exemplos/home-artes-1920.png) | Capturas da interface em prévia de navegador com artes locais. |
| [Estojos implementados](exemplos/estojos-sagas.png) e [coleção pessoal](exemplos/leque-colecao.png) | A saga recebe lombada e estampa. A coleção pessoal apresenta as capas em leque livre. |

## Roteiro por tela

| Etapa | Tela | Resultado a preservar ou buscar |
|---|---|---|
| 1 · aprovada | Home | Banner e logo do jogo em foco, capas 2:3 e fileiras reais. Cada fileira lembra a posição horizontal ao subir, descer ou voltar. A abre os detalhes e Y joga quando instalado. |
| 2 · implementada, em revisão | Página do jogo | Abrir já sobre Jogar ou Instalar quando disponível. Logo ampliado sobre o cenário. Um toque para baixo leva à galeria. Engrenagem ou Y abre as configurações do jogo, e B retorna à seção anterior. |
| 3 · implementada, em revisão | Biblioteca | Filtros rápidos, grade legível à distância e retorno ao mesmo jogo. Softwares têm filtro próprio. |
| 4 · implementada, em revisão | Conquistas | Capas e ícones, obtidas e pendentes. Prioridade Steam e uma fonte alternativa quando faltar Steam. Usar tradução disponível e omitir a seção do jogo quando não houver conquistas. |
| 5 · implementada, em revisão | Estatísticas e NEXUS Replay | Leitura rápida da semana e do ranking, navegação vertical e horizontal, softwares fora dos totais. |
| 6 · implementada, em revisão | Armazenamento | O disco selecionado ocupa a largura superior. As informações abaixo acompanham a seleção. |
| 7 · implementada | Wishlist | Sincronizada com a Wishlist da Steam (`IWishlistService`), preços em R$ da Steam Store, melhores ofertas e menor histórico via IsThereAnyDeal, artes SteamGridDB editáveis e cadastro/remoção manual preservando a posição. |
| 8 · implementada, em revisão | Emuladores e Recomps | Preservar descoberta, cadastro, artes e remoção confirmada, com navegação pelo controle. GameCube e Wii separados; edição de plataforma/console disponível. |
| 9 · implementada | Configurações | Temas aplicados às superfícies, foco e teclado virtual com pré-visualização ao vivo. Todas as credenciais de provedores (SteamGridDB, Steam Web API, IsThereAnyDeal, RAWG, IGDB, ScreenScraper, DeepL) unificadas no cofre do Windows. |

![Página atual de Bloodborne em 720p com o logo ampliado](exemplos/jogo-logo-ampliado-1280.png)

[Ver captura atual em 1080p](exemplos/jogo-logo-ampliado-1920.png). Estas capturas usam o componente do aplicativo, banner, logo e screenshots do cache local de Bloodborne. Os comandos e o estado de jogo são simulados no navegador.

A ordem após a página do jogo é uma proposta de continuação. Revisar cada tela antes de avançar.

## Oficina · como trabalhamos

1. Ler o estado, o roteiro e as decisões do projeto conforme [AGENTS.md](../../AGENTS.md). Conferir o componente atual, seus atalhos e os testes antes de alterar o fluxo.
2. Reaproveitar o mesmo jogo canônico, os comandos existentes e suas regras de instalação. A apresentação vive em React; descoberta, cache e integrações vivem no núcleo Rust. Consultar o [sistema visual](../../DESIGN_SYSTEM.md) e a [arquitetura](../../ARCHITECTURE.md).
3. Usar as artes da biblioteca. O logo usa o título como alternativa. SteamGridDB complementa logos ausentes. As imagens da galeria ficam disponíveis offline para jogos instalados. ISOs e recomps usam a referência ao jogo original quando identificada.
4. Testar a partir da Home, com direcional, A/B, ombros e troca de seção. Conferir foco, retorno, falta de arte ou de dados e legibilidade a 720p e 1080p. Registrar separadamente prévia simulada, consulta real e execução nativa.
5. Salvar no repositório as referências e capturas que explicam a decisão. Ao encerrar uma etapa, atualizar este roteiro e os checkpoints com o que foi verificado.

## Oficina · onde mexer

- **Fileiras e estojos.** ConsoleHomeRows conserva os deslocamentos; ConsoleCards monta até três capas. O catálogo sagaEditions contém cores e emblemas das 167 sagas inventariadas. A Home exibe até 24 pelo ranking. IDs futuros recebem o modelo genérico.
- **Coleções pessoais.** A fileira Minhas coleções consulta os jogos da coleção; a mesma composição comporta zero, uma, duas ou três capas. O retorno conserva a seleção.
- **Página do jogo.** ConsoleGameDetailOverlay coordena loja, instalação, conquistas, sessões e gerenciamento. GameMediaGallery apresenta imagens e notas com a fonte. useConsoleFocus e useConsoleGamepad controlam a seleção e a camada ativa.

## Primeira versão da etapa 2 · 04/12/2026

Capturas anteriores à revisão do logo e das configurações em [720p](exemplos/pagina-do-jogo-1280.png) e [1080p](exemplos/pagina-do-jogo-1920.png).

A página abre com Jogar ou Instalar em foco quando a loja oferece a ação. Baixo leva à galeria, esquerda/direita troca a imagem e cima retorna à ação. B fecha a página. LB/RB troca entre as seções disponíveis; a troca de loja fica em Gerenciar para jogos presentes em mais de uma plataforma.

TypeScript, build Vite e 24 testes Vitest passaram. A prévia com controle simulado passou em 1280×720 e 1920×1080. O Biome dos arquivos tocados passou com três avisos de CSS existentes; a verificação global aponta formatação anterior em RecompsPage.tsx. Validação física e recompilação do executável ficam pendentes.

## Revisão da página do jogo · 05/12/2026

A visão geral dá mais espaço ao logo e mantém o acesso à galeria com um toque para baixo. A engrenagem ou Y abre Configurações do jogo. Nessa página ficam a atualização da galeria, a escolha de referência, a edição da descrição, a legenda do controle e as ações de gerenciamento. B retorna à seção anterior. Na visão geral a fonte acompanha a referência como texto; o botão Dados e imagens continua disponível no modo PC.

| Capturas com artes locais e controle simulado | 720p | 1080p |
|---|---|---|
| Página do jogo | [Abrir](exemplos/jogo-logo-ampliado-1280.png) | [Abrir](exemplos/jogo-logo-ampliado-1920.png) |
| Configurações do jogo | [Abrir](exemplos/configuracoes-do-jogo-1280.png) | [Abrir](exemplos/configuracoes-do-jogo-1920.png) |

## Etapa 3 · Biblioteca · 05/12/2026

A arte e o nome do jogo selecionado aparecem ao lado da grade. A quantidade de colunas acompanha a largura disponível. O direcional respeita as bordas de cada linha, inclusive quando a última está incompleta. A consulta mantém todos os resultados; a grade monta as linhas visíveis e algumas vizinhas. Cada filtro lembra o ID do jogo selecionado durante o uso do Big Picture.

Prévia da Biblioteca em [720p](exemplos/biblioteca-1280.png) e [1080p](exemplos/biblioteca-1920.png). O componente ConsoleLibraryGrid mede e exibe as linhas. ConsoleModePage mantém a seleção dos filtros e encaminha os comandos do controle.

## Barra de navegação · 05/12/2026

A barra superior mostra as oito abas na ordem percorrida por LB e RB: Início, Biblioteca, Conquistas, Estatísticas, Armazenamento, Wishlist, Emuladores & Recomps e Configurações. A aba atual recebe um sublinhado na cor do tema. Em janelas estreitas, os nomes passam para outra linha. O menu Seções continua acessível por Start.

[Captura da barra em 1280 × 720](exemplos/barra-oito-abas-720p.png).

## Botões de Xbox e PlayStation · 05/12/2026

Em **Configurações → Botões do controle**, cada confirmação alterna entre Automático, Xbox e PlayStation. A preferência fica salva localmente. O modo automático reconhece identificadores Sony e usa Xbox como padrão para controles genéricos. A escolha muda a legenda visual e os nomes acessíveis. Os atalhos seguem a posição física dos botões.

As legendas acompanham o rodapé, os filtros, os detalhes do jogo, o teclado virtual e os diálogos. Prévia com controle simulado, incluindo troca manual e reabertura: [Xbox](exemplos/legenda-xbox.png) e [PlayStation](exemplos/legenda-playstation.png).

## Etapa 8 · Emuladores e Recomps · 05/12/2026

LT/RT (L2/R2) percorre Todos, Emuladores e Recomps. A lista de recomps inclui cadastros manuais e ports nativos instalados do GameWave. A seleção é lembrada por filtro. Quando o catálogo fornece os dados, o destaque apresenta o sistema, o emulador e a quantidade de discos.

- A ou cruz abre os detalhes. As configurações do jogo incluem a troca de artes e, para uma recomp elegível, a remoção com confirmação.
- X ou quadrado abre o cadastro de recomp com teclado virtual e seletor de arquivo.
- Y ou triângulo abre Descobrir jogos. Escolher Escanear ROMs consulta as pastas configuradas. Sincronizar GameWave usa a descoberta do provedor.

[Prévia em 720p](exemplos/emuladores-recomps-1280.png) e [prévia em 1080p](exemplos/emuladores-recomps-1920.png) com artes da biblioteca local e operações simuladas.

**Proposta visual em revisão.** [Navegação por plataforma com PlayStation 2 em destaque](exemplos/conceito-plataformas-ps2.png). Conceito ilustrativo com seletor horizontal de consoles e uma prateleira de jogos da plataforma ativa.
### Artes dos consoles no Big Picture · 05/12/2026

Em Emuladores & Recomps, a prateleira é formada pelos sistemas dos jogos encontrados no filtro atual. Esquerda e direita selecionam um aparelho e atualizam imediatamente as capas. Para baixo ou confirmar entra nas capas. Para cima na primeira linha ou voltar retorna às plataformas. A posição nos jogos é lembrada por filtro e sistema enquanto a página está aberta.

O destaque usa o [tema Pixel](https://github.com/RobZombie9043/pixel-es-de) e a prateleira usa os [ícones do Zoidburg13](https://github.com/Zoidburg13/ES-DE-System-Icon-Set). Se a arte faltar, o NEXUS tenta o logo e depois exibe um controle junto ao nome. Sistemas sem identificação ficam em Outros sistemas.


## Etapa 4 · Conquistas · 05/12/2026

A galeria mostra o catálogo completo com capas, progresso do jogo em foco e a fonte das conquistas. Cada filtro lembra o jogo escolhido enquanto o Big Picture estiver aberto. A ou cruz abre a primeira conquista. LT/RT ou L2/R2 alterna entre todas, obtidas e pendentes. O detalhe acompanha o direcional. Voltar retorna à capa.

[Prévia em 720p](exemplos/conquistas-1280.png) e [prévia em 1080p](exemplos/conquistas-1920.png). Capas e contagens da biblioteca local consultada em leitura. No navegador, o controle, o IPC e os itens individuais do teste de navegação foram simulados.


## Etapa 5 · Estatísticas e NEXUS Replay

Sua semana apresenta a duração e o número de sessões dos últimos sete dias. As barras dos jogos representam a fração desse tempo. Ao abrir a aba, A ou cruz entra no Replay. Com os gatilhos, é possível alternar entre semana, ranking, plataformas e Replay.

O Replay cobre todo o histórico. Esquerda e direita mudam de capítulo. Em Jogos que marcaram, cima e baixo selecionam o jogo e A ou cruz abre os detalhes. B ou círculo retorna à semana quando o Replay está aberto. O ranking de Mais jogados segue as colunas visíveis.

| Prévia com controle e IPC simulados, capas e tempos da biblioteca local | 720p | 1080p |
|---|---|---|
| Sua semana | [Abrir](exemplos/semana-1280.png) | [Abrir](exemplos/semana-1920.png) |
| NEXUS Replay | [Abrir](exemplos/replay-1280.png) | [Abrir](exemplos/replay-1920.png) |


## Etapa 6 · Armazenamento

Ao selecionar uma unidade, o painel superior ocupa toda a largura e mostra o espaço medido nas instalações dessa unidade, dividido por plataforma. A visão de todas as unidades soma os tamanhos conhecidos. A lista inclui softwares instalados e identifica os itens sem tamanho informado.

LT/RT, L2/R2 ou esquerda/direita percorrem as unidades. Cima e baixo percorrem as instalações em ordem de tamanho, e A ou cruz abre os detalhes. Cada unidade lembra a instalação selecionada enquanto a tela está aberta.

[Prévia em 720p](exemplos/armazenamento-1280.png) e [prévia em 1080p](exemplos/armazenamento-1920.png). Validação com os dados locais de três unidades e 61 instalações em leitura, usando IPC e controle simulados. O teste de regressão também cobre a navegação após o antigo limite de 45 itens.


---

## Rebranding para N.o.e.L & Evolução v0.1.0 → v0.1.4 · 09/12/2026 – 13/12/2026

### Identidade & Marca (N.o.e.L — Núcleo Organizado de Entretenimento Local)
- Projeto renomeado visualmente para **Noel / N.o.e.L — Núcleo Organizado de Entretenimento Local**, preservando `%LOCALAPPDATA%\NEXUS` e as credenciais no Windows Credential Manager (`keyring`) para zero perda de dados.
- Novo ícone simbólico circular (**Órbita de Mundos**) aplicado no executável, barra de tarefas, bandeja e instalador (`apps/desktop/src-tauri/icons/`).
- Tela animada de abertura (`StartupSplash.tsx`).
- Repositório oficial publicado em `https://github.com/emanuelsobral/noel`.

### Epic Games Launcher v2 (`0.134.0`+ · `com.epicgames.eglv2`)
- **Detecção e biblioteca completas:** suporte prioritário à reescrita v2 via `HKCU\SOFTWARE\Epic Games\EpicGamesLauncher` e `%LOCALAPPDATA%\com.epicgames.eglv2` (`library-cache.json`, `catalog-cache.json` com desserialização resiliente a campos `null` e item-a-item, `product-art-cache.json`, `.egstore` em `defaultInstallDir`), mantendo fallback para v1 (`catcache.bin` / `.item` / `LauncherInstalled.dat`) e ignorando EOS isolado.
- **Playtime oficial da Epic 100% offline:** leitura direta de `playtime-cache.json`.
- **DLCs da Epic atualizadas para v2:** filtro automático de DLCs e seção dedicada por plataforma na página do jogo usando `catalog-cache.json` e `dlcItemList`.
- **Importação de Coleções & Favoritos da Epic v2:** botão dedicado nas Configurações lendo `collections-cache.json` e `collection-items-*.json`.
- **Artes e metadados:** auto-preenchimento de capas, banners e logos da Epic v2 com atualização imediata da interface, além de badges de **Cloud Saves (Epic)** e data de aquisição.

### Hydra Launcher 5.0 (`Hydra Neo` · `hydralauncher-native`) & Performance LevelDB
- **Suporte nativo ao Hydra 5.0:** detecção prioritária de `Hydra Neo.exe` (`%LOCALAPPDATA%\Programs\Hydra Neo`) e `%APPDATA%\hydralauncher-native\hydra-db` (biblioteca e conquistas `ThirdPartyHydra`, com fallback 4.x e SQLite legado).
- **Novos campos e metadados offline:** `installedSizeInBytes`, soma `playTimeInMilliseconds + unsyncedDeltaPlayTimeInMilliseconds`, artes customizadas e metadados em `pt-BR` via `!gameShopCache!`.
- **Poda por Index Block no leitor LevelDB (`leveldb.rs`):** pula ~99,7% dos Data Blocks (`!repacks!`) sem descomprimir Snappy — reduzindo a leitura de ~100 MB para poucos KB (< 5 ms).

### Novas Features & Polimento (PC e Big Picture)
- **Jogos Fixados na Barra Superior (`AppShell.tsx`):** pílulas de acesso rápido e Play em 1 clique no topo do modo PC usando consulta SQLite dedicada `pinned_only: true`, com ícone `1:1` sob demanda via SteamGridDB (`ArtworkPickerModal.tsx`) e sincronização imediata do pin.
- **Galeria de Capturas de Tela da Steam (`GameScreenshotsSection.tsx`):** leitura local sem hook de `<Steam>/userdata/*/760/remote/<appid>/screenshots`, servida de forma segura via `nexusart://screenshot/<game_id>/<filename>` com Lightbox em tela cheia (`←`, `→`, `Esc`).
- **Suporte a Controle e Modos de Jogo em toda a biblioteca:** detecção e badges para **Suporte a Controle**, **Single Player**, **Co-op**, **Multiplayer** e **Competitivo** (Epic v2, Hydra 5.0, Steam `appdetails` automático via `ensure_game_features` e todos os Clássicos/Emuladores), com filtros dedicados no PC e no Big Picture.
- **Visual refinado:** ícones minimalistas por loja (`ProviderIcon.tsx`), logo acima das tags no PC (`GameDetailContent.tsx`), pílulas de vidro fosco abaixo de Jogar/Favoritar no Big Picture (`ConsoleGameDetailOverlay.tsx`) e remoção de badges duplicadas em cards sem capa (`hidePlaceholderBadge`).
- **Feed de Atividade Recente:** bloco "Desde a última vez que você jogou" no Início (`HomePage.tsx`).
- **Fluidez & Estabilidade:** correção de travamento na Biblioteca do Big Picture (`ConsoleLibraryGrid.tsx` com rolagem direta `O(1)` via `scrollTop` e debounce de logo indexado por `id`), navegação horizontal fluida na Home do Big Picture (`ConsoleHomeRows.tsx`) e deduplicação automática da Ubisoft.

### Instalador Moderno Personalizado (`apps/installer` · `noel-setup`)
- Instalador standalone dark Obsidian frameless em **Rust + Tauri 2** (estilo Epic v2 / Hydra Neo), embutindo o `Noel.exe` compactado em zlib no próprio executável único (`NOEL_PAYLOAD_EXE`).
- Janela transparente (`transparent: true`, `shadow: false`, `decorations: false`, `border-radius: 16px`) eliminando bordas brancas do `WS_THICKFRAME` no Windows 11.
- Anel orbital animado ao redor da logo circular **Órbita de Mundos**, seletor de pasta com sanitização de aspas do registro (`sanitize_dir_path`), toast flutuante de erros, barra de progresso em tempo real, atalhos no Menu Iniciar / Área de Trabalho, registro em Aplicativos Instalados do Windows, modo desinstalador próprio (`--uninstall`) preservando `%LOCALAPPDATA%\NEXUS` e botão **Abrir N.o.e.L**.
