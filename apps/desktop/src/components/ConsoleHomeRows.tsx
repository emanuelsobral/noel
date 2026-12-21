import { ArrowRight, LibraryBig } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { categories, type Entry, tones } from '../lib/sagaTimeline';
import type { FranchiseShelf, GameCardSummary } from '../types/ipc';
import { ConsoleFranchiseMosaicCard, ConsoleHomeGameCard } from './ConsoleCards';

export type ConsoleHomeRow =
  | { id: string; label: string; kind: 'games'; games: GameCardSummary[]; entries?: Entry[] }
  | { id: string; label: string; kind: 'franchises'; shelves: FranchiseShelf[]; showAll?: boolean };

export const CONSOLE_HOME_FRANCHISE_LIMIT = 25;

export function consoleFranchiseHomeRow(
  row: Extract<ConsoleHomeRow, { kind: 'franchises' }>,
): ConsoleHomeRow {
  return { ...row, shelves: row.shelves.slice(0, CONSOLE_HOME_FRANCHISE_LIMIT), showAll: true };
}

export function homeRowLength(row: ConsoleHomeRow) {
  return row.kind === 'franchises'
    ? row.shelves.length + Number(Boolean(row.showAll))
    : row.games.length;
}

const ShelfCard = memo(function ShelfCard({
  entry,
  item,
  row,
  col,
  focused,
  select,
}: {
  entry?: Entry;
  item: FranchiseShelf | GameCardSummary;
  row: number;
  col: number;
  focused: boolean;
  select: (row: number, col: number, item: FranchiseShelf | GameCardSummary) => void;
}) {
  const onSelect = () => select(row, col, item);
  return 'games' in item ? (
    <ConsoleFranchiseMosaicCard shelf={item} focused={focused} onSelect={onSelect} />
  ) : entry ? (
    <div className="console-timeline-entry shrink-0 text-center">
      <div className="saga-year" style={{ color: tones[entry.category] }}>
        {entry.year ?? 'Sem data'}
      </div>
      <ConsoleHomeGameCard game={item} focused={focused} onSelect={onSelect} />
      <div className="type-meta" style={{ color: tones[entry.category] }}>
        {categories[entry.category]}
      </div>
    </div>
  ) : (
    <ConsoleHomeGameCard game={item} focused={focused} onSelect={onSelect} />
  );
});

export function ConsoleHomeRows({
  size = 1,
  rows,
  activeRow,
  columns,
  onFocus,
  onOpenGame,
  onOpenFranchise,
  onOpenAllFranchises,
}: {
  size?: number;
  rows: ConsoleHomeRow[];
  activeRow: number;
  columns: Record<string, number>;
  onFocus: (row: number, column: number) => void;
  onOpenGame: (id: string) => void;
  onOpenFranchise: (shelf: FranchiseShelf) => void;
  onOpenAllFranchises?: () => void;
}) {
  const actions = useRef({ activeRow, onFocus, onOpenGame, onOpenFranchise });
  useLayoutEffect(() => {
    actions.current = { activeRow, onFocus, onOpenGame, onOpenFranchise };
  }, [activeRow, onFocus, onOpenGame, onOpenFranchise]);
  const select = useCallback((row: number, col: number, item: FranchiseShelf | GameCardSummary) => {
    const current = actions.current;
    current.onFocus(row, col);
    if (current.activeRow !== row) return;
    if ('games' in item) current.onOpenFranchise(item);
    else current.onOpenGame(item.id);
  }, []);
  const viewport = useRef<HTMLElement>(null);
  const sections = useRef<Record<string, HTMLElement | null>>({});
  const scrollers = useRef<Record<string, HTMLDivElement | null>>({});
  const offsets = useRef<Record<string, number>>({});
  const restoredScrollers = useRef(new WeakSet<HTMLDivElement>());
  const lastSelection = useRef<Record<string, number>>({});
  const lastHorizontalMoveAt = useRef(0);
  const [translateY, setTranslateY] = useState(0);
  const activeId = rows[activeRow]?.id;
  const column = Math.min(
    columns[activeId ?? ''] ?? 0,
    Math.max(0, rows[activeRow] ? homeRowLength(rows[activeRow]) - 1 : 0),
  );

  useLayoutEffect(() => {
    const host = viewport.current;
    const section = activeId ? sections.current[activeId] : null;
    if (!host || !section) return;
    const align = () => {
      host.style.setProperty(
        '--home-poster-height',
        `${Math.max(124, Math.min(360 + (size - 1) * 48, host.clientHeight - 290 + (size - 1) * 42))}px`,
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
  }, [activeId, size]);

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
          const selected = Math.min(columns[row.id] ?? 0, Math.max(0, homeRowLength(row) - 1));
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
                className={`mx-10 text-left type-section ${active ? 'text-white' : 'text-ink-secondary'}`}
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
                {(row.kind === 'franchises' ? row.shelves : row.games).map((item, col) => (
                  <ShelfCard
                    key={item.id}
                    entry={row.kind === 'games' ? row.entries?.[col] : undefined}
                    item={item}
                    focused={active && selected === col}
                    row={rowIndex}
                    col={col}
                    select={select}
                  />
                ))}
                {row.kind === 'franchises' && row.showAll && (
                  <button
                    type="button"
                    className={`console-franchise-card saga-box console-franchise-all ${active && selected === row.shelves.length ? 'is-selected' : ''}`}
                    onClick={() => {
                      onFocus(rowIndex, row.shelves.length);
                      onOpenAllFranchises?.();
                    }}
                  >
                    <LibraryBig size={44} aria-hidden="true" />
                    <strong>Ver todas as franquias</strong>
                    <ArrowRight size={22} aria-hidden="true" />
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}
