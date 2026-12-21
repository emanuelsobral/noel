import { Notice } from '../components/Feedback';
import './library.css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bookmark,
  Columns2,
  Dices,
  EyeOff,
  FolderPlus,
  HardDrive,
  History,
  LayoutGrid,
  Library,
  List,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ArtworkPickerModal } from '../components/ArtworkPickerModal';
import { CollectionModal } from '../components/CollectionModal';
import { CARD_WIDTH_BY_SIZE, GameGrid } from '../components/GameGrid';
import { ProviderIcon } from '../components/ProviderIcon';
import { RandomizerModal } from '../components/RandomizerModal';
import { SteamSplitView } from '../components/SteamSplitView';
import { BACKLOG_LABELS, formatBytes, providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { type CardSize, type InstallFilterMode, useUiStore } from '../store/uiStore';
import type {
  BacklogStatus,
  GameCardSummary,
  GameDetail,
  LibraryFilter,
  LibrarySort,
} from '../types/ipc';

interface LibraryPageProps {
  installedOnly?: boolean;
}

const BACKLOG_OPTIONS: BacklogStatus[] = [
  'never_played',
  'plan_to_play',
  'playing',
  'paused',
  'completed',
  'completed_100',
  'dropped',
  'replaying',
];

const FEATURE_LABELS: Record<string, string> = {
  controller_support: 'Suporte a controle',
  'Single Player': 'Um jogador',
  'Co-op': 'Cooperativo',
  Multiplayer: 'Multijogador',
  Competitive: 'Competitivo',
};
const SORT_OPTIONS: Array<{ value: LibrarySort; label: string }> = [
  { value: 'title_asc', label: 'Nome (A–Z)' },
  { value: 'title_desc', label: 'Nome (Z–A)' },
  { value: 'recent_played', label: 'Recentes' },
  { value: 'playtime_desc', label: 'Mais tempo jogado' },
  { value: 'achievement_desc', label: '% de Conquistas' },
  { value: 'added_desc', label: 'Recém-adicionados' },
  { value: 'size_desc', label: 'Maior tamanho' },
];

export function LibraryPage({ installedOnly = false }: LibraryPageProps) {
  const navigate = useNavigate();
  const softwareOnly = useUiStore((s) => s.softwareOnly);
  const setSoftwareOnly = useUiStore((s) => s.setSoftwareOnly);
  const queryClient = useQueryClient();
  const viewMode = useUiStore((s) => s.viewMode);
  const setViewMode = useUiStore((s) => s.setViewMode);
  const cardSize = useUiStore((s) => s.cardSize);
  const setCardSize = useUiStore((s) => s.setCardSize);
  const rawSearch = useUiStore((s) => s.search.trim());
  const [term, setTerm] = useState(rawSearch);
  useEffect(() => {
    if (!rawSearch) {
      setTerm('');
      return;
    }
    const timer = window.setTimeout(() => setTerm(rawSearch), 100);
    return () => window.clearTimeout(timer);
  }, [rawSearch]);
  const search = rawSearch ? term : '';
  const providerFilter = useUiStore((s) => s.providerFilter);
  const setProviderFilter = useUiStore((s) => s.setProviderFilter);
  const volumeFilter = useUiStore((s) => s.volumeFilter);
  const setVolumeFilter = useUiStore((s) => s.setVolumeFilter);
  const backlogFilter = useUiStore((s) => s.backlogFilter);
  const setBacklogFilter = useUiStore((s) => s.setBacklogFilter);
  const collectionFilter = useUiStore((s) => s.collectionFilter);
  const setCollectionFilter = useUiStore((s) => s.setCollectionFilter);
  const tagFilter = useUiStore((s) => s.tagFilter);
  const setTagFilter = useUiStore((s) => s.setTagFilter);
  const featureFilter = useUiStore((s) => s.featureFilter);
  const setFeatureFilter = useUiStore((s) => s.setFeatureFilter);
  const selectedSplitGameId = useUiStore((s) => s.selectedSplitGameId);
  const setSelectedSplitGameId = useUiStore((s) => s.setSelectedSplitGameId);
  const installFilter = useUiStore((s) => s.installFilter);
  const setInstallFilter = useUiStore((s) => s.setInstallFilter);
  const favoritesOnly = useUiStore((s) => s.favoritesOnly);
  const setFavoritesOnly = useUiStore((s) => s.setFavoritesOnly);
  const includeHidden = useUiStore((s) => s.includeHidden);
  const setIncludeHidden = useUiStore((s) => s.setIncludeHidden);
  const formerGamePassOnly = useUiStore((s) => s.formerGamePassOnly);
  const setFormerGamePassOnly = useUiStore((s) => s.setFormerGamePassOnly);
  const sort = useUiStore((s) => s.sort);
  const setSort = useUiStore((s) => s.setSort);
  const resetFilters = useUiStore((s) => s.resetFilters);
  const setManualModalOpen = useUiStore((s) => s.setManualModalOpen);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);
  const batchArtworkProgress = useUiStore((s) => Boolean(s.batchArtworkProgress));

  const [artworkTargetGame, setArtworkTargetGame] = useState<GameDetail | null>(null);
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const [randomizerModalOpen, setRandomizerModalOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const filter: LibraryFilter = useMemo(
    () => ({
      software_only: softwareOnly,
      search: search.trim() ? search.trim() : null,
      provider_id: providerFilter,
      // Hydra and GameWave live in their own dedicated tabs so they don't clutter main Library
      exclude_providers: providerFilter ? [] : ['hydra', 'gamewave'],
      installed_only: installedOnly || (!formerGamePassOnly && installFilter === 'installed'),
      not_installed_only:
        !formerGamePassOnly && !installedOnly && installFilter === 'not_installed',
      favorites_only: favoritesOnly,
      include_hidden: includeHidden,
      former_subscription_only: !installedOnly && formerGamePassOnly,
      backlog_status: backlogFilter,
      volume_root: volumeFilter,
      collection_id: collectionFilter,
      tag_id: tagFilter,
      feature: featureFilter,
      sort,
    }),
    [
      softwareOnly,
      search,
      providerFilter,
      installedOnly,
      installFilter,
      favoritesOnly,
      includeHidden,
      formerGamePassOnly,
      backlogFilter,
      volumeFilter,
      collectionFilter,
      tagFilter,
      featureFilter,
      sort,
    ],
  );

  const gamesQuery = useQuery({
    queryKey: ['games', filter],
    queryFn: () => nexusApi.listGames(filter),
    gcTime: filter.search ? 30_000 : 300_000,
  });

  const collectionsQuery = useQuery({
    queryKey: ['collections'],
    queryFn: nexusApi.listCollections,
  });

  const tagsQuery = useQuery({
    queryKey: ['tags'],
    queryFn: nexusApi.listTags,
  });

  const volumesQuery = useQuery({
    queryKey: ['volumes'],
    queryFn: () => nexusApi.listVolumes(),
  });

  const storageQuery = useQuery({
    queryKey: ['storage'],
    queryFn: () => nexusApi.getStorageOverview(),
  });

  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: () => nexusApi.listProviders(),
  });

  const sgdbStatusQuery = useQuery({
    queryKey: ['steamgriddb-status'],
    queryFn: () => nexusApi.getSteamGridDbStatus(),
  });

  const toggleFavMutation = useMutation({
    mutationFn: (game: GameCardSummary) =>
      nexusApi.updateGameUserData(game.id, { is_favorite: !game.is_favorite }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const toggleHiddenMutation = useMutation({
    mutationFn: (game: GameCardSummary) =>
      nexusApi.updateGameUserData(game.id, { is_hidden: !game.is_hidden }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const launchMutation = useMutation({
    mutationFn: (game: GameCardSummary) => nexusApi.launchGame(game.id),
    onSuccess: (event) => {
      setLaunchStatus(event);
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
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

  const openFolderMutation = useMutation({
    mutationFn: (game: GameCardSummary) => nexusApi.openInstallationFolder(game.id),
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

  const rescanMutation = useMutation({
    mutationFn: () => nexusApi.runDiscovery(),
    // Discovery completion is handled once by TauriEventBridge.
  });

  const batchArtMutation = useMutation({
    mutationFn: () => nexusApi.fillMissingArtwork(),
    onSuccess: (summary) => {
      setLaunchStatus({
        game_id: '',
        installation_id: '',
        state: 'ended',
        message: summary.cancelled
          ? `Busca em lote cancelada (${summary.updated} jogos atualizados).`
          : `Artes faltantes concluídas: ${summary.updated} atualizados, ${summary.skipped} sem alteração.`,
        pid: null,
        timestamp: new Date().toISOString(),
      });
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

  const handleOpenArtworkModal = async (game: GameCardSummary) => {
    try {
      const detail = await nexusApi.getGameDetail(game.id);
      setArtworkTargetGame(detail);
    } catch (err) {
      setLaunchStatus({
        game_id: game.id,
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    }
  };

  const activeProviders = useMemo(
    () =>
      (providersQuery.data ?? []).filter(
        (p) =>
          p.id !== 'hydra' &&
          p.id !== 'gamewave' &&
          (p.implementation_status === 'implemented' ||
            p.implementation_status === 'experimental' ||
            p.total_games_count > 0),
      ),
    [providersQuery.data],
  );

  const hasActiveFilters = Boolean(
    search.trim() ||
      providerFilter ||
      volumeFilter ||
      backlogFilter ||
      collectionFilter ||
      tagFilter ||
      featureFilter ||
      (!installedOnly && installFilter !== 'all') ||
      favoritesOnly ||
      includeHidden ||
      (!installedOnly && formerGamePassOnly),
  );

  const games = gamesQuery.data ?? [];
  const collections = collectionsQuery.data ?? [];
  const tags = tagsQuery.data ?? [];
  const missingCoverCount = useMemo(
    () => games.filter((g) => !g.cover_cache_path || !g.banner_cache_path).length,
    [games],
  );

  const advancedFilterCount = [
    providerFilter,
    volumeFilter,
    backlogFilter,
    collectionFilter,
    tagFilter,
    featureFilter,
    includeHidden ? 'hidden' : null,
    !installedOnly && formerGamePassOnly ? 'gp' : null,
    !installedOnly && installFilter !== 'all' ? 'installation' : null,
    favoritesOnly ? 'favorites' : null,
  ].filter(Boolean).length;

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (filtersOpen) el?.showModal();
    else if (el?.open) el.close();
  }, [filtersOpen]);
  const selectCollection = (id: string) => setCollectionFilter(collectionFilter === id ? null : id);
  const selectProvider = (id: string) => setProviderFilter(providerFilter === id ? null : id);
  const clear = () => {
    resetFilters();
    if (installedOnly) navigate('/library');
  };
  const typeTabs = (
    <div className="inline-flex flex-wrap rounded-xl border border-subtle-border bg-canvas p-0.5 text-xs font-semibold">
      <button
        type="button"
        aria-pressed={!softwareOnly}
        onClick={() => setSoftwareOnly(false)}
        className={`rounded-lg px-3 py-1 transition ${
          !softwareOnly ? 'action-accent shadow-sm' : 'text-ink-secondary hover:text-ink-primary'
        }`}
      >
        Jogos
      </button>
      <button
        type="button"
        aria-pressed={softwareOnly}
        onClick={() => setSoftwareOnly(true)}
        className={`rounded-lg px-3 py-1 transition ${
          softwareOnly ? 'action-accent shadow-sm' : 'text-ink-secondary hover:text-ink-primary'
        }`}
      >
        Aplicativos
      </button>
      <button
        type="button"
        onClick={() => navigate('/library/franchises')}
        className="rounded-lg px-2 py-1 text-ink-secondary hover:text-ink-primary"
      >
        Franquias
      </button>
    </div>
  );
  const quickFilters = (
    <>
      {' '}
      {!installedOnly && (
        <button
          type="button"
          aria-pressed={installFilter === 'installed'}
          onClick={() => {
            setFormerGamePassOnly(false);
            setInstallFilter(installFilter === 'installed' ? 'all' : 'installed');
          }}
          title="Mostrar apenas jogos prontos para jogar (instalados)"
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
            installFilter === 'installed'
              ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300'
              : 'border-subtle-border bg-canvas text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
          }`}
        >
          <PlayCircle className="h-3.5 w-3.5" />
          Instalados
        </button>
      )}
      <button
        type="button"
        aria-pressed={favoritesOnly}
        onClick={() => setFavoritesOnly(!favoritesOnly)}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
          favoritesOnly
            ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
            : 'border-subtle-border bg-canvas text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
        }`}
      >
        <Star className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
        Favoritos
      </button>
    </>
  );
  return (
    <div className="theme-page flex min-h-0 flex-1 bg-canvas">
      {viewMode !== 'steam' && (
        <aside className="library-rail" aria-label="Atalhos da biblioteca">
          {typeTabs}
          <button type="button" onClick={clear} aria-pressed={!hasActiveFilters && !installedOnly}>
            <Library size={17} />
            {softwareOnly ? 'Todos os aplicativos' : 'Todos os jogos'}
          </button>
          {installedOnly && (
            <button type="button" aria-pressed onClick={clear}>
              <PlayCircle size={17} />
              Instalados
            </button>
          )}
          {quickFilters}
          <button
            type="button"
            onClick={() => setSort(sort === 'recent_played' ? 'title_asc' : 'recent_played')}
            aria-pressed={sort === 'recent_played'}
          >
            <History size={17} />
            Recentes
          </button>
          <button type="button" onClick={() => navigate('/wishlist')}>
            <Bookmark size={17} />
            Lista de desejos
          </button>
          <h2>Coleções</h2>
          <button type="button" onClick={() => setCollectionModalOpen(true)}>
            <FolderPlus size={17} />
            Nova coleção
          </button>
          {collections.map((c) => (
            <button
              type="button"
              key={c.id}
              title={c.name}
              aria-pressed={collectionFilter === c.id}
              onClick={() => selectCollection(c.id)}
            >
              <span className="truncate">{c.name}</span>
              <span className="ml-auto tabular-nums">{c.game_count}</span>
            </button>
          ))}
          {activeProviders.length > 0 && <h2>Plataformas</h2>}
          {activeProviders.map((p) => (
            <button
              type="button"
              key={p.id}
              aria-pressed={providerFilter === p.id}
              onClick={() => selectProvider(p.id)}
            >
              <ProviderIcon providerId={p.id} className="size-4 shrink-0" />
              <span className="truncate">{providerDisplayName(p.id)}</span>
            </button>
          ))}
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="library-tools">
          <div className="flex items-center gap-3">
            <h1
              className="text-[clamp(22px,2vw,32px)] font-extrabold tracking-tight text-ink-primary"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {installedOnly
                ? softwareOnly
                  ? 'Aplicativos instalados'
                  : 'Jogos instalados'
                : formerGamePassOnly
                  ? 'Histórico Game Pass'
                  : softwareOnly
                    ? 'Aplicativos'
                    : 'Biblioteca'}
            </h1>
            <span className="rounded-full border border-subtle-border bg-canvas/80 px-2.5 py-0.5 tabular-nums text-xs font-semibold text-ink-secondary">
              {gamesQuery.isLoading
                ? 'Carregando...'
                : `${games.length} ${softwareOnly ? (games.length === 1 ? 'aplicativo' : 'aplicativos') : games.length === 1 ? 'jogo' : 'jogos'}`}
            </span>
          </div>

          <div className="library-actions">
            <button
              type="button"
              onClick={() => setRandomizerModalOpen(true)}
              title="Sortear um jogo para jogar agora"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              <Dices className="h-3.5 w-3.5" />O que jogar?
            </button>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                filtersOpen || advancedFilterCount > 0
                  ? 'border-accent bg-accent/15 text-ink-primary'
                  : 'border-subtle-border bg-canvas text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Filtros
              {advancedFilterCount > 0 && (
                <span className="rounded-full bg-accent px-1.5 py-0.2 text-[10px] font-bold text-on-accent">
                  {advancedFilterCount}
                </span>
              )}
            </button>
            <select
              aria-label="Ordenar jogos"
              value={sort}
              onChange={(e) => setSort(e.target.value as LibrarySort)}
              className="rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink-primary focus:border-accent focus:outline-none"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <div className="flex shrink-0 items-center gap-2">
              {viewMode === 'grid' && (
                <fieldset
                  className="inline-flex rounded-xl border border-subtle-border bg-canvas p-0.5 text-[11px] font-bold"
                  aria-label="Tamanho das capas"
                >
                  {(['sm', 'md', 'lg'] as CardSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      aria-pressed={cardSize === sz}
                      title={
                        sz === 'sm'
                          ? 'Capas pequenas'
                          : sz === 'md'
                            ? 'Capas médias'
                            : 'Capas grandes'
                      }
                      onClick={() => setCardSize(sz)}
                      className={`rounded-lg px-2.5 py-1 uppercase transition ${
                        cardSize === sz
                          ? 'action-accent shadow-sm'
                          : 'text-ink-secondary hover:text-ink-primary'
                      }`}
                    >
                      {sz === 'sm' ? 'P' : sz === 'md' ? 'M' : 'G'}
                    </button>
                  ))}
                </fieldset>
              )}

              <fieldset
                className="inline-flex rounded-lg border border-subtle-border bg-surface p-0.5"
                aria-label="Modo de visualização"
              >
                <button
                  type="button"
                  aria-label="Visualização em grade"
                  title="Grade de capas"
                  aria-pressed={viewMode === 'grid'}
                  onClick={() => setViewMode('grid')}
                  className={`rounded-md p-1.5 ${
                    viewMode === 'grid'
                      ? 'bg-[#232B3D] text-ink-primary'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Visualização em lista"
                  title="Lista compacta"
                  aria-pressed={viewMode === 'list'}
                  onClick={() => setViewMode('list')}
                  className={`rounded-lg p-1.5 transition ${
                    viewMode === 'list'
                      ? 'action-accent shadow-sm'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Painel dividido"
                  title="Painel dividido"
                  aria-pressed={viewMode === 'steam'}
                  onClick={() => setViewMode('steam')}
                  className={`rounded-lg p-1.5 transition ${
                    viewMode === 'steam'
                      ? 'action-accent shadow-sm'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                </button>
              </fieldset>
            </div>
          </div>
        </header>
        {hasActiveFilters && (
          <div className="flex items-center gap-3 px-6 pb-2 text-sm text-ink-secondary">
            <span className="truncate">
              {[
                search && `“${search}”`,
                favoritesOnly && 'Favoritos',
                providerFilter && providerDisplayName(providerFilter),
                collections.find((c) => c.id === collectionFilter)?.name,
                volumeFilter,
                backlogFilter && BACKLOG_LABELS[backlogFilter],
                tags.find((t) => t.id === tagFilter)?.name,
                featureFilter && FEATURE_LABELS[featureFilter],
                includeHidden && 'Inclui ocultos',
                !installedOnly && installFilter === 'installed' && 'Instalados',
                !installedOnly && installFilter === 'not_installed' && 'Não instalados',
                !installedOnly && formerGamePassOnly && 'Histórico Game Pass',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:text-ink-primary"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Limpar
            </button>
          </div>
        )}
        <dialog
          ref={dialog}
          aria-labelledby="filters-title"
          onClose={() => setFiltersOpen(false)}
          className="library-dialog"
        >
          <div className="mb-5 flex items-center justify-between gap-4">
            <h2 id="filters-title" className="text-2xl font-bold">
              Filtros da biblioteca
            </h2>
            <button
              type="button"
              className="text-sm text-ink-secondary hover:text-ink-primary"
              onClick={resetFilters}
            >
              Limpar filtros
            </button>
          </div>
          <div
            className={
              viewMode === 'steam'
                ? 'flex flex-wrap gap-3 mb-4'
                : 'mb-4 flex flex-wrap gap-3 min-[1100px]:hidden'
            }
          >
            {typeTabs}
            {quickFilters}
          </div>
          <div className="library-fields">
            {!installedOnly && (
              <label>
                <span>Estado de instalação</span>
                <select
                  aria-label="Filtrar por estado de instalação"
                  value={installFilter}
                  onChange={(e) => {
                    setFormerGamePassOnly(false);
                    setInstallFilter(e.target.value as InstallFilterMode);
                  }}
                  className="rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs text-ink-primary"
                >
                  <option value="all">Todos os jogos</option>
                  <option value="installed">Apenas instalados</option>
                  <option value="not_installed">Não instalados</option>
                </select>
              </label>
            )}

            <label>
              <span>Coleção</span>
              <select
                aria-label="Filtrar por coleção"
                value={collectionFilter ?? ''}
                onChange={(e) => setCollectionFilter(e.target.value || null)}
                className="rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs text-ink-primary"
              >
                <option value="">Todas as coleções</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.is_dynamic ? '✦ ' : ''}
                    {c.name} ({c.game_count})
                  </option>
                ))}
              </select>
            </label>

            {tags.length > 0 && (
              <label>
                <span>Tag</span>
                <select
                  aria-label="Filtrar por tag"
                  value={tagFilter ?? ''}
                  onChange={(e) => setTagFilter(e.target.value || null)}
                  className="rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs text-ink-primary"
                >
                  <option value="">Todas as tags</option>
                  {tags.map((t) => (
                    <option key={t.id} value={t.id}>
                      #{t.name} ({t.game_count})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label>
              <span>Plataforma</span>
              <select
                aria-label="Filtrar por plataforma"
                value={providerFilter ?? ''}
                onChange={(e) => setProviderFilter(e.target.value || null)}
                className="rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs text-ink-primary"
              >
                <option value="">Todas as plataformas</option>
                {activeProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {providerDisplayName(p.id)}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Disco</span>
              <select
                aria-label="Filtrar por disco"
                value={volumeFilter ?? ''}
                onChange={(e) => setVolumeFilter(e.target.value || null)}
                className="rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs text-ink-primary"
              >
                <option value="">Todos os discos</option>
                {(volumesQuery.data ?? []).map((vol) => (
                  <option key={vol} value={vol}>
                    Unidade {vol.replace('\\', '')}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Progresso</span>
              <select
                aria-label="Filtrar por status de backlog"
                value={backlogFilter ?? ''}
                onChange={(e) => setBacklogFilter((e.target.value || null) as BacklogStatus | null)}
                className="rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs text-ink-primary"
              >
                <option value="">Qualquer status</option>
                {BACKLOG_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {BACKLOG_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Recurso ou modo de jogo</span>
              <select
                aria-label="Filtrar por recurso ou modo de jogo"
                value={featureFilter ?? ''}
                onChange={(e) => setFeatureFilter(e.target.value || null)}
                className="rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs text-ink-primary"
              >
                <option value="">Todos os recursos</option>
                {Object.entries(FEATURE_LABELS).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              aria-pressed={includeHidden}
              onClick={() => setIncludeHidden(!includeHidden)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                includeHidden
                  ? 'border-accent/60 bg-accent/15 text-ink-primary'
                  : 'border-subtle-border bg-canvas text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" />
              Ocultos
            </button>

            {!installedOnly && (
              <button
                type="button"
                aria-pressed={formerGamePassOnly}
                onClick={() => {
                  setInstallFilter('all');
                  setFormerGamePassOnly(!formerGamePassOnly);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                  formerGamePassOnly
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                    : 'border-subtle-border bg-canvas text-ink-secondary hover:text-ink-primary'
                }`}
              >
                <History className="h-3.5 w-3.5" />
                Histórico Game Pass
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                dialog.current?.close();
                setCollectionModalOpen(true);
              }}
              title="Criar nova coleção manual ou dinâmica"
              className="inline-flex items-center gap-1 rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink-primary hover:border-accent"
            >
              <FolderPlus className="h-3.5 w-3.5 text-accent" />
              Nova coleção
            </button>
            {sgdbStatusQuery.data?.configured && missingCoverCount > 0 && (
              <button
                type="button"
                disabled={batchArtMutation.isPending || Boolean(batchArtworkProgress)}
                onClick={() => {
                  batchArtMutation.mutate();
                  dialog.current?.close();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-accent/50 bg-accent/15 px-3 py-1.5 text-xs font-semibold text-ink-primary hover:bg-accent/25 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5 text-accent" />
                Buscar artes faltantes ({missingCoverCount})
              </button>
            )}
          </div>
          <div className="mt-6 flex items-center justify-between gap-4 border-t border-subtle-border pt-5">
            <span role="status" className="text-sm text-ink-secondary">
              {gamesQuery.isLoading
                ? 'Filtrando…'
                : gamesQuery.isError
                  ? 'Falha ao filtrar'
                  : games.length === 1
                    ? '1 resultado'
                    : `${games.length} resultados`}
            </span>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="rounded-lg action-accent px-5 py-2 font-semibold"
            >
              Voltar à biblioteca
            </button>
          </div>
        </dialog>
        {!installedOnly && formerGamePassOnly && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F5B749]/25 bg-[#F5B749]/8 px-6 py-2 text-xs text-[#F5D08A]">
            <span>
              Exibindo jogos jogados anteriormente via <strong>Xbox Game Pass</strong> que não
              pertencem mais à sua biblioteca adquirida. Eles ficam separados da biblioteca
              principal.
            </span>
            <button
              type="button"
              onClick={() => setFormerGamePassOnly(false)}
              className="font-semibold text-[#F5B749] hover:underline"
            >
              Voltar à biblioteca adquirida
            </button>
          </div>
        )}

        {storageQuery.data && storageQuery.data.volumes.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle-border/70 bg-[#0B0E15] px-6 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-secondary">
                <HardDrive className="h-3.5 w-3.5" />
                Unidades:
              </span>

              <button
                type="button"
                aria-pressed={volumeFilter === null}
                onClick={() => setVolumeFilter(null)}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  volumeFilter === null
                    ? 'border-accent/60 bg-accent/15 text-ink-primary'
                    : 'border-subtle-border bg-surface text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Todas ({storageQuery.data.total_installed_games} ·{' '}
                {formatBytes(storageQuery.data.total_size_bytes)})
              </button>

              {storageQuery.data.volumes.map((vol) => {
                const active = volumeFilter?.toUpperCase() === vol.volume_root.toUpperCase();
                const label = vol.volume_root.replace(/\\+$/, '');
                return (
                  <button
                    key={vol.volume_root}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setVolumeFilter(active ? null : vol.volume_root)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors ${
                      active
                        ? 'border-[#2FD187]/60 bg-[#2FD187]/15 text-[#2FD187]'
                        : 'border-subtle-border bg-surface text-ink-secondary hover:border-[#3A4868] hover:text-ink-primary'
                    }`}
                  >
                    <HardDrive className="h-3 w-3" />
                    Unidade {label} · {vol.installed_count}{' '}
                    {vol.installed_count === 1 ? 'jogo' : 'jogos'} ·{' '}
                    {formatBytes(vol.total_size_bytes)}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => navigate('/storage')}
              className="text-[11px] font-medium text-ink-secondary hover:text-accent"
            >
              Ver detalhamento por GB →
            </button>
          </div>
        )}

        {gamesQuery.isLoading ? (
          <div
            role="status"
            aria-label="Carregando biblioteca"
            className="grid content-start gap-4 overflow-hidden px-6 pt-4"
            style={{
              gridTemplateColumns:
                viewMode === 'grid'
                  ? `repeat(auto-fill, minmax(min(100%, ${CARD_WIDTH_BY_SIZE[cardSize]}px), 1fr))`
                  : '1fr',
            }}
          >
            {['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 's12'].map(
              (slot) => (
                <div key={slot} className="space-y-2">
                  <div
                    className={
                      viewMode === 'grid'
                        ? 'aspect-[2/3] w-full noel-skeleton rounded-lg bg-elevated'
                        : 'h-10 rounded-lg bg-elevated'
                    }
                  />
                  <div className="h-3.5 w-3/4 noel-skeleton rounded bg-elevated" />
                </div>
              ),
            )}
          </div>
        ) : gamesQuery.isError ? (
          <Notice tone="error" className="m-6">
            <h2 className="text-sm font-semibold text-ink-primary">
              Não foi possível carregar a biblioteca
            </h2>
            <p className="mt-1 text-xs text-[#F7A3AC]">
              {gamesQuery.error instanceof Error
                ? gamesQuery.error.message
                : String(gamesQuery.error)}
            </p>
            <button
              type="button"
              onClick={() => void gamesQuery.refetch()}
              className="mt-4 rounded-lg action-accent px-3.5 py-2 text-xs font-semibold"
            >
              Tentar novamente
            </button>
          </Notice>
        ) : games.length === 0 ? (
          <div
            role="status"
            className="flex flex-1 flex-col items-center justify-center px-6 text-center"
          >
            <p
              className="text-lg font-semibold text-ink-primary"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {hasActiveFilters
                ? 'Nenhum resultado para estes filtros'
                : softwareOnly
                  ? 'Nenhum aplicativo encontrado'
                  : installedOnly
                    ? 'Nenhum jogo instalado'
                    : 'Sua biblioteca ainda está vazia'}
            </p>
            <p className="mt-1.5 max-w-md text-sm text-ink-secondary">
              {hasActiveFilters
                ? 'Limpe os filtros ou altere a busca para ver outros resultados.'
                : softwareOnly
                  ? 'Use o botão + para cadastrar um aplicativo ou escolha um executável local abaixo.'
                  : 'Busque jogos nas plataformas conectadas ou adicione um jogo manualmente.'}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              {softwareOnly && !hasActiveFilters ? (
                <button
                  type="button"
                  className="rounded-lg action-accent px-4 py-2 text-sm font-semibold"
                  onClick={() => setManualModalOpen(true)}
                >
                  Adicionar aplicativo
                </button>
              ) : hasActiveFilters ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="rounded-lg action-accent px-4 py-2 text-xs font-semibold"
                >
                  Limpar filtros
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => rescanMutation.mutate()}
                    className="inline-flex items-center gap-1.5 rounded-lg action-accent px-4 py-2 text-xs font-semibold"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Detectar jogos agora
                  </button>
                  <button
                    type="button"
                    onClick={() => setManualModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-4 py-2 text-xs font-medium text-ink-primary hover:border-[#3A4868]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Adicionar jogo ou aplicativo
                  </button>
                </>
              )}
            </div>
          </div>
        ) : viewMode === 'steam' ? (
          <SteamSplitView
            games={games}
            collections={collections}
            selectedGameId={selectedSplitGameId}
            onSelectGame={setSelectedSplitGameId}
            activeCollectionId={collectionFilter}
            onSelectCollection={setCollectionFilter}
            onOpenNewCollection={() => setCollectionModalOpen(true)}
          />
        ) : (
          <GameGrid
            scrollKey={JSON.stringify(filter)}
            games={games}
            viewMode={viewMode}
            cardSize={cardSize}
            onQuickLaunch={(game) => launchMutation.mutate(game)}
            onToggleFavorite={(game) => toggleFavMutation.mutate(game)}
            onOpenArtwork={(game) => void handleOpenArtworkModal(game)}
            onOpenFolder={(game) => openFolderMutation.mutate(game)}
            onToggleHidden={(game) => toggleHiddenMutation.mutate(game)}
          />
        )}
      </div>
      {artworkTargetGame && (
        <ArtworkPickerModal
          open={Boolean(artworkTargetGame)}
          game={artworkTargetGame}
          onClose={() => setArtworkTargetGame(null)}
        />
      )}

      <CollectionModal
        open={collectionModalOpen}
        onClose={() => setCollectionModalOpen(false)}
        onCreated={(id) => setCollectionFilter(id)}
      />

      <RandomizerModal open={randomizerModalOpen} onClose={() => setRandomizerModalOpen(false)} />
    </div>
  );
}
