import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useConsoleGamepad } from '../hooks/useConsoleGamepad';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Console confirmation across detail pages', () => {
  it('requires releasing A after mounting and does not replay input from a disabled page', () => {
    let frame: FrameRequestCallback = () => {};
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frame = callback;
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const buttons = Array.from({ length: 16 }, () => ({
      pressed: false,
      touched: false,
      value: 0,
    }));
    const pad: Gamepad = {
      connected: true,
      id: 'Test controller',
      buttons,
      axes: [0, 0],
      index: 0,
      mapping: 'standard',
      timestamp: 0,
      vibrationActuator: {
        playEffect: async () => 'complete',
        reset: async () => 'complete',
      },
    };
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });
    const onConfirm = vi.fn();
    const handlers = {
      onConfirm,
      onLeft: vi.fn(),
      onRight: vi.fn(),
      onUp: vi.fn(),
      onDown: vi.fn(),
      onBack: vi.fn(),
    };
    const press = (pressed: boolean) => {
      buttons[0].pressed = pressed;
      buttons[0].value = pressed ? 1 : 0;
      act(() => frame(0));
    };
    buttons[0].pressed = true;
    const { rerender, unmount } = renderHook(
      ({ disabled }) => useConsoleGamepad(handlers, disabled),
      {
        initialProps: { disabled: false },
      },
    );
    press(true);
    press(true);
    expect(onConfirm).not.toHaveBeenCalled();
    press(false);
    press(true);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    rerender({ disabled: true });
    press(false);
    press(true);
    rerender({ disabled: false });
    press(true);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    press(false);
    press(true);
    expect(onConfirm).toHaveBeenCalledTimes(2);
    // The overlay consumes a new A press before the parent's next disabled poll.
    rerender({ disabled: true });
    press(false);
    rerender({ disabled: false });
    press(true);
    expect(onConfirm).toHaveBeenCalledTimes(2);
    press(false);
    press(true);
    expect(onConfirm).toHaveBeenCalledTimes(3);
    unmount();
  });

  it('scrolls down and reverses immediately with the right stick without moving focus', () => {
    const root = document.createElement('div');
    root.className = 'console-mode';
    document.body.append(root);
    const pane = document.createElement('main');
    pane.style.overflowY = 'auto';
    root.append(pane);
    Object.defineProperties(pane, { clientHeight: { value: 200 }, scrollHeight: { value: 1000 } });
    pane.scrollTop = 200;
    pane.scrollBy = vi.fn();
    let frame: FrameRequestCallback = () => {};
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frame = cb;
      return 1;
    });
    const axes = [0, 0, 0, 0];
    vi.stubGlobal('navigator', { getGamepads: () => [{ connected: true, axes, buttons: [] }] });
    const navigate = vi.fn();
    const hook = renderHook(() =>
      useConsoleGamepad({
        onLeft: navigate,
        onRight: navigate,
        onUp: navigate,
        onDown: navigate,
        onConfirm: navigate,
        onBack: navigate,
      }),
    );
    try {
      act(() => frame(0));
      axes[3] = 1;
      act(() => frame(16));
      axes[3] = -1;
      act(() => frame(32));
      axes[3] = 0.1;
      act(() => frame(48));
      expect(pane.scrollBy).toHaveBeenCalledTimes(2);
      expect(pane.scrollBy).toHaveBeenNthCalledWith(1, { top: 19.2, behavior: 'instant' });
      expect(pane.scrollBy).toHaveBeenNthCalledWith(2, { top: -19.2, behavior: 'instant' });
      expect(navigate).not.toHaveBeenCalled();
    } finally {
      hook.unmount();
      root.remove();
    }
  });

  it('ignores repeated Enter events so holding Enter cannot launch from details', () => {
    const onConfirm = vi.fn();
    const { unmount } = renderHook(() =>
      useConsoleGamepad({
        onConfirm,
        onLeft: vi.fn(),
        onRight: vi.fn(),
        onUp: vi.fn(),
        onDown: vi.fn(),
        onBack: vi.fn(),
      }),
    );
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true })));
    expect(onConfirm).not.toHaveBeenCalled();
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    unmount();
  });
});
