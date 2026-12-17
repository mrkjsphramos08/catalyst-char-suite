import React from 'react';
import { NumberField } from './ui/NumberField';

export { SegmentedControl, type SegmentedControlProps, type SegmentedOption } from './ui/SegmentedControl';

export const SidebarSection: React.FC<{
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, action, children }) => (
  <div className="p-3 border-b border-[var(--border-hairline)] last:border-b-0 space-y-2.5">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ink-secondary)]">
        {title}
      </h3>
      {action}
    </div>
    {children}
  </div>
);

interface NumericSliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  strictMin?: boolean;
  step: number;
  unit?: string;
  decimals?: number;
  onChange: (value: number) => void;
}

export const NumericSlider: React.FC<NumericSliderProps> = ({
  id,
  label,
  value,
  min,
  max,
  strictMin = false,
  step,
  unit,
  decimals = 2,
  onChange,
}) => {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs text-[var(--ink-secondary)]">
          {label}
        </label>
        <NumberField
          id={id}
          ariaLabel={label}
          min={min}
          max={max}
          strictMin={strictMin}
          step={step}
          value={Number(value.toFixed(decimals))}
          unit={unit}
          widthClass={unit ? 'w-[86px]' : 'w-[70px]'}
          onChange={onChange}
        />
      </div>
      <input
        type="range"
        aria-label={`${label} slider`}
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full"
      />
    </div>
  );
};

interface DualWindowControlProps {
  idPrefix: string;
  minLabel: string;
  maxLabel: string;
  minVal: number;
  maxVal: number;
  boundMin: number;
  boundMax: number;
  step: number;
  unit?: string;
  decimals?: number;
  onChange: (nextMin: number, nextMax: number) => void;
}

export const DualWindowControl: React.FC<DualWindowControlProps> = ({
  idPrefix,
  minLabel,
  maxLabel,
  minVal,
  maxVal,
  boundMin,
  boundMax,
  step,
  unit,
  decimals = 2,
  onChange,
}) => {
  return (
    <div className="space-y-2">
      <NumericSlider
        id={`${idPrefix}-min`}
        label={minLabel}
        value={minVal}
        min={boundMin}
        max={boundMax}
        step={step}
        unit={unit}
        decimals={decimals}
        onChange={(v) => onChange(v, maxVal)}
      />
      <NumericSlider
        id={`${idPrefix}-max`}
        label={maxLabel}
        value={maxVal}
        min={boundMin}
        max={boundMax}
        step={step}
        unit={unit}
        decimals={decimals}
        onChange={(v) => onChange(minVal, v)}
      />
    </div>
  );
};

export const InlineNotice: React.FC<{
  tone: 'error' | 'warning' | 'info';
  title: string;
  message: string;
}> = ({ tone, title, message }) => {
  const styles =
    tone === 'error'
      ? 'bg-[var(--status-error-bg)] border-[var(--status-error)]/30 text-[var(--status-error)]'
      : tone === 'warning'
      ? 'bg-[var(--status-warn-bg)] border-[var(--status-warn)]/30 text-[var(--status-warn)]'
      : 'bg-[var(--bg-inspector)] border-[var(--border-hairline)] text-[var(--ink-secondary)]';
  const dotColor =
    tone === 'error'
      ? 'var(--status-error)'
      : tone === 'warning'
      ? 'var(--status-warn)'
      : 'var(--ink-secondary)';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`px-3 py-1.5 text-xs border rounded-[var(--radius-control)] flex items-center gap-2 ${styles}`}
    >
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ backgroundColor: dotColor }}
        aria-hidden="true"
      />
      <span>
        <span className="font-semibold text-[var(--ink-primary)]">{title}: </span>
        <span>{message}</span>
      </span>
    </div>
  );
};
