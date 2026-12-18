import { Check, Play } from 'lucide-react';
import type { ThemePaletteDefinition } from '../lib/themes';

export function ThemePreview({
  theme: t,
  active,
}: {
  theme: ThemePaletteDefinition;
  active: boolean;
}) {
  return (
    <>
      <span
        aria-hidden="true"
        className="theme-scene"
        style={{ background: t.canvas, borderColor: t.border, borderRadius: t.radius }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 200 84"
          preserveAspectRatio="xMaxYMid slice"
          className="absolute inset-0 h-full w-full"
        >
          <path fill={t.surface} d="M0 0H200V84H0Z" />
          <circle cx="153" cy="34" r="32" fill={t.accent} opacity=".1" />
          <circle cx="153" cy="34" r="23" fill={t.accent} opacity=".18" />
          <circle cx="153" cy="34" r="16" fill={t.accent} />
          <path
            fill={t.border}
            d="M0 65L42 42 66 57 116 26 135 47 144 40 159 52 186 22 200 32V84H0Z"
          />
          <path
            fill={t.accent}
            opacity=".55"
            d="M90 42L116 26 108 38 104 36ZM160 51L186 22 177 39 174 37Z"
          />
          <path fill={t.elevated} d="M0 45L40 31 92 53 120 44 169 62 200 41V84H0Z" />
          <path fill={t.canvas} d="M0 34L58 52 90 48 147 72 200 54V84H0Z" />
        </svg>
        <span
          className="relative inline-flex items-center gap-1 rounded-md px-2 py-1 text-[13px] font-bold text-on-accent"
          style={{ background: t.accent }}
        >
          <Play size={12} fill="currentColor" />
          Jogar
        </span>
        <span
          className="relative inline-flex items-center gap-1 rounded px-1 py-0.5 text-[12px] font-medium text-white"
          style={{ background: t.canvas }}
        >
          <Check size={13} strokeWidth={3} className="text-status-installed" />
          Instalado
        </span>
      </span>
      <span className="mt-2 flex w-full [overflow-wrap:anywhere] items-center justify-between gap-1 text-sm font-semibold leading-tight text-ink-primary">
        {t.name}
        {active && (
          <span
            className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-on-accent"
            aria-hidden="true"
          >
            <Check size={14} strokeWidth={3} />
          </span>
        )}
      </span>
      <span className="mt-1 block text-[13px] leading-snug text-ink-secondary">
        {t.description}
      </span>
    </>
  );
}
