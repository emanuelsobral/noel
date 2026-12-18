import { memo, useEffect, useState } from 'react';

import { providerDisplayName } from '../lib/format';
import { buildGameArtworkUrl, isTauriRuntime } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { ArtworkKind } from '../types/ipc';

interface GameArtworkProps {
  gameId: string;
  title: string;
  providerId: string | null;
  hasArtwork: boolean;
  artworkPath?: string | null;
  kind: ArtworkKind;
  className?: string;
  fallbackTitle?: boolean;
  /** Override object-fit behavior (defaults to `contain` for logo/icon and `cover` for cover/banner). */
  fit?: 'cover' | 'contain' | 'poster';
  /** Optional hover state from parent card so `.webm` honors `hover` animation preference. */
  isHovered?: boolean;
  /** Always animate regardless of hover mode (e.g. hero banner on detail/home page). */
  forceAnimate?: boolean;
  /** When used as a full-bleed backdrop, softly blurs low-res (<1000px) or portrait fallbacks while keeping HD banners razor-sharp. */
  adaptiveBackdrop?: boolean;
  /** Hide the top-left provider badge inside the fallback placeholder when the parent card renders its own. */
  hidePlaceholderBadge?: boolean;
}

function initialsFromTitle(title: string): string {
  const words = title
    .replace(/[^a-zA-Z0-9À-ÿ\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'NX';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export const GameArtwork = memo(function GameArtwork(props: GameArtworkProps) {
  const revision = useUiStore((s) => s.artworkByGame[props.gameId] ?? s.artworkRevision);
  const src = buildGameArtworkUrl(props.gameId, props.kind, revision);
  return (
    <ArtworkMedia
      key={JSON.stringify([src, props.artworkPath, props.hasArtwork])}
      {...props}
      src={src}
    />
  );
});

function ArtworkMedia({
  src,
  title,
  providerId,
  hasArtwork,
  artworkPath,
  kind,
  className = '',
  fallbackTitle = false,
  hidePlaceholderBadge = false,
  fit,
  isHovered = false,
  forceAnimate = false,
  adaptiveBackdrop = false,
}: GameArtworkProps & { src: string }) {
  const [plain, setPlain] = useState(false);
  const sampleable = !plain && (kind === 'cover' || kind === 'banner');
  const crossOrigin = sampleable ? 'anonymous' : undefined;
  const failedMedia = () => {
    if (sampleable) setPlain(true);
    else setFailed(true);
  };
  const animationMode = useUiStore((s) => s.artworkAnimationMode);
  const [failed, setFailed] = useState(false);
  const [isLowRes, setIsLowRes] = useState(false);
  const [vid, setVideo] = useState<HTMLVideoElement | null>(null);

  const canRenderMedia = hasArtwork && !failed && isTauriRuntime();
  const isVideo = Boolean(artworkPath?.toLowerCase().endsWith('.webm'));
  const shouldPlayVideo = forceAnimate || animationMode === 'always' || isHovered;

  useEffect(() => {
    if (!vid || !isVideo || !canRenderMedia || !shouldPlayVideo) return;
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let visible = typeof IntersectionObserver === 'undefined';
    let disposed = false;
    const sync = () => {
      if (disposed || !visible || document.hidden || motion?.matches) vid.pause();
      else void vid.play().catch(() => {});
    };
    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            sync();
          })
        : null;
    observer?.observe(vid);
    document.addEventListener('visibilitychange', sync);
    motion?.addEventListener?.('change', sync);
    sync();
    return () => {
      disposed = true;
      observer?.disconnect();
      document.removeEventListener('visibilitychange', sync);
      motion?.removeEventListener?.('change', sync);
      vid.pause();
    };
  }, [isVideo, shouldPlayVideo, canRenderMedia, vid]);

  if (canRenderMedia) {
    const objectClass =
      fit === 'contain' || fit === 'poster'
        ? 'object-contain'
        : fit === 'cover'
          ? 'object-cover'
          : kind === 'logo' || kind === 'icon'
            ? 'object-contain'
            : 'object-cover';

    if (isVideo) {
      return (
        <video
          key={String(plain)}
          ref={setVideo}
          data-art-source={sampleable ? kind : undefined}
          crossOrigin={crossOrigin}
          src={src}
          aria-label={`Arte animada de ${title}`}
          loop
          muted
          playsInline
          preload="metadata"
          onError={failedMedia}
          className={`h-full w-full ${objectClass} ${className}`}
        />
      );
    }

    if (fit === 'poster') {
      return (
        <span className="relative isolate block h-full w-full overflow-hidden">
          <img
            data-art-source={sampleable ? kind : undefined}
            crossOrigin={crossOrigin}
            aria-hidden="true"
            alt=""
            loading="lazy"
            decoding="async"
            src={src}
            className="absolute inset-0 h-full w-full scale-110 object-cover blur-md opacity-75"
          />
          <img
            key={String(plain)}
            data-art-source={sampleable ? kind : undefined}
            crossOrigin={crossOrigin}
            src={src}
            alt={`Arte de ${title}`}
            loading="lazy"
            decoding="async"
            onError={failedMedia}
            className="relative h-full w-full object-contain"
          />
        </span>
      );
    }
    const ambientBlurClass =
      adaptiveBackdrop && (isLowRes || kind === 'cover')
        ? 'scale-110 blur-xl opacity-60 saturate-125'
        : '';

    return (
      <img
        key={String(plain)}
        data-art-source={sampleable ? kind : undefined}
        crossOrigin={crossOrigin}
        src={src}
        alt={`Arte de ${title}`}
        loading="lazy"
        decoding="async"
        onLoad={(e) => {
          if (!adaptiveBackdrop) return;
          const img = e.currentTarget;
          setIsLowRes(img.naturalWidth < 1000 || img.naturalHeight > img.naturalWidth);
        }}
        onError={failedMedia}
        className={`h-full w-full ${objectClass} ${ambientBlurClass} ${className}`}
      />
    );
  }

  if (kind === 'logo' || kind === 'icon') {
    return fallbackTitle ? <span>{title}</span> : null;
  }

  return (
    <div
      role="img"
      className={`relative flex h-full w-full flex-col justify-between overflow-hidden bg-[#141925] p-4 ${className}`}
      aria-label={`Capa padrão de ${title}`}
    >
      {!hidePlaceholderBadge && (
        <div className="flex items-center justify-between">
          <span className="rounded border border-[#232B3D] bg-[#0F131C]/90 px-2 py-0.5 text-[11px] font-medium text-[#94A0B8]">
            {providerDisplayName(providerId)}
          </span>
        </div>
      )}
      <div className="my-auto flex items-center justify-center">
        <span
          className="select-none font-bold tracking-tight text-[#27324A]"
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: kind === 'cover' ? '2.75rem' : '3.5rem',
          }}
        >
          {initialsFromTitle(title)}
        </span>
      </div>
      <p className="line-clamp-2 text-sm font-semibold leading-snug text-[#EEF2FA]">{title}</p>
    </div>
  );
}
