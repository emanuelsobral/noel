import { create } from 'zustand';

import { applyThemePalette, isValidThemePaletteId, type ThemePaletteId } from '../lib/themes';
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

export type LibraryViewMode = 'grid' | 'list' | 'steam';
export type CardSize = 'sm' | 'md' | 'lg';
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

function readStoredCardSize(): CardSize {
  try {
    const raw = window.localStorage.getItem('nexus.cardSize');
    if (raw === 'sm' || raw === 'md' || raw === 'lg') return raw;
  } catch {
    // ignore storage errors
  }
  return 'md';
}

function readStoredThemePalette(): ThemePaletteId {
  try {
    const raw = window.localStorage.getItem('nexus.themePalette');
    if (isValidThemePaletteId(raw)) {
      applyThemePalette(raw);
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  applyThemePalette('obsidian');
  return 'obsidian';
}

interface UiState {
  viewMode: LibraryViewMode;
  cardSize: CardSize;
  softwareOnly: boolean;
  setSoftwareOnly: (value: boolean) => void;
  search: string;
  providerFilter: string | null;
  volumeFilter: string | null;
  backlogFilter: BacklogStatus | null;
  collectionFilter: string | null;
  tagFilter: string | null;
  featureFilter: string | null;
  selectedSplitGameId: string | null;
  installFilter: InstallFilterMode;
  favoritesOnly: boolean;
  includeHidden: boolean;
  formerGamePassOnly: boolean;
  sort: LibrarySort;
  manualModalOpen: boolean;
  editingManualGame: GameDetail | null;
  artworkAnimationMode: ArtworkAnimationMode;
  themePalette: ThemePaletteId;
  isDiscovering: boolean;
  discoveryMessage: string | null;
  batchArtworkProgress: BatchArtworkProgressEvent | null;
  achievementSyncProgress: AchievementSyncProgressEvent | null;
  lastLaunchStatus: LaunchStatusEvent | null;
  activeSession: ActiveSessionEvent | null;
  artworkRevision: number;
  artworkByGame: Record<string, number>;

  setViewMode: (mode: LibraryViewMode) => void;
  setCardSize: (size: CardSize) => void;
  setSearch: (value: string) => void;
  setProviderFilter: (id: string | null) => void;
  setVolumeFilter: (vol: string | null) => void;
  setBacklogFilter: (status: BacklogStatus | null) => void;
  setCollectionFilter: (id: string | null) => void;
  setTagFilter: (id: string | null) => void;
  setFeatureFilter: (feature: string | null) => void;
  setSelectedSplitGameId: (id: string | null) => void;
  setInstallFilter: (mode: InstallFilterMode) => void;
  setFavoritesOnly: (value: boolean) => void;
  setIncludeHidden: (value: boolean) => void;
  setFormerGamePassOnly: (value: boolean) => void;
  setSort: (sort: LibrarySort) => void;
  resetFilters: () => void;
  setManualModalOpen: (open: boolean) => void;
  openEditManualGame: (game: GameDetail) => void;
  setArtworkAnimationMode: (mode: ArtworkAnimationMode) => void;
  setThemePalette: (theme: ThemePaletteId) => void;
  setDiscoveryProgress: (event: DiscoveryProgressEvent | null) => void;
  setDiscovering: (running: boolean) => void;
  setBatchArtworkProgress: (event: BatchArtworkProgressEvent | null) => void;
  setAchievementSyncProgress: (event: AchievementSyncProgressEvent | null) => void;
  setLaunchStatus: (event: LaunchStatusEvent | null) => void;
  setActiveSession: (event: ActiveSessionEvent | null) => void;
  bumpArtworkRevision: (id?: string) => void;
}

export const useUiStore = create<UiState>((set) => ({
  viewMode: 'grid',
  cardSize: readStoredCardSize(),
  softwareOnly: false,
  setSoftwareOnly: (softwareOnly) => set({ softwareOnly }),
  search: '',
  providerFilter: null,
  volumeFilter: null,
  backlogFilter: null,
  collectionFilter: null,
  tagFilter: null,
  featureFilter: null,
  selectedSplitGameId: null,
  installFilter: 'all',
  favoritesOnly: false,
  includeHidden: false,
  formerGamePassOnly: false,
  sort: 'title_asc',
  manualModalOpen: false,
  editingManualGame: null,
  artworkAnimationMode: readStoredAnimationMode(),
  themePalette: readStoredThemePalette(),
  isDiscovering: false,
  discoveryMessage: null,
  batchArtworkProgress: null,
  achievementSyncProgress: null,
  lastLaunchStatus: null,
  activeSession: null,
  artworkRevision: 1,
  artworkByGame: {},

  setViewMode: (viewMode) => set({ viewMode }),
  setCardSize: (cardSize) => {
    try {
      window.localStorage.setItem('nexus.cardSize', cardSize);
    } catch {
      // ignore storage errors
    }
    set({ cardSize });
  },
  setSearch: (search) => set({ search }),
  setProviderFilter: (providerFilter) => set({ providerFilter }),
  setVolumeFilter: (volumeFilter) => set({ volumeFilter }),
  setBacklogFilter: (backlogFilter) => set({ backlogFilter }),
  setCollectionFilter: (collectionFilter) => set({ collectionFilter }),
  setTagFilter: (tagFilter) => set({ tagFilter }),
  setFeatureFilter: (featureFilter) => set({ featureFilter }),
  setSelectedSplitGameId: (selectedSplitGameId) => set({ selectedSplitGameId }),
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
      collectionFilter: null,
      tagFilter: null,
      featureFilter: null,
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
  setThemePalette: (themePalette) => {
    applyThemePalette(themePalette);
    try {
      window.localStorage.setItem('nexus.themePalette', themePalette);
    } catch {
      // ignore storage errors
    }
    set({ themePalette });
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
  bumpArtworkRevision: (id) =>
    set((s) => {
      if (id)
        return {
          artworkByGame: {
            ...s.artworkByGame,
            [id]: (s.artworkByGame[id] ?? s.artworkRevision) + 1,
          },
        };
      return {
        artworkRevision: Math.max(s.artworkRevision, ...Object.values(s.artworkByGame)) + 1,
        artworkByGame: {},
      };
    }),
}));
