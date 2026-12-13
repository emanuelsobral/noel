import { useQuery } from '@tanstack/react-query';
import { Camera, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { formatBytes, formatDateTimePtBr } from '../lib/format';
import { buildGameScreenshotUrl, nexusApi } from '../lib/ipc';

interface GameScreenshotsSectionProps {
  gameId: string;
}

export function GameScreenshotsSection({ gameId }: GameScreenshotsSectionProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const screenshotsQuery = useQuery({
    queryKey: ['game-screenshots', gameId],
    queryFn: () => nexusApi.listGameScreenshots(gameId),
    staleTime: 120_000,
  });

  const shots = screenshotsQuery.data ?? [];

  useEffect(() => {
    if (activeIndex === null || shots.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveIndex(null);
      } else if (e.key === 'ArrowRight') {
        setActiveIndex((cur) => (cur === null ? null : (cur + 1) % shots.length));
      } else if (e.key === 'ArrowLeft') {
        setActiveIndex((cur) => (cur === null ? null : (cur - 1 + shots.length) % shots.length));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, shots.length]);

  if (shots.length === 0) return null;

  const activeShot = activeIndex !== null ? shots[activeIndex] : null;

  return (
    <section className="rounded-xl border border-subtle-border bg-surface p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Camera className="h-4 w-4 text-accent" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-primary">
            Capturas de Tela ({shots.length})
          </h3>
        </div>
        <span className="rounded-md border border-subtle-border bg-elevated px-2 py-0.5 text-[10px] font-medium text-ink-secondary">
          Steam local
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        {shots.map((shot, idx) => (
          <button
            key={shot.filename}
            type="button"
            onClick={() => setActiveIndex(idx)}
            className="group relative aspect-video overflow-hidden rounded-lg border border-subtle-border bg-canvas text-left transition-colors hover:border-accent"
          >
            <img
              src={buildGameScreenshotUrl(gameId, shot.filename)}
              alt={`Captura ${idx + 1} (${shot.filename})`}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
            />
            {shot.modified_at && (
              <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 py-1 text-[10px] text-white/90 opacity-0 transition-opacity group-hover:opacity-100">
                {formatDateTimePtBr(shot.modified_at)}
              </span>
            )}
          </button>
        ))}
      </div>

      {activeShot && activeIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visualizador de captura de tela"
          className="fixed inset-0 z-[90] flex flex-col items-center justify-center bg-black/92 p-4 backdrop-blur-md"
        >
          <div className="mb-3 flex w-full max-w-6xl items-center justify-between gap-4 text-xs text-white/85">
            <div className="truncate">
              <span className="font-semibold text-white">
                {activeIndex + 1} / {shots.length}
              </span>
              {activeShot.modified_at && (
                <span className="ml-2 text-white/70">
                  · {formatDateTimePtBr(activeShot.modified_at)}
                </span>
              )}
              <span className="ml-2 text-white/55">· {formatBytes(activeShot.size_bytes)}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveIndex(null)}
              aria-label="Fechar visualização"
              className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
            >
              <X className="h-4 w-4" />
              Fechar
            </button>
          </div>

          <div className="relative flex max-h-[82vh] w-full max-w-6xl items-center justify-center">
            {shots.length > 1 && (
              <button
                type="button"
                aria-label="Captura anterior"
                onClick={() => setActiveIndex((activeIndex - 1 + shots.length) % shots.length)}
                className="absolute left-2 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white hover:bg-black/85"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}

            <img
              src={buildGameScreenshotUrl(gameId, activeShot.filename)}
              alt={activeShot.filename}
              className="max-h-[82vh] max-w-full rounded-xl border border-white/15 object-contain shadow-2xl"
            />

            {shots.length > 1 && (
              <button
                type="button"
                aria-label="Próxima captura"
                onClick={() => setActiveIndex((activeIndex + 1) % shots.length)}
                className="absolute right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white hover:bg-black/85"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
