import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StartupSplash } from '../components/StartupSplash';

beforeEach(() => {
  window.sessionStorage.removeItem('noel.splashShown');
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.sessionStorage.removeItem('noel.splashShown');
});

function mount(client: QueryClient) {
  render(
    <QueryClientProvider client={client}>
      <StartupSplash />
    </QueryClientProvider>,
  );
}

it('libera a tela ao receber a biblioteca e ignora consultas secundárias', () => {
  const client = new QueryClient();
  mount(client);
  act(() => {
    client.setQueryData(['accounts'], []);
  });
  act(() => {
    vi.advanceTimersByTime(200);
  });
  expect(screen.queryByRole('button')).not.toBeNull();
  act(() => {
    client.setQueryData(['games', {}], []);
  });
  act(() => {
    vi.advanceTimersByTime(950);
  });
  expect(screen.queryByRole('button')).not.toBeNull();
  act(() => {
    vi.advanceTimersByTime(150);
  });
  expect(screen.queryByRole('button')).toBeNull();
});

it('aceita o painel em cache antes de montar e respeita movimento reduzido', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const client = new QueryClient();
  client.setQueryData(['dashboard'], {});
  mount(client);
  expect(screen.queryByRole('button')).toBeNull();
});

it('libera rotas sem consulta à biblioteca pelo limite de espera', () => {
  mount(new QueryClient());
  act(() => {
    vi.advanceTimersByTime(2100);
  });
  act(() => {
    vi.advanceTimersByTime(150);
  });
  expect(screen.queryByRole('button')).toBeNull();
});
