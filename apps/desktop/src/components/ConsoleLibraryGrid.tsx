import { useVirtualizer } from '@tanstack/react-virtual';
import { memo, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatPlaytime, providerDisplayName } from '../lib/format';
import type { GameCardSummary } from '../types/ipc';
import { ConsoleHomeGameCard } from './ConsoleCards';
import { GameArtwork } from './GameArtwork';

export function libraryNeighbor(
  index: number,
  count: number,
  columns: number,
  direction: 'left' | 'right' | 'up' | 'down',
) {
  const column = index % columns;
  if (direction === 'left') return column > 0 ? index - 1 : index;
  if (direction === 'right') return column < columns - 1 && index + 1 < count ? index + 1 : index;
  if (direction === 'up') return index >= columns ? index - columns : index;
  return index - column + columns < count ? Math.min(index + columns, count - 1) : index;
}

export const ConsoleLibraryGrid = memo(function ConsoleLibraryGrid({
  games,
  selected,
  filter,
  retro = false,
  platformIdentity,
  onColumns,
  onOpen,
}: {
  games: GameCardSummary[];
  selected: number;
  filter: string;
  retro?: boolean;
  platformIdentity?: ReactNode;
  onColumns: (columns: number) => void;
  onOpen: (index: number) => void;
}) {
  const viewport = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const columns = Math.max(2, Math.min(7, Math.floor(width / 170)));
  const gap = 16;
  const cardWidth = Math.max(1, (width - 24 - (columns - 1) * gap) / columns);
  const height = Math.ceil(cardWidth * 1.5) + 52;
  const rows = useVirtualizer({
    count: Math.ceil(games.length / columns),
    getScrollElement: () => viewport.current,
    estimateSize: () => height,
    overscan: 1,
  });
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const onColumnsRef = useRef(onColumns);
  onColumnsRef.current = onColumns;
  useLayoutEffect(() => {
    onColumnsRef.current(columns);
    if (height > 0) rowsRef.current.measure();
  }, [columns, height]);

  const row = Math.floor(selected / columns);
  const lastScrolledRef = useRef<{ filter: string; row: number }>({ filter: '', row: -1 });
  useEffect(() => {
    const el = viewport.current;
    if (!el || !filter || !width || height <= 0 || games.length === 0) return;
    if (lastScrolledRef.current.filter === filter && lastScrolledRef.current.row === row) {
      return;
    }
    lastScrolledRef.current = { filter, row };
    const rowTop = row * height;
    const rowBottom = rowTop + height;
    const viewTop = el.scrollTop;
    const viewBottom = viewTop + el.clientHeight;
    if (rowTop < viewTop) {
      el.scrollTop = rowTop;
    } else if (rowBottom > viewBottom) {
      el.scrollTop = Math.max(0, rowBottom - el.clientHeight);
    }
  }, [row, width, height, filter, games.length]);

  // Debounce the side identity logo by 100ms (keyed on primitive game id) so rapid Up/Down
  // scrolling never decodes intermediate logos while moving across rows.
  const activeGame = games[selected];
  const activeGameId = activeGame?.id ?? '';
  const activeGameRef = useRef<GameCardSummary | undefined>(activeGame);
  activeGameRef.current = activeGame;
  const [settledGame, setSettledGame] = useState<GameCardSummary | undefined>(activeGame);
  useEffect(() => {
    if (!activeGameId) {
      setSettledGame(undefined);
      return;
    }
    const timer = window.setTimeout(() => setSettledGame(activeGameRef.current), 100);
    return () => window.clearTimeout(timer);
  }, [activeGameId]);
  const game = settledGame ?? activeGame;

  return (
    <div className="console-library-layout">
      {game && (
        <aside className="console-library-identity">
          {platformIdentity ?? (
            <>
              <p className="text-sm text-ink-secondary">
                {retro
                  ? [
                      game.system_name || providerDisplayName(game.primary_provider_id),
                      game.emulator_name,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : providerDisplayName(game.primary_provider_id)}
              </p>
              <h2 className="console-title-art" aria-label={game.canonical_title}>
                <GameArtwork
                  gameId={game.id}
                  title={game.canonical_title}
                  providerId={game.primary_provider_id}
                  kind="logo"
                  hasArtwork={Boolean(game.logo_cache_path)}
                  artworkPath={game.logo_cache_path}
                  fallbackTitle
                />
              </h2>
              <p className="text-sm">
                {[
                  retro && game.disc_count && game.disc_count > 1
                    ? `${game.disc_count} discos`
                    : null,
                  game.is_installed ? 'Instalado' : null,
                  game.total_playtime_seconds ? formatPlaytime(game.total_playtime_seconds) : null,
                  game.is_favorite ? 'Favorito' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </>
          )}
        </aside>
      )}
      <section ref={viewport} className="console-library-scroll" aria-label="Capas da biblioteca">
        <div style={{ height: rows.getTotalSize(), position: 'relative' }}>
          {rows.getVirtualItems().map((item) => (
            <div
              key={item.key}
              className="console-library-row"
              style={{
                transform: `translate3d(0, ${item.start}px, 0)`,
                gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))`,
                contain: 'layout style paint',
              }}
            >
              {games.slice(item.index * columns, (item.index + 1) * columns).map((g, col) => {
                const index = item.index * columns + col;
                return (
                  <ConsoleHomeGameCard
                    key={g.id}
                    game={g}
                    focused={!platformIdentity && index === selected}
                    onSelect={() => onOpen(index)}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
});
