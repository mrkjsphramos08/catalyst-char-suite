import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export interface ShortcutsDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ShortcutGroup {
  title: string;
  items: Array<{ keys: string; description: string }>;
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Navigation',
    items: [
      { keys: '1 – 5', description: 'Switch active module (XRD, Raman, FTIR, UV-Vis, BET)' },
      { keys: '← / →', description: 'Move between tabs in focused tab bar' },
      { keys: 'Cmd/Ctrl + K', description: 'Open Command Palette (modules, presets, actions)' },
    ],
  },
  {
    title: 'Plot & Cursor',
    items: [
      { keys: '← / →', description: 'Step crosshair along spectrum points (Shift = 10 pts)' },
      { keys: 'Double-click / R', description: 'Reset plot zoom to full dataset extent' },
      { keys: 'Shift + Drag', description: 'Drag fit or integration window directly on plot' },
      { keys: 'Scroll wheel', description: 'Zoom plot around cursor position' },
    ],
  },
  {
    title: 'Editing & History',
    items: [
      { keys: 'Cmd/Ctrl + Z', description: 'Undo last parameter, window, preset, or reset change' },
      { keys: 'Cmd/Ctrl + Shift + Z', description: 'Redo undone workspace change (or Ctrl + Y)' },
      { keys: '↑ / ↓', description: 'Step numeric input value (Shift = 10× step)' },
      { keys: 'Cmd/Ctrl + S', description: 'Export workspace session (.phaselab.json)' },
    ],
  },
  {
    title: 'General',
    items: [
      { keys: '?', description: 'Toggle this keyboard shortcuts reference' },
      { keys: 'Esc', description: 'Close open dialog, palette, or menu' },
    ],
  },
];

export const ShortcutsDialog: React.FC<ShortcutsDialogProps> = ({ isOpen, onClose }) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useFocusTrap({
    containerRef: dialogRef,
    isOpen,
    onClose,
    initialFocusRef: closeBtnRef,
  });

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--ink-primary)]/35 print:hidden"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-dialog-title"
        tabIndex={-1}
        data-testid="shortcuts-dialog"
        className="w-full max-w-[540px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-md)] shadow-[var(--shadow-popover)] overflow-hidden"
      >
        <div className="px-4 h-11 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-between gap-2">
          <h2
            id="shortcuts-dialog-title"
            className="text-sm font-semibold text-[var(--ink-primary)]"
          >
            Keyboard Shortcuts
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close keyboard shortcuts"
            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-[var(--radius-control)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[75vh] overflow-y-auto">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-muted)] pb-1 border-b border-[var(--border-hairline)]">
                {group.title}
              </h3>
              <ul className="space-y-2">
                {group.items.map((item) => (
                  <li
                    key={`${group.title}-${item.keys}`}
                    className="flex items-start justify-between gap-2 text-xs"
                  >
                    <span className="text-[var(--ink-secondary)] leading-snug">
                      {item.description}
                    </span>
                    <kbd className="shrink-0 px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink-primary)] bg-[var(--bg-subtle)] border border-[var(--border-control)] rounded-[3px] whitespace-nowrap">
                      {item.keys}
                    </kbd>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="px-4 py-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
          <span>Shortcuts pause automatically when typing in form fields.</span>
          <span className="font-mono">Esc to close</span>
        </div>
      </div>
    </div>
  );
};
