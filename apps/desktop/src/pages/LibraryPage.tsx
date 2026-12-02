import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Columns2,
  Dices,
  EyeOff,
  FolderPlus,
  HardDrive,
  History,
  LayoutGrid,
  List,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Star,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ArtworkPickerModal } from '../components/ArtworkPickerModal';
import { CollectionModal } from '../components/CollectionModal';
import { GameGrid } from '../components/GameGrid';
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

const SORT_OPTIONS: Array<{ value: LibrarySort; label: string }> = [
  { value: 'title_asc', label: 'Nome (A–Z)' },
  { value: 'title_desc', label: 'Nome (Z–A)' },
  { value: 'recent_played', label: 'Jogados recentemente' },
  { value: 'playtime_desc', label: 'Mais tempo jogado' },
  { value: 'achievement_desc', label: '% de Conquistas' },
  { value: 'added_desc', label: 'Recém-adicionados' },
  { value: 'size_desc', label: 'Maior tamanho' },
];

export function LibraryPage({ installedOnly = false }: LibraryPageProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const viewMode = useUiStore((s) => s.viewMode);
  const setViewMode = useUiStore((s) => s.setViewMode);
  const cardSize = useUiStore((s) => s.cardSize);
  const setCardSize = useUiStore((s) => s.setCardSize);
  const search = useUiStore((s) => s.search);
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
  const batchArtworkProgress = useUiStore((s) => s.batchArtworkProgress);

  const [artworkTargetGame, setArtworkTargetGame] = useState<GameDetail | null>(null);
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const [randomizerModalOpen, setRandomizerModalOpen] = useState(false);

  const filter: LibraryFilter = useMemo(
    () => ({
      search: search.trim() ? search.trim() : null,
      provider_id: providerFilter,
      // Hydra and GameWave live in their own dedicated tabs so they don't clutter main Library
      exclude_providers: providerFilter ? [] : ['hydra', 'gamewave'],
      installed_only: !formerGamePassOnly && (installedOnly || installFilter === 'installed'),
      not_installed_only:
        !formerGamePassOnly && !installedOnly && installFilter === 'not_installed',
      favorites_only: favoritesOnly,
      include_hidden: includeHidden,
      former_subscription_only: !installedOnly && formerGamePassOnly,
      backlog_status: backlogFilter,
      volume_root: volumeFilter,
      collection_id: collectionFilter,
      tag_id: tagFilter,
      sort,
    }),
    [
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
      sort,
    ],
  );

  const gamesQuery = useQuery({
    queryKey: ['games', filter],
    queryFn: () => nexusApi.listGames(filter),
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
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      void queryClient.invalidateQueries({ queryKey: ['volumes'] });
    },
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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B3D] bg-[#0D1017] px-6 py-3.5">
        <div className="flex items-baseline gap-3">
          <h1
            className="text-xl font-semibold tracking-tight text-[#EEF2FA]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {installedOnly
              ? 'Jogos instalados'
              : formerGamePassOnly
                ? 'Histórico Game Pass'
                : 'Biblioteca'}
          </h1>
          <span className="tabular-nums text-xs text-[#94A0B8]">
            {gamesQuery.isLoading ? 'Carregando...' : `${games.length} jogos`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 1-click Steam "Pronto para jogar" toggle */}
          {!installedOnly && (
            <button
              type="button"
              aria-pressed={installFilter === 'installed'}
              onClick={() => setInstallFilter(installFilter === 'installed' ? 'all' : 'installed')}
              title="Filtro rápido Steam: mostrar apenas jogos prontos para jogar (instalados)"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                installFilter === 'installed'
                  ? 'border-[#2FD187]/60 bg-[#2FD187]/15 text-[#2FD187]'
                  : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              <PlayCircle className="h-3.5 w-3.5" />
              Pronto para jogar
            </button>
          )}

          {!installedOnly && (
            <select
              aria-label="Filtrar por estado de instalação"
              value={installFilter}
              onChange={(e) => setInstallFilter(e.target.value as InstallFilterMode)}
              className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
            >
              <option value="all">Todos os jogos</option>
              <option value="installed">Apenas instalados</option>
              <option value="not_installed">Não instalados</option>
            </select>
          )}

          <select
            aria-label="Filtrar por coleção"
            value={collectionFilter ?? ''}
            onChange={(e) => setCollectionFilter(e.target.value || null)}
            className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
          >
            <option value="">Todas as coleções</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.is_dynamic ? '✦ ' : ''}
                {c.name} ({c.game_count})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setCollectionModalOpen(true)}
            title="Criar nova coleção manual ou dinâmica"
            className="inline-flex items-center gap-1 rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs font-medium text-[#CBD5E8] hover:border-[#4C82FF] hover:text-white"
          >
            <FolderPlus className="h-3.5 w-3.5 text-[#4C82FF]" />
            Coleção
          </button>

          {tags.length > 0 && (
            <select
              aria-label="Filtrar por tag"
              value={tagFilter ?? ''}
              onChange={(e) => setTagFilter(e.target.value || null)}
              className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
            >
              <option value="">Todas as tags</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.name} ({t.game_count})
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Filtrar por plataforma"
            value={providerFilter ?? ''}
            onChange={(e) => setProviderFilter(e.target.value || null)}
            className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
          >
            <option value="">Todas as plataformas</option>
            {activeProviders.map((p) => (
              <option key={p.id} value={p.id}>
                {providerDisplayName(p.id)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por disco"
            value={volumeFilter ?? ''}
            onChange={(e) => setVolumeFilter(e.target.value || null)}
            className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
          >
            <option value="">Todos os discos</option>
            {(volumesQuery.data ?? []).map((vol) => (
              <option key={vol} value={vol}>
                Unidade {vol.replace('\\', '')}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por status de backlog"
            value={backlogFilter ?? ''}
            onChange={(e) => setBacklogFilter((e.target.value || null) as BacklogStatus | null)}
            className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
          >
            <option value="">Qualquer status</option>
            {BACKLOG_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {BACKLOG_LABELS[status]}
              </option>
            ))}
          </select>

          <button
            type="button"
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly(!favoritesOnly)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              favoritesOnly
                ? 'border-[#F5B749]/60 bg-[#F5B749]/15 text-[#F5B749]'
                : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:text-[#EEF2FA]'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
            Favoritos
          </button>

          <button
            type="button"
            aria-pressed={includeHidden}
            onClick={() => setIncludeHidden(!includeHidden)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              includeHidden
                ? 'border-[#4C82FF]/60 bg-[#4C82FF]/15 text-[#EEF2FA]'
                : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:text-[#EEF2FA]'
            }`}
          >
            <EyeOff className="h-3.5 w-3.5" />
            Ocultos
          </button>

          {!installedOnly && (
            <button
              type="button"
              aria-pressed={formerGamePassOnly}
              onClick={() => setFormerGamePassOnly(!formerGamePassOnly)}
              title="Jogos jogados anteriormente no Xbox Game Pass que não pertencem à sua biblioteca adquirida"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                formerGamePassOnly
                  ? 'border-[#F5B749]/60 bg-[#F5B749]/15 text-[#F5B749]'
                  : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Histórico Game Pass
            </button>
          )}

          <button
            type="button"
            onClick={() => setRandomizerModalOpen(true)}
            title="Sortear um jogo para jogar agora"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2FD187]/45 bg-[#2FD187]/12 px-2.5 py-1.5 text-xs font-medium text-[#9AF0C7] hover:bg-[#2FD187]/20"
          >
            <Dices className="h-3.5 w-3.5 text-[#2FD187]" />O que jogar?
          </button>

          {sgdbStatusQuery.data?.configured && missingCoverCount > 0 && (
            <button
              type="button"
              disabled={batchArtMutation.isPending || Boolean(batchArtworkProgress)}
              onClick={() => batchArtMutation.mutate()}
              title="Preenche automaticamente capas e banners faltantes sem sobrescrever artes existentes ou travadas"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#4C82FF]/50 bg-[#4C82FF]/12 px-2.5 py-1.5 text-xs font-medium text-[#CFE0FF] hover:bg-[#4C82FF]/20 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#4C82FF]" />
              Buscar artes faltantes ({missingCoverCount})
            </button>
          )}

          <select
            aria-label="Ordenar jogos"
            value={sort}
            onChange={(e) => setSort(e.target.value as LibrarySort)}
            className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {viewMode === 'grid' && (
            <fieldset
              className="inline-flex rounded-lg border border-[#232B3D] bg-[#11151E] p-0.5 text-[11px] font-semibold"
              aria-label="Tamanho das capas"
            >
              {(['sm', 'md', 'lg'] as CardSize[]).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  aria-pressed={cardSize === sz}
                  title={
                    sz === 'sm' ? 'Capas pequenas' : sz === 'md' ? 'Capas médias' : 'Capas grandes'
                  }
                  onClick={() => setCardSize(sz)}
                  className={`rounded-md px-2 py-1 uppercase transition ${
                    cardSize === sz
                      ? 'bg-[#232B3D] text-[#EEF2FA]'
                      : 'text-[#6E7C99] hover:text-[#EEF2FA]'
                  }`}
                >
                  {sz === 'sm' ? 'P' : sz === 'md' ? 'M' : 'G'}
                </button>
              ))}
            </fieldset>
          )}

          <fieldset
            className="inline-flex rounded-lg border border-[#232B3D] bg-[#11151E] p-0.5"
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
                  ? 'bg-[#232B3D] text-[#EEF2FA]'
                  : 'text-[#94A0B8] hover:text-[#EEF2FA]'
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
              className={`rounded-md p-1.5 ${
                viewMode === 'list'
                  ? 'bg-[#232B3D] text-[#EEF2FA]'
                  : 'text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Painel estilo Steam (Split-View)"
              title="Painel Steam (lista lateral + detalhes ao vivo)"
              aria-pressed={viewMode === 'steam'}
              onClick={() => setViewMode('steam')}
              className={`rounded-md p-1.5 ${
                viewMode === 'steam'
                  ? 'bg-[#232B3D] text-[#EEF2FA]'
                  : 'text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          </fieldset>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Limpar
            </button>
          )}
        </div>
      </div>

      {!installedOnly && formerGamePassOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F5B749]/25 bg-[#F5B749]/8 px-6 py-2 text-xs text-[#F5D08A]">
          <span>
            Exibindo jogos jogados anteriormente via <strong>Xbox Game Pass</strong> que não
            pertencem mais à sua biblioteca adquirida. Eles ficam separados da biblioteca principal.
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232B3D]/70 bg-[#0B0E15] px-6 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#6E7C99]">
              <HardDrive className="h-3.5 w-3.5" />
              Unidades:
            </span>

            <button
              type="button"
              aria-pressed={volumeFilter === null}
              onClick={() => setVolumeFilter(null)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                volumeFilter === null
                  ? 'border-[#4C82FF]/60 bg-[#4C82FF]/15 text-[#EEF2FA]'
                  : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:text-[#EEF2FA]'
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
                      : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:border-[#3A4868] hover:text-[#EEF2FA]'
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
            className="text-[11px] font-medium text-[#94A0B8] hover:text-[#4C82FF]"
          >
            Ver detalhamento por GB →
          </button>
        </div>
      )}

      {gamesQuery.isLoading ? (
        <div className="grid grid-cols-2 gap-5 p-6 sm:grid-cols-4 lg:grid-cols-6">
          {['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 's12'].map(
            (slot) => (
              <div key={slot} className="space-y-2">
                <div className="aspect-[2/3] w-full animate-pulse rounded-lg bg-[#141925]" />
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-[#141925]" />
              </div>
            ),
          )}
        </div>
      ) : gamesQuery.isError ? (
        <div className="m-6 rounded-xl border border-[#F05D6C]/40 bg-[#F05D6C]/10 p-6">
          <h2 className="text-sm font-semibold text-[#EEF2FA]">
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
            className="mt-4 rounded-lg bg-[#4C82FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE]"
          >
            Tentar novamente
          </button>
        </div>
      ) : games.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <p
            className="text-lg font-semibold text-[#EEF2FA]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {hasActiveFilters
              ? 'Nenhum jogo corresponde aos filtros atuais'
              : 'Sua biblioteca ainda está vazia'}
          </p>
          <p className="mt-1.5 max-w-md text-sm text-[#94A0B8]">
            {hasActiveFilters
              ? 'Limpe os filtros aplicados ou ajuste o termo de busca para visualizar seus jogos.'
              : 'Execute uma descoberta para importar suas bibliotecas Steam, Epic e GOG ou cadastre um jogo manualmente.'}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-lg bg-[#4C82FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE]"
              >
                Limpar filtros
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => rescanMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Detectar jogos agora
                </button>
                <button
                  type="button"
                  onClick={() => setManualModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-4 py-2 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar jogo manual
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
