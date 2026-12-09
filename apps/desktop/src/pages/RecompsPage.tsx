import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Check,
  Compass,
  FolderOpen,
  FolderSearch,
  FolderSync,
  HardDrive,
  History,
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
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { ArtworkPickerModal } from '../components/ArtworkPickerModal';
import { GameArtwork } from '../components/GameArtwork';
import { GameGrid } from '../components/GameGrid';
import { RemoveRecompModal, type RemoveRecompTarget } from '../components/RemoveRecompModal';
import { RetroSystemArt } from '../components/RetroSystemShelf';
import { groupRetroSystems } from '../lib/consoleRetro';
import { formatBytes } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type {
  GameCardSummary,
  GameDetail,
  LibraryFilter,
  ScannedLocalGameCandidate,
} from '../types/ipc';

type OriginFilter = 'all' | 'recomps' | 'gamewave' | 'unavailable';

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
  const [newPlatform, setNewPlatform] = useState('');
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

  // Remove Recomp modal (supports soft removal + optional local history deletion)
  const [removeTarget, setRemoveTarget] = useState<RemoveRecompTarget | null>(null);
  const [exclusionsModalOpen, setExclusionsModalOpen] = useState(false);

  const filter: LibraryFilter = useMemo(
    () => ({
      search: localSearch.trim() ? localSearch.trim() : null,
      provider_id: originFilter === 'recomps' || originFilter === 'gamewave' ? originFilter : null,
      provider_ids:
        originFilter === 'all' || originFilter === 'unavailable' ? ['recomps', 'gamewave'] : [],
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

  const exclusionsQuery = useQuery({
    queryKey: ['reimport-exclusions'],
    queryFn: () => nexusApi.listReimportExclusions(),
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['games'] });
    void queryClient.invalidateQueries({ queryKey: ['providers'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['storage'] });
    void queryClient.invalidateQueries({ queryKey: ['game-detail'] });
    void queryClient.invalidateQueries({ queryKey: ['gamer-statistics'] });
    void queryClient.invalidateQueries({ queryKey: ['achievements-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['reimport-exclusions'] });
  };

  // Automatic filesystem verification on mount & every 45s while viewing Recomps
  const verifyMutation = useMutation({
    mutationFn: () => nexusApi.verifyRecompsInstallations(),
    onSuccess: (sum, _vars, _ctx) => {
      if (sum.changed > 0) {
        invalidateAll();
      }
    },
  });

  useEffect(() => {
    void nexusApi.verifyRecompsInstallations().then((sum) => {
      if (sum.changed > 0) {
        void queryClient.invalidateQueries({ queryKey: ['games'] });
        void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      }
    });
    const timer = window.setInterval(() => {
      void nexusApi.verifyRecompsInstallations().then((sum) => {
        if (sum.changed > 0) {
          void queryClient.invalidateQueries({ queryKey: ['games'] });
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        }
      });
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [queryClient]);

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

  const removeRecompMutation = useMutation({
    mutationFn: ({ gameId, deleteLocalHistory }: { gameId: string; deleteLocalHistory: boolean }) =>
      nexusApi.removeRecompFromLauncher(gameId, deleteLocalHistory),
    onSuccess: (res) => {
      setRemoveTarget(null);
      setFeedback(
        res.history_preserved
          ? 'Recomp removida do launcher. Arquivos físicos e histórico de jogo foram preservados.'
          : 'Recomp removida do launcher e histórico local excluído. Nenhum arquivo físico foi apagado.',
      );
      invalidateAll();
    },
    onError: (err) => setFeedback(err instanceof Error ? err.message : String(err)),
  });

  const deleteExclusionMutation = useMutation({
    mutationFn: (id: string) => nexusApi.deleteReimportExclusion(id),
    onSuccess: () => {
      setFeedback('Exclusão de importação removida. O jogo poderá ser detectado novamente.');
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

  const handleOpenRemoveModal = async (game: GameCardSummary) => {
    try {
      const detail = await nexusApi.getGameDetail(game.id);
      const firstInst = detail.installations[0];
      setRemoveTarget({
        id: game.id,
        title: game.canonical_title,
        providerId: game.primary_provider_id,
        coverCachePath: game.cover_cache_path,
        installPath: firstInst?.install_path ?? null,
      });
    } catch {
      setRemoveTarget({
        id: game.id,
        title: game.canonical_title,
        providerId: game.primary_provider_id,
        coverCachePath: game.cover_cache_path,
        installPath: null,
      });
    }
  };

  const handleRelocateFolder = async (game: GameCardSummary) => {
    const newDir = await nexusApi.pickDirectory(
      `Selecionar nova pasta de instalação · ${game.canonical_title}`,
    );
    if (!newDir) return;
    try {
      const res = await nexusApi.relocateRecompInstallation(game.id, newDir, null);
      if (res.updated) {
        setFeedback(res.message);
        invalidateAll();
        return;
      }
      if (res.needs_executable_selection) {
        setFeedback(res.message);
        const pickedExe = await nexusApi.pickRecompExecutableFile();
        if (!pickedExe) return;
        const second = await nexusApi.relocateRecompInstallation(game.id, newDir, pickedExe);
        setFeedback(second.message);
        if (second.updated) invalidateAll();
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : String(err));
    }
  };

  const handleManualVerify = () => {
    verifyMutation.mutate(undefined, {
      onSuccess: (sum) => {
        setFeedback(
          `Verificação concluída: ${sum.available} disponível(is), ${sum.unavailable} ausente(s)${sum.missing_volume > 0 ? `, ${sum.missing_volume} em disco desconectado` : ''}.`,
        );
        invalidateAll();
      },
      onError: (err) => setFeedback(err instanceof Error ? err.message : String(err)),
    });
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
          selected: !c.already_in_library && !c.excluded_from_auto_import,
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

  const [selectedConsoleKey, setSelectedConsoleKey] = useState<string>('all');
  const allGames = gamesQuery.data ?? [];
  const availableGames = useMemo(() => allGames.filter((g) => g.is_installed), [allGames]);
  const unavailableGames = useMemo(() => allGames.filter((g) => !g.is_installed), [allGames]);
  const baseDisplayedGames = originFilter === 'unavailable' ? unavailableGames : availableGames;
  const retroSystems = useMemo(() => groupRetroSystems(baseDisplayedGames), [baseDisplayedGames]);
  const displayedGames = useMemo(() => {
    if (selectedConsoleKey === 'all') return baseDisplayedGames;
    return retroSystems.find((s) => s.key === selectedConsoleKey)?.games ?? [];
  }, [baseDisplayedGames, retroSystems, selectedConsoleKey]);
  const customCount = useMemo(
    () => availableGames.filter((g) => g.provider_ids.includes('recomps')).length,
    [availableGames],
  );
  const gamewaveCount = useMemo(
    () => availableGames.filter((g) => g.provider_ids.includes('gamewave')).length,
    [availableGames],
  );
  const exclusions = exclusionsQuery.data ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-subtle-border bg-canvas px-6 py-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              className="flex items-center gap-2 text-xl font-semibold tracking-tight text-ink-primary"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              <Rocket className="h-5 w-5 text-accent" />
              Recomps & Portes Nativos
            </h1>
            <span className="rounded border border-[#2FD187]/35 bg-[#2FD187]/15 px-2 py-0.5 text-[11px] font-medium text-[#2FD187]">
              {availableGames.length} pronto(s) para jogar
            </span>
            {unavailableGames.length > 0 && (
              <button
                type="button"
                onClick={() => setOriginFilter('unavailable')}
                className="inline-flex items-center gap-1 rounded border border-[#F5B749]/40 bg-[#F5B749]/15 px-2 py-0.5 text-[11px] font-medium text-[#FDE3AC] hover:bg-[#F5B749]/25"
              >
                <AlertTriangle className="h-3 w-3" />
                {unavailableGames.length} indisponível(is)
              </button>
            )}
          </div>
          <p className="mt-1 text-xs text-ink-secondary">
            Central dedicada a recompilações nativas e portes de PC (Zelda 64, Sonic Unleashed,
            OpenGOAL, Ship of Harkinian, CBFD-Recompiled) — unificando seus Recomps locais (
            {customCount}) com os instalados pelo GameWave ({gamewaveCount}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE]"
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar Recomp
          </button>

          <button
            type="button"
            onClick={() => void handleStartBatchScan()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/15 px-3 py-2 text-xs font-medium text-ink-primary hover:bg-accent/25"
          >
            <FolderSearch className="h-3.5 w-3.5" />
            Escanear pasta em lote
          </button>

          <button
            type="button"
            disabled={verifyMutation.isPending}
            onClick={handleManualVerify}
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3 py-2 text-xs font-medium text-ink-primary hover:border-[#2FD187]"
            title="Verificar se pastas e executáveis continuam presentes no disco"
          >
            <ShieldCheck
              className={`h-3.5 w-3.5 text-[#2FD187] ${verifyMutation.isPending ? 'animate-pulse' : ''}`}
            />
            Verificar instalações
          </button>

          <button
            type="button"
            disabled={refreshGameWaveMutation.isPending}
            onClick={() => refreshGameWaveMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3 py-2 text-xs font-medium text-ink-primary hover:border-[#3A4868]"
            title="Atualizar portes instalados do GameWave"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshGameWaveMutation.isPending ? 'animate-spin' : ''}`}
            />
            Sincronizar GameWave
          </button>

          {exclusions.length > 0 && (
            <button
              type="button"
              onClick={() => setExclusionsModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-surface px-3 py-2 text-xs font-medium text-ink-secondary hover:border-[#3A4868] hover:text-ink-primary"
              title="Gerenciar Recomps removidas que não serão reimportadas automaticamente"
            >
              <History className="h-3.5 w-3.5" />
              Exclusões ({exclusions.length})
            </button>
          )}

          <Link
            to="/gamewave"
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-surface px-3 py-2 text-xs font-medium text-ink-secondary hover:border-[#3A4868] hover:text-ink-primary"
          >
            <Compass className="h-3.5 w-3.5" />
            Catálogo GameWave
          </Link>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between border-b border-accent/30 bg-elevated px-6 py-2 text-xs text-ink-primary"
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

      {/* Quick Launch & Pin Management Strip (available Recomps only) */}
      {availableGames.length > 0 && originFilter !== 'unavailable' && (
        <div className="border-b border-subtle-border/70 bg-surface px-6 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
              <Play className="h-3 w-3 text-[#2FD187]" />
              Acesso rápido:
            </span>
            {availableGames.map((g) => {
              const isUserRecomp = g.provider_ids.includes('recomps');
              return (
                <div
                  key={g.id}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                    g.is_pinned
                      ? 'border-accent/50 bg-accent/15 text-ink-primary'
                      : 'border-subtle-border bg-surface text-ink-primary/85'
                  }`}
                >
                  <Link
                    to={`/game/${g.id}`}
                    className="max-w-[180px] truncate font-medium hover:underline"
                  >
                    {g.canonical_title}
                  </Link>
                  <span className="rounded bg-canvas/70 px-1.5 py-0.5 text-[9px] text-ink-secondary">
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
                    className="rounded p-0.5 text-ink-secondary hover:text-accent"
                  >
                    {g.is_pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRelocateFolder(g)}
                    title="Alterar pasta de instalação"
                    className="rounded p-0.5 text-ink-secondary hover:text-accent"
                  >
                    <FolderSync className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenQuickEdit(g)}
                    title="Localizar executável, argumentos e processo"
                    className="rounded p-0.5 text-ink-secondary hover:text-ink-primary"
                  >
                    <Settings2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenRemoveModal(g)}
                    title="Remover do launcher"
                    className="rounded p-0.5 text-ink-secondary hover:text-[#F05D6C]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Search & Origin Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle-border/70 bg-[#0B0E15] px-6 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-secondary" />
            <input
              type="search"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Filtrar Recomps e Portes..."
              aria-label="Filtrar Recomps e Portes"
              className="w-64 rounded-lg border border-subtle-border bg-canvas py-1.5 pl-8 pr-3 text-xs text-ink-primary placeholder:text-[#5B6780] focus:border-accent focus:outline-none"
            />
          </div>

          <fieldset className="inline-flex rounded-lg border border-subtle-border bg-surface p-0.5">
            {(
              [
                { id: 'all', label: `Disponíveis (${availableGames.length})` },
                { id: 'recomps', label: 'Meus Recomps' },
                { id: 'gamewave', label: 'GameWave' },
                { id: 'unavailable', label: `Indisponíveis (${unavailableGames.length})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={originFilter === opt.id}
                onClick={() => setOriginFilter(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                  originFilter === opt.id
                    ? opt.id === 'unavailable'
                      ? 'bg-[#F5B749]/20 text-[#FDE3AC]'
                      : 'bg-[#232B3D] text-ink-primary'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </fieldset>
        </div>

        <fieldset
          className="inline-flex rounded-lg border border-subtle-border bg-surface p-0.5"
          aria-label="Modo de visualização"
        >
          <button
            type="button"
            aria-label="Visualização em grade"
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
            aria-pressed={viewMode === 'list'}
            onClick={() => setViewMode('list')}
            className={`rounded-md p-1.5 ${
              viewMode === 'list'
                ? 'bg-[#232B3D] text-ink-primary'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            <List className="h-3.5 w-3.5" />
          </button>
        </fieldset>
      </div>

      {retroSystems.length > 0 && originFilter !== 'unavailable' && (
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-subtle-border bg-surface/60 px-6 py-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => setSelectedConsoleKey('all')}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
              selectedConsoleKey === 'all'
                ? 'border-accent bg-accent/15 text-ink-primary shadow-sm'
                : 'border-subtle-border bg-surface text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
            }`}
          >
            Todas as plataformas ({baseDisplayedGames.length})
          </button>
          {retroSystems.map((sys) => {
            const active = selectedConsoleKey === sys.key;
            return (
              <button
                key={sys.key}
                type="button"
                onClick={() => setSelectedConsoleKey(sys.key)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'border-accent bg-accent/15 text-ink-primary shadow-sm'
                    : 'border-subtle-border bg-surface text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
                }`}
              >
                <span className="flex h-5 w-5 items-center justify-center [&>img]:max-h-5 [&>img]:max-w-5 [&>img]:object-contain">
                  <RetroSystemArt system={sys.key} kind="color" />
                </span>
                <span>{sys.name}</span>
                <span className="rounded bg-canvas/80 px-1.5 py-0.5 text-[10px] tabular-nums opacity-80">
                  {sys.games.length}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {selectedConsoleKey !== 'all' &&
        originFilter !== 'unavailable' &&
        (() => {
          const activeSys = retroSystems.find((s) => s.key === selectedConsoleKey);
          if (!activeSys) return null;
          return (
            <div className="mx-6 mt-4 flex shrink-0 items-center justify-between gap-5 rounded-2xl border border-accent/35 bg-gradient-to-r from-surface via-elevated to-surface px-6 py-4 shadow-lg">
              <div className="flex items-center gap-5">
                <div className="flex h-16 w-28 shrink-0 items-center justify-center rounded-xl border border-subtle-border bg-canvas/80 p-2 [&>img]:max-h-14 [&>img]:max-w-24 [&>img]:object-contain">
                  <RetroSystemArt system={activeSys.key} kind="hero" />
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-accent">
                    Plataforma selecionada
                  </p>
                  <h3
                    className="text-xl font-extrabold text-ink-primary"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {activeSys.name}
                  </h3>
                  <p className="text-xs text-ink-secondary">
                    {activeSys.games.length}{' '}
                    {activeSys.games.length === 1 ? 'porte / recomp' : 'portes / recomps'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedConsoleKey('all')}
                className="rounded-xl border border-subtle-border bg-canvas px-3.5 py-1.5 text-xs font-semibold text-ink-secondary hover:border-accent hover:text-ink-primary"
              >
                Mostrar todas
              </button>
            </div>
          );
        })()}

      {gamesQuery.isLoading ? (
        <div className="grid grid-cols-2 gap-5 p-6 sm:grid-cols-4 lg:grid-cols-6">
          {['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map((slot) => (
            <div key={slot} className="aspect-[2/3] animate-pulse rounded-lg bg-elevated" />
          ))}
        </div>
      ) : originFilter === 'unavailable' ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {unavailableGames.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-subtle-border bg-surface p-12 text-center">
              <ShieldCheck className="h-10 w-10 text-[#2FD187]" />
              <p className="mt-3 text-sm font-semibold text-ink-primary">
                Todas as suas Recomps estão íntegras e acessíveis
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                Nenhuma pasta ou executável ausente foi detectado.
              </p>
            </div>
          ) : (
            <div className="mx-auto max-w-4xl space-y-3">
              <div className="rounded-xl border border-[#F5B749]/35 bg-[#F5B749]/10 px-4 py-3 text-xs text-[#FDE3AC]">
                Estas Recomps tiveram sua pasta/executável movido, excluído ou estão em uma unidade
                externa desconectada. Seu histórico, tempo jogado e favoritos permanecem preservados
                — localize a nova pasta ou remova o cadastro do launcher.
              </div>
              {unavailableGames.map((g) => {
                const isDriveOffline = g.install_state === 'missing_volume';
                return (
                  <div
                    key={g.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-subtle-border bg-surface p-4"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <div className="h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-canvas opacity-75">
                        <GameArtwork
                          gameId={g.id}
                          title={g.canonical_title}
                          providerId={g.primary_provider_id}
                          hasArtwork={Boolean(g.cover_cache_path)}
                          artworkPath={g.cover_cache_path}
                          kind="cover"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <Link
                          to={`/game/${g.id}`}
                          className="truncate text-sm font-semibold text-ink-primary hover:text-accent"
                        >
                          {g.canonical_title}
                        </Link>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium ${
                              isDriveOffline
                                ? 'bg-[#F5B749]/15 text-[#FDE3AC]'
                                : 'bg-[#F05D6C]/15 text-[#F7A3AC]'
                            }`}
                          >
                            {isDriveOffline ? (
                              <>
                                <HardDrive className="h-3 w-3" />
                                Unidade desconectada ({g.volume_root?.replace(/\\+$/, '')})
                              </>
                            ) : (
                              <>
                                <AlertTriangle className="h-3 w-3" />
                                Pasta ou executável ausente
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleRelocateFolder(g)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B71EE]"
                      >
                        <FolderSync className="h-3.5 w-3.5" />
                        Alterar pasta
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenQuickEdit(g)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3 py-1.5 text-xs font-medium text-ink-primary hover:border-accent"
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        Localizar executável
                      </button>
                      <button
                        type="button"
                        onClick={handleManualVerify}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-2.5 py-1.5 text-xs text-ink-secondary hover:text-ink-primary"
                        title="Verificar novamente"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenRemoveModal(g)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#F05D6C]/40 bg-[#261217] px-3 py-1.5 text-xs font-medium text-[#F7A3AC] hover:border-[#F05D6C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remover do launcher
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : displayedGames.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <Rocket className="h-10 w-10 text-[#5B6780]" />
          <p className="mt-3 text-base font-semibold text-ink-primary">
            Nenhum Recomp ou Port Nativo disponível neste filtro
          </p>
          <p className="mt-1 max-w-md text-xs text-ink-secondary">
            Clique em <strong>Adicionar Recomp</strong> para cadastrar qualquer recompilação do seu
            PC (como Zelda 64 Recompiled, Sonic Unleashed Recompiled, Ship of Harkinian) ou use{' '}
            <strong>Escanear pasta em lote</strong>.
          </p>
        </div>
      ) : (
        <GameGrid
          games={displayedGames}
          viewMode={viewMode}
          onQuickLaunch={(g) => launchMutation.mutate(g)}
          onToggleFavorite={(g) => toggleFavMutation.mutate(g)}
          onOpenArtwork={(g) => void handleOpenArtworkModal(g)}
          onOpenFolder={(g) => openFolderMutation.mutate(g)}
          onRelocateFolder={(g) => void handleRelocateFolder(g)}
          onLocateExecutable={(g) => void handleOpenQuickEdit(g)}
          onVerifyInstallation={() => handleManualVerify()}
          onToggleHidden={(g) => toggleHiddenMutation.mutate(g)}
          onRemoveFromLauncher={(g) => void handleOpenRemoveModal(g)}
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
          <div className="w-full max-w-lg rounded-xl border border-subtle-border bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink-primary">
                Adicionar Recomp / Port Nativo
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded p-1 text-ink-secondary hover:bg-elevated"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label htmlFor="recomp-exe" className="block text-ink-secondary">
                  Executável ou script (.exe, .bat, .cmd, .py, .pyw) *
                </label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    id="recomp-exe"
                    type="text"
                    value={newExe}
                    onChange={(e) => setNewExe(e.target.value)}
                    placeholder="Ex.: D:\Recomps\Port\game.exe, run.bat ou launch.py"
                    className="min-w-0 flex-1 rounded-lg border border-subtle-border bg-canvas px-3 py-2 font-mono text-ink-primary"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePickAddExe()}
                    className="rounded-lg border border-subtle-border bg-elevated px-2.5 py-2 text-ink-primary hover:border-accent"
                    title="Selecionar executável ou script (.exe, .bat, .cmd, .py, .pyw)"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="recomp-title" className="block text-ink-secondary">
                    Nome do jogo *
                  </label>
                  <input
                    id="recomp-title"
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Ex.: Majora's Mask Recompiled"
                    className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 text-ink-primary"
                  />
                </div>
                <div>
                  <label htmlFor="recomp-console" className="block text-ink-secondary">
                    Console / Plataforma original
                  </label>
                  <select
                    id="recomp-console"
                    value={newPlatform}
                    onChange={(e) => setNewPlatform(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 text-ink-primary"
                  >
                    <option value="">Não informada</option>
                    {CONSOLE_ORIGINS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="recomp-args" className="block text-ink-secondary">
                  Argumentos opcionais (ex.: --fullscreen)
                </label>
                <input
                  id="recomp-args"
                  type="text"
                  value={newArgs}
                  onChange={(e) => setNewArgs(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 font-mono text-ink-primary"
                />
              </div>

              <div>
                <label htmlFor="recomp-wd" className="block text-ink-secondary">
                  Diretório de trabalho (opcional — usa a pasta do arquivo por padrão)
                </label>
                <input
                  id="recomp-wd"
                  type="text"
                  value={newWorkingDir}
                  onChange={(e) => setNewWorkingDir(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 font-mono text-ink-primary"
                />
              </div>

              <div>
                <label htmlFor="recomp-url" className="block text-ink-secondary">
                  Link do projeto / GitHub (opcional)
                </label>
                <input
                  id="recomp-url"
                  type="url"
                  value={newProjectUrl}
                  onChange={(e) => setNewProjectUrl(e.target.value)}
                  placeholder="https://github.com/..."
                  className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 text-ink-primary"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg border border-subtle-border px-4 py-2 text-xs text-ink-secondary hover:text-ink-primary"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!newTitle.trim() || !newExe.trim() || addRecompMutation.isPending}
                onClick={() => addRecompMutation.mutate()}
                className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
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
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-subtle-border bg-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-subtle-border px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-ink-primary">
                  Importar Recomps / Portes em lote
                </h2>
                <p className="mt-0.5 truncate font-mono text-[11px] text-ink-secondary">
                  {batchFolder}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBatchModalOpen(false)}
                className="rounded p-1 text-ink-secondary hover:bg-elevated"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {batchScanning ? (
                <div className="py-12 text-center text-xs text-ink-secondary">
                  Escaneando subpastas de Recomps...
                </div>
              ) : batchCandidates.length === 0 ? (
                <div className="py-12 text-center text-xs text-ink-secondary">
                  Nenhum executável ou script (.exe, .bat, .cmd, .py) encontrado nas subpastas
                  diretas de {batchFolder}.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {batchCandidates.map((cand, idx) => (
                    <div
                      key={cand.executable_path}
                      className="flex items-start gap-3 rounded-lg border border-subtle-border bg-canvas p-3 text-xs"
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
                            className="w-full rounded border border-subtle-border bg-canvas px-2 py-1 text-xs font-semibold text-ink-primary"
                          />
                          {cand.already_in_library && (
                            <span className="shrink-0 rounded bg-[#F5B749]/15 px-2 py-0.5 text-[10px] text-[#FDE3AC]">
                              Já existe
                            </span>
                          )}
                          {cand.excluded_from_auto_import && (
                            <span className="shrink-0 rounded bg-[#F05D6C]/15 px-2 py-0.5 text-[10px] text-[#F7A3AC]">
                              Removido anteriormente
                            </span>
                          )}
                        </div>
                        <div className="mt-1 truncate font-mono text-[10px] text-ink-secondary">
                          {cand.executable_path}
                          {cand.size_bytes ? ` · ${formatBytes(cand.size_bytes)}` : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-subtle-border px-5 py-3.5">
              <span className="text-xs text-ink-secondary">
                {batchCandidates.filter((c) => c.selected).length} selecionado(s) de{' '}
                {batchCandidates.length}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setBatchModalOpen(false)}
                  className="rounded-lg border border-subtle-border px-3.5 py-2 text-xs text-ink-secondary hover:text-ink-primary"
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
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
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
          <div className="w-full max-w-lg rounded-xl border border-subtle-border bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink-primary">
                Editar lançamento · {quickEditGame.canonical_title}
              </h2>
              <button
                type="button"
                onClick={() => setQuickEditGame(null)}
                className="rounded p-1 text-ink-secondary hover:bg-elevated"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label htmlFor="rqe-exe" className="block text-ink-secondary">
                  Executável ou script (.exe, .bat, .cmd, .py, .pyw)
                </label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    id="rqe-exe"
                    type="text"
                    value={editExe}
                    onChange={(e) => setEditExe(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-subtle-border bg-canvas px-3 py-2 font-mono text-ink-primary"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const picked = await nexusApi.pickRecompExecutableFile();
                      if (picked) setEditExe(picked);
                    }}
                    className="rounded-lg border border-subtle-border bg-elevated px-2.5 py-2 text-ink-primary hover:border-accent"
                    title="Selecionar executável ou script (.exe, .bat, .cmd, .py, .pyw)"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="rqe-args" className="block text-ink-secondary">
                  Argumentos de lançamento (separados por espaço)
                </label>
                <input
                  id="rqe-args"
                  type="text"
                  value={editArgs}
                  onChange={(e) => setEditArgs(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 font-mono text-ink-primary"
                />
              </div>

              <div>
                <label htmlFor="rqe-wd" className="block text-ink-secondary">
                  Diretório de trabalho
                </label>
                <input
                  id="rqe-wd"
                  type="text"
                  value={editWorkingDir}
                  onChange={(e) => setEditWorkingDir(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 font-mono text-ink-primary"
                />
              </div>

              <div>
                <label htmlFor="rqe-proc" className="block text-ink-secondary">
                  Processo monitorado pelo contador de horas
                </label>
                <input
                  id="rqe-proc"
                  type="text"
                  value={editMonitorProc}
                  onChange={(e) => setEditMonitorProc(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 font-mono text-ink-primary"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickEditGame(null)}
                className="rounded-lg border border-subtle-border px-4 py-2 text-xs text-ink-secondary hover:text-ink-primary"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!editExe.trim() || saveQuickEditMutation.isPending}
                onClick={() => saveQuickEditMutation.mutate()}
                className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
              >
                {saveQuickEditMutation.isPending ? 'Salvando...' : 'Salvar alterações'}
              </button>
            </div>
          </div>
        </div>
      )}

      <RemoveRecompModal
        target={removeTarget}
        isPending={removeRecompMutation.isPending}
        onClose={() => setRemoveTarget(null)}
        onConfirm={(gameId, deleteLocalHistory) =>
          removeRecompMutation.mutate({ gameId, deleteLocalHistory })
        }
      />

      {exclusionsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-xl border border-subtle-border bg-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-subtle-border px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-ink-primary">
                  Exclusões de importação automática
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Recomps removidas manualmente não são reimportadas automaticamente. Restaure aqui
                  se quiser permitir a detecção automática novamente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExclusionsModalOpen(false)}
                className="rounded p-1 text-ink-secondary hover:bg-elevated"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-5">
              {exclusions.length === 0 ? (
                <p className="py-6 text-center text-xs text-ink-secondary">
                  Nenhuma exclusão registrada.
                </p>
              ) : (
                exclusions.map((ex) => (
                  <div
                    key={ex.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-subtle-border bg-canvas p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-ink-primary">{ex.normalized_title}</div>
                      <div className="truncate font-mono text-[10px] text-ink-secondary">
                        {ex.provider_id}
                        {ex.normalized_path ? ` · ${ex.normalized_path}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={deleteExclusionMutation.isPending}
                      onClick={() => deleteExclusionMutation.mutate(ex.id)}
                      className="shrink-0 rounded-lg border border-accent/40 bg-accent/15 px-2.5 py-1 text-[11px] font-medium text-ink-primary hover:bg-accent/25"
                    >
                      Restaurar
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
