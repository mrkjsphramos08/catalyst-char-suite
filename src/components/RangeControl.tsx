import React, { useEffect, useId, useState } from 'react';

export interface RangeControlProps {
  label: string;
  unit?: string;
  minLimit: number;
  maxLimit: number;
  minValue: number;
  maxValue: number;
  step?: number;
  decimals?: number;
  accentColor?: string;
  rightSlot?: React.ReactNode;
  /** Optional external scientific/domain validation message (e.g. Urbach max >= Eg). */
  validationError?: string | null;
  onChange: (minVal: number, maxVal: number) => void;
}

export const RangeControl: React.FC<RangeControlProps> = ({
  label,
  unit,
  minLimit,
  maxLimit,
  minValue,
  maxValue,
  step = 0.05,
  decimals = 2,
  accentColor,
  rightSlot,
  validationError = null,
  onChange,
}) => {
  const errId = useId();
  const safeSpan = Math.max(1e-9, maxLimit - minLimit);
  const clampedMin = Math.max(minLimit, Math.min(maxLimit, minValue));
  const clampedMax = Math.max(clampedMin, Math.min(maxLimit, maxValue));

  const [minDraft, setMinDraft] = useState(clampedMin.toFixed(decimals));
  const [maxDraft, setMaxDraft] = useState(clampedMax.toFixed(decimals));
  const [editingMin, setEditingMin] = useState(false);
  const [editingMax, setEditingMax] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!editingMin) setMinDraft(clampedMin.toFixed(decimals));
  }, [clampedMin, decimals, editingMin]);

  useEffect(() => {
    if (!editingMax) setMaxDraft(clampedMax.toFixed(decimals));
  }, [clampedMax, decimals, editingMax]);

  const minGap = Math.max(step, safeSpan * 0.005);
  const unitSuffix = unit ? ` ${unit}` : '';
  const activeError = localError ?? validationError;

  const commitMin = (raw: string) => {
    setEditingMin(false);
    const trimmed = raw.trim();
    const parsed = Number(trimmed);
    if (!trimmed || !Number.isFinite(parsed)) {
      setLocalError(`${label} minimum must be a valid number.`);
      setMinDraft(clampedMin.toFixed(decimals));
      return;
    }
    if (parsed >= clampedMax) {
      setLocalError(
        `${label} min (${parsed.toFixed(decimals)}${unitSuffix}) must be less than max (${clampedMax.toFixed(decimals)}${unitSuffix}).`,
      );
      setMinDraft(clampedMin.toFixed(decimals));
      return;
    }
    if (parsed < minLimit - 1e-6) {
      setLocalError(
        `${label} min (${parsed.toFixed(decimals)}${unitSuffix}) is below dataset lower bound (${minLimit.toFixed(decimals)}${unitSuffix}).`,
      );
      setMinDraft(clampedMin.toFixed(decimals));
      return;
    }
    setLocalError(null);
    const nextMin = Math.max(minLimit, Math.min(clampedMax - minGap, parsed));
    onChange(Number(nextMin.toFixed(decimals + 2)), clampedMax);
  };

  const commitMax = (raw: string) => {
    setEditingMax(false);
    const trimmed = raw.trim();
    const parsed = Number(trimmed);
    if (!trimmed || !Number.isFinite(parsed)) {
      setLocalError(`${label} maximum must be a valid number.`);
      setMaxDraft(clampedMax.toFixed(decimals));
      return;
    }
    if (parsed <= clampedMin) {
      setLocalError(
        `${label} max (${parsed.toFixed(decimals)}${unitSuffix}) must be greater than min (${clampedMin.toFixed(decimals)}${unitSuffix}).`,
      );
      setMaxDraft(clampedMax.toFixed(decimals));
      return;
    }
    if (parsed > maxLimit + 1e-6) {
      setLocalError(
        `${label} max (${parsed.toFixed(decimals)}${unitSuffix}) exceeds dataset upper bound (${maxLimit.toFixed(decimals)}${unitSuffix}).`,
      );
      setMaxDraft(clampedMax.toFixed(decimals));
      return;
    }
    setLocalError(null);
    const nextMax = Math.min(maxLimit, Math.max(clampedMin + minGap, parsed));
    onChange(clampedMin, Number(nextMax.toFixed(decimals + 2)));
  };

  const leftPct = Math.max(0, Math.min(100, ((clampedMin - minLimit) / safeSpan) * 100));
  const rightPct = Math.max(leftPct, Math.min(100, ((clampedMax - minLimit) / safeSpan) * 100));

  // Boost min thumb z-index when close to maxLimit so it never gets trapped behind max thumb
  const minOnTop = leftPct > 85;
  const inputInvalidClass = activeError
    ? 'border-[var(--status-error)] bg-[var(--status-error-bg)]'
    : 'border-[var(--border-control)] bg-[var(--bg-canvas)] focus:border-[var(--cta-bg)]';

  return (
    <div className="space-y-1.5">
      {/* Compact Header Row: Label + inline [Min] – [Max] unit */}
      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0">
          {accentColor && (
            <span
              className="w-2 h-2 rounded-[1px] shrink-0"
              style={{ backgroundColor: accentColor }}
              aria-hidden="true"
            />
          )}
          <span className="text-xs font-medium text-[var(--ink-secondary)] truncate">{label}</span>
          {rightSlot}
        </div>
        <div className="flex items-center gap-1 shrink-0 font-mono tabular-nums">
          <input
            type="text"
            inputMode="decimal"
            aria-label={`${label} minimum`}
            aria-invalid={activeError ? true : undefined}
            aria-describedby={activeError ? errId : undefined}
            value={minDraft}
            onFocus={(e) => {
              setEditingMin(true);
              e.currentTarget.select();
            }}
            onChange={(e) => {
              setMinDraft(e.target.value);
              if (localError) setLocalError(null);
            }}
            onBlur={() => commitMin(minDraft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitMin(minDraft);
              if (e.key === 'Escape') {
                setEditingMin(false);
                setLocalError(null);
                setMinDraft(clampedMin.toFixed(decimals));
              }
            }}
            className={`w-[58px] min-h-[24px] h-6 px-1.5 text-xs text-right text-[var(--ink-primary)] border rounded-[3px] focus:outline-none ${inputInvalidClass}`}
          />
          <span className="text-xs text-[var(--ink-muted)] select-none" aria-hidden="true">
            –
          </span>
          <input
            type="text"
            inputMode="decimal"
            aria-label={`${label} maximum`}
            aria-invalid={activeError ? true : undefined}
            aria-describedby={activeError ? errId : undefined}
            value={maxDraft}
            onFocus={(e) => {
              setEditingMax(true);
              e.currentTarget.select();
            }}
            onChange={(e) => {
              setMaxDraft(e.target.value);
              if (localError) setLocalError(null);
            }}
            onBlur={() => commitMax(maxDraft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitMax(maxDraft);
              if (e.key === 'Escape') {
                setEditingMax(false);
                setLocalError(null);
                setMaxDraft(clampedMax.toFixed(decimals));
              }
            }}
            className={`w-[58px] min-h-[24px] h-6 px-1.5 text-xs text-right text-[var(--ink-primary)] border rounded-[3px] focus:outline-none ${inputInvalidClass}`}
          />
          {unit && <span className="text-[11px] text-[var(--ink-muted)] ml-0.5">{unit}</span>}
        </div>
      </div>

      {/* Dual-Thumb Vernier Range Slider */}
      <div className="relative h-6 flex items-center select-none">
        {/* Base rail */}
        <div className="absolute left-0 right-0 h-[2px] bg-[var(--border-control)] rounded-full" />
        {/* Active range segment */}
        <div
          className="absolute h-[3px] rounded-full pointer-events-none"
          style={{
            left: `${leftPct}%`,
            width: `${Math.max(0.5, rightPct - leftPct)}%`,
            backgroundColor: accentColor ?? 'var(--cta-bg)',
          }}
        />
        {/* Min thumb input */}
        <input
          type="range"
          aria-label={`${label} minimum slider`}
          min={minLimit}
          max={maxLimit}
          step={step}
          value={clampedMin}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (!Number.isFinite(v)) return;
            setLocalError(null);
            const nextMin = Math.min(v, clampedMax - minGap);
            onChange(Math.max(minLimit, nextMin), clampedMax);
          }}
          className={`dual-range-input ${minOnTop ? 'z-20' : 'z-10'}`}
        />
        {/* Max thumb input */}
        <input
          type="range"
          aria-label={`${label} maximum slider`}
          min={minLimit}
          max={maxLimit}
          step={step}
          value={clampedMax}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (!Number.isFinite(v)) return;
            setLocalError(null);
            const nextMax = Math.max(v, clampedMin + minGap);
            onChange(clampedMin, Math.min(maxLimit, nextMax));
          }}
          className={`dual-range-input ${minOnTop ? 'z-10' : 'z-20'}`}
        />
      </div>

      {activeError && (
        <p
          id={errId}
          role="alert"
          aria-live="polite"
          className="text-[11px] leading-snug text-[var(--status-error)] font-sans"
        >
          {activeError}
        </p>
      )}
    </div>
  );
};

