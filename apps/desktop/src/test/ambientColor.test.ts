import { expect, it } from 'vitest';
import { dominantColor } from '../lib/ambientColor';

it('ignora transparência, preto e cinza sem alterar a paleta', () => {
  expect(
    dominantColor(new Uint8ClampedArray([255, 0, 0, 0, 0, 0, 0, 255, 198, 198, 198, 255])),
  ).toBe('var(--color-accent)');
});
it('preserva a faixa predominante sem misturar matizes opostos', () => {
  expect(
    dominantColor(new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 255, 255])),
  ).toBe('rgb(236 0 0)');
});
it('agrupa os vermelhos dos dois lados do zero', () => {
  expect(
    dominantColor(new Uint8ClampedArray([220, 12, 0, 255, 220, 0, 12, 255, 0, 0, 255, 255])),
  ).toBe('rgb(236 6 6)');
});
