-- Keep identity, history and manual edits across incomplete local scans.
ALTER TABLE provider_games ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0
    CHECK (is_archived IN (0, 1));
CREATE VIEW active_provider_games AS SELECT * FROM provider_games WHERE is_archived = 0;
