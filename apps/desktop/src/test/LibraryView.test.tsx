import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { GameGrid } from '../components/GameGrid';
import { formatBytes, formatPlaytime, providerDisplayName } from '../lib/format';
import type { GameCardSummary } from '../types/ipc';

function buildSyntheticLibrary(count: number): GameCardSummary[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `00000000-0000-4000-8000-${String(idx).padStart(12, '0')}`,
    canonical_title: `Synthetic Test Game ${idx + 1}`,
    sort_title: `synthetic test game ${idx + 1}`,
    game_kind: 'launcher_dependent',
    backlog_status: 'never_played',
    is_favorite: idx % 10 === 0,
    is_hidden: false,
    primary_provider_id: 'steam',
    provider_ids: ['steam'],
    is_installed: true,
    install_state: 'installed',
    size_bytes: 4_294_967_296,
    volume_root: 'H:\\',
    cover_cache_path: null,
    banner_cache_path: null,
    logo_cache_path: null,
    icon_cache_path: null,
    total_playtime_seconds: 0,
    last_played_at: null,
  }));
}

describe('NEXUS Library Virtualization & Formatting', () => {
  it('virtualizes 5,000 games without mounting 5,000 DOM cards', () => {
    // Give the scroll container a measurable height in jsdom so virtualizer mounts visible rows
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      value: 800,
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      value: 800,
    });
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      value: 1100,
    });

    const games = buildSyntheticLibrary(5000);
    render(
      <MemoryRouter>
        <GameGrid
          games={games}
          viewMode="grid"
          onQuickLaunch={vi.fn()}
          onToggleFavorite={vi.fn()}
        />
      </MemoryRouter>,
    );

    const renderedCards = screen.queryAllByTestId('game-card');
    // Must mount a small viewport slice, nowhere near 5,000 nodes
    expect(renderedCards.length).toBeGreaterThan(0);
    expect(renderedCards.length).toBeLessThan(120);
  });

  it('formats sizes, playtime, and provider names in pt-BR', () => {
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(1024 * 1024 * 1024 * 10)).toContain('10,0 GB');
    expect(formatPlaytime(0)).toBe('Sem registro local');
    expect(formatPlaytime(7200)).toContain('2,0 h');
    expect(providerDisplayName('steam')).toBe('Steam');
    expect(providerDisplayName('manual')).toBe('Manual');
  });
});

it('keeps the visible game when changing density and starts a new filter at the top', () => {
  const oldWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1100 });
  try {
    const games = buildSyntheticLibrary(150);
    const grid = (size: 'md' | 'sm', scope = 'all') => (
      <MemoryRouter>
        <GameGrid
          games={games}
          viewMode="grid"
          scrollKey={scope}
          cardSize={size}
          onQuickLaunch={vi.fn()}
          onToggleFavorite={vi.fn()}
        />
      </MemoryRouter>
    );
    const view = render(grid('md'));
    const el = view.getByTestId('library-virtual-scroll');
    el.scrollTop = 800;
    fireEvent.scroll(el);
    view.rerender(grid('sm'));
    expect(el.scrollTop).toBeGreaterThan(0);
    expect(el.scrollTop).toBeLessThan(800);
    view.rerender(grid('sm', 'favorites'));
    expect(el.scrollTop).toBe(0);
  } finally {
    if (oldWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', oldWidth);
    else Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  }
});
