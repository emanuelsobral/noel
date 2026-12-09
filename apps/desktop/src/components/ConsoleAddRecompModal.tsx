import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { nexusApi } from '../lib/ipc';
import { ConsoleModalControls } from './ConsoleModalControls';
import { ControllerButton } from './ControllerButton';

export function ConsoleAddRecompModal({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const [title, setTitle] = useState('');
  const [path, setPath] = useState('');
  const [platform, setPlatform] = useState('Port Nativo PC');
  const [error, setError] = useState('');
  const add = useMutation({
    mutationFn: () =>
      nexusApi.addRecompGame({
        title: title.trim(),
        executable_path: path,
        source_platform: platform.trim(),
        args: [],
        working_dir: null,
        project_url: null,
        monitor_process_name: null,
      }),
    onSuccess: () => {
      for (const key of ['games', 'dashboard', 'providers', 'storage', 'gamer-statistics'])
        void client.invalidateQueries({ queryKey: [key] });
      onClose();
    },
    onError: (err) => setError(String(err)),
  });
  const pick = async () => {
    try {
      const picked = await nexusApi.pickRecompExecutableFile();
      if (picked) setPath(picked);
    } catch (err) {
      setError(String(err));
    }
  };
  return (
    <ConsoleModalControls onClose={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Adicionar Recomp"
        className="fixed inset-0 flex items-center justify-center bg-canvas/95 p-10"
      >
        <form
          className="w-full max-w-2xl space-y-6 rounded-2xl bg-surface p-8"
          onSubmit={(event) => {
            event.preventDefault();
            if (title.trim() && path && platform.trim() && !add.isPending) add.mutate();
          }}
        >
          <h2 className="text-3xl font-bold">Adicionar Recomp</h2>
          <p className="text-ink-secondary">
            Cadastre uma Recomp ou port local. Pressione <ControllerButton button="A" /> em um campo
            para abrir o teclado virtual e o seletor do Windows para escolher o arquivo.
          </p>
          <label className="block">
            Nome do jogo
            <input
              className="mt-2 w-full rounded-lg bg-elevated p-3"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </label>
          <label className="block">
            Plataforma de origem
            <input
              className="mt-2 w-full rounded-lg bg-elevated p-3"
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              required
            />
          </label>
          <button type="button" className="console-button" onClick={() => void pick()}>
            Escolher executável ou script
          </button>
          <p className="break-all text-ink-secondary">{path || 'Nenhum arquivo selecionado'}</p>
          {error && (
            <p role="alert" className="text-status-danger">
              {error}
            </p>
          )}
          <div className="flex gap-4">
            <button type="button" className="console-button" onClick={onClose}>
              Cancelar <ControllerButton button="B" />
            </button>
            <button
              type="submit"
              className="console-button console-primary"
              disabled={!title.trim() || !path || !platform.trim() || add.isPending}
            >
              {add.isPending ? 'Adicionando…' : 'Adicionar à biblioteca'}
            </button>
          </div>
        </form>
      </div>
    </ConsoleModalControls>
  );
}
