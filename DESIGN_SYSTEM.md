# DESIGN_SYSTEM.md — Identidade Visual e Experiência NEXUS

**Versão:** 2.0 (Fase 0 — Direção de Arte e Sistema de Tokens)  
**Idioma padrão:** Português do Brasil (`pt-BR`) — preparado para i18n futura.  
**Referência metodológica:** Skill `frontend-design` + Seção 28 da Especificação NEXUS v2.0.

---

## 1. Posicionamento Estético e Revisão Anti-Clichê

O NEXUS é uma **cabine de comando gamer cinematográfica e silenciosa**, não um painel administrativo SaaS nem um clone neon-RGB.

### Onde gastamos nossa ousadia (e onde mantemos disciplina)
- **Protagonismo único:** as **artes oficiais dos jogos** (capas verticais 2:3 na biblioteca e banners cinematográficos 16:9 no topo do Dashboard e da Página do Jogo) são o ponto focal visual. A interface ao redor é grafite frio, contida, precisa e tátil — como uma sala de cinema escura ou o hardware minimalista de um console moderno.
- **O que evitamos deliberadamente (critério anti-clichê):**
  - Nada de "SaaS card kit" (cartões cinzentos idênticos com sombras difusas para tudo).
  - Nada de rótulos decorativos `ALL-CAPS` espaçados acima de cada título.
  - Nada de bordas neon brilhantes, vidro borrado em excesso ou gradientes arco-íris permanentes.
  - Nada de usar fonte monospace para pequenos rótulos decorativos de UI; usar numerais tabulares (`font-variant-numeric: tabular-nums`) na própria tipografia principal para horas, GB e porcentagens.
  - Nada de micro-animações constantes em repouso: o movimento responde estritamente à ação do usuário (foco, seleção, abertura de detalhes, confirmação de lançamento) e respeita `prefers-reduced-motion` + **Game Mode**.

---

## 2. Sistema de Tokens de Cor

Paleta escura padrão baseada em grafite profundo com subtom azul-ardósia frio e contraste elevado (WCAG AA mínimo `4.5:1` para texto, `3:1` para controles):

| Token | Hex | Função |
|---|---|---|
| `--bg-canvas` | `#090B10` | Fundo principal da janela (grafite abissal frio) |
| `--bg-surface` | `#11151E` | Sidebar, barra superior, painéis laterais e superfícies primárias |
| `--bg-elevated` | `#181E2B` | Menus de contexto, popovers, diálogos e linhas em foco |
| `--border-subtle` | `#232B3D` | Divisores estruturais de 1px (informação espacial, não decoração) |
| `--text-primary` | `#EEF2FA` | Títulos, nomes de jogos e texto de leitura principal |
| `--text-secondary` | `#94A0B8` | Metadados secundários (desenvolvedora, horas, plataforma, tamanho) |
| `--accent-primary` | `#4C82FF` | Ação primária ("Jogar"), item ativo na navegação, anel de foco |
| `--accent-rare` | `#8B6BFF` | Exclusivo para conquistas raras, jogos 100% concluídos e marcos especiais |
| `--status-installed` | `#2FD187` | Indicador discreto de jogo instalado / sincronização bem-sucedida |
| `--status-warning` | `#F5B749` | Aviso de dependência ausente, disco desconectado ou dado parcial |
| `--status-danger` | `#F05D6C` | Falha de inicialização, erro crítico ou confirmação destrutiva |

---

## 3. Tipografia

### C2 · Referência implementada em 14/12/2026

A interface usa Segoe UI Variable Display para destaques e Segoe UI Variable Text para leitura, com Segoe UI e system-ui como alternativas locais. A escala de index.css é definida por função. Valores abaixo em px equivalentes com raiz de 16 px.

| Função | PC | Console |
|---|---:|---:|
| type-hero | 24–40 | 32–52, limitado pela altura disponível na Home |
| type-section | 22 | 22–28 |
| type-action | 16 | 18–20 |
| type-body | 16 | 18–20 |
| type-meta | 13 | 16–18 |
| type-data | 14 | 16–18 |

Títulos de capas podem ocupar duas linhas. Na grade virtualizada, reservar a altura do texto no cálculo da linha. Manter os números tabulares para tempo, datas e armazenamento.

### Referência inicial para comparação, anterior ao C2


Duas famílias complementares com papéis claros (carregadas localmente sem depender de CDN em runtime offline):

1. **Display / Títulos:** `Plus Jakarta Sans` (pesos `600`, `700`; tracking levemente fechado `-0.02em` em cabeçalhos de destaque). Transmite precisão moderna sem parecer genérica nem excessivamente geométrica.
2. **Interface / Corpo / Dados:** `Inter` (pesos `400`, `500`, `600`, com `font-feature-settings: "cv02", "cv03", "cv04", "tnum"`). Excelente legibilidade em escalas DPI do Windows (100%, 125%, 150%) e alinhamento numérico exato em tabelas de armazenamento e listas compactas.

### Escala Tipográfica
- **Hero / Título do Jogo (Página Individual):** `32px / 1.15` (`700`)
- **Título de Seção / Página:** `22px / 1.25` (`600`)
- **Subtítulo / Cabeçalho de Grupo:** `15px / 1.35` (`600`)
- **Corpo / Nome do Jogo em Grade:** `14px / 1.45` (`500` para títulos, `400` para descrições — largura de linha limitada a `≤ 72ch`)
- **Metadados / Captions:** `12px / 1.4` (`500` em sentence case, nunca all-caps decorativo)

---

## 4. Arquitetura de Layout (Desktop Mode)

```text
+-----------------------------------------------------------------------------+
| [≡] NEXUS   |  [🔍 Buscar jogos, estúdios, tags... (Ctrl+K)]  | [Sync] [●] |
+-------------+---------------------------------------------------------------+
| Início      |  [HERO BANNER 16:9 — Arte do último jogo / destaque]          |
| Biblioteca  |  Título do Jogo · Steam · 42,5 h · Última sessão há 2 dias    |
| Instalados  |  [ ▶ Jogar ]  [ Ver detalhes ]                                |
| ─────────── |---------------------------------------------------------------|
| Conquistas  |  Continuar jogando                                            |
| Estatísticas|  +--------+ +--------+ +--------+ +--------+ +--------+       |
| Backlog     |  |  2:3   | |  2:3   | |  2:3   | |  2:3   | |  2:3   |       |
| Coleções    |  |  Capa  | |  Capa  | |  Capa  | |  Capa  | |  Capa  |       |
| DLCs        |  +--------+ +--------+ +--------+ +--------+ +--------+       |
| Armazenam.  |                                                               |
| ─────────── |  Biblioteca (Grade virtualizada 5.000+ jogos / Lista)         |
| Integrações |  [Filtros ativos]  [Ordenar: Recentes v]  [Grade|Banner|Lista]|
| Perfil      |                                                               |
| Config.     |                                                               |
+-------------+---------------------------------------------------------------+
```

### Regras Espaciais e de Densidade
- **Sidebar recolhível:** `224px` expandida / `64px` compacta (ícones + tooltip acessível). Na Fase 1, exibe somente as rotas já funcionais (Biblioteca, Instalados, Integrações, Configurações) com indicação clara ou ocultação de módulos planejados para fases futuras — nunca telas falsas preenchidas com números inventados.
- **Alinhamento:** conteúdo sempre alinhado à esquerda; métricas numéricas em colunas alinhadas à direita com `tabular-nums`.
- **Proporções oficiais de arte:**
  - Capa vertical (Biblioteca): `2:3` (`600x900` cache alvo)
  - Banner horizontal (Hero / Grade horizontal): `16:9` ou `460x215` (header Steam) com scrim escuro suave apenas na base onde há texto.
  - Fallback visual determinístico (quando o jogo ainda não tem capa): superfície `#141925` com monograma/título tipográfico limpo e selo discreto do provedor — nunca ícone quebrado.

---

## 5. Voz, Microcopy e Estados Especiais (`pt-BR`)

- **Voz ativa e direta:** botões nomeiam a ação exata (`Jogar`, `Adicionar jogo manual`, `Reescanear bibliotecas`, `Abrir pasta do jogo`), nunca termos vagos como `Enviar` ou `Processar`.
- **Ações indisponíveis sempre explicadas:** se um jogo não está instalado, o botão primário muda para `Instalar na Steam` (se suportado) ou fica desabilitado com explicação objetiva (`Instalação via launcher original`).
- **Estados vazios orientados à ação:** ex.: *"Nenhum jogo encontrado com os filtros atuais. Limpe os filtros ou execute uma nova detecção."*
- **Estados de erro claros e não técnicos no primeiro plano:** explicam o que aconteceu, o motivo observável e a próxima ação (com detalhe técnico recolhível para diagnóstico).
- **Skeletons discretos:** usados durante a primeira carga de banco/descoberta; sem shimmer agressivo.

---

## 6. Acessibilidade e Modo Console (Planejamento Fase 6)

### Acessibilidade Obrigatória desde a Fase 1
- Navegação completa por teclado (`Tab`, setas na grade, `Enter` para abrir, `Esc` para fechar painéis, `Ctrl+K` para busca global).
- Anel de foco de alto contraste (`2px solid #4C82FF` com `2px` de offset) sempre visível em navegação por teclado (`:focus-visible`).
- Labels ARIA explícitos em controles iconográficos e regiões (`nav`, `main`, `search`, `status` com `aria-live="polite"` para progresso de descoberta/sincronização).
- Suporte integral a escala DPI do Windows (100%–200%) e `prefers-reduced-motion: reduce`.

### Diretrizes para Console Mode (Fase 6)
- Mesma árvore de dados e comandos IPC do Desktop Mode, com layout 10-foot UI (fontes escaladas `1.35x–1.5x`, overscan seguro de `48px`, foco espacial direcional controlado por XInput, barra inferior contextual mostrando mapeamento de botões `A Jogar · X Detalhes · Y Filtrar · B Voltar`).

### Central de Franquias no modo Console

A fileira de franquias da Home apresenta até 25 mosaicos, respeitando a priorização, e um último card de navegação distinto. Na Biblioteca, Franquias é um filtro LT/RT, não uma seção global; grade virtualizada com seleção direcional, A abre a timeline e B retorna à seleção.
