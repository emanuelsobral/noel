# ADR-0007: Instalador de arquivo único e distribuição Windows

- **Status:** Aceita
- **Data:** 2026-12-24
- **Contexto:** Na v0.1.10, o instalador `noel-setup.exe` importa `WebView2Loader.dll` estaticamente. Executado sozinho, o Windows exibia "WebView2Loader.dll não foi encontrado" e o instalador não abria. O `Noel.exe` avulso tem o mesmo problema. Além disso, a migração de uma instalação existente falhou por causa de checksum (ver `docs/runbooks/RELEASE_WINDOWS.md`, seção 7).
- **Decisão:**
  1. O setup publicado é um executável único, `noel-setup-bootstrap.exe` (crate `apps/installer/bootstrap/`). Ele embute o instalador real e `WebView2Loader.dll`, extrai os dois para uma pasta temporária privada e executa o instalador de lá. Remove a pasta temporária ao final.
  2. O bootstrap não herda `[workspace.lints]`, porque precisa de uma única chamada `unsafe` (`MessageBoxW`) para exibir erros antes da interface. Fora isso, o código segue as regras do workspace.
  3. A release traz apenas três assets: o setup, o `.zip` portátil (com `Noel.exe` e a DLL na mesma pasta) e `RELEASE_NOTES.md`. Não se publica `Noel.exe` avulso.
  4. Builds de release usam a toolchain GNU com MinGW nesta máquina, pelo `scripts/build-release.ps1`.
- **Consequências:**
  - **Positivas:** o usuário baixa um único arquivo que funciona sem configuração extra. O `.zip` portátil continua funcionando, porque a DLL fica ao lado do exe.
  - **Negativas:** o setup ocupa cerca de 39 MB, porque embute o app e a DLL. O bootstrap depende de uma pasta temporária gravável. Qualquer mudança no instalador exige rebuild do bootstrap, e o script já cuida disso.
  - **Riscos a monitorar:** o `Noel.exe` continua dependendo da DLL ao lado. Se a release voltar a publicá-lo avulso, o erro volta.
- **Alternativas consideradas:**
  - Linkar o loader estaticamente: exige toolchain MSVC com `WebView2LoaderStatic`, que não está instalada nesta máquina.
  - Publicar `Noel.exe` avulso junto com a DLL: rejeitado pelo mantenedor, porque confunde o usuário.
