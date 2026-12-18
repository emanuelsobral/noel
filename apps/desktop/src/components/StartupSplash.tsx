import { type Query, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { NoelBrand } from '../components/NoelBrand';

function librarySettled(query: Query) {
  const key = query.queryKey[0];
  return (key === 'dashboard' || key === 'games') && query.state.status !== 'pending';
}

export function StartupSplash() {
  const client = useQueryClient();
  const [visible, setVisible] = useState(() => {
    try {
      return !window.sessionStorage.getItem('noel.splashShown');
    } catch {
      return true;
    }
  });
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (!visible) return;

    try {
      window.sessionStorage.setItem('noel.splashShown', '1');
    } catch {
      // ignore sessionStorage restrictions
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const cache = client.getQueryCache();
    const dismiss = () => {
      if (reducedMotion) setVisible(false);
      else setFading(true);
    };
    let ready = cache.getAll().some(librarySettled);
    let introDone = reducedMotion;
    const unsubscribe = cache.subscribe(({ query }) => {
      if (!librarySettled(query)) return;
      ready = true;
      if (introDone) dismiss();
    });
    if (ready && reducedMotion) dismiss();
    const introTimer = window.setTimeout(() => {
      introDone = true;
      if (ready) dismiss();
    }, 1150);
    const autoTimer = window.setTimeout(dismiss, reducedMotion ? 700 : 2100);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        dismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      window.clearTimeout(autoTimer);
      unsubscribe();
      window.removeEventListener('keydown', onKeyDown, true);
      window.clearTimeout(introTimer);
    };
  }, [visible, client]);

  useEffect(() => {
    if (!fading || !visible) return;
    const timer = window.setTimeout(() => setVisible(false), 150);
    return () => window.clearTimeout(timer);
  }, [fading, visible]);

  if (!visible) return null;

  return (
    <button
      type="button"
      aria-label="Pular abertura do NOEL"
      onClick={() => setVisible(false)}
      className={`noel-intro fixed inset-0 z-[200] flex cursor-pointer flex-col items-center justify-center overflow-hidden bg-canvas select-none transition-all duration-150 ${
        fading ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      <span aria-hidden="true" className="intro-sky" />
      <span aria-hidden="true" className="intro-horizon" />
      <span aria-hidden="true" className="intro-orbit" />
      <span className="noel-splash-letter">
        <NoelBrand />
      </span>
      <span className="noel-splash-subtitle">Núcleo Organizado de Entretenimento Local</span>
    </button>
  );
}
