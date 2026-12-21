export type GameKind =
  | 'native'
  | 'launcher_dependent'
  | 'drm_free'
  | 'web_game'
  | 'portable'
  | 'subscription'
  | 'indie'
  | 'manual'
  | 'emulated'
  | 'console_catalog'
  | 'software';

export type BacklogStatus =
  | 'never_played'
  | 'plan_to_play'
  | 'playing'
  | 'paused'
  | 'completed'
  | 'completed_100'
  | 'dropped'
  | 'replaying';

export type InstallState = 'installed' | 'incomplete' | 'missing_volume' | 'uninstalled';

export type LaunchTargetKind =
  | 'protocol_uri'
  | 'validated_executable'
  | 'winrt_aumid'
  | 'external_browser_url';

export type LibrarySort =
  | 'title_asc'
  | 'title_desc'
  | 'size_desc'
  | 'recent_played'
  | 'playtime_desc'
  | 'achievement_desc'
  | 'added_desc';

export type CapabilityStatus =
  | 'supported'
  | 'partial'
  | 'experimental'
  | 'requires_auth'
  | 'requires_client'
  | 'requires_config'
  | 'temporarily_unavailable'
  | 'unsupported'
  | 'unvalidated';

export type ImplementationStatus = 'planned' | 'implemented' | 'experimental';
export type ValidationStatus = 'unvalidated' | 'partially_validated' | 'validated_with_real_data';

export type ArtworkKind = 'cover' | 'banner' | 'logo' | 'icon';

export interface SteamGridDbGame {
  id: number;
  name: string;
  types: string[];
  verified: boolean;
}

export interface SteamGridDbAsset {
  id: number;
  score: number;
  style: string;
  width: number;
  height: number;
  url: string;
  thumb: string;
  mime: string;
  author_name: string | null;
}

export interface SteamGridDbStatus {
  configured: boolean;
  storage_backend: string;
}

export interface BatchArtworkProgressEvent {
  processed: number;
  total: number;
  updated: number;
  skipped: number;
  failed: number;
  current_game_title: string | null;
  done: boolean;
  cancelled: boolean;
}

export interface BatchArtworkSummary {
  processed: number;
  total: number;
  updated: number;
  skipped: number;
  failed: number;
  cancelled: boolean;
}

export interface SteamWebApiStatus {
  configured: boolean;
  steam_id: string | null;
  detected_steam_id: string | null;
  storage_backend: string;
}

export interface SteamWebApiSyncSummary {
  total_owned: number;
  newly_imported: number;
  updated: number;
  playtime_updated: number;
  warning: string | null;
}

export interface ImportConflictView {
  id: string;
  candidate_game_id: string;
  candidate_title: string;
  incoming_provider_game_id: string;
  provider_id: string;
  external_id: string;
  raw_title: string;
  confidence_score: number;
  reason: string;
  status: string;
  created_at: string;
}

export type ConflictResolutionAction = 'merge' | 'keep_separate' | 'dismiss';

export interface ProviderCountSummary {
  provider_id: string;
  total: number;
  installed: number;
}

export interface VolumeStorageSummary {
  volume_root: string;
  installed_count: number;
  size_bytes: number;
}

export interface StorageGameEntry {
  game_id: string;
  installation_id: string;
  canonical_title: string;
  provider_id: string;
  volume_root: string;
  install_path: string;
  size_bytes: number | null;
  cover_cache_path: string | null;
  last_played_at: string | null;
}

export interface StorageVolumeGroup {
  volume_root: string;
  installed_count: number;
  known_size_count: number;
  total_size_bytes: number;
  games: StorageGameEntry[];
}

export interface StorageOverview {
  total_installed_games: number;
  total_size_bytes: number;
  volumes: StorageVolumeGroup[];
}

export interface GameWavePortItem {
  id: string;
  name: string;
  category: string | null;
  source_platform: string | null;
  description: string | null;
  project_url: string | null;
  cover_url: string | null;
  tags: string[];
  folder_name: string | null;
  executable_name: string | null;
  installed: boolean;
  install_path: string | null;
  executable_path: string | null;
}

export interface GameWaveWebGameItem {
  id: string;
  name: string;
  category: string | null;
  source_platform: string | null;
  browser_tech: string | null;
  play_mode: string | null;
  play_url: string | null;
  project_url: string | null;
  description: string | null;
  cover_url: string | null;
  tags: string[];
}

export interface GameWaveCatalogView {
  detected: boolean;
  client_exe_path: string | null;
  games_folder: string | null;
  installed_count: number;
  total_ports: number;
  total_web_games: number;
  ports: GameWavePortItem[];
  web_games: GameWaveWebGameItem[];
}

export interface BecauseYouPlayedShelf {
  title: string;
  subtitle: string;
  anchor_game_id: string | null;
  anchor_game_title: string | null;
  session_duration_seconds: number | null;
  is_fallback: boolean;
  games: GameCardSummary[];
}

export interface GenreShelf {
  genre: string;
  total_playtime_seconds: number;
  games_count: number;
  games: GameCardSummary[];
}

export interface FranchiseSubSeries {
  name: string;
  games: GameCardSummary[];
}

export interface FranchiseShelf {
  id: string;
  name: string;
  games_count: number;
  installed_count: number;
  completed_count: number;
  total_playtime_seconds: number;
  sub_series: FranchiseSubSeries[];
  games: GameCardSummary[];
}

export interface FranchiseCatalogEntry {
  shelf: FranchiseShelf;
  is_custom: boolean;
  is_hidden: boolean;
  has_overrides: boolean;
  included_game_ids: string[];
  excluded_games: GameCardSummary[];
}

export type FranchiseMembershipAction = 'include' | 'exclude' | 'automatic';
export interface FranchiseMembershipEdit {
  game_id: string;
  action: FranchiseMembershipAction;
}
export interface SaveFranchiseInput {
  id: string | null;
  name: string | null;
  is_hidden: boolean;
  reset_automatic: boolean;
  edits: FranchiseMembershipEdit[];
}

export interface DashboardSummary {
  hero_game: GameCardSummary | null;
  continue_playing: GameCardSummary[];
  favorites: GameCardSummary[];
  recently_added: GameCardSummary[];
  because_you_played?: BecauseYouPlayedShelf | null;
  genre_shelves?: GenreShelf[];
  franchise_shelves?: FranchiseShelf[];
  total_games: number;
  installed_games: number;
  total_installed_bytes: number;
  total_playtime_seconds: number;
  provider_counts: ProviderCountSummary[];
  volume_stats: VolumeStorageSummary[];
  pending_conflicts_count: number;
}

export interface GameCardSummary {
  id: string;
  canonical_title: string;
  sort_title: string;
  game_kind: GameKind;
  backlog_status: BacklogStatus;
  is_favorite: boolean;
  is_pinned?: boolean;
  is_hidden: boolean;
  primary_provider_id: string | null;
  provider_ids: string[];
  is_installed: boolean;
  install_state: InstallState;
  size_bytes: number | null;
  volume_root: string | null;
  cover_cache_path: string | null;
  banner_cache_path: string | null;
  logo_cache_path: string | null;
  icon_cache_path: string | null;
  total_playtime_seconds: number;
  last_played_at: string | null;
  is_former_subscription?: boolean;
  system_name?: string | null;
  emulator_id?: string | null;
  emulator_name?: string | null;
  disc_count?: number;
  achievement_unlocked?: number | null;
  achievement_total?: number | null;
  release_year?: number | null;
}

export interface GameDiscView {
  id: string;
  disc_number: number;
  disc_total: number | null;
  disc_label: string;
  rom_path: string;
  size_bytes: number | null;
  is_available: boolean;
  last_played_at: string | null;
  external_disc_id: string | null;
}

export interface ProviderGameView {
  id: string;
  provider_id: string;
  external_id: string;
  commercial_origin: string | null;
  raw_title: string;
  entitlement_type: string;
  grouping_origin: string;
  grouping_confidence: number;
  playtime_seconds: number | null;
  source_metadata_json: string | null;
  last_seen_at: string;
}

export interface LaunchTargetView {
  id: string;
  installation_id: string;
  target_kind: LaunchTargetKind;
  target_value: string;
  working_dir: string | null;
  allowed_args: string[];
  monitor_process_name: string | null;
  is_default: boolean;
}

export interface LauncherDependencyView {
  required_provider_id: string;
  required_provider_name: string;
  client_detected: boolean;
  is_mandatory: boolean;
  notes: string | null;
}

export interface InstallationView {
  id: string;
  provider_game_id: string;
  provider_id: string;
  install_path: string;
  volume_root: string | null;
  size_bytes: number | null;
  install_state: InstallState;
  discovery_source: string;
  last_verified_at: string;
  launch_targets: LaunchTargetView[];
  launcher_dependencies?: LauncherDependencyView[];
}

export interface GameEditionView {
  id: string;
  edition_code: string;
  edition_name: string;
}

export interface GameExtra {
  id: string;
  game_id: string;
  provider_id: string;
  title: string;
  external_id: string;
  installation_id: string | null;
}
export interface GameDetail {
  extras?: GameExtra[];
  id: string;
  canonical_title: string;
  sort_title: string;
  game_kind: GameKind;
  backlog_status: BacklogStatus;
  is_favorite: boolean;
  is_pinned?: boolean;
  is_hidden: boolean;
  preferred_provider_id: string | null;
  preferred_installation_id: string | null;
  is_manual_only: boolean;
  can_ungroup: boolean;
  description: string | null;
  developer: string | null;
  publisher: string | null;
  release_date: string | null;
  genres: string[];
  cover_cache_path: string | null;
  banner_cache_path: string | null;
  logo_cache_path: string | null;
  icon_cache_path: string | null;
  personal_notes: string | null;
  personal_rating: number | null;
  locked_fields: string[];
  total_playtime_seconds: number;
  last_played_at: string | null;
  data_source: string;
  provider_games: ProviderGameView[];
  installations: InstallationView[];
  editions?: GameEditionView[];
  discs?: GameDiscView[];
  m3u_playlist_path?: string | null;
  last_played_disc_number?: number | null;
  tags?: TagView[];
  collection_ids?: string[];
}

export interface LibraryFilter {
  software_only?: boolean;
  include_software?: boolean;
  search: string | null;
  provider_id: string | null;
  provider_ids?: string[];
  exclude_providers?: string[];
  installed_only: boolean;
  not_installed_only?: boolean;
  favorites_only: boolean;
  pinned_only?: boolean;
  include_hidden: boolean;
  former_subscription_only?: boolean;
  include_former_subscriptions?: boolean;
  backlog_status: BacklogStatus | null;
  volume_root: string | null;
  collection_id?: string | null;
  tag_id?: string | null;
  feature?: string | null;
  sort: LibrarySort;
}

export interface EpicCollectionImportSummary {
  collections_imported: number;
  favorites_marked: number;
  games_linked: number;
  collection_names: string[];
}

export interface GameScreenshotView {
  filename: string;
  source: string;
  size_bytes: number;
  modified_at: string | null;
}

export interface UpdateGameUserData {
  backlog_status?: BacklogStatus;
  is_favorite?: boolean;
  is_pinned?: boolean;
  is_hidden?: boolean;
  personal_notes?: string;
  personal_rating?: number | null;
  release_date?: string | null;
  system_name?: string | null;
}

export interface ManualGameInput {
  is_software: boolean;
  title: string;
  executable_path: string;
  working_dir: string | null;
  args: string[];
  origin_label: string | null;
  monitor_process_name: string | null;
}

export interface ProviderCapability {
  key: string;
  status: CapabilityStatus;
  notes: string | null;
}

export type AuthStatus =
  | { state: 'not_required' }
  | { state: 'disconnected' }
  | { state: 'connected'; account_label: string }
  | { state: 'expired' }
  | { state: 'error'; message: string };

export type AuthMethod = 'oauth2_pkce' | 'openid' | 'api_key';
export type AccountConnectionStatus = 'connected' | 'expired' | 'error' | 'disconnected';
export type SyncRunStatus =
  | 'running'
  | 'completed'
  | 'partial'
  | 'rate_limited'
  | 'cancelled'
  | 'failed';

export interface AccountView {
  id: string;
  provider_id: string;
  external_account_id: string;
  display_name: string;
  avatar_url: string | null;
  auth_method: AuthMethod;
  status: AccountConnectionStatus;
  scopes: string[];
  expires_at: string | null;
  last_synced_at: string | null;
  last_error: string | null;
  storage_backend: string;
}

export interface OAuthStartResult {
  provider_id: string;
  authorize_url: string;
  redirect_hint: string;
  uses_loopback: boolean;
  expires_in_seconds: number;
}

export interface SyncProviderResult {
  provider_id: string;
  status: SyncRunStatus;
  items_synced: number;
  items_added: number;
  items_updated: number;
  attempts: number;
  duration_ms: number;
  warning: string | null;
  error: string | null;
}

export interface SyncSummary {
  run_id: string;
  status: SyncRunStatus;
  total_synced: number;
  total_added: number;
  duration_ms: number;
  providers: SyncProviderResult[];
}

export interface SyncRunView {
  id: string;
  provider_id: string;
  account_id: string | null;
  trigger_kind: string;
  status: SyncRunStatus;
  items_synced: number;
  items_added: number;
  items_updated: number;
  attempts: number;
  duration_ms: number | null;
  warning: string | null;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface SyncProgressEvent {
  run_id: string;
  provider_id: string;
  stage: string;
  attempt: number;
  message: string;
  done: boolean;
}

export interface ProviderStatusView {
  id: string;
  display_name: string;
  category: string;
  adapter_version: string;
  implementation_status: ImplementationStatus;
  validation_status: ValidationStatus;
  is_enabled: boolean;
  client_detected: boolean;
  client_exe_path: string | null;
  client_version: string | null;
  detection_source: string | null;
  auth_status?: AuthStatus;
  installed_games_count: number;
  total_games_count: number;
  last_detected_at: string | null;
  last_synced_at: string | null;
  last_error: string | null;
  capabilities: ProviderCapability[];
}

export interface DiscoverySummary {
  run_id: string;
  status: string;
  total_discovered: number;
  duration_ms: number;
  providers: Array<{
    provider_id: string;
    client_detected: boolean;
    discovered_count: number;
    duration_ms: number;
    error: string | null;
  }>;
}

export interface DiscoveryProgressEvent {
  run_id: string;
  provider_id: string;
  stage: string;
  discovered_so_far: number;
  message: string;
}

export interface LaunchStatusEvent {
  game_id: string;
  installation_id: string;
  state: string;
  message: string;
  pid: number | null;
  timestamp: string;
}

export interface DiagnosticsSnapshot {
  app_version: string;
  data_dir: string;
  logs_dir: string;
  db_path: string;
  total_games: number;
  installed_games: number;
  providers_count: number;
}

export type AchievementSource =
  | 'official_steam'
  | 'official_gog'
  | 'official_xbox_cache'
  | 'official_galaxy_cache'
  | 'retroachievements'
  | 'emulator_local'
  | 'third_party_hydra';

export interface AchievementView {
  id: string;
  game_id: string;
  provider_id: string;
  api_key: string;
  name: string;
  description: string | null;
  icon_unlocked_url: string | null;
  icon_locked_url: string | null;
  is_hidden: boolean;
  is_unlocked: boolean;
  unlocked_at: string | null;
  rarity_percent: number | null;
  source: AchievementSource;
}

export interface GameAchievementSummary {
  game_id: string;
  total_count: number;
  unlocked_count: number;
  completion_percent: number | null;
  primary_source: AchievementSource | null;
  achievements: AchievementView[];
}

export interface RecentAchievementItem {
  game_id: string;
  game_title: string;
  provider_id: string;
  cover_cache_path: string | null;
  achievement: AchievementView;
}

export interface GameAchievementRollup {
  game_id: string;
  canonical_title: string;
  provider_id: string;
  cover_cache_path: string | null;
  unlocked_count: number;
  total_count: number;
  completion_percent: number;
  source: AchievementSource;
  completed_at?: string | null;
  total_playtime_seconds?: number;
}

export interface AchievementsOverview {
  games_with_achievements: number;
  total_achievements: number;
  unlocked_achievements: number;
  perfect_games_count: number;
  rare_unlocked_count: number;
  recent_unlocked: RecentAchievementItem[];
  by_game: GameAchievementRollup[];
}

export interface AchievementSyncSummary {
  games_synced: number;
  achievements_upserted: number;
  unlocked_found: number;
  warning: string | null;
}

export interface AchievementSyncProgressEvent {
  processed: number;
  total: number;
  games_with_achievements: number;
  achievements_upserted: number;
  unlocked_found: number;
  current_game_title: string | null;
  done: boolean;
  cancelled: boolean;
}

export type PlaySessionStatus = 'active' | 'completed' | 'recovered';

export interface PlaySessionView {
  id: string;
  game_id: string;
  game_title: string;
  provider_id: string;
  exe_name: string | null;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number;
  status: PlaySessionStatus;
}

export interface ActiveSessionEvent {
  session_id: string;
  game_id: string;
  game_title: string;
  provider_id: string;
  exe_name: string | null;
  duration_seconds: number;
  active: boolean;
}

export interface PlatformStatItem {
  provider_id: string;
  games_count: number;
  installed_count: number;
  playtime_seconds: number;
}

export interface BacklogStatItem {
  status: BacklogStatus;
  count: number;
}

export interface TopPlayedGameItem {
  game_id: string;
  canonical_title: string;
  primary_provider_id: string | null;
  total_playtime_seconds: number;
  nexus_tracked_seconds: number;
  official_playtime_seconds: number;
  cover_cache_path: string | null;
}

export interface WeeklyPlayedGameItem {
  game_id: string;
  canonical_title: string;
  primary_provider_id: string | null;
  weekly_playtime_seconds: number;
  weekly_sessions_count: number;
  total_playtime_seconds: number;
  last_played_at: string | null;
  cover_cache_path: string | null;
}

export interface GamerStatisticsOverview {
  total_owned_games: number;
  installed_games: number;
  played_games_count: number;
  completed_games_count: number;
  perfect_games_count: number;
  total_playtime_seconds: number;
  nexus_tracked_seconds: number;
  total_sessions_count: number;
  unlocked_achievements: number;
  total_achievements: number;
  weekly_total_seconds?: number;
  weekly_sessions_count?: number;
  weekly_top_games?: WeeklyPlayedGameItem[];
  top_played_games: TopPlayedGameItem[];
  platform_breakdown: PlatformStatItem[];
  backlog_breakdown: BacklogStatItem[];
  recent_sessions: PlaySessionView[];
  active_session: PlaySessionView | null;
}

export interface EmulatorView {
  id: string;
  display_name: string;
  exe_path: string | null;
  user_data_dir: string | null;
  supported_systems: string[];
  default_args: string[];
  is_detected: boolean;
  roms_count: number;
}

export interface RomFolderView {
  id: string;
  emulator_id: string;
  emulator_name: string;
  system_code: string;
  system_name: string;
  folder_path: string;
  extensions: string[];
  last_scanned_at: string | null;
}

export interface AddRomFolderInput {
  emulator_id: string;
  system_code: string;
  system_name: string;
  folder_path: string;
  extensions: string[];
}

export interface RomScanSummary {
  folders_scanned: number;
  roms_discovered: number;
  newly_added: number;
  updated: number;
}

export interface SaveBackupTarget {
  source_id: string;
  source_label: string;
  source_path: string;
  file_count: number;
  size_bytes: number;
}

export interface SaveBackupRecord {
  id: string;
  source_kind: string;
  source_id: string;
  source_label: string;
  source_path: string;
  backup_path: string;
  file_count: number;
  size_bytes: number;
  created_at: string;
}

export interface RetroAchievementsStatus {
  configured: boolean;
  username: string | null;
  storage_backend: string;
}

export interface ClassicsOverview {
  emulators: EmulatorView[];
  rom_folders: RomFolderView[];
  save_targets: SaveBackupTarget[];
  recent_backups: SaveBackupRecord[];
  retroachievements: RetroAchievementsStatus;
  emulated_games_count: number;
}

export interface ScannedLocalGameCandidate {
  title: string;
  executable_path: string;
  install_dir: string;
  size_bytes: number | null;
  already_in_library: boolean;
  excluded_from_auto_import?: boolean;
}

export interface BatchImportLocalGameItem {
  title: string;
  executable_path: string;
  working_dir: string | null;
  args: string[];
  monitor_process_name: string | null;
}

export interface BatchImportSummary {
  imported: number;
  skipped: number;
}

export interface UpdateLocalLaunchInput {
  executable_path: string;
  working_dir: string | null;
  args: string[];
  monitor_process_name: string | null;
}

export interface AddRecompInput {
  title: string;
  executable_path: string;
  source_platform: string | null;
  working_dir: string | null;
  args: string[];
  project_url: string | null;
  monitor_process_name: string | null;
}

export interface RecompVerificationSummary {
  checked: number;
  available: number;
  unavailable: number;
  missing_volume: number;
  changed: number;
}

export interface RelocateRecompResult {
  updated: boolean;
  needs_executable_selection: boolean;
  candidate_executables: string[];
  game: GameDetail | null;
  message: string;
}

export interface RemoveRecompResult {
  game_id: string;
  history_preserved: boolean;
  exclusion_recorded: boolean;
}

export interface ReimportExclusionView {
  id: string;
  provider_id: string;
  normalized_title: string;
  normalized_path: string;
  game_id: string | null;
  created_at: string;
}

export interface DynamicCollectionRules {
  provider_ids?: string[];
  installed_only?: boolean;
  favorites_only?: boolean;
  backlog_statuses?: BacklogStatus[];
  volume_root?: string | null;
  genre?: string | null;
  tag_id?: string | null;
  min_playtime_minutes?: number | null;
  max_playtime_minutes?: number | null;
  min_achievement_percent?: number | null;
  max_achievement_percent?: number | null;
}

export interface CollectionView {
  id: string;
  name: string;
  description: string | null;
  color: string;
  is_dynamic: boolean;
  rules: DynamicCollectionRules | null;
  game_count: number;
  created_at: string;
  updated_at: string;
}

export interface CreateCollectionInput {
  name: string;
  description?: string | null;
  color?: string | null;
  is_dynamic: boolean;
  rules?: DynamicCollectionRules | null;
}

export interface TagView {
  id: string;
  name: string;
  color: string;
  game_count: number;
}

export interface CreateTagInput {
  name: string;
  color?: string | null;
}

export interface WishlistItemView {
  id: string;
  title: string;
  store_name: string | null;
  store_url: string | null;
  target_price: string | null;
  priority: number;
  notes: string | null;
  source: 'manual' | 'steam' | string;
  steam_appid: number | null;
  current_price_cents: number | null;
  original_price_cents: number | null;
  discount_percent: number | null;
  currency: string | null;
  best_deal_store: string | null;
  best_deal_price_cents: number | null;
  best_deal_discount_percent: number | null;
  best_deal_url: string | null;
  historical_low_cents: number | null;
  deals_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WishlistSyncSummary {
  steam_synced: number;
  deals_updated: number;
  itad_configured: boolean;
  notices: string[];
}

export interface GameDlcItem {
  appid: number;
  name: string;
  installed: boolean;
  price_cents: number | null;
  discount_percent: number | null;
  currency: string | null;
  store_url: string;
  header_url: string;
}

export interface GameDlcsView {
  supported: boolean;
  provider_id: string | null;
  installed_count: number;
  total_count: number;
  items: GameDlcItem[];
  notice: string | null;
}

export interface CreateWishlistItemInput {
  title: string;
  store_name?: string | null;
  store_url?: string | null;
  target_price?: string | null;
  priority?: number | null;
  notes?: string | null;
}

export interface RandomizerInput {
  installed_only?: boolean;
  unplayed_only?: boolean;
  max_playtime_minutes?: number | null;
  provider_id?: string | null;
  collection_id?: string | null;
  tag_id?: string | null;
  volume_root?: string | null;
  backlog_status?: BacklogStatus | null;
  exclude_game_ids?: string[];
  seed?: number | null;
}

export interface RandomizerResult {
  picked: GameCardSummary | null;
  runners_up: GameCardSummary[];
  eligible_count: number;
  seed_used: number;
}

export interface ExportBackupResult {
  kind: string;
  output_path: string;
  size_bytes: number;
  games_count: number;
  collections_count: number;
  tags_count: number;
  wishlist_count: number;
  created_at: string;
}

export interface DescriptionCandidate {
  media?: unknown;
  id: string;
  source: string;
  title: string;
  text: string;
  language: string;
  source_url: string;
  attribution: string;
}
export interface DescriptionSearch {
  candidates: DescriptionCandidate[];
  notices: string[];
}
export interface DescriptionProvenance {
  source: string;
  source_title: string;
  source_url: string;
  language: string;
  attribution: string;
  translated: boolean;
  manual: boolean;
}

export interface GameMedia {
  reference: {
    title: string;
    source: string;
    source_url: string;
    critic_score: number | null;
    critic_count: number | null;
  };
  images: string[];
  metacritic_source?: string;
  metacritic_score: number | null;
  metacritic_url: string | null;
  fetched_at: string;
  notices: string[];
}
