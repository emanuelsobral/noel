import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  CloudDownload,
  Database,
  Download,
  FileJson,
  FileText,
  Film,
  Filter,
  FolderOpen,
  GitMerge,
  KeyRound,
  MonitorDown,
  Palette,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AmbientSettings } from '../components/Ambient';
import {
  ControllerButton,
  ControllerContext,
  type ControllerPreference,
  readControllerPreference,
} from '../components/ControllerButton';
import { DescriptionApiSettings } from '../components/DescriptionApiSettings';
import { Loading, Notice } from '../components/Feedback';
import { ManualGameMerger } from '../components/ManualGameMerger';
import { ThemeEditor } from '../components/ThemeEditor';
import { ThemePreview } from '../components/ThemePreview';
import { formatBytes, providerDisplayName } from '../lib/format';
import { isTauriRuntime, nexusApi } from '../lib/ipc';
import { type ThemePaletteId, useThemeCatalog } from '../lib/themes';
import { type ArtworkAnimationMode, useUiStore } from '../store/uiStore';
import type { ExportBackupResult } from '../types/ipc';

export function SettingsPage() {
  const route = useLocation();
  useEffect(() => {
    const id = new URLSearchParams(route.search).get('section');
    if (!id) return;
    const node = document.getElementById(`setting-${id}`);
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: 'center' });
  }, [route]);
  const queryClient = useQueryClient();
  const animationMode = useUiStore((s) => s.artworkAnimationMode);
  const setArtworkAnimationMode = useUiStore((s) => s.setArtworkAnimationMode);
  const [prompts, setPrompts] = useState<ControllerPreference>(readControllerPreference);
  const palettes = useThemeCatalog();
  const [editingTheme, setEditingTheme] = useState<'new' | 'edit' | null>(null);
  const themePalette = useUiStore((s) => s.themePalette);
  const setThemePalette = useUiStore((s) => s.setThemePalette);
  const batchArtworkProgress = useUiStore((s) => s.batchArtworkProgress);

  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [keyMessage, setKeyMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [steamApiKeyDraft, setSteamApiKeyDraft] = useState('');
  const [steamIdDraft, setSteamIdDraft] = useState('');
  const [steamMessage, setSteamMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [backupDir, setBackupDir] = useState<string | null>(null);
  const [backupResult, setBackupResult] = useState<ExportBackupResult | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  const diagQuery = useQuery({
    queryKey: ['diagnostics'],
    queryFn: () => nexusApi.getDiagnostics(),
  });

  const sgdbStatusQuery = useQuery({
    queryKey: ['steamgriddb-status'],
    queryFn: () => nexusApi.getSteamGridDbStatus(),
  });

  const steamWebStatusQuery = useQuery({
    queryKey: ['steam-web-api-status'],
    queryFn: () => nexusApi.getSteamWebApiStatus(),
  });

  const conflictsQuery = useQuery({
    queryKey: ['import-conflicts'],
    queryFn: () => nexusApi.listImportConflicts(),
  });

  const hideMacPrefQuery = useQuery({
    queryKey: ['pref-hide-mac-steam'],
    queryFn: () => nexusApi.getPreference('hide_mac_only_steam_apps'),
  });

  const hideMacSteamApps =
    (hideMacPrefQuery.data ?? 'true').trim().toLowerCase() !== 'false' &&
    (hideMacPrefQuery.data ?? 'true').trim() !== '0';

  const toggleHideMacMutation = useMutation({
    mutationFn: (enabled: boolean) =>
      nexusApi.setPreference('hide_mac_only_steam_apps', enabled ? 'true' : 'false'),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pref-hide-mac-steam'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['statistics'] });
    },
  });

  const trayClosePrefQuery = useQuery({
    queryKey: ['pref-tray-close'],
    queryFn: () => nexusApi.getPreference('minimize_to_tray_on_close'),
  });
  const trayLaunchPrefQuery = useQuery({
    queryKey: ['pref-tray-launch'],
    queryFn: () => nexusApi.getPreference('minimize_to_tray_on_launch'),
  });
  const minimizeToTrayOnClose =
    (trayClosePrefQuery.data ?? 'false').trim().toLowerCase() === 'true';
  const minimizeToTrayOnLaunch =
    (trayLaunchPrefQuery.data ?? 'false').trim().toLowerCase() === 'true';

  const toggleTrayPrefMutation = useMutation({
    mutationFn: ({ key, enabled }: { key: string; enabled: boolean }) =>
      nexusApi.setPreference(key, enabled ? 'true' : 'false'),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: [
          vars.key === 'minimize_to_tray_on_close' ? 'pref-tray-close' : 'pref-tray-launch',
        ],
      });
    },
  });

  const handleChangeThemePalette = (id: ThemePaletteId) => {
    setThemePalette(id);
    if (isTauriRuntime()) {
      void nexusApi.setPreference('theme_palette', JSON.stringify(id));
    }
  };

  useEffect(() => {
    if (steamWebStatusQuery.data?.steam_id && !steamIdDraft) {
      setSteamIdDraft(steamWebStatusQuery.data.steam_id);
    }
  }, [steamWebStatusQuery.data?.steam_id, steamIdDraft]);

  const saveKeyMutation = useMutation({
    mutationFn: (key: string) => nexusApi.setSteamGridDbApiKey(key),
    onSuccess: () => {
      setApiKeyDraft('');
      setKeyMessage({
        kind: 'ok',
        text: 'Chave salva com segurança no Windows Credential Manager.',
      });
      void queryClient.invalidateQueries({ queryKey: ['steamgriddb-status'] });
    },
    onError: (err) => {
      setKeyMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    },
  });

  const deleteKeyMutation = useMutation({
    mutationFn: () => nexusApi.deleteSteamGridDbApiKey(),
    onSuccess: () => {
      setKeyMessage({
        kind: 'ok',
        text: 'Chave removida do Windows Credential Manager.',
      });
      void queryClient.invalidateQueries({ queryKey: ['steamgriddb-status'] });
    },
    onError: (err) => {
      setKeyMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    },
  });

  const batchArtMutation = useMutation({
    mutationFn: () => nexusApi.fillMissingArtwork(),
    onSuccess: (summary) => {
      setKeyMessage({
        kind: 'ok',
        text: summary.cancelled
          ? `Busca cancelada (${summary.updated} jogos atualizados).`
          : `Busca concluída: ${summary.updated} atualizados, ${summary.skipped} sem alteração.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      setKeyMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    },
  });

  const saveSteamApiMutation = useMutation({
    mutationFn: () =>
      nexusApi.configureSteamWebApi(steamApiKeyDraft.trim() || null, steamIdDraft.trim() || null),
    onSuccess: (status) => {
      setSteamApiKeyDraft('');
      setSteamMessage({
        kind: 'ok',
        text: status.configured
          ? 'Configuração salva no Windows Credential Manager. Iniciando sincronização automática da conta Steam...'
          : 'Configuração da Steam salva.',
      });
      void queryClient.invalidateQueries({ queryKey: ['steam-web-api-status'] });
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      if (status.configured) {
        syncSteamOwnedMutation.mutate();
      }
    },
    onError: (err) => {
      setSteamMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    },
  });

  const deleteSteamApiMutation = useMutation({
    mutationFn: () => nexusApi.deleteSteamWebApiKey(),
    onSuccess: () => {
      setSteamMessage({
        kind: 'ok',
        text: 'Chave Steam Web API removida do Windows Credential Manager.',
      });
      void queryClient.invalidateQueries({ queryKey: ['steam-web-api-status'] });
    },
  });

  const syncSteamOwnedMutation = useMutation({
    mutationFn: () => nexusApi.syncSteamOwnedGames(),
    onSuccess: (summary) => {
      setSteamMessage({
        kind: summary.warning ? 'err' : 'ok',
        text:
          summary.warning ??
          `Sincronizado: ${summary.total_owned} jogos na conta (${summary.newly_imported} novos, ${summary.playtime_updated} com tempo oficial).`,
      });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['providers'] });
      void queryClient.invalidateQueries({ queryKey: ['diagnostics'] });
      void queryClient.invalidateQueries({ queryKey: ['import-conflicts'] });
    },
    onError: (err) => {
      setSteamMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    },
  });

  const resolveConflictMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'merge' | 'keep_separate' }) =>
      nexusApi.resolveImportConflict(id, action),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['import-conflicts'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const exportJsonMutation = useMutation({
    mutationFn: () => nexusApi.exportLibraryJson(backupDir),
    onSuccess: (res) => {
      setBackupResult(res);
      setBackupError(null);
    },
    onError: (err) => {
      setBackupError(err instanceof Error ? err.message : String(err));
    },
  });

  const backupDbMutation = useMutation({
    mutationFn: () => nexusApi.backupDatabaseSqlite(backupDir),
    onSuccess: (res) => {
      setBackupResult(res);
      setBackupError(null);
    },
    onError: (err) => {
      setBackupError(err instanceof Error ? err.message : String(err));
    },
  });

  const importEpicColsMutation = useMutation({
    mutationFn: () => nexusApi.importEpicV2Collections(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['collections'] });
      void queryClient.invalidateQueries({ queryKey: ['games'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['home-personal-collections'] });
    },
  });

  const handlePickBackupDir = async () => {
    const picked = await nexusApi.pickDirectory('Escolher pasta de destino para backups do NEXUS');
    if (picked) setBackupDir(picked);
  };

  const handleSaveKey = (e: FormEvent) => {
    e.preventDefault();
    setKeyMessage(null);
    if (!apiKeyDraft.trim()) return;
    saveKeyMutation.mutate(apiKeyDraft.trim());
  };

  const handleSaveSteamApi = (e: FormEvent) => {
    e.preventDefault();
    setSteamMessage(null);
    saveSteamApiMutation.mutate();
  };

  const handleChangeAnimationMode = (mode: ArtworkAnimationMode) => {
    setArtworkAnimationMode(mode);
    if (isTauriRuntime()) {
      void nexusApi.setPreference('artwork_animation_mode', JSON.stringify(mode));
    }
  };

  const activeThemeDef = palettes.find((t) => t.id === themePalette) ?? palettes[0];
  const diag = diagQuery.data;
  const sgdb = sgdbStatusQuery.data;
  const steamWeb = steamWebStatusQuery.data;
  const conflicts = conflictsQuery.data ?? [];

  return (
    <div className="utility-screen min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-6">
      <div className="border-b border-subtle-border pb-4">
        <h1
          className="text-xl font-semibold tracking-tight text-ink-primary"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Configurações e diagnóstico local
        </h1>
        <p className="mt-1 text-xs text-ink-secondary">
          Personalize a aparência, os controles e o comportamento do launcher.
        </p>
      </div>

      <div className="mt-6 grid w-full grid-cols-1 gap-4 md:grid-cols-2">
        {/* Theme Palettes */}
        <section
          id="setting-appearance"
          tabIndex={-1}
          className="rounded-xl border border-subtle-border bg-surface p-5 md:col-span-2"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
            <Palette className="h-4 w-4 text-accent" />
            Aparência
          </div>
          <p className="mt-1 text-xs text-ink-secondary">
            O tema selecionado vale para o PC e o Console. Os fundos das sagas são mantidos.
          </p>
          <AmbientSettings />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="action-accent rounded-lg px-4 py-2 text-sm font-bold"
              onClick={() => setEditingTheme('new')}
            >
              + Criar tema
            </button>
            {themePalette.startsWith('custom-') && (
              <button
                type="button"
                className="rounded-lg border border-subtle-border px-4 py-2 text-sm"
                onClick={() => setEditingTheme('edit')}
              >
                Editar tema
              </button>
            )}
            <span className="text-sm text-ink-secondary">
              Base para o novo tema · {activeThemeDef.name}
            </span>
          </div>
          {editingTheme && (
            <ThemeEditor
              base={activeThemeDef}
              copy={editingTheme === 'new'}
              close={() => setEditingTheme(null)}
              select={handleChangeThemePalette}
            />
          )}
          <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            {palettes.map((t) => {
              const active = themePalette === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleChangeThemePalette(t.id)}
                  aria-pressed={active}
                  className={`theme-choice flex min-w-0 flex-col items-start rounded-xl border p-3 text-left transition ${
                    active
                      ? 'border-accent bg-elevated ring-1 ring-accent/50'
                      : 'border-subtle-border bg-canvas hover:border-accent'
                  }`}
                >
                  <ThemePreview theme={t} active={active} />
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle-border bg-canvas/80 px-4 py-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
              Tema ativo · {palettes.find((t) => t.id === themePalette)?.name}
            </span>
            <div className="flex items-center gap-2">
              <span className="rounded-lg border border-subtle-border bg-elevated px-3 py-1 text-xs font-semibold text-ink-primary">
                Superfície
              </span>
              <span className="rounded-lg border border-accent bg-accent/15 px-3 py-1 text-xs font-bold text-ink-primary ring-2 ring-accent/50">
                Item em foco
              </span>
              <span className="rounded-lg bg-accent px-3 py-1 text-xs font-bold text-on-accent">
                Jogar
              </span>
            </div>
          </div>
        </section>

        <section
          id="setting-controller"
          tabIndex={-1}
          className="rounded-xl border border-subtle-border bg-surface p-5 md:col-span-2"
        >
          <h2 className="text-base font-bold">Botões do modo Console</h2>
          <p className="mt-1 text-sm text-ink-secondary">
            Escolha os símbolos das ações. No modo automático, o controle conectado define o padrão.
          </p>
          <div className="mt-4 grid gap-3 lg:grid-cols-3">
            {(['auto', 'xbox', 'playstation'] as const).map((id) => (
              <button
                key={id}
                type="button"
                className="saga-filter justify-center"
                aria-pressed={prompts === id}
                onClick={() => {
                  localStorage.setItem('nexus.controllerPrompts', id);
                  setPrompts(id);
                }}
              >
                {id === 'auto' ? 'Automático' : id === 'xbox' ? 'Xbox' : 'PlayStation'}
                {id !== 'auto' && (
                  <ControllerContext.Provider value={id}>
                    {(['A', 'B', 'X', 'Y'] as const).map((key) => (
                      <ControllerButton key={key} button={key} />
                    ))}
                  </ControllerContext.Provider>
                )}
              </button>
            ))}
          </div>
        </section>
        {/* System Tray & Game Mode */}
        <section
          id="setting-tray"
          tabIndex={-1}
          className="rounded-xl border border-subtle-border bg-surface p-5 md:col-span-2"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
            <MonitorDown className="h-4 w-4 text-accent" />
            Bandeja do Windows (System Tray) e Modo Leve
          </div>
          <p className="mt-1 text-xs text-ink-secondary">
            Mantenha o NEXUS rodando discretamente na bandeja do Windows para rastrear suas sessões
            e consumir o mínimo de memória enquanto você joga.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="flex items-center justify-between gap-3 rounded-lg border border-subtle-border bg-canvas p-3.5">
              <div>
                <p className="text-xs font-semibold text-ink-primary">
                  Minimizar para a bandeja ao fechar
                </p>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  Clicar no X oculta o app na bandeja em vez de encerrar. Use o menu da bandeja para
                  sair.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={minimizeToTrayOnClose}
                disabled={toggleTrayPrefMutation.isPending}
                onClick={() =>
                  toggleTrayPrefMutation.mutate({
                    key: 'minimize_to_tray_on_close',
                    enabled: !minimizeToTrayOnClose,
                  })
                }
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  minimizeToTrayOnClose ? 'bg-[#2FD187]' : 'bg-[#2B354C]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-canvas transition-transform ${
                    minimizeToTrayOnClose ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-subtle-border bg-canvas p-3.5">
              <div>
                <p className="text-xs font-semibold text-ink-primary">
                  Minimizar para a bandeja ao jogar
                </p>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  Oculta a janela automaticamente ao iniciar qualquer jogo para foco total e menor
                  uso de RAM.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={minimizeToTrayOnLaunch}
                disabled={toggleTrayPrefMutation.isPending}
                onClick={() =>
                  toggleTrayPrefMutation.mutate({
                    key: 'minimize_to_tray_on_launch',
                    enabled: !minimizeToTrayOnLaunch,
                  })
                }
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  minimizeToTrayOnLaunch ? 'bg-[#2FD187]' : 'bg-[#2B354C]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-canvas transition-transform ${
                    minimizeToTrayOnLaunch ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </section>

        {/* Library Platform Filters */}
        <section
          id="setting-filters"
          tabIndex={-1}
          className="rounded-xl border border-subtle-border bg-surface p-5 md:col-span-2"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-[1_1_36rem]">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                <Filter className="h-4 w-4 text-accent" />
                Filtros da biblioteca (Windows)
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                <strong className="font-semibold text-ink-primary/85">
                  Ocultar AppIDs legados exclusivos de Mac (Steam):
                </strong>{' '}
                remove automaticamente duplicatas antigas exclusivas de macOS na Steam (como GTA
                III, Vice City, San Andreas, Civilization IV e Call of Duty Mac) da Home e da
                Biblioteca sem apagar nenhum registro.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={hideMacSteamApps}
              disabled={toggleHideMacMutation.isPending}
              onClick={() => toggleHideMacMutation.mutate(!hideMacSteamApps)}
              className={`inline-flex shrink-0 items-center gap-2.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
                hideMacSteamApps
                  ? 'border-[#2FD187]/50 bg-[#10241A] text-[#7BE9B5] hover:border-[#2FD187]'
                  : 'border-subtle-border bg-canvas text-ink-secondary hover:border-accent hover:text-white'
              } disabled:opacity-50`}
            >
              <span
                className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                  hideMacSteamApps ? 'bg-[#2FD187]' : 'bg-[#2B354C]'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 rounded-full bg-canvas transition-transform ${
                    hideMacSteamApps ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
              {hideMacSteamApps ? 'Ocultando Mac' : 'Mostrando tudo'}
            </button>
          </div>
        </section>
        <section
          id="setting-steam"
          tabIndex={-1}
          className="rounded-xl border border-subtle-border bg-surface p-5 min-w-0 md:col-span-2 xl:col-span-1"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
              <CloudDownload className="h-4 w-4 text-accent" />
              Steam Web API — Biblioteca completa (jogos não instalados e horas oficiais)
            </div>
            {steamWeb && (
              <span
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-0.5 text-[11px] font-medium ${
                  steamWeb.configured
                    ? 'bg-[#2FD187]/15 text-[#2FD187]'
                    : 'border border-subtle-border bg-canvas text-ink-secondary'
                }`}
              >
                {steamWeb.configured && <CheckCircle2 className="h-3 w-3" />}
                {steamWeb.configured
                  ? `Configurada (${steamWeb.storage_backend})`
                  : 'Opcional · Não configurada'}
              </span>
            )}
          </div>

          <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
            Importa todos os jogos da sua conta Steam — inclusive os que ainda não estão instalados
            (com botão <strong className="text-ink-primary">Instalar na Steam</strong>) e o tempo de
            jogo oficial. Gere sua chave gratuita em{' '}
            <span className="text-ink-primary">steamcommunity.com/dev/apikey</span> e mantenha
            &ldquo;Detalhes de jogos&rdquo; como público no perfil Steam.
          </p>

          <form
            onSubmit={handleSaveSteamApi}
            className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            <div>
              <label htmlFor="steam-web-key" className="block text-[11px] text-ink-secondary">
                Steam Web API Key
              </label>
              <input
                id="steam-web-key"
                type="password"
                value={steamApiKeyDraft}
                onChange={(e) => setSteamApiKeyDraft(e.target.value)}
                placeholder={
                  steamWeb?.configured
                    ? 'Digite nova chave para substituir...'
                    : 'Cole sua Steam Web API Key...'
                }
                autoComplete="off"
                className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary placeholder:text-[#5B6780] focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="steam-id64" className="block text-[11px] text-ink-secondary">
                SteamID64{' '}
                {steamWeb?.detected_steam_id ? '(detectado automaticamente da Steam local)' : ''}
              </label>
              <input
                id="steam-id64"
                type="text"
                value={steamIdDraft}
                onChange={(e) => setSteamIdDraft(e.target.value)}
                placeholder="Ex.: 76561198000000000"
                className="mt-1 w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary placeholder:text-[#5B6780] focus:border-accent focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <button
                type="submit"
                disabled={
                  saveSteamApiMutation.isPending ||
                  (!steamApiKeyDraft.trim() && !steamIdDraft.trim())
                }
                className="rounded-lg bg-elevated border border-subtle-border px-4 py-2 text-xs font-semibold text-ink-primary hover:border-accent disabled:opacity-50"
              >
                {saveSteamApiMutation.isPending ? 'Salvando...' : 'Salvar configuração'}
              </button>

              {steamWeb?.configured && (
                <>
                  <button
                    type="button"
                    disabled={syncSteamOwnedMutation.isPending}
                    onClick={() => syncSteamOwnedMutation.mutate()}
                    className="inline-flex items-center gap-1.5 rounded-lg action-accent px-4 py-2 text-xs font-semibold"
                  >
                    <CloudDownload className="h-3.5 w-3.5" />
                    {syncSteamOwnedMutation.isPending
                      ? 'Sincronizando conta Steam...'
                      : 'Sincronizar biblioteca Steam'}
                  </button>

                  <button
                    type="button"
                    disabled={deleteSteamApiMutation.isPending}
                    onClick={() => deleteSteamApiMutation.mutate()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#F05D6C]/40 bg-[#F05D6C]/10 px-3 py-2 text-xs font-medium text-[#F7A3AC] hover:bg-[#F05D6C]/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remover chave
                  </button>
                </>
              )}
            </div>
          </form>

          {steamMessage && (
            <Notice className="mt-3" tone={steamMessage.kind === 'ok' ? 'success' : 'error'}>
              {steamMessage.text}
            </Notice>
          )}
        </section>

        <section
          id="setting-art"
          tabIndex={-1}
          className="rounded-xl border border-subtle-border bg-surface p-5 min-w-0 md:col-span-2 xl:col-span-1"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
              <KeyRound className="h-4 w-4 text-accent" />
              SteamGridDB — Artes oficiais e personalizadas (Grids, Heroes, Logos e Ícones)
            </div>
            {sgdb && (
              <span
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-0.5 text-[11px] font-medium ${
                  sgdb.configured
                    ? 'bg-[#2FD187]/15 text-[#2FD187]'
                    : 'border border-subtle-border bg-canvas text-ink-secondary'
                }`}
              >
                {sgdb.configured && <CheckCircle2 className="h-3 w-3" />}
                {sgdb.configured ? `Configurada (${sgdb.storage_backend})` : 'Não configurada'}
              </span>
            )}
          </div>

          <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
            Gere sua chave gratuita em{' '}
            <span className="text-ink-primary">steamgriddb.com/profile/preferences/api</span> e cole
            abaixo. A chave é armazenada exclusivamente no{' '}
            <strong className="text-ink-primary">Windows Credential Manager</strong>.
          </p>

          <form onSubmit={handleSaveKey} className="mt-4 flex flex-wrap items-center gap-2.5">
            <input
              type="password"
              value={apiKeyDraft}
              onChange={(e) => setApiKeyDraft(e.target.value)}
              placeholder={
                sgdb?.configured
                  ? 'Digite uma nova chave para substituir a atual...'
                  : 'Cole sua SteamGridDB API Key...'
              }
              aria-label="Chave de API do SteamGridDB"
              autoComplete="off"
              className="min-w-0 flex-[1_1_16rem] rounded-lg border border-subtle-border bg-canvas px-3 py-2 text-xs text-ink-primary placeholder:text-[#5B6780] focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              disabled={saveKeyMutation.isPending || !apiKeyDraft.trim()}
              className="rounded-lg action-accent px-4 py-2 text-xs font-semibold"
            >
              {saveKeyMutation.isPending ? 'Salvando...' : 'Salvar chave'}
            </button>
            {sgdb?.configured && (
              <>
                <button
                  type="button"
                  disabled={batchArtMutation.isPending || Boolean(batchArtworkProgress)}
                  onClick={() => batchArtMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-accent/50 bg-accent/15 px-3 py-2 text-xs font-medium text-ink-primary hover:bg-accent/25 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Buscar artes faltantes
                </button>
                <button
                  type="button"
                  disabled={deleteKeyMutation.isPending}
                  onClick={() => deleteKeyMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F05D6C]/40 bg-[#F05D6C]/10 px-3 py-2 text-xs font-medium text-[#F7A3AC] hover:bg-[#F05D6C]/20 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remover
                </button>
              </>
            )}
          </form>

          {keyMessage && (
            <Notice className="mt-3" tone={keyMessage.kind === 'ok' ? 'success' : 'error'}>
              {keyMessage.text}
            </Notice>
          )}
        </section>

        <DescriptionApiSettings desktop />

        <section
          id="setting-motion"
          tabIndex={-1}
          className="rounded-xl border border-subtle-border bg-surface p-5 md:col-span-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
                <Film className="h-4 w-4 text-accent" />
                Reprodução de artes animadas (.webm) na grade
              </div>
              <p className="mt-1 text-xs text-ink-secondary">
                Escolha se capas animadas em vídeo reproduzem continuamente ou apenas ao passar o
                mouse (menor uso de GPU/bateria em bibliotecas grandes).
              </p>
            </div>
            <fieldset className="inline-flex rounded-lg border border-subtle-border bg-canvas p-1">
              <button
                type="button"
                aria-pressed={animationMode === 'always'}
                onClick={() => handleChangeAnimationMode('always')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                  animationMode === 'always'
                    ? 'action-accent'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Sempre animadas
              </button>
              <button
                type="button"
                aria-pressed={animationMode === 'hover'}
                onClick={() => handleChangeAnimationMode('hover')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                  animationMode === 'hover'
                    ? 'action-accent'
                    : 'text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Apenas no hover
              </button>
            </fieldset>
          </div>
        </section>

        {conflicts.length > 0 && (
          <section className="rounded-xl border border-[#F5B749]/40 bg-surface p-5 md:col-span-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
              <GitMerge className="h-4 w-4 text-[#F5B749]" />
              Revisão de agrupamento multiplataforma ({conflicts.length})
            </div>
            <p className="mt-1 text-xs text-ink-secondary">
              Correspondências ambíguas nunca são mescladas à força. Escolha abaixo se cada par é o
              mesmo jogo ou deve permanecer separado:
            </p>
            <div className="mt-4 space-y-2.5">
              {conflicts.map((c) => (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-subtle-border bg-canvas p-3.5 text-xs"
                >
                  <div>
                    <p className="font-medium text-ink-primary">
                      {c.raw_title} ({providerDisplayName(c.provider_id)}) ↔ {c.candidate_title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-secondary">
                      {c.reason} · Confiança {Math.round(c.confidence_score * 100)}%
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={resolveConflictMutation.isPending}
                      onClick={() => resolveConflictMutation.mutate({ id: c.id, action: 'merge' })}
                      className="rounded-md action-accent px-3 py-1.5 text-xs font-semibold"
                    >
                      Agrupar
                    </button>
                    <button
                      type="button"
                      disabled={resolveConflictMutation.isPending}
                      onClick={() =>
                        resolveConflictMutation.mutate({ id: c.id, action: 'keep_separate' })
                      }
                      className="rounded-md border border-subtle-border bg-elevated px-3 py-1.5 text-xs text-ink-primary hover:border-accent"
                    >
                      Manter separados
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="rounded-xl border border-subtle-border bg-surface p-5 md:col-span-2">
          <ManualGameMerger />
        </section>

        <section
          id="setting-epic"
          tabIndex={-1}
          className="rounded-xl border border-subtle-border bg-surface p-5 min-w-0 md:col-span-2 xl:col-span-1"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
              <Download className="h-4 w-4 text-accent" />
              Importar Coleções e Favoritos do Epic Games Launcher v2
            </div>
            <span className="rounded border border-accent/35 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-accent">
              100% offline · collections-cache.json
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
            Importa automaticamente os seus <strong>Favoritos</strong> e coleções personalizadas
            criadas no novo Epic Games Launcher v2 para o N.o.e.L, vinculando os jogos da Epic já
            descobertos na sua biblioteca.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={importEpicColsMutation.isPending}
              onClick={() => importEpicColsMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg action-accent px-4 py-2 text-xs font-semibold"
            >
              {importEpicColsMutation.isPending
                ? 'Importando coleções da Epic...'
                : 'Importar Coleções e Favoritos da Epic'}
            </button>
            {importEpicColsMutation.isSuccess && (
              <span className="text-xs text-[#2FD187]">
                {importEpicColsMutation.data.games_linked > 0
                  ? `${importEpicColsMutation.data.collections_imported} coleção(ões) · ${importEpicColsMutation.data.favorites_marked} favorito(s) novo(s) · ${importEpicColsMutation.data.games_linked} vínculo(s) (${importEpicColsMutation.data.collection_names.join(', ')})`
                  : 'Nenhuma coleção da Epic v2 encontrada para vincular (execute uma descoberta primeiro).'}
              </span>
            )}
            {importEpicColsMutation.isError && (
              <span className="text-xs text-[#F7A3AC]">
                Erro ao importar coleções da Epic: {String(importEpicColsMutation.error)}
              </span>
            )}
          </div>
        </section>

        <section
          id="setting-backup"
          tabIndex={-1}
          className="rounded-xl border border-subtle-border bg-surface p-5 min-w-0 md:col-span-2 xl:col-span-1"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
              <Download className="h-4 w-4 text-[#2FD187]" />
              Exportação e Backup Local (Biblioteca, Coleções, Tags e Wishlist)
            </div>
            <span className="rounded border border-[#2FD187]/35 bg-[#2FD187]/10 px-2 py-0.5 text-[10px] font-medium text-[#2FD187]">
              Zero credenciais ou tokens incluídos
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
            Gere uma cópia portátil da sua biblioteca em JSON legível ou um backup consistente do
            banco SQLite via <code className="font-mono text-ink-primary/85">VACUUM INTO</code>.
            Nenhuma chave de API, senha ou token OAuth entra nos arquivos exportados.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={exportJsonMutation.isPending}
              onClick={() => exportJsonMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg action-accent px-4 py-2 text-xs font-semibold"
            >
              <FileJson className="h-3.5 w-3.5" />
              {exportJsonMutation.isPending ? 'Exportando JSON...' : 'Exportar biblioteca (JSON)'}
            </button>

            <button
              type="button"
              disabled={backupDbMutation.isPending}
              onClick={() => backupDbMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2FD187]/45 bg-[#2FD187]/12 px-4 py-2 text-xs font-semibold text-[#9AF0C7] hover:bg-[#2FD187]/20 disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5 text-[#2FD187]" />
              {backupDbMutation.isPending ? 'Gerando backup...' : 'Backup do banco SQLite (.db)'}
            </button>

            <button
              type="button"
              onClick={() => void handlePickBackupDir()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-subtle-border bg-elevated px-3 py-2 text-xs font-medium text-ink-primary/85 hover:border-accent"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              {backupDir ? 'Alterar pasta de destino' : 'Escolher pasta (opcional)'}
            </button>

            {backupDir && (
              <button
                type="button"
                onClick={() => setBackupDir(null)}
                className="text-[11px] text-ink-secondary hover:text-white"
              >
                Usar pasta padrão
              </button>
            )}
          </div>

          {backupDir && (
            <p className="mt-2 truncate text-[11px] text-ink-secondary">
              Pasta selecionada: <span className="font-mono text-ink-primary/85">{backupDir}</span>
            </p>
          )}

          {backupError && (
            <Notice tone="error" className="mt-3">
              {backupError}
            </Notice>
          )}

          {backupResult && (
            <Notice tone="success" className="mt-3">
              <p className="font-semibold">
                {backupResult.kind === 'json'
                  ? 'Exportação JSON concluída com sucesso!'
                  : 'Backup online SQLite concluído com sucesso!'}
              </p>
              <p className="mt-1 break-all font-mono text-[11px] text-ink-secondary">
                {backupResult.output_path}
              </p>
              <p className="mt-1 text-[11px] text-ink-primary/85 tabular-nums">
                Tamanho: {formatBytes(backupResult.size_bytes)} · {backupResult.games_count} jogos ·{' '}
                {backupResult.collections_count} coleções · {backupResult.tags_count} tags ·{' '}
                {backupResult.wishlist_count} wishlist
              </p>
            </Notice>
          )}
        </section>

        <section
          id="setting-database"
          tabIndex={-1}
          className="rounded-xl border border-subtle-border bg-surface p-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
            <Database className="h-4 w-4 text-accent" />
            Banco de dados e estatísticas
          </div>
          {diag ? (
            <dl className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-ink-secondary">Versão do NEXUS</dt>
                <dd className="tabular-nums font-medium text-ink-primary">v{diag.app_version}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-secondary">Jogos catalogados</dt>
                <dd className="tabular-nums font-medium text-ink-primary">{diag.total_games}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-secondary">Jogos instalados</dt>
                <dd className="tabular-nums font-medium text-[#2FD187]">{diag.installed_games}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-secondary">Provedores registrados</dt>
                <dd className="tabular-nums font-medium text-ink-primary">
                  {diag.providers_count}
                </dd>
              </div>
            </dl>
          ) : (
            <Loading>Carregando diagnóstico…</Loading>
          )}
        </section>

        <section
          id="setting-security"
          tabIndex={-1}
          className="rounded-xl border border-subtle-border bg-surface p-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
            <ShieldCheck className="h-4 w-4 text-[#2FD187]" />
            Isolamento e segurança
          </div>
          <ul className="mt-4 space-y-2 text-xs text-ink-secondary">
            <li>• Capabilities Tauri restritas sem execução arbitrária de shell.</li>
            <li>• Descoberta 100% somente leitura sem alteração em launchers.</li>
            <li>• Zero injeção de DLL, hooks ou interferência em anticheat.</li>
            <li>• Protocolo de artes validado por UUID canônico + magic bytes.</li>
          </ul>
        </section>

        {diag && (
          <section
            id="setting-paths"
            tabIndex={-1}
            className="rounded-xl border border-subtle-border bg-surface p-5 md:col-span-2"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-ink-primary">
              <FileText className="h-4 w-4 text-accent" />
              Caminhos locais resolvidos dinamicamente
            </div>
            <dl className="mt-4 space-y-3 text-xs">
              <div>
                <dt className="text-ink-secondary">Banco SQLite (WAL + FTS5)</dt>
                <dd className="mt-0.5 break-all text-ink-primary">{diag.db_path}</dd>
              </div>
              <div>
                <dt className="text-ink-secondary">Diretório de logs rotativos</dt>
                <dd className="mt-0.5 break-all text-ink-primary">{diag.logs_dir}</dd>
              </div>
            </dl>
          </section>
        )}
      </div>
    </div>
  );
}
