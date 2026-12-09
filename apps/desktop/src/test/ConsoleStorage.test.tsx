import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { ConsoleStorage } from '../components/ConsoleStorage';

const volumes = [48, 2].map((count, index) => {
  const volume_root = index ? 'D:' : 'C:';
  const games = Array.from({ length: count }, (_, i) => ({
    installation_id: volume_root + i,
    game_id: volume_root + i,
    canonical_title: `Jogo ${i}`,
    provider_id: 'steam',
    volume_root,
    install_path: volume_root,
    size_bytes: i === count - 1 ? null : (index ? 1000 : 100) - i,
    cover_cache_path: null,
    last_played_at: null,
  }));
  return {
    volume_root,
    installed_count: count,
    known_size_count: count - 1,
    total_size_bytes: games.reduce((n, g) => n + (g.size_bytes ?? 0), 0),
    games,
  };
});
function Storage({ open }: { open: (id: string) => void }) {
  const [root, onRoot] = useState<string | null>(null);
  return (
    <ConsoleStorage
      data={{
        volumes,
        total_installed_games: 50,
        total_size_bytes: volumes.reduce((n, v) => n + v.total_size_bytes, 0),
      }}
      root={root}
      onRoot={onRoot}
      loading={false}
      error={false}
      onOpenGame={open}
      onBack={vi.fn()}
      onNextTab={vi.fn()}
      onPrevTab={vi.fn()}
      onRetry={vi.fn()}
      onMenu={vi.fn()}
      disabled={false}
    />
  );
}
it('orders installations globally, reaches the end of a large drive and remembers its selection', () => {
  const open = vi.fn();
  render(<Storage open={open} />);
  const key = (key: string) => fireEvent.keyDown(window, { key });
  key('Enter');
  expect(open).toHaveBeenLastCalledWith('D:0');
  key(']');
  expect(screen.getByRole('heading', { name: 'C:' })).toBeVisible();
  expect(screen.getByText('1 sem tamanho informado')).toBeVisible();
  for (let i = 0; i < 47; i++) key('ArrowDown');
  key('Enter');
  expect(open).toHaveBeenLastCalledWith('C:47');
  key('ArrowRight');
  key('Enter');
  expect(open).toHaveBeenLastCalledWith('D:0');
  key('ArrowLeft');
  key('Enter');
  expect(open).toHaveBeenLastCalledWith('C:47');
});
