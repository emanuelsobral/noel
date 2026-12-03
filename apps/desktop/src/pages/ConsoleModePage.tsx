import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  BarChart3,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Dices,
  Filter,
  Flame,
  Gamepad2,
  HardDrive,
  Heart,
  Home,
  Info,
  Layers,
  Library,
  LogOut,
  MonitorDown,
  Palette,
  Play,
  RefreshCw,
  Rocket,
  Settings,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ConsoleFranchiseMosaicCard, ConsoleGamePosterCard } from '../components/ConsoleCards';
import { ConsoleGameDetailOverlay } from '../components/ConsoleGameDetailOverlay';
import { GameArtwork } from '../components/GameArtwork';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import {
  formatBytes,
  formatDateTimePtBr,
  formatPlaytime,
  providerDisplayName,
} from '../lib/format';
import { isTauriRuntime, nexusApi } from '../lib/ipc';
import { THEME_PALETTES } from '../lib/themes';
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
  | 'all'
  | 'installed'
  | 'favorites'
  | 'steam'
  | 'epic'
  | 'gog'
  | 'xbox'
  | 'playing'
  | 'completed_100';

const LIBRARY_FILTERS: Array<{ id: LibraryQuickFilter; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'installed', label: 'Instalados' },
  { id: 'favorites', label: 'Favoritos' },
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

type RetroFilterId = 'all' | 'classics' | 'recomps';
const RETRO_FILTERS: Array<{ id: RetroFilterId; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'classics', label: 'Emuladores' },
  { id: 'recomps', label: 'Recomps' },
];

const PROVIDER_BAR_COLORS: Record<string, string> = {
  steam: '#4C82FF',
  epic: '#94A3B8',
  gog: '#A855F7',
  xbox: '#2FD187',
  ea: '#F97316',
  ubisoft: '#38BDF8',
  battlenet: '#60A5FA',
  amazon: '#F5B749',
  classics: '#10B981',
  recomps: '#F43F5E',
  hydra: '#EC4899',
};

const BACKLOG_DISPLAY: Record<string, { label: string; color: string }> = {
  playing: { label: 'Jogando', color: '#4C82FF' },
  paused: { label: 'Pausado', color: '#F5B749' },
  completed: { label: 'Zerado', color: '#38BDF8' },
  completed_100: { label: 'Completado 100%', color: '#2FD187' },
  never_played: { label: 'Nunca jogado', color: '#64748B' },
  dropped: { label: 'Abandonado', color: '#F05D6C' },
  plan_to_play: { label: 'Quero jogar', color: '#A855F7' },
  replaying: { label: 'Rejogando', color: '#22D3EE' },
};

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
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-extrabold text-[#CFE0FF]">
        LT
      </span>
      {items.map((item, idx) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelect(idx)}
          className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
            idx === activeIdx
              ? 'bg-[#4C82FF] text-white shadow-md shadow-[#4C82FF]/30'
              : 'border border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:text-white'
          }`}
        >
          {item.label}
        </button>
      ))}
      <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-extrabold text-[#CFE0FF]">
        RT
      </span>
    </div>
  );
}

export function ConsoleModePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const themePalette = useUiStore((s) => s.themePalette);
  const setThemePalette = useUiStore((s) => s.setThemePalette);

  const [activeTab, setActiveTab] = useState<ConsoleTabId>('home');
  const [homeRowIdx, setHomeRowIdx] = useState(0);
  const [homeRowDir, setHomeRowDir] = useState<'up' | 'down'>('down');
  const [homeColIdx, setHomeColIdx] = useState(0);
  const [expandedFranchise, setExpandedFranchise] = useState<FranchiseShelf | null>(null);
  const [expandedSubIdx, setExpandedSubIdx] = useState(0);

  const [libFilterIdx, setLibFilterIdx] = useState(1);
  const [achFilterIdx, setAchFilterIdx] = useState(0);
  const [statsSubIdx, setStatsSubIdx] = useState(0);
  const [storageVolIdx, setStorageVolIdx] = useState(0);
  const [retroFilterIdx, setRetroFilterIdx] = useState(0);

  const [gridIdx, setGridIdx] = useState(0);
  const [settingsIdx, setSettingsIdx] = useState(0);

  const [detailGameId, setDetailGameId] = useState<string | null>(null);
  const [randomizerGame, setRandomizerGame] = useState<GameCardSummary | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  );

  const itemRefs = useRef<Record<string, HTMLElement | null>>({});

  // Queries
  const dashQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => nexusApi.getDashboardSummary(),
  });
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
  const libraryQuery = useQuery({
    queryKey: ['games', 'console-lib', currentLibFilter],
    enabled: activeTab === 'library',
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
      return nexusApi.listGames({
        search: null,
        provider_id: providerId,
        installed_only: currentLibFilter === 'installed',
        favorites_only: currentLibFilter === 'favorites',
        include_hidden: false,
        backlog_status: backlogStatus,
        volume_root: null,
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
        provider_ids: currentRetroFilter === 'all' ? ['classics', 'recomps'] : [currentRetroFilter],
        installed_only: false,
        favorites_only: false,
        include_hidden: false,
        backlog_status: null,
        volume_root: null,
        sort: 'title_asc',
      }),
  });

  const achOverviewQuery = useQuery({
    queryKey: ['achievements-overview'],
    enabled: activeTab === 'achievements',
    queryFn: () => nexusApi.getAchievementsOverview(),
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
    mutationFn: (gameId: string) => nexusApi.launchGame(gameId),
    onSuccess: (res) => setToast(res.message || 'Iniciando jogo...'),
    onError: (err) => setToast(err instanceof Error ? err.message : String(err)),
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
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);

  // Home Rows
  type HomeRow =
    | { kind: 'franchises'; id: string; label: string; shelves: FranchiseShelf[] }
    | { kind: 'games'; id: string; label: string; games: GameCardSummary[] };

  const homeRows: HomeRow[] = useMemo(() => {
    const list: HomeRow[] = [];
    const dash = dashQuery.data;
    const installed = installedQuery.data ?? [];

    if (expandedFranchise) {
      const sub =
        expandedFranchise.sub_series.length >= 2 && expandedSubIdx > 0
          ? expandedFranchise.sub_series[expandedSubIdx - 1]
          : null;
      list.push({
        kind: 'games',
        id: `franchise-${expandedFranchise.id}-${expandedSubIdx}`,
        label: sub ? `${expandedFranchise.name} · ${sub.name}` : expandedFranchise.name,
        games: sub ? sub.games : expandedFranchise.games,
      });
      return list;
    }

    if (dash?.franchise_shelves?.length) {
      list.push({
        kind: 'franchises',
        id: 'franchises',
        label: 'Suas Franquias e Sagas',
        shelves: dash.franchise_shelves,
      });
    }
    if (dash?.continue_playing.length) {
      list.push({
        kind: 'games',
        id: 'continue',
        label: 'Continuar Jogando',
        games: dash.continue_playing,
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
  }, [dashQuery.data, installedQuery.data, expandedFranchise, expandedSubIdx]);

  const safeHomeRowIdx = homeRows.length > 0 ? Math.min(homeRowIdx, homeRows.length - 1) : 0;
  const activeHomeRow = homeRows[safeHomeRowIdx];
  const prevHomeRow = safeHomeRowIdx > 0 ? homeRows[safeHomeRowIdx - 1] : null;
  const nextHomeRow = safeHomeRowIdx < homeRows.length - 1 ? homeRows[safeHomeRowIdx + 1] : null;
  const activeHomeLen = activeHomeRow
    ? activeHomeRow.kind === 'franchises'
      ? activeHomeRow.shelves.length
      : activeHomeRow.games.length
    : 0;
  const safeHomeColIdx = activeHomeLen > 0 ? Math.min(homeColIdx, activeHomeLen - 1) : 0;

  const focusedHomeGame: GameCardSummary | null = (() => {
    if (!activeHomeRow) return null;
    if (activeHomeRow.kind === 'games') return activeHomeRow.games[safeHomeColIdx] ?? null;
    const shelf = activeHomeRow.shelves[safeHomeColIdx];
    return shelf?.games[0] ?? null;
  })();

  const focusedHomeFranchise: FranchiseShelf | null =
    activeHomeRow?.kind === 'franchises' ? (activeHomeRow.shelves[safeHomeColIdx] ?? null) : null;

  // Filtered tab lists
  const libraryGames = (libraryQuery.data ?? []).slice(0, 120);
  const retroGames = retroQuery.data ?? [];

  const achFilter = ACH_FILTERS[achFilterIdx]?.id ?? 'all';
  const achGames = useMemo(() => {
    const raw = achOverviewQuery.data?.by_game ?? [];
    return raw
      .filter((g) => {
        const pct = g.total_count > 0 ? (g.unlocked_count / g.total_count) * 100 : 0;
        if (achFilter === 'perfect') return pct >= 100;
        if (achFilter === 'almost') return pct >= 75 && pct < 100;
        if (achFilter === 'in_progress') return pct > 0 && pct < 100;
        return true;
      })
      .slice(0, 60);
  }, [achOverviewQuery.data, achFilter]);

  const hallGames = statsQuery.data?.top_played_games ?? [];
  const statsSubTab = STATS_SUBTABS[statsSubIdx]?.id ?? 'overview';

  const storageVolumes = storageQuery.data?.volumes ?? [];
  const storageFilterItems = useMemo(
    () => [
      { id: 'all', label: 'Todos os Discos' },
      ...storageVolumes.map((v) => ({
        id: v.volume_root,
        label: `Unidade ${v.volume_root.replace(/\\+$/, '')}`,
      })),
    ],
    [storageVolumes],
  );
  const safeStorageVolIdx = Math.min(storageVolIdx, Math.max(0, storageFilterItems.length - 1));
  const visibleVolumes =
    safeStorageVolIdx === 0
      ? storageVolumes
      : storageVolumes.filter((v) => v.volume_root === storageFilterItems[safeStorageVolIdx]?.id);
  const storageGames = visibleVolumes.flatMap((v) => v.games).slice(0, 45);

  const wishlistItems = wishlistQuery.data ?? [];

  // Settings
  const trayCloseOn = (trayCloseQuery.data ?? 'false').trim().toLowerCase() === 'true';
  const trayLaunchOn = (trayLaunchQuery.data ?? 'false').trim().toLowerCase() === 'true';
  const hideMacOn = (hideMacQuery.data ?? 'true').trim().toLowerCase() !== 'false';
  const activeThemeDef = THEME_PALETTES.find((t) => t.id === themePalette) ?? THEME_PALETTES[0];

  const settingsActions = [
    {
      id: 'theme',
      icon: Palette,
      title: 'Tema e Paleta de Cores',
      subtitle: `Ativo: ${activeThemeDef.name} — aperte A para alternar ao vivo.`,
      toggle: null as boolean | null,
      badge: activeThemeDef.name,
      run: () => {
        const cur = THEME_PALETTES.findIndex((t) => t.id === themePalette);
        const next = THEME_PALETTES[(cur + 1) % THEME_PALETTES.length];
        setThemePalette(next.id);
        if (isTauriRuntime()) {
          void nexusApi.setPreference('theme_palette', JSON.stringify(next.id));
        }
        setToast(`Tema alterado para ${next.name}!`);
      },
    },
    {
      id: 'tray-close',
      icon: MonitorDown,
      title: 'Minimizar para a bandeja ao fechar',
      subtitle: 'Clicar no X oculta o NEXUS na bandeja do Windows sem encerrar.',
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
    const key =
      activeTab === 'home'
        ? `home:${safeHomeRowIdx}:${safeHomeColIdx}`
        : activeTab === 'settings'
          ? `settings:${settingsIdx}`
          : `${activeTab}:${gridIdx}`;
    const el = itemRefs.current[key];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeTab, safeHomeRowIdx, safeHomeColIdx, gridIdx, settingsIdx]);

  const pickRandomInstalled = () => {
    const pool = installedQuery.data ?? [];
    if (pool.length === 0) {
      setToast('Nenhum jogo instalado disponível para sortear.');
      return;
    }
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    setRandomizerGame(chosen);
  };

  const switchTab = (delta: number) => {
    const idx = CONSOLE_TABS.findIndex((t) => t.id === activeTab);
    const nextIdx = (idx + delta + CONSOLE_TABS.length) % CONSOLE_TABS.length;
    setActiveTab(CONSOLE_TABS[nextIdx].id);
    setGridIdx(0);
    setSettingsIdx(0);
    setExpandedFranchise(null);
  };

  const switchSubTab = (delta: number) => {
    if (activeTab === 'home' && expandedFranchise && expandedFranchise.sub_series.length >= 2) {
      const total = expandedFranchise.sub_series.length + 1;
      setExpandedSubIdx((i) => (i + delta + total) % total);
      setHomeColIdx(0);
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
    } else if (activeTab === 'storage') {
      setStorageVolIdx(
        (i) => (i + delta + storageFilterItems.length) % Math.max(1, storageFilterItems.length),
      );
      setGridIdx(0);
    } else if (activeTab === 'retro') {
      setRetroFilterIdx((i) => (i + delta + RETRO_FILTERS.length) % RETRO_FILTERS.length);
      setGridIdx(0);
    }
  };

  const activeGridLength = (() => {
    if (activeTab === 'library') return libraryGames.length;
    if (activeTab === 'retro') return retroGames.length;
    if (activeTab === 'achievements') return achGames.length;
    if (activeTab === 'statistics' && statsSubTab === 'hall') return hallGames.length;
    if (activeTab === 'storage') return storageGames.length;
    if (activeTab === 'wishlist') return wishlistItems.length;
    return 0;
  })();

  const safeGridIdx = activeGridLength > 0 ? Math.min(gridIdx, activeGridLength - 1) : 0;

  const { gamepadName } = useConsoleGamepad(
    {
      onPrevTab: () => !randomizerGame && switchTab(-1),
      onNextTab: () => !randomizerGame && switchTab(1),
      onPrevSubTab: () => !randomizerGame && switchSubTab(-1),
      onNextSubTab: () => !randomizerGame && switchSubTab(1),
      onMenu: () => (randomizerGame ? setRandomizerGame(null) : pickRandomInstalled()),
      onLeft: () => {
        if (randomizerGame) return;
        if (activeTab === 'home') {
          setHomeColIdx((c) => Math.max(0, c - 1));
        } else if (activeTab !== 'settings') {
          setGridIdx((i) => Math.max(0, i - 1));
        }
      },
      onRight: () => {
        if (randomizerGame) return;
        if (activeTab === 'home') {
          setHomeColIdx((c) => Math.min(Math.max(0, activeHomeLen - 1), c + 1));
        } else if (activeTab !== 'settings') {
          setGridIdx((i) => Math.min(Math.max(0, activeGridLength - 1), i + 1));
        }
      },
      onUp: () => {
        if (randomizerGame) return;
        if (activeTab === 'home') {
          if (safeHomeRowIdx > 0) {
            setHomeRowDir('up');
            setHomeRowIdx(safeHomeRowIdx - 1);
            setHomeColIdx(0);
          }
        } else if (activeTab === 'settings') {
          setSettingsIdx((i) => Math.max(0, i - 1));
        } else if (activeTab === 'storage' || activeTab === 'wishlist') {
          setGridIdx((i) => Math.max(0, i - 1));
        } else {
          setGridIdx((i) => Math.max(0, i - GRID_COLS));
        }
      },
      onDown: () => {
        if (randomizerGame) return;
        if (activeTab === 'home') {
          if (safeHomeRowIdx < homeRows.length - 1) {
            setHomeRowDir('down');
            setHomeRowIdx(safeHomeRowIdx + 1);
            setHomeColIdx(0);
          }
        } else if (activeTab === 'settings') {
          setSettingsIdx((i) => Math.min(settingsActions.length - 1, i + 1));
        } else if (activeTab === 'storage' || activeTab === 'wishlist') {
          setGridIdx((i) => Math.min(Math.max(0, activeGridLength - 1), i + 1));
        } else {
          setGridIdx((i) => Math.min(Math.max(0, activeGridLength - 1), i + GRID_COLS));
        }
      },
      onConfirm: () => {
        if (randomizerGame) {
          launchMutation.mutate(randomizerGame.id);
          setRandomizerGame(null);
          return;
        }
        if (activeTab === 'home') {
          if (focusedHomeFranchise) {
            setExpandedFranchise(focusedHomeFranchise);
            setExpandedSubIdx(0);
            setHomeRowIdx(0);
            setHomeColIdx(0);
          } else if (focusedHomeGame) {
            if (focusedHomeGame.is_installed) launchMutation.mutate(focusedHomeGame.id);
            else setDetailGameId(focusedHomeGame.id);
          }
          return;
        }
        if (activeTab === 'library') {
          const g = libraryGames[safeGridIdx];
          if (g) {
            if (g.is_installed) launchMutation.mutate(g.id);
            else setDetailGameId(g.id);
          }
          return;
        }
        if (activeTab === 'retro') {
          const g = retroGames[safeGridIdx];
          if (g) launchMutation.mutate(g.id);
          return;
        }
        if (activeTab === 'achievements') {
          const g = achGames[safeGridIdx];
          if (g) setDetailGameId(g.game_id);
          return;
        }
        if (activeTab === 'statistics' && statsSubTab === 'hall') {
          const g = hallGames[safeGridIdx];
          if (g) setDetailGameId(g.game_id);
          return;
        }
        if (activeTab === 'storage') {
          const g = storageGames[safeGridIdx];
          if (g) setDetailGameId(g.game_id);
          return;
        }
        if (activeTab === 'settings') {
          settingsActions[settingsIdx]?.run();
        }
      },
      onActionX: () => {
        if (randomizerGame) {
          pickRandomInstalled();
          return;
        }
        if (activeTab === 'home' && focusedHomeGame) {
          toggleFavMutation.mutate({
            id: focusedHomeGame.id,
            next: !focusedHomeGame.is_favorite,
          });
        } else if (activeTab === 'library' && libraryGames[safeGridIdx]) {
          const g = libraryGames[safeGridIdx];
          toggleFavMutation.mutate({ id: g.id, next: !g.is_favorite });
        }
      },
      onActionY: () => {
        if (randomizerGame) {
          setDetailGameId(randomizerGame.id);
          setRandomizerGame(null);
          return;
        }
        if (activeTab === 'home' && focusedHomeGame) setDetailGameId(focusedHomeGame.id);
        else if (activeTab === 'library' && libraryGames[safeGridIdx])
          setDetailGameId(libraryGames[safeGridIdx].id);
        else if (activeTab === 'retro' && retroGames[safeGridIdx])
          setDetailGameId(retroGames[safeGridIdx].id);
      },
      onBack: () => {
        if (randomizerGame) {
          setRandomizerGame(null);
          return;
        }
        if (activeTab === 'home' && expandedFranchise) {
          setExpandedFranchise(null);
          setHomeRowIdx(0);
          setHomeColIdx(0);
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
    Boolean(detailGameId),
  );

  const heroGame = activeTab === 'home' ? focusedHomeGame : null;
  const focusedRetroGame = activeTab === 'retro' ? (retroGames[safeGridIdx] ?? null) : null;
  const focusedSetting = settingsActions[settingsIdx] ?? settingsActions[0];

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#06080D] text-[#EEF2FA] select-none">
      {/* Dynamic Ambient Backdrop on Home */}
      {heroGame && (heroGame.banner_cache_path || heroGame.cover_cache_path) && (
        <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          <div className="h-full w-full scale-105 opacity-35 blur-md transition-opacity duration-300">
            <GameArtwork
              gameId={heroGame.id}
              title={heroGame.canonical_title}
              providerId={heroGame.primary_provider_id}
              hasArtwork
              artworkPath={heroGame.banner_cache_path ?? heroGame.cover_cache_path}
              kind={heroGame.banner_cache_path ? 'banner' : 'cover'}
              fit="cover"
              isHovered
            />
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-[#06080D] via-[#06080D]/80 to-[#06080D]/50" />
        </div>
      )}

      {/* Top Console Navigation Bar (LB / RB) */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#090B10]/85 px-8 py-3.5 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-extrabold text-[#CFE0FF]">
            LB
          </span>
          <nav className="flex flex-wrap items-center gap-1" aria-label="Seções do Modo Console">
            {CONSOLE_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setGridIdx(0);
                    setExpandedFranchise(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-[#4C82FF] text-white shadow-md shadow-[#4C82FF]/30'
                      : 'text-[#94A0B8] hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-extrabold text-[#CFE0FF]">
            RB
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={pickRandomInstalled}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#232B3D] bg-[#11151E]/90 px-3 py-1.5 text-xs font-semibold text-[#CFE0FF] hover:border-[#4C82FF]"
          >
            <Dices className="h-3.5 w-3.5 text-[#4C82FF]" />
            Sortear (Start)
          </button>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
              gamepadName
                ? 'border-[#2FD187]/50 bg-[#10241A]/85 text-[#7BE9B5]'
                : 'border-[#232B3D] bg-[#11151E]/85 text-[#94A0B8]'
            }`}
          >
            <Gamepad2 className="h-3.5 w-3.5" />
            {gamepadName ? 'Controle OK' : 'Teclado / Controle'}
          </span>

          <span className="rounded-full border border-[#232B3D] bg-[#11151E]/85 px-3 py-1.5 text-xs font-bold tabular-nums text-[#EEF2FA]">
            {clockText}
          </span>

          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1 rounded-full border border-[#232B3D] bg-[#11151E]/85 px-3 py-1.5 text-xs font-semibold text-[#CBD5E8] hover:border-[#4C82FF] hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            PC
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* ================= HOME TAB ================= */}
        {activeTab === 'home' && (
          <div className="flex min-h-0 flex-1 flex-col justify-between">
            {/* Hero Spotlight */}
            <div className="flex flex-1 flex-col justify-end px-10 pb-4">
              {focusedHomeFranchise ? (
                <div className="max-w-3xl">
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-[#4C82FF]/40 bg-[#4C82FF]/20 px-2.5 py-0.5 text-xs font-bold text-[#CFE0FF]">
                    <Layers className="h-3.5 w-3.5" />
                    Franquia · {focusedHomeFranchise.games_count} jogos
                  </span>
                  <h1
                    className="mt-2 text-4xl font-extrabold text-white md:text-5xl"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {focusedHomeFranchise.name}
                  </h1>
                  {focusedHomeFranchise.sub_series.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {focusedHomeFranchise.sub_series.map((sub) => (
                        <span
                          key={sub.name}
                          className="rounded-lg border border-white/15 bg-[#11151E]/85 px-3 py-1 text-xs font-semibold text-[#CBD5E8]"
                        >
                          {sub.name} · {sub.games.length}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedFranchise(focusedHomeFranchise);
                        setExpandedSubIdx(0);
                        setHomeRowIdx(0);
                        setHomeColIdx(0);
                      }}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#4C82FF] px-6 py-2.5 text-sm font-extrabold text-white shadow-lg"
                    >
                      <Layers className="h-4 w-4" />
                      Abrir Saga em Ordem Cronológica (A)
                    </button>
                  </div>
                </div>
              ) : focusedHomeGame ? (
                <div className="max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-md border border-[#4C82FF]/40 bg-[#4C82FF]/20 px-2.5 py-0.5 font-semibold text-[#CFE0FF]">
                      {providerDisplayName(focusedHomeGame.primary_provider_id)}
                    </span>
                    {focusedHomeGame.release_year && (
                      <span className="rounded-md border border-white/15 bg-[#11151E]/85 px-2.5 py-0.5 font-bold tabular-nums text-white">
                        {focusedHomeGame.release_year}
                      </span>
                    )}
                    {focusedHomeGame.is_installed && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#2FD187]/40 bg-[#10241A]/85 px-2.5 py-0.5 font-semibold text-[#7BE9B5]">
                        <HardDrive className="h-3 w-3" />
                        Instalado{' '}
                        {focusedHomeGame.volume_root
                          ? `(${focusedHomeGame.volume_root.replace(/\\+$/, '')})`
                          : ''}
                      </span>
                    )}
                    {focusedHomeGame.total_playtime_seconds > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#232B3D] bg-[#0D1017]/80 px-2.5 py-0.5 tabular-nums text-[#CBD5E8]">
                        <Clock className="h-3 w-3 text-[#4C82FF]" />
                        {formatPlaytime(focusedHomeGame.total_playtime_seconds)}
                      </span>
                    )}
                  </div>
                  <h1
                    className="mt-2 text-4xl font-extrabold text-white md:text-5xl"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {focusedHomeGame.canonical_title}
                  </h1>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        focusedHomeGame.is_installed
                          ? launchMutation.mutate(focusedHomeGame.id)
                          : setDetailGameId(focusedHomeGame.id)
                      }
                      className="inline-flex items-center gap-2 rounded-xl bg-[#2FD187] px-6 py-2.5 text-sm font-extrabold text-[#07130D] shadow-lg"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {focusedHomeGame.is_installed ? 'JOGAR AGORA (A)' : 'ABRIR JOGO (A)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailGameId(focusedHomeGame.id)}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-[#11151E]/85 px-5 py-2.5 text-sm font-semibold text-white"
                    >
                      <Info className="h-4 w-4" />
                      Detalhes (Y)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        toggleFavMutation.mutate({
                          id: focusedHomeGame.id,
                          next: !focusedHomeGame.is_favorite,
                        })
                      }
                      className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-[#11151E]/85 px-4 py-2.5 text-sm font-semibold text-[#CBD5E8]"
                    >
                      <Heart
                        className={`h-4 w-4 ${focusedHomeGame.is_favorite ? 'fill-[#F05D6C] text-[#F05D6C]' : ''}`}
                      />
                      Favorito (X)
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Bottom Carousel Area with Clear UP / DOWN Vertical Indicators & Slide Animation */}
            <div className="border-t border-white/10 bg-[#090B10]/90 px-10 pb-3 pt-2.5 backdrop-blur-xl">
              {/* Top Vertical Indicator (▲ Acima) */}
              <div className="flex min-h-6 items-center justify-between">
                {prevHomeRow ? (
                  <button
                    type="button"
                    onClick={() => {
                      setHomeRowDir('up');
                      setHomeRowIdx(safeHomeRowIdx - 1);
                      setHomeColIdx(0);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-0.5 text-[11px] font-semibold text-[#94A0B8] transition hover:border-[#4C82FF] hover:text-white"
                  >
                    <ChevronUp className="h-3.5 w-3.5 text-[#4C82FF]" />
                    Acima (↑): {prevHomeRow.label}
                  </button>
                ) : (
                  <span />
                )}
                <span className="text-[11px] tabular-nums text-[#6E7C99]">
                  {expandedFranchise
                    ? `${safeHomeColIdx + 1} / ${activeHomeLen}`
                    : `Fileira ${safeHomeRowIdx + 1} de ${homeRows.length} · Item ${safeHomeColIdx + 1} / ${activeHomeLen}`}
                </span>
              </div>

              {/* Active Row Header */}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                {expandedFranchise ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedFranchise(null);
                        setHomeRowIdx(0);
                        setHomeColIdx(0);
                      }}
                      className="rounded-lg border border-[#232B3D] bg-[#11151E] px-3 py-1 text-xs font-bold text-[#CBD5E8]"
                    >
                      ← Voltar às Franquias (B)
                    </button>
                    <span className="text-sm font-extrabold text-white">
                      {expandedFranchise.name}
                    </span>
                    {expandedFranchise.sub_series.length >= 2 && (
                      <TriggerBar
                        items={[
                          { id: 'all', label: 'Todos' },
                          ...expandedFranchise.sub_series.map((s) => ({
                            id: s.name,
                            label: `${s.name} (${s.games.length})`,
                          })),
                        ]}
                        activeIdx={expandedSubIdx}
                        onSelect={(idx) => {
                          setExpandedSubIdx(idx);
                          setHomeColIdx(0);
                        }}
                      />
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#4C82FF]" />
                    <h2
                      className="text-base font-extrabold text-white"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {activeHomeRow?.label}
                    </h2>
                  </div>
                )}
              </div>

              {/* Animated Active Carousel */}
              {activeHomeRow && (
                <div
                  key={activeHomeRow.id}
                  className={`-mx-2 flex gap-5 overflow-x-auto px-2 pb-3 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
                    homeRowDir === 'down' ? 'animate-console-row-down' : 'animate-console-row-up'
                  }`}
                >
                  {activeHomeRow.kind === 'franchises'
                    ? activeHomeRow.shelves.map((shelf, idx) => {
                        const focused = idx === safeHomeColIdx;
                        return (
                          <ConsoleFranchiseMosaicCard
                            key={shelf.id}
                            shelf={shelf}
                            focused={focused}
                            buttonRef={(el) => {
                              itemRefs.current[`home:${safeHomeRowIdx}:${idx}`] = el;
                            }}
                            onSelect={() => {
                              if (focused) {
                                setExpandedFranchise(shelf);
                                setExpandedSubIdx(0);
                                setHomeRowIdx(0);
                                setHomeColIdx(0);
                              } else {
                                setHomeColIdx(idx);
                              }
                            }}
                          />
                        );
                      })
                    : activeHomeRow.games.map((game, idx) => {
                        const focused = idx === safeHomeColIdx;
                        return (
                          <ConsoleGamePosterCard
                            key={game.id}
                            game={game}
                            focused={focused}
                            compact
                            buttonRef={(el) => {
                              itemRefs.current[`home:${safeHomeRowIdx}:${idx}`] = el;
                            }}
                            onSelect={() => {
                              if (focused) {
                                if (game.is_installed) launchMutation.mutate(game.id);
                                else setDetailGameId(game.id);
                              } else {
                                setHomeColIdx(idx);
                              }
                            }}
                          />
                        );
                      })}
                </div>
              )}

              {/* Bottom Vertical Indicator (▼ Abaixo) */}
              <div className="flex min-h-6 items-center justify-center">
                {nextHomeRow && (
                  <button
                    type="button"
                    onClick={() => {
                      setHomeRowDir('down');
                      setHomeRowIdx(safeHomeRowIdx + 1);
                      setHomeColIdx(0);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#4C82FF]/35 bg-[#4C82FF]/10 px-4 py-0.5 text-[11px] font-bold text-[#CFE0FF] transition hover:bg-[#4C82FF]/20"
                  >
                    <ChevronDown className="h-3.5 w-3.5 animate-bounce text-[#4C82FF]" />
                    Abaixo (↓): {nextHomeRow.label}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= LIBRARY TAB (LT / RT filters + PC-grade Full-Bleed Poster Grid) ================= */}
        {activeTab === 'library' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
              <TriggerBar
                items={LIBRARY_FILTERS}
                activeIdx={libFilterIdx}
                onSelect={(idx) => {
                  setLibFilterIdx(idx);
                  setGridIdx(0);
                }}
              />
              <span className="text-xs font-semibold tabular-nums text-[#94A0B8]">
                {libraryGames.length} jogos · <strong className="text-white">A</strong> Jogar ·{' '}
                <strong className="text-white">Y</strong> Detalhes ·{' '}
                <strong className="text-white">X</strong> Favoritar
              </span>
            </div>

            <div className="-mx-2 grid flex-1 auto-rows-max content-start grid-cols-2 gap-5 overflow-y-auto px-2 pb-10 pt-3 sm:grid-cols-3 md:grid-cols-5">
              {libraryGames.map((game, idx) => {
                const focused = idx === safeGridIdx;
                return (
                  <ConsoleGamePosterCard
                    key={game.id}
                    game={game}
                    focused={focused}
                    buttonRef={(el) => {
                      itemRefs.current[`library:${idx}`] = el;
                    }}
                    onSelect={() => {
                      if (focused) {
                        if (game.is_installed) launchMutation.mutate(game.id);
                        else setDetailGameId(game.id);
                      } else {
                        setGridIdx(idx);
                      }
                    }}
                  />
                );
              })}
            </div>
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
                  <span className="tabular-nums text-[#94A0B8]">
                    {achOverviewQuery.data.games_with_achievements} jogos
                  </span>
                </div>
              )}
            </div>

            <div className="-mx-2 grid flex-1 auto-rows-max content-start grid-cols-2 gap-5 overflow-y-auto px-2 pb-10 pt-3 sm:grid-cols-3 md:grid-cols-5">
              {achGames.map((g, idx) => {
                const focused = idx === safeGridIdx;
                const pct =
                  g.total_count > 0 ? Math.round((g.unlocked_count / g.total_count) * 100) : 0;
                return (
                  <button
                    key={g.game_id}
                    ref={(el) => {
                      itemRefs.current[`achievements:${idx}`] = el;
                    }}
                    type="button"
                    onClick={() => setDetailGameId(g.game_id)}
                    className={`flex flex-col justify-between overflow-hidden rounded-2xl border p-4 text-left transition-all duration-200 ${
                      focused
                        ? '-translate-y-1.5 scale-[1.04] border-[#F5B749] bg-gradient-to-b from-[#231D12] to-[#13151E] ring-2 ring-[#F5B749]/85 shadow-[0_12px_36px_rgba(245,183,73,0.3)] z-10'
                        : 'border-[#232B3D] bg-[#11151E] opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[#F5B749]/35 bg-[#F5B749]/15 text-[#F5B749]">
                          <Trophy className="h-4 w-4" />
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-xs font-extrabold tabular-nums ${
                            pct >= 100
                              ? 'bg-[#2FD187]/20 text-[#2FD187]'
                              : 'bg-[#F5B749]/15 text-[#FDE68A]'
                          }`}
                        >
                          {pct}%
                        </span>
                      </div>
                      <p className="mt-3 line-clamp-2 text-xs font-bold leading-snug text-white">
                        {g.canonical_title}
                      </p>
                      <p className="mt-1 text-[11px] font-semibold tabular-nums text-[#94A0B8]">
                        {g.unlocked_count} de {g.total_count} conquistas
                      </p>
                    </div>
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2436]">
                      <div
                        className={`h-full rounded-full ${
                          pct >= 100
                            ? 'bg-[#2FD187]'
                            : 'bg-gradient-to-r from-[#F5B749] to-[#FDE68A]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= STATISTICS & REPLAY TAB (4 Complete Sub-Views via LT / RT) ================= */}
        {activeTab === 'statistics' && statsQuery.data && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <TriggerBar
                items={STATS_SUBTABS}
                activeIdx={statsSubIdx}
                onSelect={(idx) => {
                  setStatsSubIdx(idx);
                  setGridIdx(0);
                }}
              />
            </div>

            {statsSubTab === 'overview' && (
              <div className="flex-1 space-y-5 overflow-y-auto pb-8">
                {/* 4 Big KPIs */}
                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  <div className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-5">
                    <Clock className="h-5 w-5 text-[#4C82FF]" />
                    <p className="mt-3 text-2xl font-extrabold tabular-nums text-white">
                      {formatPlaytime(statsQuery.data.total_playtime_seconds)}
                    </p>
                    <p className="mt-0.5 text-xs text-[#94A0B8]">
                      Tempo total ({statsQuery.data.total_sessions_count} sessões)
                    </p>
                  </div>
                  <div className="rounded-2xl border border-[#2FD187]/35 bg-[#0E1C16] p-5">
                    <Flame className="h-5 w-5 text-[#2FD187]" />
                    <p className="mt-3 text-2xl font-extrabold tabular-nums text-[#7BE9B5]">
                      {formatPlaytime(statsQuery.data.weekly_total_seconds ?? 0)}
                    </p>
                    <p className="mt-0.5 text-xs text-[#94A0B8]">
                      Últimos 7 dias ({statsQuery.data.weekly_sessions_count ?? 0} sessões)
                    </p>
                  </div>
                  <div className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-5">
                    <Gamepad2 className="h-5 w-5 text-[#4C82FF]" />
                    <p className="mt-3 text-2xl font-extrabold tabular-nums text-white">
                      {statsQuery.data.total_owned_games.toLocaleString('pt-BR')}
                    </p>
                    <p className="mt-0.5 text-xs text-[#94A0B8]">
                      Jogos ({statsQuery.data.installed_games} instalados ·{' '}
                      {statsQuery.data.played_games_count} jogados)
                    </p>
                  </div>
                  <div className="rounded-2xl border border-[#F5B749]/35 bg-[#1B1710] p-5">
                    <Trophy className="h-5 w-5 text-[#F5B749]" />
                    <p className="mt-3 text-2xl font-extrabold tabular-nums text-[#FDE68A]">
                      {statsQuery.data.unlocked_achievements.toLocaleString('pt-BR')}
                    </p>
                    <p className="mt-0.5 text-xs text-[#94A0B8]">
                      Conquistas ({statsQuery.data.perfect_games_count} jogos 100%)
                    </p>
                  </div>
                </div>

                {/* Weekly Top Games + Backlog Breakdown */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <div className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-5">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Flame className="h-4 w-4 text-[#2FD187]" />
                      Mais jogados da semana (Últimos 7 dias)
                    </h3>
                    {(statsQuery.data.weekly_top_games ?? []).length === 0 ? (
                      <p className="mt-4 text-xs text-[#94A0B8]">
                        Nenhuma sessão registrada nos últimos 7 dias.
                      </p>
                    ) : (
                      <div className="mt-4 space-y-2.5">
                        {(statsQuery.data.weekly_top_games ?? []).slice(0, 5).map((g, idx) => (
                          <div
                            key={g.game_id}
                            className="flex items-center justify-between rounded-xl border border-[#232B3D] bg-[#0D1017] px-4 py-2.5"
                          >
                            <span className="truncate text-xs font-bold text-white">
                              <span className="mr-2 text-[#2FD187]">#{idx + 1}</span>
                              {g.canonical_title}
                            </span>
                            <span className="shrink-0 text-xs font-extrabold tabular-nums text-[#CFE0FF]">
                              {formatPlaytime(g.weekly_playtime_seconds)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-5">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Award className="h-4 w-4 text-[#4C82FF]" />
                      Distribuição do Backlog
                    </h3>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                      {statsQuery.data.backlog_breakdown.map((b) => {
                        const meta = BACKLOG_DISPLAY[b.status] ?? {
                          label: b.status,
                          color: '#94A0B8',
                        };
                        return (
                          <div
                            key={b.status}
                            className="flex items-center justify-between rounded-xl border border-[#232B3D] bg-[#0D1017] px-4 py-3"
                          >
                            <span className="flex items-center gap-2 text-xs font-semibold text-[#CBD5E8]">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: meta.color }}
                              />
                              {meta.label}
                            </span>
                            <span className="text-sm font-extrabold tabular-nums text-white">
                              {b.count}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {statsSubTab === 'hall' && (
              <div className="-mx-2 grid flex-1 auto-rows-max content-start grid-cols-2 gap-5 overflow-y-auto px-2 pb-10 pt-3 sm:grid-cols-3 md:grid-cols-5">
                {hallGames.map((g, idx) => {
                  const focused = idx === safeGridIdx;
                  const syntheticCard: GameCardSummary = {
                    id: g.game_id,
                    canonical_title: g.canonical_title,
                    sort_title: g.canonical_title.toLowerCase(),
                    game_kind: 'launcher_dependent',
                    backlog_status: 'playing',
                    is_favorite: false,
                    is_pinned: false,
                    is_hidden: false,
                    primary_provider_id: g.primary_provider_id,
                    provider_ids: g.primary_provider_id ? [g.primary_provider_id] : [],
                    is_installed: false,
                    install_state: 'uninstalled',
                    size_bytes: null,
                    volume_root: null,
                    cover_cache_path: g.cover_cache_path,
                    banner_cache_path: null,
                    logo_cache_path: null,
                    icon_cache_path: null,
                    total_playtime_seconds: g.total_playtime_seconds,
                    last_played_at: null,
                  };
                  return (
                    <ConsoleGamePosterCard
                      key={g.game_id}
                      game={syntheticCard}
                      focused={focused}
                      rankBadge={idx + 1}
                      accentColor={idx < 3 ? 'gold' : 'blue'}
                      buttonRef={(el) => {
                        itemRefs.current[`statistics:${idx}`] = el;
                      }}
                      onSelect={() => setDetailGameId(g.game_id)}
                    />
                  );
                })}
              </div>
            )}

            {statsSubTab === 'platforms' && (
              <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto pb-8 lg:grid-cols-2">
                <div className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-5">
                  <h3 className="text-sm font-bold text-white">Horas e Jogos por Plataforma</h3>
                  <div className="mt-4 space-y-3">
                    {statsQuery.data.platform_breakdown.slice(0, 8).map((p) => {
                      const maxSec = Math.max(
                        1,
                        ...statsQuery.data.platform_breakdown.map((x) => x.playtime_seconds),
                      );
                      const pct = Math.max(6, Math.round((p.playtime_seconds / maxSec) * 100));
                      return (
                        <div key={p.provider_id}>
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-white">
                              {providerDisplayName(p.provider_id)}
                            </span>
                            <span className="tabular-nums text-[#94A0B8]">
                              {formatPlaytime(p.playtime_seconds)} · {p.games_count} jogos
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#1C2436]">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: PROVIDER_BAR_COLORS[p.provider_id] ?? '#4C82FF',
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-5">
                  <h3 className="text-sm font-bold text-white">Sessões Recentes</h3>
                  {statsQuery.data.recent_sessions.length === 0 ? (
                    <p className="mt-4 text-xs text-[#94A0B8]">
                      Nenhuma sessão recente registrada ainda.
                    </p>
                  ) : (
                    <div className="mt-4 space-y-2.5">
                      {statsQuery.data.recent_sessions.slice(0, 8).map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-[#232B3D] bg-[#0D1017] px-4 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-white">{s.game_title}</p>
                            <p className="text-[10px] text-[#94A0B8]">
                              {formatDateTimePtBr(s.started_at)}
                            </p>
                          </div>
                          <span className="shrink-0 text-xs font-bold tabular-nums text-[#7AA2FF]">
                            {formatPlaytime(s.duration_seconds)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {statsSubTab === 'replay' && (
              <div className="mx-auto my-auto w-full max-w-3xl rounded-3xl border border-[#4C82FF]/50 bg-gradient-to-br from-[#141E35] via-[#0E1320] to-[#0B1714] p-8 shadow-2xl">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#4C82FF]/20 px-3 py-1 text-xs font-bold text-[#CFE0FF]">
                  <Sparkles className="h-3.5 w-3.5" />
                  NEXUS Replay {new Date().getFullYear()}
                </span>
                <h2
                  className="mt-3 text-3xl font-extrabold text-white"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {statsQuery.data.perfect_games_count >= 15
                    ? 'Caçador de Platinas'
                    : 'Colecionador Multiplataforma'}
                </h2>
                <p className="mt-1 text-sm text-[#CBD5E8]">
                  {formatPlaytime(statsQuery.data.total_playtime_seconds)} jogadas em{' '}
                  {statsQuery.data.platform_breakdown.length} ecossistemas com{' '}
                  {statsQuery.data.unlocked_achievements.toLocaleString('pt-BR')} conquistas
                  desbloqueadas.
                </p>
                {hallGames[0] && (
                  <div className="mt-6 flex items-center justify-between rounded-2xl border border-white/10 bg-black/35 px-5 py-4">
                    <div>
                      <p className="text-[11px] font-bold uppercase text-[#F5B749]">Seu Jogo #1</p>
                      <p className="text-lg font-extrabold text-white">
                        {hallGames[0].canonical_title}
                      </p>
                    </div>
                    <span className="text-xl font-extrabold tabular-nums text-[#CFE0FF]">
                      {formatPlaytime(hallGames[0].total_playtime_seconds)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================= STORAGE TAB (Steam Segmented Space Bar + LT/RT Disks) ================= */}
        {activeTab === 'storage' && storageQuery.data && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <TriggerBar
                items={storageFilterItems}
                activeIdx={safeStorageVolIdx}
                onSelect={(idx) => {
                  setStorageVolIdx(idx);
                  setGridIdx(0);
                }}
              />
              <span className="text-xs font-bold tabular-nums text-[#CFE0FF]">
                Total em jogos: {formatBytes(storageQuery.data.total_size_bytes)} (
                {storageQuery.data.total_installed_games} instalados)
              </span>
            </div>

            {/* Segmented Steam-Style Bar per Volume */}
            <div className="mb-5 grid grid-cols-1 gap-4 md:grid-cols-3">
              {visibleVolumes.map((vol) => {
                const byProv = new Map<string, number>();
                for (const g of vol.games) {
                  byProv.set(g.provider_id, (byProv.get(g.provider_id) ?? 0) + (g.size_bytes ?? 0));
                }
                const segments = Array.from(byProv.entries())
                  .filter(([, bytes]) => bytes > 0)
                  .sort((a, b) => b[1] - a[1]);
                const totalBytes = Math.max(1, vol.total_size_bytes);

                return (
                  <div
                    key={vol.volume_root}
                    className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2 text-sm font-extrabold text-white">
                        <HardDrive className="h-4 w-4 text-[#4C82FF]" />
                        Unidade {vol.volume_root.replace(/\\+$/, '')}
                      </span>
                      <span className="text-sm font-extrabold tabular-nums text-[#4C82FF]">
                        {formatBytes(vol.total_size_bytes)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#94A0B8]">
                      {vol.installed_count} jogos instalados
                    </p>

                    {/* Segmented Color Bar */}
                    <div className="mt-3 flex h-3 w-full overflow-hidden rounded-full bg-[#1C2436]">
                      {segments.map(([prov, bytes]) => (
                        <div
                          key={prov}
                          title={`${providerDisplayName(prov)}: ${formatBytes(bytes)}`}
                          style={{
                            width: `${Math.max(3, (bytes / totalBytes) * 100)}%`,
                            backgroundColor: PROVIDER_BAR_COLORS[prov] ?? '#64748B',
                          }}
                        />
                      ))}
                    </div>

                    {/* Legend */}
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {segments.slice(0, 4).map(([prov, bytes]) => (
                        <span
                          key={prov}
                          className="inline-flex items-center gap-1 text-[10px] text-[#CBD5E8]"
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: PROVIDER_BAR_COLORS[prov] ?? '#64748B' }}
                          />
                          {providerDisplayName(prov)} ({formatBytes(bytes)})
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Focusable Games by Size */}
            <div className="flex-1 space-y-2.5 overflow-y-auto pb-8">
              {storageGames.map((g, idx) => {
                const focused = idx === safeGridIdx;
                const maxGameBytes = Math.max(1, storageGames[0]?.size_bytes ?? 1);
                const pct = Math.max(4, Math.round(((g.size_bytes ?? 0) / maxGameBytes) * 100));
                return (
                  <button
                    key={`${g.game_id}-${g.install_path}`}
                    ref={(el) => {
                      itemRefs.current[`storage:${idx}`] = el;
                    }}
                    type="button"
                    onClick={() => setDetailGameId(g.game_id)}
                    className={`block w-full rounded-2xl border px-5 py-3.5 text-left transition-all ${
                      focused
                        ? 'scale-[1.01] border-[#4C82FF] bg-[#181E2B] ring-2 ring-[#4C82FF] shadow-xl'
                        : 'border-[#232B3D] bg-[#11151E]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-white">{g.canonical_title}</p>
                        <p className="mt-0.5 truncate text-xs text-[#94A0B8]">
                          {providerDisplayName(g.provider_id)} · {g.install_path}
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-extrabold tabular-nums text-[#2FD187]">
                        {g.size_bytes ? formatBytes(g.size_bytes) : '—'}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2436]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: PROVIDER_BAR_COLORS[g.provider_id] ?? '#4C82FF',
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= WISHLIST TAB ================= */}
        {activeTab === 'wishlist' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
            <h2 className="mb-4 text-base font-bold text-white">
              Wishlist Local ({wishlistItems.length} itens)
            </h2>
            {wishlistItems.length === 0 ? (
              <p className="text-sm text-[#94A0B8]">
                Sua Wishlist está vazia. Adicione jogos na aba Wishlist do modo desktop.
              </p>
            ) : (
              <div className="flex-1 space-y-2.5 overflow-y-auto pb-8">
                {wishlistItems.map((item, idx) => {
                  const focused = idx === safeGridIdx;
                  return (
                    <div
                      key={item.id}
                      ref={(el) => {
                        itemRefs.current[`wishlist:${idx}`] = el;
                      }}
                      className={`flex items-center justify-between rounded-2xl border px-5 py-4 transition ${
                        focused
                          ? 'border-[#4C82FF] bg-[#181E2B] ring-2 ring-[#4C82FF]'
                          : 'border-[#232B3D] bg-[#11151E]'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-bold text-white">{item.title}</p>
                        <p className="text-xs text-[#94A0B8]">
                          {item.store_name ?? 'Qualquer loja'}
                          {item.target_price ? ` · Meta: ${item.target_price}` : ''}
                          {item.notes ? ` · ${item.notes}` : ''}
                        </p>
                      </div>
                      <span className="rounded-lg border border-[#232B3D] bg-[#0D1017] px-3 py-1 text-xs font-bold text-[#CFE0FF]">
                        Prioridade {item.priority}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= RETRO (EMULATORS & RECOMPS — TV-Grade Full Posters + LT/RT) ================= */}
        {activeTab === 'retro' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <TriggerBar
                items={RETRO_FILTERS}
                activeIdx={retroFilterIdx}
                onSelect={(idx) => {
                  setRetroFilterIdx(idx);
                  setGridIdx(0);
                }}
              />
              {focusedRetroGame && (
                <div className="flex items-center gap-3 rounded-xl border border-[#2FD187]/35 bg-[#10241A]/85 px-4 py-1.5 text-xs">
                  <span className="font-extrabold text-white">
                    {focusedRetroGame.canonical_title}
                  </span>
                  <span className="text-[#7BE9B5]">
                    {focusedRetroGame.system_name ??
                      providerDisplayName(focusedRetroGame.primary_provider_id)}
                  </span>
                  <span className="rounded bg-[#2FD187] px-2 py-0.5 text-[10px] font-extrabold text-[#07130D]">
                    A · Jogar
                  </span>
                </div>
              )}
            </div>

            <div className="-mx-2 grid flex-1 auto-rows-max content-start grid-cols-2 gap-5 overflow-y-auto px-2 pb-10 pt-3 sm:grid-cols-3 md:grid-cols-5">
              {retroGames.map((game, idx) => {
                const focused = idx === safeGridIdx;
                return (
                  <ConsoleGamePosterCard
                    key={game.id}
                    game={game}
                    focused={focused}
                    accentColor="emerald"
                    buttonRef={(el) => {
                      itemRefs.current[`retro:${idx}`] = el;
                    }}
                    onSelect={() => {
                      if (focused) launchMutation.mutate(game.id);
                      else setGridIdx(idx);
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* ================= SETTINGS TAB (Sleek 2-Column SteamOS / PS5 Redesign) ================= */}
        {activeTab === 'settings' && (
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-8 overflow-hidden px-10 py-7 lg:grid-cols-12">
            {/* Left: Focusable Settings List */}
            <div className="flex flex-col space-y-3 overflow-y-auto pb-8 pr-2 lg:col-span-7">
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
                        ? 'translate-x-1 border-[#4C82FF] bg-gradient-to-r from-[#19243D] to-[#131927] ring-2 ring-[#4C82FF]/80 shadow-xl'
                        : 'border-[#232B3D] bg-[#11151E]/90 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                          focused
                            ? 'border-[#4C82FF]/60 bg-[#4C82FF]/20 text-[#CFE0FF]'
                            : 'border-[#232B3D] bg-[#0D1017] text-[#94A0B8]'
                        }`}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <div>
                        <p className="text-sm font-bold text-white">{act.title}</p>
                        <p className="mt-0.5 text-xs text-[#94A0B8]">{act.subtitle}</p>
                      </div>
                    </div>

                    {act.toggle !== null ? (
                      <span
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                          act.toggle ? 'bg-[#2FD187]' : 'bg-[#2B354C]'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full bg-[#090B10] transition-transform ${
                            act.toggle ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-lg border border-[#4C82FF]/40 bg-[#4C82FF]/15 px-3 py-1 text-xs font-bold text-[#CFE0FF]">
                        {act.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Right: Live Visual Preview Panel */}
            <div className="hidden flex-col justify-between rounded-3xl border border-white/10 bg-gradient-to-b from-[#131927] to-[#0B0F17] p-7 lg:col-span-5 lg:flex">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4C82FF]/40 bg-[#4C82FF]/15 px-3 py-1 text-[11px] font-bold text-[#CFE0FF]">
                  Pré-visualização
                </span>
                <h3
                  className="mt-4 text-2xl font-extrabold text-white"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {focusedSetting.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#94A0B8]">
                  {focusedSetting.subtitle}
                </p>

                {focusedSetting.id === 'theme' && (
                  <div className="mt-6 space-y-2.5">
                    {THEME_PALETTES.map((t) => {
                      const active = t.id === themePalette;
                      return (
                        <div
                          key={t.id}
                          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 ${
                            active
                              ? 'border-[#4C82FF] bg-[#1B263F]'
                              : 'border-[#232B3D] bg-[#0D1017]/80 opacity-70'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div className="flex items-center gap-1">
                              <span
                                className="h-4 w-4 rounded-full border border-white/20"
                                style={{ backgroundColor: t.canvas }}
                              />
                              <span
                                className="h-4 w-4 rounded-full border border-white/20"
                                style={{ backgroundColor: t.surface }}
                              />
                              <span
                                className="h-4 w-4 rounded-full border border-white/25"
                                style={{ backgroundColor: t.accent }}
                              />
                            </div>
                            <span className="text-xs font-bold text-white">{t.name}</span>
                          </div>
                          {active && <CheckCircle2 className="h-4 w-4 text-[#2FD187]" />}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#090B10]/75 p-4 text-xs text-[#94A0B8]">
                Pressione <strong className="text-white">A / Enter</strong> para aplicar ou alternar
                a opção selecionada. Todas as preferências são salvas automaticamente no SQLite.
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Controller Legend Bar */}
      <footer className="relative z-10 flex items-center justify-between border-t border-white/10 bg-[#090B10]/90 px-10 py-2.5 text-[11px] text-[#94A0B8] backdrop-blur-xl">
        <div className="flex flex-wrap items-center gap-5">
          <span>
            <strong className="text-white">LB / RB</strong>: Abas
          </span>
          <span>
            <strong className="text-[#CFE0FF]">LT / RT</strong>: Filtros / Sub-abas
          </span>
          <span>
            <strong className="text-white">D-Pad / Analógico</strong>: Navegar
          </span>
          <span>
            <strong className="text-[#2FD187]">A</strong>: Jogar / Confirmar
          </span>
          <span>
            <strong className="text-[#4C82FF]">Y</strong>: Detalhes
          </span>
          <span>
            <strong className="text-[#F5B749]">X</strong>: Favoritar
          </span>
          <span>
            <strong className="text-[#F05D6C]">B</strong>: Voltar
          </span>
        </div>

        {toast && (
          <span className="rounded-lg border border-[#4C82FF]/50 bg-[#141E35] px-3 py-1 font-semibold text-[#CFE0FF]">
            {toast}
          </span>
        )}
      </footer>

      {/* Console Randomizer Overlay (Start) */}
      {randomizerGame && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-6 backdrop-blur-md">
          <div className="w-full max-w-lg rounded-3xl border border-[#4C82FF]/60 bg-[#11151E] p-7 text-center shadow-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#4C82FF]/20 px-3 py-1 text-xs font-bold text-[#CFE0FF]">
              <Dices className="h-3.5 w-3.5" />O que jogar agora?
            </span>
            <div className="mx-auto mt-5 aspect-[2/3] w-44 overflow-hidden rounded-xl border border-white/15 bg-[#090B10]">
              <GameArtwork
                gameId={randomizerGame.id}
                title={randomizerGame.canonical_title}
                providerId={randomizerGame.primary_provider_id}
                hasArtwork={Boolean(randomizerGame.cover_cache_path)}
                artworkPath={randomizerGame.cover_cache_path}
                kind="cover"
                fit="cover"
              />
            </div>
            <h3 className="mt-4 text-xl font-extrabold text-white">
              {randomizerGame.canonical_title}
            </h3>
            <p className="mt-1 text-xs text-[#94A0B8]">
              {providerDisplayName(randomizerGame.primary_provider_id)}
              {randomizerGame.total_playtime_seconds > 0
                ? ` · ${formatPlaytime(randomizerGame.total_playtime_seconds)}`
                : ' · Ainda não jogado'}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  launchMutation.mutate(randomizerGame.id);
                  setRandomizerGame(null);
                }}
                className="rounded-xl bg-[#2FD187] px-5 py-2.5 text-xs font-extrabold text-[#07130D]"
              >
                Jogar Agora (A)
              </button>
              <button
                type="button"
                onClick={pickRandomInstalled}
                className="rounded-xl border border-[#4C82FF] bg-[#4C82FF]/20 px-4 py-2.5 text-xs font-bold text-white"
              >
                Sortear Outro (X)
              </button>
              <button
                type="button"
                onClick={() => setRandomizerGame(null)}
                className="rounded-xl border border-[#232B3D] bg-[#0D1017] px-4 py-2.5 text-xs font-semibold text-[#94A0B8]"
              >
                Fechar (B)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Console Game Detail Overlay (Y) */}
      {detailGameId && (
        <ConsoleGameDetailOverlay
          gameId={detailGameId}
          onClose={() => setDetailGameId(null)}
          onNotify={(msg) => setToast(msg)}
        />
      )}
    </div>
  );
}
