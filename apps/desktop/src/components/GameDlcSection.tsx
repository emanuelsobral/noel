import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, Package } from 'lucide-react';
import { useState } from 'react';
import { nexusApi } from '../lib/ipc';

function DlcArt({
  appid,
  headerUrl,
  name,
  isEpic,
}: {
  appid: number;
  headerUrl: string;
  name: string;
  isEpic: boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  const urls = isEpic
    ? [headerUrl].filter(Boolean)
    : [
        headerUrl,
        `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/header.jpg`,
        `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/capsule_616x353.jpg`,
      ].filter(Boolean);
  if (attempt >= urls.length) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-elevated to-canvas text-ink-secondary/50">
        <Package className="h-8 w-8" />
      </div>
    );
  }
  return (
    <img
      loading="lazy"
      src={urls[attempt]}
      alt={name}
      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      onError={() => setAttempt((a) => a + 1)}
    />
  );
}

function formatPrice(cents: number | null, currency?: string | null): string | null {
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

export function GameDlcSection({
  gameId,
  providerId,
  consoleMode = false,
}: {
  gameId: string;
  providerId?: string | null;
  consoleMode?: boolean;
}) {
  const query = useQuery({
    queryKey: ['game-dlcs', gameId, providerId ?? 'auto'],
    queryFn: () => nexusApi.getGameDlcs(gameId, providerId ?? null),
    staleTime: 10 * 60 * 1000,
  });

  const data = query.data;
  if (query.isPending || query.isError || !data || !data.supported || data.total_count === 0) {
    return null;
  }

  const isEpic = data.provider_id === 'epic';
  const heading = isEpic
    ? data.installed_count > 0
      ? `DLCs na Epic (${data.installed_count} instaladas de ${data.total_count})`
      : `DLCs na sua conta Epic (${data.total_count})`
    : data.installed_count > 0
      ? `DLCs (${data.installed_count} instaladas de ${data.total_count})`
      : `DLCs na Steam (${data.total_count})`;

  return (
    <section
      className={
        consoleMode ? 'mt-8' : 'mt-8 rounded-xl border border-subtle-border bg-surface p-5'
      }
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Package className="h-5 w-5 text-accent" />
          <h3 className="text-xl font-bold">{heading}</h3>
        </div>
        <p className="text-xs text-ink-secondary">
          {data.notice ??
            (!isEpic && data.installed_count === 0
              ? 'DLCs de licença/conta não são expostas pela API pública da Steam.'
              : '')}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.items.map((dlc) => {
          const price = formatPrice(dlc.price_cents, dlc.currency);
          return (
            <button
              key={`${data.provider_id ?? 'dlc'}-${dlc.appid}-${dlc.name}`}
              type="button"
              data-console-action={consoleMode ? '' : undefined}
              onClick={() => void nexusApi.openExternalUrl(dlc.store_url)}
              className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-all ${
                dlc.installed
                  ? 'border-emerald-400/35 bg-emerald-500/5 hover:border-emerald-400/60'
                  : 'border-subtle-border bg-canvas/70 hover:border-accent/60'
              }`}
            >
              <div className="relative aspect-video w-full overflow-hidden bg-black/70">
                <DlcArt
                  appid={dlc.appid}
                  headerUrl={dlc.header_url}
                  name={dlc.name}
                  isEpic={isEpic}
                />
                <span
                  className={`absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold backdrop-blur-md ${
                    dlc.installed
                      ? 'border-emerald-400/40 bg-emerald-500/85 text-black'
                      : 'border-white/15 bg-black/70 text-white/90'
                  }`}
                >
                  {dlc.installed ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      Instalada
                    </>
                  ) : isEpic ? (
                    'Conta Epic'
                  ) : data.installed_count > 0 ? (
                    'Não instalada'
                  ) : (
                    'Steam DLC'
                  )}
                </span>
                {dlc.discount_percent ? (
                  <span className="absolute top-2.5 right-2.5 rounded-lg bg-emerald-500/90 px-2 py-0.5 text-[11px] font-extrabold text-black">
                    -{dlc.discount_percent}%
                  </span>
                ) : null}
              </div>
              <div className="flex flex-1 items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink-primary">{dlc.name}</p>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    {dlc.installed
                      ? 'Disponível localmente'
                      : isEpic
                        ? 'Na sua biblioteca Epic'
                        : (price ?? 'Ver na Steam')}
                  </p>
                </div>
                <ExternalLink className="h-4 w-4 shrink-0 text-ink-secondary opacity-60 group-hover:opacity-100" />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
