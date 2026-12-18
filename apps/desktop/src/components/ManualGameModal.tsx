import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, Gamepad2, PanelsTopLeft, X } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Notice } from '../components/Feedback';
import { isTauriRuntime, nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import { dismissPanel } from './usePageMotion';

export function ManualGameModal() {
  const open = useUiStore((s) => s.manualModalOpen);
  return open ? <ManualEntryForm /> : null;
}

function ManualEntryForm() {
  const setOpen = useUiStore((s) => s.setManualModalOpen);
  const editingGame = useUiStore((s) => s.editingManualGame);
  const queryClient = useQueryClient();

  const inst = editingGame?.installations[0];
  const target = inst?.launch_targets[0];
  const origin = editingGame?.provider_games[0]?.commercial_origin;
  const [software, setSoftware] = useState(() =>
    editingGame ? editingGame.game_kind === 'software' : useUiStore.getState().softwareOnly,
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(editingGame?.canonical_title ?? '');
  const [executablePath, setExecutablePath] = useState(target?.target_value ?? '');
  const [workingDir, setWorkingDir] = useState(target?.working_dir ?? inst?.install_path ?? '');
  const [argsText, setArgsText] = useState((target?.allowed_args ?? []).join(' '));
  const [originLabel, setOriginLabel] = useState(origin === 'manual' ? '' : (origin ?? ''));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const isEditing = Boolean(editingGame);
  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        is_software: software,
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
    onSuccess: (saved) => {
      useUiStore.getState().setSoftwareOnly(saved.game_kind === 'software');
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

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, []);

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
      setErrorMsg('Informe o nome e o caminho completo do executável.');
      return;
    }
    mutation.mutate();
  };

  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (!mutation.isPending) dismissPanel(dialog.current, () => setOpen(false));
      }}
      className="m-auto w-[min(560px,94vw)] max-h-[92vh] overflow-auto rounded-2xl border border-subtle-border bg-surface text-ink-primary shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
      aria-labelledby="manual-game-modal-title"
    >
      <div className="p-6">
        <div className="flex items-center justify-between border-b border-[#232B3D] pb-4">
          <div>
            <h2
              id="manual-game-modal-title"
              className="text-lg font-semibold text-ink-primary"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {isEditing ? 'Editar cadastro' : 'Adicionar à biblioteca'}
            </h2>
            <p className="mt-0.5 text-xs text-ink-secondary">
              {isEditing
                ? 'Altere o tipo ou os dados de inicialização.'
                : 'Escolha a aba de destino e selecione o executável ou atalho.'}
            </p>
          </div>
          <button
            type="button"
            disabled={mutation.isPending}
            onClick={() => dismissPanel(dialog.current, () => setOpen(false))}
            aria-label="Fechar janela"
            className="rounded-md p-1.5 text-ink-secondary hover:bg-[#181E2B] hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <fieldset className="grid grid-cols-2 gap-2" disabled={mutation.isPending}>
            <legend className="sr-only">Tipo de item</legend>
            {[
              { id: 'game', name: 'Jogo', Icon: Gamepad2 },
              { id: 'software', name: 'Aplicativo', Icon: PanelsTopLeft },
            ].map(({ id, name, Icon }) => (
              <label key={id} className="relative cursor-pointer">
                <input
                  type="radio"
                  name="type"
                  value={id}
                  checked={software === (id === 'software')}
                  onChange={() => setSoftware(id === 'software')}
                  className="peer sr-only"
                />
                <span className="flex items-center justify-center gap-2 rounded-lg border border-subtle-border bg-canvas py-2.5 text-sm font-semibold text-ink-secondary peer-checked:border-accent peer-checked:bg-accent/20 peer-checked:text-ink-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink-primary">
                  <Icon size={18} aria-hidden />
                  {name}
                </span>
              </label>
            ))}
          </fieldset>
          <div>
            <label htmlFor="manual-title" className="block text-xs font-medium text-ink-primary">
              {software ? 'Nome do aplicativo' : 'Nome do jogo'}
            </label>
            <input
              id="manual-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={software ? 'Ex.: OBS Studio' : 'Ex.: Celeste'}
              className="mt-1.5 w-full rounded-lg border border-[#232B3D] bg-canvas px-3 py-2 text-sm text-ink-primary placeholder:text-ink-secondary/75 focus:border-[#4C82FF] focus:outline-none"
              required
            />
          </div>

          <div>
            <label htmlFor="manual-exe" className="block text-xs font-medium text-ink-primary">
              Executável (.exe ou .lnk)
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="manual-exe"
                type="text"
                value={executablePath}
                onChange={(e) => setExecutablePath(e.target.value)}
                placeholder={software ? 'Caminho do aplicativo' : 'Caminho do jogo'}
                className="min-w-0 flex-1 rounded-lg border border-[#232B3D] bg-canvas px-3 py-2 text-sm text-ink-primary placeholder:text-ink-secondary/75 focus:border-[#4C82FF] focus:outline-none"
                required
              />
              <button
                type="button"
                onClick={handleBrowse}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-2 text-xs font-medium text-ink-primary hover:border-[#3A4868]"
              >
                <FolderOpen className="h-4 w-4" />
                Procurar
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="manual-origin" className="block text-xs font-medium text-ink-primary">
                Origem (opcional)
              </label>
              <input
                id="manual-origin"
                type="text"
                value={originLabel}
                onChange={(e) => setOriginLabel(e.target.value)}
                placeholder={software ? 'Ex.: Site oficial' : 'Ex.: itch.io, GOG'}
                className="mt-1.5 w-full rounded-lg border border-[#232B3D] bg-canvas px-3 py-2 text-sm text-ink-primary placeholder:text-ink-secondary/75 focus:border-[#4C82FF] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="manual-args" className="block text-xs font-medium text-ink-primary">
                Argumentos (opcional)
              </label>
              <input
                id="manual-args"
                type="text"
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                placeholder="Argumentos opcionais"
                className="mt-1.5 w-full rounded-lg border border-[#232B3D] bg-canvas px-3 py-2 text-sm text-ink-primary placeholder:text-ink-secondary/75 focus:border-[#4C82FF] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="manual-wd" className="block text-xs font-medium text-ink-primary">
              Diretório de trabalho (opcional)
            </label>
            <input
              id="manual-wd"
              type="text"
              value={workingDir}
              onChange={(e) => setWorkingDir(e.target.value)}
              placeholder="Padrão: pasta do executável"
              className="mt-1.5 w-full rounded-lg border border-[#232B3D] bg-canvas px-3 py-2 text-sm text-ink-primary placeholder:text-ink-secondary/75 focus:border-[#4C82FF] focus:outline-none"
            />
          </div>

          {errorMsg && <Notice tone="error">{errorMsg}</Notice>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={mutation.isPending}
              onClick={() => dismissPanel(dialog.current, () => setOpen(false))}
              className="rounded-lg border border-[#232B3D] px-4 py-2 text-xs font-medium text-ink-secondary hover:bg-[#181E2B] hover:text-ink-primary"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className="rounded-lg action-accent px-4 py-2 text-xs font-semibold"
            >
              {mutation.isPending
                ? 'Salvando...'
                : isEditing
                  ? 'Salvar alterações'
                  : software
                    ? 'Adicionar aplicativo'
                    : 'Adicionar jogo'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
