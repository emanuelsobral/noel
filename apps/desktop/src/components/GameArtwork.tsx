import { useEffect, useState } from 'react';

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

export function GameArtwork({
  gameId,
  title,
  providerId,
  hasArtwork,
  artworkPath,
  kind,
  className = '',
}: GameArtworkProps) {
  const artworkRevision = useUiStore((s) => s.artworkRevision);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (gameId || hasArtwork || artworkRevision > 0) {
      setFailed(false);
    }
  }, [gameId, hasArtwork, artworkRevision]);

  const canRenderMedia = hasArtwork && !failed && isTauriRuntime();
  const isVideo = Boolean(artworkPath?.toLowerCase().endsWith('.webm'));

  if (canRenderMedia) {
    const objectClass = kind === 'logo' || kind === 'icon' ? 'object-contain' : 'object-cover';
    const src = buildGameArtworkUrl(gameId, kind, artworkRevision);

    if (isVideo) {
      return (
        <video
          src={src}
          aria-label={`Arte animada de ${title}`}
          autoPlay
          loop
          muted
          playsInline
          onError={() => setFailed(true)}
          className={`h-full w-full ${objectClass} ${className}`}
        />
      );
    }

    return (
      <img
        src={src}
        alt={`Arte de ${title}`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={`h-full w-full ${objectClass} ${className}`}
      />
    );
  }

  if (kind === 'logo' || kind === 'icon') {
    return null;
  }

  return (
    <div
      role="img"
      className={`relative flex h-full w-full flex-col justify-between overflow-hidden bg-[#141925] p-4 ${className}`}
      aria-label={`Capa padrão de ${title}`}
    >
      <div className="flex items-center justify-between">
        <span className="rounded border border-[#232B3D] bg-[#0F131C]/90 px-2 py-0.5 text-[11px] font-medium text-[#94A0B8]">
          {providerDisplayName(providerId)}
        </span>
      </div>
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
