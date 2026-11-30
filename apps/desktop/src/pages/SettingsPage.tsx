import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Database, FileText, KeyRound, ShieldCheck, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { nexusApi } from '../lib/ipc';

export function SettingsPage() {
  const queryClient = useQueryClient();
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [keyMessage, setKeyMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const diagQuery = useQuery({
    queryKey: ['diagnostics'],
    queryFn: () => nexusApi.getDiagnostics(),
  });

  const sgdbStatusQuery = useQuery({
    queryKey: ['steamgriddb-status'],
    queryFn: () => nexusApi.getSteamGridDbStatus(),
  });

  const saveKeyMutation = useMutation({
    mutationFn: (key: string) => nexusApi.setSteamGridDbApiKey(key),
    onSuccess: () => {
      setApiKeyDraft('');
      setKeyMessage({
        kind: 'ok',
        text: 'Chave salva com segurança no Windows Credential Manager.',
      });
      void queryClient.invalidateQueries({ queryKey: ['steamgriddb-status'] });
    },
    onError: (err) => {
      setKeyMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    },
  });

  const deleteKeyMutation = useMutation({
    mutationFn: () => nexusApi.deleteSteamGridDbApiKey(),
    onSuccess: () => {
      setKeyMessage({
        kind: 'ok',
        text: 'Chave removida do Windows Credential Manager.',
      });
      void queryClient.invalidateQueries({ queryKey: ['steamgriddb-status'] });
    },
    onError: (err) => {
      setKeyMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    },
  });

  const handleSaveKey = (e: FormEvent) => {
    e.preventDefault();
    setKeyMessage(null);
    if (!apiKeyDraft.trim()) return;
    saveKeyMutation.mutate(apiKeyDraft.trim());
  };

  const diag = diagQuery.data;
  const sgdb = sgdbStatusQuery.data;

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="border-b border-[#232B3D] pb-4">
        <h1
          className="text-xl font-semibold tracking-tight text-[#EEF2FA]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Configurações e diagnóstico local
        </h1>
        <p className="mt-1 text-xs text-[#94A0B8]">
          Armazenamento local-first sob Known Folders do Windows, sem envio de telemetria.
        </p>
      </div>

      <div className="mt-6 grid max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
              <KeyRound className="h-4 w-4 text-[#4C82FF]" />
              SteamGridDB — Artes oficiais e personalizadas (Grids, Heroes, Logos e Ícones)
            </div>
            {sgdb && (
              <span
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-0.5 text-[11px] font-medium ${
                  sgdb.configured
                    ? 'bg-[#2FD187]/15 text-[#2FD187]'
                    : 'border border-[#232B3D] bg-[#0D1017] text-[#94A0B8]'
                }`}
              >
                {sgdb.configured && <CheckCircle2 className="h-3 w-3" />}
                {sgdb.configured ? `Configurada (${sgdb.storage_backend})` : 'Não configurada'}
              </span>
            )}
          </div>

          <p className="mt-2 text-xs leading-relaxed text-[#94A0B8]">
            Gere sua chave gratuita em{' '}
            <span className="text-[#EEF2FA]">steamgriddb.com/profile/preferences/api</span> e cole
            abaixo. A chave é armazenada exclusivamente no{' '}
            <strong className="text-[#EEF2FA]">Windows Credential Manager</strong> e nunca é gravada
            no banco SQLite nem em logs.
          </p>

          <form onSubmit={handleSaveKey} className="mt-4 flex flex-wrap items-center gap-2.5">
            <input
              type="password"
              value={apiKeyDraft}
              onChange={(e) => setApiKeyDraft(e.target.value)}
              placeholder={
                sgdb?.configured
                  ? 'Digite uma nova chave para substituir a atual...'
                  : 'Cole sua SteamGridDB API Key...'
              }
              aria-label="Chave de API do SteamGridDB"
              autoComplete="off"
              className="min-w-[260px] flex-1 rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={saveKeyMutation.isPending || !apiKeyDraft.trim()}
              className="rounded-lg bg-[#4C82FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
            >
              {saveKeyMutation.isPending ? 'Salvando...' : 'Salvar chave'}
            </button>
            {sgdb?.configured && (
              <button
                type="button"
                disabled={deleteKeyMutation.isPending}
                onClick={() => deleteKeyMutation.mutate()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#F05D6C]/40 bg-[#F05D6C]/10 px-3 py-2 text-xs font-medium text-[#F7A3AC] hover:bg-[#F05D6C]/20 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remover
              </button>
            )}
          </form>

          {keyMessage && (
            <p
              role="status"
              className={`mt-3 text-xs ${
                keyMessage.kind === 'ok' ? 'text-[#2FD187]' : 'text-[#F7A3AC]'
              }`}
            >
              {keyMessage.text}
            </p>
          )}
        </section>

        <section className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
            <Database className="h-4 w-4 text-[#4C82FF]" />
            Banco de dados e estatísticas
          </div>
          {diag ? (
            <dl className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-[#94A0B8]">Versão do NEXUS</dt>
                <dd className="tabular-nums font-medium text-[#EEF2FA]">v{diag.app_version}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#94A0B8]">Jogos catalogados</dt>
                <dd className="tabular-nums font-medium text-[#EEF2FA]">{diag.total_games}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#94A0B8]">Jogos instalados</dt>
                <dd className="tabular-nums font-medium text-[#2FD187]">{diag.installed_games}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#94A0B8]">Provedores registrados</dt>
                <dd className="tabular-nums font-medium text-[#EEF2FA]">{diag.providers_count}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-3 text-xs text-[#94A0B8]">Carregando diagnóstico...</p>
          )}
        </section>

        <section className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
            <ShieldCheck className="h-4 w-4 text-[#2FD187]" />
            Isolamento e segurança
          </div>
          <ul className="mt-4 space-y-2 text-xs text-[#94A0B8]">
            <li>• Capabilities Tauri restritas sem execução arbitrária de shell.</li>
            <li>• Descoberta 100% somente leitura sem alteração em launchers.</li>
            <li>• Zero injeção de DLL, hooks ou interferência em anticheat.</li>
            <li>• Protocolo de artes validado por UUID canônico + magic bytes.</li>
          </ul>
        </section>

        {diag && (
          <section className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5 md:col-span-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#EEF2FA]">
              <FileText className="h-4 w-4 text-[#4C82FF]" />
              Caminhos locais resolvidos dinamicamente
            </div>
            <dl className="mt-4 space-y-3 text-xs">
              <div>
                <dt className="text-[#6E7C99]">Banco SQLite (WAL + FTS5)</dt>
                <dd className="mt-0.5 break-all text-[#EEF2FA]">{diag.db_path}</dd>
              </div>
              <div>
                <dt className="text-[#6E7C99]">Diretório de logs rotativos</dt>
                <dd className="mt-0.5 break-all text-[#EEF2FA]">{diag.logs_dir}</dd>
              </div>
            </dl>
          </section>
        )}
      </div>
    </div>
  );
}
