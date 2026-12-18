import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import {
  ControllerButton,
  ControllerContext,
  controllerFamily,
  readControllerPreference,
} from '../components/ControllerButton';

afterEach(() => {
  cleanup();
  localStorage.removeItem('nexus.controllerPrompts');
});
it('uses Sony names and USB vendor IDs in auto mode and honors explicit choices', () => {
  expect(controllerFamily('auto', 'Wireless Controller (Vendor: 054c Product: 09cc)')).toBe(
    'playstation',
  );
  expect(controllerFamily('auto', 'DualSense Wireless Controller')).toBe('playstation');
  expect(controllerFamily('auto', 'Xbox Wireless Controller')).toBe('xbox');
  expect(controllerFamily('auto', null)).toBe('xbox');
  expect(controllerFamily('playstation', 'Xbox 360 Controller')).toBe('playstation');
  expect(controllerFamily('xbox', 'DualSense')).toBe('xbox');
});
it('reads the saved preference and ignores invalid values', () => {
  localStorage.setItem('nexus.controllerPrompts', 'playstation');
  expect(readControllerPreference()).toBe('playstation');
  localStorage.setItem('nexus.controllerPrompts', 'invalid');
  expect(readControllerPreference()).toBe('auto');
});
it('updates face symbols and shoulder labels together with accessible names', () => {
  const view = (family: 'xbox' | 'playstation') => (
    <ControllerContext.Provider value={family}>
      <button type="button">
        <ControllerButton button="A" /> Abrir
      </button>
      <ControllerButton button="RT" />
    </ControllerContext.Provider>
  );
  const { rerender } = render(view('xbox'));
  expect(screen.getByRole('button', { name: 'A Abrir' })).toBeTruthy();
  rerender(view('playstation'));
  expect(screen.getByRole('button', { name: 'Cruz Abrir' })).toBeTruthy();
  expect(screen.getByRole('button').querySelector('svg[aria-hidden="true"]')).toBeTruthy();
  expect(screen.getAllByText('R2')).toHaveLength(2);
});
