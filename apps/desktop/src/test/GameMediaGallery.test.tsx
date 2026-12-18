import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GalleryOptions, GameMediaGallery } from '../components/GameMediaGallery';
import { nexusApi } from '../lib/ipc';
import type { GameMedia } from '../types/ipc';

vi.mock('../lib/ipc', () => ({
  nexusApi: { getGameMedia: vi.fn(), refreshGameMedia: vi.fn(), openExternalUrl: vi.fn() },
}));

const media: GameMedia = {
  reference: {
    title: 'Original · Nintendo 64',
    source: 'RAWG',
    source_url: 'https://rawg.io/games/original',
    critic_score: null,
    critic_count: null,
  },
  images: ['https://media.rawg.io/media/games/example.jpg'],
  metacritic_score: 90,
  metacritic_url: 'https://rawg.io/games/original',
  metacritic_source: 'RAWG · edição de referência',
  fetched_at: '2026-12-04T00:00:00Z',
  notices: [],
};

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function show(consoleMode = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <GameMediaGallery consoleMode={consoleMode} gameId="game-id" onChooseReference={vi.fn()} />
    </QueryClientProvider>,
  );
}

it('automatically resolves an uncached ISO and keeps image loading inside the validated protocol', async () => {
  vi.mocked(nexusApi.getGameMedia).mockResolvedValue(null);
  vi.mocked(nexusApi.refreshGameMedia).mockResolvedValue(media);
  show();
  await screen.findByRole('button', { name: 'Ampliar imagem 1' });
  expect(nexusApi.refreshGameMedia).toHaveBeenCalledWith('game-id');
  expect(screen.getByRole('img').getAttribute('src')).toMatch(
    /^http:\/\/nexusart.localhost\/game-id\/screenshot-0/,
  );
  expect(screen.getByText('Metacritic: 90/100 · RAWG · edição de referência')).toBeTruthy();
  expect(screen.queryByText(/Crítica agregada IGDB/)).toBeNull();
  vi.mocked(nexusApi.openExternalUrl).mockResolvedValue('Aberto');
  fireEvent.click(screen.getByRole('button', { name: 'Dados e imagens: RAWG' }));
  expect(nexusApi.openExternalUrl).toHaveBeenCalledWith('https://rawg.io/games/original');
});

it('uses saved metadata without issuing another provider request when reopened offline', async () => {
  vi.mocked(nexusApi.getGameMedia).mockResolvedValue(media);
  show();
  await screen.findByRole('button', { name: 'Ampliar imagem 1' });
  expect(nexusApi.refreshGameMedia).not.toHaveBeenCalled();
});

it('cycles images in Big Picture without settings or external source links', async () => {
  vi.mocked(nexusApi.getGameMedia).mockResolvedValue({ ...media, images: ['first', 'second'] });
  show(true);
  const prev = await screen.findByRole('button', { name: 'Imagem anterior' });
  fireEvent.click(prev);
  expect(screen.getByRole('img').getAttribute('src')).toContain('/screenshot-1?');
  fireEvent.click(screen.getByRole('button', { name: 'Próxima imagem' }));
  expect(screen.getByRole('img').getAttribute('src')).toContain('/screenshot-0?');
  expect(screen.queryByText('Atualizar imagens e notas')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Opções da galeria' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Dados e imagens/ })).toBeNull();
});

it('refreshes the shared media cache from settings and opens the reference editor', async () => {
  const client = new QueryClient();
  const choose = vi.fn();
  vi.mocked(nexusApi.refreshGameMedia).mockResolvedValue(media);
  render(
    <QueryClientProvider client={client}>
      <GalleryOptions gameId="game-id" onChooseReference={choose} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Atualizar imagens e notas' }));
  await screen.findByText('Consulta da galeria concluída.');
  expect(client.getQueryData(['game-media', 'game-id'])).toEqual(media);
  fireEvent.click(screen.getByRole('button', { name: /Escolher jogo original/ }));
  expect(choose).toHaveBeenCalledOnce();
});

it('returns focus to the selected thumbnail after navigating fullscreen', async () => {
  vi.mocked(nexusApi.getGameMedia).mockResolvedValue({ ...media, images: ['a', 'b'] });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Ampliar imagem 1' }));
  expect(document.activeElement?.textContent).toContain('Fechar');
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ver imagem 2' }));
});
