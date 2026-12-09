-- NEXUS Gaming Hub — Migration 0011: Steam Wishlist Sync & Multi-Store Deals (Steam Store + IsThereAnyDeal)

ALTER TABLE wishlist_items ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE wishlist_items ADD COLUMN steam_appid INTEGER;
ALTER TABLE wishlist_items ADD COLUMN current_price_cents INTEGER;
ALTER TABLE wishlist_items ADD COLUMN original_price_cents INTEGER;
ALTER TABLE wishlist_items ADD COLUMN discount_percent INTEGER;
ALTER TABLE wishlist_items ADD COLUMN currency TEXT;
ALTER TABLE wishlist_items ADD COLUMN best_deal_store TEXT;
ALTER TABLE wishlist_items ADD COLUMN best_deal_price_cents INTEGER;
ALTER TABLE wishlist_items ADD COLUMN best_deal_discount_percent INTEGER;
ALTER TABLE wishlist_items ADD COLUMN best_deal_url TEXT;
ALTER TABLE wishlist_items ADD COLUMN historical_low_cents INTEGER;
ALTER TABLE wishlist_items ADD COLUMN deals_updated_at TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_wishlist_steam_appid
    ON wishlist_items (steam_appid)
    WHERE steam_appid IS NOT NULL;
