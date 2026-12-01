import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  HardDrive,
  Library,
  Play,
  RefreshCw,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { GameArtwork } from '../components/GameArtwork';
import { formatBytes, formatPlaytime, providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import type { GameCardSummary } from '../types/ipc';

interface ShelfRowProps {
  title: string;
  subtitle?: string;
  games: GameCardSummary[];
  onQuickLaunch: (game: GameCardSummary) => void;
  onSeeAll?: () => void;
}

function ShelfRow({ title, subtitle, games, onQuickLaunch, onSeeAll }: ShelfRowProps) {
  const navigate = useNavigate();
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  if (games.length === 0) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2
            className="text-base font-semibold tracking-tight text-[#EEF2FA]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {title}
          </h2>
          {subtitle && <p className="text-xs text-[#94A0B8]">{subtitle}</p>}
        </div>
        {onSeeAll && (
          <button
            type="button"
            onClick={onSeeAll}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#94A0B8] hover:text-[#4C82FF]"
          >
            Ver todos
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="flex gap-4 overflow-x-auto pb-2">
        {games.map((game) => (
          <article
            key={game.id}
            onMouseEnter={() => setHoveredId(game.id)}
            onMouseLeave={() => setHoveredId((cur) => (cur === game.id ? null : cur))}
            className="group w-40 shrink-0"
          >
            <div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg border border-[#232B3D] bg-[#141925] transition-colors group-hover:border-[#4C82FF]/80">
              <button
                type="button"
                onClick={() => navigate(`/game/${game.id}`)}
                className="block h-full w-full text-left"
                aria-label={`Abrir detalhes de ${game.canonical_title}`}
              >
                <GameArtwork
                  gameId={game.id}
                  title={game.canonical_title}
                  providerId={game.primary_provider_id}
                  hasArtwork={Boolean(game.cover_cache_path)}
                  artworkPath={game.cover_cache_path}
                  kind="cover"
                  isHovered={hoveredId === game.id}
                  className="transition-transform duration-200 group-hover:scale-[1.03]"
                />
              </button>

              {game.is_installed && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickLaunch(game);
                  }}
                  className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-[#4C82FF] px-2 py-1 text-[11px] font-semibold text-white opacity-0 shadow-sm transition-opacity hover:bg-[#3B71EE] group-hover:opacity-100"
                >
                  <Play className="h-3 w-3 fill-current" />
                  Jogar
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => navigate(`/game/${game.id}`)}
              className="mt-2 block w-full truncate text-left text-xs font-medium text-[#EEF2FA] hover:text-[#4C82FF]"
            >
              {game.canonical_title}
            </button>
            <p className="mt-0.5 flex items-center justify-between text-[11px] text-[#94A0B8]">
              <span className="truncate">
                {game.provider_ids.length > 1
                  ? `${providerDisplayName(game.primary_provider_id)} +${game.provider_ids.length - 1}`
                  : providerDisplayName(game.primary_provider_id)}
              </span>
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  game.is_installed ? 'bg-[#2FD187]' : 'bg-[#4E5A73]'
                }`}
              />
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

export function HomePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);
  const setProviderFilter = useUiStore((s) => s.setProviderFilter);
  const setVolumeFilter = useUiStore((s) => s.setVolumeFilter);
  const setFavoritesOnly = useUiStore((s) => s.setFavoritesOnly);
  const resetFilters = useUiStore((s) => s.resetFilters);

  const dashboardQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => nexusApi.getDashboardSummary(),
  });

  const launchMutation = useMutation({
    mutationFn: (game: GameCardSummary) => nexusApi.launchGame(game.id),
    onSuccess: (event) => {
      setLaunchStatus(event);
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
    },
    onError: (err) => {
      setLaunchStatus({
        game_id: '',
        installation_id: '',
        state: 'failed',
        message: err instanceof Error ? err.message : String(err),
        pid: null,
        timestamp: new Date().toISOString(),
      });
    },
  });

  const rescanMutation = useMutation({
    mutationFn: () => nexusApi.runDiscovery(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
    },
  });

  if (dashboardQuery.isLoading) {
    return (
      <div className="flex-1 overflow-y-auto p-6">
        <div className="h-72 w-full animate-pulse rounded-2xl bg-[#141925]" />
        <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
          {['m1', 'm2', 'm3', 'm4'].map((k) => (
            <div key={k} className="h-20 animate-pulse rounded-xl bg-[#11151E]" />
          ))}
        </div>
      </div>
    );
  }

  const data = dashboardQuery.data;
  if (!data || data.total_games === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        <h1
          className="text-2xl font-bold text-[#EEF2FA]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Bem-vindo ao NEXUS Gaming Hub
        </h1>
        <p className="mt-2 max-w-md text-sm text-[#94A0B8]">
          Execute uma descoberta local para importar seus jogos da Steam, Epic Games e GOG GALAXY
          sem alterar seus launchers.
        </p>
        <button
          type="button"
          onClick={() => rescanMutation.mutate()}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#4C82FF] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3B71EE]"
        >
          <RefreshCw className="h-4 w-4" />
          Escanear bibliotecas agora
        </button>
      </div>
    );
  }

  const hero = data.hero_game;

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-7xl space-y-8">
        {hero && (
          <section className="relative h-72 w-full overflow-hidden rounded-2xl border border-[#232B3D] bg-[#11151E] md:h-80">
            <GameArtwork
              gameId={hero.id}
              title={hero.canonical_title}
              providerId={hero.primary_provider_id}
              hasArtwork={Boolean(hero.banner_cache_path || hero.cover_cache_path)}
              artworkPath={hero.banner_cache_path ?? hero.cover_cache_path}
              kind={hero.banner_cache_path ? 'banner' : 'cover'}
              forceAnimate
              className="opacity-65"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#090B10]/95 via-[#090B10]/65 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#090B10]/95 via-transparent to-transparent" />

            <div className="absolute inset-0 flex flex-col justify-end p-6 md:p-8">
              <div className="max-w-xl">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded border border-[#232B3D] bg-[#11151E]/90 px-2 py-0.5 font-medium text-[#EEF2FA]">
                    {hero.last_played_at ? 'Continuar jogando' : 'Em destaque na sua biblioteca'}
                  </span>
                  <span className="rounded border border-[#232B3D] bg-[#090B10]/80 px-2 py-0.5 text-[#94A0B8]">
                    {hero.provider_ids.map((id) => providerDisplayName(id)).join(' · ')}
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 font-medium ${
                      hero.is_installed
                        ? 'bg-[#2FD187]/15 text-[#2FD187]'
                        : 'bg-[#F5B749]/15 text-[#F5B749]'
                    }`}
                  >
                    {hero.is_installed ? 'Instalado' : 'Na biblioteca'}
                  </span>
                </div>

                {hero.logo_cache_path ? (
                  <div className="mt-3 h-16 max-w-sm">
                    <GameArtwork
                      gameId={hero.id}
                      title={hero.canonical_title}
                      providerId={hero.primary_provider_id}
                      hasArtwork
                      artworkPath={hero.logo_cache_path}
                      kind="logo"
                      forceAnimate
                      className="object-left"
                    />
                  </div>
                ) : (
                  <h1
                    className="mt-3 text-3xl font-bold tracking-tight text-[#EEF2FA] md:text-4xl"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {hero.canonical_title}
                  </h1>
                )}

                <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-[#94A0B8]">
                  {hero.total_playtime_seconds > 0 && (
                    <span className="tabular-nums">
                      Tempo registrado: {formatPlaytime(hero.total_playtime_seconds)}
                    </span>
                  )}
                  {hero.size_bytes != null && hero.size_bytes > 0 && (
                    <span className="tabular-nums">Disco: {formatBytes(hero.size_bytes)}</span>
                  )}
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-3">
                  {hero.is_installed ? (
                    <button
                      type="button"
                      disabled={launchMutation.isPending}
                      onClick={() => launchMutation.mutate(hero)}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#4C82FF] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      Jogar agora
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => navigate(`/game/${hero.id}`)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B]/90 px-4 py-2.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
                  >
                    Ver página do jogo
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}

        {data.pending_conflicts_count > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F5B749]/40 bg-[#F5B749]/10 px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5 text-[#FDE3AE]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#F5B749]" />
              <span>
                {data.pending_conflicts_count}{' '}
                {data.pending_conflicts_count === 1
                  ? 'possível duplicata multiplataforma aguardando sua revisão.'
                  : 'possíveis duplicatas multiplataforma aguardando sua revisão.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="rounded-lg border border-[#F5B749]/50 bg-[#090B10]/60 px-3 py-1.5 font-medium text-[#FDE3AE] hover:bg-[#090B10]"
            >
              Revisar em Configurações
            </button>
          </div>
        )}

        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span>Biblioteca unificada</span>
              <Library className="h-4 w-4 text-[#4C82FF]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-bold text-[#EEF2FA]">
              {data.total_games}
            </p>
            <p className="mt-0.5 text-[11px] text-[#6E7C99]">jogos canônicos visíveis</p>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span>Instalados no PC</span>
              <HardDrive className="h-4 w-4 text-[#2FD187]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-bold text-[#2FD187]">
              {data.installed_games}
            </p>
            <p className="mt-0.5 text-[11px] text-[#6E7C99]">prontos para jogar localmente</p>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span>Espaço detectado</span>
              <HardDrive className="h-4 w-4 text-[#4C82FF]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-bold text-[#EEF2FA]">
              {data.total_installed_bytes > 0 ? formatBytes(data.total_installed_bytes) : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-[#6E7C99]">
              em {data.volume_stats.length}{' '}
              {data.volume_stats.length === 1 ? 'unidade' : 'unidades'}
            </p>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-4">
            <div className="flex items-center justify-between text-xs text-[#94A0B8]">
              <span>Tempo registrado</span>
              <Clock className="h-4 w-4 text-[#F5B749]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-bold text-[#EEF2FA]">
              {data.total_playtime_seconds > 0 ? formatPlaytime(data.total_playtime_seconds) : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-[#6E7C99]">snapshots oficiais sincronizados</p>
          </div>
        </section>

        <ShelfRow
          title="Continuar jogando"
          subtitle="Seus jogos executados mais recentemente"
          games={data.continue_playing}
          onQuickLaunch={(g) => launchMutation.mutate(g)}
          onSeeAll={() => {
            resetFilters();
            navigate('/library');
          }}
        />

        <ShelfRow
          title="Favoritos"
          subtitle="Títulos marcados com estrela na sua coleção"
          games={data.favorites}
          onQuickLaunch={(g) => launchMutation.mutate(g)}
          onSeeAll={() => {
            resetFilters();
            setFavoritesOnly(true);
            navigate('/library');
          }}
        />

        <ShelfRow
          title="Recém-adicionados"
          subtitle="Últimos jogos importados ou cadastrados no NEXUS"
          games={data.recently_added}
          onQuickLaunch={(g) => launchMutation.mutate(g)}
          onSeeAll={() => {
            resetFilters();
            navigate('/library');
          }}
        />

        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
            <h2 className="text-sm font-semibold text-[#EEF2FA]">Jogos por plataforma</h2>
            <div className="mt-4 space-y-2.5">
              {data.provider_counts.map((pc) => (
                <button
                  key={pc.provider_id}
                  type="button"
                  onClick={() => {
                    if (pc.provider_id === 'hydra') {
                      navigate('/hydra');
                      return;
                    }
                    if (pc.provider_id === 'gamewave') {
                      navigate('/gamewave');
                      return;
                    }
                    resetFilters();
                    setProviderFilter(pc.provider_id);
                    navigate('/library');
                  }}
                  className="flex w-full items-center justify-between rounded-lg border border-[#232B3D] bg-[#0D1017] px-3.5 py-2.5 text-left text-xs transition-colors hover:border-[#4C82FF]/60"
                >
                  <span className="font-medium text-[#EEF2FA]">
                    {providerDisplayName(pc.provider_id)}
                  </span>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="text-[#2FD187]">{pc.installed} instalados</span>
                    <span className="text-[#94A0B8]">{pc.total} no catálogo</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-[#232B3D] bg-[#11151E] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#EEF2FA]">Armazenamento por unidade</h2>
              <button
                type="button"
                onClick={() => navigate('/storage')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#94A0B8] hover:text-[#4C82FF]"
              >
                Ver por jogo
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            {data.volume_stats.length === 0 ? (
              <p className="mt-3 text-xs text-[#94A0B8]">
                Nenhuma instalação local em disco registrada ainda.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {data.volume_stats.map((vol) => {
                  const pct =
                    data.total_installed_bytes > 0
                      ? Math.max(4, Math.round((vol.size_bytes / data.total_installed_bytes) * 100))
                      : 0;
                  return (
                    <button
                      key={vol.volume_root}
                      type="button"
                      onClick={() => {
                        resetFilters();
                        setVolumeFilter(vol.volume_root);
                        navigate('/installed');
                      }}
                      className="block w-full space-y-1.5 rounded-lg border border-[#232B3D] bg-[#0D1017] p-3 text-left transition-colors hover:border-[#4C82FF]/60"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#EEF2FA]">
                          <HardDrive className="h-3.5 w-3.5 text-[#2FD187]" />
                          Unidade {vol.volume_root.replace(/\\+$/, '')}
                        </span>
                        <span className="tabular-nums text-[#94A0B8]">
                          {vol.installed_count} jogos · {formatBytes(vol.size_bytes)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#090B10]">
                        <div
                          className="h-full rounded-full bg-[#4C82FF]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
