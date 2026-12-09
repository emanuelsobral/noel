import { useQuery } from '@tanstack/react-query';
import {
  Check,
  Clock,
  Dices,
  Filter,
  FolderOpen,
  Gamepad2,
  HardDrive,
  RotateCcw,
  Sparkles,
  Tag,
} from 'lucide-react';
import { useState } from 'react';
import { formatBytes, formatPlaytime, providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import type { GameCardSummary, RandomizerInput } from '../types/ipc';
import { ConsoleModalControls } from './ConsoleModalControls';
import { ControllerButton } from './ControllerButton';
import { GameArtwork } from './GameArtwork';

const MAX_HOURS_OPTIONS = [
  { value: '', label: 'Qualquer tempo' },
  { value: '2', label: 'Até 2h' },
  { value: '5', label: 'Até 5h' },
  { value: '15', label: 'Até 15h' },
] as const;

type MaxHoursValue = (typeof MAX_HOURS_OPTIONS)[number]['value'];

function preference(game: GameCardSummary) {
  return Number(game.backlog_status === 'plan_to_play') * 2 + Number(game.is_favorite);
}

function cycleNext<T>(items: readonly T[], current: T): T {
  if (items.length === 0) return current;
  const idx = items.indexOf(current);
  return items[(idx + 1) % items.length];
}

export function ConsoleGameSuggestion({
  onClose,
  onDetails,
  onPlay,
}: {
  onClose: () => void;
  onDetails: (id: string) => void;
  onPlay: (id: string) => void;
}) {
  const [installedOnly, setInstalledOnly] = useState(false);
  const [unplayedOnly, setUnplayedOnly] = useState(false);
  const [providerId, setProviderId] = useState('');
  const [collectionId, setCollectionId] = useState('');
  const [tagId, setTagId] = useState('');
  const [volumeRoot, setVolumeRoot] = useState('');
  const [maxHours, setMaxHours] = useState<MaxHoursValue>('');
  const [customSeed, setCustomSeed] = useState('');
  const [excluded, setExcluded] = useState<string[]>([]);

  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: nexusApi.listProviders,
    staleTime: 60_000,
    retry: false,
  });

  const collectionsQuery = useQuery({
    queryKey: ['collections'],
    queryFn: nexusApi.listCollections,
    staleTime: 60_000,
    retry: false,
  });

  const tagsQuery = useQuery({
    queryKey: ['tags'],
    queryFn: nexusApi.listTags,
    staleTime: 60_000,
    retry: false,
  });

  const volumesQuery = useQuery({
    queryKey: ['volumes'],
    queryFn: nexusApi.listVolumes,
    staleTime: 60_000,
    retry: false,
  });

  const providers = (providersQuery.data ?? [])
    .filter((p) => p.total_games_count > 0)
    .sort((a, b) => b.total_games_count - a.total_games_count);
  const collections = collectionsQuery.data ?? [];
  const tags = tagsQuery.data ?? [];
  const volumes = volumesQuery.data ?? [];

  const parsedSeed = customSeed.trim() ? Number.parseInt(customSeed.trim(), 10) : null;
  const validSeed = parsedSeed != null && !Number.isNaN(parsedSeed) ? parsedSeed : null;

  const requestInput: RandomizerInput = {
    installed_only: installedOnly,
    exclude_game_ids: excluded,
  };
  if (unplayedOnly) requestInput.unplayed_only = true;
  if (providerId) requestInput.provider_id = providerId;
  if (maxHours) requestInput.max_playtime_minutes = Math.round(Number(maxHours) * 60);
  if (collectionId) requestInput.collection_id = collectionId;
  if (tagId) requestInput.tag_id = tagId;
  if (volumeRoot) requestInput.volume_root = volumeRoot;
  if (validSeed != null) requestInput.seed = validSeed;

  const activeFilterCount =
    Number(installedOnly) +
    Number(unplayedOnly) +
    Number(Boolean(providerId)) +
    Number(Boolean(collectionId)) +
    Number(Boolean(tagId)) +
    Number(Boolean(volumeRoot)) +
    Number(Boolean(maxHours)) +
    Number(validSeed != null);

  const result = useQuery({
    queryKey: [
      'console-game-suggestion',
      installedOnly,
      unplayedOnly,
      providerId,
      collectionId,
      tagId,
      volumeRoot,
      maxHours,
      validSeed,
      excluded,
    ],
    queryFn: () => nexusApi.pickRandomGame(requestInput),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });

  const draw = result.data;
  const game =
    draw?.picked &&
    [draw.picked, ...draw.runners_up].reduce((best, candidate) =>
      preference(candidate) > preference(best) ? candidate : best,
    );
  const alternatives = draw
    ? [draw.picked, ...draw.runners_up].filter((item): item is GameCardSummary =>
        Boolean(item && item.id !== game?.id),
      )
    : [];

  const canRedraw = Boolean(
    game && draw && (draw.eligible_count > 1 || excluded.length > 0) && validSeed == null,
  );
  const redraw = () => {
    if (game && draw && canRedraw)
      setExcluded(draw.eligible_count > 1 ? [...excluded, game.id] : [game.id]);
  };

  const resetExcluded = () => setExcluded([]);

  const clearFilters = () => {
    setInstalledOnly(false);
    setUnplayedOnly(false);
    setProviderId('');
    setCollectionId('');
    setTagId('');
    setVolumeRoot('');
    setMaxHours('');
    setCustomSeed('');
    setExcluded([]);
  };

  const selectedProvider = providers.find((p) => p.id === providerId);
  const selectedCollection = collections.find((c) => c.id === collectionId);
  const selectedTag = tags.find((t) => t.id === tagId);
  const selectedMaxHours =
    MAX_HOURS_OPTIONS.find((opt) => opt.value === maxHours) ?? MAX_HOURS_OPTIONS[0];

  return (
    <ConsoleModalControls
      revision={game?.id ?? result.status}
      onClose={onClose}
      onActionX={redraw}
      onActionY={() => game && onDetails(game.id)}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Sugestão de jogo"
        className="fixed inset-0 flex items-center justify-center bg-canvas/90 p-6 backdrop-blur-sm"
      >
        <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-subtle-border bg-surface shadow-2xl">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle-border px-6 py-4">
            <h2 className="flex items-center gap-2.5 text-xl font-bold text-ink-primary">
              <Dices className="h-5 w-5 text-accent" /> O que jogar agora?
            </h2>
            <div className="flex items-center gap-2 text-xs text-ink-secondary">
              {activeFilterCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/15 px-2.5 py-0.5 font-semibold text-ink-primary">
                  <Filter className="h-3 w-3 text-accent" />
                  {activeFilterCount} {activeFilterCount === 1 ? 'filtro' : 'filtros'}
                </span>
              )}
              {draw && (
                <span className="tabular-nums">
                  {draw.eligible_count} elegíveis · semente #{draw.seed_used}
                </span>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {/* Controller-friendly Filters (same filters as PC mode) */}
            <div className="space-y-3 rounded-2xl border border-subtle-border bg-canvas/75 p-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  aria-pressed={installedOnly}
                  onClick={() => {
                    setInstalledOnly((v) => !v);
                    resetExcluded();
                  }}
                  className={`console-button text-xs ${
                    installedOnly ? 'border-accent bg-accent/20 text-ink-primary' : ''
                  }`}
                >
                  {installedOnly && <Check className="h-3.5 w-3.5 text-accent" />}
                  Apenas instalados
                </button>

                <button
                  type="button"
                  aria-pressed={unplayedOnly}
                  onClick={() => {
                    setUnplayedOnly((v) => !v);
                    resetExcluded();
                  }}
                  className={`console-button text-xs ${
                    unplayedOnly ? 'border-accent bg-accent/20 text-ink-primary' : ''
                  }`}
                >
                  {unplayedOnly && <Check className="h-3.5 w-3.5 text-accent" />}
                  Nunca jogados (0h)
                </button>

                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Semente opcional"
                  value={customSeed}
                  onChange={(e) => {
                    setCustomSeed(e.target.value.replace(/[^\d]/g, ''));
                    resetExcluded();
                  }}
                  placeholder="Semente (opcional)"
                  className="w-44 rounded-xl border border-subtle-border bg-surface px-3 py-2 text-xs text-ink-primary placeholder:text-ink-secondary"
                />

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="console-button ml-auto text-xs text-ink-secondary"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Limpar filtros
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <button
                  type="button"
                  aria-label="Filtrar por plataforma"
                  disabled={providers.length === 0 && !providerId}
                  onClick={() => {
                    const ids = ['', ...providers.map((p) => p.id)];
                    setProviderId(cycleNext(ids, providerId));
                    resetExcluded();
                  }}
                  className={`console-button justify-start px-3.5 text-left text-xs ${
                    providerId ? 'border-accent bg-accent/15 text-ink-primary' : ''
                  }`}
                >
                  <Gamepad2 className="h-3.5 w-3.5 shrink-0 text-accent" />
                  <span className="truncate">
                    {selectedProvider
                      ? `${providerDisplayName(selectedProvider.id)} (${selectedProvider.total_games_count})`
                      : 'Qualquer plataforma'}
                  </span>
                </button>

                <button
                  type="button"
                  aria-label="Filtrar por coleção"
                  disabled={collections.length === 0 && !collectionId}
                  onClick={() => {
                    const ids = ['', ...collections.map((c) => c.id)];
                    setCollectionId(cycleNext(ids, collectionId));
                    resetExcluded();
                  }}
                  className={`console-button justify-start px-3.5 text-left text-xs ${
                    collectionId ? 'border-accent bg-accent/15 text-ink-primary' : ''
                  }`}
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-accent" />
                  <span className="truncate">
                    {selectedCollection
                      ? `${selectedCollection.name} (${selectedCollection.game_count})`
                      : 'Qualquer coleção'}
                  </span>
                </button>

                <button
                  type="button"
                  aria-label="Filtrar por tag"
                  disabled={tags.length === 0 && !tagId}
                  onClick={() => {
                    const ids = ['', ...tags.map((t) => t.id)];
                    setTagId(cycleNext(ids, tagId));
                    resetExcluded();
                  }}
                  className={`console-button justify-start px-3.5 text-left text-xs ${
                    tagId ? 'border-accent bg-accent/15 text-ink-primary' : ''
                  }`}
                >
                  <Tag className="h-3.5 w-3.5 shrink-0 text-accent" />
                  <span className="truncate">
                    {selectedTag ? selectedTag.name : 'Qualquer tag'}
                  </span>
                </button>

                <button
                  type="button"
                  aria-label="Filtrar por disco"
                  disabled={volumes.length === 0 && !volumeRoot}
                  onClick={() => {
                    const ids = ['', ...volumes];
                    setVolumeRoot(cycleNext(ids, volumeRoot));
                    resetExcluded();
                  }}
                  className={`console-button justify-start px-3.5 text-left text-xs ${
                    volumeRoot ? 'border-accent bg-accent/15 text-ink-primary' : ''
                  }`}
                >
                  <HardDrive className="h-3.5 w-3.5 shrink-0 text-accent" />
                  <span className="truncate">
                    {volumeRoot ? `Unidade ${volumeRoot.replace(/\\+$/, '')}` : 'Qualquer disco'}
                  </span>
                </button>

                <button
                  type="button"
                  aria-label="Tempo máximo jogado"
                  onClick={() => {
                    const values = MAX_HOURS_OPTIONS.map((o) => o.value);
                    setMaxHours(cycleNext(values, maxHours));
                    resetExcluded();
                  }}
                  className={`console-button justify-start px-3.5 text-left text-xs ${
                    maxHours ? 'border-accent bg-accent/15 text-ink-primary' : ''
                  }`}
                >
                  <Clock className="h-3.5 w-3.5 shrink-0 text-accent" />
                  <span className="truncate">{selectedMaxHours.label}</span>
                </button>
              </div>
            </div>

            {/* Spotlight Result */}
            {result.isPending ? (
              <p role="status" className="py-8 text-center text-sm text-ink-secondary">
                Escolhendo um jogo da biblioteca…
              </p>
            ) : result.isError ? (
              <div className="py-6 text-center">
                <button
                  type="button"
                  className="console-button"
                  data-console-primary
                  onClick={() => void result.refetch()}
                >
                  Tentar novamente
                </button>
              </div>
            ) : game ? (
              <div className="flex flex-col gap-6 rounded-2xl border border-accent/35 bg-gradient-to-br from-elevated/80 via-surface to-surface p-5 sm:flex-row sm:items-center">
                <div className="aspect-[2/3] w-36 shrink-0 overflow-hidden rounded-xl border border-subtle-border shadow-xl sm:w-44">
                  <GameArtwork
                    gameId={game.id}
                    title={game.canonical_title}
                    providerId={game.primary_provider_id}
                    hasArtwork={Boolean(game.cover_cache_path)}
                    artworkPath={game.cover_cache_path}
                    kind="cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                    <span className="inline-flex items-center gap-1 rounded-full bg-accent/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent">
                      <Sparkles className="h-3 w-3" />
                      {game.backlog_status === 'plan_to_play'
                        ? 'Quero jogar'
                        : game.is_favorite
                          ? 'Favorito'
                          : 'Sorteado'}
                    </span>
                    <span>{providerDisplayName(game.primary_provider_id)}</span>
                    <span>·</span>
                    <span>{game.is_installed ? 'Instalado' : 'Na biblioteca'}</span>
                    {game.volume_root && (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-accent">
                          <HardDrive className="h-3 w-3" />
                          Disco {game.volume_root.replace(/\\+$/, '')}
                        </span>
                      </>
                    )}
                    {game.size_bytes != null && game.size_bytes > 0 && (
                      <>
                        <span>·</span>
                        <span className="tabular-nums">{formatBytes(game.size_bytes)}</span>
                      </>
                    )}
                  </div>

                  <h3 className="my-2 text-3xl font-bold text-ink-primary">
                    {game.canonical_title}
                  </h3>

                  <p className="mb-4 text-sm text-ink-secondary">
                    {game.backlog_status === 'plan_to_play'
                      ? 'Da sua lista Quero jogar'
                      : game.is_favorite
                        ? 'Um dos seus favoritos'
                        : 'Sorteado da sua biblioteca'}
                    {game.total_playtime_seconds != null && (
                      <span className="ml-2 tabular-nums">
                        · Tempo: {formatPlaytime(game.total_playtime_seconds)}
                      </span>
                    )}
                  </p>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="console-button console-primary"
                      data-console-primary
                      onClick={() => (game.is_installed ? onPlay(game.id) : onDetails(game.id))}
                    >
                      <ControllerButton button="A" />{' '}
                      {game.is_installed ? 'Jogar agora' : 'Ver jogo'}
                    </button>
                    {game.is_installed && (
                      <button
                        type="button"
                        className="console-button"
                        onClick={() => onDetails(game.id)}
                      >
                        <ControllerButton button="Y" /> Detalhes
                      </button>
                    )}
                    {canRedraw && (
                      <button type="button" className="console-button" onClick={redraw}>
                        <ControllerButton button="X" /> Sortear outro
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-subtle-border bg-canvas/60 p-6 text-center">
                <p className="text-sm font-semibold text-ink-primary">
                  Nenhum jogo disponível para sugerir com esses filtros.
                </p>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    data-console-primary
                    className="console-button console-primary mt-4"
                    onClick={clearFilters}
                  >
                    <RotateCcw className="h-4 w-4" /> Limpar filtros
                  </button>
                )}
              </div>
            )}

            {/* Runners-up ("Jogar a seguir") */}
            {alternatives.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                  Jogar a seguir (alternativas)
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {alternatives.slice(0, 3).map((alt) => (
                    <button
                      key={alt.id}
                      type="button"
                      onClick={() => onDetails(alt.id)}
                      className="console-button flex items-center justify-start gap-3 rounded-xl p-2.5 text-left"
                    >
                      <div className="h-14 w-10 shrink-0 overflow-hidden rounded border border-subtle-border bg-canvas">
                        <GameArtwork
                          gameId={alt.id}
                          title={alt.canonical_title}
                          providerId={alt.primary_provider_id}
                          hasArtwork={Boolean(alt.cover_cache_path)}
                          artworkPath={alt.cover_cache_path}
                          kind="cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-ink-primary">
                          {alt.canonical_title}
                        </p>
                        <p className="truncate text-[10px] text-ink-secondary">
                          {providerDisplayName(alt.primary_provider_id)}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between border-t border-subtle-border bg-canvas/60 px-6 py-3">
            <button type="button" className="console-button" onClick={onClose}>
              <ControllerButton button="B" /> Voltar
            </button>
            <span className="text-xs text-ink-secondary">
              Use ↑ ↓ ← → para ajustar filtros · <ControllerButton button="X" /> Sortear outro
            </span>
          </div>
        </div>
      </section>
    </ConsoleModalControls>
  );
}
