import { expect, it } from 'vitest';
import { groupRetroSystems, matchesRetroFilter, retroArtSources } from '../lib/consoleRetro';

it('shows installed native GameWave ports in Recomps and excludes the web and uninstalled catalog', () => {
  const port = { provider_ids: ['gamewave'], game_kind: 'native' as const, is_installed: true };
  expect(matchesRetroFilter(port, 'recomps')).toBe(true);
  expect(matchesRetroFilter(port, 'classics')).toBe(false);
  expect(matchesRetroFilter({ ...port, is_installed: false }, 'all')).toBe(false);
  expect(matchesRetroFilter({ ...port, game_kind: 'web_game' }, 'all')).toBe(false);
});
it('keeps registered ROMs and manual recomps visible and honors the selected source on grouped games', () => {
  const game = {
    provider_ids: ['classics', 'gamewave'],
    game_kind: 'emulated' as const,
    is_installed: false,
  };
  expect(matchesRetroFilter(game, 'classics')).toBe(true);
  expect(matchesRetroFilter(game, 'recomps')).toBe(false);
  expect(matchesRetroFilter({ ...game, provider_ids: ['recomps'] }, 'recomps')).toBe(true);
});

it('groups aliases while keeping other systems and unlabeled games accessible', () => {
  const games = ['GameCube', 'Nintendo GameCube', 'Wii', 'Novo portátil', null].map(
    (system_name) => ({ system_name }),
  );
  const groups = groupRetroSystems(games);
  expect(groups.find((system) => system.key === 'gc')?.games).toHaveLength(2);
  expect(groups).toHaveLength(4);
  expect(groups.at(-1)?.name).toBe('Outros sistemas');
});
it('uses the console before its logo and selects the appropriate carousel variant', () => {
  expect(retroArtSources('gc', 'hero').map((url) => url.split('/').slice(-2).join('/'))).toEqual([
    'consoles/gc.png',
    'logos/gc.webp',
  ]);
  expect(retroArtSources('gc', 'white')[0]).toContain('WHITE-TRANSPARENT');
  expect(retroArtSources('gc', 'color')[0]).toContain('COLOUR');
  expect(retroArtSources('unknown-system', 'hero')).toEqual([]);
});

it('separates shared GameCube/Wii entries into GameCube and Wii with official pixel art', () => {
  const groups = groupRetroSystems([
    { system_name: 'GameCube/Wii', canonical_title: 'Metal Gear Solid - The Twin Snakes' },
    { system_name: 'GameCube / Wii', canonical_title: 'Super Mario Galaxy' },
    { system_name: 'GameCube', canonical_title: 'The Legend of Zelda: The Wind Waker' },
    { system_name: 'Wii', canonical_title: 'Wii Sports' },
  ]);
  expect(groups.map((g) => ({ key: g.key, name: g.name, count: g.games.length }))).toEqual([
    { key: 'gc', name: 'GameCube', count: 2 },
    { key: 'wii', name: 'Wii', count: 2 },
  ]);
  expect(retroArtSources('gc', 'hero')[0]).toContain('/consoles/gc.png');
  expect(retroArtSources('wii', 'hero')[0]).toContain('/consoles/wii.png');
});
