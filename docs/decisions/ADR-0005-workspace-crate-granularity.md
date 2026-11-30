# ADR-0005: Granularidade Progressiva do Cargo Workspace

- **Status:** Aceita
- **Data:** 2026-11-30
- **Contexto:** A especificação lista até 14 crates conceituais (`nexus-core`, `nexus-domain`, `nexus-database`, `nexus-providers`, `nexus-discovery`, `nexus-launch`, `nexus-achievements`, `nexus-sessions`, `nexus-metadata`, `nexus-statistics`, `nexus-storage`, `nexus-security`, `nexus-notifications`, `nexus-saves`), ao mesmo tempo em que instrui explicitamente: *"Evite abstrações excessivas. A divisão física em crates deverá acompanhar necessidades reais do projeto, não apenas a quantidade de funcionalidades planejadas."*
- **Decisão:** Iniciar a Fase 1 com **4 crates de biblioteca + 1 binário Tauri**:
  - `crates/nexus-domain`: tipos canônicos, erros, capacidades, regras puras.
  - `crates/nexus-database`: SQLite/SQLx, migrations, FTS5, repositórios.
  - `crates/nexus-providers`: `ProviderRegistry`, `GameProvider` trait, adaptadores concretos (Steam e Manual na Fase 1).
  - `crates/nexus-core`: orquestração (`DiscoveryEngine`, `LaunchEngine`, logging, validação de segurança).
  - `apps/desktop/src-tauri`: shell Tauri 2 e camada IPC fina.
  Novos crates (`nexus-sessions`, `nexus-achievements`, `nexus-metadata`, `nexus-storage`, `nexus-security`, `nexus-saves`, etc.) serão extraídos fisicamente nas fases onde suas dependências e complexidade se concretizarem.
- **Consequências:**
  - **Positivas:** Zero crates vazios, compilação mais rápida na Fase 1, menor uso de espaço em `target/` (relevante dado o espaço livre em disco) e manutenção rigorosa das fronteiras de módulo.
  - **Trade-offs:** Pequena refatoração de imports ao extrair módulos para crates próprios nas Fases 3–5 (controlada por re-exports limpos).
