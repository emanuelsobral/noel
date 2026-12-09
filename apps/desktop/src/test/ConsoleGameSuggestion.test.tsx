import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ConsoleGameSuggestion } from '../components/ConsoleGameSuggestion';
import { nexusApi } from '../lib/ipc';
import type { GameCardSummary } from '../types/ipc';

it('recommends a planned title from the draw, excludes it on reroll and offers play only for installed games', async () => {
  const candidate = {
    id: 'one',
    canonical_title: 'Instalado',
    backlog_status: 'playing',
    is_installed: true,
    is_favorite: false,
  } as GameCardSummary;
  const planned = {
    ...candidate,
    id: 'two',
    canonical_title: 'Próxima aventura',
    backlog_status: 'plan_to_play' as const,
    is_installed: false,
  };
  const pick = vi
    .spyOn(nexusApi, 'pickRandomGame')
    .mockResolvedValueOnce({
      picked: candidate,
      runners_up: [planned],
      eligible_count: 2,
      seed_used: 1,
    })
    .mockResolvedValueOnce({ picked: candidate, runners_up: [], eligible_count: 1, seed_used: 2 });
  try {
    const play = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ConsoleGameSuggestion onClose={vi.fn()} onDetails={vi.fn()} onPlay={play} />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Próxima aventura' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Jogar agora/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Sortear outro/ }));
    expect(await screen.findByRole('heading', { name: 'Instalado' })).toBeVisible();
    expect(pick).toHaveBeenLastCalledWith({ installed_only: false, exclude_game_ids: ['two'] });
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(play).toHaveBeenCalledWith('one');
  } finally {
    pick.mockRestore();
  }
});

it('applies PC-parity randomizer filters (installed, unplayed, collection, tag, volume, max hours) and resets cleanly', async () => {
  const sample = {
    id: 'filtered-game',
    canonical_title: 'Hades',
    backlog_status: 'never_played',
    is_installed: true,
    is_favorite: false,
  } as GameCardSummary;
  const pick = vi.spyOn(nexusApi, 'pickRandomGame').mockResolvedValue({
    picked: sample,
    runners_up: [],
    eligible_count: 1,
    seed_used: 42,
  });
  const listCollections = vi.spyOn(nexusApi, 'listCollections').mockResolvedValue([
    {
      id: 'col-1',
      name: 'Indie',
      game_count: 12,
      description: null,
      color: '#4C82FF',
      is_dynamic: false,
      rules: null,
      created_at: '',
      updated_at: '',
    },
  ]);
  const listTags = vi
    .spyOn(nexusApi, 'listTags')
    .mockResolvedValue([{ id: 'tag-1', name: 'Roguelike', color: '#2FD187', game_count: 5 }]);
  const listVolumes = vi.spyOn(nexusApi, 'listVolumes').mockResolvedValue(['H:\\']);
  try {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ConsoleGameSuggestion onClose={vi.fn()} onDetails={vi.fn()} onPlay={vi.fn()} />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Hades' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Apenas instalados/ }));
    fireEvent.click(screen.getByRole('button', { name: /Nunca jogados/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Filtrar por coleção' }));
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar por tag' }));
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar por disco' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tempo máximo jogado' }));

    await vi.waitFor(() => {
      expect(pick).toHaveBeenLastCalledWith({
        installed_only: true,
        unplayed_only: true,
        collection_id: 'col-1',
        tag_id: 'tag-1',
        volume_root: 'H:\\',
        max_playtime_minutes: 120,
        exclude_game_ids: [],
      });
    });

    fireEvent.click(screen.getByRole('button', { name: /Limpar filtros/ }));
    await vi.waitFor(() => {
      expect(pick).toHaveBeenLastCalledWith({
        installed_only: false,
        exclude_game_ids: [],
      });
    });
  } finally {
    pick.mockRestore();
    listCollections.mockRestore();
    listTags.mockRestore();
    listVolumes.mockRestore();
  }
});
