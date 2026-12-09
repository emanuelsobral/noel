import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect } from 'react';
import { HashRouter, Route, Routes, useNavigate } from 'react-router-dom';

import { AppShell } from './components/AppShell';
import { StartupSplash } from './components/StartupSplash';
import { isTauriRuntime, nexusApi } from './lib/ipc';
import { isValidThemePaletteId } from './lib/themes';
import { useUiStore } from './store/uiStore';

const AchievementsPage = lazy(() =>
  import('./pages/AchievementsPage').then((m) => ({ default: m.AchievementsPage })),
);
const ClassicsPage = lazy(() =>
  import('./pages/ClassicsPage').then((m) => ({ default: m.ClassicsPage })),
);
const ConsoleModePage = lazy(() =>
  import('./pages/ConsoleModePage').then((m) => ({ default: m.ConsoleModePage })),
);
const GameDetailPage = lazy(() =>
  import('./pages/GameDetailPage').then((m) => ({ default: m.GameDetailPage })),
);
const GameWavePage = lazy(() =>
  import('./pages/GameWavePage').then((m) => ({ default: m.GameWavePage })),
);
const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const HydraPage = lazy(() => import('./pages/HydraPage').then((m) => ({ default: m.HydraPage })));
const IntegrationsPage = lazy(() =>
  import('./pages/IntegrationsPage').then((m) => ({ default: m.IntegrationsPage })),
);
const LibraryPage = lazy(() =>
  import('./pages/LibraryPage').then((m) => ({ default: m.LibraryPage })),
);
const RecompsPage = lazy(() =>
  import('./pages/RecompsPage').then((m) => ({ default: m.RecompsPage })),
);
const ReplayPage = lazy(() =>
  import('./pages/ReplayPage').then((m) => ({ default: m.ReplayPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const StatisticsPage = lazy(() =>
  import('./pages/StatisticsPage').then((m) => ({ default: m.StatisticsPage })),
);
const StoragePage = lazy(() =>
  import('./pages/StoragePage').then((m) => ({ default: m.StoragePage })),
);
const WishlistPage = lazy(() =>
  import('./pages/WishlistPage').then((m) => ({ default: m.WishlistPage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

function PageLoadingFallback() {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center bg-canvas p-8 text-xs text-ink-secondary">
      Carregando…
    </div>
  );
}

function TauriEventBridge() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const setDiscoveryProgress = useUiStore((s) => s.setDiscoveryProgress);
  const setDiscovering = useUiStore((s) => s.setDiscovering);
  const setBatchArtworkProgress = useUiStore((s) => s.setBatchArtworkProgress);
  const setAchievementSyncProgress = useUiStore((s) => s.setAchievementSyncProgress);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);
  const setActiveSession = useUiStore((s) => s.setActiveSession);
  const setArtworkAnimationMode = useUiStore((s) => s.setArtworkAnimationMode);
  const setThemePalette = useUiStore((s) => s.setThemePalette);
  const bumpArtworkRevision = useUiStore((s) => s.bumpArtworkRevision);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    // Load persisted animation & theme preferences from SQLite on boot
    void nexusApi.getPreference('artwork_animation_mode').then((raw) => {
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (parsed === 'hover' || parsed === 'always') {
          setArtworkAnimationMode(parsed);
        }
      } catch {
        // ignore invalid preference JSON
      }
    });
    void nexusApi.getPreference('theme_palette').then((raw) => {
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (isValidThemePaletteId(parsed)) {
          setThemePalette(parsed);
        }
      } catch {
        const trimmed = raw.trim();
        if (isValidThemePaletteId(trimmed)) {
          setThemePalette(trimmed);
        }
      }
    });

    // Hydrate currently active passive session (if any) on boot
    void nexusApi.getActiveSession().then((sess) => {
      if (!sess) return;
      setActiveSession({
        session_id: sess.id,
        game_id: sess.game_id,
        game_title: sess.game_title,
        provider_id: sess.provider_id,
        exe_name: sess.exe_name,
        duration_seconds: sess.duration_seconds,
        active: sess.status === 'active',
      });
    });

    const cleanups: Array<() => void> = [];
    let cancelled = false;

    void Promise.all([
      nexusApi.onLogoUpdated((id) => {
        void qc.invalidateQueries({ queryKey: ['dashboard'] });
        void qc.invalidateQueries({ queryKey: ['games'] });
        void qc.invalidateQueries({ queryKey: ['game-detail', id] });
      }),
      nexusApi.onGameMediaUpdated((gameId) => {
        void qc.invalidateQueries({ queryKey: ['game-media', gameId] });
      }),
      nexusApi.onDiscoveryProgress((ev) => setDiscoveryProgress(ev)),
      nexusApi.onDiscoveryCompleted(() => {
        setDiscovering(false);
        void qc.invalidateQueries({ queryKey: ['dashboard'] });
        void qc.invalidateQueries({ queryKey: ['games'] });
        void qc.invalidateQueries({ queryKey: ['game-detail'] });
        void qc.invalidateQueries({ queryKey: ['providers'] });
        void qc.invalidateQueries({ queryKey: ['volumes'] });
        void qc.invalidateQueries({ queryKey: ['storage'] });
        void qc.invalidateQueries({ queryKey: ['diagnostics'] });
        void qc.invalidateQueries({ queryKey: ['import-conflicts'] });
      }),
      nexusApi.onLaunchStatus((ev) => setLaunchStatus(ev)),
      nexusApi.onBatchArtworkProgress((ev) => {
        setBatchArtworkProgress(ev.done ? null : ev);
        if (ev.updated > 0) {
          bumpArtworkRevision();
          void qc.invalidateQueries({ queryKey: ['games'] });
          void qc.invalidateQueries({ queryKey: ['dashboard'] });
        }
      }),
      nexusApi.onSyncCompleted(() => {
        void qc.invalidateQueries({ queryKey: ['accounts'] });
        void qc.invalidateQueries({ queryKey: ['sync-runs'] });
        void qc.invalidateQueries({ queryKey: ['providers'] });
        void qc.invalidateQueries({ queryKey: ['games'] });
        void qc.invalidateQueries({ queryKey: ['dashboard'] });
        void qc.invalidateQueries({ queryKey: ['gamer-statistics'] });
      }),
      nexusApi.onSessionUpdated((ev) => {
        setActiveSession(ev.active ? ev : null);
        void qc.invalidateQueries({ queryKey: ['gamer-statistics'] });
        void qc.invalidateQueries({ queryKey: ['dashboard'] });
        if (!ev.active) {
          void qc.invalidateQueries({ queryKey: ['games'] });
          void qc.invalidateQueries({ queryKey: ['game-detail', ev.game_id] });
        }
      }),
      nexusApi.onAchievementSyncProgress((ev) => {
        setAchievementSyncProgress(ev.done ? null : ev);
        if (ev.done || ev.processed % 15 === 0) {
          void qc.invalidateQueries({ queryKey: ['achievements-overview'] });
          void qc.invalidateQueries({ queryKey: ['gamer-statistics'] });
        }
        if (ev.done) {
          void qc.invalidateQueries({ queryKey: ['game-achievements'] });
        }
      }),
      nexusApi.onOpenConsoleMode(() => {
        navigate('/console');
      }),
    ]).then((unlisteners) => {
      if (cancelled) {
        for (const u of unlisteners) u();
      } else {
        cleanups.push(...unlisteners);
      }
    });

    return () => {
      cancelled = true;
      for (const u of cleanups) u();
    };
  }, [
    qc,
    navigate,
    setDiscovering,
    setDiscoveryProgress,
    setBatchArtworkProgress,
    setAchievementSyncProgress,
    setLaunchStatus,
    setActiveSession,
    setArtworkAnimationMode,
    setThemePalette,
    bumpArtworkRevision,
  ]);

  return null;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <StartupSplash />
        <TauriEventBridge />
        <Suspense fallback={<PageLoadingFallback />}>
          <Routes>
            <Route path="/console" element={<ConsoleModePage />} />
            <Route
              path="*"
              element={
                <AppShell>
                  <Suspense fallback={<PageLoadingFallback />}>
                    <Routes>
                      <Route path="/" element={<HomePage />} />
                      <Route path="/library" element={<LibraryPage />} />
                      <Route path="/installed" element={<LibraryPage installedOnly />} />
                      <Route path="/achievements" element={<AchievementsPage />} />
                      <Route path="/statistics" element={<StatisticsPage />} />
                      <Route path="/replay" element={<ReplayPage />} />
                      <Route path="/storage" element={<StoragePage />} />
                      <Route path="/wishlist" element={<WishlistPage />} />
                      <Route path="/recomps" element={<RecompsPage />} />
                      <Route path="/classics" element={<ClassicsPage />} />
                      <Route path="/hydra" element={<HydraPage />} />
                      <Route path="/gamewave" element={<GameWavePage />} />
                      <Route path="/game/:gameId" element={<GameDetailPage />} />
                      <Route path="/integrations" element={<IntegrationsPage />} />
                      <Route path="/settings" element={<SettingsPage />} />
                    </Routes>
                  </Suspense>
                </AppShell>
              }
            />
          </Routes>
        </Suspense>
      </HashRouter>
    </QueryClientProvider>
  );
}

export default App;
