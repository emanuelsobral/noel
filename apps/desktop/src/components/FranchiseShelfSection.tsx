import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  HardDrive,
  Layers,
  Play,
  Trophy,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { BACKLOG_LABELS, formatPlaytime, providerDisplayName } from '../lib/format';
import type { BacklogStatus, FranchiseShelf, GameCardSummary } from '../types/ipc';
import { GameArtwork } from './GameArtwork';

interface FranchiseShelfSectionProps {
  shelves: FranchiseShelf[];
  onQuickLaunch: (game: GameCardSummary) => void;
}

const STATUS_BADGE_STYLES: Record<BacklogStatus, string> = {
  completed_100: 'border-[#F5B749]/60 bg-[#1B1508]/90 text-[#F5B749]',
  completed: 'border-[#2FD187]/50 bg-[#0F231A]/90 text-[#2FD187]',
  playing: 'border-[#4C82FF]/60 bg-[#111C33]/90 text-[#CFE0FF]',
  replaying: 'border-[#38BDF8]/50 bg-[#0D1F2B]/90 text-[#BAE6FD]',
  paused: 'border-[#FB923C]/50 bg-[#24160D]/90 text-[#FDBA74]',
  plan_to_play: 'border-[#A855F7]/50 bg-[#1F122B]/90 text-[#E9D5FF]',
  dropped: 'border-[#F05D6C]/50 bg-[#261217]/90 text-[#F7A3AC]',
  never_played: 'border-[#2B354C] bg-[#0D1017]/90 text-[#94A0B8]',
};

export function FranchiseShelfSection({ shelves, onQuickLaunch }: FranchiseShelfSectionProps) {
  const navigate = useNavigate();
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSubSeries, setSelectedSubSeries] = useState<string>('__primary__');
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const activeShelf = shelves.find((s) => s.id === selectedId) ?? null;

  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    const update = () => {
      setCanLeft(el.scrollLeft > 4);
      setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);

  if (shelves.length === 0) return null;

  const scrollRow = (dir: -1 | 1) => {
    const el = rowRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(360, el.clientWidth * 0.78), behavior: 'smooth' });
  };

  const handleToggleShelf = (shelf: FranchiseShelf) => {
    if (selectedId === shelf.id) {
      setSelectedId(null);
      return;
    }
    setSelectedId(shelf.id);
    if (shelf.sub_series.length >= 2) {
      setSelectedSubSeries(shelf.sub_series[0].name);
    } else {
      setSelectedSubSeries('__all__');
    }
  };

  const visibleDrawerGames: GameCardSummary[] = (() => {
    if (!activeShelf) return [];
    if (activeShelf.sub_series.length < 2 || selectedSubSeries === '__all__') {
      return activeShelf.games;
    }
    const found = activeShelf.sub_series.find((sub) => sub.name === selectedSubSeries);
    return found ? found.games : activeShelf.games;
  })();

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#4C82FF]" />
            <h2
              className="text-base font-bold tracking-tight text-[#EEF2FA]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Suas Franquias e Sagas
            </h2>
            <span className="rounded-full border border-[#232B3D] bg-[#11151E] px-2 py-0.5 text-[10px] font-medium tabular-nums text-[#94A0B8]">
              {shelves.length} {shelves.length === 1 ? 'franquia' : 'franquias'}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#6E7C99]">
            Clique em uma franquia para abrir suas sub-séries e continuações em ordem cronológica.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Rolar franquias para a esquerda"
            disabled={!canLeft}
            onClick={() => scrollRow(-1)}
            className="rounded-lg border border-[#232B3D] bg-[#11151E] p-1.5 text-[#CBD5E8] transition hover:border-[#4C82FF] disabled:opacity-30"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Rolar franquias para a direita"
            disabled={!canRight}
            onClick={() => scrollRow(1)}
            className="rounded-lg border border-[#232B3D] bg-[#11151E] p-1.5 text-[#CBD5E8] transition hover:border-[#4C82FF] disabled:opacity-30"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Horizontal Row of Franchise Cards */}
      <div
        ref={rowRef}
        className="-mx-1 -mt-1 flex gap-4 overflow-x-auto px-1 pb-3 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {shelves.map((shelf) => {
          const isOpen = selectedId === shelf.id;
          // Pick up to 3 covers (prioritizing games that actually have cached covers + playtime)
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
            shelf.games_count > 0
              ? Math.round((shelf.completed_count / shelf.games_count) * 100)
              : 0;

          return (
            <button
              key={shelf.id}
              type="button"
              aria-expanded={isOpen}
              onClick={() => handleToggleShelf(shelf)}
              className={`group relative flex w-64 shrink-0 flex-col overflow-hidden rounded-2xl border text-left transition duration-200 ${
                isOpen
                  ? 'border-[#4C82FF] bg-[#131C30] shadow-lg shadow-[#4C82FF]/15'
                  : 'border-[#232B3D] bg-[#11151E] hover:-translate-y-0.5 hover:border-[#3A4A6B]'
              }`}
            >
              {/* Fan / Mosaic of up to 3 covers */}
              <div className="relative flex h-36 w-full items-center justify-center overflow-hidden bg-[#0A0D14] px-3 pt-3">
                {leadCover?.cover_cache_path && (
                  <div className="pointer-events-none absolute -inset-4 scale-110 opacity-30 blur-2xl">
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
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#11151E] via-transparent to-transparent" />

                <div className="relative z-10 flex items-end justify-center">
                  {coverGames[1] && (
                    <div className="-mr-5 mb-1 aspect-[2/3] w-16 -rotate-6 overflow-hidden rounded-md border border-[#2A344B] bg-[#0D1017] opacity-85 shadow-lg transition-transform duration-200 group-hover:-rotate-8">
                      <GameArtwork
                        gameId={coverGames[1].id}
                        title={coverGames[1].canonical_title}
                        providerId={coverGames[1].primary_provider_id}
                        hasArtwork={Boolean(coverGames[1].cover_cache_path)}
                        artworkPath={coverGames[1].cover_cache_path}
                        kind="cover"
                        fit="contain"
                      />
                    </div>
                  )}

                  {leadCover && (
                    <div className="relative z-20 aspect-[2/3] w-20 overflow-hidden rounded-lg border border-[#3B4B6B] bg-[#0D1017] shadow-2xl transition-transform duration-200 group-hover:scale-105">
                      <GameArtwork
                        gameId={leadCover.id}
                        title={leadCover.canonical_title}
                        providerId={leadCover.primary_provider_id}
                        hasArtwork={Boolean(leadCover.cover_cache_path)}
                        artworkPath={leadCover.cover_cache_path}
                        kind="cover"
                        fit="contain"
                      />
                    </div>
                  )}

                  {coverGames[2] && (
                    <div className="-ml-5 mb-1 aspect-[2/3] w-16 rotate-6 overflow-hidden rounded-md border border-[#2A344B] bg-[#0D1017] opacity-85 shadow-lg transition-transform duration-200 group-hover:rotate-8">
                      <GameArtwork
                        gameId={coverGames[2].id}
                        title={coverGames[2].canonical_title}
                        providerId={coverGames[2].primary_provider_id}
                        hasArtwork={Boolean(coverGames[2].cover_cache_path)}
                        artworkPath={coverGames[2].cover_cache_path}
                        kind="cover"
                        fit="contain"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Franchise Info Body */}
              <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="truncate text-sm font-bold text-[#EEF2FA] group-hover:text-[#7AA2FF]">
                      {shelf.name}
                    </h3>
                    <span className="shrink-0 rounded bg-[#181E2B] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#CBD5E8]">
                      {shelf.games_count} jogos
                    </span>
                  </div>

                  {/* Sub-series chips shown together on the main card */}
                  {shelf.sub_series.length >= 2 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {shelf.sub_series.slice(0, 3).map((sub) => (
                        <span
                          key={sub.name}
                          className="rounded border border-[#2B354C] bg-[#0D1017] px-1.5 py-0.5 text-[10px] text-[#94A0B8]"
                        >
                          {sub.name} · {sub.games.length}
                        </span>
                      ))}
                      {shelf.sub_series.length > 3 && (
                        <span className="rounded border border-[#2B354C] bg-[#0D1017] px-1.5 py-0.5 text-[10px] text-[#6E7C99]">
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
                      <span className="inline-flex items-center gap-1 font-medium text-[#F5B749]">
                        <Trophy className="h-3 w-3" />
                        {shelf.completed_count}/{shelf.games_count}
                      </span>
                    ) : shelf.installed_count > 0 ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[#2FD187]">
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
        })}
      </div>

      {/* Expandable Saga Drawer right below the row */}
      {activeShelf && (
        <div className="rounded-2xl border border-[#4C82FF]/45 bg-gradient-to-b from-[#131B2D] to-[#0E131D] p-5 shadow-2xl">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#232B3D] pb-3.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-[#4C82FF]/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#CFE0FF]">
                  Franquia
                </span>
                <h3
                  className="text-lg font-bold text-[#EEF2FA]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {activeShelf.name}
                </h3>
                <span className="text-xs tabular-nums text-[#94A0B8]">
                  · {activeShelf.games_count} jogos
                  {activeShelf.total_playtime_seconds > 0
                    ? ` · ${formatPlaytime(activeShelf.total_playtime_seconds)} totais`
                    : ''}
                  {activeShelf.completed_count > 0
                    ? ` · ${activeShelf.completed_count} concluído(s)`
                    : ''}
                </span>
              </div>

              {/* Sub-series selector pills when franchise has >= 2 sub-series */}
              {activeShelf.sub_series.length >= 2 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] font-medium text-[#6E7C99]">Sub-séries:</span>
                  {activeShelf.sub_series.map((sub) => {
                    const active = selectedSubSeries === sub.name;
                    return (
                      <button
                        key={sub.name}
                        type="button"
                        onClick={() => setSelectedSubSeries(sub.name)}
                        className={`rounded-lg border px-3 py-1 text-xs font-medium transition ${
                          active
                            ? 'border-[#4C82FF] bg-[#4C82FF]/20 text-[#EEF2FA]'
                            : 'border-[#232B3D] bg-[#0D1017] text-[#94A0B8] hover:border-[#3A4868] hover:text-white'
                        }`}
                      >
                        {sub.name}{' '}
                        <span className="ml-1 tabular-nums text-[10px] opacity-75">
                          ({sub.games.length})
                        </span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setSelectedSubSeries('__all__')}
                    className={`rounded-lg border px-3 py-1 text-xs font-medium transition ${
                      selectedSubSeries === '__all__'
                        ? 'border-[#4C82FF] bg-[#4C82FF]/20 text-[#EEF2FA]'
                        : 'border-[#232B3D] bg-[#0D1017] text-[#94A0B8] hover:border-[#3A4868] hover:text-white'
                    }`}
                  >
                    Todos{' '}
                    <span className="ml-1 tabular-nums text-[10px] opacity-75">
                      ({activeShelf.games_count})
                    </span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSelectedId(null)}
              aria-label="Fechar detalhes da franquia"
              className="inline-flex items-center gap-1 rounded-lg border border-[#232B3D] bg-[#0D1017] px-2.5 py-1.5 text-xs text-[#94A0B8] hover:border-[#4C82FF] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
              Fechar
            </button>
          </div>

          {/* Chronological / Sequential Timeline of Games */}
          <div className="mt-3 flex items-stretch gap-2.5 overflow-x-auto pb-2 pt-1">
            {visibleDrawerGames.map((game, idx) => {
              const statusCls = STATUS_BADGE_STYLES[game.backlog_status];
              const drive = game.volume_root ? game.volume_root.replace(/\\+$/, '') : null;

              return (
                <div key={game.id} className="flex shrink-0 items-center gap-2.5">
                  <div className="group flex w-40 flex-col overflow-hidden rounded-xl border border-[#232B3D] bg-[#0D1017] transition hover:border-[#4C82FF]/80">
                    <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#0A0D14]">
                      {game.cover_cache_path && (
                        <div className="pointer-events-none absolute -inset-2 scale-110 opacity-35 blur-lg">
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
                      <button
                        type="button"
                        onClick={() => navigate(`/game/${game.id}`)}
                        className="relative z-10 block h-full w-full"
                        aria-label={`Abrir detalhes de ${game.canonical_title}`}
                      >
                        <GameArtwork
                          gameId={game.id}
                          title={game.canonical_title}
                          providerId={game.primary_provider_id}
                          hasArtwork={Boolean(game.cover_cache_path)}
                          artworkPath={game.cover_cache_path}
                          kind="cover"
                          fit="contain"
                          className="transition-transform duration-200 group-hover:scale-[1.03]"
                        />
                      </button>

                      <span
                        className={`pointer-events-none absolute left-2 top-2 z-20 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold backdrop-blur-md ${statusCls}`}
                      >
                        {game.backlog_status === 'completed_100' && (
                          <Trophy className="h-2.5 w-2.5" />
                        )}
                        {BACKLOG_LABELS[game.backlog_status]}
                      </span>

                      {game.release_year != null && (
                        <span className="pointer-events-none absolute right-2 top-2 z-20 rounded border border-[#232B3D] bg-[#090B10]/85 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#EEF2FA] backdrop-blur-md">
                          {game.release_year}
                        </span>
                      )}

                      {game.is_installed && drive && (
                        <span className="pointer-events-none absolute bottom-2 left-2 z-20 inline-flex items-center gap-1 rounded border border-[#2FD187]/40 bg-[#090B10]/85 px-1.5 py-0.5 text-[10px] font-semibold text-[#2FD187] backdrop-blur-xs">
                          <HardDrive className="h-2.5 w-2.5" />
                          {drive}
                        </span>
                      )}

                      {game.is_installed && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickLaunch(game);
                          }}
                          className="absolute bottom-2 right-2 z-20 inline-flex items-center gap-1 rounded-md bg-[#2FD187] px-2 py-1 text-[10px] font-bold text-[#07130D] opacity-0 shadow transition-opacity hover:bg-[#25BA76] group-hover:opacity-100"
                        >
                          <Play className="h-2.5 w-2.5 fill-current" />
                          Jogar
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate(`/game/${game.id}`)}
                      className="flex flex-1 flex-col justify-between gap-1.5 p-2.5 text-left"
                    >
                      <p
                        title={game.canonical_title}
                        className="line-clamp-2 text-xs font-semibold leading-snug text-[#EEF2FA] group-hover:text-[#7AA2FF]"
                      >
                        {game.canonical_title}
                      </p>
                      <div className="flex items-center justify-between gap-1 text-[10px] text-[#6E7C99]">
                        <span className="truncate">
                          {providerDisplayName(game.primary_provider_id)}
                        </span>
                        {game.total_playtime_seconds > 0 && (
                          <span className="shrink-0 font-semibold tabular-nums text-[#CBD5E8]">
                            {formatPlaytime(game.total_playtime_seconds)}
                          </span>
                        )}
                      </div>
                    </button>
                  </div>

                  {idx < visibleDrawerGames.length - 1 && (
                    <ArrowRight className="h-4 w-4 shrink-0 text-[#3B4A6B]" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
