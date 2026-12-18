import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Notice } from '../components/Feedback';
import { nexusApi } from '../lib/ipc';
import type { DescriptionCandidate, GameDetail } from '../types/ipc';
import { ControllerButton } from './ControllerButton';

const SOURCES: Record<string, string> = {
  screenscraper: 'ScreenScraper',
  wikipedia: 'Wikipedia',
  igdb: 'IGDB',
  rawg: 'RAWG',
  steam: 'Steam',
  gog: 'GOG',
  manual: 'Edição manual',
};
export function DescriptionSourceLabel({ gameId }: { gameId: string }) {
  const source = useQuery({
    queryKey: ['description-provenance', gameId],
    queryFn: () => nexusApi.getDescriptionProvenance(gameId),
  });
  const item = source.data;
  const [error, setError] = useState('');
  if (!item) return null;
  return (
    <div className="mt-3 text-sm text-ink-secondary">
      <p>
        {item.attribution} · {item.language}
        {item.translated ? ' · Tradução automática (DeepL)' : ''}
        {item.manual ? ' · Editada por você, protegida de atualização automática' : ''}
      </p>
      <p>Referência: {item.source_title}</p>
      {item.source_url && (
        <button
          type="button"
          data-console-action
          className="mt-1 text-accent underline"
          onClick={() =>
            void nexusApi.openExternalUrl(item.source_url).catch((err) => setError(String(err)))
          }
        >
          Ver fonte e créditos
        </button>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

export function DescriptionEditor({ game, onClose }: { game: GameDetail; onClose: () => void }) {
  const client = useQueryClient();
  const [query, setQuery] = useState(game.canonical_title);
  const [text, setText] = useState(game.description ?? '');
  const [selected, setSelected] = useState<DescriptionCandidate | null>(null);
  const status = useQuery({
    queryKey: ['description-credentials'],
    queryFn: nexusApi.descriptionCredentialsStatus,
  });
  const search = useMutation({
    mutationFn: () => nexusApi.searchGameDescriptions(game.id, query.trim()),
    onSuccess: () => setSelected(null),
  });
  const saved = (result: GameDetail) => {
    client.setQueryData(['game-detail', game.id], result);
    void client.invalidateQueries({ queryKey: ['description-provenance', game.id] });
    void client.invalidateQueries({ queryKey: ['dashboard'] });
    onClose();
  };
  const apply = useMutation({
    mutationFn: (translate: boolean) =>
      nexusApi.applyGameDescription(game.id, selected?.id ?? '', translate),
    onSuccess: saved,
  });
  const manual = useMutation({
    mutationFn: () => nexusApi.saveManualDescription(game.id, text),
    onSuccess: saved,
  });
  const media = useMutation({
    mutationFn: () => nexusApi.refreshGameMedia(game.id, selected?.id ?? null),
    onSuccess: (result) => {
      client.setQueryData(['game-media', game.id], result);
      onClose();
    },
  });
  const busy = media.isPending || apply.isPending || manual.isPending;
  const error = media.error || search.error || apply.error || manual.error || status.error;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Descrição e fontes do jogo"
      className="fixed inset-0 z-[80] flex flex-col bg-canvas text-ink-primary"
    >
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-subtle-border px-10 py-5">
        <div>
          <h2 className="text-2xl font-bold">Descrição e mídia · {game.canonical_title}</h2>
          <p className="text-sm text-ink-secondary">
            Identifique o jogo original da Recomp ou a edição correta antes de aplicar.
          </p>
        </div>
        <button type="button" className="console-button" onClick={onClose}>
          Voltar <ControllerButton button="B" />
        </button>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto px-10 py-6">
        <p className="mb-4 text-sm text-ink-secondary">
          As chaves de API ficam em Configurações → APIs de descrições, imagens e notas.
        </p>
        {error && (
          <Notice tone="error" className="my-3">
            {String(error)}
          </Notice>
        )}
        <div className="grid gap-8 lg:grid-cols-2">
          <section>
            <form
              className="mb-4 flex gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (query.trim().length >= 2 && !search.isPending) search.mutate();
              }}
            >
              <label className="flex-1">
                Nome do jogo original
                <input
                  className="mt-2 w-full rounded-lg bg-elevated p-3"
                  value={query}
                  maxLength={200}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <button
                type="submit"
                className="console-button self-end"
                disabled={query.trim().length < 2 || search.isPending}
              >
                {search.isPending ? 'Buscando…' : 'Buscar fontes'}
              </button>
            </form>
            <p className="mb-4 text-sm text-ink-secondary">
              Ordem: ScreenScraper em português, Wikipedia em português, IGDB e RAWG (imagens e
              notas). Os resultados podem incluir remakes ou jogos de outras plataformas: confira o
              título e a descrição.
            </p>
            {search.data?.notices.map((message) => (
              <p key={message} className="mb-2 text-sm text-ink-secondary">
                {message}
              </p>
            ))}
            {search.data && !search.data.candidates.length && (
              <p>
                Nenhuma referência encontrada. Tente outro nome ou escreva uma descrição manual.
              </p>
            )}
            <div className="space-y-3">
              {search.data?.candidates.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected?.id === item.id}
                  onClick={() => setSelected(item)}
                  className={`w-full rounded-xl border p-4 text-left ${selected?.id === item.id ? 'border-accent bg-elevated' : 'border-subtle-border bg-surface'}`}
                >
                  <strong>{item.title}</strong>
                  <p className="mt-1 text-sm text-accent">
                    {SOURCES[item.source] ?? item.source} · {item.language}
                  </p>
                  <p className="mt-2 line-clamp-3 text-sm text-ink-secondary">{item.text}</p>
                </button>
              ))}
            </div>
          </section>
          <section className="space-y-5">
            {selected && (
              <div className="rounded-xl border border-subtle-border bg-surface p-5">
                <h3 className="text-xl font-bold">{selected.title}</h3>
                <p className="my-4 max-h-60 overflow-auto whitespace-pre-line">{selected.text}</p>
                <p className="text-sm text-ink-secondary">
                  {selected.attribution} · {selected.language}
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  {(selected.source === 'igdb' || selected.source === 'rawg') && (
                    <button
                      type="button"
                      className="console-button"
                      disabled={busy}
                      onClick={() => media.mutate()}
                    >
                      {media.isPending ? 'Buscando imagens…' : 'Vincular imagens e avaliações'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="console-button console-primary"
                    disabled={busy || !selected.text.trim()}
                    onClick={() => apply.mutate(false)}
                  >
                    Usar esta descrição
                  </button>
                  {selected.language !== 'pt-BR' && (
                    <button
                      type="button"
                      className="console-button"
                      disabled={busy || !status.data?.includes('deepl_key')}
                      onClick={() => apply.mutate(true)}
                    >
                      Traduzir para pt-BR e aplicar
                    </button>
                  )}
                </div>
              </div>
            )}
            <label className="block">
              Editar descrição manualmente
              <textarea
                className="mt-2 min-h-48 w-full rounded-xl bg-elevated p-4"
                value={text}
                maxLength={16000}
                onChange={(event) => setText(event.target.value)}
              />
            </label>
            <p className="text-sm text-ink-secondary">
              Sua edição será preservada nas atualizações automáticas. Aplicar outro resultado
              substitui a descrição atual.
            </p>
            <button
              type="button"
              className="console-button"
              disabled={!text.trim() || busy}
              onClick={() => manual.mutate()}
            >
              Salvar edição manual
            </button>
          </section>
        </div>
      </main>
    </div>
  );
}
