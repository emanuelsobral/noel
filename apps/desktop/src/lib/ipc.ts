import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';

import type {
  DiagnosticsSnapshot,
  DiscoveryProgressEvent,
  DiscoverySummary,
  GameCardSummary,
  GameDetail,
  LaunchStatusEvent,
  LibraryFilter,
  ManualGameInput,
  ProviderStatusView,
  UpdateGameUserData,
} from '../types/ipc';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * Returns the validated `nexusart://` URL for a game's cover or banner.
 * Only works for game IDs persisted in SQLite (no arbitrary filesystem access).
 */
export function buildGameArtworkUrl(gameId: string, kind: 'cover' | 'banner'): string {
  return `http://nexusart.localhost/${encodeURIComponent(gameId)}/${kind}`;
}

export const nexusApi = {
  listGames: (filter: LibraryFilter): Promise<GameCardSummary[]> =>
    invoke<GameCardSummary[]>('list_games', { filter }),

  getGameDetail: (gameId: string): Promise<GameDetail> =>
    invoke<GameDetail>('get_game_detail', { gameId }),

  updateGameUserData: (gameId: string, patch: UpdateGameUserData): Promise<GameDetail> =>
    invoke<GameDetail>('update_game_user_data', { gameId, patch }),

  addManualGame: (input: ManualGameInput): Promise<GameDetail> =>
    invoke<GameDetail>('add_manual_game', { input }),

  listProviders: (): Promise<ProviderStatusView[]> =>
    invoke<ProviderStatusView[]>('list_providers'),

  listVolumes: (): Promise<string[]> => invoke<string[]>('list_volumes'),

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

  openInstallationFolder: (gameId: string, installationId?: string): Promise<string> =>
    invoke<string>('open_installation_folder', {
      gameId,
      installationId: installationId ?? null,
    }),

  getDiagnostics: (): Promise<DiagnosticsSnapshot> =>
    invoke<DiagnosticsSnapshot>('get_app_diagnostics'),

  pickExecutableFile: async (): Promise<string | null> => {
    const selected = await open({
      multiple: false,
      directory: false,
      title: 'Selecionar executável do jogo',
      filters: [{ name: 'Executáveis Windows', extensions: ['exe', 'lnk'] }],
    });
    return typeof selected === 'string' ? selected : null;
  },

  onDiscoveryProgress: (cb: (event: DiscoveryProgressEvent) => void): Promise<UnlistenFn> =>
    listen<DiscoveryProgressEvent>('nexus://discovery-progress', (e) => cb(e.payload)),

  onDiscoveryCompleted: (cb: (summary: DiscoverySummary) => void): Promise<UnlistenFn> =>
    listen<DiscoverySummary>('nexus://discovery-completed', (e) => cb(e.payload)),

  onLaunchStatus: (cb: (event: LaunchStatusEvent) => void): Promise<UnlistenFn> =>
    listen<LaunchStatusEvent>('nexus://launch-status', (e) => cb(e.payload)),
};
