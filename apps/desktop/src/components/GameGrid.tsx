import { useVirtualizer } from '@tanstack/react-virtual';
import { HardDrive, Play, Star } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { BACKLOG_LABELS, formatBytes, providerDisplayName } from '../lib/format';
import type { GameCardSummary } from '../types/ipc';
import { GameArtwork } from './GameArtwork';

interface GameGridProps {
  games: GameCardSummary[];
  viewMode: 'grid' | 'list';
  onQuickLaunch: (game: GameCardSummary) => void;
  onToggleFavorite: (game: GameCardSummary) => void;
}

const MIN_CARD_WIDTH = 176;
const CARD_GAP = 18;
const CARD_TEXT_HEIGHT = 56;
const LIST_ROW_HEIGHT = 60;

export function GameGrid({ games, viewMode, onQuickLaunch, onToggleFavorite }: GameGridProps) {
  const navigate = useNavigate();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(1040);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const update = () => {
      if (el.clientWidth > 0) {
        setContainerWidth(el.clientWidth);
      }
    };
    update();

    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const columnCount = useMemo(() => {
    if (viewMode === 'list') return 1;
    const usable = Math.max(MIN_CARD_WIDTH, containerWidth - 48);
    return Math.max(2, Math.floor((usable + CARD_GAP) / (MIN_CARD_WIDTH + CARD_GAP)));
  }, [containerWidth, viewMode]);

  const cardWidth = useMemo(() => {
    const usable = Math.max(MIN_CARD_WIDTH, containerWidth - 48);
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
    overscan: 3,
  });

  useEffect(() => {
    if (rowHeight > 0) {
      rowVirtualizer.measure();
    }
  }, [rowHeight, rowVirtualizer]);

  return (
    <div
      ref={scrollContainerRef}
      className="flex-1 overflow-y-auto px-6 pb-10 pt-4"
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
                  transform: `translateY(${virtualRow.start}px)`,
                }}
                className="flex items-center justify-between gap-4 rounded-lg border border-[#232B3D]/70 bg-[#11151E] px-4 transition-colors hover:border-[#344260] hover:bg-[#161C28]"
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
                  <span className="truncate text-sm font-medium text-[#EEF2FA]">
                    {game.canonical_title}
                  </span>
                </button>

                <div className="flex shrink-0 items-center gap-5 text-xs text-[#94A0B8]">
                  <span className="w-24 truncate">
                    {providerDisplayName(game.primary_provider_id)}
                  </span>
                  <span className="hidden w-28 truncate md:inline">
                    {BACKLOG_LABELS[game.backlog_status]}
                  </span>
                  <span className="tabular-nums w-20 text-right">
                    {formatBytes(game.size_bytes)}
                  </span>
                  <span className="hidden w-10 items-center gap-1 text-right sm:inline-flex">
                    <HardDrive className="h-3.5 w-3.5 text-[#6E7C99]" />
                    {game.volume_root?.replace('\\', '') ?? '—'}
                  </span>
                  <button
                    type="button"
                    aria-label={
                      game.is_favorite
                        ? `Remover ${game.canonical_title} dos favoritos`
                        : `Favoritar ${game.canonical_title}`
                    }
                    onClick={() => onToggleFavorite(game)}
                    className="rounded p-1.5 text-[#94A0B8] hover:bg-[#1E2638] hover:text-[#EEF2FA]"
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
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#4C82FF] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3B71EE]"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Jogar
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
                transform: `translateY(${virtualRow.start}px)`,
                display: 'grid',
                gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                gap: `${CARD_GAP}px`,
              }}
            >
              {rowGames.map((game) => (
                <article
                  key={game.id}
                  className="group relative flex flex-col"
                  data-testid="game-card"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg border border-[#232B3D] bg-[#141925] transition-colors group-hover:border-[#4C82FF]/80">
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
                        className="transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                    </button>

                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#090B10]/90 via-[#090B10]/40 to-transparent opacity-0 transition-opacity group-hover:opacity-100" />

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
                      className={`absolute right-2 top-2 rounded-md bg-[#090B10]/75 p-1.5 backdrop-blur-sm transition-opacity ${
                        game.is_favorite
                          ? 'opacity-100 text-[#F5B749]'
                          : 'opacity-0 text-[#EEF2FA] group-hover:opacity-100'
                      }`}
                    >
                      <Star className={`h-3.5 w-3.5 ${game.is_favorite ? 'fill-current' : ''}`} />
                    </button>

                    {game.is_installed && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickLaunch(game);
                        }}
                        className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-md bg-[#4C82FF] px-2.5 py-1.5 text-xs font-semibold text-white opacity-0 shadow-sm transition-opacity hover:bg-[#3B71EE] group-hover:opacity-100 focus:opacity-100"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        Jogar
                      </button>
                    )}
                  </div>

                  <div className="mt-2 flex items-start justify-between gap-2 px-0.5">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => navigate(`/game/${game.id}`)}
                        className="block w-full truncate text-left text-sm font-medium text-[#EEF2FA] hover:text-[#4C82FF]"
                      >
                        {game.canonical_title}
                      </button>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-[#94A0B8]">
                        <span className="truncate">
                          {providerDisplayName(game.primary_provider_id)}
                        </span>
                        {game.size_bytes != null && game.size_bytes > 0 && (
                          <span className="tabular-nums text-[#6E7C99]">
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
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
