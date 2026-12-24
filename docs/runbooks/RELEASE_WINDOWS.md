# Runbook: release Windows do NOEL

Procedimento para gerar, verificar e publicar a release Windows, com o registro dos incidentes da v0.1.10 e suas causas. Use este documento antes de refazer qualquer parte do processo.

## 1. Pré-requisitos

- **Toolchain GNU** (`stable-x86_64-pc-windows-gnu`) e MinGW no PATH (`objdump`, `windres`). A toolchain MSVC padrão não tem `link.exe` nessa máquina (ver ADR-0002).
- **Diretório de target sem espaços** (ex.: `C:/noel-target`). O MinGW `windres` falha com espaços.
- **GitHub CLI** (`gh`). Se o Git recusar o repositório por *dubious ownership*, rode os comandos do `gh` a partir de uma pasta fora do repositório com `--repo emanuelsobral/noel`. Não altere a configuração global do Git sem pedir.
- **Python** para gerar o `.zip` portátil (o `Compress-Archive` não carrega nesta máquina).
- **Quebras de linha**: `core.autocrlf=true` nesta máquina. Ver seção 6 antes de mexer em migrações.

## 2. Build

```powershell
$env:PATH = "<mingw>\bin;" + $env:PATH
$env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-gnu"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-release.ps1 -TargetDir C:/noel-target
```

O script gera, em `C:/noel-target/release/`:

| Arquivo | Uso |
| --- | --- |
| `nexus-desktop.exe` | App (`Noel.exe` no instalador e no zip) |
| `WebView2Loader.dll` | Carregada pelo `Noel.exe`; fica na mesma pasta |
| `noel-setup.exe` | Instalador interno. **Não é o artefato publicado** (ver seção 3) |
| `noel-setup-bootstrap.exe` | **Artefato de setup publicado** (arquivo único) |

Antes de publicar, rode os gates do `AGENTS.md`: `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `pnpm exec tsc --noEmit`, `biome check` (a partir de `apps/desktop`) e `vitest`.

## 3. Artefatos da release

Apenas três assets (pedido explícito do mantenedor):

1. `Noel_<versão>_x64-setup.exe` = cópia de `noel-setup-bootstrap.exe`.
2. `Noel_<versão>_x64-portable.zip` = `Noel.exe` (cópia de `nexus-desktop.exe`) + `WebView2Loader.dll`. Gerar com `zipfile` do Python.
3. `RELEASE_NOTES.md`.

Não publicar `Noel.exe` avulso, DLL avulsa nem `SHA256SUMS.txt`. Um `Noel.exe` sem a DLL ao lado falha com "WebView2Loader.dll não foi encontrado".

## 4. Verificação antes de publicar

1. **Imports do setup**: `objdump -p Noel_<versão>_x64-setup.exe | grep "DLL Name"` não pode listar `WebView2Loader.dll`.
2. **Teste isolado do app**: copie `%LOCALAPPDATA%\NEXUS\data` (`nexus.db`, `-wal`, `-shm`) para uma pasta temporária. Inicie `nexus-desktop.exe` com `LOCALAPPDATA` apontando para essa pasta (via `Start-Process`, com a variável de ambiente definida antes). Espere 30 s: o processo não pode ter saído. Confira `_sqlx_migrations` e o log da cópia. **Nunca teste contra o banco real.** Encerre só o processo que você iniciou.
3. **Asset publicado**: baixe o setup da release e compare o SHA-256 com o arquivo local.
4. Código de saída `101` do app significa pânico. Como o app é GUI, o erro não aparece na tela. Procure a causa no log e no código de inicialização (`apps/desktop/src-tauri/src/lib.rs`, closure de `setup`).

## 5. Publicação

```bash
gh release upload vX.Y.Z <setup.exe> <portable.zip> --repo emanuelsobral/noel --clobber
gh release upload vX.Y.Z RELEASE_NOTES.md --repo emanuelsobral/noel --clobber   # asset .md
gh release edit vX.Y.Z --notes-file RELEASE_NOTES.md --repo emanuelsobral/noel  # corpo da release
gh release delete-asset vX.Y.Z <nome> --repo emanuelsobral/noel --yes           # um nome por vez
```

Atenção: `--notes-file` atualiza só o **corpo** da release. O asset `RELEASE_NOTES.md` é separado e precisa de novo upload.

Confirme depois com `gh release view vX.Y.Z --repo emanuelsobral/noel --json assets`.

## 6. Migrações: regra de checksum (crítico)

O SQLx grava o SHA-384 de cada migração aplicada em `_sqlx_migrations`. Ao iniciar, compara com os bytes do arquivo compilado. **Qualquer diferença de byte, inclusive fim de linha, faz o app recusar iniciar.** Nesse caso o app sai com código `101` logo após o log "Inicializando".

Regras:
- Não editar migrações já aplicadas em nenhum banco. Mudança de schema é sempre um arquivo novo (`00NN_*.sql`).
- Não alterar fim de linha de arquivos de migração. Com `autocrlf=true` o checkout local pode ter CRLF, enquanto o banco pode ter o checksum da versão LF.
- Para diagnosticar: calcule `sha384` de cada arquivo em `crates/nexus-database/migrations/` e compare com `_sqlx_migrations.checksum` (em hexadecimal maiúsculo). Use uma cópia do banco, nunca o original.

Follow-up pendente: fixar o fim de linha das migrações com `.gitattributes` (`crates/nexus-database/migrations/*.sql text eol=lf`). Isso **não** pode ser feito sem normalizar os checksums da `0014`, porque o banco do mantenedor tem o checksum da versão CRLF dela.

## 7. Registro de incidentes: v0.1.10 (24/12/2026)

### 7.1 Setup mostrava "WebView2Loader.dll não foi encontrado"
- **Causa**: `noel-setup.exe` importa `WebView2Loader.dll` estaticamente. O Windows mostra esse erro quando a DLL não está na mesma pasta, antes de qualquer código rodar.
- **Diagnóstico errado no início**: testei um `noel-setup.exe` de `target/` que era resíduo de outro build e não importava a DLL. Sempre teste o **binário publicado** (hash igual ao do asset).
- **Correção**: crate `noel-setup-bootstrap` (`apps/installer/bootstrap/`), commit `5da2b75`. Ele embute o setup e a DLL, extrai os dois para uma pasta temporária privada e executa o setup de lá. Só o `MessageBoxW` usa `unsafe`, por isso o crate não herda os lints do workspace.

### 7.2 App abria e fechava após atualizar
- **Causa**: `0012_archive_provider_links.sql` e `0013_incremental_sync.sql` estavam com CRLF no checkout de trabalho. O banco tinha o checksum da versão LF (que é o blob do Git). O SQLx recusou a inicialização e o app saiu com código `101`.
- **Diagnóstico**: cópia do banco; comparação de SHA-384 por arquivo; execução do `Noel.exe` com `LOCALAPPDATA` apontando para uma cópia. Com os checksums alinhados na cópia, o app iniciou e aplicou a `0015`.
- **Correção**: restaurar `0012` e `0013` para os bytes do blob (LF). Nenhuma alteração no banco. O conteúdo versionado não mudou.
- **Resultado**: confirmado pelo mantenedor ("voltou a funcionar").

### 7.3 Build pelo script falhava com `link.exe`
- **Causa**: o script usa a toolchain padrão (MSVC), que não tem linker nesta máquina.
- **Correção**: definir `RUSTUP_TOOLCHAIN=stable-x86_64-pc-windows-gnu` antes de chamar o script (seção 2).

## 8. Estado e pendências

- Commits: `3d68f93` (release v0.1.10) e `5da2b75` (bootstrap do setup), ambos em `origin/main`. A tag `v0.1.10` **não existe** nem localmente nem no remoto; o histórico de tags é irregular (há tags até `v0.1.9`, sem `v0.1.7`, `v0.1.8` nem `v0.1.10`). Decida antes de criar tag nova.
- v0.1.11: commit `e3cfcda`, tag `v0.1.11` e release publicada no GitHub com setup, zip portátil e `RELEASE_NOTES.md`. Rótulo "64 bits" em Recomps.
- v0.1.12: Xbox Series X|S com plataforma e imagem próprias em Recomps. Release publicada com os mesmos três assets, depois do commit e da tag `v0.1.12`.
- Migrações `0010` e `0014` estão com CRLF no disco e no banco do mantenedor (SHA-384 confere). Não normalize esses dois arquivos sem antes atualizar os checksums no banco, porque o app recusa iniciar se o arquivo mudar.
- Branch local `backup/local-pending-2026-12-24` (`e3f538a`), **não** enviada.
- Pasta `releases/v0.1.10/` (gitignored) ainda tem `Noel.exe` e `SHA256SUMS.txt` antigos, que não estão na release publicada.
- Nesta máquina, `gh` não está no PATH. Está em `C:\Program Files\GitHub CLI\gh.exe`.
- Follow-up da seção 6 (`.gitattributes` + normalização de checksums) não feito.
