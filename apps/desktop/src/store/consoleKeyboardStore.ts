import { create } from 'zustand';

export type TextField = HTMLInputElement | HTMLTextAreaElement;
export function isConsoleTextField(element: Element | null): element is TextField {
  return (
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement &&
      ['text', 'search', 'url', 'email', 'password', 'tel', 'number'].includes(element.type))
  );
}

export const useConsoleKeyboard = create<{
  target: TextField | null;
  open: (target: TextField) => void;
  close: () => void;
}>((set) => ({
  target: null,
  open: (target) => {
    if (!target.disabled && !target.readOnly) set({ target });
  },
  close: () => set({ target: null }),
}));

export function commitKeyboardText(target: TextField, value: string) {
  if (!target.isConnected) return;
  const prototype =
    target instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(target, value);
  target.dispatchEvent(new Event('input', { bubbles: true }));
}
