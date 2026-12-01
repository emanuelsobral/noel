import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';

import type {
  ArtworkKind,
  BatchArtworkProgressEvent,
  BatchArtworkSummary,
  ConflictResolutionAction,
  DashboardSummary,
  DiagnosticsSnapshot,
  DiscoveryProgressEvent,
  DiscoverySummary,
  GameCardSummary,
  GameDetail,
  GameWaveCatalogView,
  ImportConflictView,
  LaunchStatusEvent,
  LibraryFilter,
  ManualGameInput,
  ProviderStatusView,
  SteamGridDbAsset,
  SteamGridDbGame,
  SteamGridDbStatus,
  SteamWebApiStatus,
  SteamWebApiSyncSummary,
  StorageOverview,
  UpdateGameUserData,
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

export const nexusApi = {
  getDashboardSummary: (): Promise<DashboardSummary> =>
    invoke<DashboardSummary>('get_dashboard_summary'),

  listGames: (filter: LibraryFilter): Promise<GameCardSummary[]> =>
    invoke<GameCardSummary[]>('list_games', { filter }),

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

  requestInstallGame: (gameId: string, providerId: string): Promise<string> =>
    invoke<string>('request_install_game', { gameId, providerId }),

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

  resetArtwork: (gameId: string, kind: ArtworkKind): Promise<GameDetail> =>
    invoke<GameDetail>('reset_artwork', { gameId, kind }),

  fillMissingArtwork: (): Promise<BatchArtworkSummary> =>
    invoke<BatchArtworkSummary>('fill_missing_artwork'),

  cancelBatchArtwork: (): Promise<void> => invoke<void>('cancel_batch_artwork'),

  pickExecutableFile: async (): Promise<string | null> => {
    const selected = await open({
      multiple: false,
      directory: false,
      title: 'Selecionar executável do jogo',
      filters: [{ name: 'Executáveis Windows', extensions: ['exe', 'lnk'] }],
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
};
