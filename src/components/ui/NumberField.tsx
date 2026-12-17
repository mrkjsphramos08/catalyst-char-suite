import React, { useEffect, useId, useState } from 'react';

export interface NumberFieldProps {
  id?: string;
  value: number | string;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  /** When true, value must be strictly greater than `min` (e.g. > 0). */
  strictMin?: boolean;
  step?: number;
  unit?: string;
  ariaLabel?: string;
  invalid?: boolean;
  errorMessage?: string | null;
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
  strictMin = false,
  step = 0.01,
  unit,
  ariaLabel,
  invalid = false,
  errorMessage = null,
  disabled = false,
  widthClass = 'w-[76px]',
  className = '',
  title,
}) => {
  const errId = useId();
  const [draft, setDraft] = useState<string>(String(value));
  const [isEditing, setIsEditing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isEditing) {
      setDraft(String(value));
    }
  }, [value, isEditing]);

  const validateValue = (parsed: number): string | null => {
    if (!Number.isFinite(parsed)) {
      return 'Enter a valid number.';
    }
    const label = ariaLabel || 'Value';
    const unitSuffix = unit ? ` ${unit}` : '';
    if (min !== undefined) {
      if (strictMin && parsed <= min) {
        return `${label} must be > ${min}${unitSuffix}.`;
      }
      if (!strictMin && parsed < min) {
        return `${label} must be ≥ ${min}${unitSuffix}.`;
      }
    }
    if (max !== undefined && parsed > max) {
      return `${label} must be ≤ ${max}${unitSuffix}.`;
    }
    return null;
  };

  const clamp = (val: number) => {
    let next = val;
    if (min !== undefined) {
      const floor = strictMin ? min + step : min;
      next = Math.max(floor, next);
    }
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
      const next = clamp(current + delta);
      setLocalError(null);
      setDraft(String(next));
      onChange(next);
    }
  };

  const activeError = localError ?? errorMessage;
  const isInvalid = invalid || Boolean(activeError);

  return (
    <div className="inline-flex flex-col items-end">
      <div
        className={`inline-flex items-center h-7 bg-[var(--bg-canvas)] border rounded-[var(--radius-control)] transition-colors focus-within:border-[var(--cta-bg)] ${
          isInvalid
            ? 'border-[var(--status-error)] bg-[var(--status-error-bg)] focus-within:border-[var(--status-error)]'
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
          aria-invalid={isInvalid || undefined}
          aria-describedby={activeError ? errId : undefined}
          value={isEditing ? draft : value}
          onFocus={() => {
            setIsEditing(true);
            setDraft(String(value));
          }}
          onBlur={() => {
            setIsEditing(false);
            if (localError) {
              // Keep invalid feedback visible briefly if out of range, or restore on blur?
              // Restore safe display value on blur while keeping message if user left invalid value
              setDraft(String(value));
            }
          }}
          onKeyDown={handleKeyDown}
          onChange={(e) => {
            const raw = e.target.value;
            setDraft(raw);
            if (raw.trim() === '' || raw === '-' || raw === '.') {
              setLocalError(`${ariaLabel || 'Value'} is required.`);
              return;
            }
            const parsed = Number(raw);
            const err = validateValue(parsed);
            if (err) {
              setLocalError(err);
              return;
            }
            setLocalError(null);
            onChange(parsed);
          }}
          className="w-full min-w-0 h-full px-1.5 text-right font-mono tabular-nums text-xs bg-transparent text-[var(--ink-primary)] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        />
        {unit && (
          <span className="pr-1.5 pl-0.5 font-mono text-[11px] text-[var(--ink-muted)] select-none shrink-0">
            {unit}
          </span>
        )}
      </div>
      {activeError && (
        <span
          id={errId}
          role="alert"
          aria-live="polite"
          className="mt-0.5 text-[11px] leading-tight text-[var(--status-error)] font-sans text-right max-w-[220px]"
        >
          {activeError}
        </span>
      )}
    </div>
  );
};

