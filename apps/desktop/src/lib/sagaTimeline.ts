import type { FranchiseShelf, GameCardSummary } from '../types/ipc';
export const categories = [
  'Todos',
  'Série principal',
  'Clássicos',
  'Remakes e remasters',
  'Spin-offs',
];
export const tones = ['#96baff', '#83b6ff', '#ffc576', '#69e2bd', '#c9a4ff'];
export function timeline(shelf: FranchiseShelf) {
  const groups = new Map<string, string[]>();
  for (const sub of shelf.sub_series)
    for (const game of sub.games) groups.set(game.id, [...(groups.get(game.id) ?? []), sub.name]);
  const seen = new Set<string>();
  const discs = new Map<string, GameCardSummary>();
  const entries = shelf.games.flatMap((game) => {
    const names = groups.get(game.id) ?? [];
    const emulated =
      game.game_kind === 'emulated' ||
      game.primary_provider_id === 'classics' ||
      !!game.emulator_id ||
      names.includes('Emuladores');
    // Keep region, version and system in the key. Only merge explicit disc labels.
    const title = game.canonical_title;
    const base = title
      .replace(/[([]\s*(?:disc|disk|disco)\s*\d+(?:\s*(?:of|de)\s*\d+)?\s*[)\]]/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const key =
      emulated &&
      (game.disc_count ?? 0) < 2 &&
      base !== title.trim().replace(/\s+/g, ' ') &&
      game.system_name
        ? JSON.stringify([game.system_name, game.emulator_id, base, game.release_year])
        : game.id;
    if (seen.has(game.id)) return [];
    seen.add(game.id);
    if (key !== game.id) {
      const existing = discs.get(key);
      if (existing) {
        existing.disc_count = (existing.disc_count ?? 1) + 1;
        return [];
      }
      game = { ...game, canonical_title: base, disc_count: game.disc_count || 1 };
      discs.set(key, game);
    }
    const year = game.release_year || null;
    const labels = names.join(' ');
    const remake =
      /remake|remaster/i.test(`${labels} ${title}`) ||
      (/^resident evil [234]$/i.test(title) &&
        year === (title.endsWith('2') ? 2019 : title.endsWith('3') ? 2020 : 2023));
    const spin =
      /spin[- ]?offs?/i.test(labels.replace('Clássicos & Spin-offs', '')) ||
      (/\b(revelations|outbreak|operation raccoon city|umbrella corps)\b/i.test(title) &&
        /resident evil/i.test(title));
    const category = remake
      ? 3
      : spin
        ? 4
        : names.includes('Clássicos') || (year && year >= 1975 && year <= 2005)
          ? 2
          : 1;
    return [{ game, emulated, year, category, names }];
  });
  const extra = shelf.sub_series
    .map((s) => s.name)
    .filter(
      (n) => !/^((série principal|clássicos|remakes \/ remasters|emuladores|spin-offs))$/i.test(n),
    );
  const filters = [...categories, ...extra].map((label, i) => ({
    label,
    items: entries.filter(
      (e) => !i || e.category === i || (i >= categories.length && e.names.includes(label)),
    ),
  }));
  return { entries, filters };
}
export type Entry = ReturnType<typeof timeline>['entries'][number];
export function ordered(items: Entry[], sort: string) {
  const year = (g: GameCardSummary) => g.release_year || Infinity;
  return [...items].sort(({ game: a }, { game: b }) =>
    sort === 'title'
      ? a.sort_title.localeCompare(b.sort_title, 'pt-BR')
      : sort === 'time'
        ? b.total_playtime_seconds - a.total_playtime_seconds
        : year(a) - year(b),
  );
}
