# ADR-0003: Modelo Canônico de Jogos e Deduplicação com Confiança

- **Status:** Aceita
- **Data:** 2026-11-30
- **Contexto:** Um mesmo jogo pode existir em múltiplas lojas (ex.: Steam + GOG + Epic) ou depender de um segundo launcher (evidência real nesta máquina: *The Division 2* na Steam exigindo Ubisoft Connect; *GTA: San Andreas DE* na Steam exigindo Rockstar Games Launcher; *World of Warcraft* com flavor específico `wowf`).
- **Decisão:** Separar no banco e no domínio: `games` (canônico), `game_editions` (edições/flavors), `provider_games` (registro bruto por provedor, nunca apagado), `installations` (instalações físicas), `launch_targets` e `launcher_dependencies`. O agrupamento usa score de confiança baseado em IDs externos, caminho físico canônico, desenvolvedora e ano — nunca apenas similaridade simples de nome. Casos ambíguos vão para revisão manual (`import_conflicts`) e todo agrupamento é reversível.
- **Consequências:**
  - **Positivas:** Elimina duplicatas visuais sem perder origem comercial nem sobrescrever dados originais; suporta múltiplas instalações e escolha de plataforma preferencial.
  - **Trade-offs:** Consultas de biblioteca exigem joins bem indexados (mitigado por índices compostos e DTO leve `GameCardSummary`).
