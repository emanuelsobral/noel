# ADR-0004: Provider Registry, Contrato `GameProvider` e Matriz de Capacidades

- **Status:** Aceita
- **Data:** 2026-11-30
- **Contexto:** Os 13 launchers reais possuem níveis radicalmente diferentes de abertura técnica (da Steam com VDF/ACF + Web API até EA/Ubisoft/Rockstar sem API pública, GameWave baseado em catálogo de 2.943 ports e Horizon/Hytale/Hydra focados em dados locais).
- **Decisão:** Centralizar todas as integrações em um `ProviderRegistry` sob um contrato comum `GameProvider` onde operações não suportadas retornam explicitamente `OperationOutcome::Unsupported { reason }`. Cada capacidade por provedor carrega um `CapabilityStatus` independente, e o estado do provedor separa estritamente: implementação, validação, detecção local, autenticação e sincronização.
- **Consequências:**
  - **Positivas:** Novos provedores (inclusive futuros provedores declarativos JSON do Custom Provider Engine) são plugados sem reescrever o núcleo; a UI reflete com transparência total o que cada plataforma realmente suporta.
  - **Trade-offs:** Exige manter `CAPABILITIES.md` sincronizado com os descritores de código a cada entrega.
