import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface DatasetOption {
  id: string;
  label: string;
  subtitle?: string;
  title?: string;
}

export interface DatasetSelectorProps {
  ariaLabel: string;
  value: string;
  options: DatasetOption[];
  customLabel?: string;
  onSelect: (id: string) => void;
}

function splitLabelAndSubtitle(opt: DatasetOption): { primary: string; secondary: string | null } {
  if (opt.subtitle) {
    return { primary: opt.label, secondary: opt.subtitle };
  }
  const match = opt.label.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
  if (match) {
    return { primary: match[1].trim(), secondary: match[2].trim() };
  }
  return { primary: opt.label, secondary: null };
}

export const DatasetSelector: React.FC<DatasetSelectorProps> = ({
  ariaLabel,
  value,
  options,
  customLabel,
  onSelect,
}) => {
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const parsedOptions = useMemo(
    () =>
      options.map((opt) => ({
        ...opt,
        ...splitLabelAndSubtitle(opt),
      })),
    [options]
  );

  const activeOpt = parsedOptions.find((o) => o.id === value) ?? null;
  const triggerPrimary =
    value === '__custom__'
      ? customLabel ?? 'Custom Upload'
      : activeOpt?.primary ?? options[0]?.label ?? 'Select dataset';
  const triggerSecondary =
    value === '__custom__' ? 'Uploaded file' : activeOpt?.secondary ?? null;
  const triggerFullTitle =
    value === '__custom__'
      ? `Loaded: ${customLabel ?? 'Custom Upload'}`
      : activeOpt?.title ?? activeOpt?.label ?? triggerPrimary;

  useEffect(() => {
    if (!open) return;
    const activeIndex = parsedOptions.findIndex((o) => o.id === value);
    setHighlightIdx(activeIndex >= 0 ? activeIndex : 0);

    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, parsedOptions, value]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => (i + 1) % Math.max(1, parsedOptions.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => (i - 1 + parsedOptions.length) % Math.max(1, parsedOptions.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = parsedOptions[highlightIdx];
      if (chosen) {
        onSelect(chosen.id);
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        ref={buttonRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={triggerFullTitle}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        className={`w-full min-h-[36px] px-2.5 py-1.5 bg-[var(--bg-canvas)] border rounded-[var(--radius-control)] text-left flex items-center justify-between gap-2 transition-colors ${
          open
            ? 'border-[var(--cta-bg)]'
            : 'border-[var(--border-control)] hover:border-[var(--border-strong)]'
        }`}
      >
        <div className="min-w-0 flex-1 flex flex-col justify-center leading-tight">
          <span className="text-xs font-medium text-[var(--ink-primary)] truncate">
            {triggerPrimary}
          </span>
          {triggerSecondary && (
            <span className="text-[10.5px] font-mono text-[var(--ink-muted)] truncate mt-0.5">
              {triggerSecondary}
            </span>
          )}
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--ink-secondary)] shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 right-0 mt-1 z-40 max-h-64 overflow-y-auto bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-popover)] shadow-lg py-1"
        >
          {parsedOptions.map((opt, idx) => {
            const selected = opt.id === value;
            const highlighted = idx === highlightIdx;
            return (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={selected}
                title={opt.title ?? opt.label}
                onMouseEnter={() => setHighlightIdx(idx)}
                onClick={() => {
                  onSelect(opt.id);
                  setOpen(false);
                  buttonRef.current?.focus();
                }}
                className={`w-full px-2.5 py-1.5 text-left flex items-start justify-between gap-2 transition-colors ${
                  highlighted ? 'bg-[var(--bg-hover)]' : 'bg-transparent'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-xs leading-snug truncate ${
                      selected
                        ? 'font-semibold text-[var(--ink-primary)]'
                        : 'font-medium text-[var(--ink-primary)]'
                    }`}
                  >
                    {opt.primary}
                  </div>
                  {opt.secondary && (
                    <div className="text-[10.5px] font-mono text-[var(--ink-muted)] leading-snug truncate">
                      {opt.secondary}
                    </div>
                  )}
                </div>
                {selected && (
                  <Check
                    className="w-3.5 h-3.5 text-[var(--ink-primary)] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
