-- NEXUS Gaming Hub — Migration 0004: Phase 4 Universal Achievements & Passive Play Sessions
-- SQLite 3 (WAL + foreign_keys = ON)

CREATE TABLE IF NOT EXISTS achievements (
    id TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    external_game_id TEXT NOT NULL,
    api_key TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    icon_unlocked_url TEXT,
    icon_locked_url TEXT,
    is_hidden INTEGER NOT NULL DEFAULT 0,
    is_unlocked INTEGER NOT NULL DEFAULT 0,
    unlocked_at TEXT,
    rarity_percent REAL,
    source TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (game_id, provider_id, api_key)
);

CREATE TABLE IF NOT EXISTS play_sessions (
    id TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    installation_id TEXT REFERENCES installations(id) ON DELETE SET NULL,
    provider_id TEXT NOT NULL,
    exe_name TEXT,
    pid INTEGER,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    last_checkpoint_at TEXT NOT NULL,
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_achievements_game
    ON achievements (game_id, is_unlocked DESC, rarity_percent ASC);

CREATE INDEX IF NOT EXISTS idx_achievements_unlocked_at
    ON achievements (is_unlocked, unlocked_at DESC);

CREATE INDEX IF NOT EXISTS idx_play_sessions_game
    ON play_sessions (game_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_play_sessions_recent
    ON play_sessions (started_at DESC);
