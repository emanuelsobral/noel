import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ConsoleFranchiseMosaicCard } from '../components/ConsoleCards';
import {
  readFranchiseBackgrounds,
  resolveFranchiseBackdrop,
  saveFranchiseBackground,
} from '../lib/franchiseBackground';
import { sagaEditions } from '../lib/sagaEditions';
import { ordered, timeline } from '../lib/sagaTimeline';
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
  ['future-series', 2, true, true],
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

it('preserves local revisions when resetting another franchise', () => {
  const local = { kind: 'local', key: 'metal-gear', rev: 42 } as const;
  try {
    saveFranchiseBackground('metal-gear', local);
    saveFranchiseBackground('resident-evil', { kind: 'url', url: 'https://example.org/art.jpg' });
    expect(readFranchiseBackgrounds()['resident-evil']).toMatchObject({ kind: 'url' });
    saveFranchiseBackground('resident-evil', null);
    expect(readFranchiseBackgrounds()).toEqual({ 'metal-gear': local });
  } finally {
    window.localStorage.removeItem('nexus.franchiseBackgrounds');
  }
});
it('uses the selected game and falls back when removed', () => {
  const shelf: FranchiseShelf = {
    id: 'series',
    name: 'Series',
    games_count: 2,
    installed_count: 0,
    completed_count: 0,
    total_playtime_seconds: 0,
    sub_series: [],
    games: [
      { ...game, id: 'a', banner_cache_path: 'banner.png' },
      { ...game, id: 'b' },
    ],
  };
  const resolve = (gameId: string) =>
    resolveFranchiseBackdrop(shelf, { series: { kind: 'game', gameId } });
  expect(resolve('b')).toMatchObject({ game: { id: 'b' } });
  expect(resolve('missing')).toMatchObject({ game: { id: 'a' } });
});

function series(games: GameCardSummary[]): FranchiseShelf {
  return {
    id: 'test',
    name: 'Série',
    games_count: games.length,
    installed_count: 0,
    completed_count: 0,
    total_playtime_seconds: 0,
    games,
    sub_series: [],
  };
}
it('keeps editions separate, ties stable and unknown years last', () => {
  const items = [null, 2019, 1998, 2012, 2012].map((release_year, i) => ({
    ...game,
    release_year,
    id: String(i),
    canonical_title: 'Resident Evil 2',
  }));
  const { entries, filters } = timeline(series([...items, items[1]]));
  expect(ordered(entries, 'year').map((e) => e.game.id)).toEqual(['2', '3', '4', '1', '0']);
  expect(filters[2].items[0].game.id).toBe('2');
  expect(filters[3].items[0].game.id).toBe('1');
});
it('merges matching MGS discs only within a system and edition', () => {
  const games = ['(BR)', '(BR)', '(USA)', '(BR) (Rev 1)'].map((region, i) => ({
    ...game,
    id: String(i),
    game_kind: 'emulated' as const,
    system_name: 'PS1',
    release_year: 1998,
    canonical_title: `Metal Gear Solid (Disco ${i + 1}) ${region}`,
  }));
  const { filters } = timeline(series(games));
  expect(filters[2].items[0].game.disc_count).toBe(2);
  expect(filters[2].items.filter((e) => e.emulated)).toHaveLength(3);
});
