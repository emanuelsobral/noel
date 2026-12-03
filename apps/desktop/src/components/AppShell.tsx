import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bookmark,
  CheckCircle2,
  Compass,
  FolderGit2,
  Gamepad2,
  HardDrive,
  Home,
  Library,
  MonitorPlay,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Settings,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';

import { nexusApi } from '../lib/ipc';
import { useUiStore } from '../store/uiStore';
import { ManualGameModal } from './ManualGameModal';

interface AppShellProps {
  children: ReactNode;
}

const PRIMARY_NAV_ITEMS = [
  { to: '/', label: 'Início', icon: Home },
  { to: '/library', label: 'Biblioteca', icon: Library },
  { to: '/installed', label: 'Instalados', icon: CheckCircle2 },
  { to: '/achievements', label: 'Conquistas', icon: Trophy },
  { to: '/statistics', label: 'Estatísticas', icon: BarChart3 },
  { to: '/replay', label: 'NEXUS Replay', icon: Sparkles },
  { to: '/storage', label: 'Armazenamento', icon: HardDrive },
  { to: '/wishlist', label: 'Wishlist', icon: Bookmark },
];

const SPECIALIZED_NAV_ITEMS = [
  { to: '/recomps', label: 'Recomps', icon: Rocket },
  { to: '/classics', label: 'Classics', icon: Gamepad2 },
  { to: '/hydra', label: 'Hydra', icon: FolderGit2 },
  { to: '/gamewave', label: 'GameWave', icon: Compass },
];

const SYSTEM_NAV_ITEMS = [
  { to: '/integrations', label: 'Integrações', icon: Plug },
  { to: '/settings', label: 'Configurações', icon: Settings },
];

export function AppShell({ children }: AppShellProps) {
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const search = useUiStore((s) => s.search);
  const setSearch = useUiStore((s) => s.setSearch);
  const setManualModalOpen = useUiStore((s) => s.setManualModalOpen);
  const isDiscovering = useUiStore((s) => s.isDiscovering);
  const discoveryMessage = useUiStore((s) => s.discoveryMessage);
  const setDiscovering = useUiStore((s) => s.setDiscovering);
  const batchArtworkProgress = useUiStore((s) => s.batchArtworkProgress);
  const achievementSyncProgress = useUiStore((s) => s.achievementSyncProgress);
  const lastLaunchStatus = useUiStore((s) => s.lastLaunchStatus);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);
  const activeSession = useUiStore((s) => s.activeSession);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (location.pathname !== '/library' && location.pathname !== '/installed') {
          navigate('/library');
        }
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [location.pathname, navigate]);

  const rescanMutation = useMutation({
    mutationFn: () => {
      setDiscovering(true);
      return nexusApi.runDiscovery();
    },
    onSettled: () => {
      setDiscovering(false);
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      void queryClient.invalidateQueries({ queryKey: ['volumes'] });
      void queryClient.invalidateQueries({ queryKey: ['storage'] });
      void queryClient.invalidateQueries({ queryKey: ['diagnostics'] });
      void queryClient.invalidateQueries({ queryKey: ['import-conflicts'] });
    },
  });

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#090B10] text-[#EEF2FA]">
      <aside
        aria-label="Navegação principal"
        className={`flex shrink-0 flex-col border-r border-[#232B3D] bg-[#11151E] transition-[width] duration-150 ${
          sidebarCollapsed ? 'w-16' : 'w-56'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[#232B3D] px-3">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 pl-1">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#4C82FF]/15 text-sm font-bold text-[#4C82FF]">
                N
              </div>
              <span
                className="text-sm font-bold tracking-tight text-[#EEF2FA]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                NEXUS
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
            className="rounded-md p-1.5 text-[#94A0B8] hover:bg-[#181E2B] hover:text-[#EEF2FA]"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto p-2">
          <div className="space-y-1">
            {PRIMARY_NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                title={sidebarCollapsed ? label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#4C82FF]/15 text-[#EEF2FA]'
                      : 'text-[#94A0B8] hover:bg-[#181E2B] hover:text-[#EEF2FA]'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{label}</span>}
              </NavLink>
            ))}
          </div>

          <div className="space-y-1 border-t border-[#232B3D] pt-3">
            {!sidebarCollapsed && (
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#6E7C99]">
                Especializados
              </div>
            )}
            {SPECIALIZED_NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                title={sidebarCollapsed ? label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#4C82FF]/15 text-[#EEF2FA]'
                      : 'text-[#94A0B8] hover:bg-[#181E2B] hover:text-[#EEF2FA]'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{label}</span>}
              </NavLink>
            ))}
          </div>

          <div className="space-y-1 border-t border-[#232B3D] pt-3">
            {SYSTEM_NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                title={sidebarCollapsed ? label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#4C82FF]/15 text-[#EEF2FA]'
                      : 'text-[#94A0B8] hover:bg-[#181E2B] hover:text-[#EEF2FA]'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{label}</span>}
              </NavLink>
            ))}
          </div>
        </nav>

        {!sidebarCollapsed && (
          <div className="border-t border-[#232B3D] p-3 text-[11px] text-[#6E7C99]">
            NEXUS Gaming Hub · Fase 4
          </div>
        )}
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#232B3D] bg-[#11151E]/95 px-5">
          <search className="relative flex max-w-md flex-1 items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[#6E7C99]" />
            <input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (location.pathname !== '/library' && location.pathname !== '/installed') {
                  navigate('/library');
                }
              }}
              placeholder="Buscar na biblioteca... (Ctrl+K)"
              aria-label="Buscar jogos na biblioteca"
              className="w-full rounded-lg border border-[#232B3D] bg-[#090B10] py-1.5 pl-9 pr-3 text-sm text-[#EEF2FA] placeholder:text-[#5B6780] focus:border-[#4C82FF] focus:outline-none"
            />
          </search>

          <div className="flex items-center gap-2.5">
            {activeSession?.active && (
              <Link
                to={`/game/${activeSession.game_id}`}
                className="hidden items-center gap-2 rounded-lg border border-[#2FD187]/40 bg-[#10261D] px-2.5 py-1 text-xs font-medium text-[#2FD187] hover:border-[#2FD187] md:inline-flex"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#2FD187]" />
                <span className="max-w-[180px] truncate">Jogando: {activeSession.game_title}</span>
              </Link>
            )}

            {isDiscovering && (
              <span
                role="status"
                aria-live="polite"
                className="hidden items-center gap-2 text-xs text-[#94A0B8] lg:inline-flex"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#4C82FF]" />
                {discoveryMessage ?? 'Escaneando bibliotecas...'}
              </span>
            )}

            <button
              type="button"
              onClick={() => navigate('/console')}
              title="Abrir Modo Console (Big Picture com suporte a controle)"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-1.5 text-xs font-medium text-[#EEF2FA] hover:border-[#4C82FF]"
            >
              <MonitorPlay className="h-3.5 w-3.5 text-[#4C82FF]" />
              Modo Console
            </button>

            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B3D] bg-[#181E2B] px-3 py-1.5 text-xs font-medium text-[#EEF2FA] hover:border-[#3A4868]"
            >
              <Plus className="h-3.5 w-3.5" />
              Adicionar jogo
            </button>

            <button
              type="button"
              disabled={isDiscovering || rescanMutation.isPending}
              onClick={() => rescanMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#4C82FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B71EE] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  isDiscovering || rescanMutation.isPending ? 'animate-spin' : ''
                }`}
              />
              Reescanear
            </button>
          </div>
        </header>

        {batchArtworkProgress && !batchArtworkProgress.done && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between border-b border-[#232B3D] bg-[#131C30] px-5 py-2 text-xs text-[#CFE0FF]"
          >
            <div className="flex items-center gap-3">
              <span className="h-2 w-2 animate-pulse rounded-full bg-[#4C82FF]" />
              <span>
                Buscando artes faltantes ({batchArtworkProgress.processed}/
                {batchArtworkProgress.total})
                {batchArtworkProgress.current_game_title
                  ? ` — ${batchArtworkProgress.current_game_title}`
                  : ''}
                {' · '}
                {batchArtworkProgress.updated} atualizados
              </span>
            </div>
            <button
              type="button"
              onClick={() => void nexusApi.cancelBatchArtwork()}
              className="inline-flex items-center gap-1 rounded border border-[#232B3D] bg-[#090B10]/60 px-2.5 py-1 text-[11px] text-[#EEF2FA] hover:border-[#F05D6C]"
            >
              <X className="h-3 w-3" />
              Cancelar
            </button>
          </div>
        )}

        {achievementSyncProgress && !achievementSyncProgress.done && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between border-b border-[#232B3D] bg-[#141A2E] px-5 py-2 text-xs text-[#CFE0FF]"
          >
            <div className="flex items-center gap-3">
              <span className="h-2 w-2 animate-pulse rounded-full bg-[#F5B749]" />
              <span>
                Sincronizando conquistas Steam ({achievementSyncProgress.processed}/
                {achievementSyncProgress.total})
                {achievementSyncProgress.current_game_title
                  ? ` — ${achievementSyncProgress.current_game_title}`
                  : ''}
                {' · '}
                {achievementSyncProgress.unlocked_found.toLocaleString('pt-BR')} desbloqueadas em{' '}
                {achievementSyncProgress.games_with_achievements} jogos
              </span>
            </div>
            <button
              type="button"
              onClick={() => void nexusApi.cancelAchievementSync()}
              className="inline-flex items-center gap-1 rounded border border-[#232B3D] bg-[#090B10]/60 px-2.5 py-1 text-[11px] text-[#EEF2FA] hover:border-[#F05D6C]"
            >
              <X className="h-3 w-3" />
              Cancelar
            </button>
          </div>
        )}

        {lastLaunchStatus && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between border-b border-[#232B3D] bg-[#141B2B] px-5 py-2 text-xs text-[#CFE0FF]"
          >
            <span>{lastLaunchStatus.message}</span>
            <button
              type="button"
              onClick={() => setLaunchStatus(null)}
              className="text-[#94A0B8] hover:text-[#EEF2FA]"
            >
              Fechar
            </button>
          </div>
        )}

        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</main>
      </div>

      <ManualGameModal />
    </div>
  );
}
