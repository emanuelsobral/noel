import { Check, ImageIcon, ImagePlus, Loader2, RotateCcw, Search, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Notice } from '../components/Feedback';
import {
  type FranchiseBackgroundChoice,
  saveFranchiseBackground,
} from '../lib/franchiseBackground';
import { nexusApi } from '../lib/ipc';
import type { FranchiseShelf, SteamGridDbAsset } from '../types/ipc';
import { ArtworkMedia } from './ArtworkMedia';
import { ConsoleModalControls } from './ConsoleModalControls';
import { ControllerButton } from './ControllerButton';
import { GameArtwork } from './GameArtwork';

interface ConsoleFranchiseBgModalProps {
  desktop?: boolean;
  shelf: FranchiseShelf;
  currentChoice?: FranchiseBackgroundChoice;
  onSelect: (choice: FranchiseBackgroundChoice | null) => void;
  onClose: () => void;
}

export function ConsoleFranchiseBgModal({
  desktop = false,
  shelf,
  currentChoice,
  onSelect,
  onClose,
}: ConsoleFranchiseBgModalProps) {
  const [searchQuery, setSearchQuery] = useState(shelf.name);
  const [saveError, setSaveError] = useState(false);
  useEffect(() => {
    const origin = document.activeElement;
    return () => {
      if (origin instanceof HTMLElement && origin.isConnected)
        origin.focus({ preventScroll: true });
    };
  }, []);
  const [localUploading, setLocalUploading] = useState(false);
  const [sgdbLoading, setSgdbLoading] = useState(false);
  const [sgdbError, setSgdbError] = useState<string | null>(null);
  const [sgdbAssets, setSgdbAssets] = useState<SteamGridDbAsset[]>([]);
  const [animated, setAnimated] = useState(false);
  const [searchedOnce, setSearchedOnce] = useState(false);

  const gamesWithArt = shelf.games.filter((g) => g.banner_cache_path || g.cover_cache_path);

  const handleUploadLocal = async () => {
    setLocalUploading(true);
    setSgdbError(null);
    try {
      const picked = await nexusApi.pickImageFile();
      if (!picked) return;
      const key = await nexusApi.saveShelfLocalArtwork(shelf.id, picked);
      applyChoice({ kind: 'local', key, rev: Date.now() });
    } catch (err) {
      setSgdbError(err instanceof Error ? err.message : String(err));
    } finally {
      setLocalUploading(false);
    }
  };

  const searchSgdb = async (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setSgdbLoading(true);
    setSgdbError(null);
    setSearchedOnce(true);
    try {
      const matches = await nexusApi.searchSteamGridDbGames(clean);
      if (!matches.length) {
        setSgdbAssets([]);
        setSgdbError('Nenhum resultado encontrado no SteamGridDB para esse termo.');
        return;
      }
      const heroes = await nexusApi.listSteamGridDbAssets(
        matches[0].id,
        'banner',
        animated ? 'animated' : 'all',
      );
      setSgdbAssets(heroes.slice(0, 12));
      if (!heroes.length) {
        setSgdbError('Nenhum banner (Hero) disponível no SteamGridDB para esse título.');
      }
    } catch (err) {
      setSgdbAssets([]);
      setSgdbError(err instanceof Error ? err.message : String(err));
    } finally {
      setSgdbLoading(false);
    }
  };

  useEffect(() => {
    setSearchQuery(shelf.name);
    setSgdbAssets([]);
    setSgdbError(null);
    setSearchedOnce(false);
  }, [shelf.name]);

  const applyChoice = (choice: FranchiseBackgroundChoice | null) => {
    if (!saveFranchiseBackground(shelf.id, choice)) {
      setSaveError(true);
      return;
    }
    if (choice === null) {
      void nexusApi.clearShelfLocalArtwork(shelf.id).catch(() => {});
    }

    onSelect(choice);
    onClose();
  };

  return (
    <ConsoleModalControls
      revision={`${shelf.id}:${sgdbAssets.length}:${Boolean(currentChoice)}`}
      onClose={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`Fundo da franquia ${shelf.name}`}
        className="fixed inset-0 z-[80] flex items-center justify-center bg-canvas/90 p-6 backdrop-blur-sm"
      >
        <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-subtle-border bg-surface shadow-2xl">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle-border px-6 py-4">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-bold text-ink-primary">
                <ImageIcon className="h-5 w-5 text-accent" />
                Fundo da franquia · {shelf.name}
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Escolha o banner de um jogo desta franquia ou busque um fundo no SteamGridDB.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={localUploading}
                onClick={() => void handleUploadLocal()}
                className="console-button console-primary text-xs"
              >
                {localUploading ? (
                  <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
                ) : (
                  <ImagePlus className="h-3.5 w-3.5" />
                )}
                Enviar do computador
              </button>
              {currentChoice && (
                <button
                  type="button"
                  onClick={() => applyChoice(null)}
                  className="console-button text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restaurar padrão
                </button>
              )}
              <button type="button" onClick={onClose} className="console-button text-xs">
                {!desktop && <ControllerButton button="B" />} Voltar
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
            {saveError && (
              <Notice tone="error">
                Não foi possível salvar o fundo. Verifique o armazenamento local e tente novamente.
              </Notice>
            )}
            {/* Section 1: Games in this franchise */}
            <div>
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                Usar arte de um jogo da franquia ({gamesWithArt.length})
              </p>
              {gamesWithArt.length === 0 ? (
                <p className="rounded-2xl border border-subtle-border bg-canvas/60 p-4 text-xs text-ink-secondary">
                  Nenhum jogo desta franquia possui banner ou capa local ainda. Use a busca do
                  SteamGridDB abaixo.
                </p>
              ) : (
                <div data-console-grid className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {gamesWithArt.map((game, idx) => {
                    const selected =
                      currentChoice?.kind === 'game' && currentChoice.gameId === game.id;
                    return (
                      <button
                        key={game.id}
                        type="button"
                        data-console-primary={idx === 0 ? '' : undefined}
                        onClick={() => applyChoice({ kind: 'game', gameId: game.id })}
                        className={`group relative overflow-hidden rounded-2xl border bg-canvas text-left transition ${
                          selected
                            ? 'border-accent ring-2 ring-accent/80'
                            : 'border-subtle-border hover:border-accent'
                        }`}
                      >
                        <div className="relative aspect-[16/7] w-full overflow-hidden bg-elevated">
                          <GameArtwork
                            forceAnimate
                            gameId={game.id}
                            title={game.canonical_title}
                            providerId={game.primary_provider_id}
                            hasArtwork
                            artworkPath={game.banner_cache_path ?? game.cover_cache_path}
                            kind={game.banner_cache_path ? 'banner' : 'cover'}
                            fit="cover"
                          />
                          {selected && (
                            <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-on-accent">
                              <Check className="h-3 w-3" /> Ativo
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 px-3 py-2">
                          <span className="truncate text-xs font-semibold text-ink-primary">
                            {game.canonical_title}
                          </span>
                          <span className="shrink-0 text-[10px] text-ink-secondary">
                            {game.banner_cache_path ? 'Banner' : 'Capa'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Section 2: Search SteamGridDB Heroes */}
            <div className="border-t border-subtle-border pt-5">
              <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-secondary">
                <Sparkles className="h-3.5 w-3.5 text-accent" />
                Buscar fundo (Hero) no SteamGridDB
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  className="saga-filter"
                  aria-pressed={animated}
                  disabled={sgdbLoading}
                  onClick={() => {
                    setAnimated(!animated);
                    setSgdbAssets([]);
                    setSearchedOnce(false);
                    setSgdbError(null);
                  }}
                >
                  Só animados
                </button>
                <div className="relative flex min-w-[220px] flex-1 items-center">
                  <Search className="pointer-events-none absolute left-3 h-4 w-4 text-ink-secondary" />
                  <input
                    type="text"
                    aria-label="Buscar fundo da franquia no SteamGridDB"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Nome da franquia ou jogo…"
                    className="w-full rounded-xl border border-subtle-border bg-canvas py-2.5 pl-9 pr-3 text-xs text-ink-primary placeholder:text-ink-secondary"
                  />
                </div>
                <button
                  type="button"
                  disabled={sgdbLoading || !searchQuery.trim()}
                  onClick={() => void searchSgdb(searchQuery)}
                  className="console-button console-primary text-xs"
                >
                  {sgdbLoading ? (
                    <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Buscar no SteamGridDB
                </button>
              </div>

              {sgdbError && (
                <Notice className="my-2" tone="error">
                  {sgdbError}
                </Notice>
              )}

              {sgdbAssets.length > 0 && (
                <div data-console-grid className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {sgdbAssets.map((asset) => {
                    const selected =
                      currentChoice?.kind === 'url' && currentChoice.url === asset.url;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => applyChoice({ kind: 'url', url: asset.url })}
                        className={`group relative overflow-hidden rounded-2xl border bg-canvas text-left transition ${
                          selected
                            ? 'border-accent ring-2 ring-accent/80'
                            : 'border-subtle-border hover:border-accent'
                        }`}
                      >
                        <div className="relative aspect-[16/6] w-full overflow-hidden bg-elevated">
                          <ArtworkMedia
                            src={asset.url}
                            thumb={asset.thumb}
                            mime={asset.mime}
                            alt={`Banner ${asset.width}×${asset.height}`}
                            className="h-full w-full object-cover"
                          />
                          {selected && (
                            <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-on-accent">
                              <Check className="h-3 w-3" /> Ativo
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between px-3 py-1.5 text-[11px] text-ink-secondary">
                          <span className="capitalize">{asset.style || 'oficial'}</span>
                          <span className="tabular-nums">
                            {asset.width}×{asset.height}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {!searchedOnce && (
                <p className="mt-3 text-xs text-ink-secondary">
                  Dica: selecione <strong>Buscar no SteamGridDB</strong> para carregar banners
                  panorâmicos (Heroes) oficiais e da comunidade.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </ConsoleModalControls>
  );
}
