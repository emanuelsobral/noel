import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  CheckCircle2,
  Clock,
  Crown,
  ExternalLink,
  Flame,
  Lock,
  RefreshCw,
  Search,
  Trophy,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loading } from '../components/Feedback';

import { GameArtwork } from '../components/GameArtwork';
import { formatDateTimePtBr } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import type { AchievementSource, GameAchievementRollup } from '../types/ipc';

const SOURCE_LABELS: Record<AchievementSource, { label: string; tone: string }> = {
  official_steam: {
    label: 'Steam',
    tone: 'border-accent/40 bg-accent/15 text-ink-primary',
  },
  official_gog: {
    label: 'GOG',
    tone: 'border-violet-400/40 bg-violet-500/15 text-violet-200',
  },
  official_xbox_cache: {
    label: 'Xbox',
    tone: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
  },
  official_galaxy_cache: {
    label: 'GOG Cache',
    tone: 'border-subtle-border bg-elevated text-ink-secondary',
  },
  retroachievements: {
    label: 'RetroAchievements',
    tone: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
  },
  emulator_local: {
    label: 'Emulador',
    tone: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
  },
  third_party_hydra: {
    label: 'Hydra',
    tone: 'border-amber-400/40 bg-amber-500/15 text-amber-200',
  },
};

const PROVIDER_FILTERS = [
  { id: null as string | null, label: 'Todas' },
  { id: 'steam', label: 'Steam' },
  { id: 'gog', label: 'GOG' },
  { id: 'xbox', label: 'Xbox' },
  { id: 'ea', label: 'EA' },
  { id: 'classics', label: 'Classics & Retro' },
  { id: 'hydra', label: 'Hydra' },
];

type SectionView = 'all' | 'perfect' | 'almost' | 'recent';

export function AchievementsPage() {
  const [providerFilter, setProviderFilter] = useState<string | null>(null);
  const [sectionView, setSectionView] = useState<SectionView>('all');
  const [search, setSearch] = useState('');
  const [selectedGame, setSelectedGame] = useState<GameAchievementRollup | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!selectedGame || !el) return;
    el.showModal();
    return () => el.close();
  }, [selectedGame]);
  const [achFilter, setAchFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const overviewQuery = useQuery({
    queryKey: ['achievements-overview', providerFilter],
    queryFn: () => nexusApi.getAchievementsOverview(providerFilter),
  });

  const detailAchievementsQuery = useQuery({
    queryKey: ['game-achievements', selectedGame?.game_id],
    enabled: Boolean(selectedGame),
    queryFn: () => nexusApi.getGameAchievements(selectedGame?.game_id ?? ''),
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

  const { allGames, perfectGames, almostThereGames } = useMemo(() => {
    const all: GameAchievementRollup[] = [];
    const perfect: GameAchievementRollup[] = [];
    const almost: GameAchievementRollup[] = [];
    const seen = new Set<string>();

    for (const item of data?.by_game ?? []) {
      if (item.total_count <= 0 || seen.has(item.game_id)) continue;
      seen.add(item.game_id);
      all.push(item);
      if (item.unlocked_count >= item.total_count) {
        perfect.push(item);
      } else if (item.completion_percent >= 75) {
        almost.push(item);
      }
    }

    perfect.sort((a, b) => b.total_count - a.total_count);
    almost.sort((a, b) => b.completion_percent - a.completion_percent);
    return { allGames: all, perfectGames: perfect, almostThereGames: almost };
  }, [data]);

  const visibleGames = useMemo(() => {
    const base =
      sectionView === 'perfect'
        ? perfectGames
        : sectionView === 'almost'
          ? almostThereGames
          : allGames;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((g) => g.canonical_title.toLowerCase().includes(q));
  }, [allGames, perfectGames, almostThereGames, sectionView, search]);

  const detailItems = useMemo(() => {
    const list = detailAchievementsQuery.data?.achievements ?? [];
    if (achFilter === 'unlocked') return list.filter((a) => a.is_unlocked);
    if (achFilter === 'locked') return list.filter((a) => !a.is_unlocked);
    return list;
  }, [detailAchievementsQuery.data, achFilter]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-canvas p-6 text-ink-primary">
      <div className="mx-auto w-full max-w-[1920px] space-y-6 pb-8">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-subtle-border pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Trophy className="h-5 w-5 text-amber-400" />
              <h1
                className="text-2xl font-extrabold tracking-tight text-ink-primary"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Conquistas
              </h1>
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              Galeria unificada de conquistas da sua biblioteca. Clique em qualquer capa para
              inspecionar conquistas obtidas e pendentes.
            </p>
          </div>

          <button
            type="button"
            disabled={syncMutation.isPending}
            onClick={() => syncMutation.mutate()}
            className="inline-flex items-center gap-2 rounded-xl action-accent px-4 py-2 text-xs font-bold transition"
          >
            <RefreshCw
              className={`h-4 w-4 ${syncMutation.isPending ? 'motion-safe:animate-spin' : ''}`}
            />
            {syncMutation.isPending ? 'Sincronizando…' : 'Sincronizar conquistas'}
          </button>
        </div>

        {syncMessage && (
          <div className="flex items-center justify-between rounded-xl border border-accent/40 bg-accent/10 px-4 py-2.5 text-xs text-ink-primary">
            <span>{syncMessage}</span>
            <button
              type="button"
              onClick={() => setSyncMessage(null)}
              className="text-ink-secondary hover:text-ink-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* KPI Strip */}
        {data && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-2xl border border-subtle-border bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <span>Desbloqueadas</span>
                <Trophy className="h-4 w-4 text-amber-400" />
              </div>
              <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink-primary">
                {data.unlocked_achievements.toLocaleString('pt-BR')}
                <span className="ml-1.5 text-xs font-medium text-ink-secondary">
                  / {data.total_achievements.toLocaleString('pt-BR')}
                </span>
              </p>
            </div>

            <div className="rounded-2xl border border-subtle-border bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <span>Jogos 100%</span>
                <Crown className="h-4 w-4 text-amber-400" />
              </div>
              <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-amber-300">
                {perfectGames.length}
              </p>
            </div>

            <div className="rounded-2xl border border-subtle-border bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <span>Quase lá (75%+)</span>
                <Flame className="h-4 w-4 text-accent" />
              </div>
              <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-ink-primary">
                {almostThereGames.length}
              </p>
            </div>

            <div className="rounded-2xl border border-subtle-border bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-ink-secondary">
                <span>Média global</span>
                <Award className="h-4 w-4 text-emerald-400" />
              </div>
              <p className="mt-1.5 text-2xl font-extrabold tabular-nums text-emerald-300">
                {data.total_achievements > 0
                  ? `${((data.unlocked_achievements / data.total_achievements) * 100).toFixed(1)}%`
                  : 'Indisponível'}
              </p>
            </div>
          </div>
        )}

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['all', `Todos (${allGames.length})`],
                ['perfect', `100% (${perfectGames.length})`],
                ['almost', `Quase lá (${almostThereGames.length})`],
                ['recent', `Recentes (${data?.recent_unlocked.length ?? 0})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSectionView(key)}
                className={`rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                  sectionView === key
                    ? 'border-accent action-accent shadow-sm'
                    : 'border-subtle-border bg-surface text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-secondary" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar jogo…"
                className="w-52 rounded-xl border border-subtle-border bg-surface py-1.5 pl-8 pr-3 text-xs text-ink-primary focus:border-accent focus:outline-none"
              />
            </div>

            {PROVIDER_FILTERS.map((pf) => (
              <button
                key={pf.id ?? 'all'}
                type="button"
                onClick={() => setProviderFilter(pf.id)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                  providerFilter === pf.id
                    ? 'border-accent bg-accent/15 text-ink-primary'
                    : 'border-subtle-border bg-surface text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {pf.label}
              </button>
            ))}
          </div>
        </div>

        {/* Main Content: Recent Unlocks OR 2:3 Poster Gallery */}
        {overviewQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((k) => (
              <div key={k} className="aspect-[2/3] animate-pulse rounded-2xl bg-surface" />
            ))}
          </div>
        ) : sectionView === 'recent' ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {(data?.recent_unlocked ?? []).map((item) => (
              <Link
                key={`${item.game_id}-${item.achievement.id}`}
                to={`/game/${item.game_id}`}
                className="flex items-center gap-3.5 rounded-2xl border border-subtle-border bg-surface p-3.5 transition hover:border-accent/70 hover:bg-elevated"
              >
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-subtle-border bg-canvas">
                  {item.achievement.icon_unlocked_url ? (
                    <img
                      src={item.achievement.icon_unlocked_url}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-amber-400">
                      <Trophy className="h-5 w-5" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-ink-primary">
                    {item.achievement.name}
                  </p>
                  <p className="truncate text-xs text-ink-secondary">{item.game_title}</p>
                  <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-ink-secondary/80">
                    <Clock className="h-3 w-3" />
                    {formatDateTimePtBr(item.achievement.unlocked_at)}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        ) : visibleGames.length === 0 ? (
          <div className="rounded-2xl border border-subtle-border bg-surface p-10 text-center text-sm text-ink-secondary">
            Nenhum jogo com conquistas encontrado neste filtro.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {visibleGames.map((game) => {
              const isPerfect = game.unlocked_count >= game.total_count;
              const pct = Number.isFinite(game.completion_percent)
                ? Math.min(isPerfect ? 100 : 99, Math.round(game.completion_percent))
                : null;
              const source = SOURCE_LABELS[game.source] ?? {
                label: game.provider_id,
                tone: 'border-subtle-border bg-canvas text-ink-secondary',
              };
              return (
                <button
                  key={game.game_id}
                  type="button"
                  onClick={() => {
                    setSelectedGame(game);
                    setAchFilter('all');
                  }}
                  className="perf-card group relative flex flex-col overflow-hidden rounded-2xl border border-subtle-border bg-surface text-left transition-all duration-200 hover:-translate-y-1.5 hover:scale-[1.02] hover:border-accent hover:ring-2 hover:ring-accent/45 hover:shadow-2xl"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden bg-elevated">
                    <GameArtwork
                      gameId={game.game_id}
                      title={game.canonical_title}
                      providerId={game.provider_id}
                      hasArtwork={Boolean(game.cover_cache_path)}
                      artworkPath={game.cover_cache_path}
                      kind="cover"
                      fit="poster"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-canvas via-canvas/70 to-transparent" />
                    <span
                      className={`absolute left-2.5 top-2.5 rounded-lg border px-2 py-0.5 text-[10px] font-bold backdrop-blur-md ${source.tone}`}
                    >
                      {source.label}
                    </span>
                    {isPerfect && (
                      <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/90 px-2 py-0.5 text-[10px] font-extrabold text-black shadow">
                        <Crown className="h-3 w-3" />
                        100%
                      </span>
                    )}
                    <div className="absolute inset-x-3 bottom-3 space-y-1.5">
                      <p className="line-clamp-2 text-xs font-bold leading-snug text-white drop-shadow">
                        {game.canonical_title}
                      </p>
                      <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums text-white/90">
                        <span>
                          {game.unlocked_count}/{game.total_count}
                        </span>
                        <span className={isPerfect ? 'text-amber-300' : 'text-accent'}>
                          {pct == null ? 'Indisponível' : `${pct}%`}
                        </span>
                      </div>
                      <div
                        hidden={pct === null}
                        className="h-1.5 w-full overflow-hidden rounded-full bg-white/15"
                      >
                        <div
                          className={`h-full rounded-full ${isPerfect ? 'bg-amber-400' : 'bg-accent'}`}
                          style={{ width: `${pct ?? 0}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Game Achievements Drawer Modal */}
      {selectedGame && (
        <dialog
          ref={dialog}
          onCancel={() => setSelectedGame(null)}
          aria-modal="true"
          aria-label={`Conquistas de ${selectedGame.canonical_title}`}
          className="m-auto w-full max-w-4xl rounded-3xl bg-transparent text-ink-primary backdrop:bg-black/80 backdrop:backdrop-blur-md"
        >
          <div className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-subtle-border bg-surface shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-subtle-border p-6">
              <div>
                <h2
                  className="text-xl font-extrabold text-ink-primary"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {selectedGame.canonical_title}
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  {selectedGame.unlocked_count} de {selectedGame.total_count} conquistas (
                  {Number.isFinite(selectedGame.completion_percent)
                    ? `${Math.min(
                        selectedGame.unlocked_count < selectedGame.total_count ? 99 : 100,
                        Math.round(selectedGame.completion_percent),
                      )}%`
                    : 'progresso indisponível'}
                  )
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  to={`/game/${selectedGame.game_id}`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-elevated px-3 py-1.5 text-xs font-semibold text-ink-primary hover:border-accent"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Abrir jogo
                </Link>
                <button
                  type="button"
                  aria-label="Fechar conquistas"
                  onClick={() => setSelectedGame(null)}
                  className="rounded-xl border border-subtle-border bg-canvas p-2 text-ink-secondary hover:border-accent hover:text-ink-primary"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 border-b border-subtle-border bg-canvas/50 px-6 py-3">
              {(
                [
                  ['all', 'Todas'],
                  ['unlocked', 'Obtidas'],
                  ['locked', 'Pendentes'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAchFilter(key)}
                  className={`rounded-xl border px-3 py-1 text-xs font-semibold transition ${
                    achFilter === key
                      ? 'border-accent action-accent'
                      : 'border-subtle-border bg-surface text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-6">
              {detailAchievementsQuery.isLoading ? (
                <Loading>Carregando conquistas…</Loading>
              ) : detailItems.length === 0 ? (
                <p className="text-xs text-ink-secondary">Nenhuma conquista nesta aba.</p>
              ) : (
                detailItems.map((ach) => (
                  <div
                    key={ach.id}
                    className={`flex items-center gap-3.5 rounded-2xl border p-3.5 ${
                      ach.is_unlocked
                        ? 'border-emerald-400/30 bg-emerald-500/5'
                        : 'border-subtle-border bg-canvas/60 opacity-75'
                    }`}
                  >
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-subtle-border bg-canvas">
                      {(
                        ach.is_unlocked
                          ? ach.icon_unlocked_url
                          : (ach.icon_locked_url ?? ach.icon_unlocked_url)
                      ) ? (
                        <img
                          src={
                            (ach.is_unlocked
                              ? ach.icon_unlocked_url
                              : (ach.icon_locked_url ?? ach.icon_unlocked_url)) ?? ''
                          }
                          alt=""
                          className={`h-full w-full object-cover ${ach.is_unlocked ? '' : 'grayscale'}`}
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-ink-secondary">
                          {ach.is_unlocked ? (
                            <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                          ) : (
                            <Lock className="h-4 w-4" />
                          )}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-ink-primary">{ach.name}</p>
                      {ach.description && (
                        <p className="mt-0.5 text-xs text-ink-secondary">{ach.description}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right text-[11px] text-ink-secondary">
                      {ach.is_unlocked ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {ach.unlocked_at ? formatDateTimePtBr(ach.unlocked_at) : 'Obtida'}
                        </span>
                      ) : (
                        <span>Pendente</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
