import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FranchiseShelf } from '../types/ipc';
import { ConsoleFranchiseMosaicCard } from './ConsoleCards';

export function ConsoleFranchiseGrid({
  shelves,
  selected,
  onColumns,
  onOpen,
}: {
  shelves: FranchiseShelf[];
  selected: number;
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
  const columns = Math.max(1, Math.min(5, Math.floor(width / 280)));
  const rowHeight = Math.ceil(Math.max(1, (width - 24 - (columns - 1) * 20) / columns) / 1.62) + 24;
  const rows = useVirtualizer({
    count: Math.ceil(shelves.length / columns),
    getScrollElement: () => viewport.current,
    estimateSize: () => rowHeight,
    overscan: 1,
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing the estimated row height requires remeasurement
  useLayoutEffect(() => {
    onColumns(columns);
    rows.measure();
  }, [columns, rowHeight, onColumns, rows]);
  const selectedRow = Math.floor(selected / columns);
  useEffect(() => {
    const el = viewport.current;
    if (!el || !width || !shelves.length) return;
    const top = selectedRow * rowHeight;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + rowHeight > el.scrollTop + el.clientHeight) {
      el.scrollTop = Math.max(0, top + rowHeight - el.clientHeight);
    }
  }, [selectedRow, rowHeight, width, shelves.length]);
  return (
    <section
      ref={viewport}
      className="console-franchise-grid min-h-0 flex-1 overflow-y-auto"
      aria-label="Todas as franquias"
    >
      <div style={{ height: rows.getTotalSize(), position: 'relative' }}>
        {rows.getVirtualItems().map((row) => (
          <div
            key={row.key}
            className="console-franchise-grid-row"
            style={{
              transform: `translate3d(0, ${row.start}px, 0)`,
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
            }}
          >
            {shelves.slice(row.index * columns, (row.index + 1) * columns).map((shelf, col) => {
              const index = row.index * columns + col;
              return (
                <ConsoleFranchiseMosaicCard
                  key={shelf.id}
                  shelf={shelf}
                  focused={index === selected}
                  onSelect={() => onOpen(index)}
                />
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
