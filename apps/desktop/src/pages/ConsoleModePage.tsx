import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bookmark,
  Dices,
  Filter,
  Gamepad2,
  GitMerge,
  HardDrive,
  Home,
  Library,
  LogOut,
  MonitorDown,
  Palette,
  RefreshCw,
  Rocket,
  Search,
  Settings,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AmbientSettings, AmbientWash, levels, useAmbient } from '../components/Ambient';
import { ArtworkMedia } from '../components/ArtworkMedia';
import { ConsoleAchievementGallery } from '../components/ConsoleAchievementGallery';
import { ConsoleAddRecompModal } from '../components/ConsoleAddRecompModal';
import { ConsoleFranchiseBgModal } from '../components/ConsoleFranchiseBgModal';
import { ConsoleFranchiseGrid } from '../components/ConsoleFranchiseGrid';
import { ConsoleGameDetailOverlay } from '../components/ConsoleGameDetailOverlay';
import { ConsoleGameSuggestion } from '../components/ConsoleGameSuggestion';
import {
  type ConsoleHomeRow,
  ConsoleHomeRows,
  consoleFranchiseHomeRow,
  homeRowLength,
} from '../components/ConsoleHomeRows';
import { ConsoleKeyboard } from '../components/ConsoleKeyboard';
import { ConsoleLibraryGrid, libraryNeighbor } from '../components/ConsoleLibraryGrid';
import { ConsoleModalControls } from '../components/ConsoleModalControls';
import { ConsoleRetroDiscovery } from '../components/ConsoleRetroDiscovery';
import { ConsoleStatistics } from '../components/ConsoleStatistics';
import { ConsoleStorage } from '../components/ConsoleStorage';
import {
  ControllerButton,
  ControllerContext,
  type ControllerPreference,
  controllerFamily,
  readControllerPreference,
} from '../components/ControllerButton';
import { DescriptionApiSettings } from '../components/DescriptionApiSettings';
import { Loading, Notice } from '../components/Feedback';
import { GameArtwork } from '../components/GameArtwork';
import { GlobalSearch } from '../components/GlobalSearch';
import { LayoutButton, LayoutEditor, useHomeLayout } from '../components/HomeLayout';
import { ManualGameMerger } from '../components/ManualGameMerger';
import { NoelBrand } from '../components/NoelBrand';
import { RetroSystemArt, RetroSystemShelf } from '../components/RetroSystemShelf';
import { ThemeEditor } from '../components/ThemeEditor';
import { ThemePreview } from '../components/ThemePreview';
import { useNavIndicator, usePageMotion } from '../components/usePageMotion';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import { prioritizeSteamRollups } from '../lib/consoleAchievements';
import {
  CONSOLE_SOUND_LABELS,
  CONSOLE_SOUND_LEVELS,
  type ConsoleSoundLevel,
  playConsoleSound,
  readConsoleSoundLevel,
  setConsoleSoundLevel,
} from '../lib/consoleAudio';
import { groupRetroSystems, matchesRetroFilter, type RetroFilterId } from '../lib/consoleRetro';
import { providerDisplayName } from '../lib/format';
import {
  type FranchiseBackgroundChoice,
  readFranchiseBackgrounds,
  resolveFranchiseBackdrop,
} from '../lib/franchiseBackground';
import { isTauriRuntime, nexusApi } from '../lib/ipc';
import { navigationScroll } from '../lib/motion';
import { ordered, timeline } from '../lib/sagaTimeline';
import { useThemeCatalog } from '../lib/themes';
import { useUiStore } from '../store/uiStore';
import type { BacklogStatus, FranchiseShelf, GameCardSummary } from '../types/ipc';

type ConsoleTabId =
  | 'home'
  | 'library'
  | 'achievements'
  | 'statistics'
  | 'storage'
  | 'wishlist'
  | 'retro'
  | 'settings';

const CONSOLE_TABS: Array<{ id: ConsoleTabId; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Início', icon: Home },
  { id: 'library', label: 'Biblioteca', icon: Library },
  { id: 'achievements', label: 'Conquistas', icon: Trophy },
  { id: 'statistics', label: 'Estatísticas', icon: BarChart3 },
  { id: 'storage', label: 'Armazenamento', icon: HardDrive },
  { id: 'wishlist', label: 'Wishlist', icon: Bookmark },
  { id: 'retro', label: 'Emuladores & Recomps', icon: Rocket },
  { id: 'settings', label: 'Configurações', icon: Settings },
];

type LibraryQuickFilter =
  | 'software'
  | 'all'
  | 'installed'
  | 'favorites'
  | 'controller'
  | 'single_player'
  | 'coop'
  | 'multiplayer'
  | 'steam'
  | 'epic'
  | 'gog'
  | 'xbox'
  | 'playing'
  | 'completed_100'
  | 'franchises';

const LIBRARY_FILTERS: Array<{ id: LibraryQuickFilter; label: string }> = [
  { id: 'software', label: 'Softwares' },
  { id: 'all', label: 'Jogos' },
  { id: 'franchises', label: 'Franquias' },
  { id: 'installed', label: 'Instalados' },
  { id: 'favorites', label: 'Favoritos' },
  { id: 'controller', label: 'Controle' },
  { id: 'single_player', label: 'Single Player' },
  { id: 'coop', label: 'Co-op' },
  { id: 'multiplayer', label: 'Multiplayer' },
  { id: 'steam', label: 'Steam' },
  { id: 'epic', label: 'Epic' },
  { id: 'gog', label: 'GOG' },
  { id: 'xbox', label: 'Xbox' },
  { id: 'playing', label: 'Jogando' },
  { id: 'completed_100', label: '100%' },
];

type AchFilterId = 'all' | 'perfect' | 'almost' | 'in_progress';
const ACH_FILTERS: Array<{ id: AchFilterId; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'perfect', label: '100% Perfeitos' },
  { id: 'almost', label: 'Quase lá (75%+)' },
  { id: 'in_progress', label: 'Em progresso' },
];

type StatsSubTabId = 'overview' | 'hall' | 'platforms' | 'replay';
const STATS_SUBTABS: Array<{ id: StatsSubTabId; label: string }> = [
  { id: 'overview', label: 'Visão Geral & Semana' },
  { id: 'hall', label: 'Hall da Fama (Top 10)' },
  { id: 'platforms', label: 'Plataformas & Sessões' },
  { id: 'replay', label: 'NEXUS Replay' },
];

const RETRO_FILTERS: Array<{ id: RetroFilterId; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'classics', label: 'Emuladores' },
  { id: 'recomps', label: 'Recomps' },
];

const GRID_COLS = 5;

function TriggerBar({
  items,
  activeIdx,
  onSelect,
}: {
  items: Array<{ id: string; label: string }>;
  activeIdx: number;
  onSelect: (idx: number) => void;
}) {
  const filters = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = filters.current;
    const selected = strip?.querySelectorAll<HTMLButtonElement>('button')[activeIdx];
    if (!strip || !selected) return;
    strip.scrollLeft = selected.offsetLeft - (strip.clientWidth - selected.offsetWidth) / 2;
  }, [activeIdx]);
  return (
    <div className="console-filter-bar flex min-w-0 items-center gap-2">
      <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-extrabold text-ink-primary">
        <ControllerButton button="LT" />
      </span>
      <div
        ref={filters}
        className="relative flex min-w-0 items-center gap-2 overflow-x-auto py-1 [scrollbar-width:none]"
      >
        {items.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={idx === activeIdx}
            onClick={() => onSelect(idx)}
            className={`shrink-0 rounded-lg px-3 py-1.5 type-meta font-bold transition ${
              idx === activeIdx
                ? 'action-accent shadow-md shadow-accent/30'
                : 'border border-subtle-border bg-surface text-ink-secondary hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-extrabold text-ink-primary">
        <ControllerButton button="RT" />
      </span>
    </div>
  );
}

function readCustomWishlistArt(): Record<string, string> {
  try {
    const raw = localStorage.getItem('nexus.wishlistArt');
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function WishlistArt({
  steamAppId,
  customUrl,
  alt,
  className,
  iconClassName = 'h-5 w-5',
}: {
  steamAppId: number | null;
  customUrl?: string | null;
  alt: string;
  className: string;
  iconClassName?: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const urls = [
    ...(customUrl ? [customUrl] : []),
    ...(steamAppId
      ? [
          `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/header.jpg`,
          `https://cdn.akamai.steamstatic.com/steam/apps/${steamAppId}/header.jpg`,
          `https://cdn.akamai.steamstatic.com/steam/apps/${steamAppId}/capsule_616x353.jpg`,
        ]
      : []),
  ];
  if (attempt >= urls.length) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-elevated to-canvas text-ink-secondary/50">
        <Bookmark className={iconClassName} />
      </div>
    );
  }
  return (
    <img
      loading="lazy"
      decoding="async"
      src={urls[attempt]}
      alt={alt}
      className={className}
      onError={() => setAttempt((a) => a + 1)}
    />
  );
}

function formatPriceCents(cents: number | null, currency?: string | null): string | null {
  if (cents == null) return null;
  if (cents === 0) return 'Grátis';
  const code = (currency || 'BRL').toUpperCase();
  const value = cents / 100;
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: code }).format(value);
  } catch {
    return `${code} ${value.toFixed(2)}`;
  }
}

export function ConsoleModePage() {
  const home = useHomeLayout('console');
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const palettes = useThemeCatalog();
  const [editingTheme, setEditingTheme] = useState<'new' | 'edit' | null>(null);
  const themePalette = useUiStore((s) => s.themePalette);
  const setThemePalette = useUiStore((s) => s.setThemePalette);

  const [sectionsOpen, setSectionsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ConsoleTabId>('home');
  const [homeRowIdx, setHomeRowIdx] = useState(0);
  const [homeColumns, setHomeColumns] = useState<Record<string, number>>({});
  const main = useRef<HTMLElement>(null);
  usePageMotion(activeTab, main);
  const navRef = useNavIndicator(activeTab);
  const homeReturnRow = useRef(0);
  const [wishlistIdx, setWishlistIdx] = useState(0);
  const [selectedWishlistId, setSelectedWishlistId] = useState<string | null>(null);
  const [confirmRemoveWishlist, setConfirmRemoveWishlist] = useState(false);
  const [addWishlistOpen, setAddWishlistOpen] = useState(false);
  const [newWishTitle, setNewWishTitle] = useState('');
  const [newWishStore, setNewWishStore] = useState('');
  const [newWishTarget, setNewWishTarget] = useState('');
  const [newWishPriority, setNewWishPriority] = useState(2);
  const [customWishlistArt, setCustomWishlistArt] =
    useState<Record<string, string>>(readCustomWishlistArt);
  const [sgdbWishOpen, setSgdbWishOpen] = useState(false);
  const [sgdbWishQuery, setSgdbWishQuery] = useState('');
  const [sgdbWishAssets, setSgdbWishAssets] = useState<
    Array<{ id: number; url: string; thumb: string }>
  >([]);
  const [sgdbWishLoading, setSgdbWishLoading] = useState(false);
  const [apiSettingsOpen, setApiSettingsOpen] = useState(false);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [retroToolsOpen, setRetroToolsOpen] = useState(false);
  const [addRecompOpen, setAddRecompOpen] = useState(false);
  const [selectedShelf, setExpandedFranchise] = useState<FranchiseShelf | null>(null);
  const [expandedSubIdx, setExpandedSubIdx] = useState(0);
  const [franchiseBgMap, setFranchiseBgMap] =
    useState<Record<string, FranchiseBackgroundChoice>>(readFranchiseBackgrounds);
  const [franchiseBgModalShelf, setFranchiseBgModalShelf] = useState<FranchiseShelf | null>(null);

  const [libraryColumns, setLibraryColumns] = useState(5);
  const [catalogPositions, setCatalogPositions] = useState<
    Partial<Record<string, { id: string; index: number }>>
  >({});
  const [libFilterIdx, setLibFilterIdx] = useState(3);
  const [franchiseIndex, setFranchiseIndex] = useState(0);
  const [franchiseColumns, setFranchiseColumns] = useState(3);
  const [achievementColumns, setAchievementColumns] = useState(2);
  const [achievementPositions, setAchievementPositions] = useState<
    Partial<Record<AchFilterId, string>>
  >({});
  const [achFilterIdx, setAchFilterIdx] = useState(0);
  const [statsSubIdx, setStatsSubIdx] = useState(0);
  const [storageRoot, setStorageRoot] = useState<string | null>(null);
  const [systemKey, setSystemKey] = useState('');
  const [systemShelfFocused, setSystemShelfFocused] = useState(true);
  const [retroFilterIdx, setRetroFilterIdx] = useState(0);

  const [gridIdx, setGridIdx] = useState(0);
  const [settingsIdx, setSettingsIdx] = useState(0);

  const [searchOpen, setSearchOpen] = useState(false);
  const [detailGameId, setDetailGameId] = useState<string | null>(null);
  const [suggestionOpen, setSuggestionOpen] = useState(false);
  type Toast = { message: string; tone: 'success' | 'error' | 'warning' | 'info' };
  const [toast, updateToast] = useState<Toast | null>(null);
  const setToast = useCallback(
    (message: string, tone: Toast['tone'] = 'success') => updateToast({ message, tone }),
    [],
  );
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  );

  const itemRefs = useRef<Record<string, HTMLElement | null>>({});

  // Queries
  const dashQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => nexusApi.getDashboardSummary(),
  });
  const collectionsQuery = useQuery({
    queryKey: ['collections'],
    queryFn: nexusApi.listCollections,
    enabled: activeTab === 'home',
  });
  const collections = collectionsQuery.data ?? [];
  const personalGames = useQueries({
    queries: collections.map((collection) => ({
      queryKey: ['games', 'console-collection', collection.id],
      enabled: activeTab === 'home',
      queryFn: () =>
        nexusApi.listGames({
          collection_id: collection.id,
          search: null,
          provider_id: null,
          installed_only: false,
          favorites_only: false,
          include_hidden: false,
          backlog_status: null,
          volume_root: null,
          sort: 'recent_played',
        }),
    })),
  });
  const personalIndex = collections.findIndex(
    (collection) => `collection:${collection.id}` === selectedShelf?.id,
  );
  const collectionGames = personalGames[personalIndex]?.data;
  const expandedFranchise = useMemo(() => {
    if (!selectedShelf) return null;
    const freshShelf =
      dashQuery.data?.franchise_shelves?.find((s) => s.id === selectedShelf.id) ?? selectedShelf;
    return collectionGames ? { ...freshShelf, games: collectionGames } : freshShelf;
  }, [selectedShelf, dashQuery.data?.franchise_shelves, collectionGames]);
  const installedQuery = useQuery({
    queryKey: ['games', 'console-installed'],
    queryFn: () =>
      nexusApi.listGames({
        search: null,
        provider_id: null,
        installed_only: true,
        favorites_only: false,
        include_hidden: false,
        backlog_status: null,
        volume_root: null,
        sort: 'recent_played',
      }),
  });

  const currentLibFilter = LIBRARY_FILTERS[libFilterIdx]?.id ?? 'installed';
  const browsingFranchises = activeTab === 'library' && currentLibFilter === 'franchises';
  const showingHome = activeTab === 'home' || (browsingFranchises && Boolean(expandedFranchise));
  const franchiseQuery = useQuery({
    queryKey: ['franchise-catalog'],
    queryFn: nexusApi.getFranchiseCatalog,
    enabled: browsingFranchises,
  });
  const franchiseShelves = useMemo(
    () =>
      (franchiseQuery.data ?? [])
        .filter((entry) => !entry.is_hidden)
        .map((entry) => entry.shelf)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [franchiseQuery.data],
  );
  const safeFranchiseIndex = Math.min(franchiseIndex, Math.max(0, franchiseShelves.length - 1));
  const libraryQuery = useQuery({
    queryKey: ['games', 'console-lib', currentLibFilter],
    enabled: activeTab === 'library' && !browsingFranchises,
    queryFn: () => {
      const providerId =
        currentLibFilter === 'steam' ||
        currentLibFilter === 'epic' ||
        currentLibFilter === 'gog' ||
        currentLibFilter === 'xbox'
          ? currentLibFilter
          : null;
      const backlogStatus: BacklogStatus | null =
        currentLibFilter === 'playing' || currentLibFilter === 'completed_100'
          ? currentLibFilter
          : null;
      const feature =
        currentLibFilter === 'controller'
          ? 'controller_support'
          : currentLibFilter === 'single_player'
            ? 'Single Player'
            : currentLibFilter === 'coop'
              ? 'Co-op'
              : currentLibFilter === 'multiplayer'
                ? 'Multiplayer'
                : null;
      return nexusApi.listGames({
        software_only: currentLibFilter === 'software',
        search: null,
        provider_id: providerId,
        installed_only: currentLibFilter === 'installed',
        favorites_only: currentLibFilter === 'favorites',
        include_hidden: false,
        backlog_status: backlogStatus,
        volume_root: null,
        feature,
        sort: 'recent_played',
      });
    },
  });

  const currentRetroFilter = RETRO_FILTERS[retroFilterIdx]?.id ?? 'all';
  const retroQuery = useQuery({
    queryKey: ['games', 'console-retro', currentRetroFilter],
    enabled: activeTab === 'retro',
    queryFn: () =>
      nexusApi.listGames({
        search: null,
        provider_id: null,
        provider_ids:
          currentRetroFilter === 'all'
            ? ['classics', 'recomps', 'gamewave']
            : currentRetroFilter === 'recomps'
              ? ['recomps', 'gamewave']
              : ['classics'],
        installed_only: false,
        favorites_only: false,
        include_hidden: false,
        backlog_status: null,
        volume_root: null,
        sort: 'title_asc',
      }),
  });

  const achOverviewQuery = useQuery({
    queryKey: ['achievements-overview', 'console-priority'],
    enabled: activeTab === 'achievements',
    queryFn: async () => {
      const [available, steam] = await Promise.all([
        nexusApi.getAchievementsOverview(),
        nexusApi.getAchievementsOverview('steam'),
      ]);
      const by_game = prioritizeSteamRollups(available.by_game, steam.by_game);
      return {
        by_game,
        games_with_achievements: by_game.length,
        perfect_games_count: by_game.filter(
          (game) => game.total_count > 0 && game.unlocked_count === game.total_count,
        ).length,
        unlocked_achievements: by_game.reduce((sum, game) => sum + game.unlocked_count, 0),
      };
    },
  });

  const statsQuery = useQuery({
    queryKey: ['gamer-statistics'],
    enabled: activeTab === 'statistics',
    queryFn: () => nexusApi.getGamerStatistics(),
  });

  const storageQuery = useQuery({
    queryKey: ['storage'],
    enabled: activeTab === 'storage',
    queryFn: () => nexusApi.getStorageOverview(),
  });

  const wishlistQuery = useQuery({
    queryKey: ['wishlist'],
    enabled: activeTab === 'wishlist',
    queryFn: () => nexusApi.listWishlistItems(),
  });

  const trayCloseQuery = useQuery({
    queryKey: ['pref-tray-close'],
    enabled: activeTab === 'settings',
    queryFn: () => nexusApi.getPreference('minimize_to_tray_on_close'),
  });
  const trayLaunchQuery = useQuery({
    queryKey: ['pref-tray-launch'],
    enabled: activeTab === 'settings',
    queryFn: () => nexusApi.getPreference('minimize_to_tray_on_launch'),
  });
  const hideMacQuery = useQuery({
    queryKey: ['pref-hide-mac-steam'],
    enabled: activeTab === 'settings',
    queryFn: () => nexusApi.getPreference('hide_mac_only_steam_apps'),
  });

  const launchMutation = useMutation({
    mutationFn: (gameId: string) => {
      playConsoleSound('launch');
      return nexusApi.launchGame(gameId);
    },
    onSuccess: (res) => setToast(res.message || 'Iniciando jogo…', 'info'),
    onError: (err) => setToast(err instanceof Error ? err.message : String(err), 'error'),
  });

  const toggleFavMutation = useMutation({
    mutationFn: ({ id, next }: { id: string; next: boolean }) =>
      nexusApi.updateGameUserData(id, { is_favorite: next }),
    onSuccess: (_data, vars) => {
      setToast(vars.next ? 'Adicionado aos favoritos!' : 'Removido dos favoritos.');
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
    },
  });

  const prefMutation = useMutation({
    mutationFn: ({ key, value }: { key: string; value: string }) =>
      nexusApi.setPreference(key, value),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pref-tray-close'] });
      void queryClient.invalidateQueries({ queryKey: ['pref-tray-launch'] });
      void queryClient.invalidateQueries({ queryKey: ['pref-hide-mac-steam'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
    },
  });

  const rescanMutation = useMutation({
    mutationFn: () => nexusApi.runDiscovery(),
    onSuccess: () => {
      setToast('Bibliotecas reescaneadas com sucesso!');
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
    },
  });

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => updateToast(null), toast.tone === 'error' ? 6500 : 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);

  // Home Rows
  type HomeRow = ConsoleHomeRow;

  const sagaTabs = useMemo(() => {
    if (!expandedFranchise) return [];
    const { filters } = timeline(expandedFranchise);
    return filters
      .flatMap(({ label, items }, i) => {
        const emulated = items.filter((e) => e.emulated);
        return [
          { id: String(i), label: `${label} · ${items.length}`, items },
          ...(emulated.length && (!i || emulated.length !== items.length)
            ? [
                {
                  id: `emu${i}`,
                  label: `${i ? `${label} · ` : ''}Emuladores · ${emulated.length}`,
                  items: emulated,
                },
              ]
            : []),
        ];
      })
      .filter((tab) => tab.items.length);
  }, [expandedFranchise]);
  let homeRows: HomeRow[] = useMemo(() => {
    const list: HomeRow[] = [];
    const dash = dashQuery.data;
    const installed = installedQuery.data ?? [];

    if (expandedFranchise) {
      const sub = sagaTabs[expandedSubIdx] ?? sagaTabs[0];
      const entries = ordered(sub?.items ?? [], 'year');
      list.push({
        kind: 'games',
        id: `franchise-${expandedFranchise.id}-${expandedSubIdx}`,
        label: `Linha do tempo · ${expandedFranchise.name}`,
        entries,
        games: entries.map((e) => e.game),
      });
      return list;
    }

    if (dash?.continue_playing.length) {
      list.push({
        kind: 'games',
        id: 'continue',
        label: 'Continuar Jogando',
        games: dash.continue_playing,
      });
    }
    if (dash) {
      list.push({
        kind: 'franchises',
        id: 'franchises',
        label: 'Suas Franquias e Sagas',
        shelves: dash.franchise_shelves ?? [],
      });
    }
    if (installed.length) {
      list.push({
        kind: 'games',
        id: 'installed',
        label: 'Prontos para Jogar (Instalados)',
        games: installed.slice(0, 30),
      });
    }
    if (dash?.favorites.length) {
      list.push({ kind: 'games', id: 'favorites', label: 'Favoritos', games: dash.favorites });
    }
    if (dash?.recently_added.length) {
      list.push({
        kind: 'games',
        id: 'recent',
        label: 'Recém-Adicionados',
        games: dash.recently_added,
      });
    }
    return list;
  }, [dashQuery.data, installedQuery.data, expandedFranchise, expandedSubIdx, sagaTabs]);

  const personalRow = useMemo<ConsoleHomeRow | null>(() => {
    if (expandedFranchise || !collections.length) return null;
    const shelves = collections.map((collection, index) => {
      const games = personalGames[index]?.data ?? [];
      return {
        id: `collection:${collection.id}`,
        name: collection.name,
        games,
        games_count: personalGames[index]?.isSuccess ? games.length : collection.game_count,
        sub_series: [],
        installed_count: games.filter((g) => g.is_installed).length,
        completed_count: games.filter(
          (g) => g.backlog_status === 'completed' || g.backlog_status === 'completed_100',
        ).length,
        total_playtime_seconds: games.reduce((total, g) => total + g.total_playtime_seconds, 0),
      };
    });
    return { kind: 'franchises', id: 'personal', label: 'Minhas coleções', shelves };
  }, [expandedFranchise, collections, personalGames]);

  if (personalRow) {
    homeRows = [...homeRows, personalRow];
  }

  const homeShelves = personalRow?.kind === 'franchises' ? personalRow.shelves : [];
  if (!expandedFranchise) {
    const available = new Map(homeRows.map((row) => [row.id, row]));
    for (const shelf of homeShelves)
      if (shelf.games.length)
        available.set(shelf.id, {
          kind: 'games',
          id: shelf.id,
          label: shelf.name,
          games: shelf.games,
        });
    if (home.pins.length)
      available.set('pins', {
        kind: 'games',
        id: 'pins',
        label: 'Jogos fixados',
        games: home.pins,
      });
    homeRows = home.arrange(homeShelves).flatMap((id): HomeRow[] => {
      const row = available.get(id);
      if (!row) return [];
      if (row.kind === 'franchises' && id === 'franchises')
        return [consoleFranchiseHomeRow({ ...row, shelves: home.prioritize(row.shelves) })];
      return [row];
    });
  }
  const safeHomeRowIdx = homeRows.length > 0 ? Math.min(homeRowIdx, homeRows.length - 1) : 0;
  const activeHomeRow = homeRows[safeHomeRowIdx];
  const activeHomeLen = activeHomeRow ? homeRowLength(activeHomeRow) : 0;
  const homeColIdx = homeColumns[activeHomeRow?.id ?? ''] ?? 0;
  const setHomeColIdx = (next: number | ((current: number) => number)) => {
    if (!activeHomeRow) return;
    setHomeColumns((columns) => ({
      ...columns,
      [activeHomeRow.id]:
        typeof next === 'function'
          ? next(Math.min(columns[activeHomeRow.id] ?? 0, Math.max(0, activeHomeLen - 1)))
          : next,
    }));
  };
  const safeHomeColIdx = activeHomeLen > 0 ? Math.min(homeColIdx, activeHomeLen - 1) : 0;

  const focusedHomeGame: GameCardSummary | null = (() => {
    if (!activeHomeRow) return null;
    if (activeHomeRow.kind === 'games') return activeHomeRow.games[safeHomeColIdx] ?? null;
    const shelf = activeHomeRow.shelves[safeHomeColIdx];
    return shelf?.games[0] ?? null;
  })();

  const focusedHomeFranchise: FranchiseShelf | null =
    activeHomeRow?.kind === 'franchises' ? (activeHomeRow.shelves[safeHomeColIdx] ?? null) : null;

  const focusedAllFranchises =
    showingHome &&
    activeHomeRow?.kind === 'franchises' &&
    activeHomeRow.showAll &&
    safeHomeColIdx === activeHomeRow.shelves.length;

  const openAllFranchises = () => {
    setActiveTab('library');
    setLibFilterIdx(LIBRARY_FILTERS.findIndex((filter) => filter.id === 'franchises'));
    setExpandedFranchise(null);
  };
  const openLibraryFranchise = (index: number) => {
    const shelf = franchiseShelves[index];
    if (!shelf) return;
    setFranchiseIndex(index);
    homeReturnRow.current = safeHomeRowIdx;
    setExpandedFranchise(shelf);
    setExpandedSubIdx(0);
    setHomeRowIdx(0);
  };
  const closeTimeline = () => {
    setExpandedFranchise(null);
    setHomeRowIdx(homeReturnRow.current);
  };

  // Filtered tab lists
  const retroGames = useMemo(
    () => (retroQuery.data ?? []).filter((game) => matchesRetroFilter(game, currentRetroFilter)),
    [retroQuery.data, currentRetroFilter],
  );
  const systems = useMemo(() => groupRetroSystems(retroGames), [retroGames]);
  const selectedSystem = systems.find((system) => system.key === systemKey) ?? systems[0];
  const browsingRetro = activeTab === 'retro';
  const catalogQuery = browsingRetro ? retroQuery : libraryQuery;
  const catalogFilter = browsingRetro
    ? `retro-${currentRetroFilter}-${selectedSystem?.key}`
    : currentLibFilter;
  const catalogGames = browsingRetro ? (selectedSystem?.games ?? []) : (libraryQuery.data ?? []);
  const catalogPosition = catalogPositions[catalogFilter];
  const matchedIndex = catalogPosition
    ? catalogGames.findIndex((game) => game.id === catalogPosition.id)
    : -1;
  const catalogIndex =
    matchedIndex >= 0
      ? matchedIndex
      : Math.min(catalogPosition?.index ?? 0, Math.max(0, catalogGames.length - 1));
  const selectCatalogGame = (index: number) => {
    const game = catalogGames[index];
    if (game)
      setCatalogPositions((previous) => ({
        ...previous,
        [catalogFilter]: { id: game.id, index },
      }));
  };
  const openCatalogGame = (index: number) => {
    const game = catalogGames[index];
    if (!game) return;
    selectCatalogGame(index);
    setDetailGameId(game.id);
  };
  const moveCatalog = (direction: 'left' | 'right' | 'up' | 'down') => {
    if (browsingRetro && selectedSystem) {
      if (systemShelfFocused) {
        if (direction === 'down') setSystemShelfFocused(false);
        if (direction === 'left' || direction === 'right') {
          const next = systems[systems.indexOf(selectedSystem) + (direction === 'left' ? -1 : 1)];
          if (next) setSystemKey(next.key);
        }
        return;
      }
      if (direction === 'up' && catalogIndex < libraryColumns) {
        setSystemShelfFocused(true);
        return;
      }
    }
    selectCatalogGame(
      libraryNeighbor(catalogIndex, catalogGames.length, libraryColumns, direction),
    );
  };

  const achFilter = ACH_FILTERS[achFilterIdx]?.id ?? 'all';
  const achGames = useMemo(() => {
    const raw = achOverviewQuery.data?.by_game ?? [];
    return raw.filter((g) => {
      const pct = g.total_count > 0 ? (g.unlocked_count / g.total_count) * 100 : 0;
      if (achFilter === 'perfect') return pct >= 100;
      if (achFilter === 'almost') return pct >= 75 && pct < 100;
      if (achFilter === 'in_progress') return pct > 0 && pct < 100;
      return true;
    });
  }, [achOverviewQuery.data, achFilter]);

  const achievementIndex = Math.max(
    0,
    achGames.findIndex((game) => game.game_id === achievementPositions[achFilter]),
  );
  const focusedAchievementGame = achGames[achievementIndex];
  const selectAchievementGame = (id: string) =>
    setAchievementPositions((previous) => ({ ...previous, [achFilter]: id }));
  const moveAchievement = (direction: 'left' | 'right' | 'up' | 'down') => {
    const game =
      achGames[libraryNeighbor(achievementIndex, achGames.length, achievementColumns, direction)];
    if (game) selectAchievementGame(game.game_id);
  };

  const hallGames = statsQuery.data?.top_played_games ?? [];
  const statsSubTab = STATS_SUBTABS[statsSubIdx]?.id ?? 'overview';

  const wishlistItems = wishlistQuery.data ?? [];
  const safeWishlistIdx =
    wishlistItems.length > 0 ? Math.min(wishlistIdx, wishlistItems.length - 1) : 0;
  const focusedWishlistItem = wishlistItems[safeWishlistIdx] ?? null;
  const selectedWishlistItem = wishlistItems.find((item) => item.id === selectedWishlistId) ?? null;
  const removeWishlistMutation = useMutation({
    mutationFn: (id: string) => nexusApi.deleteWishlistItem(id),
    onSuccess: () => {
      setSelectedWishlistId(null);
      setConfirmRemoveWishlist(false);
      setToast('Item removido da Wishlist.');
      void queryClient.invalidateQueries({ queryKey: ['wishlist'] });
    },
    onError: (err) => setToast(String(err), 'error'),
  });
  const createWishlistMutation = useMutation({
    mutationFn: () =>
      nexusApi.createWishlistItem({
        title: newWishTitle.trim(),
        store_name: newWishStore.trim() || null,
        target_price: newWishTarget.trim() || null,
        priority: newWishPriority,
      }),
    onSuccess: () => {
      setAddWishlistOpen(false);
      setNewWishTitle('');
      setNewWishStore('');
      setNewWishTarget('');
      setNewWishPriority(2);
      setToast('Jogo adicionado à Wishlist!');
      void queryClient.invalidateQueries({ queryKey: ['wishlist'] });
    },
    onError: (err) => setToast(String(err), 'error'),
  });
  const loadWishlistSgdbArt = async (title: string) => {
    const queryText = title.trim();
    if (!queryText) return;
    setSgdbWishOpen(true);
    setSgdbWishQuery(queryText);
    setSgdbWishLoading(true);
    setSgdbWishAssets([]);
    try {
      const games = await nexusApi.searchSteamGridDbGames(queryText);
      if (!games.length) {
        setToast('Nenhum jogo encontrado no SteamGridDB. Tente outro nome.', 'warning');
        return;
      }
      let assets = await nexusApi.listSteamGridDbAssets(games[0].id, 'banner');
      if (!assets.length) {
        assets = await nexusApi.listSteamGridDbAssets(games[0].id, 'cover');
      }
      setSgdbWishAssets(
        assets.slice(0, 8).map((a) => ({ id: a.id, url: a.url, thumb: a.thumb || a.url })),
      );
      if (!assets.length) setToast('Nenhuma arte disponível no SteamGridDB.', 'warning');
    } catch (err) {
      setToast(String(err), 'error');
    } finally {
      setSgdbWishLoading(false);
    }
  };
  const saveWishlistCustomArt = (itemId: string, url: string) => {
    setCustomWishlistArt((prev) => {
      const next = { ...prev, [itemId]: url };
      try {
        localStorage.setItem('nexus.wishlistArt', JSON.stringify(next));
      } catch {
        /* ignore storage quota */
      }
      return next;
    });
    setSgdbWishOpen(false);
    setToast('Arte aplicada ao item da Wishlist!');
  };
  const syncWishlistMutation = useMutation({
    mutationFn: () => nexusApi.syncSteamWishlist(),
    onSuccess: (summary) => {
      const msg = summary.notices[0]
        ? `${summary.steam_synced} da Steam · ${summary.deals_updated} ofertas. ${summary.notices[0]}`
        : `Wishlist sincronizada: ${summary.steam_synced} da Steam e ${summary.deals_updated} ofertas atualizadas.`;
      setToast(msg);
      void queryClient.invalidateQueries({ queryKey: ['wishlist'] });
    },
    onError: (err) => setToast(String(err), 'error'),
  });

  // Settings
  const trayCloseOn = (trayCloseQuery.data ?? 'false').trim().toLowerCase() === 'true';
  const trayLaunchOn = (trayLaunchQuery.data ?? 'false').trim().toLowerCase() === 'true';
  const hideMacOn = (hideMacQuery.data ?? 'true').trim().toLowerCase() !== 'false';
  const revealTheme = useCallback((node: HTMLButtonElement | null) => {
    node?.scrollIntoView({ block: 'nearest' });
  }, []);
  const activeThemeDef = palettes.find((t) => t.id === themePalette) ?? palettes[0];

  const [promptPreference, setPromptPreference] =
    useState<ControllerPreference>(readControllerPreference);
  const [soundLevel, setSoundLevel] = useState<ConsoleSoundLevel>(readConsoleSoundLevel);
  const stepSoundLevel = (delta: number) => {
    const idx = CONSOLE_SOUND_LEVELS.indexOf(soundLevel);
    const next =
      CONSOLE_SOUND_LEVELS[
        (idx + delta + CONSOLE_SOUND_LEVELS.length) % CONSOLE_SOUND_LEVELS.length
      ];
    setSoundLevel(next);
    setConsoleSoundLevel(next);
    if (next !== 'off') playConsoleSound('confirm');
    setToast(`Sons do Big Picture: ${CONSOLE_SOUND_LABELS[next]}.`);
  };
  const settingNames = { auto: 'Automático', xbox: 'Xbox', playstation: 'PlayStation' };
  const ambient = useAmbient();
  const settingsActions = [
    {
      id: 'theme',
      icon: Palette,
      title: 'Tema e Paleta de Cores',
      subtitle: `Ativo: ${activeThemeDef.name} · ← → para alternar.`,
      toggle: null as boolean | null,
      badge: activeThemeDef.name,
      run: () => {
        const cur = palettes.findIndex((t) => t.id === themePalette);
        const next = palettes[(cur + 1) % palettes.length];
        setThemePalette(next.id);
        if (isTauriRuntime()) {
          void nexusApi.setPreference('theme_palette', JSON.stringify(next.id));
        }
        setToast(`Tema alterado para ${next.name}!`);
      },
    },
    {
      id: 'create-theme',
      icon: Palette,
      title: 'Criar tema',
      subtitle: 'Use o tema ativo como base para uma nova paleta.',
      toggle: null as boolean | null,
      badge: 'Novo',
      run: () => setEditingTheme('new'),
    },
    ...(themePalette.startsWith('custom-')
      ? [
          {
            id: 'edit-theme',
            icon: Palette,
            title: 'Editar tema',
            subtitle: 'Altere as cores e o nome ou exclua o tema ativo.',
            toggle: null as boolean | null,
            badge: 'Editar',
            run: () => setEditingTheme('edit'),
          },
        ]
      : []),
    {
      id: 'controller-prompts',
      icon: Gamepad2,
      title: 'Botões do controle',
      subtitle: 'Escolha os símbolos exibidos no Big Picture.',
      toggle: null as boolean | null,
      badge: settingNames[promptPreference],
      run: () => {
        const next =
          promptPreference === 'auto'
            ? 'xbox'
            : promptPreference === 'xbox'
              ? 'playstation'
              : 'auto';
        setPromptPreference(next);
        try {
          localStorage.setItem('nexus.controllerPrompts', next);
        } catch {
          /* Keep the current session preference. */
        }
      },
    },
    {
      id: 'ambient',
      icon: Palette,
      title: 'Iluminação ambiente',
      subtitle: 'Cores das capas e dos banners no PC e no Console. Use ← → para ajustar.',
      toggle: null,
      badge: levels[ambient.level],
      run: () => ambient.change((ambient.level + 1) % 4),
    },
    {
      id: 'navigation-sounds',
      icon: soundLevel === 'off' ? VolumeX : Volume2,
      title: 'Sons de navegação',
      subtitle: 'Feedback sonoro tátil ao navegar, confirmar, voltar e trocar de aba.',
      toggle: null as boolean | null,
      badge: CONSOLE_SOUND_LABELS[soundLevel],
      run: () => stepSoundLevel(1),
    },
    {
      id: 'description-apis',
      icon: Settings,
      title: 'APIs e credenciais de provedores',
      subtitle: 'SteamGridDB, Steam Web API, IGDB, RAWG, ScreenScraper e DeepL.',
      toggle: null as boolean | null,
      badge: 'Configurar',
      run: () => setApiSettingsOpen(true),
    },
    {
      id: 'manual-merge',
      icon: GitMerge,
      title: 'Agrupar jogos duplicados',
      subtitle: 'Busque jogos repetidos em lojas ou franquias e una em um único card.',
      toggle: null as boolean | null,
      badge: 'Buscar',
      run: () => setMergeModalOpen(true),
    },
    {
      id: 'tray-close',
      icon: MonitorDown,
      title: 'Minimizar para a bandeja ao fechar',
      subtitle: 'Clicar no X oculta o N.o.e.L na bandeja do Windows sem encerrar.',
      toggle: trayCloseOn,
      badge: trayCloseOn ? 'Ativado' : 'Desativado',
      run: () => {
        prefMutation.mutate({
          key: 'minimize_to_tray_on_close',
          value: trayCloseOn ? 'false' : 'true',
        });
        setToast(trayCloseOn ? 'Minimizar ao fechar desativado.' : 'Minimizar ao fechar ativado!');
      },
    },
    {
      id: 'tray-launch',
      icon: MonitorDown,
      title: 'Minimizar para a bandeja ao iniciar jogo',
      subtitle: 'Oculta a janela ao abrir qualquer jogo para foco total e menor uso de RAM.',
      toggle: trayLaunchOn,
      badge: trayLaunchOn ? 'Ativado' : 'Desativado',
      run: () => {
        prefMutation.mutate({
          key: 'minimize_to_tray_on_launch',
          value: trayLaunchOn ? 'false' : 'true',
        });
        setToast(trayLaunchOn ? 'Minimizar ao jogar desativado.' : 'Minimizar ao jogar ativado!');
      },
    },
    {
      id: 'hide-mac',
      icon: Filter,
      title: 'Ocultar AppIDs legados de Mac (Steam)',
      subtitle: 'Remove duplicatas antigas de macOS na Steam (GTA III/VC/SA, Civ IV, etc.).',
      toggle: hideMacOn,
      badge: hideMacOn ? 'Ativado' : 'Desativado',
      run: () => {
        prefMutation.mutate({
          key: 'hide_mac_only_steam_apps',
          value: hideMacOn ? 'false' : 'true',
        });
        setToast(hideMacOn ? 'Mostrando todos os AppIDs.' : 'Ocultando AppIDs legados de Mac!');
      },
    },
    {
      id: 'rescan',
      icon: RefreshCw,
      title: 'Reescanear Bibliotecas Agora',
      subtitle: 'Atualiza jogos instalados, discos, emuladores e recomps.',
      toggle: null as boolean | null,
      badge: rescanMutation.isPending ? 'Escaneando...' : 'Executar',
      run: () => rescanMutation.mutate(),
    },
    {
      id: 'exit',
      icon: LogOut,
      title: 'Voltar para o Modo Desktop (PC)',
      subtitle: 'Retorna à interface completa de desktop do NEXUS.',
      toggle: null as boolean | null,
      badge: 'Sair',
      run: () => navigate('/'),
    },
  ];

  // Auto-scroll focused card smoothly
  useEffect(() => {
    if (
      activeTab === 'home' ||
      activeTab === 'statistics' ||
      activeTab === 'library' ||
      activeTab === 'retro'
    )
      return;
    const key =
      activeTab === 'settings'
        ? `settings:${settingsIdx}`
        : activeTab === 'wishlist'
          ? `wishlist:${safeWishlistIdx}`
          : `${activeTab}:${gridIdx}`;
    const el = itemRefs.current[key];
    if (el) {
      el.scrollIntoView({ behavior: navigationScroll(), inline: 'center', block: 'nearest' });
    }
  }, [activeTab, gridIdx, settingsIdx, safeWishlistIdx]);

  const selectTab = (tab: ConsoleTabId) => {
    if (expandedFranchise) closeTimeline();
    setActiveTab(tab);
    setGridIdx(0);
    setSettingsIdx(0);
    setExpandedFranchise(null);
  };

  const switchTab = (delta: number) => {
    const idx = CONSOLE_TABS.findIndex((t) => t.id === activeTab);
    selectTab(CONSOLE_TABS[(idx + delta + CONSOLE_TABS.length) % CONSOLE_TABS.length].id);
  };

  const switchSubTab = (delta: number) => {
    if (showingHome && expandedFranchise) {
      if (sagaTabs.length <= 1) return;
      const total = sagaTabs.length;
      setExpandedSubIdx((i) => (i + delta + total) % total);
      return;
    }
    if (activeTab === 'library') {
      setLibFilterIdx((i) => (i + delta + LIBRARY_FILTERS.length) % LIBRARY_FILTERS.length);
      setGridIdx(0);
    } else if (activeTab === 'achievements') {
      setAchFilterIdx((i) => (i + delta + ACH_FILTERS.length) % ACH_FILTERS.length);
      setGridIdx(0);
    } else if (activeTab === 'statistics') {
      setStatsSubIdx((i) => (i + delta + STATS_SUBTABS.length) % STATS_SUBTABS.length);
      setGridIdx(0);
    } else if (activeTab === 'retro') {
      setRetroFilterIdx((i) => (i + delta + RETRO_FILTERS.length) % RETRO_FILTERS.length);
      setGridIdx(0);
    }
  };

  const activeGridLength = (() => {
    if (activeTab === 'library') return catalogGames.length;
    if (activeTab === 'retro') return retroGames.length;
    if (activeTab === 'achievements') return achGames.length;
    if (activeTab === 'statistics' && statsSubTab === 'hall') return hallGames.length;
    if (activeTab === 'wishlist') return wishlistItems.length;
    return 0;
  })();

  const safeGridIdx = activeGridLength > 0 ? Math.min(gridIdx, activeGridLength - 1) : 0;

  const { gamepadName } = useConsoleGamepad(
    {
      onPrevTab: () => switchTab(-1),
      onNextTab: () => switchTab(1),
      onPrevSubTab: () => switchSubTab(-1),
      onNextSubTab: () => switchSubTab(1),
      onView: activeTab === 'home' ? () => setSearchOpen(true) : undefined,
      onRightStickPress:
        activeTab === 'home' && !expandedFranchise ? () => home.setEditing(true) : undefined,
      onLeftStickPress: activeTab === 'home' ? () => setSuggestionOpen(true) : undefined,
      onMenu: () => setSectionsOpen(true),
      onLeft: () => {
        if (activeTab === 'achievements') return moveAchievement('left');
        if (browsingFranchises && !expandedFranchise) {
          if (!franchiseShelves.length) return;
          setFranchiseIndex(
            libraryNeighbor(safeFranchiseIndex, franchiseShelves.length, franchiseColumns, 'left'),
          );
          return;
        }
        if (!showingHome && (activeTab === 'library' || browsingRetro)) return moveCatalog('left');
        if (showingHome) {
          setHomeColIdx((c) => Math.max(0, c - 1));
        } else if (activeTab === 'settings') {
          if (focusedSetting.id === 'theme') {
            const cur = palettes.findIndex((t) => t.id === themePalette);
            const prev = palettes[(cur - 1 + palettes.length) % palettes.length];
            setThemePalette(prev.id);
            if (isTauriRuntime()) {
              void nexusApi.setPreference('theme_palette', JSON.stringify(prev.id));
            }
            setToast(`Tema alterado para ${prev.name}!`);
          } else if (focusedSetting.id === 'controller-prompts') {
            const order: ControllerPreference[] = ['auto', 'xbox', 'playstation'];
            const next = order[(order.indexOf(promptPreference) - 1 + order.length) % order.length];
            setPromptPreference(next);
            try {
              localStorage.setItem('nexus.controllerPrompts', next);
            } catch {
              /* Keep the current session preference. */
            }
          } else if (focusedSetting.id === 'ambient') {
            ambient.change((ambient.level + 3) % 4);
          } else if (focusedSetting.id === 'navigation-sounds') {
            stepSoundLevel(-1);
          }
        } else {
          setGridIdx((i) => Math.max(0, i - 1));
        }
      },
      onRight: () => {
        if (activeTab === 'achievements') return moveAchievement('right');
        if (browsingFranchises && !expandedFranchise) {
          if (!franchiseShelves.length) return;
          setFranchiseIndex(
            libraryNeighbor(safeFranchiseIndex, franchiseShelves.length, franchiseColumns, 'right'),
          );
          return;
        }
        if (!showingHome && (activeTab === 'library' || browsingRetro)) return moveCatalog('right');
        if (showingHome) {
          setHomeColIdx((c) => Math.min(Math.max(0, activeHomeLen - 1), c + 1));
        } else if (activeTab === 'settings') {
          if (
            focusedSetting.id === 'theme' ||
            focusedSetting.id === 'controller-prompts' ||
            focusedSetting.id === 'navigation-sounds' ||
            focusedSetting.id === 'ambient'
          ) {
            focusedSetting.run();
          }
        } else {
          setGridIdx((i) => Math.min(Math.max(0, activeGridLength - 1), i + 1));
        }
      },
      onUp: () => {
        if (activeTab === 'achievements') return moveAchievement('up');
        if (browsingFranchises && !expandedFranchise) {
          if (!franchiseShelves.length) return;
          setFranchiseIndex(
            libraryNeighbor(safeFranchiseIndex, franchiseShelves.length, franchiseColumns, 'up'),
          );
          return;
        }
        if (!showingHome && (activeTab === 'library' || browsingRetro)) return moveCatalog('up');
        if (showingHome) {
          if (safeHomeRowIdx > 0) {
            setHomeRowIdx(safeHomeRowIdx - 1);
          }
        } else if (activeTab === 'settings') {
          setSettingsIdx((i) => Math.max(0, i - 1));
        } else if (activeTab === 'wishlist') {
          setWishlistIdx((i) => Math.max(0, i - 1));
        } else {
          setGridIdx((i) => Math.max(0, i - GRID_COLS));
        }
      },
      onDown: () => {
        if (activeTab === 'achievements') return moveAchievement('down');
        if (browsingFranchises && !expandedFranchise) {
          if (!franchiseShelves.length) return;
          setFranchiseIndex(
            libraryNeighbor(safeFranchiseIndex, franchiseShelves.length, franchiseColumns, 'down'),
          );
          return;
        }
        if (!showingHome && (activeTab === 'library' || browsingRetro)) return moveCatalog('down');
        if (showingHome) {
          if (safeHomeRowIdx < homeRows.length - 1) {
            setHomeRowIdx(safeHomeRowIdx + 1);
          }
        } else if (activeTab === 'settings') {
          setSettingsIdx((i) => Math.min(settingsActions.length - 1, i + 1));
        } else if (activeTab === 'wishlist') {
          setWishlistIdx((i) => Math.min(Math.max(0, wishlistItems.length - 1), i + 1));
        } else {
          setGridIdx((i) => Math.min(Math.max(0, activeGridLength - 1), i + GRID_COLS));
        }
      },
      onConfirm: () => {
        if (showingHome) {
          if (!expandedFranchise && focusedAllFranchises) {
            openAllFranchises();
          } else if (focusedHomeFranchise) {
            homeReturnRow.current = safeHomeRowIdx;
            setExpandedFranchise(focusedHomeFranchise);
            setExpandedSubIdx(0);
            setHomeRowIdx(0);
          } else if (focusedHomeGame) {
            setDetailGameId(focusedHomeGame.id);
          }
          return;
        }
        if (browsingFranchises) {
          if (franchiseQuery.isError) void franchiseQuery.refetch();
          else openLibraryFranchise(safeFranchiseIndex);
          return;
        }
        if (activeTab === 'library' || browsingRetro) {
          if (catalogQuery.isError) {
            void catalogQuery.refetch();
            return;
          }
          if (browsingRetro && systemShelfFocused) setSystemShelfFocused(false);
          else openCatalogGame(catalogIndex);
          return;
        }
        if (activeTab === 'achievements') {
          if (achOverviewQuery.isError) void achOverviewQuery.refetch();
          else if (focusedAchievementGame) setDetailGameId(focusedAchievementGame.game_id);
          return;
        }
        if (activeTab === 'statistics' && statsSubTab === 'hall') {
          const g = hallGames[safeGridIdx];
          if (g) setDetailGameId(g.game_id);
          return;
        }
        if (activeTab === 'wishlist') {
          if (focusedWishlistItem) {
            setConfirmRemoveWishlist(false);
            setSelectedWishlistId(focusedWishlistItem.id);
          }
          return;
        }
        if (activeTab === 'settings') {
          settingsActions[settingsIdx]?.run();
        }
      },
      onActionX: () => {
        if (browsingRetro) {
          setAddRecompOpen(true);
          return;
        }
        if (activeTab === 'wishlist') {
          setAddWishlistOpen(true);
          return;
        }
        if (showingHome && (expandedFranchise || focusedHomeFranchise)) {
          setFranchiseBgModalShelf(expandedFranchise ?? focusedHomeFranchise);
          return;
        }
        if (showingHome && focusedHomeGame) {
          toggleFavMutation.mutate({
            id: focusedHomeGame.id,
            next: !focusedHomeGame.is_favorite,
          });
        } else if (activeTab === 'library' && !browsingFranchises && catalogGames[catalogIndex]) {
          const g = catalogGames[catalogIndex];
          toggleFavMutation.mutate({ id: g.id, next: !g.is_favorite });
        }
      },
      onActionY: () => {
        if (activeTab === 'wishlist') {
          if (!syncWishlistMutation.isPending) syncWishlistMutation.mutate();
          return;
        }
        if (showingHome && focusedHomeGame && !focusedHomeFranchise) {
          if (focusedHomeGame.is_installed) {
            if (!launchMutation.isPending) launchMutation.mutate(focusedHomeGame.id);
          } else setDetailGameId(focusedHomeGame.id);
        } else if (activeTab === 'library' && !browsingFranchises && catalogGames[catalogIndex])
          openCatalogGame(catalogIndex);
        else if (browsingRetro) setRetroToolsOpen(true);
      },
      onBack: () => {
        if (showingHome && expandedFranchise) {
          closeTimeline();
          return;
        }
        if (browsingRetro && !systemShelfFocused) {
          setSystemShelfFocused(true);
          return;
        }
        if (activeTab !== 'home') {
          setActiveTab('home');
          setGridIdx(0);
          return;
        }
        navigate('/');
      },
    },
    sectionsOpen ||
      home.editing ||
      searchOpen ||
      suggestionOpen ||
      Boolean(detailGameId) ||
      retroToolsOpen ||
      addRecompOpen ||
      editingTheme !== null ||
      apiSettingsOpen ||
      mergeModalOpen ||
      Boolean(selectedWishlistItem) ||
      addWishlistOpen ||
      Boolean(franchiseBgModalShelf) ||
      activeTab === 'statistics' ||
      activeTab === 'storage',
  );

  const heroGame = showingHome
    ? home.banner?.banner_cache_path || home.banner?.cover_cache_path
      ? home.banner
      : focusedHomeGame
    : browsingFranchises
      ? franchiseShelves[safeFranchiseIndex]?.games[0]
      : activeTab === 'library' || browsingRetro
        ? catalogGames[catalogIndex]
        : null;

  type BackdropTarget =
    | { kind: 'game'; game: GameCardSummary }
    | { kind: 'url'; url: string }
    | null;

  const backdropShelf = showingHome
    ? (expandedFranchise ?? focusedHomeFranchise)
    : browsingFranchises
      ? franchiseShelves[safeFranchiseIndex]
      : null;
  const targetBackdrop: BackdropTarget = backdropShelf
    ? resolveFranchiseBackdrop(backdropShelf, franchiseBgMap)
    : heroGame && (heroGame.banner_cache_path || heroGame.cover_cache_path)
      ? { kind: 'game', game: heroGame }
      : null;

  // Debounce full-screen backdrop artwork by 140ms so rapid D-pad scrolling never
  // triggers full-resolution banner decodes on intermediate cards.
  const [backdropState, setBackdropState] = useState<BackdropTarget>(targetBackdrop);
  const targetBackdropRef = useRef<BackdropTarget>(targetBackdrop);
  targetBackdropRef.current = targetBackdrop;
  const backdropKey =
    targetBackdrop?.kind === 'url'
      ? `url:${targetBackdrop.url}`
      : targetBackdrop?.kind === 'game'
        ? `game:${targetBackdrop.game.id}`
        : '';
  useEffect(() => {
    if (!backdropKey) {
      setBackdropState(null);
      return;
    }
    const timer = window.setTimeout(() => setBackdropState(targetBackdropRef.current), 140);
    return () => window.clearTimeout(timer);
  }, [backdropKey]);

  const focusedSetting = settingsActions[settingsIdx] ?? settingsActions[0];

  return (
    <ControllerContext.Provider value={controllerFamily(promptPreference, gamepadName)}>
      <div
        data-ambient-stage=""
        className="noel-mode-entry console-mode relative flex h-screen w-screen flex-col overflow-hidden bg-canvas text-ink-primary select-none"
      >
        <ConsoleKeyboard />
        {addWishlistOpen && (
          <ConsoleModalControls onClose={() => setAddWishlistOpen(false)}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Adicionar à Wishlist"
              className="fixed inset-0 z-[80] flex items-center justify-center bg-canvas/85 p-8 backdrop-blur-md"
            >
              <div className="w-full max-w-xl rounded-3xl border border-subtle-border bg-surface p-7 text-ink-primary shadow-2xl">
                <div className="flex items-center justify-between gap-4">
                  <h2
                    className="text-2xl font-extrabold text-white"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Adicionar item manual à Wishlist
                  </h2>
                  <button
                    type="button"
                    className="console-button shrink-0"
                    onClick={() => setAddWishlistOpen(false)}
                  >
                    Voltar <ControllerButton button="B" />
                  </button>
                </div>
                <div className="mt-5 space-y-4">
                  <label className="block text-sm font-medium">
                    Título do jogo
                    <input
                      type="text"
                      className="mt-1.5 w-full rounded-xl border border-subtle-border bg-elevated p-3 text-ink-primary"
                      placeholder="Ex.: Hollow Knight: Silksong"
                      value={newWishTitle}
                      onChange={(e) => setNewWishTitle(e.target.value)}
                    />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm font-medium">
                      Loja (opcional)
                      <input
                        type="text"
                        className="mt-1.5 w-full rounded-xl border border-subtle-border bg-elevated p-3 text-ink-primary"
                        placeholder="Steam, GOG, Epic…"
                        value={newWishStore}
                        onChange={(e) => setNewWishStore(e.target.value)}
                      />
                    </label>
                    <label className="block text-sm font-medium">
                      Preço alvo (opcional)
                      <input
                        type="text"
                        className="mt-1.5 w-full rounded-xl border border-subtle-border bg-elevated p-3 text-ink-primary"
                        placeholder="Ex.: R$ 59,90"
                        value={newWishTarget}
                        onChange={(e) => setNewWishTarget(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-ink-secondary">Prioridade:</span>
                    {[1, 2, 3].map((p) => (
                      <button
                        key={p}
                        type="button"
                        className={`console-button ${newWishPriority === p ? 'border-accent bg-accent/20' : ''}`}
                        onClick={() => setNewWishPriority(p)}
                      >
                        {p === 1 ? 'Alta (1)' : p === 2 ? 'Média (2)' : 'Baixa (3)'}
                      </button>
                    ))}
                  </div>
                  <div className="pt-2">
                    <button
                      type="button"
                      className="console-button"
                      disabled={!newWishTitle.trim() || createWishlistMutation.isPending}
                      onClick={() => createWishlistMutation.mutate()}
                    >
                      {createWishlistMutation.isPending ? 'Salvando…' : 'Salvar na Wishlist'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </ConsoleModalControls>
        )}
        {selectedWishlistItem && (
          <ConsoleModalControls
            onClose={() => {
              setSelectedWishlistId(null);
              setConfirmRemoveWishlist(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={selectedWishlistItem.title}
              className="fixed inset-0 z-[80] flex items-center justify-center bg-canvas/85 p-8 backdrop-blur-md"
            >
              <div className="w-full max-w-2xl overflow-hidden rounded-3xl border border-subtle-border bg-surface text-ink-primary shadow-2xl">
                {(selectedWishlistItem.steam_appid ||
                  customWishlistArt[selectedWishlistItem.id]) && (
                  <div className="relative h-44 w-full overflow-hidden bg-black">
                    <WishlistArt
                      key={`${selectedWishlistItem.id}:${customWishlistArt[selectedWishlistItem.id] ?? ''}`}
                      steamAppId={selectedWishlistItem.steam_appid}
                      customUrl={customWishlistArt[selectedWishlistItem.id]}
                      alt={selectedWishlistItem.title}
                      className="h-full w-full object-cover"
                      iconClassName="h-10 w-10"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/35 to-transparent" />
                  </div>
                )}
                <div className="p-7">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <span className="inline-flex items-center rounded-full border border-accent/40 bg-accent/15 px-3 py-1 text-xs font-bold text-ink-primary">
                        Prioridade {selectedWishlistItem.priority}
                      </span>
                      <h2
                        className="mt-3 text-2xl font-extrabold text-white"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        {selectedWishlistItem.title}
                      </h2>
                    </div>
                    <button
                      type="button"
                      className="console-button shrink-0"
                      onClick={() => {
                        setSelectedWishlistId(null);
                        setConfirmRemoveWishlist(false);
                      }}
                    >
                      Voltar <ControllerButton button="B" />
                    </button>
                  </div>

                  <div className="mt-5 grid gap-3 rounded-2xl border border-subtle-border bg-canvas/60 p-4 text-sm sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-ink-secondary">Loja</p>
                      <p className="font-semibold text-ink-primary">
                        {selectedWishlistItem.store_name ?? 'Qualquer loja'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-ink-secondary">Preço alvo</p>
                      <p className="font-semibold text-ink-primary">
                        {selectedWishlistItem.target_price ?? 'Sem meta definida'}
                      </p>
                    </div>
                    {selectedWishlistItem.current_price_cents != null && (
                      <div>
                        <p className="text-xs text-ink-secondary">Preço Steam atual</p>
                        <p className="font-semibold text-ink-primary">
                          {formatPriceCents(
                            selectedWishlistItem.current_price_cents,
                            selectedWishlistItem.currency,
                          )}
                          {selectedWishlistItem.discount_percent
                            ? ` (-${selectedWishlistItem.discount_percent}%)`
                            : ''}
                        </p>
                      </div>
                    )}
                    {selectedWishlistItem.best_deal_price_cents != null && (
                      <div>
                        <p className="text-xs text-ink-secondary">
                          Melhor oferta ({selectedWishlistItem.best_deal_store ?? 'ITAD'})
                        </p>
                        <p className="font-semibold text-emerald-300">
                          {formatPriceCents(
                            selectedWishlistItem.best_deal_price_cents,
                            selectedWishlistItem.currency,
                          )}
                          {selectedWishlistItem.best_deal_discount_percent
                            ? ` (-${selectedWishlistItem.best_deal_discount_percent}%)`
                            : ''}
                        </p>
                      </div>
                    )}
                    {selectedWishlistItem.historical_low_cents != null && (
                      <div>
                        <p className="text-xs text-ink-secondary">Menor preço histórico</p>
                        <p className="font-semibold text-ink-primary">
                          {formatPriceCents(
                            selectedWishlistItem.historical_low_cents,
                            selectedWishlistItem.currency,
                          )}
                        </p>
                      </div>
                    )}
                    {selectedWishlistItem.notes && (
                      <div className="sm:col-span-2">
                        <p className="text-xs text-ink-secondary">Notas</p>
                        <p className="mt-1 whitespace-pre-line text-ink-primary">
                          {selectedWishlistItem.notes}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="mt-6 flex flex-wrap gap-3">
                    <button
                      type="button"
                      className="console-button"
                      disabled={sgdbWishLoading}
                      onClick={() => void loadWishlistSgdbArt(selectedWishlistItem.title)}
                    >
                      {sgdbWishLoading ? 'Buscando no SteamGridDB…' : 'Escolher arte (SteamGridDB)'}
                    </button>
                    {selectedWishlistItem.best_deal_url && (
                      <button
                        type="button"
                        className="console-button"
                        onClick={() =>
                          void nexusApi
                            .openExternalUrl(selectedWishlistItem.best_deal_url ?? '')
                            .catch((err) => setToast(String(err), 'error'))
                        }
                      >
                        Abrir melhor oferta ({selectedWishlistItem.best_deal_store ?? 'ITAD'})
                      </button>
                    )}
                    {selectedWishlistItem.store_url && (
                      <button
                        type="button"
                        className="console-button"
                        onClick={() =>
                          void nexusApi
                            .openExternalUrl(selectedWishlistItem.store_url ?? '')
                            .catch((err) => setToast(String(err), 'error'))
                        }
                      >
                        Abrir na loja
                      </button>
                    )}
                    {!confirmRemoveWishlist ? (
                      <button
                        type="button"
                        className="console-button"
                        onClick={() => setConfirmRemoveWishlist(true)}
                      >
                        Remover da Wishlist
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="console-button border-status-danger text-status-danger"
                          disabled={removeWishlistMutation.isPending}
                          onClick={() => removeWishlistMutation.mutate(selectedWishlistItem.id)}
                        >
                          {removeWishlistMutation.isPending ? 'Removendo…' : 'Confirmar remoção'}
                        </button>
                        <button
                          type="button"
                          className="console-button"
                          onClick={() => setConfirmRemoveWishlist(false)}
                        >
                          Cancelar
                        </button>
                      </>
                    )}
                  </div>
                  {sgdbWishOpen && (
                    <div className="mt-5 border-t border-subtle-border pt-4">
                      <div className="mb-3 flex gap-2">
                        <input
                          type="text"
                          aria-label="Buscar jogo no SteamGridDB"
                          value={sgdbWishQuery}
                          onChange={(e) => setSgdbWishQuery(e.target.value)}
                          placeholder="Editar nome para buscar…"
                          className="flex-1 rounded-xl border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary"
                        />
                        <button
                          type="button"
                          className="console-button text-xs"
                          disabled={sgdbWishLoading || !sgdbWishQuery.trim()}
                          onClick={() => void loadWishlistSgdbArt(sgdbWishQuery)}
                        >
                          Buscar
                        </button>
                      </div>
                      <p className="mb-3 text-xs font-semibold text-ink-secondary">
                        Selecione uma arte do SteamGridDB:
                      </p>
                      {sgdbWishLoading ? (
                        <Loading>Carregando artes…</Loading>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                          {sgdbWishAssets.map((asset) => (
                            <button
                              key={asset.id}
                              type="button"
                              onClick={() =>
                                saveWishlistCustomArt(selectedWishlistItem.id, asset.url)
                              }
                              className="overflow-hidden rounded-xl border border-subtle-border bg-canvas transition hover:border-accent"
                            >
                              <img
                                src={asset.thumb}
                                alt=""
                                className="aspect-video w-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </ConsoleModalControls>
        )}
        {editingTheme && (
          <ThemeEditor
            tv
            base={activeThemeDef}
            copy={editingTheme === 'new'}
            close={() => setEditingTheme(null)}
            select={(id) => {
              setThemePalette(id);
              if (isTauriRuntime())
                void nexusApi.setPreference('theme_palette', JSON.stringify(id));
              setSettingsIdx(0);
            }}
          />
        )}
        {apiSettingsOpen && (
          <ConsoleModalControls onClose={() => setApiSettingsOpen(false)}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label="APIs e credenciais de provedores"
              className="fixed inset-0 z-[80] flex flex-col bg-canvas p-8 text-ink-primary"
            >
              <button
                type="button"
                className="console-button mb-4 self-end"
                onClick={() => setApiSettingsOpen(false)}
              >
                Voltar <ControllerButton button="B" />
              </button>
              <div className="min-h-0 flex-1 overflow-y-auto p-2">
                <DescriptionApiSettings />
              </div>
            </div>
          </ConsoleModalControls>
        )}
        {mergeModalOpen && (
          <ConsoleModalControls onClose={() => setMergeModalOpen(false)}>
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Agrupar jogos duplicados"
              className="fixed inset-0 z-[80] flex flex-col bg-canvas p-8 text-ink-primary"
            >
              <button
                type="button"
                className="console-button mb-4 self-end"
                onClick={() => setMergeModalOpen(false)}
              >
                Voltar <ControllerButton button="B" />
              </button>
              <div className="min-h-0 flex-1 overflow-y-auto rounded-2xl border border-subtle-border bg-surface p-6">
                <ManualGameMerger />
              </div>
            </div>
          </ConsoleModalControls>
        )}
        {retroToolsOpen && <ConsoleRetroDiscovery onClose={() => setRetroToolsOpen(false)} />}
        {addRecompOpen && <ConsoleAddRecompModal onClose={() => setAddRecompOpen(false)} />}
        {/* Crisp Panoramic Hero Backdrop in native ~16:6 ratio, fading smoothly to dark canvas below */}
        {backdropState && (
          <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-canvas">
            <div className="relative aspect-[16/6] max-h-[66vh] min-h-[380px] w-full overflow-hidden">
              <div className="h-full w-full opacity-95 transition-opacity duration-300">
                {backdropState.kind === 'url' ? (
                  <ArtworkMedia
                    src={backdropState.url}
                    onError={() => {
                      if (
                        backdropShelf &&
                        targetBackdropRef.current?.kind === 'url' &&
                        targetBackdropRef.current.url === backdropState.url
                      ) {
                        setBackdropState(resolveFranchiseBackdrop(backdropShelf, {}));
                      }
                    }}
                    alt=""
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <GameArtwork
                    forceAnimate
                    gameId={backdropState.game.id}
                    title={backdropState.game.canonical_title}
                    providerId={backdropState.game.primary_provider_id}
                    hasArtwork
                    artworkPath={
                      backdropState.game.banner_cache_path ?? backdropState.game.cover_cache_path
                    }
                    kind={backdropState.game.banner_cache_path ? 'banner' : 'cover'}
                    fit="cover"
                    isHovered
                    adaptiveBackdrop
                    className="object-top"
                  />
                )}
                {backdropState.kind === 'game' && !backdropShelf && (
                  <AmbientWash source={backdropState.game.id} />
                )}
              </div>
              {/* Smooth downward fade into deep dark canvas (zero hard edge) */}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(to bottom, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.14) 22%, rgba(0,0,0,0.48) 58%, rgba(0,0,0,0.82) 84%, var(--color-canvas) 100%)',
                }}
              />
              {/* Left vignette for hero logo/title legibility */}
              <div className="absolute inset-0 bg-gradient-to-r from-canvas/90 via-canvas/45 to-canvas/10" />
            </div>
          </div>
        )}

        <header className="nexus-topbar relative z-10">
          <span className="nexus-brand">
            <span className="sr-only">NOEL</span>
            <NoelBrand />
          </span>
          <nav ref={navRef} aria-label="Seções do Modo Console">
            {CONSOLE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-current={activeTab === tab.id ? 'page' : undefined}
                onClick={() => selectTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>
          <span className="ml-auto flex items-center gap-3">
            {activeTab === 'home' && (
              <button
                type="button"
                className="console-button"
                aria-label="Busca global"
                title="Buscar · View / Create"
                onClick={() => setSearchOpen(true)}
              >
                <Search size={18} />
              </button>
            )}
            {activeTab === 'home' && !expandedFranchise && <LayoutButton home={home} />}
            <Gamepad2 aria-label={gamepadName ?? 'Teclado'} size={17} />
            {clockText}
          </span>
        </header>
        {sectionsOpen && (
          <ConsoleModalControls onClose={() => setSectionsOpen(false)}>
            <section
              role="dialog"
              aria-modal="true"
              aria-label="Seções do N.o.e.L"
              className="nexus-sections"
            >
              <h2>Seções do N.o.e.L</h2>
              {CONSOLE_TABS.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => {
                    selectTab(t.id);
                    setSectionsOpen(false);
                  }}
                >
                  <t.icon size={20} />
                  {t.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setSectionsOpen(false);
                  setSuggestionOpen(true);
                }}
              >
                <Dices />
                Sortear jogo
              </button>
              <button type="button" onClick={() => navigate('/')}>
                <LogOut />
                Modo PC
              </button>
              <button type="button" onClick={() => setSectionsOpen(false)}>
                Voltar
              </button>
            </section>
          </ConsoleModalControls>
        )}
        {/* Main Content Area */}
        <main
          ref={main}
          data-section={activeTab}
          className="nexus-page relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          {!showingHome && (
            <h1 className="nexus-section-title">
              {CONSOLE_TABS.find((t) => t.id === activeTab)?.label}
            </h1>
          )}
          {/* ================= HOME TAB ================= */}
          {showingHome && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="console-home-hero">
                <p className="type-meta font-medium text-ink-secondary">
                  {focusedHomeFranchise
                    ? `${focusedHomeFranchise.games_count} jogos na coleção`
                    : focusedHomeGame
                      ? `${providerDisplayName(focusedHomeGame.primary_provider_id)}${focusedHomeGame.is_installed ? ' · Pronto para jogar' : ''}`
                      : 'Sua biblioteca'}
                </p>
                <h1
                  className="console-title-art"
                  aria-label={
                    (focusedAllFranchises
                      ? 'Ver todas as franquias'
                      : focusedHomeFranchise?.name) ?? focusedHomeGame?.canonical_title
                  }
                >
                  {(focusedAllFranchises ? 'Ver todas as franquias' : focusedHomeFranchise?.name) ??
                    (focusedHomeGame ? (
                      <GameArtwork
                        key={focusedHomeGame.id}
                        gameId={focusedHomeGame.id}
                        title={focusedHomeGame.canonical_title}
                        providerId={focusedHomeGame.primary_provider_id}
                        kind="logo"
                        hasArtwork={Boolean(focusedHomeGame.logo_cache_path)}
                        artworkPath={focusedHomeGame.logo_cache_path}
                        fallbackTitle
                        isHovered
                      />
                    ) : (
                      (expandedFranchise?.name ?? 'Escolha sua próxima aventura')
                    ))}
                </h1>
              </div>

              {expandedFranchise && (
                <div className="console-saga-actions flex items-center gap-4 px-10 py-2">
                  <button type="button" className="console-button" onClick={closeTimeline}>
                    ← {expandedFranchise.id.startsWith('collection:') ? 'Coleções' : 'Franquias'}{' '}
                    <ControllerButton button="B" />
                  </button>
                  <button
                    type="button"
                    className="console-button text-xs"
                    onClick={() => setFranchiseBgModalShelf(expandedFranchise)}
                  >
                    <ControllerButton button="X" /> Fundo da franquia
                  </button>
                  {sagaTabs.length > 1 && (
                    <TriggerBar
                      items={sagaTabs}
                      activeIdx={expandedSubIdx}
                      onSelect={setExpandedSubIdx}
                    />
                  )}
                </div>
              )}
              {personalIndex >= 0 && !collectionGames?.length && (
                <div className="px-10">
                  {personalGames[personalIndex]?.isError ? (
                    <Notice tone="error">Falha ao carregar os jogos da coleção.</Notice>
                  ) : collectionGames ? (
                    <Notice>Esta coleção ainda não tem jogos.</Notice>
                  ) : (
                    <Loading>Carregando coleção…</Loading>
                  )}
                </div>
              )}
              {!homeRows.length && !expandedFranchise && dashQuery.isSuccess && (
                <Notice>
                  As fileiras visíveis estão vazias. Use Personalizar para escolher outras.
                </Notice>
              )}
              {expandedFranchise && !expandedFranchise.games.length && (
                <Notice>Esta franquia ainda não tem jogos.</Notice>
              )}
              <ConsoleHomeRows
                size={home.value.size}
                rows={homeRows}
                activeRow={safeHomeRowIdx}
                columns={homeColumns}
                onFocus={(row, col) => {
                  setHomeRowIdx(row);
                  setHomeColumns((prev) => ({ ...prev, [homeRows[row].id]: col }));
                }}
                onOpenGame={setDetailGameId}
                onOpenAllFranchises={openAllFranchises}
                onOpenFranchise={(shelf) => {
                  homeReturnRow.current = safeHomeRowIdx;
                  setExpandedFranchise(shelf);
                  setExpandedSubIdx(0);
                  setHomeRowIdx(0);
                }}
              />
            </div>
          )}

          {/* ================= LIBRARY TAB (LT / RT filters + PC-grade Full-Bleed Poster Grid) ================= */}
          {!showingHome && (activeTab === 'library' || browsingRetro) && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <TriggerBar
                  items={browsingRetro ? RETRO_FILTERS : LIBRARY_FILTERS}
                  activeIdx={browsingRetro ? retroFilterIdx : libFilterIdx}
                  onSelect={browsingRetro ? setRetroFilterIdx : setLibFilterIdx}
                />
                {browsingRetro && (
                  <div className="flex gap-3">
                    <button
                      type="button"
                      className="console-button"
                      onClick={() => setAddRecompOpen(true)}
                    >
                      <ControllerButton button="X" /> Adicionar Recomp
                    </button>
                    <button
                      type="button"
                      className="console-button"
                      onClick={() => setRetroToolsOpen(true)}
                    >
                      <ControllerButton button="Y" /> Descobrir jogos
                    </button>
                  </div>
                )}
                {browsingFranchises ? (
                  <span className="text-sm text-ink-secondary">
                    {franchiseShelves.length} franquias
                  </span>
                ) : (
                  catalogQuery.isSuccess && (
                    <span className="text-sm tabular-nums text-ink-secondary">
                      {catalogGames.length} {catalogFilter === 'software' ? 'aplicativos' : 'jogos'}
                    </span>
                  )
                )}
              </div>
              {browsingRetro && selectedSystem && (
                <RetroSystemShelf
                  systems={systems}
                  selected={selectedSystem.key}
                  focused={systemShelfFocused}
                  onSelect={(key) => {
                    setSystemKey(key);
                    setSystemShelfFocused(true);
                  }}
                />
              )}
              {browsingFranchises ? (
                franchiseQuery.isPending ? (
                  <Loading>Carregando franquias.</Loading>
                ) : franchiseQuery.isError ? (
                  <button
                    type="button"
                    className="console-button self-start"
                    onClick={() => void franchiseQuery.refetch()}
                  >
                    Falha ao carregar franquias — Tentar novamente <ControllerButton button="A" />
                  </button>
                ) : !franchiseShelves.length ? (
                  <Notice>Nenhuma franquia visível na biblioteca.</Notice>
                ) : (
                  <ConsoleFranchiseGrid
                    shelves={franchiseShelves}
                    selected={safeFranchiseIndex}
                    onColumns={setFranchiseColumns}
                    onOpen={openLibraryFranchise}
                  />
                )
              ) : catalogQuery.isPending ? (
                <Loading>Carregando biblioteca…</Loading>
              ) : catalogQuery.isError ? (
                <button
                  type="button"
                  className="console-button self-start"
                  onClick={() => void catalogQuery.refetch()}
                >
                  Falha ao carregar · Tentar novamente <ControllerButton button="A" />
                </button>
              ) : !catalogGames.length ? (
                <p>
                  {browsingRetro
                    ? 'Nenhum jogo neste filtro. Use Descobrir jogos para procurar títulos locais.'
                    : 'Nenhum item neste filtro.'}
                </p>
              ) : (
                <ConsoleLibraryGrid
                  games={catalogGames}
                  selected={catalogIndex}
                  filter={catalogFilter}
                  retro={browsingRetro}
                  platformIdentity={
                    browsingRetro && selectedSystem && systemShelfFocused ? (
                      <>
                        <div className="h-[clamp(64px,22vh,240px)]">
                          <RetroSystemArt system={selectedSystem.key} kind="hero" />
                        </div>
                        <h2>{selectedSystem.name}</h2>
                      </>
                    ) : undefined
                  }
                  onColumns={setLibraryColumns}
                  onOpen={openCatalogGame}
                />
              )}
            </div>
          )}

          {/* ================= ACHIEVEMENTS TAB (LT / RT filters) ================= */}
          {activeTab === 'achievements' && (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <TriggerBar
                  items={ACH_FILTERS}
                  activeIdx={achFilterIdx}
                  onSelect={(idx) => {
                    setAchFilterIdx(idx);
                    setGridIdx(0);
                  }}
                />
                {achOverviewQuery.data && (
                  <div className="flex items-center gap-4 text-xs">
                    <span className="font-bold tabular-nums text-[#F5B749]">
                      {achOverviewQuery.data.unlocked_achievements.toLocaleString('pt-BR')}{' '}
                      desbloqueadas
                    </span>
                    <span className="font-bold tabular-nums text-[#2FD187]">
                      {achOverviewQuery.data.perfect_games_count} platinados 100%
                    </span>
                    <span className="tabular-nums text-ink-secondary">
                      {achOverviewQuery.data.games_with_achievements} jogos
                    </span>
                  </div>
                )}
              </div>

              {achOverviewQuery.isPending ? (
                <Loading>Carregando conquistas…</Loading>
              ) : achOverviewQuery.isError ? (
                <button
                  type="button"
                  className="console-button self-start"
                  onClick={() => void achOverviewQuery.refetch()}
                >
                  Falha ao carregar · Tentar novamente <ControllerButton button="A" />
                </button>
              ) : !achGames.length ? (
                <p>
                  {achOverviewQuery.data.by_game.length
                    ? 'Nenhum jogo neste filtro.'
                    : 'Sua biblioteca ainda não tem conquistas registradas.'}
                </p>
              ) : (
                <ConsoleAchievementGallery
                  games={achGames}
                  selected={achievementIndex}
                  onColumns={setAchievementColumns}
                  onOpen={(game) => {
                    selectAchievementGame(game.game_id);
                    setDetailGameId(game.game_id);
                  }}
                />
              )}
            </div>
          )}

          {activeTab === 'statistics' && (
            <ConsoleStatistics
              data={statsQuery.data}
              dashboard={dashQuery.data}
              loading={statsQuery.isLoading}
              error={statsQuery.isError}
              onRetry={() => void statsQuery.refetch()}
              section={statsSubIdx}
              onSection={setStatsSubIdx}
              onPrevTab={() => switchTab(-1)}
              onNextTab={() => switchTab(1)}
              onMenu={() => setSectionsOpen(true)}
              disabled={sectionsOpen || suggestionOpen || Boolean(detailGameId)}
              onBack={() => setActiveTab('home')}
              onOpenGame={setDetailGameId}
            />
          )}

          {activeTab === 'storage' && (
            <ConsoleStorage
              data={storageQuery.data}
              loading={storageQuery.isPending}
              error={storageQuery.isError}
              onRetry={() => void storageQuery.refetch()}
              root={storageRoot}
              onRoot={setStorageRoot}
              onOpenGame={setDetailGameId}
              onPrevTab={() => switchTab(-1)}
              onNextTab={() => switchTab(1)}
              onMenu={() => setSectionsOpen(true)}
              onBack={() => setActiveTab('home')}
              disabled={sectionsOpen || suggestionOpen || Boolean(detailGameId)}
            />
          )}

          {/* ================= WISHLIST TAB ================= */}
          {activeTab === 'wishlist' && (
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto px-6 py-4 md:grid-cols-12">
              <div className="flex flex-col space-y-3 overflow-y-auto p-3 pb-8 [scroll-padding:1rem] lg:col-span-7">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
                  <h2
                    className="text-xl font-extrabold text-white"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Wishlist ({wishlistItems.length} {wishlistItems.length === 1 ? 'item' : 'itens'}
                    )
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="console-button text-xs"
                      onClick={() => setAddWishlistOpen(true)}
                    >
                      Adicionar manual <ControllerButton button="X" />
                    </button>
                    <button
                      type="button"
                      className="console-button text-xs"
                      disabled={syncWishlistMutation.isPending}
                      onClick={() => syncWishlistMutation.mutate()}
                    >
                      {syncWishlistMutation.isPending
                        ? 'Sincronizando…'
                        : 'Sincronizar Steam & Ofertas'}{' '}
                      <ControllerButton button="Y" />
                    </button>
                  </div>
                </div>
                {wishlistItems.length === 0 ? (
                  <p className="rounded-2xl border border-subtle-border bg-surface p-6 text-sm text-ink-secondary">
                    Sua Wishlist está vazia. Adicione jogos na aba Wishlist do modo desktop.
                  </p>
                ) : (
                  wishlistItems.map((item, idx) => {
                    const focused = idx === safeWishlistIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        ref={(el) => {
                          itemRefs.current[`wishlist:${idx}`] = el;
                        }}
                        onClick={() => {
                          setWishlistIdx(idx);
                          setConfirmRemoveWishlist(false);
                          setSelectedWishlistId(item.id);
                        }}
                        className={`flex w-full items-center justify-between gap-4 rounded-2xl border p-3 pr-5 text-left transition-all duration-150 ${
                          focused
                            ? 'translate-x-1 border-accent bg-gradient-to-r from-elevated to-surface ring-2 ring-accent/80 shadow-xl'
                            : 'border-subtle-border bg-surface/90 opacity-85 hover:opacity-100'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-4">
                          <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-xl border border-subtle-border bg-canvas">
                            <WishlistArt
                              key={`${item.id}:${customWishlistArt[item.id] ?? ''}`}
                              steamAppId={item.steam_appid}
                              customUrl={customWishlistArt[item.id]}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="truncate text-sm font-bold text-white">{item.title}</p>
                              <span className="shrink-0 rounded border border-subtle-border bg-canvas/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-ink-secondary">
                                {item.source === 'steam' ? 'Steam' : 'Manual'}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-xs text-ink-secondary">
                              {item.store_name ?? 'Qualquer loja'}
                              {item.current_price_cents != null
                                ? ` · ${formatPriceCents(item.current_price_cents, item.currency)}`
                                : ''}
                              {item.best_deal_price_cents != null && item.best_deal_store
                                ? ` · Melhor: ${item.best_deal_store} ${formatPriceCents(item.best_deal_price_cents, item.currency)}`
                                : ''}
                              {item.target_price ? ` · Meta: ${item.target_price}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {item.best_deal_discount_percent || item.discount_percent ? (
                            <span className="rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 text-xs font-extrabold text-emerald-300">
                              -
                              {Math.max(
                                item.best_deal_discount_percent ?? 0,
                                item.discount_percent ?? 0,
                              )}
                              %
                            </span>
                          ) : null}
                          <span className="rounded-lg border border-accent/40 bg-accent/15 px-3 py-1 text-xs font-bold text-ink-primary">
                            P{item.priority}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="hidden flex-col justify-between overflow-hidden rounded-3xl border border-subtle-border bg-gradient-to-b from-surface to-canvas lg:col-span-5 lg:flex">
                {focusedWishlistItem ? (
                  <>
                    <div>
                      <div className="relative aspect-video w-full overflow-hidden bg-black/70">
                        <WishlistArt
                          key={`${focusedWishlistItem.id}:${customWishlistArt[focusedWishlistItem.id] ?? ''}`}
                          steamAppId={focusedWishlistItem.steam_appid}
                          customUrl={customWishlistArt[focusedWishlistItem.id]}
                          alt={focusedWishlistItem.title}
                          className="h-full w-full object-cover"
                          iconClassName="h-12 w-12"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/20 to-transparent" />
                        {focusedWishlistItem.best_deal_discount_percent ||
                        focusedWishlistItem.discount_percent ? (
                          <span className="absolute top-4 right-4 rounded-xl border border-emerald-400/40 bg-emerald-500/90 px-3 py-1 text-sm font-extrabold text-black shadow-lg">
                            -
                            {Math.max(
                              focusedWishlistItem.best_deal_discount_percent ?? 0,
                              focusedWishlistItem.discount_percent ?? 0,
                            )}
                            %
                          </span>
                        ) : null}
                      </div>
                      <div className="p-6">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center rounded-full border border-accent/40 bg-accent/15 px-3 py-1 text-[11px] font-bold text-ink-primary">
                            Prioridade {focusedWishlistItem.priority}
                          </span>
                          <span className="inline-flex items-center rounded-full border border-subtle-border bg-canvas/80 px-2.5 py-1 text-[11px] font-semibold text-ink-secondary">
                            {focusedWishlistItem.source === 'steam' ? 'Steam' : 'Manual'}
                          </span>
                        </div>
                        <h3
                          className="mt-3 text-2xl font-extrabold text-white"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          {focusedWishlistItem.title}
                        </h3>
                        <div className="mt-4 grid grid-cols-2 gap-3">
                          <div className="rounded-xl border border-subtle-border bg-canvas/70 p-3">
                            <p className="text-[11px] text-ink-secondary">Steam atual</p>
                            <p className="mt-0.5 text-sm font-bold text-white">
                              {formatPriceCents(
                                focusedWishlistItem.current_price_cents,
                                focusedWishlistItem.currency,
                              ) ?? '—'}
                            </p>
                          </div>
                          <div className="rounded-xl border border-subtle-border bg-canvas/70 p-3">
                            <p className="text-[11px] text-ink-secondary">
                              {focusedWishlistItem.best_deal_store
                                ? `Melhor (${focusedWishlistItem.best_deal_store})`
                                : 'Menor histórico'}
                            </p>
                            <p className="mt-0.5 text-sm font-bold text-emerald-300">
                              {formatPriceCents(
                                focusedWishlistItem.best_deal_price_cents ??
                                  focusedWishlistItem.historical_low_cents,
                                focusedWishlistItem.currency,
                              ) ?? '—'}
                            </p>
                          </div>
                        </div>
                        {focusedWishlistItem.notes && (
                          <p className="mt-3 line-clamp-3 rounded-xl border border-subtle-border bg-canvas/70 p-3 text-xs leading-relaxed text-ink-secondary">
                            {focusedWishlistItem.notes}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="mx-6 mb-6 rounded-2xl border border-subtle-border bg-canvas/75 p-4 text-xs text-ink-secondary">
                      Pressione{' '}
                      <strong className="text-white">
                        <ControllerButton button="A" /> / Enter
                      </strong>{' '}
                      para abrir detalhes e ofertas ·{' '}
                      <strong className="text-white">
                        <ControllerButton button="Y" />
                      </strong>{' '}
                      sincronizar ·{' '}
                      <strong className="text-white">
                        <ControllerButton button="X" />
                      </strong>{' '}
                      adicionar manual.
                    </div>
                  </>
                ) : (
                  <p className="p-7 text-sm text-ink-secondary">
                    Nenhum item selecionado na Wishlist.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* ================= SETTINGS TAB (Sleek 2-Column SteamOS / PS5 Redesign) ================= */}
          {activeTab === 'settings' && (
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto px-6 py-4 md:grid-cols-12">
              {/* Left: Focusable Settings List */}
              <div className="flex flex-col space-y-3 overflow-y-auto p-3 pb-8 [scroll-padding:1rem] md:col-span-4 min-h-56">
                <h2
                  className="mb-1 text-xl font-extrabold text-white"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Configurações do Console
                </h2>
                {settingsActions.map((act, idx) => {
                  const Icon = act.icon;
                  const focused = idx === settingsIdx;
                  return (
                    <button
                      key={act.id}
                      ref={(el) => {
                        itemRefs.current[`settings:${idx}`] = el;
                      }}
                      type="button"
                      onClick={() => {
                        setSettingsIdx(idx);
                        act.run();
                      }}
                      className={`flex w-full items-center justify-between gap-4 rounded-2xl border px-5 py-4 text-left transition-all duration-150 ${
                        focused
                          ? 'translate-x-1 border-accent bg-gradient-to-r from-elevated to-surface ring-2 ring-accent/80 shadow-xl'
                          : 'border-subtle-border bg-surface/90 opacity-85 hover:opacity-100'
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        <span
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                            focused
                              ? 'border-accent/60 bg-accent/20 text-ink-primary'
                              : 'border-subtle-border bg-canvas text-ink-secondary'
                          }`}
                        >
                          <Icon className="h-5 w-5" />
                        </span>
                        <div>
                          <p className="text-sm font-bold text-white">{act.title}</p>
                          <p className="mt-0.5 text-xs text-ink-secondary">{act.subtitle}</p>
                        </div>
                      </div>

                      {act.toggle !== null ? (
                        <span
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                            act.toggle
                              ? 'border-accent bg-accent'
                              : 'border-subtle-border bg-elevated'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-canvas transition-transform ${
                              act.toggle ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-lg border border-accent/40 bg-accent/15 px-3 py-1 text-xs font-bold text-ink-primary">
                          {act.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Right: Live Visual Preview Panel */}
              <div className="flex min-h-0 flex-col gap-4 overflow-y-auto rounded-3xl border border-subtle-border bg-surface p-5 md:col-span-8">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/15 px-3 py-1 text-[11px] font-bold text-ink-primary">
                    Pré-visualização
                  </span>
                  <h3
                    className="mt-4 text-2xl font-extrabold text-white"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {focusedSetting.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                    {focusedSetting.subtitle}
                  </p>

                  {(focusedSetting.id === 'create-theme' || focusedSetting.id === 'edit-theme') && (
                    <div className="mt-6 max-w-sm">
                      <ThemePreview theme={activeThemeDef} active />
                    </div>
                  )}
                  {focusedSetting.id === 'ambient' && <AmbientSettings />}
                  {focusedSetting.id === 'navigation-sounds' && (
                    <div className="mt-6 space-y-3 rounded-2xl border border-subtle-border bg-canvas/80 p-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-ink-secondary">Volume atual</span>
                        <span className="font-bold text-ink-primary">
                          {CONSOLE_SOUND_LABELS[soundLevel]}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {CONSOLE_SOUND_LEVELS.map((lvl) => {
                          const active = lvl === soundLevel;
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => {
                                setSoundLevel(lvl);
                                setConsoleSoundLevel(lvl);
                                if (lvl !== 'off') playConsoleSound('confirm');
                              }}
                              className={`rounded-xl border px-2 py-2 text-xs font-bold transition ${
                                active
                                  ? 'border-accent bg-accent/20 text-ink-primary'
                                  : 'border-subtle-border bg-surface/70 text-ink-secondary hover:text-ink-primary'
                              }`}
                            >
                              {CONSOLE_SOUND_LABELS[lvl]}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-ink-secondary">
                        Use ← → para ajustar o volume e ouvir a prévia imediatamente.
                      </p>
                    </div>
                  )}
                  {focusedSetting.id === 'theme' && (
                    <div className="mt-4 grid grid-cols-2 gap-2.5 p-1 md:grid-cols-3 xl:grid-cols-5">
                      {palettes.map((t) => {
                        const active = t.id === themePalette;
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              setThemePalette(t.id);
                              if (isTauriRuntime())
                                void nexusApi.setPreference('theme_palette', JSON.stringify(t.id));
                            }}
                            key={t.id}
                            ref={active ? revealTheme : undefined}
                            aria-pressed={active}
                            className={`theme-choice flex min-w-0 flex-col items-start rounded-xl border p-2 text-left transition hover:border-accent ${active ? 'border-accent bg-elevated ring-2 ring-accent' : 'border-subtle-border bg-canvas'}`}
                          >
                            <ThemePreview theme={t} active={active} />
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {focusedSetting.id === 'theme' && (
                    <div className="mt-4 rounded-2xl border border-subtle-border bg-canvas/80 p-3.5">
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
                        Superfícies, foco e teclado virtual
                      </p>
                      <div className="flex items-center gap-2">
                        <span className="rounded-lg border border-subtle-border bg-elevated px-2.5 py-1 text-xs font-semibold text-ink-primary">
                          Q
                        </span>
                        <span className="rounded-lg border border-accent bg-accent px-2.5 py-1 text-xs font-bold text-on-accent outline-2 outline-offset-1 outline-accent">
                          W
                        </span>
                        <span className="rounded-lg border border-subtle-border bg-elevated px-2.5 py-1 text-xs font-semibold text-ink-primary">
                          E
                        </span>
                        <span className="ml-auto text-[11px] text-ink-secondary">
                          ← → alternar tema
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-white/10 bg-canvas/75 p-4 text-xs text-ink-secondary">
                  Pressione{' '}
                  <strong className="text-white">
                    <ControllerButton button="A" /> / Enter
                  </strong>{' '}
                  para aplicar ou alternar a opção selecionada. Todas as preferências são salvas
                  automaticamente no SQLite.
                </div>
              </div>
            </div>
          )}
        </main>

        {/* Bottom Controller Legend Bar */}
        <footer className="relative z-10 flex items-center justify-between border-t border-white/10 bg-canvas/90 px-6 py-2.5 type-meta text-ink-secondary backdrop-blur-xl">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 type-meta">
            <span>
              <b>
                <ControllerButton button="A" />
              </b>{' '}
              {showingHome && !focusedHomeFranchise && !focusedAllFranchises
                ? 'Detalhes'
                : 'Selecionar'}
            </span>
            {activeTab === 'home' && focusedHomeFranchise && (
              <button
                type="button"
                className="console-button"
                onClick={() => setFranchiseBgModalShelf(focusedHomeFranchise)}
              >
                <ControllerButton button="X" /> Fundo da franquia
              </button>
            )}
            {activeTab === 'home' && !backdropShelf && focusedHomeGame && (
              <span>
                <ControllerButton button="X" />{' '}
                {focusedHomeGame.is_favorite ? 'Desfavoritar' : 'Favoritar'}
              </span>
            )}
            {showingHome && !focusedHomeFranchise && focusedHomeGame?.is_installed && (
              <span>
                <b>
                  <ControllerButton button="Y" />
                </b>{' '}
                Jogar
              </span>
            )}
            {activeTab === 'home' && (
              <button
                type="button"
                className="console-button"
                onClick={() => setSuggestionOpen(true)}
              >
                <Dices size={16} />
                <ControllerButton button="LS" /> Sugerir jogo
              </button>
            )}
            <button type="button" onClick={() => setSectionsOpen(true)}>
              <ControllerButton button="Menu" /> Seções
            </button>
            <span>
              <ControllerButton button="LB" /> / <ControllerButton button="RB" /> · Abas
            </span>
            {activeTab !== 'home' && (
              <span>
                <ControllerButton button="LT" /> / <ControllerButton button="RT" /> · Filtros
              </span>
            )}
          </div>
          {toast && (
            <Notice
              key={toast.message}
              tone={toast.tone}
              className="absolute bottom-full right-6 mb-3 max-w-md shadow-lg"
            >
              {toast.message}
            </Notice>
          )}
        </footer>

        {franchiseBgModalShelf && (
          <ConsoleFranchiseBgModal
            shelf={franchiseBgModalShelf}
            currentChoice={franchiseBgMap[franchiseBgModalShelf.id]}
            onSelect={(choice) => {
              setFranchiseBgMap((prev) => {
                const next = { ...prev };
                if (choice === null) delete next[franchiseBgModalShelf.id];
                else next[franchiseBgModalShelf.id] = choice;
                return next;
              });
              setToast(
                choice === null
                  ? `Fundo de ${franchiseBgModalShelf.name} restaurado.`
                  : `Fundo de ${franchiseBgModalShelf.name} atualizado!`,
              );
            }}
            onClose={() => setFranchiseBgModalShelf(null)}
          />
        )}
        {searchOpen && (
          <GlobalSearch onClose={() => setSearchOpen(false)} onGame={setDetailGameId} />
        )}
        {home.editing && (
          <LayoutEditor
            home={home}
            shelves={homeShelves}
            sagas={dashQuery.data?.franchise_shelves ?? []}
            afterSave={() => {
              setHomeRowIdx(0);
              setHomeColumns({});
              setToast('Início personalizado.');
            }}
          />
        )}
        {suggestionOpen && (
          <ConsoleGameSuggestion
            onClose={() => setSuggestionOpen(false)}
            onDetails={(id) => {
              setSuggestionOpen(false);
              setDetailGameId(id);
            }}
            onPlay={(id) => {
              setSuggestionOpen(false);
              launchMutation.mutate(id);
            }}
          />
        )}

        {/* Full-Screen Console Game Detail Overlay (Y) */}
        {detailGameId && (
          <ConsoleGameDetailOverlay
            key={detailGameId}
            gameId={detailGameId}
            achievementStore={
              activeTab === 'achievements' && detailGameId === focusedAchievementGame?.game_id
                ? focusedAchievementGame.provider_id
                : undefined
            }
            initialTab={activeTab === 'achievements' ? 1 : 0}
            onClose={() => setDetailGameId(null)}
          />
        )}
      </div>
    </ControllerContext.Provider>
  );
}
