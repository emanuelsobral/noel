-- Keep manual membership decisions separate from game ownership and discovery.
CREATE TABLE franchise_preferences (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_key TEXT NOT NULL UNIQUE,
    is_custom INTEGER NOT NULL CHECK (is_custom IN (0, 1)),
    is_hidden INTEGER NOT NULL CHECK (is_hidden IN (0, 1))
);
CREATE TABLE franchise_membership_overrides (
    franchise_id TEXT NOT NULL REFERENCES franchise_preferences(id) ON DELETE CASCADE,
    game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    action TEXT NOT NULL CHECK (action IN ('include', 'exclude')),
    PRIMARY KEY (franchise_id, game_id)
);
CREATE INDEX franchise_overrides_game_idx ON franchise_membership_overrides(game_id);
