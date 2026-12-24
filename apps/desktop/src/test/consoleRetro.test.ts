import { expect, it } from 'vitest';
import {
  groupRetroSystems,
  matchesRetroFilter,
  retroArtSources,
  retroSystemBits,
  retroSystemKey,
} from '../lib/consoleRetro';

it('shows native recomps only in the Recomps and All filters', () => {
  const recomp = { provider_ids: ['recomps'] };
  expect(matchesRetroFilter(recomp, 'recomps')).toBe(true);
  expect(matchesRetroFilter(recomp, 'classics')).toBe(false);
  expect(matchesRetroFilter(recomp, 'all')).toBe(true);
});
it('keeps registered ROMs and manual recomps visible and honors the selected source on grouped games', () => {
  const game = { provider_ids: ['classics'] };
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
it('maps Xbox Series S and X to their own key, separate from Xbox One', () => {
  expect(retroSystemKey('Xbox Series S')).toBe('xboxseries');
  expect(retroSystemKey('Xbox Series X')).toBe('xboxseries');
  expect(retroSystemKey('Xbox Series X|S')).toBe('xboxseries');
  expect(retroSystemKey('Xbox One')).toBe('xboxone');
});
it('shows the 64-bit label for Xbox Series S and X in the platform header', () => {
  expect(retroSystemBits(retroSystemKey('Xbox Series S'))).toBe('64 bits');
  expect(retroSystemBits(retroSystemKey('Xbox Series X|S'))).toBe('64 bits');
});
it('uses the local Xbox Series X|S art as hero and the Xbox One brand icon in the shelf', () => {
  const hero = retroArtSources('xboxseries', 'hero');
  expect(hero).toHaveLength(1);
  expect(hero[0]).toMatch(/xboxseries\.png$/);
  expect(retroArtSources('xboxseries', 'color')[0]).toContain('/system-icons-COLOUR/xboxone.png');
  expect(retroArtSources('xboxseries', 'white')[0]).toContain(
    '/system-icons-WHITE-TRANSPARENT/xboxone.png',
  );
});
it('groups Xbox One and Xbox Series X|S as separate platforms with their own names', () => {
  const groups = groupRetroSystems([
    { system_name: 'Xbox One', canonical_title: 'A' },
    { system_name: 'Xbox Series S', canonical_title: 'B' },
    { system_name: 'Xbox Series X|S', canonical_title: 'C' },
  ]);
  expect(groups.map((g) => ({ key: g.key, name: g.name, count: g.games.length }))).toEqual([
    { key: 'xboxone', name: 'Xbox One', count: 1 },
    { key: 'xboxseries', name: 'Xbox Series X|S', count: 2 },
  ]);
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
