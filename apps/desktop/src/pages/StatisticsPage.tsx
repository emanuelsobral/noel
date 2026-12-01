import { useQuery } from '@tanstack/react-query';
import type { EChartsCoreOption } from 'echarts';
import {
  Activity,
  Award,
  BarChart3,
  Clock,
  Gamepad2,
  Library,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';

import { EChartCanvas } from '../components/EChartCanvas';
import {
  BACKLOG_LABELS,
  formatDateTimePtBr,
  formatPlaytime,
  providerDisplayName,
} from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { PlaySessionStatus } from '../types/ipc';

const PLATFORM_COLORS: Record<string, string> = {
  steam: '#4C82FF',
  epic: '#A0AEC0',
  gog: '#9B7BFF',
  xbox: '#2FD187',
  ea: '#FF6B4A',
  ubisoft: '#38BDF8',
  battlenet: '#00AEFF',
  amazon: '#F5B749',
  hydra: '#EC4899',
  gamewave: '#14B8A6',
  manual: '#94A0B8',
};

const SESSION_STATUS_LABELS: Record<PlaySessionStatus, { label: string; cls: string }> = {
  active: { label: 'Jogando agora', cls: 'border-[#2FD187]/40 bg-[#2FD187]/15 text-[#2FD187]' },
  completed: { label: 'Concluída', cls: 'border-[#232B3D] bg-[#181E2B] text-[#94A0B8]' },
  recovered: { label: 'Recuperada', cls: 'border-[#F5B749]/40 bg-[#F5B749]/15 text-[#FDE3AC]' },
};

function formatDurationCompact(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs === 0) return `${mins} min`;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

export function StatisticsPage() {
  const liveSession = useUiStore((s) => s.activeSession);

  const statsQuery = useQuery({
    queryKey: ['gamer-statistics'],
    queryFn: () => nexusApi.getGamerStatistics(),
  });

  const stats = statsQuery.data;

  const topGamesOption = useMemo<EChartsCoreOption>(() => {
    const items = [...(stats?.top_played_games ?? [])].reverse();
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: '#11151E',
        borderColor: '#232B3D',
        textStyle: { color: '#EEF2FA', fontSize: 12 },
        valueFormatter: (val: unknown) => `${Number(val).toFixed(1)} h`,
      },
      grid: { left: 12, right: 24, top: 10, bottom: 16, containLabel: true },
      xAxis: {
        type: 'value',
        axisLabel: { color: '#94A0B8', fontSize: 11, formatter: '{value}h' },
        splitLine: { lineStyle: { color: '#1C2436' } },
      },
      yAxis: {
        type: 'category',
        data: items.map((g) =>
          g.canonical_title.length > 26 ? `${g.canonical_title.slice(0, 25)}…` : g.canonical_title,
        ),
        axisLabel: { color: '#CBD5E8', fontSize: 11 },
        axisLine: { lineStyle: { color: '#232B3D' } },
      },
      series: [
        {
          name: 'Horas jogadas',
          type: 'bar',
          barMaxWidth: 20,
          data: items.map((g) => ({
            value: Number((g.total_playtime_seconds / 3600).toFixed(1)),
            itemStyle: {
              color: PLATFORM_COLORS[g.primary_provider_id ?? ''] ?? '#4C82FF',
              borderRadius: [0, 6, 6, 0],
            },
          })),
        },
      ],
    };
  }, [stats?.top_played_games]);

  const platformPieOption = useMemo<EChartsCoreOption>(() => {
    const items = stats?.platform_breakdown ?? [];
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        backgroundColor: '#11151E',
        borderColor: '#232B3D',
        textStyle: { color: '#EEF2FA', fontSize: 12 },
        formatter: '{b}: <strong>{c}</strong> jogos ({d}%)',
      },
      legend: {
        bottom: 0,
        textStyle: { color: '#94A0B8', fontSize: 11 },
        itemWidth: 10,
        itemHeight: 10,
      },
      series: [
        {
          name: 'Plataformas',
          type: 'pie',
          radius: ['44%', '70%'],
          center: ['50%', '43%'],
          avoidLabelOverlap: true,
          itemStyle: { borderColor: '#11151E', borderWidth: 2, borderRadius: 6 },
          label: { show: false },
          data: items.map((p) => ({
            name: providerDisplayName(p.provider_id),
            value: p.games_count,
            itemStyle: { color: PLATFORM_COLORS[p.provider_id] ?? '#4C82FF' },
          })),
        },
      ],
    };
  }, [stats?.platform_breakdown]);

  const backlogOption = useMemo<EChartsCoreOption>(() => {
    const items = stats?.backlog_breakdown ?? [];
    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: '#11151E',
        borderColor: '#232B3D',
        textStyle: { color: '#EEF2FA', fontSize: 12 },
      },
      grid: { left: 12, right: 20, top: 14, bottom: 20, containLabel: true },
      xAxis: {
        type: 'category',
        data: items.map((b) => BACKLOG_LABELS[b.status] ?? b.status),
        axisLabel: { color: '#94A0B8', fontSize: 11, interval: 0, rotate: 18 },
        axisLine: { lineStyle: { color: '#232B3D' } },
      },
      yAxis: {
        type: 'value',
        axisLabel: { color: '#94A0B8', fontSize: 11 },
        splitLine: { lineStyle: { color: '#1C2436' } },
      },
      series: [
        {
          name: 'Jogos',
          type: 'bar',
          barMaxWidth: 34,
          data: items.map((b) => ({
            value: b.count,
            itemStyle: {
              color:
                b.status === 'completed' || b.status === 'completed_100'
                  ? '#2FD187'
                  : b.status === 'playing'
                    ? '#4C82FF'
                    : '#3B4A6B',
              borderRadius: [6, 6, 0, 0],
            },
          })),
        },
      ],
    };
  }, [stats?.backlog_breakdown]);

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

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-6">
      <div className="mx-auto max-w-7xl space-y-6 pb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1
              className="text-2xl font-bold tracking-tight text-[#EEF2FA]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Estatísticas e Perfil Gamer
            </h1>
            <p className="mt-1 text-sm text-[#94A0B8]">
              Horas jogadas conciliadas sem dupla contagem, distribuição multiplataforma e sessões
              rastreadas pelo monitor passivo do NEXUS.
            </p>
          </div>
          <Link
            to="/achievements"
            className="inline-flex items-center gap-2 rounded-lg border border-[#232B3D] bg-[#11151E] px-3.5 py-2 text-xs font-medium text-[#EEF2FA] hover:border-[#4C82FF]"
          >
            <Trophy className="h-3.5 w-3.5 text-[#F5B749]" />
            Ver conquistas
          </Link>
        </div>

        {activeDisplay && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2FD187]/40 bg-[#10261D] px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#2FD187]" />
              <div>
                <div className="text-xs font-semibold text-[#2FD187]">Sessão ativa detectada</div>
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
            <div className="rounded-lg border border-[#2FD187]/35 bg-[#090B10]/60 px-3 py-1.5 text-xs font-semibold tabular-nums text-[#2FD187]">
              {formatDurationCompact(activeDisplay.duration_seconds)} nesta sessão
            </div>
          </div>
        )}

        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span>Tempo total jogado</span>
              <Clock className="h-4 w-4 text-[#4C82FF]" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-[#EEF2FA]">
              {formatPlaytime(stats?.total_playtime_seconds ?? 0)}
            </div>
            <div className="mt-1 text-xs tabular-nums text-[#6E7C99]">
              {formatDurationCompact(stats?.nexus_tracked_seconds ?? 0)} via monitor NEXUS (
              {stats?.total_sessions_count ?? 0} sessões)
            </div>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span>Biblioteca ativa</span>
              <Library className="h-4 w-4 text-[#2FD187]" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-[#EEF2FA]">
              {(stats?.total_owned_games ?? 0).toLocaleString('pt-BR')}
            </div>
            <div className="mt-1 text-xs tabular-nums text-[#6E7C99]">
              {(stats?.installed_games ?? 0).toLocaleString('pt-BR')} instalados neste PC
            </div>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span>Jogados e zerados</span>
              <Gamepad2 className="h-4 w-4 text-[#9B7BFF]" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-[#EEF2FA]">
              {(stats?.played_games_count ?? 0).toLocaleString('pt-BR')}
            </div>
            <div className="mt-1 text-xs tabular-nums text-[#6E7C99]">
              {(stats?.completed_games_count ?? 0).toLocaleString('pt-BR')} marcados como zerados
            </div>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span>Conquistas obtidas</span>
              <Award className="h-4 w-4 text-[#F5B749]" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-[#EEF2FA]">
              {(stats?.unlocked_achievements ?? 0).toLocaleString('pt-BR')}
            </div>
            <div className="mt-1 text-xs tabular-nums text-[#6E7C99]">
              {(stats?.perfect_games_count ?? 0).toLocaleString('pt-BR')} jogos 100%
            </div>
          </div>
        </section>

        {statsQuery.isLoading ? (
          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-10 text-center text-sm text-[#94A0B8]">
            Calculando estatísticas...
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <section className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5 lg:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
                    <BarChart3 className="h-4 w-4 text-[#4C82FF]" />
                    Top 10 jogos mais jogados
                  </h2>
                  <span className="text-[11px] text-[#6E7C99]">
                    Horas conciliadas (Oficial + NEXUS)
                  </span>
                </div>
                {stats && stats.top_played_games.length > 0 ? (
                  <div className="mt-3">
                    <EChartCanvas option={topGamesOption} height={320} />
                  </div>
                ) : (
                  <div className="mt-6 rounded-lg border border-[#232B3D] bg-[#0D1017] p-8 text-center text-xs text-[#94A0B8]">
                    Nenhum jogo com horas registradas ainda. Jogue ou sincronize sua conta
                    Steam/GOG.
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
                <h2 className="text-sm font-semibold text-[#EEF2FA]">Jogos por plataforma</h2>
                {stats && stats.platform_breakdown.length > 0 ? (
                  <div className="mt-3">
                    <EChartCanvas option={platformPieOption} height={320} />
                  </div>
                ) : (
                  <div className="mt-6 text-center text-xs text-[#94A0B8]">Sem dados ainda.</div>
                )}
              </section>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <section className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
                <h2 className="text-sm font-semibold text-[#EEF2FA]">Distribuição do Backlog</h2>
                {stats && stats.backlog_breakdown.length > 0 ? (
                  <div className="mt-3">
                    <EChartCanvas option={backlogOption} height={260} />
                  </div>
                ) : (
                  <div className="mt-6 text-center text-xs text-[#94A0B8]">
                    Sem jogos catalogados.
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
                    <Activity className="h-4 w-4 text-[#2FD187]" />
                    Histórico de sessões recentes
                  </h2>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#2FD187]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Monitor passivo (anticheat-safe)
                  </span>
                </div>

                {!stats || stats.recent_sessions.length === 0 ? (
                  <div className="mt-4 rounded-lg border border-[#232B3D] bg-[#0D1017] p-6 text-center text-xs leading-relaxed text-[#94A0B8]">
                    Nenhuma sessão local registrada ainda. Sempre que você abrir qualquer jogo
                    instalado enquanto o NEXUS estiver em execução, o monitor passivo registra a
                    sessão automaticamente (sem injeção de DLL, sem hooks e sem leitura de memória).
                  </div>
                ) : (
                  <div className="mt-3 max-h-[260px] space-y-2 overflow-y-auto pr-1">
                    {stats.recent_sessions.map((sess) => {
                      const st = SESSION_STATUS_LABELS[sess.status];
                      return (
                        <Link
                          key={sess.id}
                          to={`/game/${sess.game_id}`}
                          className="flex items-center justify-between gap-3 rounded-lg border border-[#232B3D] bg-[#0D1017] px-3 py-2.5 text-xs transition-colors hover:border-[#3A4868]"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-[#EEF2FA]">
                              {sess.game_title}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#6E7C99]">
                              {providerDisplayName(sess.provider_id)}
                              {sess.exe_name ? ` · ${sess.exe_name}` : ''} ·{' '}
                              {formatDateTimePtBr(sess.started_at)}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-semibold tabular-nums text-[#EEF2FA]">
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
                )}
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
