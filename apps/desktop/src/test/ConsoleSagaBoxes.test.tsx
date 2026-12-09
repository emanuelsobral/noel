import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ConsoleFranchiseMosaicCard } from '../components/ConsoleCards';
import { sagaEditions } from '../lib/sagaEditions';
import type { FranchiseShelf, GameCardSummary } from '../types/ipc';

afterEach(cleanup);
const game: GameCardSummary = {
  id: 'a',
  canonical_title: 'A',
  sort_title: 'a',
  game_kind: 'launcher_dependent',
  backlog_status: 'playing',
  is_favorite: false,
  is_hidden: false,
  primary_provider_id: 'steam',
  provider_ids: ['steam'],
  is_installed: false,
  install_state: 'uninstalled',
  size_bytes: null,
  volume_root: null,
  cover_cache_path: 'cover.png',
  banner_cache_path: null,
  logo_cache_path: null,
  icon_cache_path: null,
  total_playtime_seconds: 0,
  last_played_at: null,
};
it.each([
  ['resident-evil', 3, true, true],
  ['future-series', 2, true, false],
  ['collection:resident-evil', 1, false, false],
  ['collection:empty', 0, false, false],
] as const)('composes %s from its own games', (id, count, boxed, printed) => {
  const shelf: FranchiseShelf = {
    id,
    name: 'Seleção',
    games_count: count,
    installed_count: 0,
    completed_count: 0,
    total_playtime_seconds: 0,
    sub_series: [],
    games: Array.from({ length: count }, (_, i) => ({ ...game, id: String(i) })),
  };
  render(<ConsoleFranchiseMosaicCard shelf={shelf} focused onSelect={vi.fn()} />);
  const card = screen.getByRole('button', { name: /Seleção/ });
  expect(card.querySelectorAll('.case-cover')).toHaveLength(count);
  expect(Boolean(card.querySelector('.case-spine'))).toBe(boxed);
  expect(Boolean(card.querySelector('.case-print'))).toBe(printed);
});
it('keeps collector editions for the complete inventory beyond the dashboard limit', () => {
  expect(sagaEditions.size).toBe(167);
  expect(sagaEditions.get('resident-evil')).not.toEqual(sagaEditions.get('metal-gear'));
  expect(sagaEditions.has('youtubers-life')).toBe(true);
});
