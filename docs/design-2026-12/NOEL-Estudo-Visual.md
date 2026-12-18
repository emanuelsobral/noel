# N.o.e.L · Cor, tipografia e temas

14 de dezembro de 2026 · Estudo após o D4 · Proposta para decisão

[Abrir o comparador local](NOEL-Cores.html)

## Direção recomendada

Manter Obsidian Blue como padrão e a família Segoe como base. O launcher já tem três elementos de identidade fortes, as capas em leque, a linha do tempo e a marca pontuada. Usar a cor para mostrar a próxima ação e a tipografia para separar níveis de informação. Deixar o impacto visual com as capas e o wallpaper escolhido pelo usuário.

Na Home, o olho deve encontrar primeiro o jogo, depois Jogar e por último a plataforma. Na Biblioteca, o contorno precisa indicar o foco mesmo numa capa branca. Na saga, as datas devem formar um eixo contínuo e legível quando a ilustração de fundo muda. Na ficha, reservar cor intensa para a ação principal e manter Gerenciar, Coleções e as abas em segundo plano.

## 1 · Contraste medido

As paletas de lib/themes.ts mudam cinco valores. A tinta e as cores de estado vêm de index.css. A tabela usa luminância relativa sRGB, com (L maior + 0,05) / (L menor + 0,05), antes do arredondamento. Em A e B o fundo é a cor de ação. Em C o texto usa a cor de ação. Em D a borda está sobre o painel.

| Tema | Ação | A · branco | B · #090B10 | C · sobre elevado | D · borda |
|---|---|---:|---:|---:|---:|
| Obsidian Blue | #4C82FF | 3,53:1 | 5,57:1 | 4,72:1 | 1,29:1 |
| Steam Slate | #66C0F4 | 2,02:1 | 9,76:1 | 7,02:1 | 1,53:1 |
| Midnight Emerald | #2FD187 | 1,98:1 | 9,93:1 | 7,95:1 | 1,48:1 |
| Crimson Forge | #F05D6C | 3,24:1 | 6,08:1 | 5,38:1 | 1,30:1 |
| OLED Pure Black | #4C82FF | 3,53:1 | 5,57:1 | 5,12:1 | 1,29:1 |
| Amethyst Night | #BF9BFF | 2,25:1 | 8,76:1 | 7,34:1 | 1,68:1 |
| Amber Arcade | #F4BE62 | 1,70:1 | 11,61:1 | 9,04:1 | 1,84:1 |
| Arctic Teal | #71D9E2 | 1,65:1 | 11,93:1 | 8,28:1 | 1,84:1 |
| Sakura Dusk | #F3A9CF | 1,84:1 | 10,67:1 | 8,09:1 | 1,79:1 |
| Copper Studio | #EAAF85 | 1,91:1 | 10,28:1 | 7,51:1 | 1,83:1 |

O projeto pede 4,5:1 para texto comum. Nenhuma das dez combinações A atende. Todas as B atendem. O azul padrão em C passa com margem pequena, portanto evitar opacidade reduzida em links. O secundário #B4BFD1 sobre elevado fica entre 7,36 e 9,74:1. Antes de clareá-lo, corrigir tamanho e opacidade.

A borda decorativa pode continuar discreta. Quando for o único sinal de um controle ou da seleção, usar um contorno específico com pelo menos 3:1 de contraste adjacente. Sobre arte, manter o par claro e escuro do D4 com separação da capa. Testar também quando o foco chega à borda da fileira.

### Papéis de cor propostos

| Papel | Regra | Onde começar |
|---|---|---|
| on-accent | #090B10 em preenchimento sólido dos dez temas atuais | GameDetailContent e GameGrid, onde ainda há bg-accent com text-white |
| accent-hover | Misturar 88% do destaque com 12% de branco e medir novamente | Substituir o azul fixo #3B71EE após revisar cada uso |
| accent-pressed | Manter a tinta e o fundo, indicar pressão por relevo interno | Jogar, instalar e confirmar |
| focus | Contorno claro com separador escuro e detalhe da paleta | Capas, filtros, abas e diálogos |
| on-art | Texto claro sobre faixa local escurecida ajustada à arte | Home, título da saga e metadados |
| status | Ícone e texto explícitos além de cor | Instalado, aviso, remoção e erro |

Midnight Emerald coincide exatamente com instalado (#2FD187) e Crimson Forge com perigo (#F05D6C). Em Crimson, usar o nome da ação e a lixeira em Remover, com confirmação separada. Em Emerald, marcar Instalado com um visto e manter o botão Jogar com seu triângulo. Preservar as cores dos símbolos PlayStation e Xbox independentemente da paleta.

## 2 · Tipografia

O guia DESIGN_SYSTEM.md especifica Plus Jakarta Sans e Inter. O frontend declara Segoe UI Variable Display e Text com fallback Segoe UI. No navegador de teste, Segoe Variable, Inter e Bahnschrift foram detectadas. Plus Jakarta Sans foi substituída. O comparador não baixa fontes.

| Alternativa | Onde testar | Decisão |
|---|---|---|
| Segoe Variable Display + Text | Todos os fluxos, incluindo ã, ç e numerais | Base recomendada por continuidade no Windows |
| Bahnschrift + Segoe | Anos das sagas, placar do Replay e títulos breves | Experimento para dar personalidade a dados e datas. Evitar em parágrafos |
| Inter | Tabelas, tempo e armazenamento | Comparar quantas linhas cabem e se os números permanecem alinhados. A instalação local não garante disponibilidade em outro PC |
| Plus Jakarta Sans + Inter | Home e títulos da ficha | Só decidir após testar os arquivos reais offline e verificar licença de distribuição |

| Uso | PC · tamanho / linha | Console · tamanho / linha | Peso |
|---|---|---|---|
| Título em destaque | 40 / 46 | 52 / 58 | 700 |
| Seção | 22 / 28 | 28 / 34 | 650 |
| Ação principal | 16 / 22 | 20 / 26 | 650 |
| Leitura | 16 / 24 | 20 / 30 | 400 |
| Plataforma, data e legenda | 13 / 18 | 18 / 24 | 500 |
| Dados tabulares | 14 / 20 | 18 / 24 | 600 |

Valores iniciais em px CSS, para converter em rem. Usar dígitos tabulares em datas, porcentagens e GB. Permitir duas linhas para títulos longos. Quando faltar espaço na TV, reduzir a quantidade de itens simultâneos antes de diminuir o texto. Manter a logo oficial do jogo quando houver arte legível.

## 3 · Organização dos temas

Preservar IDs, ordem salva pelo usuário quando houver e escolha de wallpaper. As famílias abaixo orientam comparação. Manter os dez cartões visíveis quando couberem.

- **Base escura** · Obsidian Blue para uso geral, Steam Slate para navegação com azul mais claro e OLED Pure Black para quem prefere preto puro. Distinguir OLED pelo fundo e pelas camadas na miniatura, pois o azul é idêntico ao de Obsidian.
- **Frios** · Arctic Teal e Midnight Emerald. O turquesa tem o melhor contraste com tinta escura. Evitar espalhá-lo por todas as informações secundárias.
- **Quentes** · Crimson Forge, Amber Arcade e Copper Studio. Comparar os três com a mesma capa vermelha e com o aviso de espaço insuficiente.
- **Violeta e rosa** · Amethyst Night e Sakura Dusk. Conferir a distinção entre destaque e raridade nas conquistas. Identificar raridade por texto.

A primeira expansão que vale prototipar é um modo de alto contraste independente da paleta, com foco reforçado, texto secundário opaco e fundo estável sob as legendas. Um tema claro exigiria revisar as tintas fixas e todas as sobreposições. Adiar até concluir essa separação.

## 4 · Lotes sugeridos

1. **C1 · Cor funcional.** Criar as variáveis semânticas e migrar botões na ficha, grade e Home. Medir normal, hover, pressionado e foco nas dez paletas. Meta de 4,5:1 para texto comum e 3:1 para sinais essenciais de controle.
2. **C2 · Escala de leitura.** Começar por rodapé do Console, etiquetas de plataforma e datas. Comparar 1280×720 e 1920×1080, escalas de 100%, 125% e 150%, títulos extensos e leitura em TV física.
3. **C3 · Temas.** Exibir Jogar, seleção e estado na prévia compartilhada. Alternar PC e Console, reiniciar e conferir persistência do tema, fundo da saga e símbolos.
4. **C4 · Revisão visual.** Repetir Home → saga → ficha → voltar com teclado e controle. Comparar arte clara, escura e animada, movimento reduzido, recortes e sobreposição de menus. Registrar resultados para o D5.

## Escopo e limites

Inspeção estática de 57 arquivos TSX em apps/desktop/src fora de pastas test, além de index.css, lib/themes.ts, DESIGN_SYSTEM.md e auditoria anterior. Foram encontradas 287 ocorrências de classes de 9, 10 ou 11 px e 43 referências ao hexadecimal 3B71EE. São ocorrências no código, inclusive variantes e repetições, não contagens de defeitos visíveis.

Os cálculos usam cores opacas. Não medem pixels de banners, transparências, sombras ou telas físicas. O comparador é uma amostra interativa independente do app. Nenhuma preferência ou tela do launcher foi modificada.
