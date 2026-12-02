-- NEXUS Gaming Hub — Migration 0007: Phase 5 Collections (Manual & Dynamic), Tags & Local Wishlist
-- SQLite 3 (WAL + foreign_keys = ON)

CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT,
    color TEXT NOT NULL DEFAULT '#4C82FF',
    is_dynamic INTEGER NOT NULL DEFAULT 0,
    rules_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS collection_games (
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    added_at TEXT NOT NULL,
    PRIMARY KEY (collection_id, game_id)
);

CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color TEXT NOT NULL DEFAULT '#4C82FF',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS game_tags (
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (game_id, tag_id)
);

CREATE TABLE IF NOT EXISTS wishlist_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    store_name TEXT,
    store_url TEXT,
    target_price TEXT,
    priority INTEGER NOT NULL DEFAULT 2,
    notes TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_collection_games_game ON collection_games (game_id);
CREATE INDEX IF NOT EXISTS idx_game_tags_tag ON game_tags (tag_id);
CREATE INDEX IF NOT EXISTS idx_wishlist_priority ON wishlist_items (priority ASC, created_at DESC);
