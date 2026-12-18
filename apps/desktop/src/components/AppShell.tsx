import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Gamepad2, Pin, Play, Plus, RefreshCw, Settings, X } from 'lucide-react';
import { type ReactNode, useMemo, useRef } from 'react';
import { Link, NavLink, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { Notice } from '../components/Feedback';
import { NoelBrand } from '../components/NoelBrand';
import { usePageMotion } from '../components/usePageMotion';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import { DesktopNavigation } from './DesktopNavigation';
import { GameArtwork } from './GameArtwork';
import { SearchTrigger } from './GlobalSearch';
import { ManualGameModal } from './ManualGameModal';

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const setManualModalOpen = useUiStore((s) => s.setManualModalOpen);
  const isDiscovering = useUiStore((s) => s.isDiscovering);
  const discoveryMessage = useUiStore((s) => s.discoveryMessage);
  const setDiscovering = useUiStore((s) => s.setDiscovering);
  const batchArtworkProgress = useUiStore((s) => s.batchArtworkProgress);
  const achievementSyncProgress = useUiStore((s) => s.achievementSyncProgress);
  const lastLaunchStatus = useUiStore((s) => s.lastLaunchStatus);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);
  const activeSession = useUiStore((s) => s.activeSession);

  const location = useLocation();
  const main = useRef<HTMLElement>(null);
  const navigationType = useNavigationType();
  const rememberOrigin = usePageMotion(
    location.pathname,
    main,
    location.pathname.startsWith('/game/'),
    navigationType === 'POP',
  );
  const navigate = useNavigate();
  const queryClient = useQueryClient();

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
    <div className="noel-mode-entry flex h-screen w-screen overflow-hidden bg-canvas text-ink-primary">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="desktop-header">
          <Link to="/" className="desktop-brand" aria-label="N.o.e.L — Início">
            <NoelBrand />
          </Link>
          <DesktopNavigation />
          <SearchTrigger />
          <div className="desktop-actions">
            <button
              type="button"
              title="Adicionar jogo ou aplicativo"
              aria-label="Adicionar jogo ou aplicativo"
              onClick={() => setManualModalOpen(true)}
            >
              <Plus />
            </button>
            <Link to="/console" title="Modo Console" aria-label="Modo Console">
              <Gamepad2 />
            </Link>
            <button
              type="button"
              title="Buscar novos jogos"
              aria-label="Buscar novos jogos"
              disabled={isDiscovering || rescanMutation.isPending}
              onClick={() => rescanMutation.mutate()}
            >
              <RefreshCw
                className={
                  isDiscovering || rescanMutation.isPending ? 'motion-safe:animate-spin' : ''
                }
              />
            </button>
            <NavLink to="/settings" title="Configurações" aria-label="Configurações">
              <Settings />
            </NavLink>
          </div>
        </header>
        {(pinnedGames.length > 0 || activeSession?.active || isDiscovering) && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-subtle-border bg-surface px-5 py-1.5">
            {pinnedGames.length > 0 && (
              <nav
                aria-label="Jogos fixados na barra superior"
                className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden "
              >
                <Pin className="h-3.5 w-3.5 shrink-0 text-accent/80" />
                {pinnedGames.map((game) => (
                  <div
                    key={game.id}
                    className="flex shrink-0 items-center gap-1.5 rounded-xl border border-subtle-border bg-elevated/80 py-1 pl-1.5 pr-1.5 transition-colors hover:border-accent/60"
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
                      <span className="max-w-[110px] truncate text-sm font-medium text-ink-primary">
                        {game.canonical_title}
                      </span>
                    </button>
                    {game.is_installed && (
                      <button
                        type="button"
                        onClick={() => quickLaunchPinnedMutation.mutate(game.id)}
                        title={`Jogar ${game.canonical_title} agora`}
                        aria-label={`Jogar ${game.canonical_title}`}
                        className="rounded-md p-1.5 text-ink-primary transition-opacity hover:bg-accent/15 hover:opacity-100"
                      >
                        <Play className="h-3 w-3 fill-current" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => unpinGameMutation.mutate(game.id)}
                      title={`Desafixar ${game.canonical_title}`}
                      aria-label={`Desafixar ${game.canonical_title}`}
                      className="rounded-md p-1.5 text-ink-secondary transition-opacity hover:bg-canvas hover:text-ink-primary"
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
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:border-emerald-400 "
                >
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                  <span className="max-w-[22vw] truncate">Jogando: {activeSession.game_title}</span>
                </Link>
              )}

              {isDiscovering && (
                <span
                  role="status"
                  aria-live="polite"
                  className="inline-flex min-w-0 items-center gap-2 text-xs text-ink-secondary"
                >
                  <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
                  <span className="max-w-[28vw] truncate">
                    {discoveryMessage ?? 'Buscando jogos…'}
                  </span>
                </span>
              )}
            </div>
          </div>
        )}

        {batchArtworkProgress && !batchArtworkProgress.done && (
          <div role="status" aria-live="polite" className="noel-notice noel-banner justify-between">
            <div className="flex items-center gap-3">
              <span className="noel-spinner" />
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
          <div role="status" aria-live="polite" className="noel-notice noel-banner justify-between">
            <div className="flex items-center gap-3">
              <span className="noel-spinner" />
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
          <Notice
            className="noel-banner"
            action={
              <button
                type="button"
                onClick={() => setLaunchStatus(null)}
                className="text-ink-secondary hover:text-ink-primary"
              >
                Fechar
              </button>
            }
          >
            {lastLaunchStatus.message}
          </Notice>
        )}

        <main
          ref={main}
          onClickCapture={rememberOrigin}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          {children}
        </main>
      </div>

      <ManualGameModal />
    </div>
  );
}
