import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { ConsoleKeyboard } from '../components/ConsoleKeyboard';
import { applyThemePalette, isValidThemePaletteId, THEME_PALETTES } from '../lib/themes';
import { useConsoleKeyboard } from '../store/consoleKeyboardStore';

function Form() {
  const [value, setValue] = useState('Jogo');
  return (
    <>
      <input aria-label="Título" value={value} onChange={(event) => setValue(event.target.value)} />
      <ConsoleKeyboard />
    </>
  );
}
afterEach(() => {
  act(() => useConsoleKeyboard.getState().close());
});
it('commits accented text through React onChange and cancels without replacing the input', () => {
  const { unmount } = render(<Form />);
  const input = screen.getByLabelText('Título') as HTMLInputElement;
  input.setSelectionRange(0, 4);
  act(() => useConsoleKeyboard.getState().open(input));
  fireEvent.click(screen.getByRole('button', { name: 'á' }));
  fireEvent.click(screen.getByRole('button', { name: 'Concluir' }));
  expect(input.value).toBe('á');
  act(() => useConsoleKeyboard.getState().open(input));
  fireEvent.click(screen.getByRole('button', { name: 'ç' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(input.value).toBe('á');
  unmount();
});
it('recognizes every theme and applies its actual colors', () => {
  expect(THEME_PALETTES).toHaveLength(10);
  for (const theme of THEME_PALETTES) {
    expect(isValidThemePaletteId(theme.id)).toBe(true);
    applyThemePalette(theme.id);
    expect(document.documentElement.style.getPropertyValue('--color-canvas')).toBe(theme.canvas);
    expect(document.documentElement.style.getPropertyValue('--color-accent')).toBe(theme.accent);
  }
  expect(isValidThemePaletteId('unknown')).toBe(false);
});
