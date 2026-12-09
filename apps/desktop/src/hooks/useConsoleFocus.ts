import { type FocusEvent, type RefObject, useLayoutEffect, useRef } from 'react';
import { isConsoleTextField, useConsoleKeyboard } from '../store/consoleKeyboardStore';

/** Controller selection survives missing native WebView focus and async content updates. */
export function useConsoleFocus(
  root: RefObject<HTMLElement | null>,
  revision: string,
  selector = 'button[data-console-action]:not(:disabled)',
  enabled = true,
) {
  const keyboardOpen = useConsoleKeyboard((s) => Boolean(s.target));
  enabled = enabled && !keyboardOpen;
  const selected = useRef<HTMLElement | null>(null);
  const loadedGame = useRef<string | null>(null);
  const buttons = () => Array.from(root.current?.querySelectorAll<HTMLElement>(selector) ?? []);
  const select = (button: HTMLElement | undefined, scroll = true) => {
    selected.current?.removeAttribute('data-console-focused');
    selected.current = button ?? null;
    if (!button) return;
    button.setAttribute('data-console-focused', 'true');
    button.focus({ preventScroll: true });
    if (scroll) button.scrollIntoView?.({ block: 'center', inline: 'center', behavior: 'instant' });
  };
  const current = () => {
    const list = buttons();
    return list.includes(selected.current as HTMLElement)
      ? selected.current
      : (list.find((button) => button.hasAttribute('data-console-primary')) ?? list[0]);
  };
  // Reconcile after loading, section switches, and filter changes without relying on DOM focus.
  useLayoutEffect(() => {
    if (!enabled) return;
    const gameKey = revision.split(':')[0];
    if (loadedGame.current !== gameKey) {
      loadedGame.current = gameKey;
      selected.current?.removeAttribute('data-console-focused');
      selected.current = null;
    }
    select(current() ?? undefined, false);
  });
  const move = (direction: 'left' | 'right' | 'up' | 'down') => {
    const origin = current();
    if (!origin) return;
    const rect = origin.getBoundingClientRect();
    const horizontal = direction === 'left' || direction === 'right';
    const sign = direction === 'left' || direction === 'up' ? -1 : 1;
    const raw = buttons()
      .filter((button) => button !== origin)
      .map((button) => {
        const other = button.getBoundingClientRect();
        const dx = other.x + other.width / 2 - rect.x - rect.width / 2;
        const dy = other.y + other.height / 2 - rect.y - rect.height / 2;
        const primary = (horizontal ? dx : dy) * sign;
        const secondary = Math.abs(horizontal ? dy : dx);
        const sameRow = other.top < rect.bottom - 2 && other.bottom > rect.top + 2;
        return { button, other, primary, secondary, sameRow };
      })
      .filter((item) => (horizontal ? item.primary > 4 && item.sameRow : item.primary > 12));

    if (raw.length === 0) {
      select(origin);
      return;
    }

    if (horizontal) {
      raw.sort((a, b) => a.primary - b.primary || a.secondary - b.secondary);
      select(raw[0].button);
      return;
    }

    // Inside a scrollable grid (e.g. SteamGridDB image grid), step row-by-row within the grid
    // keeping column alignment before exiting to fixed controls outside the grid.
    const gridContainer = origin.closest('[data-console-grid]');
    if (gridContainer) {
      const sameGrid = raw.filter((item) => gridContainer.contains(item.button));
      if (sameGrid.length > 0) {
        const minGridPrimary = Math.min(...sameGrid.map((item) => item.primary));
        const nearestGridRow = sameGrid.filter((item) => item.primary <= minGridPrimary + 28);
        nearestGridRow.sort((a, b) => a.secondary - b.secondary || a.primary - b.primary);
        select(nearestGridRow[0]?.button ?? origin);
        return;
      }
    }

    // Vertical: ALWAYS land on the FIRST (leftmost) option of the nearest visual row
    const minPrimary = Math.min(...raw.map((item) => item.primary));
    const nearestRowCandidates = raw.filter((item) => item.primary <= minPrimary + 28);
    nearestRowCandidates.sort((a, b) => a.other.left - b.other.left || a.primary - b.primary);
    select(nearestRowCandidates[0]?.button ?? origin);
  };
  return {
    select,
    move,
    confirm: () => {
      const target = current();
      if (isConsoleTextField(target)) useConsoleKeyboard.getState().open(target);
      else target?.click();
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      const button = event.target.closest<HTMLElement>(selector);
      if (button && button !== selected.current) select(button, false);
    },
  };
}
