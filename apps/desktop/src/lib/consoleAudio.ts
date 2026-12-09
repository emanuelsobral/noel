export type ConsoleSoundKind =
  | 'move'
  | 'moveVertical'
  | 'confirm'
  | 'back'
  | 'tab'
  | 'subtab'
  | 'action'
  | 'launch';

export type ConsoleSoundLevel = 'off' | 'soft' | 'medium' | 'loud';

export const CONSOLE_SOUND_LEVELS: readonly ConsoleSoundLevel[] = ['off', 'soft', 'medium', 'loud'];

export const CONSOLE_SOUND_LABELS: Record<ConsoleSoundLevel, string> = {
  off: 'Desligado',
  soft: 'Suave',
  medium: 'Médio',
  loud: 'Alto',
};

const LEVEL_GAIN: Record<ConsoleSoundLevel, number> = {
  off: 0,
  soft: 0.35,
  medium: 0.65,
  loud: 1.0,
};

const STORAGE_KEY = 'nexus.consoleSoundLevel';

let cachedLevel: ConsoleSoundLevel | null = null;
let audioCtx: AudioContext | null = null;
let lastMoveAt = 0;

function isValidLevel(value: string | null): value is ConsoleSoundLevel {
  return value === 'off' || value === 'soft' || value === 'medium' || value === 'loud';
}

export function readConsoleSoundLevel(): ConsoleSoundLevel {
  if (cachedLevel !== null) return cachedLevel;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (isValidLevel(raw)) {
      cachedLevel = raw;
      return raw;
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  cachedLevel = 'medium';
  return cachedLevel;
}

export function setConsoleSoundLevel(level: ConsoleSoundLevel): void {
  cachedLevel = level;
  try {
    window.localStorage.setItem(STORAGE_KEY, level);
  } catch {
    // Keep in-memory level for the active session.
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (audioCtx) {
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function scheduleTone(
  ctx: AudioContext,
  options: {
    type: OscillatorType;
    startFreq: number;
    endFreq: number;
    startOffsetSec?: number;
    durationSec: number;
    peakGain: number;
    filterFreq?: number;
  },
) {
  const now = ctx.currentTime + (options.startOffsetSec ?? 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const filter = ctx.createBiquadFilter();

  osc.type = options.type;
  osc.frequency.setValueAtTime(options.startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(40, options.endFreq),
    now + options.durationSec,
  );

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(options.filterFreq ?? 2600, now);

  // Soft 3ms attack + exponential decay avoids audible click/pop artifacts.
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(Math.max(0.0002, options.peakGain), now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + options.durationSec);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + options.durationSec + 0.01);
}

/**
 * Plays a low-latency, synthesized tactile UI sound for Big Picture navigation.
 * Safe no-op when muted or when Web Audio API is unavailable (e.g., jsdom tests).
 */
export function playConsoleSound(kind: ConsoleSoundKind): void {
  const volume = LEVEL_GAIN[readConsoleSoundLevel()];
  if (volume <= 0) return;

  if (kind === 'move' || kind === 'moveVertical') {
    const nowMs = performance.now();
    if (nowMs - lastMoveAt < 35) return;
    lastMoveAt = nowMs;
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  // Tiny organic pitch variance (±1.5%) prevents rapid navigation from sounding robotic.
  const jitter = 0.985 + Math.random() * 0.03;

  switch (kind) {
    case 'move':
      scheduleTone(ctx, {
        type: 'sine',
        startFreq: 690 * jitter,
        endFreq: 450 * jitter,
        durationSec: 0.038,
        peakGain: 0.13 * volume,
        filterFreq: 2200,
      });
      scheduleTone(ctx, {
        type: 'triangle',
        startFreq: 1380 * jitter,
        endFreq: 880 * jitter,
        durationSec: 0.022,
        peakGain: 0.035 * volume,
        filterFreq: 2600,
      });
      break;

    case 'moveVertical':
      scheduleTone(ctx, {
        type: 'sine',
        startFreq: 530 * jitter,
        endFreq: 350 * jitter,
        durationSec: 0.042,
        peakGain: 0.14 * volume,
        filterFreq: 1900,
      });
      scheduleTone(ctx, {
        type: 'triangle',
        startFreq: 1060 * jitter,
        endFreq: 700 * jitter,
        durationSec: 0.024,
        peakGain: 0.03 * volume,
        filterFreq: 2200,
      });
      break;

    case 'confirm':
      scheduleTone(ctx, {
        type: 'sine',
        startFreq: 523.25, // C5
        endFreq: 530,
        durationSec: 0.095,
        peakGain: 0.12 * volume,
        filterFreq: 2800,
      });
      scheduleTone(ctx, {
        type: 'triangle',
        startFreq: 783.99, // G5
        endFreq: 792,
        startOffsetSec: 0.024,
        durationSec: 0.11,
        peakGain: 0.11 * volume,
        filterFreq: 3200,
      });
      break;

    case 'back':
      scheduleTone(ctx, {
        type: 'sine',
        startFreq: 410,
        endFreq: 245,
        durationSec: 0.082,
        peakGain: 0.13 * volume,
        filterFreq: 1600,
      });
      scheduleTone(ctx, {
        type: 'triangle',
        startFreq: 310,
        endFreq: 190,
        startOffsetSec: 0.012,
        durationSec: 0.075,
        peakGain: 0.045 * volume,
        filterFreq: 1400,
      });
      break;

    case 'tab':
      scheduleTone(ctx, {
        type: 'sine',
        startFreq: 587.33, // D5
        endFreq: 783.99, // G5
        durationSec: 0.075,
        peakGain: 0.12 * volume,
        filterFreq: 2800,
      });
      scheduleTone(ctx, {
        type: 'triangle',
        startFreq: 1174.66,
        endFreq: 1567.98,
        startOffsetSec: 0.015,
        durationSec: 0.055,
        peakGain: 0.035 * volume,
        filterFreq: 3200,
      });
      break;

    case 'subtab':
      scheduleTone(ctx, {
        type: 'sine',
        startFreq: 740,
        endFreq: 910,
        durationSec: 0.052,
        peakGain: 0.1 * volume,
        filterFreq: 2800,
      });
      break;

    case 'action':
      scheduleTone(ctx, {
        type: 'sine',
        startFreq: 610,
        endFreq: 730,
        durationSec: 0.058,
        peakGain: 0.11 * volume,
        filterFreq: 2500,
      });
      break;

    case 'launch':
      scheduleTone(ctx, {
        type: 'sine',
        startFreq: 523.25, // C5
        endFreq: 523.25,
        durationSec: 0.24,
        peakGain: 0.12 * volume,
        filterFreq: 3000,
      });
      scheduleTone(ctx, {
        type: 'triangle',
        startFreq: 659.25, // E5
        endFreq: 659.25,
        startOffsetSec: 0.045,
        durationSec: 0.25,
        peakGain: 0.1 * volume,
        filterFreq: 3200,
      });
      scheduleTone(ctx, {
        type: 'sine',
        startFreq: 783.99, // G5
        endFreq: 788,
        startOffsetSec: 0.09,
        durationSec: 0.28,
        peakGain: 0.13 * volume,
        filterFreq: 3600,
      });
      break;
  }
}
