import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Disc3,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  FolderSync,
  Globe,
  HardDrive,
  ImageIcon,
  ListMusic,
  Package,
  Pencil,
  Play,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Star,
  Trash2,
  Unlink,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { ArtworkPickerModal } from '../components/ArtworkPickerModal';
import { GameAchievementsCard } from '../components/GameAchievementsCard';
import { GameArtwork } from '../components/GameArtwork';
import { RemoveRecompModal } from '../components/RemoveRecompModal';
import {
  BACKLOG_LABELS,
  formatBytes,
  formatDateTimePtBr,
  formatPlaytime,
  INSTALL_STATE_LABELS,
  providerDisplayName,
} from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { BacklogStatus } from '../types/ipc';

interface BattleNetFlavorItem {
  code: string;
  edition_name: string;
  folder?: string | null;
  version?: string | null;
  branch?: string | null;
  region?: string | null;
  language?: string | null;
  executable?: string | null;
}

interface BattleNetMetadata {
  family?: string;
  launch_code?: string;
  flavors?: BattleNetFlavorItem[];
}

function BattleNetDetailsCard({ meta }: { meta: BattleNetMetadata }) {
  const flavors = meta.flavors ?? [];
  if (flavors.length === 0) return null;

  return (
    <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-[#EEF2FA]">
            Edições e Flavors Battle.net ({flavors.length})
          </h2>
          {meta.launch_code && (
            <span className="rounded border border-[#4C82FF]/40 bg-[#4C82FF]/10 px-2 py-0.5 text-[10px] font-medium text-[#CFE0FF]">
              battlenet://{meta.launch_code}
            </span>
          )}
        </div>
        <span className="text-[11px] text-[#6E7C99]">product.db · .build.info · .flavor.info</span>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
        {flavors.map((fl) => (
          <div
            key={fl.code}
            className="rounded-lg border border-[#232B3D] bg-[#0D1017] p-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#EEF2FA]">{fl.edition_name}</span>
              <span className="rounded border border-[#4C82FF]/35 bg-[#4C82FF]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#CFE0FF]">
                {fl.code}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#94A0B8]">
              {fl.version && (
                <span className="tabular-nums">
                  Versão: <strong className="text-[#CBD5E8]">{fl.version}</strong>
                </span>
              )}
              {fl.branch && (
                <span>
                  Branch: <strong className="text-[#CBD5E8]">{fl.branch.toUpperCase()}</strong>
                </span>
              )}
              {fl.language && (
                <span>
                  Idioma: <strong className="text-[#CBD5E8]">{fl.language}</strong>
                </span>
              )}
              {fl.executable && <span className="font-mono text-[#6E7C99]">{fl.executable}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface HytaleMetadata {
  patchline?: string;
  saves_count?: number;
  save_names?: string[];
  saves_size_bytes?: number;
  mods_count?: number;
  mod_names?: string[];
  mods_size_bytes?: number;
  user_data_dir?: string;
}

function HytaleDetailsCard({ meta }: { meta: HytaleMetadata }) {
  const [modSearch, setModSearch] = useState('');
  const [showAllMods, setShowAllMods] = useState(false);

  const saves = meta.save_names ?? [];
  const mods = meta.mod_names ?? [];
  const savesCount = meta.saves_count ?? saves.length;
  const modsCount = meta.mods_count ?? mods.length;

  const filteredMods = useMemo(() => {
    const q = modSearch.trim().toLowerCase();
    if (!q) return mods;
    return mods.filter((m) => m.toLowerCase().includes(q));
  }, [mods, modSearch]);

  const visibleMods = showAllMods || modSearch.trim() ? filteredMods : filteredMods.slice(0, 12);

  return (
    <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-[#EEF2FA]">Mundos salvos e Mods do Hytale</h2>
          {meta.patchline && (
            <span className="rounded border border-[#4C82FF]/40 bg-[#4C82FF]/10 px-2 py-0.5 text-[10px] font-medium text-[#CFE0FF]">
              Canal {meta.patchline}
            </span>
          )}
        </div>
        <span className="text-[11px] text-[#6E7C99]">Leitura somente leitura</span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-[#232B3D] bg-[#0D1017] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EEF2FA]">
              <Globe className="h-3.5 w-3.5 text-[#2FD187]" />
              Mundos salvos ({savesCount})
            </span>
            {typeof meta.saves_size_bytes === 'number' && meta.saves_size_bytes > 0 && (
              <span className="tabular-nums text-[11px] text-[#94A0B8]">
                {formatBytes(meta.saves_size_bytes)}
              </span>
            )}
          </div>

          {saves.length === 0 ? (
            <p className="mt-2 text-xs text-[#6E7C99]">
              Nenhum mundo detectado em UserData\\Saves.
            </p>
          ) : (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {saves.map((world) => (
                <span
                  key={world}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#2FD187]/30 bg-[#2FD187]/10 px-2.5 py-1 text-xs font-medium text-[#BCEFD6]"
                >
                  {world}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg border border-[#232B3D] bg-[#0D1017] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EEF2FA]">
              <Package className="h-3.5 w-3.5 text-[#4C82FF]" />
              Mods instalados ({modsCount})
            </span>
            {typeof meta.mods_size_bytes === 'number' && meta.mods_size_bytes > 0 && (
              <span className="tabular-nums text-[11px] text-[#94A0B8]">
                {formatBytes(meta.mods_size_bytes)}
              </span>
            )}
          </div>

          {mods.length > 8 && (
            <div className="relative mt-2.5">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[#6E7C99]" />
              <input
                type="search"
                value={modSearch}
                onChange={(e) => setModSearch(e.target.value)}
                placeholder="Filtrar mods..."
                aria-label="Filtrar mods do Hytale"
                className="w-full rounded-md border border-[#232B3D] bg-[#11151E] py-1 pl-7 pr-2.5 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
              />
            </div>
          )}

          {mods.length === 0 ? (
            <p className="mt-2 text-xs text-[#6E7C99]">Nenhum mod detectado em UserData\\Mods.</p>
          ) : (
            <>
              <ul className="mt-2.5 max-h-56 space-y-1 overflow-y-auto pr-1 text-xs text-[#CBD5E8]">
                {visibleMods.map((modName) => (
                  <li
                    key={modName}
                    title={modName}
                    className="truncate rounded border border-[#232B3D]/60 bg-[#11151E] px-2.5 py-1 text-[11px]"
                  >
                    {modName}
                  </li>
                ))}
              </ul>
              {filteredMods.length > 12 && !modSearch.trim() && (
                <button
                  type="button"
                  onClick={() => setShowAllMods((v) => !v)}
                  className="mt-2 text-[11px] font-medium text-[#7AA2FF] hover:underline"
                >
                  {showAllMods ? 'Mostrar menos' : `Ver todos os ${filteredMods.length} mods`}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {meta.user_data_dir && (
        <p className="mt-3 truncate text-[11px] text-[#6E7C99]">
          Pasta UserData: <span className="font-mono text-[#94A0B8]">{meta.user_data_dir}</span>
        </p>
      )}
    </div>
  );
}

interface HorizonMetadata {
  version?: string;
  channel?: string;
  minecraft_dir?: string;
  installed_versions?: string[];
  saves_count?: number;
  save_names?: string[];
  saves_size_bytes?: number;
  mods_count?: number;
  mod_names?: string[];
  mods_size_bytes?: number;
  resourcepacks_count?: number;
  resourcepack_names?: string[];
  resourcepacks_size_bytes?: number;
  shaderpacks_count?: number;
  shaderpack_names?: string[];
  shaderpacks_size_bytes?: number;
}

function HorizonDetailsCard({ meta }: { meta: HorizonMetadata }) {
  const [packSearch, setPackSearch] = useState('');
  const [showAllPacks, setShowAllPacks] = useState(false);

  const saves = meta.save_names ?? [];
  const mods = meta.mod_names ?? [];
  const resourcepacks = meta.resourcepack_names ?? [];
  const shaderpacks = meta.shaderpack_names ?? [];

  const filteredPacks = useMemo(() => {
    const q = packSearch.trim().toLowerCase();
    if (!q) return resourcepacks;
    return resourcepacks.filter((p) => p.toLowerCase().includes(q));
  }, [resourcepacks, packSearch]);

  const visiblePacks =
    showAllPacks || packSearch.trim() ? filteredPacks : filteredPacks.slice(0, 10);

  return (
    <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-[#EEF2FA]">
            Mundos, Mods e Pacotes do Horizon (Minecraft)
          </h2>
          {meta.channel && (
            <span className="rounded border border-[#4C82FF]/40 bg-[#4C82FF]/10 px-2 py-0.5 text-[10px] font-medium text-[#CFE0FF]">
              Canal {meta.channel}
            </span>
          )}
          {meta.version && (
            <span className="rounded border border-[#232B3D] bg-[#0D1017] px-2 py-0.5 font-mono text-[10px] text-[#94A0B8]">
              {meta.version}
            </span>
          )}
        </div>
        <span className="text-[11px] text-[#6E7C99]">Leitura somente leitura</span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-[#232B3D] bg-[#0D1017] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EEF2FA]">
              <Globe className="h-3.5 w-3.5 text-[#2FD187]" />
              Mundos salvos ({meta.saves_count ?? saves.length})
            </span>
            {typeof meta.saves_size_bytes === 'number' && meta.saves_size_bytes > 0 && (
              <span className="tabular-nums text-[11px] text-[#94A0B8]">
                {formatBytes(meta.saves_size_bytes)}
              </span>
            )}
          </div>
          {saves.length === 0 ? (
            <p className="mt-2 text-xs text-[#6E7C99]">Nenhum mundo encontrado em saves.</p>
          ) : (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {saves.map((w) => (
                <span
                  key={w}
                  className="inline-flex items-center rounded-md border border-[#2FD187]/30 bg-[#2FD187]/10 px-2.5 py-1 text-xs font-medium text-[#BCEFD6]"
                >
                  {w}
                </span>
              ))}
            </div>
          )}

          <div className="mt-4 border-t border-[#232B3D]/60 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EEF2FA]">
                <Package className="h-3.5 w-3.5 text-[#4C82FF]" />
                Mods ({meta.mods_count ?? mods.length})
              </span>
              {typeof meta.mods_size_bytes === 'number' && meta.mods_size_bytes > 0 && (
                <span className="tabular-nums text-[11px] text-[#94A0B8]">
                  {formatBytes(meta.mods_size_bytes)}
                </span>
              )}
            </div>
            {mods.length === 0 ? (
              <p className="mt-1.5 text-xs text-[#6E7C99]">Nenhum mod instalado.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-[11px] text-[#CBD5E8]">
                {mods.map((m) => (
                  <li
                    key={m}
                    title={m}
                    className="truncate rounded border border-[#232B3D]/60 bg-[#11151E] px-2.5 py-1"
                  >
                    {m}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-4 border-t border-[#232B3D]/60 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#EEF2FA]">
                Shaders ({meta.shaderpacks_count ?? shaderpacks.length})
              </span>
              {typeof meta.shaderpacks_size_bytes === 'number' &&
                meta.shaderpacks_size_bytes > 0 && (
                  <span className="tabular-nums text-[11px] text-[#94A0B8]">
                    {formatBytes(meta.shaderpacks_size_bytes)}
                  </span>
                )}
            </div>
            {shaderpacks.length === 0 ? (
              <p className="mt-1.5 text-xs text-[#6E7C99]">Nenhum shader pack detectado.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-[11px] text-[#CBD5E8]">
                {shaderpacks.map((s) => (
                  <li
                    key={s}
                    title={s}
                    className="truncate rounded border border-[#232B3D]/60 bg-[#11151E] px-2.5 py-1"
                  >
                    {s}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[#232B3D] bg-[#0D1017] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#EEF2FA]">
              Resource Packs ({meta.resourcepacks_count ?? resourcepacks.length})
            </span>
            {typeof meta.resourcepacks_size_bytes === 'number' &&
              meta.resourcepacks_size_bytes > 0 && (
                <span className="tabular-nums text-[11px] text-[#94A0B8]">
                  {formatBytes(meta.resourcepacks_size_bytes)}
                </span>
              )}
          </div>

          {resourcepacks.length > 6 && (
            <div className="relative mt-2.5">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[#6E7C99]" />
              <input
                type="search"
                value={packSearch}
                onChange={(e) => setPackSearch(e.target.value)}
                placeholder="Filtrar resource packs..."
                aria-label="Filtrar resource packs do Horizon"
                className="w-full rounded-md border border-[#232B3D] bg-[#11151E] py-1 pl-7 pr-2.5 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
              />
            </div>
          )}

          {resourcepacks.length === 0 ? (
            <p className="mt-2 text-xs text-[#6E7C99]">Nenhum resource pack detectado.</p>
          ) : (
            <>
              <ul className="mt-2.5 max-h-64 space-y-1 overflow-y-auto pr-1 text-[11px] text-[#CBD5E8]">
                {visiblePacks.map((rp) => (
                  <li
                    key={rp}
                    title={rp}
                    className="truncate rounded border border-[#232B3D]/60 bg-[#11151E] px-2.5 py-1"
                  >
                    {rp}
                  </li>
                ))}
              </ul>
              {filteredPacks.length > 10 && !packSearch.trim() && (
                <button
                  type="button"
                  onClick={() => setShowAllPacks((v) => !v)}
                  className="mt-2 text-[11px] font-medium text-[#7AA2FF] hover:underline"
                >
                  {showAllPacks
                    ? 'Mostrar menos'
                    : `Ver todos os ${filteredPacks.length} resource packs`}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {meta.minecraft_dir && (
        <p className="mt-3 truncate text-[11px] text-[#6E7C99]">
          Pasta Minecraft: <span className="font-mono text-[#94A0B8]">{meta.minecraft_dir}</span>
        </p>
      )}
    </div>
  );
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

export function GameDetailPage() {
  const { gameId } = useParams<{ gameId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);
  const openEditManualGame = useUiStore((s) => s.openEditManualGame);

  const detailQuery = useQuery({
    queryKey: ['game-detail', gameId],
    queryFn: () => nexusApi.getGameDetail(gameId ?? ''),
    enabled: Boolean(gameId),
  });

  const [notesDraft, setNotesDraft] = useState('');
  const [notesSaved, setNotesSaved] = useState(false);
  const [artworkModalOpen, setArtworkModalOpen] = useState(false);
  const [confirmDeleteManual, setConfirmDeleteManual] = useState(false);
  const [confirmRemoveRecomp, setConfirmRemoveRecomp] = useState(false);
  const [confirmUninstallProvider, setConfirmUninstallProvider] = useState<string | null>(null);
  const [recompFeedback, setRecompFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (detailQuery.data) {
      setNotesDraft(detailQuery.data.personal_notes ?? '');
    }
  }, [detailQuery.data]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['game-detail', gameId] });
    void queryClient.invalidateQueries({ queryKey: ['games'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const updateMutation = useMutation({
    mutationFn: (patch: Parameters<typeof nexusApi.updateGameUserData>[1]) =>
      nexusApi.updateGameUserData(gameId ?? '', patch),
    onSuccess: invalidateAll,
  });

  const launchMutation = useMutation({
    mutationFn: (installationId?: string) => nexusApi.launchGame(gameId ?? '', installationId),
    onSuccess: (event) => {
      setLaunchStatus(event);
      invalidateAll();
    },
    onError: (err) => {
      setLaunchStatus({
        game_id: gameId ?? '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const launchDiscMutation = useMutation({
    mutationFn: ({
      discNumber,
      useM3u = false,
    }: {
      discNumber?: number | null;
      useM3u?: boolean;
    }) => nexusApi.launchClassicDisc(gameId ?? '', discNumber ?? null, useM3u),
    onSuccess: (event) => {
      setLaunchStatus(event);
      invalidateAll();
    },
    onError: (err) => {
      setLaunchStatus({
        game_id: gameId ?? '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const removeRecompMutation = useMutation({
    mutationFn: ({ deleteLocalHistory }: { deleteLocalHistory: boolean }) =>
      nexusApi.removeRecompFromLauncher(gameId ?? '', deleteLocalHistory),
    onSuccess: () => {
      setConfirmRemoveRecomp(false);
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      void queryClient.invalidateQueries({ queryKey: ['storage'] });
      void queryClient.invalidateQueries({ queryKey: ['gamer-statistics'] });
      void queryClient.invalidateQueries({ queryKey: ['achievements-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['reimport-exclusions'] });
      navigate('/recomps');
    },
    onError: (err) => {
      setRecompFeedback(err instanceof Error ? err.message : String(err));
    },
  });

  const installMutation = useMutation({
    mutationFn: (providerId: string) => nexusApi.requestInstallGame(gameId ?? '', providerId),
    onSuccess: (_uri, providerId) => {
      setLaunchStatus({
        game_id: gameId ?? '',
        installation_id: '',
        state: 'launching_client',
        message: `Solicitação de instalação enviada para ${providerDisplayName(providerId)}.`,
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
    onError: (err) => {
      setLaunchStatus({
        game_id: gameId ?? '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const uninstallMutation = useMutation({
    mutationFn: (providerId: string) => nexusApi.requestUninstallGame(gameId ?? '', providerId),
    onSuccess: (_uri, providerId) => {
      setConfirmUninstallProvider(null);
      setLaunchStatus({
        game_id: gameId ?? '',
        installation_id: '',
        state: 'launching_client',
        message: `Fluxo oficial de desinstalação aberto no ${providerDisplayName(providerId)}.`,
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
    onError: (err) => {
      setConfirmUninstallProvider(null);
      setLaunchStatus({
        game_id: gameId ?? '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const setPreferredMutation = useMutation({
    mutationFn: ({
      providerId,
      installationId,
    }: {
      providerId: string;
      installationId?: string | null;
    }) => nexusApi.setPreferredPlatform(gameId ?? '', providerId, installationId),
    onSuccess: invalidateAll,
  });

  const ungroupMutation = useMutation({
    mutationFn: (providerGameId: string) => nexusApi.ungroupProviderGame(providerGameId),
    onSuccess: () => {
      invalidateAll();
      setLaunchStatus({
        game_id: gameId ?? '',
        installation_id: '',
        state: 'ended',
        message: 'Plataforma desagrupada em um registro separado na biblioteca.',
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const deleteManualMutation = useMutation({
    mutationFn: () => nexusApi.deleteManualGame(gameId ?? ''),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      navigate('/library');
    },
  });

  const openFolderMutation = useMutation({
    mutationFn: (installationId?: string) =>
      nexusApi.openInstallationFolder(gameId ?? '', installationId),
    onError: (err) => {
      setLaunchStatus({
        game_id: gameId ?? '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  if (detailQuery.isLoading) {
    return (
      <div className="p-8">
        <div className="h-56 w-full animate-pulse rounded-xl bg-[#141925]" />
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="p-8">
        <button
          type="button"
          onClick={() => navigate('/library')}
          className="inline-flex items-center gap-1.5 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar à biblioteca
        </button>
        <p className="mt-4 text-sm text-[#F7A3AC]">
          Não foi possível carregar os detalhes deste jogo.
        </p>
      </div>
    );
  }

  const game = detailQuery.data;
  const primaryInstall =
    (game.preferred_installation_id
      ? game.installations.find(
          (i) => i.id === game.preferred_installation_id && i.install_state === 'installed',
        )
      : undefined) ??
    (game.preferred_provider_id
      ? game.installations.find(
          (i) => i.provider_id === game.preferred_provider_id && i.install_state === 'installed',
        )
      : undefined) ??
    game.installations.find((i) => i.install_state === 'installed') ??
    game.installations[0] ??
    null;

  const canLaunch = primaryInstall?.install_state === 'installed';
  const isRecompGame =
    game.provider_games.length > 0 &&
    game.provider_games.every(
      (pg) => pg.provider_id === 'recomps' || pg.provider_id === 'gamewave',
    );
  const discs = game.discs ?? [];
  const availableDiscs = discs.filter((d) => d.is_available);
  const lastPlayedDisc =
    game.last_played_disc_number != null
      ? discs.find((d) => d.disc_number === game.last_played_disc_number && d.is_available)
      : undefined;

  const handleRelocateRecompFolder = async () => {
    const newDir = await nexusApi.pickDirectory(
      `Selecionar nova pasta de instalação · ${game.canonical_title}`,
    );
    if (!newDir) return;
    try {
      const res = await nexusApi.relocateRecompInstallation(game.id, newDir, null);
      if (res.updated) {
        setRecompFeedback(res.message);
        invalidateAll();
        return;
      }
      if (res.needs_executable_selection) {
        setRecompFeedback(res.message);
        const pickedExe = await nexusApi.pickRecompExecutableFile();
        if (!pickedExe) return;
        const second = await nexusApi.relocateRecompInstallation(game.id, newDir, pickedExe);
        setRecompFeedback(second.message);
        if (second.updated) invalidateAll();
      }
    } catch (err) {
      setRecompFeedback(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLocateRecompExe = async () => {
    const pickedExe = await nexusApi.pickRecompExecutableFile();
    if (!pickedExe) return;
    const parentDir = pickedExe.replace(/[\\/][^\\/]+$/, '');
    try {
      const res = await nexusApi.relocateRecompInstallation(game.id, parentDir, pickedExe);
      setRecompFeedback(res.message);
      if (res.updated) invalidateAll();
    } catch (err) {
      setRecompFeedback(err instanceof Error ? err.message : String(err));
    }
  };

  const handleVerifyRecomp = async () => {
    try {
      const sum = await nexusApi.verifyRecompsInstallations();
      setRecompFeedback(
        `Verificação concluída: ${sum.available} disponível(is), ${sum.unavailable} ausente(s).`,
      );
      invalidateAll();
    } catch (err) {
      setRecompFeedback(err instanceof Error ? err.message : String(err));
    }
  };
  const hasFormerGamePass = game.provider_games.some(
    (pg) => pg.entitlement_type === 'former_subscription',
  );
  const ownedUninstalledProviders = game.provider_games.filter(
    (pg) =>
      pg.entitlement_type !== 'former_subscription' &&
      ['steam', 'gog', 'epic', 'ubisoft', 'ea', 'xbox'].includes(pg.provider_id),
  );
  const primaryUninstalledProvider = !canLaunch
    ? (ownedUninstalledProviders.find((pg) => pg.provider_id === game.preferred_provider_id) ??
      ownedUninstalledProviders[0] ??
      null)
    : null;

  const handleSaveNotes = () => {
    updateMutation.mutate(
      { personal_notes: notesDraft },
      {
        onSuccess: () => {
          setNotesSaved(true);
          window.setTimeout(() => setNotesSaved(false), 2000);
        },
      },
    );
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
      <div className="relative h-64 w-full overflow-hidden border-b border-[#232B3D] bg-[#11151E]">
        <GameArtwork
          gameId={game.id}
          title={game.canonical_title}
          providerId={game.preferred_provider_id}
          hasArtwork={Boolean(game.banner_cache_path)}
          artworkPath={game.banner_cache_path}
          kind="banner"
          forceAnimate
          className="opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090B10] via-[#090B10]/65 to-[#090B10]/30" />

        <div className="absolute left-6 top-5">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#090B10]/80 px-3 py-1.5 text-xs font-medium text-[#EEF2FA] backdrop-blur-sm hover:border-[#3A4868]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar
          </button>
        </div>

        <div className="absolute bottom-6 left-6 right-6 flex flex-wrap items-end justify-between gap-6">
          <div className="flex items-end gap-5">
            <div className="hidden h-36 w-24 shrink-0 overflow-hidden rounded-lg border border-[#232B3D] bg-[#141925] shadow-lg sm:block">
              <GameArtwork
                gameId={game.id}
                title={game.canonical_title}
                providerId={game.preferred_provider_id}
                hasArtwork={Boolean(game.cover_cache_path)}
                artworkPath={game.cover_cache_path}
                kind="cover"
                forceAnimate
              />
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A0B8]">
                {game.icon_cache_path && (
                  <div className="h-6 w-6 overflow-hidden rounded border border-[#232B3D] bg-[#0D1017] p-0.5">
                    <GameArtwork
                      gameId={game.id}
                      title={game.canonical_title}
                      providerId={game.preferred_provider_id}
                      hasArtwork={Boolean(game.icon_cache_path)}
                      artworkPath={game.icon_cache_path}
                      kind="icon"
                    />
                  </div>
                )}
                {game.provider_games.map((pg) => (
                  <span
                    key={pg.id}
                    className={`rounded border px-2 py-0.5 ${
                      pg.provider_id === game.preferred_provider_id
                        ? 'border-[#4C82FF]/60 bg-[#4C82FF]/15 text-[#EEF2FA]'
                        : 'border-[#232B3D] bg-[#11151E]/90 text-[#94A0B8]'
                    }`}
                  >
                    {providerDisplayName(pg.provider_id)}
                  </span>
                ))}
                <span
                  className={`rounded px-2 py-0.5 font-medium ${
                    canLaunch ? 'bg-[#2FD187]/15 text-[#2FD187]' : 'bg-[#F5B749]/15 text-[#F5B749]'
                  }`}
                >
                  {primaryInstall
                    ? INSTALL_STATE_LABELS[primaryInstall.install_state]
                    : 'Não instalado'}
                </span>
                {hasFormerGamePass && (
                  <span className="rounded border border-[#F5B749]/40 bg-[#F5B749]/15 px-2 py-0.5 text-[11px] font-medium text-[#F5B749]">
                    Jogado no Game Pass (não adquirido)
                  </span>
                )}
                {primaryInstall?.volume_root && (
                  <span className="inline-flex items-center gap-1 rounded border border-[#2FD187]/40 bg-[#2FD187]/10 px-2 py-0.5 font-semibold text-[#2FD187]">
                    <HardDrive className="h-3 w-3" />
                    Unidade {primaryInstall.volume_root.replace(/\\+$/, '')}
                  </span>
                )}
                {game.editions?.map((ed) => (
                  <span
                    key={ed.id}
                    className="rounded border border-[#4C82FF]/40 bg-[#4C82FF]/10 px-2 py-0.5 text-[11px] font-medium text-[#CFE0FF]"
                  >
                    {ed.edition_name}
                  </span>
                ))}
                {primaryInstall?.launcher_dependencies?.map((dep) => (
                  <span
                    key={dep.required_provider_id}
                    title={dep.notes ?? undefined}
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                      dep.client_detected
                        ? 'border-[#4C82FF]/40 bg-[#4C82FF]/10 text-[#CFE0FF]'
                        : 'border-[#F5B749]/40 bg-[#F5B749]/15 text-[#F5B749]'
                    }`}
                  >
                    Requer {dep.required_provider_name}
                    {dep.client_detected ? '' : ' (não detectado)'}
                  </span>
                ))}
              </div>
              {game.logo_cache_path ? (
                <div className="mt-2.5 h-16 max-w-md">
                  <GameArtwork
                    gameId={game.id}
                    title={game.canonical_title}
                    providerId={game.preferred_provider_id}
                    hasArtwork={Boolean(game.logo_cache_path)}
                    artworkPath={game.logo_cache_path}
                    kind="logo"
                    forceAnimate
                    className="object-left"
                  />
                </div>
              ) : (
                <h1
                  className="mt-2 text-3xl font-bold tracking-tight text-[#EEF2FA]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {game.canonical_title}
                </h1>
              )}
              <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-[#94A0B8]">
                <span className="tabular-nums">
                  Tempo jogado: {formatPlaytime(game.total_playtime_seconds)}
                </span>
                <span>Última execução: {formatDateTimePtBr(game.last_played_at)}</span>
                {primaryInstall?.size_bytes != null && (
                  <span className="tabular-nums">
                    Tamanho em disco: {formatBytes(primaryInstall.size_bytes)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canLaunch ? (
              <button
                type="button"
                disabled={launchMutation.isPending}
                onClick={() => launchMutation.mutate(primaryInstall?.id)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#4C82FF] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-45"
              >
                <Play className="h-4 w-4 fill-current" />
                Jogar ({providerDisplayName(primaryInstall?.provider_id ?? null)})
              </button>
            ) : primaryUninstalledProvider ? (
              <button
                type="button"
                disabled={installMutation.isPending}
                onClick={() => installMutation.mutate(primaryUninstalledProvider.provider_id)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#4C82FF] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-45"
              >
                <Download className="h-4 w-4" />
                {primaryUninstalledProvider.provider_id === 'steam'
                  ? 'Instalar na Steam'
                  : primaryUninstalledProvider.provider_id === 'gog'
                    ? 'Abrir no GOG Galaxy'
                    : `Instalar (${providerDisplayName(primaryUninstalledProvider.provider_id)})`}
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setArtworkModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3.5 py-2.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
            >
              <ImageIcon className="h-4 w-4 text-[#4C82FF]" />
              Personalizar artes
            </button>

            {primaryInstall && (
              <button
                type="button"
                onClick={() => openFolderMutation.mutate(primaryInstall.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3.5 py-2.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
              >
                <FolderOpen className="h-4 w-4" />
                Abrir pasta
              </button>
            )}

            {isRecompGame && (
              <>
                <button
                  type="button"
                  onClick={() => void handleRelocateRecompFolder()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3.5 py-2.5 text-xs font-medium text-[#EEF2FA] hover:border-[#4C82FF]"
                >
                  <FolderSync className="h-4 w-4 text-[#4C82FF]" />
                  Alterar pasta de instalação
                </button>
                <button
                  type="button"
                  onClick={() => void handleLocateRecompExe()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3.5 py-2.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
                >
                  <Settings2 className="h-4 w-4 text-[#94A0B8]" />
                  Localizar executável
                </button>
                <button
                  type="button"
                  onClick={() => void handleVerifyRecomp()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3.5 py-2.5 text-xs font-medium text-[#EEF2FA] hover:border-[#2FD187]"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-[#2FD187]" />
                  Verificar instalação
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRemoveRecomp(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F05D6C]/40 bg-[#261217] px-3.5 py-2.5 text-xs font-medium text-[#F7A3AC] hover:border-[#F05D6C]"
                >
                  <Trash2 className="h-3.5 w-3.5 text-[#F05D6C]" />
                  Remover do launcher
                </button>
              </>
            )}

            {game.is_manual_only && (
              <>
                <button
                  type="button"
                  onClick={() => openEditManualGame(game)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-2.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteManual(true)}
                  aria-label="Remover jogo manual da biblioteca"
                  className="rounded-lg border border-[#F05D6C]/40 bg-[#F05D6C]/10 p-2.5 text-[#F7A3AC] hover:bg-[#F05D6C]/20"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => updateMutation.mutate({ is_favorite: !game.is_favorite })}
              aria-label={game.is_favorite ? 'Remover dos favoritos' : 'Favoritar jogo'}
              className={`rounded-lg border p-2.5 ${
                game.is_favorite
                  ? 'border-[#F5B749]/60 bg-[#F5B749]/15 text-[#F5B749]'
                  : 'border-[#232B3D] bg-[#181E2B] text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              <Star className={`h-4 w-4 ${game.is_favorite ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => updateMutation.mutate({ is_hidden: !game.is_hidden })}
              title={game.is_hidden ? 'Exibir novamente na biblioteca' : 'Ocultar da biblioteca'}
              aria-label={game.is_hidden ? 'Mostrar jogo' : 'Ocultar jogo'}
              className="rounded-lg border border-[#232B3D] bg-[#181E2B] p-2.5 text-[#94A0B8] hover:text-[#EEF2FA]"
            >
              {game.is_hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-3">
        <section className="space-y-6 lg:col-span-2">
          {recompFeedback && (
            <div
              role="status"
              className="rounded-xl border border-[#4C82FF]/35 bg-[#131C30] px-4 py-3 text-xs text-[#CFE0FF]"
            >
              {recompFeedback}
            </div>
          )}

          {discs.length > 0 && (
            <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Disc3 className="h-4 w-4 text-[#4C82FF]" />
                  <h2 className="text-sm font-semibold text-[#EEF2FA]">
                    Discos do Jogo ({availableDiscs.length} de {discs.length} disponíveis)
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {lastPlayedDisc && (
                    <button
                      type="button"
                      disabled={launchDiscMutation.isPending}
                      onClick={() =>
                        launchDiscMutation.mutate({ discNumber: lastPlayedDisc.disc_number })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2FD187] px-3 py-1.5 text-xs font-semibold text-[#090B10] hover:bg-[#25BA76] disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Continuar (Disco {lastPlayedDisc.disc_number})
                    </button>
                  )}

                  {availableDiscs.length > 0 && (
                    <button
                      type="button"
                      disabled={launchDiscMutation.isPending}
                      onClick={() =>
                        launchDiscMutation.mutate({ discNumber: availableDiscs[0].disc_number })
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Iniciar Disco {availableDiscs[0].disc_number}
                    </button>
                  )}

                  {game.m3u_playlist_path && availableDiscs.length >= 2 && (
                    <button
                      type="button"
                      disabled={launchDiscMutation.isPending}
                      onClick={() => launchDiscMutation.mutate({ useM3u: true })}
                      title="Inicia usando a playlist M3U gerada pelo NEXUS para troca de disco no emulador"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#4C82FF]/45 bg-[#4C82FF]/15 px-3 py-1.5 text-xs font-medium text-[#CFE0FF] hover:bg-[#4C82FF]/25 disabled:opacity-50"
                    >
                      <ListMusic className="h-3.5 w-3.5" />
                      Iniciar via M3U
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-4 space-y-2">
                {discs.map((disc) => {
                  const isLast = game.last_played_disc_number === disc.disc_number;
                  return (
                    <div
                      key={disc.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs ${
                        disc.is_available
                          ? isLast
                            ? 'border-[#2FD187]/40 bg-[#10261D]/45'
                            : 'border-[#232B3D] bg-[#0D1017]'
                          : 'border-[#F05D6C]/35 bg-[#261217]/50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#EEF2FA]">{disc.disc_label}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              disc.is_available
                                ? 'bg-[#2FD187]/15 text-[#2FD187]'
                                : 'bg-[#F05D6C]/15 text-[#F7A3AC]'
                            }`}
                          >
                            {disc.is_available ? 'Disponível' : 'Ausente no disco'}
                          </span>
                          {isLast && (
                            <span className="rounded bg-[#4C82FF]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#CFE0FF]">
                              Último jogado
                            </span>
                          )}
                          {disc.size_bytes != null && disc.size_bytes > 0 && (
                            <span className="tabular-nums text-[11px] text-[#6E7C99]">
                              {formatBytes(disc.size_bytes)}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 truncate font-mono text-[11px] text-[#94A0B8]">
                          {disc.rom_path || 'Arquivo deste disco não encontrado na pasta de ROMs'}
                        </div>
                      </div>

                      {disc.is_available ? (
                        <button
                          type="button"
                          disabled={launchDiscMutation.isPending}
                          onClick={() =>
                            launchDiscMutation.mutate({ discNumber: disc.disc_number })
                          }
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-1.5 text-xs font-medium text-[#EEF2FA] hover:border-[#4C82FF]"
                        >
                          <Play className="h-3 w-3 fill-current text-[#4C82FF]" />
                          Iniciar Disco {disc.disc_number}
                        </button>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[#F7A3AC]">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Indisponível
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {(game.description ||
            game.developer ||
            game.publisher ||
            game.release_date ||
            game.genres.length > 0) && (
            <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
              <h2 className="text-sm font-semibold text-[#EEF2FA]">Sobre o jogo</h2>
              {game.description && (
                <p className="mt-2 text-xs leading-relaxed text-[#CBD5E8]">{game.description}</p>
              )}
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#94A0B8]">
                {game.developer && (
                  <span>
                    <strong className="text-[#EEF2FA]">Estúdio:</strong> {game.developer}
                  </span>
                )}
                {game.publisher && (
                  <span>
                    <strong className="text-[#EEF2FA]">Publicadora:</strong> {game.publisher}
                  </span>
                )}
                {game.release_date && (
                  <span>
                    <strong className="text-[#EEF2FA]">Lançamento:</strong> {game.release_date}
                  </span>
                )}
              </div>
              {game.genres.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {game.genres.map((genre) => (
                    <span
                      key={genre}
                      className="rounded-md border border-[#232B3D] bg-[#0D1017] px-2 py-0.5 text-[11px] text-[#94A0B8]"
                    >
                      {genre}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {(() => {
            const hytalePg = game.provider_games.find(
              (pg) => pg.provider_id === 'hytale' && pg.source_metadata_json,
            );
            if (!hytalePg?.source_metadata_json) return null;
            try {
              const parsed = JSON.parse(hytalePg.source_metadata_json) as HytaleMetadata;
              return <HytaleDetailsCard meta={parsed} />;
            } catch {
              return null;
            }
          })()}

          {(() => {
            const horizonPg = game.provider_games.find(
              (pg) => pg.provider_id === 'horizon' && pg.source_metadata_json,
            );
            if (!horizonPg?.source_metadata_json) return null;
            try {
              const parsed = JSON.parse(horizonPg.source_metadata_json) as HorizonMetadata;
              return <HorizonDetailsCard meta={parsed} />;
            } catch {
              return null;
            }
          })()}

          {(() => {
            const bnetPg = game.provider_games.find(
              (pg) => pg.provider_id === 'battlenet' && pg.source_metadata_json,
            );
            if (!bnetPg?.source_metadata_json) return null;
            try {
              const parsed = JSON.parse(bnetPg.source_metadata_json) as BattleNetMetadata;
              return <BattleNetDetailsCard meta={parsed} />;
            } catch {
              return null;
            }
          })()}

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#EEF2FA]">
                Plataformas e instalações ({game.provider_games.length})
              </h2>
              {game.can_ungroup && (
                <span className="rounded bg-[#4C82FF]/15 px-2 py-0.5 text-[11px] text-[#CFE0FF]">
                  Agrupado multiplataforma
                </span>
              )}
            </div>

            <div className="mt-3 space-y-3">
              {game.provider_games.map((pg) => {
                const inst = game.installations.find((i) => i.provider_game_id === pg.id);
                const isInstalled = inst?.install_state === 'installed';
                const isPreferred = game.preferred_provider_id === pg.provider_id;
                const supportsRemoteInstall = [
                  'steam',
                  'gog',
                  'epic',
                  'ubisoft',
                  'ea',
                  'xbox',
                ].includes(pg.provider_id);
                const supportsRemoteUninstall = ['steam', 'gog'].includes(pg.provider_id);

                return (
                  <div
                    key={pg.id}
                    className={`rounded-lg border p-4 ${
                      isPreferred
                        ? 'border-[#4C82FF]/50 bg-[#0F1624]'
                        : 'border-[#232B3D] bg-[#0D1017]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <HardDrive className="h-4 w-4 text-[#4C82FF]" />
                          <span className="text-xs font-semibold text-[#EEF2FA]">
                            {providerDisplayName(pg.provider_id)}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              isInstalled
                                ? 'bg-[#2FD187]/15 text-[#2FD187]'
                                : 'bg-[#232B3D] text-[#94A0B8]'
                            }`}
                          >
                            {inst ? INSTALL_STATE_LABELS[inst.install_state] : 'Não instalado'}
                          </span>
                          {inst?.volume_root && (
                            <span className="rounded border border-[#2FD187]/35 bg-[#2FD187]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#2FD187]">
                              Unidade {inst.volume_root.replace(/\\+$/, '')}
                            </span>
                          )}
                          {isPreferred && (
                            <span className="inline-flex items-center gap-1 rounded bg-[#4C82FF]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#CFE0FF]">
                              <Check className="h-2.5 w-2.5" />
                              Padrão
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#94A0B8]">
                          ID {pg.external_id}
                          {pg.playtime_seconds != null && pg.playtime_seconds > 0
                            ? ` · Tempo oficial: ${formatPlaytime(pg.playtime_seconds)}`
                            : ''}
                          {inst?.size_bytes != null ? ` · ${formatBytes(inst.size_bytes)}` : ''}
                        </p>
                        {inst && (
                          <p className="break-all text-[11px] text-[#6E7C99]">
                            {inst.install_path}
                          </p>
                        )}
                        {inst?.launcher_dependencies && inst.launcher_dependencies.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {inst.launcher_dependencies.map((dep) => (
                              <span
                                key={dep.required_provider_id}
                                title={dep.notes ?? undefined}
                                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium ${
                                  dep.client_detected
                                    ? 'border-[#4C82FF]/35 bg-[#4C82FF]/10 text-[#CFE0FF]'
                                    : 'border-[#F5B749]/45 bg-[#F5B749]/15 text-[#F5B749]'
                                }`}
                              >
                                Dependência: {dep.required_provider_name} ·{' '}
                                {dep.client_detected ? 'Detectado' : 'Ausente'}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {isInstalled && inst && (
                          <button
                            type="button"
                            onClick={() => launchMutation.mutate(inst.id)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#4C82FF] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#3B71EE]"
                          >
                            <Play className="h-3 w-3 fill-current" />
                            Jogar
                          </button>
                        )}
                        {!isInstalled && supportsRemoteInstall && (
                          <button
                            type="button"
                            onClick={() => installMutation.mutate(pg.provider_id)}
                            className="inline-flex items-center gap-1 rounded-md bg-[#4C82FF]/15 px-2.5 py-1.5 text-xs font-medium text-[#CFE0FF] hover:bg-[#4C82FF]/25"
                          >
                            <Download className="h-3 w-3" />
                            {pg.provider_id === 'steam'
                              ? 'Instalar na Steam'
                              : pg.provider_id === 'gog'
                                ? 'Abrir no GOG'
                                : 'Instalar'}
                          </button>
                        )}
                        {!isPreferred && game.provider_games.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreferredMutation.mutate({
                                providerId: pg.provider_id,
                                installationId: inst?.id ?? null,
                              })
                            }
                            className="rounded-md border border-[#232B3D] bg-[#181E2B] px-2.5 py-1.5 text-xs text-[#EEF2FA] hover:border-[#3A4868]"
                          >
                            Definir como padrão
                          </button>
                        )}
                        {isInstalled && supportsRemoteUninstall && (
                          <button
                            type="button"
                            onClick={() => setConfirmUninstallProvider(pg.provider_id)}
                            className="rounded-md border border-[#F05D6C]/40 bg-[#F05D6C]/10 px-2.5 py-1.5 text-xs text-[#F7A3AC] hover:bg-[#F05D6C]/20"
                          >
                            Desinstalar
                          </button>
                        )}
                        {game.can_ungroup && (
                          <button
                            type="button"
                            disabled={ungroupMutation.isPending}
                            onClick={() => ungroupMutation.mutate(pg.id)}
                            title="Separar esta plataforma em um card independente na biblioteca"
                            className="inline-flex items-center gap-1 rounded-md border border-[#232B3D] bg-[#11151E] px-2 py-1.5 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
                          >
                            <Unlink className="h-3 w-3" />
                            Desagrupar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <GameAchievementsCard
            gameId={game.id}
            hasSteamLink={game.provider_games.some((pg) => pg.provider_id === 'steam')}
          />

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#EEF2FA]">Notas pessoais</h2>
              {notesSaved && <span className="text-xs text-[#2FD187]">Salvo localmente</span>}
            </div>
            <textarea
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              rows={4}
              placeholder="Anote configurações, builds, mods ou lembretes sobre este jogo..."
              className="mt-3 w-full rounded-lg border border-[#232B3D] bg-[#090B10] p-3 text-sm text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
            />
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                disabled={updateMutation.isPending}
                onClick={handleSaveNotes}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#181E2B] px-3.5 py-2 text-xs font-medium text-[#EEF2FA] hover:bg-[#232B3D]"
              >
                <Save className="h-3.5 w-3.5" />
                Salvar notas
              </button>
            </div>
          </div>
        </section>

        <aside className="space-y-6">
          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
            <h2 className="text-sm font-semibold text-[#EEF2FA]">Organização</h2>
            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="detail-backlog-status"
                  className="block text-xs font-medium text-[#94A0B8]"
                >
                  Status na coleção
                </label>
                <select
                  id="detail-backlog-status"
                  value={game.backlog_status}
                  onChange={(e) =>
                    updateMutation.mutate({
                      backlog_status: e.target.value as BacklogStatus,
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA]"
                >
                  {BACKLOG_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {BACKLOG_LABELS[status]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <ArtworkPickerModal
        open={artworkModalOpen}
        game={game}
        onClose={() => setArtworkModalOpen(false)}
      />

      {confirmDeleteManual && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#232B3D] bg-[#11151E] p-6 shadow-2xl">
            <h2 className="text-base font-semibold text-[#EEF2FA]">Remover jogo manual?</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#94A0B8]">
              O registro de <strong className="text-[#EEF2FA]">{game.canonical_title}</strong> será
              removido da biblioteca do NEXUS. Nenhum arquivo do jogo no disco será apagado.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteManual(false)}
                className="rounded-lg border border-[#232B3D] px-4 py-2 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleteManualMutation.isPending}
                onClick={() => deleteManualMutation.mutate()}
                className="rounded-lg bg-[#F05D6C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#DC4B5A] disabled:opacity-50"
              >
                {deleteManualMutation.isPending ? 'Removendo...' : 'Remover da biblioteca'}
              </button>
            </div>
          </div>
        </div>
      )}

      <RemoveRecompModal
        target={
          confirmRemoveRecomp
            ? {
                id: game.id,
                title: game.canonical_title,
                providerId: game.preferred_provider_id,
                coverCachePath: game.cover_cache_path,
                installPath: primaryInstall?.install_path ?? null,
              }
            : null
        }
        isPending={removeRecompMutation.isPending}
        onClose={() => setConfirmRemoveRecomp(false)}
        onConfirm={(_id, deleteLocalHistory) => removeRecompMutation.mutate({ deleteLocalHistory })}
      />

      {confirmUninstallProvider && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#232B3D] bg-[#11151E] p-6 shadow-2xl">
            <h2 className="text-base font-semibold text-[#EEF2FA]">
              Abrir desinstalação no {providerDisplayName(confirmUninstallProvider)}?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#94A0B8]">
              O NEXUS nunca apaga arquivos diretamente. Vamos acionar o diálogo oficial de
              desinstalação do {providerDisplayName(confirmUninstallProvider)} para{' '}
              <strong className="text-[#EEF2FA]">{game.canonical_title}</strong>.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmUninstallProvider(null)}
                className="rounded-lg border border-[#232B3D] px-4 py-2 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={uninstallMutation.isPending}
                onClick={() => uninstallMutation.mutate(confirmUninstallProvider)}
                className="rounded-lg bg-[#F05D6C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#DC4B5A] disabled:opacity-50"
              >
                Continuar no launcher
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
