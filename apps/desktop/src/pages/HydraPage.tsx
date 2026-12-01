import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, LayoutGrid, List, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { useMemo, useState } from 'react';

import { ArtworkPickerModal } from '../components/ArtworkPickerModal';
import { GameGrid } from '../components/GameGrid';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { GameCardSummary, GameDetail, LibraryFilter } from '../types/ipc';

export function HydraPage() {
  const queryClient = useQueryClient();
  const viewMode = useUiStore((s) => s.viewMode);
  const setViewMode = useUiStore((s) => s.setViewMode);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);

  const [localSearch, setLocalSearch] = useState('');
  const [installedOnly, setInstalledOnly] = useState(false);
  const [artworkTargetGame, setArtworkTargetGame] = useState<GameDetail | null>(null);

  const filter: LibraryFilter = useMemo(
    () => ({
      search: localSearch.trim() ? localSearch.trim() : null,
      provider_id: 'hydra',
      installed_only: installedOnly,
      favorites_only: false,
      include_hidden: false,
      backlog_status: null,
      volume_root: null,
      sort: 'title_asc',
    }),
    [localSearch, installedOnly],
  );

  const gamesQuery = useQuery({
    queryKey: ['games', 'hydra-tab', filter],
    queryFn: () => nexusApi.listGames(filter),
  });

  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: () => nexusApi.listProviders(),
  });

  const hydraProvider = useMemo(
    () => (providersQuery.data ?? []).find((p) => p.id === 'hydra') ?? null,
    [providersQuery.data],
  );

  const rescanMutation = useMutation({
    mutationFn: () => nexusApi.runDiscovery('hydra'),
    onSuccess: () => {
      useUiStore.getState().bumpArtworkRevision();
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      void queryClient.invalidateQueries({ queryKey: ['storage'] });
    },
  });

  const openClientMutation = useMutation({
    mutationFn: () => nexusApi.launchProviderClient('hydra'),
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

  const launchMutation = useMutation({
    mutationFn: (game: GameCardSummary) => nexusApi.launchGame(game.id),
    onSuccess: (ev) => {
      setLaunchStatus(ev);
      void queryClient.invalidateQueries({ queryKey: ['games'] });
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

  const toggleFavMutation = useMutation({
    mutationFn: (game: GameCardSummary) =>
      nexusApi.updateGameUserData(game.id, { is_favorite: !game.is_favorite }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['games'] });
    },
  });

  const toggleHiddenMutation = useMutation({
    mutationFn: (game: GameCardSummary) =>
      nexusApi.updateGameUserData(game.id, { is_hidden: !game.is_hidden }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['games'] });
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

  const games = gamesQuery.data ?? [];
  const installedCount = useMemo(() => games.filter((g) => g.is_installed).length, [games]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B3D] bg-[#0D1017] px-6 py-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              className="text-xl font-semibold tracking-tight text-[#EEF2FA]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Hydra Launcher
            </h1>
            <span className="rounded border border-[#232B3D] bg-[#11151E] px-2 py-0.5 text-[11px] font-medium text-[#94A0B8]">
              Organização local (LocalUnmanaged)
            </span>
            {hydraProvider && (
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                  hydraProvider.client_detected
                    ? 'bg-[#2FD187]/15 text-[#2FD187]'
                    : 'bg-[#232B3D] text-[#94A0B8]'
                }`}
              >
                {hydraProvider.client_detected ? 'Cliente detectado' : 'Não detectado'}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[#94A0B8]">
            Aba separada dedicada aos jogos locais registrados no Hydra ({games.length} registros ·{' '}
            {installedCount} com executável no disco). Mantidos isolados das licenças comerciais.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hydraProvider?.client_exe_path && (
            <button
              type="button"
              disabled={openClientMutation.isPending}
              onClick={() => openClientMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-1.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir Hydra
            </button>
          )}
          <button
            type="button"
            disabled={rescanMutation.isPending}
            onClick={() => rescanMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${rescanMutation.isPending ? 'animate-spin' : ''}`}
            />
            Atualizar Hydra
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B3D]/70 bg-[#0B0E15] px-6 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6E7C99]" />
            <input
              type="search"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Filtrar jogos do Hydra..."
              aria-label="Filtrar jogos do Hydra"
              className="w-60 rounded-lg border border-[#232B3D] bg-[#090B10] py-1.5 pl-8 pr-3 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
            />
          </div>

          <fieldset className="inline-flex rounded-lg border border-[#232B3D] bg-[#11151E] p-0.5">
            <button
              type="button"
              aria-pressed={!installedOnly}
              onClick={() => setInstalledOnly(false)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                !installedOnly
                  ? 'bg-[#232B3D] text-[#EEF2FA]'
                  : 'text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              aria-pressed={installedOnly}
              onClick={() => setInstalledOnly(true)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                installedOnly
                  ? 'bg-[#232B3D] text-[#EEF2FA]'
                  : 'text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              Apenas instalados
            </button>
          </fieldset>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-1.5 text-[11px] text-[#6E7C99] md:inline-flex">
            <ShieldAlert className="h-3.5 w-3.5 text-[#94A0B8]" />
            Leitura somente local — fontes externas e downloads são ignorados
          </span>

          <fieldset
            className="inline-flex rounded-lg border border-[#232B3D] bg-[#11151E] p-0.5"
            aria-label="Modo de visualização"
          >
            <button
              type="button"
              aria-label="Visualização em grade"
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
          </fieldset>
        </div>
      </div>

      {gamesQuery.isLoading ? (
        <div className="grid grid-cols-2 gap-5 p-6 sm:grid-cols-4 lg:grid-cols-6">
          {['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((slot) => (
            <div key={slot} className="aspect-[2/3] animate-pulse rounded-lg bg-[#141925]" />
          ))}
        </div>
      ) : games.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <p className="text-base font-semibold text-[#EEF2FA]">
            Nenhum jogo do Hydra encontrado com os filtros atuais
          </p>
          <p className="mt-1 max-w-md text-xs text-[#94A0B8]">
            Verifique se o Hydra Launcher possui jogos locais configurados em{' '}
            <code>%APPDATA%\hydra\hydra.db</code> ou clique em <strong>Atualizar Hydra</strong>.
          </p>
        </div>
      ) : (
        <GameGrid
          games={games}
          viewMode={viewMode}
          onQuickLaunch={(g) => launchMutation.mutate(g)}
          onToggleFavorite={(g) => toggleFavMutation.mutate(g)}
          onOpenArtwork={(g) => void handleOpenArtworkModal(g)}
          onOpenFolder={(g) => openFolderMutation.mutate(g)}
          onToggleHidden={(g) => toggleHiddenMutation.mutate(g)}
        />
      )}

      {artworkTargetGame && (
        <ArtworkPickerModal
          open={Boolean(artworkTargetGame)}
          game={artworkTargetGame}
          onClose={() => setArtworkTargetGame(null)}
        />
      )}
    </div>
  );
}
