import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Compass,
  FolderOpen,
  FolderSearch,
  LayoutGrid,
  List,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Settings2,
  Trash2,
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

type OriginFilter = 'all' | 'recomps' | 'gamewave';

const CONSOLE_ORIGINS = [
  'PlayStation 5',
  'PlayStation 4',
  'PlayStation 3',
  'PlayStation 2',
  'PlayStation 1',
  'Nintendo 64',
  'GameCube / Wii',
  'Nintendo Switch',
  'Xbox 360',
  'Xbox / Xbox One',
  'Dreamcast',
  'SNES / NES',
  'GBA / DS',
  'Arcade / Outro',
  'Port Nativo PC',
];

interface EditableBatchCandidate extends ScannedLocalGameCandidate {
  selected: boolean;
  editedTitle: string;
}

export function RecompsPage() {
  const queryClient = useQueryClient();
  const viewMode = useUiStore((s) => s.viewMode);
  const setViewMode = useUiStore((s) => s.setViewMode);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);

  const [originFilter, setOriginFilter] = useState<OriginFilter>('all');
  const [localSearch, setLocalSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [artworkTargetGame, setArtworkTargetGame] = useState<GameDetail | null>(null);

  // Add Recomp Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newExe, setNewExe] = useState('');
  const [newPlatform, setNewPlatform] = useState('Nintendo 64');
  const [newArgs, setNewArgs] = useState('');
  const [newWorkingDir, setNewWorkingDir] = useState('');
  const [newProjectUrl, setNewProjectUrl] = useState('');

  // Batch Folder Scanner Modal
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchFolder, setBatchFolder] = useState('');
  const [batchScanning, setBatchScanning] = useState(false);
  const [batchCandidates, setBatchCandidates] = useState<EditableBatchCandidate[]>([]);

  // Quick Launch Edit Modal
  const [quickEditGame, setQuickEditGame] = useState<GameDetail | null>(null);
  const [editExe, setEditExe] = useState('');
  const [editWorkingDir, setEditWorkingDir] = useState('');
  const [editArgs, setEditArgs] = useState('');
  const [editMonitorProc, setEditMonitorProc] = useState('');

  // Confirm delete user-added recomp
  const [confirmDeleteGame, setConfirmDeleteGame] = useState<GameCardSummary | null>(null);

  const filter: LibraryFilter = useMemo(
    () => ({
      search: localSearch.trim() ? localSearch.trim() : null,
      provider_id: originFilter === 'all' ? null : originFilter,
      provider_ids: originFilter === 'all' ? ['recomps', 'gamewave'] : [],
      installed_only: false,
      favorites_only: false,
      include_hidden: false,
      backlog_status: null,
      volume_root: null,
      sort: 'title_asc',
    }),
    [localSearch, originFilter],
  );

  const gamesQuery = useQuery({
    queryKey: ['games', 'recomps-tab', filter],
    queryFn: () => nexusApi.listGames(filter),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['games'] });
    void queryClient.invalidateQueries({ queryKey: ['providers'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['storage'] });
    void queryClient.invalidateQueries({ queryKey: ['game-detail'] });
  };

  const refreshGameWaveMutation = useMutation({
    mutationFn: () => nexusApi.runDiscovery('gamewave'),
    onSuccess: () => {
      setFeedback('Portes nativos do GameWave sincronizados com sucesso.');
      invalidateAll();
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : String(err)),
  });

  const addRecompMutation = useMutation({
    mutationFn: () => {
      const args = newArgs
        .split(' ')
        .map((s) => s.trim())
        .filter(Boolean);
      return nexusApi.addRecompGame({
        title: newTitle.trim(),
        executable_path: newExe.trim(),
        source_platform: newPlatform,
        working_dir: newWorkingDir.trim() || null,
        args,
        project_url: newProjectUrl.trim() || null,
        monitor_process_name: null,
      });
    },
    onSuccess: (created) => {
      setAddModalOpen(false);
      setNewTitle('');
      setNewExe('');
      setNewArgs('');
      setNewWorkingDir('');
      setNewProjectUrl('');
      setFeedback(
        `Recomp "${created.canonical_title}" adicionado! Você já pode iniciá-lo com 1 clique.`,
      );
      invalidateAll();
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : String(err)),
  });

  const deleteRecompMutation = useMutation({
    mutationFn: (gameId: string) => nexusApi.deleteRecompGame(gameId),
    onSuccess: () => {
      setConfirmDeleteGame(null);
      setFeedback('Recomp removido da biblioteca do NEXUS (nenhum arquivo foi apagado do disco).');
      invalidateAll();
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : String(err)),
  });

  const importBatchMutation = useMutation({
    mutationFn: () => {
      const selected = batchCandidates.filter((c) => c.selected);
      return nexusApi.importScannedLocalGames(
        'recomps',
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
        `Importação em lote concluída: ${sum.imported} Recomp(s) adicionado(s)${sum.skipped > 0 ? ` · ${sum.skipped} ignorado(s)` : ''}.`,
      );
      invalidateAll();
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : String(err)),
  });

  const saveQuickEditMutation = useMutation({
    mutationFn: () => {
      if (!quickEditGame) throw new Error('Nenhum Recomp selecionado.');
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
      setFeedback(`Lançamento de "${updated.canonical_title}" atualizado com sucesso.`);
      invalidateAll();
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : String(err)),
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
    onSuccess: invalidateAll,
  });

  const togglePinMutation = useMutation({
    mutationFn: (game: GameCardSummary) =>
      nexusApi.updateGameUserData(game.id, { is_pinned: !game.is_pinned }),
    onSuccess: invalidateAll,
  });

  const toggleHiddenMutation = useMutation({
    mutationFn: (game: GameCardSummary) =>
      nexusApi.updateGameUserData(game.id, { is_hidden: !game.is_hidden }),
    onSuccess: invalidateAll,
  });

  const openFolderMutation = useMutation({
    mutationFn: (game: GameCardSummary) => nexusApi.openInstallationFolder(game.id),
    onError: (err) => setFeedback(err instanceof Error ? err.message : String(err)),
  });

  const handleOpenArtworkModal = async (game: GameCardSummary) => {
    try {
      const detail = await nexusApi.getGameDetail(game.id);
      setArtworkTargetGame(detail);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : String(err));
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

  const handlePickAddExe = async () => {
    const picked = await nexusApi.pickRecompExecutableFile();
    if (!picked) return;
    setNewExe(picked);
    if (!newTitle.trim()) {
      const parts = picked.split(/[\\/]/);
      const file = parts[parts.length - 1] ?? '';
      const parent = parts[parts.length - 2] ?? '';
      const guessed = parent || file.replace(/\.(exe|bat|cmd|py|pyw|lnk)$/i, '');
      setNewTitle(guessed.replace(/[_-]+/g, ' ').trim());
    }
  };

  const handleStartBatchScan = async () => {
    const dir = await nexusApi.pickDirectory('Selecionar pasta com Recomps / Portes Nativos');
    if (!dir) return;
    setBatchFolder(dir);
    setBatchModalOpen(true);
    setBatchScanning(true);
    setBatchCandidates([]);
    try {
      const found = await nexusApi.scanLocalGamesFolder(dir, true);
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
  const customCount = useMemo(
    () => games.filter((g) => g.provider_ids.includes('recomps')).length,
    [games],
  );
  const gamewaveCount = useMemo(
    () => games.filter((g) => g.provider_ids.includes('gamewave')).length,
    [games],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B3D] bg-[#0D1017] px-6 py-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              className="flex items-center gap-2 text-xl font-semibold tracking-tight text-[#EEF2FA]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              <Rocket className="h-5 w-5 text-[#4C82FF]" />
              Recomps & Portes Nativos
            </h1>
            <span className="rounded border border-[#2FD187]/35 bg-[#2FD187]/15 px-2 py-0.5 text-[11px] font-medium text-[#2FD187]">
              {games.length} pronto(s) para jogar
            </span>
          </div>
          <p className="mt-1 text-xs text-[#94A0B8]">
            Central dedicada a recompilações nativas e portes de PC (Zelda 64, Sonic Unleashed,
            OpenGOAL, Ship of Harkinian, CBFD-Recompiled) — unificando seus Recomps locais (
            {customCount}) com os instalados pelo GameWave ({gamewaveCount}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE]"
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar Recomp
          </button>

          <button
            type="button"
            onClick={() => void handleStartBatchScan()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#4C82FF]/40 bg-[#4C82FF]/15 px-3 py-2 text-xs font-medium text-[#CFE0FF] hover:bg-[#4C82FF]/25"
          >
            <FolderSearch className="h-3.5 w-3.5" />
            Escanear pasta em lote
          </button>

          <button
            type="button"
            disabled={refreshGameWaveMutation.isPending}
            onClick={() => refreshGameWaveMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-2 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
            title="Atualizar portes instalados do GameWave"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshGameWaveMutation.isPending ? 'animate-spin' : ''}`}
            />
            Sincronizar GameWave
          </button>

          <Link
            to="/gamewave"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#11151E] px-3 py-2 text-xs font-medium text-[#94A0B8] hover:border-[#3A4868] hover:text-[#EEF2FA]"
          >
            <Compass className="h-3.5 w-3.5" />
            Catálogo GameWave
          </Link>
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

      {/* Quick Launch & Pin Management Strip */}
      {games.length > 0 && (
        <div className="border-b border-[#232B3D]/70 bg-[#0D111A] px-6 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E7C99]">
              <Play className="h-3 w-3 text-[#2FD187]" />
              Acesso rápido:
            </span>
            {games.map((g) => {
              const isUserRecomp = g.provider_ids.includes('recomps');
              return (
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
                    className="max-w-[180px] truncate font-medium hover:underline"
                  >
                    {g.canonical_title}
                  </Link>
                  <span className="rounded bg-[#090B10]/70 px-1.5 py-0.5 text-[9px] text-[#94A0B8]">
                    {isUserRecomp ? 'Local' : 'GameWave'}
                  </span>
                  <button
                    type="button"
                    onClick={() => launchMutation.mutate(g)}
                    title="Iniciar agora"
                    className="rounded p-0.5 text-[#2FD187] hover:bg-[#2FD187]/15"
                  >
                    <Play className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => togglePinMutation.mutate(g)}
                    title={g.is_pinned ? 'Desafixar' : 'Fixar no topo'}
                    className="rounded p-0.5 text-[#94A0B8] hover:text-[#4C82FF]"
                  >
                    {g.is_pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenQuickEdit(g)}
                    title="Editar executável, argumentos e processo"
                    className="rounded p-0.5 text-[#94A0B8] hover:text-[#EEF2FA]"
                  >
                    <Settings2 className="h-3 w-3" />
                  </button>
                  {isUserRecomp && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteGame(g)}
                      title="Remover da lista"
                      className="rounded p-0.5 text-[#94A0B8] hover:text-[#F05D6C]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Search & Origin Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B3D]/70 bg-[#0B0E15] px-6 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6E7C99]" />
            <input
              type="search"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Filtrar Recomps e Portes..."
              aria-label="Filtrar Recomps e Portes"
              className="w-64 rounded-lg border border-[#232B3D] bg-[#090B10] py-1.5 pl-8 pr-3 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
            />
          </div>

          <fieldset className="inline-flex rounded-lg border border-[#232B3D] bg-[#11151E] p-0.5">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'recomps', label: 'Meus Recomps' },
                { id: 'gamewave', label: 'GameWave' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={originFilter === opt.id}
                onClick={() => setOriginFilter(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                  originFilter === opt.id
                    ? 'bg-[#232B3D] text-[#EEF2FA]'
                    : 'text-[#94A0B8] hover:text-[#EEF2FA]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </fieldset>
        </div>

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

      {gamesQuery.isLoading ? (
        <div className="grid grid-cols-2 gap-5 p-6 sm:grid-cols-4 lg:grid-cols-6">
          {['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map((slot) => (
            <div key={slot} className="aspect-[2/3] animate-pulse rounded-lg bg-[#141925]" />
          ))}
        </div>
      ) : games.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <Rocket className="h-10 w-10 text-[#5B6780]" />
          <p className="mt-3 text-base font-semibold text-[#EEF2FA]">
            Nenhum Recomp ou Port Nativo encontrado neste filtro
          </p>
          <p className="mt-1 max-w-md text-xs text-[#94A0B8]">
            Clique em <strong>Adicionar Recomp</strong> para cadastrar qualquer recompilação do seu
            PC (como Zelda 64 Recompiled, Sonic Unleashed Recompiled, Ship of Harkinian) ou use{' '}
            <strong>Escanear pasta em lote</strong>.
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

      {/* Add Recomp Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-[#232B3D] bg-[#11151E] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#EEF2FA]">
                Adicionar Recomp / Port Nativo
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded p-1 text-[#94A0B8] hover:bg-[#181E2B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label htmlFor="recomp-exe" className="block text-[#94A0B8]">
                  Executável ou script (.exe, .bat, .cmd, .py, .pyw) *
                </label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    id="recomp-exe"
                    type="text"
                    value={newExe}
                    onChange={(e) => setNewExe(e.target.value)}
                    placeholder="Ex.: D:\Recomps\Port\game.exe, run.bat ou launch.py"
                    className="min-w-0 flex-1 rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 font-mono text-[#EEF2FA]"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePickAddExe()}
                    className="rounded-lg border border-[#232B3D] bg-[#181E2B] px-2.5 py-2 text-[#EEF2FA] hover:border-[#4C82FF]"
                    title="Selecionar executável ou script (.exe, .bat, .cmd, .py, .pyw)"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="recomp-title" className="block text-[#94A0B8]">
                    Nome do jogo *
                  </label>
                  <input
                    id="recomp-title"
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Ex.: Majora's Mask Recompiled"
                    className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-[#EEF2FA]"
                  />
                </div>
                <div>
                  <label htmlFor="recomp-console" className="block text-[#94A0B8]">
                    Console / Plataforma original
                  </label>
                  <select
                    id="recomp-console"
                    value={newPlatform}
                    onChange={(e) => setNewPlatform(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-[#EEF2FA]"
                  >
                    {CONSOLE_ORIGINS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="recomp-args" className="block text-[#94A0B8]">
                  Argumentos opcionais (ex.: --fullscreen)
                </label>
                <input
                  id="recomp-args"
                  type="text"
                  value={newArgs}
                  onChange={(e) => setNewArgs(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 font-mono text-[#EEF2FA]"
                />
              </div>

              <div>
                <label htmlFor="recomp-wd" className="block text-[#94A0B8]">
                  Diretório de trabalho (opcional — usa a pasta do arquivo por padrão)
                </label>
                <input
                  id="recomp-wd"
                  type="text"
                  value={newWorkingDir}
                  onChange={(e) => setNewWorkingDir(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 font-mono text-[#EEF2FA]"
                />
              </div>

              <div>
                <label htmlFor="recomp-url" className="block text-[#94A0B8]">
                  Link do projeto / GitHub (opcional)
                </label>
                <input
                  id="recomp-url"
                  type="url"
                  value={newProjectUrl}
                  onChange={(e) => setNewProjectUrl(e.target.value)}
                  placeholder="https://github.com/..."
                  className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-[#EEF2FA]"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg border border-[#232B3D] px-4 py-2 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!newTitle.trim() || !newExe.trim() || addRecompMutation.isPending}
                onClick={() => addRecompMutation.mutate()}
                className="rounded-lg bg-[#4C82FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
              >
                {addRecompMutation.isPending ? 'Adicionando...' : 'Adicionar e buscar capa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch Folder Scanner Modal */}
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
                  Importar Recomps / Portes em lote
                </h2>
                <p className="mt-0.5 truncate font-mono text-[11px] text-[#94A0B8]">
                  {batchFolder}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="rounded p-1 text-[#94A0B8] hover:bg-[#181E2B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {batchScanning ? (
                <div className="py-12 text-center text-xs text-[#94A0B8]">
                  Escaneando subpastas de Recomps...
                </div>
              ) : batchCandidates.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#94A0B8]">
                  Nenhum executável ou script (.exe, .bat, .cmd, .py) encontrado nas subpastas
                  diretas de {batchFolder}.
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
                Editar lançamento · {quickEditGame.canonical_title}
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
                <label htmlFor="rqe-exe" className="block text-[#94A0B8]">
                  Executável ou script (.exe, .bat, .cmd, .py, .pyw)
                </label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    id="rqe-exe"
                    type="text"
                    value={editExe}
                    onChange={(e) => setEditExe(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 font-mono text-[#EEF2FA]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await nexusApi.pickRecompExecutableFile();
                      if (picked) setEditExe(picked);
                    }}
                    className="rounded-lg border border-[#232B3D] bg-[#181E2B] px-2.5 py-2 text-[#EEF2FA] hover:border-[#4C82FF]"
                    title="Selecionar executável ou script (.exe, .bat, .cmd, .py, .pyw)"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="rqe-args" className="block text-[#94A0B8]">
                  Argumentos de lançamento (separados por espaço)
                </label>
                <input
                  id="rqe-args"
                  type="text"
                  value={editArgs}
                  onChange={(e) => setEditArgs(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 font-mono text-[#EEF2FA]"
                />
              </div>

              <div>
                <label htmlFor="rqe-wd" className="block text-[#94A0B8]">
                  Diretório de trabalho
                </label>
                <input
                  id="rqe-wd"
                  type="text"
                  value={editWorkingDir}
                  onChange={(e) => setEditWorkingDir(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 font-mono text-[#EEF2FA]"
                />
              </div>

              <div>
                <label htmlFor="rqe-proc" className="block text-[#94A0B8]">
                  Processo monitorado pelo contador de horas
                </label>
                <input
                  id="rqe-proc"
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

      {/* Confirm Delete Modal */}
      {confirmDeleteGame && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#232B3D] bg-[#11151E] p-6 shadow-2xl">
            <h2 className="text-base font-semibold text-[#EEF2FA]">Remover Recomp da lista?</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#94A0B8]">
              O registro de{' '}
              <strong className="text-[#EEF2FA]">{confirmDeleteGame.canonical_title}</strong> será
              removido da biblioteca do NEXUS. Nenhum arquivo no disco será apagado.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteGame(null)}
                className="rounded-lg border border-[#232B3D] px-4 py-2 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleteRecompMutation.isPending}
                onClick={() => deleteRecompMutation.mutate(confirmDeleteGame.id)}
                className="rounded-lg bg-[#F05D6C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#DC4B5A] disabled:opacity-50"
              >
                {deleteRecompMutation.isPending ? 'Removendo...' : 'Remover da lista'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
