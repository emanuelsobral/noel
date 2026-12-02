import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Calculator, FolderOpen, HardDrive, Play, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { GameArtwork } from '../components/GameArtwork';
import { formatBytes, providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { StorageGameEntry } from '../types/ipc';

function formatDriveLabel(volumeRoot: string): string {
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

function buildProviderSegments(games: StorageGameEntry[], totalBytes: number) {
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

export function StoragePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setVolumeFilter = useUiStore((s) => s.setVolumeFilter);
  const resetFilters = useUiStore((s) => s.resetFilters);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);

  const [selectedVolume, setSelectedVolume] = useState<string | null>(null);

  const storageQuery = useQuery({
    queryKey: ['storage'],
    queryFn: () => nexusApi.getStorageOverview(),
  });

  const recalcMutation = useMutation({
    mutationFn: () => nexusApi.recalculateMissingSizes(),
    onSuccess: (updated) => {
      queryClient.setQueryData(['storage'], updated);
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const launchMutation = useMutation({
    mutationFn: (entry: StorageGameEntry) =>
      nexusApi.launchGame(entry.game_id, entry.installation_id),
    onSuccess: (ev) => {
      setLaunchStatus(ev);
    },
    onError: (err) => {
      setLaunchStatus({
        game_id: '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const openFolderMutation = useMutation({
    mutationFn: (entry: StorageGameEntry) =>
      nexusApi.openInstallationFolder(entry.game_id, entry.installation_id),
    onError: (err) => {
      setLaunchStatus({
        game_id: '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const overview = storageQuery.data;

  const visibleGames = useMemo(() => {
    if (!overview) return [];
    const list = selectedVolume
      ? (overview.volumes.find((v) => v.volume_root === selectedVolume)?.games ?? [])
      : overview.volumes.flatMap((v) => v.games);

    return [...list].sort((a, b) => {
      const sa = a.size_bytes ?? 0;
      const sb = b.size_bytes ?? 0;
      if (sb !== sa) return sb - sa;
      return a.canonical_title.localeCompare(b.canonical_title, 'pt-BR');
    });
  }, [overview, selectedVolume]);

  const missingSizeCount = useMemo(() => {
    if (!overview) return 0;
    return overview.volumes.reduce(
      (acc, v) => acc + Math.max(0, v.installed_count - v.known_size_count),
      0,
    );
  }, [overview]);

  const maxGameBytes = useMemo(
    () => visibleGames.reduce((max, g) => Math.max(max, g.size_bytes ?? 0), 0),
    [visibleGames],
  );

  const selectedGroup = useMemo(
    () => (selectedVolume ? overview?.volumes.find((v) => v.volume_root === selectedVolume) : null),
    [overview, selectedVolume],
  );

  const handleOpenInLibrary = (volumeRoot: string) => {
    resetFilters();
    setVolumeFilter(volumeRoot);
    navigate('/installed');
  };

  if (storageQuery.isLoading) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {['v1', 'v2', 'v3'].map((k) => (
            <div key={k} className="h-32 animate-pulse rounded-xl bg-[#11151E]" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B3D] pb-4">
          <div>
            <h1
              className="text-xl font-semibold tracking-tight text-[#EEF2FA]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Armazenamento por unidade
            </h1>
            <p className="mt-1 text-xs text-[#94A0B8]">
              Veja em qual disco cada jogo está instalado, quanto cada título ocupa em GB e filtre
              rapidamente por unidade.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {missingSizeCount > 0 && (
              <button
                type="button"
                disabled={recalcMutation.isPending}
                onClick={() => recalcMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#4C82FF]/50 bg-[#4C82FF]/15 px-3.5 py-2 text-xs font-medium text-[#CFE0FF] hover:bg-[#4C82FF]/25 disabled:opacity-50"
              >
                <Calculator className="h-3.5 w-3.5" />
                {recalcMutation.isPending
                  ? 'Calculando pastas...'
                  : `Calcular tamanho de ${missingSizeCount} ${missingSizeCount === 1 ? 'jogo' : 'jogos'}`}
              </button>
            )}

            <button
              type="button"
              onClick={() => void storageQuery.refetch()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-2 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${storageQuery.isFetching ? 'animate-spin' : ''}`}
              />
              Atualizar
            </button>
          </div>
        </div>

        {!overview || overview.volumes.length === 0 ? (
          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-8 text-center">
            <p className="text-sm font-semibold text-[#EEF2FA]">
              Nenhum jogo instalado localmente encontrado
            </p>
            <p className="mt-1 text-xs text-[#94A0B8]">
              Execute um rescan para detectar suas instalações Steam, Epic, GOG ou jogos manuais.
            </p>
          </div>
        ) : (
          <>
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <button
                type="button"
                onClick={() => setSelectedVolume(null)}
                className={`rounded-xl border p-5 text-left transition-colors ${
                  selectedVolume === null
                    ? 'border-[#4C82FF] bg-[#141C2E]'
                    : 'border-[#232B3D] bg-[#11151E] hover:border-[#3A4868]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
                    <HardDrive className="h-4 w-4 text-[#4C82FF]" />
                    Todas as unidades
                  </span>
                  <span className="rounded bg-[#4C82FF]/15 px-2 py-0.5 text-[11px] font-medium text-[#CFE0FF]">
                    {overview.volumes.length} {overview.volumes.length === 1 ? 'disco' : 'discos'}
                  </span>
                </div>
                <p className="tabular-nums mt-3 text-2xl font-bold text-[#EEF2FA]">
                  {formatBytes(overview.total_size_bytes)}
                </p>
                <p className="mt-1 text-xs text-[#94A0B8]">
                  {overview.total_installed_games}{' '}
                  {overview.total_installed_games === 1 ? 'jogo instalado' : 'jogos instalados'}
                </p>
              </button>

              {overview.volumes.map((vol) => {
                const isSelected = selectedVolume === vol.volume_root;
                const sharePct =
                  overview.total_size_bytes > 0
                    ? Math.round((vol.total_size_bytes / overview.total_size_bytes) * 100)
                    : 0;
                const driveLabel = formatDriveLabel(vol.volume_root);

                return (
                  <div
                    key={vol.volume_root}
                    className={`rounded-xl border p-5 transition-colors ${
                      isSelected
                        ? 'border-[#4C82FF] bg-[#141C2E]'
                        : 'border-[#232B3D] bg-[#11151E] hover:border-[#3A4868]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedVolume(isSelected ? null : vol.volume_root)}
                      className="block w-full text-left"
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
                          <HardDrive className="h-4 w-4 text-[#2FD187]" />
                          Unidade {driveLabel}
                        </span>
                        <span className="tabular-nums rounded bg-[#232B3D] px-2 py-0.5 text-[11px] font-medium text-[#CBD5E8]">
                          {sharePct}% dos jogos
                        </span>
                      </div>
                      <p className="tabular-nums mt-3 text-2xl font-bold text-[#EEF2FA]">
                        {vol.total_size_bytes > 0 ? formatBytes(vol.total_size_bytes) : '—'}
                      </p>
                      <p className="mt-1 text-xs text-[#94A0B8]">
                        {vol.installed_count}{' '}
                        {vol.installed_count === 1 ? 'jogo instalado' : 'jogos instalados'}
                      </p>
                      {(() => {
                        const segments = buildProviderSegments(vol.games, vol.total_size_bytes);
                        if (segments.length === 0) {
                          return (
                            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[#090B10]">
                              <div
                                className="h-full rounded-full bg-[#4C82FF]"
                                style={{ width: `${Math.max(4, sharePct)}%` }}
                              />
                            </div>
                          );
                        }
                        return (
                          <div className="mt-3 space-y-2">
                            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#090B10] p-[1px]">
                              {segments.map((seg) => (
                                <div
                                  key={seg.providerId}
                                  title={`${providerDisplayName(seg.providerId)}: ${formatBytes(seg.bytes)} (${Math.round(seg.pct)}%)`}
                                  className="h-full first:rounded-l-full last:rounded-r-full"
                                  style={{
                                    width: `${Math.max(2.5, seg.pct)}%`,
                                    backgroundColor: seg.color,
                                  }}
                                />
                              ))}
                            </div>
                            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-[#94A0B8]">
                              {segments.slice(0, 4).map((seg) => (
                                <span
                                  key={seg.providerId}
                                  className="inline-flex items-center gap-1"
                                >
                                  <span
                                    className="h-2 w-2 rounded-full"
                                    style={{ backgroundColor: seg.color }}
                                  />
                                  <span>{providerDisplayName(seg.providerId)}</span>
                                  <span className="tabular-nums text-[#6E7C99]">
                                    {formatBytes(seg.bytes)}
                                  </span>
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })()}
                    </button>

                    <div className="mt-3 flex justify-end border-t border-[#232B3D]/70 pt-2.5">
                      <button
                        type="button"
                        onClick={() => handleOpenInLibrary(vol.volume_root)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#94A0B8] hover:text-[#4C82FF]"
                      >
                        Abrir grade filtrada ({driveLabel})
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>

            <section className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B3D] pb-3.5">
                <div>
                  <h2 className="text-sm font-semibold text-[#EEF2FA]">
                    {selectedGroup
                      ? `Jogos na Unidade ${formatDriveLabel(selectedGroup.volume_root)} (${selectedGroup.installed_count})`
                      : `Todos os jogos instalados (${visibleGames.length})`}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#94A0B8]">
                    Ordenados do maior para o menor espaço ocupado em disco
                  </p>
                </div>
                {selectedGroup && (
                  <span className="tabular-nums text-xs font-semibold text-[#CFE0FF]">
                    Total na unidade: {formatBytes(selectedGroup.total_size_bytes)}
                  </span>
                )}
              </div>

              <div className="mt-3 divide-y divide-[#232B3D]/60">
                {visibleGames.map((entry) => {
                  const pct =
                    maxGameBytes > 0 && entry.size_bytes
                      ? Math.max(3, Math.round((entry.size_bytes / maxGameBytes) * 100))
                      : 0;
                  const driveLabel = formatDriveLabel(entry.volume_root);

                  return (
                    <div
                      key={entry.installation_id}
                      className="flex flex-wrap items-center justify-between gap-4 py-3"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3.5">
                        <button
                          type="button"
                          onClick={() => navigate(`/game/${entry.game_id}`)}
                          className="h-14 w-10 shrink-0 overflow-hidden rounded border border-[#232B3D] bg-[#141925]"
                          aria-label={`Abrir ${entry.canonical_title}`}
                        >
                          <GameArtwork
                            gameId={entry.game_id}
                            title={entry.canonical_title}
                            providerId={entry.provider_id}
                            hasArtwork={Boolean(entry.cover_cache_path)}
                            artworkPath={entry.cover_cache_path}
                            kind="cover"
                          />
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => navigate(`/game/${entry.game_id}`)}
                              className="truncate text-sm font-medium text-[#EEF2FA] hover:text-[#4C82FF]"
                            >
                              {entry.canonical_title}
                            </button>
                            <span className="inline-flex items-center gap-1 rounded border border-[#2FD187]/35 bg-[#2FD187]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#2FD187]">
                              <HardDrive className="h-2.5 w-2.5" />
                              {driveLabel}
                            </span>
                            <span className="rounded border border-[#232B3D] bg-[#0D1017] px-1.5 py-0.5 text-[10px] text-[#94A0B8]">
                              {providerDisplayName(entry.provider_id)}
                            </span>
                          </div>
                          <p
                            className="mt-0.5 truncate text-[11px] text-[#6E7C99]"
                            title={entry.install_path}
                          >
                            {entry.install_path}
                          </p>
                          <div className="mt-1.5 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-[#090B10]">
                            <div
                              className="h-full rounded-full bg-[#4C82FF]/80"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <span className="tabular-nums w-24 text-right text-sm font-semibold text-[#EEF2FA]">
                          {entry.size_bytes && entry.size_bytes > 0
                            ? formatBytes(entry.size_bytes)
                            : 'Não medido'}
                        </span>

                        <button
                          type="button"
                          onClick={() => openFolderMutation.mutate(entry)}
                          title="Abrir pasta no Windows Explorer"
                          aria-label={`Abrir pasta de ${entry.canonical_title}`}
                          className="rounded-lg border border-[#232B3D] bg-[#181E2B] p-2 text-[#94A0B8] hover:border-[#3A4868] hover:text-[#EEF2FA]"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => launchMutation.mutate(entry)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#4C82FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B71EE]"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          Jogar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
