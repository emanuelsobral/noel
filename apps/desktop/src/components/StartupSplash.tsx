import { useEffect, useState } from 'react';

const LETTERS: Array<{ id: string; char: string; accent: boolean; delayMs: number }> = [
  { id: 'n', char: 'N', accent: true, delayMs: 0 },
  { id: 'd1', char: '.', accent: false, delayMs: 65 },
  { id: 'o', char: 'o', accent: false, delayMs: 130 },
  { id: 'd2', char: '.', accent: false, delayMs: 195 },
  { id: 'e', char: 'e', accent: false, delayMs: 260 },
  { id: 'd3', char: '.', accent: false, delayMs: 325 },
  { id: 'l', char: 'L', accent: true, delayMs: 390 },
];

export function StartupSplash() {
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
    const holdMs = reducedMotion ? 900 : 2100;
    const fadeMs = 420;

    let unmountTimer = 0;
    const dismiss = () => {
      setFading(true);
      window.clearTimeout(unmountTimer);
      unmountTimer = window.setTimeout(() => setVisible(false), fadeMs);
    };

    const autoTimer = window.setTimeout(dismiss, holdMs);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
        window.clearTimeout(autoTimer);
        dismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(autoTimer);
      window.clearTimeout(unmountTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <button
      type="button"
      aria-label="N.o.e.L — Núcleo Organizado de Entretenimento Local"
      onClick={() => {
        setFading(true);
        window.setTimeout(() => setVisible(false), 320);
      }}
      className={`fixed inset-0 z-[200] flex cursor-pointer flex-col items-center justify-center overflow-hidden bg-canvas select-none transition-all duration-400 ${
        fading ? 'pointer-events-none scale-[1.03] opacity-0' : 'opacity-100'
      }`}
    >
      {/* Ambient radial glow matching active theme accent */}
      <div
        aria-hidden="true"
        className="noel-splash-glow pointer-events-none absolute h-[420px] w-[420px] rounded-full blur-3xl"
        style={{
          background:
            'radial-gradient(circle, color-mix(in srgb, var(--color-accent) 28%, transparent) 0%, transparent 70%)',
        }}
      />

      <div className="relative z-10 flex flex-col items-center px-6 text-center">
        {/* Animated N.o.e.L logotype */}
        <h1
          className="flex items-baseline gap-0.5 text-6xl font-black tracking-[0.08em] text-ink-primary sm:text-7xl"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {LETTERS.map((item) => (
            <span
              key={item.id}
              className={`noel-splash-letter inline-block ${
                item.accent ? 'text-accent' : 'text-ink-primary'
              }`}
              style={{ animationDelay: `${item.delayMs}ms` }}
            >
              {item.char}
            </span>
          ))}
        </h1>

        {/* Expanding luminous accent line */}
        <div
          aria-hidden="true"
          className="noel-splash-bar mt-5 h-[2px] rounded-full bg-gradient-to-r from-transparent via-accent to-transparent"
        />

        {/* Full acronym expansion */}
        <p className="noel-splash-subtitle mt-5 text-sm font-medium tracking-[0.16em] text-ink-secondary uppercase sm:text-base">
          <span className="font-bold text-ink-primary">N</span>úcleo{' '}
          <span className="font-bold text-ink-primary">O</span>rganizado de{' '}
          <span className="font-bold text-ink-primary">E</span>ntretenimento{' '}
          <span className="font-bold text-ink-primary">L</span>ocal
        </p>
      </div>
    </button>
  );
}
