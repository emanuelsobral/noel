# PERFORMANCE.md — Metas de Desempenho, Medições e Modos de Execução

**Versão:** 2.0 (Fase 0 — Baseline de Engenharia de Desempenho)

---

## 1. Metas Mensuráveis (SLOs Alvo)

> **Regra de honestidade:** Nenhuma meta abaixo é um resultado já obtido. Todas serão medidas empiricamente na máquina real a partir da Fase 1 e registradas na tabela de histórico de benchmarks antes e depois de otimizações.

| Métrica | Meta Alvo | Condição de Medição |
|---|---|---|
| **Cold Start (até biblioteca interativa)** | `≤ 3,0 s` | Banco local populado (37+ jogos reais e fixture de 5.000 jogos), SSD NVMe |
| **Warm Start (da bandeja)** | `≤ 300 ms` | Janela oculta em memória ou restauração rápida |
| **Busca local FTS5 + renderização** | `≤ 50 ms` (p95) | Dataset de 5.000 jogos no SQLite FTS5 |
| **Scroll da biblioteca (5.000+ jogos)** | `60 fps` estáveis (`< 16,6 ms/frame`) | Grade virtualizada via `@tanstack/react-virtual`, capas em cache local |
| **Descoberta incremental local (Steam)** | `≤ 500 ms` | 37 manifestos ACF em `H:` e `D:` |
| **CPU em repouso (Desktop Mode)** | `< 1%` médio | Sem sincronização ativa |
| **CPU em Game Mode** | `< 0,5%` médio | Monitoramento passivo de sessão no núcleo Rust |
| **Memória — Processo Rust (`nexus.exe`)** | `≤ 45 MB` em repouso / `≤ 35 MB` em Game Mode | Medição real via Working Set / Private Bytes |
| **Memória — Processos WebView2** | `≤ 180 MB` em Desktop Mode | Medição agregada separada de todos os subprocessos `msedgewebview2.exe` filhos |

---

## 2. Metodologia de Medição Real

A partir da Fase 1, todas as medições devem reportar **separadamente**:

1. **Processo Rust principal** (Private Bytes, Working Set, CPU %).
2. **Processos WebView2 filhos** (soma de Private Bytes, Working Set, CPU % e GPU %).
3. **Consumo total combinado** (Rust + WebView2).
4. **Tempos instrumentados via `tracing`:**
   - `startup.db_init_ms`
   - `startup.ipc_ready_ms`
   - `startup.first_render_ms`
   - `discovery.total_ms` e por provedor (`discovery.provider.<id>_ms`)
   - `query.library_search_ms`
   - `storage.scan_dir_ms`

### Tabela de Baseline (Medições Reais Coletadas)

| Data | Fase / Commit | Dataset | Descoberta Local | Busca FTS5 | Rust RAM | WebView2 RAM | Observações |
|---|---|---|---|---|---|---|---|
| `2026-11-30` | Fase 0 (`20f6878`) | N/A | *N/A* | *N/A* | *N/A* | *N/A* | Baseline documental |
| `2026-11-30` | Fase 1 (MVP) | **36 jogos Steam reais** (`H:\` + `D:\`) + **5.000 sintéticos** (Vitest) | **`937 ms`** frio / **`146 ms`** quente | **`1,32 ms`** (`1.321 µs`) | *A medir em execução UI real* | *A medir em execução UI real* | Virtualização de 5.000 itens validada (`< 120` nós DOM); build `dist/` em `10,25 s` |
| `2026-11-30` | Fase 2A | **216 descobertos → 214 jogos canônicos reais** (33 Steam + 0 Epic + 183 GOG, 2 agrupados) | **`1.345 ms`** total (Steam + Epic x64 + cópia temporária 17,9 MB GOG DB + WebCache) | **`< 2 ms`** | *A medir em execução UI real* | *A medir em execução UI real* | `214/214` capas locais (`100%` offline); modo hover `.webm` disponível para economizar GPU; build `dist/` em `6,06 s` |
| `2026-11-30` | Fase 2B | **225 descobertos → 219 canônicos na Biblioteca + 4 na aba Hydra + 2.941 ports / 223 web games no catálogo GameWave** (7 provedores reais ativos) | **`1.425 ms`** total (Steam + Epic + GOG + Hydra SQLite/pasta + Hytale + GameWave + Horizon + serialização segura de escritas SQLite WAL) | **`< 2 ms`** | *A medir em execução UI real* | *A medir em execução UI real* | `write_lock` no `NexusDatabase` eliminou contenção `SQLITE_BUSY` durante descoberta paralela (recuperando 3 registros perdidos anteriormente); build `dist/` em `8,32 s` |
| `2026-12-01` | Fase 2C | **Amazon Games completo real (`485` jogos únicos via `Entitlements.sqlite` DPAPI + `GameInstallInfo` + `ProductDetails`)** + **Hydra 4.2 LevelDB** (`1/1`) + **GameWave `library.json`** (`1/1`) | **`1.996 ms`** (485 jogos Amazon Games com unprotect DPAPI em lote + persistência SQLite) | **`< 2 ms`** | *A medir em execução UI real* | *A medir em execução UI real* | Capas oficiais `m.media-amazon.com` cacheadas em segundo plano (semáforo 6, sem travar descoberta); protocolo `nexusart://` unificado em `100 MB` com HTTP `Range`/`206`; build `dist/` em `4,55 s` |

---

## 3. Estratégias Arquiteturais de Desempenho

### 3.1. Backend Rust
- **SQLite otimizado:** WAL ativado, índices compostos em `(is_hidden, is_favorite, sort_title)`, `(provider_id, external_id)` e índice FTS5 (`games_fts`) sincronizado por triggers/repositório.
- **I/O estruturado sem scan cego:** descoberta lê apenas manifestos e chaves de registro; medição recursiva de pastas (`walkdir`) acontece exclusivamente de forma assíncrona, com cache de tamanho + `CancellationToken` na Central de Armazenamento (Fase 5).
- **Concorrência controlada:** `tokio::sync::Semaphore` limita tarefas simultâneas de disco e rede para evitar saturação de I/O durante a inicialização.
- **Cache de imagens em disco:** capas redimensionadas para resolução exata de exibição (ex.: `300x450` / `600x900` em WebP) com limite configurável de tamanho em disco e política LRU.

### 3.2. Frontend React
- **Virtualização obrigatória:** biblioteca renderiza apenas as linhas/colunas visíveis no viewport via `@tanstack/react-virtual` (suporte fluido a 5.000–20.000 jogos).
- **Consultas paginadas/enxutas:** a listagem da biblioteca recebe um DTO leve (`GameCardSummary`), carregando descrições longas, sessões, DLCs e conquistas apenas na Página Individual do Jogo.
- **Lazy loading e decoding assíncrono:** `loading="lazy"` + `decoding="async"` nas capas servidas do cache local.

---

## 4. NEXUS Game Mode e Sleep Mode (Fase 6)

O único propósito do Game Mode é **reduzir a pegada do próprio NEXUS** enquanto você joga:

| Comportamento | Desktop Mode | Game Mode (jogo ativo) | Sleep Mode (ocioso na bandeja) |
|---|---|---|---|
| Animações e transições UI | Ativas (discretas) | **Pausadas** | **Pausadas** |
| Sincronizações periódicas / downloads de arte | Ativas | **Adiadas até fim da sessão** | **Intervalo reduzido** |
| Notificações não críticas | Ativas | **Silenciadas** (exceto conquista se configurada) | **Silenciadas** |
| Janela WebView2 | Visível | **Ocultável / minimizável** (opcional) | **Oculta** |
| Monitor de sessão Rust | Baixa cadência | **Ativo (cadência leve ~2–5s, não invasivo)** | **Cadência mínima** |

**Limites estritos:** o NEXUS **nunca** altera prioridade de processos do jogo, afinidade de CPU, planos de energia, serviços do Windows ou configurações de GPU, e **nunca** faz promessas de ganho de FPS.
