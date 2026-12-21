import {
  ChevronLeft,
  ChevronRight,
  HardDrive,
  ImagePlus,
  Layers,
  Play,
  Trophy,
  X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { BACKLOG_LABELS, formatPlaytime, providerDisplayName } from '../lib/format';
import { readFranchiseBackgrounds, resolveFranchiseBackdrop } from '../lib/franchiseBackground';
import { navigationScroll } from '../lib/motion';
import { categories, ordered, timeline, tones } from '../lib/sagaTimeline';
import type { BacklogStatus, FranchiseShelf, GameCardSummary } from '../types/ipc';
import { ConsoleFranchiseMosaicCard, FranchiseArt } from './ConsoleCards';
import { ConsoleFranchiseBgModal } from './ConsoleFranchiseBgModal';
import { GameArtwork } from './GameArtwork';

interface FranchiseShelfSectionProps {
  shelves: FranchiseShelf[];
  detailShelf?: FranchiseShelf;
  totalCount?: number;
  onShowAll?: () => void;
  onCloseDetail?: () => void;
  onManage?: (id: string) => void;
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

let last: {
  key: string;
  id: string;
  filter: number;
  emu: boolean;
  sort: string;
  left: number;
  row: number;
  game: string;
} | null = null;
export function FranchiseShelfSection({
  shelves,
  onQuickLaunch,
  detailShelf,
  totalCount = shelves.length,
  onShowAll,
  onCloseDetail,
  onManage,
}: FranchiseShelfSectionProps) {
  const navigate = useNavigate();
  const rowRef = useRef<HTMLDivElement | null>(null);
  const location = useLocation();
  const saved = last?.key === location.key ? last : null;
  const [selectedId, setSelectedId] = useState<string | null>(saved?.id ?? null);
  const [filter, setFilter] = useState(saved?.filter ?? 0);
  const [emu, setEmu] = useState(saved?.emu ?? false);
  const [sort, setSort] = useState(saved?.sort ?? 'year');
  const strip = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const [bgModalShelf, setBgModalShelf] = useState<FranchiseShelf | null>(null);
  const [bgOverrides, setBgOverrides] = useState(readFranchiseBackgrounds);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const activeShelf = detailShelf ?? shelves.find((s) => s.id === selectedId) ?? null;

  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;
    const update = () => {
      setCanLeft(el.scrollLeft > 4);
      setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro?.disconnect();
    };
  }, []);

  useLayoutEffect(() => {
    if (!strip.current) return;
    if (saved && !restored.current && activeShelf?.id === saved.id) {
      restored.current = true;
      strip.current.scrollLeft = saved.left;
      if (rowRef.current) rowRef.current.scrollLeft = saved.row;
      const target = Array.from(
        strip.current.querySelectorAll<HTMLButtonElement>('[data-entry]'),
      ).find((c) => c.dataset.entry === saved.game);
      target?.focus({ preventScroll: true });
      // The parent restores the Home scroll position in its own layout effect.
      requestAnimationFrame(() => {
        if (!target?.isConnected || document.activeElement !== target) return;
        const drawer = target.closest('[data-saga-drawer]');
        const viewport = drawer?.closest('.theme-page');
        const heading = drawer?.querySelector('h3');
        if (viewport && heading) {
          const top = heading.getBoundingClientRect().top;
          const bottom = target.getBoundingClientRect().bottom;
          if (bottom - top + 32 <= viewport.clientHeight) {
            viewport.scrollTop += top - viewport.getBoundingClientRect().top - 16;
            return;
          }
        }
        target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      });
    } else if (!saved || restored.current) {
      strip.current.scrollLeft = 0;
    }
  }, [activeShelf?.id, saved]);
  if (shelves.length === 0 && !onShowAll && !detailShelf) return null;

  const scrollRow = (dir: -1 | 1) => {
    const el = rowRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(360, el.clientWidth * 0.78), behavior: navigationScroll() });
  };

  const handleToggleShelf = (shelf: FranchiseShelf) => {
    if (selectedId === shelf.id) {
      setSelectedId(null);
      return;
    }
    setSelectedId(shelf.id);
    setFilter(0);
    setEmu(false);
  };
  const data = activeShelf ? timeline(activeShelf) : null;
  const eligible = data?.filters[filter]?.items ?? data?.entries ?? [];
  const visible = ordered(
    eligible.filter((e) => !emu || e.emulated),
    sort,
  );
  const open = (game: GameCardSummary) => {
    if (activeShelf)
      last = {
        key: location.key,
        id: activeShelf.id,
        filter,
        emu,
        sort,
        left: strip.current?.scrollLeft ?? 0,
        row: rowRef.current?.scrollLeft ?? 0,
        game: game.id,
      };
    navigate(`/game/${game.id}`);
  };
  const move = (direction: number) => {
    const cards = Array.from(
      strip.current?.querySelectorAll<HTMLButtonElement>('[data-entry]') ?? [],
    );
    const pos =
      document.activeElement instanceof HTMLButtonElement
        ? cards.indexOf(document.activeElement)
        : -1;
    const start = cards.findIndex(
      (c) =>
        c.getBoundingClientRect().left >= (strip.current?.getBoundingClientRect().left ?? 0) - 1,
    );
    const card =
      cards[Math.max(0, Math.min(cards.length - 1, (pos < 0 ? start : pos) + direction))];
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: navigationScroll(),
    });
  };
  return (
    <section className="space-y-4">
      {!detailShelf && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#4C82FF]" />
                <h2
                  className="type-section text-[#EEF2FA]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Suas franquias
                </h2>
                <span className="rounded-full border border-[#232B3D] bg-[#11151E] px-2 py-0.5 type-meta font-medium tabular-nums text-[#94A0B8]">
                  {totalCount} {totalCount === 1 ? 'franquia' : 'franquias'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {onShowAll && (
                <button
                  type="button"
                  onClick={onShowAll}
                  className="rounded-xl border border-subtle-border bg-surface px-3 py-2 text-sm hover:border-accent"
                >
                  Mostrar todas <ChevronRight className="inline h-4 w-4" />
                </button>
              )}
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
        </>
      )}
      {/* Expandable Saga Drawer right below the row */}
      {activeShelf && (
        <div data-saga-drawer="" className="rounded-3xl border border-subtle-border bg-canvas p-6">
          <div className="relative isolate -mx-6 -mt-6 flex min-h-40 flex-wrap items-end justify-between gap-3 overflow-hidden rounded-t-3xl p-6">
            <div aria-hidden className="absolute inset-0 -z-10">
              <FranchiseArt
                shelf={activeShelf}
                backdrop={resolveFranchiseBackdrop(activeShelf, bgOverrides)}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/60 to-transparent" />
            </div>
            <div>
              <h3 className="text-3xl font-bold mb-2">{activeShelf.name}</h3>
              <span className="text-sm text-ink-secondary">
                {data?.entries.length} jogos · {activeShelf.completed_count} concluídos ·{' '}
                {formatPlaytime(activeShelf.total_playtime_seconds)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {onManage && (
                <button
                  type="button"
                  className="rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs hover:border-accent"
                  onClick={() => onManage(activeShelf.id)}
                >
                  Gerenciar
                </button>
              )}
              <button
                type="button"
                onClick={() => setBgModalShelf(activeShelf)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink-primary hover:border-accent"
              >
                <ImagePlus className="h-3.5 w-3.5 text-accent" />
                Alterar banner
              </button>
              <button
                type="button"
                onClick={() => (onCloseDetail ? onCloseDetail() : setSelectedId(null))}
                aria-label="Fechar detalhes da franquia"
                className="inline-flex items-center gap-1 rounded-xl border border-subtle-border bg-canvas px-3 py-1.5 text-xs text-ink-secondary hover:border-accent hover:text-ink-primary"
              >
                <X className="h-3.5 w-3.5" />
                Fechar
              </button>
            </div>
          </div>

          <div className="my-5 flex flex-wrap gap-2">
            {data?.filters.map(({ label, items }, i) => {
              const count = items.filter((e) => !emu || e.emulated).length;
              return (
                <button
                  key={label}
                  type="button"
                  className="saga-filter"
                  aria-pressed={filter === i}
                  disabled={!count && filter !== i}
                  onClick={() => setFilter(i)}
                >
                  <span style={{ color: tones[i] ?? tones[0] }}>●</span>
                  {label}
                  <span className="saga-count">{count}</span>
                </button>
              );
            })}
            <button
              type="button"
              className="saga-filter ml-auto"
              aria-pressed={emu}
              disabled={!emu && !eligible.some((e) => e.emulated)}
              onClick={() => setEmu(!emu)}
            >
              Emuladores{' '}
              <span className="saga-count">{eligible.filter((e) => e.emulated).length}</span>
            </button>
          </div>
          <div className="flex items-center gap-2 mb-4">
            <h4 className="mr-auto font-bold text-lg">Linha do tempo</h4>
            <select
              aria-label="Ordenar linha do tempo"
              className="bg-canvas text-xs p-2 rounded-lg"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="year">Por lançamento</option>
              <option value="title">Por nome</option>
              <option value="time">Mais jogados</option>
            </select>
            {[-1, 1].map((d) => (
              <button
                key={d}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                aria-label={d < 0 ? 'Jogo anterior' : 'Próximo jogo'}
                className="rounded-full border border-subtle-border p-1 hover:border-accent"
                onClick={() => move(d)}
              >
                {d < 0 ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
              </button>
            ))}
          </div>
          <div
            key={[filter, emu, sort].join('-')}
            ref={strip}
            className="flex overflow-x-auto pb-3"
          >
            {visible.map(({ game, category, year, emulated }) => {
              const statusCls = STATUS_BADGE_STYLES[game.backlog_status];
              const drive = game.volume_root ? game.volume_root.replace(/\\+$/, '') : null;

              return (
                <div key={game.id} className="group shrink-0 w-1/6 min-w-40 text-center">
                  <div style={{ color: tones[category] }} className="saga-year">
                    {year ?? 'Sem data'}
                  </div>
                  <div className="mx-[7%]">
                    <div className="saga-poster relative aspect-[2/3] w-full rounded-xl overflow-hidden bg-surface">
                      <button
                        type="button"
                        data-entry={game.id}
                        onKeyDown={(event) => {
                          if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                            event.preventDefault();
                            move(event.key === 'ArrowRight' ? 1 : -1);
                          }
                        }}
                        onClick={() => open(game)}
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
                          fit="poster"
                        />
                      </button>

                      <div className="pointer-events-none absolute inset-x-2 top-2 z-20 flex items-start justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 type-meta font-semibold backdrop-blur-md ${statusCls}`}
                        >
                          {game.backlog_status === 'completed_100' && (
                            <Trophy className="h-2.5 w-2.5 shrink-0" />
                          )}
                          <span>{BACKLOG_LABELS[game.backlog_status]}</span>
                        </span>
                      </div>

                      {game.is_installed && drive && (
                        <span className="pointer-events-none absolute bottom-2 left-2 z-20 inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-canvas/85 px-2 py-0.5 type-meta font-semibold text-emerald-300 backdrop-blur-xs">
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
                          className="absolute bottom-2 right-2 z-20 inline-flex items-center gap-1 rounded-lg bg-emerald-400 px-2.5 py-1 type-meta font-bold text-[#07130D] opacity-0 shadow transition-opacity hover:brightness-110 group-hover:opacity-100 group-focus-within:opacity-100"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          Jogar
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => open(game)}
                      className="w-full pt-3 text-center"
                    >
                      <p
                        title={game.canonical_title}
                        className="line-clamp-2 text-sm font-bold leading-snug text-ink-primary group-hover:text-accent"
                      >
                        {game.canonical_title}
                      </p>
                      <div className="text-xs mt-1" style={{ color: tones[category] }}>
                        {categories[category]} ·{' '}
                        {game.system_name || providerDisplayName(game.primary_provider_id)}
                        {emulated ? ' (Emulador)' : ''}
                        {(game.disc_count ?? 0) > 1 ? ` · ${game.disc_count} discos` : ''}
                      </div>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {bgModalShelf && (
        <ConsoleFranchiseBgModal
          desktop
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
