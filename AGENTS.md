# AGENTS.md — Guia Operacional para Agentes

Este documento orienta qualquer agente ou desenvolvedor que inicie ou continue o trabalho no **NEXUS Gaming Hub** em sessões subsequentes.

---

## 1. Protocolo Obrigatório de Início de Sessão

Antes de propor alterações ou escrever código, leia obrigatoriamente nesta ordem:

1. `PROJECT_STATE.md` — fase atual, bloqueios, tarefas pendentes e últimos resultados de testes.
2. `ROADMAP.md` — escopo da fase em execução e critérios de aceitação.
3. `ARCHITECTURE.md` e `docs/decisions/` — decisões já consolidadas.
4. `CAPABILITIES.md` e `INTEGRATIONS.md` — quando o trabalho envolver qualquer provedor ou descoberta.
5. `DATA_MODEL.md` — antes de criar ou alterar migrations/consultas SQLite.
6. `SECURITY.md` — antes de expor comandos IPC, autenticação, parsers ou launchers.
7. `DESIGN_SYSTEM.md` — antes de criar ou editar componentes visuais no frontend.

Nunca recrie funcionalidades existentes sem inspecionar o código atual.

---

## 2. Visão e Limites do Produto

- **O que é:** Aplicação desktop Windows x64 local-first em **Rust + Tauri 2 + React/TypeScript + SQLite** que centraliza biblioteca, inicialização autorizada, conquistas, sessões, armazenamento e estatísticas de múltiplos ecossistemas gamer.
- **O que NÃO é:** Não é um cliente de pirataria, não contorna DRM/autenticação/anticheat, não modifica permissões de pastas protegidas (`WindowsApps`), não injeta DLLs nem realiza hooks em jogos, não depende de servidor backend próprio nem de Electron/Docker/Node em runtime.

---

## 3. Stack e Organização de Código

### Stack Definitiva
- **Backend / Core:** Rust stable (Cargo Workspace), Tauri 2, Tokio, SQLite + SQLx, Serde, Serde JSON, Reqwest, `windows-rs`, `winreg`, `sysinfo`, `tracing`, `thiserror`.
- **Frontend:** React, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, Radix UI, Motion, React Router, Zustand, TanStack Query, TanStack Virtual, Apache ECharts, Lucide Icons, **pnpm**.
- **Qualidade:** `rustfmt`, `clippy`, `cargo test`, `cargo audit`, `cargo deny`, `biome`, `vitest`, `playwright`.

### Regra de Granularidade do Workspace (ver ADR-0005)
Crie crates físicos apenas quando houver necessidade concreta da fase em execução. Não crie crates vazios especulativos. Na Fase 1, o workspace nasce enxuto (`nexus-domain`, `nexus-database`, `nexus-providers`, `nexus-core` + `apps/desktop/src-tauri`) e expande organicamente conforme novas fases entrarem em produção.

### Separação Estrita de Responsabilidades
- **Core Rust (`crates/`):** toda regra de negócio, descoberta, parsers, banco de dados, launch engine, sessões, segurança, cache e estatísticas. **Não pode depender do React nem de tipos de UI.**
- **Shell Desktop (`apps/desktop/src-tauri/`):** camada fina que adapta comandos e eventos IPC tipados do Tauri 2 para os serviços de `nexus-core`, aplicando validação rigorosa de entrada e capabilities restritivas.
- **Frontend (`apps/desktop/src/`):** exclusivamente apresentação, estado de interface, navegação, filtros, virtualização e disparo de comandos IPC tipados.

---

## 4. Regras Inegociáveis de Segurança

1. **Nunca exponha comandos IPC genéricos** (ex.: `run_command`, `read_any_file`, `spawn_arbitrary_exe`). Todo comando IPC deve operar sobre IDs canônicos validados no banco ou caminhos autorizados e validados no backend.
2. **Nunca registre credenciais em logs:** zero senhas, tokens OAuth, cookies, chaves de API ou caminhos de sessão sensíveis no `tracing` ou em relatórios de diagnóstico.
3. **Nunca capture senhas ou reutilize tokens de terceiros sem autorização.** Use OAuth 2.0 + PKCE no navegador padrão e armazene segredos exclusivamente via Windows Credential Manager (`keyring`).
4. **Nunca carregue jogos web ou páginas externas na WebView privilegiada do Tauri.** Use o launcher original, navegador padrão ou contexto completamente isolado sem acesso IPC.
5. **Nunca modifique arquivos de launchers ou jogos durante descoberta** e **nunca altere ACL/posse de `WindowsApps`** ou modifique `GamingServices`.
6. **Zero interferência com anticheat:** proibido injeção de DLL, hooks invasivos, leitura de memória ou alteração automática de prioridade de processos de jogos.
7. **Nenhuma ação destrutiva sem confirmação explícita do usuário.**

---

## 5. Regras de Integração e Honestidade Técnica

1. **Não invente APIs, endpoints nem formatos de arquivo.** Valide sempre contra documentação oficial ou leitura real do ambiente.
2. **Não apresente mocks como integrações reais.** Dados fictícios pertencem exclusivamente a testes automatizados, fixtures anonimizadas ou modo demonstração explicitamente sinalizado.
3. **Separe sempre os 5 estados:**
   - Launcher detectado
   - Conta conectada
   - Biblioteca sincronizada
   - Integração implementada
   - Integração validada
4. **Não atribua 0% de conquistas quando os dados forem indisponíveis ou desconhecidos.**
5. **Preserve portabilidade:** use Known Folders do Windows, variáveis de ambiente (`LOCALAPPDATA`, `APPDATA`, `PROGRAMDATA`, `PROGRAMFILES`), registro e descoberta dinâmica — nunca caminhos hardcoded como `C:\Users\gamer` ou `H:\Games` no código de produção.
6. **Hydra Launcher:** exclusivamente organização de jogos locais autorizados; nunca implementar fontes de pirataria, cracks ou contorno de DRM; diferenciar conquistas Hydra de oficiais.
7. **Atualize `CAPABILITIES.md` e `INTEGRATIONS.md`** sempre que uma integração for implementada, alterada ou validada.

---

## 6. Convenções de Código e Git

- **Rust:** `rustfmt` padrão, `clippy --all-targets --all-features -- -D warnings`, erros tipados com `thiserror` nos crates de domínio/serviço (sem `.unwrap()`/`.expect()` em caminhos de produção), `tracing` estruturado com redação de dados sensíveis.
- **TypeScript / React:** `strict: true`, zero `any` injustificado, formatação e lint via **Biome**, tipos de IPC sincronizados/gerados a partir do backend Rust.
- **Idioma da UI:** Português do Brasil (`pt-BR`) como padrão, preparado para i18n futura (evitar strings de UI duplicadas fora de dicionário/mensagens estruturadas).
- **Commits Git:** Conventional Commits claros e atômicos (`docs(phase0): ...`, `feat(steam): ...`, `fix(discovery): ...`, `test(epic): ...`).

---

## 7. Comandos de Desenvolvimento e Quality Gates

*(Ativos a partir da Fase 1 após scaffolding do workspace)*

### Quality Gates Obrigatórios antes de encerrar qualquer fase ou PR
```powershell
# Backend Rust
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo audit

# Frontend (em apps/desktop ou raiz pnpm workspace)
pnpm exec tsc --noEmit
pnpm exec biome check .
pnpm test -- --run
pnpm build
```

Nenhuma funcionalidade é considerada pronta apenas por existir na interface visual.

---

## 8. Processo para Continuar Fases

1. Confirmar com o usuário que os critérios de aceitação da fase anterior foram revisados e a próxima fase está autorizada.
2. Trabalhar estritamente no escopo da fase atual (ver `ROADMAP.md`).
3. Escrever testes unitários, de parser (com fixtures anonimizadas) e de regressão junto com a implementação.
4. Validar com os dados reais locais (operações somente leitura; pedir autorização antes de lançar jogos reais, autenticar contas ou produzir efeitos externos).
5. Executar todos os Quality Gates e corrigir qualquer erro crítico antes de prosseguir.
6. Atualizar `PROJECT_STATE.md`, `ROADMAP.md`, `CAPABILITIES.md` (se aplicável) e `CHANGELOG.md`.
7. Entregar o **Relatório de Conclusão de Fase** nos 16 tópicos exigidos pela especificação.
