# ADR-0002: Toolchain Windows MSVC vs GNU para Tauri 2 e APIs WinRT

- **Status:** Proposta (Aguardando decisão e autorização do usuário antes da Fase 1)
- **Data:** 2026-11-30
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
