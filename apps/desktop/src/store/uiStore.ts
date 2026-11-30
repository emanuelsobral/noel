import { create } from 'zustand';

import type {
  BacklogStatus,
  DiscoveryProgressEvent,
  LaunchStatusEvent,
  LibrarySort,
} from '../types/ipc';

export type LibraryViewMode = 'grid' | 'list';

interface UiState {
  sidebarCollapsed: boolean;
  viewMode: LibraryViewMode;
  search: string;
  providerFilter: string | null;
  volumeFilter: string | null;
  backlogFilter: BacklogStatus | null;
  favoritesOnly: boolean;
  includeHidden: boolean;
  sort: LibrarySort;
  manualModalOpen: boolean;
  isDiscovering: boolean;
  discoveryMessage: string | null;
  lastLaunchStatus: LaunchStatusEvent | null;
  artworkRevision: number;

  toggleSidebar: () => void;
  setViewMode: (mode: LibraryViewMode) => void;
  setSearch: (value: string) => void;
  setProviderFilter: (id: string | null) => void;
  setVolumeFilter: (vol: string | null) => void;
  setBacklogFilter: (status: BacklogStatus | null) => void;
  setFavoritesOnly: (value: boolean) => void;
  setIncludeHidden: (value: boolean) => void;
  setSort: (sort: LibrarySort) => void;
  resetFilters: () => void;
  setManualModalOpen: (open: boolean) => void;
  setDiscoveryProgress: (event: DiscoveryProgressEvent | null) => void;
  setDiscovering: (running: boolean) => void;
  setLaunchStatus: (event: LaunchStatusEvent | null) => void;
  bumpArtworkRevision: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: false,
  viewMode: 'grid',
  search: '',
  providerFilter: null,
  volumeFilter: null,
  backlogFilter: null,
  favoritesOnly: false,
  includeHidden: false,
  sort: 'title_asc',
  manualModalOpen: false,
  isDiscovering: false,
  discoveryMessage: null,
  lastLaunchStatus: null,
  artworkRevision: 1,

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setViewMode: (viewMode) => set({ viewMode }),
  setSearch: (search) => set({ search }),
  setProviderFilter: (providerFilter) => set({ providerFilter }),
  setVolumeFilter: (volumeFilter) => set({ volumeFilter }),
  setBacklogFilter: (backlogFilter) => set({ backlogFilter }),
  setFavoritesOnly: (favoritesOnly) => set({ favoritesOnly }),
  setIncludeHidden: (includeHidden) => set({ includeHidden }),
  setSort: (sort) => set({ sort }),
  resetFilters: () =>
    set({
      search: '',
      providerFilter: null,
      volumeFilter: null,
      backlogFilter: null,
      favoritesOnly: false,
      includeHidden: false,
    }),
  setManualModalOpen: (manualModalOpen) => set({ manualModalOpen }),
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
  setLaunchStatus: (lastLaunchStatus) => set({ lastLaunchStatus }),
  bumpArtworkRevision: () => set((s) => ({ artworkRevision: s.artworkRevision + 1 })),
}));
