# ADR-0006: Isolamento de Conteúdo Externo, Capabilities IPC e Credenciais

- **Status:** Aceita
- **Data:** 2026-11-30
- **Contexto:** O NEXUS integrará múltiplos launchers, incluindo aplicativos com conteúdo web externo (ex.: 237 jogos web em `GameWave`), APIs com OAuth (Steam/GOG/Battle.net/Xbox) e leitura de diretórios sensíveis do sistema (`WindowsApps`, `%APPDATA%\Hytale\.keys`, `%APPDATA%\horizon-launcher\accounts.json`).
- **Decisão:**
  1. Capabilities do Tauri 2 restritas ao mínimo indispensável; zero comandos IPC genéricos de shell ou leitura arbitrária de arquivos.
  2. Proibição absoluta de abrir URLs externas ou jogos web dentro da WebView privilegiada do NEXUS (abrir apenas no navegador padrão ou launcher original validado).
  3. Credenciais e tokens OAuth armazenados exclusivamente no Windows Credential Manager (`keyring`), nunca em SQLite, JSON, exports ou logs.
  4. Descoberta 100% somente leitura que ignora explicitamente arquivos de credenciais de terceiros e jamais modifica ACLs de `WindowsApps`.
- **Consequências:**
  - **Positivas:** Redução drástica da superfície de ataque (XSS → RCE bloqueado por design), conformidade com termos de uso e anticheats.
  - **Trade-offs:** Jogos web abrem fora da janela principal do NEXUS (comportamento intencional e mais seguro).
