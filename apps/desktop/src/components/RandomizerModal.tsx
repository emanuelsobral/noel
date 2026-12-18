import { useMutation, useQuery } from '@tanstack/react-query';
import { Dices, ExternalLink, HardDrive, Play, RefreshCw, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatBytes, formatPlaytime, providerDisplayName } from '../lib/format';
import { preferPlannedGames } from '../lib/gameSuggestion';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { GameCardSummary, RandomizerResult } from '../types/ipc';
import { GameArtwork } from './GameArtwork';
import { dismissPanel } from './usePageMotion';

interface RandomizerModalProps {
  open: boolean;
  suggest?: boolean;
  onClose: () => void;
}

export function RandomizerModal({ open, onClose, suggest = false }: RandomizerModalProps) {
  const navigate = useNavigate();
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);

  const [installedOnly, setInstalledOnly] = useState(!suggest);
  const [unplayedOnly, setUnplayedOnly] = useState(false);
  const [providerId, setProviderId] = useState('');
  const [maxHours, setMaxHours] = useState('');
  const [collectionId, setCollectionId] = useState('');
  const [tagId, setTagId] = useState('');
  const [volumeRoot, setVolumeRoot] = useState('');
  const [customSeed, setCustomSeed] = useState('');
  const [seenIds, setSeenIds] = useState<string[]>([]);
  const [result, setResult] = useState<RandomizerResult | null>(null);
  const didInitRef = useRef(false);

  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: nexusApi.listProviders,
    enabled: open,
  });

  const collectionsQuery = useQuery({
    queryKey: ['collections'],
    queryFn: nexusApi.listCollections,
    enabled: open,
  });

  const tagsQuery = useQuery({
    queryKey: ['tags'],
    queryFn: nexusApi.listTags,
    enabled: open,
  });

  const volumesQuery = useQuery({
    queryKey: ['volumes'],
    queryFn: nexusApi.listVolumes,
    enabled: open,
  });

  const pickMutation = useMutation({
    mutationFn: (exclude: string[]) => {
      const parsedSeed = customSeed.trim() ? Number.parseInt(customSeed.trim(), 10) : null;
      return nexusApi.pickRandomGame({
        installed_only: installedOnly,
        unplayed_only: unplayedOnly,
        provider_id: providerId || null,
        max_playtime_minutes: maxHours.trim() ? Math.round(Number(maxHours) * 60) : null,
        collection_id: collectionId || null,
        tag_id: tagId || null,
        volume_root: volumeRoot || null,
        exclude_game_ids: exclude,
        seed: parsedSeed != null && !Number.isNaN(parsedSeed) ? parsedSeed : null,
      });
    },
    onSuccess: (draw) => {
      const res = suggest ? preferPlannedGames(draw) : draw;
      setResult(res);
      if (res.picked) {
        const pickedId = res.picked.id;
        setSeenIds((prev) => (prev.includes(pickedId) ? prev : [...prev, pickedId]));
      }
    },
  });

  const launchMutation = useMutation({
    mutationFn: (game: GameCardSummary) => nexusApi.launchGame(game.id),
    onSuccess: (event) => {
      setLaunchStatus(event);
      onClose();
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

  const mutatePick = pickMutation.mutate;

  // Trigger an initial roll when opened
  useEffect(() => {
    if (open && !didInitRef.current) {
      didInitRef.current = true;
      mutatePick([]);
    }
    if (!open) {
      didInitRef.current = false;
      setResult(null);
      setSeenIds([]);
    }
  }, [open, mutatePick]);

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!open || !el) return;
    el.showModal();
    return () => el.close();
  }, [open]);
  if (!open) return null;

  const picked = result?.picked ?? null;

  const handleReroll = (resetSeen = false) => {
    const nextExclude = resetSeen || customSeed.trim() ? [] : seenIds;
    if (resetSeen) setSeenIds([]);
    pickMutation.mutate(nextExclude);
  };

  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        dismissPanel(dialog.current, onClose);
      }}
      className="m-auto w-full max-w-2xl rounded-2xl bg-transparent text-ink-primary backdrop:bg-black/75 backdrop:backdrop-blur-xs"
      aria-modal="true"
      aria-label="O que jogar agora?"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#232B3D] bg-[#11151E] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#232B3D] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Dices className="h-5 w-5 text-[#2FD187]" />
            <div>
              <h2 className="text-base font-semibold text-[#EEF2FA]">O que jogar agora?</h2>
              <p className="text-[11px] text-[#94A0B8]">
                {suggest
                  ? 'Priorizamos os jogos que você pretende jogar e seus favoritos.'
                  : 'Use os filtros para escolher entre os jogos da biblioteca.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dismissPanel(dialog.current, onClose)}
            aria-label="Fechar"
            className="rounded-lg p-1 text-[#94A0B8] hover:bg-[#1B2233] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Filters */}
          <div className="space-y-3 rounded-xl border border-[#232B3D] bg-[#0D1017] p-4">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#CBD5E8]">
                <input
                  type="checkbox"
                  checked={installedOnly}
                  onChange={(e) => setInstalledOnly(e.target.checked)}
                />
                Apenas instalados
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#CBD5E8]">
                <input
                  type="checkbox"
                  checked={unplayedOnly}
                  onChange={(e) => setUnplayedOnly(e.target.checked)}
                />
                Nunca jogados (0h)
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <select
                aria-label="Filtrar por plataforma"
                value={providerId}
                onChange={(e) => setProviderId(e.target.value)}
                className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
              >
                <option value="">Qualquer plataforma</option>
                {(providersQuery.data ?? [])
                  .filter((p) => p.total_games_count > 0)
                  .sort((a, b) => b.total_games_count - a.total_games_count)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {providerDisplayName(p.id)} ({p.total_games_count})
                    </option>
                  ))}
              </select>

              <select
                aria-label="Filtrar por coleção"
                value={collectionId}
                onChange={(e) => setCollectionId(e.target.value)}
                className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
              >
                <option value="">Qualquer coleção</option>
                {(collectionsQuery.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.game_count})
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar por tag"
                value={tagId}
                onChange={(e) => setTagId(e.target.value)}
                className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
              >
                <option value="">Qualquer tag</option>
                {(tagsQuery.data ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar por disco"
                value={volumeRoot}
                onChange={(e) => setVolumeRoot(e.target.value)}
                className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
              >
                <option value="">Qualquer disco</option>
                {(volumesQuery.data ?? []).map((v) => (
                  <option key={v} value={v}>
                    Unidade {v.replace(/\\+$/, '')}
                  </option>
                ))}
              </select>

              <select
                aria-label="Tempo máximo jogado"
                value={maxHours}
                onChange={(e) => setMaxHours(e.target.value)}
                className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
              >
                <option value="">Qualquer tempo</option>
                <option value="2">Até 2h jogadas</option>
                <option value="5">Até 5h jogadas</option>
                <option value="15">Até 15h jogadas</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <label htmlFor="rand-seed" className="text-[11px] text-[#6E7C99]">
                  Semente (opcional):
                </label>
                <input
                  id="rand-seed"
                  type="number"
                  value={customSeed}
                  onChange={(e) => setCustomSeed(e.target.value)}
                  placeholder="Aleatória"
                  className="w-28 rounded-md border border-[#232B3D] bg-[#11151E] px-2 py-1 text-[11px] text-[#EEF2FA] placeholder:text-[#5B6780]"
                />
              </div>

              <button
                type="button"
                disabled={pickMutation.isPending}
                onClick={() => handleReroll(true)}
                className="inline-flex items-center gap-1.5 rounded-lg action-accent px-3.5 py-1.5 text-xs font-semibold"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${pickMutation.isPending ? 'motion-safe:animate-spin' : ''}`}
                />
                Aplicar e sortear
              </button>
            </div>
          </div>

          {/* Picked Spotlight */}
          {picked ? (
            <div className="rounded-2xl border border-[#2FD187]/40 bg-gradient-to-br from-[#10231B] via-[#11151E] to-[#11151E] p-5">
              <div className="flex flex-col gap-5 sm:flex-row">
                <div className="h-44 w-32 shrink-0 overflow-hidden rounded-xl border border-[#2A3750] bg-[#141925] shadow-xl">
                  <GameArtwork
                    gameId={picked.id}
                    title={picked.canonical_title}
                    providerId={picked.primary_provider_id}
                    hasArtwork={Boolean(picked.cover_cache_path)}
                    artworkPath={picked.cover_cache_path}
                    kind="cover"
                    fit="poster"
                  />
                </div>

                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#2FD187]/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#2FD187]">
                        <Sparkles className="h-3 w-3" />
                        Escolhido para você
                      </span>
                      <span className="text-[11px] text-[#6E7C99] tabular-nums">
                        {result?.eligible_count ?? 0} elegíveis · semente #{result?.seed_used}
                      </span>
                    </div>

                    <h3
                      className="mt-2 text-2xl font-bold text-[#EEF2FA]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {picked.canonical_title}
                    </h3>

                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#94A0B8]">
                      <span>{providerDisplayName(picked.primary_provider_id)}</span>
                      {picked.volume_root && (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#2FD187]">
                          <HardDrive className="h-3 w-3" />
                          Disco {picked.volume_root.replace(/\\+$/, '')}
                        </span>
                      )}
                      {picked.size_bytes != null && picked.size_bytes > 0 && (
                        <span className="tabular-nums">{formatBytes(picked.size_bytes)}</span>
                      )}
                      <span className="tabular-nums">
                        Tempo: {formatPlaytime(picked.total_playtime_seconds)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    {picked.is_installed && (
                      <button
                        type="button"
                        disabled={launchMutation.isPending}
                        onClick={() => launchMutation.mutate(picked)}
                        className="inline-flex items-center gap-2 rounded-lg bg-[#2FD187] px-4 py-2 text-xs font-bold text-[#07130D] hover:bg-[#25BA76]"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Jogar agora
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate(`/game/${picked.id}`);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3.5 py-2 text-xs font-medium text-[#EEF2FA] hover:border-[#4C82FF]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Ver detalhes
                    </button>

                    <button
                      type="button"
                      disabled={pickMutation.isPending}
                      onClick={() => handleReroll(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#0D1017] px-3.5 py-2 text-xs font-medium text-[#CBD5E8] hover:border-[#4C82FF]"
                    >
                      <Dices className="h-3.5 w-3.5 text-[#4C82FF]" />
                      Sortear outro
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-[#232B3D] bg-[#0D1017] p-6 text-center">
              <p className="text-sm font-medium text-[#EEF2FA]">
                Nenhum jogo elegível encontrado com esses filtros.
              </p>
              <p className="mt-1 text-xs text-[#94A0B8]">
                Relaxe os filtros acima ou clique em "Aplicar e sortear" para reiniciar a fila.
              </p>
            </div>
          )}

          {/* Runners-up ("Jogar a seguir") */}
          {result && result.runners_up.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#6E7C99]">
                Jogar a seguir (alternativas)
              </p>
              <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {result.runners_up.map((alt) => (
                  <button
                    key={alt.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/game/${alt.id}`);
                    }}
                    className="flex items-center gap-3 rounded-xl border border-[#232B3D] bg-[#0D1017] p-2.5 text-left transition hover:border-[#4C82FF]"
                  >
                    <div className="h-14 w-10 shrink-0 overflow-hidden rounded border border-[#232B3D] bg-[#141925]">
                      <GameArtwork
                        gameId={alt.id}
                        title={alt.canonical_title}
                        providerId={alt.primary_provider_id}
                        hasArtwork={Boolean(alt.cover_cache_path)}
                        artworkPath={alt.cover_cache_path}
                        kind="cover"
                        fit="poster"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#EEF2FA]">
                        {alt.canonical_title}
                      </p>
                      <p className="truncate text-[10px] text-[#94A0B8]">
                        {providerDisplayName(alt.primary_provider_id)}
                      </p>
                      {alt.volume_root && (
                        <p className="mt-0.5 text-[10px] font-semibold text-[#2FD187]">
                          Disco {alt.volume_root.replace(/\\+$/, '')}
                        </p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
