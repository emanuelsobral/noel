import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Maximize2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loading, Notice } from '../components/Feedback';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import { nexusApi } from '../lib/ipc';
import { ControllerButton } from './ControllerButton';

function scoreBadgeTone(score: number): string {
  if (score >= 75) return 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300';
  if (score >= 50) return 'border-amber-400/35 bg-amber-500/15 text-amber-300';
  return 'border-rose-400/35 bg-rose-500/15 text-rose-300';
}

export function GameMediaGallery({
  gameId,
  consoleMode = false,
  onChooseReference,
  onLightboxChange,
}: {
  gameId: string;
  consoleMode?: boolean;
  onChooseReference: () => void;
  onLightboxChange?: (open: boolean) => void;
}) {
  const [slide, setSlide] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  const [linkError, setLinkError] = useState('');
  const preview = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const thumbRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const query = useQuery({
    queryKey: ['game-media', gameId],
    queryFn: async () =>
      (await nexusApi.getGameMedia(gameId)) ?? (await nexusApi.refreshGameMedia(gameId)),
  });
  const media = query.data;
  const count = media?.images.length ?? 0;
  const active = count ? slide % count : 0;
  const stepPrev = () => {
    if (count > 1) setSlide((active + count - 1) % count);
  };
  const stepNext = () => {
    if (count > 1) setSlide((active + 1) % count);
  };
  const setLightboxOpen = useCallback(
    (open: boolean) => {
      setLightbox(open);
      onLightboxChange?.(open);
    },
    [onLightboxChange],
  );

  useEffect(() => {
    if (count <= 1) return;
    const strip = stripRef.current;
    const thumb = thumbRefs.current[active];
    if (!strip || !thumb || typeof strip.scrollTo !== 'function') return;
    const targetLeft = thumb.offsetLeft - strip.clientWidth / 2 + thumb.clientWidth / 2;
    strip.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }, [active, count]);

  useEffect(() => {
    if (!lightbox) {
      if (returning.current) {
        returning.current = false;
        (thumbRefs.current[active] ?? preview.current)?.focus({ preventScroll: true });
      }
      return;
    }
    if (!returning.current) closeButton.current?.focus({ preventScroll: true });
    returning.current = true;
    const onKeyDown = (event: KeyboardEvent) => {
      // The gamepad hook also maps keyboard events. Give the dialog one keyboard owner.
      if (['Tab', 'Escape', 'ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(event.key))
        event.stopImmediatePropagation();
      if (event.key === 'Tab') {
        const buttons = Array.from(
          closeButton.current
            ?.closest('[role=dialog]')
            ?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
        );
        if (buttons.length) {
          event.preventDefault();
          const i = buttons.findIndex((b) => b.matches(':focus'));
          buttons[(i + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        setLightboxOpen(false);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (count > 1) setSlide((s) => (s + count - 1) % count);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        if (count > 1) setSlide((s) => (s + 1) % count);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [lightbox, active, count, setLightboxOpen]);

  useConsoleGamepad(
    {
      onUp: () => {},
      onDown: () => {},
      onLeft: stepPrev,
      onRight: stepNext,
      onBack: () => setLightboxOpen(false),
      onConfirm: () => setLightboxOpen(false),
    },
    !lightbox,
  );

  const imageUrl = (index: number) =>
    `http://nexusart.localhost/${encodeURIComponent(gameId)}/screenshot-${index}?v=${encodeURIComponent(media?.fetched_at ?? '')}`;
  const open = (url: string) =>
    void nexusApi.openExternalUrl(url).catch((err) => setLinkError(String(err)));
  return (
    <section
      className={
        consoleMode ? 'detail-gallery' : 'rounded-2xl border border-subtle-border bg-surface p-5'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xl font-bold tracking-tight">
          {consoleMode ? 'Galeria' : 'Galeria e avaliações'}
        </h3>
        {consoleMode && media && (
          <div className="flex flex-wrap items-center gap-2.5">
            {media.metacritic_score != null && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${scoreBadgeTone(media.metacritic_score)}`}
              >
                <span className="text-sm font-bold">{media.metacritic_score}</span>
                <span className="opacity-80">Metacritic</span>
              </span>
            )}
            {media.reference.critic_score != null && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${scoreBadgeTone(Math.round(media.reference.critic_score))}`}
              >
                <span className="text-sm font-bold">
                  {Math.round(media.reference.critic_score)}
                </span>
                <span className="opacity-80">IGDB</span>
              </span>
            )}
          </div>
        )}
      </div>

      {count > 0 && (
        <div className="mx-auto mt-4 w-full max-w-[1440px]">
          <figure className="relative overflow-hidden rounded-2xl border border-subtle-border bg-black/80 shadow-2xl">
            <img
              alt=""
              aria-hidden="true"
              src={imageUrl(active)}
              className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-2xl"
            />
            <button
              type="button"
              data-console-action
              ref={preview}
              data-gallery-shelf={consoleMode ? '' : undefined}
              aria-label={consoleMode ? 'Galeria de imagens' : `Ampliar imagem ${active + 1}`}
              className={`group relative flex aspect-video w-full items-center justify-center overflow-hidden p-2 focus:outline-none ${
                consoleMode
                  ? 'max-h-[74vh]'
                  : 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent'
              }`}
              onClick={() => setLightboxOpen(true)}
            >
              <img
                key={active}
                src={imageUrl(active)}
                alt={`Imagem ${active + 1} de ${media?.reference.title}`}
                className="relative z-10 h-full w-full rounded-lg object-contain drop-shadow-2xl "
              />
              <span
                aria-live="polite"
                className="pointer-events-none absolute top-4 right-4 z-20 rounded-full border border-white/15 bg-black/70 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md"
              >
                {active + 1} / {count}
              </span>
              <span className="pointer-events-none absolute right-4 bottom-4 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-3 py-1.5 text-xs font-medium text-white/95 backdrop-blur-md">
                <Maximize2 className="h-3.5 w-3.5" />
                Tela cheia
                {consoleMode && <ControllerButton button="A" />}
              </span>
            </button>
            {count > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Imagem anterior"
                  onClick={stepPrev}
                  className="absolute top-1/2 left-4 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur-md transition hover:scale-105 hover:bg-black/85"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  aria-label="Próxima imagem"
                  onClick={stepNext}
                  className="absolute top-1/2 right-4 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur-md transition hover:scale-105 hover:bg-black/85"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              </>
            )}
          </figure>
          {count > 1 && (
            <div
              ref={stripRef}
              className="mx-auto mt-3 flex w-fit max-w-full items-center gap-3 overflow-x-auto px-2 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {media?.images.map((path, index) => {
                const isActive = index === active;
                return (
                  <button
                    key={path}
                    ref={(el) => {
                      thumbRefs.current[index] = el;
                    }}
                    type="button"
                    aria-label={`Ver imagem ${index + 1}`}
                    aria-pressed={isActive}
                    onClick={() => setSlide(index)}
                    className={`w-32 shrink-0 overflow-hidden rounded-lg border bg-black/60 transition-all duration-200 ${
                      isActive
                        ? 'scale-105 border-accent opacity-100 ring-2 ring-accent shadow-lg'
                        : 'border-white/15 opacity-55 hover:opacity-90'
                    }`}
                  >
                    <img
                      loading="lazy"
                      src={imageUrl(index)}
                      alt=""
                      className="aspect-video w-full object-contain"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {lightbox && count > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Visualização em tela cheia"
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-black/95 p-3 backdrop-blur-xl"
        >
          <div className="mb-2 flex w-full max-w-[96vw] items-center justify-between gap-4 text-white">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{media?.reference.title}</p>
              <p className="text-xs text-white/65">
                {active + 1} / {count} · {media?.reference.source}
              </p>
            </div>
            <button
              type="button"
              ref={closeButton}
              onClick={() => setLightboxOpen(false)}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <X className="h-4 w-4" />
              Fechar
              {consoleMode && <ControllerButton button="B" />}
            </button>
          </div>
          <div className="relative flex w-full max-w-[96vw] flex-1 items-center justify-center">
            <img
              src={imageUrl(active)}
              alt={`Imagem ampliada ${active + 1} de ${media?.reference.title}`}
              className="h-[88vh] w-[92vw] rounded-xl object-contain shadow-2xl"
            />
            {count > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Imagem anterior em tela cheia"
                  onClick={stepPrev}
                  className="absolute left-2 flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white backdrop-blur-md transition hover:scale-105 hover:bg-black/85"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  aria-label="Próxima imagem em tela cheia"
                  onClick={stepNext}
                  className="absolute right-2 flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white backdrop-blur-md transition hover:scale-105 hover:bg-black/85"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              </>
            )}
          </div>
          {count > 1 && (
            <div className="mt-4 flex items-center gap-2">
              {media?.images.map((path, index) => (
                <button
                  key={path}
                  type="button"
                  aria-label={`Ir para imagem ${index + 1}`}
                  onClick={() => setSlide(index)}
                  className={`h-2 rounded-full transition-all ${
                    index === active ? 'w-7 bg-accent' : 'w-2 bg-white/30 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {!consoleMode && (
        <GalleryOptions
          gameId={gameId}
          hasMedia={Boolean(media)}
          onChooseReference={onChooseReference}
          onRefresh={() => setSlide(0)}
        />
      )}
      {(query.error || linkError) && (
        <Notice tone="error" className="my-3">
          {String(query.error || linkError)}
        </Notice>
      )}
      {query.isPending && <Loading>Buscando imagens e avaliações…</Loading>}
      {!media && (
        <p className="mt-2 text-sm text-ink-secondary">
          A busca automática usa o título original e as APIs configuradas. Se não houver uma
          correspondência exata, escolha a edição no IGDB ou RAWG e vincule imagens e avaliações.
        </p>
      )}
      {media && consoleMode && (
        <>
          <p className="mt-3 text-xs text-ink-secondary/75">
            Fonte: {media.reference.title} · {media.reference.source}
          </p>
          {media.notices.map((notice) => (
            <p key={notice} className="mt-1 text-xs text-ink-secondary/75">
              {notice}
            </p>
          ))}
          {!media.images.length && (
            <p className="mt-2 text-sm text-ink-secondary">
              Nenhuma imagem disponível nesta consulta.
            </p>
          )}
        </>
      )}
      {media && !consoleMode && (
        <>
          <p className="mb-3 text-sm text-ink-secondary">
            Referência: {media.reference.title} · {media.reference.source} · consultada em{' '}
            {new Date(media.fetched_at).toLocaleDateString('pt-BR')}. As avaliações são da
            referência original, não da Recomp ou emulação.
          </p>
          <p className="mb-3 text-sm text-ink-secondary">
            Galeria offline apenas para jogos instalados. Os demais carregam as imagens pela
            internet.
          </p>
          <button
            type="button"
            data-console-action
            className="mb-3 text-accent underline"
            onClick={() => open(media.reference.source_url)}
            disabled={!media.reference.source_url}
          >
            Dados e imagens: {media.reference.source}
          </button>
          <div className="mb-4 flex flex-wrap gap-4">
            {media.metacritic_score != null && media.metacritic_url && (
              <button
                type="button"
                data-console-action
                className="console-button"
                onClick={() => open(media.metacritic_url ?? '')}
              >
                Metacritic: {media.metacritic_score}/100 · {media.metacritic_source || 'Steam · PC'}
              </button>
            )}
            {media.reference.critic_score != null && (
              <button
                type="button"
                data-console-action
                className="console-button"
                onClick={() => open(media.reference.source_url)}
              >
                Crítica agregada IGDB: {Math.round(media.reference.critic_score)}/100
                {media.reference.critic_count
                  ? ` (${media.reference.critic_count} avaliações)`
                  : ''}
              </button>
            )}
          </div>
          {media.notices.map((notice) => (
            <p key={notice} className="mb-2 text-sm text-ink-secondary">
              {notice}
            </p>
          ))}
          {!media.images.length && (
            <p className="text-sm text-ink-secondary">Nenhuma imagem disponível nesta consulta.</p>
          )}
        </>
      )}
    </section>
  );
}

export function GalleryOptions({
  gameId,
  hasMedia,
  onChooseReference,
  onRefresh,
}: {
  gameId: string;
  hasMedia?: boolean;
  onChooseReference: () => void;
  onRefresh?: () => void;
}) {
  const client = useQueryClient();
  const refresh = useMutation({
    mutationFn: () => nexusApi.refreshGameMedia(gameId),
    onSuccess: (data) => {
      client.setQueryData(['game-media', gameId], data);
      onRefresh?.();
    },
  });
  return (
    <>
      {' '}
      <div className="my-4 flex flex-wrap gap-3">
        <button
          type="button"
          data-console-action
          className="console-button"
          disabled={refresh.isPending}
          onClick={() => refresh.mutate()}
        >
          {refresh.isPending
            ? 'Buscando…'
            : hasMedia !== false
              ? 'Atualizar imagens e notas'
              : 'Buscar imagens e notas'}
        </button>
        <button
          type="button"
          data-console-action
          className="console-button"
          onClick={onChooseReference}
        >
          Escolher jogo original · IGDB / RAWG
        </button>
      </div>
      {refresh.isError && <Notice tone="error">{String(refresh.error)}</Notice>}
      {refresh.isSuccess && <Notice tone="success">Consulta da galeria concluída.</Notice>}
    </>
  );
}
