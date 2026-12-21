import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import type {
  AccountView,
  AchievementSyncProgressEvent,
  AchievementSyncSummary,
  AchievementsOverview,
  ActiveSessionEvent,
  AddRecompInput,
  AddRomFolderInput,
  ArtworkKind,
  BatchArtworkProgressEvent,
  BatchArtworkSummary,
  BatchImportLocalGameItem,
  BatchImportSummary,
  ClassicsOverview,
  CollectionView,
  ConflictResolutionAction,
  CreateCollectionInput,
  CreateTagInput,
  CreateWishlistItemInput,
  DashboardSummary,
  DescriptionProvenance,
  DescriptionSearch,
  DiagnosticsSnapshot,
  DiscoveryProgressEvent,
  DiscoverySummary,
  EmulatorView,
  EpicCollectionImportSummary,
  ExportBackupResult,
  FranchiseCatalogEntry,
  GameAchievementSummary,
  GameCardSummary,
  GameDetail,
  GameDlcsView,
  GameMedia,
  GamerStatisticsOverview,
  GameScreenshotView,
  GameWaveCatalogView,
  ImportConflictView,
  LaunchStatusEvent,
  LibraryFilter,
  ManualGameInput,
  OAuthStartResult,
  PlaySessionView,
  ProviderStatusView,
  RandomizerInput,
  RandomizerResult,
  RecompVerificationSummary,
  ReimportExclusionView,
  RelocateRecompResult,
  RemoveRecompResult,
  RetroAchievementsStatus,
  RomFolderView,
  RomScanSummary,
  SaveBackupRecord,
  SaveFranchiseInput,
  ScannedLocalGameCandidate,
  SteamGridDbAsset,
  SteamGridDbGame,
  SteamGridDbStatus,
  SteamWebApiStatus,
  SteamWebApiSyncSummary,
  StorageOverview,
  SyncProgressEvent,
  SyncProviderResult,
  SyncRunView,
  SyncSummary,
  TagView,
  UpdateGameUserData,
  UpdateLocalLaunchInput,
  WishlistItemView,
  WishlistSyncSummary,
} from '../types/ipc';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * Returns the validated `nexusart://` URL for a game's cover, banner, logo, or icon.
 * Only works for game IDs persisted in SQLite (no arbitrary filesystem access).
 */
export function buildGameArtworkUrl(gameId: string, kind: ArtworkKind, revision?: number): string {
  const base = `http://nexusart.localhost/${encodeURIComponent(gameId)}/${kind}`;
  return revision ? `${base}?v=${revision}` : base;
}

export function buildShelfArtworkUrl(shelfKey: string, revision?: number): string {
  const base = `http://nexusart.localhost/shelf/${encodeURIComponent(shelfKey)}`;
  return revision ? `${base}?v=${revision}` : base;
}

export function buildGameScreenshotUrl(gameId: string, filename: string): string {
  return `http://nexusart.localhost/screenshot/${encodeURIComponent(gameId)}/${encodeURIComponent(filename)}`;
}

export const nexusApi = {
  getDashboardSummary: (): Promise<DashboardSummary> =>
    invoke<DashboardSummary>('get_dashboard_summary'),

  getFranchiseCatalog: (): Promise<FranchiseCatalogEntry[]> => invoke('get_franchise_catalog'),
  saveFranchise: (input: SaveFranchiseInput): Promise<string> =>
    invoke('save_franchise', { input }),

  listGames: (filter: LibraryFilter): Promise<GameCardSummary[]> =>
    invoke<GameCardSummary[]>('list_games', { filter }),

  getGameMedia: (gameId: string) => invoke<GameMedia | null>('get_game_media', { gameId }),
  refreshGameMedia: (gameId: string, candidateId: string | null = null) =>
    invoke<GameMedia>('refresh_game_media', { gameId, candidateId }),
  classifySteamSoftware: () => invoke<number>('classify_steam_software'),
  searchGameDescriptions: (gameId: string, query: string): Promise<DescriptionSearch> =>
    invoke('search_game_descriptions', { gameId, query }),
  getDescriptionProvenance: (gameId: string): Promise<DescriptionProvenance | null> =>
    invoke('get_description_provenance', { gameId }),
  applyGameDescription: (
    gameId: string,
    candidateId: string,
    translate: boolean,
  ): Promise<GameDetail> => invoke('apply_game_description', { gameId, candidateId, translate }),
  saveManualDescription: (gameId: string, text: string): Promise<GameDetail> =>
    invoke('save_manual_description', { gameId, text }),
  descriptionCredentialsStatus: (): Promise<string[]> => invoke('description_credentials_status'),
  setDescriptionCredential: (name: string, value: string): Promise<void> =>
    invoke('set_description_credential', { name, value }),
  fillMissingGameDescription: (gameId: string): Promise<GameDetail> =>
    invoke<GameDetail>('fill_missing_game_description', { gameId }),

  getGameDetail: (gameId: string): Promise<GameDetail> =>
    invoke<GameDetail>('get_game_detail', { gameId }),

  updateGameUserData: (gameId: string, patch: UpdateGameUserData): Promise<GameDetail> =>
    invoke<GameDetail>('update_game_user_data', { gameId, patch }),

  addManualGame: (input: ManualGameInput): Promise<GameDetail> =>
    invoke<GameDetail>('add_manual_game', { input }),

  updateManualGame: (gameId: string, input: ManualGameInput): Promise<GameDetail> =>
    invoke<GameDetail>('update_manual_game', { gameId, input }),

  deleteManualGame: (gameId: string): Promise<void> =>
    invoke<void>('delete_manual_game', { gameId }),

  setPreferredPlatform: (
    gameId: string,
    providerId: string,
    installationId?: string | null,
  ): Promise<GameDetail> =>
    invoke<GameDetail>('set_preferred_platform', {
      gameId,
      providerId,
      installationId: installationId ?? null,
    }),

  mergeGames: (targetGameId: string, sourceGameId: string): Promise<GameDetail> =>
    invoke<GameDetail>('merge_games', { targetGameId, sourceGameId }),

  ungroupProviderGame: (providerGameId: string): Promise<GameDetail> =>
    invoke<GameDetail>('ungroup_provider_game', { providerGameId }),

  listImportConflicts: (): Promise<ImportConflictView[]> =>
    invoke<ImportConflictView[]>('list_import_conflicts'),

  resolveImportConflict: (conflictId: string, action: ConflictResolutionAction): Promise<void> =>
    invoke<void>('resolve_import_conflict', { conflictId, action }),

  listProviders: (): Promise<ProviderStatusView[]> =>
    invoke<ProviderStatusView[]>('list_providers'),

  listVolumes: (): Promise<string[]> => invoke<string[]>('list_volumes'),

  getStorageOverview: (): Promise<StorageOverview> =>
    invoke<StorageOverview>('get_storage_overview'),

  recalculateMissingSizes: (): Promise<StorageOverview> =>
    invoke<StorageOverview>('recalculate_missing_sizes'),

  runDiscovery: (providerFilter?: string): Promise<DiscoverySummary> =>
    invoke<DiscoverySummary>('run_discovery', {
      providerFilter: providerFilter ?? null,
    }),

  cancelDiscovery: (): Promise<void> => invoke<void>('cancel_discovery'),

  launchGame: (gameId: string, installationId?: string): Promise<LaunchStatusEvent> =>
    invoke<LaunchStatusEvent>('launch_game', {
      gameId,
      installationId: installationId ?? null,
    }),

  requestInstallGame: (gameId: string, providerId: string, extraId?: string): Promise<string> =>
    invoke<string>('request_install_game', { gameId, providerId, extraId }),

  requestUninstallGame: (gameId: string, providerId: string): Promise<string> =>
    invoke<string>('request_uninstall_game', { gameId, providerId }),

  openInstallationFolder: (gameId: string, installationId?: string): Promise<string> =>
    invoke<string>('open_installation_folder', {
      gameId,
      installationId: installationId ?? null,
    }),

  openExternalUrl: (url: string): Promise<string> => invoke<string>('open_external_url', { url }),

  launchProviderClient: (providerId: string): Promise<number> =>
    invoke<number>('launch_provider_client', { providerId }),

  getGameWaveCatalog: (): Promise<GameWaveCatalogView> =>
    invoke<GameWaveCatalogView>('get_gamewave_catalog'),

  getPreference: (key: string): Promise<string | null> =>
    invoke<string | null>('get_preference', { key }),

  setPreference: (key: string, valueJson: string): Promise<void> =>
    invoke<void>('set_preference', { key, valueJson }),

  getDiagnostics: (): Promise<DiagnosticsSnapshot> =>
    invoke<DiagnosticsSnapshot>('get_app_diagnostics'),

  getSteamWebApiStatus: (): Promise<SteamWebApiStatus> =>
    invoke<SteamWebApiStatus>('get_steam_web_api_status'),

  configureSteamWebApi: (
    apiKey?: string | null,
    steamId?: string | null,
  ): Promise<SteamWebApiStatus> =>
    invoke<SteamWebApiStatus>('configure_steam_web_api', {
      apiKey: apiKey ?? null,
      steamId: steamId ?? null,
    }),

  deleteSteamWebApiKey: (): Promise<SteamWebApiStatus> =>
    invoke<SteamWebApiStatus>('delete_steam_web_api_key'),

  syncSteamOwnedGames: (): Promise<SteamWebApiSyncSummary> =>
    invoke<SteamWebApiSyncSummary>('sync_steam_owned_games'),

  getSteamGridDbStatus: (): Promise<SteamGridDbStatus> =>
    invoke<SteamGridDbStatus>('get_steamgriddb_status'),

  setSteamGridDbApiKey: (apiKey: string): Promise<SteamGridDbStatus> =>
    invoke<SteamGridDbStatus>('set_steamgriddb_api_key', { apiKey }),

  deleteSteamGridDbApiKey: (): Promise<SteamGridDbStatus> =>
    invoke<SteamGridDbStatus>('delete_steamgriddb_api_key'),

  searchSteamGridDbGames: (query: string): Promise<SteamGridDbGame[]> =>
    invoke<SteamGridDbGame[]>('search_steamgriddb_games', { query }),

  resolveSteamGridDbGamesForGame: (gameId: string): Promise<SteamGridDbGame[]> =>
    invoke<SteamGridDbGame[]>('resolve_steamgriddb_games_for_game', { gameId }),

  listSteamGridDbAssets: (
    sgdbGameId: number,
    kind: ArtworkKind,
    mediaFilter: 'all' | 'static' | 'animated' = 'all',
  ): Promise<SteamGridDbAsset[]> =>
    invoke<SteamGridDbAsset[]>('list_steamgriddb_assets', { sgdbGameId, kind, mediaFilter }),

  applyRemoteArtwork: (gameId: string, kind: ArtworkKind, imageUrl: string): Promise<GameDetail> =>
    invoke<GameDetail>('apply_remote_artwork', { gameId, kind, imageUrl }),

  applyLocalArtwork: (gameId: string, kind: ArtworkKind, localPath: string): Promise<GameDetail> =>
    invoke<GameDetail>('apply_local_artwork', { gameId, kind, localPath }),

  saveShelfLocalArtwork: (shelfId: string, localPath: string): Promise<string> =>
    invoke<string>('save_shelf_local_artwork', { shelfId, localPath }),

  clearShelfLocalArtwork: (shelfId: string): Promise<void> =>
    invoke<void>('clear_shelf_local_artwork', { shelfId }),

  resetArtwork: (gameId: string, kind: ArtworkKind): Promise<GameDetail> =>
    invoke<GameDetail>('reset_artwork', { gameId, kind }),

  fillMissingArtwork: (): Promise<BatchArtworkSummary> =>
    invoke<BatchArtworkSummary>('fill_missing_artwork'),

  cancelBatchArtwork: (): Promise<void> => invoke<void>('cancel_batch_artwork'),

  listAccounts: (): Promise<AccountView[]> => invoke<AccountView[]>('list_accounts'),

  connectSteamOpenId: (): Promise<AccountView> => invoke<AccountView>('connect_steam_openid'),

  startGogOAuth: (): Promise<OAuthStartResult> => invoke<OAuthStartResult>('start_gog_oauth'),

  completeGogOAuth: (codeOrUrl: string): Promise<AccountView> =>
    invoke<AccountView>('complete_gog_oauth', { codeOrUrl }),

  cancelPendingAuth: (): Promise<void> => invoke<void>('cancel_pending_auth'),

  disconnectAccount: (providerId: string): Promise<void> =>
    invoke<void>('disconnect_account', { providerId }),

  syncProvider: (providerId: string): Promise<SyncProviderResult> =>
    invoke<SyncProviderResult>('sync_provider', { providerId }),

  syncAllAccounts: (): Promise<SyncSummary> => invoke<SyncSummary>('sync_all_accounts'),

  cancelSync: (): Promise<void> => invoke<void>('cancel_sync'),

  listRecentSyncRuns: (limit = 20): Promise<SyncRunView[]> =>
    invoke<SyncRunView[]>('list_recent_sync_runs', { limit }),

  connectBattleNetAuto: (): Promise<SyncProviderResult> =>
    invoke<SyncProviderResult>('connect_battlenet_auto'),

  importBattleNetJson: (rawJson: string): Promise<SyncProviderResult> =>
    invoke<SyncProviderResult>('import_battlenet_json', { rawJson }),

  getGameAchievements: (gameId: string): Promise<GameAchievementSummary> =>
    invoke<GameAchievementSummary>('get_game_achievements', { gameId }),

  getAchievementsOverview: (providerId?: string | null): Promise<AchievementsOverview> =>
    invoke<AchievementsOverview>('get_achievements_overview', {
      providerId: providerId ?? null,
    }),

  syncLocalAchievements: (): Promise<AchievementSyncSummary> =>
    invoke<AchievementSyncSummary>('sync_local_achievements'),

  syncSteamGameAchievements: (gameId: string): Promise<AchievementSyncSummary> =>
    invoke<AchievementSyncSummary>('sync_steam_game_achievements', { gameId }),

  syncAllAchievements: (): Promise<AchievementSyncSummary> =>
    invoke<AchievementSyncSummary>('sync_all_achievements'),

  cancelAchievementSync: (): Promise<void> => invoke<void>('cancel_achievement_sync'),

  getGamerStatistics: (): Promise<GamerStatisticsOverview> =>
    invoke<GamerStatisticsOverview>('get_gamer_statistics'),

  listRecentSessions: (limit = 25): Promise<PlaySessionView[]> =>
    invoke<PlaySessionView[]>('list_recent_sessions', { limit }),

  getActiveSession: (): Promise<PlaySessionView | null> =>
    invoke<PlaySessionView | null>('get_active_session'),

  getClassicsOverview: (): Promise<ClassicsOverview> =>
    invoke<ClassicsOverview>('get_classics_overview'),

  configureEmulatorExe: (emulatorId: string, exePath: string | null): Promise<EmulatorView> =>
    invoke<EmulatorView>('configure_emulator_exe', { emulatorId, exePath }),

  launchEmulator: (emulatorId: string): Promise<number> =>
    invoke<number>('launch_emulator', { emulatorId }),

  addRomFolder: (input: AddRomFolderInput): Promise<RomFolderView> =>
    invoke<RomFolderView>('add_rom_folder', { input }),

  removeRomFolder: (folderId: string): Promise<void> =>
    invoke<void>('remove_rom_folder', { folderId }),

  scanRomFolders: (): Promise<RomScanSummary> => invoke<RomScanSummary>('scan_rom_folders'),

  createSaveBackup: (
    sourceId: string,
    customDestinationDir?: string | null,
  ): Promise<SaveBackupRecord> =>
    invoke<SaveBackupRecord>('create_save_backup', {
      sourceId,
      customDestinationDir: customDestinationDir ?? null,
    }),

  getRetroAchievementsStatus: (): Promise<RetroAchievementsStatus> =>
    invoke<RetroAchievementsStatus>('get_retroachievements_status'),

  configureRetroAchievements: (
    username: string,
    apiKey?: string | null,
  ): Promise<RetroAchievementsStatus> =>
    invoke<RetroAchievementsStatus>('configure_retroachievements', {
      username,
      apiKey: apiKey ?? null,
    }),

  deleteRetroAchievementsKey: (): Promise<RetroAchievementsStatus> =>
    invoke<RetroAchievementsStatus>('delete_retroachievements_key'),

  syncRetroAchievements: (): Promise<AchievementSyncSummary> =>
    invoke<AchievementSyncSummary>('sync_retroachievements'),

  syncEmulatorLocalTrophies: (): Promise<AchievementSyncSummary> =>
    invoke<AchievementSyncSummary>('sync_emulator_local_trophies'),

  scanLocalGamesFolder: (
    folderPath: string,
    includeScripts = false,
  ): Promise<ScannedLocalGameCandidate[]> =>
    invoke<ScannedLocalGameCandidate[]>('scan_local_games_folder', {
      folderPath,
      includeScripts,
    }),

  importScannedLocalGames: (
    providerId: string,
    items: BatchImportLocalGameItem[],
  ): Promise<BatchImportSummary> =>
    invoke<BatchImportSummary>('import_scanned_local_games', { providerId, items }),

  updateLocalGameLaunch: (gameId: string, input: UpdateLocalLaunchInput): Promise<GameDetail> =>
    invoke<GameDetail>('update_local_game_launch', { gameId, input }),

  addRecompGame: (input: AddRecompInput): Promise<GameDetail> =>
    invoke<GameDetail>('add_recomp_game', { input }),

  deleteRecompGame: (gameId: string): Promise<void> =>
    invoke<void>('delete_recomp_game', { gameId }),

  removeRecompFromLauncher: (
    gameId: string,
    deleteLocalHistory = false,
  ): Promise<RemoveRecompResult> =>
    invoke<RemoveRecompResult>('remove_recomp_from_launcher', { gameId, deleteLocalHistory }),

  verifyRecompsInstallations: (): Promise<RecompVerificationSummary> =>
    invoke<RecompVerificationSummary>('verify_recomps_installations'),

  relocateRecompInstallation: (
    gameId: string,
    newFolderPath: string,
    explicitExePath?: string | null,
  ): Promise<RelocateRecompResult> =>
    invoke<RelocateRecompResult>('relocate_recomp_installation', {
      gameId,
      newFolderPath,
      explicitExePath: explicitExePath ?? null,
    }),

  listReimportExclusions: (providerId?: string | null): Promise<ReimportExclusionView[]> =>
    invoke<ReimportExclusionView[]>('list_reimport_exclusions', {
      providerId: providerId ?? null,
    }),

  deleteReimportExclusion: (exclusionId: string): Promise<void> =>
    invoke<void>('delete_reimport_exclusion', { exclusionId }),

  launchClassicDisc: (
    gameId: string,
    discNumber?: number | null,
    useM3u = false,
  ): Promise<LaunchStatusEvent> =>
    invoke<LaunchStatusEvent>('launch_classic_disc', {
      gameId,
      discNumber: discNumber ?? null,
      useM3u,
    }),

  listCollections: (): Promise<CollectionView[]> => invoke<CollectionView[]>('list_collections'),

  createCollection: (input: CreateCollectionInput): Promise<CollectionView> =>
    invoke<CollectionView>('create_collection', { input }),

  deleteCollection: (collectionId: string): Promise<void> =>
    invoke<void>('delete_collection', { collectionId }),

  addGameToCollection: (collectionId: string, gameId: string): Promise<void> =>
    invoke<void>('add_game_to_collection', { collectionId, gameId }),

  removeGameFromCollection: (collectionId: string, gameId: string): Promise<void> =>
    invoke<void>('remove_game_from_collection', { collectionId, gameId }),

  importEpicV2Collections: (): Promise<EpicCollectionImportSummary> =>
    invoke<EpicCollectionImportSummary>('import_epic_v2_collections'),

  listGameScreenshots: (gameId: string): Promise<GameScreenshotView[]> =>
    invoke<GameScreenshotView[]>('list_game_screenshots', { gameId }),

  ensureGameFeatures: (gameId: string): Promise<boolean> =>
    invoke<boolean>('ensure_game_features', { gameId }),

  listTags: (): Promise<TagView[]> => invoke<TagView[]>('list_tags'),

  createTag: (input: CreateTagInput): Promise<TagView> => invoke<TagView>('create_tag', { input }),

  deleteTag: (tagId: string): Promise<void> => invoke<void>('delete_tag', { tagId }),

  addTagToGame: (gameId: string, tagId: string): Promise<void> =>
    invoke<void>('add_tag_to_game', { gameId, tagId }),

  removeTagFromGame: (gameId: string, tagId: string): Promise<void> =>
    invoke<void>('remove_tag_from_game', { gameId, tagId }),

  listWishlistItems: (): Promise<WishlistItemView[]> =>
    invoke<WishlistItemView[]>('list_wishlist_items'),

  createWishlistItem: (input: CreateWishlistItemInput): Promise<WishlistItemView> =>
    invoke<WishlistItemView>('create_wishlist_item', { input }),

  deleteWishlistItem: (itemId: string): Promise<void> =>
    invoke<void>('delete_wishlist_item', { itemId }),

  syncSteamWishlist: (): Promise<WishlistSyncSummary> =>
    invoke<WishlistSyncSummary>('sync_steam_wishlist'),

  refreshWishlistDeals: (): Promise<WishlistSyncSummary> =>
    invoke<WishlistSyncSummary>('refresh_wishlist_deals'),

  getGameDlcs: (gameId: string, providerId?: string | null): Promise<GameDlcsView> =>
    invoke<GameDlcsView>('get_game_dlcs', { gameId, providerId: providerId ?? null }),

  listGamePlaySessions: (gameId: string, limit = 15): Promise<PlaySessionView[]> =>
    invoke<PlaySessionView[]>('list_game_play_sessions', { gameId, limit }),

  pickRandomGame: (input: RandomizerInput): Promise<RandomizerResult> =>
    invoke<RandomizerResult>('pick_random_game', { input }),

  exportLibraryJson: (customDir?: string | null): Promise<ExportBackupResult> =>
    invoke<ExportBackupResult>('export_library_json', { customDir: customDir ?? null }),

  backupDatabaseSqlite: (customDir?: string | null): Promise<ExportBackupResult> =>
    invoke<ExportBackupResult>('backup_database_sqlite', { customDir: customDir ?? null }),

  pickDirectory: async (title = 'Selecionar pasta'): Promise<string | null> => {
    const selected = await open({
      multiple: false,
      directory: true,
      title,
    });
    return typeof selected === 'string' ? selected : null;
  },

  pickExecutableFile: async (): Promise<string | null> => {
    const selected = await open({
      multiple: false,
      directory: false,
      title: 'Selecionar executável do jogo',
      filters: [{ name: 'Executáveis Windows', extensions: ['exe', 'lnk'] }],
    });
    return typeof selected === 'string' ? selected : null;
  },

  pickRecompExecutableFile: async (): Promise<string | null> => {
    const selected = await open({
      multiple: false,
      directory: false,
      title: 'Selecionar executável ou script do Recomp (.exe, .bat, .cmd, .py)',
      filters: [
        {
          name: 'Executáveis e Scripts (.exe, .bat, .cmd, .py, .pyw, .lnk)',
          extensions: ['exe', 'bat', 'cmd', 'py', 'pyw', 'lnk'],
        },
      ],
    });
    return typeof selected === 'string' ? selected : null;
  },

  pickImageFile: async (): Promise<string | null> => {
    const selected = await open({
      multiple: false,
      directory: false,
      title: 'Selecionar imagem ou arte animada',
      filters: [
        {
          name: 'Imagens e Artes Animadas (PNG/APNG, JPG, WebP, GIF, ICO, WebM)',
          extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'ico', 'webm'],
        },
      ],
    });
    return typeof selected === 'string' ? selected : null;
  },

  onDiscoveryProgress: (cb: (event: DiscoveryProgressEvent) => void): Promise<UnlistenFn> =>
    listen<DiscoveryProgressEvent>('nexus://discovery-progress', (e) => cb(e.payload)),

  onDiscoveryCompleted: (cb: (summary: DiscoverySummary) => void): Promise<UnlistenFn> =>
    listen<DiscoverySummary>('nexus://discovery-completed', (e) => cb(e.payload)),

  onLaunchStatus: (cb: (event: LaunchStatusEvent) => void): Promise<UnlistenFn> =>
    listen<LaunchStatusEvent>('nexus://launch-status', (e) => cb(e.payload)),

  onBatchArtworkProgress: (cb: (event: BatchArtworkProgressEvent) => void): Promise<UnlistenFn> =>
    listen<BatchArtworkProgressEvent>('nexus://batch-artwork-progress', (e) => cb(e.payload)),

  onSyncProgress: (cb: (event: SyncProgressEvent) => void): Promise<UnlistenFn> =>
    listen<SyncProgressEvent>('nexus://sync-progress', (e) => cb(e.payload)),

  onSyncCompleted: (cb: (summary: SyncSummary) => void): Promise<UnlistenFn> =>
    listen<SyncSummary>('nexus://sync-completed', (e) => cb(e.payload)),

  onSessionUpdated: (cb: (event: ActiveSessionEvent) => void): Promise<UnlistenFn> =>
    listen<ActiveSessionEvent>('nexus://session-updated', (e) => cb(e.payload)),

  onAchievementSyncProgress: (
    cb: (event: AchievementSyncProgressEvent) => void,
  ): Promise<UnlistenFn> =>
    listen<AchievementSyncProgressEvent>('nexus://achievement-sync-progress', (e) => cb(e.payload)),

  onLogoUpdated: (cb: (gameId: string) => void): Promise<UnlistenFn> =>
    listen<string>('nexus://logo-updated', (event) => cb(event.payload)),

  onGameMediaUpdated: (cb: (gameId: string) => void): Promise<UnlistenFn> =>
    listen<string>('nexus://game-media-updated', (event) => cb(event.payload)),

  onOpenConsoleMode: (cb: () => void): Promise<UnlistenFn> =>
    listen('nexus://open-console-mode', () => cb()),
};
