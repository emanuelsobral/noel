import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { HashRouter, Route, Routes } from 'react-router-dom';

import { AppShell } from './components/AppShell';
import { isTauriRuntime, nexusApi } from './lib/ipc';
import { GameDetailPage } from './pages/GameDetailPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { LibraryPage } from './pages/LibraryPage';
import { SettingsPage } from './pages/SettingsPage';
import { useUiStore } from './store/uiStore';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1,
    },
  },
});

function TauriEventBridge() {
  const qc = useQueryClient();
  const setDiscoveryProgress = useUiStore((s) => s.setDiscoveryProgress);
  const setDiscovering = useUiStore((s) => s.setDiscovering);
  const setLaunchStatus = useUiStore((s) => s.setLaunchStatus);

  useEffect(() => {
    if (!isTauriRuntime()) return;

    const cleanups: Array<() => void> = [];
    let cancelled = false;

    void Promise.all([
      nexusApi.onDiscoveryProgress((ev) => setDiscoveryProgress(ev)),
      nexusApi.onDiscoveryCompleted(() => {
        setDiscovering(false);
        void qc.invalidateQueries({ queryKey: ['games'] });
        void qc.invalidateQueries({ queryKey: ['providers'] });
        void qc.invalidateQueries({ queryKey: ['volumes'] });
        void qc.invalidateQueries({ queryKey: ['diagnostics'] });
      }),
      nexusApi.onLaunchStatus((ev) => setLaunchStatus(ev)),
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
  }, [qc, setDiscovering, setDiscoveryProgress, setLaunchStatus]);

  return null;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <TauriEventBridge />
        <AppShell>
          <Routes>
            <Route path="/" element={<LibraryPage />} />
            <Route path="/installed" element={<LibraryPage installedOnly />} />
            <Route path="/game/:gameId" element={<GameDetailPage />} />
            <Route path="/integrations" element={<IntegrationsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </AppShell>
      </HashRouter>
    </QueryClientProvider>
  );
}

export default App;
