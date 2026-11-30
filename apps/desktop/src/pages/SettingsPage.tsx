import { useQuery } from '@tanstack/react-query';
import { Database, FileText, ShieldCheck } from 'lucide-react';

import { nexusApi } from '../lib/ipc';

export function SettingsPage() {
  const diagQuery = useQuery({
    queryKey: ['diagnostics'],
    queryFn: () => nexusApi.getDiagnostics(),
  });

  const diag = diagQuery.data;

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
            <li>• Protocolo de capas validado por UUID canônico no SQLite.</li>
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
