import { Clock, HardDrive, LibraryBig, Trophy } from 'lucide-react';
import { type CSSProperties, memo, type Ref, useEffect, useMemo, useState } from 'react';
import { ArtworkMedia } from '../components/ArtworkMedia';
import { formatPlaytime, providerDisplayName } from '../lib/format';
import {
  FRANCHISE_BG_EVENT,
  readFranchiseBackgrounds,
  resolveFranchiseBackdrop,
} from '../lib/franchiseBackground';
import { sagaEditions } from '../lib/sagaEditions';
import type { FranchiseShelf, GameCardSummary } from '../types/ipc';
import { ControllerButton } from './ControllerButton';
import { GameArtwork } from './GameArtwork';

interface ConsoleGamePosterCardProps {
  game: GameCardSummary;
  focused: boolean;
  onSelect: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  rankBadge?: number;
  accentColor?: 'blue' | 'emerald' | 'gold';
  compact?: boolean;
  desktop?: boolean;
}

/**
 * Flagship 10-foot poster card matching NEXUS PC quality:
 * - Ambient blurred cover fill behind `fit="contain"` (zero black letterbox bars)
 * - Animated artwork plays automatically on the focused card (`isHovered={focused||hover}`)
 * - PS5 / Steam Deck luminous focus halo, elevation, and crisp metadata badges
 */
export const ConsoleGamePosterCard = memo(function ConsoleGamePosterCard({
  game,
  focused,
  onSelect,
  buttonRef,
  rankBadge,
  accentColor = 'blue',
  compact = false,
  desktop = false,
}: ConsoleGamePosterCardProps) {
  const [hover, setHover] = useState(false);
  const drive = game.volume_root ? game.volume_root.replace(/\\+$/, '') : null;
  const achTotal = game.achievement_total ?? 0;
  const achUnlocked = game.achievement_unlocked ?? 0;
  const achPct = achTotal > 0 ? Math.min(100, Math.round((achUnlocked / achTotal) * 100)) : null;

  const focusClasses =
    accentColor === 'emerald'
      ? 'border-[#2FD187] ring-2 ring-[#2FD187]/80 shadow-[0_12px_36px_rgba(47,209,135,0.35)]'
      : accentColor === 'gold'
        ? 'border-[#F5B749] ring-2 ring-[#F5B749]/80 shadow-[0_12px_36px_rgba(245,183,73,0.32)]'
        : 'border-accent ring-2 ring-accent/85 shadow-[0_12px_36px_color-mix(in_srgb,var(--color-accent)_25%,transparent)]';

  return (
    <button
      ref={buttonRef}
      type="button"
      onMouseEnter={desktop ? () => setHover(true) : undefined}
      onMouseLeave={desktop ? () => setHover(false) : undefined}
      onClick={onSelect}
      className={`ambient-card group relative flex scroll-m-8 flex-col overflow-hidden rounded-2xl border bg-surface text-left transition-all duration-200 motion-reduce:transition-none ${
        compact ? 'w-[clamp(6rem,17vh,11rem)] shrink-0' : 'w-full'
      } ${
        focused
          ? `-translate-y-2 scale-[1.04] bg-elevated ${focusClasses} z-10`
          : desktop
            ? 'border-subtle-border hover:border-accent'
            : 'border-subtle-border/90 opacity-85 hover:z-10 hover:-translate-y-2 hover:scale-[1.04] hover:border-subtle-border hover:opacity-100'
      }`}
    >
      {/* Full-Bleed 2:3 Poster Frame (matching PC Library cover quality) */}
      <div className="relative aspect-[2/3] w-full shrink-0 overflow-hidden bg-surface">
        <GameArtwork
          gameId={game.id}
          title={game.canonical_title}
          providerId={game.primary_provider_id}
          hasArtwork={Boolean(game.cover_cache_path)}
          artworkPath={game.cover_cache_path}
          kind="cover"
          fit="poster"
          isHovered={focused || hover}
          hidePlaceholderBadge
        />

        {/* Subtle bottom scrim */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-20 bg-gradient-to-t from-canvas/95 via-canvas/40 to-transparent" />

        {/* Top-left badge: Rank or System/Provider */}
        {rankBadge != null ? (
          <span
            className={`pointer-events-none absolute left-2 top-2 z-20 rounded-md px-2 py-0.5 text-xs font-extrabold tabular-nums shadow-md ${
              rankBadge === 1
                ? 'border border-[#F5B749]/70 bg-[#2B2210]/95 text-[#FDE68A]'
                : rankBadge === 2
                  ? 'border border-slate-300/60 bg-slate-800/95 text-slate-100'
                  : rankBadge === 3
                    ? 'border border-amber-600/60 bg-amber-950/95 text-amber-200'
                    : 'border border-white/15 bg-canvas/90 text-ink-primary'
            }`}
          >
            #{rankBadge}
          </span>
        ) : (
          <span className="pointer-events-none absolute left-2 top-2 z-20 max-w-[calc(100%-5rem)] truncate rounded-md border border-white/10 bg-canvas/85 px-2 py-0.5 type-meta font-semibold text-ink-primary">
            {game.primary_provider_id === 'classics' && game.system_name
              ? game.system_name
              : providerDisplayName(game.primary_provider_id)}
          </span>
        )}

        {/* Top-right badge: Release Year */}
        {game.release_year != null && (
          <span className="pointer-events-none absolute right-2 top-2 z-20 rounded-md border border-white/15 bg-canvas/90 px-1.5 py-0.5 type-meta font-bold tabular-nums text-white">
            {game.release_year}
          </span>
        )}

        {/* Bottom-left: Installed Drive */}
        {game.is_installed && (
          <span className="pointer-events-none absolute bottom-2 left-2 z-20 inline-flex items-center gap-1 rounded-md border border-[#2FD187]/45 bg-[#0D1E16]/95 px-1.5 py-0.5 type-meta font-semibold text-[#7BE9B5]">
            <HardDrive className="h-2.5 w-2.5" />
            {drive ?? 'Inst.'}
          </span>
        )}

        {/* Selecting a card opens its detail page. */}
        {focused && (
          <span className="pointer-events-none absolute bottom-2 right-2 z-20 inline-flex items-center text-sm shadow-lg">
            <ControllerButton button="A" />
          </span>
        )}
      </div>

      {/* Metadata Footer */}
      <div className="poster-meta flex flex-1 flex-col justify-between gap-1.5 p-3">
        <p
          title={game.canonical_title}
          className={`line-clamp-2 h-[2lh] type-meta font-bold transition-colors ${
            focused ? 'text-white' : 'text-ink-primary'
          }`}
        >
          {game.canonical_title}
        </p>

        <div className="flex items-center justify-between gap-2 type-meta text-ink-secondary">
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock className="h-2.5 w-2.5 text-[#6E7C99]" />
            {game.total_playtime_seconds > 0 ? formatPlaytime(game.total_playtime_seconds) : 'Novo'}
          </span>
          {achPct != null && (
            <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[#F5B749]">
              <Trophy className="h-2.5 w-2.5" />
              {achPct}%
            </span>
          )}
        </div>

        {achPct == null ? (
          <div aria-hidden="true" className="h-1" />
        ) : (
          <div className="h-1 w-full overflow-hidden rounded-full bg-elevated">
            <div
              className={`h-full rounded-full ${achPct >= 100 ? 'bg-[#2FD187]' : 'bg-accent'}`}
              style={{ width: `${achPct}%` }}
            />
          </div>
        )}
      </div>
    </button>
  );
});

interface ConsoleFranchiseMosaicCardProps {
  shelf: FranchiseShelf;
  focused: boolean;
  onSelect: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}

export const ConsoleFranchiseMosaicCard = memo(
  function ConsoleFranchiseMosaicCard({
    shelf,
    focused,
    onSelect,
    buttonRef,
  }: ConsoleFranchiseMosaicCardProps) {
    const personal = shelf.id.startsWith('collection:');
    const edition = personal ? undefined : sagaEditions.get(shelf.id);
    const Emblem = edition?.[1] ?? LibraryBig;
    const games = useMemo(
      () =>
        [
          ...new Map(
            shelf.games.filter((g) => personal || g.cover_cache_path).map((g) => [g.id, g]),
          ).values(),
        ]
          .sort(
            (a, b) =>
              Number(Boolean(b.cover_cache_path)) - Number(Boolean(a.cover_cache_path)) ||
              b.total_playtime_seconds - a.total_playtime_seconds,
          )
          .slice(0, 3),
      [shelf.games, personal],
    );
    const [bgOverrides, setBgOverrides] = useState(readFranchiseBackgrounds);
    useEffect(() => {
      const sync = () => setBgOverrides(readFranchiseBackgrounds());
      window.addEventListener(FRANCHISE_BG_EVENT, sync);
      return () => window.removeEventListener(FRANCHISE_BG_EVENT, sync);
    }, []);
    const customBackdrop = resolveFranchiseBackdrop(shelf, bgOverrides);
    const print = !personal || bgOverrides[shelf.id] ? customBackdrop : null;
    const count = shelf.games_count === 1 ? '1 jogo' : `${shelf.games_count} jogos`;
    return (
      <button
        ref={buttonRef}
        type="button"
        onClick={onSelect}
        title={shelf.name}
        aria-label={`${shelf.name}, ${count}`}
        className={`console-franchise-card ${personal ? 'personal-fan' : 'saga-box'} ${focused ? 'is-selected' : ''}`}
        style={{ '--case-foil': edition?.[0] ?? 'var(--color-accent)' } as CSSProperties}
      >
        <span className="case-stage" aria-hidden="true">
          {print && (
            <span className="case-print">
              <FranchiseArt shelf={shelf} backdrop={print} />
            </span>
          )}
          {!personal && (
            <span className="case-spine">
              <Emblem size={14} />
              <span>{shelf.name}</span>
            </span>
          )}
          <span className="case-fan" data-count={games.length}>
            {games.map((game) => (
              <span key={game.id} className="case-cover">
                <GameArtwork
                  gameId={game.id}
                  title={game.canonical_title}
                  providerId={game.primary_provider_id}
                  kind="cover"
                  hasArtwork={Boolean(game.cover_cache_path)}
                  artworkPath={game.cover_cache_path}
                />
              </span>
            ))}
            {!games.length && <LibraryBig className="text-ink-secondary" size={40} />}
          </span>
        </span>
        <span className="case-caption">
          <strong>{shelf.name}</strong>
          <small>{count}</small>
        </span>
      </button>
    );
  },
  (prev, next) => prev.shelf === next.shelf && prev.focused === next.focused,
);

/** Home keeps the artwork prominent; detailed metadata remains on the game's page. */
export const ConsoleHomeGameCard = memo(
  function ConsoleHomeGameCard({
    game,
    focused,
    onSelect,
  }: Pick<ConsoleGamePosterCardProps, 'game' | 'focused' | 'onSelect'>) {
    return (
      <button
        type="button"
        aria-label={game.canonical_title}
        aria-pressed={focused}
        onClick={onSelect}
        className={`console-home-game ${focused ? 'is-selected' : ''}`}
      >
        <div className="console-home-cover">
          <GameArtwork
            gameId={game.id}
            title={game.canonical_title}
            providerId={game.primary_provider_id}
            hasArtwork={Boolean(game.cover_cache_path)}
            artworkPath={game.cover_cache_path}
            kind="cover"
            fit="poster"
            isHovered={focused}
          />
        </div>
        <p className="mt-3 line-clamp-2 type-meta font-semibold">{game.canonical_title}</p>
      </button>
    );
  },
  (prev, next) => prev.game === next.game && prev.focused === next.focused,
);

export function FranchiseArt({
  shelf,
  backdrop,
}: {
  shelf: FranchiseShelf;
  backdrop: ReturnType<typeof resolveFranchiseBackdrop>;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const art =
    backdrop?.kind === 'url' && failed === backdrop.url
      ? resolveFranchiseBackdrop(shelf, {})
      : backdrop;
  if (!art) return null;
  if (art.kind === 'url')
    return (
      <ArtworkMedia
        src={art.url}
        alt=""
        onError={() => setFailed(art.url)}
        className="h-full w-full object-cover"
      />
    );
  const g = art.game;
  return (
    <GameArtwork
      forceAnimate
      gameId={g.id}
      title={g.canonical_title}
      providerId={g.primary_provider_id}
      kind={g.banner_cache_path ? 'banner' : 'cover'}
      hasArtwork
      artworkPath={g.banner_cache_path ?? g.cover_cache_path}
    />
  );
}
