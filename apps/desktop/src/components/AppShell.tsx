import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bookmark,
  CheckCircle2,
  Compass,
  FolderGit2,
  Gamepad2,
  HardDrive,
  Home,
  Library,
  MonitorPlay,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Settings,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';

import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import { GameArtwork } from './GameArtwork';
import { ManualGameModal } from './ManualGameModal';

interface AppShellProps {
  children: ReactNode;
}

const PRIMARY_NAV_ITEMS = [
  { to: '/', label: 'Início', icon: Home },
  { to: '/library', label: 'Biblioteca', icon: Library },
  { to: '/installed', label: 'Instalados', icon: CheckCircle2 },
  { to: '/achievements', label: 'Conquistas', icon: Trophy },
  { to: '/statistics', label: 'Estatísticas', icon: BarChart3 },
  { to: '/replay', label: 'N.o.e.L Replay', icon: Sparkles },
  { to: '/storage', label: 'Armazenamento', icon: HardDrive },
  { to: '/wishlist', label: 'Wishlist', icon: Bookmark },
];

const SPECIALIZED_NAV_ITEMS = [
  { to: '/recomps', label: 'Recomps', icon: Rocket },
  { to: '/classics', label: 'Classics', icon: Gamepad2 },
  { to: '/hydra', label: 'Hydra', icon: FolderGit2 },
  { to: '/gamewave', label: 'GameWave', icon: Compass },
];

const SYSTEM_NAV_ITEMS = [
  { to: '/integrations', label: 'Integrações', icon: Plug },
  { to: '/settings', label: 'Configurações', icon: Settings },
];

export function AppShell({ children }: AppShellProps) {
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const search = useUiStore((s) => s.search);
  const setSearch = useUiStore((s) => s.setSearch);
  const setManualModalOpen = useUiStore((s) => s.setManualModalOpen);
  const isDiscovering = useUiStore((s) => s.isDiscovering);
  const discoveryMessage = useUiStore((s) => s.discoveryMessage);
  const setDiscovering = useUiStore((s) => s.setDiscovering);
  const batchArtworkProgress = useUiStore((s) => s.batchArtworkProgress);
  const achievementSyncProgress = useUiStore((s) => s.achievementSyncProgress);
  const lastLaunchStatus = useUiStore((s) => s.lastLaunchStatus);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);
  const activeSession = useUiStore((s) => s.activeSession);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (location.pathname !== '/library' && location.pathname !== '/installed') {
          navigate('/library');
        }
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [location.pathname, navigate]);

  const pinnedGamesQuery = useQuery({
    queryKey: ['games', 'pinned-topbar'],
    queryFn: () =>
      nexusApi.listGames({
        search: null,
        provider_id: null,
        installed_only: false,
        favorites_only: false,
        pinned_only: true,
        include_hidden: false,
        volume_root: null,
        backlog_status: null,
        sort: 'recent_played',
      }),
    staleTime: 60_000,
  });

  const pinnedGames = useMemo(
    () => (pinnedGamesQuery.data ?? []).slice(0, 6),
    [pinnedGamesQuery.data],
  );

  const quickLaunchPinnedMutation = useMutation({
    mutationFn: (gameId: string) => nexusApi.launchGame(gameId),
    onSuccess: (status) => {
      setLaunchStatus(status);
    },
  });

  const unpinGameMutation = useMutation({
    mutationFn: (gameId: string) => nexusApi.updateGameUserData(gameId, { is_pinned: false }),
    onSuccess: (_data, gameId) => {
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['game-detail', gameId] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const rescanMutation = useMutation({
    mutationFn: () => {
      setDiscovering(true);
      return nexusApi.runDiscovery();
    },
    onSettled: () => {
      setDiscovering(false);
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      void queryClient.invalidateQueries({ queryKey: ['volumes'] });
      void queryClient.invalidateQueries({ queryKey: ['storage'] });
      void queryClient.invalidateQueries({ queryKey: ['diagnostics'] });
      void queryClient.invalidateQueries({ queryKey: ['import-conflicts'] });
    },
  });

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas text-ink-primary">
      <aside
        aria-label="Navegação principal"
        className={`flex shrink-0 flex-col border-r border-subtle-border bg-surface/95 backdrop-blur-xl transition-[width] duration-150 ${
          sidebarCollapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-subtle-border px-3">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 pl-1">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-accent/35 bg-accent/15 text-sm font-extrabold text-accent">
                N
              </div>
              <span
                className="text-sm font-extrabold tracking-tight text-ink-primary"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                N.o.e.L
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
            className="rounded-lg p-1.5 text-ink-secondary transition-colors hover:bg-elevated hover:text-ink-primary"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto p-2.5">
          <div className="space-y-1">
            {PRIMARY_NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                title={sidebarCollapsed ? label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl border px-3 py-2 text-sm font-medium transition-all ${
                    isActive
                      ? 'border-accent/35 bg-accent/15 text-ink-primary shadow-sm'
                      : 'border-transparent text-ink-secondary hover:bg-elevated/80 hover:text-ink-primary'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{label}</span>}
              </NavLink>
            ))}
          </div>

          <div className="space-y-1 border-t border-subtle-border pt-3">
            {!sidebarCollapsed && (
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-ink-secondary/70">
                Especializados
              </div>
            )}
            {SPECIALIZED_NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                title={sidebarCollapsed ? label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl border px-3 py-2 text-sm font-medium transition-all ${
                    isActive
                      ? 'border-accent/35 bg-accent/15 text-ink-primary shadow-sm'
                      : 'border-transparent text-ink-secondary hover:bg-elevated/80 hover:text-ink-primary'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{label}</span>}
              </NavLink>
            ))}
          </div>

          <div className="space-y-1 border-t border-subtle-border pt-3">
            {SYSTEM_NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                title={sidebarCollapsed ? label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl border px-3 py-2 text-sm font-medium transition-all ${
                    isActive
                      ? 'border-accent/35 bg-accent/15 text-ink-primary shadow-sm'
                      : 'border-transparent text-ink-secondary hover:bg-elevated/80 hover:text-ink-primary'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{label}</span>}
              </NavLink>
            ))}
          </div>
        </nav>

        {!sidebarCollapsed && (
          <div className="border-t border-subtle-border p-3 text-[11px] leading-tight text-ink-secondary/75">
            <span className="font-semibold text-ink-primary">N.o.e.L</span>
            <span className="mt-0.5 block text-[10px]">
              Núcleo Organizado de Entretenimento Local
            </span>
          </div>
        )}
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-subtle-border bg-surface/85 px-5 backdrop-blur-xl">
          <search className="relative flex max-w-md flex-1 items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-ink-secondary/70" />
            <input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (location.pathname !== '/library' && location.pathname !== '/installed') {
                  navigate('/library');
                }
              }}
              placeholder="Buscar na biblioteca... (Ctrl+K)"
              aria-label="Buscar jogos na biblioteca"
              className="w-full rounded-xl border border-subtle-border bg-canvas/90 py-1.5 pl-9 pr-3 text-sm text-ink-primary placeholder:text-ink-secondary/60 transition-colors focus:border-accent focus:outline-none"
            />
          </search>

          {pinnedGames.length > 0 && (
            <nav
              aria-label="Jogos fixados na barra superior"
              className="hidden min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex"
            >
              <Pin className="h-3.5 w-3.5 shrink-0 text-accent/80" />
              {pinnedGames.map((game) => (
                <div
                  key={game.id}
                  className="group/pin flex shrink-0 items-center gap-1.5 rounded-xl border border-subtle-border bg-elevated/80 py-1 pl-1.5 pr-1.5 transition-colors hover:border-accent/60"
                >
                  <button
                    type="button"
                    onClick={() => navigate(`/game/${game.id}`)}
                    title={`Abrir ${game.canonical_title}`}
                    className="flex items-center gap-1.5 text-left"
                  >
                    <div className="h-5 w-5 shrink-0 overflow-hidden rounded bg-canvas">
                      <GameArtwork
                        gameId={game.id}
                        title={game.canonical_title}
                        providerId={game.primary_provider_id}
                        hasArtwork={Boolean(game.icon_cache_path || game.cover_cache_path)}
                        artworkPath={game.icon_cache_path ?? game.cover_cache_path}
                        kind={game.icon_cache_path ? 'icon' : 'cover'}
                        className={`h-full w-full ${game.icon_cache_path ? 'object-contain p-0.5' : 'object-cover'}`}
                      />
                    </div>
                    <span className="max-w-[110px] truncate text-[11px] font-medium text-ink-primary">
                      {game.canonical_title}
                    </span>
                  </button>
                  {game.is_installed && (
                    <button
                      type="button"
                      onClick={() => quickLaunchPinnedMutation.mutate(game.id)}
                      title={`Jogar ${game.canonical_title} agora`}
                      aria-label={`Jogar ${game.canonical_title}`}
                      className="rounded-md p-0.5 text-accent opacity-80 transition-opacity hover:bg-accent/15 hover:opacity-100"
                    >
                      <Play className="h-3 w-3 fill-current" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => unpinGameMutation.mutate(game.id)}
                    title={`Desafixar ${game.canonical_title}`}
                    aria-label={`Desafixar ${game.canonical_title}`}
                    className="rounded-md p-0.5 text-ink-secondary/60 opacity-0 transition-opacity hover:bg-canvas hover:text-ink-primary group-hover/pin:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </nav>
          )}

          <div className="flex items-center gap-2.5">
            {activeSession?.active && (
              <Link
                to={`/game/${activeSession.game_id}`}
                className="hidden items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:border-emerald-400 md:inline-flex"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                <span className="max-w-[180px] truncate">Jogando: {activeSession.game_title}</span>
              </Link>
            )}

            {isDiscovering && (
              <span
                role="status"
                aria-live="polite"
                className="hidden items-center gap-2 text-xs text-ink-secondary lg:inline-flex"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
                {discoveryMessage ?? 'Escaneando bibliotecas...'}
              </span>
            )}

            <button
              type="button"
              onClick={() => navigate('/console')}
              title="Abrir Modo Console (Big Picture com suporte a controle)"
              className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-elevated px-3 py-1.5 text-xs font-semibold text-ink-primary transition-colors hover:border-accent"
            >
              <MonitorPlay className="h-3.5 w-3.5 text-accent" />
              Modo Console
            </button>

            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-elevated px-3 py-1.5 text-xs font-medium text-ink-primary transition-colors hover:border-accent/60"
            >
              <Plus className="h-3.5 w-3.5" />
              Adicionar jogo
            </button>

            <button
              type="button"
              disabled={isDiscovering || rescanMutation.isPending}
              onClick={() => rescanMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-1.5 text-xs font-bold text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  isDiscovering || rescanMutation.isPending ? 'animate-spin' : ''
                }`}
              />
              Reescanear
            </button>
          </div>
        </header>

        {batchArtworkProgress && !batchArtworkProgress.done && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between border-b border-subtle-border bg-elevated/90 px-5 py-2 text-xs text-ink-primary"
          >
            <div className="flex items-center gap-3">
              <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
              <span>
                Buscando artes faltantes ({batchArtworkProgress.processed}/
                {batchArtworkProgress.total})
                {batchArtworkProgress.current_game_title
                  ? ` — ${batchArtworkProgress.current_game_title}`
                  : ''}
                {' · '}
                {batchArtworkProgress.updated} atualizados
              </span>
            </div>
            <button
              type="button"
              onClick={() => void nexusApi.cancelBatchArtwork()}
              className="inline-flex items-center gap-1 rounded-lg border border-subtle-border bg-canvas/70 px-2.5 py-1 text-[11px] text-ink-primary hover:border-status-danger"
            >
              <X className="h-3 w-3" />
              Cancelar
            </button>
          </div>
        )}

        {achievementSyncProgress && !achievementSyncProgress.done && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between border-b border-subtle-border bg-elevated/90 px-5 py-2 text-xs text-ink-primary"
          >
            <div className="flex items-center gap-3">
              <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
              <span>
                Sincronizando conquistas Steam ({achievementSyncProgress.processed}/
                {achievementSyncProgress.total})
                {achievementSyncProgress.current_game_title
                  ? ` — ${achievementSyncProgress.current_game_title}`
                  : ''}
                {' · '}
                {achievementSyncProgress.unlocked_found.toLocaleString('pt-BR')} desbloqueadas em{' '}
                {achievementSyncProgress.games_with_achievements} jogos
              </span>
            </div>
            <button
              type="button"
              onClick={() => void nexusApi.cancelAchievementSync()}
              className="inline-flex items-center gap-1 rounded-lg border border-subtle-border bg-canvas/70 px-2.5 py-1 text-[11px] text-ink-primary hover:border-status-danger"
            >
              <X className="h-3 w-3" />
              Cancelar
            </button>
          </div>
        )}

        {lastLaunchStatus && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between border-b border-subtle-border bg-elevated/90 px-5 py-2 text-xs text-ink-primary"
          >
            <span>{lastLaunchStatus.message}</span>
            <button
              type="button"
              onClick={() => setLaunchStatus(null)}
              className="text-ink-secondary hover:text-ink-primary"
            >
              Fechar
            </button>
          </div>
        )}

        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</main>
      </div>

      <ManualGameModal />
    </div>
  );
}
