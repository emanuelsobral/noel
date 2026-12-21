import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { normalized } from '../lib/franchiseFilters';
import { nexusApi } from '../lib/ipc';
import type {
  FranchiseCatalogEntry,
  FranchiseMembershipAction,
  GameCardSummary,
  SaveFranchiseInput,
} from '../types/ipc';

interface Props {
  catalog: FranchiseCatalogEntry[];
  initial: string;
  onClose: () => void;
}

export function FranchiseManager({ catalog, initial, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(initial === 'all' ? '' : initial);
  const [name, setName] = useState('');
  const [hidden, setHidden] = useState(
    catalog.find((e) => e.shelf.id === initial)?.is_hidden ?? false,
  );
  const [memberSearch, setMemberSearch] = useState('');
  const [gameSearch, setGameSearch] = useState('');
  const [edits, setEdits] = useState<Record<string, FranchiseMembershipAction>>({});
  const [added, setAdded] = useState<Record<string, GameCardSummary>>({});
  const [reset, setReset] = useState(false);
  const [message, setMessage] = useState('');
  const qc = useQueryClient();
  const entry = catalog.find((e) => e.shelf.id === selected);
  const creating = selected === 'new';
  const dirty =
    Object.keys(edits).length > 0 ||
    reset ||
    hidden !== (entry?.is_hidden ?? false) ||
    (creating && name.trim().length > 0);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const games = useQuery({
    queryKey: ['games', 'franchise-manager'],
    queryFn: () =>
      nexusApi.listGames({
        search: null,
        provider_id: null,
        installed_only: false,
        favorites_only: false,
        include_hidden: false,
        backlog_status: null,
        volume_root: null,
        sort: 'title_asc',
        software_only: false,
      }),
    enabled: Boolean(selected),
  });
  const choose = (id: string) => {
    if (dirty && !window.confirm('Descartar as alterações ainda não salvas?')) return;
    setSelected(id);
    setHidden(catalog.find((e) => e.shelf.id === id)?.is_hidden ?? false);
    setName('');
    setEdits({});
    setAdded({});
    setReset(false);
    setMemberSearch('');
    setGameSearch('');
    setMessage('');
  };
  const save = useMutation({
    mutationFn: (input: SaveFranchiseInput) => nexusApi.saveFranchise(input),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['franchise-catalog'] }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
      onClose();
    },
    onError: (error) => setMessage(String(error)),
  });
  const close = () => {
    if (save.isPending) return;
    if (!dirty || window.confirm('Descartar as alterações ainda não salvas?')) onClose();
  };
  const stage = (game: GameCardSummary, action: FranchiseMembershipAction) => {
    setEdits((current) => ({ ...current, [game.id]: action }));
    setAdded((current) => ({ ...current, [game.id]: game }));
    setReset(false);
  };
  const all = [
    ...new Map(
      [
        ...(entry?.shelf.games ?? []),
        ...(entry?.excluded_games ?? []),
        ...Object.values(added),
      ].map((g) => [g.id, g]),
    ).values(),
  ];
  const visible = all.filter((g) =>
    normalized(g.canonical_title).includes(normalized(memberSearch)),
  );
  const currentlyExcluded = (g: GameCardSummary) =>
    edits[g.id] === 'exclude' || (!edits[g.id] && entry?.excluded_games.some((x) => x.id === g.id));
  const results = gameSearch.trim()
    ? (games.data ?? [])
        .filter(
          (g) =>
            normalized(g.canonical_title).includes(normalized(gameSearch)) &&
            !all.some((x) => x.id === g.id),
        )
        .slice(0, 50)
    : [];
  return (
    <dialog
      ref={dialog}
      className="franchise-manager"
      aria-labelledby="franchise-manager-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="franchise-manager-title" className="text-xl font-semibold">
          Gerenciar franquias
        </h2>
        <button type="button" onClick={close} aria-label="Fechar gerenciamento">
          <X size={18} />
        </button>
      </div>
      <div className="franchise-manager-columns">
        <aside className="space-y-3">
          <input
            className="w-full"
            aria-label="Pesquisar franquia"
            placeholder="Pesquisar franquia…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="button" onClick={() => choose('new')} aria-pressed={creating}>
            + Nova franquia
          </button>
          <div className="franchise-manager-list">
            {catalog
              .filter((e) => normalized(e.shelf.name).includes(normalized(search)))
              .sort((a, b) => a.shelf.name.localeCompare(b.shelf.name, 'pt-BR'))
              .map((e) => (
                <button
                  type="button"
                  key={e.shelf.id}
                  aria-pressed={selected === e.shelf.id}
                  onClick={() => choose(e.shelf.id)}
                >
                  <span>
                    {e.shelf.name}
                    {e.is_hidden ? ' (oculta)' : ''}
                  </span>
                  <span>{e.shelf.games_count}</span>
                </button>
              ))}
          </div>
        </aside>
        <div className="space-y-4">
          {!entry && !creating ? (
            <p className="text-ink-secondary">
              Selecione uma franquia para editar ou crie uma nova.
            </p>
          ) : (
            <>
              {creating ? (
                <label className="block">
                  Nome da franquia
                  <input
                    autoComplete="off"
                    className="mt-1 block w-full"
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
              ) : (
                <h3 className="text-lg font-semibold">{entry?.shelf.name}</h3>
              )}
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={hidden}
                  onChange={(e) => {
                    setHidden(e.target.checked);
                    setReset(false);
                  }}
                />{' '}
                Ocultar franquia da Home e da lista principal
              </label>
              <div>
                <h4 className="font-semibold mb-2">Jogos da franquia</h4>
                <input
                  className="w-full"
                  placeholder="Pesquisar jogos desta franquia…"
                  aria-label="Pesquisar jogos da franquia"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                />
                <div className="franchise-manager-results">
                  {visible.map((g) => (
                    <div className="franchise-manager-game" key={g.id}>
                      <div>
                        <span>{g.canonical_title}</span>
                        <small className="block text-ink-secondary">
                          {currentlyExcluded(g)
                            ? 'Oculto nesta franquia'
                            : edits[g.id] === 'include' || entry?.included_game_ids.includes(g.id)
                              ? 'Adicionado manualmente'
                              : edits[g.id] === 'automatic'
                                ? 'Classificação automática após salvar'
                                : 'Automático'}
                        </small>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {currentlyExcluded(g) ? (
                          <>
                            <button type="button" onClick={() => stage(g, 'include')}>
                              Restaurar jogo
                            </button>
                            {!creating && !entry?.is_custom && (
                              <button type="button" onClick={() => stage(g, 'automatic')}>
                                Voltar ao automático
                              </button>
                            )}
                          </>
                        ) : (
                          <button type="button" onClick={() => stage(g, 'exclude')}>
                            Ocultar da franquia
                          </button>
                        )}
                        {!currentlyExcluded(g) &&
                          (edits[g.id] === 'include' ||
                            entry?.included_game_ids.includes(g.id)) && (
                            <button type="button" onClick={() => stage(g, 'automatic')}>
                              Remover vínculo manual
                            </button>
                          )}
                      </div>
                    </div>
                  ))}
                  {!visible.length && (
                    <p className="text-sm text-ink-secondary py-2">Nenhum jogo encontrado.</p>
                  )}
                </div>
              </div>
              <div>
                <h4 className="font-semibold mb-2">Adicionar jogos da biblioteca</h4>
                <input
                  className="w-full"
                  placeholder="Buscar pelo nome do jogo…"
                  aria-label="Buscar jogos da biblioteca"
                  value={gameSearch}
                  onChange={(e) => setGameSearch(e.target.value)}
                />
                <div className="franchise-manager-results">
                  {games.isPending && <p>Carregando jogos…</p>}
                  {games.isError && <p role="alert">Não foi possível carregar os jogos.</p>}
                  {results.map((g) => (
                    <div className="franchise-manager-game" key={g.id}>
                      <span>{g.canonical_title}</span>
                      <button type="button" onClick={() => stage(g, 'include')}>
                        Adicionar
                      </button>
                    </div>
                  ))}
                  {gameSearch.trim() && !results.length && !games.isPending && (
                    <p className="text-sm text-ink-secondary py-2">Nenhum novo jogo encontrado.</p>
                  )}
                </div>
              </div>
              {!creating && !entry?.is_custom && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={reset}
                    onChange={(e) => {
                      setReset(e.target.checked);
                      if (e.target.checked) {
                        setHidden(false);
                        setEdits({});
                        setAdded({});
                      }
                    }}
                  />{' '}
                  Restaurar toda a classificação automática ao salvar
                </label>
              )}
              {message && (
                <p role="alert" className="text-red-400">
                  {message}
                </p>
              )}
              <footer className="flex justify-end gap-2">
                <button type="button" onClick={close}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="action-accent rounded-lg px-4 py-2"
                  disabled={save.isPending || (creating ? !name.trim() : !dirty)}
                  onClick={() =>
                    save.mutate({
                      id: creating ? null : selected,
                      name: creating ? name.trim() : null,
                      is_hidden: hidden,
                      reset_automatic: reset,
                      edits: Object.entries(edits).map(([game_id, action]) => ({
                        game_id,
                        action,
                      })),
                    })
                  }
                >
                  {save.isPending ? 'Salvando…' : creating ? 'Criar franquia' : 'Salvar alterações'}
                </button>
              </footer>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
