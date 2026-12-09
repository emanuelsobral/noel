import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ConsoleStatistics } from '../components/ConsoleStatistics';
import type { GamerStatisticsOverview } from '../types/ipc';

const stats: GamerStatisticsOverview = {
  top_played_games: ['Primeiro', 'Segundo'].map((name, index) => ({
    game_id: name,
    canonical_title: name,
    primary_provider_id: 'steam',
    total_playtime_seconds: 7200 / (index + 1),
    nexus_tracked_seconds: 0,
    official_playtime_seconds: 0,
    cover_cache_path: null,
  })),
  weekly_top_games: [],
  total_owned_games: 2,
  installed_games: 0,
  perfect_games_count: 0,
  completed_games_count: 0,
  played_games_count: 2,
  total_playtime_seconds: 10800,
  nexus_tracked_seconds: 0,
  total_sessions_count: 0,
  unlocked_achievements: 0,
  total_achievements: 0,
  platform_breakdown: [],
  backlog_breakdown: [],
  recent_sessions: [],
  active_session: null,
};
beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollTo = vi.fn();
});
function Page({ open }: { open: (id: string) => void }) {
  const [section, setSection] = useState(0);
  return (
    <ConsoleStatistics
      data={stats}
      section={section}
      onSection={setSection}
      onOpenGame={open}
      disabled={false}
      loading={false}
      error={false}
      onPrevTab={vi.fn()}
      onNextTab={vi.fn()}
      onBack={vi.fn()}
      onMenu={vi.fn()}
      onRetry={vi.fn()}
    />
  );
}
it('enters Replay from the week, opens the chosen runner-up and never opens an unrelated game from a saga', () => {
  const open = vi.fn();
  render(<Page open={open} />);
  const key = (key: string) => fireEvent.keyDown(window, { key });
  key('Enter');
  expect(screen.getByRole('heading', { name: 'Primeiro' })).toBeVisible();
  key('ArrowRight');
  key('ArrowDown');
  key('Enter');
  expect(open).toHaveBeenCalledWith('Segundo');
  key('ArrowRight');
  key('Enter');
  expect(open).toHaveBeenCalledTimes(1);
  key('Escape');
  expect(screen.getByRole('heading', { name: 'Sua semana em jogo' })).toBeVisible();
});
