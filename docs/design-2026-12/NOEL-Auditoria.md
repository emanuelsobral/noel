# N.o.e.L • Auditoria visual e plano de design

14/12/2026 · Estudo para decisão · Antes do lote 5

**Recomendação** • Começar pela hierarquia da Home e pelo acesso à Biblioteca. Manter o grafite frio, o azul, a grafia pontuada, as capas 2:3, os estojos, o leque de coleções e o Replay. Fazer das sagas o diferencial visual mais reconhecível do N.o.e.L. O monograma com dois pontos é uma opção de estudo. A marca atual continua válida.

[Abrir o caderno de telas](NOEL-Design.pdf) · [Comparar as telas no navegador](NOEL-Comparador.html)

## Escopo e método

Foram lidos AGENTS.md, PROJECT_STATE.md, ROADMAP.md, ARCHITECTURE.md, as decisões de arquitetura, DESIGN_SYSTEM.md e os componentes citados abaixo. A implementação permanece em React, TypeScript, Tailwind e Tauri. Nenhuma tela de produção foi alterada nesta auditoria.

O frontend compilado foi aberto em Chromium 160 por Playwright com uma ponte IPC simulada, sem chamar o Tauri. Foram inspecionados Início e Biblioteca em 1440 × 900 e 1280 × 720. A Home foi reproduzida também em carregamento, vazia e com erro. A amostra tem 24 títulos, três sagas e artes do cache local. Horas, lojas, conquistas, instalações, ordem e contagens são ilustrativas. O comparador usa as mesmas artes nos dois lados. A ordenação de exemplo não avalia o algoritmo de busca.

Os desenhos de Sagas, Jogo e Console são propostas estáticas. Não foram verificados em execução os diálogos, outros temas, os demais fluxos, a janela nativa, a navegação com controle físico nem o desempenho. Não usar as imagens conceituais como prova de uma correção já feita.

## Achados por impacto

Os caminhos da tabela partem de apps/desktop/src. As linhas correspondem à revisão local do lote 4.

| Prioridade e área | Evidência atual | Mudança proposta | Como verificar |
|---|---|---|---|
| Alta · Acessibilidade | pages/HomePage.tsx:428 e 454. Nos estados de erro e vazio, texto branco de 14 px sobre #4C82FF resulta em 3,53:1. | Usar texto #090B10 sobre esse azul, com 5,57:1. Testar também hover e foco em cada tema. | Reproduzir as duas telas e exigir 4,5:1 para texto comum. |
| Alta · Hierarquia | components/AppShell.tsx:387 e pages/HomePage.tsx:558. Reescanear e Continuar jogando recebem o mesmo azul sólido. | Reservar o preenchimento azul para jogar. Manter a varredura acessível em Mais → Atualizar biblioteca, com progresso visível. Quando a coleção está vazia, importar pode ser a ação principal. | No primeiro olhar o usuário encontra Jogar. Atualizar continua acessível por teclado em até duas ações. |
| Média · Espaço | components/AppShell.tsx:156 e 211. A lateral expandida usa 240 px e agrupa 14 destinos. Em 720p, Configurações fica fora da área inicial. | Testar uma barra superior com Início, Biblioteca, Conquistas, Replay e Mais. Reservar a lateral para filtros da Biblioteca. Conservar por enquanto a alternativa recolhível de 64 px para comparação. | Comparar tempo, erros e quantidade de ações até os destinos principais e secundários. |
| Média · Composição | pages/HomePage.tsx:472, 492, 512 e 561. O destaque de 380 px tem quatro etiquetas, tamanho em disco e o mesmo convite escrito duas vezes. | Mostrar logo, plataforma, tempo e última sessão. Mostrar disco, tamanho e origem na ficha. Aplicar escurecimento só onde há texto. | Com arte clara, escura, vertical ou ausente, o título e a ação continuam legíveis. |
| Média · Prioridade das fileiras | pages/HomePage.tsx:597 e 602. Com três sagas, nenhum card de Continuar jogando aparece inteiro na primeira tela de 900 px. | Testar recentes antes de sagas, sem repetir o destaque. Oferecer a ordem atual como alternativa para quem organiza por franquia. | A 720p, ao menos uma fileira completa de recentes. Sagas a uma rolagem ou pelo acesso da Biblioteca. |
| Média · Biblioteca | pages/LibraryPage.tsx:380 e 397 e components/GameGrid.tsx:43. A 1280 px o seletor de visualização quebra sozinho para outra linha. Em 1440 px o tamanho M mostra quatro colunas na amostra. | Levar instalação e favoritos à lateral. Reunir tamanho, lista, grade e painel dividido em Visualização. A proposta compacta mostra seis colunas, com capas menores. Preservar P/M/G. | Comparar quatro e seis colunas à mesma distância. Manter o tamanho confortável como preferência e identificar edições sem depender só da capa. |
| Média · Estados | pages/HomePage.tsx, bloco dashboardQuery.isLoading. O carregamento desenha quatro métricas em lugar da fileira que chega primeiro. | Usar as mesmas alturas e proporções do conteúdo esperado. Oferecer título legível e fundo neutro sem arte. | Simular resposta lenta, falha e repetição. O foco não deve saltar. |
| Média · Tipografia | index.css, bloco @theme, e pages/HomePage.tsx:236 e 244. Há rótulos de 10 px. Inter e Plus Jakarta Sans aparecem na pilha, sem fontes locais versionadas no frontend. | Validar Segoe UI Variable como base Windows. Caso seja necessária uma fonte de marca, empacotar só os pesos usados após conferir licença. Propor 14–16 px para leitura, 13 px para metadados PC, 18 px ou mais para informação essencial na TV. | Conferir fonte computada offline, DPI de 100 a 200% e nomes longos. |
| Média · Linguagem | components/AppShell.tsx:47 e 52 e components/FranchiseShelfSection.tsx:107 e 114. Wishlist, Classics e textos explicando cliques convivem com português. | Lista de desejos, Clássicos e Suas sagas. Manter Replay como nome próprio. Usar títulos e foco para comunicar interação também por controle. | Conferir menus, ajuda, atalhos e busca por nome acessível. |
| Média · Movimento | components/GameArtwork.tsx:78 e 86 e index.css:54. WebM já observa visibilidade e movimento reduzido. O foco geral tem 2 px e precisa ser verificado sobre arte variável. | Preservar a pausa do lote 4. Propor contorno externo de 4 px com separação escura na TV. Evitar revelar informação apenas no hover. | Testar foco sobre capa azul, clara e escura, movimento reduzido, ocultar e restaurar. Risco a verificar no dispositivo. |

## Como manter todos os destinos

- **Início** reúne o último jogo, recentes, sagas e coleções. Sem histórico, oferecer jogos instalados. Sem instalações, oferecer a biblioteca.
- **Biblioteca** mantém Jogos e Aplicativos, Instalados, Favoritos, Lista de desejos, Sagas, Coleções e fontes. Acesso a filtros por controle e teclado. Clássicos, Recomps, Hydra e GameWave continuam disponíveis em Fontes e em Mais.
- **Conquistas** mantém a organização por progresso e separa dados indisponíveis de 0%. **Replay** mantém sua retrospectiva. Estatísticas e Perfil Gamer continuam como página única acessível por Mais e pelo Replay.
- **Mais** dá acesso a Armazenamento, Integrações, Atualizar biblioteca e às páginas especializadas. Adicionar, Console e Configurações têm atalhos permanentes com nome acessível, dica de teclado e foco visível. O desenho mostra ícones simplificados.
- **Detalhes** preserva galeria, conquistas, DLCs, organização, lançamento e gestão de arquivos. Em ausências de dados, ocultar a métrica ou dizer que está indisponível. Não encurtar subtítulos de edições que distinguem jogos. Os títulos abreviados nas imagens são exemplos editoriais.
- **Console** preserva o mapeamento da Home de ConsoleModePage.tsx:1124, 1166 e 1189. A abre detalhes, X favorita e Y inicia um instalado. Atualizar legendas por contexto e família de controle.

## Referências e componentes

- [GOG GALAXY](https://www.gog.com/galaxy) • filtros, tags e visões salvas. Aplicação proposta na lateral contextual.
- [Playnite](https://playnite.link/) • mesma coleção para desktop e controle. Densidades e distâncias de leitura distintas.
- [Xbox para PC](https://www.xbox.com/en-US/apps/xbox-app-on-pc) • acesso a jogos instalados em lojas diferentes. O provedor é informação complementar na Home.
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/) • critérios de contraste, foco e operação por teclado. As verificações parciais não certificam conformidade.
- Reutilizar Lucide, TanStack Virtual e React Query. Preferir controles nativos e Radix para menus com foco e retorno. Reservar Motion para transições úteis. Manter ECharts nas estatísticas. Nenhuma dependência nova para a proposta.

## Plano de execução

| Lote de design | Entrega | Condição para avançar |
|---|---|---|
| D1 | Corrigir contraste, vocabulário, hierarquia da barra e densidade. Prototipar barra superior e lateral compacta. | Encontrar todos os destinos, incluindo manutenção, sem perder atalhos. |
| D2 | Home, recentes, biblioteca, filtros e estados de ausência de arte. | Ver recentes a 720p e trocar densidade preservando posição, seleção e filtros. |
| D3 | Estojos de sagas, coleções, ficha de jogo, conquistas e Replay. | Conferir nomes longos, remakes, edições, discos, galerias e progresso desconhecido. |
| D4 | Console, controle, foco, temas, movimento e telas utilitárias. | Retornar ao mesmo jogo por teclado e controle, sem perder foco. |
| 5 integrado | Validar em conjunto design, dados e desempenho dos lotes 1 a 4. | Relatório com ambiente, imagens, medições, falhas reproduzíveis e limites. |

## Lote 5 • critérios propostos

1. Congelar a base visual antes de implementar D1. Usar Playwright com relógio, fontes, imagens e dados estáveis. Comparar capturas por região. Rever toda diferença intencional e bloquear sobreposição, perda de foco ou ação inacessível.
2. Cobrir 1280 × 720, 1366 × 768, 1440 × 900, 1920 × 1080, 2560 × 1440 e ultrawide. Conferir a janela Tauri no Windows com 100%, 125%, 150% e 200% e os cinco temas. Registrar a área útil real em pixels CSS.
3. Testar sem jogos, com um jogo, com a cópia local e com 5.000 títulos sintéticos. Cobrir dados desconhecidos, arte quebrada, títulos extensos, rede indisponível, carga lenta, erro e repetição. Proteger dados pessoais nas capturas.
4. Percorrer Início → Biblioteca → jogo → voltar, sagas, busca, favoritos, coleções e Configurações por mouse, teclado e controle. Verificar leitura a distância na TV, troca Xbox/PlayStation, retorno após modal e retenção de posição.
5. Medir texto comum ≥ 4,5:1, texto grande e indicadores de controles ≥ 3:1. Verificar zoom, nomes acessíveis, contraste por tema e modo de movimento reduzido. Combinar automação com inspeção humana.
6. Comparar a mesma máquina e o mesmo banco antes e depois. Registrar mediana e p95 para abertura até interação, busca até resultados e comando até resposta. Metas de trabalho a 60 Hz de 16,67 ms por quadro, resposta abaixo de 100 ms e busca em até 150 ms incluindo a espera de 100 ms. Registrar quadros perdidos, CPU, RAM e disco em repouso, minimizado e em jogo autorizado.
7. Repetir testes Rust e frontend, validar integridade, recuperação de sessão, cancelamento e retomada de filas. Nenhum jogo real, autenticação ou alteração do banco original faz parte desta auditoria.
