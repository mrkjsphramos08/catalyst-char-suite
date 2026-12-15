import React from 'react';

export interface NumberFieldProps {
  id?: string;
  value: number | string;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  ariaLabel?: string;
  invalid?: boolean;
  disabled?: boolean;
  widthClass?: string;
  className?: string;
  title?: string;
}

export const NumberField: React.FC<NumberFieldProps> = ({
  id,
  value,
  onChange,
  min,
  max,
  step = 0.01,
  unit,
  ariaLabel,
  invalid = false,
  disabled = false,
  widthClass = 'w-[76px]',
  className = '',
  title,
}) => {
  const clamp = (val: number) => {
    let next = val;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    return Number(next.toPrecision(10));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const current = Number(value);
      if (!Number.isFinite(current)) return;
      e.preventDefault();
      const mult = e.shiftKey ? 10 : 1;
      const delta = (e.key === 'ArrowUp' ? 1 : -1) * step * mult;
      onChange(clamp(current + delta));
    }
  };

  return (
    <div
      className={`inline-flex items-center h-7 bg-[var(--bg-canvas)] border rounded-[var(--radius-control)] transition-colors focus-within:border-[var(--cta-bg)] ${
        invalid
          ? 'border-[var(--status-error)] bg-[#FEF2F2]/50 focus-within:border-[var(--status-error)]'
          : 'border-[var(--border-control)] hover:border-[var(--border-strong)]'
      } ${disabled ? 'opacity-50 pointer-events-none' : ''} ${widthClass} ${className}`}
      title={title}
    >
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        value={value}
        onKeyDown={handleKeyDown}
        onChange={(e) => {
          const parsed = Number(e.target.value);
          if (Number.isFinite(parsed)) {
            onChange(parsed);
          }
        }}
        className="w-full min-w-0 h-full px-1.5 text-right font-mono tabular-nums text-xs bg-transparent text-[var(--ink-primary)] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
      />
      {unit && (
        <span className="pr-1.5 pl-0.5 font-mono text-[10px] text-[var(--ink-muted)] select-none shrink-0">
          {unit}
        </span>
      )}
    </div>
  );
};
