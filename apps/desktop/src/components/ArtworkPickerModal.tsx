import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ImagePlus, KeyRound, Loader2, RotateCcw, Search, Sparkles, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { isTauriRuntime, nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { ArtworkKind, GameDetail, SteamGridDbAsset, SteamGridDbGame } from '../types/ipc';
import { ConsoleModalControls } from './ConsoleModalControls';
import { ControllerButton } from './ControllerButton';

interface ArtworkPickerModalProps {
  open: boolean;
  game: GameDetail;
  onClose: () => void;
  consoleMode?: boolean;
}

const TABS: Array<{ kind: ArtworkKind; label: string; hint: string; aspectClass: string }> = [
  {
    kind: 'cover',
    label: 'Capa (Grid)',
    hint: 'Capas verticais 2:3 para a grade da biblioteca',
    aspectClass: 'aspect-[2/3]',
  },
  {
    kind: 'banner',
    label: 'Banner (Hero)',
    hint: 'Arte panorâmica exibida no topo da página do jogo',
    aspectClass: 'aspect-[16/6]',
  },
  {
    kind: 'logo',
    label: 'Logo',
    hint: 'Logotipo transparente sobreposto ao banner do jogo',
    aspectClass: 'aspect-[16/9]',
  },
  {
    kind: 'icon',
    label: 'Ícone',
    hint: 'Ícone quadrado 1:1 exibido nos jogos fixados na barra superior',
    aspectClass: 'aspect-square',
  },
];

const MEDIA_FILTERS = ['all', 'static', 'animated'] as const;

export function ArtworkPickerModal({
  open,
  game,
  onClose,
  consoleMode = false,
}: ArtworkPickerModalProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const bumpArtworkRevision = useUiStore((s) => s.bumpArtworkRevision);

  const [activeKind, setActiveKind] = useState<ArtworkKind>('cover');
  const [mediaFilter, setMediaFilter] = useState<'all' | 'static' | 'animated'>('all');
  const [searchInput, setSearchInput] = useState(game.canonical_title);
  const [gamesList, setGamesList] = useState<SteamGridDbGame[]>([]);
  const [selectedSgdbGame, setSelectedSgdbGame] = useState<SteamGridDbGame | null>(null);
  const [applyingAssetId, setApplyingAssetId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (open) {
      setSearchInput(game.canonical_title);
      setFeedback(null);
    }
  }, [open, game.canonical_title]);

  const sgdbStatusQuery = useQuery({
    queryKey: ['steamgriddb-status'],
    queryFn: () => nexusApi.getSteamGridDbStatus(),
    enabled: open && isTauriRuntime(),
  });

  const isConfigured = sgdbStatusQuery.data?.configured ?? false;

  // Auto-resolve matching SteamGridDB game when modal opens and key is configured
  const autoResolveQuery = useQuery({
    queryKey: ['steamgriddb-resolve', game.id],
    queryFn: () => nexusApi.resolveSteamGridDbGamesForGame(game.id),
    enabled: open && isConfigured,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (autoResolveQuery.data && autoResolveQuery.data.length > 0 && gamesList.length === 0) {
      setGamesList(autoResolveQuery.data);
      setSelectedSgdbGame(autoResolveQuery.data[0]);
    }
  }, [autoResolveQuery.data, gamesList.length]);

  const searchMutation = useMutation({
    mutationFn: (term: string) => nexusApi.searchSteamGridDbGames(term),
    onSuccess: (matches) => {
      setFeedback(null);
      setGamesList(matches);
      setSelectedSgdbGame(matches[0] ?? null);
      if (matches.length === 0) {
        setFeedback({
          kind: 'err',
          text: 'Nenhum jogo encontrado no SteamGridDB para esse termo.',
        });
      }
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  const assetsQuery = useQuery({
    queryKey: ['steamgriddb-assets', selectedSgdbGame?.id, activeKind, mediaFilter],
    queryFn: () =>
      nexusApi.listSteamGridDbAssets(selectedSgdbGame?.id ?? 0, activeKind, mediaFilter),
    enabled: open && isConfigured && Boolean(selectedSgdbGame),
    staleTime: 60_000,
  });

  const invalidateAfterArtworkChange = () => {
    bumpArtworkRevision();
    void queryClient.invalidateQueries({ queryKey: ['game-detail', game.id] });
    void queryClient.invalidateQueries({ queryKey: ['games'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['achievements-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['gamer-statistics'] });
  };

  const applyRemoteMutation = useMutation({
    mutationFn: (asset: SteamGridDbAsset) => {
      setApplyingAssetId(asset.id);
      return nexusApi.applyRemoteArtwork(game.id, activeKind, asset.url);
    },
    onSuccess: () => {
      invalidateAfterArtworkChange();
      setFeedback({
        kind: 'ok',
        text: 'Arte baixada, salva no cache local e bloqueada contra sobrescrita.',
      });
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
    onSettled: () => {
      setApplyingAssetId(null);
    },
  });

  const applyLocalMutation = useMutation({
    mutationFn: async () => {
      const picked = await nexusApi.pickImageFile();
      if (!picked) return null;
      return nexusApi.applyLocalArtwork(game.id, activeKind, picked);
    },
    onSuccess: (res) => {
      if (!res) return;
      invalidateAfterArtworkChange();
      setFeedback({
        kind: 'ok',
        text: 'Imagem local validada, salva no cache do NEXUS e aplicada.',
      });
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => nexusApi.resetArtwork(game.id, activeKind),
    onSuccess: () => {
      invalidateAfterArtworkChange();
      setFeedback({
        kind: 'ok',
        text: 'Arte personalizada removida e campo desbloqueado para detecção automática.',
      });
    },
    onError: (err) => {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    },
  });

  if (!open) return null;

  const activeTab = TABS.find((t) => t.kind === activeKind) ?? TABS[0];
  const assets = assetsQuery.data ?? [];

  const stepTab = (delta: number) => {
    const idx = TABS.findIndex((t) => t.kind === activeKind);
    const next = TABS[(idx + delta + TABS.length) % TABS.length];
    setActiveKind(next.kind);
    setFeedback(null);
  };

  const stepMediaFilter = (delta: number) => {
    const idx = MEDIA_FILTERS.indexOf(mediaFilter);
    setMediaFilter(MEDIA_FILTERS[(idx + delta + MEDIA_FILTERS.length) % MEDIA_FILTERS.length]);
  };

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    if (!searchInput.trim()) return;
    searchMutation.mutate(searchInput.trim());
  };

  const gridColsClass =
    activeKind === 'banner'
      ? 'grid-cols-1 sm:grid-cols-2'
      : activeKind === 'logo'
        ? 'grid-cols-2 sm:grid-cols-3'
        : activeKind === 'icon'
          ? 'grid-cols-3 sm:grid-cols-5 md:grid-cols-6'
          : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5';

  const modalContent = (
    <div
      className="artwork-picker fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="artwork-picker-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#232B3D] bg-[#11151E] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#232B3D] px-6 py-4">
          <div>
            <h2
              id="artwork-picker-title"
              className="text-lg font-semibold text-[#EEF2FA]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Personalizar artes · {game.canonical_title}
            </h2>
            <p className="mt-0.5 text-xs text-[#94A0B8]">
              Escolha artes oficiais ou da comunidade no SteamGridDB ou envie uma imagem do seu PC.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar seletor de artes"
            className="rounded-md p-1.5 text-[#94A0B8] hover:bg-[#181E2B] hover:text-[#EEF2FA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232B3D] bg-[#0D1017] px-6 py-3">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Tipo de arte"
          >
            {consoleMode && <ControllerButton button="LB" />}
            {TABS.map((tab) => {
              const active = tab.kind === activeKind;
              return (
                <button
                  key={tab.kind}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveKind(tab.kind);
                    setFeedback(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#4C82FF] text-white'
                      : 'border border-[#232B3D] bg-[#11151E] text-[#94A0B8] hover:text-[#EEF2FA]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
            {consoleMode && <ControllerButton button="RB" />}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={applyLocalMutation.isPending}
              onClick={() => applyLocalMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-1.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868] disabled:opacity-50"
            >
              <ImagePlus className="h-3.5 w-3.5 text-[#4C82FF]" />
              Enviar do computador
            </button>

            <button
              type="button"
              disabled={resetMutation.isPending}
              onClick={() => resetMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] px-3 py-1.5 text-xs font-medium text-[#94A0B8] hover:bg-[#181E2B] hover:text-[#EEF2FA] disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar padrão
            </button>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={`flex items-center gap-2 border-b border-[#232B3D] px-6 py-2.5 text-xs ${
              feedback.kind === 'ok'
                ? 'bg-[#2FD187]/10 text-[#8CF0BE]'
                : 'bg-[#F05D6C]/10 text-[#F7A3AC]'
            }`}
          >
            {feedback.kind === 'ok' && <Check className="h-3.5 w-3.5 shrink-0" />}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-6">
          <p className="text-xs text-[#94A0B8]">{activeTab.hint}</p>

          {!isConfigured ? (
            <div className="mt-5 flex flex-1 flex-col items-center justify-center rounded-xl border border-[#232B3D] bg-[#0D1017] p-8 text-center">
              <KeyRound className="h-8 w-8 text-[#4C82FF]" />
              <h3 className="mt-3 text-base font-semibold text-[#EEF2FA]">
                Configure sua chave gratuita do SteamGridDB
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#94A0B8]">
                Para pesquisar Grids, Heroes, Logos e Ícones oficiais e da comunidade direto no
                NEXUS, salve sua chave de API gratuita do SteamGridDB em Configurações (protegida no
                Windows Credential Manager). Você também pode usar o botão{' '}
                <strong className="text-[#EEF2FA]">Enviar do computador</strong> acima sem chave.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('/settings');
                }}
                className="mt-5 rounded-lg bg-[#4C82FF] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B71EE]"
              >
                Abrir Configurações
              </button>
            </div>
          ) : (
            <>
              <form onSubmit={handleSearch} className="mt-4 flex flex-wrap items-center gap-2.5">
                <div className="relative flex min-w-[240px] flex-1 items-center">
                  <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#6E7C99]" />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Buscar outro título no SteamGridDB..."
                    aria-label="Buscar título no SteamGridDB"
                    className="w-full rounded-lg border border-[#232B3D] bg-[#090B10] py-2 pl-9 pr-3 text-xs text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
                  />
                </div>
                <fieldset
                  aria-label="Tipo de movimento das artes"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#232B3D] bg-[#090B10] p-0.5 text-xs"
                >
                  {consoleMode && (
                    <span className="pl-1">
                      <ControllerButton button="LT" />
                    </span>
                  )}
                  {(
                    [
                      ['all', 'Todas'],
                      ['static', 'Estáticas'],
                      ['animated', 'Animadas'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={mediaFilter === val}
                      onClick={() => setMediaFilter(val)}
                      className={`rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                        mediaFilter === val
                          ? 'bg-[#232B3D] text-[#EEF2FA]'
                          : 'text-[#94A0B8] hover:text-[#EEF2FA]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {consoleMode && (
                    <span className="pr-1">
                      <ControllerButton button="RT" />
                    </span>
                  )}
                </fieldset>
                <button
                  type="submit"
                  disabled={searchMutation.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#181E2B] px-3.5 py-2 text-xs font-medium text-[#EEF2FA] hover:bg-[#232B3D] disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#4C82FF]" />
                  Buscar no SteamGridDB
                </button>
              </form>

              {gamesList.length > 1 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {gamesList.slice(0, 6).map((match) => {
                    const selected = selectedSgdbGame?.id === match.id;
                    return (
                      <button
                        key={match.id}
                        type="button"
                        onClick={() => setSelectedSgdbGame(match)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          selected
                            ? 'bg-[#4C82FF]/20 text-[#EEF2FA] ring-1 ring-[#4C82FF]'
                            : 'border border-[#232B3D] bg-[#0D1017] text-[#94A0B8] hover:text-[#EEF2FA]'
                        }`}
                      >
                        {match.name}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mt-4 min-h-0 flex-1 overflow-y-auto p-3">
                {autoResolveQuery.isLoading || searchMutation.isPending || assetsQuery.isLoading ? (
                  <div className="flex h-48 items-center justify-center gap-2 text-xs text-[#94A0B8]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#4C82FF]" />
                    Buscando artes no SteamGridDB...
                  </div>
                ) : assetsQuery.isError ? (
                  <div className="rounded-lg border border-[#F05D6C]/40 bg-[#F05D6C]/10 p-4 text-xs text-[#F7A3AC]">
                    {assetsQuery.error instanceof Error
                      ? assetsQuery.error.message
                      : String(assetsQuery.error)}
                  </div>
                ) : assets.length === 0 ? (
                  <div className="flex h-44 flex-col items-center justify-center rounded-xl border border-[#232B3D] bg-[#0D1017] text-center text-xs text-[#94A0B8]">
                    Nenhuma arte disponível nesta categoria para o título selecionado.
                  </div>
                ) : (
                  <div data-console-grid className={`grid gap-3.5 ${gridColsClass}`}>
                    {assets.map((asset, assetIdx) => {
                      const isApplying = applyingAssetId === asset.id;
                      const isWebm =
                        asset.mime === 'video/webm' ||
                        asset.url.toLowerCase().endsWith('.webm') ||
                        asset.thumb.toLowerCase().endsWith('.webm');
                      const isAnimatedPreview =
                        isWebm ||
                        asset.mime === 'image/webp' ||
                        asset.mime === 'image/gif' ||
                        asset.url.toLowerCase().endsWith('.webp');
                      const previewSrc =
                        mediaFilter === 'animated' && !isWebm ? asset.url : asset.thumb;

                      return (
                        <button
                          key={asset.id}
                          type="button"
                          data-console-primary={consoleMode && assetIdx === 0 ? '' : undefined}
                          disabled={applyRemoteMutation.isPending}
                          onClick={() => applyRemoteMutation.mutate(asset)}
                          className="group relative flex flex-col overflow-hidden rounded-lg border border-[#232B3D] bg-[#090B10] text-left transition-colors hover:border-[#4C82FF] disabled:opacity-60"
                        >
                          <div
                            className={`relative w-full overflow-hidden bg-[#141925] ${activeTab.aspectClass}`}
                          >
                            {isWebm ? (
                              <video
                                src={
                                  asset.thumb.toLowerCase().endsWith('.webm')
                                    ? asset.thumb
                                    : asset.url
                                }
                                autoPlay
                                loop
                                muted
                                playsInline
                                className={`h-full w-full ${
                                  activeKind === 'logo' || activeKind === 'icon'
                                    ? 'object-contain p-3'
                                    : 'object-cover'
                                }`}
                              />
                            ) : (
                              <img
                                src={previewSrc}
                                alt={`${activeTab.label} ${asset.width}x${asset.height}`}
                                loading="lazy"
                                decoding="async"
                                className={`h-full w-full ${
                                  activeKind === 'logo' || activeKind === 'icon'
                                    ? 'object-contain p-3'
                                    : 'object-cover'
                                }`}
                              />
                            )}
                            {isAnimatedPreview && (
                              <span className="absolute left-2 top-2 rounded bg-[#8B6BFF]/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                Animada
                              </span>
                            )}
                            {isApplying && (
                              <div className="absolute inset-0 flex items-center justify-center bg-black/70">
                                <Loader2 className="h-5 w-5 animate-spin text-[#4C82FF]" />
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-[11px] text-[#94A0B8]">
                            <span className="truncate capitalize">{asset.style || 'oficial'}</span>
                            <span className="tabular-nums shrink-0 text-[#6E7C99]">
                              {asset.width}×{asset.height}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  if (!consoleMode) return modalContent;

  return (
    <ConsoleModalControls
      revision={`${activeKind}:${mediaFilter}:${selectedSgdbGame?.id ?? ''}:${assets.length}`}
      onClose={onClose}
      onPrevTab={() => stepTab(-1)}
      onNextTab={() => stepTab(1)}
      onPrevSubTab={() => stepMediaFilter(-1)}
      onNextSubTab={() => stepMediaFilter(1)}
    >
      {modalContent}
    </ConsoleModalControls>
  );
}
