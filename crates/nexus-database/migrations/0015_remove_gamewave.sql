-- GameWave integration removed from NOEL (2026-12-23).
-- Non-destructive: links are archived (reversible) and the provider row is disabled,
-- so canonical games, sessions, playtime and user notes are preserved.
UPDATE provider_games SET is_archived = 1 WHERE provider_id = 'gamewave';
DELETE FROM provider_capabilities WHERE provider_id = 'gamewave';
UPDATE providers SET is_enabled = 0, client_detected = 0 WHERE id = 'gamewave';
