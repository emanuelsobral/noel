import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, RefreshCw, Trophy } from 'lucide-react';
import { useState } from 'react';
import { Loading } from '../components/Feedback';

import { formatDateTimePtBr } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import type { AchievementSource } from '../types/ipc';

const SOURCE_LABELS: Record<AchievementSource, string> = {
  official_steam: 'Steam Oficial',
  official_gog: 'GOG Oficial',
  official_xbox_cache: 'Xbox App Oficial',
  official_galaxy_cache: 'Cache GOG Galaxy',
  retroachievements: 'RetroAchievements',
  emulator_local: 'Emulador (Local)',
  third_party_hydra: 'Hydra (Terceiros)',
};

interface GameAchievementsCardProps {
  gameId: string;
  hasSteamLink: boolean;
}

export function GameAchievementsCard({ gameId, hasSteamLink }: GameAchievementsCardProps) {
  const [showAll, setShowAll] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const achQuery = useQuery({
    queryKey: ['game-achievements', gameId],
    queryFn: () => nexusApi.getGameAchievements(gameId),
  });

  const syncSteamMutation = useMutation({
    mutationFn: () => nexusApi.syncSteamGameAchievements(gameId),
    onSuccess: (summary) => {
      if (summary.warning) {
        setFeedback(summary.warning);
      } else if (summary.achievements_upserted === 0) {
        setFeedback('Este jogo não possui conquistas públicas registradas na Steam.');
      } else {
        setFeedback(
          `${summary.achievements_upserted} conquistas sincronizadas (${summary.unlocked_found} desbloqueadas).`,
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['game-achievements', gameId] });
      void queryClient.invalidateQueries({ queryKey: ['achievements-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['gamer-statistics'] });
    },
    onError: (err) => {
      setFeedback(err instanceof Error ? err.message : 'Erro ao sincronizar conquistas.');
    },
  });

  const data = achQuery.data;
  const visible = showAll ? (data?.achievements ?? []) : (data?.achievements ?? []).slice(0, 8);

  return (
    <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-[#F5B749]" />
          <h2 className="text-sm font-semibold text-[#EEF2FA]">Conquistas</h2>
          {data?.primary_source && (
            <span className="rounded border border-[#4C82FF]/35 bg-[#4C82FF]/10 px-2 py-0.5 text-[10px] font-medium text-[#CFE0FF]">
              {SOURCE_LABELS[data.primary_source]}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {data && data.completion_percent !== null && (
            <span className="text-xs font-semibold tabular-nums text-[#EEF2FA]">
              {data.unlocked_count}/{data.total_count} ({data.completion_percent.toFixed(0)}%)
            </span>
          )}
          {hasSteamLink && (
            <button
              type="button"
              disabled={syncSteamMutation.isPending}
              onClick={() => syncSteamMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-2.5 py-1 text-[11px] font-medium text-[#EEF2FA] hover:border-[#4C82FF] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${syncSteamMutation.isPending ? 'motion-safe:animate-spin' : ''}`}
              />
              {syncSteamMutation.isPending ? 'Sincronizando...' : 'Sincronizar Steam'}
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="mt-3 rounded-lg border border-[#232B3D] bg-[#0D1017] px-3 py-2 text-xs text-[#CFE0FF]">
          {feedback}
        </div>
      )}

      {achQuery.isLoading ? (
        <Loading>Carregando conquistas…</Loading>
      ) : !data || data.total_count === 0 || data.completion_percent === null ? (
        <div className="mt-3 rounded-lg border border-[#232B3D] bg-[#0D1017] p-4 text-xs text-[#94A0B8]">
          Conquistas indisponíveis ou ainda não sincronizadas para este jogo.{' '}
          {hasSteamLink
            ? 'Clique em "Sincronizar Steam" acima para consultar a API oficial da Steam.'
            : 'Nem todos os provedores disponibilizam dados locais ou públicos de conquistas.'}
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#1C2436]">
            <div
              className={`h-full rounded-full transition-all ${
                data.unlocked_count === data.total_count ? 'bg-[#2FD187]' : 'bg-[#4C82FF]'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, data.completion_percent))}%` }}
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {visible.map((ach) => {
              const icon = ach.is_unlocked ? ach.icon_unlocked_url : ach.icon_locked_url;
              const isRare = ach.rarity_percent !== null && ach.rarity_percent <= 10.0;
              return (
                <div
                  key={ach.id}
                  data-unlocked={ach.is_unlocked}
                  className={`flex items-start gap-3 rounded-lg border p-2.5 text-xs ${
                    ach.is_unlocked
                      ? 'border-[#232B3D] bg-[#0D1017]'
                      : 'border-[#1B2130] bg-[#0B0E14] opacity-75'
                  }`}
                >
                  {icon ? (
                    <img
                      src={icon}
                      alt=""
                      loading="lazy"
                      className={`h-10 w-10 shrink-0 rounded-md border border-[#232B3D] object-cover ${
                        ach.is_unlocked ? '' : 'grayscale'
                      }`}
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#232B3D] bg-[#181E2B]">
                      {ach.is_unlocked ? (
                        <Trophy className="h-4 w-4 text-[#F5B749]" />
                      ) : (
                        <Lock className="h-4 w-4 text-[#5B6780]" />
                      )}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-[#EEF2FA]">{ach.name}</span>
                      {ach.rarity_percent !== null && (
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] tabular-nums ${
                            isRare
                              ? 'bg-[#9B7BFF]/20 text-[#E1D4FF]'
                              : 'bg-[#181E2B] text-[#94A0B8]'
                          }`}
                        >
                          {ach.rarity_percent.toFixed(1)}%
                        </span>
                      )}
                    </div>
                    {ach.description ? (
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-[#94A0B8]">
                        {ach.description}
                      </p>
                    ) : ach.is_hidden && !ach.is_unlocked ? (
                      <p className="mt-0.5 text-[11px] italic text-[#6E7C99]">Conquista secreta</p>
                    ) : null}
                    {ach.is_unlocked && ach.unlocked_at && (
                      <div className="mt-1 text-[10px] text-[#2FD187]">
                        Desbloqueada em {formatDateTimePtBr(ach.unlocked_at)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {data.achievements.length > 8 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="w-full rounded-lg border border-[#232B3D] bg-[#0D1017] py-2 text-xs font-medium text-[#94A0B8] hover:border-[#3A4868] hover:text-[#EEF2FA]"
            >
              {showAll
                ? 'Mostrar menos'
                : `Mostrar todas as ${data.achievements.length} conquistas`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
