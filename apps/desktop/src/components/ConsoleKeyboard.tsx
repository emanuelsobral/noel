import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';
import {
  commitKeyboardText,
  type TextField,
  useConsoleKeyboard,
} from '../store/consoleKeyboardStore';
import { ControllerButton } from './ControllerButton';

const LETTERS = ['qwertyuiop', 'asdfghjklç', 'zxcvbnmáéí', 'óúâêôãõàüñ'];
const SYMBOLS = ['1234567890', '!@#$%&*()-', '_+=[]{}:;|', '.,?/\\"\'<>~'];

function Keyboard({ target }: { target: TextField }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, []);
  const close = useConsoleKeyboard((s) => s.close);
  const [value, setValue] = useState(target.value);
  const [cursor, setCursor] = useState(target.selectionStart ?? target.value.length);
  const [selectionEnd, setSelectionEnd] = useState(target.selectionEnd ?? target.value.length);
  const [upper, setUpper] = useState(false);
  const [symbols, setSymbols] = useState(false);
  const [row, setRow] = useState(0);
  const [col, setCol] = useState(0);
  const rows = [
    ...(symbols ? SYMBOLS : LETTERS).map((text) => Array.from(upper ? text.toUpperCase() : text)),
    ['Maiúsculas', '123 / ABC', 'Espaço', 'Apagar', 'Cancelar', 'Concluir'],
  ];
  const finish = (save: boolean) => {
    if (save) commitKeyboardText(target, value);
    close();
    requestAnimationFrame(() => target.isConnected && target.focus({ preventScroll: true }));
  };
  const insert = (text: string) => {
    const next = value.slice(0, cursor) + text + value.slice(selectionEnd);
    if (target.maxLength >= 0 && next.length > target.maxLength) return;
    setValue(next);
    setCursor(cursor + text.length);
    setSelectionEnd(cursor + text.length);
  };
  const erase = () => {
    const start =
      cursor === selectionEnd
        ? value.slice(0, cursor).length - (Array.from(value.slice(0, cursor)).at(-1)?.length ?? 0)
        : cursor;
    setValue(value.slice(0, start) + value.slice(selectionEnd));
    setCursor(start);
    setSelectionEnd(start);
  };
  const activate = (key: string) => {
    if (key === 'Maiúsculas') setUpper(!upper);
    else if (key === '123 / ABC') setSymbols(!symbols);
    else if (key === 'Espaço') insert(' ');
    else if (key === 'Apagar') erase();
    else if (key === 'Cancelar') finish(false);
    else if (key === 'Concluir') finish(true);
    else insert(key);
  };
  const vertical = (delta: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, row + delta));
    setRow(next);
    setCol(Math.min(col, rows[next].length - 1));
  };
  const caret = (delta: number) => {
    const next = Math.max(0, Math.min(value.length, cursor + delta));
    setCursor(next);
    setSelectionEnd(next);
  };
  useConsoleGamepad(
    {
      onLeft: () => setCol(Math.max(0, col - 1)),
      onRight: () => setCol(Math.min(rows[row].length - 1, col + 1)),
      onUp: () => vertical(-1),
      onDown: () => vertical(1),
      onConfirm: () => activate(rows[row][col]),
      onBack: () => finish(false),
      onActionX: erase,
      onActionY: () => insert(' '),
      onPrevTab: () => caret(-1),
      onNextTab: () => caret(1),
      onPrevSubTab: () => setUpper(!upper),
      onNextSubTab: () => setSymbols(!symbols),
      onMenu: () => finish(true),
    },
    false,
    true,
  );
  const label =
    target.labels?.[0]?.textContent?.trim() ||
    target.getAttribute('aria-label') ||
    target.placeholder ||
    'Digitar texto';
  const shown = target.type === 'password' ? '•'.repeat(value.length) : value;
  return createPortal(
    <div
      ref={root}
      onKeyDown={(event) => {
        if (event.key === 'Backspace') {
          event.preventDefault();
          event.stopPropagation();
          erase();
        } else if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
          event.preventDefault();
          event.stopPropagation();
          insert(event.key);
        } else if (event.key === 'Tab') {
          event.preventDefault();
          setCol((col + (event.shiftKey ? rows[row].length - 1 : 1)) % rows[row].length);
        }
      }}
      className="console-keyboard fixed inset-0 z-[200] flex items-end justify-center bg-canvas/80 p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Teclado virtual NEXUS"
    >
      <section className="w-full max-w-5xl rounded-2xl border border-subtle-border bg-surface p-6 shadow-2xl">
        <header className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-xl font-bold">{label}</h2>
          <span className="text-sm text-ink-secondary">
            <ControllerButton button="Menu" />: concluir · <ControllerButton button="B" />: cancelar
          </span>
        </header>
        <div
          className="mb-5 min-h-14 max-h-28 overflow-auto break-all rounded-xl bg-canvas p-4 text-xl"
          aria-live="polite"
        >
          <span>{shown.slice(0, cursor)}</span>
          <span className="border-l-2 border-accent">
            {shown.slice(cursor, selectionEnd) || '\u200b'}
          </span>
          {shown.slice(selectionEnd)}
        </div>
        <div className="space-y-2">
          {rows.map((keys, r) => (
            <div key={keys.join('')} className="flex gap-2">
              {keys.map((key, c) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={r === row && c === col}
                  aria-label={key}
                  onMouseEnter={() => {
                    setRow(r);
                    setCol(c);
                  }}
                  onClick={() => activate(key)}
                  className={`min-w-0 flex-1 rounded-lg border px-2 py-3 text-lg font-semibold ${r === row && c === col ? 'border-accent bg-accent text-on-accent outline-2 outline-offset-2 outline-accent' : 'border-subtle-border bg-elevated text-ink-primary'}`}
                >
                  {key}
                </button>
              ))}
            </div>
          ))}
        </div>
        <p className="mt-4 text-sm text-ink-secondary">
          Direcional: navegar · <ControllerButton button="A" />: digitar ·{' '}
          <ControllerButton button="X" />: apagar · <ControllerButton button="Y" />: espaço ·{' '}
          <ControllerButton button="LB" />/<ControllerButton button="RB" />: cursor ·{' '}
          <ControllerButton button="LT" />: maiúsculas · <ControllerButton button="RT" />: símbolos
        </p>
      </section>
    </div>,
    document.body,
  );
}

export function ConsoleKeyboard() {
  const target = useConsoleKeyboard((s) => s.target);
  useEffect(() => () => useConsoleKeyboard.getState().close(), []);
  return target ? <Keyboard target={target} /> : null;
}
