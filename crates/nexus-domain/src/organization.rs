use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{BacklogStatus, GameCardSummary};

/// Filter rules stored for dynamic (auto-updating) Steam-style collections.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DynamicCollectionRules {
    #[serde(default)]
    pub provider_ids: Vec<String>,
    #[serde(default)]
    pub installed_only: bool,
    #[serde(default)]
    pub favorites_only: bool,
    #[serde(default)]
    pub backlog_statuses: Vec<BacklogStatus>,
    pub volume_root: Option<String>,
    pub genre: Option<String>,
    pub tag_id: Option<Uuid>,
    pub min_playtime_minutes: Option<i64>,
    pub max_playtime_minutes: Option<i64>,
    pub min_achievement_percent: Option<f64>,
    pub max_achievement_percent: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CollectionView {
    pub id: Uuid,
    pub name: String,
    pub description: Option<String>,
    pub color: String,
    pub is_dynamic: bool,
    pub rules: Option<DynamicCollectionRules>,
    pub game_count: usize,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateCollectionInput {
    pub name: String,
    pub description: Option<String>,
    pub color: Option<String>,
    pub is_dynamic: bool,
    pub rules: Option<DynamicCollectionRules>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TagView {
    pub id: Uuid,
    pub name: String,
    pub color: String,
    pub game_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateTagInput {
    pub name: String,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WishlistItemView {
    pub id: Uuid,
    pub title: String,
    pub store_name: Option<String>,
    pub store_url: Option<String>,
    pub target_price: Option<String>,
    pub priority: i32,
    pub notes: Option<String>,
    #[serde(default = "default_wishlist_source")]
    pub source: String,
    pub steam_appid: Option<i64>,
    pub current_price_cents: Option<i64>,
    pub original_price_cents: Option<i64>,
    pub discount_percent: Option<i32>,
    pub currency: Option<String>,
    pub best_deal_store: Option<String>,
    pub best_deal_price_cents: Option<i64>,
    pub best_deal_discount_percent: Option<i32>,
    pub best_deal_url: Option<String>,
    pub historical_low_cents: Option<i64>,
    pub deals_updated_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

fn default_wishlist_source() -> String {
    "manual".to_string()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct WishlistDealsPatch {
    pub current_price_cents: Option<i64>,
    pub original_price_cents: Option<i64>,
    pub discount_percent: Option<i32>,
    pub currency: Option<String>,
    pub best_deal_store: Option<String>,
    pub best_deal_price_cents: Option<i64>,
    pub best_deal_discount_percent: Option<i32>,
    pub best_deal_url: Option<String>,
    pub historical_low_cents: Option<i64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct WishlistSyncSummary {
    pub steam_synced: usize,
    pub deals_updated: usize,
    pub itad_configured: bool,
    pub notices: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateWishlistItemInput {
    pub title: String,
    pub store_name: Option<String>,
    pub store_url: Option<String>,
    pub target_price: Option<String>,
    pub priority: Option<i32>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct RandomizerInput {
    #[serde(default)]
    pub installed_only: bool,
    #[serde(default)]
    pub unplayed_only: bool,
    pub max_playtime_minutes: Option<i64>,
    pub provider_id: Option<String>,
    pub collection_id: Option<Uuid>,
    pub tag_id: Option<Uuid>,
    pub volume_root: Option<String>,
    pub backlog_status: Option<BacklogStatus>,
    #[serde(default)]
    pub exclude_game_ids: Vec<Uuid>,
    pub seed: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RandomizerResult {
    pub picked: Option<GameCardSummary>,
    pub runners_up: Vec<GameCardSummary>,
    pub eligible_count: usize,
    pub seed_used: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportBackupResult {
    pub kind: String,
    pub output_path: String,
    pub size_bytes: u64,
    pub games_count: usize,
    pub collections_count: usize,
    pub tags_count: usize,
    pub wishlist_count: usize,
    pub created_at: DateTime<Utc>,
}
