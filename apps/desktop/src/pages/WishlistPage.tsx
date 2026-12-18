import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bookmark,
  ExternalLink,
  ImageIcon,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ArtworkMedia } from '../components/ArtworkMedia';
import { Notice } from '../components/Feedback';

import { nexusApi } from '../lib/ipc';
import type { WishlistItemView } from '../types/ipc';

const PRIORITY_LABELS: Record<number, { label: string; className: string }> = {
  1: {
    label: 'Alta (P1)',
    className: 'border-rose-400/45 bg-rose-500/15 text-rose-300',
  },
  2: {
    label: 'Média (P2)',
    className: 'border-amber-400/45 bg-amber-500/15 text-amber-300',
  },
  3: {
    label: 'Baixa (P3)',
    className: 'border-accent/40 bg-accent/15 text-ink-primary',
  },
};

const STORE_SUGGESTIONS = [
  'Steam',
  'GOG',
  'Epic Games',
  'Xbox / MS Store',
  'PlayStation',
  'Nintendo',
  'Itch.io',
];

function readCustomWishlistArt(): Record<string, string> {
  try {
    const raw = localStorage.getItem('nexus.wishlistArt');
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function formatPriceCents(cents: number | null, currency?: string | null): string | null {
  if (cents == null) return null;
  if (cents === 0) return 'Grátis';
  const code = (currency || 'BRL').toUpperCase();
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: code }).format(
      cents / 100,
    );
  } catch {
    return `${code} ${(cents / 100).toFixed(2)}`;
  }
}

function WishlistCardArt({
  steamAppId,
  customUrl,
  title,
}: {
  steamAppId: number | null;
  customUrl?: string | null;
  title: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const urls = [
    ...(customUrl ? [customUrl] : []),
    ...(steamAppId
      ? [
          `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/header.jpg`,
          `https://cdn.akamai.steamstatic.com/steam/apps/${steamAppId}/header.jpg`,
          `https://cdn.akamai.steamstatic.com/steam/apps/${steamAppId}/capsule_616x353.jpg`,
        ]
      : []),
  ];
  if (attempt >= urls.length) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-elevated to-canvas text-ink-secondary/50">
        <Bookmark className="h-9 w-9" />
      </div>
    );
  }
  return (
    <ArtworkMedia
      src={urls[attempt]}
      alt={title}
      className="h-full w-full object-cover"
      onError={() => setAttempt((a) => a + 1)}
    />
  );
}

export function WishlistPage() {
  const queryClient = useQueryClient();
  const [showAddForm, setShowAddForm] = useState(false);
  const [title, setTitle] = useState('');
  const [storeName, setStoreName] = useState('Steam');
  const [storeUrl, setStoreUrl] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [priority, setPriority] = useState(2);
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'steam' | 'manual' | 'discounted'>(
    'all',
  );
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [customArt, setCustomArt] = useState<Record<string, string>>(readCustomWishlistArt);
  const [artPickerItem, setArtPickerItem] = useState<WishlistItemView | null>(null);
  const artDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = artDialog.current;
    if (!artPickerItem || !modal) return;
    modal.showModal();
    return () => modal.close();
  }, [artPickerItem]);

  const [sgdbQuery, setSgdbQuery] = useState('');
  const [sgdbGames, setSgdbGames] = useState<Array<{ id: number; name: string }>>([]);
  const [sgdbSelectedGameId, setSgdbSelectedGameId] = useState<number | null>(null);
  const [sgdbAssets, setSgdbAssets] = useState<
    Array<{ id: number; url: string; thumb: string; mime?: string | null }>
  >([]);
  const [sgdbLoading, setSgdbLoading] = useState(false);

  const wishlistQuery = useQuery({
    queryKey: ['wishlist'],
    queryFn: nexusApi.listWishlistItems,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      nexusApi.createWishlistItem({
        title: title.trim(),
        store_name: storeName.trim() || null,
        store_url: storeUrl.trim() || null,
        target_price: targetPrice.trim() || null,
        priority,
        notes: notes.trim() || null,
      }),
    onSuccess: () => {
      setTitle('');
      setStoreUrl('');
      setTargetPrice('');
      setNotes('');
      setErrorMsg(null);
      setShowAddForm(false);
      setStatusMsg('Item adicionado à Wishlist.');
      void queryClient.invalidateQueries({ queryKey: ['wishlist'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => nexusApi.deleteWishlistItem(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['wishlist'] });
    },
  });

  const syncMutation = useMutation({
    mutationFn: () => nexusApi.syncSteamWishlist(),
    onSuccess: (summary) => {
      setErrorMsg(null);
      const extra = summary.notices[0] ? ` ${summary.notices[0]}` : '';
      setStatusMsg(
        `Sincronizado: ${summary.steam_synced} itens da Steam · ${summary.deals_updated} ofertas atualizadas.${extra}`,
      );
      void queryClient.invalidateQueries({ queryKey: ['wishlist'] });
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    },
  });

  const loadSgdbGameAssets = async (sgdbGameId: number) => {
    setSgdbSelectedGameId(sgdbGameId);
    setSgdbLoading(true);
    setSgdbAssets([]);
    try {
      let assets = await nexusApi.listSteamGridDbAssets(sgdbGameId, 'banner');
      if (!assets.length) {
        assets = await nexusApi.listSteamGridDbAssets(sgdbGameId, 'cover');
      }
      setSgdbAssets(
        assets
          .slice(0, 12)
          .map((a) => ({ id: a.id, url: a.url, thumb: a.thumb || a.url, mime: a.mime })),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSgdbLoading(false);
    }
  };

  const searchSgdbForWishlist = async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;
    setSgdbLoading(true);
    setSgdbAssets([]);
    setSgdbGames([]);
    setSgdbSelectedGameId(null);
    try {
      const games = await nexusApi.searchSteamGridDbGames(trimmed);
      const top = games.slice(0, 6).map((g) => ({ id: g.id, name: g.name }));
      setSgdbGames(top);
      if (!top.length) {
        setSgdbLoading(false);
        return;
      }
      await loadSgdbGameAssets(top[0].id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setSgdbLoading(false);
    }
  };

  const openSgdbPicker = async (item: WishlistItemView) => {
    setArtPickerItem(item);
    setSgdbQuery(item.title);
    await searchSgdbForWishlist(item.title);
  };

  const applyCustomArt = (itemId: string, url: string) => {
    setCustomArt((prev) => {
      const next = { ...prev, [itemId]: url };
      try {
        localStorage.setItem('nexus.wishlistArt', JSON.stringify(next));
      } catch {
        /* ignore quota */
      }
      return next;
    });
    setArtPickerItem(null);
    setStatusMsg('Arte do SteamGridDB aplicada.');
  };

  const items = wishlistQuery.data ?? [];

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (sourceFilter === 'steam' && item.source !== 'steam') return false;
      if (sourceFilter === 'manual' && item.source === 'steam') return false;
      if (
        sourceFilter === 'discounted' &&
        !(item.discount_percent || item.best_deal_discount_percent)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.store_name ?? '').toLowerCase().includes(q) ||
        (item.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [items, search, sourceFilter]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Informe o nome do jogo para adicionar à Wishlist.');
      return;
    }
    createMutation.mutate();
  };

  return (
    <div className="utility-screen min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-canvas p-6 text-ink-primary">
      <div className="mx-auto w-full max-w-[1920px] space-y-6 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-subtle-border pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Bookmark className="h-5 w-5 text-accent" />
              <h1
                className="text-2xl font-extrabold tracking-tight text-ink-primary"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Lista de desejos ({items.length})
              </h1>
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              Acompanhe preços em reais, ofertas e o histórico dos jogos que você quer comprar.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-subtle-border bg-elevated px-4 py-2 text-xs font-semibold text-ink-primary transition hover:border-accent"
            >
              <Plus className="h-4 w-4" />
              Adicionar manual
            </button>
            <button
              type="button"
              disabled={syncMutation.isPending}
              onClick={() => syncMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-xl action-accent px-4 py-2 text-xs font-bold transition"
            >
              <RefreshCw
                className={`h-4 w-4 ${syncMutation.isPending ? 'motion-safe:animate-spin' : ''}`}
              />
              {syncMutation.isPending ? 'Sincronizando…' : 'Sincronizar Steam & Ofertas'}
            </button>
          </div>
        </div>

        {statusMsg && (
          <Notice
            className="mt-3"
            tone="success"
            action={
              <button
                type="button"
                aria-label="Fechar aviso"
                onClick={() => setStatusMsg(null)}
                className="text-ink-secondary hover:text-ink-primary"
              >
                <X className="h-4 w-4" />
              </button>
            }
          >
            {statusMsg}
          </Notice>
        )}
        {errorMsg && (
          <Notice className="my-2" tone="error">
            {errorMsg}
          </Notice>
        )}

        {showAddForm && (
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-2xl border border-subtle-border bg-surface p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-ink-primary">Adicionar item manual</h2>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="text-xs text-ink-secondary hover:text-ink-primary"
              >
                Fechar
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label htmlFor="wl-title" className="block text-[11px] text-ink-secondary">
                  Título do jogo *
                </label>
                <input
                  id="wl-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Hollow Knight: Silksong"
                  className="mt-1 w-full rounded-xl border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="wl-store" className="block text-[11px] text-ink-secondary">
                  Loja / Plataforma
                </label>
                <input
                  id="wl-store"
                  type="text"
                  list="wl-store-list"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary focus:border-accent focus:outline-none"
                />
                <datalist id="wl-store-list">
                  {STORE_SUGGESTIONS.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              <div>
                <label htmlFor="wl-price" className="block text-[11px] text-ink-secondary">
                  Preço-alvo (opcional)
                </label>
                <input
                  id="wl-price"
                  type="text"
                  value={targetPrice}
                  onChange={(e) => setTargetPrice(e.target.value)}
                  placeholder="Ex.: R$ 59,90"
                  className="mt-1 w-full rounded-xl border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="wl-url" className="block text-[11px] text-ink-secondary">
                  URL da loja (opcional)
                </label>
                <input
                  id="wl-url"
                  type="url"
                  value={storeUrl}
                  onChange={(e) => setStoreUrl(e.target.value)}
                  placeholder="https://store.steampowered.com/app/..."
                  className="mt-1 w-full rounded-xl border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="wl-priority" className="block text-[11px] text-ink-secondary">
                  Prioridade
                </label>
                <select
                  id="wl-priority"
                  value={priority}
                  onChange={(e) => setPriority(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary focus:border-accent focus:outline-none"
                >
                  <option value={1}>Alta (1)</option>
                  <option value={2}>Média (2)</option>
                  <option value={3}>Baixa (3)</option>
                </select>
              </div>
              <div>
                <label htmlFor="wl-notes" className="block text-[11px] text-ink-secondary">
                  Notas (opcional)
                </label>
                <input
                  id="wl-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex.: esperar promoção de 50%"
                  className="mt-1 w-full rounded-xl border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary focus:border-accent focus:outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-xl action-accent px-5 py-2 text-xs font-bold transition"
              >
                <Plus className="h-4 w-4" />
                {createMutation.isPending ? 'Salvando…' : 'Salvar na Wishlist'}
              </button>
            </div>
          </form>
        )}

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-secondary" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar Wishlist por título ou loja..."
              className="w-full rounded-xl border border-subtle-border bg-surface py-2 pl-9 pr-3 text-xs text-ink-primary focus:border-accent focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['all', 'Todos'],
                ['discounted', 'Em promoção'],
                ['steam', 'Steam'],
                ['manual', 'Manual'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSourceFilter(key)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  sourceFilter === key
                    ? 'border-accent bg-accent/15 text-ink-primary'
                    : 'border-subtle-border bg-surface text-ink-secondary hover:text-ink-primary'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Visual Cards Grid */}
        {filteredItems.length === 0 ? (
          <div className="rounded-2xl border border-subtle-border bg-surface p-10 text-center text-sm text-ink-secondary">
            Nenhum item encontrado. Clique em <strong>Sincronizar Steam &amp; Ofertas</strong> ou
            adicione manualmente.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredItems.map((item) => {
              const bestDiscount = Math.max(
                item.best_deal_discount_percent ?? 0,
                item.discount_percent ?? 0,
              );
              const prio = PRIORITY_LABELS[item.priority] ?? PRIORITY_LABELS[2];
              const steamPrice = formatPriceCents(item.current_price_cents, item.currency);
              const bestPrice = formatPriceCents(item.best_deal_price_cents, item.currency);
              const lowPrice = formatPriceCents(item.historical_low_cents, item.currency);

              return (
                <article
                  key={item.id}
                  className="perf-card group flex flex-col overflow-hidden rounded-2xl border border-subtle-border bg-surface transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/70 hover:shadow-xl"
                >
                  <div className="relative aspect-video w-full overflow-hidden bg-black/70">
                    <WishlistCardArt
                      key={`${item.id}:${customArt[item.id] ?? ''}`}
                      steamAppId={item.steam_appid}
                      customUrl={customArt[item.id]}
                      title={item.title}
                    />
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface via-surface/15 to-transparent" />
                    <div className="absolute inset-x-2.5 top-2.5 flex items-start justify-between gap-2">
                      <span className="rounded-lg border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] font-bold uppercase text-white backdrop-blur-md">
                        {item.source === 'steam' ? 'Steam' : 'Manual'}
                      </span>
                      {bestDiscount > 0 && (
                        <span className="rounded-lg bg-emerald-500/90 px-2.5 py-0.5 text-xs font-extrabold text-black shadow">
                          -{bestDiscount}%
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="line-clamp-2 text-sm font-bold text-ink-primary">
                          {item.title}
                        </h3>
                        <span
                          className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${prio.className}`}
                        >
                          {prio.label}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-xl border border-subtle-border bg-canvas/70 px-2.5 py-2">
                          <p className="text-[10px] text-ink-secondary">Steam atual</p>
                          <p className="mt-0.5 font-bold text-ink-primary">{steamPrice ?? '—'}</p>
                        </div>
                        <div className="rounded-xl border border-subtle-border bg-canvas/70 px-2.5 py-2">
                          <p className="truncate text-[10px] text-ink-secondary">
                            {item.best_deal_store ? item.best_deal_store : 'Menor histórico'}
                          </p>
                          <p className="mt-0.5 font-bold text-emerald-300">
                            {bestPrice ?? lowPrice ?? '—'}
                          </p>
                        </div>
                      </div>

                      {item.target_price && (
                        <p className="mt-2 inline-flex items-center gap-1 text-[11px] text-ink-secondary">
                          <Tag className="h-3 w-3 text-accent" />
                          Meta: {item.target_price}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-subtle-border pt-3">
                      {item.best_deal_url && (
                        <button
                          type="button"
                          onClick={() => void nexusApi.openExternalUrl(item.best_deal_url ?? '')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Oferta
                        </button>
                      )}
                      {item.store_url && (
                        <button
                          type="button"
                          onClick={() => void nexusApi.openExternalUrl(item.store_url ?? '')}
                          className="inline-flex items-center gap-1 rounded-lg border border-subtle-border bg-elevated px-2.5 py-1 text-[11px] font-medium text-ink-primary hover:border-accent"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Loja
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void openSgdbPicker(item)}
                        title="Escolher arte no SteamGridDB"
                        className="inline-flex items-center gap-1 rounded-lg border border-subtle-border bg-elevated px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:border-accent hover:text-ink-primary"
                      >
                        <ImageIcon className="h-3 w-3" />
                        Arte
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteMutation.mutate(item.id)}
                        aria-label={`Remover ${item.title} da Wishlist`}
                        className="ml-auto rounded-lg border border-subtle-border bg-canvas p-1.5 text-ink-secondary hover:border-status-danger hover:text-status-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {artPickerItem && (
        <dialog
          ref={artDialog}
          onCancel={() => setArtPickerItem(null)}
          aria-modal="true"
          aria-label={`Arte para ${artPickerItem.title}`}
          className="m-auto max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-surface text-ink-primary backdrop:bg-black/80 backdrop:backdrop-blur-md"
        >
          <div className="w-full max-w-2xl rounded-3xl border border-subtle-border bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-lg font-bold text-ink-primary">
                Escolher arte (SteamGridDB) · {artPickerItem.title}
              </h2>
              <button
                type="button"
                aria-label="Fechar seleção de arte"
                onClick={() => setArtPickerItem(null)}
                className="rounded-lg border border-subtle-border bg-canvas p-1.5 text-ink-secondary hover:text-ink-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void searchSgdbForWishlist(sgdbQuery);
              }}
              className="mt-4 flex gap-2"
            >
              <input
                type="text"
                value={sgdbQuery}
                onChange={(e) => setSgdbQuery(e.target.value)}
                placeholder="Digite outro nome para buscar no SteamGridDB…"
                className="flex-1 rounded-xl border border-subtle-border bg-canvas px-3.5 py-2 text-xs text-ink-primary focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={sgdbLoading || !sgdbQuery.trim()}
                className="rounded-xl action-accent px-4 py-2 text-xs font-bold transition"
              >
                Buscar
              </button>
            </form>
            {sgdbGames.length > 1 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {sgdbGames.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => void loadSgdbGameAssets(g.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                      sgdbSelectedGameId === g.id
                        ? 'border-accent bg-accent/15 text-ink-primary'
                        : 'border-subtle-border bg-canvas text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    {g.name}
                  </button>
                ))}
              </div>
            )}
            <div className="mt-4">
              {sgdbLoading ? (
                <p className="text-xs text-ink-secondary">Buscando artes no SteamGridDB…</p>
              ) : sgdbAssets.length === 0 ? (
                <p className="text-xs text-ink-secondary">
                  Nenhuma arte encontrada. Tente simplificar o nome na busca acima.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {sgdbAssets.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => applyCustomArt(artPickerItem.id, asset.url)}
                      className="overflow-hidden rounded-xl border border-subtle-border bg-canvas transition hover:border-accent"
                    >
                      <span className="block aspect-video">
                        <ArtworkMedia
                          src={asset.url}
                          thumb={asset.thumb}
                          mime={asset.mime}
                          alt={`Arte ${asset.id}`}
                          className="h-full w-full object-cover"
                        />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
