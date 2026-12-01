-- NEXUS Gaming Hub — Migration 0005: Classics, Emulators, ROM Folders, Local Save Backups & Pins
-- SQLite 3 (WAL + foreign_keys = ON)

ALTER TABLE games ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS emulators (
    id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    exe_path TEXT,
    user_data_dir TEXT,
    supported_systems_json TEXT NOT NULL DEFAULT '[]',
    default_args_json TEXT NOT NULL DEFAULT '[]',
    is_detected INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rom_folders (
    id TEXT PRIMARY KEY,
    emulator_id TEXT NOT NULL REFERENCES emulators(id) ON DELETE CASCADE,
    system_code TEXT NOT NULL,
    system_name TEXT NOT NULL,
    folder_path TEXT NOT NULL UNIQUE,
    extensions_json TEXT NOT NULL DEFAULT '[]',
    last_scanned_at TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS save_backups (
    id TEXT PRIMARY KEY,
    source_kind TEXT NOT NULL,
    source_id TEXT NOT NULL,
    source_label TEXT NOT NULL,
    source_path TEXT NOT NULL,
    backup_path TEXT NOT NULL,
    file_count INTEGER NOT NULL DEFAULT 0,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_games_pinned ON games (is_pinned DESC, sort_title ASC);
CREATE INDEX IF NOT EXISTS idx_rom_folders_emulator ON rom_folders (emulator_id);
CREATE INDEX IF NOT EXISTS idx_save_backups_created ON save_backups (created_at DESC);
