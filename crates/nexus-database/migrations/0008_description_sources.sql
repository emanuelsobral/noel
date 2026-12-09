-- Provenance and server-issued candidates: no credentials or remote HTML.
CREATE TABLE game_description_sources (
    game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    source_title TEXT NOT NULL,
    source_url TEXT NOT NULL,
    language TEXT NOT NULL,
    attribution TEXT NOT NULL,
    original_text TEXT NOT NULL,
    translated INTEGER NOT NULL DEFAULT 0,
    manual INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);
CREATE TABLE description_candidates (
    id TEXT PRIMARY KEY,
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX idx_description_candidates_game ON description_candidates(game_id);
