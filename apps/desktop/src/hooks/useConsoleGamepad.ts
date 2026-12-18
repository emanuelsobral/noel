import { useEffect, useRef, useState } from 'react';
import { playConsoleSound } from '../lib/consoleAudio';
import { useConsoleKeyboard } from '../store/consoleKeyboardStore';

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
  onView?: () => void;
  onRightStickPress?: () => void;
  onLeftStickPress?: () => void; // L3 / S
  onMenu?: () => void; // Start / Options / R
}

type Direction = 'left' | 'right' | 'up' | 'down' | null;

const STICK_DEADZONE = 0.58;
const INITIAL_REPEAT_DELAY_MS = 340;
const CONTINUOUS_REPEAT_MS = 135;

// Resolve the visible layer first so a dialog at its scroll limit never moves the page behind it.
function scrollConsolePage(delta: number): boolean {
  const root = document.querySelector<HTMLElement>('.console-mode');
  if (!root) return false;
  const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].filter(
    (node) => node.getClientRects().length > 0,
  );
  const layer = dialogs.at(-1) ?? root;
  const scrollable = (node: HTMLElement) =>
    node.clientHeight > 0 &&
    node.scrollHeight > node.clientHeight + 1 &&
    /^(auto|scroll)$/.test(getComputedStyle(node).overflowY);
  const focused =
    layer.querySelector<HTMLElement>('[data-console-focused="true"]') ?? document.activeElement;
  const targets: HTMLElement[] = [];
  for (
    let node = focused;
    node instanceof HTMLElement && layer.contains(node);
    node = node.parentElement
  ) {
    if (scrollable(node)) targets.push(node);
    if (node === layer) break;
  }
  if (!targets.length) {
    const areas = [
      layer,
      ...layer.querySelectorAll<HTMLElement>('[class*="overflow"], main'),
    ].filter(scrollable);
    areas.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth);
    if (areas[0]) targets.push(areas[0]);
  }
  const target = targets.find((el) =>
    delta < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1,
  );
  target?.scrollBy({ top: delta, behavior: 'instant' });
  return targets.length > 0 || layer !== root || !root.querySelector('.console-home-viewport');
}

/**
 * Console-grade Gamepad (XInput / Xbox / DualSense / Standard) + Keyboard input hook.
 * Uses a ref for handlers so the requestAnimationFrame loop mounts ONCE and never resets
 * repeat timers on React re-renders (fixing multi-item skipping).
 */
export function useConsoleGamepad(
  handlers: ConsoleInputHandlers,
  disabled = false,
  keyboardOwner = false,
) {
  const keyboardOpen = useConsoleKeyboard((s) => Boolean(s.target));
  disabled = disabled || (keyboardOpen && !keyboardOwner);
  const handlersRef = useRef<ConsoleInputHandlers>(handlers);
  handlersRef.current = handlers;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const [gamepadName, setGamepadName] = useState<string | null>(null);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (disabledRef.current) return;
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        return;
      }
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
          playConsoleSound('move');
          h.onLeft();
          break;
        case 'ArrowRight':
          e.preventDefault();
          playConsoleSound('move');
          h.onRight();
          break;
        case 'ArrowUp':
          e.preventDefault();
          playConsoleSound('moveVertical');
          h.onUp();
          break;
        case 'ArrowDown':
          e.preventDefault();
          playConsoleSound('moveVertical');
          h.onDown();
          break;
        case 'Enter':
        case ' ':
          e.preventDefault();
          playConsoleSound('confirm');
          h.onConfirm();
          break;
        case 'Escape':
        case 'Backspace':
          e.preventDefault();
          playConsoleSound('back');
          h.onBack();
          break;
        case 'q':
        case 'Q':
          e.preventDefault();
          if (h.onPrevTab) {
            playConsoleSound('tab');
            h.onPrevTab();
          }
          break;
        case 'e':
        case 'E':
          e.preventDefault();
          if (h.onNextTab) {
            playConsoleSound('tab');
            h.onNextTab();
          }
          break;
        case '[':
          e.preventDefault();
          if (h.onPrevSubTab) {
            playConsoleSound('subtab');
            h.onPrevSubTab();
          }
          break;
        case ']':
          e.preventDefault();
          if (h.onNextSubTab) {
            playConsoleSound('subtab');
            h.onNextSubTab();
          }
          break;
        case 'f':
        case 'F':
        case 'x':
        case 'X':
          e.preventDefault();
          if (h.onActionX) {
            playConsoleSound('action');
            h.onActionX();
          }
          break;
        case 'i':
        case 'I':
        case 'y':
        case 'Y':
          e.preventDefault();
          if (h.onActionY) {
            playConsoleSound('action');
            h.onActionY();
          }
          break;
        case 's':
        case 'S':
          if (h.onLeftStickPress && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            playConsoleSound('action');
            h.onLeftStickPress();
          }
          break;
        case 'r':
        case 'R':
          e.preventDefault();
          if (h.onMenu) {
            playConsoleSound('action');
            h.onMenu();
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Only the active input layer polls. Resume with a new baseline for held buttons.
  useEffect(() => {
    const syncConnected = () => {
      const pads = navigator.getGamepads
        ? Array.from(navigator.getGamepads()).filter((p): p is Gamepad => Boolean(p?.connected))
        : [];
      setGamepadName(pads[0]?.id ?? null);
    };
    let rafId = 0;
    let activeDir: Direction = null;
    let nextRepeatAt = 0;
    const prevButtons: Record<number, boolean> = {};
    let buttonsInitialized = false;

    const fireDirection = (dir: Exclude<Direction, null>) => {
      const h = handlersRef.current;
      playConsoleSound(dir === 'left' || dir === 'right' ? 'move' : 'moveVertical');
      if (dir === 'left') h.onLeft();
      else if (dir === 'right') h.onRight();
      else if (dir === 'up') h.onUp();
      else if (dir === 'down') h.onDown();
    };

    let lastFrame = 0;
    let shelfDirection = 0;
    let nextShelfAt = 0;
    const poll = (now: number) => {
      if (disabledRef.current || document.hidden) return;
      const elapsed = Math.min(40, Math.max(0, now - lastFrame));
      lastFrame = now;
      if (!document.hidden && navigator.getGamepads) {
        const pads = navigator.getGamepads();
        const pad = pads.find((p): p is Gamepad => Boolean(p?.connected));

        if (pad) {
          // A newly opened page must wait for release before accepting held buttons.
          if (!buttonsInitialized) {
            pad.buttons.forEach((btn, idx) => {
              prevButtons[idx] = btn.pressed || btn.value > (idx === 6 || idx === 7 ? 0.45 : 0.5);
            });
            buttonsInitialized = true;
            activeDir = null;
            nextRepeatAt = 0;
            rafId = window.requestAnimationFrame(poll);
            return;
          }
          const stick = pad.axes[3] ?? 0;
          if (Math.abs(stick) > 0.2) {
            const direction = Math.sign(stick);
            const delta = direction * ((Math.abs(stick) - 0.2) / 0.8) * elapsed * 1.2;
            if (!scrollConsolePage(delta) && (direction !== shelfDirection || now >= nextShelfAt)) {
              // Home uses a translated shelf track instead of a native vertical scroll area.
              playConsoleSound('moveVertical');
              if (direction < 0) handlersRef.current.onUp();
              else handlersRef.current.onDown();
              shelfDirection = direction;
              nextShelfAt = now + 320;
            }
          } else shelfDirection = 0;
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
          if (isEdge(0)) {
            playConsoleSound('confirm');
            h.onConfirm(); // A / Cross
          }
          if (isEdge(1)) {
            playConsoleSound('back');
            h.onBack(); // B / Circle
          }
          if (isEdge(2) && h.onActionX) {
            playConsoleSound('action');
            h.onActionX(); // X / Square
          }
          if (isEdge(3) && h.onActionY) {
            playConsoleSound('action');
            h.onActionY(); // Y / Triangle
          }
          if (isEdge(4) && h.onPrevTab) {
            playConsoleSound('tab');
            h.onPrevTab(); // LB / L1
          }
          if (isEdge(5) && h.onNextTab) {
            playConsoleSound('tab');
            h.onNextTab(); // RB / R1
          }
          if (isEdge(6, 0.45) && h.onPrevSubTab) {
            playConsoleSound('subtab');
            h.onPrevSubTab(); // LT / L2
          }
          if (isEdge(7, 0.45) && h.onNextSubTab) {
            playConsoleSound('subtab');
            h.onNextSubTab(); // RT / R2
          }
          if (isEdge(8) && h.onView) {
            playConsoleSound('action');
            h.onView();
          }
          if (isEdge(11) && h.onRightStickPress) {
            playConsoleSound('action');
            h.onRightStickPress();
          }
          if (isEdge(10) && h.onLeftStickPress) {
            playConsoleSound('action');
            h.onLeftStickPress();
          }
          if (isEdge(9) && h.onMenu) {
            playConsoleSound('action');
            h.onMenu(); // Start / Options
          }
        } else {
          buttonsInitialized = false;
        }
      }

      rafId = window.requestAnimationFrame(poll);
    };

    const restart = () => {
      window.cancelAnimationFrame(rafId);
      buttonsInitialized = false;
      activeDir = null;
      lastFrame = 0;
      shelfDirection = 0;
      if (document.hidden) return;
      syncConnected();
      if (!disabled && navigator.getGamepads?.().some((p) => p?.connected)) {
        rafId = window.requestAnimationFrame(poll);
      }
    };
    restart();
    document.addEventListener('visibilitychange', restart);
    window.addEventListener('gamepadconnected', restart);
    window.addEventListener('gamepaddisconnected', restart);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', restart);
      window.removeEventListener('gamepadconnected', restart);
      window.removeEventListener('gamepaddisconnected', restart);
    };
  }, [disabled]);

  return { gamepadName };
}
