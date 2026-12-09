import { useVirtualizer } from '@tanstack/react-virtual';
import { Trophy } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { providerDisplayName } from '../lib/format';
import type { GameAchievementRollup } from '../types/ipc';
import { ControllerButton } from './ControllerButton';
import { GameArtwork } from './GameArtwork';

export function ConsoleAchievementGallery({
  games,
  selected,
  onColumns,
  onOpen,
}: {
  games: GameAchievementRollup[];
  selected: number;
  onColumns: (count: number) => void;
  onOpen: (game: GameAchievementRollup) => void;
}) {
  const viewport = useRef<HTMLElement>(null);
  const [columns, setColumns] = useState(2);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => {
      const count = Math.max(1, Math.floor((el.clientWidth - 16) / 144));
      setColumns(count);
      onColumns(count);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [onColumns]);
  const rows = useVirtualizer({
    count: Math.ceil(games.length / columns),
    getScrollElement: () => viewport.current,
    estimateSize: () => 212,
    overscan: 1,
  });
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const row = Math.floor(selected / columns);
  const game = games[selected];
  useLayoutEffect(() => {
    if (game) rowsRef.current.scrollToIndex(row, { align: 'auto' });
  }, [game, row]);
  if (!game) return null;
  const completed = game.unlocked_count === game.total_count;
  const percentage = Math.floor((1000 * game.unlocked_count) / game.total_count) / 10;
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(150px,27%)_1fr] gap-[3vw]">
      <aside className="flex min-h-0 flex-col justify-center gap-3 overflow-y-auto py-2">
        <p className="text-sm text-ink-secondary">{providerDisplayName(game.provider_id)}</p>
        <h2 className="text-[clamp(1.45rem,2.8vw,3.2rem)] font-bold leading-tight">
          {game.canonical_title}
        </h2>
        <div className="achievement-progress my-2 grid gap-2" data-complete={completed}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <span className="text-base tabular-nums">
              {game.unlocked_count} de {game.total_count} obtidas
            </span>
            <strong className="text-2xl leading-none tabular-nums">
              {percentage.toLocaleString('pt-BR')}%
            </strong>
          </div>
          <progress
            aria-label="Conquistas obtidas"
            aria-valuetext={`${game.unlocked_count} de ${game.total_count}`}
            value={game.unlocked_count}
            max={game.total_count}
          />
          <p className="flex items-center gap-2 text-sm text-ink-secondary">
            {completed && <Trophy size={16} aria-hidden className="text-status-warning" />}
            {completed
              ? 'Todas as conquistas obtidas'
              : `${game.total_count - game.unlocked_count} pendentes`}
          </p>
        </div>
        <button type="button" className="console-button self-start" onClick={() => onOpen(game)}>
          <ControllerButton button="A" /> Ver conquistas
        </button>
      </aside>
      <section ref={viewport} aria-label="Jogos com conquistas" className="min-h-0 overflow-y-auto">
        <div className="relative" style={{ height: rows.getTotalSize() }}>
          {rows.getVirtualItems().map((item) => (
            <div
              key={item.key}
              className="absolute inset-x-0 top-0 grid gap-3 px-2 py-2"
              style={{
                transform: `translate3d(0, ${item.start}px, 0)`,
                gridTemplateColumns: `repeat(${columns}, minmax(0,1fr))`,
                contain: 'layout style paint',
              }}
            >
              {games.slice(item.index * columns, (item.index + 1) * columns).map((entry) => {
                const active = game.game_id === entry.game_id;
                return (
                  <button
                    key={entry.game_id}
                    type="button"
                    data-console-focused={active}
                    aria-label={`${entry.canonical_title}, ${entry.unlocked_count} de ${entry.total_count} conquistas`}
                    onClick={() => onOpen(entry)}
                    className={`relative h-[196px] overflow-hidden rounded-lg bg-surface text-left ${active ? 'ring-2 ring-accent ring-offset-2 ring-offset-canvas' : ''}`}
                  >
                    <GameArtwork
                      kind="cover"
                      gameId={entry.game_id}
                      title={entry.canonical_title}
                      providerId={entry.provider_id}
                      hasArtwork={Boolean(entry.cover_cache_path)}
                      artworkPath={entry.cover_cache_path}
                    />
                    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/85 to-transparent px-3 pb-2 pt-6 text-white">
                      <span className="block truncate font-bold">{entry.canonical_title}</span>
                      <span className="flex items-center gap-2 text-sm tabular-nums">
                        <Trophy size={13} className="text-status-warning" />
                        {entry.unlocked_count} / {entry.total_count}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
