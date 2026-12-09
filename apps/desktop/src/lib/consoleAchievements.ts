import type { AchievementView, GameAchievementRollup } from '../types/ipc';

/** Keep the chosen store separate; never add another store's progress to Steam. */
export function consoleAchievements(items: AchievementView[], provider: string): AchievementView[] {
  const store = items.filter((item) => item.provider_id === provider);
  const official =
    provider === 'steam' ? store.filter((item) => item.source === 'official_steam') : [];
  const unique = new Map<string, AchievementView>();
  for (const item of official.length ? official : store) unique.set(item.api_key, item);
  return [...unique.values()];
}

/** Prefer real Steam data, not just a Steam library link; otherwise use one available store. */
export function consoleAchievementProvider(
  items: AchievementView[],
  preferred: string,
): string | null {
  if (items.some((item) => item.provider_id === 'steam')) return 'steam';
  if (items.some((item) => item.provider_id === preferred)) return preferred;
  return items[0]?.provider_id ?? null;
}

export function prioritizeSteamRollups(
  available: GameAchievementRollup[],
  steam: GameAchievementRollup[],
): GameAchievementRollup[] {
  const games = new Map(available.map((game) => [game.game_id, game]));
  for (const game of steam) games.set(game.game_id, game);
  return [...games.values()].sort(
    (a, b) =>
      b.completion_percent - a.completion_percent ||
      a.canonical_title.localeCompare(b.canonical_title, 'pt-BR'),
  );
}
