import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Calculator,
  FolderOpen,
  HardDrive,
  Play,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { GameArtwork } from '../components/GameArtwork';
import { formatBytes, providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { buildProviderSegments, formatDriveLabel } from '../lib/storage';
import { useUiStore } from '../store/uiStore';
import type { StorageGameEntry } from '../types/ipc';

export function StoragePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setVolumeFilter = useUiStore((s) => s.setVolumeFilter);
  const resetFilters = useUiStore((s) => s.resetFilters);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);

  const [selectedVolume, setSelectedVolume] = useState<string | null>(null);
  const [sortByName, setSortByName] = useState(false);
  const [search, setSearch] = useState('');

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
    onSuccess: (ev) => setLaunchStatus(ev),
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

  const activeVolumeObj = useMemo(
    () => (selectedVolume ? overview?.volumes.find((v) => v.volume_root === selectedVolume) : null),
    [overview, selectedVolume],
  );

  const volumeGames = useMemo(() => {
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

  const visibleGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = sortByName
      ? [...volumeGames].sort((a, b) => a.canonical_title.localeCompare(b.canonical_title, 'pt-BR'))
      : volumeGames;
    if (!q) return sorted;
    return sorted.filter(
      (g) =>
        g.canonical_title.toLowerCase().includes(q) ||
        providerDisplayName(g.provider_id).toLowerCase().includes(q) ||
        g.install_path.toLowerCase().includes(q),
    );
  }, [volumeGames, search, sortByName]);

  const totalSelectedBytes = useMemo(
    () => volumeGames.reduce((sum, g) => sum + (g.size_bytes ?? 0), 0),
    [volumeGames],
  );
  const segments = useMemo(
    () => buildProviderSegments(volumeGames, totalSelectedBytes),
    [volumeGames, totalSelectedBytes],
  );
  const unknownSizeCount = useMemo(
    () => volumeGames.filter((g) => g.size_bytes == null || g.size_bytes <= 0).length,
    [volumeGames],
  );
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

  if (storageQuery.isLoading) {
    return (
      <div
        role="status"
        aria-label="Carregando armazenamento"
        className="min-h-0 flex-1 overflow-y-auto bg-canvas p-6"
      >
        <div className="mx-auto w-full max-w-[1920px] space-y-5">
          <div className="h-14 noel-skeleton rounded-2xl bg-surface" />
          <div className="h-44 noel-skeleton rounded-3xl bg-surface" />
          <div className="h-72 noel-skeleton rounded-3xl bg-surface" />
        </div>
      </div>
    );
  }

  return (
    <div className="utility-screen min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-canvas p-6 text-ink-primary">
      <div className="mx-auto w-full max-w-[1920px] space-y-6 pb-8">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-subtle-border pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <HardDrive className="h-5 w-5 text-accent" />
              <h1
                className="text-2xl font-extrabold tracking-tight text-ink-primary"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Armazenamento
              </h1>
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              Espaço medido nas instalações por unidade e plataforma — inclui jogos e softwares
              instalados.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {missingSizeCount > 0 && (
              <button
                type="button"
                disabled={recalcMutation.isPending}
                onClick={() => recalcMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-accent/45 bg-accent/15 px-3.5 py-2 text-xs font-semibold text-ink-primary transition hover:bg-accent/25 disabled:opacity-50"
              >
                <Calculator className="h-3.5 w-3.5 text-accent" />
                {recalcMutation.isPending
                  ? 'Calculando tamanhos…'
                  : `Calcular ${missingSizeCount} tamanhos pendentes`}
              </button>
            )}
            <button
              type="button"
              disabled={storageQuery.isFetching}
              onClick={() => void storageQuery.refetch()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-elevated px-3.5 py-2 text-xs font-semibold text-ink-primary transition hover:border-accent"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${storageQuery.isFetching ? 'motion-safe:animate-spin' : ''}`}
              />
              Atualizar
            </button>
          </div>
        </div>

        {/* Drive Selector Tabs (Big Picture style) */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedVolume(null)}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
              selectedVolume === null
                ? 'border-accent action-accent shadow-sm'
                : 'border-subtle-border bg-surface text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
            }`}
          >
            <HardDrive className="h-3.5 w-3.5" />
            Todas as unidades ({overview?.total_installed_games ?? 0})
          </button>

          {(overview?.volumes ?? []).map((vol) => {
            const active = selectedVolume === vol.volume_root;
            return (
              <button
                key={vol.volume_root}
                type="button"
                onClick={() => setSelectedVolume(vol.volume_root)}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition ${
                  active
                    ? 'border-accent action-accent shadow-sm'
                    : 'border-subtle-border bg-surface text-ink-secondary hover:border-accent/60 hover:text-ink-primary'
                }`}
              >
                <HardDrive className="h-3.5 w-3.5" />
                <span>{formatDriveLabel(vol.volume_root)}</span>
                <span className="opacity-80 tabular-nums">
                  · {formatBytes(vol.total_size_bytes)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Full-Width Selected Drive Hero Panel */}
        <section className="rounded-3xl border border-subtle-border bg-surface p-6 shadow-xl">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                {activeVolumeObj
                  ? formatDriveLabel(activeVolumeObj.volume_root)
                  : 'Todas as unidades'}
              </p>
              <div className="mt-1 flex items-baseline gap-3">
                <h2
                  className="text-3xl font-extrabold tabular-nums text-ink-primary"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {formatBytes(totalSelectedBytes)}
                </h2>
                <span className="text-xs text-ink-secondary">
                  em {volumeGames.length} instalações
                  {unknownSizeCount > 0 ? ` (${unknownSizeCount} sem tamanho informado)` : ''}
                </span>
              </div>
            </div>

            {activeVolumeObj && (
              <button
                type="button"
                onClick={() => {
                  resetFilters();
                  setVolumeFilter(activeVolumeObj.volume_root);
                  navigate('/installed');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-elevated px-3.5 py-2 text-xs font-semibold text-ink-primary hover:border-accent"
              >
                Ver unidade na Biblioteca
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Segmented Platform Bar */}
          {segments.length > 0 && (
            <div className="mt-5 space-y-3">
              <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-canvas p-0.5">
                {segments.map((seg) => (
                  <div
                    key={seg.providerId}
                    title={`${providerDisplayName(seg.providerId)}: ${formatBytes(seg.bytes)}`}
                    style={{
                      width: `${Math.max(2, seg.pct)}%`,
                      backgroundColor: seg.color,
                    }}
                    className="h-full first:rounded-l-full last:rounded-r-full"
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                {segments.map((seg) => (
                  <div key={seg.providerId} className="inline-flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="font-semibold text-ink-primary">
                      {providerDisplayName(seg.providerId)}
                    </span>
                    <span className="tabular-nums text-ink-secondary">
                      {formatBytes(seg.bytes)} ({Math.round(seg.pct)}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Installations List Below */}
        <section className="space-y-3 rounded-3xl border border-subtle-border bg-surface p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-ink-primary">
              Instalações ({visibleGames.length})
            </h2>
            <select
              aria-label="Ordenar instalações"
              value={sortByName ? 'name' : 'size'}
              onChange={(e) => setSortByName(e.target.value === 'name')}
              className="ml-auto rounded-lg border border-subtle-border bg-canvas p-2 text-sm"
            >
              <option value="size">Maior tamanho</option>
              <option value="name">Nome (A–Z)</option>
            </select>
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-secondary" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Filtrar instalações"
                placeholder="Jogo, loja ou caminho…"
                className="w-full rounded-xl border border-subtle-border bg-canvas py-1.5 pl-8 pr-3 text-xs text-ink-primary focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          {visibleGames.length === 0 ? (
            <p className="rounded-2xl border border-subtle-border bg-canvas/60 p-6 text-center text-sm text-ink-secondary">
              Nenhuma instalação encontrada nesta unidade.
            </p>
          ) : (
            <div className="space-y-2">
              {visibleGames.map((entry) => {
                const barPct =
                  entry.size_bytes && maxGameBytes > 0
                    ? Math.max(3, Math.round((entry.size_bytes / maxGameBytes) * 100))
                    : 0;
                return (
                  <div
                    key={entry.installation_id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-subtle-border bg-canvas/70 p-3 transition hover:border-accent/60 hover:bg-elevated"
                  >
                    <button
                      type="button"
                      onClick={() => navigate(`/game/${entry.game_id}`)}
                      className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                    >
                      <div className="h-14 w-10 shrink-0 overflow-hidden rounded-lg border border-subtle-border bg-surface">
                        <GameArtwork
                          gameId={entry.game_id}
                          title={entry.canonical_title}
                          providerId={entry.provider_id}
                          hasArtwork={Boolean(entry.cover_cache_path)}
                          artworkPath={entry.cover_cache_path}
                          kind="cover"
                          fit="poster"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-bold text-ink-primary">
                            {entry.canonical_title}
                          </p>
                          <span className="rounded-md border border-subtle-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-ink-secondary">
                            {providerDisplayName(entry.provider_id)}
                          </span>
                          {entry.volume_root && (
                            <span className="rounded-md border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              {formatDriveLabel(entry.volume_root)}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-ink-secondary/80">
                          {entry.install_path}
                        </p>
                        {barPct > 0 && (
                          <div className="mt-1.5 h-1.5 max-w-md overflow-hidden rounded-full bg-surface">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="min-w-[84px] text-right text-xs font-extrabold tabular-nums text-ink-primary">
                        {entry.size_bytes && entry.size_bytes > 0
                          ? formatBytes(entry.size_bytes)
                          : 'Não informado'}
                      </span>
                      <button
                        type="button"
                        onClick={() => openFolderMutation.mutate(entry)}
                        title="Abrir pasta de instalação"
                        className="rounded-xl border border-subtle-border bg-surface p-2 text-ink-secondary hover:border-accent hover:text-ink-primary"
                      >
                        <FolderOpen className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={launchMutation.isPending}
                        onClick={() => launchMutation.mutate(entry)}
                        className="inline-flex items-center gap-1.5 rounded-xl action-accent px-3 py-1.5 text-xs font-bold transition"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Jogar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
