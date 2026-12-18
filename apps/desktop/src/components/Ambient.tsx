import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { dominantColor } from '../lib/ambientColor';

const key = 'noel.ambient.v1';
export const levels = ['Desligada', 'Suave', 'Equilibrada', 'Intensa'];
function initial() {
  try {
    const value = localStorage.getItem(key);
    if (value && /^[0-3]$/.test(value)) return Number(value);
  } catch {}
  return 2;
}
export const useAmbient = create<{ level: number; change: (n: number) => void }>((set) => ({
  level: initial(),
  change: (level) => {
    set({ level });
    try {
      localStorage.setItem(key, String(level));
    } catch {
      /* Session only. */
    }
  },
}));
type Media = HTMLImageElement | HTMLVideoElement;
const cache = new Map<string, { color: string; pixels: ImageData }>();
function sample(media: Media) {
  const src = media.currentSrc || media.src;
  const hit = cache.get(src);
  if (hit) return hit;
  if (media instanceof HTMLVideoElement ? media.readyState < 2 : !media.naturalWidth) return;
  try {
    const tile = document.createElement('canvas');
    tile.width = 24;
    tile.height = 14;
    const ctx = tile.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(media, 0, 0, 24, 14);
    const pixels = ctx.getImageData(0, 0, 24, 14);
    const result = { color: dominantColor(pixels.data), pixels };
    if (cache.size >= 128) cache.delete(cache.keys().next().value as string);
    cache.set(src, result);
    return result;
  } catch {
    return;
  }
}

export function AmbientWash({ source }: { source: string }) {
  const level = useAmbient((s) => s.level);
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = layer.current;
    const host = el?.parentElement;
    if (!level || !el || !host || !source) return;
    let timer = 0;
    const stage = host.closest<HTMLElement>('[data-ambient-stage]');
    const paint = () => {
      const media = host.querySelector<Media>('[data-art-source]:not([aria-hidden])');
      const result = media && sample(media);
      if (!result) {
        delete el.dataset.ready;
        stage?.style.removeProperty('--stage-color');
        return;
      }
      stage?.style.setProperty('--stage-color', result.color);
      el.style.setProperty('--art-color', result.color);
      el.querySelector('canvas')?.getContext('2d')?.putImageData(result.pixels, 0, 0);
      el.dataset.ready = 'true';
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = window.setTimeout(paint, 45);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src'],
    });
    host.addEventListener('load', schedule, true);
    host.addEventListener('loadeddata', schedule, true);
    schedule();
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      stage?.style.removeProperty('--stage-color');
      host.removeEventListener('load', schedule, true);
      host.removeEventListener('loadeddata', schedule, true);
    };
  }, [level, source]);
  return level ? (
    <div ref={layer} className="art-wash" aria-hidden="true">
      <canvas width={24} height={14} />
    </div>
  ) : null;
}

export function AmbientController() {
  const level = useAmbient((s) => s.level);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.ambient = String(level);
    if (!level) return;
    const selector = '.home-poster,.ambient-card,.console-home-game';
    let previous: HTMLElement | null = null;
    let timer = 0;
    const highlight = (card: HTMLElement | null) => {
      if (previous === card && card?.hasAttribute('data-lit')) return;
      clearTimeout(timer);
      previous?.removeAttribute('data-lit');
      previous = card;
      if (!card) return;
      timer = window.setTimeout(() => {
        const media = card.querySelector<Media>('img:not([aria-hidden]),video');
        if (!media || !card.isConnected) return;
        const result = sample(media);
        if (!result) return;
        card.style.setProperty('--art-color', result.color);
        card.dataset.lit = 'true';
      }, 80);
    };
    const enter = (e: Event) => {
      const card = e.target instanceof Element ? e.target.closest<HTMLElement>(selector) : null;
      if (card) highlight(card);
    };
    const leave = (e: MouseEvent | FocusEvent) => {
      if (
        previous &&
        e.target instanceof Node &&
        previous.contains(e.target) &&
        !(e.relatedTarget instanceof Node && previous.contains(e.relatedTarget))
      )
        highlight(null);
    };
    const loaded = (e: Event) => {
      if (previous && e.target instanceof Node && previous.contains(e.target)) highlight(previous);
    };
    document.addEventListener('pointerover', enter);
    document.addEventListener('pointerout', leave);
    document.addEventListener('focusin', enter);
    document.addEventListener('focusout', leave);
    document.addEventListener('load', loaded, true);
    document.addEventListener('loadeddata', loaded, true);
    return () => {
      highlight(null);
      document.removeEventListener('pointerover', enter);
      document.removeEventListener('pointerout', leave);
      document.removeEventListener('focusin', enter);
      document.removeEventListener('focusout', leave);
      document.removeEventListener('load', loaded, true);
      document.removeEventListener('loadeddata', loaded, true);
    };
  }, [level]);
  return null;
}
export function AmbientSettings() {
  const { level, change } = useAmbient();
  return (
    <div className="my-4 rounded-xl border border-subtle-border bg-canvas p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <strong>Iluminação ambiente</strong>
        <div className="flex flex-wrap gap-2">
          {levels.map((label, i) => (
            <button
              key={label}
              type="button"
              onClick={() => change(i)}
              aria-pressed={i === level}
              className="rounded-lg border border-subtle-border px-3 py-2 text-sm font-semibold hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent/15"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-2 text-sm text-ink-secondary">
        Usa as cores das capas e dos banners no PC e no Console. Mantém o tema e os fundos das
        franquias.
      </p>
    </div>
  );
}
