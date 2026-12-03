export type ThemePaletteId =
  | 'obsidian'
  | 'steam_slate'
  | 'emerald_cyber'
  | 'crimson_forge'
  | 'oled_black';

export interface ThemePaletteDefinition {
  id: ThemePaletteId;
  name: string;
  description: string;
  canvas: string;
  surface: string;
  elevated: string;
  border: string;
  accent: string;
}

export const THEME_PALETTES: ThemePaletteDefinition[] = [
  {
    id: 'obsidian',
    name: 'Obsidian Blue',
    description: 'Tema padrão NEXUS com azul elétrico e cinza espacial.',
    canvas: '#090B10',
    surface: '#11151E',
    elevated: '#181E2B',
    border: '#232B3D',
    accent: '#4C82FF',
  },
  {
    id: 'steam_slate',
    name: 'Steam Slate',
    description: 'Azul petróleo inspirado no cliente clássico da Steam.',
    canvas: '#0E141B',
    surface: '#16202D',
    elevated: '#1E2C3D',
    border: '#2A3F5A',
    accent: '#66C0F4',
  },
  {
    id: 'emerald_cyber',
    name: 'Midnight Emerald',
    description: 'Contraste escuro com destaque verde esmeralda.',
    canvas: '#070D0B',
    surface: '#0F1915',
    elevated: '#162620',
    border: '#213B31',
    accent: '#2FD187',
  },
  {
    id: 'crimson_forge',
    name: 'Crimson Forge',
    description: 'Preto grafite quente com acentos carmesim.',
    canvas: '#0F090B',
    surface: '#191014',
    elevated: '#24161C',
    border: '#3B232D',
    accent: '#F05D6C',
  },
  {
    id: 'oled_black',
    name: 'OLED Pure Black',
    description: 'Preto absoluto #000000 para monitores OLED e máximo contraste.',
    canvas: '#000000',
    surface: '#0A0C10',
    elevated: '#121620',
    border: '#1F2636',
    accent: '#4C82FF',
  },
];

export function isValidThemePaletteId(value: unknown): value is ThemePaletteId {
  return (
    value === 'obsidian' ||
    value === 'steam_slate' ||
    value === 'emerald_cyber' ||
    value === 'crimson_forge' ||
    value === 'oled_black'
  );
}

export function applyThemePalette(id: ThemePaletteId): void {
  if (typeof document === 'undefined') return;
  const theme = THEME_PALETTES.find((t) => t.id === id) ?? THEME_PALETTES[0];
  const root = document.documentElement;
  root.dataset.theme = theme.id;
  root.style.setProperty('--color-canvas', theme.canvas);
  root.style.setProperty('--color-surface', theme.surface);
  root.style.setProperty('--color-elevated', theme.elevated);
  root.style.setProperty('--color-subtle-border', theme.border);
  root.style.setProperty('--color-accent', theme.accent);
}
