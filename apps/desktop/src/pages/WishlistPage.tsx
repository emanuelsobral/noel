import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, ExternalLink, Plus, Search, Tag, Trash2 } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { formatDateTimePtBr } from '../lib/format';
import { nexusApi } from '../lib/ipc';

const PRIORITY_LABELS: Record<number, { label: string; className: string }> = {
  3: {
    label: 'Alta prioridade',
    className: 'border-[#F05D6C]/45 bg-[#F05D6C]/15 text-[#F7A3AC]',
  },
  2: {
    label: 'Prioridade média',
    className: 'border-[#F5B749]/45 bg-[#F5B749]/15 text-[#F5B749]',
  },
  1: {
    label: 'Baixa prioridade',
    className: 'border-[#4C82FF]/40 bg-[#4C82FF]/15 text-[#CFE0FF]',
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

export function WishlistPage() {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [storeName, setStoreName] = useState('Steam');
  const [storeUrl, setStoreUrl] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [priority, setPriority] = useState(2);
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const items = wishlistQuery.data ?? [];

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (priorityFilter != null && item.priority !== priorityFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.store_name ?? '').toLowerCase().includes(q) ||
        (item.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [items, search, priorityFilter]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('Informe o nome do jogo para adicionar à Wishlist.');
      return;
    }
    createMutation.mutate();
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B3D] pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Bookmark className="h-5 w-5 text-[#4C82FF]" />
              <h1
                className="text-xl font-semibold tracking-tight text-[#EEF2FA]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Lista de Desejos (Wishlist Local)
              </h1>
            </div>
            <p className="mt-1 text-xs text-[#94A0B8]">
              Acompanhe jogos que você planeja comprar em qualquer loja (Steam, GOG, Epic, consoles)
              com preço-alvo, prioridade e anotações — 100% offline no banco do NEXUS.
            </p>
          </div>
          <span className="rounded-lg border border-[#232B3D] bg-[#11151E] px-3 py-1.5 text-xs font-semibold tabular-nums text-[#EEF2FA]">
            {items.length} {items.length === 1 ? 'jogo salvo' : 'jogos salvos'}
          </span>
        </div>

        {/* Add form */}
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-[#EEF2FA]">Adicionar à Wishlist</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label htmlFor="wl-title" className="block text-[11px] text-[#94A0B8]">
                Título do jogo *
              </label>
              <input
                id="wl-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Hollow Knight: Silksong"
                className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="wl-store" className="block text-[11px] text-[#94A0B8]">
                Loja / Plataforma
              </label>
              <input
                id="wl-store"
                type="text"
                list="wl-store-list"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="Steam, GOG..."
                className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA] focus:border-[#4C82FF] focus:outline-none"
              />
              <datalist id="wl-store-list">
                {STORE_SUGGESTIONS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="wl-price" className="block text-[11px] text-[#94A0B8]">
                Preço-alvo (opcional)
              </label>
              <input
                id="wl-price"
                type="text"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                placeholder="Ex.: R$ 59,90"
                className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="wl-url" className="block text-[11px] text-[#94A0B8]">
                URL da página da loja (opcional)
              </label>
              <input
                id="wl-url"
                type="url"
                value={storeUrl}
                onChange={(e) => setStoreUrl(e.target.value)}
                placeholder="https://store.steampowered.com/app/..."
                className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="wl-priority" className="block text-[11px] text-[#94A0B8]">
                Prioridade
              </label>
              <select
                id="wl-priority"
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA]"
              >
                <option value={3}>Alta</option>
                <option value={2}>Média</option>
                <option value={1}>Baixa</option>
              </select>
            </div>

            <div>
              <label htmlFor="wl-notes" className="block text-[11px] text-[#94A0B8]">
                Anotação (opcional)
              </label>
              <input
                id="wl-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex.: Esperar promoção de inverno"
                className="mt-1 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
              />
            </div>
          </div>

          {errorMsg && <p className="text-xs text-[#F7A3AC]">{errorMsg}</p>}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {createMutation.isPending ? 'Adicionando...' : 'Adicionar à lista'}
            </button>
          </div>
        </form>

        {/* Search & Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6E7C99]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar na Wishlist..."
              className="w-full rounded-lg border border-[#232B3D] bg-[#11151E] py-2 pl-9 pr-3 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5">
            {[
              { val: null, label: 'Todas' },
              { val: 3, label: 'Alta' },
              { val: 2, label: 'Média' },
              { val: 1, label: 'Baixa' },
            ].map((opt) => (
              <button
                key={String(opt.val)}
                type="button"
                onClick={() => setPriorityFilter(opt.val)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  priorityFilter === opt.val
                    ? 'border-[#4C82FF] bg-[#4C82FF]/15 text-[#EEF2FA]'
                    : 'border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* List */}
        {wishlistQuery.isLoading ? (
          <div className="space-y-3">
            {['w1', 'w2', 'w3'].map((k) => (
              <div key={k} className="h-20 animate-pulse rounded-xl bg-[#11151E]" />
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-10 text-center">
            <Bookmark className="mx-auto h-8 w-8 text-[#4C82FF]/60" />
            <p className="mt-3 text-sm font-semibold text-[#EEF2FA]">
              {items.length === 0
                ? 'Sua Wishlist local ainda está vazia'
                : 'Nenhum jogo encontrado com esse filtro'}
            </p>
            <p className="mt-1 text-xs text-[#94A0B8]">
              Use o formulário acima para registrar seus próximos títulos desejados.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredItems.map((item) => {
              const prio = PRIORITY_LABELS[item.priority] ?? PRIORITY_LABELS[2];
              const storeUrl = item.store_url;
              const hasValidUrl = Boolean(
                storeUrl && (storeUrl.startsWith('https://') || storeUrl.startsWith('http://')),
              );
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#232B3D] bg-[#11151E] p-4 transition hover:border-[#344260]"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#EEF2FA]">{item.title}</h3>
                      <span
                        className={`rounded border px-2 py-0.5 text-[10px] font-medium ${prio.className}`}
                      >
                        {prio.label}
                      </span>
                      {item.store_name && (
                        <span className="rounded border border-[#232B3D] bg-[#0D1017] px-2 py-0.5 text-[10px] text-[#CBD5E8]">
                          {item.store_name}
                        </span>
                      )}
                      {item.target_price && (
                        <span className="inline-flex items-center gap-1 rounded border border-[#2FD187]/35 bg-[#2FD187]/10 px-2 py-0.5 text-[10px] font-semibold text-[#2FD187]">
                          <Tag className="h-2.5 w-2.5" />
                          Alvo: {item.target_price}
                        </span>
                      )}
                    </div>
                    {item.notes && <p className="text-xs text-[#94A0B8]">{item.notes}</p>}
                    <p className="text-[10px] text-[#6E7C99]">
                      Adicionado em {formatDateTimePtBr(item.created_at)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {hasValidUrl && storeUrl && (
                      <button
                        type="button"
                        onClick={() => void nexusApi.openExternalUrl(storeUrl)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-1.5 text-xs font-medium text-[#EEF2FA] hover:border-[#4C82FF]"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-[#4C82FF]" />
                        Abrir loja
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Remover ${item.title} da wishlist`}
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(item.id)}
                      className="rounded-lg border border-[#F05D6C]/40 bg-[#F05D6C]/10 p-2 text-[#F7A3AC] hover:bg-[#F05D6C]/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
