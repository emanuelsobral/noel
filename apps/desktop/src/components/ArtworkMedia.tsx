import { useEffect, useRef, useState } from 'react';

type Props = {
  src: string;
  mime?: string | null;
  thumb?: string;
  alt: string;
  className: string;
  onError?: () => void;
};
export function isWebm(src: string, mime?: string | null) {
  return mime?.split(';')[0] === 'video/webm' || /\.webm(?:[?#]|$)/i.test(src);
}
export function ArtworkMedia(props: Props) {
  return <MediaSource key={props.src} {...props} />;
}
function MediaSource({ src, mime, thumb, alt, className, onError }: Props) {
  const host = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined');
  const videoRef = useRef<HTMLVideoElement>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const el = host.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Local shelf URLs have no extension. Retry them as video after an image decode error.
  const unknown = src.startsWith('http://nexusart.localhost/shelf/');
  const fallback = attempt > 0 && !(unknown && attempt === 1);
  const url = fallback ? thumb : src;
  const fail = () => {
    if ((unknown && attempt === 0) || (!fallback && thumb && thumb !== src))
      setAttempt(attempt + 1);
    else {
      setAttempt(-1);
      onError?.();
    }
  };
  const video = url && (isWebm(url, fallback ? undefined : mime) || (unknown && attempt === 1));
  useEffect(() => {
    const player = videoRef.current;
    if (!video || !visible || !player || !url) return;
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const sync = () => {
      if (document.hidden || motion?.matches) player.pause();
      else void player.play()?.catch(() => {});
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    motion?.addEventListener?.('change', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      motion?.removeEventListener?.('change', sync);
      player.pause();
    };
  }, [visible, video, url]);
  return (
    <span ref={host} className="block h-full w-full">
      {attempt === -1 || !url ? (
        <span className="grid h-full place-items-center text-xs text-ink-secondary">
          Prévia indisponível
        </span>
      ) : (
        visible &&
        (video ? (
          <video
            ref={videoRef}
            key={url}
            src={url}
            aria-label={alt || undefined}
            preload="metadata"
            muted
            loop
            playsInline
            className={className}
            onError={fail}
          />
        ) : (
          <img
            key={url}
            src={url}
            alt={alt}
            decoding="async"
            className={className}
            onError={fail}
          />
        ))
      )}
    </span>
  );
}
