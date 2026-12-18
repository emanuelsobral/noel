import { useSyncExternalStore } from 'react';
export type ThemePaletteId =
  | 'obsidian'
  | 'steam_slate'
  | 'emerald_cyber'
  | 'crimson_forge'
  | 'oled_black'
  | 'amethyst'
  | 'amber'
  | 'arctic'
  | 'sakura'
  | 'copper'
  | `custom-${string}`;

export interface ThemePaletteDefinition {
  id: ThemePaletteId;
  name: string;
  description: string;
  canvas: string;
  surface: string;
  elevated: string;
  border: string;
  accent: string;
  glow?: number;
  radius?: number;
}

export const THEME_PALETTES: ThemePaletteDefinition[] = [
  {
    id: 'obsidian',
    glow: 12,
    radius: 12,
    name: 'Obsidian Blue',
    description: 'Grafite e azul elétrico',
    canvas: '#090B10',
    surface: '#11151E',
    elevated: '#181E2B',
    border: '#232B3D',
    accent: '#4C82FF',
  },
  {
    id: 'steam_slate',
    glow: 18,
    radius: 5,
    name: 'Steam Slate',
    description: 'Ardósia e azul-céu',
    canvas: '#0E141B',
    surface: '#16202D',
    elevated: '#1E2C3D',
    border: '#2A3F5A',
    accent: '#66C0F4',
  },
  {
    id: 'emerald_cyber',
    glow: 16,
    radius: 10,
    name: 'Midnight Emerald',
    description: 'Verde profundo e esmeralda',
    canvas: '#070D0B',
    surface: '#0F1915',
    elevated: '#162620',
    border: '#213B31',
    accent: '#2FD187',
  },
  {
    id: 'crimson_forge',
    glow: 21,
    radius: 6,
    name: 'Crimson Forge',
    description: 'Grafite quente e carmesim',
    canvas: '#0F090B',
    surface: '#191014',
    elevated: '#24161C',
    border: '#3B232D',
    accent: '#F05D6C',
  },
  {
    id: 'oled_black',
    glow: 0,
    radius: 8,
    name: 'OLED Pure Black',
    description: 'Preto puro e azul elétrico',
    canvas: '#000000',
    surface: '#0A0C10',
    elevated: '#121620',
    border: '#1F2636',
    accent: '#4C82FF',
  },
  {
    id: 'amethyst',
    glow: 24,
    radius: 18,
    name: 'Amethyst Night',
    description: 'Berinjela e lilás',
    canvas: '#0E0A16',
    surface: '#191123',
    elevated: '#251A33',
    border: '#48345D',
    accent: '#BF9BFF',
  },
  {
    id: 'amber',
    glow: 18,
    radius: 4,
    name: 'Amber Arcade',
    description: 'Grafite e âmbar',
    canvas: '#100D08',
    surface: '#1D180F',
    elevated: '#2C2415',
    border: '#51432C',
    accent: '#F4BE62',
  },
  {
    id: 'arctic',
    glow: 17,
    radius: 14,
    name: 'Arctic Teal',
    description: 'Azul glacial e turquesa',
    canvas: '#071115',
    surface: '#0E2027',
    elevated: '#17313A',
    border: '#2A4D59',
    accent: '#71D9E2',
  },
  {
    id: 'sakura',
    glow: 22,
    radius: 20,
    name: 'Sakura Dusk',
    description: 'Ameixa e rosa suave',
    canvas: '#130C13',
    surface: '#231521',
    elevated: '#342131',
    border: '#593A51',
    accent: '#F3A9CF',
  },
  {
    id: 'copper',
    glow: 14,
    radius: 9,
    name: 'Copper Studio',
    description: 'Café e cobre',
    canvas: '#140E0B',
    surface: '#241B15',
    elevated: '#35271F',
    border: '#594334',
    accent: '#EAAF85',
  },
];

const storageKey = 'nexus.customThemes.v1';
export const colorKeys = ['canvas', 'surface', 'elevated', 'border', 'accent'] as const;
export function contrast(a: string, b: string) {
  function lum(hex: string) {
    return [1, 3, 5].reduce((sum, k, i) => {
      const x = Number.parseInt(hex.slice(k, k + 2), 16) / 255;
      return (
        sum +
        [0.2126, 0.7152, 0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
      );
    }, 0);
  }
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function paletteError(t: ThemePaletteDefinition) {
  if (!colorKeys.every((k) => /^#[a-f0-9]{6}$/i.test(t[k])))
    return 'Complete as cores em hexadecimal.';
  for (const key of ['canvas', 'surface', 'elevated'] as const) {
    if (contrast(t[key], '#b4bfd1') < 4.5)
      return 'Escureça o fundo ou os painéis para ler os textos secundários.';
  }
  if (contrast(t.accent, '#090b10') < 4.5)
    return 'Clareie o destaque para manter o texto do botão legível.';
  if (contrast(t.accent, t.surface) < 3 || contrast(t.accent, t.canvas) < 3)
    return 'Aumente a diferença entre o destaque e o fundo.';
  return '';
}
function loadThemes(): ThemePaletteDefinition[] {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (Array.isArray(data))
      return data.filter(
        (t) =>
          t &&
          typeof t.id === 'string' &&
          /^custom-[a-z0-9-]+$/.test(t.id) &&
          typeof t.name === 'string' &&
          t.name.trim() &&
          typeof t.description === 'string' &&
          Number.isInteger(t.glow) &&
          t.glow >= 0 &&
          t.glow <= 30 &&
          Number.isInteger(t.radius) &&
          t.radius >= 0 &&
          t.radius <= 24 &&
          !paletteError(t),
      );
  } catch {}
  return [];
}
let catalog = [...THEME_PALETTES, ...loadThemes()];
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function useThemeCatalog() {
  return useSyncExternalStore(subscribe, () => catalog);
}
export function saveCustomTheme(t: ThemePaletteDefinition, remove = false) {
  const custom = catalog.filter((item) => item.id.startsWith('custom-'));
  if (!t.id.startsWith('custom-')) throw new Error('Tema original protegido.');
  const next = remove
    ? custom.filter((item) => item.id !== t.id)
    : custom.some((item) => item.id === t.id)
      ? custom.map((item) => (item.id === t.id ? t : item))
      : [...custom, t];
  localStorage.setItem(storageKey, JSON.stringify(next));
  catalog = [...THEME_PALETTES, ...next];
  for (const notify of listeners) notify();
}
export function isValidThemePaletteId(value: unknown): value is ThemePaletteId {
  return catalog.some((t) => t.id === value);
}
export function applyThemePalette(id: ThemePaletteId) {
  if (typeof document !== 'undefined')
    paintTheme(document.documentElement, catalog.find((t) => t.id === id) ?? THEME_PALETTES[0]);
}
export function paintTheme(root: HTMLElement, theme: ThemePaletteDefinition) {
  root.style.setProperty('--theme-glow', `${theme.glow ?? 12}%`);
  root.style.setProperty('--theme-radius', `${theme.radius ?? 12}px`);
  root.style.setProperty('--theme-small-radius', `${Math.round((theme.radius ?? 12) * 0.65)}px`);
  root.dataset.theme = theme.id;
  root.style.setProperty('--color-canvas', theme.canvas);
  root.style.setProperty('--color-surface', theme.surface);
  root.style.setProperty('--color-elevated', theme.elevated);
  root.style.setProperty('--color-subtle-border', theme.border);
  root.style.setProperty('--color-accent', theme.accent);
}
