import { create } from 'zustand';

import type {
  AchievementSyncProgressEvent,
  ActiveSessionEvent,
  BacklogStatus,
  BatchArtworkProgressEvent,
  DiscoveryProgressEvent,
  GameDetail,
  LaunchStatusEvent,
  LibrarySort,
} from '../types/ipc';

export type LibraryViewMode = 'grid' | 'list';
export type InstallFilterMode = 'all' | 'installed' | 'not_installed';
export type ArtworkAnimationMode = 'always' | 'hover';

function readStoredAnimationMode(): ArtworkAnimationMode {
  try {
    const raw = window.localStorage.getItem('nexus.artworkAnimationMode');
    if (raw === 'hover' || raw === 'always') return raw;
  } catch {
    // ignore storage errors
  }
  return 'always';
}

interface UiState {
  sidebarCollapsed: boolean;
  viewMode: LibraryViewMode;
  search: string;
  providerFilter: string | null;
  volumeFilter: string | null;
  backlogFilter: BacklogStatus | null;
  installFilter: InstallFilterMode;
  favoritesOnly: boolean;
  includeHidden: boolean;
  formerGamePassOnly: boolean;
  sort: LibrarySort;
  manualModalOpen: boolean;
  editingManualGame: GameDetail | null;
  artworkAnimationMode: ArtworkAnimationMode;
  isDiscovering: boolean;
  discoveryMessage: string | null;
  batchArtworkProgress: BatchArtworkProgressEvent | null;
  achievementSyncProgress: AchievementSyncProgressEvent | null;
  lastLaunchStatus: LaunchStatusEvent | null;
  activeSession: ActiveSessionEvent | null;
  artworkRevision: number;

  toggleSidebar: () => void;
  setViewMode: (mode: LibraryViewMode) => void;
  setSearch: (value: string) => void;
  setProviderFilter: (id: string | null) => void;
  setVolumeFilter: (vol: string | null) => void;
  setBacklogFilter: (status: BacklogStatus | null) => void;
  setInstallFilter: (mode: InstallFilterMode) => void;
  setFavoritesOnly: (value: boolean) => void;
  setIncludeHidden: (value: boolean) => void;
  setFormerGamePassOnly: (value: boolean) => void;
  setSort: (sort: LibrarySort) => void;
  resetFilters: () => void;
  setManualModalOpen: (open: boolean) => void;
  openEditManualGame: (game: GameDetail) => void;
  setArtworkAnimationMode: (mode: ArtworkAnimationMode) => void;
  setDiscoveryProgress: (event: DiscoveryProgressEvent | null) => void;
  setDiscovering: (running: boolean) => void;
  setBatchArtworkProgress: (event: BatchArtworkProgressEvent | null) => void;
  setAchievementSyncProgress: (event: AchievementSyncProgressEvent | null) => void;
  setLaunchStatus: (event: LaunchStatusEvent | null) => void;
  setActiveSession: (event: ActiveSessionEvent | null) => void;
  bumpArtworkRevision: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: false,
  viewMode: 'grid',
  search: '',
  providerFilter: null,
  volumeFilter: null,
  backlogFilter: null,
  installFilter: 'all',
  favoritesOnly: false,
  includeHidden: false,
  formerGamePassOnly: false,
  sort: 'title_asc',
  manualModalOpen: false,
  editingManualGame: null,
  artworkAnimationMode: readStoredAnimationMode(),
  isDiscovering: false,
  discoveryMessage: null,
  batchArtworkProgress: null,
  achievementSyncProgress: null,
  lastLaunchStatus: null,
  activeSession: null,
  artworkRevision: 1,

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setViewMode: (viewMode) => set({ viewMode }),
  setSearch: (search) => set({ search }),
  setProviderFilter: (providerFilter) => set({ providerFilter }),
  setVolumeFilter: (volumeFilter) => set({ volumeFilter }),
  setBacklogFilter: (backlogFilter) => set({ backlogFilter }),
  setInstallFilter: (installFilter) => set({ installFilter }),
  setFavoritesOnly: (favoritesOnly) => set({ favoritesOnly }),
  setIncludeHidden: (includeHidden) => set({ includeHidden }),
  setFormerGamePassOnly: (formerGamePassOnly) => set({ formerGamePassOnly }),
  setSort: (sort) => set({ sort }),
  resetFilters: () =>
    set({
      search: '',
      providerFilter: null,
      volumeFilter: null,
      backlogFilter: null,
      installFilter: 'all',
      favoritesOnly: false,
      includeHidden: false,
      formerGamePassOnly: false,
    }),
  setManualModalOpen: (manualModalOpen) =>
    set((s) => ({
      manualModalOpen,
      editingManualGame: manualModalOpen ? s.editingManualGame : null,
    })),
  openEditManualGame: (game) =>
    set({
      manualModalOpen: true,
      editingManualGame: game,
    }),
  setArtworkAnimationMode: (artworkAnimationMode) => {
    try {
      window.localStorage.setItem('nexus.artworkAnimationMode', artworkAnimationMode);
    } catch {
      // ignore storage errors
    }
    set({ artworkAnimationMode });
  },
  setDiscoveryProgress: (event) =>
    set({
      isDiscovering: event !== null,
      discoveryMessage: event?.message ?? null,
    }),
  setDiscovering: (isDiscovering) =>
    set((s) => ({
      isDiscovering,
      discoveryMessage: isDiscovering ? s.discoveryMessage : null,
    })),
  setBatchArtworkProgress: (batchArtworkProgress) => set({ batchArtworkProgress }),
  setAchievementSyncProgress: (achievementSyncProgress) => set({ achievementSyncProgress }),
  setLaunchStatus: (lastLaunchStatus) => set({ lastLaunchStatus }),
  setActiveSession: (activeSession) => set({ activeSession }),
  bumpArtworkRevision: () => set((s) => ({ artworkRevision: s.artworkRevision + 1 })),
}));
