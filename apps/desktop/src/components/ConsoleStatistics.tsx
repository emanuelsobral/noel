import { Play, Trophy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Loading, Notice } from '../components/Feedback';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import { formatDateTimePtBr, formatPlaytime, providerDisplayName } from '../lib/format';
import { navigationScroll } from '../lib/motion';
import type { DashboardSummary, GamerStatisticsOverview, TopPlayedGameItem } from '../types/ipc';
import { libraryNeighbor } from './ConsoleLibraryGrid';
import { ControllerButton } from './ControllerButton';
import { GameArtwork } from './GameArtwork';

const SECTIONS = ['Sua semana', 'Mais jogados', 'Plataformas e sessões', 'N.o.e.L Replay'];
const CHAPTERS = ['Seu protagonista', 'Jogos que marcaram', 'Suas sagas', 'Seu retrato'];

function Poster({ game }: { game: TopPlayedGameItem }) {
  return (
    <GameArtwork
      gameId={game.game_id}
      title={game.canonical_title}
      providerId={game.primary_provider_id}
      hasArtwork={Boolean(game.cover_cache_path)}
      artworkPath={game.cover_cache_path}
      kind="cover"
      fit="contain"
    />
  );
}

export function ConsoleStatistics({
  data,
  dashboard,
  loading,
  error,
  section,
  onSection,
  onOpenGame,
  onPrevTab,
  onNextTab,
  onMenu,
  onBack,
  onRetry,
  disabled,
}: {
  data?: GamerStatisticsOverview;
  dashboard?: DashboardSummary;
  loading: boolean;
  error: boolean;
  section: number;
  onSection: (index: number) => void;
  onOpenGame: (id: string) => void;
  onPrevTab: () => void;
  onNextTab: () => void;
  onMenu: () => void;
  onBack: () => void;
  onRetry: () => void;
  disabled: boolean;
}) {
  const [chapter, setChapter] = useState(0);
  const [weekIndex, setWeekIndex] = useState(0);
  const [rankIndex, setRankIndex] = useState(0);
  const [replayIndex, setReplayIndex] = useState(0);
  const content = useRef<HTMLDivElement>(null);
  const ranking = useRef<HTMLDivElement>(null);
  const top = data?.top_played_games ?? [];
  const weekly = data?.weekly_top_games ?? [];
  const selection =
    section === 0
      ? Math.min(weekIndex, weekly.length)
      : section === 1
        ? Math.min(rankIndex, Math.max(0, top.length - 1))
        : Math.min(replayIndex, Math.max(0, Math.min(5, top.length) - 1));
  const selectSection = onSection;
  const move = (delta: number, vertical = false) => {
    if (section === 1) {
      const columns = ranking.current
        ? getComputedStyle(ranking.current).gridTemplateColumns.split(' ').length
        : 1;
      const direction = vertical ? (delta < 0 ? 'up' : 'down') : delta < 0 ? 'left' : 'right';
      setRankIndex(libraryNeighbor(selection, top.length, columns, direction));
    } else if (section === 3) {
      if (vertical && chapter === 1)
        setReplayIndex(Math.max(0, Math.min(Math.min(top.length, 5) - 1, selection + delta)));
      else if (!vertical)
        setChapter((current) => Math.max(0, Math.min(CHAPTERS.length - 1, current + delta)));
      else content.current?.scrollBy({ top: delta * 180, behavior: navigationScroll() });
    } else if (section === 2)
      content.current?.scrollBy({ top: delta * 180, behavior: navigationScroll() });
    else setWeekIndex(Math.max(0, Math.min(weekly.length, selection + delta)));
  };
  useConsoleGamepad(
    {
      onLeft: () => move(-1),
      onRight: () => move(1),
      onUp: () => move(-1, true),
      onDown: () => move(1, true),
      onPrevTab,
      onNextTab,
      onMenu,
      onBack: () => (section === 3 ? onSection(0) : onBack()),
      onPrevSubTab: () => selectSection((section + 3) % 4),
      onNextSubTab: () => selectSection((section + 1) % 4),
      onConfirm: () => {
        if (error) return onRetry();
        if (!data) return;
        if (section === 0 && selection === 0) return selectSection(3);
        const game =
          section === 0
            ? weekly[selection - 1]
            : section === 1
              ? top[selection]
              : section === 3 && chapter < 2
                ? top[chapter === 0 ? 0 : selection]
                : undefined;
        if (game) onOpenGame(game.game_id);
      },
    },
    disabled,
  );
  useEffect(() => {
    if (loading) return;
    if (section === 2 || (section === 3 && chapter !== 1)) {
      content.current?.scrollTo({ top: 0 });
      return;
    }
    content.current
      ?.querySelector(`[data-stat-index="${selection}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }, [selection, section, chapter, loading]);
  const topGame = top[0];
  const sagas = [...(dashboard?.franchise_shelves ?? [])]
    .sort((a, b) => b.total_playtime_seconds - a.total_playtime_seconds)
    .slice(0, 4);
  return (
    <div className="flex min-h-0 flex-1 flex-col px-10 py-5">
      <nav aria-label="Estatísticas" className="mb-5 flex flex-wrap items-center gap-3">
        <span className="text-xs text-ink-secondary">
          <ControllerButton button="LT" />
        </span>
        {SECTIONS.map((label, index) => (
          <button
            key={label}
            type="button"
            aria-pressed={section === index}
            onClick={() => selectSection(index)}
            className={`console-button ${section === index ? 'console-selected' : ''}`}
          >
            {label}
          </button>
        ))}
        <span className="text-xs text-ink-secondary">
          <ControllerButton button="RT" />
        </span>
      </nav>
      {loading ? (
        <Loading>Carregando seu histórico…</Loading>
      ) : error || !data ? (
        <Notice tone="error">
          Não foi possível carregar as estatísticas.{' '}
          <button type="button" className="console-button" onClick={onRetry}>
            <ControllerButton button="A" /> Tentar novamente
          </button>
        </Notice>
      ) : (
        <div ref={content} className="min-h-0 flex-1 overflow-y-auto p-3">
          {section === 0 && (
            <div className="console-stat-layout">
              <div className="console-stat-intro">
                <p className="text-ink-secondary">Últimos 7 dias</p>
                <h2>Sua semana em jogo</h2>
                <p className="console-stat-number">
                  {formatPlaytime(data.weekly_total_seconds ?? 0)}
                </p>
                <p>{data.weekly_sessions_count ?? 0} sessões registradas no NEXUS</p>
                <button
                  type="button"
                  data-stat-index={0}
                  data-console-focused={selection === 0}
                  onClick={() => selectSection(3)}
                  className={`week-replay-entry ${selection === 0 ? 'console-selected' : ''}`}
                >
                  {topGame && (
                    <span className="week-replay-cover" aria-hidden>
                      <Poster game={topGame} />
                    </span>
                  )}
                  <span className="relative flex flex-col gap-2">
                    <strong className="text-2xl">N.o.e.L Replay</strong>
                    <span className="flex items-center gap-2 text-sm">
                      <Play size={15} /> Ver retrospectiva
                    </span>
                  </span>
                </button>
              </div>
              <div>
                <h3 className="mb-4 text-xl font-bold">Jogos da semana</h3>
                {!weekly.length && (
                  <p className="text-ink-secondary">
                    Nenhuma sessão registrada nos últimos 7 dias.
                  </p>
                )}
                {weekly.map((game, index) => (
                  <button
                    key={game.game_id}
                    type="button"
                    data-stat-index={index + 1}
                    data-console-focused={selection === index + 1}
                    onClick={() => {
                      setWeekIndex(index + 1);
                      onOpenGame(game.game_id);
                    }}
                    className={`console-stat-game ${selection === index + 1 ? 'console-selected' : ''}`}
                  >
                    <div className="aspect-[2/3] w-16 shrink-0 overflow-hidden rounded-lg">
                      <GameArtwork
                        gameId={game.game_id}
                        title={game.canonical_title}
                        providerId={game.primary_provider_id}
                        hasArtwork={Boolean(game.cover_cache_path)}
                        artworkPath={game.cover_cache_path}
                        kind="cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{game.canonical_title}</p>
                      <p className="text-sm text-ink-secondary">
                        {game.weekly_sessions_count
                          ? `${game.weekly_sessions_count} ${game.weekly_sessions_count === 1 ? 'sessão' : 'sessões'}`
                          : 'Atividade recente'}
                      </p>
                      {game.weekly_playtime_seconds > 0 && (data.weekly_total_seconds ?? 0) > 0 && (
                        <div
                          aria-hidden="true"
                          className="mt-2 h-1.5 overflow-hidden rounded-full bg-elevated"
                        >
                          <div
                            className="h-full rounded-full bg-accent"
                            style={{
                              width: `${Math.min(100, (100 * game.weekly_playtime_seconds) / (data.weekly_total_seconds ?? 1))}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                    {game.weekly_playtime_seconds > 0 && (
                      <strong>{formatPlaytime(game.weekly_playtime_seconds)}</strong>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
          {section === 1 && (
            <>
              <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-3xl font-bold">Mais jogados</h2>
                <p className="text-ink-secondary">Tempo total registrado</p>
              </div>
              <div ref={ranking} className="grid grid-cols-2 gap-4 md:grid-cols-5">
                {top.map((game, index) => (
                  <button
                    key={game.game_id}
                    type="button"
                    data-stat-index={index}
                    data-console-focused={selection === index}
                    onClick={() => {
                      setRankIndex(index);
                      onOpenGame(game.game_id);
                    }}
                    className={`console-ranking ${selection === index ? 'console-selected' : ''}`}
                  >
                    <div className="aspect-[2/3] overflow-hidden rounded-xl">
                      <Poster game={game} />
                    </div>
                    <p className="mt-3 truncate font-bold">
                      {index + 1}. {game.canonical_title}
                    </p>
                    <p className="text-accent">{formatPlaytime(game.total_playtime_seconds)}</p>
                  </button>
                ))}
                {!top.length && <p>Ainda não há tempo de jogo registrado.</p>}
              </div>
            </>
          )}
          {section === 2 && (
            <div className="console-stat-layout">
              <div>
                <h2 className="mb-6 text-2xl font-bold">Onde você joga</h2>
                {!data.platform_breakdown.length && <p>Nenhuma plataforma registrada.</p>}
                {data.platform_breakdown.map((platform) => (
                  <div key={platform.provider_id} className="mb-6">
                    <div className="mb-2 flex justify-between gap-3">
                      <strong>{providerDisplayName(platform.provider_id)}</strong>
                      <span>{formatPlaytime(platform.playtime_seconds)}</span>
                    </div>
                    <div className="h-3 overflow-hidden rounded-full bg-elevated">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{
                          width: `${data.total_playtime_seconds > 0 ? Math.min(100, (platform.playtime_seconds / data.total_playtime_seconds) * 100) : 0}%`,
                        }}
                      />
                    </div>
                    <p className="mt-1 text-sm text-ink-secondary">
                      {platform.games_count} jogos · {platform.installed_count} instalados
                    </p>
                  </div>
                ))}
              </div>
              <div>
                <h2 className="mb-6 text-2xl font-bold">Últimas sessões</h2>
                {data.recent_sessions.map((session) => (
                  <div key={session.id} className="mb-4 border-b border-subtle-border pb-4">
                    <p className="font-bold">{session.game_title}</p>
                    <p className="mt-1 text-sm text-ink-secondary">
                      {formatDateTimePtBr(session.started_at)} ·{' '}
                      {formatPlaytime(session.duration_seconds)}
                    </p>
                  </div>
                ))}
                {!data.recent_sessions.length && <p>Nenhuma sessão registrada.</p>}
              </div>
            </div>
          )}
          {section === 3 && (
            <div className="console-replay">
              <header className="mb-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2>N.o.e.L Replay</h2>
                  <p className="text-ink-secondary">← → Capítulos · Todo o histórico registrado</p>
                </div>
                <nav className="replay-chapters" aria-label="Capítulos do Replay">
                  {CHAPTERS.map((label, index) => (
                    <button
                      type="button"
                      key={label}
                      aria-current={chapter === index ? 'step' : undefined}
                      onClick={() => setChapter(index)}
                    >
                      {label}
                    </button>
                  ))}
                </nav>
              </header>
              <div key={chapter} className="console-replay-chapter">
                {chapter === 0 &&
                  (topGame ? (
                    <div className="console-replay-hero replay-stage">
                      <div>
                        <p className="flex items-center gap-2 text-accent">
                          <Trophy size={18} /> Seu jogo mais jogado
                        </p>
                        <h2>{topGame.canonical_title}</h2>
                        <p className="console-stat-number">
                          {formatPlaytime(topGame.total_playtime_seconds)}
                        </p>
                        <p className="max-w-lg text-lg text-ink-secondary">
                          {providerDisplayName(topGame.primary_provider_id)}
                        </p>
                        <button
                          type="button"
                          className="console-button console-selected mt-6"
                          onClick={() => onOpenGame(topGame.game_id)}
                        >
                          Abrir jogo <ControllerButton button="A" />
                        </button>
                      </div>
                      <div className="console-replay-poster">
                        <Poster game={topGame} />
                      </div>
                    </div>
                  ) : (
                    <p>Jogue para começar seu Replay.</p>
                  ))}
                {chapter === 1 && (
                  <>
                    <h2>Jogos que marcaram sua trajetória</h2>
                    <div className="mt-4 grid gap-2">
                      {top.slice(0, 5).map((game, index) => (
                        <button
                          key={game.game_id}
                          type="button"
                          data-stat-index={index}
                          data-console-focused={selection === index}
                          className={`replay-rank-row ${selection === index ? 'console-selected' : ''}`}
                          onClick={() => {
                            setReplayIndex(index);
                            onOpenGame(game.game_id);
                          }}
                        >
                          <strong className="text-xl text-accent">{index + 1}</strong>
                          <span className="h-16 w-11 overflow-hidden rounded">
                            <Poster game={game} />
                          </span>
                          <span className="min-w-0 flex-1 font-bold">{game.canonical_title}</span>
                          <span className="tabular-nums">
                            {formatPlaytime(game.total_playtime_seconds)}
                          </span>
                        </button>
                      ))}
                      {!top.length && <p>Ainda não há tempo de jogo registrado.</p>}
                    </div>
                  </>
                )}
                {chapter === 2 && (
                  <>
                    <h2>Universos que você explorou</h2>
                    <div className="mt-6 grid grid-cols-2 gap-6">
                      {sagas.map((saga) => (
                        <div
                          key={saga.id}
                          className="flex items-center gap-5 rounded-2xl bg-surface p-5"
                        >
                          <div className="flex -space-x-5">
                            {saga.games.slice(0, 3).map((game) => (
                              <div
                                key={game.id}
                                className="aspect-[2/3] w-20 overflow-hidden rounded-lg border-2 border-surface"
                              >
                                <GameArtwork
                                  gameId={game.id}
                                  title={game.canonical_title}
                                  providerId={game.primary_provider_id}
                                  hasArtwork={Boolean(game.cover_cache_path)}
                                  artworkPath={game.cover_cache_path}
                                  kind="cover"
                                />
                              </div>
                            ))}
                          </div>
                          <div>
                            <h3 className="text-lg font-bold">{saga.name}</h3>
                            <p className="text-accent">
                              {formatPlaytime(saga.total_playtime_seconds)}
                            </p>
                            <p className="text-sm text-ink-secondary">
                              {saga.completed_count} de {saga.games_count} finalizados
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                    {!sagas.length && (
                      <p className="mt-6">Nenhuma franquia identificada na biblioteca.</p>
                    )}
                  </>
                )}
                {chapter === 3 && (
                  <div className="console-replay-hero">
                    <div>
                      <p className="text-accent">Seu retrato</p>
                      <h2>
                        {!data.played_games_count
                          ? 'Seu histórico começa aqui'
                          : data.perfect_games_count >= 15
                            ? 'Caçador de conquistas'
                            : 'Explorador de mundos'}
                      </h2>
                      <p className="mt-5 max-w-xl text-xl text-ink-secondary">
                        {data.played_games_count} jogos jogados de {data.total_owned_games} na
                        biblioteca.
                      </p>
                      <p className="console-stat-number">
                        {formatPlaytime(data.total_playtime_seconds)}
                      </p>
                      <p>
                        {data.completed_games_count} finalizados · {data.perfect_games_count} com
                        100% das conquistas
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {top.slice(0, 4).map((game) => (
                        <div
                          key={game.game_id}
                          className="aspect-[2/3] w-28 overflow-hidden rounded-xl"
                        >
                          <Poster game={game} />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
