import React from 'react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  title?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (val: T) => void;
  ariaLabel: string;
  autoWidth?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  autoWidth = false,
  className = '',
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`${
        autoWidth ? 'inline-flex' : 'flex'
      } items-center p-[2px] bg-[var(--bg-recessed)] rounded-[var(--radius-control)] gap-0.5 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={`${
              autoWidth ? 'px-2' : 'flex-1 px-2 min-w-0'
            } h-6 text-[11px] rounded-[3px] border transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1 ${
              active
                ? 'bg-[var(--bg-canvas)] text-[var(--ink-primary)] font-medium border-[var(--border-control)] shadow-[0_1px_1px_rgba(0,0,0,0.05)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] font-normal border-transparent'
            }`}
          >
            {opt.icon}
            <span className="truncate">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
