-- NEXUS Gaming Hub — Migration 0006: Multi-Disc ROMs, Recomp Soft-Removal & Reimport Exclusions
-- SQLite 3 (WAL + foreign_keys = ON)

ALTER TABLE games ADD COLUMN is_removed_from_launcher INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS game_discs (
    id TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    provider_game_id TEXT NOT NULL REFERENCES provider_games(id) ON DELETE CASCADE,
    disc_number INTEGER NOT NULL,
    disc_total INTEGER,
    disc_label TEXT NOT NULL,
    rom_path TEXT NOT NULL,
    normalized_rom_path TEXT NOT NULL,
    size_bytes INTEGER,
    is_available INTEGER NOT NULL DEFAULT 1,
    last_played_at TEXT,
    external_disc_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(provider_game_id, disc_number)
);

CREATE TABLE IF NOT EXISTS reimport_exclusions (
    id TEXT PRIMARY KEY,
    provider_id TEXT NOT NULL,
    normalized_title TEXT NOT NULL,
    normalized_path TEXT NOT NULL,
    game_id TEXT,
    created_at TEXT NOT NULL,
    UNIQUE(provider_id, normalized_title, normalized_path)
);

CREATE INDEX IF NOT EXISTS idx_games_active ON games (is_removed_from_launcher, is_hidden);
CREATE INDEX IF NOT EXISTS idx_game_discs_game ON game_discs (game_id, disc_number ASC);
CREATE INDEX IF NOT EXISTS idx_game_discs_path ON game_discs (normalized_rom_path);
CREATE INDEX IF NOT EXISTS idx_reimport_exclusions_provider ON reimport_exclusions (provider_id, normalized_title);
