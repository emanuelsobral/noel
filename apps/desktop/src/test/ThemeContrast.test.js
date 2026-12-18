import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { THEME_PALETTES } from '../lib/themes';

const css = readFileSync('src/index.css', 'utf8');
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

it.each(THEME_PALETTES)('keeps action labels readable in $name', ({ accent }) => {
  const ink = css.match(/--color-on-accent:\s*(#[\da-f]{6});/i)?.[1];
  if (!ink) throw new Error('Missing --color-on-accent');
  expect((luminance(accent) + 0.05) / (luminance(ink) + 0.05)).toBeGreaterThanOrEqual(4.5);
});
