import { Cloud, Gamepad2, Monitor, Swords, User, Users, UsersRound } from 'lucide-react';
import { providerDisplayName } from '../lib/format';
import type { ProviderGameView } from '../types/ipc';
import { ProviderIcon } from './ProviderIcon';

const modes = [
  ['single player', 'Um jogador', User],
  ['co op', 'Cooperativo', UsersRound],
  ['multiplayer', 'Multijogador', Users],
  ['competitive', 'Competitivo', Swords],
] as const;

function normalize(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[-_ ]+/g, ' ')
    .replace(/^multi player$/, 'multiplayer')
    .replace(/^coop$/, 'co op');
}

type Source = Pick<ProviderGameView, 'provider_id' | 'source_metadata_json' | 'commercial_origin'>;

function gameInfo(sources: Source[], active: string | null) {
  const features = new Set<string>();
  const platforms = new Set<string>();
  let cloud = false;
  let acquired = '';
  let support = '';
  for (const source of sources) {
    let data: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(source.source_metadata_json ?? '{}');
      if (parsed && typeof parsed === 'object') data = parsed;
    } catch {
      // Uma origem com dados incompletos não impede a exibição das demais.
    }
    if (source.provider_id === 'epic') {
      cloud ||= data.epic_cloud_saves === true;
      if (
        typeof data.acquisition_date === 'string' &&
        /^\d{4}-\d\d-\d\d/.test(data.acquisition_date)
      ) {
        acquired ||= data.acquisition_date.slice(0, 10).split('-').reverse().join('/');
      }
    }
    if (source.provider_id !== active) continue;
    const system = [
      data.system_name,
      data.source_platform,
      ['classics', 'recomps'].includes(source.provider_id) && source.commercial_origin,
    ].find((v) => typeof v === 'string' && v.trim());
    if (typeof system === 'string') platforms.add(system.trim());
    if (Array.isArray(data.features)) {
      for (const value of data.features)
        if (typeof value === 'string') features.add(normalize(value));
    }
    const value = data.controller_support;
    if (typeof value === 'string' && ['full', 'partial', 'none'].includes(normalize(value)))
      support = normalize(value);
    else if (value === true) support ||= 'yes';
  }
  if (!support || support === 'yes') {
    if (features.has('partial controller support')) support = 'partial';
    else if (features.has('full controller support')) support = 'full';
    else if (features.has('controller support')) support = 'yes';
  }
  const label =
    new Map([
      ['full', 'Suporte total a controle'],
      ['partial', 'Suporte parcial a controle'],
      ['yes', 'Compatível com controle'],
      ['none', 'Sem suporte a controle'],
    ]).get(support) ?? 'Controle não informado';
  return { label, features, platforms, cloud, acquired };
}

export function GameInfoBadges({
  sources,
  selected,
  tv = false,
}: {
  sources: Source[];
  selected?: string | null;
  tv?: boolean;
}) {
  const stores = new Set(sources.map((source) => source.provider_id));
  const active = selected ?? sources[0]?.provider_id ?? null;
  const { label, features, platforms, cloud, acquired } = gameInfo(sources, active);
  const chip =
    'type-meta inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-canvas/90 px-2.5 py-1 font-medium text-ink-primary';
  return (
    <>
      {Array.from(stores, (id) => (
        <span key={id} className={chip + (id === active ? ' ring-1 ring-accent' : '')}>
          <ProviderIcon providerId={id} className="h-4 w-4" />
          {providerDisplayName(id)}
        </span>
      ))}
      {Array.from(platforms, (name) => (
        <span key={name} className={chip}>
          <Monitor size={16} aria-hidden />
          {name}
        </span>
      ))}
      <span className={chip}>
        <Gamepad2 size={18} aria-hidden />
        {label}
        {stores.size > 1 && active ? ` · ${providerDisplayName(active)}` : ''}
      </span>
      {modes.map(
        ([key, text, Icon]) =>
          features.has(key) && (
            <span key={key} className={chip}>
              <Icon size={16} aria-hidden />
              {text}
            </span>
          ),
      )}
      {cloud && (
        <span className={chip}>
          <Cloud size={16} aria-hidden />
          Nuvem da Epic
        </span>
      )}
      {!tv && acquired && <span className={chip}>Na Epic desde {acquired}</span>}
    </>
  );
}
