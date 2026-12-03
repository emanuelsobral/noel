import { Clock, HardDrive, Layers, Play, Trophy } from 'lucide-react';
import type { Ref } from 'react';

import { formatPlaytime, providerDisplayName } from '../lib/format';
import type { FranchiseShelf, GameCardSummary } from '../types/ipc';
import { GameArtwork } from './GameArtwork';

interface ConsoleGamePosterCardProps {
  game: GameCardSummary;
  focused: boolean;
  onSelect: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  rankBadge?: number;
  accentColor?: 'blue' | 'emerald' | 'gold';
  compact?: boolean;
}

/**
 * Flagship 10-foot poster card matching NEXUS PC quality:
 * - Ambient blurred cover fill behind `fit="contain"` (zero black letterbox bars)
 * - Animated artwork plays automatically on the focused card (`isHovered={focused}`)
 * - PS5 / Steam Deck luminous focus halo, elevation, and crisp metadata badges
 */
export function ConsoleGamePosterCard({
  game,
  focused,
  onSelect,
  buttonRef,
  rankBadge,
  accentColor = 'blue',
  compact = false,
}: ConsoleGamePosterCardProps) {
  const drive = game.volume_root ? game.volume_root.replace(/\\+$/, '') : null;
  const achTotal = game.achievement_total ?? 0;
  const achUnlocked = game.achievement_unlocked ?? 0;
  const achPct = achTotal > 0 ? Math.min(100, Math.round((achUnlocked / achTotal) * 100)) : null;

  const focusClasses =
    accentColor === 'emerald'
      ? 'border-[#2FD187] ring-2 ring-[#2FD187]/80 shadow-[0_12px_36px_rgba(47,209,135,0.35)]'
      : accentColor === 'gold'
        ? 'border-[#F5B749] ring-2 ring-[#F5B749]/80 shadow-[0_12px_36px_rgba(245,183,73,0.32)]'
        : 'border-[#4C82FF] ring-2 ring-[#4C82FF]/85 shadow-[0_12px_36px_rgba(76,130,255,0.4)]';

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onSelect}
      className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-[#11151E] text-left transition-all duration-200 ${
        compact ? 'w-44 shrink-0' : 'w-full'
      } ${
        focused
          ? `-translate-y-2 scale-[1.04] bg-[#181E2B] ${focusClasses} z-10`
          : 'border-[#232B3D]/90 opacity-85 hover:border-[#3A4868] hover:opacity-100'
      }`}
    >
      {/* 2:3 Poster Frame with Ambient Blur Fill */}
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#0A0D14]">
        {game.cover_cache_path && (
          <div className="pointer-events-none absolute -inset-3 scale-115 opacity-45 blur-xl">
            <GameArtwork
              gameId={game.id}
              title={game.canonical_title}
              providerId={game.primary_provider_id}
              hasArtwork
              artworkPath={game.cover_cache_path}
              kind="cover"
              fit="cover"
            />
          </div>
        )}

        <div className="relative z-10 h-full w-full">
          <GameArtwork
            gameId={game.id}
            title={game.canonical_title}
            providerId={game.primary_provider_id}
            hasArtwork={Boolean(game.cover_cache_path)}
            artworkPath={game.cover_cache_path}
            kind="cover"
            fit="contain"
            isHovered={focused}
            className={`transition-transform duration-300 ${focused ? 'scale-[1.03]' : ''}`}
          />
        </div>

        {/* Subtle bottom scrim */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-16 bg-gradient-to-t from-[#090B10]/90 via-[#090B10]/35 to-transparent" />

        {/* Top-left badge: Rank or System/Provider */}
        {rankBadge != null ? (
          <span
            className={`pointer-events-none absolute left-2 top-2 z-20 rounded-md px-2 py-0.5 text-xs font-extrabold tabular-nums shadow-md backdrop-blur-md ${
              rankBadge === 1
                ? 'border border-[#F5B749]/70 bg-[#2B2210]/90 text-[#FDE68A]'
                : rankBadge === 2
                  ? 'border border-slate-300/60 bg-slate-800/90 text-slate-100'
                  : rankBadge === 3
                    ? 'border border-amber-600/60 bg-amber-950/90 text-amber-200'
                    : 'border border-white/15 bg-[#090B10]/85 text-[#CBD5E8]'
            }`}
          >
            #{rankBadge}
          </span>
        ) : (
          <span className="pointer-events-none absolute left-2 top-2 z-20 rounded-md border border-white/10 bg-[#090B10]/80 px-2 py-0.5 text-[10px] font-semibold text-[#CBD5E8] backdrop-blur-md">
            {game.primary_provider_id === 'classics' && game.system_name
              ? game.system_name
              : providerDisplayName(game.primary_provider_id)}
          </span>
        )}

        {/* Top-right badge: Release Year */}
        {game.release_year != null && (
          <span className="pointer-events-none absolute right-2 top-2 z-20 rounded-md border border-white/15 bg-[#090B10]/85 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white backdrop-blur-md">
            {game.release_year}
          </span>
        )}

        {/* Bottom-left: Installed Drive */}
        {game.is_installed && (
          <span className="pointer-events-none absolute bottom-2 left-2 z-20 inline-flex items-center gap-1 rounded-md border border-[#2FD187]/45 bg-[#0D1E16]/90 px-1.5 py-0.5 text-[10px] font-semibold text-[#7BE9B5] backdrop-blur-md">
            <HardDrive className="h-2.5 w-2.5" />
            {drive ?? 'Inst.'}
          </span>
        )}

        {/* Bottom-right: Focus Play Indicator */}
        {focused && game.is_installed && (
          <span className="pointer-events-none absolute bottom-2 right-2 z-20 inline-flex items-center gap-1 rounded-md bg-[#2FD187] px-2 py-0.5 text-[10px] font-extrabold text-[#07130D] shadow-lg">
            <Play className="h-2.5 w-2.5 fill-current" />A
          </span>
        )}
      </div>

      {/* Metadata Footer */}
      <div className="flex flex-1 flex-col justify-between gap-1.5 p-3">
        <p
          title={game.canonical_title}
          className={`line-clamp-1 text-xs font-bold transition-colors ${
            focused ? 'text-white' : 'text-[#EEF2FA]'
          }`}
        >
          {game.canonical_title}
        </p>

        <div className="flex items-center justify-between gap-2 text-[10px] text-[#94A0B8]">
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

        {achPct != null && (
          <div className="h-1 w-full overflow-hidden rounded-full bg-[#1C2436]">
            <div
              className={`h-full rounded-full ${achPct >= 100 ? 'bg-[#2FD187]' : 'bg-[#4C82FF]'}`}
              style={{ width: `${achPct}%` }}
            />
          </div>
        )}
      </div>
    </button>
  );
}

interface ConsoleFranchiseMosaicCardProps {
  shelf: FranchiseShelf;
  focused: boolean;
  onSelect: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}

/**
 * Matches the PC Franchise Fan-Mosaic Card in 10-foot Console scale:
 * - Ambient blur cover backdrop + 3 fanned 2:3 covers
 * - Sub-series chips (Remakes, Clássicos, Emuladores, Recomps, Arkham, etc.)
 * - Completion progress bar & luminous focus ring
 */
export function ConsoleFranchiseMosaicCard({
  shelf,
  focused,
  onSelect,
  buttonRef,
}: ConsoleFranchiseMosaicCardProps) {
  const coverGames = [...shelf.games]
    .sort((a, b) => {
      const ca = a.cover_cache_path ? 1 : 0;
      const cb = b.cover_cache_path ? 1 : 0;
      if (cb !== ca) return cb - ca;
      return b.total_playtime_seconds - a.total_playtime_seconds;
    })
    .slice(0, 3);
  const leadCover = coverGames[0];
  const progressPct =
    shelf.games_count > 0 ? Math.round((shelf.completed_count / shelf.games_count) * 100) : 0;

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onSelect}
      className={`group relative flex w-72 shrink-0 flex-col overflow-hidden rounded-2xl border bg-[#11151E] text-left transition-all duration-200 ${
        focused
          ? '-translate-y-2 scale-[1.03] border-[#4C82FF] bg-[#161F33] ring-2 ring-[#4C82FF]/85 shadow-[0_14px_40px_rgba(76,130,255,0.4)] z-10'
          : 'border-[#232B3D] opacity-85 hover:border-[#3A4868] hover:opacity-100'
      }`}
    >
      {/* Fanned 3-Cover Mosaic Backdrop */}
      <div className="relative h-36 w-full overflow-hidden bg-[#0A0D14]">
        {leadCover?.cover_cache_path && (
          <div className="pointer-events-none absolute -inset-3 scale-115 opacity-40 blur-xl">
            <GameArtwork
              gameId={leadCover.id}
              title={leadCover.canonical_title}
              providerId={leadCover.primary_provider_id}
              hasArtwork
              artworkPath={leadCover.cover_cache_path}
              kind="cover"
              fit="cover"
            />
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#11151E] via-[#11151E]/40 to-transparent" />

        <div className="relative z-10 flex h-full items-center justify-center pt-2">
          {coverGames.map((g, idx) => {
            const total = coverGames.length;
            const offsetClass =
              total === 1
                ? 'z-20 scale-100'
                : total === 2
                  ? idx === 0
                    ? '-translate-x-5 -rotate-6 z-10 scale-95 opacity-90'
                    : 'translate-x-5 rotate-6 z-20 scale-100'
                  : idx === 0
                    ? '-translate-x-10 -rotate-10 z-10 scale-90 opacity-85'
                    : idx === 1
                      ? 'z-30 scale-105 shadow-2xl'
                      : 'translate-x-10 rotate-10 z-20 scale-90 opacity-85';

            return (
              <div
                key={g.id}
                className={`absolute aspect-[2/3] h-28 overflow-hidden rounded-lg border border-white/20 bg-[#0D1017] shadow-xl transition-transform duration-300 ${offsetClass}`}
              >
                <GameArtwork
                  gameId={g.id}
                  title={g.canonical_title}
                  providerId={g.primary_provider_id}
                  hasArtwork={Boolean(g.cover_cache_path)}
                  artworkPath={g.cover_cache_path}
                  kind="cover"
                  fit="contain"
                />
              </div>
            );
          })}
        </div>

        <span className="pointer-events-none absolute right-2.5 top-2.5 z-30 inline-flex items-center gap-1 rounded-md border border-white/15 bg-[#090B10]/85 px-2 py-0.5 text-[10px] font-bold tabular-nums text-[#EEF2FA] backdrop-blur-md">
          <Layers className="h-2.5 w-2.5 text-[#4C82FF]" />
          {shelf.games_count} jogos
        </span>
      </div>

      {/* Info & Sub-series Chips */}
      <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
        <div>
          <p
            className="truncate text-sm font-extrabold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {shelf.name}
          </p>

          {shelf.sub_series.length >= 1 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {shelf.sub_series.slice(0, 3).map((sub) => (
                <span
                  key={sub.name}
                  className="rounded-md border border-[#2B354C] bg-[#0D1017]/90 px-1.5 py-0.5 text-[10px] font-medium text-[#CBD5E8]"
                >
                  {sub.name} · {sub.games.length}
                </span>
              ))}
              {shelf.sub_series.length > 3 && (
                <span className="rounded-md border border-[#2B354C] bg-[#0D1017]/90 px-1.5 py-0.5 text-[10px] text-[#6E7C99]">
                  +{shelf.sub_series.length - 3}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] tabular-nums">
            <span className="font-semibold text-[#CBD5E8]">
              {shelf.total_playtime_seconds > 0
                ? formatPlaytime(shelf.total_playtime_seconds)
                : 'Ainda não jogada'}
            </span>
            {shelf.completed_count > 0 ? (
              <span className="inline-flex items-center gap-1 font-semibold text-[#F5B749]">
                <Trophy className="h-3 w-3" />
                {shelf.completed_count}/{shelf.games_count}
              </span>
            ) : shelf.installed_count > 0 ? (
              <span className="inline-flex items-center gap-1 font-semibold text-[#2FD187]">
                <HardDrive className="h-3 w-3" />
                {shelf.installed_count} inst.
              </span>
            ) : null}
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1C2436]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#4C82FF] to-[#2FD187]"
              style={{
                width: `${Math.max(progressPct, shelf.completed_count > 0 ? 8 : 0)}%`,
              }}
            />
          </div>
        </div>
      </div>
    </button>
  );
}
