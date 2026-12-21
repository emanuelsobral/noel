import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  type ConsoleHomeRow,
  ConsoleHomeRows,
  consoleFranchiseHomeRow,
  homeRowLength,
} from '../components/ConsoleHomeRows';
import type { FranchiseShelf } from '../types/ipc';

vi.mock('../components/ConsoleCards', () => ({
  ConsoleFranchiseMosaicCard: ({ shelf, focused }: { shelf: FranchiseShelf; focused: boolean }) => (
    <button type="button" aria-pressed={focused}>
      {shelf.name}
    </button>
  ),
  ConsoleHomeGameCard: () => null,
}));
const originalScrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');
afterEach(() => {
  if (originalScrollTo) Object.defineProperty(HTMLElement.prototype, 'scrollTo', originalScrollTo);
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('keeps the actual franchise strip and its horizontal position when moving down and back', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const scrollTo = vi.fn(function (this: HTMLElement, options: ScrollToOptions) {
    this.scrollLeft = options.left ?? 0;
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scrollTo });
  const shelves: FranchiseShelf[] = Array.from({ length: 10 }, (_, index) => ({
    id: `shelf-${index}`,
    name: `Franquia ${index}`,
    games_count: 0,
    installed_count: 0,
    completed_count: 0,
    total_playtime_seconds: 0,
    games: [],
    sub_series: [],
  }));
  const rows: ConsoleHomeRow[] = [
    { id: 'franchises', label: 'Franquias', kind: 'franchises', shelves },
    { id: 'games', label: 'Jogos', kind: 'games', games: [] },
  ];
  const props = {
    rows,
    columns: { franchises: 5 },
    onFocus: vi.fn(),
    onOpenGame: vi.fn(),
    onOpenFranchise: vi.fn(),
  };
  const { rerender, unmount } = render(<ConsoleHomeRows {...props} activeRow={0} />);
  const strip = screen
    .getByRole('region', { name: 'Franquias' })
    .querySelector('.console-home-strip') as HTMLElement;
  strip.scrollLeft = 980;
  fireEvent.scroll(strip);
  rerender(<ConsoleHomeRows {...props} activeRow={1} />);
  expect(
    screen.getByRole('region', { name: 'Franquias' }).querySelector('.console-home-strip'),
  ).toBe(strip);
  expect(strip.scrollLeft).toBe(980);
  rerender(<ConsoleHomeRows {...props} activeRow={0} />);
  expect(strip.scrollLeft).toBe(980);
  expect(screen.getByRole('button', { name: 'Franquia 5' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.getByRole('button', { name: 'Franquia 9' })).toBeInTheDocument();
  unmount();
});

it('shows 25 franchises followed by the complete-catalogue shortcut without mutating input', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  const shelves: FranchiseShelf[] = Array.from({ length: 72 }, (_, index) => ({
    id: `shelf-${index}`,
    name: `Franquia ${index}`,
    games_count: 0,
    installed_count: 0,
    completed_count: 0,
    total_playtime_seconds: 0,
    games: [],
    sub_series: [],
  }));
  const row = consoleFranchiseHomeRow({
    id: 'franchises',
    label: 'Franquias',
    kind: 'franchises',
    shelves,
  });
  expect(shelves).toHaveLength(72);
  expect(homeRowLength(row)).toBe(26);
  const openAll = vi.fn();
  const onOpenFranchise = vi.fn();
  const onFocus = vi.fn();
  render(
    <ConsoleHomeRows
      rows={[row]}
      activeRow={0}
      columns={{ franchises: 25 }}
      onFocus={onFocus}
      onOpenGame={vi.fn()}
      onOpenFranchise={onOpenFranchise}
      onOpenAllFranchises={openAll}
    />,
  );
  const shortcut = screen.getByRole('button', { name: 'Ver todas as franquias' });
  expect(shortcut).toHaveClass('is-selected');
  expect(screen.getByRole('button', { name: 'Franquia 24' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Franquia 25' })).not.toBeInTheDocument();
  expect(shortcut.parentElement?.lastElementChild).toBe(shortcut);
  fireEvent.click(shortcut);
  expect(onFocus).toHaveBeenCalledWith(0, 25);
  expect(openAll).toHaveBeenCalledOnce();
  expect(onOpenFranchise).not.toHaveBeenCalled();
});
