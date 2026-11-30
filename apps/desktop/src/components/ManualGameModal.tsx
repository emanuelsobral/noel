import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';

import { isTauriRuntime, nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';

export function ManualGameModal() {
  const open = useUiStore((s) => s.manualModalOpen);
  const setOpen = useUiStore((s) => s.setManualModalOpen);
  const editingGame = useUiStore((s) => s.editingManualGame);
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [executablePath, setExecutablePath] = useState('');
  const [workingDir, setWorkingDir] = useState('');
  const [argsText, setArgsText] = useState('');
  const [originLabel, setOriginLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isEditing = Boolean(editingGame);

  useEffect(() => {
    if (!open) return;
    if (editingGame) {
      const inst = editingGame.installations[0];
      const target = inst?.launch_targets[0];
      const pg = editingGame.provider_games[0];
      setTitle(editingGame.canonical_title);
      setExecutablePath(target?.target_value ?? '');
      setWorkingDir(target?.working_dir ?? inst?.install_path ?? '');
      setArgsText((target?.allowed_args ?? []).join(' '));
      setOriginLabel(pg?.commercial_origin === 'manual' ? '' : (pg?.commercial_origin ?? ''));
      setErrorMsg(null);
    } else {
      setTitle('');
      setExecutablePath('');
      setWorkingDir('');
      setArgsText('');
      setOriginLabel('');
      setErrorMsg(null);
    }
  }, [open, editingGame]);

  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        title: title.trim(),
        executable_path: executablePath.trim(),
        working_dir: workingDir.trim() ? workingDir.trim() : null,
        args: argsText
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(Boolean),
        origin_label: originLabel.trim() ? originLabel.trim() : null,
        monitor_process_name: null,
      };
      if (editingGame) {
        return nexusApi.updateManualGame(editingGame.id, payload);
      }
      return nexusApi.addManualGame(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      void queryClient.invalidateQueries({ queryKey: ['volumes'] });
      if (editingGame) {
        void queryClient.invalidateQueries({ queryKey: ['game-detail', editingGame.id] });
      }
      setErrorMsg(null);
      setOpen(false);
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    },
  });

  if (!open) return null;

  const handleBrowse = async () => {
    if (!isTauriRuntime()) return;
    try {
      const picked = await nexusApi.pickExecutableFile();
      if (picked) {
        setExecutablePath(picked);
        if (!title.trim()) {
          const base =
            picked
              .split(/[\\/]/)
              .pop()
              ?.replace(/\.(exe|lnk)$/i, '') ?? '';
          if (base) setTitle(base);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!title.trim() || !executablePath.trim()) {
      setErrorMsg('Informe o nome do jogo e o caminho completo do executável.');
      return;
    }
    mutation.mutate();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-game-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-[#232B3D] bg-[#11151E] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#232B3D] pb-4">
          <div>
            <h2
              id="manual-game-modal-title"
              className="text-lg font-semibold text-[#EEF2FA]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {isEditing ? 'Editar jogo manual' : 'Adicionar jogo manual'}
            </h2>
            <p className="mt-0.5 text-xs text-[#94A0B8]">
              {isEditing
                ? 'Atualize o nome, executável, diretório de trabalho ou argumentos de inicialização.'
                : 'Cadastre jogos DRM-free, indie ou portáteis com validação segura de executável.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Fechar janela"
            className="rounded-md p-1.5 text-[#94A0B8] hover:bg-[#181E2B] hover:text-[#EEF2FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="manual-title" className="block text-xs font-medium text-[#EEF2FA]">
              Nome do jogo
            </label>
            <input
              id="manual-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Celeste (DRM-Free)"
              className="mt-1.5 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-sm text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
              required
            />
          </div>

          <div>
            <label htmlFor="manual-exe" className="block text-xs font-medium text-[#EEF2FA]">
              Executável (.exe ou .lnk)
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="manual-exe"
                type="text"
                value={executablePath}
                onChange={(e) => setExecutablePath(e.target.value)}
                placeholder="Ex.: D:\Jogos\Celeste\Celeste.exe"
                className="flex-1 rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-sm text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
                required
              />
              <button
                type="button"
                onClick={handleBrowse}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-2 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
              >
                <FolderOpen className="h-4 w-4" />
                Procurar
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="manual-origin" className="block text-xs font-medium text-[#EEF2FA]">
                Origem (opcional)
              </label>
              <input
                id="manual-origin"
                type="text"
                value={originLabel}
                onChange={(e) => setOriginLabel(e.target.value)}
                placeholder="Ex.: itch.io, GOG DRM-free"
                className="mt-1.5 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-sm text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="manual-args" className="block text-xs font-medium text-[#EEF2FA]">
                Argumentos (opcional)
              </label>
              <input
                id="manual-args"
                type="text"
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                placeholder="Ex.: --windowed -skipintro"
                className="mt-1.5 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-sm text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="manual-wd" className="block text-xs font-medium text-[#EEF2FA]">
              Diretório de trabalho (opcional)
            </label>
            <input
              id="manual-wd"
              type="text"
              value={workingDir}
              onChange={(e) => setWorkingDir(e.target.value)}
              placeholder="Padrão: pasta do executável"
              className="mt-1.5 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-sm text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-[#F05D6C]/40 bg-[#F05D6C]/10 px-3 py-2 text-xs text-[#F7A3AC]"
            >
              {errorMsg}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg border border-[#232B3D] px-4 py-2 text-xs font-medium text-[#94A0B8] hover:bg-[#181E2B] hover:text-[#EEF2FA]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className="rounded-lg bg-[#4C82FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
            >
              {mutation.isPending
                ? 'Salvando...'
                : isEditing
                  ? 'Salvar alterações'
                  : 'Adicionar à biblioteca'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
