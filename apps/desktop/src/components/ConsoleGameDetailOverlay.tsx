import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Calendar,
  Clock,
  HardDrive,
  Heart,
  Layers,
  Play,
  Tag,
  Trophy,
} from 'lucide-react';
import { useState } from 'react';

import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import { formatBytes, formatPlaytime, providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import type { BacklogStatus } from '../types/ipc';
import { GameArtwork } from './GameArtwork';

const BACKLOG_CYCLE: BacklogStatus[] = [
  'playing',
  'paused',
  'completed',
  'completed_100',
  'never_played',
];

const BACKLOG_LABELS: Record<BacklogStatus, string> = {
  never_played: 'Nunca jogado',
  plan_to_play: 'Quero jogar',
  playing: 'Jogando',
  paused: 'Pausado',
  completed: 'Zerado',
  completed_100: 'Completado 100%',
  dropped: 'Abandonado',
  replaying: 'Rejogando',
};

interface ConsoleGameDetailOverlayProps {
  gameId: string;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function ConsoleGameDetailOverlay({
  gameId,
  onClose,
  onNotify,
}: ConsoleGameDetailOverlayProps) {
  const queryClient = useQueryClient();
  const [actionIdx, setActionIdx] = useState(0);

  const detailQuery = useQuery({
    queryKey: ['game-detail', gameId],
    queryFn: () => nexusApi.getGameDetail(gameId),
  });

  const achQuery = useQuery({
    queryKey: ['game-achievements', gameId],
    queryFn: () => nexusApi.getGameAchievements(gameId),
  });

  const launchMutation = useMutation({
    mutationFn: () => nexusApi.launchGame(gameId),
    onSuccess: (res) => onNotify(res.message || 'Iniciando jogo...'),
    onError: (err) => onNotify(err instanceof Error ? err.message : String(err)),
  });

  const updateMutation = useMutation({
    mutationFn: (patch: Parameters<typeof nexusApi.updateGameUserData>[1]) =>
      nexusApi.updateGameUserData(gameId, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['game-detail', gameId] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['gamer-statistics'] });
    },
  });

  const switchPlatformMutation = useMutation({
    mutationFn: (providerId: string) => nexusApi.setPreferredPlatform(gameId, providerId, null),
    onSuccess: (_data, providerId) => {
      onNotify(`Versão padrão alterada para ${providerDisplayName(providerId)}.`);
      void queryClient.invalidateQueries({ queryKey: ['game-detail', gameId] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const game = detailQuery.data;
  const ach = achQuery.data;
  const installedInst = game?.installations.find((i) => i.install_state === 'installed') ?? null;

  const actions = (() => {
    if (!game) return [] as Array<{ id: string; label: string; run: () => void }>;
    const list: Array<{ id: string; label: string; run: () => void }> = [];
    if (installedInst) {
      list.push({
        id: 'play',
        label: 'Jogar Agora',
        run: () => launchMutation.mutate(),
      });
    }
    list.push({
      id: 'favorite',
      label: game.is_favorite ? 'Remover Favorito' : 'Favoritar',
      run: () => {
        updateMutation.mutate({ is_favorite: !game.is_favorite });
        onNotify(game.is_favorite ? 'Removido dos favoritos.' : 'Adicionado aos favoritos!');
      },
    });
    list.push({
      id: 'backlog',
      label: `Status: ${BACKLOG_LABELS[game.backlog_status]}`,
      run: () => {
        const curIdx = BACKLOG_CYCLE.indexOf(game.backlog_status);
        const next = BACKLOG_CYCLE[(curIdx + 1) % BACKLOG_CYCLE.length];
        updateMutation.mutate({ backlog_status: next });
        onNotify(`Status alterado para ${BACKLOG_LABELS[next]}.`);
      },
    });
    if (game.provider_games.length > 1) {
      const providers = Array.from(new Set(game.provider_games.map((p) => p.provider_id)));
      const current = game.preferred_provider_id ?? providers[0];
      const nextProvider = providers[(providers.indexOf(current) + 1) % providers.length];
      list.push({
        id: 'provider',
        label: `Loja: ${providerDisplayName(current)} → ${providerDisplayName(nextProvider)}`,
        run: () => switchPlatformMutation.mutate(nextProvider),
      });
    }
    list.push({
      id: 'close',
      label: 'Voltar (B)',
      run: onClose,
    });
    return list;
  })();

  const safeIdx = actions.length > 0 ? Math.min(actionIdx, actions.length - 1) : 0;

  useConsoleGamepad({
    onLeft: () => setActionIdx((i) => Math.max(0, i - 1)),
    onRight: () => setActionIdx((i) => Math.min(Math.max(0, actions.length - 1), i + 1)),
    onUp: () => {},
    onDown: () => {},
    onConfirm: () => actions[safeIdx]?.run(),
    onBack: onClose,
    onActionX: () => {
      if (!game) return;
      updateMutation.mutate({ is_favorite: !game.is_favorite });
      onNotify(game.is_favorite ? 'Removido dos favoritos.' : 'Adicionado aos favoritos!');
    },
  });

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#06080D]/95 backdrop-blur-xl">
      {/* Backdrop */}
      {game && (game.banner_cache_path || game.cover_cache_path) && (
        <div className="pointer-events-none absolute inset-0 z-0 opacity-25 blur-lg">
          <GameArtwork
            gameId={game.id}
            title={game.canonical_title}
            providerId={game.preferred_provider_id ?? game.provider_games[0]?.provider_id ?? null}
            hasArtwork
            artworkPath={game.banner_cache_path ?? game.cover_cache_path}
            kind={game.banner_cache_path ? 'banner' : 'cover'}
            fit="cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#06080D] via-[#06080D]/80 to-[#06080D]/40" />
        </div>
      )}

      {/* Header */}
      <div className="relative z-10 flex items-center justify-between border-b border-white/10 px-10 py-4">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-[#11151E]/85 px-4 py-2 text-xs font-semibold text-[#EEF2FA] hover:border-[#4C82FF]"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar (B / Esc)
        </button>
        <div className="flex items-center gap-4 text-xs text-[#94A0B8]">
          <span>←→: Selecionar Ação</span>
          <span>A / Enter: Confirmar</span>
          <span>X: Favoritar</span>
          <span>B / Esc: Voltar</span>
        </div>
      </div>

      {/* Main Content */}
      <div className="relative z-10 flex-1 overflow-y-auto px-10 py-8">
        {detailQuery.isLoading || !game ? (
          <p className="text-sm text-[#94A0B8]">Carregando detalhes do jogo...</p>
        ) : (
          <div className="mx-auto max-w-6xl space-y-8">
            <div className="flex flex-col gap-8 md:flex-row">
              {/* Vertical Cover */}
              <div className="relative aspect-[2/3] w-52 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-[#0D1017] shadow-2xl">
                <GameArtwork
                  gameId={game.id}
                  title={game.canonical_title}
                  providerId={
                    game.preferred_provider_id ?? game.provider_games[0]?.provider_id ?? null
                  }
                  hasArtwork={Boolean(game.cover_cache_path)}
                  artworkPath={game.cover_cache_path}
                  kind="cover"
                  fit="contain"
                />
              </div>

              {/* Meta & Focusable Actions */}
              <div className="flex flex-1 flex-col justify-between gap-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {game.provider_games.map((pg) => (
                      <span
                        key={pg.id}
                        className={`rounded-md border px-2.5 py-0.5 font-semibold ${
                          pg.provider_id === game.preferred_provider_id
                            ? 'border-[#4C82FF] bg-[#4C82FF]/20 text-[#CFE0FF]'
                            : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8]'
                        }`}
                      >
                        {providerDisplayName(pg.provider_id)}
                      </span>
                    ))}
                    {installedInst && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#2FD187]/40 bg-[#10241A] px-2.5 py-0.5 font-semibold text-[#7BE9B5]">
                        <HardDrive className="h-3 w-3" />
                        {installedInst.volume_root?.replace(/\\+$/, '') ?? 'Instalado'}
                        {installedInst.size_bytes
                          ? ` · ${formatBytes(installedInst.size_bytes)}`
                          : ''}
                      </span>
                    )}
                    {game.release_date && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#232B3D] bg-[#11151E] px-2.5 py-0.5 text-[#CBD5E8]">
                        <Calendar className="h-3 w-3 text-[#4C82FF]" />
                        {game.release_date}
                      </span>
                    )}
                  </div>

                  <h2
                    className="mt-3 text-3xl font-extrabold text-white md:text-4xl"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {game.canonical_title}
                  </h2>

                  <div className="mt-3 flex flex-wrap items-center gap-5 text-sm text-[#CBD5E8]">
                    <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
                      <Clock className="h-4 w-4 text-[#4C82FF]" />
                      {formatPlaytime(game.total_playtime_seconds)}
                    </span>
                    {ach && ach.total_count > 0 && (
                      <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums text-[#F5B749]">
                        <Trophy className="h-4 w-4" />
                        {ach.unlocked_count}/{ach.total_count} conquistas (
                        {Math.round((ach.unlocked_count / ach.total_count) * 100)}%)
                      </span>
                    )}
                    {game.developer && (
                      <span className="text-xs text-[#94A0B8]">Estúdio: {game.developer}</span>
                    )}
                  </div>

                  {game.description && (
                    <p className="mt-4 line-clamp-3 max-w-3xl text-sm leading-relaxed text-[#CBD5E8]">
                      {game.description}
                    </p>
                  )}
                </div>

                {/* Focusable Action Buttons */}
                <div className="flex flex-wrap items-center gap-3">
                  {actions.map((act, idx) => {
                    const focused = idx === safeIdx;
                    const isPlay = act.id === 'play';
                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => {
                          setActionIdx(idx);
                          act.run();
                        }}
                        className={`inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold transition-all ${
                          isPlay
                            ? focused
                              ? 'scale-105 bg-[#2FD187] text-[#07130D] ring-2 ring-white shadow-xl'
                              : 'bg-[#2FD187]/80 text-[#07130D]'
                            : focused
                              ? 'scale-105 border-2 border-[#4C82FF] bg-[#1C2842] text-white shadow-xl'
                              : 'border border-[#232B3D] bg-[#11151E] text-[#CBD5E8]'
                        }`}
                      >
                        {act.id === 'play' && <Play className="h-4 w-4 fill-current" />}
                        {act.id === 'favorite' && (
                          <Heart
                            className={`h-4 w-4 ${game.is_favorite ? 'fill-[#F05D6C] text-[#F05D6C]' : ''}`}
                          />
                        )}
                        {act.id === 'backlog' && <Tag className="h-4 w-4 text-[#4C82FF]" />}
                        {act.id === 'provider' && <Layers className="h-4 w-4 text-[#2FD187]" />}
                        {act.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Achievements Showcase inside Console Detail */}
            {ach && ach.achievements.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-[#11151E]/80 p-5">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                    <Trophy className="h-4 w-4 text-[#F5B749]" />
                    Conquistas ({ach.unlocked_count}/{ach.total_count})
                  </h3>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {ach.achievements.slice(0, 9).map((item) => (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-3 ${
                        item.is_unlocked
                          ? 'border-[#F5B749]/35 bg-[#1B1710]/70'
                          : 'border-[#232B3D] bg-[#0D1017]/70 opacity-65'
                      }`}
                    >
                      <p className="truncate text-xs font-bold text-[#EEF2FA]">{item.name}</p>
                      {item.description && (
                        <p className="mt-1 line-clamp-2 text-[11px] text-[#94A0B8]">
                          {item.description}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
