import { createContext, useContext } from 'react';

export type ControllerFamily = 'xbox' | 'playstation';
export type ControllerPreference = ControllerFamily | 'auto';
export const ControllerContext = createContext<ControllerFamily | null>(null);

const buttons = {
  A: ['A', '×', 'Cruz'],
  B: ['B', '○', 'Círculo'],
  X: ['X', '□', 'Quadrado'],
  Y: ['Y', '△', 'Triângulo'],
  LB: ['LB', 'L1', 'L1'],
  RB: ['RB', 'R1', 'R1'],
  LT: ['LT', 'L2', 'L2'],
  RT: ['RT', 'R2', 'R2'],
  LS: ['LS', 'L3', 'L3'],
  Menu: ['Menu', 'Options', 'Options'],
} as const;

export function controllerFamily(
  preference: ControllerPreference,
  name: string | null,
): ControllerFamily {
  if (preference !== 'auto') return preference;
  return name && /dualsense|dualshock|playstation|sony|054c|\bps[345]\b/i.test(name)
    ? 'playstation'
    : 'xbox';
}

export function ControllerButton({ button }: { button: keyof typeof buttons }) {
  const family = useContext(ControllerContext);
  if (!family) return <>{buttons[button][0]}</>;
  const [xbox, symbol, spoken] = buttons[button];
  return (
    <span className="controller-button" data-family={family} data-key={button}>
      <span aria-hidden="true">{family === 'xbox' ? xbox : symbol}</span>
      <span className="sr-only">{family === 'xbox' ? xbox : spoken}</span>
    </span>
  );
}

export function readControllerPreference(): ControllerPreference {
  try {
    const value = localStorage.getItem('nexus.controllerPrompts');
    if (value === 'xbox' || value === 'playstation') return value;
  } catch {
    /* Storage can be unavailable in previews. */
  }
  return 'auto';
}
