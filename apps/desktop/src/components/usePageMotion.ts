import { type MouseEvent, type RefObject, useLayoutEffect, useRef } from 'react';

export function usePageMotion(
  key: string | number,
  target: RefObject<HTMLElement | null>,
  detail = false,
  back = false,
) {
  const previous = useRef(key);
  const origin = useRef<{ x: number; y: number; time: number } | null>(null);
  useLayoutEffect(() => {
    if (previous.current === key) return;
    const returning =
      back ||
      String(previous.current).startsWith('/game/') ||
      (typeof key === 'number' && typeof previous.current === 'number' && key < previous.current);
    previous.current = key;
    const node = target.current;
    const click = origin.current;
    origin.current = null;
    if (!node?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const rect = node.getBoundingClientRect();
    const pivot =
      detail && click && performance.now() - click.time < 800
        ? `${click.x - rect.left}px ${click.y - rect.top}px`
        : '50% 40%';
    const animation = node.animate(
      [
        {
          opacity: returning ? 0.32 : 0.42,
          transform: returning
            ? 'translateX(-28px) scale(1.025)'
            : detail
              ? 'scale(.91)'
              : 'translateY(20px)',
          transformOrigin: pivot,
        },
        { opacity: 1, transform: 'none', transformOrigin: pivot },
      ],
      { duration: returning ? 440 : detail ? 480 : 390, easing: 'cubic-bezier(.18,.7,.24,1)' },
    );
    return () => animation.cancel();
  }, [key, target, detail, back]);
  return (event: MouseEvent<HTMLElement>) => {
    origin.current = event.detail
      ? { x: event.clientX, y: event.clientY, time: performance.now() }
      : null;
  };
}

export function dismissPanel(node: HTMLElement | null, close: () => void) {
  if (!node?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    close();
    return;
  }
  if (node.dataset.closing) return;
  node.dataset.closing = 'true';
  const animation = node.animate(
    [
      { opacity: 1, scale: '1' },
      { opacity: 0, scale: '.96' },
    ],
    { duration: 230, easing: 'cubic-bezier(.4,0,.8,.4)', fill: 'forwards' },
  );
  animation.onfinish = () => {
    if (!node.isConnected) return;
    delete node.dataset.closing;
    close();
    animation.cancel();
  };
}

export function useNavIndicator(active: string) {
  const rail = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = rail.current;
    if (!nav || !active) return;
    const align = () => {
      const tab = nav.querySelector<HTMLElement>(
        '.desktop-tab:is([aria-current],[data-current=true]),:scope > button[aria-current]',
      );
      if (!tab) {
        nav.removeAttribute('data-indicator');
        return;
      }
      const rect = tab.getBoundingClientRect();
      const parent = nav.getBoundingClientRect();
      nav.style.setProperty('--indicator-x', `${rect.left - parent.left}px`);
      nav.style.setProperty('--indicator-y', `${rect.bottom - parent.top - 3}px`);
      nav.style.setProperty('--indicator-width', `${rect.width}px`);
      nav.dataset.indicator = 'true';
    };
    align();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(align);
    observer?.observe(nav);
    for (const tab of nav.querySelectorAll('.desktop-tab,:scope > button')) observer?.observe(tab);
    window.addEventListener('resize', align);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', align);
    };
  }, [active]);
  return rail;
}
