import type { FranchiseCatalogEntry } from '../types/ipc';

export const normalized = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .trim();

export const defaultFranchiseFilters = {
  search: '',
  view: 'all',
  provider: '',
  installed: '',
  progress: '',
  size: '',
  mapping: '',
  sort: 'relevance',
};

export function filterFranchises(
  catalog: FranchiseCatalogEntry[],
  filters: typeof defaultFranchiseFilters,
) {
  const search = normalized(filters.search);
  const result = catalog.filter((entry) => {
    const s = entry.shelf;
    const personalized = entry.is_custom || entry.has_overrides;
    if (filters.view === 'hidden' ? !entry.is_hidden : entry.is_hidden) return false;
    if (filters.view === 'personalized' && !personalized) return false;
    if (
      search &&
      ![s.name, ...s.games.map((g) => g.canonical_title)].some((name) =>
        normalized(name).includes(search),
      )
    )
      return false;
    if (
      filters.provider &&
      !s.games.some(
        (g) => g.provider_ids.includes(filters.provider) || g.system_name === filters.provider,
      )
    )
      return false;
    if (filters.installed === 'yes' && !s.installed_count) return false;
    if (filters.installed === 'no' && s.installed_count) return false;
    if (filters.installed === 'all' && (!s.games_count || s.installed_count !== s.games_count))
      return false;
    if (filters.progress === 'complete' && (!s.games_count || s.completed_count !== s.games_count))
      return false;
    if (
      filters.progress === 'partial' &&
      (!s.completed_count || s.completed_count === s.games_count)
    )
      return false;
    if (
      filters.progress === 'playing' &&
      !s.games.some((g) => g.backlog_status === 'playing' || g.backlog_status === 'replaying')
    )
      return false;
    if (filters.progress === 'paused' && !s.games.some((g) => g.backlog_status === 'paused'))
      return false;
    if (
      filters.progress === 'never' &&
      (!s.games_count || !s.games.every((g) => g.backlog_status === 'never_played'))
    )
      return false;
    if (filters.size === 'small' && s.games_count > 3) return false;
    if (filters.size === 'medium' && (s.games_count < 4 || s.games_count > 9)) return false;
    if (filters.size === 'large' && s.games_count < 10) return false;
    if (filters.mapping === 'auto' && personalized) return false;
    if (filters.mapping === 'edited' && (entry.is_custom || !entry.has_overrides)) return false;
    if (filters.mapping === 'custom' && !entry.is_custom) return false;
    return true;
  });
  const name = (a: FranchiseCatalogEntry, b: FranchiseCatalogEntry) =>
    a.shelf.name.localeCompare(b.shelf.name, 'pt-BR');
  switch (filters.sort) {
    case 'name':
      return result.sort(name);
    case 'desc':
      return result.sort((a, b) => name(b, a));
    case 'count':
      return result.sort((a, b) => b.shelf.games_count - a.shelf.games_count || name(a, b));
    case 'few':
      return result.sort((a, b) => a.shelf.games_count - b.shelf.games_count || name(a, b));
    case 'time':
      return result.sort(
        (a, b) => b.shelf.total_playtime_seconds - a.shelf.total_playtime_seconds || name(a, b),
      );
    case 'complete':
      return result.sort(
        (a, b) =>
          b.shelf.completed_count / (b.shelf.games_count || 1) -
            a.shelf.completed_count / (a.shelf.games_count || 1) || name(a, b),
      );
    default:
      return result;
  }
}
