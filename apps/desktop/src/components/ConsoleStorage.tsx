import { useVirtualizer } from '@tanstack/react-virtual';
import { HardDrive } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Loading, Notice } from '../components/Feedback';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import { formatBytes, providerDisplayName } from '../lib/format';
import { buildProviderSegments, formatDriveLabel } from '../lib/storage';
import type { StorageOverview } from '../types/ipc';
import { ControllerButton } from './ControllerButton';
import { GameArtwork } from './GameArtwork';

function driveName(root: string) {
  return root === 'OUTROS' ? 'Outras localizações' : formatDriveLabel(root);
}

export function ConsoleStorage({
  data,
  root,
  onRoot,
  loading,
  error,
  onRetry,
  onOpenGame,
  onPrevTab,
  onNextTab,
  onMenu,
  onBack,
  disabled,
}: {
  data?: StorageOverview;
  root: string | null;
  onRoot: (root: string | null) => void;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onOpenGame: (id: string) => void;
  onPrevTab: () => void;
  onNextTab: () => void;
  onMenu: () => void;
  onBack: () => void;
  disabled: boolean;
}) {
  const group = data?.volumes.find((v) => v.volume_root === root);
  const roots = [null, ...(data?.volumes.map((v) => v.volume_root) ?? [])];
  const selectedRoot = group?.volume_root ?? null;
  const key = selectedRoot ?? 'all';
  const list = useMemo(
    () =>
      [...(group?.games ?? data?.volumes.flatMap((v) => v.games) ?? [])].sort(
        (a, b) =>
          (b.size_bytes ?? 0) - (a.size_bytes ?? 0) ||
          a.canonical_title.localeCompare(b.canonical_title, 'pt-BR'),
      ),
    [data, group],
  );
  const total = group?.total_size_bytes ?? data?.total_size_bytes ?? 0;
  const pending = list.length - list.filter((g) => (g.size_bytes ?? 0) > 0).length;
  const segments = useMemo(() => buildProviderSegments(list, total), [list, total]);
  const [positions, setPositions] = useState<Record<string, string>>({});
  const selected = Math.max(
    0,
    list.findIndex((g) => g.installation_id === positions[key]),
  );
  const remember = (i: number) => {
    const entry = list[i];
    if (entry) setPositions((prev) => ({ ...prev, [key]: entry.installation_id }));
  };
  const open = (i: number) => {
    const entry = list[i];
    if (entry) {
      remember(i);
      onOpenGame(entry.game_id);
    }
  };
  const stepDrive = (d: number) =>
    onRoot(roots[(roots.indexOf(selectedRoot) + d + roots.length) % roots.length]);
  const viewport = useRef<HTMLDivElement>(null);
  const activeDrive = useRef<HTMLButtonElement>(null);
  const rows = useVirtualizer({
    count: list.length,
    getScrollElement: () => viewport.current,
    estimateSize: () => 72,
    overscan: 4,
  });
  useLayoutEffect(() => {
    if (list.length) rows.scrollToIndex(selected, { align: 'auto' });
  }, [selected, list, rows]);
  useLayoutEffect(() => {
    if (activeDrive.current?.dataset.root === key)
      activeDrive.current.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  }, [key]);
  useConsoleGamepad(
    {
      onLeft: () => stepDrive(-1),
      onRight: () => stepDrive(1),
      onPrevSubTab: () => stepDrive(-1),
      onNextSubTab: () => stepDrive(1),
      onUp: () => remember(Math.max(0, selected - 1)),
      onDown: () => remember(Math.min(list.length - 1, selected + 1)),
      onConfirm: () => (error ? onRetry() : open(selected)),
      onBack,
      onMenu,
      onPrevTab,
      onNextTab,
    },
    disabled,
  );
  if (loading) return <Loading>Carregando armazenamento…</Loading>;
  if (error || !data)
    return (
      <Notice tone="error" className="mx-10 my-3">
        Não foi possível carregar as unidades.{' '}
        <button type="button" className="console-button" onClick={onRetry}>
          <ControllerButton button="A" /> Tentar novamente
        </button>
      </Notice>
    );
  if (!data.volumes.length)
    return <p className="px-10 py-5">Nenhuma instalação registrada na biblioteca.</p>;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-10 pb-3">
      <nav aria-label="Unidades de armazenamento" className="flex shrink-0 items-center gap-3">
        <ControllerButton button="LT" />
        <div className="flex min-w-0 gap-2 overflow-x-auto px-1 py-2">
          {roots.map((value) => {
            const active = value === selectedRoot;
            return (
              <button
                type="button"
                key={value ?? 'all'}
                data-root={value ?? 'all'}
                ref={active ? activeDrive : undefined}
                aria-pressed={active}
                onClick={() => onRoot(value)}
                className={`console-button shrink-0 ${active ? 'console-selected' : ''}`}
              >
                {value ? driveName(value) : 'Todas as unidades'}
              </button>
            );
          })}
        </div>
        <ControllerButton button="RT" />
      </nav>
      <section aria-label="Resumo de armazenamento" className="storage-overview-panel">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm text-ink-secondary">
              <HardDrive size={18} />
              {group ? 'Unidade selecionada' : 'Biblioteca instalada'}
            </p>
            <h2 className="mt-1 truncate text-[clamp(1.4rem,2.6vw,2.75rem)] font-bold leading-tight">
              {group ? driveName(group.volume_root) : 'Todas as unidades'}
            </h2>
          </div>
          <div className="shrink-0 text-right">
            <strong className="block text-[clamp(1.4rem,2.6vw,2.75rem)] leading-tight tabular-nums">
              {total > 0 ? formatBytes(total) : '—'}
            </strong>
            <span className="text-sm text-ink-secondary">em instalações medidas</span>
          </div>
        </div>
        {segments.length > 0 && (
          <>
            <div
              aria-hidden="true"
              className="mt-3 flex h-3 overflow-hidden rounded-full bg-elevated"
            >
              {segments.map((s) => (
                <span key={s.providerId} style={{ width: `${s.pct}%`, background: s.color }} />
              ))}
            </div>
            <ul
              aria-label="Espaço medido por plataforma"
              className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm"
            >
              {segments.map((s) => (
                <li key={s.providerId} className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-full"
                    style={{ background: s.color }}
                  />
                  {providerDisplayName(s.providerId)}{' '}
                  <span className="tabular-nums text-ink-secondary">{formatBytes(s.bytes)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-bold">
          Instalações por tamanho{' '}
          <span className="ml-1 text-sm text-ink-secondary">{list.length}</span>
        </h3>
        {pending > 0 && (
          <span className="text-sm text-ink-secondary">{pending} sem tamanho informado</span>
        )}
      </div>
      <div ref={viewport} className="min-h-0 flex-1 overflow-y-auto">
        <ol
          aria-label="Instalações por tamanho"
          className="relative"
          style={{ height: rows.getTotalSize() }}
        >
          {rows.getVirtualItems().map((row) => {
            const g = list[row.index];
            const active = row.index === selected;
            const size = (g.size_bytes ?? 0) > 0 ? formatBytes(g.size_bytes) : 'Não informado';
            return (
              <li
                key={g.installation_id}
                aria-posinset={row.index + 1}
                aria-setsize={list.length}
                className="absolute inset-x-0 top-0 px-1 py-1"
                style={{ transform: `translateY(${row.start}px)` }}
              >
                <button
                  type="button"
                  data-console-focused={active}
                  aria-label={`${g.canonical_title}, ${driveName(g.volume_root)}, ${size}`}
                  onClick={() => open(row.index)}
                  className={`flex h-16 w-full items-center gap-4 rounded-xl border px-3 text-left ${active ? 'border-accent bg-elevated ring-2 ring-accent' : 'border-subtle-border bg-surface'}`}
                >
                  <span className="h-14 w-10 shrink-0 overflow-hidden rounded">
                    {g.cover_cache_path ? (
                      <GameArtwork
                        gameId={g.game_id}
                        title={g.canonical_title}
                        providerId={g.provider_id}
                        kind="cover"
                        hasArtwork
                        artworkPath={g.cover_cache_path}
                      />
                    ) : (
                      <HardDrive aria-hidden className="m-auto h-full text-ink-secondary" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate">{g.canonical_title}</strong>
                    <span
                      title={g.install_path}
                      className="block truncate text-sm text-ink-secondary"
                    >
                      {providerDisplayName(g.provider_id)} ·{' '}
                      {g.install_path || driveName(g.volume_root)}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums">{size}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
