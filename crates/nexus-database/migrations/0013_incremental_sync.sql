-- Preserve existing classifications, including databases upgraded while offline.
CREATE TABLE steam_software_ids (app_id TEXT PRIMARY KEY) WITHOUT ROWID;
INSERT OR IGNORE INTO steam_software_ids
SELECT CAST(j.value AS TEXT) FROM user_preferences p
CROSS JOIN json_each(CASE WHEN json_valid(p.value_json) THEN p.value_json ELSE '[]' END) j
WHERE p.key = 'steam_software_appids' AND j.type = 'integer';

CREATE TABLE discovery_fingerprints (
    provider_game_id TEXT NOT NULL REFERENCES provider_games(id) ON DELETE CASCADE,
    source TEXT NOT NULL,
    digest BLOB NOT NULL,
    checked_at INTEGER NOT NULL,
    PRIMARY KEY(provider_game_id, source)
) WITHOUT ROWID;

CREATE TRIGGER invalidate_import_on_link_change AFTER UPDATE OF game_id, is_archived ON provider_games
WHEN OLD.game_id != NEW.game_id OR OLD.is_archived != NEW.is_archived
BEGIN
    DELETE FROM discovery_fingerprints WHERE provider_game_id = OLD.id;
END;
CREATE TRIGGER invalidate_import_on_removal AFTER DELETE ON installations
BEGIN
    DELETE FROM discovery_fingerprints WHERE provider_game_id = OLD.provider_game_id;
END;
CREATE TRIGGER invalidate_import_on_move AFTER UPDATE OF install_state, normalized_path ON installations
WHEN OLD.install_state != NEW.install_state OR OLD.normalized_path != NEW.normalized_path
BEGIN
    DELETE FROM discovery_fingerprints WHERE provider_game_id = OLD.provider_game_id;
END;

-- No credentials, API responses or profile names. Empty app_id denotes account privacy.
CREATE TABLE steam_achievement_checks (
    account_hash TEXT NOT NULL,
    app_id TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK(outcome IN ('empty','unavailable','private','transient')),
    retry_at INTEGER NOT NULL,
    PRIMARY KEY(account_hash, app_id)
) WITHOUT ROWID;
