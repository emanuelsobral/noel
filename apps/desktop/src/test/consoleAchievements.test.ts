import { describe, expect, it } from 'vitest';
import {
  consoleAchievementProvider,
  consoleAchievements,
  prioritizeSteamRollups,
} from '../lib/consoleAchievements';
import type { AchievementView, GameAchievementRollup } from '../types/ipc';

function achievement(index: number, provider: string): AchievementView {
  return {
    id: `${provider}-${index}`,
    game_id: 'test-game',
    provider_id: provider,
    api_key: `achievement-${index}`,
    name: `Conquista ${index}`,
    description: null,
    icon_unlocked_url: null,
    icon_locked_url: null,
    is_hidden: false,
    is_unlocked: provider === 'steam' && index < 90,
    unlocked_at: null,
    rarity_percent: null,
    source: provider === 'steam' ? 'official_steam' : 'official_galaxy_cache',
  };
}

describe('Big Picture store-specific achievements', () => {
  it('shows 90/113 Steam achievements instead of adding 113 Xbox achievements', () => {
    const items = Array.from({ length: 113 }, (_, index) => [
      achievement(index, 'steam'),
      achievement(index, 'xbox'),
    ]).flat();
    const steam = consoleAchievements(items, 'steam');
    expect(steam).toHaveLength(113);
    expect(steam.filter((item) => item.is_unlocked)).toHaveLength(90);
    expect(steam.filter((item) => !item.is_unlocked)).toHaveLength(23);
  });
  it('prefers official Steam rows over cached copies and deduplicates API keys', () => {
    const official = achievement(0, 'steam');
    const cached = { ...official, id: 'cache', source: 'official_galaxy_cache' as const };
    expect(consoleAchievements([cached, official, official], 'steam')).toEqual([official]);
  });
  it('keeps an unavailable Steam list empty instead of showing another store as Steam', () => {
    expect(consoleAchievements([achievement(0, 'xbox')], 'steam')).toEqual([]);
  });
});

it('falls back to available data and prefers Steam when present', () => {
  const items = [achievement(0, 'xbox')];
  expect(consoleAchievementProvider(items, 'steam')).toBe('xbox');
  expect(consoleAchievementProvider([...items, achievement(0, 'steam')], 'xbox')).toBe('steam');
  expect(consoleAchievementProvider([], 'steam')).toBeNull();
});
it('overrides rollups with Steam while preserving other games', () => {
  const xbox: GameAchievementRollup = {
    game_id: 'a',
    canonical_title: 'A',
    provider_id: 'xbox',
    cover_cache_path: null,
    unlocked_count: 100,
    total_count: 113,
    completion_percent: 88,
    source: 'official_galaxy_cache',
  };
  const other = { ...xbox, game_id: 'b' };
  const steam = { ...xbox, provider_id: 'steam', unlocked_count: 90, completion_percent: 79 };
  const result = prioritizeSteamRollups([xbox, other], [steam]);
  expect(result).toHaveLength(2);
  expect(result.find((game) => game.game_id === 'a')).toEqual(steam);
  expect(result.find((game) => game.game_id === 'b')).toEqual(other);
});
