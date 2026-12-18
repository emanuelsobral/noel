import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  ChevronLeft,
  Clock,
  Download,
  Layers,
  Play,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import { providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useConsoleKeyboard } from '../store/consoleKeyboardStore';
import { useUiStore } from '../store/uiStore';
import type { GameCardSummary } from '../types/ipc';
import { Loading, Notice } from './Feedback';
import { GameArtwork } from './GameArtwork';
import { dismissPanel } from './usePageMotion';

const settings = [
  ['appearance', 'Aparência e temas', 'cores fonte personalizar iluminação ambiente intensidade'],
  ['controller', 'Botões do modo Console', 'controle playstation xbox'],
  ['tray', 'Bandeja do Windows e modo leve', 'minimizar'],
  ['filters', 'Filtros da biblioteca', 'windows'],
  ['steam', 'Steam Web API', 'conta integração'],
  ['art', 'SteamGridDB', 'capas banners artes'],
  ['motion', 'Artes animadas', 'webm reprodução'],
  ['epic', 'Importar coleções da Epic', 'favoritos'],
  ['backup', 'Exportação e backup local', 'json csv'],
  ['database', 'Banco de dados', 'estatísticas'],
  ['security', 'Isolamento e segurança', 'privacidade'],
  ['paths', 'Caminhos locais', 'pastas'],
];
const pages = [
  ['/', 'Início'],
  ['/library', 'Biblioteca'],
  ['/installed', 'Instalados'],
  ['/achievements', 'Conquistas'],
  ['/statistics', 'Estatísticas e perfil'],
  ['/wishlist', 'Wishlist'],
  ['/storage', 'Armazenamento'],
  ['/integrations', 'Integrações'],
  ['/settings', 'Configurações'],
  ['/console', 'Modo Console'],
];
const categories = ['Tudo', 'Jogos', 'Aplicativos', 'Franquias', 'Coleções', 'Comandos'];
const historyKey = 'noel.search.v1';
function recent(): string[] {
  try {
    const data = JSON.parse(localStorage.getItem(historyKey) ?? '[]');
    return Array.isArray(data) ? data.filter((x) => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}
function fold(s: string) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
type Group = { name: string; games?: GameCardSummary[]; collection?: string };
type Result = {
  id: string;
  title: string;
  meta: string;
  game?: GameCardSummary;
  group?: Group;
  path?: string;
  keywords?: string;
  command?: () => void;
};
const filter = {
  search: null,
  provider_id: null,
  installed_only: false,
  favorites_only: false,
  include_hidden: false,
  volume_root: null,
  backlog_status: null,
  sort: 'playtime_desc',
} as const;
export function SearchTrigger() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const search = useUiStore((s) => s.search);
  const local = ['/library', '/installed'].includes(location.pathname);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (!document.querySelector('[aria-modal=true], dialog[open]')) setOpen(true);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <>
      <button
        type="button"
        className="desktop-search text-ink-secondary"
        aria-label="Busca global"
        aria-keyshortcuts="Control+k"
        onClick={() => setOpen(true)}
      >
        <Search size={17} />
        <span className="flex-1 truncate text-left">
          {local && search ? search : 'Buscar no NOEL'}
        </span>
        <kbd>Ctrl K</kbd>
      </button>
      {open && <GlobalSearch onClose={() => setOpen(false)} />}
    </>
  );
}
export function GlobalSearch({
  onClose,
  onGame,
}: {
  onClose: () => void;
  onGame?: (id: string) => void;
}) {
  const tv = !!onGame;
  const nav = useNavigate();
  const location = useLocation();
  const client = useQueryClient();
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [text, write] = useState('');
  const [category, choose] = useState(0);
  const [history, saveHistory] = useState(recent);
  const [group, expand] = useState<Group | null>(null);
  const [limit, more] = useState(20);
  const [install, promptInstall] = useState<GameCardSummary | null>(null);
  const [feedback, notify] = useState('');
  const term = fold(text);
  const commands = !tv && text.trimStart().startsWith('>');
  const tab = commands ? 5 : category;
  const games = useQuery({
    queryKey: ['games', 'home-layout'],
    queryFn: () => nexusApi.listGames(filter),
    staleTime: 60000,
  });
  const apps = useQuery({
    queryKey: ['games', 'search-software'],
    queryFn: () => nexusApi.listGames({ ...filter, software_only: true }),
    staleTime: 60000,
  });
  const dash = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => nexusApi.getDashboardSummary(),
    staleTime: 60000,
  });
  const collections = useQuery({
    queryKey: ['collections'],
    queryFn: () => nexusApi.listCollections(),
    staleTime: 60000,
  });
  const members = useQuery({
    queryKey: ['games', 'palette-collection', group?.collection],
    enabled: !!group?.collection,
    queryFn: () => nexusApi.listGames({ ...filter, collection_id: group?.collection }),
  });
  const detail = useQuery({
    queryKey: ['game-detail', install?.id],
    enabled: !!install,
    queryFn: () => nexusApi.getGameDetail(install?.id ?? ''),
  });
  const providers =
    detail.data?.provider_games.filter(
      (p) =>
        p.entitlement_type !== 'former_subscription' &&
        ['steam', 'epic', 'gog', 'ubisoft', 'ea', 'xbox'].includes(p.provider_id),
    ) ?? [];
  function remember(value: string) {
    const q = value.trim();
    if (!q) return;
    const next = [q, ...history.filter((x) => fold(x) !== fold(q))].slice(0, 8);
    saveHistory(next);
    try {
      localStorage.setItem(historyKey, JSON.stringify(next));
    } catch {}
  }
  const action = useMutation({
    mutationFn: async ({ game, provider }: { game: GameCardSummary; provider?: string }) => {
      if (provider) {
        await nexusApi.requestInstallGame(game.id, provider);
        return `Solicitação enviada para ${providerDisplayName(provider)}.`;
      }
      const event = await nexusApi.launchGame(game.id);
      useUiStore.getState().setLaunchStatus(event);
      if (event.state === 'failed') throw new Error(event.message);
      void client.invalidateQueries({ queryKey: ['games'] });
      void client.invalidateQueries({ queryKey: ['dashboard'] });
      return event.message || `Iniciando ${game.canonical_title}…`;
    },
    onSuccess: (msg) => {
      notify(msg);
      field.current?.focus();
      promptInstall(null);
    },
  });
  function reset() {
    more(20);
    notify('');
    if (!action.isPending) action.reset();
    panel.current?.querySelector('.palette-list')?.scrollTo?.(0, 0);
  }
  function change(q: string) {
    write(q);
    reset();
  }
  function select(i: number) {
    choose(i);
    expand(null);
    promptInstall(null);
    if (commands) write(text.trimStart().slice(1));
    reset();
    field.current?.focus();
  }
  function back() {
    if (install) {
      promptInstall(null);
      reset();
    } else if (group) {
      expand(null);
      reset();
    } else {
      dismissPanel(panel.current, onClose);
      return;
    }
    field.current?.focus();
  }
  function library() {
    remember(text);
    const ui = useUiStore.getState();
    if (category === 2) ui.setSoftwareOnly(true);
    if (category === 1) ui.setSoftwareOnly(false);
    ui.setSearch(text.trim());
    onClose();
    nav(location.pathname === '/installed' ? '/installed' : '/library');
  }
  useEffect(() => {
    const origin = document.activeElement;
    const fromMore = origin?.closest('#desktop-more');
    field.current?.focus();
    return () => {
      if (fromMore) document.querySelector<HTMLElement>('.desktop-nav button')?.focus();
      else if (origin instanceof HTMLElement && origin.isConnected)
        origin.focus({ preventScroll: true });
    };
  }, []);
  const index = useMemo(() => {
    const list: Result[] = [];
    function add(items: GameCardSummary[] | undefined, software = false) {
      for (const g of items ?? []) {
        if (g.is_hidden) continue;
        const app = software || g.game_kind === 'software';
        if (!group && tab !== 0 && tab !== (app ? 2 : 1)) continue;
        const provider = g.primary_provider_id
          ? providerDisplayName(g.primary_provider_id)
          : 'Local';
        list.push({
          id: `game:${g.id}`,
          title: g.canonical_title,
          game: g,
          meta: [
            app ? 'Aplicativo' : 'Jogo',
            provider,
            g.is_installed ? 'Instalado' : 'Não instalado',
          ].join(' · '),
        });
      }
    }
    if (group) {
      add(group.games ?? members.data);
      return list;
    }
    if (!tv && (tab === 0 || tab === 5)) {
      list.push({
        id: 'add',
        title: 'Adicionar jogo ou aplicativo',
        meta: 'Comando',
        command: () => useUiStore.getState().setManualModalOpen(true),
      });
      for (const [path, title] of pages) list.push({ id: path, title, path, meta: 'Abrir página' });
      for (const [id, title, keywords] of settings)
        list.push({ id, title, keywords, path: `/settings?section=${id}`, meta: 'Configurações' });
    }
    if (tab === 0 || tab === 3)
      for (const shelf of dash.data?.franchise_shelves ?? [])
        list.push({
          id: `saga:${shelf.id}`,
          title: shelf.name,
          meta: `Franquia · ${shelf.games.length} jogos`,
          group: { name: shelf.name, games: shelf.games },
        });
    if (tab === 0 || tab === 4)
      for (const col of collections.data ?? [])
        list.push({
          id: `collection:${col.id}`,
          title: col.name,
          meta: `Coleção · ${col.game_count} itens`,
          group: { name: col.name, collection: col.id },
        });
    if (tab <= 2) {
      add(games.data);
      add(
        apps.data?.filter((g) => g.game_kind === 'software'),
        true,
      );
    }
    return [...new Map(list.map((r) => [r.id, r])).values()];
  }, [games.data, apps.data, dash.data, collections.data, tab, tv, group, members.data]);
  const searchable = useMemo(
    () => index.map((r) => ({ r, name: fold(r.title), other: fold(r.keywords ?? '') })),
    [index],
  );
  const results = useMemo(() => {
    if (group || !term)
      return !group && tab === 0
        ? [...index].sort((a, b) => Number(!!b.game) - Number(!!a.game))
        : index;
    const words = term.split(' ');
    return searchable
      .flatMap(({ r, name, other }) => {
        if (!words.every((w) => name.includes(w) || other.includes(w))) return [];
        return [
          { r, rank: name === term ? 0 : name.startsWith(term) ? 1 : name.includes(term) ? 2 : 3 },
        ];
      })
      .sort((a, b) => a.rank - b.rank)
      .map((x) => x.r);
  }, [index, group, term, searchable, tab]);
  function activate(r: Result) {
    remember(text);
    if (r.group) {
      expand(r.group);
      reset();
      field.current?.focus();
      return;
    }
    onClose();
    if (r.game) {
      if (onGame) onGame(r.game.id);
      else nav(`/game/${r.game.id}`);
    } else if (r.path) nav(r.path);
    else r.command?.();
  }
  function run(game: GameCardSummary, provider?: string) {
    remember(text);
    notify('');
    if (!game.is_installed && !provider) {
      promptInstall(game);
      field.current?.focus();
      action.reset();
      return;
    }
    action.mutate({ game, provider });
  }
  function step(delta: number, all = false) {
    const items = Array.from(
      panel.current?.querySelectorAll<HTMLElement>(
        all ? 'input,button:not(:disabled)' : 'input,[data-hit]',
      ) ?? [],
    );
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(Math.max(at, 0) + delta + items.length) % items.length]?.focus();
  }
  useConsoleGamepad(
    {
      onUp: () => step(-1),
      onDown: () => step(1),
      onLeft: () => step(-1, true),
      onRight: () => step(1, true),
      onBack: back,
      onConfirm: () => {
        const el = document.activeElement;
        if (el === field.current && field.current && !field.current.readOnly)
          useConsoleKeyboard.getState().open(field.current);
        else if (el instanceof HTMLElement && panel.current?.contains(el)) el.click();
      },
      onActionX: () => {
        if (field.current && !field.current.readOnly)
          useConsoleKeyboard.getState().open(field.current);
      },
      onNextTab: () => select((tab + 1) % 5),
      onPrevTab: () => select((tab + 4) % 5),
    },
    !tv,
  );
  const queries = install
    ? [detail]
    : group
      ? group.collection
        ? [members]
        : []
      : tab === 5
        ? []
        : tab === 3
          ? [dash]
          : tab === 4
            ? [collections]
            : tab === 0
              ? [games, apps, dash, collections]
              : tab === 1
                ? [games]
                : [apps];
  const failed = queries.filter((q) => q.isError);
  const busy = queries.some((q) => q.isPending);
  const showHistory = !group && !text && tab === 0 && !!history.length;
  return createPortal(
    <div className="fixed inset-0 z-[155] flex justify-center bg-black/70 px-4 pt-[6vh]">
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Busca global"
        className="palette"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            back();
            return;
          }
          if (e.key === 'Tab') {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
            return;
          }
          if (tv && e.target !== field.current) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            step(e.key === 'ArrowDown' ? 1 : -1);
          }
          if (e.key === 'Enter' && e.target === field.current && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!tv && e.ctrlKey && !group && !install && tab <= 2) library();
            else if (!install && results[0] && (term || group || tab > 0)) activate(results[0]);
          }
        }}
      >
        <div className="flex items-center gap-3">
          {install || group ? (
            <button type="button" aria-label="Voltar" onClick={back}>
              <ChevronLeft />
            </button>
          ) : (
            <Search className="text-accent" />
          )}
          <input
            type="search"
            className="min-w-0 flex-1 bg-transparent py-2 text-lg outline-none"
            aria-label="Buscar no NOEL"
            placeholder={
              tv
                ? 'Buscar jogos, aplicativos e coleções'
                : 'Buscar no NOEL ou digitar > para comandos'
            }
            readOnly={!!group || !!install}
            ref={field}
            value={install?.canonical_title ?? group?.name ?? text}
            onChange={(e) => change(e.target.value)}
          />
          <button
            type="button"
            aria-label="Fechar busca"
            onClick={() => dismissPanel(panel.current, onClose)}
          >
            <X size={20} />
          </button>
        </div>
        {!group && !install && (
          <div className="flex flex-wrap gap-1">
            {categories.slice(0, tv ? 5 : 6).map((name, i) => (
              <button type="button" key={name} aria-pressed={tab === i} onClick={() => select(i)}>
                {name}
              </button>
            ))}
          </div>
        )}
        {feedback && <Notice tone="success">{feedback}</Notice>}
        {action.isError && <Notice tone="error">{String(action.error)}</Notice>}
        <div className="palette-list min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
          {failed.length > 0 && (
            <Notice
              tone="error"
              action={
                <button
                  type="button"
                  onClick={() => {
                    for (const q of failed) void q.refetch();
                  }}
                >
                  Tentar novamente
                </button>
              }
            >
              Parte da busca não pôde ser carregada.
            </Notice>
          )}
          {showHistory && (
            <>
              <div className="flex items-center justify-between text-sm text-ink-secondary">
                <span>Buscas recentes</span>
                <button
                  type="button"
                  onClick={() => {
                    saveHistory([]);
                    try {
                      localStorage.removeItem(historyKey);
                    } catch {}
                  }}
                >
                  Limpar histórico
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {history.map((q) => (
                  <button
                    type="button"
                    className="max-w-full"
                    key={q}
                    onClick={() => {
                      change(q);
                      field.current?.focus();
                    }}
                  >
                    <Clock size={14} />
                    <span className="truncate">{q}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          {busy && <Loading>Buscando…</Loading>}
          {install ? (
            <div className="space-y-2 py-4">
              <p>Escolha a plataforma para continuar a instalação.</p>
              {providers.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  data-hit
                  disabled={action.isPending}
                  onClick={() => run(install, p.provider_id)}
                >
                  <Download size={16} />
                  Abrir em {providerDisplayName(p.provider_id)}
                </button>
              ))}
              {detail.isSuccess && !providers.length && (
                <Notice tone="warning">
                  Sem instalação direta disponível. Confira as plataformas na ficha.
                </Notice>
              )}
              <button
                type="button"
                onClick={() =>
                  activate({
                    game: install,
                    id: install.id,
                    title: install.canonical_title,
                    meta: '',
                  })
                }
              >
                Abrir ficha
              </button>
            </div>
          ) : (
            <>
              <p role="status" className="py-2 text-sm text-ink-secondary">
                {results.length
                  ? results.length === 1
                    ? '1 resultado'
                    : `${results.length} resultados`
                  : busy
                    ? ''
                    : group
                      ? 'Nenhum item disponível.'
                      : 'Nenhum resultado. Tente outro nome ou categoria.'}
              </p>
              {results.slice(0, limit).map((r) => {
                const g = r.game;
                const cover = g ?? r.group?.games?.[0];
                return (
                  <div key={r.id} className="palette-row">
                    <button
                      type="button"
                      data-hit
                      className="min-w-0 flex-1 text-left"
                      onClick={() => activate(r)}
                    >
                      <span className="relative grid h-14 w-10 shrink-0 place-items-center overflow-hidden rounded-md bg-elevated text-accent">
                        {cover ? (
                          <GameArtwork
                            gameId={cover.id}
                            title={cover.canonical_title}
                            providerId={cover.primary_provider_id}
                            kind="cover"
                            hasArtwork={!!cover.cover_cache_path}
                            artworkPath={cover.cover_cache_path}
                            fit="poster"
                          />
                        ) : r.group ? (
                          <Layers size={21} />
                        ) : r.meta === 'Configurações' ? (
                          <Settings size={20} />
                        ) : (
                          <ArrowUpRight size={20} />
                        )}
                      </span>
                      <span className="min-w-0">
                        <strong className="block truncate text-base">{r.title}</strong>
                        <span className="block truncate text-sm text-ink-secondary">{r.meta}</span>
                      </span>
                    </button>
                    {g && (
                      <button
                        type="button"
                        className="shrink-0 text-accent"
                        disabled={action.isPending}
                        onClick={() => run(g)}
                      >
                        {g.is_installed ? <Play size={16} /> : <Download size={16} />}
                        {g.is_installed
                          ? g.game_kind === 'software'
                            ? 'Abrir'
                            : 'Jogar'
                          : 'Instalar'}
                      </button>
                    )}
                  </div>
                );
              })}
              {results.length > limit && (
                <button data-hit type="button" onClick={() => more(limit + 20)}>
                  Mostrar mais
                </button>
              )}
            </>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-subtle-border pt-2 text-sm text-ink-secondary">
          <span>
            {tv
              ? 'X / □ Buscar · LB / RB Categorias · B / ○ Voltar'
              : '↑ ↓ Navegar · Enter Abrir · Esc Voltar'}
          </span>
          {!tv && !group && !install && !commands && tab <= 2 && (
            <button type="button" onClick={library}>
              Filtrar na biblioteca · Ctrl + Enter
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
