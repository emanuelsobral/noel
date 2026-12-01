import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  Info,
  RefreshCw,
  Sparkles,
  Target,
  Trophy,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { GameArtwork } from '../components/GameArtwork';
import { formatDateTimePtBr, formatPlaytime, providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import type { AchievementSource, GameAchievementRollup } from '../types/ipc';

const SOURCE_LABELS: Record<AchievementSource, { label: string; tone: string }> = {
  official_steam: {
    label: 'Steam Oficial',
    tone: 'border-[#4C82FF]/40 bg-[#4C82FF]/15 text-[#CFE0FF]',
  },
  official_gog: {
    label: 'GOG Oficial',
    tone: 'border-[#9B7BFF]/40 bg-[#9B7BFF]/15 text-[#E1D4FF]',
  },
  official_xbox_cache: {
    label: 'Xbox App Oficial',
    tone: 'border-[#2FD187]/40 bg-[#2FD187]/15 text-[#B6F7D8]',
  },
  official_galaxy_cache: {
    label: 'Cache GOG Galaxy',
    tone: 'border-[#6E7C99]/40 bg-[#181E2B] text-[#CBD5E8]',
  },
  retroachievements: {
    label: 'RetroAchievements',
    tone: 'border-[#F5B749]/45 bg-[#F5B749]/15 text-[#FDE3AC]',
  },
  emulator_local: {
    label: 'Emulador (Local)',
    tone: 'border-[#38BDF8]/40 bg-[#38BDF8]/15 text-[#BAE6FD]',
  },
  third_party_hydra: {
    label: 'Hydra (Terceiros)',
    tone: 'border-[#F5B749]/40 bg-[#F5B749]/15 text-[#FDE3AC]',
  },
};

const PROVIDER_FILTERS = [
  { id: null as string | null, label: 'Todas' },
  { id: 'steam', label: 'Steam' },
  { id: 'gog', label: 'GOG' },
  { id: 'xbox', label: 'Xbox' },
  { id: 'ea', label: 'EA' },
  { id: 'classics', label: 'Classics & Retro' },
  { id: 'hydra', label: 'Hydra (Terceiros)' },
];

type SectionView = 'all' | 'perfect' | 'almost' | 'others' | 'recent';

const OTHERS_PAGE_SIZE = 24;

export function AchievementsPage() {
  const [providerFilter, setProviderFilter] = useState<string | null>(null);
  const [sectionView, setSectionView] = useState<SectionView>('all');
  const [othersLimit, setOthersLimit] = useState(OTHERS_PAGE_SIZE);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const overviewQuery = useQuery({
    queryKey: ['achievements-overview', providerFilter],
    queryFn: () => nexusApi.getAchievementsOverview(providerFilter),
  });

  const syncMutation = useMutation({
    mutationFn: () => nexusApi.syncAllAchievements(),
    onSuccess: (summary) => {
      const base = `Sincronização concluída: ${summary.achievements_upserted.toLocaleString('pt-BR')} conquistas em ${summary.games_synced} jogos (${summary.unlocked_found.toLocaleString('pt-BR')} desbloqueadas).`;
      setSyncMessage(summary.warning ? `${base} ${summary.warning}` : base);
      void queryClient.invalidateQueries({ queryKey: ['achievements-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['game-achievements'] });
      void queryClient.invalidateQueries({ queryKey: ['gamer-statistics'] });
    },
    onError: (err) => {
      setSyncMessage(err instanceof Error ? err.message : 'Falha ao sincronizar conquistas.');
    },
  });

  const data = overviewQuery.data;

  // Strictly disjoint partitioning — no game can ever be duplicated across sections
  const { perfectGames, almostThereGames, otherGames } = useMemo(() => {
    const perfect: GameAchievementRollup[] = [];
    const almost: GameAchievementRollup[] = [];
    const others: GameAchievementRollup[] = [];
    const seen = new Set<string>();

    for (const item of data?.by_game ?? []) {
      if (item.total_count <= 0) continue;
      if (seen.has(item.game_id)) continue;
      seen.add(item.game_id);

      const isPerfect = item.unlocked_count >= item.total_count;
      if (isPerfect) {
        perfect.push(item);
      } else if (item.completion_percent >= 75) {
        almost.push(item);
      } else {
        others.push(item);
      }
    }

    // 100% sorted by most recently completed, then highest achievement count
    perfect.sort((a, b) => {
      const ta = a.completed_at ? new Date(a.completed_at).getTime() : 0;
      const tb = b.completed_at ? new Date(b.completed_at).getTime() : 0;
      if (tb !== ta) return tb - ta;
      return b.total_count - a.total_count;
    });

    // 75% to <100% sorted descending by completion %, then fewest remaining
    almost.sort((a, b) => {
      if (b.completion_percent !== a.completion_percent) {
        return b.completion_percent - a.completion_percent;
      }
      const remA = a.total_count - a.unlocked_count;
      const remB = b.total_count - b.unlocked_count;
      return remA - remB;
    });

    // <75% sorted descending by completion %, then unlocked count
    others.sort((a, b) => {
      if (b.completion_percent !== a.completion_percent) {
        return b.completion_percent - a.completion_percent;
      }
      return b.unlocked_count - a.unlocked_count;
    });

    return { perfectGames: perfect, almostThereGames: almost, otherGames: others };
  }, [data?.by_game]);

  const recentUnlocked = data?.recent_unlocked ?? [];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-6">
      <div className="mx-auto max-w-7xl space-y-8 pb-8">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[#232B3D] pb-5">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F5B749]/35 bg-[#F5B749]/10">
                <Trophy className="h-5 w-5 text-[#F5B749]" />
              </div>
              <h1
                className="text-2xl font-bold tracking-tight text-[#EEF2FA]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Conquistas &amp; Galeria de Troféus
              </h1>
            </div>
            <p className="mt-2 max-w-2xl text-sm text-[#94A0B8]">
              Acompanhe seus jogos platinados em 100%, finalize os que estão a poucos troféus da
              conclusão e reviva suas conquistas mais recentes em todos os ecossistemas.
            </p>
          </div>

          <button
            type="button"
            disabled={syncMutation.isPending}
            onClick={() => syncMutation.mutate()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#4C82FF] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#3B71EE] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
            {syncMutation.isPending ? 'Sincronizando...' : 'Sincronizar conquistas'}
          </button>
        </header>

        {syncMessage && (
          <div
            role="status"
            className="rounded-xl border border-[#4C82FF]/35 bg-[#131C30] px-4 py-3 text-xs text-[#CFE0FF]"
          >
            {syncMessage}
          </div>
        )}

        {/* KPI Cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#F5B749]/30 bg-gradient-to-br from-[#191713] via-[#11151E] to-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#FDE3AC]">
              <span>Jogos completados (100%)</span>
              <Crown className="h-4 w-4 text-[#F5B749]" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-[#EEF2FA]">
              {perfectGames.length.toLocaleString('pt-BR')}
            </div>
            <div className="mt-1 text-xs text-[#94A0B8]">Galeria de platinas confirmadas</div>
          </div>

          <div className="rounded-xl border border-[#2FD187]/25 bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span>Próximos de completar (75%+)</span>
              <Target className="h-4 w-4 text-[#2FD187]" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-[#EEF2FA]">
              {almostThereGames.length.toLocaleString('pt-BR')}
            </div>
            <div className="mt-1 text-xs text-[#6E7C99]">Na reta final para 100%</div>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span>Conquistas desbloqueadas</span>
              <CheckCircle2 className="h-4 w-4 text-[#4C82FF]" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-[#EEF2FA]">
              {(data?.unlocked_achievements ?? 0).toLocaleString('pt-BR')}
            </div>
            <div className="mt-1 text-xs tabular-nums text-[#6E7C99]">
              de {(data?.total_achievements ?? 0).toLocaleString('pt-BR')} em{' '}
              {(data?.games_with_achievements ?? 0).toLocaleString('pt-BR')} jogos
            </div>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span>Conquistas raras (&le; 10%)</span>
              <Sparkles className="h-4 w-4 text-[#9B7BFF]" />
            </div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-[#EEF2FA]">
              {(data?.rare_unlocked_count ?? 0).toLocaleString('pt-BR')}
            </div>
            <div className="mt-1 text-xs text-[#6E7C99]">Raridade global verificada</div>
          </div>
        </section>

        {/* Filter Controls: Provider & Section Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#232B3D] bg-[#11151E] p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {PROVIDER_FILTERS.map((f) => {
              const active = providerFilter === f.id;
              return (
                <button
                  key={f.label}
                  type="button"
                  onClick={() => {
                    setProviderFilter(f.id);
                    setOthersLimit(OTHERS_PAGE_SIZE);
                  }}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[#4C82FF] bg-[#4C82FF]/15 text-[#EEF2FA]'
                      : 'border-[#232B3D] bg-[#0D1017] text-[#94A0B8] hover:border-[#3A4868] hover:text-[#EEF2FA]'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#232B3D] bg-[#090B10] p-0.5 text-xs">
            {(
              [
                { id: 'all', label: 'Visão completa' },
                { id: 'perfect', label: `100% (${perfectGames.length})` },
                { id: 'almost', label: `75%–99% (${almostThereGames.length})` },
                { id: 'others', label: `< 75% (${otherGames.length})` },
                { id: 'recent', label: `Recentes (${recentUnlocked.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSectionView(tab.id)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  sectionView === tab.id
                    ? 'bg-[#232B3D] text-[#EEF2FA]'
                    : 'text-[#94A0B8] hover:text-[#EEF2FA]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {overviewQuery.isLoading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {['s1', 's2', 's3', 's4', 's5', 's6'].map((k) => (
              <div key={k} className="h-36 animate-pulse rounded-xl bg-[#11151E]" />
            ))}
          </div>
        ) : !data || data.by_game.length === 0 ? (
          <div className="rounded-2xl border border-[#232B3D] bg-[#11151E] p-12 text-center">
            <Trophy className="mx-auto h-11 w-11 text-[#5B6780]" />
            <h2 className="mt-3 text-base font-semibold text-[#EEF2FA]">
              Nenhuma conquista sincronizada ainda
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#94A0B8]">
              Clique em <strong>Sincronizar conquistas</strong> acima para importar seu histórico
              oficial da Steam, GOG, Xbox App, RetroAchievements ou troféus locais de emuladores.
            </p>
          </div>
        ) : (
          <div className="space-y-10">
            {/* 2.1. JOGOS COMPLETADOS — 100% (GALERIA DE TROFÉUS) */}
            {(sectionView === 'all' || sectionView === 'perfect') && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#F5B749]/40 bg-[#F5B749]/15">
                      <Award className="h-4 w-4 text-[#F5B749]" />
                    </div>
                    <div>
                      <h2
                        className="text-base font-bold tracking-tight text-[#EEF2FA]"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        Jogos completados — 100%
                      </h2>
                      <p className="text-xs text-[#94A0B8]">
                        Galeria de troféus · {perfectGames.length} jogo(s) com todas as conquistas
                        desbloqueadas
                      </p>
                    </div>
                  </div>
                </div>

                {perfectGames.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#232B3D] bg-[#11151E]/60 p-8 text-center text-xs text-[#94A0B8]">
                    Nenhum jogo com 100% de conquistas neste filtro ainda. Confira a seção{' '}
                    <strong className="text-[#EEF2FA]">Próximos de completar</strong> abaixo para
                    conquistar sua próxima platina!
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {perfectGames.map((item) => {
                      const src = SOURCE_LABELS[item.source];
                      return (
                        <Link
                          key={item.game_id}
                          to={`/game/${item.game_id}`}
                          className="group relative flex items-center gap-4 overflow-hidden rounded-2xl border border-[#F5B749]/35 bg-gradient-to-br from-[#1B1811] via-[#121621] to-[#10141D] p-4 shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:border-[#F5B749]/80 hover:shadow-[#F5B749]/10"
                        >
                          <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full bg-[#F5B749]/10 blur-2xl transition-opacity group-hover:opacity-100" />

                          <div className="relative h-24 w-16 shrink-0 overflow-hidden rounded-xl border border-[#F5B749]/40 bg-[#0D1017] shadow-md">
                            <GameArtwork
                              gameId={item.game_id}
                              kind="cover"
                              title={item.canonical_title}
                              providerId={item.provider_id}
                              hasArtwork={Boolean(item.cover_cache_path)}
                              artworkPath={item.cover_cache_path}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                            <span className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#F5B749] text-[#090B10] shadow">
                              <Trophy className="h-3 w-3" />
                            </span>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#2FD187]/45 bg-[#2FD187]/15 px-2 py-0.5 text-[10px] font-bold text-[#2FD187]">
                                <CheckCircle2 className="h-3 w-3" />
                                100% CONCLUÍDO
                              </span>
                            </div>

                            <h3 className="mt-1.5 truncate text-sm font-bold text-[#EEF2FA] group-hover:text-[#FDE3AC]">
                              {item.canonical_title}
                            </h3>

                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#CBD5E8]">
                              <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[#FDE3AC]">
                                <Trophy className="h-3 w-3 text-[#F5B749]" />
                                {item.unlocked_count}/{item.total_count}
                              </span>
                              {(item.total_playtime_seconds ?? 0) > 0 && (
                                <span className="inline-flex items-center gap-1 tabular-nums text-[#94A0B8]">
                                  <Clock className="h-3 w-3" />
                                  {formatPlaytime(item.total_playtime_seconds ?? 0)}
                                </span>
                              )}
                            </div>

                            <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px]">
                              {item.completed_at && (
                                <span className="inline-flex items-center gap-1 text-[#94A0B8]">
                                  <Calendar className="h-3 w-3 text-[#6E7C99]" />
                                  {formatDateTimePtBr(item.completed_at)}
                                </span>
                              )}
                              <span className={`rounded border px-1.5 py-0.5 ${src.tone}`}>
                                {src.label}
                              </span>
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* 2.2. PRÓXIMOS DE COMPLETAR — 75% A <100% */}
            {(sectionView === 'all' || sectionView === 'almost') && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#2FD187]/35 bg-[#2FD187]/15">
                      <Flame className="h-4 w-4 text-[#2FD187]" />
                    </div>
                    <div>
                      <h2
                        className="text-base font-bold tracking-tight text-[#EEF2FA]"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        Próximos de completar — 75% a 99%
                      </h2>
                      <p className="text-xs text-[#94A0B8]">
                        Falta pouco! Ordenados do maior para o menor percentual de conclusão
                      </p>
                    </div>
                  </div>
                </div>

                {almostThereGames.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#232B3D] bg-[#11151E]/60 p-8 text-center text-xs text-[#94A0B8]">
                    Nenhum jogo entre 75% e 99% neste filtro no momento.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
                    {almostThereGames.map((item) => {
                      const src = SOURCE_LABELS[item.source];
                      const remaining = Math.max(0, item.total_count - item.unlocked_count);
                      return (
                        <Link
                          key={item.game_id}
                          to={`/game/${item.game_id}`}
                          className="group flex items-center gap-3.5 rounded-xl border border-[#2FD187]/30 bg-[#11151E] p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#2FD187]/70"
                        >
                          <div className="h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-[#232B3D] bg-[#0D1017]">
                            <GameArtwork
                              gameId={item.game_id}
                              kind="cover"
                              title={item.canonical_title}
                              providerId={item.provider_id}
                              hasArtwork={Boolean(item.cover_cache_path)}
                              artworkPath={item.cover_cache_path}
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="truncate text-sm font-semibold text-[#EEF2FA] group-hover:text-[#2FD187]">
                                {item.canonical_title}
                              </h3>
                              <span className="shrink-0 text-sm font-bold tabular-nums text-[#2FD187]">
                                {item.completion_percent.toFixed(0)}%
                              </span>
                            </div>

                            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#1C2436]">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#4C82FF] to-[#2FD187] transition-all duration-500"
                                style={{ width: `${Math.min(100, item.completion_percent)}%` }}
                              />
                            </div>

                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span className="tabular-nums text-[#CBD5E8]">
                                {item.unlocked_count}/{item.total_count} conquistas
                              </span>
                              <span className="rounded-md border border-[#F5B749]/40 bg-[#F5B749]/12 px-2 py-0.5 text-[10px] font-semibold text-[#FDE3AC]">
                                {remaining === 1
                                  ? 'Falta só 1 conquista!'
                                  : `Faltam ${remaining} conquistas`}
                              </span>
                            </div>

                            <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]">
                              <span className={`rounded border px-1.5 py-0.5 ${src.tone}`}>
                                {src.label}
                              </span>
                              <span className="text-[#4C82FF] opacity-0 transition-opacity group-hover:opacity-100">
                                Ver conquistas →
                              </span>
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* 2.3. DEMAIS JOGOS — ABAIXO DE 75% */}
            {(sectionView === 'all' || sectionView === 'others') && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#4C82FF]/35 bg-[#4C82FF]/15">
                      <CheckCircle2 className="h-4 w-4 text-[#4C82FF]" />
                    </div>
                    <div>
                      <h2
                        className="text-base font-bold tracking-tight text-[#EEF2FA]"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        Demais jogos com conquistas — Abaixo de 75%
                      </h2>
                      <p className="text-xs text-[#94A0B8]">
                        {otherGames.length} jogo(s) ordenados do maior para o menor progresso (jogos
                        sem suporte a conquistas não entram aqui)
                      </p>
                    </div>
                  </div>
                </div>

                {otherGames.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#232B3D] bg-[#11151E]/60 p-8 text-center text-xs text-[#94A0B8]">
                    Nenhum jogo abaixo de 75% neste filtro.
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                      {otherGames.slice(0, othersLimit).map((item) => {
                        const src = SOURCE_LABELS[item.source];
                        return (
                          <Link
                            key={item.game_id}
                            to={`/game/${item.game_id}`}
                            className="group flex items-center gap-3.5 rounded-xl border border-[#232B3D] bg-[#11151E] p-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#4C82FF]/60"
                          >
                            <div className="h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-[#0D1017]">
                              <GameArtwork
                                gameId={item.game_id}
                                kind="cover"
                                title={item.canonical_title}
                                providerId={item.provider_id}
                                hasArtwork={Boolean(item.cover_cache_path)}
                                artworkPath={item.cover_cache_path}
                                className="h-full w-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <h3 className="truncate text-sm font-semibold text-[#EEF2FA] group-hover:text-[#4C82FF]">
                                  {item.canonical_title}
                                </h3>
                                <span className="shrink-0 text-xs font-bold tabular-nums text-[#CBD5E8]">
                                  {item.completion_percent.toFixed(0)}%
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2436]">
                                <div
                                  className="h-full rounded-full bg-[#4C82FF]"
                                  style={{ width: `${Math.min(100, item.completion_percent)}%` }}
                                />
                              </div>
                              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A0B8]">
                                <span className="tabular-nums">
                                  {item.unlocked_count} / {item.total_count}
                                </span>
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[10px] ${src.tone}`}
                                >
                                  {src.label}
                                </span>
                              </div>
                            </div>
                          </Link>
                        );
                      })}
                    </div>

                    {otherGames.length > othersLimit && (
                      <div className="flex justify-center pt-2">
                        <button
                          type="button"
                          onClick={() => setOthersLimit((prev) => prev + OTHERS_PAGE_SIZE)}
                          className="rounded-lg border border-[#232B3D] bg-[#181E2B] px-5 py-2 text-xs font-medium text-[#EEF2FA] hover:border-[#4C82FF]"
                        >
                          Mostrar mais ({otherGames.length - othersLimit} restantes)
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {/* 2.4. ÚLTIMAS CONQUISTAS DESBLOQUEADAS */}
            {(sectionView === 'all' || sectionView === 'recent') && (
              <section className="space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#9B7BFF]/35 bg-[#9B7BFF]/15">
                    <Sparkles className="h-4 w-4 text-[#9B7BFF]" />
                  </div>
                  <div>
                    <h2
                      className="text-base font-bold tracking-tight text-[#EEF2FA]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      Últimas conquistas desbloqueadas
                    </h2>
                    <p className="text-xs text-[#94A0B8]">
                      Histórico cronológico das conquistas mais recentes (mais nova primeiro)
                    </p>
                  </div>
                </div>

                {recentUnlocked.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#232B3D] bg-[#11151E]/60 p-8 text-center text-xs text-[#94A0B8]">
                    Nenhuma conquista desbloqueada com data registrada neste filtro.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {recentUnlocked.map((entry) => {
                      const ach = entry.achievement;
                      const isUltraRare = ach.rarity_percent != null && ach.rarity_percent <= 5;
                      const isRare = ach.rarity_percent != null && ach.rarity_percent <= 10;
                      return (
                        <Link
                          key={ach.id}
                          to={`/game/${entry.game_id}`}
                          className={`group flex items-start gap-3.5 rounded-xl border bg-[#11151E] p-3.5 transition-all duration-200 hover:-translate-y-0.5 ${
                            isUltraRare
                              ? 'border-[#9B7BFF]/45 hover:border-[#9B7BFF]'
                              : isRare
                                ? 'border-[#F5B749]/35 hover:border-[#F5B749]'
                                : 'border-[#232B3D] hover:border-[#4C82FF]/60'
                          }`}
                        >
                          {ach.icon_unlocked_url ? (
                            <img
                              src={ach.icon_unlocked_url}
                              alt={ach.name}
                              loading="lazy"
                              decoding="async"
                              className="h-12 w-12 shrink-0 rounded-lg border border-[#232B3D] bg-[#0D1017] object-cover"
                            />
                          ) : (
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[#232B3D] bg-[#0D1017]">
                              <Trophy className="h-5 w-5 text-[#F5B749]" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="truncate text-sm font-semibold text-[#EEF2FA] group-hover:text-[#4C82FF]">
                                {ach.name}
                              </h3>
                              {ach.rarity_percent != null && (
                                <span
                                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                                    isUltraRare
                                      ? 'border-[#9B7BFF]/50 bg-[#9B7BFF]/15 text-[#E1D4FF]'
                                      : isRare
                                        ? 'border-[#F5B749]/45 bg-[#F5B749]/15 text-[#FDE3AC]'
                                        : 'border-[#232B3D] bg-[#0D1017] text-[#94A0B8]'
                                  }`}
                                >
                                  {ach.rarity_percent.toFixed(1)}%
                                </span>
                              )}
                            </div>

                            {ach.description && (
                              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#94A0B8]">
                                {ach.description}
                              </p>
                            )}

                            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6E7C99]">
                              <span className="truncate font-medium text-[#CBD5E8]">
                                {entry.game_title}
                              </span>
                              <span>· {providerDisplayName(entry.provider_id)}</span>
                              {ach.unlocked_at && (
                                <span>· {formatDateTimePtBr(ach.unlocked_at)}</span>
                              )}
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* Honesty notice */}
        <div className="flex items-start gap-2.5 rounded-xl border border-[#232B3D] bg-[#11151E]/80 px-4 py-3 text-xs text-[#94A0B8]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4C82FF]" />
          <span>
            <strong className="text-[#EEF2FA]">Transparência de conquistas:</strong> o NEXUS nunca
            atribui 0% a jogos cujo provedor não fornece conquistas ou cujos dados ainda não foram
            sincronizados. Gerencie suas integrações em{' '}
            <Link to="/integrations" className="text-[#4C82FF] hover:underline">
              Integrações
            </Link>
            .
          </span>
        </div>
      </div>
    </div>
  );
}
