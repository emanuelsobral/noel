import { useEffect, useRef, useState } from 'react';
import { Notice } from '../components/Feedback';
import {
  colorKeys,
  contrast,
  paletteError,
  saveCustomTheme,
  THEME_PALETTES,
  type ThemePaletteDefinition,
  type ThemePaletteId,
  useThemeCatalog,
} from '../lib/themes';
import { ConsoleModalControls } from './ConsoleModalControls';
import { ThemePreview } from './ThemePreview';
import { dismissPanel } from './usePageMotion';

const labels = ['Fundo', 'Painéis', 'Superfície elevada', 'Bordas', 'Destaque'];
export function ThemeEditor({
  base,
  copy,
  tv = false,
  close,
  select,
}: {
  base: ThemePaletteDefinition;
  copy: boolean;
  tv?: boolean;
  close: () => void;
  select: (id: ThemePaletteId) => void;
}) {
  const catalog = useThemeCatalog();
  const [draft, setDraft] = useState<ThemePaletteDefinition>(() => ({
    ...base,
    id: copy ? `custom-${crypto.getRandomValues(new Uint32Array(4)).join('-')}` : base.id,
    name: copy ? '' : base.name,
    description: 'Personalizado',
  }));
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, []);
  const name = draft.name.trim();
  const [hex, setHex] = useState<Partial<Record<(typeof colorKeys)[number], string>>>({});
  const incomplete = Object.values(hex).some((v) => v !== undefined && !/^#?[a-f0-9]{6}$/i.test(v));
  const issue = incomplete ? 'Use seis dígitos hexadecimais.' : paletteError(draft);
  const duplicate = catalog.some(
    (t) =>
      t.id !== draft.id && t.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'),
  );
  function save(remove = false) {
    if (!remove && (!name || issue || duplicate)) {
      setError(
        !name ? 'Dê um nome ao tema.' : duplicate ? 'Esse nome já existe. Escolha outro.' : issue,
      );
      return;
    }
    try {
      saveCustomTheme({ ...draft, name }, remove);
    } catch {
      setError('Não foi possível salvar neste dispositivo.');
      return;
    }
    select(remove ? 'obsidian' : draft.id);
    close();
  }
  function update(changes: Partial<ThemePaletteDefinition>) {
    setDraft({ ...draft, ...changes });
    setError('');
    setDeleting(false);
  }
  const content = (
    <div className="theme-editor rounded-2xl border border-subtle-border bg-surface p-6 text-ink-primary shadow-2xl">
      <div className="flex items-center justify-between gap-3">
        <h2 id="theme-heading" className="type-section">
          {copy ? 'Criar tema' : 'Editar tema'}
        </h2>
        <button type="button" onClick={() => dismissPanel(dialog.current, close)}>
          Cancelar
        </button>
      </div>
      <div className="mt-4 grid gap-6 md:grid-cols-[1.2fr_1fr]">
        <div className="space-y-3">
          <label className="block">
            Nome do tema
            <input
              data-console-primary=""
              className="mt-1 block w-full rounded-lg border border-subtle-border bg-canvas px-3 py-2"
              placeholder="Ex. Noite em São Paulo"
              value={draft.name}
              maxLength={36}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          {colorKeys.map((key, i) => (
            <div key={key} className="flex items-center justify-between gap-2">
              <span>{labels[i]}</span>
              <div className="flex items-center gap-2">
                {tv && (
                  <button
                    type="button"
                    aria-label={`Alternar ${labels[i]}`}
                    onClick={() => {
                      setHex((h) => ({ ...h, [key]: undefined }));
                      const options = [...new Set(THEME_PALETTES.map((t) => t[key]))];
                      update({
                        [key]: options[(options.indexOf(draft[key]) + 1) % options.length],
                      });
                    }}
                  >
                    Alternar
                  </button>
                )}
                <input
                  type="color"
                  aria-label={labels[i]}
                  className="h-8 w-11 cursor-pointer"
                  value={draft[key]}
                  onChange={(e) => {
                    setHex((h) => ({ ...h, [key]: undefined }));
                    update({ [key]: e.target.value });
                  }}
                />
                <input
                  aria-label={`Hexadecimal de ${labels[i]}`}
                  className="w-24 rounded-md border border-subtle-border bg-canvas px-2 py-1 font-mono text-sm"
                  value={hex[key] ?? draft[key]}
                  maxLength={7}
                  onChange={(e) => {
                    const value = e.target.value;
                    setHex((h) => ({ ...h, [key]: value }));
                    setError('');
                    if (/^#?[a-f0-9]{6}$/i.test(value))
                      update({ [key]: `#${value.replace(/^#/, '')}` });
                  }}
                />
              </div>
            </div>
          ))}
          {(['glow', 'radius'] as const).map((k) => {
            const v = draft[k] ?? 12;
            const max = k === 'glow' ? 30 : 24;
            const label = k === 'glow' ? 'Iluminação' : 'Cantos';
            return (
              <div key={k} className="flex items-center justify-between gap-2">
                <span>{label}</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label={`Diminuir ${label}`}
                    onClick={() => update({ [k]: Math.max(0, v - 2) })}
                  >
                    −
                  </button>
                  <span className="w-14 text-center tabular-nums">
                    {v}
                    {k === 'glow' ? '%' : ' px'}
                  </span>
                  <button
                    type="button"
                    aria-label={`Aumentar ${label}`}
                    onClick={() => update({ [k]: Math.min(max, v + 2) })}
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="min-w-0">
          <p className="mb-2 font-semibold">Prévia ao vivo</p>
          <div
            className="break-words border p-4"
            style={{
              borderRadius: draft.radius,
              borderColor: draft.border,
              background: `radial-gradient(ellipse at top right, color-mix(in srgb, ${draft.accent} ${draft.glow}%, transparent), transparent 90%),${draft.canvas}`,
            }}
          >
            <ThemePreview active={false} theme={{ ...draft, name: name || 'Seu tema' }} />
            <div className="mt-4 grid grid-cols-3 gap-2">
              {['Fundo', 'Painel', 'Foco'].map((label, i) => (
                <span
                  key={label}
                  className="border py-3 text-center text-sm"
                  style={{
                    background: [draft.canvas, draft.surface, draft.elevated][i],
                    borderColor: i === 2 ? draft.accent : draft.border,
                    borderRadius: draft.radius,
                  }}
                >
                  {label}
                </span>
              ))}
            </div>
          </div>
          <p className="mt-3 text-sm text-ink-secondary">
            Contraste do botão · {contrast(draft.accent, '#090b10').toFixed(2).replace('.', ',')}:1
          </p>
          <p className="mt-2 text-sm text-ink-secondary">
            Salvo neste dispositivo para PC e Console. Use fundos escuros e um destaque claro.
          </p>
          {(issue || error) && (
            <Notice tone={error ? 'error' : 'warning'} className="my-3">
              {error || issue}
            </Notice>
          )}
        </div>
      </div>
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        {!copy && (
          <button
            type="button"
            className="mr-auto text-rose-300"
            onClick={() => (deleting ? save(true) : setDeleting(true))}
          >
            {deleting ? 'Confirmar exclusão' : 'Excluir tema'}
          </button>
        )}
        <button type="button" className="action-accent font-semibold" onClick={() => save()}>
          Salvar e aplicar
        </button>
      </div>
    </div>
  );
  return tv ? (
    <ConsoleModalControls onClose={close}>
      <div className="fixed inset-0 z-50 grid place-items-center bg-black/70">{content}</div>
    </ConsoleModalControls>
  ) : (
    <dialog
      ref={dialog}
      aria-labelledby="theme-heading"
      onCancel={(e) => {
        e.preventDefault();
        dismissPanel(dialog.current, close);
      }}
      className="m-auto max-h-none max-w-none bg-transparent backdrop:bg-black/70"
    >
      {content}
    </dialog>
  );
}
