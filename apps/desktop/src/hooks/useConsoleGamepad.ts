import { useEffect, useRef, useState } from 'react';

export interface ConsoleInputHandlers {
  onLeft: () => void;
  onRight: () => void;
  onUp: () => void;
  onDown: () => void;
  onConfirm: () => void; // A / Cross / Enter
  onBack: () => void; // B / Circle / Esc
  onActionX?: () => void; // X / Square / F
  onActionY?: () => void; // Y / Triangle / I
  onPrevTab?: () => void; // LB / L1 / Q
  onNextTab?: () => void; // RB / R1 / E
  onPrevSubTab?: () => void; // LT / L2 / [
  onNextSubTab?: () => void; // RT / R2 / ]
  onMenu?: () => void; // Start / Options / R
}

type Direction = 'left' | 'right' | 'up' | 'down' | null;

const STICK_DEADZONE = 0.58;
const INITIAL_REPEAT_DELAY_MS = 340;
const CONTINUOUS_REPEAT_MS = 135;

/**
 * Console-grade Gamepad (XInput / Xbox / DualSense / Standard) + Keyboard input hook.
 * Uses a ref for handlers so the requestAnimationFrame loop mounts ONCE and never resets
 * repeat timers on React re-renders (fixing multi-item skipping).
 */
export function useConsoleGamepad(handlers: ConsoleInputHandlers, disabled = false) {
  const handlersRef = useRef<ConsoleInputHandlers>(handlers);
  handlersRef.current = handlers;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const [gamepadName, setGamepadName] = useState<string | null>(null);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabledRef.current) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        if (e.key === 'Escape') {
          target.blur();
          e.preventDefault();
        }
        return;
      }

      const h = handlersRef.current;
      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          h.onLeft();
          break;
        case 'ArrowRight':
          e.preventDefault();
          h.onRight();
          break;
        case 'ArrowUp':
          e.preventDefault();
          h.onUp();
          break;
        case 'ArrowDown':
          e.preventDefault();
          h.onDown();
          break;
        case 'Enter':
        case ' ':
          e.preventDefault();
          h.onConfirm();
          break;
        case 'Escape':
        case 'Backspace':
          e.preventDefault();
          h.onBack();
          break;
        case 'q':
        case 'Q':
          e.preventDefault();
          h.onPrevTab?.();
          break;
        case 'e':
        case 'E':
          e.preventDefault();
          h.onNextTab?.();
          break;
        case '[':
          e.preventDefault();
          h.onPrevSubTab?.();
          break;
        case ']':
          e.preventDefault();
          h.onNextSubTab?.();
          break;
        case 'f':
        case 'F':
        case 'x':
        case 'X':
          e.preventDefault();
          h.onActionX?.();
          break;
        case 'i':
        case 'I':
        case 'y':
        case 'Y':
          e.preventDefault();
          h.onActionY?.();
          break;
        case 'r':
        case 'R':
          e.preventDefault();
          h.onMenu?.();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Gamepad polling loop — mounts ONCE, never resets debounce state on re-render
  useEffect(() => {
    const syncConnected = () => {
      const pads = navigator.getGamepads
        ? Array.from(navigator.getGamepads()).filter((p): p is Gamepad => Boolean(p?.connected))
        : [];
      setGamepadName(pads[0]?.id ?? null);
    };
    syncConnected();
    window.addEventListener('gamepadconnected', syncConnected);
    window.addEventListener('gamepaddisconnected', syncConnected);

    let rafId = 0;
    let activeDir: Direction = null;
    let nextRepeatAt = 0;
    const prevButtons: Record<number, boolean> = {};

    const fireDirection = (dir: Exclude<Direction, null>) => {
      const h = handlersRef.current;
      if (dir === 'left') h.onLeft();
      else if (dir === 'right') h.onRight();
      else if (dir === 'up') h.onUp();
      else if (dir === 'down') h.onDown();
    };

    const poll = (now: number) => {
      if (!disabledRef.current && navigator.getGamepads) {
        const pads = navigator.getGamepads();
        const pad = pads.find((p): p is Gamepad => Boolean(p?.connected));

        if (pad) {
          // Determine single dominant direction (prevents accidental diagonal double-jumps)
          const dUp = pad.buttons[12]?.pressed ?? false;
          const dDown = pad.buttons[13]?.pressed ?? false;
          const dLeft = pad.buttons[14]?.pressed ?? false;
          const dRight = pad.buttons[15]?.pressed ?? false;

          let dir: Direction = null;
          if (dUp) dir = 'up';
          else if (dDown) dir = 'down';
          else if (dLeft) dir = 'left';
          else if (dRight) dir = 'right';
          else {
            const axX = pad.axes[0] ?? 0;
            const axY = pad.axes[1] ?? 0;
            const absX = Math.abs(axX);
            const absY = Math.abs(axY);
            if (absX > STICK_DEADZONE || absY > STICK_DEADZONE) {
              if (absX >= absY) {
                dir = axX > 0 ? 'right' : 'left';
              } else {
                dir = axY > 0 ? 'down' : 'up';
              }
            }
          }

          if (dir === null) {
            activeDir = null;
            nextRepeatAt = 0;
          } else if (dir !== activeDir) {
            // Fresh press or direction change -> fire ONCE immediately, wait initial delay
            activeDir = dir;
            nextRepeatAt = now + INITIAL_REPEAT_DELAY_MS;
            fireDirection(dir);
          } else if (now >= nextRepeatAt) {
            // Held continuously -> repeat at steady console cadence
            nextRepeatAt = now + CONTINUOUS_REPEAT_MS;
            fireDirection(dir);
          }

          // Edge-triggered action buttons (fires ONLY on press transition)
          const isEdge = (idx: number, threshold = 0.5) => {
            const btn = pad.buttons[idx];
            const pressed = Boolean(btn && (btn.pressed || btn.value > threshold));
            const was = prevButtons[idx] ?? false;
            prevButtons[idx] = pressed;
            return pressed && !was;
          };

          const h = handlersRef.current;
          if (isEdge(0)) h.onConfirm(); // A / Cross
          if (isEdge(1)) h.onBack(); // B / Circle
          if (isEdge(2)) h.onActionX?.(); // X / Square
          if (isEdge(3)) h.onActionY?.(); // Y / Triangle
          if (isEdge(4)) h.onPrevTab?.(); // LB / L1
          if (isEdge(5)) h.onNextTab?.(); // RB / R1
          if (isEdge(6, 0.45)) h.onPrevSubTab?.(); // LT / L2
          if (isEdge(7, 0.45)) h.onNextSubTab?.(); // RT / R2
          if (isEdge(9)) h.onMenu?.(); // Start / Options
        }
      }

      rafId = window.requestAnimationFrame(poll);
    };

    rafId = window.requestAnimationFrame(poll);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('gamepadconnected', syncConnected);
      window.removeEventListener('gamepaddisconnected', syncConnected);
    };
  }, []);

  return { gamepadName };
}
