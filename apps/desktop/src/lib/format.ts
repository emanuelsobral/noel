import type {
  BacklogStatus,
  CapabilityStatus,
  ImplementationStatus,
  InstallState,
} from '../types/ipc';

export const BACKLOG_LABELS: Record<BacklogStatus, string> = {
  never_played: 'Nunca jogado',
  plan_to_play: 'Pretendo jogar',
  playing: 'Jogando',
  paused: 'Pausado',
  completed: 'Concluído',
  completed_100: 'Completado em 100%',
  dropped: 'Abandonado',
  replaying: 'Rejogando',
};

export const INSTALL_STATE_LABELS: Record<InstallState, string> = {
  installed: 'Instalado',
  incomplete: 'Instalação incompleta',
  missing_volume: 'Disco indisponível',
  uninstalled: 'Não instalado',
};

export const IMPLEMENTATION_LABELS: Record<ImplementationStatus, string> = {
  implemented: 'Implementado',
  experimental: 'Experimental',
  planned: 'Planejado',
};

export const CAPABILITY_STATUS_LABELS: Record<CapabilityStatus, string> = {
  supported: 'Suportado',
  partial: 'Parcial',
  experimental: 'Experimental',
  requires_auth: 'Requer conta',
  requires_client: 'Requer launcher',
  requires_config: 'Requer config.',
  temporarily_unavailable: 'Indisponível',
  unsupported: 'Não suportado',
  unvalidated: 'Não validado',
};

export const PROVIDER_NAMES: Record<string, string> = {
  steam: 'Steam',
  epic: 'Epic Games',
  gog: 'GOG GALAXY',
  amazon: 'Amazon Games',
  ubisoft: 'Ubisoft Connect',
  battlenet: 'Battle.net',
  ea: 'EA App',
  xbox: 'Xbox / MS Store',
  rockstar: 'Rockstar',
  hydra: 'Hydra',
  classics: 'Classics & Emuladores',
  recomps: 'Recomps & Portes',
  hytale: 'Hytale',
  gamewave: 'GameWave',
  horizon: 'Horizon',
  manual: 'Manual',
};

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || bytes <= 0) return '—';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `${gb.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} GB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} MB`;
}

export function formatDateTimePtBr(iso: string | null | undefined): string {
  if (!iso) return 'Nunca';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatPlaytime(seconds: number): string {
  if (seconds <= 0) return 'Sem registro local';
  const hours = seconds / 3600;
  if (hours < 1) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    return `${minutes} min`;
  }
  return `${hours.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`;
}

export function providerDisplayName(id: string | null | undefined): string {
  if (!id) return 'Desconhecido';
  return PROVIDER_NAMES[id] ?? id;
}
