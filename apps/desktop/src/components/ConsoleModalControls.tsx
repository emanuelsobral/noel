import { type ReactNode, useRef } from 'react';
import { useConsoleFocus } from '../hooks/useConsoleFocus';
import { useConsoleGamepad } from '../hooks/useConsoleGamepad';

/** Adapts existing desktop dialogs without duplicating their validated IPC workflows. */
export function ConsoleModalControls({
  children,
  revision = 'modal',
  onClose,
  onActionX,
  onActionY,
  onPrevTab,
  onNextTab,
  onPrevSubTab,
  onNextSubTab,
}: {
  children: ReactNode;
  revision?: string;
  onClose: () => void;
  onActionX?: () => void;
  onActionY?: () => void;
  onPrevTab?: () => void;
  onNextTab?: () => void;
  onPrevSubTab?: () => void;
  onNextSubTab?: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const focus = useConsoleFocus(
    root,
    revision,
    'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)',
  );
  useConsoleGamepad({
    onLeft: () => focus.move('left'),
    onRight: () => focus.move('right'),
    onUp: () => focus.move('up'),
    onDown: () => focus.move('down'),
    onConfirm: focus.confirm,
    onBack: onClose,
    onActionX,
    onActionY,
    onPrevTab,
    onNextTab,
    onPrevSubTab,
    onNextSubTab,
  });
  return (
    <div ref={root} onFocusCapture={focus.onFocus} className="console-modal relative z-[70]">
      {children}
    </div>
  );
}
