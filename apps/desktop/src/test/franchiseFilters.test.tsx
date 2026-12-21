import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { FranchiseShelfSection } from '../components/FranchiseShelfSection';
import { defaultFranchiseFilters, filterFranchises } from '../lib/franchiseFilters';
import { nexusApi } from '../lib/ipc';
import { FranchisesPage } from '../pages/FranchisesPage';
import type { FranchiseCatalogEntry, GameCardSummary } from '../types/ipc';

const game: GameCardSummary = {
  id: 'a',
  canonical_title: 'Ação',
  sort_title: 'acao',
  game_kind: 'launcher_dependent',
  backlog_status: 'playing',
  is_favorite: false,
  is_hidden: false,
  primary_provider_id: 'steam',
  provider_ids: ['steam'],
  is_installed: true,
  install_state: 'installed',
  size_bytes: null,
  volume_root: null,
  cover_cache_path: null,
  banner_cache_path: null,
  logo_cache_path: null,
  icon_cache_path: null,
  total_playtime_seconds: 10,
  last_played_at: null,
};
const entry = (
  id: string,
  name: string,
  custom = false,
  hidden = false,
): FranchiseCatalogEntry => ({
  shelf: {
    id,
    name,
    games_count: 1,
    installed_count: 1,
    completed_count: 0,
    total_playtime_seconds: 10,
    sub_series: [],
    games: [game],
  },
  is_custom: custom,
  is_hidden: hidden,
  has_overrides: false,
  included_game_ids: [],
  excluded_games: [],
});
it('filters by game name without accents and combines platform and progress', () => {
  const catalog = [entry('a', 'Primeira'), entry('b', 'Segunda', false, true)];
  expect(
    filterFranchises(catalog, {
      ...defaultFranchiseFilters,
      search: 'acao',
      provider: 'steam',
      progress: 'playing',
    }).map((e) => e.shelf.id),
  ).toEqual(['a']);
  expect(filterFranchises(catalog, { ...defaultFranchiseFilters, provider: 'gog' })).toEqual([]);
});
it('keeps hidden franchises separate and personalized franchises accessible', () => {
  const catalog = [
    entry('a', 'Auto'),
    entry('b', 'Manual', true),
    entry('c', 'Hidden', true, true),
  ];
  expect(
    filterFranchises(catalog, { ...defaultFranchiseFilters, view: 'hidden' }).map(
      (e) => e.shelf.id,
    ),
  ).toEqual(['c']);
  expect(
    filterFranchises(catalog, { ...defaultFranchiseFilters, view: 'personalized' }).map(
      (e) => e.shelf.id,
    ),
  ).toEqual(['b']);
  expect(
    filterFranchises(catalog, { ...defaultFranchiseFilters, sort: 'desc' }).map((e) => e.shelf.id),
  ).toEqual(['b', 'a']);
});
it('does not impose a catalog limit', () => {
  const catalog = Array.from({ length: 200 }, (_, i) => entry(String(i), String(i)));
  expect(filterFranchises(catalog, defaultFranchiseFilters)).toHaveLength(200);
});

it('opens the same timeline from Home and the dedicated Library page', async () => {
  const saga = entry('test', 'Test Series');
  const showAll = vi.fn();
  const home = render(
    <MemoryRouter>
      <FranchiseShelfSection shelves={[saga.shelf]} onShowAll={showAll} onQuickLaunch={vi.fn()} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar todas' }));
  expect(showAll).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: /Test Series, 1 jogo/ }));
  expect(screen.getByRole('heading', { name: 'Linha do tempo' })).toBeVisible();
  expect(screen.getByRole('button', { name: /Abrir detalhes de/ })).toBeVisible();
  home.unmount();
  const spy = vi.spyOn(nexusApi, 'getFranchiseCatalog').mockResolvedValue([saga]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/library/franchises']}>
          <FranchisesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /Test Series, 1 jogo/ }));
    expect(screen.getByRole('heading', { name: 'Linha do tempo' })).toBeVisible();
    expect(screen.getByRole('button', { name: /Abrir detalhes de/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Todas as franquias' }));
    expect(screen.queryByRole('heading', { name: 'Linha do tempo' })).not.toBeInTheDocument();
  } finally {
    spy.mockRestore();
  }
});

it('stages exclusions in the manager and saves only the franchise relationship', async () => {
  const saga = entry('test', 'Test Series');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const get = vi.spyOn(nexusApi, 'getFranchiseCatalog').mockResolvedValue([saga]);
  const list = vi.spyOn(nexusApi, 'listGames').mockResolvedValue([game]);
  const save = vi.spyOn(nexusApi, 'saveFranchise').mockResolvedValue('test');
  const previous = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  try {
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/library/franchises?manage=test']}>
          <FranchisesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Ocultar da franquia' }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({
        id: 'test',
        name: null,
        is_hidden: false,
        reset_automatic: false,
        edits: [{ game_id: 'a', action: 'exclude' }],
      }),
    );
  } finally {
    get.mockRestore();
    list.mockRestore();
    save.mockRestore();
    if (previous) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', previous);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  }
});
