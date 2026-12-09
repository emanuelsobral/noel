import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ConsoleGameDetailOverlay } from '../components/ConsoleGameDetailOverlay';

it('enters the trophy list from the gallery and follows the focused achievement across filters', () => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(['game-detail', 'g'], {
    id: 'g',
    canonical_title: 'Jogo',
    description: 'Descrição',
    provider_games: [{ provider_id: 'gog' }],
    preferred_provider_id: 'gog',
    installations: [],
    genres: [],
    total_playtime_seconds: 0,
  });
  const achievements = [
    { provider_id: 'gog', id: 'gog', name: 'Outra loja' },
    { provider_id: 'xbox', id: 'first', name: 'Primeira', is_unlocked: true },
    { provider_id: 'xbox', id: 'next', name: 'Segunda', is_unlocked: false },
  ].map((item) => ({
    ...item,
    api_key: item.id,
    rarity_percent: null,
    description: `Detalhes ${item.name}`,
  }));
  client.setQueryData(['game-achievements', 'g'], { achievements });
  render(
    <QueryClientProvider client={client}>
      <ConsoleGameDetailOverlay
        gameId="g"
        initialTab={1}
        achievementStore="xbox"
        onClose={vi.fn()}
        onNotify={vi.fn()}
      />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('button', { name: /Primeira/ })).toHaveFocus();
  expect(screen.queryByText('Outra loja')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Pendentes 1/ }));
  expect(screen.getByRole('button', { name: /Segunda/ })).toHaveFocus();
  expect(screen.getByText('Detalhes Segunda')).toBeVisible();
  expect(screen.queryByText('Detalhes Primeira')).not.toBeInTheDocument();
});
