# C4 · Revisão visual do N.o.e.L

14/12/2026 · Frontend compilado em Chromium, biblioteca de demonstração e IPC simulado.

| Fluxo | Resultado |
|---|---|
| Console · Home → saga → jogo → voltar duas vezes | A seleção retornou ao jogo e à saga em 1280×720 e 1920×1080 com controle simulado e em 1536×864 com teclado. |
| PC · linha do tempo | Em 1280×720, Enter e seta direita selecionaram Resident Evil 3 Nemesis (1999). Voltar com mouse restaurou a seleção. O indicador de foco agora envolve a capa. |
| Gerenciar e Coleções | Em 960, 1280, 1536 e 1920 px, o primeiro item foi atingível acima das abas e o painel coube na janela. |
| Mídia | Banner branco de teste e arte escura inspecionados. WebM local de teste tocou, pausou com movimento reduzido, retomou ao desativar a preferência e pausou ao perder o foco no modo hover. |
| Temas | Teclado virtual aberto com gamepad simulado. Dois caracteres confirmados no campo de nome em 720p. |
| Compilação | TypeScript e Vite concluídos. Biome sem avisos nos seis arquivos de código alterados. |

## Pendências do D5

Validar no aplicativo nativo com DPI de 100%, 125% e 150%, TV e controle físico. As larguras simuladas não substituem esses testes. Confirmar a persistência depois de encerrar o processo e reabrir. Medir desempenho e executar a suíte completa de regressão em ambiente autorizado. O C4 não atualizou o executável instalado.
