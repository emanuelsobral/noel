import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Layers, Plus, Search, Settings2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ConsoleFranchiseMosaicCard } from '../components/ConsoleCards';
import { FranchiseManager } from '../components/FranchiseManager';
import { FranchiseShelfSection } from '../components/FranchiseShelfSection';
import { providerDisplayName } from '../lib/format';
import { defaultFranchiseFilters, filterFranchises } from '../lib/franchiseFilters';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { GameCardSummary } from '../types/ipc';
import './franchises.css';

const options = {
  installed: [
    ['', 'Qualquer instalação'],
    ['yes', 'Com instalados'],
    ['no', 'Sem instalados'],
    ['all', 'Todos instalados'],
  ],
  progress: [
    ['', 'Qualquer progresso'],
    ['playing', 'Jogando'],
    ['paused', 'Pausados'],
    ['never', 'Nunca jogados'],
    ['partial', 'Parcialmente concluída'],
    ['complete', 'Concluída'],
  ],
  size: [
    ['', 'Qualquer tamanho'],
    ['small', 'Até 3 jogos'],
    ['medium', '4–9 jogos'],
    ['large', '10+ jogos'],
  ],
  mapping: [
    ['', 'Todos os mapeamentos'],
    ['auto', 'Automática'],
    ['edited', 'Editada'],
    ['custom', 'Criada manualmente'],
  ],
  sort: [
    ['relevance', 'Relevância'],
    ['name', 'Nome A–Z'],
    ['desc', 'Nome Z–A'],
    ['count', 'Mais jogos'],
    ['few', 'Menos jogos'],
    ['time', 'Mais jogadas'],
    ['complete', 'Maior conclusão'],
  ],
};

export function FranchisesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const setSoftwareOnly = useUiStore((s) => s.setSoftwareOnly);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);
  const [filters, setFilters] = useState(defaultFranchiseFilters);
  const [limit, setLimit] = useState(24);
  const query = useQuery({
    queryKey: ['franchise-catalog'],
    queryFn: nexusApi.getFranchiseCatalog,
  });
  const catalog = query.data ?? [];
  const filtered = useMemo(
    () => filterFranchises(query.data ?? [], filters),
    [query.data, filters],
  );
  const providers = useMemo(
    () =>
      [
        ...new Set(
          (query.data ?? []).flatMap((e) =>
            e.shelf.games.flatMap((g) => [
              ...g.provider_ids,
              ...(g.system_name ? [g.system_name] : []),
            ]),
          ),
        ),
      ].sort(),
    [query.data],
  );
  const selected = catalog.find((e) => e.shelf.id === params.get('franchise'));
  const manager = params.get('manage');
  const update = (key: keyof typeof filters, value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setLimit(24);
  };
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key);
    else next.set(key, value);
    setParams(next);
  };
  const launch = useMutation({
    mutationFn: (g: GameCardSummary) => nexusApi.launchGame(g.id),
    onSuccess: (event) => {
      setLaunchStatus(event);
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['franchise-catalog'] });
    },
    onError: (err) =>
      setLaunchStatus({
        game_id: '',
        installation_id: '',
        state: 'failed',
        message: String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      }),
  });
  return (
    <div className="franchise-page theme-page">
      <div className="franchise-header">
        <div>
          <fieldset className="franchise-tabs" aria-label="Biblioteca">
            <button
              type="button"
              onClick={() => {
                setSoftwareOnly(false);
                navigate('/library');
              }}
            >
              Jogos
            </button>
            <button
              type="button"
              onClick={() => {
                setSoftwareOnly(true);
                navigate('/library');
              }}
            >
              Aplicativos
            </button>
            <button type="button" aria-current="page">
              Franquias
            </button>
          </fieldset>
          <h1>
            <Layers size={25} /> Franquias <span>{catalog.filter((e) => !e.is_hidden).length}</span>
          </h1>
        </div>
        <div className="franchise-actions">
          <button type="button" onClick={() => setParam('manage', 'all')}>
            <Settings2 size={16} /> Gerenciar
          </button>
          <button type="button" className="action-accent" onClick={() => setParam('manage', 'new')}>
            <Plus size={16} /> Nova franquia
          </button>
        </div>
      </div>
      {query.isPending && <p role="status">Carregando franquias…</p>}
      {query.isError && (
        <p role="alert">
          Não foi possível carregar as franquias.{' '}
          <button type="button" onClick={() => void query.refetch()}>
            Tentar novamente
          </button>
        </p>
      )}
      {selected ? (
        <>
          <button
            type="button"
            className="franchise-back"
            onClick={() => setParam('franchise', null)}
          >
            <ArrowLeft size={16} /> Todas as franquias
          </button>
          <FranchiseShelfSection
            key={selected.shelf.id}
            shelves={[selected.shelf]}
            detailShelf={selected.shelf}
            onQuickLaunch={launch.mutate}
            onCloseDetail={() => setParam('franchise', null)}
            onManage={(id) => setParam('manage', id)}
          />
        </>
      ) : (
        !query.isPending &&
        !query.isError && (
          <>
            <div className="franchise-toolbar">
              <fieldset className="franchise-tabs" aria-label="Visibilidade">
                {[
                  ['all', 'Todas'],
                  ['personalized', 'Personalizadas'],
                  ['hidden', 'Ocultas'],
                ].map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={filters.view === key}
                    onClick={() => update('view', key)}
                  >
                    {label}
                  </button>
                ))}
              </fieldset>
              <label className="franchise-search">
                <Search size={17} />
                <input
                  aria-label="Pesquisar franquia ou jogo"
                  placeholder="Pesquisar franquia ou jogo…"
                  value={filters.search}
                  onChange={(e) => update('search', e.target.value)}
                />
              </label>
              <select
                aria-label="Plataforma"
                value={filters.provider}
                onChange={(e) => update('provider', e.target.value)}
              >
                <option value="">Todas as plataformas</option>
                {providers.map((id) => (
                  <option key={id} value={id}>
                    {providerDisplayName(id)}
                  </option>
                ))}
              </select>
              {Object.entries(options).map(([key, values]) => (
                <select
                  key={key}
                  aria-label={
                    {
                      installed: 'Instalação',
                      progress: 'Progresso',
                      size: 'Quantidade de jogos',
                      mapping: 'Mapeamento',
                      sort: 'Ordenação',
                    }[key as keyof typeof options]
                  }
                  value={filters[key as keyof typeof options]}
                  onChange={(e) => update(key as keyof typeof options, e.target.value)}
                >
                  {values.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              ))}
              <button
                type="button"
                onClick={() => {
                  setFilters(defaultFranchiseFilters);
                  setLimit(24);
                }}
              >
                Limpar filtros
              </button>
            </div>
            <p className="franchise-count" role="status">
              {filtered.length} franquias encontradas
            </p>
            <div className="franchise-grid">
              {filtered.slice(0, limit).map((entry) => (
                <article key={entry.shelf.id}>
                  <ConsoleFranchiseMosaicCard
                    shelf={entry.shelf}
                    focused={false}
                    onSelect={() => setParam('franchise', entry.shelf.id)}
                  />
                  <div className="franchise-card-meta">
                    <span>
                      {entry.is_custom
                        ? 'Personalizada'
                        : entry.has_overrides
                          ? 'Editada'
                          : 'Automática'}
                      {entry.is_hidden ? ' · Oculta' : ''}
                    </span>
                    <span>
                      {entry.shelf.completed_count}/{entry.shelf.games_count} concluídos
                    </span>
                  </div>
                  <progress
                    aria-label="Progresso da franquia"
                    value={entry.shelf.completed_count}
                    max={entry.shelf.games_count || 1}
                  />
                </article>
              ))}
            </div>
            {!filtered.length && (
              <p className="franchise-count">Nenhuma franquia corresponde aos filtros.</p>
            )}
            {filtered.length > limit && (
              <button
                type="button"
                className="franchise-more"
                onClick={() => setLimit((n) => n + 24)}
              >
                Mostrar mais ({filtered.length - limit})
              </button>
            )}
          </>
        )
      )}
      {manager && !query.isPending && !query.isError && (
        <FranchiseManager
          catalog={catalog}
          initial={manager}
          onClose={() => setParam('manage', null)}
        />
      )}
    </div>
  );
}
