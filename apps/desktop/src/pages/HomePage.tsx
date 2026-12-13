import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  HardDrive,
  Library,
  Play,
  RefreshCw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ConsoleFranchiseMosaicCard, ConsoleGamePosterCard } from '../components/ConsoleCards';
import { FranchiseShelfSection } from '../components/FranchiseShelfSection';
import { GameArtwork } from '../components/GameArtwork';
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

function HorizontalCarouselRow({
  title,
  subtitle,
  badge,
  games,
  variant = 'poster',
  onQuickLaunch,
  onSeeAll,
}: CarouselRowProps) {
  const navigate = useNavigate();
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollArrows = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    updateScrollArrows();

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateScrollArrows) : null;
    observer?.observe(el);
    el.addEventListener('scroll', updateScrollArrows, { passive: true });
    return () => {
      observer?.disconnect();
      el.removeEventListener('scroll', updateScrollArrows);
    };
  }, [updateScrollArrows]);

  if (games.length === 0) return null;

  const scrollByPage = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(320, Math.floor(el.clientWidth * 0.78));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  return (
    <section
      className="space-y-3"
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 380px' }}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              className="text-lg font-bold tracking-tight text-ink-primary"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {title}
            </h2>
            {badge && (
              <span className="rounded-full border border-accent/35 bg-accent/15 px-2.5 py-0.5 text-[10px] font-semibold text-ink-primary">
                {badge}
              </span>
            )}
          </div>
          {subtitle && <p className="mt-0.5 text-xs text-ink-secondary">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-2">
          {onSeeAll && (
            <button
              type="button"
              onClick={onSeeAll}
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary transition-colors hover:text-accent"
            >
              Ver todos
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
          className="scrollbar-none -mt-1 flex gap-4 overflow-x-auto overscroll-x-contain px-1 pb-4 pt-3 scroll-smooth"
        >
          {games.map((game) => {
            const achTotal = game.achievement_total ?? 0;
            const achUnlocked = game.achievement_unlocked ?? 0;
            const achPct = achTotal > 0 ? Math.min(100, (achUnlocked / achTotal) * 100) : null;

            if (variant === 'continue') {
              return (
                <article
                  key={game.id}
                  onMouseEnter={() => setHoveredId(game.id)}
                  onMouseLeave={() => setHoveredId((cur) => (cur === game.id ? null : cur))}
                  className="group w-72 shrink-0 overflow-hidden rounded-2xl border border-subtle-border bg-surface transition-all duration-200 hover:-translate-y-1 hover:border-accent/80 hover:shadow-xl"
                >
                  <div className="relative h-36 w-full overflow-hidden bg-elevated">
                    <button
                      type="button"
                      onClick={() => navigate(`/game/${game.id}`)}
                      className="block h-full w-full text-left"
                      aria-label={`Abrir detalhes de ${game.canonical_title}`}
                    >
                      <GameArtwork
                        gameId={game.id}
                        title={game.canonical_title}
                        providerId={game.primary_provider_id}
                        hasArtwork={Boolean(game.banner_cache_path || game.cover_cache_path)}
                        artworkPath={game.banner_cache_path ?? game.cover_cache_path}
                        kind={game.banner_cache_path ? 'banner' : 'cover'}
                        isHovered={hoveredId === game.id}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </button>
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface via-surface/25 to-transparent" />

                    <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-lg border border-subtle-border bg-canvas/85 px-2 py-0.5 text-[10px] font-medium text-ink-primary backdrop-blur-md">
                      {game.primary_provider_id === 'classics' && game.system_name
                        ? game.system_name
                        : providerDisplayName(game.primary_provider_id)}
                    </span>

                    {game.is_installed && game.volume_root && (
                      <span
                        title={`Instalado na unidade ${game.volume_root.replace(/\\+$/, '')}`}
                        className="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-canvas/85 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 backdrop-blur-md"
                      >
                        <HardDrive className="h-2.5 w-2.5" />
                        {game.volume_root.replace(/\\+$/, '')}
                      </span>
                    )}

                    {game.is_installed && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickLaunch(game);
                        }}
                        className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-canvas shadow-md transition-opacity hover:opacity-90"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        Continuar
                      </button>
                    )}
                  </div>

                  <div className="p-3.5">
                    <button
                      type="button"
                      onClick={() => navigate(`/game/${game.id}`)}
                      className="block w-full truncate text-left text-sm font-bold text-ink-primary hover:text-accent"
                    >
                      {game.canonical_title}
                    </button>

                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-ink-secondary">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3 w-3 opacity-75" />
                        {formatPlaytime(game.total_playtime_seconds)}
                      </span>
                      {game.last_played_at && (
                        <span className="truncate text-[10px] opacity-75">
                          {formatDateTimePtBr(game.last_played_at)}
                        </span>
                      )}
                    </div>

                    {achPct != null && (
                      <div className="mt-2.5">
                        <div className="flex items-center justify-between text-[10px] text-ink-secondary">
                          <span className="inline-flex items-center gap-1">
                            <Trophy className="h-2.5 w-2.5 text-amber-400" />
                            {achUnlocked}/{achTotal}
                          </span>
                          <span className="font-semibold tabular-nums text-ink-primary">
                            {achPct.toFixed(0)}%
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                          <div
                            className={`h-full rounded-full ${
                              achPct >= 100 ? 'bg-emerald-400' : 'bg-accent'
                            }`}
                            style={{ width: `${achPct}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            }

            return (
              <div key={game.id} className="w-56 shrink-0">
                <ConsoleGamePosterCard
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
}

export function HomePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);
  const setProviderFilter = useUiStore((s) => s.setProviderFilter);
  const setVolumeFilter = useUiStore((s) => s.setVolumeFilter);
  const resetFilters = useUiStore((s) => s.resetFilters);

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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
    },
  });

  const recentSessionsQuery = useQuery({
    queryKey: ['recent-sessions-home'],
    queryFn: () => nexusApi.listRecentSessions(6),
    staleTime: 60_000,
  });
  const recentSessions = recentSessionsQuery.data ?? [];

  const personalCollectionsQuery = useQuery({
    queryKey: ['home-personal-collections'],
    queryFn: async (): Promise<FranchiseShelf[]> => {
      const collections = await nexusApi.listCollections();
      const shelves = await Promise.all(
        collections.map(async (col) => {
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
          return {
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
          };
        }),
      );
      return shelves;
    },
    staleTime: 60_000,
  });
  const personalCollectionShelves = personalCollectionsQuery.data ?? [];

  if (dashboardQuery.isLoading) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-6">
        <div className="mx-auto w-full max-w-[1920px] space-y-6">
          <div className="h-72 w-full animate-pulse rounded-2xl bg-[#141925]" />
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {['m1', 'm2', 'm3', 'm4'].map((k) => (
              <div key={k} className="h-20 animate-pulse rounded-xl bg-[#11151E]" />
            ))}
          </div>
          <div className="flex gap-4 overflow-hidden">
            {['c1', 'c2', 'c3', 'c4', 'c5'].map((k) => (
              <div key={k} className="h-56 w-40 shrink-0 animate-pulse rounded-xl bg-[#11151E]" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (dashboardQuery.isError) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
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
        <button
          type="button"
          onClick={() => void dashboardQuery.refetch()}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#4C82FF] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3B71EE]"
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
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#4C82FF] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3B71EE]"
        >
          <RefreshCw className="h-4 w-4" />
          Escanear bibliotecas agora
        </button>
      </div>
    );
  }

  const hero = data.hero_game;
  const continuePlaying = data.continue_playing.filter(
    (g) => g.last_played_at != null || g.total_playtime_seconds > 0,
  );
  const becauseShelf = data.because_you_played ?? null;
  const genreShelves = (data.genre_shelves ?? []).filter((s) => s.games.length > 0);
  const franchiseShelves = (data.franchise_shelves ?? []).filter((s) => s.games.length >= 2);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-6 py-6">
      <div className="mx-auto w-full max-w-[1920px] space-y-9 pb-8">
        {/* Hero Spotlight Banner */}
        {hero && (
          <section className="relative h-80 w-full overflow-hidden rounded-3xl border border-subtle-border bg-surface shadow-2xl md:h-[380px]">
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
            <div className="absolute inset-0 bg-gradient-to-r from-canvas via-canvas/65 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/20 to-transparent" />

            <div className="absolute inset-0 flex flex-col justify-end p-6 md:p-9">
              <div className="max-w-xl">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 rounded-full border border-accent/45 bg-accent/15 px-3 py-0.5 font-semibold text-ink-primary backdrop-blur-md">
                    <Flame className="h-3 w-3 text-accent" />
                    {hero.last_played_at ? 'Continuar jogando' : 'Em destaque na sua biblioteca'}
                  </span>
                  <span className="rounded-lg border border-subtle-border bg-canvas/80 px-2.5 py-0.5 text-ink-secondary backdrop-blur-md">
                    {hero.provider_ids.map((id) => providerDisplayName(id)).join(' · ')}
                  </span>
                  <span
                    className={`rounded-lg px-2.5 py-0.5 font-semibold ${
                      hero.is_installed
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {hero.is_installed ? 'Instalado' : 'Na biblioteca'}
                  </span>
                  {hero.is_installed && hero.volume_root && (
                    <span
                      title={`Instalado na unidade ${hero.volume_root.replace(/\\+$/, '')}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-canvas/80 px-2.5 py-0.5 font-semibold text-emerald-300"
                    >
                      <HardDrive className="h-3 w-3" />
                      Disco {hero.volume_root.replace(/\\+$/, '')}
                    </span>
                  )}
                </div>

                {hero.logo_cache_path ? (
                  <div className="mt-3 h-20 max-w-md md:h-24">
                    <GameArtwork
                      gameId={hero.id}
                      title={hero.canonical_title}
                      providerId={hero.primary_provider_id}
                      hasArtwork={Boolean(hero.logo_cache_path)}
                      artworkPath={hero.logo_cache_path}
                      kind="logo"
                      forceAnimate
                      className="object-left"
                    />
                  </div>
                ) : (
                  <h1
                    className="mt-3 text-3xl font-extrabold tracking-tight text-ink-primary md:text-4xl"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {hero.canonical_title}
                  </h1>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-4 text-xs text-ink-secondary">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="h-3.5 w-3.5" />
                    {formatPlaytime(hero.total_playtime_seconds)}
                  </span>
                  {hero.size_bytes != null && hero.size_bytes > 0 && (
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <HardDrive className="h-3.5 w-3.5" />
                      {formatBytes(hero.size_bytes)}
                    </span>
                  )}
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-3">
                  {hero.is_installed && (
                    <button
                      type="button"
                      disabled={launchMutation.isPending}
                      onClick={() => launchMutation.mutate(hero)}
                      className="inline-flex items-center gap-2 rounded-xl bg-accent px-6 py-2.5 text-sm font-bold text-canvas shadow-xl transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {hero.last_played_at ? 'Continuar jogando' : 'Jogar agora'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => navigate(`/game/${hero.id}`)}
                    className="rounded-xl border border-subtle-border bg-elevated/90 px-5 py-2.5 text-sm font-semibold text-ink-primary backdrop-blur-md transition-colors hover:border-accent"
                  >
                    Ver detalhes
                  </button>
                </div>
              </div>
            </div>
          </section>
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

        {/* SUAS FRANQUIAS E SAGAS (Acima de Continuar jogando) */}
        <FranchiseShelfSection
          shelves={franchiseShelves}
          onQuickLaunch={(g) => launchMutation.mutate(g)}
        />

        {/* ROW 1 — 4.1. CONTINUAR JOGANDO */}
        <HorizontalCarouselRow
          title="Continuar jogando"
          subtitle="Seus jogos com atividade mais recente — prontos para retomar de onde parou"
          games={continuePlaying}
          variant="continue"
          onQuickLaunch={(g) => launchMutation.mutate(g)}
          onSeeAll={() => {
            resetFilters();
            navigate('/library');
          }}
        />

        {/* ROW 2 — 4.2. RECÉM-ADICIONADOS */}
        <HorizontalCarouselRow
          title="Recém-adicionados"
          subtitle="Últimos títulos importados ou descobertos na sua biblioteca (data original preservada)"
          games={data.recently_added}
          variant="poster"
          onQuickLaunch={(g) => launchMutation.mutate(g)}
          onSeeAll={() => {
            resetFilters();
            navigate('/library');
          }}
        />

        {/* ROW 3 — 4.3. PORQUE VOCÊ JOGOU MUITO... (OU RECOMENDADOS PARA VOCÊ) */}
        {becauseShelf && becauseShelf.games.length > 0 && (
          <HorizontalCarouselRow
            title={becauseShelf.title}
            subtitle={becauseShelf.subtitle}
            badge={becauseShelf.is_fallback ? 'Personalizado localmente' : 'Sessão 4h+'}
            games={becauseShelf.games}
            variant="poster"
            onQuickLaunch={(g) => launchMutation.mutate(g)}
          />
        )}

        {/* ROW 4+ — 4.4. SEUS GÊNEROS MAIS JOGADOS (DINÂMICO POR TEMPO JOGADO) */}
        {genreShelves.length > 0 && (
          <div className="space-y-8 border-t border-subtle-border/60 pt-6">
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
                onQuickLaunch={(g) => launchMutation.mutate(g)}
              />
            ))}
          </div>
        )}

        {/* Personal Collections Fan Row (Big Picture style) */}
        {personalCollectionShelves.length > 0 && (
          <section className="space-y-3 border-t border-subtle-border/60 pt-6">
            <div>
              <h2
                className="text-lg font-bold tracking-tight text-ink-primary"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Minhas coleções
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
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
                    navigate('/library');
                  }}
                />
              ))}
            </div>
          </section>
        )}

        {/* Recent Activity Feed ("Desde a última vez que você jogou") */}
        {(recentSessions.length > 0 || data.recently_added.length > 0) && (
          <section className="space-y-3 border-t border-subtle-border/60 pt-6">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2
                  className="text-lg font-bold tracking-tight text-ink-primary"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Atividade recente
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Desde a última vez que você jogou · sessões recentes e novidades da biblioteca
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
                          <div className="text-[11px] text-ink-secondary">
                            {providerDisplayName(sess.provider_id)} ·{' '}
                            {formatDateTimePtBr(sess.started_at)}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-lg border border-subtle-border bg-elevated px-2 py-0.5 text-[11px] font-semibold tabular-nums text-ink-primary">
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
                          <div className="text-[11px] text-ink-secondary">
                            {game.primary_provider_id
                              ? providerDisplayName(game.primary_provider_id)
                              : 'Biblioteca local'}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-lg px-2 py-0.5 text-[10px] font-semibold ${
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
        )}

        {/* Compact Library Overview Footer Strip */}
        <section className="grid grid-cols-2 gap-3 border-t border-subtle-border/60 pt-6 md:grid-cols-4">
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

        {/* Quick provider & volume jump pills */}
        {(data.provider_counts.length > 0 || data.volume_stats.length > 0) && (
          <section className="flex flex-wrap items-center gap-2 text-xs">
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
                <span className="tabular-nums text-[#94A0B8]">({formatBytes(v.size_bytes)})</span>
              </button>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}
