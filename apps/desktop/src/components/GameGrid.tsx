import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Disc3,
  Eye,
  EyeOff,
  FolderOpen,
  FolderSync,
  HardDrive,
  ImageIcon,
  MoreHorizontal,
  Play,
  RefreshCw,
  Settings2,
  Star,
  Trash2,
  Trophy,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { usePageScroll } from '../hooks/usePageScroll';
import { BACKLOG_LABELS, formatBytes, providerDisplayName } from '../lib/format';
import type { CardSize, LibraryViewMode } from '../store/uiStore';
import type { GameCardSummary } from '../types/ipc';
import { GameArtwork } from './GameArtwork';

interface GameGridProps {
  scrollKey?: string;
  games: GameCardSummary[];
  viewMode: LibraryViewMode;
  cardSize?: CardSize;
  onQuickLaunch: (game: GameCardSummary) => void;
  onToggleFavorite: (game: GameCardSummary) => void;
  onOpenArtwork?: (game: GameCardSummary) => void;
  onOpenFolder?: (game: GameCardSummary) => void;
  onToggleHidden?: (game: GameCardSummary) => void;
  onRelocateFolder?: (game: GameCardSummary) => void;
  onLocateExecutable?: (game: GameCardSummary) => void;
  onVerifyInstallation?: (game: GameCardSummary) => void;
  onRemoveFromLauncher?: (game: GameCardSummary) => void;
}

export const CARD_WIDTH_BY_SIZE: Record<CardSize, number> = {
  sm: 136,
  md: 172,
  lg: 236,
};
const CARD_GAP = 16;
const CARD_TEXT_HEIGHT = 76;
const LIST_ROW_HEIGHT = 60;

export function GameGrid({
  scrollKey = 'grid',
  games,
  viewMode,
  cardSize = 'md',
  onQuickLaunch,
  onToggleFavorite,
  onOpenArtwork,
  onOpenFolder,
  onToggleHidden,
  onRelocateFolder,
  onLocateExecutable,
  onVerifyInstallation,
  onRemoveFromLauncher,
}: GameGridProps) {
  const navigate = useNavigate();
  const [containerWidth, setContainerWidth] = useState(0);
  const scrollContainerRef = usePageScroll<HTMLDivElement>(scrollKey, containerWidth > 0);
  const [hoveredGameId, setHoveredGameId] = useState<string | null>(null);
  const [openMenuGameId, setOpenMenuGameId] = useState<string | null>(null);
  const [mountedMenu, setMountedMenu] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (openMenuGameId || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setMountedMenu(openMenuGameId);
      return;
    }
    if (!mountedMenu) return;
    const timer = window.setTimeout(() => setMountedMenu(null), 230);
    return () => window.clearTimeout(timer);
  }, [openMenuGameId, mountedMenu]);
  const minCardWidth = CARD_WIDTH_BY_SIZE[cardSize];

  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const update = () => {
      if (el.clientWidth > 0) {
        setContainerWidth(el.clientWidth);
      }
    };
    update();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollContainerRef]);

  useEffect(() => {
    if (!openMenuGameId) return;
    const onClickOutside = () => setOpenMenuGameId(null);
    window.addEventListener('click', onClickOutside);
    return () => window.removeEventListener('click', onClickOutside);
  }, [openMenuGameId]);

  const columnCount = useMemo(() => {
    if (viewMode === 'list') return 1;
    const usable = Math.max(1, (containerWidth || 1040) - 48);
    return Math.max(1, Math.floor((usable + CARD_GAP) / (minCardWidth + CARD_GAP)));
  }, [containerWidth, viewMode, minCardWidth]);

  const cardWidth = useMemo(() => {
    const usable = Math.max(1, (containerWidth || 1040) - 48);
    return Math.floor((usable - CARD_GAP * (columnCount - 1)) / columnCount);
  }, [containerWidth, columnCount]);

  const rowHeight = useMemo(() => {
    if (viewMode === 'list') return LIST_ROW_HEIGHT;
    return Math.round(cardWidth * 1.5) + CARD_TEXT_HEIGHT + CARD_GAP;
  }, [cardWidth, viewMode]);

  const rowCount = viewMode === 'list' ? games.length : Math.ceil(games.length / columnCount);

  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => rowHeight,
    overscan: 1,
  });

  const virtualizerRef = useRef(rowVirtualizer);
  virtualizerRef.current = rowVirtualizer;

  // Keep the first visible game on screen when columns or view mode change.
  const previous = useRef<{ scope: string; columns: number; height: number; top: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !containerWidth) return;
    const old = previous.current;
    virtualizerRef.current.measure();
    if (
      old &&
      old.scope === scrollKey &&
      (old.columns !== columnCount || old.height !== rowHeight)
    ) {
      const index = Math.floor(old.top / old.height) * old.columns;
      el.scrollTop = Math.floor(index / columnCount) * rowHeight;
    }
    const remember = () => {
      previous.current = {
        scope: scrollKey,
        columns: columnCount,
        height: rowHeight,
        top: el.scrollTop,
      };
    };
    remember();
    el.addEventListener('scroll', remember);
    return () => el.removeEventListener('scroll', remember);
  }, [containerWidth, scrollContainerRef, scrollKey, columnCount, rowHeight]);

  return (
    <div
      ref={scrollContainerRef}
      className="min-h-0 flex-1 overflow-y-auto px-6 pb-10 pt-4 [overflow-anchor:none]"
      data-testid="library-virtual-scroll"
    >
      <div className="relative w-full" style={{ height: `${rowVirtualizer.getTotalSize()}px` }}>
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          if (viewMode === 'list') {
            const game = games[virtualRow.index];
            if (!game) return null;
            return (
              <div
                key={game.id}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: `${LIST_ROW_HEIGHT - 6}px`,
                  transform: `translate3d(0, ${virtualRow.start}px, 0)`,
                  contain: 'layout style paint',
                }}
                className="flex items-center justify-between gap-4 rounded-xl border border-subtle-border/70 bg-surface px-4 transition-colors hover:border-accent/60 hover:bg-elevated"
              >
                <button
                  type="button"
                  onClick={() => navigate(`/game/${game.id}`)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      game.is_installed ? 'bg-[#2FD187]' : 'bg-[#4E5A73]'
                    }`}
                    title={game.is_installed ? 'Instalado' : 'Não instalado'}
                  />
                  <span className="truncate text-sm font-medium text-ink-primary">
                    {game.canonical_title}
                  </span>
                  {game.is_former_subscription && (
                    <span className="shrink-0 rounded border border-[#F5B749]/40 bg-[#F5B749]/15 px-1.5 py-0.5 type-meta font-medium text-[#F5B749]">
                      Ex-Game Pass
                    </span>
                  )}
                </button>

                <div className="flex shrink-0 items-center gap-5 text-xs text-ink-secondary">
                  <span className="hidden w-40 truncate sm:block">
                    {game.provider_ids.length > 1
                      ? `${providerDisplayName(game.primary_provider_id)} +${game.provider_ids.length - 1}`
                      : game.primary_provider_id === 'classics' && game.system_name
                        ? game.emulator_name
                          ? `${game.system_name} · ${game.emulator_name}`
                          : game.system_name
                        : providerDisplayName(game.primary_provider_id)}
                  </span>
                  <span className="hidden w-28 truncate md:inline">
                    {BACKLOG_LABELS[game.backlog_status]}
                  </span>
                  <span className="tabular-nums w-20 text-right font-medium text-ink-primary">
                    {formatBytes(game.size_bytes)}
                  </span>
                  <span className="inline-flex w-14 items-center justify-end gap-1 text-right font-semibold text-[#2FD187]">
                    <HardDrive className="h-3.5 w-3.5 text-[#2FD187]" />
                    {game.volume_root ? game.volume_root.replace(/\\+$/, '') : '—'}
                  </span>
                  <button
                    type="button"
                    aria-label={
                      game.is_favorite
                        ? `Remover ${game.canonical_title} dos favoritos`
                        : `Favoritar ${game.canonical_title}`
                    }
                    onClick={() => onToggleFavorite(game)}
                    className="rounded-lg p-1.5 text-ink-secondary hover:bg-elevated hover:text-ink-primary"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        game.is_favorite ? 'fill-[#F5B749] text-[#F5B749]' : ''
                      }`}
                    />
                  </button>
                  {game.is_installed && (
                    <button
                      type="button"
                      onClick={() => onQuickLaunch(game)}
                      className="inline-flex items-center gap-1.5 rounded-md action-accent px-3 py-1.5 type-meta font-medium"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      {game.game_kind === 'software' ? 'Abrir' : 'Jogar'}
                    </button>
                  )}
                </div>
              </div>
            );
          }

          const startIdx = virtualRow.index * columnCount;
          const rowGames = games.slice(startIdx, startIdx + columnCount);

          return (
            <div
              key={virtualRow.key}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translate3d(0, ${virtualRow.start}px, 0)`,
                display: 'grid',
                gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                gap: `${CARD_GAP}px`,
                contain: 'layout style',
              }}
            >
              {rowGames.map((game) => {
                const menuOpen = openMenuGameId === game.id;
                const hasMenuActions = Boolean(
                  onOpenArtwork ||
                    onOpenFolder ||
                    onToggleHidden ||
                    onRelocateFolder ||
                    onLocateExecutable ||
                    onVerifyInstallation ||
                    onRemoveFromLauncher,
                );
                const isAnimatedCover = Boolean(
                  game.cover_cache_path?.toLowerCase().endsWith('.webm'),
                );
                return (
                  <article
                    key={game.id}
                    onMouseEnter={isAnimatedCover ? () => setHoveredGameId(game.id) : undefined}
                    onMouseLeave={
                      isAnimatedCover
                        ? () => setHoveredGameId((cur) => (cur === game.id ? null : cur))
                        : undefined
                    }
                    onContextMenu={(e) => {
                      if (!hasMenuActions) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setOpenMenuGameId(game.id);
                    }}
                    className="ambient-card group relative flex min-w-0 flex-col"
                    data-testid="game-card"
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-subtle-border bg-surface shadow-md transition-transform duration-150 motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:scale-[1.025] group-focus-within:ring-2 group-focus-within:ring-accent group-hover:border-accent group-hover:ring-2 group-hover:ring-accent/45">
                      <button
                        type="button"
                        onClick={() => navigate(`/game/${game.id}`)}
                        className="block h-full w-full text-left"
                        aria-label={`Abrir detalhes de ${game.canonical_title}`}
                      >
                        <GameArtwork
                          gameId={game.id}
                          title={game.canonical_title}
                          providerId={game.primary_provider_id}
                          hasArtwork={Boolean(game.cover_cache_path)}
                          artworkPath={game.cover_cache_path}
                          kind="cover"
                          isHovered={hoveredGameId === game.id}
                          fit="poster"
                        />
                      </button>

                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-canvas/90 via-canvas/40 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />

                      {(game.disc_count ?? 0) >= 2 && (
                        <span
                          title={`${game.disc_count} discos agrupados`}
                          className="pointer-events-none absolute right-2 bottom-2.5 z-10 inline-flex items-center gap-1 rounded-md border border-accent/45 bg-canvas/90 px-1.5 py-0.5 type-meta font-semibold text-ink-primary transition-opacity group-hover:opacity-0"
                        >
                          <Disc3 className="h-2.5 w-2.5 text-accent" />
                          {game.disc_count} discos
                        </span>
                      )}

                      {(game.achievement_total ?? 0) > 0 &&
                        game.achievement_unlocked === game.achievement_total && (
                          <span
                            title="100% das conquistas desbloqueadas"
                            className="pointer-events-none absolute left-2 top-2 z-10 inline-flex items-center gap-1 rounded-md border border-[#F5B749]/60 bg-canvas/90 px-1.5 py-0.5 type-meta font-bold text-[#F5B749] transition-opacity group-hover:opacity-0"
                          >
                            <Trophy className="h-2.5 w-2.5" />
                            100%
                          </span>
                        )}

                      {hasMenuActions && (
                        <div className="absolute left-2 top-2 z-10">
                          <button
                            type="button"
                            aria-expanded={menuOpen}
                            aria-haspopup="menu"
                            aria-label={`Mais ações para ${game.canonical_title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuGameId(menuOpen ? null : game.id);
                            }}
                            className={`rounded-md bg-canvas/85 p-1.5 text-ink-primary transition-opacity ${
                              menuOpen
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
                            }`}
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" />
                          </button>

                          {mountedMenu === game.id && (
                            <div
                              role="menu"
                              inert={!menuOpen}
                              tabIndex={-1}
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.stopPropagation();
                                  e.currentTarget.parentElement
                                    ?.querySelector<HTMLButtonElement>(
                                      'button[aria-haspopup="menu"]',
                                    )
                                    ?.focus({ preventScroll: true });
                                  setOpenMenuGameId(null);
                                }
                              }}
                              className="noel-context mt-1 w-44 rounded-lg border border-subtle-border bg-surface p-1 shadow-xl"
                            >
                              {onOpenArtwork && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuGameId(null);
                                    onOpenArtwork(game);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-ink-primary hover:bg-elevated"
                                >
                                  <ImageIcon className="h-3.5 w-3.5 text-accent" />
                                  Personalizar artes
                                </button>
                              )}
                              {onOpenFolder && game.is_installed && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuGameId(null);
                                    onOpenFolder(game);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-ink-primary hover:bg-elevated"
                                >
                                  <FolderOpen className="h-3.5 w-3.5 text-ink-secondary" />
                                  Abrir pasta
                                </button>
                              )}
                              {onRelocateFolder && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuGameId(null);
                                    onRelocateFolder(game);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-ink-primary hover:bg-elevated"
                                >
                                  <FolderSync className="h-3.5 w-3.5 text-accent" />
                                  Alterar pasta de instalação
                                </button>
                              )}
                              {onLocateExecutable && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuGameId(null);
                                    onLocateExecutable(game);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-ink-primary hover:bg-elevated"
                                >
                                  <Settings2 className="h-3.5 w-3.5 text-ink-secondary" />
                                  Localizar executável
                                </button>
                              )}
                              {onVerifyInstallation && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuGameId(null);
                                    onVerifyInstallation(game);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-ink-primary hover:bg-elevated"
                                >
                                  <RefreshCw className="h-3.5 w-3.5 text-[#2FD187]" />
                                  Verificar instalação
                                </button>
                              )}
                              {onToggleHidden && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuGameId(null);
                                    onToggleHidden(game);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-ink-primary hover:bg-elevated"
                                >
                                  {game.is_hidden ? (
                                    <Eye className="h-3.5 w-3.5 text-ink-secondary" />
                                  ) : (
                                    <EyeOff className="h-3.5 w-3.5 text-ink-secondary" />
                                  )}
                                  {game.is_hidden ? 'Exibir na biblioteca' : 'Ocultar jogo'}
                                </button>
                              )}
                              {onRemoveFromLauncher && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuGameId(null);
                                    onRemoveFromLauncher(game);
                                  }}
                                  className="mt-1 flex w-full items-center gap-2 border-t border-subtle-border px-2.5 pb-1 pt-2 text-left text-xs text-[#F7A3AC] hover:bg-[#261217]"
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-[#F05D6C]" />
                                  Remover do launcher
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        aria-label={
                          game.is_favorite
                            ? `Remover ${game.canonical_title} dos favoritos`
                            : `Favoritar ${game.canonical_title}`
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(game);
                        }}
                        className={`absolute right-2 top-2 rounded-md bg-canvas/85 p-1.5 transition-opacity ${
                          game.is_favorite
                            ? 'opacity-100 text-[#F5B749]'
                            : 'opacity-0 text-ink-primary group-hover:opacity-100'
                        }`}
                      >
                        <Star
                          data-favorite={game.is_favorite}
                          className={`h-3.5 w-3.5 ${game.is_favorite ? 'fill-current' : ''}`}
                        />
                      </button>

                      {game.is_installed && game.volume_root && (
                        <span
                          title={`Instalado na unidade ${game.volume_root.replace(/\\+$/, '')}`}
                          className="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-md border border-[#2FD187]/40 bg-canvas/90 px-1.5 py-0.5 type-meta font-semibold text-[#2FD187]"
                        >
                          <HardDrive className="h-2.5 w-2.5" />
                          {game.volume_root.replace(/\\+$/, '')}
                        </span>
                      )}

                      {!game.is_installed && game.is_former_subscription && (
                        <span
                          title="Jogado anteriormente no Xbox Game Pass (não adquirido)"
                          className="pointer-events-none absolute bottom-2.5 left-2.5 inline-flex items-center rounded-md border border-[#F5B749]/45 bg-canvas/90 px-1.5 py-0.5 type-meta font-semibold text-[#F5B749]"
                        >
                          Ex-Game Pass
                        </span>
                      )}

                      {game.is_installed && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickLaunch(game);
                          }}
                          className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-md action-accent px-2.5 py-1.5 text-xs font-semibold opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus:opacity-100"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          {game.game_kind === 'software' ? 'Abrir' : 'Jogar'}
                        </button>
                      )}
                    </div>

                    <div className="mt-2 flex items-start justify-between gap-2 px-0.5">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => navigate(`/game/${game.id}`)}
                          title={game.canonical_title}
                          className="line-clamp-2 min-h-10 w-full break-words text-left text-sm leading-5 font-medium text-ink-primary hover:text-accent"
                        >
                          {game.canonical_title}
                        </button>
                        <div className="mt-0.5 flex items-center gap-2 type-meta text-ink-secondary">
                          <span className="truncate">
                            {game.provider_ids.length > 1
                              ? `${providerDisplayName(game.primary_provider_id)} +${game.provider_ids.length - 1}`
                              : game.primary_provider_id === 'classics' && game.system_name
                                ? game.emulator_name
                                  ? `${game.system_name} · ${game.emulator_name}`
                                  : game.system_name
                                : providerDisplayName(game.primary_provider_id)}
                          </span>
                          {game.size_bytes != null && game.size_bytes > 0 && (
                            <span className="shrink-0 tabular-nums text-ink-secondary">
                              {formatBytes(game.size_bytes)}
                            </span>
                          )}
                        </div>
                      </div>
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                          game.is_installed ? 'bg-[#2FD187]' : 'bg-[#4E5A73]'
                        }`}
                        title={game.is_installed ? 'Instalado' : 'Não instalado'}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
