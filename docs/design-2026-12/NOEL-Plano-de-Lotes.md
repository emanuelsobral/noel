# N.o.e.L. • Plano de redesign por lotes

14/12/2026 · Planejamento para o NEXUS Gaming Hub · Implementação pendente

A V4 define o visual das franquias. A escolha manual do wallpaper continua disponível no PC e no modo Console. O fundo pertence à franquia e permanece o mesmo ao trocar filtros, ordenação ou capas do leque.

## Referências e sequência

- [Início V4 com capas em leque](https://chatgpt.com/library?file_id=libfile_32b2d1e9ba04819183e5d8a9702bf592&account_id=personal) e [franquia V4 com linha do tempo](https://chatgpt.com/library?file_id=libfile_c559f69552d88191b760d66368f888e7&account_id=personal) prevalecem sobre os desenhos anteriores desses componentes.
- [Filtros V3](https://chatgpt.com/library?file_id=libfile_c92013692c708191a93ebdb5f98f0392&account_id=personal) e [Console V3](https://chatgpt.com/library?file_id=libfile_ba33e8bfeb908191a8598ea6bf09d8a1&account_id=personal) orientam os demais fluxos. As quantidades e datas das prévias são exemplos.
- [Auditoria](NOEL-Auditoria.md) e [roadmap](../../ROADMAP.md) orientam o escopo. D1 a D4 são os lotes de design. O lote 5 valida o conjunto. D3 foi dividido em entregas menores para permitir revisão separada das franquias.

Antes de cada lote, revisar o estado do projeto, o código atual e os critérios do lote anterior. Confirmar a autorização da fase conforme AGENTS.md. As skills abaixo estão previstas para a execução futura. Abrir o guia de cada uma no momento indicado. Registrar indisponibilidades e a alternativa usada.

## D1 — Navegação e base visual

**Execução**

1. Registrar as telas atuais e mapear destinos, atalhos e ordem do foco. Incluir configurações, integrações e manutenção.
2. Aplicar a barra superior da V4 em AppShell. Manter rotas secundárias em Mais e preservar busca e atalhos. Definir no CSS compartilhado as cores, fontes locais, espaçamentos e estados de foco.
3. Revisar os textos em pt-BR e distinguir seleção, foco e passagem do mouse.

**Skills** — Na abertura, usar `interface-review` e `webapp-testing` para mapear fluxos e capturar a referência. Durante a construção, usar `better-layout`, `better-typography` e `better-colors`. Na revisão, aplicar `better-accessibility` e `better-writing`.

**Aceite** — Todos os destinos anteriores continuam acessíveis por teclado. A busca abre e fecha sem perder o foco de origem. Sem cortes a 1280 × 720. Contraste mínimo de 4,5:1 no texto comum e 3:1 em texto grande e indicadores de controles.

## D2 — Início, Biblioteca e filtros

**Execução**

1. Ajustar HomePage para apresentar destaque, Continuar jogando, Suas franquias e Minhas coleções. Reservar a área dos cards V4 para D3. Sem histórico, oferecer instalados ou acesso à Biblioteca.
2. Em LibraryPage e GameGrid, reunir filtros, densidade P/M/G e modos de visualização. Preservar Jogos e Aplicativos, favoritos, instalação e coleções. Manter a virtualização.
3. Ajustar carregamento, erro, repetição, ausência de resultados e arte indisponível. Preservar filtros, seleção e rolagem ao entrar em um jogo e voltar.

**Skills** — Antes de editar, usar `prototype` para comparar densidades. Na implementação, aplicar `frontend-design` e `vercel-react-best-practices`. Ao concluir, usar `break-ui` para testar títulos extensos, falhas de arte e listas vazias.

**Aceite** — Uma fileira completa de recentes cabe a 720p quando há histórico. A barra de filtros não quebra isoladamente. Trocar a densidade e retornar da ficha mantém o jogo localizado. O estado de carregamento ocupa o espaço do conteúdo esperado.

## D3 — Franquias, coleções e detalhes

### D3.1 — Leque e wallpaper por franquia

**Execução**

- Compor cada card em camadas separadas de fundo, contraste, leque, nome e contagem. Usar até três capas distintas, com a principal à frente e as demais abertas em ângulos diferentes. Reservar espaço para o título. Com duas capas, mostrar duas. Com uma ou nenhuma, conservar o agrupamento pelo nome e pela contagem real.
- Manter o botão **Fundo da franquia** no cabeçalho do PC e o atalho **X** no Console. Reutilizar o seletor de ConsoleFranchiseBgModal e a lógica de franchiseBackground.ts. Conferir a atualização de FranchiseShelfSection, ConsoleCards, ConsoleModePage e do cabeçalho da saga.
- Preservar a chave `nexus.franchiseBackgrounds`, o identificador `shelf.id`, as escolhas `game`, `local` com revisão e `url`, e o evento `nexus:franchise-bg-change`. Manter a seleção por jogo, arquivo local, SteamGridDB e retorno ao padrão automático. Não redefinir preferências durante a atualização.
- Se a imagem falhar, usar temporariamente a melhor arte disponível ou fundo neutro. Manter a escolha salva para a próxima tentativa. Em caso de falha ao salvar, informar o usuário. O leque permanece independente da imagem escolhida.

**Skills** — Usar `prototype` para testar ângulos e nomes longos. Aplicar `better-layout` e `better-interface` ao montar o card e o seletor. Usar `webapp-testing` para validar a persistência e `better-accessibility` para revisar o foco no modal.

**Testes obrigatórios de aceite**

| Cenário | Resultado esperado |
|---|---|
| Abrir uma cópia de perfil com preferências anteriores | Cada fundo reaparece na franquia correta, sem precisar escolhê-lo de novo. |
| Selecionar cada uma das três fontes, alternar PC e Console e reiniciar | Card e cabeçalho exibem a mesma escolha. O fundo persiste após reiniciar. |
| Substituir um arquivo local mantendo a chave | A nova revisão aparece sem imagem antiga em cache. |
| Cancelar, alterar um filtro ou mudar a ordem da linha do tempo | A preferência permanece intacta. O foco volta ao controle de origem ao fechar o seletor. |
| Restaurar o padrão de A após personalizar A e B | Só A volta à seleção automática. B mantém seu wallpaper. |
| Simular rede indisponível ou arte ausente | A tela continua legível. Recuperada a origem, a preferência volta a ser usada. |
| Exibir Metal Gear Solid, Grand Theft Auto e uma saga com dois jogos | Títulos e contagens ficam livres de sobreposição. Nenhuma capa é duplicada para preencher o leque. |

### D3.2 — Divisões e linha do tempo

**Execução**

1. Exibir Todos, Série principal, Clássicos, Remakes e remasters e Spin-offs com contadores. Manter Emuladores separado como filtro de plataforma, combinável com a categoria. Contar jogos únicos, sem somar categorias sobrepostas.
2. Usar azul na série principal, âmbar nos clássicos, verde nos remakes e lilás nos spin-offs. Repetir a cor no ano e no marcador, sempre com rótulo textual. Destacar a seleção também por contorno.
3. Centralizar ano, marcador, capa e título. Ordenar por lançamento, com desempate estável e datas desconhecidas ao fim em “Sem data”. Preservar as demais ordenações já existentes. Permitir navegação horizontal por setas, teclado e controle.
4. Conferir os metadados disponíveis antes de classificar. Manter originais e remakes separados. Agrupar discos da mesma edição sem misturar regiões ou versões distintas. Registrar lacunas de dados para decisão antes de ampliar o backend.

**Skills** — Usar `better-ui` e `better-colors` na hierarquia das categorias. Aplicar `better-motion` ao deslocamento da faixa e `break-ui` na revisão de casos extremos.

**Aceite** — Conferir Resident Evil 2 original e remake, dois lançamentos do mesmo ano, um jogo sem data e Metal Gear Solid com dois discos. Ao filtrar, os contadores correspondem aos jogos elegíveis. Ao voltar da ficha, restaurar filtro, posição e foco. Toda categoria pode ser identificada sem cor.

### D3.3 — Coleções, ficha, conquistas e Replay

**Execução** — Preservar o leque de coleções pessoais e abrir a coleção selecionada. Revisar ficha, edições, plataforma, galeria 16:9 e DLCs. Manter Estatísticas e Perfil Gamer na mesma página. Conferir rolagem, conquistas, Replay e capas completas no Hall da Fama.

**Skills** — Usar `frontend-design` e `better-typography` na composição. Aplicar `interface-review` e `webapp-testing` ao revisar navegação, galeria e retorno.

**Aceite** — Coleções abrem com o filtro correto. Edições permanecem identificáveis. Progresso desconhecido aparece como indisponível, nunca como 0%. Fechar a galeria devolve o foco ao item selecionado.

## D4 — Console, temas e telas utilitárias

**Execução** — Ajustar leitura a distância, foco sobre artes claras e escuras e indicação dos botões Xbox e PlayStation. Rever modais, Configurações, Armazenamento, Integrações, Clássicos e Lista de desejos. Respeitar movimento reduzido e manter a suspensão de vídeos e da leitura do controle quando aplicável.

**Skills** — Aplicar `better-accessibility` no mapa de foco, `better-motion` na transição entre telas e `animation-performance` e `review-animations` na medição e revisão final.

**Aceite** — Percorrer Início → franquia → trocar fundo → jogo → voltar usando apenas controle. Repetir por teclado. Verificar retorno ao mesmo item, ausência de foco preso, legibilidade em TV e funcionamento com animações reduzidas. Registrar separadamente o que foi testado em dispositivo físico.

## Lote 5 — Regressão integrada e desempenho

**Execução** — Comparar capturas antes e depois com dados estáveis em 1280 × 720, 1600 × 900 e 1920 × 1080. Verificar escala do Windows de 100% a 200%. Testar uma cópia do perfil e uma biblioteca sintética de 5.000 jogos. Repetir os cenários de wallpaper em WebView2. Validar integridade, recuperação de sessão e retomada de filas sem alterar o banco original.

**Skills** — Usar `webapp-testing` para regressões de navegador, `interface-review` e `better-accessibility` para inspeção final e `animation-performance` para investigar quadros perdidos. Usar `rust-best-practices` somente se uma correção exigir Rust. Testes no navegador não substituem a validação nativa.

**Aceite** — Registrar mediana e p95 na mesma máquina para abertura, busca e resposta aos comandos. Comparar CPU, RAM, disco e quadros perdidos. Metas de referência de 16,67 ms por quadro a 60 Hz, resposta abaixo de 100 ms e busca em até 150 ms. Documentar desvios e bloquear a entrega se houver perda de preferências, ações inacessíveis ou regressões críticas.

## Fechamento de cada lote

- Entregar capturas comparáveis, lista de arquivos alterados, testes executados, resultados e pendências. Separar dados de demonstração de validações reais. Pedir autorização antes de iniciar jogos reais ou autenticar contas.
- Executar os comandos abaixo antes de encerrar a fase ou PR. Registrar impedimentos sem marcar o lote como aprovado.
- Atualizar PROJECT_STATE.md, ROADMAP.md e CHANGELOG.md. Atualizar CAPABILITIES.md e INTEGRATIONS.md se houver alteração de integração. Entregar o relatório de fase previsto em AGENTS.md.

```powershell
# Na raiz
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo audit

# Em apps/desktop
pnpm exec tsc --noEmit
pnpm exec biome check .
pnpm test -- --run
pnpm build
```
