import { useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const offsets = new Map<string, number>();
export function usePageScroll<T extends HTMLElement>(
  scope: string,
  ready = true,
  horizontal = false,
) {
  const ref = useRef<T>(null);
  const location = useLocation();
  const key = JSON.stringify([location.key, location.pathname, scope]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !ready) return;
    const axis = horizontal ? 'scrollLeft' : 'scrollTop';
    el[axis] = offsets.get(key) ?? 0;
    return () => {
      offsets.delete(key);
      if (el[axis] > 0) offsets.set(key, el[axis]);
      if (offsets.size > 100) offsets.delete(offsets.keys().next().value ?? '');
    };
  }, [ready, horizontal, key]);
  return ref;
}
