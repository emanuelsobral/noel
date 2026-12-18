import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudDownload,
  ExternalLink,
  History,
  KeyRound,
  Link2,
  Link2Off,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Notice } from '../components/Feedback';

import {
  CAPABILITY_STATUS_LABELS,
  formatDateTimePtBr,
  IMPLEMENTATION_LABELS,
  providerDisplayName,
} from '../lib/format';
import { nexusApi } from '../lib/ipc';
import type { AuthStatus, SyncRunStatus } from '../types/ipc';

const SYNC_STATUS_LABELS: Record<SyncRunStatus, string> = {
  running: 'Sincronizando',
  completed: 'Concluído',
  partial: 'Parcial',
  rate_limited: 'Limite de API (429)',
  cancelled: 'Cancelado',
  failed: 'Falhou',
};

function renderAuthStatusBadge(authStatus?: AuthStatus) {
  if (!authStatus || authStatus.state === 'not_required') {
    return (
      <span className="rounded border border-subtle-border bg-canvas px-2 py-0.5 text-[11px] text-ink-secondary">
        Offline / Sem conta necessária
      </span>
    );
  }
  if (authStatus.state === 'connected') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-[#2FD187]/40 bg-[#2FD187]/15 px-2 py-0.5 text-[11px] font-medium text-[#2FD187]">
        <Link2 className="h-3 w-3" />
        Conta conectada: {authStatus.account_label}
      </span>
    );
  }
  if (authStatus.state === 'expired') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-[#F5B749]/45 bg-[#F5B749]/15 px-2 py-0.5 text-[11px] font-medium text-[#F5B749]">
        <AlertTriangle className="h-3 w-3" />
        Sessão expirada
      </span>
    );
  }
  if (authStatus.state === 'error') {
    return (
      <span
        title={authStatus.message}
        className="inline-flex items-center gap-1 rounded border border-[#F05D6C]/45 bg-[#F05D6C]/15 px-2 py-0.5 text-[11px] font-medium text-[#F7A3AC]"
      >
        <AlertTriangle className="h-3 w-3" />
        Erro de conta
      </span>
    );
  }
  return (
    <span className="rounded border border-subtle-border bg-canvas px-2 py-0.5 text-[11px] text-ink-secondary">
      Conta desconectada
    </span>
  );
}

export function IntegrationsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [gogCodeOpen, setGogCodeOpen] = useState(false);
  const [gogAuthUrl, setGogAuthUrl] = useState<string | null>(null);
  const [providerTerm, setProviderTerm] = useState('');
  const [gogCodeDraft, setGogCodeDraft] = useState('');
  const [bnetManualOpen, setBnetManualOpen] = useState(false);
  const [bnetJsonDraft, setBnetJsonDraft] = useState('');

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['providers'] });
    void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['sync-runs'] });
    void queryClient.invalidateQueries({ queryKey: ['steam-web-api-status'] });
    void queryClient.invalidateQueries({ queryKey: ['games'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['volumes'] });
  };

  const providersQuery = useQuery({
    queryKey: ['providers'],
    queryFn: () => nexusApi.listProviders(),
  });

  const accountsQuery = useQuery({
    queryKey: ['accounts'],
    queryFn: () => nexusApi.listAccounts(),
  });

  const steamWebQuery = useQuery({
    queryKey: ['steam-web-api-status'],
    queryFn: () => nexusApi.getSteamWebApiStatus(),
  });

  const syncRunsQuery = useQuery({
    queryKey: ['sync-runs'],
    queryFn: () => nexusApi.listRecentSyncRuns(12),
  });

  const refreshProvider = useMutation({
    mutationFn: (providerId?: string) => nexusApi.runDiscovery(providerId),
    onSuccess: (summary) => {
      const complete = summary.status === 'completed';
      const heading = complete
        ? 'Descoberta local concluída'
        : summary.status === 'cancelled'
          ? 'Descoberta local cancelada'
          : 'Descoberta local incompleta';
      const failure = summary.providers.find((provider) => provider.error)?.error;
      setFeedback({
        kind: complete ? 'ok' : 'err',
        text: `${heading} (${summary.total_discovered} registros em ${(summary.duration_ms / 1000).toFixed(1)} s).${failure ? ` ${failure}` : ''}`,
      });
      invalidateAll();
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  const syncAllMutation = useMutation({
    mutationFn: () => nexusApi.syncAllAccounts(),
    onSuccess: (summary) => {
      setFeedback({
        kind: summary.status === 'completed' ? 'ok' : 'err',
        text:
          summary.providers.length === 0
            ? 'Nenhuma conta online conectada para sincronizar.'
            : `${SYNC_STATUS_LABELS[summary.status]} · ${summary.total_synced} jogos verificados, ${summary.total_added} novos.`,
      });
      invalidateAll();
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  const syncOneMutation = useMutation({
    mutationFn: (providerId: string) => nexusApi.syncProvider(providerId),
    onSuccess: (res) => {
      setFeedback({
        kind: res.status === 'completed' && !res.error ? 'ok' : 'err',
        text:
          res.error ??
          res.warning ??
          `${providerDisplayName(res.provider_id)} · ${SYNC_STATUS_LABELS[res.status]} · ${res.items_synced} jogos sincronizados (${res.items_added} novos, ${res.attempts} tentativa${res.attempts > 1 ? 's' : ''}).`,
      });
      invalidateAll();
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  const connectSteamMutation = useMutation({
    mutationFn: () => nexusApi.connectSteamOpenId(),
    onSuccess: (acc) => {
      setFeedback({
        kind: 'ok',
        text: `Conta Steam conectada via OpenID 2.0 (${acc.display_name}). Sincronizando biblioteca automaticamente...`,
      });
      invalidateAll();
      syncOneMutation.mutate('steam');
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  const startGogMutation = useMutation({
    mutationFn: () => nexusApi.startGogOAuth(),
    onSuccess: (res) => {
      setGogAuthUrl(res.authorize_url);
      setGogCodeOpen(true);
      setFeedback({
        kind: 'ok',
        text: 'Login oficial da GOG aberto no seu navegador padrão. Após entrar, cole abaixo a URL de retorno (ou o código ?code=...).',
      });
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  const completeGogMutation = useMutation({
    mutationFn: (codeOrUrl: string) => nexusApi.completeGogOAuth(codeOrUrl),
    onSuccess: (acc) => {
      setGogCodeDraft('');
      setGogCodeOpen(false);
      setGogAuthUrl(null);
      setFeedback({
        kind: 'ok',
        text: `Conta GOG conectada (${acc.display_name})! Sincronizando biblioteca GOG automaticamente...`,
      });
      invalidateAll();
      syncOneMutation.mutate('gog');
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: (providerId: string) => nexusApi.disconnectAccount(providerId),
    onSuccess: (_void, providerId) => {
      setFeedback({
        kind: 'ok',
        text: `Conta ${providerDisplayName(providerId)} desconectada e credenciais removidas do Windows Credential Manager.`,
      });
      invalidateAll();
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  const connectBattleNetMutation = useMutation({
    mutationFn: () => nexusApi.connectBattleNetAuto(),
    onSuccess: (res) => {
      setFeedback({
        kind: res.error ? 'err' : 'ok',
        text:
          res.error ??
          res.warning ??
          `Battle.net importado automaticamente: ${res.items_synced} jogos encontrados (${res.items_added} novos). Capas serão preenchidas em segundo plano.`,
      });
      invalidateAll();
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  const importBattleNetJsonMutation = useMutation({
    mutationFn: (rawJson: string) => nexusApi.importBattleNetJson(rawJson),
    onSuccess: (res) => {
      setBnetJsonDraft('');
      setBnetManualOpen(false);
      setFeedback({
        kind: res.error ? 'err' : 'ok',
        text:
          res.error ??
          res.warning ??
          `Battle.net importado: ${res.items_synced} jogos encontrados (${res.items_added} novos).`,
      });
      invalidateAll();
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  const handleSubmitGogCode = (e: FormEvent) => {
    e.preventDefault();
    if (!gogCodeDraft.trim()) return;
    completeGogMutation.mutate(gogCodeDraft.trim());
  };

  const handleSubmitBnetJson = (e: FormEvent) => {
    e.preventDefault();
    if (!bnetJsonDraft.trim()) return;
    importBattleNetJsonMutation.mutate(bnetJsonDraft.trim());
  };

  const providers = providersQuery.data ?? [];
  const implemented = providers.filter((p) => p.implementation_status !== 'planned');
  const filteredProviders = implemented.filter((p) =>
    p.display_name.toLowerCase().includes(providerTerm.trim().toLowerCase()),
  );
  const planned = providers.filter((p) => p.implementation_status === 'planned');
  const accounts = accountsQuery.data ?? [];
  const syncRuns = syncRunsQuery.data ?? [];

  const steamAccount = accounts.find((a) => a.provider_id === 'steam');
  const gogAccount = accounts.find((a) => a.provider_id === 'gog');
  const bnetAccount = accounts.find((a) => a.provider_id === 'battlenet');
  const steamWebConfigured = Boolean(steamWebQuery.data?.configured);

  return (
    <div className="utility-screen min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-subtle-border pb-4">
        <div>
          <h1
            className="text-xl font-semibold tracking-tight text-ink-primary"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Central de integrações e contas
          </h1>
          <p className="mt-1 text-xs text-ink-secondary">
            Implementação, detecção do cliente, conta conectada e sincronização são rastreadas de
            forma independente e transparente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncAllMutation.isPending}
            onClick={() => syncAllMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2FD187]/40 bg-[#2FD187]/15 px-3.5 py-2 text-xs font-semibold text-[#2FD187] hover:bg-[#2FD187]/20 disabled:opacity-50"
          >
            <CloudDownload
              className={`h-3.5 w-3.5 ${syncAllMutation.isPending ? 'animate-pulse' : ''}`}
            />
            Sincronizar contas
          </button>

          <button
            type="button"
            disabled={refreshProvider.isPending}
            onClick={() => refreshProvider.mutate(undefined)}
            className="inline-flex items-center gap-1.5 rounded-lg action-accent px-3.5 py-2 text-xs font-semibold"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshProvider.isPending ? 'motion-safe:animate-spin' : ''}`}
            />
            Detectar todos locais
          </button>
        </div>
      </div>

      {feedback && (
        <Notice
          className="mt-3"
          tone={feedback.kind === 'ok' ? 'success' : 'error'}
          action={
            <button
              type="button"
              aria-label="Fechar aviso"
              onClick={() => setFeedback(null)}
              className="rounded p-0.5 hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          }
        >
          {feedback.text}
        </Notice>
      )}

      {/* Phase 3: Connected Accounts & Official OAuth2/PKCE + OpenID */}
      <section className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink-primary">
            Contas oficiais e sincronização em nuvem (OAuth 2.0 + PKCE / OpenID)
          </h2>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-secondary">
            <ShieldCheck className="h-3.5 w-3.5 text-[#2FD187]" />
            Login exclusivamente no navegador padrão · Tokens no Windows Credential Manager
          </span>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Steam Account Card */}
          <article className="rounded-xl border border-subtle-border bg-surface p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-ink-primary">Steam</h3>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Steam OpenID 2.0 (loopback local) + Steam Web API (`GetOwnedGames`) para
                  biblioteca completa e horas oficiais.
                </p>
              </div>
              {steamAccount ? (
                <span className="rounded border border-[#2FD187]/40 bg-[#2FD187]/15 px-2 py-0.5 text-[11px] font-medium text-[#2FD187]">
                  Conectada
                </span>
              ) : (
                <span className="rounded border border-subtle-border bg-canvas px-2 py-0.5 text-[11px] text-ink-secondary">
                  Desconectada
                </span>
              )}
            </div>

            {steamAccount ? (
              <div className="mt-3 rounded-lg border border-subtle-border/70 bg-canvas p-3 text-xs">
                <p className="font-medium text-ink-primary">{steamAccount.display_name}</p>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  SteamID64: <span className="font-mono">{steamAccount.external_account_id}</span> ·
                  Método: {steamAccount.auth_method === 'openid' ? 'OpenID 2.0' : 'Web API Key'}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  Última sincronização: {formatDateTimePtBr(steamAccount.last_synced_at)} · Steam
                  Web API Key: {steamWebConfigured ? 'Configurada' : 'Não configurada'}
                </p>
              </div>
            ) : (
              <p className="mt-3 text-xs text-ink-secondary">
                Conecte via navegador padrão para autenticar seu SteamID64 ou configure sua Steam
                Web API Key em Configurações.
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {steamAccount?.auth_method !== 'openid' ? (
                <button
                  type="button"
                  disabled={connectSteamMutation.isPending}
                  onClick={() => connectSteamMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg action-accent px-3 py-1.5 text-xs font-semibold"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {connectSteamMutation.isPending
                    ? 'Aguardando navegador...'
                    : 'Conectar com Steam (OpenID)'}
                </button>
              ) : null}

              {connectSteamMutation.isPending && (
                <button
                  type="button"
                  onClick={() => void nexusApi.cancelPendingAuth()}
                  className="rounded-lg border border-subtle-border bg-elevated px-2.5 py-1.5 text-xs text-ink-secondary hover:text-ink-primary"
                >
                  Cancelar
                </button>
              )}

              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3 py-1.5 text-xs font-medium text-ink-primary hover:border-[#3A4868]"
              >
                <KeyRound className="h-3.5 w-3.5 text-accent" />
                {steamWebConfigured ? 'Gerenciar Web API Key' : 'Configurar Web API Key'}
              </button>

              {(steamAccount || steamWebConfigured) && (
                <button
                  type="button"
                  disabled={syncOneMutation.isPending}
                  onClick={() => syncOneMutation.mutate('steam')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2FD187]/40 bg-[#2FD187]/12 px-3 py-1.5 text-xs font-medium text-[#2FD187] hover:bg-[#2FD187]/20 disabled:opacity-50"
                >
                  <CloudDownload className="h-3.5 w-3.5" />
                  Sincronizar
                </button>
              )}

              {steamAccount && (
                <button
                  type="button"
                  disabled={disconnectMutation.isPending}
                  onClick={() => disconnectMutation.mutate('steam')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#F05D6C]/35 bg-[#F05D6C]/10 px-2.5 py-1.5 text-xs text-[#F7A3AC] hover:bg-[#F05D6C]/20"
                >
                  <Link2Off className="h-3.5 w-3.5" />
                  Desconectar
                </button>
              )}
            </div>
          </article>

          {/* GOG OAuth 2.0 + PKCE Card */}
          <article className="rounded-xl border border-subtle-border bg-surface p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-ink-primary">
                  GOG.com (OAuth 2.0 + PKCE)
                </h3>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Complementa a leitura offline de `galaxy-2.0.db` com sincronização direta da conta
                  GOG e renovação automática de tokens.
                </p>
              </div>
              {gogAccount ? (
                <span className="rounded border border-[#2FD187]/40 bg-[#2FD187]/15 px-2 py-0.5 text-[11px] font-medium text-[#2FD187]">
                  {gogAccount.status === 'expired' ? 'Expirada' : 'Conectada'}
                </span>
              ) : (
                <span className="rounded border border-subtle-border bg-canvas px-2 py-0.5 text-[11px] text-ink-secondary">
                  Desconectada
                </span>
              )}
            </div>

            {gogAccount ? (
              <div className="mt-3 rounded-lg border border-subtle-border/70 bg-canvas p-3 text-xs">
                <p className="font-medium text-ink-primary">{gogAccount.display_name}</p>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  ID: <span className="font-mono">{gogAccount.external_account_id}</span> ·
                  Armazenado em {gogAccount.storage_backend}
                </p>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  Última sincronização: {formatDateTimePtBr(gogAccount.last_synced_at)}
                </p>
              </div>
            ) : (
              <p className="mt-3 text-xs text-ink-secondary">
                O login oficial da GOG abre no navegador padrão. O NEXUS nunca vê sua senha; os
                tokens OAuth ficam salvos apenas no Windows Credential Manager.
              </p>
            )}

            {gogCodeOpen && (
              <form
                onSubmit={handleSubmitGogCode}
                className="mt-3 space-y-2 rounded-lg border border-accent/35 bg-canvas p-3"
              >
                <label className="block text-[11px] font-medium text-ink-primary">
                  Cole a URL final de retorno do navegador
                  (`...on_login_success?origin=client&amp;code=...`)
                  <input
                    type="text"
                    value={gogCodeDraft}
                    onChange={(e) => setGogCodeDraft(e.target.value)}
                    placeholder="https://embed.gog.com/on_login_success?origin=client&code=..."
                    className="mt-1.5 w-full rounded-md border border-subtle-border bg-surface px-2.5 py-1.5 font-mono text-xs text-ink-primary placeholder:text-[#5B6780] focus:border-accent focus:outline-none"
                  />
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={completeGogMutation.isPending || !gogCodeDraft.trim()}
                    className="rounded-md action-accent px-3 py-1.5 text-xs font-semibold"
                  >
                    {completeGogMutation.isPending ? 'Validando...' : 'Concluir conexão GOG'}
                  </button>
                  {gogAuthUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(gogAuthUrl);
                        setFeedback({
                          kind: 'ok',
                          text: 'Link de login GOG copiado para a área de transferência.',
                        });
                      }}
                      className="rounded-md border border-subtle-border bg-elevated px-2.5 py-1.5 text-xs text-ink-primary hover:border-[#3A4868]"
                    >
                      Copiar link de login
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setGogCodeOpen(false);
                      setGogCodeDraft('');
                    }}
                    className="rounded-md border border-subtle-border px-2.5 py-1.5 text-xs text-ink-secondary hover:text-ink-primary"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={startGogMutation.isPending}
                onClick={() => startGogMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg action-accent px-3 py-1.5 text-xs font-semibold"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {gogAccount ? 'Reconectar GOG' : 'Conectar com GOG (OAuth)'}
              </button>

              {gogAccount && (
                <>
                  <button
                    type="button"
                    disabled={syncOneMutation.isPending}
                    onClick={() => syncOneMutation.mutate('gog')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2FD187]/40 bg-[#2FD187]/12 px-3 py-1.5 text-xs font-medium text-[#2FD187] hover:bg-[#2FD187]/20 disabled:opacity-50"
                  >
                    <CloudDownload className="h-3.5 w-3.5" />
                    Sincronizar
                  </button>
                  <button
                    type="button"
                    disabled={disconnectMutation.isPending}
                    onClick={() => disconnectMutation.mutate('gog')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#F05D6C]/35 bg-[#F05D6C]/10 px-2.5 py-1.5 text-xs text-[#F7A3AC] hover:bg-[#F05D6C]/20"
                  >
                    <Link2Off className="h-3.5 w-3.5" />
                    Desconectar
                  </button>
                </>
              )}
            </div>
          </article>

          {/* Battle.net Isolated Incognito Login + Automatic JSON Import Card */}
          <article className="rounded-xl border border-subtle-border bg-surface p-5 lg:col-span-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-ink-primary">
                  Battle.net (Importação automática após login isolado)
                </h3>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Abre uma janela isolada e anônima (sem IPC e sem salvar cookies) direto em{' '}
                  <span className="font-mono text-ink-primary/85">account.battle.net/games</span>.
                  Assim que você concluir o login/MFA da Blizzard, o NEXUS importa automaticamente
                  sua biblioteca completa de jogos adquiridos e fecha a janela.
                </p>
              </div>
              {bnetAccount ? (
                <span className="shrink-0 rounded border border-[#2FD187]/40 bg-[#2FD187]/15 px-2 py-0.5 text-[11px] font-medium text-[#2FD187]">
                  Sincronizada
                </span>
              ) : (
                <span className="shrink-0 rounded border border-subtle-border bg-canvas px-2 py-0.5 text-[11px] text-ink-secondary">
                  Apenas instalados
                </span>
              )}
            </div>

            {bnetAccount && (
              <p className="mt-2 text-[11px] text-ink-secondary">
                Última importação Battle.net: {formatDateTimePtBr(bnetAccount.last_synced_at)} ·
                Nenhum cookie ou senha é persistido pelo NEXUS.
              </p>
            )}

            {bnetManualOpen && (
              <form
                onSubmit={handleSubmitBnetJson}
                className="mt-3 space-y-2 rounded-lg border border-accent/35 bg-canvas p-3"
              >
                <label className="block text-[11px] font-medium text-ink-primary">
                  Alternativa manual: cole o JSON copiado de{' '}
                  <span className="font-mono">https://account.battle.net/api/games-and-subs</span>
                  <textarea
                    rows={4}
                    value={bnetJsonDraft}
                    onChange={(e) => setBnetJsonDraft(e.target.value)}
                    placeholder='{"gameAccounts":[...],"classicGames":[...]}'
                    className="mt-1.5 w-full rounded-md border border-subtle-border bg-surface px-2.5 py-1.5 font-mono text-xs text-ink-primary placeholder:text-[#5B6780] focus:border-accent focus:outline-none"
                  />
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={importBattleNetJsonMutation.isPending || !bnetJsonDraft.trim()}
                    className="rounded-md action-accent px-3 py-1.5 text-xs font-semibold"
                  >
                    {importBattleNetJsonMutation.isPending ? 'Importando...' : 'Importar JSON'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void nexusApi.openExternalUrl(
                        'https://account.battle.net/api/games-and-subs',
                      );
                    }}
                    className="rounded-md border border-subtle-border bg-elevated px-2.5 py-1.5 text-xs text-ink-primary hover:border-[#3A4868]"
                  >
                    Abrir URL no navegador padrão
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBnetManualOpen(false);
                      setBnetJsonDraft('');
                    }}
                    className="rounded-md border border-subtle-border px-2.5 py-1.5 text-xs text-ink-secondary hover:text-ink-primary"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={connectBattleNetMutation.isPending}
                onClick={() => connectBattleNetMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg action-accent px-3.5 py-1.5 text-xs font-semibold"
              >
                <CloudDownload className="h-3.5 w-3.5" />
                {connectBattleNetMutation.isPending
                  ? 'Aguardando login na janela Battle.net...'
                  : 'Conectar e importar Battle.net (automático)'}
              </button>

              <button
                type="button"
                onClick={() => setBnetManualOpen((v) => !v)}
                className="rounded-lg border border-subtle-border bg-elevated px-3 py-1.5 text-xs font-medium text-ink-primary hover:border-[#3A4868]"
              >
                {bnetManualOpen ? 'Ocultar modo manual' : 'Ou colar JSON manualmente'}
              </button>
            </div>
          </article>
        </div>
      </section>

      {/* All 14 Providers Matrix */}
      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-ink-primary">
            Plataformas disponíveis ({filteredProviders.length})
          </h2>
          <input
            type="search"
            aria-label="Buscar plataforma"
            placeholder="Buscar plataforma"
            value={providerTerm}
            onChange={(e) => setProviderTerm(e.target.value)}
            className="rounded-xl border border-subtle-border bg-surface px-4 py-2 text-sm"
          />
        </div>
        {providerTerm && !filteredProviders.length && (
          <button
            type="button"
            onClick={() => setProviderTerm('')}
            className="mt-3 text-sm text-accent"
          >
            Nenhuma plataforma encontrada. Limpar busca
          </button>
        )}
        <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredProviders.map((p) => (
            <article key={p.id} className="rounded-xl border border-subtle-border bg-surface p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-ink-primary">{p.display_name}</h3>
                    <span className="rounded bg-[#2FD187]/15 px-2 py-0.5 text-[11px] font-medium text-[#2FD187]">
                      {IMPLEMENTATION_LABELS[p.implementation_status]}
                    </span>
                    {renderAuthStatusBadge(p.auth_status)}
                  </div>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Adaptador v{p.adapter_version} ·{' '}
                    {p.client_detected ? 'Cliente detectado' : 'Cliente não detectado'}
                    {p.client_version ? ` (v${p.client_version})` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={refreshProvider.isPending}
                  onClick={() => refreshProvider.mutate(p.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3 py-1.5 text-xs font-medium text-ink-primary hover:border-[#3A4868]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Atualizar
                </button>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 rounded-lg border border-subtle-border/70 bg-canvas p-3 text-xs">
                <div>
                  <span className="text-ink-secondary">Instalados</span>
                  <p className="tabular-nums mt-0.5 text-sm font-semibold text-[#2FD187]">
                    {p.installed_games_count}
                  </p>
                </div>
                <div>
                  <span className="text-ink-secondary">No catálogo</span>
                  <p className="tabular-nums mt-0.5 text-sm font-semibold text-ink-primary">
                    {p.total_games_count}
                  </p>
                </div>
                <div>
                  <span className="text-ink-secondary">Última sincronização</span>
                  <p className="mt-0.5 text-xs text-ink-primary">
                    {formatDateTimePtBr(p.last_synced_at)}
                  </p>
                </div>
              </div>

              {p.client_exe_path && (
                <p
                  className="mt-3 truncate text-[11px] text-ink-secondary"
                  title={p.client_exe_path}
                >
                  Executável: {p.client_exe_path}
                </p>
              )}

              {p.last_error && (
                <Notice className="my-2" tone="error">
                  {p.last_error}
                </Notice>
              )}

              <div className="mt-4 flex flex-wrap gap-1.5">
                {p.capabilities.map((cap) => (
                  <span
                    key={cap.key}
                    title={cap.notes ?? undefined}
                    className="inline-flex items-center gap-1 rounded border border-subtle-border bg-canvas px-2 py-0.5 text-[11px] text-ink-secondary"
                  >
                    <CheckCircle2 className="h-3 w-3 text-accent" />
                    {cap.key}: {CAPABILITY_STATUS_LABELS[cap.status]}
                  </span>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Recent Sync Manager Runs */}
      {syncRuns.length > 0 && (
        <section className="mt-8">
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-ink-primary">
            <History className="h-4 w-4 text-accent" />
            Histórico de sincronizações ({syncRuns.length})
          </h2>
          <div className="mt-3 overflow-x-auto rounded-xl border border-subtle-border bg-surface">
            <table aria-label="Histórico de sincronizações" className="w-full text-left text-sm">
              <thead className="border-b border-subtle-border bg-canvas text-[11px] text-ink-secondary">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Provedor</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Itens</th>
                  <th className="px-4 py-2.5 font-medium">Tentativas</th>
                  <th className="px-4 py-2.5 font-medium">Duração</th>
                  <th className="px-4 py-2.5 font-medium">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#232B3D]/60 text-ink-primary/85">
                {syncRuns.map((run) => (
                  <tr key={run.id}>
                    <td className="px-4 py-2.5 font-medium text-ink-primary">
                      {providerDisplayName(run.provider_id)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          run.status === 'completed'
                            ? 'bg-[#2FD187]/15 text-[#2FD187]'
                            : run.status === 'failed' || run.status === 'rate_limited'
                              ? 'bg-[#F05D6C]/15 text-[#F7A3AC]'
                              : 'bg-[#F5B749]/15 text-[#F5B749]'
                        }`}
                        title={run.error_message ?? run.warning ?? undefined}
                      >
                        {SYNC_STATUS_LABELS[run.status]}
                      </span>
                    </td>
                    <td className="tabular-nums px-4 py-2.5">
                      {run.items_synced} ({run.items_added > 0 ? `+${run.items_added}` : '0 novos'})
                    </td>
                    <td className="tabular-nums px-4 py-2.5">{run.attempts}</td>
                    <td className="tabular-nums px-4 py-2.5">
                      {run.duration_ms != null ? `${run.duration_ms} ms` : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-ink-secondary">
                      {formatDateTimePtBr(run.started_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {planned.length > 0 && (
        <section className="mt-8">
          <h2 className="text-sm font-semibold text-ink-primary">
            Ecossistemas planejados ({planned.length})
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {planned.map((p) => (
              <article
                key={p.id}
                className="rounded-xl border border-subtle-border/70 bg-surface/60 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-ink-primary">{p.display_name}</h3>
                  <span className="inline-flex items-center gap-1 rounded border border-subtle-border bg-canvas px-2 py-0.5 text-[11px] text-ink-secondary">
                    <Clock className="h-3 w-3" />
                    {IMPLEMENTATION_LABELS[p.implementation_status]}
                  </span>
                </div>
                {p.capabilities[0]?.notes && (
                  <p className="mt-2 text-xs text-ink-secondary">{p.capabilities[0].notes}</p>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
