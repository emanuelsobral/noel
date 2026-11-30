# TESTING.md — Estratégia de Testes, Fixtures e Quality Gates

**Versão:** 2.0 (Fase 0 — Plano de Engenharia de Qualidade)

---

## 1. Princípios de Qualidade

1. **Testes desde a Fase 1:** nenhuma feature entra sem testes automatizados proporcionais ao risco.
2. **Nenhuma interface conta como prova de funcionamento:** a validação exige testes reais no núcleo Rust + integração com SQLite + testes de frontend + validação real local quando aplicável.
3. **Separação estrita de dados fictícios:** fixtures existem exclusivamente em `tests/fixtures/` e suítes automatizadas; o aplicativo nunca exibe jogos ou estatísticas inventadas em modo normal.
4. **Regressão permanente:** cada bug real encontrado gera um teste de regressão dedicado.

---

## 2. Pirâmide de Testes

### 2.1. Backend Rust (`cargo test --workspace`)
- **Testes unitários de domínio (`nexus-domain`):** modelo canônico, deduplicação com score de confiança, reconciliação de horas sem dupla contagem, validação de esquemas URI e caminhos, máquina de estados do Launch Engine.
- **Testes de parsers com fixtures anonimizadas (`tests/fixtures/`):**
  - Steam: `libraryfolders.vdf` multi-disco, `appmanifest_*.acf` (com unicode, aspas escapadas, campos faltantes, arquivos truncados/corrompidos).
  - Epic: `.item` (fixture anonimizada baseada em *Bloons TD 6*), `LauncherInstalled.dat`, instalações incompletas (`bIsIncompleteInstall = true`).
  - Battle.net: `.build.info`, `.flavor.info` (`wowf`), `Battle.net.config`, `product.db`.
  - GOG, Amazon, Ubisoft, EA, Rockstar, Hydra, Hytale, GameWave (`catalog.json` / `webgames-cache.json`), Horizon (`instances.json` / `settings.json`).
- **Testes de persistência e migrations (`nexus-database`):** aplicação limpa de todas as migrations em SQLite in-memory / `tempfile`, foreign keys, FTS5 com acentuação pt-BR, idempotência de importações repetidas, preservação de campos bloqueados (`locked_fields_json`), backup/restore consistente.
- **Testes de segurança (`nexus-security` / `nexus-core`):** bloqueio de path traversal (`..\`), bloqueio de esquemas URI não permitidos (`file://`, `javascript:`, `cmd:`), sanitização de segredos em logs/diagnósticos, rejeição de executáveis inválidos.
- **Testes de concorrência e cancelamento:** `CancellationToken` cancelando descoberta/sincronização em andamento sem corromper transações SQLite; falha isolada de um provedor não interrompendo os demais.

### 2.2. Testes de Regressão Obrigatórios (Identificados na Fase 0)
1. **Regressão Epic Games Launcher (Falso Negativo — Seção 8):**
   - Cenário: `HKLM\SOFTWARE\WOW6432Node\Epic Games\EpicGamesLauncher` ausente; `HKLM\SOFTWARE\WOW6432Node\Epic Games\EOS` presente; `HKLM\SOFTWARE\Epic Games\EpicGamesLauncher` (64-bit) presente; `C:\Program Files\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe` presente.
   - Resultado esperado: **Epic Games Launcher detectado positivamente** usando o binário Win64, e **EOS NÃO contado como launcher principal** caso o launcher esteja ausente.
2. **Regressão Rockstar Games Launcher (Falso Positivo de `Launcher.exe`):**
   - Cenário: executável genérico chamado `Launcher.exe` sem `CompanyName = Rockstar Games` nem protocolo `rockstar://`.
   - Resultado esperado: **não detectado** como Rockstar Games Launcher.
3. **Regressão GOG Galaxy (Duplicação Cross-Platform):**
   - Cenário: `galaxy-2.0.db` contendo entradas `steam_105600` e `gog_123456`.
   - Resultado esperado: apenas `gog_123456` importado como propriedade GOG; `steam_105600` ignorado pelo adaptador GOG.
4. **Regressão GameWave (Catálogo vs Instalado):**
   - Cenário: `catalog.json` com 2.943 entradas e `gamesFolder` contendo apenas 1 pasta instalada.
   - Resultado esperado: somente 1 entrada marcada como `Installed`; catálogo jamais tratado como jogos adquiridos/instalados.

### 2.3. Frontend React (`Vitest` + Testing Library + `Playwright`)
- Testes de componentes e estados: vazio, carregando (skeleton), erro recuperável, filtros combinados, busca, alternância grade/lista, detalhes do jogo.
- Testes de virtualização: renderização de lista mockada com **5.000 jogos** garantindo contagem reduzida de nós DOM montados simultaneamente.
- Testes de acessibilidade: foco visível, atributos ARIA, navegação por teclado (`Ctrl+K`, setas, `Esc`).
- Testes E2E (`Playwright` / WebDriver Tauri nas fases adequadas): fluxos principais de biblioteca, cadastro manual e página de integrações.

### 2.4. Validação Real na Máquina Local
- **Operações somente leitura (automáticas/sob demanda):**
  - Detecção dos 13 launchers reais.
  - Importação real das 2 bibliotecas Steam (`H:\Games\Steam` — 31 jogos + `D:\SteamLibrary` — 6 jogos).
  - Detecção real de Epic (64-bit), Battle.net (`H:\Games\World of Warcraft` `wowf`), GOG, Amazon, Ubisoft, EA, Xbox (`C:\XboxGames\Minecraft Launcher`), Rockstar, Hydra (`D:\Hydra`), Hytale (`UserData\Saves` + `Mods`), GameWave, Horizon.
- **Operações com efeito externo (exigem autorização explícita do usuário):**
  - Lançamento real de um jogo pelo NEXUS Launch Engine.
  - Autenticação OAuth / conexão com contas reais.

---

## 3. Quality Gates Obrigatórios

Executados localmente antes de encerrar cada fase (e futuramente no GitHub Actions):

| Gate | Comando | Critério |
|---|---|---|
| Formatação Rust | `cargo fmt --all -- --check` | Zero diffs |
| Lint Rust | `cargo clippy --workspace --all-targets -- -D warnings` | Zero warnings |
| Testes Rust | `cargo test --workspace` | 100% aprovados |
| Auditoria de segurança Rust | `cargo audit` (e `cargo deny check` quando configurado) | Zero vulnerabilidades críticas/altas sem mitigação |
| Checagem TypeScript | `pnpm exec tsc --noEmit` | Zero erros |
| Lint/Format Frontend | `pnpm exec biome check .` | Zero erros |
| Testes Frontend | `pnpm test -- --run` | 100% aprovados |
| Build de produção | `pnpm build` + `cargo check --release` / `tauri build` | Compilação limpa |
