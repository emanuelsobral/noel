import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  Cloud,
  Download,
  Gamepad2,
  Heart,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Swords,
  Trophy,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useConsoleFocus } from '../hooks/useConsoleFocus';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import { consoleAchievementProvider, consoleAchievements } from '../lib/consoleAchievements';
import { playConsoleSound } from '../lib/consoleAudio';
import { CONSOLE_SYSTEM_FAMILIES, retroSystemKey } from '../lib/consoleRetro';
import {
  formatBytes,
  formatDateTimePtBr,
  formatPlaytime,
  providerDisplayName,
} from '../lib/format';
import { nexusApi } from '../lib/ipc';
import type { BacklogStatus } from '../types/ipc';
import { ArtworkPickerModal } from './ArtworkPickerModal';
import { ConsoleModalControls } from './ConsoleModalControls';
import { ControllerButton } from './ControllerButton';
import { DescriptionEditor, DescriptionSourceLabel } from './DescriptionEditor';
import { GameArtwork } from './GameArtwork';
import { GameDlcSection } from './GameDlcSection';
import { GalleryOptions, GameMediaGallery } from './GameMediaGallery';
import { ProviderIcon } from './ProviderIcon';
import { RemoveRecompModal } from './RemoveRecompModal';
import { RetroSystemArt } from './RetroSystemShelf';

const TABS = ['Visão geral', 'Conquistas', 'Sessões', 'Configurações'];
const FILTERS = ['Todas', 'Desbloqueadas', 'Pendentes'];
const STATUS: Array<[BacklogStatus, string, typeof Play, string]> = [
  ['never_played', 'Nunca jogado', CircleDashed, '#94A3B8'],
  ['plan_to_play', 'Quero jogar', Bookmark, '#A855F7'],
  ['playing', 'Jogando', Play, '#4C82FF'],
  ['paused', 'Pausado', Pause, '#F5B749'],
  ['completed', 'Zerado', CheckCircle2, '#38BDF8'],
  ['completed_100', 'Completado 100%', Trophy, '#2FD187'],
  ['replaying', 'Rejogando', RotateCcw, '#818CF8'],
  ['dropped', 'Abandonado', XCircle, '#F05D6C'],
];
const INSTALL_PROVIDERS = ['steam', 'gog', 'epic', 'ubisoft', 'ea', 'xbox'];

export function ConsoleGameDetailOverlay({
  gameId,
  onClose,
  onNotify,
  initialTab = 0,
  achievementStore,
}: {
  gameId: string;
  onClose: () => void;
  onNotify: (message: string) => void;
  initialTab?: number;
  achievementStore?: string;
}) {
  const queryClient = useQueryClient();
  const root = useRef<HTMLDivElement>(null);
  const scrollArea = useRef<HTMLDivElement>(null);
  const [modal, setModal] = useState<'artwork' | 'remove' | 'description' | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [platformPickerOpen, setPlatformPickerOpen] = useState(false);
  const [statusPickerOpen, setStatusPickerOpen] = useState(false);
  const [requestedTab, setTab] = useState(initialTab);
  const [filter, setFilter] = useState(0);
  const focusAchievementList = useRef(initialTab === 1);
  const [provider, setProvider] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [selectedAchievement, setSelectedAchievement] = useState<string | null>(null);
  const detail = useQuery({
    queryKey: ['game-detail', gameId],
    queryFn: () => nexusApi.getGameDetail(gameId),
  });

  useEffect(() => {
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
  const achievements = useQuery({
    queryKey: ['game-achievements', gameId],
    queryFn: () => nexusApi.getGameAchievements(gameId),
  });
  const hasAchievements = Boolean(achievements.data?.achievements.length);
  const tab = requestedTab === 1 && achievements.isSuccess && !hasAchievements ? 0 : requestedTab;
  const sections = hasAchievements ? [0, 1, 2, 3] : [0, 2, 3];
  const previousSection = useRef(0);
  const openSection = (index: number) => {
    focusAchievementList.current = index === 1;
    if (index === 3 && tab !== 3) previousSection.current = tab;
    setTab(index);
    scrollArea.current?.scrollTo({ top: 0 });
    focus.select(
      root.current?.querySelector<HTMLButtonElement>(`[data-detail-section="${index}"]`) ??
        undefined,
      false,
    );
  };
  const switchSection = (step: number) =>
    openSection(sections[(sections.indexOf(tab) + step + sections.length) % sections.length]);
  const sessions = useQuery({
    queryKey: ['game-play-sessions', gameId],
    queryFn: () => nexusApi.listGamePlaySessions(gameId),
    enabled: tab === 2,
  });
  const game = detail.data;
  const description = useQuery({
    queryKey: ['game-description', gameId],
    queryFn: async () => {
      const enriched = await nexusApi.fillMissingGameDescription(gameId);
      if (enriched.description?.trim()) queryClient.setQueryData(['game-detail', gameId], enriched);
      return enriched.description;
    },
    enabled: Boolean(game) && !game?.description?.trim(),
    staleTime: Infinity,
    retry: false,
  });
  const stores = Array.from(new Set(game?.provider_games.map((item) => item.provider_id) ?? []));
  const currentProvider = provider ?? game?.preferred_provider_id ?? stores[0] ?? 'steam';
  const installation = game?.installations.find(
    (item) => item.provider_id === currentProvider && item.install_state === 'installed',
  );
  const owned = game?.provider_games.some(
    (item) =>
      item.provider_id === currentProvider && item.entitlement_type !== 'former_subscription',
  );
  const canInstall = !installation && owned && INSTALL_PROVIDERS.includes(currentProvider);
  const achievementProvider =
    consoleAchievementProvider(
      achievements.data?.achievements ?? [],
      achievementStore ?? currentProvider,
    ) ?? currentProvider;
  const allAchievements = consoleAchievements(
    achievements.data?.achievements ?? [],
    achievementProvider,
  );
  const unlocked = allAchievements.filter((item) => item.is_unlocked).length;
  const visible = allAchievements.filter(
    (item) => filter === 0 || (filter === 1 ? item.is_unlocked : !item.is_unlocked),
  );
  const selected = visible.find((item) => item.id === selectedAchievement) ?? visible[0];
  const report = (message: string) => {
    setFeedback(message);
    onNotify(message);
  };
  const refresh = () => {
    for (const key of [['game-detail', gameId], ['games'], ['dashboard'], ['gamer-statistics']])
      void queryClient.invalidateQueries({ queryKey: key });
  };
  const action = useMutation({
    mutationFn: async (kind: 'play' | 'install' | 'folder' | 'favorite' | 'preferred') => {
      if (kind === 'play') {
        playConsoleSound('launch');
        const result = await nexusApi.launchGame(gameId, installation?.id);
        return result.message || 'Iniciando jogo…';
      }
      if (kind === 'install') {
        await nexusApi.requestInstallGame(gameId, currentProvider);
        return `Instalação aberta no ${providerDisplayName(currentProvider)}. Conclua no launcher.`;
      }
      if (kind === 'folder') {
        await nexusApi.openInstallationFolder(gameId, installation?.id);
        return 'Pasta aberta.';
      }
      if (kind === 'preferred') {
        await nexusApi.setPreferredPlatform(gameId, currentProvider, installation?.id ?? null);
        return 'Loja padrão atualizada.';
      }
      await nexusApi.updateGameUserData(gameId, { is_favorite: !game?.is_favorite });
      return game?.is_favorite ? 'Removido dos favoritos.' : 'Adicionado aos favoritos.';
    },
    onSuccess: (message) => {
      report(message);
      refresh();
    },
    onError: (error) => report(String(error)),
  });
  const updateStatus = useMutation({
    mutationFn: (status: BacklogStatus) =>
      nexusApi.updateGameUserData(gameId, { backlog_status: status }),
    onSuccess: refresh,
    onError: (error) => report(String(error)),
  });
  const sync = useMutation({
    mutationFn: () => nexusApi.syncSteamGameAchievements(gameId),
    onSuccess: (result) => {
      report(
        result.warning ??
          `${result.achievements_upserted} conquistas atualizadas. Tradução conforme disponibilidade na Steam.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['game-achievements', gameId] });
      void queryClient.invalidateQueries({ queryKey: ['achievements-overview'] });
    },
    onError: (error) => report(String(error)),
  });
  const removal = useMutation({
    mutationFn: (deleteHistory: boolean) =>
      nexusApi.removeRecompFromLauncher(gameId, deleteHistory),
    onSuccess: () => {
      for (const key of [
        'games',
        'dashboard',
        'storage',
        'gamer-statistics',
        'achievements-overview',
        'reimport-exclusions',
      ])
        void queryClient.invalidateQueries({ queryKey: [key] });
      onClose();
    },
    onError: (error) => {
      setModal(null);
      report(String(error));
    },
  });
  const focus = useConsoleFocus(
    root,
    `${game?.id ?? 'loading'}:${tab}:${filter}`,
    undefined,
    !modal && !lightboxOpen,
  );
  useLayoutEffect(() => {
    if (!focusAchievementList.current || tab !== 1 || !game || !achievements.isSuccess) return;
    const target =
      root.current?.querySelector<HTMLButtonElement>('.console-achievement') ??
      root.current?.querySelector<HTMLButtonElement>(
        '[data-achievement-filter][aria-pressed="true"]',
      );
    if (target) {
      focusAchievementList.current = false;
      focus.select(target);
    }
  });
  const changeAchievementFilter = (index: number) => {
    focusAchievementList.current = true;
    setFilter(index);
    setSelectedAchievement(null);
  };
  const moveAcross = (direction: 'left' | 'right') => {
    const shelf = root.current?.querySelector('[data-gallery-shelf][data-console-focused="true"]');
    const arrow = direction === 'left' ? 'Imagem anterior' : 'Próxima imagem';
    const control = shelf?.parentElement?.querySelector<HTMLButtonElement>(
      `button[aria-label="${arrow}"]`,
    );
    if (control) control.click();
    else focus.move(direction);
  };
  const moveVertically = (direction: 'up' | 'down') => {
    const selected = root.current?.querySelector('[data-console-focused="true"]');
    const destination =
      direction === 'down' && selected?.closest('.detail-actions')
        ? '[data-gallery-shelf]'
        : direction === 'up' && selected?.hasAttribute('data-gallery-shelf')
          ? '.detail-actions button:not(:disabled)'
          : null;
    const target = destination && root.current?.querySelector<HTMLButtonElement>(destination);
    if (!target) return focus.move(direction);
    focus.select(target);
  };
  useConsoleGamepad(
    {
      onLeft: () => moveAcross('left'),
      onRight: () => moveAcross('right'),
      onUp: () => moveVertically('up'),
      onDown: () => moveVertically('down'),
      onConfirm: focus.confirm,
      onBack: () => (tab === 3 ? openSection(previousSection.current) : onClose()),
      onActionY: () => {
        if (game) openSection(tab === 3 ? previousSection.current : 3);
      },
      onPrevTab: () => switchSection(-1),
      onNextTab: () => switchSection(1),
      onPrevSubTab: () => {
        if (tab === 1) changeAchievementFilter((filter + 2) % 3);
      },
      onNextSubTab: () => {
        if (tab === 1) changeAchievementFilter((filter + 1) % 3);
      },
      onActionX: () => {
        if (game && !action.isPending) action.mutate('favorite');
      },
    },
    Boolean(modal) || lightboxOpen,
  );
  return (
    <div
      ref={root}
      onFocusCapture={modal ? undefined : focus.onFocus}
      role="dialog"
      aria-modal="true"
      aria-label={game?.canonical_title ?? 'Detalhes do jogo'}
      className="console-detail fixed inset-0 z-50 flex flex-col overflow-hidden bg-canvas"
    >
      <header className="detail-topbar">
        <button
          type="button"
          data-console-action
          className="console-button"
          onClick={() => (tab === 3 ? openSection(previousSection.current) : onClose())}
        >
          <ArrowLeft className="h-4 w-4" /> Voltar <ControllerButton button="B" />
        </button>
        {game && (
          <nav aria-label="Seções do jogo" className="detail-sections">
            {sections
              .filter((index) => index !== 3)
              .map((index) => (
                <button
                  type="button"
                  data-console-action
                  key={index}
                  data-detail-section={index}
                  onClick={() => openSection(index)}
                  aria-pressed={tab === index}
                  className="detail-section"
                >
                  {TABS[index]}
                </button>
              ))}
          </nav>
        )}
        <span className="detail-hints">
          <ControllerButton button="LB" /> / <ControllerButton button="RB" /> · Seções
        </span>
        {game && (
          <button
            type="button"
            data-console-action
            data-detail-section={3}
            aria-pressed={tab === 3}
            className="console-button"
            onClick={() => openSection(tab === 3 ? previousSection.current : 3)}
          >
            <Settings size={18} /> Configurações <ControllerButton button="Y" />
          </button>
        )}
      </header>
      <div ref={scrollArea} className="min-h-0 flex-1 overflow-y-auto">
        {detail.isError ? (
          <p role="alert" className="p-10">
            Não foi possível carregar o jogo.{' '}
            <button type="button" data-console-action onClick={() => void detail.refetch()}>
              Tentar novamente
            </button>
          </p>
        ) : !game ? (
          <p role="status" className="p-10">
            Carregando jogo…
          </p>
        ) : (
          <>
            {tab !== 3 && (
              <div className={`detail-scene ${tab === 0 ? '' : 'detail-compact'}`}>
                <div className="detail-scenery" aria-hidden="true">
                  {(game.banner_cache_path || game.cover_cache_path) && (
                    <GameArtwork
                      gameId={game.id}
                      title={game.canonical_title}
                      providerId={currentProvider}
                      hasArtwork={Boolean(game.banner_cache_path ?? game.cover_cache_path)}
                      artworkPath={game.banner_cache_path ?? game.cover_cache_path}
                      kind={game.banner_cache_path ? 'banner' : 'cover'}
                      fit="cover"
                    />
                  )}
                </div>
                <div className="detail-identity">
                  <p className="text-sm text-ink-secondary">
                    {[providerDisplayName(currentProvider), game.developer, game.release_date]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <h1
                    aria-label={game.canonical_title}
                    className="console-title-art mt-2 text-4xl font-bold"
                  >
                    <GameArtwork
                      gameId={game.id}
                      title={game.canonical_title}
                      providerId={currentProvider}
                      kind="logo"
                      hasArtwork={Boolean(game.logo_cache_path)}
                      artworkPath={game.logo_cache_path}
                      fallbackTitle
                      isHovered
                    />
                  </h1>
                  <div className="detail-actions">
                    {installation ? (
                      <button
                        type="button"
                        data-console-action
                        disabled={action.isPending}
                        data-console-primary
                        className="console-button console-primary"
                        onClick={() => action.mutate('play')}
                      >
                        <Play className="h-5 w-5" />
                        Jogar
                      </button>
                    ) : canInstall ? (
                      <button
                        type="button"
                        data-console-action
                        disabled={action.isPending}
                        data-console-primary
                        className="console-button console-primary"
                        onClick={() => action.mutate('install')}
                      >
                        <Download className="h-5 w-5" />
                        Instalar no {providerDisplayName(currentProvider)}
                      </button>
                    ) : (
                      <p className="text-sm text-ink-secondary">
                        Instalação pelo launcher original.
                      </p>
                    )}
                    <button
                      type="button"
                      data-console-action
                      disabled={action.isPending}
                      aria-pressed={game.is_favorite}
                      className="console-button detail-favorite"
                      onClick={() => action.mutate('favorite')}
                    >
                      <Heart className={`h-5 w-5 ${game.is_favorite ? 'fill-current' : ''}`} />
                      {game.is_favorite ? 'Favorito' : 'Favoritar'} <ControllerButton button="X" />
                    </button>
                  </div>
                  {(() => {
                    let ctrl = game.game_kind === 'emulated';
                    let cloudSaves = false;
                    const feats = new Set<string>();
                    for (const pg of game.provider_games) {
                      if (!pg.source_metadata_json) continue;
                      try {
                        const parsed = JSON.parse(pg.source_metadata_json) as {
                          epic_cloud_saves?: boolean;
                          controller_support?: boolean | string | null;
                          features?: string[];
                        };
                        if (pg.provider_id === 'epic' && parsed.epic_cloud_saves) {
                          cloudSaves = true;
                        }
                        if (
                          parsed.controller_support === true ||
                          (typeof parsed.controller_support === 'string' &&
                            parsed.controller_support.trim().length > 0 &&
                            parsed.controller_support.toLowerCase() !== 'none')
                        ) {
                          ctrl = true;
                        }
                        if (Array.isArray(parsed.features)) {
                          for (const rawFeat of parsed.features) {
                            const lower = rawFeat.trim().toLowerCase();
                            if (lower.includes('controller')) ctrl = true;
                            else if (lower === 'single player' || lower === 'single-player') {
                              feats.add('Single Player');
                            } else if (lower === 'co-op' || lower === 'coop') {
                              feats.add('Co-op');
                            } else if (lower === 'multiplayer' || lower === 'multi-player') {
                              feats.add('Multiplayer');
                            } else if (lower === 'competitive') {
                              feats.add('Competitivo');
                            }
                          }
                        }
                      } catch {
                        // ignore malformed metadata
                      }
                    }
                    const pills = Array.from(feats);
                    const pillClass =
                      'inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-black/35 px-3 py-1 text-xs font-medium tracking-wide text-white/90 backdrop-blur-md';
                    const featureIcon = (feat: string) => {
                      if (feat === 'Single Player') {
                        return <User className="h-3.5 w-3.5 text-white/70" />;
                      }
                      if (feat === 'Co-op' || feat === 'Multiplayer') {
                        return <Users className="h-3.5 w-3.5 text-white/70" />;
                      }
                      return <Swords className="h-3.5 w-3.5 text-white/70" />;
                    };
                    return (
                      <div className="mt-3.5 flex flex-wrap items-center gap-2">
                        <span className={pillClass}>
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              installation
                                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                                : 'bg-white/40'
                            }`}
                          />
                          {installation ? 'Instalado' : 'Na biblioteca'}
                        </span>
                        {stores.map((st) => (
                          <span key={st} className={pillClass}>
                            <ProviderIcon providerId={st} className="h-3.5 w-3.5 text-white/75" />
                            {providerDisplayName(st)}
                          </span>
                        ))}
                        {ctrl && (
                          <span className={pillClass}>
                            <Gamepad2 className="h-3.5 w-3.5 text-accent" />
                            Suporte a Controle
                          </span>
                        )}
                        {cloudSaves && (
                          <span className={pillClass}>
                            <Cloud className="h-3.5 w-3.5 text-sky-400" />
                            Cloud Saves
                          </span>
                        )}
                        {pills.map((feat) => (
                          <span key={feat} className={pillClass}>
                            {featureIcon(feat)}
                            {feat}
                          </span>
                        ))}
                      </div>
                    );
                  })()}
                  <div className="detail-facts">
                    <div>
                      <p className="text-xs text-ink-secondary">Tempo de jogo</p>
                      <strong>{formatPlaytime(game.total_playtime_seconds)}</strong>
                    </div>
                    {hasAchievements && (
                      <div>
                        <p className="text-xs text-ink-secondary">
                          Conquistas · {providerDisplayName(achievementProvider)}
                        </p>
                        <strong>
                          {allAchievements.length
                            ? `${unlocked} / ${allAchievements.length}`
                            : 'Indisponíveis'}
                        </strong>
                      </div>
                    )}
                    {installation?.size_bytes != null && (
                      <div>
                        <p className="text-xs text-ink-secondary">Armazenamento</p>
                        <strong>{formatBytes(installation.size_bytes)}</strong>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            {feedback && (
              <p role="status" className="px-10 py-3 text-accent">
                {feedback}
              </p>
            )}

            <div className="detail-content">
              {tab === 0 && (
                <div className="grid gap-10 md:grid-cols-[2fr_1fr]">
                  <div className="md:col-span-2">
                    <GameMediaGallery
                      consoleMode
                      gameId={game.id}
                      onChooseReference={() => setModal('description')}
                      onLightboxChange={setLightboxOpen}
                    />
                  </div>
                  <div>
                    <h2 className="mb-4 text-2xl font-bold">Sobre o jogo</h2>

                    <p className="max-w-3xl whitespace-pre-line text-lg leading-relaxed text-ink-secondary">
                      {game.description?.trim() ||
                        (description.isFetching
                          ? 'Buscando descrição na loja…'
                          : 'Descrição indisponível nas fontes vinculadas a este jogo.')}
                    </p>
                    <DescriptionSourceLabel gameId={game.id} />
                    <GameDlcSection consoleMode gameId={game.id} providerId={currentProvider} />
                  </div>
                  <aside className="space-y-4">
                    <p>{game.genres.join(' · ')}</p>
                    <p className="text-ink-secondary">
                      Última sessão:{' '}
                      {game.last_played_at
                        ? formatDateTimePtBr(game.last_played_at)
                        : 'Sem registro'}
                    </p>
                    <p>{game.personal_notes}</p>
                    <div className="flex flex-wrap gap-2">
                      {game.tags?.map((tag) => (
                        <span key={tag.id} className="rounded bg-elevated px-3 py-1">
                          {tag.name}
                        </span>
                      ))}
                    </div>
                  </aside>
                </div>
              )}
              {tab === 1 && (
                <>
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex gap-2">
                      {FILTERS.map((label, index) => (
                        <button
                          type="button"
                          data-console-action
                          key={label}
                          data-achievement-filter
                          aria-pressed={filter === index}
                          onClick={() => changeAchievementFilter(index)}
                          className={`console-button ${filter === index ? 'console-selected' : ''}`}
                        >
                          {label}{' '}
                          {index === 0
                            ? allAchievements.length
                            : index === 1
                              ? unlocked
                              : allAchievements.length - unlocked}
                        </button>
                      ))}
                    </div>
                    {stores.includes('steam') && (
                      <button
                        type="button"
                        data-console-action
                        disabled={sync.isPending}
                        className="console-button"
                        onClick={() => sync.mutate()}
                      >
                        {sync.isPending ? 'Sincronizando…' : 'Atualizar Steam (pt-BR)'}
                      </button>
                    )}
                  </div>
                  <p className="mb-5 text-sm text-ink-secondary">
                    Somente {providerDisplayName(achievementProvider)} ·{' '}
                    <ControllerButton button="LT" /> / <ControllerButton button="RT" /> para filtrar
                    · idioma conforme tradução disponível no jogo.
                  </p>
                  {achievements.isLoading ? (
                    <p role="status">Carregando conquistas…</p>
                  ) : achievements.isError ? (
                    <p role="alert">
                      Não foi possível carregar as conquistas.{' '}
                      <button
                        type="button"
                        className="console-button"
                        data-console-action
                        onClick={() => void achievements.refetch()}
                      >
                        Tentar novamente
                      </button>
                    </p>
                  ) : !visible.length ? (
                    <p>Nenhuma conquista disponível neste filtro.</p>
                  ) : (
                    <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
                      <div className="grid gap-3 md:grid-cols-2">
                        {visible.map((item) => {
                          const icon =
                            (item.is_unlocked ? item.icon_unlocked_url : item.icon_locked_url) ??
                            item.icon_unlocked_url;
                          return (
                            <button
                              key={item.id}
                              data-console-primary={item === visible[0] || undefined}
                              onFocus={() => setSelectedAchievement(item.id)}
                              type="button"
                              data-console-action
                              onClick={() => setSelectedAchievement(item.id)}
                              className={`console-achievement ${selected?.id === item.id ? 'console-selected' : ''}`}
                            >
                              {icon ? (
                                <img
                                  src={icon}
                                  alt=""
                                  loading="lazy"
                                  className={`h-14 w-14 shrink-0 rounded-lg object-cover ${item.is_unlocked ? '' : 'grayscale'}`}
                                />
                              ) : item.is_unlocked ? (
                                <Trophy className="h-10 w-10 shrink-0 text-status-warning" />
                              ) : (
                                <Lock className="h-10 w-10 shrink-0 text-ink-secondary" />
                              )}
                              <div>
                                <p className="font-bold">{item.name}</p>
                                <p className="mt-1 text-sm text-ink-secondary">
                                  {item.is_unlocked ? 'Desbloqueada' : 'Pendente'}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      <aside className="h-fit rounded-2xl bg-surface p-6 lg:sticky lg:top-6">
                        {selected ? (
                          <>
                            <h3 className="text-xl font-bold">{selected.name}</h3>
                            <p className="mt-4 text-ink-secondary">
                              {selected.description ??
                                (selected.is_hidden
                                  ? 'Conquista secreta'
                                  : 'Sem descrição disponível.')}
                            </p>
                            {selected.unlocked_at && (
                              <p className="mt-4">{formatDateTimePtBr(selected.unlocked_at)}</p>
                            )}
                            {selected.rarity_percent !== null && (
                              <p className="mt-4 text-accent">
                                {selected.rarity_percent.toFixed(1)}% dos jogadores
                              </p>
                            )}
                          </>
                        ) : (
                          <p className="text-ink-secondary">
                            Selecione uma conquista para ver a descrição, raridade e data de
                            desbloqueio.
                          </p>
                        )}
                      </aside>
                    </div>
                  )}
                </>
              )}
              {tab === 2 && (
                <>
                  <h2 className="mb-5 text-2xl font-bold">Seu histórico neste jogo</h2>
                  {sessions.isLoading ? (
                    <p>Carregando sessões…</p>
                  ) : sessions.isError ? (
                    <p role="alert">Não foi possível carregar as sessões.</p>
                  ) : sessions.data?.length ? (
                    sessions.data.map((session) => (
                      <div
                        key={session.id}
                        className="flex justify-between border-b border-subtle-border py-4"
                      >
                        <span>{formatDateTimePtBr(session.started_at)}</span>
                        <strong>{formatPlaytime(session.duration_seconds)}</strong>
                      </div>
                    ))
                  ) : (
                    <p className="text-ink-secondary">Nenhuma sessão registrada no NEXUS.</p>
                  )}
                </>
              )}
              {tab === 3 && (
                <div className="mx-auto max-w-4xl space-y-5">
                  <header className="flex flex-wrap items-end justify-between gap-2 border-b border-subtle-border/60 pb-3">
                    <div>
                      <p className="text-sm text-ink-secondary">{game.canonical_title}</p>
                      <h2 className="text-2xl font-bold">Configurações do jogo</h2>
                    </div>
                    <p className="text-xs text-ink-secondary">
                      <ControllerButton button="A" /> confirmar · <ControllerButton button="B" />{' '}
                      voltar · <ControllerButton button="LB" />/<ControllerButton button="RB" />{' '}
                      seções
                    </p>
                  </header>

                  {/* 1. Ações principais em linha única previsível */}
                  <section className="rounded-2xl border border-subtle-border bg-surface/60 p-4">
                    <h3 className="mb-3 text-base font-bold text-ink-primary">Artes e Descrição</h3>
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        data-console-action
                        data-console-primary
                        className="console-button"
                        onClick={() => setModal('artwork')}
                      >
                        Alterar capa e outras artes
                      </button>
                      <button
                        type="button"
                        data-console-action
                        className="console-button"
                        onClick={() => setModal('description')}
                      >
                        Buscar ou editar descrição
                      </button>
                      {description.isError && (
                        <button
                          type="button"
                          data-console-action
                          className="console-button"
                          onClick={() => void description.refetch()}
                        >
                          Tentar buscar descrição novamente
                        </button>
                      )}
                    </div>
                  </section>

                  {/* 2. Plataforma / Console (compacto por padrão, expande sob demanda) */}
                  {stores.some((store) =>
                    ['recomps', 'classics', 'gamewave', 'manual', 'hydra'].includes(store),
                  ) &&
                    (() => {
                      const retroPg = game.provider_games.find((pg) =>
                        ['recomps', 'classics', 'gamewave', 'manual', 'hydra'].includes(
                          pg.provider_id,
                        ),
                      );
                      let currentSys = retroPg?.commercial_origin ?? null;
                      if (!currentSys && retroPg?.source_metadata_json) {
                        try {
                          const parsed = JSON.parse(retroPg.source_metadata_json) as {
                            system_name?: string;
                            source_platform?: string;
                          };
                          currentSys = parsed.system_name ?? parsed.source_platform ?? null;
                        } catch {
                          // ignore invalid JSON
                        }
                      }
                      const currentSysKey = retroSystemKey(currentSys);
                      return (
                        <section className="rounded-2xl border border-subtle-border bg-surface/60 p-4">
                          <h3 className="text-base font-bold text-ink-primary">
                            Plataforma / Console
                          </h3>
                          <div className="mt-1.5 flex items-center gap-2 text-xs text-ink-secondary">
                            {currentSys && (
                              <span className="inline-block h-5 w-7 shrink-0">
                                <RetroSystemArt system={currentSysKey} kind="color" />
                              </span>
                            )}
                            <span>Atual: {currentSys ?? 'Não definida'}</span>
                          </div>
                          <div className="mt-3 flex flex-wrap gap-3">
                            <button
                              type="button"
                              data-console-action
                              aria-expanded={platformPickerOpen}
                              className="console-button"
                              onClick={() => setPlatformPickerOpen((open) => !open)}
                            >
                              {platformPickerOpen ? 'Fechar consoles' : 'Alterar console'}
                            </button>
                          </div>
                          {platformPickerOpen && (
                            <div className="animate-console-row-down mt-4 space-y-4">
                              {CONSOLE_SYSTEM_FAMILIES.map((family) => (
                                <div key={family.id}>
                                  <div className="mb-1 flex items-center justify-between gap-2">
                                    <p
                                      className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider"
                                      style={{ color: family.accent }}
                                    >
                                      <span
                                        className="h-2 w-2 rounded-full"
                                        style={{ backgroundColor: family.accent }}
                                      />
                                      {family.label}
                                    </p>
                                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-ink-secondary">
                                      ← → rolar
                                      <ChevronRight className="h-3 w-3" />
                                    </span>
                                  </div>
                                  <div className="flex gap-3 overflow-x-auto px-3 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                                    {family.systems.map((sys) => {
                                      const sysKey = retroSystemKey(sys);
                                      const selected = sysKey === currentSysKey;
                                      return (
                                        <button
                                          key={sys}
                                          type="button"
                                          data-console-action
                                          aria-pressed={selected}
                                          onClick={() => {
                                            void nexusApi
                                              .updateGameUserData(gameId, { system_name: sys })
                                              .then(() => {
                                                setPlatformPickerOpen(false);
                                                onNotify(`Plataforma alterada para ${sys}.`);
                                                void queryClient.invalidateQueries({
                                                  queryKey: ['game-detail', gameId],
                                                });
                                                void queryClient.invalidateQueries({
                                                  queryKey: ['games'],
                                                });
                                                void queryClient.invalidateQueries({
                                                  queryKey: ['dashboard'],
                                                });
                                              });
                                          }}
                                          style={{
                                            borderColor: selected ? family.accent : undefined,
                                            backgroundColor: selected
                                              ? `${family.accent}22`
                                              : undefined,
                                          }}
                                          className={`console-button flex shrink-0 scroll-mx-6 items-center gap-2.5 whitespace-nowrap rounded-xl px-4 py-2.5 transition-all duration-200 hover:-translate-y-0.5 hover:scale-[1.03] hover:shadow-lg data-[console-focused=true]:-translate-y-0.5 data-[console-focused=true]:scale-[1.04] data-[console-focused=true]:shadow-lg ${selected ? 'console-selected' : ''}`}
                                        >
                                          <span className="inline-block h-6 w-8 shrink-0">
                                            <RetroSystemArt system={sysKey} kind="color" />
                                          </span>
                                          <span className="text-xs font-semibold">{sys}</span>
                                        </button>
                                      );
                                    })}
                                    <span aria-hidden className="w-2 shrink-0" />
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </section>
                      );
                    })()}

                  {/* 3. Opções da galeria */}
                  <section className="rounded-2xl border border-subtle-border bg-surface/60 p-4">
                    <h3 className="mb-2 text-base font-bold text-ink-primary">Opções da galeria</h3>
                    <GalleryOptions
                      gameId={game.id}
                      onChooseReference={() => setModal('description')}
                    />
                  </section>

                  {/* 4. Gerenciar jogo (loja, conquistas, remoção) */}
                  <section className="space-y-4 rounded-2xl border border-subtle-border bg-surface/60 p-4">
                    <h3 className="text-base font-bold text-ink-primary">Gerenciar jogo</h3>
                    {!hasAchievements && stores.includes('steam') && (
                      <button
                        type="button"
                        data-console-action
                        className="console-button"
                        disabled={sync.isPending}
                        onClick={() => sync.mutate()}
                      >
                        {sync.isPending ? 'Sincronizando…' : 'Sincronizar conquistas Steam'}
                      </button>
                    )}

                    {stores.length > 1 && (
                      <div>
                        <p className="mb-2 text-xs font-semibold text-ink-secondary">
                          Jogar ou instalar por
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {stores.map((store) => (
                            <button
                              data-console-action
                              key={store}
                              type="button"
                              aria-pressed={store === currentProvider}
                              onClick={() => setProvider(store)}
                              className={`console-button ${store === currentProvider ? 'console-selected' : ''}`}
                            >
                              {providerDisplayName(store)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        data-console-action
                        className="console-button"
                        disabled={action.isPending}
                        onClick={() => action.mutate('preferred')}
                      >
                        Usar {providerDisplayName(currentProvider)} como padrão
                      </button>
                      {stores.length > 0 &&
                        stores.every((store) => store === 'recomps' || store === 'gamewave') && (
                          <button
                            type="button"
                            data-console-action
                            className="console-button text-status-danger"
                            onClick={() => setModal('remove')}
                          >
                            Remover Recomp da biblioteca
                          </button>
                        )}
                      {installation && (
                        <button
                          type="button"
                          data-console-action
                          className="console-button"
                          disabled={action.isPending}
                          onClick={() => action.mutate('folder')}
                        >
                          Abrir pasta do jogo
                        </button>
                      )}
                    </div>
                  </section>

                  {/* 5. Status na biblioteca (compacto -> carrossel horizontal com ícones) */}
                  {(() => {
                    const currentStatusTuple =
                      STATUS.find(([s]) => s === game.backlog_status) ?? STATUS[0];
                    const [, currentStatusLabel, CurrentStatusIcon, currentStatusColor] =
                      currentStatusTuple;
                    return (
                      <section className="rounded-2xl border border-subtle-border bg-surface/60 p-4">
                        <h3 className="text-base font-bold text-ink-primary">
                          Status na biblioteca
                        </h3>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-secondary">
                          <CurrentStatusIcon
                            className="h-3.5 w-3.5"
                            style={{ color: currentStatusColor }}
                          />
                          <span>Atual: {currentStatusLabel}</span>
                        </p>
                        <div className="mt-3 flex flex-wrap gap-3">
                          <button
                            type="button"
                            data-console-action
                            aria-expanded={statusPickerOpen}
                            className="console-button"
                            onClick={() => setStatusPickerOpen((open) => !open)}
                          >
                            {statusPickerOpen ? 'Fechar status' : 'Alterar status'}
                          </button>
                        </div>
                        {statusPickerOpen && (
                          <div className="animate-console-row-down mt-3">
                            <div className="mb-1 flex items-center justify-end">
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-ink-secondary">
                                ← → rolar
                                <ChevronRight className="h-3 w-3" />
                              </span>
                            </div>
                            <div className="flex gap-3 overflow-x-auto px-3 py-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                              {STATUS.map(([status, label, StatusIcon, color]) => {
                                const selected = game.backlog_status === status;
                                return (
                                  <button
                                    type="button"
                                    data-console-action
                                    disabled={updateStatus.isPending}
                                    key={status}
                                    onClick={() => {
                                      updateStatus.mutate(status);
                                      setStatusPickerOpen(false);
                                    }}
                                    style={{
                                      borderColor: selected ? color : undefined,
                                      backgroundColor: selected ? `${color}22` : undefined,
                                    }}
                                    className={`console-button flex shrink-0 scroll-mx-6 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 transition-all duration-200 hover:-translate-y-0.5 hover:scale-[1.03] hover:shadow-lg data-[console-focused=true]:-translate-y-0.5 data-[console-focused=true]:scale-[1.04] data-[console-focused=true]:shadow-lg ${selected ? 'console-selected' : ''}`}
                                  >
                                    <StatusIcon className="h-4 w-4" style={{ color }} />
                                    <span className="text-xs font-semibold">{label}</span>
                                  </button>
                                );
                              })}
                              <span aria-hidden className="w-2 shrink-0" />
                            </div>
                          </div>
                        )}
                      </section>
                    );
                  })()}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {game && modal === 'artwork' && (
        <ArtworkPickerModal open consoleMode game={game} onClose={() => setModal(null)} />
      )}
      {game && modal && modal !== 'artwork' && (
        <ConsoleModalControls onClose={() => setModal(null)}>
          {modal === 'description' ? (
            <DescriptionEditor game={game} onClose={() => setModal(null)} />
          ) : (
            <RemoveRecompModal
              target={{
                id: game.id,
                title: game.canonical_title,
                providerId: currentProvider,
                coverCachePath: game.cover_cache_path,
                installPath: installation?.install_path ?? null,
              }}
              isPending={removal.isPending}
              onClose={() => setModal(null)}
              onConfirm={(_id, deleteHistory) => removal.mutate(deleteHistory)}
            />
          )}
        </ConsoleModalControls>
      )}
    </div>
  );
}
