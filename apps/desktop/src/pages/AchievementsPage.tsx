import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, CheckCircle2, Info, RefreshCw, Sparkles, Trophy } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { GameArtwork } from '../components/GameArtwork';
import { formatDateTimePtBr, providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import type { AchievementSource } from '../types/ipc';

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

export function AchievementsPage() {
  const [providerFilter, setProviderFilter] = useState<string | null>(null);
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1
            className="text-2xl font-bold tracking-tight text-[#EEF2FA]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Central Universal de Conquistas
          </h1>
          <p className="mt-1 text-sm text-[#94A0B8]">
            Progresso consolidado de conquistas oficiais (Steam Web API, GOG OAuth, Xbox App nativo
            e cache GOG Galaxy) e registros locais do Hydra separados como terceiros.
          </p>
        </div>

        <button
          type="button"
          disabled={syncMutation.isPending}
          onClick={() => syncMutation.mutate()}
          className="inline-flex items-center gap-2 rounded-lg bg-[#4C82FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
          {syncMutation.isPending ? 'Sincronizando...' : 'Sincronizar conquistas'}
        </button>
      </div>

      {syncMessage && (
        <div
          role="status"
          className="rounded-xl border border-[#4C82FF]/35 bg-[#131C30] px-4 py-3 text-xs text-[#CFE0FF]"
        >
          {syncMessage}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {PROVIDER_FILTERS.map((f) => {
          const active = providerFilter === f.id;
          return (
            <button
              key={f.label}
              type="button"
              onClick={() => setProviderFilter(f.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? 'border-[#4C82FF] bg-[#4C82FF]/15 text-[#EEF2FA]'
                  : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:border-[#3A4868] hover:text-[#EEF2FA]'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
          <div className="flex items-center justify-between text-xs text-[#94A0B8]">
            <span>Conquistas desbloqueadas</span>
            <Trophy className="h-4 w-4 text-[#F5B749]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#EEF2FA]">
            {(data?.unlocked_achievements ?? 0).toLocaleString('pt-BR')}
          </div>
          <div className="mt-1 text-xs tabular-nums text-[#6E7C99]">
            de {(data?.total_achievements ?? 0).toLocaleString('pt-BR')} catalogadas
          </div>
        </div>

        <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
          <div className="flex items-center justify-between text-xs text-[#94A0B8]">
            <span>Jogos com conquistas</span>
            <CheckCircle2 className="h-4 w-4 text-[#4C82FF]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#EEF2FA]">
            {(data?.games_with_achievements ?? 0).toLocaleString('pt-BR')}
          </div>
          <div className="mt-1 text-xs text-[#6E7C99]">Apenas jogos com dados confirmados</div>
        </div>

        <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
          <div className="flex items-center justify-between text-xs text-[#94A0B8]">
            <span>Jogos 100% (Platinas)</span>
            <Award className="h-4 w-4 text-[#2FD187]" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums text-[#EEF2FA]">
            {(data?.perfect_games_count ?? 0).toLocaleString('pt-BR')}
          </div>
          <div className="mt-1 text-xs text-[#6E7C99]">Todas as conquistas obtidas</div>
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

      <div className="flex items-start gap-2.5 rounded-xl border border-[#232B3D] bg-[#11151E]/80 px-4 py-3 text-xs text-[#94A0B8]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4C82FF]" />
        <span>
          <strong className="text-[#EEF2FA]">Transparência de conquistas:</strong> o NEXUS nunca
          atribui 0% a jogos cujo provedor não fornece conquistas ou cujos dados ainda não foram
          sincronizados. Para conquistas da Steam em tempo real, mantenha sua Steam Web API Key
          configurada em{' '}
          <Link to="/integrations" className="text-[#4C82FF] hover:underline">
            Integrações
          </Link>
          .
        </span>
      </div>

      {overviewQuery.isLoading ? (
        <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-10 text-center text-sm text-[#94A0B8]">
          Carregando conquistas...
        </div>
      ) : !data || data.by_game.length === 0 ? (
        <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-10 text-center">
          <Trophy className="mx-auto h-10 w-10 text-[#5B6780]" />
          <h2 className="mt-3 text-base font-semibold text-[#EEF2FA]">
            Nenhuma conquista sincronizada ainda
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#94A0B8]">
            Clique em <strong>Sincronizar conquistas</strong> acima para importar seu histórico
            local do GOG Galaxy e sincronizar seus jogos da Steam.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
          <section className="space-y-4 xl:col-span-2">
            <h2 className="text-sm font-semibold text-[#EEF2FA]">
              Progresso por jogo ({data.by_game.length})
            </h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {data.by_game.map((item) => {
                const src = SOURCE_LABELS[item.source];
                const isPerfect = item.unlocked_count === item.total_count && item.total_count > 0;
                return (
                  <Link
                    key={`${item.game_id}-${item.provider_id}`}
                    to={`/game/${item.game_id}`}
                    className="group flex items-center gap-3.5 rounded-xl border border-[#232B3D] bg-[#11151E] p-3.5 transition-colors hover:border-[#4C82FF]/60"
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
                        <span
                          className={`shrink-0 text-xs font-bold tabular-nums ${
                            isPerfect ? 'text-[#2FD187]' : 'text-[#EEF2FA]'
                          }`}
                        >
                          {item.completion_percent.toFixed(0)}%
                        </span>
                      </div>

                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2436]">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isPerfect ? 'bg-[#2FD187]' : 'bg-[#4C82FF]'
                          }`}
                          style={{
                            width: `${Math.min(100, Math.max(0, item.completion_percent))}%`,
                          }}
                        />
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A0B8]">
                        <span className="tabular-nums">
                          {item.unlocked_count}/{item.total_count} ·{' '}
                          {providerDisplayName(item.provider_id)}
                        </span>
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] ${src.tone}`}>
                          {src.label}
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-[#EEF2FA]">
              Desbloqueadas recentemente ({data.recent_unlocked.length})
            </h2>
            <div className="space-y-2.5">
              {data.recent_unlocked.length === 0 ? (
                <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-6 text-center text-xs text-[#94A0B8]">
                  Nenhuma conquista desbloqueada neste filtro ainda.
                </div>
              ) : (
                data.recent_unlocked.map((entry) => {
                  const ach = entry.achievement;
                  const isRare = ach.rarity_percent !== null && ach.rarity_percent <= 10.0;
                  return (
                    <Link
                      key={ach.id}
                      to={`/game/${entry.game_id}`}
                      className="flex items-start gap-3 rounded-xl border border-[#232B3D] bg-[#11151E] p-3 transition-colors hover:border-[#3A4868]"
                    >
                      {ach.icon_unlocked_url ? (
                        <img
                          src={ach.icon_unlocked_url}
                          alt=""
                          loading="lazy"
                          className="h-10 w-10 shrink-0 rounded-lg border border-[#232B3D] object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#232B3D] bg-[#181E2B] text-[#F5B749]">
                          <Trophy className="h-4 w-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-[#EEF2FA]">
                            {ach.name}
                          </span>
                          {ach.rarity_percent !== null && (
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                                isRare
                                  ? 'bg-[#9B7BFF]/20 text-[#E1D4FF]'
                                  : 'bg-[#181E2B] text-[#94A0B8]'
                              }`}
                            >
                              {ach.rarity_percent.toFixed(1)}%
                            </span>
                          )}
                        </div>
                        {ach.description && (
                          <p className="mt-0.5 line-clamp-2 text-[11px] text-[#94A0B8]">
                            {ach.description}
                          </p>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[#6E7C99]">
                          <span className="truncate font-medium text-[#CBD5E8]">
                            {entry.game_title}
                          </span>
                          <span>· {providerDisplayName(entry.provider_id)}</span>
                          {ach.unlocked_at && <span>· {formatDateTimePtBr(ach.unlocked_at)}</span>}
                        </div>
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
