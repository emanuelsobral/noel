import { Gamepad2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { retroArtSources } from '../lib/consoleRetro';

export function RetroSystemArt({
  system,
  kind,
}: {
  system: string;
  kind: 'hero' | 'color' | 'white';
}) {
  const sources = retroArtSources(system, kind);
  return <SystemImage key={system + kind} sources={sources} hero={kind === 'hero'} />;
}

function SystemImage({ sources, hero }: { sources: string[]; hero: boolean }) {
  const [index, setIndex] = useState(0);
  return sources[index] ? (
    <img
      src={sources[index]}
      loading={hero ? 'eager' : 'lazy'}
      alt=""
      referrerPolicy="no-referrer"
      className="h-full w-full object-contain"
      style={{
        imageRendering: hero && sources[index].includes('/consoles/') ? 'pixelated' : undefined,
      }}
      onError={() => setIndex((i) => i + 1)}
    />
  ) : (
    <Gamepad2 aria-hidden className="h-full max-h-16 w-full text-ink-secondary" />
  );
}

export function RetroSystemShelf({
  systems,
  selected,
  focused,
  onSelect,
}: {
  systems: { key: string; name: string }[];
  selected: string;
  focused: boolean;
  onSelect: (key: string) => void;
}) {
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (active.current?.dataset.system === selected)
      active.current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected]);
  return (
    <nav
      aria-label="Plataformas de emulação"
      className="mb-4 flex shrink-0 gap-3 overflow-x-auto p-1"
    >
      {systems.map((system) => {
        const chosen = system.key === selected;
        return (
          <button
            type="button"
            key={system.key}
            data-system={system.key}
            ref={chosen ? active : undefined}
            aria-pressed={chosen}
            onClick={() => onSelect(system.key)}
            className={`flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-sm ${chosen ? 'border-accent bg-surface text-ink-primary' : 'border-subtle-border text-ink-secondary'} ${chosen && focused ? 'ring-2 ring-accent' : ''}`}
          >
            <span className="block h-8 w-12">
              <RetroSystemArt system={system.key} kind={chosen ? 'color' : 'white'} />
            </span>
            {system.name}
          </button>
        );
      })}
    </nav>
  );
}
