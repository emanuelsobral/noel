import { useVirtualizer } from '@tanstack/react-virtual';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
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

export function ConsoleLibraryGrid({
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
  useLayoutEffect(() => {
    onColumns(columns);
    if (height > 0) rowsRef.current.measure();
  }, [columns, height, onColumns]);
  const row = Math.floor(selected / columns);
  const selectionKey = games[selected]?.id;
  useLayoutEffect(() => {
    if (selectionKey && filter && width) rowsRef.current.scrollToIndex(row, { align: 'auto' });
  }, [row, width, filter, selectionKey]);
  const game = games[selected];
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
              {games.slice(item.index * columns, (item.index + 1) * columns).map((game, col) => {
                const index = item.index * columns + col;
                return (
                  <ConsoleHomeGameCard
                    key={game.id}
                    game={game}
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
}
