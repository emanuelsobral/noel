# CHANGELOG.md — Histórico de Alterações

Todas as alterações relevantes do **NEXUS Gaming Hub** serão registradas neste arquivo seguindo o padrão *Keep a Changelog*.

---

## [0.0.0-phase0] — 2026-11-30

### Investigação e Documentação (Fase 0 — Concluída)
- **Ambiente verificado (somente leitura):** Windows 11 x64 Build `26320`, Git `2.51.1`, Rust/Cargo `1.100.1` (`stable-x86_64-pc-windows-gnu`), Node `v24.11.1`, npm `11.21.1`, Corepack, WebView2 `159.0.4402.13`. Identificada ausência de Visual Studio C++ Build Tools (MSVC), `pnpm` ativado e `cargo-audit`/`cargo-deny`.
- **13 launchers reais investigados (somente leitura):** Steam (37 jogos em `H:\Games\Steam` e `D:\SteamLibrary`), Epic Games (causa raiz do falso negativo identificada: registro em visão 64-bit e binário Win64 em `Program Files`), Amazon Games, Ubisoft Connect, Battle.net (`World of Warcraft` flavor `wowf`), GOG GALAXY (`galaxy-2.0.db` 17,9 MB), EA App, Xbox/Microsoft Store (WinRT/GamingServices + `Minecraft Launcher`), Rockstar Games Launcher (identificação multifatorial via PE `VersionInfo`), Hydra Launcher (`hydra.db` + `D:\Hydra`), Hytale Launcher (`HytaleClient.exe` + 1 save + 45 mods), GameWave (`catalog.json` 2.943 ports + `webgames-cache.json` 237 web games), Horizon Launcher (`0.2.0`, launcher Minecraft em Rust).
- **Documentação obrigatória criada:** `README.md`, `AGENTS.md`, `ARCHITECTURE.md`, `CAPABILITIES.md`, `INTEGRATIONS.md`, `DATA_MODEL.md`, `DESIGN_SYSTEM.md`, `SECURITY.md`, `PERFORMANCE.md`, `TESTING.md`, `ROADMAP.md`, `PROJECT_STATE.md`, `CHANGELOG.md` e `.gitignore`.
- **Decisões arquiteturais registradas:** `ADR-0001` a `ADR-0006` em `docs/decisions/`.
