import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { GameArtwork } from '../components/GameArtwork';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import { usePageScroll } from '../hooks/usePageScroll';
import { nexusApi } from '../lib/ipc';
import { refreshQueue } from '../lib/refreshQueue';
import { HomePage } from '../pages/HomePage';
import { useUiStore } from '../store/uiStore';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('groups bursts, flushes the final state and cancels pending work', () => {
  vi.useFakeTimers();
  const update = vi.fn();
  const queue = refreshQueue(update);
  for (let i = 0; i < 100; i++) queue.schedule();
  vi.advanceTimersByTime(800);
  expect(update).toHaveBeenCalledTimes(1);
  queue.schedule();
  queue.flush();
  queue.schedule();
  queue.clear();
  vi.advanceTimersByTime(1000);
  expect(update).toHaveBeenCalledTimes(2);
});

function Grid({ filter }: { filter: string }) {
  const ref = usePageScroll<HTMLDivElement>(filter);
  return <div ref={ref} data-testid="offset" />;
}

it('restores the previous offset only for the same library filters', () => {
  const view = render(
    <MemoryRouter>
      <Grid filter="all" />
    </MemoryRouter>,
  );
  view.getByTestId('offset').scrollTop = 825;
  view.rerender(
    <MemoryRouter>
      <Grid filter="favorites" />
    </MemoryRouter>,
  );
  expect(view.getByTestId('offset').scrollTop).toBe(0);
  view.rerender(
    <MemoryRouter>
      <Grid filter="all" />
    </MemoryRouter>,
  );
  expect(view.getByTestId('offset').scrollTop).toBe(825);
});

it('keeps unrelated covers mounted after one artwork revision', () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  const props = { hasArtwork: true, kind: 'cover' as const, providerId: null };
  const view = render(
    <>
      <GameArtwork {...props} gameId="a" title="A" />
      <GameArtwork {...props} gameId="b" title="B" />
    </>,
  );
  const [a, b] = view.getAllByRole('img');
  act(() => useUiStore.getState().bumpArtworkRevision('a'));
  expect(view.getAllByRole('img')[0]).not.toBe(a);
  expect(view.getAllByRole('img')[1]).toBe(b);
});

it('pauses videos outside the viewport and resumes when visible', () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  let visibility: (visible: boolean) => void = () => {};
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
        visibility = (v) => cb([{ isIntersecting: v }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const view = render(
    <GameArtwork
      forceAnimate
      hasArtwork
      artworkPath="cover.webm"
      kind="cover"
      gameId="v"
      title="V"
      providerId={null}
    />,
  );
  expect(play).not.toHaveBeenCalled();
  visibility(true);
  expect(play).toHaveBeenCalledTimes(1);
  pause.mockClear();
  visibility(false);
  expect(pause).toHaveBeenCalledTimes(1);
  view.unmount();
});

it('does not spin without a controller and starts polling after connection', () => {
  const raf = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
  const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  let connected = false;
  vi.stubGlobal('navigator', { getGamepads: () => (connected ? [{ id: 'Pad', connected }] : []) });
  const hook = renderHook(() =>
    useConsoleGamepad({
      onConfirm: vi.fn(),
      onLeft: vi.fn(),
      onRight: vi.fn(),
      onUp: vi.fn(),
      onDown: vi.fn(),
      onBack: vi.fn(),
    }),
  );
  expect(raf).not.toHaveBeenCalled();
  connected = true;
  act(() => {
    window.dispatchEvent(new Event('gamepadconnected'));
  });
  expect(raf).toHaveBeenCalledTimes(1);
  connected = false;
  act(() => {
    window.dispatchEvent(new Event('gamepaddisconnected'));
  });
  expect(cancel).toHaveBeenCalledWith(42);
  hook.unmount();
});

it('opens the selected collection and reuses its cached list', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000, retry: false } },
  });
  client.setQueryData(['dashboard'], {
    total_games: 1,
    installed_games: 0,
    total_installed_bytes: 0,
    total_playtime_seconds: 0,
    continue_playing: [],
    recently_added: [],
    provider_counts: [],
    volume_stats: [],
  });
  client.setQueryData(['recent-sessions-home'], []);
  client.setQueryData(['collections'], [{ id: 'deck', name: 'Favoritos locais', game_count: 0 }]);
  const collections = vi.spyOn(nexusApi, 'listCollections');
  const games = vi.spyOn(nexusApi, 'listGames').mockResolvedValue([]);
  const previous = useUiStore.getState();
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  try {
    fireEvent.click(await view.findByRole('button', { name: /Favoritos locais/ }));
    expect(useUiStore.getState().collectionFilter).toBe('deck');
    expect(games).toHaveBeenCalledWith(expect.objectContaining({ collection_id: 'deck' }));
    expect(collections).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    client.clear();
    useUiStore.setState(previous, true);
  }
});

it.each([
  [true, 'Continuar jogando'],
  [false, 'Instalados'],
] as const)('shows playable games before recent imports with history %s', (history, title) => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: 60000, retry: false } },
  });
  const game = {
    id: 'a',
    canonical_title: 'Teste sem capa',
    primary_provider_id: 'steam',
    provider_ids: ['steam'],
    is_installed: true,
    total_playtime_seconds: history ? 600 : 0,
  };
  client.setQueryData(['dashboard'], {
    total_games: 1,
    installed_games: 1,
    total_installed_bytes: 0,
    total_playtime_seconds: 0,
    continue_playing: [game],
    recently_added: [game],
    provider_counts: [],
    volume_stats: [],
  });
  client.setQueryData(['recent-sessions-home'], []);
  client.setQueryData(['collections'], []);
  client.setQueryData(['home-personal-collections'], []);
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  try {
    const headings = view.getAllByRole('heading').map((el) => el.textContent);
    expect(headings).toContain(title);
    expect(headings.indexOf(title)).toBeLessThan(headings.indexOf('Recém-adicionados'));
    expect(view.getByRole('button', { name: 'Abrir detalhes de Teste sem capa' })).toBeVisible();
  } finally {
    view.unmount();
    client.clear();
  }
});
