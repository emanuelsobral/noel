# PROJECT_STATE.md — Estado Vivo do Projeto

**Última atualização:** `2026-11-30`  
**Fase atual:** **FASE 0 — Investigação e Arquitetura** (**Concluída — Aguardando revisão e autorização para Fase 1**)

---

## 1. Objetivos da Fase Atual (Fase 0)
- [x] Inspecionar o workspace (`h:\Atalhos\Area de Trabalho\Games`) e verificar arquivos existentes (diretório inicialmente vazio).
- [x] Verificar ferramentas de desenvolvimento e toolchain disponíveis no Windows x64.
- [x] Investigar todos os **13 launchers reais** em modo estritamente somente leitura.
- [x] Confirmar caminhos, registros, protocolos URI, versões e estruturas de manifestos/configurações locais.
- [x] Investigar APIs oficiais, limites e restrições de integração.
- [x] Construir a Matriz Obrigatória de Capacidades (`CAPABILITIES.md`).
- [x] Definir arquitetura (`ARCHITECTURE.md` + 6 ADRs), modelo de dados (`DATA_MODEL.md`), design system (`DESIGN_SYSTEM.md`), segurança (`SECURITY.md`), performance (`PERFORMANCE.md`) e testes (`TESTING.md`).
- [x] Criar documentação obrigatória de continuidade (`README.md`, `AGENTS.md`, `ROADMAP.md`, `INTEGRATIONS.md`, `CHANGELOG.md`, `PROJECT_STATE.md`).
- [x] Planejar o MVP detalhado e critérios de aceitação da Fase 1.

---

## 2. Validado com Dados Reais (Somente Leitura — 2026-11-30)

### Ambiente
- **SO:** Microsoft Windows 11 Enterprise Insider Preview x64 (Build `26320`)
- **Discos:** `C:` (16,2 GB livres), `D:` (28,5 GB livres), `H:` (19,7 GB livres) — *atenção ao espaço livre em C: ao instalar Visual Studio Build Tools!*
- **Disponível:** Git `2.51.1`, Rust/Cargo `1.100.1` (`rustfmt`, `clippy`), Node `v24.11.1`, npm `11.21.1`, `corepack`, WebView2 `159.0.4402.13`, `winget`, `choco`.

### 13 Launchers Confirmados Localmente
1. **Steam:** `H:\Games\Steam\steam.exe` + 2 bibliotecas (`H:\Games\Steam` = **31** jogos; `D:\SteamLibrary` = **6** jogos; total **37** manifestos `.acf` reais).
2. **Epic Games Launcher:** `C:\Program Files\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe` (v`20.3.10-0+UE5`), registro em **visão 64-bit** `HKLM\SOFTWARE\Epic Games\EpicGamesLauncher` (causa raiz confirmada do falso negativo histórico), protocolo `com.epicgames.launcher://`, EOS separado. *(Nota: `H:\Games\BloonsTD6` e `.item` estão ausentes no disco hoje.)*
3. **Amazon Games:** `%LOCALAPPDATA%\Amazon Games\App\Amazon Games.exe` (v`3.0.9778.3`), protocolo `amazon-games://`.
4. **Ubisoft Connect:** `C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\UbisoftConnect.exe` (v`3.0.0`), protocolo `uplay://`. Dependência cruzada real observada em `The Division 2` (Steam).
5. **Battle.net:** `C:\Program Files (x86)\Battle.net\Battle.net.exe` (v`2.53.8.17986`), `product.db`, `Battle.net.config`, jogo real **World of Warcraft** (`wowf` — `_forever_`, v`1.60.1.70862`) em `H:\Games\World of Warcraft`.
6. **GOG GALAXY:** `C:\Program Files (x86)\GOG Galaxy\GalaxyClient.exe` (v`2.0.86.13`), `galaxy-2.0.db` SQLite 3 (**17,9 MB**).
7. **EA App:** `C:\Program Files\Electronic Arts\EA Desktop\EA Desktop\EADesktop.exe` e `EALauncher.exe` (v`13.735.2.6250`), protocolo `origin2://`.
8. **Xbox / Microsoft Store:** `Microsoft.GamingApp` (`2701.1001.24.0`), `Microsoft.GamingServices` (`39.118.30001.0`), `C:\XboxGames\Minecraft Launcher` (`Microsoft.4297127D64EC6`), `GamingServices` registry verificado sem tocar em ACLs `WindowsApps`.
9. **Rockstar Games Launcher:** `C:\Program Files\Rockstar Games\Launcher\Launcher.exe` confirmado via PE `VersionInfo` (`CompanyName=Rockstar Games`, `ProductName=Rockstar Games Launcher`, v`1.0.106.2879`) + `rockstar://`. Dependência cruzada real observada em `GTA: San Andreas DE` (Steam).
10. **Hydra Launcher:** `C:\Program Files\Hydra\Hydra.exe` (v`4.2.0.0`), `%APPDATA%\hydra\hydra.db` (1,47 MB), `D:\Hydra\Mega Man 8-Bit Deathmatch`.
11. **Hytale Launcher:** `C:\Program Files\Hypixel Studios\Hytale Launcher\hytale-launcher.exe` (v`2026.10.09-4e41671`), `%APPDATA%\Hytale` (`HytaleClient.exe`, `manifest.json`, `patchline.json`, 1 save em `UserData\Saves`, 45 mods em `UserData\Mods`).
12. **GameWave:** `%LOCALAPPDATA%\Programs\GameWave\GameWave.exe` (v`1.3.0-alpha16`, Avalonia/.NET), `GameWave.WebGameHost.exe`, `catalog.json` (2.943 ports), `webgames-cache.json` (237 web games), `preferences.json` (`gamesFolder`).
13. **Horizon Launcher:** `%LOCALAPPDATA%\Programs\Horizon Launcher\horizon-launcher.exe` (v`0.2.0`, launcher Minecraft em Rust), `%APPDATA%\horizon-launcher` (`instances.json`, `settings.json`, `versions\`).

---

## 3. Bloqueios e Pré-Requisitos para Iniciar a Fase 1

1. **Bloqueio de Toolchain (Decisão + Instalação necessária):**
   - Visual Studio C++ Build Tools (`cl.exe` / `link.exe` / Windows SDK) **não estão instalados**, e o Rust ativo é `stable-x86_64-pc-windows-gnu`.
   - **Atenção ao espaço em disco:** `C:` possui apenas **16,2 GB livres**; o Visual Studio 2022 Build Tools (C++ + Windows SDK) consome ~6–8 GB em `C:` (pode exigir atenção ao espaço livre ou escolha de diretório de cache/instalação).
   - **Ação solicitada ao usuário:** autorizar a instalação de MSVC Build Tools + `rustup default stable-x86_64-pc-windows-msvc` (recomendado — ver `ADR-0002`), OU decidir manter GNU temporariamente na Fase 1.
2. **Bloqueio de Gerenciador Frontend (`pnpm`):**
   - `pnpm` não está ativado no PATH, embora `corepack.cmd` já esteja instalado com o Node 24.
   - **Ação solicitada ao usuário:** autorizar `corepack enable && corepack prepare pnpm@latest --activate`.
3. **Ferramentas Cargo auxiliares:** `cargo-audit` e `cargo-deny` ainda não estão instalados (recomendado instalar para os Quality Gates da Fase 1).

---

## 4. Riscos Identificados
- **Espaço livre reduzido em disco (`C:` 16,2 GB, `H:` 19,7 GB, `D:` 28,5 GB):** builds Rust (`target/`) podem facilmente consumir 3–6 GB; manter `target/` enxuto, evitar dependências desnecessárias e monitorar uso de disco.
- **Limitação de APIs proprietárias (EA, Ubisoft, Rockstar, Amazon, Epic/Xbox):** biblioteca não instalada e conquistas oficiais podem permanecer indisponíveis ou restritas até autorização formal; mitigado com honestidade na UI e descoberta local + sessões locais NEXUS.
- **Mudança de schema em launchers em evolução (`GameWave 1.3.0-alpha16`, `Horizon 0.2.0`, `Hytale`):** mitigado com parsers defensivos e fixtures versionadas.

---

## 5. Últimos Testes / Verificações
- `2026-11-30`: Inspeção somente leitura do workspace, toolchain e 13 launchers concluída com sucesso (exit code 0). Ainda não há código compilável (Fase 0 estritamente de investigação e arquitetura).

---

## 6. Próximas Tarefas (Após Revisão e Autorização do Usuário)
1. Resolver pré-requisitos de ambiente (MSVC Build Tools + `x86_64-pc-windows-msvc`, ativar `pnpm` via Corepack, instalar `cargo-audit`).
2. Iniciar **FASE 1 — Fundação Funcional**:
   - Criar Cargo Workspace enxuto + app Tauri 2 + frontend React/TS/Tailwind v4/Biome/Vitest.
   - Implementar `nexus-domain`, `nexus-database` (`0001_initial_schema.sql` + FTS5), `ProviderRegistry`, `DiscoveryEngine`, `SteamProvider` (real offline), `ManualProvider`, `LaunchEngine v1` e UI da Biblioteca + Detalhes + Integrações.
   - Executar todos os Quality Gates e validar com os 37 jogos reais da Steam.

---

## 7. Arquivos Relevantes Criados na Fase 0
- Raiz: `README.md`, `AGENTS.md`, `ARCHITECTURE.md`, `CAPABILITIES.md`, `INTEGRATIONS.md`, `DATA_MODEL.md`, `DESIGN_SYSTEM.md`, `SECURITY.md`, `PERFORMANCE.md`, `TESTING.md`, `ROADMAP.md`, `PROJECT_STATE.md`, `CHANGELOG.md`, `.gitignore`
- ADRs: `docs/decisions/ADR-0001` a `ADR-0006`
