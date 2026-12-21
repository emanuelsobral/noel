import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Dices,
  HardDrive,
  Library,
  Play,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AmbientWash } from '../components/Ambient';
import { ConsoleFranchiseMosaicCard, ConsoleGamePosterCard } from '../components/ConsoleCards';
import { Notice } from '../components/Feedback';
import { FranchiseShelfSection } from '../components/FranchiseShelfSection';
import { GameArtwork } from '../components/GameArtwork';
import { LayoutButton, LayoutEditor, useHomeLayout } from '../components/HomeLayout';
import { RandomizerModal } from '../components/RandomizerModal';
import { usePageScroll } from '../hooks/usePageScroll';
import {
  formatBytes,
  formatDateTimePtBr,
  formatPlaytime,
  providerDisplayName,
} from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { FranchiseShelf, GameCardSummary } from '../types/ipc';

interface CarouselRowProps {
  title: string;
  subtitle?: string;
  badge?: string;
  games: GameCardSummary[];
  variant?: 'continue' | 'poster';
  onQuickLaunch: (game: GameCardSummary) => void;
  onSeeAll?: () => void;
}

const HorizontalCarouselRow = memo(function HorizontalCarouselRow({
  title,
  subtitle,
  badge,
  games,
  variant = 'poster',
  onQuickLaunch,
  onSeeAll,
}: CarouselRowProps) {
  const navigate = useNavigate();
  const scrollerRef = usePageScroll<HTMLDivElement>(title, games.length > 0, true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollArrows = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, [scrollerRef]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !games.length) return;
    updateScrollArrows();

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollArrows) : null;
    observer?.observe(el);
    el.addEventListener('scroll', updateScrollArrows, { passive: true });
    return () => {
      observer?.disconnect();
      el.removeEventListener('scroll', updateScrollArrows);
    };
  }, [updateScrollArrows, scrollerRef, games.length]);

  if (games.length === 0) return null;

  const scrollByPage = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(320, Math.floor(el.clientWidth * 0.78));
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: direction * distance, behavior: reduced ? 'instant' : 'smooth' });
  };

  return (
    <section
      className="home-shelf space-y-3"
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 380px' }}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              className="type-section text-ink-primary"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {title}
            </h2>
            {badge && (
              <span className="rounded-full border border-accent/35 bg-accent/15 px-2.5 py-0.5 type-meta font-semibold text-ink-primary">
                {badge}
              </span>
            )}
          </div>
          {subtitle && <p className="mt-0.5 type-meta text-ink-secondary">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-2">
          {onSeeAll && (
            <button
              type="button"
              onClick={onSeeAll}
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary transition-colors hover:text-accent"
            >
              {variant === 'continue' ? 'Biblioteca' : 'Ver todos'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="group/carousel relative">
        {canScrollLeft && (
          <button
            type="button"
            aria-label={`Rolar "${title}" para a esquerda`}
            onClick={() => scrollByPage(-1)}
            className="absolute -left-3 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-subtle-border bg-canvas/90 text-ink-primary shadow-xl backdrop-blur-md transition-all hover:scale-105 hover:border-accent hover:bg-surface"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {canScrollRight && (
          <button
            type="button"
            aria-label={`Rolar "${title}" para a direita`}
            onClick={() => scrollByPage(1)}
            className="absolute -right-3 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-subtle-border bg-canvas/90 text-ink-primary shadow-xl backdrop-blur-md transition-all hover:scale-105 hover:border-accent hover:bg-surface"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}

        <div
          ref={scrollerRef}
          className="scrollbar-none home-scroller flex gap-4 overflow-x-auto overscroll-x-contain scroll-smooth"
        >
          {games.map((game) => {
            if (variant === 'continue') {
              const animated = game.cover_cache_path?.toLowerCase().endsWith('.webm');
              return (
                <article
                  key={game.id}
                  className="home-poster group relative w-[clamp(124px,10.3vw,194px)] shrink-0"
                  onMouseEnter={animated ? () => setHoveredId(game.id) : undefined}
                  onMouseLeave={animated ? () => setHoveredId(null) : undefined}
                >
                  <button
                    type="button"
                    title={game.canonical_title}
                    aria-label={`Abrir detalhes de ${game.canonical_title}`}
                    onClick={() => navigate(`/game/${game.id}`)}
                    className="block w-full rounded-lg text-left"
                  >
                    <div className="aspect-[2/3] overflow-hidden rounded-lg bg-elevated ring-1 ring-white/10 group-hover:ring-accent">
                      <GameArtwork
                        gameId={game.id}
                        title={game.canonical_title}
                        providerId={game.primary_provider_id}
                        hasArtwork={Boolean(game.cover_cache_path)}
                        artworkPath={game.cover_cache_path}
                        kind="cover"
                        isHovered={hoveredId === game.id}
                        fit="poster"
                      />
                    </div>
                    <span
                      title={game.canonical_title}
                      className="mt-2 line-clamp-2 min-h-10 break-words text-sm font-semibold leading-5"
                    >
                      {game.canonical_title}
                    </span>
                    <span className="block truncate type-meta text-ink-secondary">
                      {game.system_name || providerDisplayName(game.primary_provider_id)}
                      {game.total_playtime_seconds > 0
                        ? ` · ${formatPlaytime(game.total_playtime_seconds)}`
                        : ''}
                    </span>
                  </button>
                  {game.is_installed && (
                    <button
                      type="button"
                      aria-label={`Jogar ${game.canonical_title}`}
                      onClick={() => onQuickLaunch(game)}
                      className="absolute top-2 right-2 grid size-9 place-items-center rounded-full bg-canvas/90 text-ink-primary opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-accent hover:text-on-accent [@media(hover:none)]:opacity-100"
                    >
                      <Play className="size-4 fill-current" />
                    </button>
                  )}
                </article>
              );
            }
            return (
              <div key={game.id} className="home-poster w-[clamp(124px,10.3vw,194px)] shrink-0">
                <ConsoleGamePosterCard
                  desktop
                  game={game}
                  focused={false}
                  onSelect={() => navigate(`/game/${game.id}`)}
                />
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
});

export function HomePage() {
  const home = useHomeLayout('pc');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);
  const setProviderFilter = useUiStore((s) => s.setProviderFilter);
  const setVolumeFilter = useUiStore((s) => s.setVolumeFilter);
  const resetFilters = useCallback(() => {
    const ui = useUiStore.getState();
    ui.resetFilters();
    ui.setSoftwareOnly(false);
  }, []);

  const [suggestionOpen, setSuggestionOpen] = useState(false);
  const setCollectionFilter = useUiStore((s) => s.setCollectionFilter);
  const showLibrary = useCallback(() => {
    resetFilters();
    navigate('/library');
  }, [resetFilters, navigate]);
  const dashboardQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => nexusApi.getDashboardSummary(),
  });

  const launchMutation = useMutation({
    mutationFn: (game: GameCardSummary) => nexusApi.launchGame(game.id),
    onSuccess: (event) => {
      setLaunchStatus(event);
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
    },
    onError: (err) => {
      setLaunchStatus({
        game_id: '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const rescanMutation = useMutation({
    mutationFn: () => nexusApi.runDiscovery(),
    // Discovery completion is handled once by TauriEventBridge.
  });

  const recentSessionsQuery = useQuery({
    queryKey: ['recent-sessions-home'],
    queryFn: () => nexusApi.listRecentSessions(6),
    staleTime: 60_000,
  });
  const recentSessions = recentSessionsQuery.data ?? [];

  const homeScroll = usePageScroll<HTMLDivElement>(
    'home',
    Boolean(dashboardQuery.data?.total_games),
  );
  const continuePlaying = useMemo(
    () =>
      dashboardQuery.data?.continue_playing.filter(
        (g) => g.last_played_at != null || g.total_playtime_seconds > 0,
      ) ?? [],
    [dashboardQuery.data?.continue_playing],
  );
  const franchiseShelves = useMemo(
    () => dashboardQuery.data?.franchise_shelves?.filter((s) => s.games.length > 0) ?? [],
    [dashboardQuery.data?.franchise_shelves],
  );

  const personalCollectionsQuery = useQuery({
    enabled: Boolean(dashboardQuery.data?.total_games),
    queryKey: ['home-personal-collections'],
    queryFn: async ({ signal }): Promise<FranchiseShelf[]> => {
      const collections = await queryClient.fetchQuery({
        queryKey: ['collections'],
        queryFn: nexusApi.listCollections,
      });
      const shelves: FranchiseShelf[] = [];
      for (const col of collections) {
        signal.throwIfAborted();
        const games = await nexusApi.listGames({
          search: null,
          provider_id: null,
          installed_only: false,
          favorites_only: false,
          include_hidden: false,
          volume_root: null,
          backlog_status: null,
          collection_id: col.id,
          tag_id: null,
          sort: 'playtime_desc',
        });
        shelves.push({
          id: `collection:${col.id}`,
          name: col.name,
          games_count: col.game_count,
          installed_count: games.filter((g) => g.is_installed).length,
          completed_count: games.filter(
            (g) => g.backlog_status === 'completed' || g.backlog_status === 'completed_100',
          ).length,
          total_playtime_seconds: games.reduce((sum, g) => sum + g.total_playtime_seconds, 0),
          sub_series: [],
          games,
        });
      }
      return shelves;
    },
    staleTime: 60_000,
  });
  const personalCollectionShelves = personalCollectionsQuery.data ?? [];

  if (dashboardQuery.isLoading)
    return (
      <div role="status" className="overflow-hidden px-[4vw]">
        <span className="sr-only">Carregando início</span>
        <div className="h-[clamp(270px,38vh,490px)] rounded-xl bg-surface noel-skeleton" />
        <div className="mt-6 mb-5 h-6 w-52 rounded bg-elevated" />
        <div className="flex gap-4">
          {['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => (
            <div
              key={id}
              className="aspect-[2/3] w-[clamp(124px,10.3vw,194px)] shrink-0 rounded-lg bg-elevated noel-skeleton"
            />
          ))}
        </div>
      </div>
    );
  if (dashboardQuery.isError) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
        <Notice tone="error">
          <h1
            className="text-xl font-bold text-[#EEF2FA]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Não foi possível carregar a página inicial
          </h1>
          <p className="mt-2 max-w-md text-xs text-[#F7A3AC]">
            {dashboardQuery.error instanceof Error
              ? dashboardQuery.error.message
              : String(dashboardQuery.error)}
          </p>
        </Notice>
        <button
          type="button"
          onClick={() => void dashboardQuery.refetch()}
          className="mt-5 inline-flex items-center gap-2 rounded-lg action-accent px-5 py-2.5 type-action font-semibold"
        >
          <RefreshCw className="h-4 w-4" />
          Tentar novamente
        </button>
      </div>
    );
  }

  const data = dashboardQuery.data;
  if (!data || data.total_games === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
        <h1
          className="text-2xl font-bold text-[#EEF2FA]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Bem-vindo ao N.o.e.L
        </h1>
        <p className="mt-2 max-w-md text-sm text-[#94A0B8]">
          Execute uma descoberta local para importar seus jogos da Steam, Epic Games, GOG GALAXY,
          Xbox e emuladores sem alterar seus launchers.
        </p>
        <button
          type="button"
          onClick={() => rescanMutation.mutate()}
          className="mt-5 inline-flex items-center gap-2 rounded-lg action-accent px-5 py-2.5 type-action font-semibold"
        >
          <RefreshCw className="h-4 w-4" />
          Escanear bibliotecas agora
        </button>
      </div>
    );
  }

  const hero =
    home.banner ??
    data.hero_game ??
    continuePlaying[0] ??
    data.recently_added.find((g) => g.is_installed);
  const installed = data.recently_added.filter((g) => g.is_installed);
  const recent = continuePlaying.length ? continuePlaying : installed;
  const becauseShelf = data.because_you_played ?? null;
  const genreShelves = (data.genre_shelves ?? []).filter((s) => s.games.length > 0);

  const suggestButton = (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => setSuggestionOpen(true)}
      className="inline-flex items-center gap-2 rounded-lg border border-emerald-400/50 bg-canvas/85 px-4 py-2.5 text-sm font-semibold text-emerald-300 hover:border-emerald-300 hover:bg-emerald-950 focus-visible:ring-2 focus-visible:ring-emerald-300"
    >
      <Dices className="size-4" />
      Sugerir jogo
    </button>
  );
  return (
    <div
      ref={homeScroll}
      data-poster-size={home.value.size}
      className="theme-page min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-[4vw]"
    >
      <div className="mx-auto w-full max-w-[1920px] space-y-6 pb-8">
        {suggestionOpen && (
          <RandomizerModal open suggest onClose={() => setSuggestionOpen(false)} />
        )}
        {!hero && (
          <div className="flex gap-2 pt-5">
            {suggestButton} <LayoutButton home={home} />
          </div>
        )}
        {/* Hero Spotlight Banner */}
        {hero && (
          <section className="home-spotlight relative w-full overflow-hidden rounded-b-xl bg-surface">
            <GameArtwork
              gameId={hero.id}
              title={hero.canonical_title}
              providerId={hero.primary_provider_id}
              hasArtwork={Boolean(hero.banner_cache_path || hero.cover_cache_path)}
              artworkPath={hero.banner_cache_path ?? hero.cover_cache_path}
              kind={hero.banner_cache_path ? 'banner' : 'cover'}
              forceAnimate
              adaptiveBackdrop
              className="opacity-80"
            />
            <AmbientWash source={hero.id} />
            <div className="absolute inset-0 bg-gradient-to-r from-canvas via-canvas/25 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/20 to-transparent" />

            <div className="absolute inset-0 flex flex-col items-start justify-end gap-5 p-[clamp(20px,2.3vw,44px)]">
              <div className="w-[min(42vw,320px)] max-sm:w-full min-w-0">
                {hero.logo_cache_path ? (
                  <div className="h-[clamp(78px,12vh,152px)] overflow-hidden text-2xl font-bold">
                    <GameArtwork
                      gameId={hero.id}
                      title={hero.canonical_title}
                      providerId={hero.primary_provider_id}
                      hasArtwork
                      artworkPath={hero.logo_cache_path}
                      kind="logo"
                      fallbackTitle
                      forceAnimate
                      className="object-left"
                    />
                  </div>
                ) : (
                  <h1 className="line-clamp-2 type-hero" title={hero.canonical_title}>
                    {hero.canonical_title}
                  </h1>
                )}
                <p className="mt-2 truncate type-data text-ink-primary">
                  {hero.system_name || providerDisplayName(hero.primary_provider_id)} ·{' '}
                  {hero.is_installed ? 'Instalado' : 'Na biblioteca'}
                  {hero.total_playtime_seconds > 0 &&
                    ` · ${formatPlaytime(hero.total_playtime_seconds)}`}
                </p>
              </div>
              <div className="hero-controls flex w-full flex-wrap items-center gap-3 max-sm:gap-1">
                {hero.is_installed && (
                  <button
                    type="button"
                    disabled={launchMutation.isPending}
                    onClick={() => launchMutation.mutate(hero)}
                    className="inline-flex items-center gap-2 rounded-lg action-accent px-5 py-2.5 type-action font-bold"
                  >
                    <Play className="size-4 fill-current" />
                    {hero.last_played_at ? 'Continuar' : 'Jogar'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate(`/game/${hero.id}`)}
                  className="rounded-lg border border-white/20 bg-canvas/75 px-4 py-2.5 text-sm font-semibold hover:border-accent"
                >
                  Ver detalhes
                </button>
                {suggestButton} <LayoutButton home={home} />
              </div>
            </div>
          </section>
        )}

        {home.editing && (
          <LayoutEditor home={home} shelves={personalCollectionShelves} sagas={franchiseShelves} />
        )}
        {/* Pending dedup conflicts banner if any */}
        {data.pending_conflicts_count > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F5B749]/40 bg-[#F5B749]/10 px-4 py-3 text-xs text-[#FDE3AC]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#F5B749]" />
              <span>
                Há <strong>{data.pending_conflicts_count}</strong> possível(is) duplicata(s)
                multiplataforma aguardando sua revisão manual.
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="rounded-lg border border-[#F5B749]/50 px-3 py-1 font-semibold text-[#FDE3AC] hover:bg-[#F5B749]/15"
            >
              Revisar em Configurações
            </button>
          </div>
        )}
        {home.arrange(personalCollectionShelves).map((id) => {
          switch (id) {
            case 'continue':
              return recent.length ? (
                <HorizontalCarouselRow
                  key={id}
                  title={continuePlaying.length ? 'Continuar jogando' : 'Instalados'}
                  games={recent}
                  variant="continue"
                  onQuickLaunch={launchMutation.mutate}
                  onSeeAll={showLibrary}
                />
              ) : (
                <button
                  key={id}
                  type="button"
                  className="flex items-center gap-2 rounded-lg bg-elevated px-4 py-3 font-medium"
                  onClick={() => {
                    resetFilters();
                    navigate(data.installed_games ? '/installed' : '/library');
                  }}
                >
                  <Library size={18} />
                  {data.installed_games ? 'Ver jogos instalados' : 'Explorar biblioteca'}
                  <ArrowRight size={16} />
                </button>
              );
            case 'franchises':
              return (
                <FranchiseShelfSection
                  key={id}
                  shelves={home.prioritize(franchiseShelves)}
                  totalCount={franchiseShelves.length}
                  onShowAll={() => navigate('/library/franchises')}
                  onManage={(id) =>
                    navigate(`/library/franchises?manage=${encodeURIComponent(id)}`)
                  }
                  onQuickLaunch={launchMutation.mutate}
                />
              );
            case 'personal':
              return (
                personalCollectionShelves.length > 0 && (
                  <section key={id} className="space-y-3 border-t border-subtle-border/60 pt-6">
                    <div>
                      <h2
                        className="type-section text-ink-primary"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        Minhas coleções
                      </h2>
                      <p className="mt-0.5 type-meta text-ink-secondary">
                        Suas coleções personalizadas em leque, sincronizadas com a Biblioteca.
                      </p>
                    </div>
                    <div className="-mx-2 flex gap-5 overflow-x-auto px-2 pb-4 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      {personalCollectionShelves.map((shelf) => (
                        <ConsoleFranchiseMosaicCard
                          key={shelf.id}
                          shelf={shelf}
                          focused={false}
                          onSelect={() => {
                            resetFilters();
                            setCollectionFilter(shelf.id.slice('collection:'.length));
                            navigate('/library');
                          }}
                        />
                      ))}
                    </div>
                  </section>
                )
              );
            case 'recent':
              return (
                <HorizontalCarouselRow
                  key={id}
                  title="Recém-adicionados"
                  subtitle="Novidades na biblioteca"
                  games={data.recently_added}
                  variant="poster"
                  onQuickLaunch={launchMutation.mutate}
                  onSeeAll={showLibrary}
                />
              );
            case 'because':
              return (
                becauseShelf &&
                becauseShelf.games.length > 0 && (
                  <HorizontalCarouselRow
                    key={id}
                    title={becauseShelf.title}
                    subtitle={becauseShelf.subtitle}
                    badge={becauseShelf.is_fallback ? 'Personalizado localmente' : 'Sessão 4h+'}
                    games={becauseShelf.games}
                    variant="poster"
                    onQuickLaunch={launchMutation.mutate}
                  />
                )
              );
            case 'genres':
              return (
                genreShelves.length > 0 && (
                  <div key={id} className="space-y-8 border-t border-subtle-border/60 pt-6">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                      <Sparkles className="h-3.5 w-3.5 text-accent" />
                      <span>Seus gêneros mais jogados</span>
                    </div>

                    {genreShelves.map((shelf) => (
                      <HorizontalCarouselRow
                        key={shelf.genre}
                        title={shelf.genre}
                        subtitle={
                          shelf.total_playtime_seconds > 0
                            ? `${formatPlaytime(shelf.total_playtime_seconds)} jogadas · ${shelf.games_count} títulos na biblioteca`
                            : `${shelf.games_count} títulos na sua biblioteca`
                        }
                        games={shelf.games}
                        variant="poster"
                        onQuickLaunch={launchMutation.mutate}
                      />
                    ))}
                  </div>
                )
              );
            case 'activity':
              return (
                (recentSessions.length > 0 || data.recently_added.length > 0) && (
                  <section key={id} className="space-y-3 border-t border-subtle-border/60 pt-6">
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <h2
                          className="type-section text-ink-primary"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          Atividade recente
                        </h2>
                        <p className="mt-0.5 type-meta text-ink-secondary">
                          Desde a última vez que você jogou · sessões recentes e novidades da
                          biblioteca
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('/statistics')}
                        className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary transition-colors hover:text-accent"
                      >
                        Ver estatísticas
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                      {recentSessions.length > 0 && (
                        <div className="rounded-2xl border border-subtle-border bg-surface p-4">
                          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                            <Clock className="h-3.5 w-3.5 text-accent" />
                            <span>Últimas sessões registradas</span>
                          </div>
                          <div className="divide-y divide-subtle-border/60">
                            {recentSessions.slice(0, 4).map((sess) => (
                              <button
                                key={sess.id}
                                type="button"
                                onClick={() => navigate(`/game/${sess.game_id}`)}
                                className="flex w-full items-center justify-between gap-3 py-2 text-left transition-colors hover:text-accent"
                              >
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-semibold text-ink-primary">
                                    {sess.game_title}
                                  </div>
                                  <div className="type-meta text-ink-secondary">
                                    {providerDisplayName(sess.provider_id)} ·{' '}
                                    {formatDateTimePtBr(sess.started_at)}
                                  </div>
                                </div>
                                <span className="shrink-0 rounded-lg border border-subtle-border bg-elevated px-2 py-0.5 type-meta font-semibold tabular-nums text-ink-primary">
                                  {formatPlaytime(sess.duration_seconds)}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {data.recently_added.length > 0 && (
                        <div className="rounded-2xl border border-subtle-border bg-surface p-4">
                          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                            <Sparkles className="h-3.5 w-3.5 text-accent" />
                            <span>Adicionados recentemente</span>
                          </div>
                          <div className="divide-y divide-subtle-border/60">
                            {data.recently_added.slice(0, 4).map((game) => (
                              <button
                                key={game.id}
                                type="button"
                                onClick={() => navigate(`/game/${game.id}`)}
                                className="flex w-full items-center justify-between gap-3 py-2 text-left transition-colors hover:text-accent"
                              >
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-semibold text-ink-primary">
                                    {game.canonical_title}
                                  </div>
                                  <div className="type-meta text-ink-secondary">
                                    {game.primary_provider_id
                                      ? providerDisplayName(game.primary_provider_id)
                                      : 'Biblioteca local'}
                                  </div>
                                </div>
                                <span
                                  className={`shrink-0 rounded-lg px-2 py-0.5 type-meta font-semibold ${
                                    game.is_installed
                                      ? 'bg-emerald-500/15 text-emerald-300'
                                      : 'bg-elevated text-ink-secondary'
                                  }`}
                                >
                                  {game.is_installed ? 'Instalado' : 'Na biblioteca'}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </section>
                )
              );
            case 'overview':
              return (
                <section
                  key={id}
                  className="grid grid-cols-2 gap-3 border-t border-subtle-border/60 pt-6 md:grid-cols-4"
                >
                  <button
                    type="button"
                    onClick={() => {
                      resetFilters();
                      navigate('/library');
                    }}
                    className="rounded-2xl border border-subtle-border bg-surface p-4 text-left transition-colors hover:border-accent/70"
                  >
                    <div className="flex items-center justify-between text-xs text-ink-secondary">
                      <span>Total na biblioteca</span>
                      <Library className="h-4 w-4 text-accent" />
                    </div>
                    <div className="mt-1.5 text-xl font-bold tabular-nums text-ink-primary">
                      {data.total_games}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      resetFilters();
                      navigate('/installed');
                    }}
                    className="rounded-2xl border border-subtle-border bg-surface p-4 text-left transition-colors hover:border-emerald-400/70"
                  >
                    <div className="flex items-center justify-between text-xs text-ink-secondary">
                      <span>Instalados</span>
                      <HardDrive className="h-4 w-4 text-emerald-400" />
                    </div>
                    <div className="mt-1.5 text-xl font-bold tabular-nums text-ink-primary">
                      {data.installed_games}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/storage')}
                    className="rounded-2xl border border-subtle-border bg-surface p-4 text-left transition-colors hover:border-accent/70"
                  >
                    <div className="flex items-center justify-between text-xs text-ink-secondary">
                      <span>Espaço ocupado</span>
                      <HardDrive className="h-4 w-4 text-ink-secondary" />
                    </div>
                    <div className="mt-1.5 text-xl font-bold tabular-nums text-ink-primary">
                      {formatBytes(data.total_installed_bytes)}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/statistics')}
                    className="rounded-2xl border border-subtle-border bg-surface p-4 text-left transition-colors hover:border-amber-400/70"
                  >
                    <div className="flex items-center justify-between text-xs text-ink-secondary">
                      <span>Tempo total jogado</span>
                      <Clock className="h-4 w-4 text-amber-400" />
                    </div>
                    <div className="mt-1.5 text-xl font-bold tabular-nums text-ink-primary">
                      {formatPlaytime(data.total_playtime_seconds)}
                    </div>
                  </button>
                </section>
              );
            case 'providers':
              return (
                (data.provider_counts.length > 0 || data.volume_stats.length > 0) && (
                  <section key={id} className="flex flex-wrap items-center gap-2 text-xs">
                    {data.provider_counts.map((p) => (
                      <button
                        key={p.provider_id}
                        type="button"
                        onClick={() => {
                          resetFilters();
                          setProviderFilter(p.provider_id);
                          navigate('/library');
                        }}
                        className="rounded-lg border border-[#232B3D] bg-[#11151E] px-3 py-1.5 text-[#CBD5E8] transition-colors hover:border-[#4C82FF] hover:text-[#EEF2FA]"
                      >
                        {providerDisplayName(p.provider_id)}{' '}
                        <span className="tabular-nums text-[#6E7C99]">({p.total})</span>
                      </button>
                    ))}
                    {data.volume_stats.map((v) => (
                      <button
                        key={v.volume_root}
                        type="button"
                        onClick={() => {
                          resetFilters();
                          setVolumeFilter(v.volume_root);
                          navigate('/installed');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#11151E] px-3 py-1.5 text-[#2FD187] transition-colors hover:border-[#2FD187]/60"
                      >
                        <HardDrive className="h-3 w-3" />
                        {v.volume_root.replace(/\\+$/, '')}{' '}
                        <span className="tabular-nums text-[#94A0B8]">
                          ({formatBytes(v.size_bytes)})
                        </span>
                      </button>
                    ))}
                  </section>
                )
              );
            default: {
              const games =
                id === 'pins'
                  ? home.pins
                  : personalCollectionShelves.find((s) => s.id === id)?.games;
              if (!games?.length) return null;
              return (
                <HorizontalCarouselRow
                  key={id}
                  title={
                    id === 'pins'
                      ? 'Jogos fixados'
                      : (personalCollectionShelves.find((s) => s.id === id)?.name ?? 'Coleção')
                  }
                  games={games}
                  onQuickLaunch={launchMutation.mutate}
                />
              );
            }
          }
        })}
      </div>
    </div>
  );
}
