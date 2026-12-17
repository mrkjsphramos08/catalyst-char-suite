import React, { useRef } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export interface ResetConfirmDialogProps {
  isOpen: boolean;
  sampleName: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ResetConfirmDialog: React.FC<ResetConfirmDialogProps> = ({
  isOpen,
  sampleName,
  onCancel,
  onConfirm,
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useFocusTrap({
    containerRef: dialogRef,
    isOpen,
    onClose: onCancel,
    initialFocusRef: cancelBtnRef,
  });

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--ink-primary)]/35 print:hidden"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-dialog-title"
        aria-describedby="reset-dialog-desc"
        tabIndex={-1}
        data-testid="reset-confirm-dialog"
        className="w-full max-w-[400px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-md)] shadow-[var(--shadow-popover)] overflow-hidden"
      >
        <div className="px-4 h-11 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-3.5 h-3.5 text-[var(--status-error)]" aria-hidden="true" />
            <h2 id="reset-dialog-title" className="text-sm font-semibold text-[var(--ink-primary)]">
              Reset Workspace?
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel workspace reset"
            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-[var(--radius-control)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 space-y-2.5 text-xs text-[var(--ink-secondary)] leading-relaxed">
          <p id="reset-dialog-desc">
            This will restore all 5 characterization tabs (XRD, Raman, FTIR, UV-Vis / Tauc, BET)
            and sample metadata for{' '}
            <span className="font-medium text-[var(--ink-primary)]">{sampleName}</span> back to
            factory presets.
          </p>
          <p className="text-[11px] text-[var(--ink-muted)]">
            Your previous state will be pushed onto the Undo history stack so you can restore it
            immediately with <span className="font-mono text-[var(--ink-primary)]">Cmd/Ctrl+Z</span>{' '}
            or the notification Undo button.
          </p>
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-end gap-2">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onCancel}
            className="h-7 px-3 text-xs font-medium text-[var(--ink-primary)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] rounded-[var(--radius-control)] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            data-testid="confirm-reset-workspace-btn"
            className="h-7 px-3 text-xs font-medium text-[var(--cta-fg)] bg-[var(--status-error)] hover:opacity-90 rounded-[var(--radius-control)] transition-opacity"
          >
            Reset Workspace
          </button>
        </div>
      </div>
    </div>
  );
};
