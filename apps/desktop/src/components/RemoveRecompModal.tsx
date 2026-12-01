import { AlertTriangle, ShieldCheck, Trash2, X } from 'lucide-react';
import { useState } from 'react';

import { GameArtwork } from './GameArtwork';

export interface RemoveRecompTarget {
  id: string;
  title: string;
  providerId: string | null;
  coverCachePath: string | null;
  installPath: string | null;
}

interface RemoveRecompModalProps {
  target: RemoveRecompTarget | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (gameId: string, deleteLocalHistory: boolean) => void;
}

export function RemoveRecompModal({
  target,
  isPending,
  onClose,
  onConfirm,
}: RemoveRecompModalProps) {
  const [deleteLocalHistory, setDeleteLocalHistory] = useState(false);
  const [confirmedPermanentHistory, setConfirmedPermanentHistory] = useState(false);

  if (!target) return null;

  const canConfirm = !isPending && (!deleteLocalHistory || confirmedPermanentHistory);

  const handleClose = () => {
    setDeleteLocalHistory(false);
    setConfirmedPermanentHistory(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="remove-recomp-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#232B3D] bg-[#11151E] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 text-[#EEF2FA]">
            <Trash2 className="h-5 w-5 text-[#F05D6C]" />
            <h2 id="remove-recomp-title" className="text-base font-semibold">
              Remover do launcher
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar modal"
            className="rounded-lg p-1 text-[#94A0B8] hover:bg-[#181E2B] hover:text-[#EEF2FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Game summary card */}
        <div className="mt-4 flex items-center gap-3.5 rounded-xl border border-[#232B3D] bg-[#0D1017] p-3">
          <div className="h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-[#141925]">
            <GameArtwork
              gameId={target.id}
              title={target.title}
              providerId={target.providerId}
              hasArtwork={Boolean(target.coverCachePath)}
              artworkPath={target.coverCachePath}
              kind="cover"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-[#EEF2FA]">{target.title}</div>
            <div className="mt-1 truncate font-mono text-[11px] text-[#94A0B8]">
              {target.installPath || 'Caminho de instalação indisponível'}
            </div>
          </div>
        </div>

        {/* Removal mode options */}
        <div className="mt-4 space-y-2.5 text-xs">
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
              !deleteLocalHistory
                ? 'border-[#4C82FF] bg-[#4C82FF]/10'
                : 'border-[#232B3D] bg-[#0D1017] hover:border-[#3A4868]'
            }`}
          >
            <input
              type="radio"
              name="remove-recomp-mode"
              checked={!deleteLocalHistory}
              onChange={() => {
                setDeleteLocalHistory(false);
                setConfirmedPermanentHistory(false);
              }}
              className="mt-0.5 accent-[#4C82FF]"
            />
            <div className="space-y-1">
              <div className="font-semibold text-[#EEF2FA]">
                Remover apenas do launcher <span className="text-[#4C82FF]">(recomendado)</span>
              </div>
              <p className="leading-relaxed text-[#94A0B8]">
                Remove a Recomp da biblioteca ativa, pesquisa e recomendações, mas{' '}
                <strong className="text-[#CBD5E8]">
                  preserva seu histórico de sessões, tempo jogado e estatísticas
                </strong>
                . Se você adicioná-la novamente no futuro, o histórico será recuperado
                automaticamente.
              </p>
            </div>
          </label>

          <label
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
              deleteLocalHistory
                ? 'border-[#F05D6C]/70 bg-[#F05D6C]/10'
                : 'border-[#232B3D] bg-[#0D1017] hover:border-[#3A4868]'
            }`}
          >
            <input
              type="radio"
              name="remove-recomp-mode"
              checked={deleteLocalHistory}
              onChange={() => setDeleteLocalHistory(true)}
              className="mt-0.5 accent-[#F05D6C]"
            />
            <div className="space-y-1">
              <div className="font-semibold text-[#F7A3AC]">
                Remover do launcher e apagar o histórico local
              </div>
              <p className="leading-relaxed text-[#94A0B8]">
                Remove a Recomp e exclui permanentemente do NEXUS: sessões de jogo, tempo
                registrado, favoritos, notas pessoais e vínculo local.
              </p>
            </div>
          </label>
        </div>

        {deleteLocalHistory && (
          <div className="mt-3 rounded-xl border border-[#F05D6C]/40 bg-[#261217] p-3 text-xs text-[#F7C2C7]">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F05D6C]" />
              <span>
                Esta ação apagará definitivamente o histórico local desta entrada no banco de dados
                do NEXUS.
              </span>
            </div>
            <label className="mt-2.5 flex cursor-pointer items-center gap-2 font-medium text-[#EEF2FA]">
              <input
                type="checkbox"
                checked={confirmedPermanentHistory}
                onChange={(e) => setConfirmedPermanentHistory(e.target.checked)}
                className="h-4 w-4 accent-[#F05D6C]"
              />
              Confirmo que desejo apagar o histórico local desta Recomp
            </label>
          </div>
        )}

        <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#2FD187]/25 bg-[#10261D]/60 px-3 py-2 text-[11px] text-[#B6F7D8]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#2FD187]" />
          <span>
            Nenhum arquivo físico, pasta, executável ou save do seu computador será excluído.
          </span>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg border border-[#232B3D] px-4 py-2 text-xs font-medium text-[#94A0B8] hover:text-[#EEF2FA]"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => onConfirm(target.id, deleteLocalHistory)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#F05D6C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#DC4B5A] disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {isPending ? 'Removendo...' : 'Confirmar remoção'}
          </button>
        </div>
      </div>
    </div>
  );
}
