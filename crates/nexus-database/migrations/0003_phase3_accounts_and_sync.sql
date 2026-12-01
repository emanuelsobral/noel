-- NEXUS Gaming Hub — Migration 0003: Phase 3 Accounts (Opaque Refs) & Sync Manager Runs
-- SQLite 3 (WAL + foreign_keys = ON)
-- SECURITY: Never store OAuth access tokens, refresh tokens, passwords, or API keys in SQLite.
-- Secrets live exclusively in Windows Credential Manager referenced by `credential_ref`.

CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    external_account_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    avatar_url TEXT,
    auth_method TEXT NOT NULL,
    credential_ref TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'connected',
    scopes_json TEXT NOT NULL DEFAULT '[]',
    expires_at TEXT,
    last_synced_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (provider_id, external_account_id)
);

CREATE TABLE IF NOT EXISTS sync_runs (
    id TEXT PRIMARY KEY,
    provider_id TEXT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
    trigger_kind TEXT NOT NULL,
    status TEXT NOT NULL,
    items_synced INTEGER NOT NULL DEFAULT 0,
    items_added INTEGER NOT NULL DEFAULT 0,
    items_updated INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 1,
    duration_ms INTEGER,
    warning TEXT,
    error_message TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_accounts_provider
    ON accounts (provider_id, status);

CREATE INDEX IF NOT EXISTS idx_sync_runs_recent
    ON sync_runs (started_at DESC);

CREATE INDEX IF NOT EXISTS idx_sync_runs_provider
    ON sync_runs (provider_id, started_at DESC);
