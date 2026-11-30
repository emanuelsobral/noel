# SECURITY.md — Arquitetura de Segurança e Privacidade

**Versão:** 2.0 (Fase 0 — Baseline de Segurança)  
**Princípio:** Segurança por padrão; nenhuma funcionalidade pode comprometer isolamento, privacidade ou integridade do sistema para ser entregue mais rápido.

---

## 1. Modelo de Ameaças (Threat Model)

| Superfície de Ataque | Ameaça | Mitigação Obrigatória |
|---|---|---|
| **Fronteira WebView ↔ Rust (IPC)** | XSS ou conteúdo de metadados malicioso tentando invocar comandos arbitrários ou ler arquivos do SO | Tauri 2 Capabilities mínimas; nenhum comando genérico de shell/FS; validação estrita no backend por UUID canônico |
| **Parsers de Arquivos Locais** | Manifestos corrompidos, JSON gigante (OOM), path traversal (`..\`) em `installdir`/`LaunchExecutable` | Limite de tamanho de leitura antes de parsear; canonicalização e verificação de prefixo de caminho; parsers seguros em Rust sem `unsafe` |
| **Execução de Jogos / Launchers** | Command injection via argumentos ou protocolos URI manipulados | Uso de `Command::new(exe).args(vec)` sem invocar `cmd.exe /C`; lista explícita de esquemas URI permitidos (`steam`, `com.epicgames.launcher`, `amazon-games`, `uplay`, `battlenet`, `goggalaxy`, `origin2`, `rockstar`, `https`) |
| **Conteúdo Web Externo (GameWave / Links)** | Página web externa obtendo acesso à bridge IPC do Tauri | Proibido carregar URLs externas na WebView principal; abrir URLs `https://` validadas no navegador padrão ou processo totalmente isolado sem Tauri IPC |
| **Credenciais e Tokens** | Vazamento em SQLite, JSON exportado, logs ou crash dumps | Armazenamento exclusivo no **Windows Credential Manager** (`keyring`); redação automática no `tracing`; exports filtram qualquer dado sensível |
| **Diretórios Protegidos e Anticheat** | Conflito com EasyAntiCheat/Vanguard/BattlEye ou quebra de integridade do WindowsApps | Zero injeção de DLL, zero hooks, zero leitura de memória de jogos, zero modificação de ACL/posse de `WindowsApps`, zero alteração de prioridade/afinidade de processos |

---

## 2. Política de Capabilities do Tauri 2 e CSP

### Capabilities (`apps/desktop/src-tauri/capabilities/default.json`)
- Conceder **exclusivamente** as permissões estritamente necessárias à janela principal `main` (gerenciamento básico de janela + eventos internos + comandos explícitos do NEXUS).
- **Proibido** habilitar escopos amplos de `fs`, `shell:allow-execute` genérico ou `http` irrestrito para o frontend. Todas as chamadas HTTP externas (APIs de provedores, download de capas) são executadas exclusivamente pelo backend Rust com `reqwest` (TLS verificado, timeouts e limites de tamanho).

### Content Security Policy (CSP)
```text
default-src 'self';
img-src 'self' asset: https://asset.localhost data:;
style-src 'self' 'unsafe-inline';
font-src 'self';
script-src 'self';
connect-src 'self' ipc: http://ipc.localhost;
object-src 'none';
base-uri 'none';
frame-ancestors 'none';
```
*(Sem scripts externos, sem iframes de terceiros, sem carregamento remoto direto de imagens não cacheadas/validadas pelo backend.)*

---

## 3. Autenticação e Proteção de Credenciais (Fase 3+)

- **Fluxos autorizados:** OAuth 2.0 + PKCE (ou OpenID para Steam) abertos no **navegador padrão do sistema**, com callback loopback validado (`http://127.0.0.1:<porta_efemera>/callback`) contendo verificação de `state` criptográfico aleatório e expiração curta.
- **Proibições absolutas:**
  - Nunca pedir nem capturar senhas de contas Steam, Epic, GOG, Xbox, Battle.net, EA, Ubisoft ou Rockstar dentro do NEXUS.
  - Nunca contornar MFA/2FA.
  - Nunca ler cookies de navegadores nem extrair tokens de sessão de arquivos privados de outros launchers (`account.dat`, `.keys\*`, `accounts.json`, `ConnectSecureStorage.dat`, `Cookies`).
- **Persistência de segredos:** tokens OAuth / chaves de API informadas voluntariamente pelo usuário vão exclusivamente para o **Windows Credential Manager** com service name `com.nexus.gaminghub.<provider>`. O SQLite guarda apenas um `account_ref` opaco.

---

## 4. Validação de Caminhos, URLs e Lançamento

Antes de salvar ou executar qualquer `LaunchTarget` (inclusive no `Manual Provider` e futuro `Custom Provider Engine`):

1. **Executáveis locais:** validar que o arquivo existe, é arquivo regular (não diretório), possui extensão permitida (`.exe`, `.lnk` resolvido e revalidado) e está contido no diretório autorizado.
2. **Protocolos URI:** validar o esquema contra a allowlist estrita de protocolos de launchers suportados e rejeitar caracteres de controle (`\r`, `\n`, `\0`) e metacaracteres perigosos.
3. **Argumentos manuais:** armazenados como vetor estruturado (`Vec<String>`), nunca concatenados em linha de comando de shell.
4. **Download e cache de imagens (Fase 5):** verificar esquema `https://`, limite máximo de bytes (ex.: `10 MB`), magic bytes do formato (`PNG`, `JPEG`, `WebP`) e decodificação/re-encode seguro via crate `image` antes de gravar no cache.

---

## 5. Logs Sanitizados, Privacidade e Diagnósticos

- **Sanitização estruturada:** camada dedicada de redação no `tracing` garante que campos ou padrões contendo `token`, `authorization`, `cookie`, `api_key`, `secret`, `password`, `bearer` sejam substituídos por `[REDACTED]`.
- **Relatórios de diagnóstico:** gerados sob demanda com redação de nome de usuário do Windows (`%USERPROFILE%` no lugar de `C:\Users\<nome>`) e exclusão total de credenciais e identificadores sensíveis.
- **Telemetria:** zero telemetria enviada por padrão; nenhuma comunicação de rede ocorre sem ação explícita ou configuração ativada pelo usuário.
- **Operações não destrutivas:** descoberta é 100% somente leitura; remoção de jogos, limpeza de cache ou exclusão de dados do NEXUS exige confirmação explícita.
