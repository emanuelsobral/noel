import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Compass,
  Cpu,
  FolderOpen,
  FolderPlus,
  Gamepad2,
  HardDrive,
  KeyRound,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Trophy,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { ArtworkPickerModal } from '../components/ArtworkPickerModal';
import { GameGrid } from '../components/GameGrid';
import { formatBytes, formatDateTimePtBr } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { GameCardSummary, GameDetail, LibraryFilter } from '../types/ipc';

type ClassicsSubTab = 'library' | 'emulators' | 'recomps' | 'saves_achievements';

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

export function ClassicsPage() {
  const queryClient = useQueryClient();
  const viewMode = useUiStore((s) => s.viewMode);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);

  const [activeTab, setActiveTab] = useState<ClassicsSubTab>('library');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [artworkTargetGame, setArtworkTargetGame] = useState<GameDetail | null>(null);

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

  const gamewaveQuery = useQuery({
    queryKey: ['gamewave-catalog'],
    queryFn: () => nexusApi.getGameWaveCatalog(),
    enabled: activeTab === 'recomps',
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
  const detectedCount = emulators.filter((e) => e.is_detected).length;
  const classicsGames = classicsGamesQuery.data ?? [];
  const installedRecomps = useMemo(
    () => (gamewaveQuery.data?.ports ?? []).filter((p) => p.installed),
    [gamewaveQuery.data],
  );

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
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B3D] bg-[#0D1017] px-6 py-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              className="text-xl font-semibold tracking-tight text-[#EEF2FA]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Classics & Emuladores
            </h1>
            <span className="rounded border border-[#4C82FF]/35 bg-[#4C82FF]/15 px-2 py-0.5 text-[11px] font-medium text-[#CFE0FF]">
              {detectedCount} emulador(es) detectado(s)
            </span>
            <span className="rounded border border-[#232B3D] bg-[#11151E] px-2 py-0.5 text-[11px] text-[#94A0B8]">
              {classicsGames.length} clássico(s) indexado(s)
            </span>
          </div>
          <p className="mt-1 text-xs text-[#94A0B8]">
            Gerencie seus emuladores locais, pastas de ROMs próprias, portes recompilados, backups
            locais de Memory Cards/saves, RetroAchievements e troféus locais (shadPS4/RPCS3).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={scanRomsMutation.isPending}
            onClick={() => scanRomsMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${scanRomsMutation.isPending ? 'animate-spin' : ''}`}
            />
            Escanear ROMs
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-[#232B3D] bg-[#0B0E15] px-6 py-2.5">
        {(
          [
            { id: 'library', label: 'Biblioteca & Pastas de ROMs', icon: Gamepad2 },
            {
              id: 'emulators',
              label: `Emuladores (${detectedCount}/${emulators.length})`,
              icon: Cpu,
            },
            { id: 'recomps', label: 'Recomps (Portes Nativos)', icon: Compass },
            { id: 'saves_achievements', label: 'Saves, Memory Cards & Troféus', icon: Trophy },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === id
                ? 'border-[#4C82FF] bg-[#4C82FF]/15 text-[#EEF2FA]'
                : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:border-[#3A4868] hover:text-[#EEF2FA]'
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
          className="border-b border-[#4C82FF]/30 bg-[#131C30] px-6 py-2.5 text-xs text-[#CFE0FF]"
        >
          {statusMessage}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-6">
        {activeTab === 'library' && (
          <div className="space-y-6">
            <section className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
                <FolderPlus className="h-4 w-4 text-[#4C82FF]" />
                Adicionar pasta local de ROMs / ISOs
              </h2>
              <p className="mt-1 text-xs text-[#94A0B8]">
                O NEXUS apenas indexa seus arquivos locais — nunca baixa ROMs nem BIOS.
              </p>

              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-12">
                <div className="md:col-span-3">
                  <label htmlFor="classics-system" className="block text-[11px] text-[#94A0B8]">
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
                    className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA]"
                  >
                    {SYSTEM_PRESETS.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-3">
                  <label htmlFor="classics-emu" className="block text-[11px] text-[#94A0B8]">
                    Emulador
                  </label>
                  <select
                    id="classics-emu"
                    value={selectedEmulator}
                    onChange={(e) => setSelectedEmulator(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA]"
                  >
                    {emulators.map((emu) => (
                      <option key={emu.id} value={emu.id}>
                        {emu.display_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4">
                  <label htmlFor="classics-folder" className="block text-[11px] text-[#94A0B8]">
                    Pasta local das ROMs
                  </label>
                  <div className="mt-1 flex gap-1.5">
                    <input
                      id="classics-folder"
                      type="text"
                      value={romFolderInput}
                      onChange={(e) => setRomFolderInput(e.target.value)}
                      placeholder="Ex.: D:\ROMs\GameCube"
                      className="min-w-0 flex-1 rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA] placeholder:text-[#5B6780]"
                    />
                    <button
                      type="button"
                      onClick={() => void handlePickRomFolder()}
                      className="rounded-lg border border-[#232B3D] bg-[#181E2B] px-2.5 py-2 text-xs text-[#EEF2FA] hover:border-[#4C82FF]"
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
                    className="w-full rounded-lg bg-[#4C82FF] px-3 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
                  >
                    Adicionar pasta
                  </button>
                </div>
              </div>

              {(overview?.rom_folders.length ?? 0) > 0 && (
                <div className="mt-4 space-y-2 border-t border-[#232B3D] pt-4">
                  <div className="text-xs font-medium text-[#CBD5E8]">
                    Pastas monitoradas ({overview?.rom_folders.length})
                  </div>
                  {overview?.rom_folders.map((rf) => (
                    <div
                      key={rf.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#232B3D] bg-[#0D1017] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-[#EEF2FA]">{rf.system_name}</span>
                        <span className="mx-1.5 text-[#6E7C99]">·</span>
                        <span className="text-[#4C82FF]">{rf.emulator_name}</span>
                        <div className="truncate font-mono text-[11px] text-[#94A0B8]">
                          {rf.folder_path}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeRomFolderMutation.mutate(rf.id)}
                        className="inline-flex items-center gap-1 rounded border border-[#232B3D] px-2 py-1 text-[11px] text-[#F05D6C] hover:border-[#F05D6C]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Remover
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h2 className="mb-3 text-sm font-semibold text-[#EEF2FA]">
                Biblioteca Clássica ({classicsGames.length})
              </h2>
              {classicsGames.length === 0 ? (
                <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-10 text-center text-xs text-[#94A0B8]">
                  Nenhum jogo clássico indexado ainda. Adicione uma pasta de ROMs acima ou
                  sincronize sua conta RetroAchievements na aba{' '}
                  <strong>Saves, Memory Cards & Troféus</strong>.
                </div>
              ) : (
                <div className="h-[520px] rounded-xl border border-[#232B3D] bg-[#0D1017]">
                  <GameGrid
                    games={classicsGames}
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
        )}

        {activeTab === 'emulators' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {emulators.map((emu) => (
              <div
                key={emu.id}
                className="flex flex-col justify-between rounded-xl border border-[#232B3D] bg-[#11151E] p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[#EEF2FA]">{emu.display_name}</h2>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                        emu.is_detected
                          ? 'bg-[#2FD187]/15 text-[#2FD187]'
                          : 'bg-[#181E2B] text-[#6E7C99]'
                      }`}
                    >
                      {emu.is_detected ? 'Detectado neste PC' : 'Não configurado'}
                    </span>
                  </div>
                  <div className="mt-1.5 text-xs text-[#94A0B8]">
                    Sistemas: {emu.supported_systems.join(', ')}
                  </div>
                  <div className="mt-3 space-y-1 text-[11px]">
                    <div className="truncate font-mono text-[#CBD5E8]">
                      <span className="text-[#6E7C99]">Executável: </span>
                      {emu.exe_path ?? 'Não definido (selecione o .exe)'}
                    </div>
                    {emu.user_data_dir && (
                      <div className="truncate font-mono text-[#94A0B8]">
                        <span className="text-[#6E7C99]">Dados/Saves: </span>
                        {emu.user_data_dir}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#232B3D] pt-3">
                  <button
                    type="button"
                    onClick={() => void handlePickEmulatorExe(emu.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-1.5 text-xs font-medium text-[#EEF2FA] hover:border-[#4C82FF]"
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    {emu.exe_path ? 'Alterar .exe' : 'Selecionar .exe'}
                  </button>
                  {emu.exe_path && (
                    <button
                      type="button"
                      disabled={launchEmuMutation.isPending}
                      onClick={() => launchEmuMutation.mutate(emu.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B71EE]"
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

        {activeTab === 'recomps' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
              <div>
                <h2 className="text-sm font-semibold text-[#EEF2FA]">
                  Portes Nativos Recompilados (Recomps)
                </h2>
                <p className="mt-1 text-xs text-[#94A0B8]">
                  Clássicos recompilados nativamente para PC (integrados automaticamente com sua
                  instalação local do GameWave).
                </p>
              </div>
              <Link
                to="/gamewave"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-2 text-xs font-medium text-[#EEF2FA] hover:border-[#4C82FF]"
              >
                <Compass className="h-3.5 w-3.5" />
                Explorar catálogo completo no GameWave
              </Link>
            </div>

            {installedRecomps.length === 0 ? (
              <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-8 text-center text-xs text-[#94A0B8]">
                Nenhum port recompilado instalado detectado no momento.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {installedRecomps.map((port) => (
                  <div
                    key={port.id}
                    className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[#EEF2FA]">{port.name}</h3>
                        <p className="mt-0.5 text-[11px] text-[#94A0B8]">
                          {port.source_platform ?? 'Port Nativo PC'} · Instalado
                        </p>
                      </div>
                      <span className="rounded bg-[#2FD187]/15 px-2 py-0.5 text-[10px] font-medium text-[#2FD187]">
                        Recomp
                      </span>
                    </div>
                    {port.install_path && (
                      <div className="mt-2 truncate font-mono text-[10px] text-[#6E7C99]">
                        {port.install_path}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'saves_achievements' && (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            {/* RetroAchievements + Local Emulator Trophies */}
            <section className="space-y-5">
              <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
                    <Trophy className="h-4 w-4 text-[#F5B749]" />
                    RetroAchievements (API Oficial · Opt-in)
                  </h2>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      overview?.retroachievements.configured
                        ? 'bg-[#2FD187]/15 text-[#2FD187]'
                        : 'bg-[#181E2B] text-[#94A0B8]'
                    }`}
                  >
                    {overview?.retroachievements.configured
                      ? `Conectado (${overview.retroachievements.username})`
                      : 'Não configurado'}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-[#94A0B8]">
                  Sua Web API Key é armazenada exclusivamente no{' '}
                  <strong className="text-[#CBD5E8]">Windows Credential Manager</strong> (nunca em
                  texto claro no SQLite).
                </p>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="ra-user" className="block text-[11px] text-[#94A0B8]">
                      Usuário RetroAchievements
                    </label>
                    <input
                      id="ra-user"
                      type="text"
                      value={raUserInput}
                      onChange={(e) => setRaUserInput(e.target.value)}
                      placeholder={overview?.retroachievements.username ?? 'Seu usuário RA'}
                      className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA]"
                    />
                  </div>
                  <div>
                    <label htmlFor="ra-key" className="block text-[11px] text-[#94A0B8]">
                      Web API Key
                    </label>
                    <input
                      id="ra-key"
                      type="password"
                      value={raKeyInput}
                      onChange={(e) => setRaKeyInput(e.target.value)}
                      placeholder="Cole sua Web API Key (retroachievements.org/settings)"
                      className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA]"
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={saveRaMutation.isPending}
                    onClick={() => saveRaMutation.mutate()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Salvar credenciais
                  </button>
                  <button
                    type="button"
                    disabled={!overview?.retroachievements.configured || syncRaMutation.isPending}
                    onClick={() => syncRaMutation.mutate()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3.5 py-2 text-xs font-medium text-[#EEF2FA] hover:border-[#F5B749] disabled:opacity-50"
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
                      className="rounded-lg border border-[#232B3D] px-3 py-2 text-xs text-[#F05D6C] hover:border-[#F05D6C]"
                    >
                      Remover chave
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
                    <ShieldCheck className="h-4 w-4 text-[#38BDF8]" />
                    Troféus Locais de Emuladores (shadPS4 / RPCS3)
                  </h2>
                </div>
                <p className="mt-1.5 text-xs text-[#94A0B8]">
                  Lê somente leitura os arquivos locais{' '}
                  <code className="text-[#CBD5E8]">TROP.XML</code> e{' '}
                  <code className="text-[#CBD5E8]">TROPCONF.SFM</code> do shadPS4 e RPCS3, exibidos
                  na aba Conquistas com o selo{' '}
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
                  <Link to="/achievements" className="text-xs text-[#4C82FF] hover:underline">
                    Ver na Central de Conquistas →
                  </Link>
                </div>
              </div>
            </section>

            {/* Local Save & Memory Card Backups */}
            <section className="space-y-4">
              <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
                  <Archive className="h-4 w-4 text-[#2FD187]" />
                  Backup Local de Saves & Memory Cards
                </h2>
                <p className="mt-1 text-xs text-[#94A0B8]">
                  Crie snapshots locais (ou direto na sua pasta OneDrive/Google Drive) sem precisar
                  de assinatura paga.
                </p>

                <div className="mt-4 space-y-2.5">
                  {(overview?.save_targets.length ?? 0) === 0 ? (
                    <div className="rounded-lg border border-[#232B3D] bg-[#0D1017] p-4 text-xs text-[#94A0B8]">
                      Nenhuma pasta de saves/Memory Cards detectada ainda.
                    </div>
                  ) : (
                    overview?.save_targets.map((target) => (
                      <div
                        key={target.source_id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#232B3D] bg-[#0D1017] p-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-[#EEF2FA]">{target.source_label}</div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-[#6E7C99]">
                            {target.source_path}
                          </div>
                          <div className="mt-1 text-[11px] tabular-nums text-[#94A0B8]">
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
                            className="rounded-lg border border-[#232B3D] bg-[#181E2B] px-2.5 py-1.5 text-[11px] text-[#CBD5E8] hover:border-[#4C82FF]"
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
                  <div className="mt-5 border-t border-[#232B3D] pt-4">
                    <h3 className="text-xs font-semibold text-[#CBD5E8]">
                      Backups recentes ({overview?.recent_backups.length})
                    </h3>
                    <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto pr-1">
                      {overview?.recent_backups.map((b) => (
                        <div
                          key={b.id}
                          className="rounded-lg border border-[#232B3D] bg-[#0D1017] px-3 py-2 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[#EEF2FA]">{b.source_label}</span>
                            <span className="tabular-nums text-[#94A0B8]">
                              {b.file_count} arqs · {formatBytes(b.size_bytes)}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-[#6E7C99]">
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
