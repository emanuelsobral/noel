import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ChevronDown,
  ChevronRight,
  FolderHeart,
  HardDrive,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { usePageScroll } from '../hooks/usePageScroll';

import { nexusApi } from '../lib/ipc';
import type { CollectionView, GameCardSummary } from '../types/ipc';
import { GameArtwork } from './GameArtwork';
import { GameDetailContent } from './GameDetailContent';

interface SteamSplitViewProps {
  games: GameCardSummary[];
  collections: CollectionView[];
  selectedGameId: string | null;
  onSelectGame: (gameId: string) => void;
  activeCollectionId: string | null;
  onSelectCollection: (collectionId: string | null) => void;
  onOpenNewCollection: () => void;
}

const ROW_HEIGHT = 42;

export function SteamSplitView({
  games,
  collections,
  selectedGameId,
  onSelectGame,
  activeCollectionId,
  onSelectCollection,
  onOpenNewCollection,
}: SteamSplitViewProps) {
  const queryClient = useQueryClient();
  const listContainerRef = usePageScroll<HTMLDivElement>('split-list');
  const [collectionsExpanded, setCollectionsExpanded] = useState(true);

  const activeGame =
    games.find((g) => g.id === selectedGameId) ?? (games.length > 0 ? games[0] : null);
  const activeGameId = activeGame?.id ?? null;

  useEffect(() => {
    if (activeGameId && activeGameId !== selectedGameId) {
      onSelectGame(activeGameId);
    }
  }, [activeGameId, selectedGameId, onSelectGame]);

  const deleteCollectionMutation = useMutation({
    mutationFn: (collectionId: string) => nexusApi.deleteCollection(collectionId),
    onSuccess: (_data, collectionId) => {
      if (activeCollectionId === collectionId) {
        onSelectCollection(null);
      }
      void queryClient.invalidateQueries({ queryKey: ['collections'] });
      void queryClient.invalidateQueries({ queryKey: ['home-personal-collections'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
    },
  });

  const rowVirtualizer = useVirtualizer({
    count: games.length,
    getScrollElement: () => listContainerRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (games.length === 0) return;
    const currentIndex = games.findIndex((g) => g.id === activeGameId);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.min(games.length - 1, currentIndex + 1);
      onSelectGame(games[next].id);
      rowVirtualizer.scrollToIndex(next, { align: 'auto' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = Math.max(0, currentIndex - 1);
      onSelectGame(games[prev].id);
      rowVirtualizer.scrollToIndex(prev, { align: 'auto' });
    }
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Steam-style Sidebar */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-subtle-border bg-canvas min-h-0">
        {/* Collections Quick Panel */}
        <div className="shrink-0 border-b border-subtle-border px-3 py-2.5">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCollectionsExpanded((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-secondary hover:text-ink-primary"
            >
              {collectionsExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
              Coleções ({collections.length})
            </button>
            <button
              type="button"
              onClick={onOpenNewCollection}
              title="Criar nova coleção manual ou dinâmica"
              className="rounded p-1 text-ink-secondary hover:bg-[#1B2233] hover:text-accent"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {collectionsExpanded && (
            <div className="mt-2 max-h-40 space-y-0.5 overflow-y-auto pr-0.5">
              <button
                type="button"
                onClick={() => onSelectCollection(null)}
                className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition ${
                  activeCollectionId === null
                    ? 'bg-[#1A2438] font-semibold text-ink-primary'
                    : 'text-ink-secondary hover:bg-[#141A26] hover:text-ink-primary'
                }`}
              >
                <span className="flex items-center gap-2 truncate">
                  <FolderHeart className="h-3.5 w-3.5 text-accent" />
                  Todos os jogos
                </span>
              </button>

              {collections.map((col) => {
                const active = activeCollectionId === col.id;
                return (
                  <div
                    key={col.id}
                    className={`group flex items-center justify-between rounded-md px-2 py-1 text-xs transition ${
                      active
                        ? 'bg-[#1A2438] font-semibold text-ink-primary'
                        : 'text-ink-secondary hover:bg-[#141A26] hover:text-ink-primary'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectCollection(active ? null : col.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: col.color }}
                      />
                      <span className="truncate">{col.name}</span>
                      {col.is_dynamic && <Sparkles className="h-3 w-3 shrink-0 text-[#2FD187]" />}
                    </button>
                    <div className="ml-1 flex shrink-0 items-center gap-1">
                      <span className="tabular-nums text-[10px] text-ink-secondary">
                        {col.game_count}
                      </span>
                      <button
                        type="button"
                        aria-label={`Excluir coleção ${col.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteCollectionMutation.mutate(col.id);
                        }}
                        className="rounded p-0.5 text-ink-secondary opacity-0 hover:text-[#F05D6C] group-hover:opacity-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Virtualized Steam Game List */}
        <div
          ref={listContainerRef}
          role="listbox"
          tabIndex={0}
          onKeyDown={handleKeyDown}
          aria-label="Lista lateral de jogos"
          className="min-h-0 flex-1 overflow-y-auto px-2 py-2 focus:outline-none"
        >
          <div className="relative w-full" style={{ height: `${rowVirtualizer.getTotalSize()}px` }}>
            {rowVirtualizer.getVirtualItems().map((vRow) => {
              const game = games[vRow.index];
              if (!game) return null;
              const isSelected = game.id === activeGameId;
              return (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => onSelectGame(game.id)}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${ROW_HEIGHT - 2}px`,
                    transform: `translateY(${vRow.start}px)`,
                  }}
                  className={`flex items-center gap-2.5 rounded-lg px-2 text-left transition ${
                    isSelected
                      ? 'bg-accent/22 text-white ring-1 ring-[#4C82FF]/50'
                      : 'hover:bg-[#151B28]'
                  }`}
                >
                  <div className="h-7 w-5 shrink-0 overflow-hidden rounded border border-subtle-border bg-elevated">
                    <GameArtwork
                      gameId={game.id}
                      title={game.canonical_title}
                      providerId={game.primary_provider_id}
                      hasArtwork={Boolean(game.cover_cache_path || game.icon_cache_path)}
                      artworkPath={game.cover_cache_path ?? game.icon_cache_path}
                      kind={game.cover_cache_path ? 'cover' : 'icon'}
                    />
                  </div>
                  <span
                    className={`min-w-0 flex-1 truncate text-xs ${
                      isSelected
                        ? 'font-semibold text-white'
                        : game.is_installed
                          ? 'font-medium text-[#E2E8F4]'
                          : 'text-ink-secondary'
                    }`}
                  >
                    {game.canonical_title}
                  </span>
                  {game.is_installed && game.volume_root && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-semibold text-[#2FD187]">
                      <HardDrive className="h-2.5 w-2.5" />
                      {game.volume_root.replace(/\\+$/, '')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Right Live Game Detail Pane */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {activeGameId ? (
          <GameDetailContent
            key={activeGameId}
            gameId={activeGameId}
            embedded
            onDeleted={() => {
              const next = games.find((g) => g.id !== activeGameId);
              if (next) onSelectGame(next.id);
            }}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-ink-secondary">
            Selecione um jogo na coluna à esquerda para ver seus detalhes.
          </div>
        )}
      </div>
    </div>
  );
}
