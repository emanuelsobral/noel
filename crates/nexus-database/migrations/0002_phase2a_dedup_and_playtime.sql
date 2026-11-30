-- NEXUS Gaming Hub — Migration 0002: Phase 2A Deduplication, External Aliases & Official Playtime Snapshots
-- SQLite 3 (WAL + foreign_keys = ON)

CREATE TABLE IF NOT EXISTS import_conflicts (
    id TEXT PRIMARY KEY,
    candidate_game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    incoming_provider_game_id TEXT NOT NULL REFERENCES provider_games(id) ON DELETE CASCADE,
    provider_id TEXT NOT NULL,
    external_id TEXT NOT NULL,
    raw_title TEXT NOT NULL,
    confidence_score REAL NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    resolved_at TEXT,
    UNIQUE (candidate_game_id, incoming_provider_game_id)
);

CREATE TABLE IF NOT EXISTS playtime_snapshots (
    id TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    provider_game_id TEXT NOT NULL REFERENCES provider_games(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    playtime_seconds INTEGER NOT NULL,
    captured_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS game_external_aliases (
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    alias_provider_id TEXT NOT NULL,
    alias_external_id TEXT NOT NULL,
    source TEXT NOT NULL,
    PRIMARY KEY (alias_provider_id, alias_external_id, game_id)
);

CREATE INDEX IF NOT EXISTS idx_import_conflicts_status
    ON import_conflicts (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_playtime_snapshots_pg
    ON playtime_snapshots (provider_game_id, captured_at DESC);

CREATE INDEX IF NOT EXISTS idx_playtime_snapshots_game
    ON playtime_snapshots (game_id, source);

CREATE INDEX IF NOT EXISTS idx_game_external_aliases_lookup
    ON game_external_aliases (alias_provider_id, alias_external_id);
