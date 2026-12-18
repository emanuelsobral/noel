import type { GameCardSummary, RandomizerResult } from '../types/ipc';

function preference(game: GameCardSummary) {
  return Number(game.backlog_status === 'plan_to_play') * 2 + Number(game.is_favorite);
}

export function preferPlannedGames(draw: RandomizerResult): RandomizerResult {
  if (!draw.picked) return draw;
  const pool = [draw.picked, ...draw.runners_up];
  const picked = pool.reduce((best, candidate) =>
    preference(candidate) > preference(best) ? candidate : best,
  );
  return { ...draw, picked, runners_up: pool.filter((item) => item.id !== picked.id) };
}
