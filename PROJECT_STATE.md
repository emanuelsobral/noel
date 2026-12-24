# PROJECT_STATE.md — Estado Vivo do Projeto

## Release v0.1.12 — 24/12/2026

Xbox Series X|S agora é plataforma própria em Recomps, separada do Xbox One, com imagem de destaque das duas torres (Series X e Series S, desenhadas em pixel art e embutidas no bundle, sem fonte pública) e nome "Xbox Series X|S". Os chips reaproveitam o ícone de marca do Xbox One. Versão 0.1.12 no workspace, app e instalador. Gates aprovados: `cargo fmt` sem diferenças, clippy com `-D warnings`, 124 testes Rust (13 ignorados), 100 testes Vitest, TypeScript e Biome. Build Windows x64 com toolchain GNU concluído. Setup de arquivo único sem import de `WebView2Loader.dll`. Teste isolado: cópia do banco com as 15 migrações conferindo com os checksums gravados, app ativo por 30 s. Banco real não alterado. Migrações `0010` e `0014` seguem com CRLF no disco, como no banco do mantenedor, e não foram tocadas.

## Release v0.1.11 — 24/12/2026

Rótulo "64 bits" no cabeçalho de Recomps para Xbox Series S/X. Versão 0.1.11 no workspace, no app e no instalador. Gates aprovados: `cargo fmt` sem diferenças, clippy com `-D warnings`, 124 testes Rust (13 ignorados), 98 testes Vitest, TypeScript e Biome. Build Windows x64 com toolchain GNU concluído. O setup de arquivo único não importa `WebView2Loader.dll`. Teste isolado: cópia do banco com as 15 migrações abriu sem erro de checksum e o app ficou ativo por 30 s, com sincronização real de GOG e Steam na cópia. Banco real não alterado. Assets montados em `releases/v0.1.11` e **não publicados** no GitHub.

## Empacotamento v0.1.9 — 21/12/2026

Versões alinhadas no workspace, frontend e Tauri. Builds Windows x64 release offline com custom-protocol aprovados. Corrigida a resolução de MinGW no script de build (PATH do ambiente). Validação nativa com biblioteca de teste isolada, inicialmente 32 franquias sintéticas e descoberta local automática: Home com 25 mosaicos + atalho, Biblioteca > Franquias com grade virtualizada, abertura da timeline além do limite e retorno aprovados. Origens internas do Tauri confirmadas no launcher e instalador autoextraível final; versão 0.1.9, fechamento e limpeza temporária do instalador aprovados sem instalar. Payload descomprimido exatamente igual ao launcher distribuído, DLL, PE x64 e ZIP verificados. TypeScript, Biome global, rustfmt e 96 testes frontend aprovados (testes na implementação anterior à alteração apenas de versão). Nenhuma migração nova, instalação real, teste com controle físico ou publicação externa. Cargo-audit permanece indisponível.

Artefatos em releases/v0.1.9 e H:/workspace/NOEL-0.1.9.


## Correção de inicialização v0.1.8 — 21/12/2026

O usuário relatou ERR_CONNECTION_REFUSED após instalar a v0.1.7. Causa confirmada: a build manual release não habilitou o feature Tauri custom-protocol. Em Tauri 2.12.7, is_dev() depende desse feature, não do perfil Cargo; assim o launcher tentava o devUrl localhost:1420. Adicionado feature custom-protocol nos dois binários e bloqueio em build.rs contra release sem ele. Script scripts/build-release.ps1 padroniza a compilação correta. Não houve mudança na lógica de franquias ou nova migração.

Validação do executável de produção real v0.1.8, com LOCALAPPDATA e WebView2 isolados: abriu http://tauri.localhost/, exibiu navegação e carregou Biblioteca > Franquias via IPC real sem erro. Instalador final autoextraível aberto no mesmo tipo de ambiente: origem http://tauri.localhost/, versão 0.1.8 recebida por IPC e fechamento/limpeza do bootstrap aprovados, sem clicar em instalar. 94 testes frontend, TypeScript, Biome, rustfmt e builds Windows x64 aprovados. O payload do instalador é idêntico ao launcher validado; ZIP, DLL e metadados conferidos. Banco de dados original não foi modificado pela validação. Sem instalação ou publicação externa. A validação de franquias com acervo real completo no ambiente nativo e a Central Console continuam pendentes.

Artefatos em releases/v0.1.8 e H:/workspace/NOEL-0.1.8.

## Empacotamento v0.1.7 — 20/12/2026

Versão 0.1.7 alinhada no workspace, frontend, desktop e instalador. MinGW recuperado; build Vite e builds release Windows x64 do launcher e do instalador concluídos offline. A Central PC está incluída. O instalador personalizado incorpora WebView2Loader.dll e verifica o tamanho extraído; a correção do manifesto GNU foi aplicada ao setup. Como o makensis local falhou por realocação de DLL do sistema, um pequeno bootstrap Rust empacota o instalador e a DLL em um único EXE, preservando a interface existente. O bootstrap foi executado em fixture não destrutiva (DLL presente, retorno do processo filho propagado). O arquivo final contém exatamente o setup validado. Conferidos PE x64, versões dos executáveis, payload descomprimido idêntico ao launcher, DLL, integridade do ZIP e SHA-256.

Validação: 125 testes Rust (13 ignorados), 94 testes Vitest, Clippy estrito do workspace, TypeScript, Biome, formatação e build Vite aprovados. O smoke test do dashboard passou com a migração 0014 em cópia íntegra dos 1.888 jogos, sem perda de registros. O cargo-audit permanece indisponível. Nenhuma instalação ou execução de jogo real, publicação GitHub/Steam ou validação visual da nova tela nativa realizada. A Central do Console continua pendente.

Artefatos locais: releases/v0.1.7 — Noel.exe, WebView2Loader.dll, Noel_0.1.7_x64-setup.exe, Noel_0.1.7_x64-portable.zip, RELEASE_NOTES.md e SHA256SUMS.txt.

## Central de Franquias F1-F3 — implementação PC — 20/12/2026

Autorizada pelo usuário após a demonstração HTML. A Home mantém o carrossel existente sem limite e abre a timeline original; inclui Mostrar todas, que navega para Biblioteca > Franquias, sem adicionar aba à barra principal. A página apresenta catálogo integral, grade incremental de 24 cartões, busca por franquia/jogo, filtros combináveis (visibilidade, plataforma/sistema, instalação, progresso, quantidade e mapeamento), ordenação, detalhes via o mesmo componente de timeline e gerenciamento pesquisável.

A migração 0014 guarda franquias personalizadas, ocultação de franquias e inclusões/exclusões por ID canônico independentemente das instalações. A restauração automática remove somente preferências da franquia. O dashboard respeita as alterações; fusões de jogos transportam vínculos manuais, com exclusão prevalecendo em caso de conflito. Nenhum banco real foi alterado.

Validação: TypeScript, Biome, 93 testes Vitest (24 arquivos) em suíte completa, incluindo a abertura da mesma timeline nos dois caminhos, e build Vite aprovados. Um teste adicional do gerenciamento (edições só são enviadas ao salvar) também passou na execução direcionada, totalizando 94 testes distintos aprovados. Clippy estrito de nexus-core e nexus-database, cargo check de testes do banco, formatação Rust e teste independente do SQL da migração/conflitos/cascata em SQLite sintético aprovados. Testes Rust executáveis impedidos por dlltool ausente; Clippy do workspace completo impedido por windres ausente; cargo-audit indisponível. Sem validação visual/nativa da nova página ou do banco local, compilação do instalador, publicação ou nova versão. Central dedicada para Console/controle e bloco compacto opcional da Home aguardam revisão.

## Empacotamento v0.1.6 — 20/12/2026

Versões do workspace, frontend, desktop e instalador alinhadas em 0.1.6. Builds Windows x64 em release concluídos offline com frontend embutido. Verificados os metadados de versão dos dois executáveis e a igualdade byte a byte entre o payload descomprimido do instalador e o launcher. SHA-256 de ambos registrado junto aos artefatos locais. Nenhuma instalação realizada; a distribuição do instalador não foi validada de ponta a ponta. F1–F3 seguem exclusivamente em planejamento.

## Planejamento futuro de franquias — 20/12/2026

Registrado no ROADMAP.md o futuro lote F1–F3: bloco compacto na Home com botão Mostrar todas, página exclusiva de franquias e gerenciamento manual de associações e franquias personalizadas. Sem alteração funcional nesta sessão; o catálogo continua sem limite no backend. Aguardando autorização para implementação futura.

## Validação de franquias e qualidade — 20/12/2026

Corrigidos os `unwrap()` do teste de complementos, os `expect()` dos scripts de build e a propagação de erro na entrada do instalador; aplicada formatação Rust global. `cargo fmt --all -- --check`, Clippy estrito de todo o workspace, 124 testes Rust (13 ignorados), TypeScript, Biome (117 arquivos), 89 testes Vitest e build Vite passaram. O pnpm não conseguiu resolver sua versão pelo registro; usaram-se os executáveis locais. O cargo-audit não pôde ser instalado: o cache não contém o pacote e o DNS do crates.io está indisponível.

Compilação nativa de diagnóstico aprovada com WebView2 e IPC reais. Modo debug `NEXUS_QA_LOCAL_ONLY` impede tarefas automáticas no ambiente de teste (não afeta releases). A Home mostrou 162 franquias e 1.845 jogos visíveis em uma cópia íntegra de 1.888 registros, incluindo Yakuza e Silent Hill; a seta de rolagem avançou o carrossel. O benchmark do núcleo e a amostragem de memória do processo Rust estão em PERFORMANCE.md. A navegação nativa do Console, controle/TV, FPS e consumo agregado do WebView2 não foram concluídos; os testes automatizados do Console passaram. Não foi instalada nem publicada uma nova versão.

## Correção de franquias na Home — 20/12/2026

O dashboard passa a retornar todas as franquias reconhecidas, sem o antigo limite de 24. PC e Console compartilham esse resultado; ranking, agrupamento, identificadores e exclusão de extras foram preservados. Teste de regressão com 31 franquias confirma a presença de Yakuza na última posição. `cargo test -p nexus-database` aprovou 26 testes (1 ignorado); rustfmt dos dois arquivos alterados e Clippy da biblioteca passaram. Clippy com todos os alvos continua bloqueado por dois `unwrap()` preexistentes de um teste em `repository.rs`; rustfmt global apresenta diferenças anteriores e cargo-audit não está instalado. Validação nativa, desempenho do carrossel completo e novo empacotamento pendentes. Banco original e instalação não foram alterados.

## Revisão da Home e navegação · 18/12/2026

Revisão de P2, P3, P4 e P6 no frontend. Build, TypeScript, Biome nos arquivos alterados e 89 testes aprovados. Conferidos em Chromium com dados simulados os layouts de 1366 × 768 e 1920 × 1080, retorno, posição intermediária do indicador e modais. Alterações posteriores ao pacote v0.1.5.

## P6 · Ambientação dinâmica · 15/12/2026

P6 implementado com amostras de 24 × 14 pixels e cache de 128 artes. Biome, TypeScript, build, oito testes direcionados, cargo check e formatação de nexus-desktop passaram. Chromium com IPC simulado cobriu hover, troca de seleção, sagas, persistência, movimento reduzido e fallback sem acesso aos pixels. Validação nativa no D5.

## P4 · Busca global · 15/12/2026

P4 implementado. Biome nos sete arquivos, TypeScript, build e cinco testes de navegação aprovados. Chromium com IPC simulado cobriu pesquisa, coleção, histórico, instalação, abertura, filtros e configurações. Controle simulado abriu teclado e ficha. Cabeçalho do Console conferido em 1280 e 1366 px. Validação nativa pendente.

## P3 · Início personalizável · 15/12/2026

Preferências locais versionadas por modo. Biome nos sete arquivos, TypeScript e build aprovados. Chromium com dados simulados confirmou ordem, fileira de coleção, jogos fixados, banner, recarga, cancelamento, restauração e salvamento independente no Console via controle simulado. Validação nativa no D5.

## P2 · Microinterações e transições · 15/12/2026

Biome nos oito arquivos, TypeScript e build aprovados. Chromium com IPC simulado confirmou a origem da transição da ficha, navegação no Console, Escape e retorno de foco na grade, além de movimento reduzido na navegação. Validação nativa prevista no D5.

## P1.1 · Avisos e carregamentos · 14/12/2026

Padronização ampliada no PC e Console. Em Chromium com IPC simulado, a mudança de tema gerou um aviso de sucesso e a Biblioteca se recuperou após nova tentativa. Validação nativa pendente.

## P1 · Abertura e avisos · 14/12/2026

P1 implementado no frontend. Biome, TypeScript e build passaram. Chromium com IPC simulado cobriu abertura, salto, movimento reduzido, aviso no Console e nova tentativa na Biblioteca. Validação nativa pendente.

## Apresentação · Marca e instalador · 14/12/2026

Frontend, Biome e cargo check offline aprovados. Fluxos de instalação, atualização, erro e remoção simulados. Gerar o instalador nativo com NOEL_PAYLOAD_EXE apontando para o novo launcher antes de distribuir. A versão instalada e os instaladores antigos permanecem inalterados.

## C4 · Revisão visual · 14/12/2026

C4 revisado em Chromium com IPC simulado. Fluxo da saga, menus Gerenciar e Coleções, WebM, teclado virtual e controle simulado. Conferir matriz em docs/design-2026-12/NOEL-C4.md.

## C3 · Temas personalizados · 14/12/2026

Catálogo personalizado em nexus.customThemes.v1 no armazenamento local da WebView. A preferência theme_palette mantém o ID selecionado. Dados sem paleta correspondente usam o padrão. Validação em Chromium com IPC simulado. Falta conferir a experiência nativa em TV e controle físico.

## C3 · Temas e personalização · 14/12/2026

C3 no frontend. Verificação em Chromium com dados simulados nos modos PC e Console em 1280×720 e 1600×900. Tema, fundo da saga e símbolos de controle preservados ao recarregar. Validação nativa ainda pendente.

## C2 · Tipografia e leitura · 14/12/2026

C2 aplicado no frontend. Base Segoe UI Variable com fallback Segoe UI. Revisão em Chromium com dados simulados em 1280×720, 1536×864 e 1920×1080. Escala nativa do Windows e TV física pendentes.

## C1 · Cor funcional · 14/12/2026

C1 aplicado no frontend. Amostras com CSS compilado no Chromium em dez paletas, duas variantes e cinco estados. Contraste mínimo de 5,57:1. Teste de regressão em ThemeContrast.test.js. Ainda falta revisão em TV física.

## D4 · Console e telas utilitárias · 14/12/2026

D4 implementado. 76 testes passaram, TypeScript e Vite concluídos. Fluxo de fundo e retorno à seleção validado com dados simulados no Chromium em 1600×900 com gamepad simulado e 1280×720 com teclado e movimento reduzido. Falta conferir na TV com controle físico.

## D3.3 · Ficha, coleções, conquistas e Replay · 14/12/2026

Ficha com navegação entre seções, edição identificada, galeria 16:9 com foco restaurado e filtros de DLC por loja, nome e instalação. Hall da Fama com capas completas em Estatísticas e Perfil Gamer. Revisados capítulos do Replay e diálogo de conquistas.
TypeScript, Vite, Biome e 75 testes offline aprovados. O teste de navegação emitiu aviso sobre o elemento HTML search. Chromium com dados simulados confirmou o filtro da coleção, galeria, DLCs, seções, Hall da Fama, Replay e conquistas. Falta verificar o aplicativo nativo e o controle físico.

## D3.2 · Complementos por plataforma e capas · 14/12/2026

Na Biblioteca, os servidores de teste, trilhas sonoras e ferramentas com um jogo principal identificável na mesma loja ficam em Plataformas e instalações → Ferramentas e complementos. O botão principal ignora as instalações auxiliares. O agrupamento é calculado sem excluir cadastros. As capas da linha do tempo, do Início e da grade usam a imagem completa sobre um fundo desfocado.
Verificação em cópia da biblioteca com Hades e Galactic Civilizations III na Epic, Rainbow Six Siege e Fallout 76 na Steam. A identificação usa sufixos conhecidos e título normalizado. Sem correspondência inequívoca na mesma loja, o cadastro continua acessível separadamente.

## D3.2 · Linha do tempo das franquias · 14/12/2026

Linha por lançamento com datas desconhecidas ao final e categorias com texto e cor. Emuladores pode ser combinado com a categoria. O PC permite ordenar por nome e tempo jogado e recupera a seleção ao voltar da ficha.
O catálogo fornece ano e subséries, mas nem sempre informa o tipo de edição. A interface usa as divisões existentes, o ano e indícios no título. Série principal é a classificação padrão. Discos avulsos dependem de marcação explícita e sistema conhecido. Nenhum registro foi alterado. Validar no WebView2 e com controle físico.

## D3.1 · Franquias e capas · 14/12/2026

Cartões horizontais com capas em leque e fundo personalizável por franquia no PC e no modo Console. Ajustado o preenchimento das capas e o hover no Início e na grade da Biblioteca.
Frontend validado com TypeScript, Vite, Biome e 69 testes. Chromium com dados simulados confirmou a escolha de fundo. Falta validar no WebView2 instalado.

## D2 · Início, Biblioteca e cadastro manual · 14/12/2026

Implementado no código, sem atualização da versão instalada. A fileira Continuar jogando precede as franquias. Grade com densidades P/M/G, lista, painel dividido, atalhos e diálogo de filtros. Cadastro manual com Jogo e Aplicativo, mudança de categoria e seleção da aba correspondente. D3.1 é o próximo lote previsto. Preservar o seletor de wallpaper e as tags de plataforma e controle.

- TypeScript, Vite e 67 testes do frontend em 20 arquivos aprovados. Biome verificou 101 arquivos sem erros nem avisos. A reorganização dos seletores resolveu os seis avisos do D1.
- Chromium com dados de demonstração em 1280 × 720 e 1600 × 900. Confirmados fileira completa a 720p, troca de densidade, retorno da ficha na posição de origem, lista, painel dividido, favoritos, filtro de plataforma, busca sem resultado e retorno de foco com Esc. Cadastro validado no navegador com IPC simulado.
- Rust com 122 testes aprovados e 13 ignorados. O teste de integração em SQLite temporário confirmou cadastro de aplicativo e troca de categoria nos dois sentidos sem mudar o ID. Nenhum jogo ou aplicativo foi executado. Permanecem a validação nativa no WebView2, diferenças de rustfmt fora das alterações do D2 e o aviso de manifestos do instalador.

## D1 · Navegação desktop · 14/12/2026

Implementação no frontend, sem instalação. Barra superior com quatro destinos principais, dez links em Mais, ações rápidas e faixa condicional para fixados e atividade. O Esc limpa a busca e devolve o foco à origem ou à navegação disponível. Sem mudanças no seletor de wallpaper.

- TypeScript, build Vite e 55 testes em 18 arquivos aprovados. Biome sem erros e com seis avisos anteriores de especificidade. Executáveis locais usados porque o pnpm não conseguiu resolver a versão 10.24.0 pelo registro.
- Chromium com dados de demonstração, larguras de 480, 640, 800, 1000, 1280 e 1600 px. Barra e menu sem cortes horizontais. Tab percorreu os dez links, Esc fechou o menu e Ctrl+K abriu a Biblioteca. Contrastes calculados nos dez temas para texto secundário sobre superfície elevada (mínimo 7,36:1) e borda da busca sobre a superfície (4,07:1).
- Rust com 122 testes aprovados e 13 ignorados. Pendências anteriores de rustfmt, Clippy estrito nos scripts de build do desktop e instalador e cargo-audit ausente. Falta conferir o aplicativo nativo no WebView2. D2 a D4 e lote 5 pendentes.

## Auditoria de design · 14/12/2026

[Diagnóstico, imagens e plano](docs/design-2026-12/NOEL-Auditoria.md) disponíveis. Início e Biblioteca inspecionados em Chromium com dados de demonstração e artes locais. Cinco propostas visuais para avaliação. D1 implementado posteriormente. D2 a D4 pendentes. Lote 5 em espera para validação conjunta de design, estabilidade e desempenho.

## Estabilização · lote 4 · 14/12/2026

Implementados 4A, 4B e 4C. Home e biblioteca recuperam a rolagem por entrada de navegação. Coleções da Home aplicam o filtro selecionado. A interface agrupa atualizações, controla vídeos por visibilidade e suspende a leitura contínua do controle sem dispositivo conectado ou com a página oculta. Sessões preservam frações entre leituras e rejeitam alterações tardias após encerramento ou recuperação.

- 122 testes automáticos Rust passaram e 13 ficaram ignorados. Clippy estrito aprovado nos quatro crates do núcleo. TypeScript, 50 testes em 17 arquivos e build Vite aprovados. Biome sem erros, com seis avisos de especificidade CSS anteriores.
- Permanecem diferenças anteriores do rustfmt no shell desktop, instalador e Hydra, aviso de manifestos no instalador e cargo-audit indisponível.
- Cópia temporária com 1.876 jogos e 28 sessões íntegra. Não havia coleções pessoais nessa cópia. O teste de navegação usou uma coleção sintética. Nenhum jogo foi aberto e nenhuma versão instalada.
- Lote 5 pendente. Medir a janela real, latência, uso de recursos e comportamento em partida, incluindo minimizar, suspender e retornar.

## Estabilização · lote 3 · 14/12/2026

Implementados abertura orientada aos dados locais, manutenção adiada, cache paginado, monitoramento por PID durante a partida e pausa cooperativa do trabalho automático. A primeira limpeza bem-sucedida de ícones antigos grava a preferência interna `icon_cleanup_v1`.

- Workspace Rust com 121 testes automáticos aprovados. Após os ajustes finais, 56 testes de núcleo e integração passaram novamente. Validações adicionais do catálogo Epic, lotes Steam e abertura em cópia local aprovadas.
- 44 testes de interface aprovados em 16 arquivos com um trabalhador compartilhado. Corrigido o isolamento do DOM e da simulação de rolagem entre testes. TypeScript, build Vite e Clippy estrito dos quatro crates do núcleo aprovados.
- Continuam seis avisos CSS, diferenças preexistentes de rustfmt no desktop, instalador e Hydra, aviso de manifestos do linker do instalador e ausência do cargo-audit.
- Medianas até o painel local de 658 e 688 ms em debug. Detalhes em PERFORMANCE.md. Não houve instalação, autenticação ou abertura de jogos. Falta validar janela e consumo em partida real. Próximo lote previsto para fluidez da interface e precisão das sessões.

## Estabilização · lote 2 · 14/12/2026

Implementado sobre os arquivos do lote 1. A migração 0013 adiciona índice de softwares, assinaturas de importação e prazos de consulta Steam. O núcleo grava até 32 itens por transação e reprocessa individualmente em caso de falha. A atualização local de conquistas e a verificação de Recomps acontecem uma vez no fluxo de abertura.

- Passaram 118 testes automáticos Rust do workspace e duas validações locais executadas separadamente. Dez testes opcionais ficaram fora desta rodada. Clippy estrito aprovado nos quatro crates do núcleo. O instalador mantém o aviso de manifestos do linker. Persistem diferenças de formatação fora dos arquivos do lote e cargo-audit está indisponível.
- Catálogo local Epic v2 com 552 registros lidos e 488 jogos-base. O erro histórico não se repetiu. Cache truncado e BOM UTF-8 cobertos por teste.
- Cópia temporária preservou 1.876 jogos, 2.171 vínculos, 55 instalações, 42.663 conquistas e 28 sessões. Integridade e chaves estrangeiras aprovadas. Benchmark e limites em PERFORMANCE.md.
- Nenhuma autenticação ou instalação realizada. A próxima validação deve medir abertura e trabalho em segundo plano na aplicação em execução. Lote 3 pendente.

## Estabilização · lote 1 · 13/12/2026

Implementado sobre a versão 0.1.4. A migração 0012 arquiva vínculos sem apagar o cadastro. O núcleo reserva a escrita antes de consultar dados em transações de gravação, limita novas tentativas a importações idempotentes e preserva o controle de cancelamento da operação mais recente. A tela de Integrações diferencia execução parcial e cancelada. A fusão automática no início foi desativada. Um catálogo local vazio de Hydra ou GameWave mantém a última lista conhecida.

- Testes Rust do workspace em modo offline com WinLibs no PATH e diretório de compilação sem espaços. 114 aprovados e 10 ignorados, incluindo validações de máquina. Desktop e instalador compilaram em perfil de teste. O linker GNU avisou sobre múltiplos manifestos no instalador. Nenhuma distribuição foi instalada.
- TypeScript, Vite e 41 testes Vitest aprovados com um worker e isolamento. Biome com seis avisos globais. Clippy estrito aprovado nos quatro crates Rust. Rustfmt aprovado em nexus-core e nexus-database, com divergências preexistentes em outros módulos. cargo-audit indisponível.
- Testes de regressão cobrem escritores WAL independentes, restauração de favoritos e sessões, falha SQLite injetada durante descoberta, substituição da operação ativa, cancelamento durante requisição e resultados parciais.
- Migração testada em cópia temporária. Permaneceram 1.876 jogos, 2.171 vínculos, 54 instalações, 42.663 conquistas e 28 sessões. Verificações de integridade e chaves estrangeiras aprovadas. O banco em uso não foi alterado.
- Pendências de validação em execução real incluem sincronização autenticada e medição de conflitos sob carga. O lote 2 não foi iniciado.

## Big Picture (9/9 etapas) + Modo PC (9/9 etapas) + Otimização · 09/12/2026

- **Big Picture concluído (Etapas 1–9):** Galeria Cinema 16:9 + Filmstrip centralizado + Lightbox tela cheia (`92vw × 88vh`), configurações do jogo com carrosséis de plataformas/consoles (GameCube/Wii separados, PS5, Switch 2, Xbox One / Series X|S) e status com ícones, Etapa 7 (Wishlist sincronizada com Steam `IWishlistService` + Steam Store BRL + IsThereAnyDeal API v2 + capas SteamGridDB editáveis + itens manuais) e Etapa 9 (Configurações com credenciais unificadas no cofre do Windows e preview ao vivo de temas).
- **Modo PC redesenhado (Etapas 1–9):** AppShell, Home (Hero ampliado, capas 2:3 `w-56`, estojos de sagas e fileira Minhas coleções em leque), Página do jogo (Hero, Galeria Cinema 16:9, DLCs da Steam, cards de status e plataforma/console), Biblioteca (barra enxuta + filtros recolhíveis + capas `224px`), Conquistas (galeria 2:3 + visualizador modal ao vivo), Estatísticas & Replay (4 seções + largura `1920px`), Armazenamento (disco selecionado em largura total + barra segmentada), Wishlist visual, Clássicos/Recomps (barra e destaque visual do console selecionado) e Configurações/Integrações.
- **Otimização e limpeza:** code splitting com `React.lazy` por rota + `manualChunks` no Vite, `content-visibility: auto` e `decoding="async"` em listas grandes, remoção de ícones em cache (`purge_cached_icons`) e correção dos 4 avisos de `clippy` em `game_media.rs`.

## Big Picture · etapa 6 · 05/12/2026

Resumo por unidade em largura total, distribuição do tamanho medido por plataforma e lista completa de instalações por tamanho. Troca de disco, abertura de detalhes e retorno à instalação verificados com controle simulado em 720p e 1080p. Revisão com controle físico pendente. [Roteiro e capturas](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 5 · 05/12/2026

Semana e ranking revisados, entrada direta no Replay e seleção individual nos destaques. TypeScript, build de produção e 37 testes do frontend passaram. Fluxo conferido com controle e IPC simulados em 720p e 1080p. Validação no executável com controle físico pendente. [Prévia e roteiro](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 4 · 05/12/2026

A grade de Conquistas usa o catálogo completo, lembra o jogo por filtro e abre o detalhe da fonte exibida. Build, TypeScript e 36 testes de frontend passaram. Navegação validada em prévia de navegador com controle simulado em 720p e 1080p. Revisão no executável com controle físico pendente. [Roteiro e capturas](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 8 · 05/12/2026

Emuladores e Recomps recebeu a grade responsiva com memória por filtro, cadastro e acesso à descoberta de ROMs e de ports GameWave. Build Vite, TypeScript e 32 testes passaram. [Atalhos e capturas no palácio de memórias](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Biblioteca do Big Picture · etapa 3 · 05/12/2026

Grade responsiva com catálogo completo, foco por filtro e retorno ao mesmo jogo. TypeScript, build de produção e 27 testes passaram. Prévia com 157 itens em 720p e 1080p; validação nativa com controle físico pendente. [Roteiro e capturas](docs/big-picture/PALACIO_DE_MEMORIAS.md).

## Big Picture · etapa 2 da página do jogo · 04/12/2026

Home aprovada. Página do jogo implementada e em revisão, com ação principal junto ao logo e acesso direto à galeria pelo direcional. O roteiro por aba, o método de trabalho, as validações e os exemplos visuais estão no [Palácio de memórias do Big Picture](docs/big-picture/PALACIO_DE_MEMORIAS.md).

**Última atualização:** `2026-12-05`
**Fase atual:** **FASE 6 — Experiência Premium (CONCLUÍDA!)**

## Home do Big Picture · revisão dos estojos (04/12/2026)

As 167 sagas reconhecidas no inventário desta revisão têm cor e emblema cadastrados por ID. O estojo compõe a estampa e até três capas a partir dos jogos da saga. A Home mantém o ranking de 24 sagas do dashboard. Sagas futuras recebem o estojo padrão. A fileira **Minhas coleções** abre coleções pessoais pelo controle e exibe o mesmo leque de capas soltas.

Validação do frontend com TypeScript, build de produção e 23 testes aprovados. A prévia no Chrome verificou a abertura das duas fileiras e o retorno à coleção selecionada.

---

## 1. Objetivos da Fase Atual (Fase 6 — Concluída)
- [x] **Temas e Paletas de Cor (`themes.ts` + `index.css` + `uiStore.ts` + `SettingsPage.tsx`):** 5 temas escuros selecionáveis ao vivo (*Obsidian Blue*, *Steam Slate*, *Midnight Emerald*, *Crimson Forge*, *OLED Pure Black*) com aplicação instantânea via CSS variables e persistência em `user_preferences` (`theme_palette`) + `localStorage`.
- [x] **Bandeja do Windows (System Tray) & Modo Leve (`src-tauri/src/lib.rs` + `SettingsPage.tsx`):** ícone nativo na bandeja do Windows (`tauri/tray-icon`) com menu (*Abrir NEXUS*, *Modo Console*, *Sair do NEXUS*), restauração por clique esquerdo e toggles configuráveis para minimizar para a bandeja ao fechar (`minimize_to_tray_on_close`) ou ao iniciar um jogo (`minimize_to_tray_on_launch`).
- [x] **NEXUS Replay / Wrapped (`/replay`, `ReplayPage.tsx`):** retrospectiva visual em 5 slides (com navegação `←`/`→` e modo pôster completo) 100% alimentada pelos dados reais do SQLite (Arquétipo Gamer, MVP #1 com capa `2:3` sem cortes, Top 5, Sagas dominantes, DNA de Gêneros, Ecossistema de Plataformas e Cartão Replay).
- [x] **Console Mode / Big Picture (`/console`, `ConsoleModePage.tsx` + `ConsoleCards.tsx` + `ConsoleGameDetailOverlay.tsx` + `useConsoleGamepad.ts`):** interface tela cheia 10-foot com loop Gamepad ref-backed (1 item por toque, trava de eixo, gatilhos `LT`/`RT` para filtros/sub-abas, `LB`/`RB` para abas), todas as 8 seções do PC adaptadas (Início com indicadores verticais `▲`/`▼` + animação vertical + mosaico de Franquias, Biblioteca em capas `2:3` full-bleed, Conquistas, Estatísticas em 4 sub-abas, Armazenamento com barra segmentada, Wishlist, Emuladores & Recomps e Configurações em 2 colunas com preview ao vivo), overlay de detalhes (`Y`) e sorteador (`Start`).
- [x] **Franquias e Sagas + Qualidade de Vida:** prateleira universal de Franquias no topo da Home com sub-séries (`Remakes / Remasters`, `Clássicos`, `Emuladores`, `Recomps`, `Série Principal`, `Spin-offs`), catálogo local de anos + edição manual de ano de lançamento em qualquer jogo/ROM/Recomp, filtro configurável de AppIDs legados de Mac (Steam) e prioridade automática para Steam em jogos agrupados.

### Fases Anteriores (Fases 0–5 — Concluídas)
- [x] Criar migration `0007_phase5_collections_tags_wishlist.sql` (`collections`, `collection_games`, `tags`, `game_tags`, `wishlist_items` + índices) e modelos de domínio em `crates/nexus-domain/src/organization.rs` (`DynamicCollectionRules`, `CollectionView`, `TagView`, `WishlistItemView`, `RandomizerInput`/`Result`, `ExportBackupResult`).
- [x] Implementar **Coleções Manuais e Coleções Dinâmicas** (regras auto-atualizáveis estilo Steam por plataforma, instalado, favoritos, backlog, unidade/disco, gênero, tag, horas jogadas e % conquistas) + **Tags Personalizadas** com cores em `OrganizationService` (`crates/nexus-core/src/organization.rs`) + 17 comandos IPC tipados em Tauri.
- [x] Implementar **Biblioteca em Modo Split-View (Painel Steam)** (`SteamSplitView.tsx` + `LibraryPage.tsx`): coluna lateral virtualizada com acordeão de coleções e lista compacta navegável por teclado (`↑`/`↓`) + painel direito ao vivo, **Tamanho de capas P/M/G**, toggle rápido **"Pronto para jogar"** e ordenações por **% de Conquistas** e **Recém-adicionados**.
- [x] Implementar **Redesign estilo Steam da Página de Detalhes** (`GameDetailContent.tsx` reutilizável em `/game/:gameId` e no Split-View): Hero Banner full-bleed com ambient glow, **Action Bar** fixa (`▶ JOGAR`, `TEMPO DE JOGO`, `ÚLTIMA SESSÃO`, `ARMAZENAMENTO`, `CONQUISTAS`, popover `Coleções` e menu `⚙ Gerenciar`), **Vitrine de Conquistas** (últimas desbloqueadas + próxima conquista recomendada), **Tags & Coleções** editáveis no local e **Diário de Sessões do Jogo** (`list_game_play_sessions`).
- [x] Implementar **Sorteador Determinístico ("O que jogar agora?" / Play Next)** (`RandomizerModal.tsx` + `SplitMix64`): filtros combináveis (instalados, nunca jogados, limite de tempo, coleção, tag, disco), semente reproduzível e 3 sugestões alternativas.
- [x] Implementar **Wishlist Local (`/wishlist`)** (`WishlistPage.tsx`), **Barra Segmentada de Armazenamento estilo Steam** em `StoragePage.tsx` (barra proporcional colorida por plataforma por disco) e **Exportação & Backup Seguro** em `SettingsPage.tsx` (JSON legível sem credenciais/tokens + backup online SQLite via `VACUUM INTO`).
- [x] Melhorias pós-Fase 5 concluídas: correção de serialização `BacklogStatus::Completed100` (`completed_100` + alias `completed100`) e `AuthMethod::OpenId` (`openid`), **redesign completo de Estatísticas e Perfil Gamer (`StatisticsPage.tsx`)** com Hall da Fama em proporção `2:3` sem cortes (`GameArtwork fit="contain"` + ambient blur), plataformas interativas, DNA Gamer e curadoria real inicial da biblioteca (`23` em `completed_100`, `12` em `playing`, `147` em `paused`, com backups e logs de reversão).

---

## 2. Todos os 14 Provedores Implementados e Validados com Dados Reais (2026-12-01)

1. **Steam:** bibliotecas `H:\` e `D:\` (`36` instalados), capas/banners locais + Steam Web API opt-in + `steam://install` / `uninstall` + dependências cruzadas automáticas.
2. **Epic Games Launcher:** registro 64-bit + `Win64\EpicGamesLauncher.exe`, EOS isolado, parser `.item` + `catcache.bin` offline (`507` jogos base + capas/banners `cdn1.epicgames.com`).
3. **GOG GALAXY:** cópia temporária somente leitura de `galaxy-2.0.db` filtrada para `gog_*`, metadados ricos, `GameTimes`, `WebCache` local e aliases multiplataforma.
4. **Amazon Games (Fase 2C):** `client_detected = true`, `485` jogos únicos (`Entitlements.sqlite` DPAPI autorizado + `GameInstallInfo`/`ProductDetails`), capas oficiais `m.media-amazon.com`, `amazon-games://play/<id>`, `secure.sqlite` 100% ignorado.
5. **EA App (Fase 2D):** `client_detected = true` (`v13.735.2.6250`), `34` jogos únicos da biblioteca adquirida (`origin_*` + `WebCache` + horas jogadas) + parser `.mfst` / `__Installer\installerdata.xml`.
6. **Ubisoft Connect (Fase 2D):** `client_detected = true` (`v172.0.13225`), `46` jogos únicos (parser protobuf/YAML nativo `cache\configuration\configurations` + `WebCache` + CDN `ubistatic3-a.akamaihd.net`) + dependência cruzada em `Tom Clancy's The Division 2` (`0` duplicatas).
7. **Rockstar Games Launcher (Fase 2D):** `client_detected = true` (`v1.0.106.2879`, identificação multifatorial PE `VersionInfo` em Rust puro), `titles.dat` cifrado ignorado, dependência cruzada validada em `GTA: San Andreas - The Definitive Edition` (`0` duplicatas).
8. **Battle.net (Fase 2E):** `client_detected = true` (`v2.53.8.17986`), `World of Warcraft` em `H:\Games\World of Warcraft` (`48,1 GB`), edição/flavor `wowf` (`Classic Era / Forever (_forever_)`) em `game_editions`, `battlenet://WoW`.
9. **Xbox / Microsoft Store (Fase 2F):** `client_detected = true` (`v2701.1001.24.0`, `325 ms`), **`15` jogos adquiridos** (`1` instalado: `Minecraft Launcher` em `C:\XboxGames\Minecraft Launcher` com `WinrtAumid` `Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft` + `14` adquiridos via `AsyncCache.db` com `StoreId` e capas oficiais `store-images.s-microsoft.com`) rigorosamente separados de **`61` jogos do Histórico Game Pass** (`former_subscription`, exibidos apenas no filtro **"Histórico Game Pass"**), zero alterações em `WindowsApps`.
10. **Hydra Launcher (Aba `/hydra`):** leitor LevelDB/Snappy em Rust puro (`1` ativo instalado: `Cities: Skylines II`).
11. **Hytale Launcher:** `patchline.json` + `HytaleClient.exe` + card somente leitura de mundos (`Chap1`), `45` mods filtráveis e tamanho real no `C:`.
12. **GameWave (Aba `/gamewave`):** `library.json` (`1` port instalado: `Conker's Bad Fur Day · CBFD-Recompiled`), catálogo com capas (`2.941` ports + `223` jogos web externos).
13. **Horizon Launcher (Experimental):** `1` instância instalada (`Minecraft — Horizon`) + card somente leitura de mundos (`Save The`), mods (`OptiFine`), `20` resource packs, `3` shaders e tamanho real no `C:`.
14. **Manual Provider:** CRUD completo + execução direta sem shell.

---

## 3. Pendências / Bloqueios Conhecidos

### Revisão Big Picture — 2026-12-03
- Home usa as fileiras reais completas em `ConsoleHomeRows`, com seleção e rolagem horizontal independentes por fileira; voltar de franquias preserva o ponto anterior. Transição vertical contínua por transform, sem remontar fileiras, respeitando movimento reduzido.
- Página do jogo com banner, capa, lojas, ação explícita de jogar/instalar, favoritos, visão geral, sessões e gerenciamento de status/loja padrão. Instalação reutiliza `request_install_game` nas lojas já suportadas, sem novos comandos IPC.
- Conquistas do Console priorizam dados Steam e mantêm uma fonte alternativa por jogo quando Steam está indisponível; detalhes usam somente a loja escolhida para conquistas (Steam prioritária), ícones, descrição/raridade e filtros Todas/Desbloqueadas/Pendentes. Banco real inspecionado por cópia temporária: Batman Arkham Knight tem 113 Steam (90 desbloqueadas) e 113 Xbox (cache Galaxy); a UI não soma mais as duas fontes.
- Sincronização Steam solicita `l=brazilian` para estado e schema; pt-BR depende da tradução disponibilizada pelo jogo e requer nova sincronização explícita. Não foram alterados manualmente dados de conquistas nem executada sincronização remota nesta sessão.
- Estatísticas separadas em semana, ranking, plataformas/sessões e Replay de quatro capítulos (protagonista, Top 5, sagas, retrato). Replay identifica o período como todo o histórico, sem apresentar totais vitalícios como dados anuais.
- Disco filtrado ocupa toda a largura superior; barra mantém proporções reais. Temas aplicados por tokens a canvas, superfícies, bordas, foco, navegação e detalhes, inclusive transparências; paletas também selecionáveis diretamente.
- Validação: TypeScript, Biome (55 arquivos), 11 testes Vitest, `cargo fmt --all -- --check`, 35 testes `cargo test -p nexus-core --lib --offline`, `cargo clippy -p nexus-core --lib --offline -- -D warnings` e Vite build aprovados. Build mantém aviso conhecido de chunk >500 kB. Conferência Playwright com fixtures exclusivas de teste em 1440×900 e 1280×720: posição horizontal preservada, transição intermediária real, movimento reduzido, contagem 90/113, instalação disponível sem execução, disco em largura total, mudança efetiva de tema e nenhum erro JS.
- Limites: controle físico, execução real de instalação e tradução retornada ao vivo pela Steam não foram testados. Alterações pré-existentes em `Cargo.lock` e `GameGrid.tsx` foram preservadas.



- **Auditoria Cargo (`cargo-audit`):** ainda não instalado globalmente; opcional via `cargo install cargo-audit`.
- **Limitações honestas de APIs externas:** Battle.net (`CachedData.db` não armazena biblioteca não instalada) e Rockstar (`titles.dat` cifrado) não possuem catálogo local em texto claro nem API pública oficial de biblioteca completa.

---

## 4. Histórico de Testes (2026-12-02; validação atual de 2026-12-03 na seção 3)

- `cargo fmt --all -- --check`: **PASSOU** (0 diffs)
- `cargo clippy -p nexus-domain -p nexus-database --all-targets -- -D warnings`: **PASSOU** (0 warnings, 0 erros)
- `cargo test -p nexus-database`: **PASSOU** (`18/18` testes aprovados — incluindo Franquias/Sub-séries universais, Catálogo local de anos, Toggle de AppIDs de Mac da Steam, deduplicação multiplataforma, FTS5, sessões e armazenamento)
- `cargo check -p nexus-desktop` (incluindo `tauri/tray-icon` e workspace completo): **PASSOU** (0 warnings, 0 erros)
- `pnpm --filter @nexus/desktop exec tsc --noEmit`: **PASSOU** (0 erros)
- `pnpm --filter @nexus/desktop exec biome check .`: **PASSOU** (`47` arquivos, 0 erros, 0 warnings)
- `pnpm --filter @nexus/desktop test -- --run` (Vitest): **PASSOU** (`2/2` testes)
- `pnpm --filter @nexus/desktop build` (Vite): **PASSOU** (`dist/` gerado em `5,24 s`)

---

## 5. Próximos Passos Pós-Fase 6 (Opcionais)
1. **Build Release Windows (`.exe` / instalador NSIS/MSI)** via `pnpm tauri build`.
2. **Curadoria da Biblioteca Real (Lotes 2 a 7):** revisão opcional dos jogos pausados/zerados com conquistas altas.
3. **Auditoria de dependências (`cargo-audit`)** e otimização de bundle frontend (code-splitting por rota).

### Ajustes após revisão dos prints — 2026-12-03

- Home do Big Picture reformulada com destaque no jogo, capas sem metadados repetidos, fileiras reais e transição vertical; posições horizontais preservadas. Franquias com altura natural e mosaico maior, sem esticamento.
- Página do jogo usa seleção explícita e navegação espacial pelo controle, independente do foco nativo da WebView; ações continuam usando os comandos existentes.
- Conquistas priorizam Steam quando há dados; sem dados Steam, mostram uma loja disponível identificada, sem somar contagens entre lojas. Nenhuma nova integração ou alteração de banco nesta revisão.
- Validação desta revisão: TypeScript, Biome (55 arquivos), 11 testes Vitest e build Vite; Playwright com fixtures em 1440×900/1280×720, incluindo D-pad/A/B via Gamepad API, foco nativo removido e preservação de rolagem. Controle físico não validado. Nenhum jogo ou instalação real executado. Aviso de bundle >500 kB permanece.

### Navegação, descrições e gerenciamento no Big Picture — 2026-12-03

- Conquistas: movimento horizontal permanece na mesma linha; prioriza o card vizinho em vez dos filtros superiores. Ranking: cima/baixo navega para a linha anterior/seguinte, preservando a coluna conforme a geometria real da grade.
- Detalhes > Gerenciar: seletor de artes reutilizado do PC com suporte ao controle. Alterações de capa atualizam biblioteca, Home, conquistas e estatísticas. Recomps/GameWave podem ser removidos com confirmação e opção de preservar histórico; nenhum arquivo de jogo é apagado.
- Emuladores & Recomps: botão Adicionar Recomp e atalho X; cadastro de título, plataforma e executável/script validado pelo backend existente. Texto e seletor de arquivos ainda usam teclado/seletor nativo.
- Descrições vazias: `fill_missing_game_description` recebe apenas UUID canônico; consulta Steam e fallback GOG por IDs/aliases existentes, sem adivinhar por título. Preserva descrições já preenchidas, limita timeout/resposta, converte HTML em texto e guarda no SQLite para uso offline. Outras lojas continuam usando os dados importados disponíveis. Corrigido preenchimento de descrições vazias na descoberta.
- Validação: TypeScript, Biome (57 arquivos), 12 testes frontend, 39 testes core, 18 testes database (1 teste real ignorado), rustfmt, Clippy core e build Vite aprovados. Playwright validou os cinco fluxos com Gamepad API e mutações simuladas; respostas reais públicas Steam (208650) e GOG (1207658924) conferidas sem alterar a biblioteca real.
- Pendente: `cargo check -p nexus-desktop` falhou no windres por espaços no caminho. Tentativa de alias temporário bloqueada pelo ambiente; revisão automática da escalada não pôde concluir por limite de uso (não foi uma decisão de insegurança). Novo IPC de descrição requer recompilar/reiniciar o backend. Controle físico e operações reais de cadastro/remoção não executados. Aviso do bundle >500 kB permanece.

- Regressão adicional corrigida: ao reativar uma camada após fechar um modal, o controle amostra os botões antes de aceitar novos comandos, impedindo que o mesmo B feche também a página por trás. Teste unitário cobre pressão ocorrida entre as amostragens; fluxos Playwright repetidos após a correção.

### Descrições complementares, teclado virtual e 10 temas — 2026-12-03

- PC e Big Picture: página do jogo > Visão geral/Sobre > **Buscar ou editar descrição**. Busca ScreenScraper, Wikipedia em português e IGDB, priorizando resultados em português. Associação ao jogo original/edição é confirmada pelo usuário; nenhum resultado por título é aplicado automaticamente. Steam/GOG continuam preenchendo descrições vazias por IDs conhecidos.
- Configurar fontes: credenciais de API exclusivamente no Windows Credential Manager; Wikipedia dispensa chave. ScreenScraper exige credenciais de desenvolvedor aprovadas; IGDB usa app Twitch. DeepL API Free traduz para pt-BR somente por ação explícita, com chave própria e identificação da tradução. Português das fontes não é necessariamente pt-BR.
- Fonte, idioma, créditos e edição manual aparecem junto à descrição. Cache SQLite e proteção de texto existente; migration aditiva `0008_description_sources.sql` testada em banco temporário, não aplicada ao banco real nesta sessão. Candidatos expiram em 24 h e só podem ser aplicados ao jogo da consulta. Sem segredos no SQLite.
- Teclado virtual do Console: A em campos de texto abre letras/acento/símbolos; direcional navega, A digita, X apaga, Y insere espaço, LB/RB move cursor, LT alterna maiúsculas, RT símbolos, Start conclui e B cancela. Herda todas as cores do tema e bloqueia comandos da camada inferior. Seletor de arquivos do Windows continua nativo.
- Cinco temas novos: Amethyst Night, Amber Arcade, Arctic Teal, Sakura Dusk e Copper Studio; total 10 no PC/Console. Alteram fundo, superfícies, bordas e destaque; escolha usa a persistência existente.
- Validação: 14 testes frontend; TypeScript/Biome; build Vite; 41 testes core + 18 database (1 real ignorado); rustfmt e Clippy core. Playwright em 1280×720 com Gamepad API simulada confirmou teclado/isolamento/tema e busca/seleção/aplicação/créditos com IPC simulado. Wikipedia consultada de verdade (Majora's Mask, 2.535 caracteres), sem alterar biblioteca. ScreenScraper/IGDB/DeepL ainda não validados com credenciais reais; controle físico não testado.
- Pendente: recompilar backend Tauri para novos comandos/migration. Check nativo segue bloqueado por windres com caminhos contendo espaços; tentativa anterior de alias temporário não autorizada pelo ambiente, e revisão automática da escalada não concluiu por limite de uso. Bundle Vite continua acima de 500 kB. Não há novo executável gerado nem encerramento de fase.

### APIs em Configurações, softwares e galeria — 2026-12-03

- Configurações PC: `APIs de descrições` junto às seções Steam/SteamGridDB. Big Picture: Configurações > APIs de descrições, com navegação e teclado virtual. Mesmos nomes de credenciais no cofre, sem migração/recadastro; IGDB primeiro, ScreenScraper/DeepL opcionais. Editor do jogo agora só busca/edita/vincula referências.
- Seletor de artes do Console: margem interna de rolagem e foco desenhado dentro do card, incluindo borda sobre a imagem; não cresce para fora do viewport. Validado com 25 artes simuladas em 1280×720.
- Softwares Steam: classificação oficial `IStoreService/GetAppList` com `include_games=false`/`include_software=true`, usando a chave Steam já configurada. Executa na sincronização Steam ou botão `Separar softwares da Steam` em Configurações. AppIDs ficam em cache para novas descobertas. Sem heurística por título e sem exclusão de jogos/arquivos/histórico.
- Biblioteca PC/Console possui filtro Softwares; jogos são a visão padrão. Softwares saem da Home, recomendações, conquistas agregadas, totais/horas/rankings/plataformas/backlog/sessões semanais e NEXUS Replay. Permanecem no armazenamento, histórico individual e exportação/backup.
- Detalhes PC/Console > Imagens e avaliações: até seis screenshots locais, ampliação inline e cache offline. Jogos vinculados Steam consultam appdetails; ISOs/Recomps/qualquer item podem selecionar o jogo original no editor IGDB e usar `Vincular imagens e avaliações`, sem sobrescrever a descrição.
- Notas identificadas: Metacritic PC quando fornecido pela Steam; crítica agregada IGDB separada e com contagem. Nunca converte a nota IGDB em Metacritic nem inventa zero quando indisponível. Referência original e data visíveis; nem todas as edições possuem nota. Referência IGDB persistida por ID e atualizada explicitamente, sem adivinhação por título.
- Segurança/cache: migration aditiva 0009 `game_media`; screenshots JPEG até 4 MiB, até seis por jogo, hosts exatos autorizados, HTTPS sem redirects, protocolo local por UUID/índice apenas. Chaves nunca em SQLite ou logs. Biblioteca real não alterada nesta rodada.
- Evidências: TypeScript/Biome (63 arquivos)/14 testes frontend/build Vite; 43 testes core + 19 database (1 real ignorado), rustfmt/Clippy core. Regressão cobre exclusão de softwares de estatísticas sem apagar sessões/armazenamento, fontes/limites de notas/cache/UUID. Playwright validou Configurações, teclado/salvar API, ação de classificação, galeria/notas e foco de artes com IPC simulado. Consultas públicas reais: Portal 2 retornou Metacritic 95; Batman Arkham Knight retornou screenshots sem Metacritic.
- Limites: classificação autenticada Steam e consulta IGDB com credenciais do usuário não executadas nesta rodada. Controle físico não validado. Novo check nativo ainda falhou em windres por espaços no caminho do cache deste ambiente; frontend/core aprovados, shell novo não validado em executável. Usuário informou ter recompilado a versão anterior; estas mudanças requerem nova recompilação. Bundle ~888 kB, aviso >500 kB permanece.

### Galerias automáticas — 2026-12-04

A galeria inicia em segundo plano com prioridade para instalados. Passaram 47 testes do core, 19 do banco e 16 da interface, além do fluxo Big Picture com IPC simulado. O build da interface passou. O check nativo parou no windres com o caminho contendo espaços.

### Home e logos — 2026-12-04

Home da Etapa 1 verificada com controle simulado em 1280×720 e 1920×1080. TypeScript, Vite, 49 testes do core e 19 do banco aprovados (1 teste de máquina ignorado). Busca de logos implementada, validação autenticada no executável pendente.

Big Picture · 05/12/2026. Emuladores & Recomps ganhou seleção horizontal por sistema, pixel art do console e ícones da plataforma. TypeScript, build e 34 testes de frontend passaram. Biome aprovou os arquivos alterados. A verificação global ainda aponta a formatação de RecompsPage.tsx e avisos de CSS.

### Central de Franquias no Console — 21/12/2026

- Home Console exibe até 25 franquias após a priorização existente, seguidas do card Ver todas as franquias. Biblioteca ganhou filtro Franquias, com catálogo completo visível ordenado por nome e grade virtualizada. A timeline existente é aberta sem trocar para PC, e B restaura a seleção. Nenhuma alteração de dados, IPC ou Home PC.
- Testes de regressão da fileira, navegação por teclado equivalente ao controle, catálogo além de 25 e retorno da timeline adicionados. Validação: 96 testes frontend, TypeScript, Biome global (124 arquivos) e build Vite aprovados. Validação física do controle, empacotamento e publicação não realizados nesta manutenção.
