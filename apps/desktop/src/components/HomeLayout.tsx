import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Eye, EyeOff, Pin, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import { nexusApi } from '../lib/ipc';
import { useConsoleKeyboard } from '../store/consoleKeyboardStore';
import type { FranchiseShelf } from '../types/ipc';
import { ControllerButton } from './ControllerButton';
import { Loading, Notice } from './Feedback';
import { dismissPanel } from './usePageMotion';

type Mode = 'pc' | 'console';
const standard = { continue: 'Continuar jogando', franchises: 'Franquias e sagas' };
const rows = {
  pc: {
    ...standard,
    personal: 'Minhas coleções',
    recent: 'Recém-adicionados',
    because: 'Recomendações',
    genres: 'Gêneros',
    activity: 'Atividade recente',
    overview: 'Resumo da biblioteca',
    providers: 'Plataformas e unidades',
  },
  console: {
    ...standard,
    installed: 'Prontos para jogar',
    favorites: 'Favoritos',
    recent: 'Recém-adicionados',
    personal: 'Minhas coleções',
  },
};
type Layout = {
  order: string[];
  hidden: string[];
  games: string[];
  sagas: string[];
  collections: string[];
  banner: string;
  size: number;
};
const defaults: Layout = {
  order: [],
  hidden: [],
  games: [],
  sagas: [],
  collections: [],
  banner: '',
  size: 1,
};
function read(key: string): Layout {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!raw) return defaults;
    const list = (k: string): string[] =>
      Array.isArray(raw[k])
        ? [...new Set<string>(raw[k].filter((x: unknown) => typeof x === 'string'))]
        : [];
    return {
      order: list('order'),
      hidden: list('hidden'),
      games: list('games'),
      sagas: list('sagas'),
      collections: list('collections'),
      size: [0, 1, 2].includes(raw.size) ? raw.size : 1,
      banner: typeof raw.banner === 'string' ? raw.banner : '',
    };
  } catch {
    return defaults;
  }
}
function labels(mode: Mode, value: Layout, shelves: FranchiseShelf[]) {
  const names = new Map<string, string>(Object.entries(rows[mode]));
  if (value.games.length) names.set('pins', 'Jogos fixados');
  for (const shelf of shelves)
    if (value.collections.includes(shelf.id)) names.set(shelf.id, shelf.name);
  return names;
}
function ordered(names: Map<string, string>, value: Layout) {
  return [...new Set([...value.order, ...names.keys()])].filter((id) => names.has(id));
}
export function useHomeLayout(mode: Mode) {
  const key = `noel.home.v1.${mode}`;
  const [value, setValue] = useState(() => read(key));
  const [editing, setEditing] = useState(false);
  const catalog = useQuery({
    queryKey: ['games', 'home-layout'],
    enabled: editing || !!value.games.length || !!value.banner,
    staleTime: 60000,
    queryFn: () =>
      nexusApi.listGames({
        search: null,
        provider_id: null,
        installed_only: false,
        favorites_only: false,
        include_hidden: false,
        volume_root: null,
        backlog_status: null,
        sort: 'playtime_desc',
      }),
  });
  const { pins, banner } = useMemo(() => {
    const games = catalog.data ?? [];
    const byId = new Map(games.map((g) => [g.id, g]));
    const pins = value.games.flatMap((id) => byId.get(id) ?? []);
    return { pins, banner: byId.get(value.banner) };
  }, [catalog.data, value]);
  const arrange = (shelves: FranchiseShelf[]) =>
    ordered(labels(mode, value, shelves), value).filter((id) => !value.hidden.includes(id));
  const prioritize = (shelves: FranchiseShelf[]) =>
    value.sagas.length
      ? [...shelves].sort(
          (a, b) => Number(value.sagas.includes(b.id)) - Number(value.sagas.includes(a.id)),
        )
      : shelves;
  function save(next: Layout) {
    localStorage.setItem(key, JSON.stringify(next));
    setValue(next);
    setEditing(false);
  }
  return { mode, value, editing, setEditing, catalog, pins, banner, arrange, prioritize, save };
}
type Home = ReturnType<typeof useHomeLayout>;
export function LayoutButton({ home }: { home: Home }) {
  return (
    <button
      type="button"
      aria-label="Personalizar início"
      title="Personalizar início"
      onClick={() => home.setEditing(true)}
      className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-subtle-border bg-canvas/90 px-3 py-2 text-sm font-semibold text-ink-primary hover:border-accent focus-visible:ring-2 focus-visible:ring-accent"
    >
      {home.mode === 'console' ? <ControllerButton button="RS" /> : <SlidersHorizontal size={16} />}{' '}
      Personalizar
    </button>
  );
}
const tabs = ['Fileiras', 'Coleções', 'Jogos', 'Franquias'];
const toggle = (list: string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
export function LayoutEditor({
  home,
  shelves,
  sagas,
  afterSave,
}: {
  home: Home;
  shelves: FranchiseShelf[];
  sagas: FranchiseShelf[];
  afterSave?: () => void;
}) {
  const [draft, set] = useState(home.value);
  const [tab, select] = useState(0);
  const [search, find] = useState('');
  const [limit, more] = useState(30);
  const [error, fail] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  const tv = home.mode === 'console';
  const close = () => dismissPanel(panel.current, () => home.setEditing(false));
  const names = labels(home.mode, draft, shelves);
  const order = ordered(names, draft);
  const catalog = home.catalog.data ?? [];
  const term = search.trim().toLocaleLowerCase();
  const matches = term
    ? catalog.filter((g) => g.canonical_title.toLocaleLowerCase().includes(term))
    : catalog;
  function move(id: string, step: number) {
    const i = order.indexOf(id);
    const j = i + step;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    next.splice(i, 1);
    next.splice(j, 0, id);
    set({ ...draft, order: next });
  }
  function submit() {
    if (!Object.keys(rows[home.mode]).some((id) => !draft.hidden.includes(id))) {
      fail('Mantenha pelo menos uma fileira padrão visível.');
      return;
    }
    try {
      home.save(draft);
      afterSave?.();
    } catch {
      fail('Não foi possível salvar neste dispositivo. Tente novamente.');
    }
  }
  const buttons = () =>
    Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input') ?? []);
  function vertical(n: number) {
    const current = document.activeElement;
    if (!(current instanceof HTMLElement) || !panel.current?.contains(current)) return step(n);
    const rect = current.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    let best = Infinity;
    let next: HTMLElement | undefined;
    for (const el of buttons()) {
      const box = el.getBoundingClientRect();
      const dy = n * (box.top + box.height / 2 - rect.top - rect.height / 2);
      if (dy < 15) continue;
      const score = dy * 10 + Math.abs(box.left + box.width / 2 - x);
      if (score < best) {
        best = score;
        next = el;
      }
    }
    next?.focus();
  }
  function step(n: number) {
    const items = buttons();
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + n + items.length) % items.length]?.focus();
  }
  useEffect(() => {
    const previous = document.activeElement;
    panel.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);
  useConsoleGamepad(
    {
      onLeft: () => step(-1),
      onRight: () => step(1),
      onUp: () => vertical(-1),
      onDown: () => vertical(1),
      onBack: close,
      onConfirm: () => {
        const el = document.activeElement;
        if (el instanceof HTMLInputElement) useConsoleKeyboard.getState().open(el);
        else if (el instanceof HTMLElement && panel.current?.contains(el)) el.click();
      },
      onMenu: submit,
      onPrevTab: () => select((tab + 3) % 4),
      onNextTab: () => select((tab + 1) % 4),
    },
    !tv,
  );
  return (
    <div className="fixed inset-0 z-[150] grid place-items-center bg-black/75 p-4">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Personalizar início"
        className="home-editor"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            close();
          }
          if (e.key === 'Tab') {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
          }
        }}
      >
        <header className="flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-accent">
              {tv ? 'Console' : 'PC'} · Início
            </p>
            <h2 className="text-2xl font-bold">Personalizar início</h2>
          </div>
          <button type="button" aria-label="Fechar" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div className="flex flex-wrap gap-2">
          {tabs.map((t, i) => (
            <button type="button" key={t} aria-pressed={tab === i} onClick={() => select(i)}>
              {t}
            </button>
          ))}
        </div>
        <div key={tab} className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-1">
          {tab === 0 && (
            <>
              <div className="layout-line">
                <strong>Tamanho das capas</strong>
                {['Pequeno', 'Médio', 'Grande'].map((x, i) => (
                  <button
                    key={x}
                    type="button"
                    aria-pressed={draft.size === i}
                    onClick={() => set({ ...draft, size: i })}
                  >
                    {x}
                  </button>
                ))}
              </div>
              <p>Use as setas para ordenar. Fileiras sem conteúdo aparecem quando houver itens.</p>
              {order.map((id, i) => (
                <div key={id} className="layout-line">
                  <button
                    type="button"
                    aria-label={`Visibilidade de ${names.get(id)}`}
                    aria-pressed={!draft.hidden.includes(id)}
                    onClick={() => set({ ...draft, hidden: toggle(draft.hidden, id) })}
                  >
                    {draft.hidden.includes(id) ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                  <strong className={draft.hidden.includes(id) ? 'opacity-50' : ''}>
                    {names.get(id)}
                  </strong>
                  <button
                    type="button"
                    aria-label={`Subir ${names.get(id)}`}
                    aria-disabled={!i}
                    onClick={() => move(id, -1)}
                  >
                    <ArrowUp size={17} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Descer ${names.get(id)}`}
                    aria-disabled={i === order.length - 1}
                    onClick={() => move(id, 1)}
                  >
                    <ArrowDown size={17} />
                  </button>
                </div>
              ))}
            </>
          )}
          {tab === 1 && (
            <>
              <p>Adicione uma fileira de jogos para cada coleção escolhida.</p>
              {!shelves.length && <p>Nenhuma coleção disponível. Crie uma na Biblioteca.</p>}
              {shelves.map((s) => (
                <div key={s.id} className="layout-line">
                  <strong>
                    {s.name} · {s.games_count}
                  </strong>
                  <button
                    type="button"
                    aria-pressed={draft.collections.includes(s.id)}
                    onClick={() =>
                      set({
                        ...draft,
                        collections: toggle(draft.collections, s.id),
                        hidden: draft.hidden.filter((id) => id !== s.id),
                      })
                    }
                  >
                    {draft.collections.includes(s.id) ? 'Remover fileira' : 'Adicionar fileira'}
                  </button>
                </div>
              ))}
            </>
          )}
          {tab === 2 && (
            <>
              <div className="layout-line">
                <strong>
                  {tv ? 'Fundo' : 'Banner'} ·{' '}
                  {catalog.find((g) => g.id === draft.banner)?.canonical_title ?? 'Automático'}
                </strong>
                <button
                  type="button"
                  aria-pressed={!draft.banner}
                  onClick={() => set({ ...draft, banner: '' })}
                >
                  Automático
                </button>
              </div>
              <p>
                {tv
                  ? 'O fundo fixo vale para jogos. Franquias mantêm a própria arte.'
                  : 'Escolha o destaque do início ou deixe o NOEL selecionar.'}{' '}
                Fixar cria a fileira Jogos fixados.
              </p>
              <input
                className="w-full rounded-lg border border-subtle-border bg-canvas p-3"
                type="search"
                aria-label="Buscar jogo"
                placeholder="Buscar jogo"
                value={search}
                onChange={(e) => {
                  find(e.target.value);
                  more(30);
                }}
              />
              {home.catalog.isPending ? (
                <Loading>Buscando jogos…</Loading>
              ) : home.catalog.isError ? (
                <Notice
                  tone="error"
                  action={
                    <button type="button" onClick={() => void home.catalog.refetch()}>
                      Tentar novamente
                    </button>
                  }
                >
                  Falha ao buscar jogos.
                </Notice>
              ) : !matches.length ? (
                <p>Nenhum jogo encontrado.</p>
              ) : (
                matches.slice(0, limit).map((g) => (
                  <div key={g.id} className="layout-line">
                    <strong>{g.canonical_title}</strong>
                    <button
                      type="button"
                      aria-pressed={draft.games.includes(g.id)}
                      onClick={() =>
                        set({
                          ...draft,
                          games: toggle(draft.games, g.id),
                          hidden: draft.hidden.filter((id) => id !== 'pins'),
                        })
                      }
                    >
                      <Pin size={15} />
                      {draft.games.includes(g.id) ? 'Fixado' : 'Fixar'}
                    </button>
                    <button
                      type="button"
                      aria-pressed={draft.banner === g.id}
                      onClick={() => set({ ...draft, banner: g.id })}
                    >
                      {tv ? 'Fundo' : 'Banner'}
                    </button>
                  </div>
                ))
              )}
              {matches.length > limit && (
                <button type="button" onClick={() => more(limit + 30)}>
                  Mostrar mais
                </button>
              )}
            </>
          )}
          {tab === 3 && (
            <>
              <p>As franquias fixadas aparecem primeiro na fileira de sagas.</p>
              {!sagas.length && <p>Nenhuma franquia disponível.</p>}
              {sagas.map((s) => (
                <div className="layout-line" key={s.id}>
                  <strong>{s.name}</strong>
                  <button
                    type="button"
                    aria-pressed={draft.sagas.includes(s.id)}
                    onClick={() =>
                      set({
                        ...draft,
                        sagas: toggle(draft.sagas, s.id),
                        hidden: draft.hidden.filter((id) => id !== 'franchises'),
                      })
                    }
                  >
                    <Pin size={15} />
                    {draft.sagas.includes(s.id) ? 'Fixada' : 'Fixar'}
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="mr-auto"
            onClick={() => {
              set(defaults);
              fail('');
              select(0);
            }}
          >
            Restaurar padrão
          </button>
          <button type="button" onClick={close}>
            Cancelar
          </button>
          <button type="button" className="action-accent" onClick={submit}>
            {tv && <ControllerButton button="Menu" />}Salvar
          </button>
        </div>
      </div>
    </div>
  );
}
