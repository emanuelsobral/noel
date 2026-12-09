import type { StorageGameEntry } from '../types/ipc';

export function formatDriveLabel(volumeRoot: string): string {
  return volumeRoot.replace(/\\+$/, '');
}

const PROVIDER_STORAGE_COLORS: Record<string, string> = {
  steam: '#4C82FF',
  battlenet: '#38BDF8',
  epic: '#A855F7',
  xbox: '#2FD187',
  gog: '#C084FC',
  ea: '#F97316',
  ubisoft: '#6366F1',
  rockstar: '#F5B749',
  riot: '#F05D6C',
  amazon: '#FBBF24',
  classics: '#EC4899',
  recomps: '#14B8A6',
  gamewave: '#22D3EE',
  hytale: '#34D399',
  horizon: '#84CC16',
  hydra: '#FB7185',
  manual: '#94A3B8',
};

function providerColor(providerId: string): string {
  return PROVIDER_STORAGE_COLORS[providerId] ?? '#64748B';
}

export function buildProviderSegments(games: StorageGameEntry[], totalBytes: number) {
  if (totalBytes <= 0) return [];
  const byProvider = new Map<string, number>();
  for (const g of games) {
    const bytes = g.size_bytes ?? 0;
    if (bytes <= 0) continue;
    byProvider.set(g.provider_id, (byProvider.get(g.provider_id) ?? 0) + bytes);
  }
  return Array.from(byProvider.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([providerId, bytes]) => ({
      providerId,
      bytes,
      pct: (bytes / totalBytes) * 100,
      color: providerColor(providerId),
    }));
}
