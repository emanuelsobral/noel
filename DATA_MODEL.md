# DATA_MODEL.md — Modelo Universal de Jogos e Persistência SQLite

## Central de Franquias — migração 0014

- `franchise_preferences`: ID automático (slug estável) ou `custom:<uuid>`, nome, chave normalizada única, marcadores de criação manual e ocultação.
- `franchise_membership_overrides`: chave composta franquia + ID canônico do jogo, ação include/exclude; FKs com cascata e índice por jogo. As alterações são transacionais, não alteram propriedade, instalação, horas nem conquistas. Remover a preferência automática restaura a classificação sem apagar jogos; fusões de jogos preservam os vínculos, com exclusões prevalecendo em conflitos.
- Catálogo e dashboard usam a mesma composição da classificação automática com preferências manuais; franquias criadas ou já editadas podem conter um único jogo ou ficar vazias (vazias não são exibidas na Home).

## D2 · Classificação manual · 14/12/2026

Sem migração. O campo `games.game_kind` recebe `manual` para jogo manual e `software` para aplicativo. A origem continua sendo `manual`. A edição atualiza o mesmo ID em transação. As consultas de deduplicação por caminho e título separam software de jogos. Na ausência de `is_software`, o cadastro manual mantém o comportamento anterior de jogo.

## 14/12/2026 · Lote 4

Sem alteração de esquema. A duração persistida em play_sessions permanece em segundos inteiros. Somente sessões ativas recebem checkpoints ou finalização, preservando a maior duração confirmada na transação. Eventos atrasados não reabrem sessões concluídas ou recuperadas.

## Sincronização incremental · migração 0013

- `steam_software_ids` indexa os AppIDs válidos da preferência de classificação. A preferência e o índice são atualizados na mesma transação. O catálogo online só é renovado automaticamente depois de 24 horas desde a última atualização válida.
- `discovery_fingerprints` guarda SHA-256 e instante da última gravação por vínculo e fonte. O prazo de 24 horas limita a reutilização. Mudanças de vínculo, arquivamento, remoção de instalação ou alteração do estado ou caminho normalizado invalidam os registros. A leitura dos manifestos continua necessária.
- `steam_achievement_checks` armazena um hash do identificador da conta, AppID, motivo e instante de nova tentativa. AppID vazio representa privacidade da conta. Essa tabela não cria conquistas nem atribui percentuais.

## Arquivamento de vínculos · migração 0012

A coluna `provider_games.is_archived` começa em 0. A visão `active_provider_games` filtra os vínculos para a biblioteca, detalhes, descoberta de dependências, armazenamento e monitor de sessões. A chave única por provedor e identificador externo continua valendo para vínculos arquivados. A reimportação atualiza o vínculo original, preservando o UUID, sessões, conquistas e preferências. A limpeza automática não altera a opção manual de ocultar jogos.

As transações de gravação usam `BEGIN IMMEDIATE` para obter o acesso de escrita antes da primeira leitura. O upsert idempotente de descoberta admite até duas novas tentativas após SQLITE_BUSY, inclusive os códigos estendidos. Cada tentativa reinicia toda a transação e respeita o timeout de 10 s da conexão. Não há repetição automática de ações manuais destrutivas.

**Versão:** 2.0 (Fase 0 — Baseline do Modelo de Dados)  
**Banco de dados:** SQLite 3 via SQLx (WAL, `PRAGMA foreign_keys = ON`, FTS5)

---

## 1. Modelo Conceitual Universal

Um jogo no NEXUS **nunca** é reduzido a um nome + executável. O domínio separa explicitamente identidade, propriedade, instalação física, método de execução e telemetria local:

```mermaid
erDiagram
    games ||--o{ game_editions : "possui edicoes"
    games ||--o{ provider_games : "vinculado a"
    providers ||--o{ provider_games : "importa"
    providers ||--o{ accounts : "autentica"
    provider_games ||--o{ entitlements : "concede direito"
    provider_games ||--o{ installations : "instalado em"
    installations ||--o{ launch_targets : "inicia via"
    installations ||--o{ launcher_dependencies : "requer launcher"
    games ||--o{ play_sessions : "registra"
    games ||--o{ playtime_snapshots : "consolida horas"
    games ||--o{ achievements : "define"
    games ||--o{ dlcs : "possui"
    games ||--o{ game_tags : "etiquetado"
    collections ||--o{ collection_games : "agrupa"
    games ||--o{ collection_games : "pertence a"
```

### Conceitos Centrais
1. **Jogo Canônico (`games`):** identidade principal exibida na biblioteca (ex.: *Red Dead Redemption 2*, *World of Warcraft*). Armazena preferências consolidadas (plataforma preferencial, status de backlog, favorito, oculto, nota pessoal) e campos bloqueados pelo usuário (`locked_fields_json`).
2. **Edição (`game_editions`):** Standard, Deluxe, Ultimate, Remaster, ou flavor específico (ex.: Battle.net `wowf` Classic Era vs Retail `wow`).
3. **Provedor de Importação (`provider_games`):** registro bruto e imutável da origem (ex.: Steam `appid=1547000`, Epic `AppName`, GOG `releaseKey`), sempre preservado mesmo quando agrupado sob um único jogo canônico.
4. **Direito de Acesso (`entitlements`):** diferencia claramente:
   - `OwnedPermanent` (compra permanente confirmada)
   - `Subscription` (PC Game Pass, EA Play, Ubisoft+, Prime)
   - `FreeClaimed` (gratuito resgatado)
   - `FreeToPlay`
   - `FamilyShared`
   - `LocalUnmanaged` (jogos locais/manuais/Hydra sem prova de licença comercial)
   - `CatalogAvailable` (item de catálogo como GameWave **não** possuído nem instalado)
   - `Unknown`
5. **Origem Comercial vs Provedor de Importação:** um jogo pode ter sido comprado na Steam (`commercial_origin = steam`), importado pelo Steam Provider e exigir `launcher_dependency = rockstar` ou `ubisoft`.
6. **Instalação (`installations`):** localização física no disco (`install_path`, `volume_serial`, `size_bytes`, `install_state`: `Installed | Incomplete | MissingVolume | Uninstalled`).
7. **Launch Target (`launch_targets`):** método autorizado e validado para execução (`ProtocolUri`, `ValidatedExecutable`, `WinRtAumid`, `ProviderCommand`, `ExternalBrowserUrl`), com política de execução e argumentos permitidos.
8. **Launcher Dependency (`launcher_dependencies`):** relação explícita indicando qual cliente precisa estar instalado/ativo para aquela instalação (ex.: `The Division 2` → Steam + Ubisoft Connect).

### Tipos de Jogos Suportados (`game_kind`)
`Native`, `LauncherDependent`, `DrmFree`, `WebGame`, `Portable`, `Subscription`, `Indie`, `Manual`, `Emulated` (futuro), `ConsoleCatalog` (futuro).

---

## 2. Política de Deduplicação e Agrupamento

Quando o mesmo jogo existe em múltiplas lojas (ex.: Steam + GOG + Epic), o NEXUS agrupa sob um único registro `games` **sem jamais excluir os registros `provider_games`, `entitlements` ou `installations` originais**.

### Regras de Correspondência e Score de Confiança
Nunca agrupar apenas por igualdade simples de string. O motor calcula um `confidence_score` (`0.0` a `1.0`) combinando sinais:
- **Match Determinístico (`1.00`):** mesmo identificador externo canônico (`igdb_id`, `steam_app_id` mapeado, `steamgriddb_id`) ou mesma pasta física real no disco (`canonical_install_path` idêntico entre launcher primário e launcher dependente).
- **Match Forte (`0.85–0.99`):** título normalizado idêntico + mesma desenvolvedora + ano de lançamento compatível (±1 ano) + tipo compatível.
- **Match Ambíguo (`0.55–0.84`):** similaridade alta de nome com divergência de edição/ano/desenvolvedora → **não agrupa automaticamente**; cria registro em `import_conflicts` solicitando decisão manual do usuário.
- **Reversibilidade:** todo agrupamento guarda `grouping_origin` (`Automatic | Manual`) e pode ser desfeito (`Ungroup`) restaurando o registro `provider_game` para seu próprio `game` canônico sem perda de dados.

---

## 3. Política de Reconciliação de Horas Jogadas

Horas de fontes distintas **nunca são somadas indiscriminadamente**. O banco armazena separadamente:

| Fonte (`playtime_source`) | Armazenamento | Papel |
|---|---|---|
| `OfficialPlatform` | `playtime_snapshots` (por `provider_game_id` + `account_id`) | Total oficial reportado pela API da plataforma (ex.: Steam `playtime_forever`) |
| `NexusTracked` | Soma imutável de `play_sessions` concluídas no NEXUS | Histórico granular local com início, fim, duração e executável |
| `ThirdPartyImported` | `playtime_snapshots` | Horas importadas de fontes externas (ex.: GOG DB, Hydra) |
| `ManualAdjustment` | `playtime_snapshots` | Ajuste explícito informado pelo usuário |

### Regra de Consolidação Exibida (`effective_playtime_seconds`)
1. Preservar todas as sessões locais em `play_sessions` indefinidamente, mesmo se o total oficial mudar.
2. Para jogos com total oficial confiável: `effective = max(official_total, official_baseline + nexus_delta_since_last_official_sync)` (evita dupla contagem quando tanto Steam quanto NEXUS registraram a mesma sessão).
3. Para jogos sem total oficial: `effective = nexus_tracked_total + imported_baseline + manual_adjustment`.
4. A interface permite inspecionar o detalhamento por fonte a qualquer momento.

---

## 4. Esquema Inicial SQLite / SQLx (Fase 1 — `0001_initial_schema.sql`)

Para evitar tabelas vazias prematuras (Seção 26), a Fase 1 cria apenas o núcleo relacional necessário ao MVP + proveniência + FTS5, mantendo chaves estrangeiras e colunas preparadas para evolução aditiva limpa nas Fases 2–6.

### Configurações Obrigatórias de Conexão (`nexus-database`)
```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
```

### Tabelas da Fase 1 (Migration `0001_initial_schema.sql`)

```sql
-- 1. Provedores registrados e estado local
CREATE TABLE providers (
    id TEXT PRIMARY KEY,                      -- ex: 'steam', 'manual'
    display_name TEXT NOT NULL,
    category TEXT NOT NULL,                   -- 'storefront' | 'publisher' | 'specialized' | 'manual' | 'custom'
    adapter_version TEXT NOT NULL,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    client_detected INTEGER NOT NULL DEFAULT 0,
    client_exe_path TEXT,
    client_version TEXT,
    detection_source TEXT,                    -- origem auditável da detecção
    last_detected_at TEXT,
    last_synced_at TEXT,
    last_error TEXT,
    updated_at TEXT NOT NULL
);

-- 2. Capacidades por provedor (espelhando matriz de capacidades)
CREATE TABLE provider_capabilities (
    provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    capability_key TEXT NOT NULL,             -- ex: 'discover_installed', 'launch', 'achievements'
    status TEXT NOT NULL,                     -- 'supported' | 'partial' | 'experimental' | 'requires_auth' | 'requires_client' | 'requires_config' | 'temporarily_unavailable' | 'unsupported' | 'unvalidated'
    notes TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (provider_id, capability_key)
);

-- 3. Jogos canônicos
CREATE TABLE games (
    id TEXT PRIMARY KEY,                      -- UUID v4/v7
    canonical_title TEXT NOT NULL,
    sort_title TEXT NOT NULL,
    game_kind TEXT NOT NULL DEFAULT 'native', -- 'native' | 'launcher_dependent' | 'drm_free' | 'web_game' | 'portable' | 'manual' ...
    backlog_status TEXT NOT NULL DEFAULT 'never_played',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    is_hidden INTEGER NOT NULL DEFAULT 0,
    preferred_provider_id TEXT REFERENCES providers(id) ON DELETE SET NULL,
    preferred_installation_id TEXT,
    description TEXT,
    developer TEXT,
    publisher TEXT,
    release_date TEXT,
    genres_json TEXT NOT NULL DEFAULT '[]',
    cover_cache_path TEXT,
    banner_cache_path TEXT,
    logo_cache_path TEXT,
    icon_cache_path TEXT,
    personal_notes TEXT,
    personal_rating INTEGER,                  -- 1..100 ou NULL
    locked_fields_json TEXT NOT NULL DEFAULT '[]', -- protege edições do usuário contra sobrescrita
    total_playtime_seconds INTEGER NOT NULL DEFAULT 0,
    last_played_at TEXT,
    data_source TEXT NOT NULL,                -- proveniência principal
    confidence REAL NOT NULL DEFAULT 1.0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 4. Edições / Flavors (ex.: Standard, Deluxe, WoW Classic Era 'wowf')
CREATE TABLE game_editions (
    id TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    edition_code TEXT NOT NULL,               -- ex: 'standard', 'deluxe', 'wowf'
    edition_name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (game_id, edition_code)
);

-- 5. Registro bruto por provedor (nunca deletado na deduplicação)
CREATE TABLE provider_games (
    id TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    edition_id TEXT REFERENCES game_editions(id) ON DELETE SET NULL,
    provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    external_id TEXT NOT NULL,                -- ex: Steam AppID '1030300'
    commercial_origin TEXT,                   -- ex: 'steam', 'epic', 'unknown'
    raw_title TEXT NOT NULL,
    entitlement_type TEXT NOT NULL DEFAULT 'unknown',
    grouping_origin TEXT NOT NULL DEFAULT 'automatic',
    grouping_confidence REAL NOT NULL DEFAULT 1.0,
    source_metadata_json TEXT NOT NULL DEFAULT '{}',
    last_seen_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (provider_id, external_id)
);

-- 6. Instalações físicas no disco
CREATE TABLE installations (
    id TEXT PRIMARY KEY,
    provider_game_id TEXT NOT NULL REFERENCES provider_games(id) ON DELETE CASCADE,
    install_path TEXT NOT NULL,
    normalized_path TEXT NOT NULL,
    volume_root TEXT,                         -- ex: 'H:\', 'D:\'
    size_bytes INTEGER,
    install_state TEXT NOT NULL DEFAULT 'installed', -- 'installed' | 'incomplete' | 'missing_volume' | 'uninstalled'
    discovery_source TEXT NOT NULL,           -- ex: 'steam_acf:H:\Games\Steam\steamapps\appmanifest_1030300.acf'
    last_verified_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 7. Alvos de inicialização autorizados
CREATE TABLE launch_targets (
    id TEXT PRIMARY KEY,
    installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
    target_kind TEXT NOT NULL,                -- 'protocol_uri' | 'validated_executable' | 'winrt_aumid' | 'external_browser_url'
    target_value TEXT NOT NULL,               -- ex: 'steam://rungameid/1030300' ou caminho validado
    working_dir TEXT,
    allowed_args_json TEXT NOT NULL DEFAULT '[]',
    monitor_process_name TEXT,
    is_default INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 8. Dependências de launchers obrigatórios
CREATE TABLE launcher_dependencies (
    installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
    required_provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    is_mandatory INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    PRIMARY KEY (installation_id, required_provider_id)
);

-- 9. Histórico de descobertas/sincronizações
CREATE TABLE discovery_runs (
    id TEXT PRIMARY KEY,
    trigger_kind TEXT NOT NULL,               -- 'startup' | 'manual' | 'provider_refresh'
    status TEXT NOT NULL,                     -- 'running' | 'completed' | 'partial' | 'cancelled' | 'failed'
    started_at TEXT NOT NULL,
    finished_at TEXT,
    summary_json TEXT NOT NULL DEFAULT '{}'
);

-- 10. Preferências do usuário
CREATE TABLE user_preferences (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- 11. Pesquisa instantânea FTS5
CREATE VIRTUAL TABLE games_fts USING fts5(
    game_id UNINDEXED,
    canonical_title,
    developer,
    publisher,
    genres,
    tokenize = 'unicode61 remove_diacritics 2'
);
```

### Evolução das Migrations
- **Fase 2A (`0002_phase2a_dedup_and_playtime.sql` — Aplicada):**
  - `import_conflicts` — registra correspondências ambíguas de deduplicação (`0.72–0.91`) sem forçar mesclagem automática.
  - `playtime_snapshots` — snapshots oficiais por `provider_game_id` + `source` (Steam Web API, GOG `GameTimes`), mantendo horas oficiais separadas de futuras sessões locais.
  - `game_external_aliases` — mapeamento determinístico cross-platform (ex.: `allGameReleases` do GOG mapeando `steam:<appid>` e `epic:<id>`) para deduplicação de alta confiança (`0.98`).
- **Fase 2B–2F:** `discovery_sources` detalhada, `metadata_sources`.
- **Fase 3:** `accounts` (sem tokens — apenas `account_ref` apontando para o Windows Credential Manager), `entitlements` detalhado, `subscriptions`, `sync_jobs`, `sync_history`.
- **Fase 4:** `achievements`, `achievement_progress`, `play_sessions`, `playtime_snapshots`, `notifications`.
- **Fase 5:** `collections`, `collection_games`, `collection_rules`, `tags`, `game_tags`, `dlcs`, `wishlists`, `image_cache`, `save_locations`, `audit_events`.

---

## 5. Exportação, Backup e Restauração

- **Backup consistente SQLite:** utiliza `VACUUM INTO` (ou SQLite Online Backup API) gravando em `%LOCALAPPDATA%\NEXUS\backups\nexus-YYYYMMDD-HHMMSS.db` antes de migrations destrutivas ou sob demanda do usuário.
- **Exportação JSON versionada (`schema_version = 1`):** exporta biblioteca canônica, coleções, tags, notas, status de backlog, avaliações, sessões e metadados personalizados. **Jamais** inclui tokens, credenciais ou chaves de API.

### Migration 0008 — Proveniência de descrições (2026-12-03)

- `game_description_sources`: uma linha por jogo (FK com cascade), fonte, título de referência, URL, idioma, créditos, texto original, indicadores de tradução/edição manual e data. Descrição exibida continua em `games.description`. Atualização do texto e proveniência é transacional.
- `description_candidates`: UUID opaco por candidato, FK do jogo, JSON do conteúdo e data. Aplicação valida jogo e validade de 24 horas; nova busca limpa candidatos anteriores do jogo e expirados.
- Migration aditiva validada em SQLite temporário; biblioteca real não migrada nesta sessão. `build.rs` monitora a pasta migrations para recompilar o migrator SQLx quando novos arquivos forem criados.
- Chaves e tokens nunca entram nessas tabelas; credenciais ficam no Windows Credential Manager.

### Galeria e softwares — 2026-12-03

- Migration `0009_game_media.sql`: uma referência/cache por `game_id`, FK cascade; payload JSON com ID IGDB/AppID Steam, fontes, notas opcionais, caminhos registrados de screenshots e data. Imagens em `cache/screenshots/<UUID>`; atualização grava novo cache antes de descartar os antigos arquivos registrados desse jogo.
- `games.game_kind` aceita `software`. Classificação Steam usa AppIDs oficiais em `user_preferences.steam_software_appids`; reaplicada na descoberta. Sem remoção de jogos ou sessões. `LibraryFilter.software_only` seleciona softwares; `include_software` permite exportações/diagnósticos completos.
- Softwares excluídos das consultas de estatísticas/achievements/dashboard; armazenamento e histórico individual preservados. Migration 0009 validada somente em banco temporário nesta rodada.

### Galerias automáticas — 2026-12-04

O payload de game_media aceita o ID RAWG, a origem da nota e URLs remotas ou caminhos de screenshots registrados no cache do jogo. Payloads anteriores continuam legíveis. A limpeza converte galerias desinstaladas em referências online.

### Home e logos — 2026-12-04

Migration 0010: logo_lookup_attempts registra somente UUID do jogo e instante da tentativa. O worker espera pelo menos 24 horas para repetir a busca e grava logo_cache_path condicionalmente se continuar vazio e desbloqueado.

### Wishlist Steam & Ofertas Multi-Loja — 2026-12-09

- Migration `0011_wishlist_sync_and_deals.sql`: estende `wishlist_items` com `source` (`'manual'` | `'steam'`), `steam_appid` (índice único parcial `idx_wishlist_steam_appid`), preço/desconto atual da Steam Store (`current_price_cents`, `original_price_cents`, `discount_percent`, `currency`), melhor oferta multi-loja e menor preço histórico do IsThereAnyDeal (`best_deal_store`, `best_deal_price_cents`, `best_deal_discount_percent`, `best_deal_url`, `historical_low_cents`) e `deals_updated_at`.
- Nenhuma credencial é salva no SQLite: a chave `itad_key` do IsThereAnyDeal reside exclusivamente no Windows Credential Manager (`com.nexus.gaminghub.descriptions`).
