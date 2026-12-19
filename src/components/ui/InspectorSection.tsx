import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

export interface InspectorSectionProps {
  title: string;
  storageKey?: string;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  meta?: React.ReactNode;
  children: React.ReactNode;
}

function readStoredOpen(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export const InspectorSection: React.FC<InspectorSectionProps> = ({
  title,
  storageKey,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange,
  meta,
  children,
}) => {
  const fullKey = `phaselab_acc_${(storageKey ?? title).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
  const [uncontrolledOpen, setUncontrolledOpen] = useState<boolean>(() =>
    readStoredOpen(fullKey, defaultOpen)
  );
  const open = controlledOpen ?? uncontrolledOpen;

  useEffect(() => {
    try {
      window.localStorage.setItem(fullKey, open ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [fullKey, open]);

  const handleToggle = () => {
    const next = !open;
    if (controlledOpen === undefined) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  return (
    <div className="border-b border-[var(--border-hairline)] last:border-b-0">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[var(--bg-hover)] transition-colors"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {open ? (
            <ChevronDown
              className="w-3.5 h-3.5 text-[var(--ink-secondary)] shrink-0"
              aria-hidden="true"
            />
          ) : (
            <ChevronRight
              className="w-3.5 h-3.5 text-[var(--ink-secondary)] shrink-0"
              aria-hidden="true"
            />
          )}
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-primary)] truncate">
            {title}
          </span>
        </div>
        {meta && (
          <div className="shrink-0 text-[10.5px] font-mono text-[var(--ink-muted)]">{meta}</div>
        )}
      </button>

      {open && <div className="px-3 pb-3 pt-1 space-y-2.5">{children}</div>}
    </div>
  );
};
