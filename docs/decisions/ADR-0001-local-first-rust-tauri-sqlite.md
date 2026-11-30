# ADR-0001: Arquitetura Local-First com Rust, Tauri 2 e SQLite/SQLx

- **Status:** Aceita
- **Data:** 2026-11-30
- **Contexto:** O NEXUS Gaming Hub precisa gerenciar bibliotecas com milhares de jogos no Windows, interagir nativamente com Registro/WinRT/processos, funcionar offline com baixo impacto durante jogos e não depender de servidor próprio, Docker ou Electron.
- **Decisão:** Adotar **Rust stable** como núcleo desacoplado, **Tauri 2** com **WebView2** nativo do Windows para a interface React/TypeScript, e **SQLite** via **SQLx** (modo WAL + FTS5) como armazenamento local principal.
- **Consequências:**
  - **Positivas:** Baixa pegada de memória/CPU do núcleo Rust, segurança de memória nos parsers locais, independência de runtime Node.js em produção, dados 100% locais e portáveis, capacidade futura de expor CLI ou Modo Console reutilizando o mesmo backend.
  - **Trade-offs:** Exige toolchain nativa Windows (MSVC recomendado) e fronteira IPC estritamente serializada entre Rust e TypeScript.
