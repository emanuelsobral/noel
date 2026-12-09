import type { FranchiseShelf, GameCardSummary } from '../types/ipc';
import { buildShelfArtworkUrl } from './ipc';

export type FranchiseBackgroundChoice =
  | { kind: 'game'; gameId: string }
  | { kind: 'url'; url: string }
  | { kind: 'local'; key: string; rev: number };

const STORAGE_KEY = 'nexus.franchiseBackgrounds';
export const FRANCHISE_BG_EVENT = 'nexus:franchise-bg-change';

export function readFranchiseBackgrounds(): Record<string, FranchiseBackgroundChoice> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, FranchiseBackgroundChoice>;
    }
  } catch {
    // Ignore storage/parse errors
  }
  return {};
}

export function saveFranchiseBackground(
  shelfId: string,
  choice: FranchiseBackgroundChoice | null,
): Record<string, FranchiseBackgroundChoice> {
  const current = readFranchiseBackgrounds();
  if (choice === null) {
    delete current[shelfId];
  } else {
    current[shelfId] = choice;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    window.dispatchEvent(new Event(FRANCHISE_BG_EVENT));
  } catch {
    // Keep session state if storage is unavailable
  }
  return current;
}

export function resolveDefaultFranchiseGame(shelf: FranchiseShelf): GameCardSummary | null {
  const sorted = [...shelf.games].sort(
    (a, b) =>
      Number(Boolean(b.banner_cache_path)) - Number(Boolean(a.banner_cache_path)) ||
      Number(Boolean(b.cover_cache_path)) - Number(Boolean(a.cover_cache_path)) ||
      b.total_playtime_seconds - a.total_playtime_seconds,
  );
  return sorted[0] ?? null;
}

export function resolveFranchiseBackdrop(
  shelf: FranchiseShelf,
  overrides: Record<string, FranchiseBackgroundChoice>,
): { kind: 'game'; game: GameCardSummary } | { kind: 'url'; url: string } | null {
  const override = overrides[shelf.id];
  if (override?.kind === 'local' && override.key.trim()) {
    return { kind: 'url', url: buildShelfArtworkUrl(override.key, override.rev) };
  }
  if (override?.kind === 'url' && override.url.trim()) {
    return { kind: 'url', url: override.url };
  }
  if (override?.kind === 'game') {
    const matched = shelf.games.find((g) => g.id === override.gameId);
    if (matched && (matched.banner_cache_path || matched.cover_cache_path)) {
      return { kind: 'game', game: matched };
    }
  }
  const fallback = resolveDefaultFranchiseGame(shelf);
  if (fallback && (fallback.banner_cache_path || fallback.cover_cache_path)) {
    return { kind: 'game', game: fallback };
  }
  return null;
}
