import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, RefreshCw } from 'lucide-react';

import { CAPABILITY_STATUS_LABELS, formatDateTimePtBr, IMPLEMENTATION_LABELS } from '../lib/format';
import { nexusApi } from '../lib/ipc';

export function IntegrationsPage() {
  const queryClient = useQueryClient();

  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: () => nexusApi.listProviders(),
  });

  const refreshProvider = useMutation({
    mutationFn: (providerId?: string) => nexusApi.runDiscovery(providerId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['volumes'] });
    },
  });

  const providers = providersQuery.data ?? [];
  const implemented = providers.filter((p) => p.implementation_status !== 'planned');
  const planned = providers.filter((p) => p.implementation_status === 'planned');

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B3D] pb-4">
        <div>
          <h1
            className="text-xl font-semibold tracking-tight text-[#EEF2FA]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Central de integrações
          </h1>
          <p className="mt-1 text-xs text-[#94A0B8]">
            Estados de implementação, detecção local e sincronização são exibidos separadamente.
          </p>
        </div>

        <button
          type="button"
          disabled={refreshProvider.isPending}
          onClick={() => refreshProvider.mutate(undefined)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshProvider.isPending ? 'animate-spin' : ''}`} />
          Detectar todos os ativos
        </button>
      </div>

      <section className="mt-6">
        <h2 className="text-sm font-semibold text-[#EEF2FA]">
          Provedores implementados nesta fase ({implemented.length})
        </h2>
        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {implemented.map((p) => (
            <article key={p.id} className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-[#EEF2FA]">{p.display_name}</h3>
                    <span className="rounded bg-[#2FD187]/15 px-2 py-0.5 text-[11px] font-medium text-[#2FD187]">
                      {IMPLEMENTATION_LABELS[p.implementation_status]}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#94A0B8]">
                    Adaptador v{p.adapter_version} ·{' '}
                    {p.client_detected ? 'Cliente detectado' : 'Cliente não detectado'}
                    {p.client_version ? ` (v${p.client_version})` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={refreshProvider.isPending}
                  onClick={() => refreshProvider.mutate(p.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-1.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Atualizar
                </button>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 rounded-lg border border-[#232B3D]/70 bg-[#0D1017] p-3 text-xs">
                <div>
                  <span className="text-[#6E7C99]">Instalados</span>
                  <p className="tabular-nums mt-0.5 text-sm font-semibold text-[#2FD187]">
                    {p.installed_games_count}
                  </p>
                </div>
                <div>
                  <span className="text-[#6E7C99]">No catálogo</span>
                  <p className="tabular-nums mt-0.5 text-sm font-semibold text-[#EEF2FA]">
                    {p.total_games_count}
                  </p>
                </div>
                <div>
                  <span className="text-[#6E7C99]">Última sincronização</span>
                  <p className="mt-0.5 text-xs text-[#EEF2FA]">
                    {formatDateTimePtBr(p.last_synced_at)}
                  </p>
                </div>
              </div>

              {p.client_exe_path && (
                <p className="mt-3 truncate text-[11px] text-[#94A0B8]" title={p.client_exe_path}>
                  Executável: {p.client_exe_path}
                </p>
              )}

              {p.last_error && (
                <p className="mt-2 rounded bg-[#F05D6C]/10 px-2.5 py-1.5 text-xs text-[#F7A3AC]">
                  {p.last_error}
                </p>
              )}

              <div className="mt-4 flex flex-wrap gap-1.5">
                {p.capabilities.map((cap) => (
                  <span
                    key={cap.key}
                    title={cap.notes ?? undefined}
                    className="inline-flex items-center gap-1 rounded border border-[#232B3D] bg-[#0D1017] px-2 py-0.5 text-[11px] text-[#94A0B8]"
                  >
                    <CheckCircle2 className="h-3 w-3 text-[#4C82FF]" />
                    {cap.key}: {CAPABILITY_STATUS_LABELS[cap.status]}
                  </span>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      {planned.length > 0 && (
        <section className="mt-8">
          <h2 className="text-sm font-semibold text-[#EEF2FA]">
            Ecossistemas planejados ({planned.length})
          </h2>
          <p className="mt-1 text-xs text-[#94A0B8]">
            Estes adaptadores já tiveram seus caminhos investigados na Fase 0 e entrarão
            progressivamente sem simulações ou mocks.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {planned.map((p) => (
              <article
                key={p.id}
                className="rounded-xl border border-[#232B3D]/70 bg-[#11151E]/60 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-[#EEF2FA]">{p.display_name}</h3>
                  <span className="inline-flex items-center gap-1 rounded border border-[#232B3D] bg-[#0D1017] px-2 py-0.5 text-[11px] text-[#94A0B8]">
                    <Clock className="h-3 w-3" />
                    {IMPLEMENTATION_LABELS[p.implementation_status]}
                  </span>
                </div>
                {p.capabilities[0]?.notes && (
                  <p className="mt-2 text-xs text-[#6E7C99]">{p.capabilities[0].notes}</p>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
