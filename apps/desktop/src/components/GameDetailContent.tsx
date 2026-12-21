import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  CircleDashed,
  Clock,
  Disc3,
  Download,
  Eye,
  EyeOff,
  FolderHeart,
  FolderOpen,
  FolderSync,
  Globe,
  HardDrive,
  History,
  ImageIcon,
  ListMusic,
  Maximize2,
  Package,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  Settings,
  Settings2,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Trophy,
  Unlink,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AmbientWash } from '../components/Ambient';
import { Notice } from '../components/Feedback';
import {
  CONSOLE_SYSTEM_FAMILIES,
  CONSOLE_SYSTEM_OPTIONS,
  retroSystemKey,
} from '../lib/consoleRetro';
import {
  BACKLOG_LABELS,
  formatBytes,
  formatDateTimePtBr,
  formatPlaytime,
  INSTALL_STATE_LABELS,
  providerDisplayName,
} from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { navigationScroll } from '../lib/motion';
import { useUiStore } from '../store/uiStore';
import type { BacklogStatus, GameExtra } from '../types/ipc';
import { ArtworkPickerModal } from './ArtworkPickerModal';
import { DescriptionEditor, DescriptionSourceLabel } from './DescriptionEditor';
import { GameAchievementsCard } from './GameAchievementsCard';
import { GameArtwork } from './GameArtwork';
import { GameDlcSection } from './GameDlcSection';
import { GameInfoBadges } from './GameInfoBadges';
import { GameMediaGallery } from './GameMediaGallery';
import { GameScreenshotsSection } from './GameScreenshotsSection';
import { RemoveRecompModal } from './RemoveRecompModal';
import { RetroSystemArt } from './RetroSystemShelf';

const STATUS_STYLE: Record<BacklogStatus, { icon: typeof Play; color: string }> = {
  never_played: { icon: CircleDashed, color: 'text-ink-secondary' },
  plan_to_play: { icon: Bookmark, color: 'text-violet-400' },
  playing: { icon: Play, color: 'text-accent' },
  paused: { icon: Pause, color: 'text-amber-400' },
  completed: { icon: CheckCircle2, color: 'text-sky-400' },
  completed_100: { icon: Trophy, color: 'text-emerald-400' },
  replaying: { icon: RotateCw, color: 'text-indigo-400' },
  dropped: { icon: XCircle, color: 'text-rose-400' },
};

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
    <div className="rounded-xl border border-subtle-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-ink-primary">
            Edições e Flavors Battle.net ({flavors.length})
          </h2>
          {meta.launch_code && (
            <span className="rounded border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-ink-primary">
              battlenet://{meta.launch_code}
            </span>
          )}
        </div>
        <span className="text-[11px] text-ink-secondary">
          product.db · .build.info · .flavor.info
        </span>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
        {flavors.map((fl) => (
          <div
            key={fl.code}
            className="rounded-lg border border-subtle-border bg-canvas p-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-ink-primary">{fl.edition_name}</span>
              <span className="rounded border border-accent/35 bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] text-ink-primary">
                {fl.code}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-secondary">
              {fl.version && (
                <span className="tabular-nums">
                  Versão: <strong className="text-ink-primary/85">{fl.version}</strong>
                </span>
              )}
              {fl.branch && (
                <span>
                  Branch: <strong className="text-ink-primary/85">{fl.branch.toUpperCase()}</strong>
                </span>
              )}
              {fl.language && (
                <span>
                  Idioma: <strong className="text-ink-primary/85">{fl.language}</strong>
                </span>
              )}
              {fl.executable && (
                <span className="font-mono text-ink-secondary">{fl.executable}</span>
              )}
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
    <div className="rounded-xl border border-subtle-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-ink-primary">Mundos salvos e Mods do Hytale</h2>
          {meta.patchline && (
            <span className="rounded border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-ink-primary">
              Canal {meta.patchline}
            </span>
          )}
        </div>
        <span className="text-[11px] text-ink-secondary">Leitura somente leitura</span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-subtle-border bg-canvas p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
              <Globe className="h-3.5 w-3.5 text-[#2FD187]" />
              Mundos salvos ({savesCount})
            </span>
            {typeof meta.saves_size_bytes === 'number' && meta.saves_size_bytes > 0 && (
              <span className="tabular-nums text-[11px] text-ink-secondary">
                {formatBytes(meta.saves_size_bytes)}
              </span>
            )}
          </div>

          {saves.length === 0 ? (
            <p className="mt-2 text-xs text-ink-secondary">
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

        <div className="rounded-lg border border-subtle-border bg-canvas p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
              <Package className="h-3.5 w-3.5 text-accent" />
              Mods instalados ({modsCount})
            </span>
            {typeof meta.mods_size_bytes === 'number' && meta.mods_size_bytes > 0 && (
              <span className="tabular-nums text-[11px] text-ink-secondary">
                {formatBytes(meta.mods_size_bytes)}
              </span>
            )}
          </div>

          {mods.length > 8 && (
            <div className="relative mt-2.5">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-ink-secondary" />
              <input
                type="search"
                value={modSearch}
                onChange={(e) => setModSearch(e.target.value)}
                placeholder="Filtrar mods..."
                aria-label="Filtrar mods do Hytale"
                className="w-full rounded-md border border-subtle-border bg-surface py-1 pl-7 pr-2.5 text-xs text-ink-primary placeholder:text-[#5B6780] focus:border-accent focus:outline-none"
              />
            </div>
          )}

          {mods.length === 0 ? (
            <p className="mt-2 text-xs text-ink-secondary">
              Nenhum mod detectado em UserData\\Mods.
            </p>
          ) : (
            <>
              <ul className="mt-2.5 max-h-56 space-y-1 overflow-y-auto pr-1 text-xs text-ink-primary/85">
                {visibleMods.map((modName) => (
                  <li
                    key={modName}
                    title={modName}
                    className="truncate rounded border border-subtle-border/60 bg-surface px-2.5 py-1 text-[11px]"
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
        <p className="mt-3 truncate text-[11px] text-ink-secondary">
          Pasta UserData: <span className="font-mono text-ink-secondary">{meta.user_data_dir}</span>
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
    <div className="rounded-xl border border-subtle-border bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-ink-primary">
            Mundos, Mods e Pacotes do Horizon (Minecraft)
          </h2>
          {meta.channel && (
            <span className="rounded border border-accent/40 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-ink-primary">
              Canal {meta.channel}
            </span>
          )}
          {meta.version && (
            <span className="rounded border border-subtle-border bg-canvas px-2 py-0.5 font-mono text-[10px] text-ink-secondary">
              {meta.version}
            </span>
          )}
        </div>
        <span className="text-[11px] text-ink-secondary">Leitura somente leitura</span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-subtle-border bg-canvas p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
              <Globe className="h-3.5 w-3.5 text-[#2FD187]" />
              Mundos salvos ({meta.saves_count ?? saves.length})
            </span>
            {typeof meta.saves_size_bytes === 'number' && meta.saves_size_bytes > 0 && (
              <span className="tabular-nums text-[11px] text-ink-secondary">
                {formatBytes(meta.saves_size_bytes)}
              </span>
            )}
          </div>
          {saves.length === 0 ? (
            <p className="mt-2 text-xs text-ink-secondary">Nenhum mundo encontrado em saves.</p>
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

          <div className="mt-4 border-t border-subtle-border/60 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
                <Package className="h-3.5 w-3.5 text-accent" />
                Mods ({meta.mods_count ?? mods.length})
              </span>
              {typeof meta.mods_size_bytes === 'number' && meta.mods_size_bytes > 0 && (
                <span className="tabular-nums text-[11px] text-ink-secondary">
                  {formatBytes(meta.mods_size_bytes)}
                </span>
              )}
            </div>
            {mods.length === 0 ? (
              <p className="mt-1.5 text-xs text-ink-secondary">Nenhum mod instalado.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-[11px] text-ink-primary/85">
                {mods.map((m) => (
                  <li
                    key={m}
                    title={m}
                    className="truncate rounded border border-subtle-border/60 bg-surface px-2.5 py-1"
                  >
                    {m}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-4 border-t border-subtle-border/60 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-ink-primary">
                Shaders ({meta.shaderpacks_count ?? shaderpacks.length})
              </span>
              {typeof meta.shaderpacks_size_bytes === 'number' &&
                meta.shaderpacks_size_bytes > 0 && (
                  <span className="tabular-nums text-[11px] text-ink-secondary">
                    {formatBytes(meta.shaderpacks_size_bytes)}
                  </span>
                )}
            </div>
            {shaderpacks.length === 0 ? (
              <p className="mt-1.5 text-xs text-ink-secondary">Nenhum shader pack detectado.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-[11px] text-ink-primary/85">
                {shaderpacks.map((s) => (
                  <li
                    key={s}
                    title={s}
                    className="truncate rounded border border-subtle-border/60 bg-surface px-2.5 py-1"
                  >
                    {s}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-subtle-border bg-canvas p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink-primary">
              Resource Packs ({meta.resourcepacks_count ?? resourcepacks.length})
            </span>
            {typeof meta.resourcepacks_size_bytes === 'number' &&
              meta.resourcepacks_size_bytes > 0 && (
                <span className="tabular-nums text-[11px] text-ink-secondary">
                  {formatBytes(meta.resourcepacks_size_bytes)}
                </span>
              )}
          </div>

          {resourcepacks.length > 6 && (
            <div className="relative mt-2.5">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-ink-secondary" />
              <input
                type="search"
                value={packSearch}
                onChange={(e) => setPackSearch(e.target.value)}
                placeholder="Filtrar resource packs..."
                aria-label="Filtrar resource packs do Horizon"
                className="w-full rounded-md border border-subtle-border bg-surface py-1 pl-7 pr-2.5 text-xs text-ink-primary placeholder:text-[#5B6780] focus:border-accent focus:outline-none"
              />
            </div>
          )}

          {resourcepacks.length === 0 ? (
            <p className="mt-2 text-xs text-ink-secondary">Nenhum resource pack detectado.</p>
          ) : (
            <>
              <ul className="mt-2.5 max-h-64 space-y-1 overflow-y-auto pr-1 text-[11px] text-ink-primary/85">
                {visiblePacks.map((rp) => (
                  <li
                    key={rp}
                    title={rp}
                    className="truncate rounded border border-subtle-border/60 bg-surface px-2.5 py-1"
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
        <p className="mt-3 truncate text-[11px] text-ink-secondary">
          Pasta Minecraft:{' '}
          <span className="font-mono text-ink-secondary">{meta.minecraft_dir}</span>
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

const TAG_PALETTE = ['#4C82FF', '#2FD187', '#F5B749', '#F05D6C', '#A855F7', '#06B6D4', '#FB7185'];

export interface GameDetailContentProps {
  gameId: string;
  embedded?: boolean;
  onDeleted?: () => void;
}

export function GameDetailContent({ gameId, embedded = false, onDeleted }: GameDetailContentProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);
  const openEditManualGame = useUiStore((s) => s.openEditManualGame);

  const detailQuery = useQuery({
    queryKey: ['game-detail', gameId],
    queryFn: () => nexusApi.getGameDetail(gameId),
    enabled: Boolean(gameId),
  });

  useEffect(() => {
    if (!gameId) return;
    let cancelled = false;
    void nexusApi
      .ensureGameFeatures(gameId)
      .then((updated) => {
        if (updated && !cancelled) {
          void queryClient.invalidateQueries({ queryKey: ['game-detail', gameId] });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [gameId, queryClient]);

  const achievementsQuery = useQuery({
    queryKey: ['game-achievements', gameId],
    queryFn: () => nexusApi.getGameAchievements(gameId),
    enabled: Boolean(gameId),
  });

  const sessionsQuery = useQuery({
    queryKey: ['game-play-sessions', gameId],
    queryFn: () => nexusApi.listGamePlaySessions(gameId, 12),
    enabled: Boolean(gameId),
  });

  const collectionsQuery = useQuery({
    queryKey: ['collections'],
    queryFn: nexusApi.listCollections,
  });

  const tagsQuery = useQuery({
    queryKey: ['tags'],
    queryFn: nexusApi.listTags,
  });

  const [notesDraft, setNotesDraft] = useState('');
  const [notesSaved, setNotesSaved] = useState(false);
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [artworkModalOpen, setArtworkModalOpen] = useState(false);
  const [confirmDeleteManual, setConfirmDeleteManual] = useState(false);
  const [confirmRemoveRecomp, setConfirmRemoveRecomp] = useState(false);
  const [confirmUninstallProvider, setConfirmUninstallProvider] = useState<string | null>(null);
  const [recompFeedback, setRecompFeedback] = useState<string | null>(null);
  const [manageMenuOpen, setManageMenuOpen] = useState(false);
  const [collectionsMenuOpen, setCollectionsMenuOpen] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(TAG_PALETTE[0]);

  const actionBar = useRef<HTMLDivElement>(null);
  const hasGame = Boolean(detailQuery.data);
  useLayoutEffect(() => {
    const bar = actionBar.current;
    const scroller = bar?.parentElement;
    if (!hasGame || !bar || !scroller) return;
    const measure = () =>
      scroller.style.setProperty('--game-actions-height', `${bar.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [hasGame]);
  const manageRef = useRef<HTMLDivElement>(null);
  const collectionsRef = useRef<HTMLDivElement>(null);
  const [detailSection, setDetailSection] = useState<string>();
  const achievementsSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (detailQuery.data) {
      setNotesDraft(detailQuery.data.personal_notes ?? '');
    }
  }, [detailQuery.data]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (manageRef.current && !manageRef.current.contains(e.target as Node)) {
        setManageMenuOpen(false);
      }
      if (collectionsRef.current && !collectionsRef.current.contains(e.target as Node)) {
        setCollectionsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  useLayoutEffect(() => {
    const root = manageMenuOpen
      ? manageRef.current
      : collectionsMenuOpen
        ? collectionsRef.current
        : null;
    if (!root) return;
    const menu = root.querySelector('div.absolute');
    const scroller = actionBar.current?.parentElement;
    if (menu && scroller) {
      const excess =
        menu.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom + 12;
      if (excess > 0) scroller.scrollTop += excess;
    }
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setManageMenuOpen(false);
      setCollectionsMenuOpen(false);
      root.querySelector('button')?.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', close, true);
    return () => document.removeEventListener('keydown', close, true);
  }, [manageMenuOpen, collectionsMenuOpen]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['game-detail', gameId] });
    void queryClient.invalidateQueries({ queryKey: ['games'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['franchise-catalog'] });
    void queryClient.invalidateQueries({ queryKey: ['collections'] });
    void queryClient.invalidateQueries({ queryKey: ['home-personal-collections'] });
    void queryClient.invalidateQueries({ queryKey: ['tags'] });
    void queryClient.invalidateQueries({ queryKey: ['game-play-sessions', gameId] });
  };

  const [editingReleaseDate, setEditingReleaseDate] = useState(false);
  const [releaseDateDraft, setReleaseDateDraft] = useState('');

  const updateMutation = useMutation({
    mutationFn: (patch: Parameters<typeof nexusApi.updateGameUserData>[1]) =>
      nexusApi.updateGameUserData(gameId, patch),
    onSuccess: invalidateAll,
  });

  const toggleCollectionMutation = useMutation({
    mutationFn: async ({ collectionId, member }: { collectionId: string; member: boolean }) => {
      if (member) {
        await nexusApi.removeGameFromCollection(collectionId, gameId);
      } else {
        await nexusApi.addGameToCollection(collectionId, gameId);
      }
    },
    onSuccess: invalidateAll,
  });

  const addTagToGameMutation = useMutation({
    mutationFn: (tagId: string) => nexusApi.addTagToGame(gameId, tagId),
    onSuccess: invalidateAll,
  });

  const removeTagFromGameMutation = useMutation({
    mutationFn: (tagId: string) => nexusApi.removeTagFromGame(gameId, tagId),
    onSuccess: invalidateAll,
  });

  const createAndAssignTagMutation = useMutation({
    mutationFn: async () => {
      const created = await nexusApi.createTag({
        name: newTagName.trim(),
        color: newTagColor,
      });
      await nexusApi.addTagToGame(gameId, created.id);
      return created;
    },
    onSuccess: () => {
      setNewTagName('');
      invalidateAll();
    },
  });

  const launchMutation = useMutation({
    mutationFn: (target?: string | GameExtra) =>
      typeof target === 'object'
        ? nexusApi.launchGame(target.game_id, target.installation_id ?? undefined)
        : nexusApi.launchGame(gameId, target),
    onSuccess: (event) => {
      setLaunchStatus(event);
      invalidateAll();
    },
    onError: (err) => {
      setLaunchStatus({
        game_id: gameId,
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
    }) => nexusApi.launchClassicDisc(gameId, discNumber ?? null, useM3u),
    onSuccess: (event) => {
      setLaunchStatus(event);
      invalidateAll();
    },
    onError: (err) => {
      setLaunchStatus({
        game_id: gameId,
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
      nexusApi.removeRecompFromLauncher(gameId, deleteLocalHistory),
    onSuccess: () => {
      setConfirmRemoveRecomp(false);
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['franchise-catalog'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      void queryClient.invalidateQueries({ queryKey: ['storage'] });
      void queryClient.invalidateQueries({ queryKey: ['gamer-statistics'] });
      void queryClient.invalidateQueries({ queryKey: ['achievements-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['reimport-exclusions'] });
      if (onDeleted) {
        onDeleted();
      } else {
        navigate('/recomps');
      }
    },
    onError: (err) => {
      setRecompFeedback(err instanceof Error ? err.message : String(err));
    },
  });

  const installMutation = useMutation({
    mutationFn: (provider: string | GameExtra) =>
      typeof provider === 'string'
        ? nexusApi.requestInstallGame(gameId, provider)
        : nexusApi.requestInstallGame(gameId, provider.provider_id, provider.id),
    onSuccess: (_uri, provider) => {
      const providerId = typeof provider === 'string' ? provider : provider.provider_id;
      setLaunchStatus({
        game_id: gameId,
        installation_id: '',
        state: 'launching_client',
        message: `Solicitação de instalação enviada para ${providerDisplayName(providerId)}.`,
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
    onError: (err) => {
      setLaunchStatus({
        game_id: gameId,
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const uninstallMutation = useMutation({
    mutationFn: (providerId: string) => nexusApi.requestUninstallGame(gameId, providerId),
    onSuccess: (_uri, providerId) => {
      setConfirmUninstallProvider(null);
      setLaunchStatus({
        game_id: gameId,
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
        game_id: gameId,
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
    }) => nexusApi.setPreferredPlatform(gameId, providerId, installationId),
    onSuccess: invalidateAll,
  });

  const ungroupMutation = useMutation({
    mutationFn: (providerGameId: string) => nexusApi.ungroupProviderGame(providerGameId),
    onSuccess: () => {
      invalidateAll();
      setLaunchStatus({
        game_id: gameId,
        installation_id: '',
        state: 'ended',
        message: 'Plataforma desagrupada em um registro separado na biblioteca.',
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const deleteManualMutation = useMutation({
    mutationFn: () => nexusApi.deleteManualGame(gameId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['franchise-catalog'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      if (onDeleted) {
        onDeleted();
      } else {
        navigate('/library');
      }
    },
  });

  const openFolderMutation = useMutation({
    mutationFn: (installationId?: string) =>
      nexusApi.openInstallationFolder(gameId, installationId),
    onError: (err) => {
      setLaunchStatus({
        game_id: gameId,
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const achievementSummary = achievementsQuery.data;
  const recentUnlockedAchievements = useMemo(() => {
    if (!achievementSummary) return [];
    return [...achievementSummary.achievements]
      .filter((a) => a.is_unlocked)
      .sort((a, b) => (b.unlocked_at ?? '').localeCompare(a.unlocked_at ?? ''))
      .slice(0, 6);
  }, [achievementSummary]);

  const nextRecommendedAchievement = useMemo(() => {
    if (!achievementSummary) return null;
    const locked = achievementSummary.achievements.filter((a) => !a.is_unlocked && !a.is_hidden);
    if (locked.length === 0) return null;
    const sorted = [...locked].sort((a, b) => (b.rarity_percent ?? -1) - (a.rarity_percent ?? -1));
    return sorted[0] ?? null;
  }, [achievementSummary]);

  if (detailQuery.isLoading) {
    return (
      <div
        role="status"
        aria-label="Carregando detalhes do jogo"
        className="min-h-0 flex-1 overflow-y-auto p-6"
      >
        <div className="h-60 w-full noel-skeleton rounded-xl bg-elevated" />
        <div className="mt-4 h-16 w-full noel-skeleton rounded-xl bg-surface" />
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto p-8">
        {!embedded && (
          <button
            type="button"
            onClick={() => navigate('/library')}
            className="inline-flex items-center gap-1.5 text-xs text-ink-secondary hover:text-ink-primary"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar à biblioteca
          </button>
        )}
        <Notice className="mt-4" tone="error">
          Não foi possível carregar os detalhes deste jogo.
        </Notice>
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

  const manualCollections = (collectionsQuery.data ?? []).filter((c) => !c.is_dynamic);
  const gameCollectionIds = new Set(game.collection_ids ?? []);
  const gameTags = game.tags ?? [];
  const gameTagIds = new Set(gameTags.map((t) => t.id));
  const availableTagsToAdd = (tagsQuery.data ?? []).filter((t) => !gameTagIds.has(t.id));
  const sessions = sessionsQuery.data ?? [];

  const handleRelocateRecompFolder = async () => {
    setManageMenuOpen(false);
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
    setManageMenuOpen(false);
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
    setManageMenuOpen(false);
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

  const driveLetter = primaryInstall?.volume_root
    ? primaryInstall.volume_root.replace(/\\+$/, '')
    : null;

  const hasBannerOrCover = Boolean(game.banner_cache_path || game.cover_cache_path);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-canvas text-ink-primary [scroll-padding-top:var(--game-actions-height)]">
      {/* Big Picture-aligned Full-Bleed Hero Banner with Ambient Glow */}
      <div
        className={`relative flex w-full items-end overflow-hidden border-b border-subtle-border bg-surface px-6 pb-6 pt-20 ${
          embedded ? 'min-h-60' : 'min-h-80 md:min-h-[360px]'
        }`}
      >
        {hasBannerOrCover && (
          <div className="pointer-events-none absolute -inset-6 scale-110 opacity-30 blur-2xl">
            <GameArtwork
              gameId={game.id}
              title={game.canonical_title}
              providerId={game.preferred_provider_id}
              hasArtwork={hasBannerOrCover}
              artworkPath={game.banner_cache_path ?? game.cover_cache_path}
              kind={game.banner_cache_path ? 'banner' : 'cover'}
            />
          </div>
        )}
        <div className="absolute inset-0">
          <GameArtwork
            gameId={game.id}
            title={game.canonical_title}
            providerId={game.preferred_provider_id}
            hasArtwork={hasBannerOrCover}
            artworkPath={game.banner_cache_path ?? game.cover_cache_path}
            adaptiveBackdrop
            kind={game.banner_cache_path ? 'banner' : 'cover'}
            forceAnimate
            className="opacity-80"
          />
          <AmbientWash source={game.id} />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/55 to-canvas/20" />
        <div className="absolute inset-0 bg-gradient-to-r from-canvas/90 via-canvas/30 to-transparent" />

        <div className="absolute left-6 right-6 top-4 flex items-center justify-between gap-2">
          {!embedded ? (
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-canvas/80 px-3.5 py-1.5 text-xs font-semibold text-ink-primary backdrop-blur-md transition-colors hover:border-accent"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Voltar
            </button>
          ) : (
            <span className="rounded-lg border border-subtle-border bg-canvas/75 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-secondary backdrop-blur-md">
              Painel Steam
            </span>
          )}

          {embedded && (
            <button
              type="button"
              onClick={() => navigate(`/game/${game.id}`)}
              title="Abrir página dedicada do jogo"
              className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-canvas/80 px-3 py-1.5 text-[11px] font-semibold text-ink-primary backdrop-blur-md transition-colors hover:border-accent"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Tela cheia
            </button>
          )}
        </div>

        <div className="relative flex w-full items-end gap-5">
          <div
            className={`hidden shrink-0 overflow-hidden rounded-xl border border-subtle-border bg-elevated shadow-2xl sm:block ${
              embedded ? 'aspect-[2/3] w-24' : 'aspect-[2/3] w-32'
            }`}
          >
            <GameArtwork
              gameId={game.id}
              title={game.canonical_title}
              providerId={game.preferred_provider_id}
              hasArtwork={Boolean(game.cover_cache_path)}
              artworkPath={game.cover_cache_path}
              kind="cover"
              fit="poster"
              forceAnimate
            />
          </div>

          <div className="min-w-0 flex-1">
            {game.logo_cache_path ? (
              <div className={`max-w-lg ${embedded ? 'h-16' : 'h-24'}`}>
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
                className={`line-clamp-2 break-words font-bold tracking-tight text-ink-primary drop-shadow ${
                  embedded ? 'text-2xl' : 'type-hero'
                }`}
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {game.canonical_title}
              </h1>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ink-secondary">
              <GameInfoBadges
                sources={game.provider_games}
                selected={primaryInstall?.provider_id ?? game.preferred_provider_id}
              />
              <span
                className={`rounded-lg px-2.5 py-0.5 font-semibold ${
                  canLaunch
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {primaryInstall
                  ? INSTALL_STATE_LABELS[primaryInstall.install_state]
                  : 'Não instalado'}
              </span>
              {hasFormerGamePass && (
                <span className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                  Jogado no Game Pass (não adquirido)
                </span>
              )}
              {game.editions?.map((ed) => (
                <span
                  key={ed.id}
                  className="rounded-lg border border-accent/40 bg-accent/15 px-2.5 py-0.5 text-[11px] font-medium text-ink-primary"
                >
                  Edição · {ed.edition_name}
                </span>
              ))}
              {primaryInstall?.launcher_dependencies?.map((dep) => (
                <span
                  key={dep.required_provider_id}
                  title={dep.notes ?? undefined}
                  className={`rounded-lg border px-2.5 py-0.5 text-[11px] font-medium ${
                    dep.client_detected
                      ? 'border-accent/40 bg-accent/15 text-ink-primary'
                      : 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                  }`}
                >
                  Requer {dep.required_provider_name}
                  {dep.client_detected ? '' : ' (não detectado)'}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Attached Action Bar */}
      <div
        ref={actionBar}
        className="sticky top-0 z-30 border-b border-subtle-border bg-surface/90 px-6 py-3.5 backdrop-blur-xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5">
            {canLaunch ? (
              <button
                type="button"
                disabled={launchMutation.isPending}
                onClick={() => launchMutation.mutate(primaryInstall?.id)}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#2FD187] to-[#20B471] px-6 py-2.5 text-sm font-extrabold tracking-wide text-[#07130D] shadow-lg shadow-[#2FD187]/20 transition hover:brightness-110 disabled:opacity-45"
              >
                <Play className="h-4 w-4 fill-current" />
                {game.game_kind === 'software' ? 'ABRIR' : 'JOGAR'}
              </button>
            ) : primaryUninstalledProvider ? (
              <button
                type="button"
                disabled={installMutation.isPending}
                onClick={() => installMutation.mutate(primaryUninstalledProvider.provider_id)}
                className="inline-flex items-center gap-2 rounded-xl action-accent px-5 py-2.5 type-action font-bold shadow-lg transition-opacity"
              >
                <Download className="h-4 w-4" />
                {primaryUninstalledProvider.provider_id === 'steam'
                  ? 'Instalar na Steam'
                  : primaryUninstalledProvider.provider_id === 'gog'
                    ? 'Abrir no GOG Galaxy'
                    : `Instalar (${providerDisplayName(primaryUninstalledProvider.provider_id)})`}
              </button>
            ) : null}

            {/* Steam Telemetry Columns */}
            <div className="flex flex-wrap items-center gap-5 text-xs">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-secondary">
                  Tempo de jogo
                </p>
                <p className="mt-0.5 font-semibold tabular-nums text-ink-primary">
                  {formatPlaytime(game.total_playtime_seconds)}
                </p>
              </div>

              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-secondary">
                  Última sessão
                </p>
                <p className="mt-0.5 font-medium text-ink-primary/85">
                  {formatDateTimePtBr(game.last_played_at)}
                </p>
              </div>

              {(driveLetter || primaryInstall?.size_bytes != null) && (
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-secondary">
                    Armazenamento
                  </p>
                  <p className="mt-0.5 inline-flex items-center gap-1.5 font-medium tabular-nums text-ink-primary/85">
                    {driveLetter && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#2FD187]/15 px-1.5 py-0.2 text-[11px] font-semibold text-[#2FD187]">
                        <HardDrive className="h-3 w-3" />
                        {driveLetter}
                      </span>
                    )}
                    {primaryInstall?.size_bytes != null && (
                      <span>{formatBytes(primaryInstall.size_bytes)}</span>
                    )}
                  </p>
                </div>
              )}

              {achievementSummary && achievementSummary.total_count > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    achievementsSectionRef.current?.scrollIntoView({ behavior: navigationScroll() })
                  }
                  className="text-left transition hover:opacity-85"
                >
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-secondary">
                    Conquistas
                  </p>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className="font-semibold tabular-nums text-[#F5B749]">
                      {achievementSummary.unlocked_count}/{achievementSummary.total_count}
                    </span>
                    <div className="h-1.5 w-16 overflow-hidden rounded-full bg-elevated">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-accent to-status-installed"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (achievementSummary.unlocked_count /
                                Math.max(1, achievementSummary.total_count)) *
                                100,
                            ),
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                </button>
              )}
            </div>
          </div>

          {/* Right Quick Actions: Favorite, Collections Popover, Gear Manage Menu */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => updateMutation.mutate({ is_favorite: !game.is_favorite })}
              aria-label={game.is_favorite ? 'Remover dos favoritos' : 'Favoritar jogo'}
              title={game.is_favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
              className={`rounded-lg border p-2 transition ${
                game.is_favorite
                  ? 'border-[#F5B749]/60 bg-[#F5B749]/15 text-[#F5B749]'
                  : 'border-subtle-border bg-elevated text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <Star
                data-favorite={game.is_favorite}
                className={`h-4 w-4 ${game.is_favorite ? 'fill-current' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={() => updateMutation.mutate({ is_pinned: !game.is_pinned })}
              aria-label={
                game.is_pinned ? 'Desafixar da barra superior' : 'Fixar na barra superior'
              }
              title={
                game.is_pinned
                  ? 'Desafixar da barra superior'
                  : 'Fixar na barra superior (acesso rápido em 1 clique)'
              }
              className={`rounded-lg border p-2 transition ${
                game.is_pinned
                  ? 'border-accent/60 bg-accent/15 text-accent'
                  : 'border-subtle-border bg-elevated text-ink-secondary hover:text-ink-primary'
              }`}
            >
              <Pin className={`h-4 w-4 ${game.is_pinned ? 'fill-current' : ''}`} />
            </button>

            <div ref={collectionsRef} className="relative">
              <button
                aria-expanded={collectionsMenuOpen}
                type="button"
                onClick={() => {
                  setCollectionsMenuOpen((v) => !v);
                  setManageMenuOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3 py-2 text-xs font-medium text-ink-primary hover:border-accent"
              >
                <FolderHeart className="h-3.5 w-3.5 text-accent" />
                Coleções
                {gameCollectionIds.size > 0 && (
                  <span className="rounded bg-accent/20 px-1.5 text-[10px] font-semibold text-ink-primary">
                    {gameCollectionIds.size}
                  </span>
                )}
              </button>

              {collectionsMenuOpen && (
                <div className="absolute right-0 top-full z-30 mt-1.5 max-h-[45vh] overflow-y-auto w-60 rounded-xl border border-subtle-border bg-surface p-2 shadow-2xl">
                  <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-secondary">
                    Coleções manuais
                  </p>
                  {manualCollections.length === 0 ? (
                    <p className="px-2 py-2 text-xs text-ink-secondary">
                      Nenhuma coleção manual criada ainda. Crie uma na aba Biblioteca.
                    </p>
                  ) : (
                    <div className="max-h-56 space-y-1 overflow-y-auto">
                      {manualCollections.map((col) => {
                        const isMember = gameCollectionIds.has(col.id);
                        return (
                          <button
                            key={col.id}
                            type="button"
                            disabled={toggleCollectionMutation.isPending}
                            onClick={() =>
                              toggleCollectionMutation.mutate({
                                collectionId: col.id,
                                member: isMember,
                              })
                            }
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-ink-primary hover:bg-elevated"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: col.color }}
                              />
                              <span className="truncate">{col.name}</span>
                            </span>
                            {isMember && <Check className="h-3.5 w-3.5 shrink-0 text-[#2FD187]" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div ref={manageRef} className="relative">
              <button
                aria-expanded={manageMenuOpen}
                type="button"
                onClick={() => {
                  setManageMenuOpen((v) => !v);
                  setCollectionsMenuOpen(false);
                }}
                aria-label="Gerenciar jogo"
                className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3 py-2 text-xs font-medium text-ink-primary hover:border-accent"
              >
                <Settings className="h-3.5 w-3.5 text-ink-secondary" />
                Gerenciar
              </button>

              {manageMenuOpen && (
                <div className="absolute right-0 top-full z-30 mt-1.5 max-h-[45vh] overflow-y-auto w-60 rounded-xl border border-subtle-border bg-surface p-1.5 shadow-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setManageMenuOpen(false);
                      setArtworkModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink-primary hover:bg-elevated"
                  >
                    <ImageIcon className="h-3.5 w-3.5 text-accent" />
                    Personalizar artes
                  </button>

                  {primaryInstall && (
                    <button
                      type="button"
                      onClick={() => {
                        setManageMenuOpen(false);
                        openFolderMutation.mutate(primaryInstall.id);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink-primary hover:bg-elevated"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-ink-secondary" />
                      Explorar arquivos locais
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setManageMenuOpen(false);
                      updateMutation.mutate({ is_hidden: !game.is_hidden });
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink-primary hover:bg-elevated"
                  >
                    {game.is_hidden ? (
                      <>
                        <Eye className="h-3.5 w-3.5 text-[#2FD187]" />
                        Mostrar na biblioteca
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3.5 w-3.5 text-ink-secondary" />
                        Ocultar da biblioteca
                      </>
                    )}
                  </button>

                  {isRecompGame && (
                    <>
                      <div className="my-1 border-t border-subtle-border" />
                      <button
                        type="button"
                        onClick={() => void handleRelocateRecompFolder()}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink-primary hover:bg-elevated"
                      >
                        <FolderSync className="h-3.5 w-3.5 text-accent" />
                        Alterar pasta de instalação
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleLocateRecompExe()}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink-primary hover:bg-elevated"
                      >
                        <Settings2 className="h-3.5 w-3.5 text-ink-secondary" />
                        Localizar executável
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleVerifyRecomp()}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink-primary hover:bg-elevated"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-[#2FD187]" />
                        Verificar instalação
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setManageMenuOpen(false);
                          setConfirmRemoveRecomp(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#F7A3AC] hover:bg-[#261217]"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#F05D6C]" />
                        Remover do launcher
                      </button>
                    </>
                  )}

                  {game.is_manual_only && (
                    <>
                      <div className="my-1 border-t border-subtle-border" />
                      <button
                        type="button"
                        onClick={() => {
                          setManageMenuOpen(false);
                          openEditManualGame(game);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink-primary hover:bg-elevated"
                      >
                        <Pencil className="h-3.5 w-3.5 text-accent" />
                        {game.game_kind === 'software' ? 'Editar aplicativo' : 'Editar jogo manual'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setManageMenuOpen(false);
                          setConfirmDeleteManual(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[#F7A3AC] hover:bg-[#261217]"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#F05D6C]" />
                        Remover {game.game_kind === 'software' ? 'aplicativo' : 'jogo manual'}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {!embedded && (
        <nav
          aria-label="Seções do jogo"
          className="sticky top-[var(--game-actions-height)] z-20 flex gap-2 overflow-x-auto border-y border-subtle-border bg-canvas/95 px-6 py-3 backdrop-blur-xl"
        >
          {['Sobre', 'Galeria', 'Plataformas', 'Conquistas', 'Sessões', 'Organização'].map(
            (label) => (
              <button
                key={label}
                type="button"
                className="shrink-0 rounded-lg px-3 py-2 text-sm font-semibold text-ink-secondary hover:bg-elevated hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-accent motion-safe:transition-colors aria-[current=location]:bg-elevated aria-[current=location]:text-accent"
                aria-current={detailSection === label ? 'location' : undefined}
                onClick={(event) => {
                  setDetailSection(label);
                  const section = event.currentTarget
                    .closest('nav')
                    ?.nextElementSibling?.querySelector<HTMLElement>(`[data-detail="${label}"]`);
                  section?.focus({ preventScroll: true });
                  section?.scrollIntoView({
                    block: 'start',
                    behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                      ? 'instant'
                      : 'smooth',
                  });
                }}
              >
                {label}
              </button>
            ),
          )}
        </nav>
      )}
      {/* Body Grid */}
      <div className="grid grid-cols-1 gap-6 p-6 xl:grid-cols-3">
        <section className="min-w-0 space-y-6 xl:col-span-2">
          {recompFeedback && <Notice>{recompFeedback}</Notice>}

          {/* Steam Achievement Showcase Strip */}
          {achievementSummary && achievementSummary.total_count > 0 && (
            <div className="rounded-xl border border-subtle-border bg-gradient-to-br from-[#131926] to-[#0F131D] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Trophy className="h-4 w-4 text-[#F5B749]" />
                  <h2 className="text-sm font-semibold text-ink-primary">Vitrine de Conquistas</h2>
                  <span className="rounded-full bg-[#F5B749]/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#F5B749]">
                    {achievementSummary.unlocked_count} de {achievementSummary.total_count} (
                    {Math.round(
                      (achievementSummary.unlocked_count /
                        Math.max(1, achievementSummary.total_count)) *
                        100,
                    )}
                    %)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    achievementsSectionRef.current?.scrollIntoView({ behavior: navigationScroll() })
                  }
                  className="text-xs font-medium text-[#7AA2FF] hover:underline"
                >
                  Ver todas
                </button>
              </div>

              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-elevated">
                <div
                  className={`h-full rounded-full transition-all ${
                    achievementSummary.unlocked_count === achievementSummary.total_count
                      ? 'bg-gradient-to-r from-[#F5B749] to-[#FFD67A]'
                      : 'bg-gradient-to-r from-accent to-status-installed'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (achievementSummary.unlocked_count /
                          Math.max(1, achievementSummary.total_count)) *
                          100,
                      ),
                    )}%`,
                  }}
                />
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-ink-secondary">
                    Últimas desbloqueadas
                  </p>
                  {recentUnlockedAchievements.length === 0 ? (
                    <p className="mt-2 text-xs text-ink-secondary">
                      Nenhuma conquista desbloqueada ainda neste título.
                    </p>
                  ) : (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {recentUnlockedAchievements.map((ach) => (
                        <div
                          key={ach.id}
                          title={`${ach.name}${ach.description ? ` — ${ach.description}` : ''}`}
                          className="group relative h-11 w-11 overflow-hidden rounded-lg border border-[#F5B749]/40 bg-canvas p-0.5"
                        >
                          {ach.icon_unlocked_url ? (
                            <img
                              src={ach.icon_unlocked_url}
                              alt={ach.name}
                              loading="lazy"
                              className="h-full w-full rounded object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#F5B749]">
                              <Trophy className="h-4 w-4" />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {nextRecommendedAchievement && (
                  <div className="rounded-lg border border-subtle-border bg-canvas/90 p-3">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#7AA2FF]">
                      <Sparkles className="h-3 w-3" />
                      Próxima conquista recomendada
                    </p>
                    <div className="mt-2 flex items-center gap-3">
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md border border-subtle-border bg-elevated">
                        {nextRecommendedAchievement.icon_locked_url ||
                        nextRecommendedAchievement.icon_unlocked_url ? (
                          <img
                            src={
                              nextRecommendedAchievement.icon_locked_url ??
                              nextRecommendedAchievement.icon_unlocked_url ??
                              ''
                            }
                            alt={nextRecommendedAchievement.name}
                            className="h-full w-full object-cover opacity-75 grayscale"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-ink-secondary">
                            <Trophy className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-ink-primary">
                          {nextRecommendedAchievement.name}
                        </p>
                        {nextRecommendedAchievement.description && (
                          <p className="line-clamp-2 text-[11px] text-ink-secondary">
                            {nextRecommendedAchievement.description}
                          </p>
                        )}
                        {nextRecommendedAchievement.rarity_percent != null && (
                          <p className="mt-0.5 text-[10px] text-ink-secondary tabular-nums">
                            {nextRecommendedAchievement.rarity_percent.toFixed(1)}% dos jogadores
                            possuem
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {discs.length > 0 && (
            <div className="rounded-xl border border-subtle-border bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Disc3 className="h-4 w-4 text-accent" />
                  <h2 className="text-sm font-semibold text-ink-primary">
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
                      className="inline-flex items-center gap-1.5 rounded-lg action-accent px-3 py-1.5 text-xs font-semibold"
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-accent/45 bg-accent/15 px-3 py-1.5 text-xs font-medium text-ink-primary hover:bg-accent/25 disabled:opacity-50"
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
                            : 'border-subtle-border bg-canvas'
                          : 'border-[#F05D6C]/35 bg-[#261217]/50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink-primary">{disc.disc_label}</span>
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
                            <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-ink-primary">
                              Último jogado
                            </span>
                          )}
                          {disc.size_bytes != null && disc.size_bytes > 0 && (
                            <span className="tabular-nums text-[11px] text-ink-secondary">
                              {formatBytes(disc.size_bytes)}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 truncate font-mono text-[11px] text-ink-secondary">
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
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3 py-1.5 text-xs font-medium text-ink-primary hover:border-accent"
                        >
                          <Play className="h-3 w-3 fill-current text-accent" />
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

          <div
            data-detail="Sobre"
            tabIndex={-1}
            className="rounded-2xl border border-subtle-border bg-surface p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink-primary">Sobre o jogo</h2>
              {!editingReleaseDate && (
                <button
                  type="button"
                  onClick={() => {
                    setReleaseDateDraft(game.release_date ?? '');
                    setEditingReleaseDate(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-subtle-border bg-canvas px-2 py-1 text-[11px] text-ink-secondary transition hover:border-accent hover:text-ink-primary"
                >
                  <Pencil className="h-3 w-3" />
                  {game.release_date ? 'Editar ano' : 'Definir ano de lançamento'}
                </button>
              )}
            </div>
            <button
              type="button"
              className="console-button mt-3"
              onClick={() => setDescriptionOpen(true)}
            >
              Buscar ou editar descrição
            </button>
            <DescriptionSourceLabel gameId={game.id} />
            {game.description && (
              <p className="mt-4 type-body text-ink-primary">{game.description}</p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-ink-secondary">
              {game.developer && (
                <span>
                  <strong className="text-ink-primary">Estúdio:</strong> {game.developer}
                </span>
              )}
              {game.publisher && (
                <span>
                  <strong className="text-ink-primary">Publicadora:</strong> {game.publisher}
                </span>
              )}
              {game.provider_games.some((pg) =>
                ['recomps', 'classics', 'gamewave', 'manual', 'hydra'].includes(pg.provider_id),
              ) &&
                (() => {
                  const retroPg = game.provider_games.find((pg) =>
                    ['recomps', 'classics', 'gamewave', 'manual', 'hydra'].includes(pg.provider_id),
                  );
                  let currentSys = retroPg?.commercial_origin ?? '';
                  if (!currentSys && retroPg?.source_metadata_json) {
                    try {
                      const parsed = JSON.parse(retroPg.source_metadata_json) as {
                        system_name?: string;
                        source_platform?: string;
                      };
                      currentSys = parsed.system_name ?? parsed.source_platform ?? '';
                    } catch {
                      // ignore invalid JSON
                    }
                  }
                  return (
                    <label className="inline-flex items-center gap-2">
                      <strong className="text-ink-primary">Plataforma:</strong>
                      <select
                        value={currentSys}
                        disabled={updateMutation.isPending}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateMutation.mutate({ system_name: val || null });
                        }}
                        className="rounded-md border border-subtle-border bg-canvas px-2 py-0.5 text-xs text-ink-primary focus:border-accent focus:outline-none"
                      >
                        <option value="">Selecionar console…</option>
                        {CONSOLE_SYSTEM_OPTIONS.map((sys) => (
                          <option key={sys} value={sys}>
                            {sys}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })()}
              {game.provider_games.some((pg) =>
                ['recomps', 'classics', 'gamewave', 'manual', 'hydra'].includes(pg.provider_id),
              ) &&
                (() => {
                  const retroPg = game.provider_games.find((pg) =>
                    ['recomps', 'classics', 'gamewave', 'manual', 'hydra'].includes(pg.provider_id),
                  );
                  let currentSys = retroPg?.commercial_origin ?? '';
                  if (!currentSys && retroPg?.source_metadata_json) {
                    try {
                      const parsed = JSON.parse(retroPg.source_metadata_json) as {
                        system_name?: string;
                        source_platform?: string;
                      };
                      currentSys = parsed.system_name ?? parsed.source_platform ?? '';
                    } catch {
                      // ignore invalid JSON
                    }
                  }
                  return (
                    <label className="inline-flex items-center gap-2">
                      <strong className="text-ink-primary">Plataforma:</strong>
                      <select
                        value={currentSys}
                        disabled={updateMutation.isPending}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateMutation.mutate({ system_name: val || null });
                        }}
                        className="rounded-md border border-subtle-border bg-canvas px-2 py-0.5 text-xs text-ink-primary focus:border-accent focus:outline-none"
                      >
                        <option value="">Selecionar console…</option>
                        {CONSOLE_SYSTEM_OPTIONS.map((sys) => (
                          <option key={sys} value={sys}>
                            {sys}
                          </option>
                        ))}
                      </select>
                    </label>
                  );
                })()}
              {editingReleaseDate ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = releaseDateDraft.trim();
                    updateMutation.mutate(
                      { release_date: trimmed ? trimmed : null },
                      {
                        onSuccess: () => setEditingReleaseDate(false),
                      },
                    );
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <label htmlFor="release-date-input" className="font-semibold text-ink-primary">
                    Lançamento:
                  </label>
                  <input
                    id="release-date-input"
                    type="text"
                    value={releaseDateDraft}
                    onChange={(e) => setReleaseDateDraft(e.target.value)}
                    placeholder="Ex.: 1998 ou 2004-10-26"
                    className="w-44 rounded-md border border-subtle-border bg-canvas px-2.5 py-1 text-xs text-ink-primary placeholder:text-ink-secondary focus:border-accent focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={updateMutation.isPending}
                    className="rounded-md action-accent px-2.5 py-1 text-[11px] font-semibold"
                  >
                    Salvar
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingReleaseDate(false)}
                    className="rounded-md border border-subtle-border bg-canvas px-2 py-1 text-[11px] text-ink-secondary hover:text-white"
                  >
                    Cancelar
                  </button>
                </form>
              ) : (
                <span>
                  <strong className="text-ink-primary">Lançamento:</strong>{' '}
                  {game.release_date ?? (
                    <span className="text-ink-secondary">
                      Não informado (usado para ordenar sagas)
                    </span>
                  )}
                </span>
              )}
            </div>
            {game.genres.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {game.genres.map((genre) => (
                  <span
                    key={genre}
                    className="rounded-md border border-subtle-border bg-canvas px-2 py-0.5 text-[11px] text-ink-secondary"
                  >
                    {genre}
                  </span>
                ))}
              </div>
            )}
          </div>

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

          <div data-detail="Galeria" tabIndex={-1} className="space-y-5">
            {' '}
            <GameMediaGallery gameId={game.id} onChooseReference={() => setDescriptionOpen(true)} />
            <GameScreenshotsSection gameId={game.id} />
            <GameDlcSection
              key={game.id}
              gameId={game.id}
              providerId={game.preferred_provider_id}
              providers={game.provider_games.map((pg) => pg.provider_id)}
            />
          </div>
          <div
            data-detail="Plataformas"
            tabIndex={-1}
            className="rounded-2xl border border-subtle-border bg-surface p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink-primary">
                Plataformas e instalações ({game.provider_games.length})
              </h2>
              {game.can_ungroup && (
                <span className="rounded bg-accent/15 px-2 py-0.5 text-[11px] text-ink-primary">
                  Agrupado multiplataforma
                </span>
              )}
            </div>

            <div className="mt-3 space-y-3">
              {game.provider_games.map((pg, position) => {
                const extras =
                  game.provider_games.findIndex((item) => item.provider_id === pg.provider_id) ===
                  position
                    ? game.extras?.filter((extra) => extra.provider_id === pg.provider_id)
                    : undefined;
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
                        ? 'border-accent/50 bg-[#0F1624]'
                        : 'border-subtle-border bg-canvas'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <HardDrive className="h-4 w-4 text-accent" />
                          <span className="text-xs font-semibold text-ink-primary">
                            {providerDisplayName(pg.provider_id)}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              isInstalled
                                ? 'bg-[#2FD187]/15 text-[#2FD187]'
                                : 'bg-[#232B3D] text-ink-secondary'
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
                            <span className="inline-flex items-center gap-1 rounded bg-accent/20 px-1.5 py-0.5 text-[10px] font-medium text-ink-primary">
                              <Check className="h-2.5 w-2.5" />
                              Padrão
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-ink-secondary">
                          ID {pg.external_id}
                          {pg.playtime_seconds != null && pg.playtime_seconds > 0
                            ? ` · Tempo oficial: ${formatPlaytime(pg.playtime_seconds)}`
                            : ''}
                          {inst?.size_bytes != null ? ` · ${formatBytes(inst.size_bytes)}` : ''}
                        </p>
                        {inst && (
                          <p className="break-all text-[11px] text-ink-secondary">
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
                                    ? 'border-accent/35 bg-accent/10 text-ink-primary'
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
                            className="inline-flex items-center gap-1 rounded-md action-accent px-2.5 py-1.5 text-xs font-semibold"
                          >
                            <Play className="h-3 w-3 fill-current" />
                            {game.game_kind === 'software' ? 'Abrir' : 'Jogar'}
                          </button>
                        )}
                        {!isInstalled && supportsRemoteInstall && (
                          <button
                            type="button"
                            onClick={() => installMutation.mutate(pg.provider_id)}
                            className="inline-flex items-center gap-1 rounded-md bg-accent/15 px-2.5 py-1.5 text-xs font-medium text-ink-primary hover:bg-accent/25"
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
                            className="rounded-md border border-subtle-border bg-elevated px-2.5 py-1.5 text-xs text-ink-primary hover:border-[#3A4868]"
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
                            className="inline-flex items-center gap-1 rounded-md border border-subtle-border bg-surface px-2 py-1.5 text-xs text-ink-secondary hover:text-ink-primary"
                          >
                            <Unlink className="h-3 w-3" />
                            Desagrupar
                          </button>
                        )}
                      </div>
                    </div>
                    {extras?.length ? (
                      <div className="mt-4 space-y-2 border-t border-subtle-border pt-3">
                        <h4 className="text-xs font-semibold text-ink-secondary">
                          Ferramentas e complementos
                        </h4>
                        {extras.map((extra) => (
                          <div
                            key={extra.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2"
                          >
                            <span className="text-sm text-ink-primary">{extra.title}</span>
                            {extra.installation_id ? (
                              <button
                                type="button"
                                className="rounded-lg border border-subtle-border px-3 py-1.5 text-xs hover:border-accent"
                                disabled={launchMutation.isPending}
                                onClick={() => launchMutation.mutate(extra)}
                              >
                                Abrir
                              </button>
                            ) : supportsRemoteInstall && pg.provider_id !== 'xbox' ? (
                              <button
                                type="button"
                                className="rounded-lg border border-subtle-border px-3 py-1.5 text-xs hover:border-accent"
                                disabled={installMutation.isPending}
                                onClick={() => installMutation.mutate(extra)}
                              >
                                Instalar
                              </button>
                            ) : (
                              <span className="text-xs text-ink-secondary">Na plataforma</span>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : null}{' '}
                  </div>
                );
              })}
            </div>
          </div>

          <div
            data-detail="Conquistas"
            tabIndex={-1}
            ref={achievementsSectionRef}
            id="game-achievements-section"
          >
            <GameAchievementsCard
              gameId={game.id}
              hasSteamLink={game.provider_games.some((pg) => pg.provider_id === 'steam')}
            />
          </div>

          {/* Diário de Sessões do Jogo */}
          <div
            data-detail="Sessões"
            tabIndex={-1}
            className="rounded-2xl border border-subtle-border bg-surface p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-accent" />
                <h2 className="text-sm font-semibold text-ink-primary">
                  Diário de Sessões ({sessions.length})
                </h2>
              </div>
              <span className="text-[11px] text-ink-secondary">Monitoramento passivo NEXUS</span>
            </div>

            {sessions.length === 0 ? (
              <p className="mt-3 text-xs text-ink-secondary">
                Nenhuma sessão registrada pelo monitor passivo do NEXUS para este jogo ainda.
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {sessions.map((sess) => (
                  <div
                    key={sess.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-subtle-border bg-canvas px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <Clock className="h-3.5 w-3.5 text-accent" />
                      <div>
                        <p className="font-medium text-ink-primary">
                          {formatDateTimePtBr(sess.started_at)}
                        </p>
                        {sess.exe_name && (
                          <p className="font-mono text-[10px] text-ink-secondary">
                            {sess.exe_name}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold tabular-nums text-[#2FD187]">
                        {formatPlaytime(sess.duration_seconds)}
                      </span>
                      <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-ink-secondary">
                        {sess.status === 'active'
                          ? 'Em andamento'
                          : sess.status === 'recovered'
                            ? 'Recuperada'
                            : 'Concluída'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-subtle-border bg-surface p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink-primary">Notas pessoais</h2>
              {notesSaved && <span className="text-xs text-[#2FD187]">Salvo localmente</span>}
            </div>
            <textarea
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              rows={4}
              placeholder="Anote configurações, builds, mods ou lembretes sobre este jogo..."
              className="mt-3 w-full rounded-lg border border-subtle-border bg-canvas p-3 text-sm text-ink-primary placeholder:text-[#5B6780] focus:border-accent focus:outline-none"
            />
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                disabled={updateMutation.isPending}
                onClick={handleSaveNotes}
                className="inline-flex items-center gap-1.5 rounded-lg bg-elevated px-3.5 py-2 text-xs font-medium text-ink-primary hover:bg-[#232B3D]"
              >
                <Save className="h-3.5 w-3.5" />
                Salvar notas
              </button>
            </div>
          </div>
        </section>

        {/* Right Sidebar: Backlog Status, Tags & Collections */}
        <aside data-detail="Organização" tabIndex={-1} className="min-w-0 space-y-6">
          <div className="rounded-2xl border border-subtle-border bg-surface p-5 shadow-lg">
            <h2 className="text-sm font-bold text-ink-primary">Status na biblioteca</h2>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {BACKLOG_OPTIONS.map((status) => {
                const active = game.backlog_status === status;
                const meta = STATUS_STYLE[status];
                const Icon = meta.icon;
                return (
                  <button
                    key={status}
                    type="button"
                    disabled={updateMutation.isPending}
                    onClick={() => updateMutation.mutate({ backlog_status: status })}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-all ${
                      active
                        ? 'border-accent bg-accent/15 text-ink-primary shadow-sm ring-1 ring-accent/40'
                        : 'border-subtle-border bg-canvas/70 text-ink-secondary hover:border-accent/50 hover:text-ink-primary'
                    }`}
                  >
                    <Icon className={`h-3.5 w-3.5 shrink-0 ${meta.color}`} />
                    <span className="truncate">{BACKLOG_LABELS[status]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {(() => {
            const retroPg = game.provider_games.find((pg) =>
              ['classics', 'recomps', 'gamewave', 'hydra', 'manual', 'local'].includes(
                pg.provider_id,
              ),
            );
            if (!retroPg) return null;
            let currentSys = retroPg.commercial_origin ?? '';
            if (!currentSys && retroPg.source_metadata_json) {
              try {
                const parsed = JSON.parse(retroPg.source_metadata_json) as {
                  system_name?: string;
                  source_platform?: string;
                };
                currentSys = parsed.system_name ?? parsed.source_platform ?? '';
              } catch {
                /* ignore invalid json */
              }
            }
            const currentKey = currentSys ? retroSystemKey(currentSys) : 'other';
            return (
              <div className="rounded-2xl border border-subtle-border bg-surface p-5 shadow-lg">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-ink-primary">Plataforma / Console</h2>
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-canvas px-2.5 py-1 text-[11px] font-semibold text-ink-primary">
                    <span className="flex h-4 w-4 items-center justify-center [&>img]:max-h-4 [&>img]:max-w-4 [&>img]:object-contain">
                      <RetroSystemArt system={currentKey} kind="color" />
                    </span>
                    {currentSys || 'Não definido'}
                  </span>
                </div>
                <div className="mt-4 space-y-3">
                  {CONSOLE_SYSTEM_FAMILIES.map((family) => (
                    <div key={family.id}>
                      <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-secondary">
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: family.accent }}
                        />
                        {family.label}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {family.systems.map((sys) => {
                          const sysKey = retroSystemKey(sys);
                          const isCurrent = currentSys === sys;
                          return (
                            <button
                              key={sys}
                              type="button"
                              disabled={updateMutation.isPending}
                              onClick={() => updateMutation.mutate({ system_name: sys })}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                                isCurrent
                                  ? 'border-accent bg-accent/15 text-ink-primary ring-1 ring-accent/40'
                                  : 'border-subtle-border bg-canvas/70 text-ink-secondary hover:border-accent/50 hover:text-ink-primary'
                              }`}
                            >
                              <span className="flex h-4 w-4 items-center justify-center [&>img]:max-h-4 [&>img]:max-w-4 [&>img]:object-contain">
                                <RetroSystemArt system={sysKey} kind="color" />
                              </span>
                              <span>{sys}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Tags Personalizadas */}
          <div className="rounded-xl border border-subtle-border bg-surface p-5">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink-primary">Tags Personalizadas</h2>
            </div>

            {gameTags.length === 0 ? (
              <p className="mt-2.5 text-xs text-ink-secondary">
                Nenhuma tag associada. Adicione tags para filtrar ou criar coleções dinâmicas.
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {gameTags.map((tag) => (
                  <span
                    key={tag.id}
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium text-ink-primary"
                    style={{
                      borderColor: `${tag.color}66`,
                      backgroundColor: `${tag.color}22`,
                    }}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tag.color }} />
                    {tag.name}
                    <button
                      type="button"
                      aria-label={`Remover tag ${tag.name}`}
                      onClick={() => removeTagFromGameMutation.mutate(tag.id)}
                      className="ml-0.5 text-ink-secondary hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {availableTagsToAdd.length > 0 && (
              <div className="mt-3">
                <p className="text-[11px] text-ink-secondary">Adicionar tag existente:</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {availableTagsToAdd.slice(0, 12).map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => addTagToGameMutation.mutate(tag.id)}
                      className="inline-flex items-center gap-1 rounded-full border border-subtle-border bg-canvas px-2 py-0.5 text-[11px] text-ink-secondary hover:border-accent hover:text-ink-primary"
                    >
                      <Plus className="h-2.5 w-2.5" />
                      {tag.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newTagName.trim()) return;
                createAndAssignTagMutation.mutate();
              }}
              className="mt-4 space-y-2 border-t border-subtle-border pt-3"
            >
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder="Nova tag (ex: Coop, Zerar)..."
                  className="min-w-0 flex-1 rounded-lg border border-subtle-border bg-canvas px-2.5 py-1.5 text-xs text-ink-primary placeholder:text-[#5B6780] focus:border-accent focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newTagName.trim() || createAndAssignTagMutation.isPending}
                  className="inline-flex items-center gap-1 rounded-lg action-accent px-3 py-1.5 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Criar
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                {TAG_PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Cor ${c}`}
                    onClick={() => setNewTagColor(c)}
                    className={`h-4 w-4 rounded-full transition ${
                      newTagColor === c
                        ? 'ring-2 ring-white ring-offset-1 ring-offset-[#11151E]'
                        : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </form>
          </div>

          {/* Coleções do jogo */}
          <div className="rounded-xl border border-subtle-border bg-surface p-5">
            <div className="flex items-center gap-2">
              <FolderHeart className="h-4 w-4 text-accent" />
              <h2 className="text-sm font-semibold text-ink-primary">Coleções</h2>
            </div>

            {manualCollections.length === 0 ? (
              <p className="mt-2.5 text-xs text-ink-secondary">
                Crie coleções manuais ou dinâmicas na página Biblioteca para organizar seus jogos.
              </p>
            ) : (
              <div className="mt-3 space-y-1.5">
                {manualCollections.map((col) => {
                  const isMember = gameCollectionIds.has(col.id);
                  return (
                    <button
                      key={col.id}
                      type="button"
                      disabled={toggleCollectionMutation.isPending}
                      onClick={() =>
                        toggleCollectionMutation.mutate({
                          collectionId: col.id,
                          member: isMember,
                        })
                      }
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                        isMember
                          ? 'border-accent/50 bg-[#142038] text-ink-primary'
                          : 'border-subtle-border bg-canvas text-ink-secondary hover:text-ink-primary'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: col.color }}
                        />
                        <span className="truncate font-medium">{col.name}</span>
                      </span>
                      {isMember ? (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[#2FD187]" />
                      ) : (
                        <Plus className="h-3.5 w-3.5 shrink-0 text-ink-secondary" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>

      {descriptionOpen && (
        <DescriptionEditor game={game} onClose={() => setDescriptionOpen(false)} />
      )}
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
          <div className="w-full max-w-md rounded-xl border border-subtle-border bg-surface p-6 shadow-2xl">
            <h2 className="text-base font-semibold text-ink-primary">
              Remover {game.game_kind === 'software' ? 'aplicativo' : 'jogo manual'}?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
              O registro de <strong className="text-ink-primary">{game.canonical_title}</strong>{' '}
              será removido da biblioteca do NEXUS. Os arquivos no disco serão preservados.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteManual(false)}
                className="rounded-lg border border-subtle-border px-4 py-2 text-xs text-ink-secondary hover:text-ink-primary"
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
          <div className="w-full max-w-md rounded-xl border border-subtle-border bg-surface p-6 shadow-2xl">
            <h2 className="text-base font-semibold text-ink-primary">
              Abrir desinstalação no {providerDisplayName(confirmUninstallProvider)}?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
              O NEXUS nunca apaga arquivos diretamente. Vamos acionar o diálogo oficial de
              desinstalação do {providerDisplayName(confirmUninstallProvider)} para{' '}
              <strong className="text-ink-primary">{game.canonical_title}</strong>.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmUninstallProvider(null)}
                className="rounded-lg border border-subtle-border px-4 py-2 text-xs text-ink-secondary hover:text-ink-primary"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={uninstallMutation.isPending}
                onClick={() => uninstallMutation.mutate(confirmUninstallProvider)}
                className="rounded-lg bg-[#F05D6C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#DC4B5A] disabled:opacity-50"
              >
                {uninstallMutation.isPending ? 'Abrindo...' : 'Continuar no launcher oficial'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
