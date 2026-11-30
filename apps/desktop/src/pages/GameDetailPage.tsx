import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  FolderOpen,
  HardDrive,
  ImageIcon,
  Play,
  Save,
  Star,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { ArtworkPickerModal } from '../components/ArtworkPickerModal';
import { GameArtwork } from '../components/GameArtwork';
import {
  BACKLOG_LABELS,
  formatBytes,
  formatDateTimePtBr,
  formatPlaytime,
  INSTALL_STATE_LABELS,
  providerDisplayName,
} from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { BacklogStatus } from '../types/ipc';

const BACKLOG_OPTIONS: BacklogStatus[] = [
  'never_played',
  'plan_to_play',
  'playing',
  'paused',
  'completed',
  'completed_100',
  'dropped',
  'replaying',
];

export function GameDetailPage() {
  const { gameId } = useParams<{ gameId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);

  const detailQuery = useQuery({
    queryKey: ['game-detail', gameId],
    queryFn: () => nexusApi.getGameDetail(gameId ?? ''),
    enabled: Boolean(gameId),
  });

  const [notesDraft, setNotesDraft] = useState('');
  const [notesSaved, setNotesSaved] = useState(false);
  const [artworkModalOpen, setArtworkModalOpen] = useState(false);

  useEffect(() => {
    if (detailQuery.data) {
      setNotesDraft(detailQuery.data.personal_notes ?? '');
    }
  }, [detailQuery.data]);

  const updateMutation = useMutation({
    mutationFn: (patch: Parameters<typeof nexusApi.updateGameUserData>[1]) =>
      nexusApi.updateGameUserData(gameId ?? '', patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['game-detail', gameId] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
    },
  });

  const launchMutation = useMutation({
    mutationFn: (installationId?: string) => nexusApi.launchGame(gameId ?? '', installationId),
    onSuccess: (event) => {
      setLaunchStatus(event);
      void queryClient.invalidateQueries({ queryKey: ['game-detail', gameId] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
    },
    onError: (err) => {
      setLaunchStatus({
        game_id: gameId ?? '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const openFolderMutation = useMutation({
    mutationFn: (installationId?: string) =>
      nexusApi.openInstallationFolder(gameId ?? '', installationId),
    onError: (err) => {
      setLaunchStatus({
        game_id: gameId ?? '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  if (detailQuery.isLoading) {
    return (
      <div className="p-8">
        <div className="h-56 w-full animate-pulse rounded-xl bg-[#141925]" />
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="p-8">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-1.5 text-xs text-[#94A0B8] hover:text-[#EEF2FA]"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar à biblioteca
        </button>
        <p className="mt-4 text-sm text-[#F7A3AC]">
          Não foi possível carregar os detalhes deste jogo.
        </p>
      </div>
    );
  }

  const game = detailQuery.data;
  const primaryInstall =
    game.installations.find((i) => i.install_state === 'installed') ??
    game.installations[0] ??
    null;
  const canLaunch = primaryInstall?.install_state === 'installed';

  const handleSaveNotes = () => {
    updateMutation.mutate(
      { personal_notes: notesDraft },
      {
        onSuccess: () => {
          setNotesSaved(true);
          window.setTimeout(() => setNotesSaved(false), 2000);
        },
      },
    );
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="relative h-64 w-full overflow-hidden border-b border-[#232B3D] bg-[#11151E]">
        <GameArtwork
          gameId={game.id}
          title={game.canonical_title}
          providerId={game.preferred_provider_id}
          hasArtwork={Boolean(game.banner_cache_path)}
          artworkPath={game.banner_cache_path}
          kind="banner"
          className="opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090B10] via-[#090B10]/65 to-[#090B10]/30" />

        <div className="absolute left-6 top-5">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#090B10]/80 px-3 py-1.5 text-xs font-medium text-[#EEF2FA] backdrop-blur-sm hover:border-[#3A4868]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar
          </button>
        </div>

        <div className="absolute bottom-6 left-6 right-6 flex flex-wrap items-end justify-between gap-6">
          <div className="flex items-end gap-5">
            <div className="hidden h-36 w-24 shrink-0 overflow-hidden rounded-lg border border-[#232B3D] bg-[#141925] shadow-lg sm:block">
              <GameArtwork
                gameId={game.id}
                title={game.canonical_title}
                providerId={game.preferred_provider_id}
                hasArtwork={Boolean(game.cover_cache_path)}
                artworkPath={game.cover_cache_path}
                kind="cover"
              />
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A0B8]">
                {game.icon_cache_path && (
                  <div className="h-6 w-6 overflow-hidden rounded border border-[#232B3D] bg-[#0D1017] p-0.5">
                    <GameArtwork
                      gameId={game.id}
                      title={game.canonical_title}
                      providerId={game.preferred_provider_id}
                      hasArtwork={Boolean(game.icon_cache_path)}
                      artworkPath={game.icon_cache_path}
                      kind="icon"
                    />
                  </div>
                )}
                <span className="rounded border border-[#232B3D] bg-[#11151E]/90 px-2 py-0.5 text-[#EEF2FA]">
                  {providerDisplayName(game.preferred_provider_id)}
                </span>
                {primaryInstall && (
                  <span
                    className={`rounded px-2 py-0.5 font-medium ${
                      primaryInstall.install_state === 'installed'
                        ? 'bg-[#2FD187]/15 text-[#2FD187]'
                        : 'bg-[#F5B749]/15 text-[#F5B749]'
                    }`}
                  >
                    {INSTALL_STATE_LABELS[primaryInstall.install_state]}
                  </span>
                )}
              </div>
              {game.logo_cache_path ? (
                <div className="mt-2.5 h-16 max-w-md">
                  <GameArtwork
                    gameId={game.id}
                    title={game.canonical_title}
                    providerId={game.preferred_provider_id}
                    hasArtwork={Boolean(game.logo_cache_path)}
                    artworkPath={game.logo_cache_path}
                    kind="logo"
                    className="object-left"
                  />
                </div>
              ) : (
                <h1
                  className="mt-2 text-3xl font-bold tracking-tight text-[#EEF2FA]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {game.canonical_title}
                </h1>
              )}
              <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-[#94A0B8]">
                <span className="tabular-nums">
                  Tempo jogado: {formatPlaytime(game.total_playtime_seconds)}
                </span>
                <span>Última execução: {formatDateTimePtBr(game.last_played_at)}</span>
                {primaryInstall?.size_bytes != null && (
                  <span className="tabular-nums">
                    Tamanho em disco: {formatBytes(primaryInstall.size_bytes)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={!canLaunch || launchMutation.isPending}
              onClick={() => launchMutation.mutate(primaryInstall?.id)}
              title={
                canLaunch
                  ? 'Iniciar jogo pelo método autorizado'
                  : 'Jogo não está instalado localmente'
              }
              className="inline-flex items-center gap-2 rounded-lg bg-[#4C82FF] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3B71EE] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Play className="h-4 w-4 fill-current" />
              {canLaunch ? 'Jogar' : 'Indisponível localmente'}
            </button>

            <button
              type="button"
              onClick={() => setArtworkModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3.5 py-2.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
            >
              <ImageIcon className="h-4 w-4 text-[#4C82FF]" />
              Personalizar artes
            </button>

            {primaryInstall && (
              <button
                type="button"
                onClick={() => openFolderMutation.mutate(primaryInstall.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3.5 py-2.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
              >
                <FolderOpen className="h-4 w-4" />
                Abrir pasta
              </button>
            )}

            <button
              type="button"
              onClick={() => updateMutation.mutate({ is_favorite: !game.is_favorite })}
              aria-label={game.is_favorite ? 'Remover dos favoritos' : 'Favoritar jogo'}
              className={`rounded-lg border p-2.5 ${
                game.is_favorite
                  ? 'border-[#F5B749]/60 bg-[#F5B749]/15 text-[#F5B749]'
                  : 'border-[#232B3D] bg-[#181E2B] text-[#94A0B8] hover:text-[#EEF2FA]'
              }`}
            >
              <Star className={`h-4 w-4 ${game.is_favorite ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => updateMutation.mutate({ is_hidden: !game.is_hidden })}
              title={game.is_hidden ? 'Exibir novamente na biblioteca' : 'Ocultar da biblioteca'}
              aria-label={game.is_hidden ? 'Mostrar jogo' : 'Ocultar jogo'}
              className="rounded-lg border border-[#232B3D] bg-[#181E2B] p-2.5 text-[#94A0B8] hover:text-[#EEF2FA]"
            >
              {game.is_hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-3">
        <section className="space-y-6 lg:col-span-2">
          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
            <h2 className="text-sm font-semibold text-[#EEF2FA]">Instalações detectadas</h2>
            {game.installations.length === 0 ? (
              <p className="mt-2 text-xs text-[#94A0B8]">
                Nenhuma instalação local registrada para este título.
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {game.installations.map((inst) => (
                  <div
                    key={inst.id}
                    className="rounded-lg border border-[#232B3D] bg-[#0D1017] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <HardDrive className="h-4 w-4 text-[#4C82FF]" />
                        <span className="text-xs font-semibold text-[#EEF2FA]">
                          {providerDisplayName(inst.provider_id)}
                        </span>
                        <span className="text-xs text-[#94A0B8]">
                          · {INSTALL_STATE_LABELS[inst.install_state]}
                        </span>
                      </div>
                      <span className="tabular-nums text-xs text-[#94A0B8]">
                        {formatBytes(inst.size_bytes)}
                      </span>
                    </div>
                    <p className="mt-2 break-all text-xs text-[#94A0B8]">{inst.install_path}</p>
                    <p className="mt-1 text-[11px] text-[#6E7C99]">
                      Origem da descoberta: {inst.discovery_source}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#EEF2FA]">Notas pessoais</h2>
              {notesSaved && <span className="text-xs text-[#2FD187]">Salvo localmente</span>}
            </div>
            <textarea
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              rows={4}
              placeholder="Anote configurações, builds, mods ou lembretes sobre este jogo..."
              className="mt-3 w-full rounded-lg border border-[#232B3D] bg-[#090B10] p-3 text-sm text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
            />
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                disabled={updateMutation.isPending}
                onClick={handleSaveNotes}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#181E2B] px-3.5 py-2 text-xs font-medium text-[#EEF2FA] hover:bg-[#232B3D]"
              >
                <Save className="h-3.5 w-3.5" />
                Salvar notas
              </button>
            </div>
          </div>
        </section>

        <aside className="space-y-6">
          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
            <h2 className="text-sm font-semibold text-[#EEF2FA]">Organização</h2>
            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="detail-backlog-status"
                  className="block text-xs font-medium text-[#94A0B8]"
                >
                  Status na coleção
                </label>
                <select
                  id="detail-backlog-status"
                  value={game.backlog_status}
                  onChange={(e) =>
                    updateMutation.mutate({
                      backlog_status: e.target.value as BacklogStatus,
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#232B3D] bg-[#090B10] px-3 py-2 text-xs text-[#EEF2FA]"
                >
                  {BACKLOG_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {BACKLOG_LABELS[status]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
            <h2 className="text-sm font-semibold text-[#EEF2FA]">Registros de provedores</h2>
            <div className="mt-3 space-y-2.5">
              {game.provider_games.map((pg) => (
                <div
                  key={pg.id}
                  className="rounded-lg border border-[#232B3D] bg-[#0D1017] p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#EEF2FA]">
                      {providerDisplayName(pg.provider_id)}
                    </span>
                    <span className="tabular-nums text-[#6E7C99]">ID {pg.external_id}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#94A0B8]">
                    Última verificação: {formatDateTimePtBr(pg.last_seen_at)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      <ArtworkPickerModal
        open={artworkModalOpen}
        game={game}
        onClose={() => setArtworkModalOpen(false)}
      />
    </div>
  );
}
