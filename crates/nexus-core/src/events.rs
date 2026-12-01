use nexus_domain::{
    AchievementSyncProgressEvent, ActiveSessionEvent, BatchArtworkProgressEvent, DiscoverySummary,
    LaunchStatusEvent, SyncProgressEvent, SyncSummary,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscoveryProgressEvent {
    pub run_id: String,
    pub provider_id: String,
    pub stage: String,
    pub discovered_so_far: usize,
    pub message: String,
}

/// Decoupled event sink so `nexus-core` never depends on Tauri.
pub trait EventSink: Send + Sync {
    fn emit_discovery_progress(&self, event: DiscoveryProgressEvent);
    fn emit_discovery_completed(&self, summary: DiscoverySummary);
    fn emit_launch_status(&self, event: LaunchStatusEvent);
    fn emit_batch_artwork_progress(&self, _event: BatchArtworkProgressEvent) {}
    fn emit_sync_progress(&self, _event: SyncProgressEvent) {}
    fn emit_sync_completed(&self, _summary: SyncSummary) {}
    fn emit_session_updated(&self, _event: ActiveSessionEvent) {}
    fn emit_achievement_sync_progress(&self, _event: AchievementSyncProgressEvent) {}
}

#[derive(Debug, Default)]
pub struct NoopEventSink;

impl EventSink for NoopEventSink {
    fn emit_discovery_progress(&self, _event: DiscoveryProgressEvent) {}
    fn emit_discovery_completed(&self, _summary: DiscoverySummary) {}
    fn emit_launch_status(&self, _event: LaunchStatusEvent) {}
    fn emit_batch_artwork_progress(&self, _event: BatchArtworkProgressEvent) {}
    fn emit_sync_progress(&self, _event: SyncProgressEvent) {}
    fn emit_sync_completed(&self, _summary: SyncSummary) {}
    fn emit_session_updated(&self, _event: ActiveSessionEvent) {}
    fn emit_achievement_sync_progress(&self, _event: AchievementSyncProgressEvent) {}
}
