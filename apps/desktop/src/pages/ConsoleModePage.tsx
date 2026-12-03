import { useMutation, useQuery } from '@tanstack/react-query';
import { Clock, Gamepad2, HardDrive, Info, LogOut, Play, Trophy } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { GameArtwork } from '../components/GameArtwork';
import { formatPlaytime, providerDisplayName } from '../lib/format';
import { nexusApi } from '../lib/ipc';
import type { GameCardSummary } from '../types/ipc';

interface ConsoleRow {
  id: string;
  label: string;
  games: GameCardSummary[];
}

export function ConsoleModePage() {
  const navigate = useNavigate();
  const [rowIdx, setRowIdx] = useState(0);
  const [colIdx, setColIdx] = useState(0);
  const [gamepadName, setGamepadName] = useState<string | null>(null);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  );
  const [toast, setToast] = useState<string | null>(null);

  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const dashQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => nexusApi.getDashboardSummary(),
  });
  const installedQuery = useQuery({
    queryKey: ['games', 'console-installed'],
    queryFn: () =>
      nexusApi.listGames({
        search: null,
        provider_id: null,
        installed_only: true,
        favorites_only: false,
        include_hidden: false,
        backlog_status: null,
        volume_root: null,
        sort: 'recent_played',
      }),
  });

  const launchMutation = useMutation({
    mutationFn: (game: GameCardSummary) => nexusApi.launchGame(game.id),
    onSuccess: (res, game) => {
      setToast(res.message || `Iniciando ${game.canonical_title}...`);
    },
    onError: (err) => {
      setToast(err instanceof Error ? err.message : String(err));
    },
  });

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Live clock
  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
    }, 15_000);
    return () => window.clearInterval(id);
  }, []);

  const rows: ConsoleRow[] = useMemo(() => {
    const list: ConsoleRow[] = [];
    const dash = dashQuery.data;
    const installed = installedQuery.data ?? [];

    if (dash?.continue_playing.length) {
      list.push({ id: 'continue', label: 'Continuar Jogando', games: dash.continue_playing });
    }
    if (installed.length) {
      list.push({
        id: 'installed',
        label: 'Prontos para Jogar (Instalados)',
        games: installed.slice(0, 24),
      });
    }
    if (dash?.favorites.length) {
      list.push({ id: 'favorites', label: 'Favoritos', games: dash.favorites });
    }
    if (dash?.recently_added.length) {
      list.push({ id: 'recent', label: 'Recém-Adicionados', games: dash.recently_added });
    }
    return list;
  }, [dashQuery.data, installedQuery.data]);

  const safeRowIdx = rows.length > 0 ? Math.min(rowIdx, rows.length - 1) : 0;
  const activeRow = rows[safeRowIdx];
  const safeColIdx =
    activeRow && activeRow.games.length > 0 ? Math.min(colIdx, activeRow.games.length - 1) : 0;
  const focusedGame: GameCardSummary | null = activeRow?.games[safeColIdx] ?? null;

  // Keep focused card smoothly scrolled into view
  useEffect(() => {
    if (!activeRow || !focusedGame) return;
    const key = `${activeRow.id}:${focusedGame.id}`;
    const el = cardRefs.current[key];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeRow, focusedGame]);

  const moveVertical = useCallback(
    (delta: number) => {
      if (rows.length === 0) return;
      setRowIdx((r) => {
        const next = Math.max(0, Math.min(rows.length - 1, r + delta));
        const nextLen = rows[next]?.games.length ?? 1;
        setColIdx((c) => Math.min(c, Math.max(0, nextLen - 1)));
        return next;
      });
    },
    [rows],
  );

  const moveHorizontal = useCallback(
    (delta: number) => {
      const len = activeRow?.games.length ?? 0;
      if (len === 0) return;
      setColIdx((c) => Math.max(0, Math.min(len - 1, c + delta)));
    },
    [activeRow],
  );

  const handlePrimaryAction = useCallback(() => {
    if (!focusedGame) return;
    if (focusedGame.is_installed) {
      launchMutation.mutate(focusedGame);
    } else {
      navigate(`/game/${focusedGame.id}`);
    }
  }, [focusedGame, launchMutation, navigate]);

  const handleDetailsAction = useCallback(() => {
    if (!focusedGame) return;
    navigate(`/game/${focusedGame.id}`);
  }, [focusedGame, navigate]);

  const handleExit = useCallback(() => {
    navigate('/');
  }, [navigate]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        moveHorizontal(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        moveHorizontal(-1);
      } else if (e.key === 'ArrowDown' || e.key === 'Tab') {
        e.preventDefault();
        moveVertical(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveVertical(-1);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handlePrimaryAction();
      } else if (e.key.toLowerCase() === 'i' || e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleDetailsAction();
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        handleExit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moveHorizontal, moveVertical, handlePrimaryAction, handleDetailsAction, handleExit]);

  // Native Gamepad API (XInput / Xbox / DualSense / Standard controllers)
  useEffect(() => {
    const syncConnectedName = () => {
      const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
      setGamepadName(pads[0]?.id ?? null);
    };
    syncConnectedName();
    window.addEventListener('gamepadconnected', syncConnectedName);
    window.addEventListener('gamepaddisconnected', syncConnectedName);

    let rafId = 0;
    let lastNavAt = 0;
    const prevButtons: boolean[] = [];

    const poll = (now: number) => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads.find((p): p is Gamepad => Boolean(p?.connected));
      if (pad) {
        const axX = pad.axes[0] ?? 0;
        const axY = pad.axes[1] ?? 0;
        const dUp = pad.buttons[12]?.pressed ?? false;
        const dDown = pad.buttons[13]?.pressed ?? false;
        const dLeft = pad.buttons[14]?.pressed ?? false;
        const dRight = pad.buttons[15]?.pressed ?? false;

        if (now - lastNavAt > 175) {
          if (dRight || axX > 0.5) {
            moveHorizontal(1);
            lastNavAt = now;
          } else if (dLeft || axX < -0.5) {
            moveHorizontal(-1);
            lastNavAt = now;
          } else if (dDown || axY > 0.5) {
            moveVertical(1);
            lastNavAt = now;
          } else if (dUp || axY < -0.5) {
            moveVertical(-1);
            lastNavAt = now;
          }
        }

        const isEdge = (idx: number) => {
          const pressed = pad.buttons[idx]?.pressed ?? false;
          const was = prevButtons[idx] ?? false;
          prevButtons[idx] = pressed;
          return pressed && !was;
        };

        if (isEdge(0)) handlePrimaryAction(); // A / Cross
        if (isEdge(1)) handleExit(); // B / Circle
        if (isEdge(3)) handleDetailsAction(); // Y / Triangle
        if (isEdge(4)) moveVertical(-1); // LB / L1
        if (isEdge(5)) moveVertical(1); // RB / R1
      }
      rafId = window.requestAnimationFrame(poll);
    };

    rafId = window.requestAnimationFrame(poll);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('gamepadconnected', syncConnectedName);
      window.removeEventListener('gamepaddisconnected', syncConnectedName);
    };
  }, [moveHorizontal, moveVertical, handlePrimaryAction, handleDetailsAction, handleExit]);

  const achTotal = focusedGame?.achievement_total ?? 0;
  const achUnlocked = focusedGame?.achievement_unlocked ?? 0;
  const achPct = achTotal > 0 ? Math.round((achUnlocked / achTotal) * 100) : null;

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#06080D] text-[#EEF2FA] select-none">
      {/* Dynamic Full-Bleed Ambient Backdrop */}
      {focusedGame && (focusedGame.banner_cache_path || focusedGame.cover_cache_path) && (
        <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          <div className="h-full w-full scale-105 opacity-35 blur-md transition-opacity duration-500">
            <GameArtwork
              gameId={focusedGame.id}
              title={focusedGame.canonical_title}
              providerId={focusedGame.primary_provider_id}
              hasArtwork
              artworkPath={focusedGame.banner_cache_path ?? focusedGame.cover_cache_path}
              kind={focusedGame.banner_cache_path ? 'banner' : 'cover'}
              fit="cover"
            />
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-[#06080D] via-[#06080D]/80 to-[#06080D]/50" />
        </div>
      )}

      {/* Top Console Header */}
      <header className="relative z-10 flex items-center justify-between px-10 py-5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#4C82FF]/20 text-base font-extrabold text-[#4C82FF] ring-1 ring-[#4C82FF]/40">
            N
          </div>
          <div>
            <p
              className="text-sm font-bold tracking-wide text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              NEXUS CONSOLE MODE
            </p>
            <p className="text-[11px] text-[#94A0B8]">Big Picture · Navegação por Controle</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium backdrop-blur-md ${
              gamepadName
                ? 'border-[#2FD187]/50 bg-[#10241A]/80 text-[#7BE9B5]'
                : 'border-[#232B3D] bg-[#11151E]/80 text-[#94A0B8]'
            }`}
          >
            <Gamepad2 className="h-4 w-4" />
            {gamepadName ? 'Controle Conectado' : 'Teclado / Conecte um Controle'}
          </span>

          <span className="rounded-full border border-[#232B3D] bg-[#11151E]/80 px-3.5 py-1.5 text-xs font-bold tabular-nums text-[#EEF2FA] backdrop-blur-md">
            {clockText}
          </span>

          <button
            type="button"
            onClick={handleExit}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#232B3D] bg-[#11151E]/85 px-4 py-1.5 text-xs font-semibold text-[#CBD5E8] backdrop-blur-md transition hover:border-[#4C82FF] hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sair (Esc / B)
          </button>
        </div>
      </header>

      {/* Focused Game Hero Panel */}
      <section className="relative z-10 flex flex-1 flex-col justify-end px-10 pb-6">
        {focusedGame ? (
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md border border-[#4C82FF]/40 bg-[#4C82FF]/20 px-2.5 py-0.5 font-semibold text-[#CFE0FF]">
                {providerDisplayName(focusedGame.primary_provider_id)}
              </span>
              {focusedGame.is_installed && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#2FD187]/40 bg-[#10241A]/85 px-2.5 py-0.5 font-semibold text-[#7BE9B5]">
                  <HardDrive className="h-3 w-3" />
                  Instalado{' '}
                  {focusedGame.volume_root
                    ? `(${focusedGame.volume_root.replace(/\\+$/, '')})`
                    : ''}
                </span>
              )}
              {focusedGame.total_playtime_seconds > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#232B3D] bg-[#0D1017]/80 px-2.5 py-0.5 tabular-nums text-[#CBD5E8]">
                  <Clock className="h-3 w-3 text-[#4C82FF]" />
                  {formatPlaytime(focusedGame.total_playtime_seconds)}
                </span>
              )}
              {achPct != null && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#F5B749]/35 bg-[#1B1710]/85 px-2.5 py-0.5 tabular-nums text-[#FDE68A]">
                  <Trophy className="h-3 w-3 text-[#F5B749]" />
                  {achUnlocked}/{achTotal} ({achPct}%)
                </span>
              )}
            </div>

            <h1
              className="mt-3 text-4xl font-extrabold tracking-tight text-white drop-shadow-lg md:text-5xl"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {focusedGame.canonical_title}
            </h1>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handlePrimaryAction}
                disabled={launchMutation.isPending}
                className="inline-flex items-center gap-2.5 rounded-xl bg-[#2FD187] px-7 py-3 text-sm font-extrabold text-[#07130D] shadow-lg shadow-[#2FD187]/25 transition hover:bg-[#25BA76] disabled:opacity-50"
              >
                <Play className="h-4 w-4 fill-current" />
                {focusedGame.is_installed ? 'JOGAR AGORA (A / Enter)' : 'ABRIR JOGO (A / Enter)'}
              </button>

              <button
                type="button"
                onClick={handleDetailsAction}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-[#11151E]/85 px-5 py-3 text-sm font-semibold text-white backdrop-blur-md transition hover:border-[#4C82FF]"
              >
                <Info className="h-4 w-4" />
                Detalhes (Y / I)
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-[#94A0B8]">Carregando sua biblioteca para o Modo Console...</p>
        )}

        {toast && (
          <div className="mt-4 inline-flex w-fit items-center rounded-xl border border-[#4C82FF]/50 bg-[#11151E]/95 px-4 py-2 text-xs font-semibold text-[#CFE0FF] shadow-xl">
            {toast}
          </div>
        )}
      </section>

      {/* Row Tabs + Active Carousel */}
      <section className="relative z-10 border-t border-white/10 bg-[#090B10]/85 px-10 pb-6 pt-4 backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {rows.map((r, idx) => {
              const active = idx === safeRowIdx;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setRowIdx(idx);
                    setColIdx(0);
                  }}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-[#4C82FF] text-white shadow'
                      : 'bg-[#11151E] text-[#94A0B8] hover:text-white'
                  }`}
                >
                  {r.label}
                  <span className="ml-1.5 tabular-nums opacity-75">({r.games.length})</span>
                </button>
              );
            })}
          </div>

          <div className="hidden items-center gap-4 text-[11px] text-[#6E7C99] md:flex">
            <span>↑↓ / LB-RB: Categoria</span>
            <span>←→: Selecionar</span>
            <span>A / Enter: Jogar</span>
            <span>Y: Detalhes</span>
            <span>B / Esc: Sair</span>
          </div>
        </div>

        {activeRow && (
          <div className="mt-4 flex gap-4 overflow-x-auto pb-2 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {activeRow.games.map((game, idx) => {
              const isFocused = idx === safeColIdx;
              return (
                <button
                  key={game.id}
                  ref={(el) => {
                    cardRefs.current[`${activeRow.id}:${game.id}`] = el;
                  }}
                  type="button"
                  onClick={() => {
                    if (isFocused) {
                      handlePrimaryAction();
                    } else {
                      setColIdx(idx);
                    }
                  }}
                  className={`group relative w-40 shrink-0 overflow-hidden rounded-xl border text-left transition-all duration-200 ${
                    isFocused
                      ? '-translate-y-1.5 scale-[1.04] border-[#4C82FF] bg-[#181E2B] shadow-2xl shadow-[#4C82FF]/30 ring-2 ring-[#4C82FF]'
                      : 'border-[#232B3D] bg-[#11151E] opacity-75 hover:opacity-100'
                  }`}
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#0D1017]">
                    <GameArtwork
                      gameId={game.id}
                      title={game.canonical_title}
                      providerId={game.primary_provider_id}
                      hasArtwork={Boolean(game.cover_cache_path)}
                      artworkPath={game.cover_cache_path}
                      kind="cover"
                      fit="contain"
                    />
                  </div>
                  <div className="p-2.5">
                    <p className="truncate text-xs font-bold text-[#EEF2FA]">
                      {game.canonical_title}
                    </p>
                    <p className="mt-0.5 truncate text-[10px] text-[#94A0B8]">
                      {providerDisplayName(game.primary_provider_id)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
