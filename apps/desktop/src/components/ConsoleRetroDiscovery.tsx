import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loading, Notice } from '../components/Feedback';
import { nexusApi } from '../lib/ipc';
import { ConsoleModalControls } from './ConsoleModalControls';
import { ControllerButton } from './ControllerButton';

export function ConsoleRetroDiscovery({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const discovery = useMutation({
    mutationFn: async () => {
      const result = await nexusApi.scanRomFolders();
      if (!result.folders_scanned)
        return 'Nenhuma pasta verificada. Confira as pastas de ROMs em Clássicos no modo PC.';
      return `${result.roms_discovered} ROMs encontradas em ${result.folders_scanned} pasta(s).`;
    },
    onSuccess: async () => {
      await Promise.all(
        [
          'games',
          'dashboard',
          'providers',
          'storage',
          'classics-overview',
          'achievements-overview',
          'gamer-statistics',
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
    },
  });
  return (
    <ConsoleModalControls onClose={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Descobrir jogos"
        className="fixed inset-0 grid place-content-center bg-canvas/95 p-8"
      >
        <div className="max-w-xl space-y-5 rounded-2xl border border-subtle-border bg-surface p-8">
          <h2 className="text-2xl font-bold">Descobrir jogos</h2>
          <p className="text-ink-secondary">Busque jogos nas pastas de ROMs configuradas.</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={discovery.isPending}
              className="console-button"
              onClick={() => discovery.mutate()}
            >
              Escanear ROMs
            </button>
          </div>
          {discovery.isPending && <Loading>Buscando jogos…</Loading>}
          {discovery.isSuccess && <Notice tone="success">{discovery.data}</Notice>}
          {discovery.isError && <Notice tone="error">{String(discovery.error)}</Notice>}
          <button type="button" className="console-button" onClick={onClose}>
            <ControllerButton button="B" /> Voltar
          </button>
        </div>
      </section>
    </ConsoleModalControls>
  );
}
