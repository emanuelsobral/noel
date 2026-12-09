import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, GitMerge, Layers, Loader2, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatPlaytime, providerDisplayName } from '../lib/format';
import { isTauriRuntime, nexusApi } from '../lib/ipc';
import type { GameCardSummary } from '../types/ipc';
import { GameArtwork } from './GameArtwork';

export function ManualGameMerger() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [targetGame, setTargetGame] = useState<GameCardSummary | null>(null);
  const [sourceGames, setSourceGames] = useState<GameCardSummary[]>([]);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const searchQuery = useQuery({
    queryKey: ['manual-merge-search', debouncedSearch],
    enabled: isTauriRuntime() && debouncedSearch.length >= 2,
    staleTime: 10_000,
    queryFn: () =>
      nexusApi.listGames({
        search: debouncedSearch,
        provider_id: null,
        installed_only: false,
        favorites_only: false,
        include_hidden: true,
        backlog_status: null,
        volume_root: null,
        sort: 'title_asc',
      }),
  });

  const mergeMutation = useMutation({
    mutationFn: async () => {
      if (!targetGame || sourceGames.length === 0) {
        throw new Error('Selecione um jogo principal e ao menos um duplicado para agrupar.');
      }
      for (const src of sourceGames) {
        await nexusApi.mergeGames(targetGame.id, src.id);
      }
      return { targetTitle: targetGame.canonical_title, count: sourceGames.length };
    },
    onSuccess: ({ targetTitle, count }) => {
      setFeedback({
        kind: 'ok',
        text: `${count} ${count === 1 ? 'jogo agrupado' : 'jogos agrupados'} em "${targetTitle}". Todas as lojas, instalações e sessões foram preservadas (reversível na página do jogo).`,
      });
      setSourceGames([]);
      setTargetGame(null);
      void queryClient.invalidateQueries({ queryKey: ['manual-merge-search'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['achievements-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['gamer-statistics'] });
      void queryClient.invalidateQueries({ queryKey: ['storage'] });
    },
    onError: (err) => {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    },
  });

  const results = searchQuery.data ?? [];

  const selectAsTarget = (game: GameCardSummary) => {
    setFeedback(null);
    setSourceGames((prev) => prev.filter((g) => g.id !== game.id));
    setTargetGame((cur) => (cur?.id === game.id ? null : game));
  };

  const toggleAsSource = (game: GameCardSummary) => {
    setFeedback(null);
    if (targetGame?.id === game.id) {
      setTargetGame(null);
    }
    setSourceGames((prev) =>
      prev.some((g) => g.id === game.id) ? prev.filter((g) => g.id !== game.id) : [...prev, game],
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
            <GitMerge className="h-4 w-4 text-accent" />
            Agrupar jogos duplicados manualmente
          </div>
          <p className="mt-1 text-xs text-ink-secondary">
            Busque jogos repetidos (ex.: mesmo título em lojas diferentes ou duplicado nas
            franquias), defina qual fica como <strong>Principal</strong> e selecione os duplicados
            para unir em um único card. É 100% reversível na página do jogo.
          </p>
        </div>
      </div>

      {/* Search bar */}
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-3 h-4 w-4 text-ink-secondary" />
        <input
          type="search"
          aria-label="Buscar jogos para agrupar"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Digite o nome do jogo ou franquia (ex.: Tomb Raider, Batman, Witcher)..."
          className="w-full rounded-xl border border-subtle-border bg-canvas py-2.5 pl-9 pr-3 text-xs text-ink-primary placeholder:text-ink-secondary focus:border-accent focus:outline-none"
        />
      </div>

      {/* Selected summary bar */}
      {(targetGame || sourceGames.length > 0) && (
        <div className="rounded-xl border border-accent/40 bg-accent/10 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-ink-primary">
                <strong className="text-accent">Principal:</strong>{' '}
                {targetGame ? (
                  <>
                    {targetGame.canonical_title}{' '}
                    <span className="text-ink-secondary">
                      ({providerDisplayName(targetGame.primary_provider_id)})
                    </span>
                  </>
                ) : (
                  <span className="text-ink-secondary">Selecione abaixo</span>
                )}
              </p>
              <p className="text-ink-primary">
                <strong className="text-[#F5B749]">
                  Duplicados a unir ({sourceGames.length}):
                </strong>{' '}
                {sourceGames.length > 0 ? (
                  sourceGames
                    .map(
                      (g) => `${g.canonical_title} (${providerDisplayName(g.primary_provider_id)})`,
                    )
                    .join(', ')
                ) : (
                  <span className="text-ink-secondary">Selecione um ou mais abaixo</span>
                )}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setTargetGame(null);
                  setSourceGames([]);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-subtle-border bg-canvas px-2.5 py-1.5 text-xs text-ink-secondary hover:text-ink-primary"
              >
                <X className="h-3.5 w-3.5" />
                Limpar
              </button>
              <button
                type="button"
                disabled={!targetGame || sourceGames.length === 0 || mergeMutation.isPending}
                onClick={() => mergeMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-45"
              >
                {mergeMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <GitMerge className="h-3.5 w-3.5" />
                )}
                Agrupar agora
              </button>
            </div>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.kind === 'ok'
              ? 'border-[#2FD187]/40 bg-[#2FD187]/10 text-[#8CF0BE]'
              : 'border-[#F05D6C]/40 bg-[#F05D6C]/10 text-[#F7A3AC]'
          }`}
        >
          {feedback.kind === 'ok' && <Check className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Search results */}
      {debouncedSearch.length < 2 ? (
        <p className="text-xs text-ink-secondary">
          Digite pelo menos 2 letras para listar jogos da sua biblioteca.
        </p>
      ) : searchQuery.isLoading ? (
        <div className="flex items-center gap-2 py-4 text-xs text-ink-secondary">
          <Loader2 className="h-4 w-4 animate-spin text-accent" />
          Buscando jogos…
        </div>
      ) : results.length === 0 ? (
        <p className="rounded-xl border border-subtle-border bg-canvas/60 p-4 text-xs text-ink-secondary">
          Nenhum jogo encontrado para "{debouncedSearch}".
        </p>
      ) : (
        <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
          {results.slice(0, 40).map((game) => {
            const isTarget = targetGame?.id === game.id;
            const isSource = sourceGames.some((g) => g.id === game.id);
            return (
              <div
                key={game.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-2.5 text-xs transition ${
                  isTarget
                    ? 'border-accent bg-accent/15'
                    : isSource
                      ? 'border-[#F5B749]/70 bg-[#F5B749]/10'
                      : 'border-subtle-border bg-canvas/80'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="h-12 w-9 shrink-0 overflow-hidden rounded border border-subtle-border bg-elevated">
                    <GameArtwork
                      gameId={game.id}
                      title={game.canonical_title}
                      providerId={game.primary_provider_id}
                      hasArtwork={Boolean(game.cover_cache_path)}
                      artworkPath={game.cover_cache_path}
                      kind="cover"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink-primary">
                      {game.canonical_title}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-secondary">
                      <span>{providerDisplayName(game.primary_provider_id)}</span>
                      {game.system_name && (
                        <>
                          <span>·</span>
                          <span>{game.system_name}</span>
                        </>
                      )}
                      {game.release_year != null && (
                        <>
                          <span>·</span>
                          <span className="tabular-nums">{game.release_year}</span>
                        </>
                      )}
                      {game.is_installed && (
                        <>
                          <span>·</span>
                          <span className="font-semibold text-[#2FD187]">Instalado</span>
                        </>
                      )}
                      {game.total_playtime_seconds > 0 && (
                        <>
                          <span>·</span>
                          <span className="tabular-nums">
                            {formatPlaytime(game.total_playtime_seconds)}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => selectAsTarget(game)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      isTarget
                        ? 'border-accent bg-accent text-white'
                        : 'border-subtle-border bg-surface text-ink-primary hover:border-accent'
                    }`}
                  >
                    {isTarget && <Check className="h-3 w-3" />}
                    Principal
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleAsSource(game)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      isSource
                        ? 'border-[#F5B749] bg-[#F5B749]/25 text-[#FDE68A]'
                        : 'border-subtle-border bg-surface text-ink-secondary hover:border-[#F5B749]/60 hover:text-ink-primary'
                    }`}
                  >
                    {isSource ? <Check className="h-3 w-3" /> : <Layers className="h-3 w-3" />}
                    Duplicado
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
