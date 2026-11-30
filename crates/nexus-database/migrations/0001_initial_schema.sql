-- NEXUS Gaming Hub — Migration 0001: Initial Schema (Phase 1)
-- SQLite 3 (WAL + foreign_keys = ON + FTS5)

CREATE TABLE IF NOT EXISTS providers (
    id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    category TEXT NOT NULL,
    adapter_version TEXT NOT NULL,
    implementation_status TEXT NOT NULL DEFAULT 'implemented',
    validation_status TEXT NOT NULL DEFAULT 'unvalidated',
    is_enabled INTEGER NOT NULL DEFAULT 1,
    client_detected INTEGER NOT NULL DEFAULT 0,
    client_exe_path TEXT,
    client_version TEXT,
    detection_source TEXT,
    last_detected_at TEXT,
    last_synced_at TEXT,
    last_error TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_capabilities (
    provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    capability_key TEXT NOT NULL,
    status TEXT NOT NULL,
    notes TEXT,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (provider_id, capability_key)
);

CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY,
    canonical_title TEXT NOT NULL,
    sort_title TEXT NOT NULL,
    game_kind TEXT NOT NULL DEFAULT 'native',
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
    personal_rating INTEGER,
    locked_fields_json TEXT NOT NULL DEFAULT '[]',
    total_playtime_seconds INTEGER NOT NULL DEFAULT 0,
    last_played_at TEXT,
    data_source TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 1.0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS game_editions (
    id TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    edition_code TEXT NOT NULL,
    edition_name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (game_id, edition_code)
);

CREATE TABLE IF NOT EXISTS provider_games (
    id TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    edition_id TEXT REFERENCES game_editions(id) ON DELETE SET NULL,
    provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    external_id TEXT NOT NULL,
    commercial_origin TEXT,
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

CREATE TABLE IF NOT EXISTS installations (
    id TEXT PRIMARY KEY,
    provider_game_id TEXT NOT NULL REFERENCES provider_games(id) ON DELETE CASCADE,
    install_path TEXT NOT NULL,
    normalized_path TEXT NOT NULL,
    volume_root TEXT,
    size_bytes INTEGER,
    install_state TEXT NOT NULL DEFAULT 'installed',
    discovery_source TEXT NOT NULL,
    last_verified_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (provider_game_id, normalized_path)
);

CREATE TABLE IF NOT EXISTS launch_targets (
    id TEXT PRIMARY KEY,
    installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
    target_kind TEXT NOT NULL,
    target_value TEXT NOT NULL,
    working_dir TEXT,
    allowed_args_json TEXT NOT NULL DEFAULT '[]',
    monitor_process_name TEXT,
    is_default INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (installation_id, target_kind, target_value)
);

CREATE TABLE IF NOT EXISTS launcher_dependencies (
    installation_id TEXT NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
    required_provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    is_mandatory INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    PRIMARY KEY (installation_id, required_provider_id)
);

CREATE TABLE IF NOT EXISTS discovery_runs (
    id TEXT PRIMARY KEY,
    trigger_kind TEXT NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    summary_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS user_preferences (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_games_filter_sort
    ON games (is_hidden, is_favorite, sort_title);

CREATE INDEX IF NOT EXISTS idx_provider_games_game_id
    ON provider_games (game_id);

CREATE INDEX IF NOT EXISTS idx_installations_provider_game_id
    ON installations (provider_game_id, install_state);

CREATE INDEX IF NOT EXISTS idx_launch_targets_installation
    ON launch_targets (installation_id, is_default);

CREATE VIRTUAL TABLE IF NOT EXISTS games_fts USING fts5(
    game_id UNINDEXED,
    canonical_title,
    developer,
    publisher,
    genres,
    tokenize = 'unicode61 remove_diacritics 2'
);
