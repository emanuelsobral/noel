import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { nexusApi } from '../lib/ipc';
import { ConsoleModePage } from '../pages/ConsoleModePage';
import type { FranchiseCatalogEntry, FranchiseShelf } from '../types/ipc';

vi.mock('../components/ConsoleFranchiseGrid', () => ({
  ConsoleFranchiseGrid: ({
    shelves,
    selected,
    onOpen,
  }: {
    shelves: FranchiseShelf[];
    selected: number;
    onOpen: (index: number) => void;
  }) => (
    <section aria-label="Todas as franquias">
      {shelves.map((shelf, index) => (
        <button
          key={shelf.id}
          type="button"
          aria-pressed={index === selected}
          onClick={() => onOpen(index)}
        >
          {shelf.name}
        </button>
      ))}
    </section>
  ),
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('opens the complete Library catalogue from Home, navigates to a franchise beyond 25, and returns to it from its timeline', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const scrollTo = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo');
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() });
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000, retry: false } },
  });
  const shelves: FranchiseShelf[] = Array.from({ length: 32 }, (_, index) => ({
    id: `shelf-${index}`,
    name: `Franquia ${String(index).padStart(2, '0')}`,
    games_count: 0,
    installed_count: 0,
    completed_count: 0,
    total_playtime_seconds: 0,
    games: [],
    sub_series: [],
  }));
  const catalog: FranchiseCatalogEntry[] = shelves.map((shelf, index) => ({
    shelf,
    is_hidden: index === 31,
    is_custom: true,
    has_overrides: false,
    included_game_ids: [],
    excluded_games: [],
  }));
  client.setQueryData(['dashboard'], {
    total_games: 0,
    installed_games: 0,
    total_installed_bytes: 0,
    total_playtime_seconds: 0,
    hero_game: null,
    favorites: [],
    pending_conflicts_count: 0,
    continue_playing: [],
    recently_added: [],
    provider_counts: [],
    volume_stats: [],
    franchise_shelves: shelves.slice(0, 31),
  });
  client.setQueryData(['collections'], []);
  client.setQueryData(['games', 'console-installed'], []);
  vi.spyOn(nexusApi, 'getFranchiseCatalog').mockResolvedValue(catalog);
  vi.spyOn(nexusApi, 'listGames').mockResolvedValue([]);
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ConsoleModePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  try {
    const shortcut = screen.getByRole('button', { name: 'Ver todas as franquias' });
    for (let i = 0; i < 25; i++) fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(shortcut).toHaveClass('is-selected');
    fireEvent.keyDown(window, { key: 'Enter' });
    const grid = await screen.findByRole('region', { name: 'Todas as franquias' });
    expect(within(grid).getAllByRole('button')).toHaveLength(31);
    expect(within(grid).queryByRole('button', { name: 'Franquia 31' })).not.toBeInTheDocument();
    fireEvent.click(within(grid).getByRole('button', { name: 'Franquia 30' }));
    expect(screen.getByRole('region', { name: /Linha do tempo.*Franquia 30/ })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      within(screen.getByRole('region', { name: 'Todas as franquias' })).getByRole('button', {
        name: 'Franquia 30',
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Ver todas as franquias' })).toHaveClass(
      'is-selected',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Biblioteca' }));
    expect(screen.getByRole('button', { name: 'Franquias' })).toBeInTheDocument();
  } finally {
    view.unmount();
    client.clear();
    if (scrollTo) Object.defineProperty(HTMLElement.prototype, 'scrollTo', scrollTo);
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo');
  }
});
