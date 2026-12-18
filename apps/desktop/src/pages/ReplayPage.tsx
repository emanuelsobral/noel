import { useQuery } from '@tanstack/react-query';
import {
  Award,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Gamepad2,
  Layers,
  LayoutGrid,
  MonitorPlay,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { GameArtwork } from '../components/GameArtwork';
import { formatPlaytime, providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';

const SLIDE_TITLES = [
  'Visão Geral',
  'Seu Jogo #1',
  'Top 5 & Sagas',
  'DNA & Plataformas',
  'Cartão Replay',
];

function computeGamerArchetype(opts: {
  completed100: number;
  platformsCount: number;
  franchisesCount: number;
  topGenre: string | null;
  totalHours: number;
}): { title: string; subtitle: string } {
  if (opts.completed100 >= 15) {
    return {
      title: 'Caçador de Platinas',
      subtitle: `${opts.completed100} jogos fechados em 100% — você não larga o controle até ver cada conquista brilhar.`,
    };
  }
  if (opts.totalHours >= 1500 && opts.franchisesCount >= 8) {
    return {
      title: 'Cronista de Sagas',
      subtitle: `${Math.round(opts.totalHours)}h dedicadas atravessando ${opts.franchisesCount} grandes franquias.`,
    };
  }
  if (opts.platformsCount >= 6) {
    return {
      title: 'Colecionador Multiplataforma',
      subtitle: `Biblioteca unificada em ${opts.platformsCount} ecossistemas diferentes sem fronteiras.`,
    };
  }
  if (opts.topGenre) {
    return {
      title: `Mestre de ${opts.topGenre}`,
      subtitle: `${opts.topGenre} domina seu perfil gamer e guia suas maiores maratonas.`,
    };
  }
  return {
    title: 'Explorador Gamer',
    subtitle: 'Sempre pronto para descobrir o próximo grande universo da sua biblioteca.',
  };
}

export function ReplayPage() {
  const navigate = useNavigate();
  const [slideIndex, setSlideIndex] = useState(0);
  const [posterMode, setPosterMode] = useState(false);

  const statsQuery = useQuery({
    queryKey: ['gamer-statistics'],
    queryFn: () => nexusApi.getGamerStatistics(),
  });
  const dashQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => nexusApi.getDashboardSummary(),
  });

  const nextSlide = useCallback(
    () => setSlideIndex((i) => Math.min(SLIDE_TITLES.length - 1, i + 1)),
    [],
  );
  const prevSlide = useCallback(() => setSlideIndex((i) => Math.max(0, i - 1)), []);

  useEffect(() => {
    if (posterMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLElement &&
        e.target.closest('input,textarea,select,[contenteditable=true]')
      )
        return;
      if (e.key === ' ' && e.target instanceof HTMLElement && e.target.closest('button,a')) return;
      if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        nextSlide();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prevSlide();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [posterMode, nextSlide, prevSlide]);

  if (statsQuery.isLoading || dashQuery.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-sm text-ink-secondary">
        Montando seu N.o.e.L Replay com seus dados locais...
      </div>
    );
  }

  const stats = statsQuery.data;
  const dash = dashQuery.data;
  if (!stats || !dash) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-sm text-ink-secondary">
        Não foi possível carregar os dados do Replay.
      </div>
    );
  }

  const totalHours = stats.total_playtime_seconds / 3600;
  const completed100 =
    stats.backlog_breakdown.find((b) => b.status === 'completed_100')?.count ??
    stats.perfect_games_count;
  const franchises = dash.franchise_shelves ?? [];
  const topGame = stats.top_played_games[0] ?? null;
  const heroArt = [
    dash.hero_game,
    ...dash.continue_playing,
    ...dash.favorites,
    ...dash.recently_added,
    ...franchises.flatMap((s) => s.games),
  ].find((g) => g?.id === topGame?.game_id && g?.banner_cache_path);
  const top5 = stats.top_played_games.slice(0, 5);
  const topFranchises = franchises.slice(0, 4);
  const topGenres = (dash.genre_shelves ?? []).slice(0, 5);
  const topPlatforms = stats.platform_breakdown.slice(0, 6);
  const weeklySeconds = stats.weekly_total_seconds ?? 0;
  const topGameShare =
    topGame && stats.total_playtime_seconds > 0
      ? Math.round((topGame.total_playtime_seconds / stats.total_playtime_seconds) * 100)
      : 0;

  const archetype = computeGamerArchetype({
    completed100,
    platformsCount: stats.platform_breakdown.length,
    franchisesCount: franchises.length,
    topGenre: topGenres[0]?.genre ?? null,
    totalHours,
  });

  const currentYear = new Date().getFullYear();

  const renderSlideOverview = () => (
    <div className="relative overflow-hidden rounded-3xl border border-accent/40 bg-gradient-to-br from-[#141D33] via-[#11151E] to-[#0D1615] p-8 shadow-2xl">
      <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-accent/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-[#2FD187]/15 blur-3xl" />

      <div className="relative z-10">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-ink-primary">
          <Sparkles className="h-3.5 w-3.5" />
          N.o.e.L Replay {currentYear}
        </span>

        <h1
          className="mt-4 text-3xl font-extrabold tracking-tight text-white md:text-4xl"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {archetype.title}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-ink-primary/85">{archetype.subtitle}</p>

        <div className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-4">
          <div className="rounded-2xl border border-white/10 bg-canvas/70 p-4 backdrop-blur-sm">
            <Clock className="h-5 w-5 text-accent" />
            <p className="mt-3 text-2xl font-extrabold tabular-nums text-white">
              {formatPlaytime(stats.total_playtime_seconds)}
            </p>
            <p className="mt-0.5 text-xs text-ink-secondary">Tempo total registrado</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-canvas/70 p-4 backdrop-blur-sm">
            <Gamepad2 className="h-5 w-5 text-[#2FD187]" />
            <p className="mt-3 text-2xl font-extrabold tabular-nums text-white">
              {stats.total_owned_games.toLocaleString('pt-BR')}
            </p>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Jogos ({stats.installed_games} instalados)
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-canvas/70 p-4 backdrop-blur-sm">
            <Trophy className="h-5 w-5 text-[#F5B749]" />
            <p className="mt-3 text-2xl font-extrabold tabular-nums text-white">
              {stats.unlocked_achievements.toLocaleString('pt-BR')}
            </p>
            <p className="mt-0.5 text-xs text-ink-secondary">Conquistas desbloqueadas</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-canvas/70 p-4 backdrop-blur-sm">
            <Award className="h-5 w-5 text-[#C084FC]" />
            <p className="mt-3 text-2xl font-extrabold tabular-nums text-white">{completed100}</p>
            <p className="mt-0.5 text-xs text-ink-secondary">Jogos completados 100%</p>
          </div>
        </div>
      </div>
    </div>
  );

  const renderSlideMvp = () => (
    <div className="relative overflow-hidden rounded-3xl border border-[#F5B749]/35 bg-gradient-to-br from-[#1B1712] via-[#11151E] to-[#0D1017] p-8 shadow-2xl">
      <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-[#F5B749]/15 blur-3xl" />

      {heroArt && (
        <div aria-hidden="true" className="absolute inset-0">
          <GameArtwork
            gameId={heroArt.id}
            title={heroArt.canonical_title}
            providerId={heroArt.primary_provider_id}
            kind="banner"
            hasArtwork
            artworkPath={heroArt.banner_cache_path}
            fit="cover"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-black/95 via-black/75 to-black/10" />
        </div>
      )}
      {topGame ? (
        <div className="relative z-10 flex flex-col items-center gap-8 md:flex-row">
          <div className="relative aspect-[2/3] w-52 shrink-0 overflow-hidden rounded-2xl border-2 border-[#F5B749]/60 bg-canvas shadow-2xl">
            {topGame.cover_cache_path && (
              <div className="pointer-events-none absolute -inset-3 scale-110 opacity-45 blur-xl">
                <GameArtwork
                  gameId={topGame.game_id}
                  title={topGame.canonical_title}
                  providerId={topGame.primary_provider_id}
                  hasArtwork
                  artworkPath={topGame.cover_cache_path}
                  kind="cover"
                  fit="cover"
                />
              </div>
            )}
            <div className="relative z-10 h-full w-full">
              <GameArtwork
                gameId={topGame.game_id}
                title={topGame.canonical_title}
                providerId={topGame.primary_provider_id}
                hasArtwork={Boolean(topGame.cover_cache_path)}
                artworkPath={topGame.cover_cache_path}
                kind="cover"
                fit="contain"
              />
            </div>
          </div>

          <div className="flex-1 text-center md:text-left">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F5B749]/40 bg-[#F5B749]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#FDE68A]">
              <Trophy className="h-3.5 w-3.5" />
              Seu jogo mais jogado
            </span>

            <h2
              className="mt-4 text-3xl font-extrabold text-white md:text-4xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {topGame.canonical_title}
            </h2>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-4 text-sm md:justify-start">
              <span className="rounded-xl border border-subtle-border bg-canvas/80 px-4 py-2 font-bold tabular-nums text-[#F5B749]">
                {formatPlaytime(topGame.total_playtime_seconds)}
              </span>
              {topGameShare > 0 && (
                <span className="rounded-xl border border-subtle-border bg-canvas/80 px-4 py-2 text-xs text-ink-primary/85">
                  <strong className="text-white">{topGameShare}%</strong> de todo o seu tempo gamer
                </span>
              )}
              {topGame.primary_provider_id && (
                <span className="rounded-xl border border-subtle-border bg-canvas/80 px-4 py-2 text-xs text-ink-secondary">
                  {providerDisplayName(topGame.primary_provider_id)}
                </span>
              )}
            </div>

            <div className="mt-6">
              <Link
                to={`/game/${topGame.game_id}`}
                className="inline-flex items-center gap-2 rounded-xl action-accent px-5 py-2.5 text-xs font-semibold transition"
              >
                Abrir página do jogo
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <p className="text-sm text-ink-secondary">
          Jogue e sincronize sua biblioteca para revelar seu jogo #1.
        </p>
      )}
    </div>
  );

  const renderSlideTopAndSagas = () => {
    const maxSec = top5[0]?.total_playtime_seconds || 1;
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-3xl border border-subtle-border bg-surface p-6">
          <div className="flex items-center gap-2 text-sm font-bold text-ink-primary">
            <Flame className="h-4 w-4 text-[#F5B749]" />
            Top 5 Mais Jogados
          </div>
          <div className="mt-4 space-y-3">
            {top5.map((g, idx) => {
              const pct = Math.max(8, Math.round((g.total_playtime_seconds / maxSec) * 100));
              return (
                <button
                  key={g.game_id}
                  type="button"
                  onClick={() => navigate(`/game/${g.game_id}`)}
                  className="block w-full rounded-xl border border-subtle-border bg-canvas p-3 text-left transition hover:border-accent"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold text-ink-primary">
                      <span className="mr-2 font-bold text-accent">#{idx + 1}</span>
                      {g.canonical_title}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums text-ink-primary/85">
                      {formatPlaytime(g.total_playtime_seconds)}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-elevated">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#4C82FF] to-[#2FD187]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-3xl border border-subtle-border bg-surface p-6">
          <div className="flex items-center gap-2 text-sm font-bold text-ink-primary">
            <Layers className="h-4 w-4 text-accent" />
            Franquias que Marcaram sua Coleção
          </div>
          <div className="mt-4 space-y-3">
            {topFranchises.map((f, idx) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-subtle-border bg-canvas p-3.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-ink-primary">
                    <span className="mr-2 text-xs text-[#2FD187]">#{idx + 1}</span>
                    {f.name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-secondary">
                    {f.games_count} jogos · {f.completed_count} concluído(s)
                  </p>
                </div>
                <span className="shrink-0 rounded-lg border border-subtle-border bg-surface px-2.5 py-1 text-xs font-bold tabular-nums text-ink-primary">
                  {formatPlaytime(f.total_playtime_seconds)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const renderSlideDna = () => {
    const maxGenreSec = topGenres[0]?.total_playtime_seconds || 1;
    const maxPlatGames = Math.max(1, ...topPlatforms.map((p) => p.games_count));
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-3xl border border-subtle-border bg-surface p-6">
          <div className="flex items-center gap-2 text-sm font-bold text-ink-primary">
            <Sparkles className="h-4 w-4 text-[#C084FC]" />
            Seu DNA de Gêneros
          </div>
          <div className="mt-4 space-y-3">
            {topGenres.map((genre) => {
              const pct = Math.max(
                10,
                Math.round((genre.total_playtime_seconds / maxGenreSec) * 100),
              );
              return (
                <div key={genre.genre}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink-primary">{genre.genre}</span>
                    <span className="tabular-nums text-ink-secondary">
                      {formatPlaytime(genre.total_playtime_seconds)} · {genre.games.length} jogos
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-elevated">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#8B6BFF] to-[#4C82FF]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-3xl border border-subtle-border bg-surface p-6">
          <div className="flex items-center gap-2 text-sm font-bold text-ink-primary">
            <BarChart3 className="h-4 w-4 text-[#2FD187]" />
            Ecossistema de Plataformas
          </div>
          <div className="mt-4 space-y-3">
            {topPlatforms.map((p) => {
              const pct = Math.max(8, Math.round((p.games_count / maxPlatGames) * 100));
              return (
                <div key={p.provider_id}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink-primary">
                      {providerDisplayName(p.provider_id)}
                    </span>
                    <span className="tabular-nums text-ink-secondary">
                      {p.games_count} jogos · {formatPlaytime(p.playtime_seconds)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-elevated">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#2FD187] to-[#4C82FF]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const renderSlideCard = () => (
    <div className="mx-auto w-full max-w-5xl overflow-hidden rounded-3xl border border-accent/50 bg-gradient-to-br from-elevated via-surface to-canvas p-8 shadow-2xl">
      <div className="flex items-center justify-between border-b border-white/10 pb-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-accent">
            NEXUS Gaming Hub · Replay {currentYear}
          </p>
          <h2
            className="mt-1 text-2xl font-extrabold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {archetype.title}
          </h2>
        </div>
        <div className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-right">
          <p className="text-[10px] uppercase text-ink-secondary">Últimos 7 dias</p>
          <p className="text-sm font-bold tabular-nums text-[#2FD187]">
            {weeklySeconds > 0 ? formatPlaytime(weeklySeconds) : 'Pronto p/ jogar'}
          </p>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-3 gap-3 text-center">
        <div className="rounded-xl border border-white/10 bg-black/30 p-3">
          <p className="text-lg font-extrabold tabular-nums text-white">
            {formatPlaytime(stats.total_playtime_seconds)}
          </p>
          <p className="text-[10px] text-ink-secondary">Horas totais</p>
        </div>
        <div className="rounded-xl border border-white/10 bg-black/30 p-3">
          <p className="text-lg font-extrabold tabular-nums text-[#F5B749]">
            {stats.unlocked_achievements.toLocaleString('pt-BR')}
          </p>
          <p className="text-[10px] text-ink-secondary">Conquistas</p>
        </div>
        <div className="rounded-xl border border-white/10 bg-black/30 p-3">
          <p className="text-lg font-extrabold tabular-nums text-[#2FD187]">{completed100}</p>
          <p className="text-[10px] text-ink-secondary">Platinados 100%</p>
        </div>
      </div>

      {topGame && (
        <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/30 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#F5B749]">
              Jogo #1 da Biblioteca
            </p>
            <p className="truncate text-sm font-bold text-white">{topGame.canonical_title}</p>
          </div>
          <span className="shrink-0 text-sm font-extrabold tabular-nums text-ink-primary">
            {formatPlaytime(topGame.total_playtime_seconds)}
          </span>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 pt-2">
        <Link
          to="/statistics"
          className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-surface px-4 py-2 text-xs font-semibold text-ink-primary/85 transition hover:border-accent hover:text-white"
        >
          <BarChart3 className="h-3.5 w-3.5" />
          Estatísticas completas
        </Link>
        <Link
          to="/console"
          className="inline-flex items-center gap-1.5 rounded-xl action-accent px-4 py-2 text-xs font-semibold transition"
        >
          <MonitorPlay className="h-3.5 w-3.5" />
          Abrir Modo Console
        </Link>
      </div>
    </div>
  );

  const slides = [
    renderSlideOverview,
    renderSlideMvp,
    renderSlideTopAndSagas,
    renderSlideDna,
    renderSlideCard,
  ];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-canvas p-6">
      <div className="mx-auto w-full max-w-[1920px] space-y-6 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1
              className="flex items-center gap-2 text-xl font-bold text-ink-primary"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              <Sparkles className="h-5 w-5 text-accent" />
              N.o.e.L Replay
            </h1>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Retrospectiva visual 100% calculada com seus dados locais (use ← e → para navegar).
            </p>
          </div>

          <button
            type="button"
            onClick={() => setPosterMode((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-surface px-3 py-1.5 text-xs font-medium text-ink-primary/85 transition hover:border-accent hover:text-white"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            {posterMode ? 'Modo Slides' : 'Ver tudo em uma página'}
          </button>
        </div>

        {posterMode ? (
          <div className="grid gap-6 2xl:grid-cols-2">
            <div className="2xl:col-span-2">{renderSlideOverview()}</div>
            {renderSlideMvp()}
            {renderSlideTopAndSagas()}
            {renderSlideDna()}
            {renderSlideCard()}
          </div>
        ) : (
          <div className="space-y-5">
            <nav aria-label="Capítulos do Replay" className="grid grid-cols-5 gap-2">
              {SLIDE_TITLES.map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  aria-current={idx === slideIndex ? 'step' : undefined}
                  onClick={() => setSlideIndex(idx)}
                  className={`flex min-w-0 items-center gap-2 rounded-xl border p-3 text-left text-xs font-semibold transition-colors ${idx === slideIndex ? 'border-accent bg-accent/15 text-ink-primary' : 'border-subtle-border bg-surface text-ink-secondary hover:border-accent'}`}
                >
                  <span className="text-xs font-bold tabular-nums text-accent">0{idx + 1}</span>
                  {label}
                </button>
              ))}
            </nav>
            {/* Active Slide */}
            <div aria-live="polite">{slides[slideIndex]()}</div>

            {/* Prev / Next Controls */}
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                disabled={slideIndex === 0}
                onClick={prevSlide}
                className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-surface px-4 py-2 text-xs font-semibold text-ink-primary/85 transition hover:border-accent hover:text-white disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" />
                Anterior
              </button>

              <span className="text-xs tabular-nums text-ink-secondary">
                {slideIndex + 1} / {SLIDE_TITLES.length}
              </span>

              <button
                type="button"
                disabled={slideIndex === SLIDE_TITLES.length - 1}
                onClick={nextSlide}
                className="inline-flex items-center gap-1.5 rounded-xl action-accent px-4 py-2 text-xs font-semibold transition"
              >
                Próximo
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
