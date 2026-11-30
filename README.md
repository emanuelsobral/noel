# NEXUS Gaming Hub

Central universal desktop para organização de jogos, bibliotecas multiplataforma, conquistas, sessões de jogo, DLCs, armazenamento e estatísticas no Windows.

> **Estado atual do projeto:** **FASE 0 (Investigação e Arquitetura) concluída** em `2026-11-30`. Nenhuma aplicação foi implementada ainda; o planejamento arquitetural, a matriz de capacidades e o plano da Fase 1 aguardam revisão e autorização para início da implementação.

---

## Visão Geral

O **NEXUS Gaming Hub** é uma aplicação desktop **local-first** e **offline-first** construída em **Rust + Tauri 2 + React/TypeScript + SQLite** que atua como camada de orquestração sobre os ecossistemas gamer existentes no Windows, sem contornar DRM, autenticação, licenciamento ou mecanismos anticheat.

### Princípios Fundamentais

- **Local-first e Offline-first:** todos os dados sincronizados ficam em SQLite local com cache em disco; sem dependência de servidor próprio ou assinatura.
- **Núcleo Rust desacoplado:** descoberta, integrações, banco de dados, sessões, lançamento e segurança vivem no backend Rust; o frontend React é estritamente camada de apresentação via IPC tipado.
- **Honestidade técnica:** estados de detecção, conexão, sincronização, implementação e validação são sempre tratados separadamente. Limitações de APIs ou launchers nunca são ocultadas.
- **Segurança por padrão:** credenciais no Windows Credential Manager, capabilities restritivas no Tauri 2, zero injeção de DLL/hooks e zero alteração de permissões em pastas protegidas (`WindowsApps`).

---

## Stack Tecnológica Definitiva

| Camada | Tecnologias |
|---|---|
| **Core / Desktop** | Rust stable (Cargo Workspace), Tauri 2, WebView2, Tokio, SQLite + SQLx, Serde, Reqwest, `windows-rs`, `winreg`, `sysinfo`, `tracing`, `thiserror` |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, Radix UI, Motion, React Router, Zustand, TanStack Query, TanStack Virtual, Apache ECharts, Lucide Icons |
| **Qualidade / Build** | pnpm, Biome, Vitest, Playwright, Rustfmt, Clippy, Cargo Test, Cargo Audit, Cargo Deny, NSIS |

---

## Ambiente Verificado e Pré-Requisitos Faltantes (Windows x64)

A inspeção somente leitura do ambiente atual (`Microsoft Windows 11 Enterprise Insider Preview`, Build `26320`, x64) em `2026-11-30` confirmou:

### Já disponíveis
- **Git:** `2.51.1.windows.1`
- **Rust / Cargo:** `1.100.1` (`rustfmt` e `clippy` instalados)
- **Node.js / npm / Corepack:** Node `v24.11.1`, npm `11.21.1`, `corepack.cmd` disponível
- **WebView2 Runtime:** `159.0.4402.13`
- **Gerenciadores de pacotes do sistema:** `winget` e `choco`

### Pendentes antes de iniciar a Fase 1 (aguardando autorização do usuário)

1. **Microsoft Visual C++ Build Tools + Target Rust MSVC (Recomendado — ver [ADR-0002](docs/decisions/ADR-0002-windows-toolchain-msvc-vs-gnu.md)):**
   Atualmente o Rust ativo é `stable-x86_64-pc-windows-gnu` e não há Visual Studio C++ Build Tools instalado (`vswhere`/`cl`/`link` ausentes). Para Tauri 2 + `windows-rs` + WinRT + linkagem estática do WebView2Loader no Windows, o alvo oficial e suportado sem fricção é `x86_64-pc-windows-msvc`.
   ```powershell
   # 1. Instalar Visual Studio 2022 Build Tools com workload "Desktop development with C++" + Windows SDK:
   winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"

   # 2. Instalar e ativar o toolchain Rust MSVC:
   rustup toolchain install stable-x86_64-pc-windows-msvc
   rustup default stable-x86_64-pc-windows-msvc
   rustup component add rustfmt clippy
   ```
   *(Caso prefira manter GNU temporariamente na Fase 1, é possível compilar o núcleo Rust com GNU, mas o binário Tauri exigirá distribuição manual de `WebView2Loader.dll` e pode encontrar restrições com bindings WinRT nas fases seguintes.)*

2. **pnpm (Gerenciador obrigatório do frontend):**
   ```powershell
   # Ativar via Corepack (já instalado junto com Node.js):
   corepack enable
   corepack prepare pnpm@latest --activate
   ```

3. **Ferramentas opcionais de segurança e testes Cargo (recomendadas para quality gates):**
   ```powershell
   cargo install cargo-audit cargo-deny
   # Opcional para Fase 2+: cargo install cargo-nextest
   ```
   *(Nota: `@tauri-apps/cli`, `@biomejs/biome`, `vitest` e `playwright` serão instalados localmente no workspace via `pnpm` na Fase 1, sem necessidade de instalação global.)*

---

## Mapa da Documentação

| Documento | Finalidade |
|---|---|
| [AGENTS.md](AGENTS.md) | Regras operacionais, convenções, quality gates e protocolo de continuidade multi-sessão |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Arquitetura do sistema, camadas, IPC tipado, workspace e motores centrais |
| [CAPABILITIES.md](CAPABILITIES.md) | Matriz obrigatória de capacidades dos 13 launchers + Manual + Custom |
| [INTEGRATIONS.md](INTEGRATIONS.md) | Evidências empíricas locais, formatos, APIs oficiais e checklists de integração |
| [DATA_MODEL.md](DATA_MODEL.md) | Modelo universal de jogos, deduplicação, reconciliação de horas e esquema SQLite |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | Direção visual, tokens de cor/tipografia, layouts, acessibilidade e Console Mode |
| [SECURITY.md](SECURITY.md) | Modelo de ameaças, OAuth/PKCE, Credential Manager, CSP, isolamento e anticheat |
| [PERFORMANCE.md](PERFORMANCE.md) | Metas mensuráveis, metodologia de benchmark, virtualização e Game/Sleep Mode |
| [TESTING.md](TESTING.md) | Pirâmide de testes, fixtures anonimizadas, regressões obrigatórias e quality gates |
| [ROADMAP.md](ROADMAP.md) | Plano progressivo Fases 0–8 e especificação detalhada do MVP da Fase 1 |
| [PROJECT_STATE.md](PROJECT_STATE.md) | Estado vivo do projeto, validações, bloqueios e próximas tarefas |
| [CHANGELOG.md](CHANGELOG.md) | Histórico de alterações por fase |
| [docs/decisions/](docs/decisions/) | Architecture Decision Records (ADRs) |
