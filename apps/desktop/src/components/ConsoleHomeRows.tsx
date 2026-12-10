import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FranchiseShelf, GameCardSummary } from '../types/ipc';
import { ConsoleFranchiseMosaicCard, ConsoleHomeGameCard } from './ConsoleCards';

export type ConsoleHomeRow =
  | { id: string; label: string; kind: 'games'; games: GameCardSummary[] }
  | { id: string; label: string; kind: 'franchises'; shelves: FranchiseShelf[] };

export function ConsoleHomeRows({
  rows,
  activeRow,
  columns,
  onFocus,
  onOpenGame,
  onOpenFranchise,
}: {
  rows: ConsoleHomeRow[];
  activeRow: number;
  columns: Record<string, number>;
  onFocus: (row: number, column: number) => void;
  onOpenGame: (id: string) => void;
  onOpenFranchise: (shelf: FranchiseShelf) => void;
}) {
  const viewport = useRef<HTMLElement>(null);
  const sections = useRef<Record<string, HTMLElement | null>>({});
  const scrollers = useRef<Record<string, HTMLDivElement | null>>({});
  const offsets = useRef<Record<string, number>>({});
  const restoredScrollers = useRef(new WeakSet<HTMLDivElement>());
  const lastSelection = useRef<Record<string, number>>({});
  const lastHorizontalMoveAt = useRef(0);
  const [translateY, setTranslateY] = useState(0);
  const activeId = rows[activeRow]?.id;
  const column = columns[activeId ?? ''] ?? 0;

  useLayoutEffect(() => {
    const host = viewport.current;
    const section = activeId ? sections.current[activeId] : null;
    if (!host || !section) return;
    const align = () => {
      host.style.setProperty(
        '--home-poster-height',
        `${Math.max(140, Math.min(360, host.clientHeight - 290))}px`,
      );
      setTranslateY(
        (section === host.querySelector('.console-home-shelf') ? 0 : 64) - section.offsetTop,
      );
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(host);
    observer.observe(section);
    return () => observer.disconnect();
  }, [activeId]);

  // Only settle inactive strips when switching rows vertically (never on horizontal moves).
  useEffect(() => {
    if (!activeId) return;
    for (const [id, strip] of Object.entries(scrollers.current)) {
      if (strip && id !== activeId) strip.scrollTo({ left: strip.scrollLeft, behavior: 'instant' });
    }
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return;
    const strip = scrollers.current[activeId];
    if (!strip) return;
    // A vertical move keeps the exact horizontal viewport, including manual scrolling.
    if (lastSelection.current[activeId] === column) return;
    lastSelection.current[activeId] = column;
    const now = performance.now();
    const rapidRepeat = now - lastHorizontalMoveAt.current < 220;
    lastHorizontalMoveAt.current = now;
    const card = strip.children[column] as HTMLElement | undefined;
    if (card) {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      strip.scrollTo({
        left: Math.max(
          0,
          card.offsetLeft - strip.offsetLeft - strip.clientWidth / 2 + card.offsetWidth / 2,
        ),
        behavior: reduced || rapidRepeat ? 'instant' : 'smooth',
      });
    }
  }, [activeId, column]);

  return (
    <section
      ref={viewport}
      className="console-home-viewport relative min-h-0 flex-1 overflow-hidden"
      aria-label="Fileiras da biblioteca"
    >
      <div
        className="console-home-track relative"
        style={{ transform: `translate3d(0, ${translateY}px, 0)` }}
      >
        {rows.map((row, rowIndex) => {
          const selected = columns[row.id] ?? 0;
          const active = rowIndex === activeRow;
          return (
            <section
              key={row.id}
              ref={(el) => {
                sections.current[row.id] = el;
              }}
              className={`console-home-shelf ${active ? 'is-active' : ''}`}
              style={{ contain: 'layout style' }}
              aria-label={row.label}
            >
              <button
                type="button"
                className={`mx-10 text-left text-lg font-bold ${active ? 'text-white' : 'text-ink-secondary'}`}
                onClick={() => onFocus(rowIndex, selected)}
              >
                {row.label}
              </button>
              <div
                ref={(el) => {
                  const previous = scrollers.current[row.id];
                  if (!el && previous) offsets.current[row.id] = previous.scrollLeft;
                  scrollers.current[row.id] = el;
                  if (el && !restoredScrollers.current.has(el)) {
                    el.scrollLeft = offsets.current[row.id] ?? 0;
                    restoredScrollers.current.add(el);
                  }
                }}
                onScroll={(event) => {
                  offsets.current[row.id] = event.currentTarget.scrollLeft;
                }}
                className="console-home-strip relative flex gap-5 overflow-x-auto scrollbar-none"
              >
                {row.kind === 'franchises'
                  ? row.shelves.map((shelf, col) => (
                      <ConsoleFranchiseMosaicCard
                        key={shelf.id}
                        shelf={shelf}
                        focused={active && selected === col}
                        onSelect={() => {
                          onFocus(rowIndex, col);
                          if (active) onOpenFranchise(shelf);
                        }}
                      />
                    ))
                  : row.games.map((game, col) => (
                      <ConsoleHomeGameCard
                        key={game.id}
                        game={game}
                        focused={active && selected === col}
                        onSelect={() => {
                          onFocus(rowIndex, col);
                          if (active) onOpenGame(game.id);
                        }}
                      />
                    ))}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}
