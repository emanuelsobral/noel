use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArtworkKind {
    Cover,
    Banner,
    Logo,
    Icon,
}

impl ArtworkKind {
    pub const fn as_str(&self) -> &'static str {
        match self {
            Self::Cover => "cover",
            Self::Banner => "banner",
            Self::Logo => "logo",
            Self::Icon => "icon",
        }
    }

    pub const fn db_column(&self) -> &'static str {
        match self {
            Self::Cover => "cover_cache_path",
            Self::Banner => "banner_cache_path",
            Self::Logo => "logo_cache_path",
            Self::Icon => "icon_cache_path",
        }
    }

    pub fn from_uri_segment(segment: &str) -> Option<Self> {
        match segment {
            "cover" => Some(Self::Cover),
            "banner" => Some(Self::Banner),
            "logo" => Some(Self::Logo),
            "icon" => Some(Self::Icon),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SteamGridDbGame {
    pub id: u64,
    pub name: String,
    pub types: Vec<String>,
    pub verified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SteamGridDbAsset {
    pub id: u64,
    pub score: i64,
    pub style: String,
    pub width: u32,
    pub height: u32,
    pub url: String,
    pub thumb: String,
    pub mime: String,
    pub author_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SteamGridDbStatus {
    pub configured: bool,
    pub storage_backend: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchArtworkProgressEvent {
    pub processed: usize,
    pub total: usize,
    pub updated: usize,
    pub skipped: usize,
    pub failed: usize,
    pub current_game_title: Option<String>,
    pub done: bool,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchArtworkSummary {
    pub processed: usize,
    pub total: usize,
    pub updated: usize,
    pub skipped: usize,
    pub failed: usize,
    pub cancelled: bool,
}
