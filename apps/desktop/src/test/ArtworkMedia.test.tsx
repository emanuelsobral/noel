import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ArtworkMedia } from '../components/ArtworkMedia';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function preview(src: string, thumb?: string) {
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  return render(<ArtworkMedia src={src} thumb={thumb} alt="Banner" className="test" />).container;
}
it('plays the original video even when its thumbnail is static', () => {
  const card = preview('hero.WEBM?v=2', 'thumb.jpg');
  const video = card.querySelector('video');
  if (!video) throw new Error('Missing video');
  expect(video.getAttribute('src')).toBe('hero.WEBM?v=2');
  expect(video.loop && video.muted).toBe(true);
  expect(video.play).toHaveBeenCalled();
  fireEvent.error(video);
  expect(card.querySelector('img')?.getAttribute('src')).toBe('thumb.jpg');
});
it('retries extensionless local shelf art as WebM', () => {
  const card = preview('http://nexusart.localhost/shelf/test?v=3');
  fireEvent.error(card.getElementsByTagName('img')[0]);
  expect(card.querySelector('video')).toBeTruthy();
});
it('uses original animated images and handles failed previews', () => {
  const card = preview('hero.png', 'thumb.jpg');
  expect(card.querySelector('img')?.getAttribute('src')).toBe('hero.png');
  fireEvent.error(card.getElementsByTagName('img')[0]);
  fireEvent.error(card.getElementsByTagName('img')[0]);
  expect(card.textContent).toContain('indisponível');
});

it('keeps video paused with reduced motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const card = preview('hero.webm');
  expect(card.querySelector('video')?.play).not.toHaveBeenCalled();
  expect(card.querySelector('video')?.pause).toHaveBeenCalled();
});
