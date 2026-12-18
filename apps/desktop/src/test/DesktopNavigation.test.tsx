import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { AppShell } from '../components/AppShell';

vi.mock('../lib/ipc', () => ({
  nexusApi: {
    listGames: async () => [],
    listCollections: async () => [],
    getDashboardSummary: async () => ({ franchise_shelves: [] }),
  },
}));

function mount(path = '/') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <AppShell>Conteúdo</AppShell>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.getByRole('button', { name: 'Mais' });
}

it('preserva os 14 destinos e indica a página secundária selecionada', () => {
  const more = mount();
  fireEvent.click(more);
  const nav = within(screen.getByRole('navigation', { name: 'Navegação principal' }));
  expect(
    nav
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
      .sort(),
  ).toEqual([
    '/',
    '/achievements',
    '/classics',
    '/gamewave',
    '/hydra',
    '/installed',
    '/integrations',
    '/library',
    '/recomps',
    '/replay',
    '/settings',
    '/statistics',
    '/storage',
    '/wishlist',
  ]);
  fireEvent.click(nav.getByRole('link', { name: 'Clássicos' }));
  expect(more).toHaveAttribute('aria-expanded', 'false');
  expect(more).toHaveAttribute('data-current', 'true');
  expect(more).toHaveFocus();
});

it('fecha Mais ao pressionar Escape ou clicar fora', () => {
  const more = mount();
  fireEvent.click(more);
  const link = screen.getByRole('link', { name: 'Integrações' });
  link.focus();
  fireEvent.keyDown(link, { key: 'Escape' });
  expect(more).toHaveFocus();
  fireEvent.click(more);
  fireEvent.pointerDown(document.body);
  expect(more).toHaveAttribute('aria-expanded', 'false');
});

it('Ctrl+K preserva a página e Escape fecha a busca e restaura o foco', () => {
  mount();
  const home = screen.getByRole('link', { name: 'Início' });
  home.focus();
  fireEvent.keyDown(home, { key: 'k', ctrlKey: true });
  const search = screen.getByRole('searchbox');
  expect(search).toHaveFocus();
  expect(home).toHaveAttribute('aria-current', 'page');
  fireEvent.change(search, { target: { value: 'Hades' } });
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(home).toHaveFocus();
});

it('preserva o filtro de instalados ao acionar a busca', () => {
  const more = mount('/installed');
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  expect(screen.getByRole('searchbox')).toHaveFocus();
  fireEvent.click(more);
  expect(screen.getByRole('link', { name: 'Instalados' })).toHaveAttribute('aria-current', 'page');
});

it('devolve o foco a Mais se a busca for aberta dentro do menu', () => {
  const more = mount();
  fireEvent.click(more);
  const link = screen.getByRole('link', { name: 'Instalados' });
  link.focus();
  fireEvent.keyDown(link, { key: 'k', ctrlKey: true });
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
  expect(more).toHaveFocus();
});
