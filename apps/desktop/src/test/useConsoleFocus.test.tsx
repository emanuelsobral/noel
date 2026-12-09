import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { expect, it, vi } from 'vitest';
import { useConsoleFocus } from '../hooks/useConsoleFocus';

let navigation: ReturnType<typeof useConsoleFocus>;
const clicked = vi.fn();
function Menu({ second = true }) {
  const root = useRef<HTMLDivElement>(null);
  navigation = useConsoleFocus(root, String(second));
  return (
    <div ref={root} onFocusCapture={navigation.onFocus}>
      <button type="button" data-console-action>
        First
      </button>
      {second && (
        <button type="button" data-console-action onClick={clicked}>
          Second
        </button>
      )}
    </div>
  );
}

it('navigates and confirms independently of native focus, then recovers after content replacement', () => {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(() => {});
  const { container, rerender, unmount } = render(<Menu />);
  const buttons = container.querySelectorAll('button');
  buttons.forEach((button, index) => {
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({
      x: index * 120,
      y: 0,
      width: 100,
      height: 40,
      top: 0,
      bottom: 40,
      left: index * 120,
      right: index * 120 + 100,
      toJSON: () => ({}),
    });
  });
  act(() => navigation.move('right'));
  expect(buttons[1]).toHaveAttribute('data-console-focused');
  act(() => navigation.confirm());
  expect(clicked).toHaveBeenCalledOnce();
  act(() => navigation.move('left'));
  expect(buttons[0]).toHaveAttribute('data-console-focused');
  act(() => navigation.move('right'));
  rerender(<Menu second={false} />);
  expect(buttons[0]).toHaveAttribute('data-console-focused');
  unmount();
  focus.mockRestore();
});

function AchievementMenu() {
  const root = useRef<HTMLDivElement>(null);
  navigation = useConsoleFocus(root, 'grid');
  return (
    <div ref={root} onFocusCapture={navigation.onFocus}>
      <button type="button" data-console-action>
        Filter above
      </button>
      <button type="button" data-console-action>
        First achievement
      </button>
      <button type="button" data-console-action>
        Next achievement
      </button>
    </div>
  );
}
it('moves across the achievement row instead of to a closer filter above it', () => {
  const { container, unmount } = render(<AchievementMenu />);
  const buttons = container.querySelectorAll('button');
  const rects = [
    { x: 220, y: 0, width: 100, height: 40 },
    { x: 0, y: 70, width: 400, height: 100 },
    { x: 420, y: 70, width: 400, height: 100 },
  ];
  buttons.forEach((button, index) => {
    const r = rects[index];
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({
      ...r,
      top: r.y,
      bottom: r.y + r.height,
      left: r.x,
      right: r.x + r.width,
      toJSON: () => ({}),
    });
  });
  act(() => buttons[1].focus());
  act(() => navigation.move('right'));
  expect(buttons[2]).toHaveAttribute('data-console-focused');
  act(() => navigation.move('right'));
  expect(buttons[2]).toHaveAttribute('data-console-focused');
  act(() => navigation.move('left'));
  expect(buttons[1]).toHaveAttribute('data-console-focused');
  unmount();
});

it('selects a gallery shortcut and returns to the primary action when native focus is unavailable', () => {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(() => {});
  try {
    const { container, unmount } = render(<Menu />);
    const [primary, gallery] = container.querySelectorAll('button');
    act(() => navigation.select(gallery));
    expect(gallery).toHaveAttribute('data-console-focused');
    act(() => navigation.select(primary));
    expect(primary).toHaveAttribute('data-console-focused');
    expect(gallery).not.toHaveAttribute('data-console-focused');
    unmount();
  } finally {
    focus.mockRestore();
  }
});

function ScrollableGridModal() {
  const root = useRef<HTMLDivElement>(null);
  navigation = useConsoleFocus(root, 'sgdb');
  return (
    <div ref={root} onFocusCapture={navigation.onFocus}>
      <button type="button" data-console-action>
        Search option
      </button>
      <div data-console-grid>
        <button type="button" data-console-action>
          Row 1 Col 1
        </button>
        <button type="button" data-console-action>
          Row 1 Col 2
        </button>
        <button type="button" data-console-action>
          Row 2 Col 1
        </button>
        <button type="button" data-console-action>
          Row 2 Col 2
        </button>
      </div>
    </div>
  );
}

it('moves up to the image directly above inside a scrollable data-console-grid before exiting to header options', () => {
  const { container, unmount } = render(<ScrollableGridModal />);
  const buttons = container.querySelectorAll('button');
  // Simulate Row 1 scrolled above the fixed header option button (y=120, center=136)
  // so the fixed header is geometrically closer in Y to Row 2 than Row 1's center is.
  const rects = [
    { x: 0, y: 120, width: 200, height: 32 }, // Fixed header option (center y=136)
    { x: 0, y: -20, width: 180, height: 240 }, // Row 1 Col 1 (center y=100)
    { x: 200, y: -20, width: 180, height: 240 }, // Row 1 Col 2 (center y=100)
    { x: 0, y: 240, width: 180, height: 240 }, // Row 2 Col 1 (center y=360)
    { x: 200, y: 240, width: 180, height: 240 }, // Row 2 Col 2 (center y=360)
  ];
  const applyRects = (list: typeof rects) => {
    buttons.forEach((button, index) => {
      const r = list[index];
      vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({
        ...r,
        top: r.y,
        bottom: r.y + r.height,
        left: r.x,
        right: r.x + r.width,
        toJSON: () => ({}),
      });
    });
  };
  applyRects(rects);

  // Start on Row 2 Col 2 -> pressing Up must go to Row 1 Col 2 (NOT header option!)
  act(() => navigation.select(buttons[4], false));
  act(() => navigation.move('up'));
  expect(buttons[2]).toHaveAttribute('data-console-focused');

  // After scrollIntoView brings Row 1 below the fixed header, pressing Up exits cleanly to header
  applyRects([
    { x: 0, y: 120, width: 200, height: 32 },
    { x: 0, y: 180, width: 180, height: 240 },
    { x: 200, y: 180, width: 180, height: 240 },
    { x: 0, y: 440, width: 180, height: 240 },
    { x: 200, y: 440, width: 180, height: 240 },
  ]);
  act(() => navigation.move('up'));
  expect(buttons[0]).toHaveAttribute('data-console-focused');
  unmount();
});
