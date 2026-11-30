# ADR-0002: Toolchain Windows MSVC vs GNU para Tauri 2 e APIs WinRT

- **Status:** Atualizada na Fase 1 (WinLibs MinGW-w64 adotado com sucesso na Fase 1; MSVC permanece opção recomendada para Fase 2F/7)
- **Data:** 2026-11-30
- **Resultado Empírico da Fase 1:** Como o ambiente não possuía privilégios administrativos e o disco `C:` tinha espaço limitado (`16,2 GB` iniciais), instalamos `BrechtSanders.WinLibs.POSIX.MSVCRT` (`16.2.0`, escopo de usuário, ~250 MB) compatível com `stable-x86_64-pc-windows-gnu`. Removendo `cdylib` (exclusivo de mobile) de `nexus-desktop` e usando `CARGO_TARGET_DIR` sem espaços (para `windres`), todo o workspace + executável Tauri 2 `nexus-desktop.exe` compilou, linkou e passou em 100% dos testes e Clippy. Para a Fase 2F (bindings WinRT Xbox) e empacotamento NSIS (Fase 7), reavaliaremos migrar para MSVC se houver qualquer limitação de ABI WinRT.
- **Contexto:** A inspeção real do ambiente em `2026-11-30` mostrou que o toolchain Rust instalado é `stable-x86_64-pc-windows-gnu` (v`1.100.1`), e o **Microsoft Visual C++ Build Tools** não está instalado (`vswhere`/`cl`/`link` ausentes). Além disso, o disco `C:` possui `16,2 GB` livres.
- **Análise das Opções:**
  1. **Migrar para `stable-x86_64-pc-windows-msvc` + VS 2022 Build Tools (Recomendada):**
     - Linkagem estática nativa de `WebView2LoaderStatic.lib` (suportada oficialmente pelo Tauri 2 no Windows).
     - Compatibilidade total com `windows-rs`, bindings WinRT (necessários para Xbox/AppX na Fase 2F) e empacotamento NSIS sem DLLs extras manuais.
     - Requer ~6–8 GB em `C:` (ou instalação direcionada) e autorização do usuário para instalação global.
  2. **Manter `stable-x86_64-pc-windows-gnu` temporariamente:**
     - Evita instalação imediata de Build Tools, mas não linka `WebView2LoaderStatic.lib` (exige distribuir `WebView2Loader.dll` ao lado do executável) e aumenta o risco de incompatibilidades ABI com crates nativos Windows/WinRT.
- **Decisão Recomendada:** Solicitar ao usuário autorização para instalar **Visual Studio 2022 Build Tools** (workload `Desktop development with C++` + Windows SDK) e ativar `stable-x86_64-pc-windows-msvc` antes de iniciar a Fase 1, monitorando o espaço livre no drive `C:`.
- **Consequências:** Garante builds reproduzíveis e compatibilidade nativa completa da Fase 1 à Fase 7 (NSIS).
