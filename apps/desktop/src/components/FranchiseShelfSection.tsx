import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  HardDrive,
  ImagePlus,
  Layers,
  Play,
  Trophy,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { BACKLOG_LABELS, formatPlaytime, providerDisplayName } from '../lib/format';
import { readFranchiseBackgrounds } from '../lib/franchiseBackground';
import type { BacklogStatus, FranchiseShelf, GameCardSummary } from '../types/ipc';
import { ConsoleFranchiseMosaicCard } from './ConsoleCards';
import { ConsoleFranchiseBgModal } from './ConsoleFranchiseBgModal';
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
  const [bgModalShelf, setBgModalShelf] = useState<FranchiseShelf | null>(null);
  const [bgOverrides, setBgOverrides] = useState(readFranchiseBackgrounds);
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
            className="rounded-xl border border-subtle-border bg-surface p-2 text-ink-primary transition hover:border-accent disabled:opacity-30"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Rolar franquias para a direita"
            disabled={!canRight}
            onClick={() => scrollRow(1)}
            className="rounded-xl border border-subtle-border bg-surface p-2 text-ink-primary transition hover:border-accent disabled:opacity-30"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Horizontal Row of Big Picture Collector's Saga Boxes */}
      <div
        ref={rowRef}
        className="-mx-2 flex gap-5 overflow-x-auto px-2 pb-4 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {shelves.map((shelf) => (
          <ConsoleFranchiseMosaicCard
            key={shelf.id}
            shelf={shelf}
            focused={selectedId === shelf.id}
            onSelect={() => handleToggleShelf(shelf)}
          />
        ))}
      </div>

      {/* Expandable Saga Drawer right below the row */}
      {activeShelf && (
        <div className="rounded-3xl border border-accent/45 bg-gradient-to-b from-elevated to-surface p-6 shadow-2xl">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-subtle-border pb-3.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg bg-accent/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ink-primary">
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
                        className={`rounded-xl border px-3 py-1 text-xs font-medium transition ${
                          active
                            ? 'border-accent bg-accent/20 text-ink-primary'
                            : 'border-subtle-border bg-canvas text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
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
                    className={`rounded-xl border px-3 py-1 text-xs font-medium transition ${
                      selectedSubSeries === '__all__'
                        ? 'border-accent bg-accent/20 text-ink-primary'
                        : 'border-subtle-border bg-canvas text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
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

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBgModalShelf(activeShelf)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink-primary hover:border-accent"
              >
                <ImagePlus className="h-3.5 w-3.5 text-accent" />
                Personalizar fundo
              </button>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="Fechar detalhes da franquia"
                className="inline-flex items-center gap-1 rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs text-ink-secondary hover:border-accent hover:text-ink-primary"
              >
                <X className="h-3.5 w-3.5" />
                Fechar
              </button>
            </div>
          </div>

          {/* Chronological / Sequential Timeline of Games */}
          <div className="mt-4 flex items-stretch gap-3.5 overflow-x-auto pb-3 pt-1">
            {visibleDrawerGames.map((game, idx) => {
              const statusCls = STATUS_BADGE_STYLES[game.backlog_status];
              const drive = game.volume_root ? game.volume_root.replace(/\\+$/, '') : null;

              return (
                <div key={game.id} className="flex shrink-0 items-center gap-3.5">
                  <div className="group flex w-56 flex-col overflow-hidden rounded-2xl border border-subtle-border bg-canvas transition hover:border-accent/80 hover:shadow-xl">
                    <div className="relative aspect-[2/3] w-full overflow-hidden bg-surface">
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

                      <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-start justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md ${statusCls}`}
                        >
                          {game.backlog_status === 'completed_100' && (
                            <Trophy className="h-2.5 w-2.5 shrink-0" />
                          )}
                          <span>{BACKLOG_LABELS[game.backlog_status]}</span>
                        </span>

                        {game.release_year != null && (
                          <span className="shrink-0 rounded-md border border-subtle-border bg-canvas/85 px-2 py-0.5 text-[10px] font-bold tabular-nums text-ink-primary backdrop-blur-md">
                            {game.release_year}
                          </span>
                        )}
                      </div>

                      {game.is_installed && drive && (
                        <span className="pointer-events-none absolute bottom-2 left-2 z-20 inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-canvas/85 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 backdrop-blur-xs">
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
                          className="absolute bottom-2 right-2 z-20 inline-flex items-center gap-1 rounded-lg bg-emerald-400 px-2.5 py-1 text-[11px] font-bold text-[#07130D] opacity-0 shadow transition-opacity hover:brightness-110 group-hover:opacity-100"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          Jogar
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => navigate(`/game/${game.id}`)}
                      className="flex flex-1 flex-col justify-between gap-1.5 p-3 text-left"
                    >
                      <p
                        title={game.canonical_title}
                        className="line-clamp-2 text-xs font-bold leading-snug text-ink-primary group-hover:text-accent"
                      >
                        {game.canonical_title}
                      </p>
                      <div className="flex items-center justify-between gap-1 text-[11px] text-ink-secondary">
                        <span className="truncate">
                          {providerDisplayName(game.primary_provider_id)}
                        </span>
                        {game.total_playtime_seconds > 0 && (
                          <span className="shrink-0 font-semibold tabular-nums text-ink-primary/85">
                            {formatPlaytime(game.total_playtime_seconds)}
                          </span>
                        )}
                      </div>
                    </button>
                  </div>

                  {idx < visibleDrawerGames.length - 1 && (
                    <ArrowRight className="h-4 w-4 shrink-0 text-ink-secondary/60" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {bgModalShelf && (
        <ConsoleFranchiseBgModal
          shelf={bgModalShelf}
          currentChoice={bgOverrides[bgModalShelf.id]}
          onSelect={(choice) => {
            setBgOverrides((prev) => {
              const next = { ...prev };
              if (choice === null) delete next[bgModalShelf.id];
              else next[bgModalShelf.id] = choice;
              return next;
            });
          }}
          onClose={() => setBgModalShelf(null)}
        />
      )}
    </section>
  );
}
