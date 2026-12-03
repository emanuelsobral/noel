import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bookmark,
  Clock,
  Dices,
  Gamepad2,
  HardDrive,
  Heart,
  Home,
  Info,
  Layers,
  Library,
  LogOut,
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

import { ConsoleGameDetailOverlay } from '../components/ConsoleGameDetailOverlay';
import { GameArtwork } from '../components/GameArtwork';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import { formatBytes, formatPlaytime, providerDisplayName } from '../lib/format';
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

const GRID_COLS = 5;

export function ConsoleModePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const themePalette = useUiStore((s) => s.themePalette);
  const setThemePalette = useUiStore((s) => s.setThemePalette);

  const [activeTab, setActiveTab] = useState<ConsoleTabId>('home');
  const [homeRowIdx, setHomeRowIdx] = useState(0);
  const [homeColIdx, setHomeColIdx] = useState(0);
  const [expandedFranchise, setExpandedFranchise] = useState<FranchiseShelf | null>(null);
  const [expandedSubIdx, setExpandedSubIdx] = useState(0);

  const [libFilterIdx, setLibFilterIdx] = useState(1); // default "Instalados" for fast console feel
  const [gridIdx, setGridIdx] = useState(0);
  const [settingsIdx, setSettingsIdx] = useState(0);

  const [detailGameId, setDetailGameId] = useState<string | null>(null);
  const [randomizerGame, setRandomizerGame] = useState<GameCardSummary | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  );

  const itemRefs = useRef<Record<string, HTMLElement | null>>({});

  // Queries (shared cache with PC mode!)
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

  const retroQuery = useQuery({
    queryKey: ['games', 'console-retro'],
    enabled: activeTab === 'retro',
    queryFn: () =>
      nexusApi.listGames({
        search: null,
        provider_id: null,
        provider_ids: ['classics', 'recomps'],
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

  // Settings preferences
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

  // Build Home rows (Franchises + Game Carousels)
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
        id: `franchise-${expandedFranchise.id}`,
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

  // Library / Retro / Achievements / Stats / Storage / Wishlist lists
  const libraryGames = (libraryQuery.data ?? []).slice(0, 120);
  const retroGames = retroQuery.data ?? [];
  const achGames = (achOverviewQuery.data?.by_game ?? []).slice(0, 60);
  const hallGames = statsQuery.data?.top_played_games ?? [];
  const storageGames = (storageQuery.data?.volumes ?? []).flatMap((v) => v.games).slice(0, 40);
  const wishlistItems = wishlistQuery.data ?? [];

  // Settings actions
  const trayCloseOn = (trayCloseQuery.data ?? 'false').trim().toLowerCase() === 'true';
  const trayLaunchOn = (trayLaunchQuery.data ?? 'false').trim().toLowerCase() === 'true';
  const hideMacOn = (hideMacQuery.data ?? 'true').trim().toLowerCase() !== 'false';
  const activeThemeDef = THEME_PALETTES.find((t) => t.id === themePalette) ?? THEME_PALETTES[0];

  const settingsActions = [
    {
      id: 'theme',
      title: `Tema de Cores: ${activeThemeDef.name}`,
      subtitle:
        'Aperte A para alternar entre os 5 temas ao vivo (Obsidian, Steam, Emerald, Crimson, OLED).',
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
      title: 'Minimizar para a bandeja ao fechar',
      subtitle: 'Mantém o NEXUS rodando silenciosamente na bandeja do Windows ao clicar no X.',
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
      title: 'Minimizar para a bandeja ao iniciar um jogo',
      subtitle: 'Oculta a janela ao jogar para foco total e menor uso de memória.',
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
      title: 'Ocultar AppIDs legados de Mac (Steam)',
      subtitle: 'Remove duplicatas exclusivas de macOS na Steam (GTA III/VC/SA, Civ IV, etc.).',
      badge: hideMacOn ? 'Ocultando' : 'Mostrando tudo',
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
      title: 'Reescanear Bibliotecas Agora',
      subtitle: 'Atualiza jogos instalados, discos, emuladores e recomps.',
      badge: rescanMutation.isPending ? 'Escaneando...' : 'Executar',
      run: () => rescanMutation.mutate(),
    },
    {
      id: 'exit',
      title: 'Voltar para o Modo Desktop (PC)',
      subtitle: 'Retorna à interface completa de desktop do NEXUS.',
      badge: 'Sair',
      run: () => navigate('/'),
    },
  ];

  // Auto-scroll focused element into view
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

  const activeGridLength = (() => {
    if (activeTab === 'library') return libraryGames.length;
    if (activeTab === 'retro') return retroGames.length;
    if (activeTab === 'achievements') return achGames.length;
    if (activeTab === 'statistics') return hallGames.length;
    if (activeTab === 'storage') return storageGames.length;
    if (activeTab === 'wishlist') return wishlistItems.length;
    return 0;
  })();

  const safeGridIdx = activeGridLength > 0 ? Math.min(gridIdx, activeGridLength - 1) : 0;

  // Rock-solid Gamepad + Keyboard Hook (disabled when Detail Overlay is open!)
  const { gamepadName } = useConsoleGamepad(
    {
      onPrevTab: () => {
        if (randomizerGame) return;
        switchTab(-1);
      },
      onNextTab: () => {
        if (randomizerGame) return;
        switchTab(1);
      },
      onMenu: () => {
        if (randomizerGame) {
          setRandomizerGame(null);
        } else {
          pickRandomInstalled();
        }
      },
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
          setHomeRowIdx((r) => {
            const next = Math.max(0, r - 1);
            setHomeColIdx(0);
            return next;
          });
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
          setHomeRowIdx((r) => {
            const next = Math.min(Math.max(0, homeRows.length - 1), r + 1);
            setHomeColIdx(0);
            return next;
          });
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
            if (focusedHomeGame.is_installed) {
              launchMutation.mutate(focusedHomeGame.id);
            } else {
              setDetailGameId(focusedHomeGame.id);
            }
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
        if (activeTab === 'statistics') {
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
        if (activeTab === 'home') {
          if (expandedFranchise && expandedFranchise.sub_series.length >= 2) {
            const totalSubs = expandedFranchise.sub_series.length + 1;
            setExpandedSubIdx((i) => (i + 1) % totalSubs);
            setHomeColIdx(0);
          } else if (focusedHomeGame) {
            toggleFavMutation.mutate({
              id: focusedHomeGame.id,
              next: !focusedHomeGame.is_favorite,
            });
          }
          return;
        }
        if (activeTab === 'library') {
          setLibFilterIdx((i) => (i + 1) % LIBRARY_FILTERS.length);
          setGridIdx(0);
        }
      },
      onActionY: () => {
        if (randomizerGame) {
          setDetailGameId(randomizerGame.id);
          setRandomizerGame(null);
          return;
        }
        if (activeTab === 'home' && focusedHomeGame) {
          setDetailGameId(focusedHomeGame.id);
        } else if (activeTab === 'library' && libraryGames[safeGridIdx]) {
          setDetailGameId(libraryGames[safeGridIdx].id);
        } else if (activeTab === 'retro' && retroGames[safeGridIdx]) {
          setDetailGameId(retroGames[safeGridIdx].id);
        }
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

  // Determine Hero backdrop game
  const heroGame = activeTab === 'home' ? focusedHomeGame : null;

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#06080D] text-[#EEF2FA] select-none">
      {/* Dynamic Ambient Backdrop on Home */}
      {heroGame && (heroGame.banner_cache_path || heroGame.cover_cache_path) && (
        <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          <div className="h-full w-full scale-105 opacity-30 blur-md transition-opacity duration-300">
            <GameArtwork
              gameId={heroGame.id}
              title={heroGame.canonical_title}
              providerId={heroGame.primary_provider_id}
              hasArtwork
              artworkPath={heroGame.banner_cache_path ?? heroGame.cover_cache_path}
              kind={heroGame.banner_cache_path ? 'banner' : 'cover'}
              fit="cover"
            />
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-[#06080D] via-[#06080D]/80 to-[#06080D]/55" />
        </div>
      )}

      {/* Top Console Navigation Bar (LB / RB) */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#090B10]/85 px-8 py-3.5 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-[#CBD5E8]">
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
                      ? 'bg-[#4C82FF] text-white shadow-md shadow-[#4C82FF]/25'
                      : 'text-[#94A0B8] hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-[#CBD5E8]">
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
            <div className="flex flex-1 flex-col justify-end px-10 pb-5">
              {focusedHomeFranchise ? (
                <div className="max-w-3xl">
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-[#4C82FF]/40 bg-[#4C82FF]/20 px-2.5 py-0.5 text-xs font-bold text-[#CFE0FF]">
                    <Layers className="h-3.5 w-3.5" />
                    Franquia · {focusedHomeFranchise.games_count} jogos
                  </span>
                  <h1
                    className="mt-2.5 text-4xl font-extrabold text-white md:text-5xl"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {focusedHomeFranchise.name}
                  </h1>
                  {focusedHomeFranchise.sub_series.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {focusedHomeFranchise.sub_series.map((sub) => (
                        <span
                          key={sub.name}
                          className="rounded-lg border border-white/15 bg-[#11151E]/80 px-3 py-1 text-xs font-semibold text-[#CBD5E8]"
                        >
                          {sub.name} · {sub.games.length}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedFranchise(focusedHomeFranchise);
                        setExpandedSubIdx(0);
                        setHomeRowIdx(0);
                        setHomeColIdx(0);
                      }}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#4C82FF] px-6 py-3 text-sm font-extrabold text-white shadow-lg"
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
                      <span className="rounded-md border border-white/15 bg-[#11151E]/80 px-2.5 py-0.5 font-bold tabular-nums text-white">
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
                    className="mt-2.5 text-4xl font-extrabold text-white md:text-5xl"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {focusedHomeGame.canonical_title}
                  </h1>
                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        focusedHomeGame.is_installed
                          ? launchMutation.mutate(focusedHomeGame.id)
                          : setDetailGameId(focusedHomeGame.id)
                      }
                      className="inline-flex items-center gap-2 rounded-xl bg-[#2FD187] px-6 py-3 text-sm font-extrabold text-[#07130D] shadow-lg"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {focusedHomeGame.is_installed ? 'JOGAR AGORA (A)' : 'ABRIR JOGO (A)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailGameId(focusedHomeGame.id)}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-[#11151E]/85 px-5 py-3 text-sm font-semibold text-white"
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
                      className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-[#11151E]/85 px-4 py-3 text-sm font-semibold text-[#CBD5E8]"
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

            {/* Bottom Carousel Area */}
            <div className="border-t border-white/10 bg-[#090B10]/85 px-10 pb-5 pt-4 backdrop-blur-xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {expandedFranchise ? (
                    <>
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
                      <span className="text-xs font-bold text-white">{expandedFranchise.name}</span>
                      {expandedFranchise.sub_series.length >= 2 && (
                        <span className="rounded-lg border border-[#4C82FF]/40 bg-[#4C82FF]/15 px-2.5 py-1 text-xs font-semibold text-[#CFE0FF]">
                          Sub-série (X):{' '}
                          {expandedSubIdx === 0
                            ? 'Todos'
                            : expandedFranchise.sub_series[expandedSubIdx - 1]?.name}
                        </span>
                      )}
                    </>
                  ) : (
                    homeRows.map((r, idx) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setHomeRowIdx(idx);
                          setHomeColIdx(0);
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          idx === safeHomeRowIdx
                            ? 'bg-[#4C82FF] text-white'
                            : 'bg-[#11151E] text-[#94A0B8] hover:text-white'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))
                  )}
                </div>
                <span className="text-[11px] tabular-nums text-[#6E7C99]">
                  {activeHomeLen > 0 ? `${safeHomeColIdx + 1} / ${activeHomeLen}` : ''}
                </span>
              </div>

              {activeHomeRow && (
                <div className="mt-3 flex gap-4 overflow-x-auto pb-2 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {activeHomeRow.kind === 'franchises'
                    ? activeHomeRow.shelves.map((shelf, idx) => {
                        const focused = idx === safeHomeColIdx;
                        const lead = shelf.games[0];
                        return (
                          <button
                            key={shelf.id}
                            ref={(el) => {
                              itemRefs.current[`home:${safeHomeRowIdx}:${idx}`] = el;
                            }}
                            type="button"
                            onClick={() => {
                              if (focused) {
                                setExpandedFranchise(shelf);
                                setExpandedSubIdx(0);
                                setHomeRowIdx(0);
                                setHomeColIdx(0);
                              } else {
                                setHomeColIdx(idx);
                              }
                            }}
                            className={`relative w-56 shrink-0 overflow-hidden rounded-xl border p-3.5 text-left transition-all ${
                              focused
                                ? '-translate-y-1 scale-[1.03] border-[#4C82FF] bg-[#181E2B] ring-2 ring-[#4C82FF] shadow-xl'
                                : 'border-[#232B3D] bg-[#11151E] opacity-80 hover:opacity-100'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#0D1017]">
                                {lead && (
                                  <GameArtwork
                                    gameId={lead.id}
                                    title={lead.canonical_title}
                                    providerId={lead.primary_provider_id}
                                    hasArtwork={Boolean(lead.cover_cache_path)}
                                    artworkPath={lead.cover_cache_path}
                                    kind="cover"
                                    fit="contain"
                                  />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-bold text-white">
                                  {shelf.name}
                                </p>
                                <p className="mt-0.5 text-xs text-[#94A0B8]">
                                  {shelf.games_count} jogos ·{' '}
                                  {formatPlaytime(shelf.total_playtime_seconds)}
                                </p>
                                {shelf.sub_series.length > 0 && (
                                  <p className="mt-1 truncate text-[10px] text-[#7AA2FF]">
                                    {shelf.sub_series.map((s) => s.name).join(' · ')}
                                  </p>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })
                    : activeHomeRow.games.map((game, idx) => {
                        const focused = idx === safeHomeColIdx;
                        return (
                          <button
                            key={game.id}
                            ref={(el) => {
                              itemRefs.current[`home:${safeHomeRowIdx}:${idx}`] = el;
                            }}
                            type="button"
                            onClick={() => {
                              if (focused) {
                                if (game.is_installed) launchMutation.mutate(game.id);
                                else setDetailGameId(game.id);
                              } else {
                                setHomeColIdx(idx);
                              }
                            }}
                            className={`relative w-36 shrink-0 overflow-hidden rounded-xl border text-left transition-all ${
                              focused
                                ? '-translate-y-1.5 scale-[1.04] border-[#4C82FF] bg-[#181E2B] ring-2 ring-[#4C82FF] shadow-xl'
                                : 'border-[#232B3D] bg-[#11151E] opacity-75 hover:opacity-100'
                            }`}
                          >
                            <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#0D1017]">
                              <GameArtwork
                                gameId={game.id}
                                title={game.canonical_title}
                                providerId={game.primary_provider_id}
                                hasArtwork={Boolean(game.cover_cache_path)}
                                artworkPath={game.cover_cache_path}
                                kind="cover"
                                fit="contain"
                              />
                              {game.release_year && (
                                <span className="absolute right-1.5 top-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white">
                                  {game.release_year}
                                </span>
                              )}
                            </div>
                            <div className="p-2">
                              <p className="truncate text-xs font-bold text-[#EEF2FA]">
                                {game.canonical_title}
                              </p>
                              <p className="truncate text-[10px] text-[#94A0B8]">
                                {providerDisplayName(game.primary_provider_id)}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= LIBRARY TAB ================= */}
        {activeTab === 'library' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
              <div className="flex flex-wrap items-center gap-2">
                {LIBRARY_FILTERS.map((f, idx) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setLibFilterIdx(idx);
                      setGridIdx(0);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      idx === libFilterIdx
                        ? 'bg-[#4C82FF] text-white'
                        : 'border border-[#232B3D] bg-[#11151E] text-[#94A0B8]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-[#94A0B8]">
                <strong className="text-white">X</strong>: Trocar filtro ·{' '}
                <strong className="text-white">A</strong>: Jogar ·{' '}
                <strong className="text-white">Y</strong>: Detalhes ({libraryGames.length} jogos)
              </span>
            </div>

            <div className="grid flex-1 grid-cols-2 gap-4 overflow-y-auto pb-8 pt-2 sm:grid-cols-3 md:grid-cols-5">
              {libraryGames.map((game, idx) => {
                const focused = idx === safeGridIdx;
                return (
                  <button
                    key={game.id}
                    ref={(el) => {
                      itemRefs.current[`library:${idx}`] = el;
                    }}
                    type="button"
                    onClick={() => {
                      if (focused) {
                        if (game.is_installed) launchMutation.mutate(game.id);
                        else setDetailGameId(game.id);
                      } else {
                        setGridIdx(idx);
                      }
                    }}
                    className={`flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                      focused
                        ? 'scale-[1.03] border-[#4C82FF] bg-[#181E2B] ring-2 ring-[#4C82FF] shadow-xl'
                        : 'border-[#232B3D] bg-[#11151E] opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#0D1017]">
                      <GameArtwork
                        gameId={game.id}
                        title={game.canonical_title}
                        providerId={game.primary_provider_id}
                        hasArtwork={Boolean(game.cover_cache_path)}
                        artworkPath={game.cover_cache_path}
                        kind="cover"
                        fit="contain"
                      />
                      {game.is_installed && (
                        <span className="absolute bottom-2 left-2 rounded bg-[#10241A]/90 px-1.5 py-0.5 text-[10px] font-bold text-[#2FD187]">
                          Instalado
                        </span>
                      )}
                    </div>
                    <div className="p-2.5">
                      <p className="truncate text-xs font-bold text-white">
                        {game.canonical_title}
                      </p>
                      <p className="mt-0.5 flex items-center justify-between text-[10px] text-[#94A0B8]">
                        <span>{providerDisplayName(game.primary_provider_id)}</span>
                        {game.total_playtime_seconds > 0 && (
                          <span className="tabular-nums">
                            {formatPlaytime(game.total_playtime_seconds)}
                          </span>
                        )}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= ACHIEVEMENTS TAB ================= */}
        {activeTab === 'achievements' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
            {achOverviewQuery.data && (
              <div className="mb-4 grid grid-cols-3 gap-4">
                <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
                  <p className="text-xs text-[#94A0B8]">Conquistas Desbloqueadas</p>
                  <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#F5B749]">
                    {achOverviewQuery.data.unlocked_achievements.toLocaleString('pt-BR')}
                  </p>
                </div>
                <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
                  <p className="text-xs text-[#94A0B8]">Jogos 100% Perfeitos</p>
                  <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#2FD187]">
                    {achOverviewQuery.data.perfect_games_count}
                  </p>
                </div>
                <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
                  <p className="text-xs text-[#94A0B8]">Jogos Rastreados</p>
                  <p className="mt-1 text-2xl font-extrabold tabular-nums text-white">
                    {achOverviewQuery.data.games_with_achievements}
                  </p>
                </div>
              </div>
            )}

            <div className="grid flex-1 grid-cols-2 gap-4 overflow-y-auto pb-8 pt-2 sm:grid-cols-3 md:grid-cols-5">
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
                    className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                      focused
                        ? 'scale-[1.03] border-[#F5B749] bg-[#1E1A12] ring-2 ring-[#F5B749] shadow-xl'
                        : 'border-[#232B3D] bg-[#11151E] opacity-85'
                    }`}
                  >
                    <div>
                      <p className="line-clamp-2 text-xs font-bold text-white">
                        {g.canonical_title}
                      </p>
                      <p className="mt-1 text-[11px] font-semibold tabular-nums text-[#F5B749]">
                        {g.unlocked_count}/{g.total_count} ({pct}%)
                      </p>
                    </div>
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2436]">
                      <div
                        className={`h-full rounded-full ${pct >= 100 ? 'bg-[#2FD187]' : 'bg-[#F5B749]'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= STATISTICS & REPLAY TAB ================= */}
        {activeTab === 'statistics' && statsQuery.data && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
            <div className="mb-4 grid grid-cols-2 gap-4 md:grid-cols-4">
              <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
                <p className="text-xs text-[#94A0B8]">Tempo Total</p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums text-white">
                  {formatPlaytime(statsQuery.data.total_playtime_seconds)}
                </p>
              </div>
              <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
                <p className="text-xs text-[#94A0B8]">Últimos 7 Dias</p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#2FD187]">
                  {formatPlaytime(statsQuery.data.weekly_total_seconds ?? 0)}
                </p>
              </div>
              <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
                <p className="text-xs text-[#94A0B8]">Biblioteca</p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#4C82FF]">
                  {statsQuery.data.total_owned_games.toLocaleString('pt-BR')} jogos
                </p>
              </div>
              <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
                <p className="flex items-center gap-1 text-xs text-[#94A0B8]">
                  <Sparkles className="h-3.5 w-3.5 text-[#F5B749]" />
                  Platinados 100%
                </p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums text-[#F5B749]">
                  {statsQuery.data.perfect_games_count}
                </p>
              </div>
            </div>

            <h2 className="mb-2 text-sm font-bold text-white">
              Hall da Fama — Top 10 Mais Jogados (A para Detalhes)
            </h2>
            <div className="grid flex-1 grid-cols-2 gap-4 overflow-y-auto pb-8 pt-2 sm:grid-cols-3 md:grid-cols-5">
              {hallGames.map((g, idx) => {
                const focused = idx === safeGridIdx;
                return (
                  <button
                    key={g.game_id}
                    ref={(el) => {
                      itemRefs.current[`statistics:${idx}`] = el;
                    }}
                    type="button"
                    onClick={() => setDetailGameId(g.game_id)}
                    className={`flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                      focused
                        ? 'scale-[1.03] border-[#4C82FF] bg-[#181E2B] ring-2 ring-[#4C82FF] shadow-xl'
                        : 'border-[#232B3D] bg-[#11151E] opacity-85'
                    }`}
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#0D1017]">
                      <GameArtwork
                        gameId={g.game_id}
                        title={g.canonical_title}
                        providerId={g.primary_provider_id}
                        hasArtwork={Boolean(g.cover_cache_path)}
                        artworkPath={g.cover_cache_path}
                        kind="cover"
                        fit="contain"
                      />
                      <span className="absolute left-2 top-2 rounded bg-black/80 px-2 py-0.5 text-xs font-extrabold text-[#F5B749]">
                        #{idx + 1}
                      </span>
                    </div>
                    <div className="p-2.5">
                      <p className="truncate text-xs font-bold text-white">{g.canonical_title}</p>
                      <p className="mt-0.5 text-[11px] font-semibold tabular-nums text-[#7AA2FF]">
                        {formatPlaytime(g.total_playtime_seconds)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= STORAGE TAB ================= */}
        {activeTab === 'storage' && storageQuery.data && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
            <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              {storageQuery.data.volumes.map((vol) => (
                <div
                  key={vol.volume_root}
                  className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4"
                >
                  <div className="flex items-center justify-between text-sm font-bold text-white">
                    <span>Unidade {vol.volume_root.replace(/\\+$/, '')}</span>
                    <span className="tabular-nums text-[#4C82FF]">
                      {formatBytes(vol.total_size_bytes)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#94A0B8]">
                    {vol.installed_count} jogos instalados
                  </p>
                </div>
              ))}
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto pb-8">
              {storageGames.map((g, idx) => {
                const focused = idx === safeGridIdx;
                return (
                  <button
                    key={`${g.game_id}-${g.install_path}`}
                    ref={(el) => {
                      itemRefs.current[`storage:${idx}`] = el;
                    }}
                    type="button"
                    onClick={() => setDetailGameId(g.game_id)}
                    className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
                      focused
                        ? 'border-[#4C82FF] bg-[#181E2B] ring-2 ring-[#4C82FF]'
                        : 'border-[#232B3D] bg-[#11151E]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">{g.canonical_title}</p>
                      <p className="text-xs text-[#94A0B8]">
                        {providerDisplayName(g.provider_id)} · {g.install_path}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-bold tabular-nums text-[#2FD187]">
                      {g.size_bytes ? formatBytes(g.size_bytes) : '—'}
                    </span>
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
                      className={`flex items-center justify-between rounded-xl border px-5 py-3.5 transition ${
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
                      <span className="rounded-lg border border-[#232B3D] bg-[#0D1017] px-2.5 py-1 text-xs font-semibold text-[#CFE0FF]">
                        Prioridade {item.priority}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= RETRO (EMULATORS & RECOMPS) TAB ================= */}
        {activeTab === 'retro' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                Emuladores & Recomps ({retroGames.length} jogos prontos no controle)
              </h2>
              <span className="text-xs text-[#94A0B8]">
                <strong className="text-white">A</strong>: Lançar agora ·{' '}
                <strong className="text-white">Y</strong>: Detalhes
              </span>
            </div>

            <div className="grid flex-1 grid-cols-2 gap-4 overflow-y-auto pb-8 pt-2 sm:grid-cols-3 md:grid-cols-5">
              {retroGames.map((game, idx) => {
                const focused = idx === safeGridIdx;
                return (
                  <button
                    key={game.id}
                    ref={(el) => {
                      itemRefs.current[`retro:${idx}`] = el;
                    }}
                    type="button"
                    onClick={() => {
                      if (focused) launchMutation.mutate(game.id);
                      else setGridIdx(idx);
                    }}
                    className={`flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                      focused
                        ? 'scale-[1.03] border-[#2FD187] bg-[#15241D] ring-2 ring-[#2FD187] shadow-xl'
                        : 'border-[#232B3D] bg-[#11151E] opacity-85'
                    }`}
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#0D1017]">
                      <GameArtwork
                        gameId={game.id}
                        title={game.canonical_title}
                        providerId={game.primary_provider_id}
                        hasArtwork={Boolean(game.cover_cache_path)}
                        artworkPath={game.cover_cache_path}
                        kind="cover"
                        fit="contain"
                      />
                      <span className="absolute left-2 top-2 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-[#7BE9B5]">
                        {game.system_name ?? providerDisplayName(game.primary_provider_id)}
                      </span>
                    </div>
                    <div className="p-2.5">
                      <p className="truncate text-xs font-bold text-white">
                        {game.canonical_title}
                      </p>
                      <p className="mt-0.5 truncate text-[10px] text-[#94A0B8]">
                        {game.emulator_name ?? providerDisplayName(game.primary_provider_id)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= SETTINGS TAB ================= */}
        {activeTab === 'settings' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-10 py-6">
            <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-white">
              <Palette className="h-5 w-5 text-[#4C82FF]" />
              Configurações Rápidas do Modo Console
            </h2>
            <div className="mx-auto w-full max-w-3xl space-y-3 overflow-y-auto pb-8">
              {settingsActions.map((act, idx) => {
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
                    className={`flex w-full items-center justify-between gap-4 rounded-2xl border px-5 py-4 text-left transition-all ${
                      focused
                        ? 'scale-[1.01] border-[#4C82FF] bg-[#181E2B] ring-2 ring-[#4C82FF] shadow-xl'
                        : 'border-[#232B3D] bg-[#11151E]'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-bold text-white">{act.title}</p>
                      <p className="mt-0.5 text-xs text-[#94A0B8]">{act.subtitle}</p>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#4C82FF]/40 bg-[#4C82FF]/15 px-3 py-1.5 text-xs font-bold text-[#CFE0FF]">
                      {act.id === 'rescan' && <RefreshCw className="h-3.5 w-3.5" />}
                      {act.badge}
                    </span>
                  </button>
                );
              })}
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
            <strong className="text-white">D-Pad / Analógico</strong>: Navegar (1 item por toque)
          </span>
          <span>
            <strong className="text-[#2FD187]">A / Enter</strong>: Jogar / Confirmar
          </span>
          <span>
            <strong className="text-[#4C82FF]">Y / I</strong>: Detalhes
          </span>
          <span>
            <strong className="text-[#F5B749]">X / F</strong>: Favoritar / Filtro
          </span>
          <span>
            <strong className="text-[#F05D6C]">B / Esc</strong>: Voltar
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
            <div className="mx-auto mt-5 aspect-[2/3] w-40 overflow-hidden rounded-xl border border-white/15 bg-[#090B10]">
              <GameArtwork
                gameId={randomizerGame.id}
                title={randomizerGame.canonical_title}
                providerId={randomizerGame.primary_provider_id}
                hasArtwork={Boolean(randomizerGame.cover_cache_path)}
                artworkPath={randomizerGame.cover_cache_path}
                kind="cover"
                fit="contain"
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
