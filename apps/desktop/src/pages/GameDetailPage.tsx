import { ArrowLeft } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';

import { GameDetailContent } from '../components/GameDetailContent';

export function GameDetailPage() {
  const { gameId } = useParams<{ gameId: string }>();
  const navigate = useNavigate();

  if (!gameId) {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto p-8">
        <button
          type="button"
          onClick={() => navigate('/library')}
          className="inline-flex items-center gap-1.5 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar à biblioteca
        </button>
        <p className="mt-4 text-sm text-[#F7A3AC]">Jogo não informado.</p>
      </div>
    );
  }

  return <GameDetailContent gameId={gameId} />;
}
