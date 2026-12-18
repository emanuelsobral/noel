import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  CalendarDays,
  Clock,
  Crown,
  Gamepad2,
  HardDrive,
  Library,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Notice } from '../components/Feedback';

import { GameArtwork } from '../components/GameArtwork';
import {
  BACKLOG_LABELS,
  formatDateTimePtBr,
  formatPlaytime,
  providerDisplayName,
} from '../lib/format';
import { nexusApi } from '../lib/ipc';
import type { BacklogStatus, PlaySessionStatus } from '../types/ipc';

const PLATFORM_COLORS: Record<string, string> = {
  steam: '#4C82FF',
  epic: '#A855F7',
  gog: '#C084FC',
  xbox: '#2FD187',
  ea: '#F97316',
  ubisoft: '#38BDF8',
  battlenet: '#00AEFF',
  rockstar: '#F5B749',
  amazon: '#FBBF24',
  riot: '#F05D6C',
  classics: '#EC4899',
  recomps: '#14B8A6',
  hydra: '#FB7185',
  gamewave: '#22D3EE',
  manual: '#94A0B8',
};

const BACKLOG_COLORS: Record<BacklogStatus, string> = {
  playing: '#4C82FF',
  replaying: '#38BDF8',
  completed: '#2FD187',
  completed_100: '#F5B749',
  plan_to_play: '#A855F7',
  paused: '#FB923C',
  dropped: '#F05D6C',
  never_played: '#4E5A73',
};

const SESSION_STATUS: Record<PlaySessionStatus, { label: string; cls: string }> = {
  active: {
    label: 'Jogando agora',
    cls: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300',
  },
  completed: { label: 'Concluída', cls: 'border-subtle-border bg-elevated text-ink-secondary' },
  recovered: { label: 'Recuperada', cls: 'border-amber-400/40 bg-amber-500/15 text-amber-300' },
};

type StatsSection = 'week' | 'ranking' | 'platforms' | 'sessions';

export function StatisticsPage() {
  const navigate = useNavigate();
  const [section, setSection] = useState<StatsSection>('week');

  const statsQuery = useQuery({
    queryKey: ['gamer-statistics'],
    queryFn: nexusApi.getGamerStatistics,
  });

  const data = statsQuery.data;

  if (statsQuery.isLoading) {
    return (
      <div
        role="status"
        aria-label="Carregando estatísticas"
        className="min-h-0 flex-1 overflow-y-auto bg-canvas p-6"
      >
        <div className="mx-auto w-full max-w-[1920px] space-y-6">
          <div className="h-24 noel-skeleton rounded-2xl bg-surface" />
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {['s1', 's2', 's3', 's4'].map((k) => (
              <div key={k} className="h-24 noel-skeleton rounded-2xl bg-surface" />
            ))}
          </div>
          <div className="h-80 noel-skeleton rounded-3xl bg-surface" />
        </div>
      </div>
    );
  }

  if (statsQuery.isError || !data) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center bg-canvas p-8 text-center">
        <Notice tone="error">Não foi possível carregar as estatísticas gamer.</Notice>
      </div>
    );
  }

  const weeklyGames = data.weekly_top_games ?? [];
  const weeklyTotal = Math.max(1, data.weekly_total_seconds ?? 0);
  const topGames = data.top_played_games ?? [];
  const platforms = [...(data.platform_breakdown ?? [])].sort(
    (a, b) => b.playtime_seconds - a.playtime_seconds,
  );
  const totalPlatformPlaytime = Math.max(
    1,
    platforms.reduce((sum, p) => sum + p.playtime_seconds, 0),
  );
  const backlogItems = [...(data.backlog_breakdown ?? [])].sort((a, b) => b.count - a.count);
  const totalBacklogGames = Math.max(
    1,
    backlogItems.reduce((sum, b) => sum + b.count, 0),
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-canvas p-6 text-ink-primary">
      <div className="mx-auto w-full max-w-[1920px] space-y-6 pb-8">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-subtle-border pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <BarChart3 className="h-5 w-5 text-accent" />
              <h1
                className="text-2xl font-extrabold tracking-tight text-ink-primary"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Estatísticas e Perfil Gamer
              </h1>
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              Sua semana, seus recordes e o tempo que você dedica a cada plataforma.
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('/replay')}
            className="inline-flex items-center gap-2 rounded-xl action-accent px-4 py-2 text-xs font-bold shadow-lg transition"
          >
            <Sparkles className="h-4 w-4" />
            Abrir N.o.e.L Replay
          </button>
        </div>

        {/* Top KPI Cards */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-2xl border border-subtle-border bg-surface p-4">
            <div className="flex items-center justify-between text-xs text-ink-secondary">
              <span>Tempo total jogado</span>
              <Clock className="h-4 w-4 text-accent" />
            </div>
            <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink-primary">
              {formatPlaytime(data.total_playtime_seconds)}
            </p>
          </div>
          <div className="rounded-2xl border border-subtle-border bg-surface p-4">
            <div className="flex items-center justify-between text-xs text-ink-secondary">
              <span>Jogos na biblioteca</span>
              <Library className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink-primary">
              {data.total_owned_games}
              <span className="ml-1.5 text-xs font-medium text-ink-secondary">
                ({data.installed_games} instalados)
              </span>
            </p>
          </div>
          <div className="rounded-2xl border border-subtle-border bg-surface p-4">
            <div className="flex items-center justify-between text-xs text-ink-secondary">
              <span>Conquistas obtidas</span>
              <Trophy className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-amber-300">
              {data.unlocked_achievements.toLocaleString('pt-BR')}
              <span className="ml-1.5 text-xs font-medium text-ink-secondary">
                · {data.perfect_games_count} 100%
              </span>
            </p>
          </div>
          <div className="rounded-2xl border border-subtle-border bg-surface p-4">
            <div className="flex items-center justify-between text-xs text-ink-secondary">
              <span>Sessões registradas</span>
              <HardDrive className="h-4 w-4 text-ink-secondary" />
            </div>
            <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink-primary">
              {data.total_sessions_count}
              <span className="ml-1.5 text-xs font-medium text-ink-secondary">
                · {data.completed_games_count} zerados
              </span>
            </p>
          </div>
        </div>

        {/* Big Picture-aligned Section Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ['week', 'Sua semana', CalendarDays],
              ['ranking', 'Mais jogados', Crown],
              ['platforms', 'Plataformas & Backlog', Gamepad2],
              ['sessions', 'Sessões recentes', Activity],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              aria-pressed={section === key}
              onClick={() => setSection(key)}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
                section === key
                  ? 'border-accent action-accent shadow-sm'
                  : 'border-subtle-border bg-surface text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* SECTION 1: SUA SEMANA */}
        {section === 'week' && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 rounded-3xl border border-subtle-border bg-surface p-6 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2
                    className="text-lg font-extrabold text-ink-primary"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Últimos 7 dias
                  </h2>
                  <p className="text-xs text-ink-secondary">
                    {formatPlaytime(data.weekly_total_seconds ?? 0)} em{' '}
                    {data.weekly_sessions_count ?? 0}{' '}
                    {(data.weekly_sessions_count ?? 0) === 1 ? 'sessão' : 'sessões'} registradas
                  </p>
                </div>
              </div>

              {weeklyGames.length === 0 ? (
                <p className="rounded-2xl border border-subtle-border bg-canvas/60 p-6 text-sm text-ink-secondary">
                  Nenhuma sessão registrada nos últimos 7 dias. Jogue pelo NEXUS para acompanhar sua
                  semana aqui.
                </p>
              ) : (
                <div className="space-y-3">
                  {weeklyGames.map((item) => {
                    const pct = Math.max(
                      4,
                      Math.round((item.weekly_playtime_seconds / weeklyTotal) * 100),
                    );
                    return (
                      <Link
                        key={item.game_id}
                        to={`/game/${item.game_id}`}
                        className="group flex items-center gap-4 rounded-2xl border border-subtle-border bg-canvas/70 p-3 transition hover:border-accent/70 hover:bg-elevated"
                      >
                        <div className="h-16 w-12 shrink-0 overflow-hidden rounded-lg border border-subtle-border bg-surface">
                          <GameArtwork
                            gameId={item.game_id}
                            title={item.canonical_title}
                            providerId={item.primary_provider_id}
                            hasArtwork={Boolean(item.cover_cache_path)}
                            artworkPath={item.cover_cache_path}
                            kind="cover"
                            fit="poster"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-3">
                            <p className="truncate text-sm font-bold text-ink-primary group-hover:text-accent">
                              {item.canonical_title}
                            </p>
                            <span className="shrink-0 text-xs font-bold tabular-nums text-ink-primary">
                              {formatPlaytime(item.weekly_playtime_seconds)}
                            </span>
                          </div>
                          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface">
                            <div
                              className="h-full rounded-full bg-accent transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col justify-between rounded-3xl border border-accent/35 bg-gradient-to-br from-surface via-elevated to-canvas p-7 lg:col-span-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/15 px-3 py-1 text-[11px] font-bold text-ink-primary">
                  <Sparkles className="h-3.5 w-3.5 text-accent" />
                  Retrospectiva interativa
                </span>
                <h3
                  className="mt-4 text-2xl font-extrabold text-ink-primary"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  N.o.e.L Replay
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                  Reviva seu protagonista, os jogos que mais marcaram sua jornada, suas sagas
                  favoritas e o retrato completo da sua biblioteca.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/replay')}
                className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl action-accent px-5 py-3 text-sm font-bold shadow-xl transition"
              >
                <Sparkles className="h-4 w-4" />
                Iniciar N.o.e.L Replay
              </button>
            </div>
          </div>
        )}

        {/* SECTION 2: MAIS JOGADOS (2:3 Visual Poster Ranking) */}
        {section === 'ranking' && (
          <section className="space-y-4">
            <div className="flex items-center gap-3">
              <Crown className="h-5 w-5 text-amber-300" />
              <h2 className="text-xl font-bold">Hall da Fama</h2>
              <span className="text-xs text-ink-secondary">Por tempo jogado</span>
            </div>
            {!topGames.length && (
              <p className="text-sm text-ink-secondary">Ainda não há tempo de jogo registrado.</p>
            )}{' '}
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {topGames.map((game, idx) => (
                <Link
                  key={game.game_id}
                  to={`/game/${game.game_id}`}
                  className="group relative flex flex-col overflow-hidden rounded-2xl border border-subtle-border bg-surface transition-all duration-200 hover:-translate-y-1.5 hover:scale-[1.02] hover:border-accent hover:ring-2 hover:ring-accent/45 hover:shadow-2xl"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden bg-elevated">
                    <GameArtwork
                      gameId={game.game_id}
                      title={game.canonical_title}
                      providerId={game.primary_provider_id}
                      hasArtwork={Boolean(game.cover_cache_path)}
                      artworkPath={game.cover_cache_path}
                      kind="cover"
                      fit="poster"
                    />

                    <span
                      className={`absolute left-2.5 top-2.5 rounded-lg border px-2.5 py-0.5 text-xs font-extrabold tabular-nums shadow-md backdrop-blur-md ${
                        idx === 0
                          ? 'border-amber-400/70 bg-amber-500/90 text-black'
                          : idx === 1
                            ? 'border-slate-300/70 bg-slate-200/90 text-black'
                            : idx === 2
                              ? 'border-amber-700/70 bg-amber-700/90 text-white'
                              : 'border-white/15 bg-black/75 text-white'
                      }`}
                    >
                      #{idx + 1}
                    </span>
                  </div>
                  <div className="p-3">
                    <p className="line-clamp-2 text-xs font-bold leading-snug text-ink-primary">
                      {game.canonical_title}
                    </p>
                    <p className="mt-1 text-xs font-extrabold tabular-nums text-accent">
                      {formatPlaytime(game.total_playtime_seconds)}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* SECTION 3: PLATAFORMAS & BACKLOG */}
        {section === 'platforms' && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4 rounded-3xl border border-subtle-border bg-surface p-6">
              <h2 className="text-base font-bold text-ink-primary">Tempo jogado por plataforma</h2>
              <div className="space-y-3">
                {platforms.map((p) => {
                  const pct = Math.max(
                    3,
                    Math.round((p.playtime_seconds / totalPlatformPlaytime) * 100),
                  );
                  const color = PLATFORM_COLORS[p.provider_id] ?? '#4C82FF';
                  return (
                    <div key={p.provider_id} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-ink-primary">
                          {providerDisplayName(p.provider_id)} · {p.games_count} jogos
                        </span>
                        <span className="font-bold tabular-nums text-ink-secondary">
                          {formatPlaytime(p.playtime_seconds)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-canvas">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-4 rounded-3xl border border-subtle-border bg-surface p-6">
              <h2 className="text-base font-bold text-ink-primary">Status na biblioteca</h2>
              <div className="space-y-3">
                {backlogItems.map((b) => {
                  const pct = Math.max(3, Math.round((b.count / totalBacklogGames) * 100));
                  const color = BACKLOG_COLORS[b.status] ?? '#4C82FF';
                  return (
                    <div key={b.status} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-ink-primary">
                          {BACKLOG_LABELS[b.status]}
                        </span>
                        <span className="font-bold tabular-nums text-ink-secondary">
                          {b.count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-canvas">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* SECTION 4: SESSÕES RECENTES */}
        {section === 'sessions' && (
          <div className="space-y-2.5 rounded-3xl border border-subtle-border bg-surface p-6">
            <h2 className="mb-3 text-base font-bold text-ink-primary">Sessões recentes</h2>
            {(data.recent_sessions ?? []).length === 0 ? (
              <p className="text-sm text-ink-secondary">Nenhuma sessão registrada ainda.</p>
            ) : (
              (data.recent_sessions ?? []).map((sess) => {
                const st = SESSION_STATUS[sess.status] ?? SESSION_STATUS.completed;
                return (
                  <Link
                    key={sess.id}
                    to={`/game/${sess.game_id}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle-border bg-canvas/70 px-4 py-3 transition hover:border-accent/60 hover:bg-elevated"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-ink-primary">
                        {sess.game_title}
                      </p>
                      <p className="text-xs text-ink-secondary">
                        {formatDateTimePtBr(sess.started_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-bold tabular-nums text-ink-primary">
                        {formatPlaytime(sess.duration_seconds)}
                      </span>
                      <span
                        className={`rounded-lg border px-2.5 py-0.5 text-[11px] font-semibold ${st.cls}`}
                      >
                        {st.label}
                      </span>
                    </div>
                  </Link>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
