import xboxSeriesHero from '../assets/retro/consoles/xboxseries.png';
import type { GameCardSummary } from '../types/ipc';
import catalog from './retroArtCatalog.json';

export type RetroFilterId = 'all' | 'classics' | 'recomps';

export interface ConsoleSystemFamily {
  id: 'playstation' | 'nintendo' | 'xbox' | 'sega_pc';
  label: string;
  accent: string;
  systems: readonly string[];
}

export const CONSOLE_SYSTEM_FAMILIES: readonly ConsoleSystemFamily[] = [
  {
    id: 'playstation',
    label: 'PlayStation',
    accent: '#4C82FF',
    systems: [
      'PlayStation 1',
      'PlayStation 2',
      'PlayStation 3',
      'PlayStation 4',
      'PlayStation 5',
      'PSP',
      'PS Vita',
    ],
  },
  {
    id: 'nintendo',
    label: 'Nintendo',
    accent: '#EF4444',
    systems: [
      'NES',
      'SNES',
      'Nintendo 64',
      'GameCube',
      'Wii',
      'Wii U',
      'Nintendo Switch',
      'Nintendo Switch 2',
      'GBA',
      'Nintendo DS',
      'Nintendo 3DS',
    ],
  },
  {
    id: 'xbox',
    label: 'Xbox',
    accent: '#2FD187',
    systems: ['Xbox', 'Xbox 360', 'Xbox One', 'Xbox Series X|S'],
  },
  {
    id: 'sega_pc',
    label: 'Sega & PC / Ports',
    accent: '#38BDF8',
    systems: ['Mega Drive', 'Dreamcast', 'PC / Ports'],
  },
] as const;

export const CONSOLE_SYSTEM_OPTIONS = CONSOLE_SYSTEM_FAMILIES.flatMap((f) => [...f.systems]);

export function matchesRetroFilter(
  game: Pick<GameCardSummary, 'provider_ids'>,
  filter: RetroFilterId,
) {
  const classic = game.provider_ids.includes('classics');
  const recomp = game.provider_ids.includes('recomps');
  return (filter !== 'recomps' && classic) || (filter !== 'classics' && recomp);
}

const aliases = new Map(
  Object.entries({
    gamecube: 'gc',
    'gamecube/wii': 'gc',
    nintendogamecube: 'gc',
    ngc: 'gc',
    playstation: 'psx',
    playstation1: 'psx',
    ps1: 'psx',
    playstation2: 'ps2',
    playstation3: 'ps3',
    playstation4: 'ps4',
    playstation5: 'ps5',
    playstationportable: 'psp',
    playstationvita: 'psvita',
    nintendo64: 'n64',
    nintendods: 'nds',
    nintendo3ds: 'n3ds',
    supernintendo: 'snes',
    supernintendoentertainmentsystem: 'snes',
    nintendoentertainmentsystem: 'nes',
    gameboy: 'gb',
    gameboycolor: 'gbc',
    gameboyadvance: 'gba',
    nintendowii: 'wii',
    nintendowiiu: 'wiiu',
    nintendoswitch: 'switch',
    nintendoswitch2: 'switch',
    xboxone: 'xboxone',
    'xboxseriesx|s': 'xboxseries',
    xboxseriesxs: 'xboxseries',
    xboxseriess: 'xboxseries',
    xboxseriesx: 'xboxseries',
    'pc/ports': 'pc',
    segadreamcast: 'dreamcast',
    segasaturn: 'saturn',
    segamegadrive: 'megadrive',
    segagenesis: 'genesis',
    segamastersystem: 'mastersystem',
  }),
);

const WII_TITLE_HINTS = [
  '(wii)',
  'wii sports',
  'wii play',
  'wii fit',
  'wii party',
  'wii music',
  'super mario galaxy',
  'skyward sword',
  'metroid prime 3',
  'donkey kong country returns',
  'xenoblade chronicles',
  'new super mario bros. wii',
  'mario kart wii',
  'super smash bros. brawl',
];

function isSharedDolphinLabel(name?: string | null) {
  const compact =
    name
      ?.trim()
      .toLowerCase()
      .replace(/[\s._-]/g, '') ?? '';
  return compact === 'gamecube/wii' || compact === 'wii/gamecube';
}

export function retroSystemKey(name?: string | null, title?: string | null) {
  if (isSharedDolphinLabel(name)) {
    const lowerTitle = title?.trim().toLowerCase() ?? '';
    if (WII_TITLE_HINTS.some((hint) => lowerTitle.includes(hint))) {
      return 'wii';
    }
    return 'gc';
  }
  const key =
    name
      ?.trim()
      .toLowerCase()
      .replace(/[\s._-]/g, '') ?? '';
  return aliases.get(key) ?? (key || 'unknown-system');
}

const CANONICAL_SYSTEM_NAMES: Record<string, string> = {
  gc: 'GameCube',
  wii: 'Wii',
  xboxseries: 'Xbox Series X|S',
};

// Largura de bits exibida ao lado do nome da plataforma. Xbox One e Xbox Series X|S
// são sistemas de 64 bits.
const RETRO_SYSTEM_BITS: Record<string, string> = {
  xboxone: '64 bits',
  xboxseries: '64 bits',
};

export function retroSystemBits(key: string) {
  return RETRO_SYSTEM_BITS[key] ?? null;
}

export function groupRetroSystems<
  T extends { system_name?: string | null; canonical_title?: string | null },
>(games: T[]) {
  const groups = new Map<string, { key: string; name: string; games: T[] }>();
  for (const game of games) {
    const key = retroSystemKey(game.system_name, game.canonical_title);
    const group = groups.get(key) ?? {
      key,
      name: CANONICAL_SYSTEM_NAMES[key] ?? (game.system_name?.trim() || 'Outros sistemas'),
      games: [] as T[],
    };
    group.games.push(game);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(a.key === 'unknown-system') - Number(b.key === 'unknown-system') ||
      a.name.localeCompare(b.name, 'pt-BR'),
  );
}

const pixelRoot =
  'https://raw.githubusercontent.com/RobZombie9043/pixel-es-de/b1b91927a677eeb4c84abc20ced8ec260953ab61/_inc/systems';
const iconRoot =
  'https://raw.githubusercontent.com/Zoidburg13/ES-DE-System-Icon-Set/5ede66c7156ec1bf4dec8aaba0bb24cb1bb97584';
// Arte de destaque própria do Xbox Series X|S, porque o conjunto público não tem essa
// imagem. O conjunto de ícones só tem o logo da marca, então o chip reaproveita o ícone do Xbox One.
const LOCAL_HERO_ART = new Map<string, string>([['xboxseries', xboxSeriesHero]]);
const ICON_ART_ALIASES = new Map<string, string>([['xboxseries', 'xboxone']]);

export function retroArtSources(key: string, kind: 'hero' | 'color' | 'white') {
  const artKey = key === 'ps5' ? 'ps4' : key;
  const iconKey = ICON_ART_ALIASES.get(artKey) ?? artKey;
  const icon = kind === 'white' ? 'system-icons-WHITE-TRANSPARENT' : 'system-icons-COLOUR';
  return [
    kind === 'hero' ? LOCAL_HERO_ART.get(artKey) : undefined,
    kind === 'hero' && catalog.consoles.includes(artKey) && `${pixelRoot}/consoles/${artKey}.png`,
    kind !== 'hero' && catalog[icon].includes(iconKey) && `${iconRoot}/${icon}/${iconKey}.png`,
    catalog.logos.includes(artKey) && `${pixelRoot}/logos/${artKey}.webp`,
  ].filter((url): url is string => typeof url === 'string');
}
