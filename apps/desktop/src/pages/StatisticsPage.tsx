import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowUpRight,
  Award,
  CalendarDays,
  Clock,
  Compass,
  Crown,
  Flame,
  Gamepad2,
  HardDrive,
  Layers,
  Library,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { GameArtwork } from '../components/GameArtwork';
import {
  BACKLOG_LABELS,
  formatBytes,
  formatDateTimePtBr,
  formatPlaytime,
  providerDisplayName,
} from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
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
  hytale: '#34D399',
  horizon: '#84CC16',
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

const SESSION_STATUS_LABELS: Record<PlaySessionStatus, { label: string; cls: string }> = {
  active: { label: 'Jogando agora', cls: 'border-[#2FD187]/40 bg-[#2FD187]/15 text-[#2FD187]' },
  completed: { label: 'Concluída', cls: 'border-[#232B3D] bg-[#181E2B] text-[#94A0B8]' },
  recovered: { label: 'Recuperada', cls: 'border-[#F5B749]/40 bg-[#F5B749]/15 text-[#FDE3AC]' },
};

type PlatformMetric = 'playtime' | 'games' | 'installed';

function formatDurationCompact(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs === 0) return `${mins} min`;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function platformColor(providerId: string | null | undefined): string {
  if (!providerId) return '#4C82FF';
  return PLATFORM_COLORS[providerId] ?? '#64748B';
}

export function StatisticsPage() {
  const navigate = useNavigate();
  const liveSession = useUiStore((s) => s.activeSession);
  const resetFilters = useUiStore((s) => s.resetFilters);
  const setProviderFilter = useUiStore((s) => s.setProviderFilter);
  const setBacklogFilter = useUiStore((s) => s.setBacklogFilter);

  const [platformMetric, setPlatformMetric] = useState<PlatformMetric>('playtime');
  const [showAllSessions, setShowAllSessions] = useState(false);

  const statsQuery = useQuery({
    queryKey: ['gamer-statistics'],
    queryFn: () => nexusApi.getGamerStatistics(),
  });

  const dashboardQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => nexusApi.getDashboardSummary(),
  });

  const achievementsQuery = useQuery({
    queryKey: ['achievements-overview', 'all'],
    queryFn: () => nexusApi.getAchievementsOverview(null),
  });

  const stats = statsQuery.data;
  const dashboard = dashboardQuery.data;
  const achOverview = achievementsQuery.data;

  const topGames = stats?.top_played_games ?? [];
  const weeklyTopGames = stats?.weekly_top_games ?? [];
  const weeklyTotalSeconds = stats?.weekly_total_seconds ?? 0;
  const weeklySessionsCount = stats?.weekly_sessions_count ?? 0;
  const maxWeeklySeconds = useMemo(
    () => weeklyTopGames.reduce((m, g) => Math.max(m, g.weekly_playtime_seconds), 0),
    [weeklyTopGames],
  );
  const topOne = topGames[0] ?? null;
  const podiumGames = topGames.slice(0, 3);
  const remainingTopGames = topGames.slice(3, 10);
  const maxTopSeconds = topOne?.total_playtime_seconds ?? 1;

  // Platform breakdown sorted by the chosen metric
  const sortedPlatforms = useMemo(() => {
    const raw = [...(stats?.platform_breakdown ?? [])];
    if (platformMetric === 'playtime') {
      return raw
        .filter((p) => p.playtime_seconds > 0)
        .sort((a, b) => b.playtime_seconds - a.playtime_seconds);
    }
    if (platformMetric === 'installed') {
      return raw
        .filter((p) => p.installed_count > 0)
        .sort((a, b) => b.installed_count - a.installed_count);
    }
    return raw.sort((a, b) => b.games_count - a.games_count);
  }, [stats?.platform_breakdown, platformMetric]);

  const platformMetricTotal = useMemo(() => {
    return sortedPlatforms.reduce((acc, p) => {
      if (platformMetric === 'playtime') return acc + p.playtime_seconds;
      if (platformMetric === 'installed') return acc + p.installed_count;
      return acc + p.games_count;
    }, 0);
  }, [sortedPlatforms, platformMetric]);

  const primaryPlatform = useMemo(() => {
    const byPlaytime = [...(stats?.platform_breakdown ?? [])].sort(
      (a, b) => b.playtime_seconds - a.playtime_seconds,
    );
    if (byPlaytime[0] && byPlaytime[0].playtime_seconds > 0) {
      return providerDisplayName(byPlaytime[0].provider_id);
    }
    const byCount = [...(stats?.platform_breakdown ?? [])].sort(
      (a, b) => b.games_count - a.games_count,
    );
    return byCount[0] ? providerDisplayName(byCount[0].provider_id) : null;
  }, [stats?.platform_breakdown]);

  // Backlog split: active/engaged statuses vs untouched ("never_played") so scale is never crushed
  const backlogData = useMemo(() => {
    const items = stats?.backlog_breakdown ?? [];
    const neverPlayed = items.find((b) => b.status === 'never_played')?.count ?? 0;
    const engagedOrder: BacklogStatus[] = [
      'playing',
      'replaying',
      'completed_100',
      'completed',
      'plan_to_play',
      'paused',
      'dropped',
    ];
    const engaged = engagedOrder
      .map((st) => ({
        status: st,
        count: items.find((b) => b.status === st)?.count ?? 0,
      }))
      .filter((x) => x.count > 0);
    const engagedTotal = engaged.reduce((acc, x) => acc + x.count, 0);
    return { neverPlayed, engaged, engagedTotal };
  }, [stats?.backlog_breakdown]);

  // Genre DNA from dashboard shelves (real playtime per genre)
  const genreDna = useMemo(() => {
    const shelves = dashboard?.genre_shelves ?? [];
    const maxSec = shelves.reduce((m, g) => Math.max(m, g.total_playtime_seconds), 0) || 1;
    return shelves.slice(0, 6).map((g) => ({
      ...g,
      pctOfTop: Math.max(8, Math.round((g.total_playtime_seconds / maxSec) * 100)),
    }));
  }, [dashboard?.genre_shelves]);

  // Derived real KPIs
  const totalOwned = stats?.total_owned_games ?? 0;
  const playedCount = stats?.played_games_count ?? 0;
  const exploredPct = totalOwned > 0 ? Math.round((playedCount / totalOwned) * 100) : 0;
  const avgPlaytimePerPlayed =
    playedCount > 0 ? Math.round((stats?.total_playtime_seconds ?? 0) / playedCount) : 0;
  const achTotal = stats?.total_achievements ?? 0;
  const achUnlocked = stats?.unlocked_achievements ?? 0;
  const achPct = achTotal > 0 ? Math.round((achUnlocked / achTotal) * 100) : 0;

  const activeDisplay = liveSession?.active
    ? {
        game_id: liveSession.game_id,
        game_title: liveSession.game_title,
        provider_id: liveSession.provider_id,
        exe_name: liveSession.exe_name,
        duration_seconds: liveSession.duration_seconds,
      }
    : stats?.active_session
      ? {
          game_id: stats.active_session.game_id,
          game_title: stats.active_session.game_title,
          provider_id: stats.active_session.provider_id,
          exe_name: stats.active_session.exe_name,
          duration_seconds: stats.active_session.duration_seconds,
        }
      : null;

  const openFilteredLibraryByProvider = (providerId: string) => {
    resetFilters();
    setProviderFilter(providerId);
    navigate('/library');
  };

  const openFilteredLibraryByBacklog = (status: BacklogStatus) => {
    resetFilters();
    setBacklogFilter(status);
    navigate('/library');
  };

  const recentSessions = stats?.recent_sessions ?? [];
  const visibleSessions = showAllSessions ? recentSessions : recentSessions.slice(0, 8);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-[#090B10]">
      <div className="mx-auto max-w-7xl space-y-6 p-6 pb-10">
        {/* Atmospheric Gamer Profile Hero */}
        <section className="relative overflow-hidden rounded-2xl border border-[#232B3D] bg-[#11151E]">
          {topOne?.cover_cache_path && (
            <div className="pointer-events-none absolute -inset-8 scale-110 opacity-20 blur-3xl">
              <GameArtwork
                gameId={topOne.game_id}
                title={topOne.canonical_title}
                providerId={topOne.primary_provider_id}
                hasArtwork={Boolean(topOne.cover_cache_path)}
                artworkPath={topOne.cover_cache_path}
                kind="cover"
              />
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0D111A] via-[#0D111A]/90 to-[#0D111A]/65" />

          <div className="relative flex flex-col justify-between gap-6 p-6 lg:flex-row lg:items-center">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4C82FF]/40 bg-[#4C82FF]/15 px-3 py-1 text-[11px] font-semibold text-[#CFE0FF]">
                  <Sparkles className="h-3 w-3 text-[#4C82FF]" />
                  Perfil Gamer NEXUS
                </span>
                {primaryPlatform && (
                  <span className="rounded-full border border-[#232B3D] bg-[#090B10]/70 px-3 py-1 text-[11px] text-[#94A0B8]">
                    Ecossistema principal:{' '}
                    <strong className="text-[#EEF2FA]">{primaryPlatform}</strong>
                  </span>
                )}
              </div>

              <div>
                <h1
                  className="text-2xl font-bold tracking-tight text-[#EEF2FA] sm:text-3xl"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Estatísticas e Perfil Gamer
                </h1>
                <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#94A0B8] sm:text-sm">
                  {stats
                    ? `${formatPlaytime(stats.total_playtime_seconds)} registradas em ${playedCount} ${
                        playedCount === 1 ? 'título jogado' : 'títulos jogados'
                      }, com ${achUnlocked.toLocaleString('pt-BR')} conquistas desbloqueadas e ${
                        stats.perfect_games_count
                      } ${stats.perfect_games_count === 1 ? 'jogo 100%' : 'jogos 100%'}.`
                    : 'Carregando panorama completo do seu perfil gamer...'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <Link
                  to="/achievements"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F5B749]/40 bg-[#F5B749]/12 px-3.5 py-2 text-xs font-semibold text-[#FDE3AC] transition hover:bg-[#F5B749]/20"
                >
                  <Trophy className="h-3.5 w-3.5 text-[#F5B749]" />
                  Galeria de Conquistas
                </Link>
                <Link
                  to="/storage"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#161C29]/90 px-3.5 py-2 text-xs font-medium text-[#CBD5E8] transition hover:border-[#4C82FF] hover:text-white"
                >
                  <HardDrive className="h-3.5 w-3.5 text-[#2FD187]" />
                  Armazenamento
                  {dashboard && dashboard.total_installed_bytes > 0 && (
                    <span className="tabular-nums text-[#6E7C99]">
                      ({formatBytes(dashboard.total_installed_bytes)})
                    </span>
                  )}
                </Link>
              </div>
            </div>

            {/* #1 Most Played Spotlight Mini-Card */}
            {topOne && (
              <Link
                to={`/game/${topOne.game_id}`}
                className="group flex shrink-0 items-center gap-4 rounded-xl border border-[#F5B749]/35 bg-[#0D1017]/90 p-3.5 backdrop-blur-md transition hover:border-[#F5B749]/75 lg:w-80"
              >
                <div className="relative aspect-[2/3] w-16 shrink-0 overflow-hidden rounded-lg border border-[#2A344B] bg-[#141925] shadow-lg">
                  {topOne.cover_cache_path && (
                    <div className="pointer-events-none absolute inset-0 scale-110 opacity-35 blur-md">
                      <GameArtwork
                        gameId={topOne.game_id}
                        title={topOne.canonical_title}
                        providerId={topOne.primary_provider_id}
                        hasArtwork
                        artworkPath={topOne.cover_cache_path}
                        kind="cover"
                        fit="cover"
                      />
                    </div>
                  )}
                  <GameArtwork
                    gameId={topOne.game_id}
                    title={topOne.canonical_title}
                    providerId={topOne.primary_provider_id}
                    hasArtwork={Boolean(topOne.cover_cache_path)}
                    artworkPath={topOne.cover_cache_path}
                    kind="cover"
                    fit="contain"
                    className="relative z-10"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#F5B749]">
                    <Crown className="h-3 w-3" />
                    #1 Mais Jogado
                  </span>
                  <p className="mt-1 line-clamp-2 text-sm font-bold text-[#EEF2FA] group-hover:text-[#7AA2FF]">
                    {topOne.canonical_title}
                  </p>
                  <p className="mt-1 text-xs font-semibold tabular-nums text-[#2FD187]">
                    {formatPlaytime(topOne.total_playtime_seconds)}
                  </p>
                  <p className="text-[11px] text-[#6E7C99]">
                    {providerDisplayName(topOne.primary_provider_id)}
                  </p>
                </div>
              </Link>
            )}
          </div>
        </section>

        {/* Live Session Banner */}
        {activeDisplay && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2FD187]/45 bg-gradient-to-r from-[#10261D] to-[#11151E] px-5 py-3.5">
            <div className="flex items-center gap-3">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#2FD187]" />
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#2FD187]">
                  Sessão ativa agora
                </div>
                <div className="text-sm font-semibold text-[#EEF2FA]">
                  <Link to={`/game/${activeDisplay.game_id}`} className="hover:underline">
                    {activeDisplay.game_title}
                  </Link>{' '}
                  <span className="text-xs font-normal text-[#94A0B8]">
                    · {providerDisplayName(activeDisplay.provider_id)}
                    {activeDisplay.exe_name ? ` (${activeDisplay.exe_name})` : ''}
                  </span>
                </div>
              </div>
            </div>
            <div className="rounded-lg border border-[#2FD187]/35 bg-[#090B10]/70 px-3 py-1.5 text-xs font-bold tabular-nums text-[#2FD187]">
              {formatDurationCompact(activeDisplay.duration_seconds)} nesta sessão
            </div>
          </div>
        )}

        {/* 4 Rich KPI Cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span className="font-medium">Tempo Total Jogado</span>
              <div className="rounded-lg bg-[#4C82FF]/15 p-1.5 text-[#4C82FF]">
                <Clock className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2.5 text-2xl font-bold tabular-nums text-[#EEF2FA]">
              {formatPlaytime(stats?.total_playtime_seconds ?? 0)}
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums text-[#6E7C99]">
              <span>Monitor NEXUS: {formatDurationCompact(stats?.nexus_tracked_seconds ?? 0)}</span>
              <span>{stats?.total_sessions_count ?? 0} sessões</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span className="font-medium">Exploração da Biblioteca</span>
              <div className="rounded-lg bg-[#2FD187]/15 p-1.5 text-[#2FD187]">
                <Library className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums text-[#EEF2FA]">
                {playedCount.toLocaleString('pt-BR')}
              </span>
              <span className="text-xs tabular-nums text-[#6E7C99]">
                de {totalOwned.toLocaleString('pt-BR')} ({exploredPct}%)
              </span>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2436]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#2FD187] to-[#4C82FF]"
                style={{
                  width: `${Math.min(100, Math.max(exploredPct, playedCount > 0 ? 4 : 0))}%`,
                }}
              />
            </div>
            <p className="mt-1.5 text-[11px] tabular-nums text-[#6E7C99]">
              {(stats?.installed_games ?? 0).toLocaleString('pt-BR')} instalados neste PC
            </p>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span className="font-medium">Troféus e Conquistas</span>
              <div className="rounded-lg bg-[#F5B749]/15 p-1.5 text-[#F5B749]">
                <Award className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2.5 flex items-baseline gap-2">
              <span className="text-2xl font-bold tabular-nums text-[#EEF2FA]">
                {achUnlocked.toLocaleString('pt-BR')}
              </span>
              {achTotal > 0 && (
                <span className="text-xs tabular-nums text-[#6E7C99]">
                  / {achTotal.toLocaleString('pt-BR')} ({achPct}%)
                </span>
              )}
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2436]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#F5B749] to-[#FFD67A]"
                style={{ width: `${Math.min(100, achPct)}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] tabular-nums text-[#6E7C99]">
              {stats?.perfect_games_count ?? 0} jogos 100%
              {achOverview && achOverview.rare_unlocked_count > 0
                ? ` · ${achOverview.rare_unlocked_count} raras (≤10%)`
                : ''}
            </p>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span className="font-medium">Média & Conclusões</span>
              <div className="rounded-lg bg-[#A855F7]/15 p-1.5 text-[#C084FC]">
                <Gamepad2 className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2.5 text-2xl font-bold tabular-nums text-[#EEF2FA]">
              {avgPlaytimePerPlayed > 0 ? formatPlaytime(avgPlaytimePerPlayed) : '—'}
            </div>
            <p className="mt-2 text-[11px] tabular-nums text-[#6E7C99]">
              Média por jogo jogado · {(stats?.completed_games_count ?? 0).toLocaleString('pt-BR')}{' '}
              zerados
            </p>
          </div>
        </section>

        {statsQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="h-96 animate-pulse rounded-2xl bg-[#11151E] lg:col-span-7" />
            <div className="h-96 animate-pulse rounded-2xl bg-[#11151E] lg:col-span-5" />
          </div>
        ) : (
          <>
            {/* Mais Jogados da Semana (Últimos 7 dias) — logo após os big numbers */}
            <section className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 text-[#2FD187]" />
                  <h2 className="text-sm font-semibold text-[#EEF2FA]">Mais jogados da semana</h2>
                  <span className="rounded-full border border-[#232B3D] bg-[#0D1017] px-2 py-0.5 text-[10px] font-medium text-[#94A0B8]">
                    Últimos 7 dias
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11px] tabular-nums text-[#94A0B8]">
                  {weeklyTotalSeconds > 0 ? (
                    <span>
                      <strong className="text-[#2FD187]">
                        {formatDurationCompact(weeklyTotalSeconds)}
                      </strong>{' '}
                      em {weeklySessionsCount} {weeklySessionsCount === 1 ? 'sessão' : 'sessões'}{' '}
                      nesta semana
                    </span>
                  ) : (
                    <span className="text-[#6E7C99]">
                      Baseado nas sessões NEXUS e atividade recente
                    </span>
                  )}
                </div>
              </div>

              {weeklyTopGames.length === 0 ? (
                <div className="mt-4 rounded-xl border border-[#232B3D] bg-[#0D1017] p-6 text-center text-xs text-[#94A0B8]">
                  Nenhum jogo iniciado nos últimos 7 dias. Assim que você jogar com o NEXUS aberto
                  ou sincronizar sua atividade recente, seus destaques da semana aparecerão aqui.
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {weeklyTopGames.map((g, idx) => {
                    const hasWeeklyTime = g.weekly_playtime_seconds > 0;
                    const barPct =
                      hasWeeklyTime && maxWeeklySeconds > 0
                        ? Math.max(
                            8,
                            Math.round((g.weekly_playtime_seconds / maxWeeklySeconds) * 100),
                          )
                        : 0;
                    const color = platformColor(g.primary_provider_id);

                    return (
                      <Link
                        key={g.game_id}
                        to={`/game/${g.game_id}`}
                        className="group flex items-center gap-3.5 rounded-xl border border-[#232B3D]/80 bg-[#0D1017] p-3 transition hover:border-[#2FD187]/60 hover:bg-[#131926]"
                      >
                        <div className="relative aspect-[2/3] w-14 shrink-0 overflow-hidden rounded-lg border border-[#232B3D] bg-[#0A0D14]">
                          {g.cover_cache_path && (
                            <div className="pointer-events-none absolute inset-0 scale-110 opacity-35 blur-sm">
                              <GameArtwork
                                gameId={g.game_id}
                                title={g.canonical_title}
                                providerId={g.primary_provider_id}
                                hasArtwork
                                artworkPath={g.cover_cache_path}
                                kind="cover"
                                fit="cover"
                              />
                            </div>
                          )}
                          <GameArtwork
                            gameId={g.game_id}
                            title={g.canonical_title}
                            providerId={g.primary_provider_id}
                            hasArtwork={Boolean(g.cover_cache_path)}
                            artworkPath={g.cover_cache_path}
                            kind="cover"
                            fit="contain"
                            className="relative z-10"
                          />
                          <span className="absolute left-1 top-1 z-20 rounded bg-[#090B10]/85 px-1.5 py-0.5 text-[10px] font-bold text-[#EEF2FA] backdrop-blur-xs">
                            #{idx + 1}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1">
                          <p
                            title={g.canonical_title}
                            className="line-clamp-1 text-xs font-semibold text-[#EEF2FA] group-hover:text-[#7AA2FF]"
                          >
                            {g.canonical_title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#6E7C99]">
                            {providerDisplayName(g.primary_provider_id)}
                            {g.last_played_at ? ` · ${formatDateTimePtBr(g.last_played_at)}` : ''}
                          </p>

                          <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                            {hasWeeklyTime ? (
                              <span className="font-bold tabular-nums text-[#2FD187]">
                                {formatDurationCompact(g.weekly_playtime_seconds)} na semana
                              </span>
                            ) : (
                              <span className="font-medium text-[#7AA2FF]">
                                Atividade nesta semana
                              </span>
                            )}
                            {g.weekly_sessions_count > 0 ? (
                              <span className="tabular-nums text-[10px] text-[#6E7C99]">
                                {g.weekly_sessions_count}{' '}
                                {g.weekly_sessions_count === 1 ? 'sessão' : 'sessões'}
                              </span>
                            ) : g.total_playtime_seconds > 0 ? (
                              <span className="tabular-nums text-[10px] text-[#6E7C99]">
                                Total: {formatPlaytime(g.total_playtime_seconds)}
                              </span>
                            ) : null}
                          </div>

                          {hasWeeklyTime && (
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2436]">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${barPct}%`, backgroundColor: color }}
                              />
                            </div>
                          )}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Row 1: Hall of Fame (Top Played with Real Covers) + Platforms Breakdown */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Hall da Fama — Top 10 Mais Jogados */}
              <section className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-5 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Flame className="h-4 w-4 text-[#F5B749]" />
                    <h2 className="text-sm font-semibold text-[#EEF2FA]">
                      Hall da Fama — Mais Jogados
                    </h2>
                  </div>
                  <span className="text-[11px] text-[#6E7C99]">
                    Horas conciliadas (Oficial + NEXUS)
                  </span>
                </div>

                {topGames.length === 0 ? (
                  <div className="mt-5 rounded-xl border border-[#232B3D] bg-[#0D1017] p-8 text-center text-xs text-[#94A0B8]">
                    Nenhum jogo com horas registradas ainda. Jogue pelo NEXUS ou sincronize sua
                    conta Steam/GOG para montar seu ranking.
                  </div>
                ) : (
                  <div className="mt-4 space-y-5">
                    {/* Podium #1 #2 #3 — True 2:3 Trophy Gallery with Zero-Crop Cover & Horizontal Support */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      {podiumGames.map((g, idx) => {
                        const rankStyles =
                          idx === 0
                            ? {
                                badge:
                                  'border-[#F5B749]/70 bg-[#1B1508]/90 text-[#F5B749] shadow-lg shadow-[#F5B749]/15',
                                border:
                                  'border-[#F5B749]/50 shadow-lg shadow-[#F5B749]/10 hover:border-[#F5B749]',
                                accent: '#F5B749',
                                label: '1º Lugar',
                              }
                            : idx === 1
                              ? {
                                  badge: 'border-[#CBD5E8]/55 bg-[#121722]/90 text-[#E2E8F4]',
                                  border: 'border-[#33415E] hover:border-[#94A0B8]',
                                  accent: '#CBD5E8',
                                  label: '2º Lugar',
                                }
                              : {
                                  badge: 'border-[#FB923C]/55 bg-[#1D130B]/90 text-[#FDBA74]',
                                  border: 'border-[#3B2E26] hover:border-[#FB923C]',
                                  accent: '#FB923C',
                                  label: '3º Lugar',
                                };
                        return (
                          <Link
                            key={g.game_id}
                            to={`/game/${g.game_id}`}
                            className={`group flex flex-col overflow-hidden rounded-xl border bg-[#0D1017] transition duration-200 hover:-translate-y-0.5 ${rankStyles.border}`}
                          >
                            <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#0A0D14]">
                              {g.cover_cache_path && (
                                <div className="pointer-events-none absolute -inset-3 scale-110 opacity-40 blur-xl">
                                  <GameArtwork
                                    gameId={g.game_id}
                                    title={g.canonical_title}
                                    providerId={g.primary_provider_id}
                                    hasArtwork
                                    artworkPath={g.cover_cache_path}
                                    kind="cover"
                                    fit="cover"
                                  />
                                </div>
                              )}
                              <GameArtwork
                                gameId={g.game_id}
                                title={g.canonical_title}
                                providerId={g.primary_provider_id}
                                hasArtwork={Boolean(g.cover_cache_path)}
                                artworkPath={g.cover_cache_path}
                                kind="cover"
                                fit="contain"
                                className="relative z-10 transition-transform duration-300 group-hover:scale-[1.03]"
                              />
                              <span
                                className={`absolute left-2.5 top-2.5 z-20 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold backdrop-blur-md ${rankStyles.badge}`}
                              >
                                {idx === 0 && <Crown className="h-3 w-3" />}#{idx + 1}
                              </span>
                            </div>
                            <div className="flex flex-1 flex-col justify-between gap-2 border-t border-[#232B3D]/70 bg-[#0D1017] p-3">
                              <p
                                title={g.canonical_title}
                                className="line-clamp-2 min-h-[2rem] text-xs font-semibold leading-snug text-[#EEF2FA] group-hover:text-[#7AA2FF]"
                              >
                                {g.canonical_title}
                              </p>
                              <div className="flex items-center justify-between gap-2 border-t border-[#232B3D]/50 pt-2 text-[11px]">
                                <span
                                  className="font-bold tabular-nums"
                                  style={{ color: rankStyles.accent }}
                                >
                                  {formatPlaytime(g.total_playtime_seconds)}
                                </span>
                                <span className="truncate text-[#6E7C99]">
                                  {providerDisplayName(g.primary_provider_id)}
                                </span>
                              </div>
                            </div>
                          </Link>
                        );
                      })}
                    </div>

                    {/* Positions #4 to #10 */}
                    {remainingTopGames.length > 0 && (
                      <div className="space-y-2">
                        {remainingTopGames.map((g, idx) => {
                          const rank = idx + 4;
                          const pct = Math.max(
                            4,
                            Math.round((g.total_playtime_seconds / maxTopSeconds) * 100),
                          );
                          const color = platformColor(g.primary_provider_id);
                          return (
                            <Link
                              key={g.game_id}
                              to={`/game/${g.game_id}`}
                              className="group flex items-center gap-3 rounded-xl border border-[#232B3D]/70 bg-[#0D1017] px-3 py-2 transition hover:border-[#4C82FF]/60 hover:bg-[#131926]"
                            >
                              <span className="w-6 shrink-0 text-center text-xs font-bold tabular-nums text-[#6E7C99]">
                                #{rank}
                              </span>
                              <div className="relative aspect-[2/3] w-10 shrink-0 overflow-hidden rounded border border-[#232B3D] bg-[#0A0D14]">
                                {g.cover_cache_path && (
                                  <div className="pointer-events-none absolute inset-0 scale-110 opacity-35 blur-sm">
                                    <GameArtwork
                                      gameId={g.game_id}
                                      title={g.canonical_title}
                                      providerId={g.primary_provider_id}
                                      hasArtwork
                                      artworkPath={g.cover_cache_path}
                                      kind="cover"
                                      fit="cover"
                                    />
                                  </div>
                                )}
                                <GameArtwork
                                  gameId={g.game_id}
                                  title={g.canonical_title}
                                  providerId={g.primary_provider_id}
                                  hasArtwork={Boolean(g.cover_cache_path)}
                                  artworkPath={g.cover_cache_path}
                                  kind="cover"
                                  fit="contain"
                                  className="relative z-10"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-xs font-semibold text-[#EEF2FA] group-hover:text-[#7AA2FF]">
                                    {g.canonical_title}
                                  </span>
                                  <span className="shrink-0 text-xs font-semibold tabular-nums text-[#CBD5E8]">
                                    {formatPlaytime(g.total_playtime_seconds)}
                                  </span>
                                </div>
                                <div className="mt-1.5 flex items-center gap-2">
                                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#1C2436]">
                                    <div
                                      className="h-full rounded-full"
                                      style={{ width: `${pct}%`, backgroundColor: color }}
                                    />
                                  </div>
                                  <span className="shrink-0 text-[10px] text-[#6E7C99]">
                                    {providerDisplayName(g.primary_provider_id)}
                                  </span>
                                </div>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Ecossistemas e Plataformas (Interactive Metric Switcher) */}
              <section className="flex flex-col rounded-2xl border border-[#232B3D] bg-[#11151E] p-5 lg:col-span-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-[#4C82FF]" />
                    <h2 className="text-sm font-semibold text-[#EEF2FA]">Por Plataforma</h2>
                  </div>

                  <div className="inline-flex rounded-lg border border-[#232B3D] bg-[#090B10] p-0.5 text-[11px]">
                    {(
                      [
                        { id: 'playtime', label: 'Horas' },
                        { id: 'games', label: 'Jogos' },
                        { id: 'installed', label: 'Instalados' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPlatformMetric(tab.id)}
                        className={`rounded-md px-2.5 py-1 font-medium transition ${
                          platformMetric === tab.id
                            ? 'bg-[#232B3D] text-[#EEF2FA]'
                            : 'text-[#6E7C99] hover:text-[#CBD5E8]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <p className="mt-1 text-[11px] text-[#6E7C99]">
                  Clique em qualquer plataforma para abrir sua biblioteca filtrada.
                </p>

                {sortedPlatforms.length === 0 ? (
                  <div className="mt-6 rounded-xl border border-[#232B3D] bg-[#0D1017] p-6 text-center text-xs text-[#94A0B8]">
                    Sem dados para esta métrica ainda.
                  </div>
                ) : (
                  <div className="mt-4 space-y-2.5">
                    {sortedPlatforms.map((p) => {
                      const val =
                        platformMetric === 'playtime'
                          ? p.playtime_seconds
                          : platformMetric === 'installed'
                            ? p.installed_count
                            : p.games_count;
                      const pct =
                        platformMetricTotal > 0 ? Math.round((val / platformMetricTotal) * 100) : 0;
                      const barPct = Math.max(3, pct);
                      const color = platformColor(p.provider_id);

                      return (
                        <button
                          key={p.provider_id}
                          type="button"
                          onClick={() => openFilteredLibraryByProvider(p.provider_id)}
                          className="group block w-full rounded-xl border border-[#232B3D]/70 bg-[#0D1017] p-3 text-left transition hover:border-[#4C82FF]/60 hover:bg-[#131926]"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="flex items-center gap-2 font-semibold text-[#EEF2FA] group-hover:text-[#7AA2FF]">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: color }}
                              />
                              {providerDisplayName(p.provider_id)}
                            </span>
                            <span className="flex items-center gap-1.5 font-semibold tabular-nums text-[#CBD5E8]">
                              {platformMetric === 'playtime'
                                ? formatPlaytime(p.playtime_seconds)
                                : `${val.toLocaleString('pt-BR')} ${val === 1 ? 'jogo' : 'jogos'}`}
                              <span className="text-[10px] font-normal text-[#6E7C99]">
                                ({pct}%)
                              </span>
                            </span>
                          </div>
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2436]">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${barPct}%`, backgroundColor: color }}
                            />
                          </div>
                          <div className="mt-1.5 flex items-center justify-between text-[10px] text-[#6E7C99]">
                            <span>
                              {p.games_count} na biblioteca · {p.installed_count} instalados
                            </span>
                            <ArrowUpRight className="h-3 w-3 opacity-0 transition group-hover:opacity-100" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* Row 2: Genre DNA + Smart Backlog Status (no scale distortion) */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* DNA Gamer — Gêneros mais jogados */}
              <section className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-5 lg:col-span-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Compass className="h-4 w-4 text-[#2FD187]" />
                    <h2 className="text-sm font-semibold text-[#EEF2FA]">
                      DNA Gamer — Gêneros Favoritos
                    </h2>
                  </div>
                  <span className="text-[11px] text-[#6E7C99]">Baseado no seu tempo jogado</span>
                </div>

                {genreDna.length === 0 ? (
                  <div className="mt-4 rounded-xl border border-[#232B3D] bg-[#0D1017] p-6 text-center text-xs text-[#94A0B8]">
                    Ainda não há gêneros com tempo jogado suficiente para traçar seu DNA Gamer.
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    {genreDna.map((g, idx) => {
                      const palette = [
                        '#4C82FF',
                        '#2FD187',
                        '#A855F7',
                        '#F5B749',
                        '#38BDF8',
                        '#FB7185',
                      ];
                      const color = palette[idx % palette.length];
                      return (
                        <div
                          key={g.genre}
                          className="rounded-xl border border-[#232B3D]/70 bg-[#0D1017] px-3.5 py-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#EEF2FA]">{g.genre}</span>
                            <div className="flex items-center gap-3 text-[11px] tabular-nums">
                              <span className="text-[#6E7C99]">{g.games_count} títulos</span>
                              <span className="font-semibold text-[#CBD5E8]">
                                {formatPlaytime(g.total_playtime_seconds)}
                              </span>
                            </div>
                          </div>
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2436]">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${g.pctOfTop}%`, backgroundColor: color }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Progresso do Backlog (sem esmagar barras por "Nunca jogado") */}
              <section className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-5 lg:col-span-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Gamepad2 className="h-4 w-4 text-[#A855F7]" />
                    <h2 className="text-sm font-semibold text-[#EEF2FA]">Status da Coleção</h2>
                  </div>
                  <span className="text-[11px] text-[#6E7C99]">
                    Clique em um status para filtrar
                  </span>
                </div>

                {/* Segmented bar of engaged statuses only */}
                {backlogData.engagedTotal > 0 && (
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-[11px] text-[#94A0B8]">
                      <span>Jogos classificados ({backlogData.engagedTotal})</span>
                      <span className="text-[#6E7C99]">Excluindo "Nunca jogado" da escala</span>
                    </div>
                    <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-[#090B10] p-[1px]">
                      {backlogData.engaged.map((item) => {
                        const pct = (item.count / backlogData.engagedTotal) * 100;
                        return (
                          <div
                            key={item.status}
                            title={`${BACKLOG_LABELS[item.status]}: ${item.count}`}
                            className="h-full first:rounded-l-full last:rounded-r-full"
                            style={{
                              width: `${Math.max(3, pct)}%`,
                              backgroundColor: BACKLOG_COLORS[item.status],
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Clickable status grid */}
                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      'playing',
                      'completed',
                      'completed_100',
                      'plan_to_play',
                      'paused',
                      'replaying',
                      'dropped',
                    ] as BacklogStatus[]
                  ).map((st) => {
                    const count = stats?.backlog_breakdown.find((b) => b.status === st)?.count ?? 0;
                    const color = BACKLOG_COLORS[st];
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => openFilteredLibraryByBacklog(st)}
                        className="group rounded-xl border border-[#232B3D]/80 bg-[#0D1017] p-3 text-left transition hover:border-[#4C82FF]/60 hover:bg-[#131926]"
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: color }}
                          />
                          <ArrowUpRight className="h-3 w-3 text-[#6E7C99] opacity-0 transition group-hover:opacity-100" />
                        </div>
                        <p className="mt-2 text-lg font-bold tabular-nums text-[#EEF2FA]">
                          {count.toLocaleString('pt-BR')}
                        </p>
                        <p className="truncate text-[11px] text-[#94A0B8]">{BACKLOG_LABELS[st]}</p>
                      </button>
                    );
                  })}

                  {/* Never played separated cleanly as its own clickable card */}
                  <button
                    type="button"
                    onClick={() => openFilteredLibraryByBacklog('never_played')}
                    className="group rounded-xl border border-[#232B3D]/80 bg-[#0D1017]/60 p-3 text-left transition hover:border-[#4C82FF]/60 hover:bg-[#131926]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#4E5A73]" />
                      <ArrowUpRight className="h-3 w-3 text-[#6E7C99] opacity-0 transition group-hover:opacity-100" />
                    </div>
                    <p className="mt-2 text-lg font-bold tabular-nums text-[#94A0B8]">
                      {backlogData.neverPlayed.toLocaleString('pt-BR')}
                    </p>
                    <p className="truncate text-[11px] text-[#6E7C99]">
                      {BACKLOG_LABELS.never_played}
                    </p>
                  </button>
                </div>
              </section>
            </div>

            {/* Row 3: Recent Play Sessions Timeline (clean full-width flow, no cramped inner scroll) */}
            <section className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#2FD187]" />
                  <h2 className="text-sm font-semibold text-[#EEF2FA]">
                    Histórico de Sessões Recentes ({recentSessions.length})
                  </h2>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2FD187]/30 bg-[#2FD187]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#2FD187]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Monitor passivo (anticheat-safe)
                </span>
              </div>

              {recentSessions.length === 0 ? (
                <div className="mt-4 rounded-xl border border-[#232B3D] bg-[#0D1017] p-6 text-center text-xs leading-relaxed text-[#94A0B8]">
                  Nenhuma sessão local registrada ainda. Sempre que você abrir qualquer jogo
                  instalado com o NEXUS aberto, o monitor passivo registra sua sessão
                  automaticamente (sem injeção de DLL, sem hooks e sem leitura de memória).
                </div>
              ) : (
                <>
                  <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {visibleSessions.map((sess) => {
                      const st = SESSION_STATUS_LABELS[sess.status];
                      const color = platformColor(sess.provider_id);
                      return (
                        <Link
                          key={sess.id}
                          to={`/game/${sess.game_id}`}
                          className="group flex items-center justify-between gap-3 rounded-xl border border-[#232B3D]/80 bg-[#0D1017] px-4 py-3 text-xs transition hover:border-[#4C82FF]/60 hover:bg-[#131926]"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className="h-8 w-1 shrink-0 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-[#EEF2FA] group-hover:text-[#7AA2FF]">
                                {sess.game_title}
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-[#6E7C99]">
                                {providerDisplayName(sess.provider_id)}
                                {sess.exe_name ? ` · ${sess.exe_name}` : ''} ·{' '}
                                {formatDateTimePtBr(sess.started_at)}
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-bold tabular-nums text-[#2FD187]">
                              {formatDurationCompact(sess.duration_seconds)}
                            </span>
                            <span className={`rounded border px-1.5 py-0.5 text-[10px] ${st.cls}`}>
                              {st.label}
                            </span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>

                  {recentSessions.length > 8 && (
                    <div className="mt-4 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setShowAllSessions((v) => !v)}
                        className="rounded-lg border border-[#232B3D] bg-[#0D1017] px-4 py-1.5 text-xs font-medium text-[#CBD5E8] hover:border-[#4C82FF] hover:text-white"
                      >
                        {showAllSessions
                          ? 'Mostrar menos sessões'
                          : `Ver todas as ${recentSessions.length} sessões recentes`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
