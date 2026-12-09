import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ChevronDown,
  ChevronUp,
  Cpu,
  Filter,
  FolderOpen,
  FolderPlus,
  Gamepad2,
  HardDrive,
  KeyRound,
  LayoutGrid,
  List,
  Play,
  RefreshCw,
  Rocket,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { ArtworkPickerModal } from '../components/ArtworkPickerModal';
import { GameGrid } from '../components/GameGrid';
import { RetroSystemArt } from '../components/RetroSystemShelf';
import { groupRetroSystems } from '../lib/consoleRetro';
import { BACKLOG_LABELS, formatBytes, formatDateTimePtBr } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { BacklogStatus, GameCardSummary, GameDetail, LibraryFilter } from '../types/ipc';

type ClassicsSubTab = 'library' | 'emulators' | 'saves_achievements';

const SYSTEM_PRESETS = [
  { code: 'ps1', name: 'PlayStation 1', defaultEmu: 'duckstation' },
  { code: 'ps2', name: 'PlayStation 2', defaultEmu: 'pcsx2' },
  { code: 'ps3', name: 'PlayStation 3', defaultEmu: 'rpcs3' },
  { code: 'ps4', name: 'PlayStation 4', defaultEmu: 'shadps4' },
  { code: 'psp', name: 'PSP', defaultEmu: 'ppsspp' },
  { code: 'gc', name: 'GameCube', defaultEmu: 'dolphin' },
  { code: 'wii', name: 'Wii', defaultEmu: 'dolphin' },
  { code: 'snes', name: 'Super Nintendo (SNES)', defaultEmu: 'retroarch' },
  { code: 'n64', name: 'Nintendo 64', defaultEmu: 'retroarch' },
  { code: 'gba', name: 'Game Boy Advance', defaultEmu: 'retroarch' },
  { code: 'nds', name: 'Nintendo DS', defaultEmu: 'retroarch' },
  { code: 'md', name: 'Mega Drive / Genesis', defaultEmu: 'retroarch' },
  { code: 'nes', name: 'NES', defaultEmu: 'retroarch' },
];

const STATUS_FILTER_OPTIONS: Array<{ value: BacklogStatus; label: string }> = [
  { value: 'playing', label: BACKLOG_LABELS.playing },
  { value: 'completed', label: BACKLOG_LABELS.completed },
  { value: 'completed_100', label: BACKLOG_LABELS.completed_100 },
  { value: 'plan_to_play', label: BACKLOG_LABELS.plan_to_play },
  { value: 'paused', label: BACKLOG_LABELS.paused },
  { value: 'replaying', label: BACKLOG_LABELS.replaying },
  { value: 'dropped', label: BACKLOG_LABELS.dropped },
  { value: 'never_played', label: BACKLOG_LABELS.never_played },
];

export function ClassicsPage() {
  const queryClient = useQueryClient();
  const viewMode = useUiStore((s) => s.viewMode);
  const setViewMode = useUiStore((s) => s.setViewMode);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);

  const [activeTab, setActiveTab] = useState<ClassicsSubTab>('library');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [artworkTargetGame, setArtworkTargetGame] = useState<GameDetail | null>(null);
  const [foldersExpandedOverride, setFoldersExpandedOverride] = useState<boolean | null>(null);

  // Classics library filters
  const [searchFilter, setSearchFilter] = useState('');
  const [systemFilter, setSystemFilter] = useState<string>('all');
  const [emulatorFilter, setEmulatorFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<BacklogStatus | 'all'>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  // Add ROM folder form state
  const [selectedSystem, setSelectedSystem] = useState('gc');
  const [selectedEmulator, setSelectedEmulator] = useState('dolphin');
  const [romFolderInput, setRomFolderInput] = useState('');

  // RetroAchievements form state
  const [raUserInput, setRaUserInput] = useState('');
  const [raKeyInput, setRaKeyInput] = useState('');

  const overviewQuery = useQuery({
    queryKey: ['classics-overview'],
    queryFn: () => nexusApi.getClassicsOverview(),
  });

  const filter: LibraryFilter = useMemo(
    () => ({
      search: null,
      provider_id: 'classics',
      installed_only: false,
      favorites_only: false,
      include_hidden: false,
      backlog_status: null,
      volume_root: null,
      sort: 'title_asc',
    }),
    [],
  );

  const classicsGamesQuery = useQuery({
    queryKey: ['games', 'classics-tab', filter],
    queryFn: () => nexusApi.listGames(filter),
  });

  const invalidateClassics = () => {
    void queryClient.invalidateQueries({ queryKey: ['classics-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['games'] });
    void queryClient.invalidateQueries({ queryKey: ['achievements-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['gamer-statistics'] });
  };

  const configureEmuMutation = useMutation({
    mutationFn: ({ id, exePath }: { id: string; exePath: string | null }) =>
      nexusApi.configureEmulatorExe(id, exePath),
    onSuccess: (emu) => {
      setStatusMessage(
        emu.exe_path
          ? `Executável do ${emu.display_name} configurado com sucesso.`
          : `Executável do ${emu.display_name} removido.`,
      );
      invalidateClassics();
    },
    onError: (err) => setStatusMessage(err instanceof Error ? err.message : String(err)),
  });

  const launchEmuMutation = useMutation({
    mutationFn: (id: string) => nexusApi.launchEmulator(id),
    onSuccess: (_pid, id) => setStatusMessage(`Emulador ${id} iniciado.`),
    onError: (err) => setStatusMessage(err instanceof Error ? err.message : String(err)),
  });

  const addRomFolderMutation = useMutation({
    mutationFn: () => {
      const preset = SYSTEM_PRESETS.find((s) => s.code === selectedSystem) ?? SYSTEM_PRESETS[0];
      return nexusApi.addRomFolder({
        emulator_id: selectedEmulator,
        system_code: preset.code,
        system_name: preset.name,
        folder_path: romFolderInput.trim(),
        extensions: [],
      });
    },
    onSuccess: (folder) => {
      setRomFolderInput('');
      setStatusMessage(
        `Pasta adicionada (${folder.system_name} · ${folder.emulator_name}). Clique em "Escanear ROMs" para indexar.`,
      );
      invalidateClassics();
    },
    onError: (err) => setStatusMessage(err instanceof Error ? err.message : String(err)),
  });

  const removeRomFolderMutation = useMutation({
    mutationFn: (id: string) => nexusApi.removeRomFolder(id),
    onSuccess: () => {
      setStatusMessage('Pasta de ROMs removida da lista (nenhum arquivo foi apagado do disco).');
      invalidateClassics();
    },
  });

  const scanRomsMutation = useMutation({
    mutationFn: () => nexusApi.scanRomFolders(),
    onSuccess: (sum) => {
      setStatusMessage(
        `Varredura concluída: ${sum.roms_discovered} ROMs em ${sum.folders_scanned} pasta(s) (${sum.newly_added} novas, ${sum.updated} atualizadas).`,
      );
      invalidateClassics();
    },
    onError: (err) => setStatusMessage(err instanceof Error ? err.message : String(err)),
  });

  const backupSaveMutation = useMutation({
    mutationFn: ({ sourceId, customDir }: { sourceId: string; customDir?: string | null }) =>
      nexusApi.createSaveBackup(sourceId, customDir),
    onSuccess: (rec) => {
      setStatusMessage(
        `Backup criado: ${rec.source_label} (${rec.file_count} arquivos · ${formatBytes(rec.size_bytes)}) em ${rec.backup_path}`,
      );
      invalidateClassics();
    },
    onError: (err) => setStatusMessage(err instanceof Error ? err.message : String(err)),
  });

  const saveRaMutation = useMutation({
    mutationFn: () =>
      nexusApi.configureRetroAchievements(
        raUserInput.trim() || overviewQuery.data?.retroachievements.username || '',
        raKeyInput.trim() || null,
      ),
    onSuccess: () => {
      setRaKeyInput('');
      setStatusMessage(
        'RetroAchievements configurado com segurança no Windows Credential Manager.',
      );
      invalidateClassics();
    },
    onError: (err) => setStatusMessage(err instanceof Error ? err.message : String(err)),
  });

  const deleteRaMutation = useMutation({
    mutationFn: () => nexusApi.deleteRetroAchievementsKey(),
    onSuccess: () => {
      setRaUserInput('');
      setRaKeyInput('');
      setStatusMessage('Credenciais RetroAchievements removidas do Windows Credential Manager.');
      invalidateClassics();
    },
  });

  const syncRaMutation = useMutation({
    mutationFn: () => nexusApi.syncRetroAchievements(),
    onSuccess: (sum) => {
      const msg = `RetroAchievements sincronizado: ${sum.achievements_upserted} conquistas em ${sum.games_synced} jogos (${sum.unlocked_found} desbloqueadas).`;
      setStatusMessage(sum.warning ? `${msg} ${sum.warning}` : msg);
      invalidateClassics();
    },
    onError: (err) => setStatusMessage(err instanceof Error ? err.message : String(err)),
  });

  const syncLocalTrophiesMutation = useMutation({
    mutationFn: () => nexusApi.syncEmulatorLocalTrophies(),
    onSuccess: (sum) => {
      setStatusMessage(
        sum.achievements_upserted > 0
          ? `Troféus locais importados (shadPS4/RPCS3): ${sum.achievements_upserted} troféus em ${sum.games_synced} jogos (${sum.unlocked_found} desbloqueados).`
          : 'Nenhum arquivo TROP.XML / TROPCONF.SFM com troféus foi encontrado em shadPS4 ou RPCS3.',
      );
      invalidateClassics();
    },
    onError: (err) => setStatusMessage(err instanceof Error ? err.message : String(err)),
  });

  const launchGameMutation = useMutation({
    mutationFn: (game: GameCardSummary) => nexusApi.launchGame(game.id),
    onSuccess: (ev) => setLaunchStatus(ev),
    onError: (err) =>
      setLaunchStatus({
        game_id: '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      }),
  });

  const toggleFavMutation = useMutation({
    mutationFn: (game: GameCardSummary) =>
      nexusApi.updateGameUserData(game.id, { is_favorite: !game.is_favorite }),
    onSuccess: invalidateClassics,
  });

  const toggleHiddenMutation = useMutation({
    mutationFn: (game: GameCardSummary) =>
      nexusApi.updateGameUserData(game.id, { is_hidden: !game.is_hidden }),
    onSuccess: invalidateClassics,
  });

  const overview = overviewQuery.data;
  const emulators = overview?.emulators ?? [];
  const romFolders = overview?.rom_folders ?? [];
  const detectedCount = emulators.filter((e) => e.is_detected).length;
  const classicsGames = classicsGamesQuery.data ?? [];

  const isFoldersExpanded = foldersExpandedOverride ?? romFolders.length === 0;

  const availableSystems = useMemo(() => {
    const set = new Set<string>();
    for (const rf of romFolders) {
      if (rf.system_name.trim()) set.add(rf.system_name.trim());
    }
    for (const g of classicsGames) {
      if (g.system_name?.trim()) set.add(g.system_name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [romFolders, classicsGames]);

  const availableEmulators = useMemo(() => {
    const set = new Set<string>();
    for (const rf of romFolders) {
      if (rf.emulator_name.trim()) set.add(rf.emulator_name.trim());
    }
    for (const g of classicsGames) {
      if (g.emulator_name?.trim()) set.add(g.emulator_name.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [romFolders, classicsGames]);

  const [selectedConsoleKey, setSelectedConsoleKey] = useState<string>('all');
  const retroSystems = useMemo(() => groupRetroSystems(classicsGames), [classicsGames]);
  const selectedConsoleGameIds = useMemo(() => {
    if (selectedConsoleKey === 'all') return null;
    const found = retroSystems.find((s) => s.key === selectedConsoleKey);
    return new Set((found?.games ?? []).map((g) => g.id));
  }, [retroSystems, selectedConsoleKey]);

  const filteredGames = useMemo(() => {
    const needle = searchFilter.trim().toLowerCase();
    return classicsGames.filter((g) => {
      if (selectedConsoleGameIds && !selectedConsoleGameIds.has(g.id)) {
        return false;
      }
      if (systemFilter !== 'all' && (g.system_name ?? '') !== systemFilter) {
        return false;
      }
      if (emulatorFilter !== 'all' && (g.emulator_name ?? '') !== emulatorFilter) {
        return false;
      }
      if (statusFilter !== 'all' && g.backlog_status !== statusFilter) {
        return false;
      }
      if (favoritesOnly && !g.is_favorite) {
        return false;
      }
      if (needle) {
        const hay =
          `${g.canonical_title} ${g.system_name ?? ''} ${g.emulator_name ?? ''}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [
    classicsGames,
    searchFilter,
    selectedConsoleGameIds,
    systemFilter,
    emulatorFilter,
    statusFilter,
    favoritesOnly,
  ]);

  const hasActiveFilters =
    searchFilter.trim().length > 0 ||
    systemFilter !== 'all' ||
    emulatorFilter !== 'all' ||
    statusFilter !== 'all' ||
    favoritesOnly;

  const clearFilters = () => {
    setSearchFilter('');
    setSystemFilter('all');
    setEmulatorFilter('all');
    setStatusFilter('all');
    setFavoritesOnly(false);
  };

  const handlePickEmulatorExe = async (emulatorId: string) => {
    const exe = await nexusApi.pickExecutableFile();
    if (exe) {
      configureEmuMutation.mutate({ id: emulatorId, exePath: exe });
    }
  };

  const handlePickRomFolder = async () => {
    const dir = await nexusApi.pickDirectory('Selecionar pasta de ROMs/ISOs');
    if (dir) setRomFolderInput(dir);
  };

  const handleBackupToCustomFolder = async (sourceId: string) => {
    const dir = await nexusApi.pickDirectory('Escolher pasta de destino para o backup');
    if (dir) {
      backupSaveMutation.mutate({ sourceId, customDir: dir });
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-subtle-border bg-canvas px-6 py-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              className="text-xl font-semibold tracking-tight text-ink-primary"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Classics & Emuladores
            </h1>
            <span className="rounded border border-accent/35 bg-accent/15 px-2 py-0.5 text-[11px] font-medium text-ink-primary">
              {detectedCount} emulador(es) detectado(s)
            </span>
            <span className="rounded border border-subtle-border bg-surface px-2 py-0.5 text-[11px] text-ink-secondary">
              {classicsGames.length} clássico(s) indexado(s)
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-secondary">
            Gerencie seus emuladores locais, pastas de ROMs próprias, backups locais de Memory
            Cards/saves, RetroAchievements e troféus locais (shadPS4/RPCS3).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/recomps"
            className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3 py-2 text-xs font-medium text-ink-primary hover:border-accent"
          >
            <Rocket className="h-3.5 w-3.5 text-accent" />
            Recomps & Portes Nativos
          </Link>
          <button
            type="button"
            disabled={scanRomsMutation.isPending}
            onClick={() => scanRomsMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${scanRomsMutation.isPending ? 'animate-spin' : ''}`}
            />
            Escanear ROMs
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-subtle-border bg-[#0B0E15] px-6 py-2.5">
        {(
          [
            { id: 'library', label: 'Biblioteca & Pastas de ROMs', icon: Gamepad2 },
            {
              id: 'emulators',
              label: `Emuladores (${detectedCount}/${emulators.length})`,
              icon: Cpu,
            },
            { id: 'saves_achievements', label: 'Saves, Memory Cards & Troféus', icon: Trophy },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === id
                ? 'border-accent bg-accent/15 text-ink-primary'
                : 'border-subtle-border bg-surface text-ink-secondary hover:border-[#3A4868] hover:text-ink-primary'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {statusMessage && (
        <div
          role="status"
          className="border-b border-accent/30 bg-elevated px-6 py-2.5 text-xs text-ink-primary"
        >
          {statusMessage}
        </div>
      )}

      {activeTab === 'library' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-hidden p-5">
          {/* Collapsible ROM Folders Box */}
          <section className="shrink-0 rounded-xl border border-subtle-border bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setFoldersExpandedOverride(!isFoldersExpanded)}
                className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
              >
                <FolderPlus className="h-4 w-4 shrink-0 text-accent" />
                <span className="text-xs font-semibold text-ink-primary">
                  Pastas locais de ROMs / ISOs
                </span>
                <span className="rounded border border-subtle-border bg-canvas px-2 py-0.5 text-[11px] text-ink-secondary">
                  {romFolders.length} monitorada(s)
                </span>
                {!isFoldersExpanded && romFolders.length > 0 && (
                  <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
                    {romFolders.slice(0, 5).map((rf) => (
                      <span
                        key={rf.id}
                        className="rounded border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] text-ink-primary"
                      >
                        {rf.system_name} · {rf.emulator_name}
                      </span>
                    ))}
                    {romFolders.length > 5 && (
                      <span className="text-[10px] text-ink-secondary">
                        +{romFolders.length - 5}
                      </span>
                    )}
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setFoldersExpandedOverride(!isFoldersExpanded)}
                className="inline-flex items-center gap-1 rounded-lg border border-subtle-border bg-elevated px-2.5 py-1 text-[11px] font-medium text-ink-primary/85 hover:border-accent hover:text-ink-primary"
              >
                {isFoldersExpanded ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    Recolher
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    Gerenciar pastas
                  </>
                )}
              </button>
            </div>

            {isFoldersExpanded && (
              <div className="border-t border-subtle-border px-4 pb-4 pt-3">
                <p className="text-[11px] text-ink-secondary">
                  O NEXUS apenas indexa seus arquivos locais — nunca baixa ROMs nem BIOS.
                </p>

                <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-12">
                  <div className="md:col-span-3">
                    <label
                      htmlFor="classics-system"
                      className="block text-[11px] text-ink-secondary"
                    >
                      Sistema / Console
                    </label>
                    <select
                      id="classics-system"
                      value={selectedSystem}
                      onChange={(e) => {
                        const code = e.target.value;
                        setSelectedSystem(code);
                        const preset = SYSTEM_PRESETS.find((s) => s.code === code);
                        if (preset) setSelectedEmulator(preset.defaultEmu);
                      }}
                      className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-2.5 py-1.5 text-xs text-ink-primary"
                    >
                      {SYSTEM_PRESETS.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <label htmlFor="classics-emu" className="block text-[11px] text-ink-secondary">
                      Emulador
                    </label>
                    <select
                      id="classics-emu"
                      value={selectedEmulator}
                      onChange={(e) => setSelectedEmulator(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-2.5 py-1.5 text-xs text-ink-primary"
                    >
                      {emulators.map((emu) => (
                        <option key={emu.id} value={emu.id}>
                          {emu.display_name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-4">
                    <label
                      htmlFor="classics-folder"
                      className="block text-[11px] text-ink-secondary"
                    >
                      Pasta local das ROMs
                    </label>
                    <div className="mt-1 flex gap-1.5">
                      <input
                        id="classics-folder"
                        type="text"
                        value={romFolderInput}
                        onChange={(e) => setRomFolderInput(e.target.value)}
                        placeholder="Ex.: D:\ROMs\GameCube"
                        className="min-w-0 flex-1 rounded-lg border border-subtle-border bg-canvas px-2.5 py-1.5 text-xs text-ink-primary placeholder:text-[#5B6780]"
                      />
                      <button
                        type="button"
                        onClick={() => void handlePickRomFolder()}
                        className="rounded-lg border border-subtle-border bg-elevated px-2.5 py-1.5 text-xs text-ink-primary hover:border-accent"
                        title="Selecionar pasta"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-end md:col-span-2">
                    <button
                      type="button"
                      disabled={!romFolderInput.trim() || addRomFolderMutation.isPending}
                      onClick={() => addRomFolderMutation.mutate()}
                      className="w-full rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
                    >
                      Adicionar pasta
                    </button>
                  </div>
                </div>

                {romFolders.length > 0 && (
                  <div className="mt-3 max-h-36 space-y-1.5 overflow-y-auto border-t border-subtle-border pt-3 pr-1">
                    {romFolders.map((rf) => (
                      <div
                        key={rf.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-subtle-border bg-canvas px-3 py-1.5 text-xs"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="shrink-0 font-semibold text-ink-primary">
                            {rf.system_name}
                          </span>
                          <span className="text-ink-secondary">·</span>
                          <span className="shrink-0 text-accent">{rf.emulator_name}</span>
                          <span className="truncate font-mono text-[11px] text-ink-secondary">
                            {rf.folder_path}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeRomFolderMutation.mutate(rf.id)}
                          className="inline-flex shrink-0 items-center gap-1 rounded border border-subtle-border px-2 py-0.5 text-[11px] text-[#F05D6C] hover:border-[#F05D6C]"
                        >
                          <Trash2 className="h-3 w-3" />
                          Remover
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Filters Bar */}
          <section
            aria-label="Filtros da biblioteca clássica"
            className="flex shrink-0 flex-wrap items-center gap-2.5 rounded-xl border border-subtle-border bg-surface px-4 py-2.5"
          >
            <div className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
              <Filter className="h-3.5 w-3.5 text-accent" />
              <span>Filtros</span>
            </div>

            <div className="relative min-w-[180px] flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-secondary" />
              <input
                type="search"
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="Buscar clássico..."
                aria-label="Buscar clássico por nome"
                className="w-full rounded-lg border border-subtle-border bg-canvas py-1.5 pl-8 pr-3 text-xs text-ink-primary placeholder:text-[#5B6780] focus:border-accent focus:outline-none"
              />
            </div>

            <select
              aria-label="Filtrar por sistema ou console"
              value={systemFilter}
              onChange={(e) => setSystemFilter(e.target.value)}
              className="rounded-lg border border-subtle-border bg-canvas px-2.5 py-1.5 text-xs text-ink-primary focus:border-accent focus:outline-none"
            >
              <option value="all">Todos os sistemas</option>
              {availableSystems.map((sys) => (
                <option key={sys} value={sys}>
                  {sys}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por emulador"
              value={emulatorFilter}
              onChange={(e) => setEmulatorFilter(e.target.value)}
              className="rounded-lg border border-subtle-border bg-canvas px-2.5 py-1.5 text-xs text-ink-primary focus:border-accent focus:outline-none"
            >
              <option value="all">Todos os emuladores</option>
              {availableEmulators.map((emu) => (
                <option key={emu} value={emu}>
                  {emu}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por status do jogo"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as BacklogStatus | 'all')}
              className="rounded-lg border border-subtle-border bg-canvas px-2.5 py-1.5 text-xs text-ink-primary focus:border-accent focus:outline-none"
            >
              <option value="all">Todos os status</option>
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setFavoritesOnly((prev) => !prev)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                favoritesOnly
                  ? 'border-[#F5B749]/60 bg-[#F5B749]/15 text-[#FDE3AC]'
                  : 'border-subtle-border bg-canvas text-ink-secondary hover:border-[#3A4868] hover:text-ink-primary'
              }`}
            >
              <Star
                className={`h-3.5 w-3.5 ${favoritesOnly ? 'fill-[#F5B749] text-[#F5B749]' : ''}`}
              />
              Favoritos
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 rounded-lg border border-subtle-border px-2.5 py-1.5 text-xs text-ink-secondary hover:border-[#F05D6C] hover:text-[#F05D6C]"
              >
                <X className="h-3.5 w-3.5" />
                Limpar
              </button>
            )}

            <div className="ml-auto flex items-center gap-1 rounded-lg border border-subtle-border bg-canvas p-0.5">
              <button
                type="button"
                aria-label="Visualização em grade"
                onClick={() => setViewMode('grid')}
                className={`rounded-md p-1.5 ${
                  viewMode === 'grid'
                    ? 'bg-accent/20 text-ink-primary'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Visualização em lista"
                onClick={() => setViewMode('list')}
                className={`rounded-md p-1.5 ${
                  viewMode === 'list'
                    ? 'bg-accent/20 text-ink-primary'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>

          {/* Visual Console / Platform Strip (aligned with Big Picture) */}
          {retroSystems.length > 0 && (
            <div className="flex shrink-0 items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <button
                type="button"
                onClick={() => setSelectedConsoleKey('all')}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                  selectedConsoleKey === 'all'
                    ? 'border-accent bg-accent/15 text-ink-primary shadow-sm'
                    : 'border-subtle-border bg-surface text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
                }`}
              >
                Todos ({classicsGames.length})
              </button>
              {retroSystems.map((sys) => {
                const active = selectedConsoleKey === sys.key;
                return (
                  <button
                    key={sys.key}
                    type="button"
                    onClick={() => setSelectedConsoleKey(sys.key)}
                    className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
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
            (() => {
              const activeSys = retroSystems.find((s) => s.key === selectedConsoleKey);
              if (!activeSys) return null;
              return (
                <div className="flex shrink-0 items-center justify-between gap-5 rounded-2xl border border-accent/35 bg-gradient-to-r from-surface via-elevated to-surface px-6 py-4 shadow-lg">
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
                        {activeSys.games.length === 1 ? 'jogo indexado' : 'jogos indexados'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedConsoleKey('all')}
                    className="rounded-xl border border-subtle-border bg-canvas px-3.5 py-1.5 text-xs font-semibold text-ink-secondary hover:border-accent hover:text-ink-primary"
                  >
                    Mostrar todos
                  </button>
                </div>
              );
            })()}

          {/* Classics Games Box — fills remaining height cleanly with zero overflow */}
          <section className="flex min-h-0 flex-1 flex-col">
            <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink-primary">
                Biblioteca Clássica ({filteredGames.length}
                {hasActiveFilters ? ` de ${classicsGames.length}` : ''})
              </h2>
            </div>

            {classicsGames.length === 0 ? (
              <div className="flex flex-1 items-center justify-center rounded-xl border border-subtle-border bg-surface p-10 text-center text-xs text-ink-secondary">
                Nenhum jogo clássico indexado ainda. Adicione uma pasta de ROMs acima ou sincronize
                sua conta RetroAchievements na aba{' '}
                <strong className="ml-1">Saves, Memory Cards & Troféus</strong>.
              </div>
            ) : filteredGames.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-subtle-border bg-canvas p-10 text-center text-xs text-ink-secondary">
                <span>Nenhum clássico corresponde aos filtros selecionados.</span>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="rounded-lg border border-accent/40 bg-accent/15 px-3 py-1.5 text-xs font-medium text-ink-primary hover:bg-accent/25"
                >
                  Limpar filtros
                </button>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-subtle-border bg-canvas">
                <GameGrid
                  games={filteredGames}
                  viewMode={viewMode}
                  onQuickLaunch={(g) => launchGameMutation.mutate(g)}
                  onToggleFavorite={(g) => toggleFavMutation.mutate(g)}
                  onToggleHidden={(g) => toggleHiddenMutation.mutate(g)}
                  onOpenFolder={(g) => void nexusApi.openInstallationFolder(g.id)}
                  onOpenArtwork={async (g) => {
                    const detail = await nexusApi.getGameDetail(g.id);
                    setArtworkTargetGame(detail);
                  }}
                />
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'emulators' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {emulators.map((emu) => (
                <div
                  key={emu.id}
                  className="flex flex-col justify-between rounded-xl border border-subtle-border bg-surface p-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-ink-primary">{emu.display_name}</h2>
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          emu.is_detected
                            ? 'bg-[#2FD187]/15 text-[#2FD187]'
                            : 'bg-elevated text-ink-secondary'
                        }`}
                      >
                        {emu.is_detected ? 'Detectado neste PC' : 'Não configurado'}
                      </span>
                    </div>
                    <div className="mt-1.5 text-xs text-ink-secondary">
                      Sistemas: {emu.supported_systems.join(', ')}
                    </div>
                    <div className="mt-3 space-y-1 text-[11px]">
                      <div className="truncate font-mono text-ink-primary/85">
                        <span className="text-ink-secondary">Executável: </span>
                        {emu.exe_path ?? 'Não definido (selecione o .exe)'}
                      </div>
                      {emu.user_data_dir && (
                        <div className="truncate font-mono text-ink-secondary">
                          <span className="text-ink-secondary">Dados/Saves: </span>
                          {emu.user_data_dir}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-subtle-border pt-3">
                    <button
                      type="button"
                      onClick={() => void handlePickEmulatorExe(emu.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3 py-1.5 text-xs font-medium text-ink-primary hover:border-accent"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      {emu.exe_path ? 'Alterar .exe' : 'Selecionar .exe'}
                    </button>
                    {emu.exe_path && (
                      <button
                        type="button"
                        disabled={launchEmuMutation.isPending}
                        onClick={() => launchEmuMutation.mutate(emu.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B71EE]"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Abrir emulador
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'saves_achievements' && (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              {/* RetroAchievements + Local Emulator Trophies */}
              <section className="space-y-5">
                <div className="rounded-xl border border-subtle-border bg-surface p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                      <Trophy className="h-4 w-4 text-[#F5B749]" />
                      RetroAchievements (API Oficial · Opt-in)
                    </h2>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        overview?.retroachievements.configured
                          ? 'bg-[#2FD187]/15 text-[#2FD187]'
                          : 'bg-elevated text-ink-secondary'
                      }`}
                    >
                      {overview?.retroachievements.configured
                        ? `Conectado (${overview.retroachievements.username})`
                        : 'Não configurado'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-ink-secondary">
                    Sua Web API Key é armazenada exclusivamente no{' '}
                    <strong className="text-ink-primary/85">Windows Credential Manager</strong>{' '}
                    (nunca em texto claro no SQLite).
                  </p>

                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="ra-user" className="block text-[11px] text-ink-secondary">
                        Usuário RetroAchievements
                      </label>
                      <input
                        id="ra-user"
                        type="text"
                        value={raUserInput}
                        onChange={(e) => setRaUserInput(e.target.value)}
                        placeholder={overview?.retroachievements.username ?? 'Seu usuário RA'}
                        className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary"
                      />
                    </div>
                    <div>
                      <label htmlFor="ra-key" className="block text-[11px] text-ink-secondary">
                        Web API Key
                      </label>
                      <input
                        id="ra-key"
                        type="password"
                        value={raKeyInput}
                        onChange={(e) => setRaKeyInput(e.target.value)}
                        placeholder="Cole sua Web API Key (retroachievements.org/settings)"
                        className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary"
                      />
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={saveRaMutation.isPending}
                      onClick={() => saveRaMutation.mutate()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Salvar credenciais
                    </button>
                    <button
                      type="button"
                      disabled={!overview?.retroachievements.configured || syncRaMutation.isPending}
                      onClick={() => syncRaMutation.mutate()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3.5 py-2 text-xs font-medium text-ink-primary hover:border-[#F5B749] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${syncRaMutation.isPending ? 'animate-spin' : ''}`}
                      />
                      Sincronizar RetroAchievements
                    </button>
                    {overview?.retroachievements.configured && (
                      <button
                        type="button"
                        onClick={() => deleteRaMutation.mutate()}
                        className="rounded-lg border border-subtle-border px-3 py-2 text-xs text-[#F05D6C] hover:border-[#F05D6C]"
                      >
                        Remover chave
                      </button>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-subtle-border bg-surface p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                      <ShieldCheck className="h-4 w-4 text-[#38BDF8]" />
                      Troféus Locais de Emuladores (shadPS4 / RPCS3)
                    </h2>
                  </div>
                  <p className="mt-1.5 text-xs text-ink-secondary">
                    Lê somente leitura os arquivos locais{' '}
                    <code className="text-ink-primary/85">TROP.XML</code> e{' '}
                    <code className="text-ink-primary/85">TROPCONF.SFM</code> do shadPS4 e RPCS3,
                    exibidos na aba Conquistas com o selo{' '}
                    <strong className="text-[#BAE6FD]">Emulador (Local)</strong>.
                  </p>
                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={syncLocalTrophiesMutation.isPending}
                      onClick={() => syncLocalTrophiesMutation.mutate()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-3.5 py-2 text-xs font-semibold text-[#BAE6FD] hover:bg-[#38BDF8]/20 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${syncLocalTrophiesMutation.isPending ? 'animate-spin' : ''}`}
                      />
                      Importar troféus locais agora
                    </button>
                    <Link to="/achievements" className="text-xs text-accent hover:underline">
                      Ver na Central de Conquistas →
                    </Link>
                  </div>
                </div>
              </section>

              {/* Local Save & Memory Card Backups */}
              <section className="space-y-4">
                <div className="rounded-xl border border-subtle-border bg-surface p-5">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                    <Archive className="h-4 w-4 text-[#2FD187]" />
                    Backup Local de Saves & Memory Cards
                  </h2>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Crie snapshots locais (ou direto na sua pasta OneDrive/Google Drive) sem
                    precisar de assinatura paga.
                  </p>

                  <div className="mt-4 space-y-2.5">
                    {(overview?.save_targets.length ?? 0) === 0 ? (
                      <div className="rounded-lg border border-subtle-border bg-canvas p-4 text-xs text-ink-secondary">
                        Nenhuma pasta de saves/Memory Cards detectada ainda.
                      </div>
                    ) : (
                      overview?.save_targets.map((target) => (
                        <div
                          key={target.source_id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-subtle-border bg-canvas p-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-ink-primary">
                              {target.source_label}
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[10px] text-ink-secondary">
                              {target.source_path}
                            </div>
                            <div className="mt-1 text-[11px] tabular-nums text-ink-secondary">
                              {target.file_count} arquivo(s) · {formatBytes(target.size_bytes)}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={backupSaveMutation.isPending}
                              onClick={() =>
                                backupSaveMutation.mutate({ sourceId: target.source_id })
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-[#2FD187]/15 px-2.5 py-1.5 text-[11px] font-semibold text-[#2FD187] hover:bg-[#2FD187]/25"
                            >
                              <HardDrive className="h-3 w-3" />
                              Backup local
                            </button>
                            <button
                              type="button"
                              disabled={backupSaveMutation.isPending}
                              onClick={() => void handleBackupToCustomFolder(target.source_id)}
                              className="rounded-lg border border-subtle-border bg-elevated px-2.5 py-1.5 text-[11px] text-ink-primary/85 hover:border-accent"
                              title="Escolher pasta destino (ex.: OneDrive/Drive)"
                            >
                              Escolher pasta...
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {(overview?.recent_backups.length ?? 0) > 0 && (
                    <div className="mt-5 border-t border-subtle-border pt-4">
                      <h3 className="text-xs font-semibold text-ink-primary/85">
                        Backups recentes ({overview?.recent_backups.length})
                      </h3>
                      <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto pr-1">
                        {overview?.recent_backups.map((b) => (
                          <div
                            key={b.id}
                            className="rounded-lg border border-subtle-border bg-canvas px-3 py-2 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-ink-primary">{b.source_label}</span>
                              <span className="tabular-nums text-ink-secondary">
                                {b.file_count} arqs · {formatBytes(b.size_bytes)}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[10px] text-ink-secondary">
                              {b.backup_path} · {formatDateTimePtBr(b.created_at)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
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
