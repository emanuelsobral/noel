import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  ExternalLink,
  FolderOpen,
  FolderSearch,
  LayoutGrid,
  List,
  Pin,
  PinOff,
  Play,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { ArtworkPickerModal } from '../components/ArtworkPickerModal';
import { GameGrid } from '../components/GameGrid';
import { formatBytes } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type {
  GameCardSummary,
  GameDetail,
  LibraryFilter,
  ScannedLocalGameCandidate,
} from '../types/ipc';

interface EditableBatchCandidate extends ScannedLocalGameCandidate {
  selected: boolean;
  editedTitle: string;
}

export function HydraPage() {
  const queryClient = useQueryClient();
  const viewMode = useUiStore((s) => s.viewMode);
  const setViewMode = useUiStore((s) => s.setViewMode);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);

  const [localSearch, setLocalSearch] = useState('');
  const [installedOnly, setInstalledOnly] = useState(false);
  const [artworkTargetGame, setArtworkTargetGame] = useState<GameDetail | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Batch folder scanner modal state
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchFolder, setBatchFolder] = useState('');
  const [batchScanning, setBatchScanning] = useState(false);
  const [batchCandidates, setBatchCandidates] = useState<EditableBatchCandidate[]>([]);

  // Quick launch edit modal state
  const [quickEditGame, setQuickEditGame] = useState<GameDetail | null>(null);
  const [editExe, setEditExe] = useState('');
  const [editWorkingDir, setEditWorkingDir] = useState('');
  const [editArgs, setEditArgs] = useState('');
  const [editMonitorProc, setEditMonitorProc] = useState('');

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

  const invalidateHydra = () => {
    void queryClient.invalidateQueries({ queryKey: ['games'] });
    void queryClient.invalidateQueries({ queryKey: ['providers'] });
    void queryClient.invalidateQueries({ queryKey: ['storage'] });
    void queryClient.invalidateQueries({ queryKey: ['game-detail'] });
  };

  const rescanMutation = useMutation({
    mutationFn: () => nexusApi.runDiscovery('hydra'),
    onSuccess: () => {
      useUiStore.getState().bumpArtworkRevision();
      invalidateHydra();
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
    onSuccess: invalidateHydra,
  });

  const togglePinMutation = useMutation({
    mutationFn: (game: GameCardSummary) =>
      nexusApi.updateGameUserData(game.id, { is_pinned: !game.is_pinned }),
    onSuccess: invalidateHydra,
  });

  const toggleHiddenMutation = useMutation({
    mutationFn: (game: GameCardSummary) =>
      nexusApi.updateGameUserData(game.id, { is_hidden: !game.is_hidden }),
    onSuccess: invalidateHydra,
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

  const importBatchMutation = useMutation({
    mutationFn: () => {
      const selected = batchCandidates.filter((c) => c.selected);
      return nexusApi.importScannedLocalGames(
        'hydra',
        selected.map((c) => ({
          title: c.editedTitle.trim() || c.title,
          executable_path: c.executable_path,
          working_dir: c.install_dir,
          args: [],
          monitor_process_name: null,
        })),
      );
    },
    onSuccess: (sum) => {
      setBatchModalOpen(false);
      setBatchCandidates([]);
      setFeedback(
        `Importação em lote concluída: ${sum.imported} jogo(s) importado(s)${sum.skipped > 0 ? ` · ${sum.skipped} ignorado(s)` : ''}.`,
      );
      invalidateHydra();
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : String(err)),
  });

  const saveQuickEditMutation = useMutation({
    mutationFn: () => {
      if (!quickEditGame) throw new Error('Nenhum jogo selecionado.');
      const parsedArgs = editArgs
        .split(' ')
        .map((s) => s.trim())
        .filter(Boolean);
      return nexusApi.updateLocalGameLaunch(quickEditGame.id, {
        executable_path: editExe.trim(),
        working_dir: editWorkingDir.trim() || null,
        args: parsedArgs,
        monitor_process_name: editMonitorProc.trim() || null,
      });
    },
    onSuccess: (updated) => {
      setQuickEditGame(null);
      setFeedback(`Opções de lançamento de "${updated.canonical_title}" atualizadas com sucesso.`);
      invalidateHydra();
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : String(err)),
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

  const handleOpenQuickEdit = async (game: GameCardSummary) => {
    try {
      const detail = await nexusApi.getGameDetail(game.id);
      const firstInst = detail.installations[0];
      const firstTarget = firstInst?.launch_targets[0];
      setQuickEditGame(detail);
      setEditExe(firstTarget?.target_value ?? '');
      setEditWorkingDir(firstTarget?.working_dir ?? firstInst?.install_path ?? '');
      setEditArgs((firstTarget?.allowed_args ?? []).join(' '));
      setEditMonitorProc(firstTarget?.monitor_process_name ?? '');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStartBatchFolderScan = async () => {
    const dir = await nexusApi.pickDirectory('Escolher pasta com jogos pré-instalados');
    if (!dir) return;
    setBatchFolder(dir);
    setBatchModalOpen(true);
    setBatchScanning(true);
    setBatchCandidates([]);
    try {
      const found = await nexusApi.scanLocalGamesFolder(dir);
      setBatchCandidates(
        found.map((c) => ({
          ...c,
          selected: !c.already_in_library,
          editedTitle: c.title,
        })),
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : String(err));
      setBatchModalOpen(false);
    } finally {
      setBatchScanning(false);
    }
  };

  const games = gamesQuery.data ?? [];
  const installedCount = useMemo(() => games.filter((g) => g.is_installed).length, [games]);
  const pinnedGames = useMemo(() => games.filter((g) => g.is_pinned), [games]);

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
          <button
            type="button"
            onClick={() => void handleStartBatchFolderScan()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#4C82FF]/40 bg-[#4C82FF]/15 px-3 py-1.5 text-xs font-medium text-[#CFE0FF] hover:bg-[#4C82FF]/25"
          >
            <FolderSearch className="h-3.5 w-3.5" />
            Escanear pasta em lote
          </button>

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

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between border-b border-[#4C82FF]/30 bg-[#131C30] px-6 py-2 text-xs text-[#CFE0FF]"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded p-1 hover:bg-[#1E2B48]"
            aria-label="Fechar aviso"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Pinned & Quick Launch Control Strip */}
      {games.length > 0 && (
        <div className="border-b border-[#232B3D]/70 bg-[#0D111A] px-6 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E7C99]">
              <Pin className="h-3 w-3 text-[#4C82FF]" />
              Acesso rápido & Fixados ({pinnedGames.length}):
            </span>
            {games.map((g) => (
              <div
                key={g.id}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                  g.is_pinned
                    ? 'border-[#4C82FF]/50 bg-[#4C82FF]/15 text-[#EEF2FA]'
                    : 'border-[#232B3D] bg-[#11151E] text-[#CBD5E8]'
                }`}
              >
                <Link
                  to={`/game/${g.id}`}
                  className="max-w-[160px] truncate font-medium hover:underline"
                >
                  {g.canonical_title}
                </Link>
                <button
                  type="button"
                  onClick={() => launchMutation.mutate(g)}
                  title="Jogar agora"
                  className="rounded p-0.5 text-[#2FD187] hover:bg-[#2FD187]/15"
                >
                  <Play className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => togglePinMutation.mutate(g)}
                  title={g.is_pinned ? 'Desafixar do topo' : 'Fixar no topo'}
                  className="rounded p-0.5 text-[#94A0B8] hover:text-[#4C82FF]"
                >
                  {g.is_pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenQuickEdit(g)}
                  title="Editar executável, argumentos e processo monitorado"
                  className="rounded p-0.5 text-[#94A0B8] hover:text-[#EEF2FA]"
                >
                  <Settings2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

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
            Use <strong>Escanear pasta em lote</strong> acima para importar jogos pré-instalados do
            disco ou clique em <strong>Atualizar Hydra</strong>.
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

      {/* Batch Folder Scanner Preview Modal */}
      {batchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-[#232B3D] bg-[#11151E] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#232B3D] px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-[#EEF2FA]">
                  Importar jogos locais em lote
                </h2>
                <p className="mt-0.5 truncate font-mono text-[11px] text-[#94A0B8]">
                  {batchFolder}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="rounded p-1 text-[#94A0B8] hover:bg-[#181E2B] hover:text-[#EEF2FA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {batchScanning ? (
                <div className="py-12 text-center text-xs text-[#94A0B8]">
                  Escaneando subpastas e filtrando instaladores/desinstaladores...
                </div>
              ) : batchCandidates.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#94A0B8]">
                  Nenhum executável de jogo encontrado nas subpastas diretas de {batchFolder}.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {batchCandidates.map((cand, idx) => (
                    <div
                      key={cand.executable_path}
                      className="flex items-start gap-3 rounded-lg border border-[#232B3D] bg-[#0D1017] p-3 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={cand.selected}
                        onChange={(e) =>
                          setBatchCandidates((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, selected: e.target.checked } : item,
                            ),
                          )
                        }
                        className="mt-1 h-4 w-4 accent-[#4C82FF]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={cand.editedTitle}
                            onChange={(e) =>
                              setBatchCandidates((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, editedTitle: e.target.value } : item,
                                ),
                              )
                            }
                            className="w-full rounded border border-[#232B3D] bg-[#090B10] px-2 py-1 text-xs font-semibold text-[#EEF2FA]"
                          />
                          {cand.already_in_library && (
                            <span className="shrink-0 rounded bg-[#F5B749]/15 px-2 py-0.5 text-[10px] text-[#FDE3AC]">
                              Já existe
                            </span>
                          )}
                        </div>
                        <div className="mt-1 truncate font-mono text-[10px] text-[#6E7C99]">
                          {cand.executable_path}
                          {cand.size_bytes ? ` · ${formatBytes(cand.size_bytes)}` : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[#232B3D] px-5 py-3.5">
              <span className="text-xs text-[#94A0B8]">
                {batchCandidates.filter((c) => c.selected).length} selecionado(s) de{' '}
                {batchCandidates.length}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setBatchModalOpen(false)}
                  className="rounded-lg border border-[#232B3D] px-3.5 py-2 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={
                    importBatchMutation.isPending ||
                    batchCandidates.filter((c) => c.selected).length === 0
                  }
                  onClick={() => importBatchMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" />
                  {importBatchMutation.isPending ? 'Importando...' : 'Importar selecionados'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Launch Edit Modal */}
      {quickEditGame && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-[#232B3D] bg-[#11151E] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#EEF2FA]">
                Edição rápida · {quickEditGame.canonical_title}
              </h2>
              <button
                type="button"
                onClick={() => setQuickEditGame(null)}
                className="rounded p-1 text-[#94A0B8] hover:bg-[#181E2B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label htmlFor="qe-exe" className="block text-[#94A0B8]">
                  Executável (.exe)
                </label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    id="qe-exe"
                    type="text"
                    value={editExe}
                    onChange={(e) => setEditExe(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 font-mono text-[#EEF2FA]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await nexusApi.pickExecutableFile();
                      if (picked) setEditExe(picked);
                    }}
                    className="rounded-lg border border-[#232B3D] bg-[#181E2B] px-2.5 py-2 text-[#EEF2FA] hover:border-[#4C82FF]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="qe-args" className="block text-[#94A0B8]">
                  Argumentos de lançamento (separados por espaço)
                </label>
                <input
                  id="qe-args"
                  type="text"
                  value={editArgs}
                  onChange={(e) => setEditArgs(e.target.value)}
                  placeholder="Ex.: -fullscreen -dx12"
                  className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 font-mono text-[#EEF2FA]"
                />
              </div>

              <div>
                <label htmlFor="qe-wd" className="block text-[#94A0B8]">
                  Diretório de trabalho (opcional)
                </label>
                <input
                  id="qe-wd"
                  type="text"
                  value={editWorkingDir}
                  onChange={(e) => setEditWorkingDir(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 font-mono text-[#EEF2FA]"
                />
              </div>

              <div>
                <label htmlFor="qe-proc" className="block text-[#94A0B8]">
                  Processo monitorado pelo contador de horas (ex.: Cities2.exe)
                </label>
                <input
                  id="qe-proc"
                  type="text"
                  value={editMonitorProc}
                  onChange={(e) => setEditMonitorProc(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 font-mono text-[#EEF2FA]"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickEditGame(null)}
                className="rounded-lg border border-[#232B3D] px-4 py-2 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!editExe.trim() || saveQuickEditMutation.isPending}
                onClick={() => saveQuickEditMutation.mutate()}
                className="rounded-lg bg-[#4C82FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
              >
                {saveQuickEditMutation.isPending ? 'Salvando...' : 'Salvar alterações'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
