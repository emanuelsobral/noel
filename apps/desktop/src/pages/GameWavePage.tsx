import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ExternalLink,
  Globe,
  HardDrive,
  Package,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import { GameGrid } from '../components/GameGrid';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { GameCardSummary, LibraryFilter } from '../types/ipc';

type GameWaveTab = 'installed' | 'ports' | 'web';

const PAGE_LIMIT = 60;

export function GameWavePage() {
  const queryClient = useQueryClient();
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);

  const [tab, setTab] = useState<GameWaveTab>('ports');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [platformFilter, setPlatformFilter] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_LIMIT);

  const catalogQuery = useQuery({
    queryKey: ['gamewave-catalog'],
    queryFn: () => nexusApi.getGameWaveCatalog(),
    staleTime: 60_000,
  });

  const installedFilter: LibraryFilter = useMemo(
    () => ({
      search: search.trim() ? search.trim() : null,
      provider_id: 'gamewave',
      installed_only: true,
      favorites_only: false,
      include_hidden: false,
      backlog_status: null,
      volume_root: null,
      sort: 'title_asc',
    }),
    [search],
  );

  const installedGamesQuery = useQuery({
    queryKey: ['games', 'gamewave-installed', installedFilter],
    queryFn: () => nexusApi.listGames(installedFilter),
  });

  const rescanMutation = useMutation({
    mutationFn: () => nexusApi.runDiscovery('gamewave'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['gamewave-catalog'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
    },
  });

  const openClientMutation = useMutation({
    mutationFn: () => nexusApi.launchProviderClient('gamewave'),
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

  const openUrlMutation = useMutation({
    mutationFn: (url: string) => nexusApi.openExternalUrl(url),
    onSuccess: () => {
      setLaunchStatus({
        game_id: '',
        installation_id: '',
        state: 'unknown_state',
        message: 'Aberto com segurança no navegador padrão do Windows (fora da WebView do NEXUS).',
        pid: null,
        timestamp: new Date().toISOString(),
      });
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

  const launchMutation = useMutation({
    mutationFn: (game: GameCardSummary) => nexusApi.launchGame(game.id),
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

  const toggleFavMutation = useMutation({
    mutationFn: (game: GameCardSummary) =>
      nexusApi.updateGameUserData(game.id, { is_favorite: !game.is_favorite }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['games'] });
    },
  });

  const openFolderMutation = useMutation({
    mutationFn: (game: GameCardSummary) => nexusApi.openInstallationFolder(game.id),
  });

  const catalog = catalogQuery.data;

  const categories = useMemo(() => {
    const items = tab === 'web' ? (catalog?.web_games ?? []) : (catalog?.ports ?? []);
    const set = new Set<string>();
    for (const i of items) {
      if (i.category) set.add(i.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [catalog, tab]);

  const sourcePlatforms = useMemo(() => {
    const items = tab === 'web' ? (catalog?.web_games ?? []) : (catalog?.ports ?? []);
    const set = new Set<string>();
    for (const i of items) {
      if (i.source_platform) set.add(i.source_platform);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [catalog, tab]);

  const filteredPorts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (catalog?.ports ?? []).filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (platformFilter && p.source_platform !== platformFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.source_platform?.toLowerCase().includes(q) ?? false) ||
        (p.category?.toLowerCase().includes(q) ?? false) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [catalog?.ports, search, categoryFilter, platformFilter]);

  const filteredWebGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (catalog?.web_games ?? []).filter((w) => {
      if (categoryFilter && w.category !== categoryFilter) return false;
      if (platformFilter && w.source_platform !== platformFilter) return false;
      if (!q) return true;
      return (
        w.name.toLowerCase().includes(q) ||
        (w.browser_tech?.toLowerCase().includes(q) ?? false) ||
        (w.source_platform?.toLowerCase().includes(q) ?? false) ||
        w.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [catalog?.web_games, search, categoryFilter, platformFilter]);

  const installedGames = installedGamesQuery.data ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B3D] bg-[#0D1017] px-6 py-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              className="text-xl font-semibold tracking-tight text-[#EEF2FA]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              GameWave
            </h1>
            <span className="rounded border border-[#4C82FF]/40 bg-[#4C82FF]/10 px-2 py-0.5 text-[11px] font-medium text-[#CFE0FF]">
              Ports Open-Source &amp; Web Games
            </span>
            {catalog && (
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                  catalog.detected
                    ? 'bg-[#2FD187]/15 text-[#2FD187]'
                    : 'bg-[#232B3D] text-[#94A0B8]'
                }`}
              >
                {catalog.detected ? 'Detectado' : 'Não detectado'}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[#94A0B8]">
            Catálogo separado da Biblioteca principal: ports instalados localmente nunca se misturam
            aos itens de catálogo, e jogos web abrem exclusivamente no navegador padrão.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {catalog?.client_exe_path && (
            <button
              type="button"
              disabled={openClientMutation.isPending}
              onClick={() => openClientMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-1.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir GameWave
            </button>
          )}
          <button
            type="button"
            disabled={rescanMutation.isPending}
            onClick={() => rescanMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${rescanMutation.isPending ? 'animate-spin' : ''}`}
            />
            Atualizar
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B3D]/70 bg-[#0B0E15] px-6 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <fieldset className="inline-flex rounded-lg border border-[#232B3D] bg-[#11151E] p-0.5">
            <button
              type="button"
              aria-pressed={tab === 'installed'}
              onClick={() => {
                setTab('installed');
                setVisibleLimit(PAGE_LIMIT);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium ${
                tab === 'installed'
                  ? 'bg-[#232B3D] text-[#EEF2FA]'
                  : 'text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              <HardDrive className="h-3.5 w-3.5 text-[#2FD187]" />
              Instalados ({catalog?.installed_count ?? installedGames.length})
            </button>
            <button
              type="button"
              aria-pressed={tab === 'ports'}
              onClick={() => {
                setTab('ports');
                setCategoryFilter('');
                setPlatformFilter('');
                setVisibleLimit(PAGE_LIMIT);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium ${
                tab === 'ports'
                  ? 'bg-[#232B3D] text-[#EEF2FA]'
                  : 'text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              <Package className="h-3.5 w-3.5 text-[#4C82FF]" />
              Catálogo de Ports ({catalog?.total_ports ?? 0})
            </button>
            <button
              type="button"
              aria-pressed={tab === 'web'}
              onClick={() => {
                setTab('web');
                setCategoryFilter('');
                setPlatformFilter('');
                setVisibleLimit(PAGE_LIMIT);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium ${
                tab === 'web'
                  ? 'bg-[#232B3D] text-[#EEF2FA]'
                  : 'text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              <Globe className="h-3.5 w-3.5 text-[#F5B749]" />
              Jogos Web ({catalog?.total_web_games ?? 0})
            </button>
          </fieldset>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6E7C99]" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleLimit(PAGE_LIMIT);
              }}
              placeholder="Buscar no GameWave..."
              aria-label="Buscar no GameWave"
              className="w-56 rounded-lg border border-[#232B3D] bg-[#090B10] py-1.5 pl-8 pr-3 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
            />
          </div>

          {tab !== 'installed' && categories.length > 0 && (
            <select
              aria-label="Filtrar por categoria"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setVisibleLimit(PAGE_LIMIT);
              }}
              className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
            >
              <option value="">Todas as categorias</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}

          {tab !== 'installed' && sourcePlatforms.length > 0 && (
            <select
              aria-label="Filtrar por console de origem"
              value={platformFilter}
              onChange={(e) => {
                setPlatformFilter(e.target.value);
                setVisibleLimit(PAGE_LIMIT);
              }}
              className="rounded-lg border border-[#232B3D] bg-[#11151E] px-2.5 py-1.5 text-xs text-[#EEF2FA]"
            >
              <option value="">Todos os sistemas</option>
              {sourcePlatforms.map((sp) => (
                <option key={sp} value={sp}>
                  {sp}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {catalogQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 p-6 md:grid-cols-3">
          {['g1', 'g2', 'g3', 'g4', 'g5', 'g6'].map((k) => (
            <div key={k} className="h-32 animate-pulse rounded-xl bg-[#11151E]" />
          ))}
        </div>
      ) : tab === 'installed' ? (
        installedGames.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <p className="text-base font-semibold text-[#EEF2FA]">
              Nenhum port GameWave instalado localmente ainda
            </p>
            <p className="mt-1 max-w-md text-xs text-[#94A0B8]">
              Pasta monitorada: <code>{catalog?.games_folder ?? 'não configurada'}</code>. Os{' '}
              {catalog?.total_ports ?? 0} itens do catálogo ficam na aba{' '}
              <strong>Catálogo de Ports</strong> para não poluir seus jogos instalados.
            </p>
          </div>
        ) : (
          <GameGrid
            games={installedGames}
            viewMode="grid"
            onQuickLaunch={(g) => launchMutation.mutate(g)}
            onToggleFavorite={(g) => toggleFavMutation.mutate(g)}
            onOpenFolder={(g) => openFolderMutation.mutate(g)}
          />
        )
      ) : tab === 'ports' ? (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mb-3 flex items-center justify-between text-xs text-[#94A0B8]">
            <span>
              Exibindo {Math.min(visibleLimit, filteredPorts.length)} de {filteredPorts.length}{' '}
              ports comunitários
            </span>
            <span className="text-[11px] text-[#6E7C99]">
              Itens de catálogo ≠ jogos instalados localmente
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filteredPorts.slice(0, visibleLimit).map((port) => (
              <article
                key={port.id}
                className="flex flex-col justify-between rounded-xl border border-[#232B3D] bg-[#11151E] p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[#EEF2FA]">{port.name}</h2>
                    <span
                      className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-medium ${
                        port.installed
                          ? 'bg-[#2FD187]/15 text-[#2FD187]'
                          : 'bg-[#232B3D] text-[#94A0B8]'
                      }`}
                    >
                      {port.installed ? 'Instalado' : 'Catálogo'}
                    </span>
                  </div>

                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                    {port.source_platform && (
                      <span className="rounded border border-[#232B3D] bg-[#0D1017] px-1.5 py-0.5 text-[#CBD5E8]">
                        {port.source_platform}
                      </span>
                    )}
                    {port.category && (
                      <span className="rounded border border-[#232B3D] bg-[#0D1017] px-1.5 py-0.5 text-[#94A0B8]">
                        {port.category}
                      </span>
                    )}
                  </div>

                  {port.description && (
                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#94A0B8]">
                      {port.description}
                    </p>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-[#232B3D]/60 pt-2.5">
                  {port.project_url && (
                    <button
                      type="button"
                      onClick={() => openUrlMutation.mutate(port.project_url ?? '')}
                      className="inline-flex items-center gap-1 rounded-md border border-[#232B3D] bg-[#181E2B] px-2.5 py-1 text-[11px] font-medium text-[#EEF2FA] hover:border-[#3A4868]"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Projeto
                    </button>
                  )}
                  {catalog?.client_exe_path && (
                    <button
                      type="button"
                      onClick={() => openClientMutation.mutate()}
                      className="inline-flex items-center gap-1 rounded-md bg-[#4C82FF]/15 px-2.5 py-1 text-[11px] font-medium text-[#CFE0FF] hover:bg-[#4C82FF]/25"
                    >
                      Abrir no GameWave
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>

          {filteredPorts.length > visibleLimit && (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleLimit((v) => v + PAGE_LIMIT)}
                className="rounded-lg border border-[#232B3D] bg-[#181E2B] px-5 py-2 text-xs font-medium text-[#EEF2FA] hover:border-[#4C82FF]"
              >
                Carregar mais ({filteredPorts.length - visibleLimit} restantes)
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#2FD187]/30 bg-[#2FD187]/8 px-3.5 py-2 text-xs text-[#BCEFD6]">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#2FD187]" />
              Isolamento ativo: todos os jogos web abrem exclusivamente no seu navegador padrão
              (nunca dentro da WebView do NEXUS).
            </span>
            <span className="tabular-nums text-[11px]">
              {filteredWebGames.length} jogos web disponíveis
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filteredWebGames.slice(0, visibleLimit).map((wg) => (
              <article
                key={wg.id}
                className="flex flex-col justify-between rounded-xl border border-[#232B3D] bg-[#11151E] p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[#EEF2FA]">{wg.name}</h2>
                    {wg.browser_tech && (
                      <span className="shrink-0 rounded bg-[#F5B749]/15 px-2 py-0.5 text-[10px] font-medium text-[#F5B749]">
                        {wg.browser_tech}
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                    {wg.source_platform && (
                      <span className="rounded border border-[#232B3D] bg-[#0D1017] px-1.5 py-0.5 text-[#CBD5E8]">
                        {wg.source_platform}
                      </span>
                    )}
                    {wg.category && (
                      <span className="rounded border border-[#232B3D] bg-[#0D1017] px-1.5 py-0.5 text-[#94A0B8]">
                        {wg.category}
                      </span>
                    )}
                  </div>

                  {wg.description && (
                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#94A0B8]">
                      {wg.description}
                    </p>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-[#232B3D]/60 pt-2.5">
                  {wg.project_url && (
                    <button
                      type="button"
                      onClick={() => openUrlMutation.mutate(wg.project_url ?? '')}
                      className="inline-flex items-center gap-1 rounded-md border border-[#232B3D] bg-[#181E2B] px-2.5 py-1 text-[11px] font-medium text-[#EEF2FA] hover:border-[#3A4868]"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Repositório
                    </button>
                  )}
                  {wg.play_url && (
                    <button
                      type="button"
                      onClick={() => openUrlMutation.mutate(wg.play_url ?? '')}
                      className="inline-flex items-center gap-1 rounded-md bg-[#4C82FF] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#3B71EE]"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      Jogar no navegador
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>

          {filteredWebGames.length > visibleLimit && (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleLimit((v) => v + PAGE_LIMIT)}
                className="rounded-lg border border-[#232B3D] bg-[#181E2B] px-5 py-2 text-xs font-medium text-[#EEF2FA] hover:border-[#4C82FF]"
              >
                Carregar mais ({filteredWebGames.length - visibleLimit} restantes)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
