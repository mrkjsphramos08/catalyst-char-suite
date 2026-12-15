import React from 'react';

export const SidebarSection: React.FC<{
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, action, children }) => (
  <div className="py-3.5 border-b border-[#E2E4E9] last:border-b-0 space-y-2.5">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-xs font-semibold text-[#111318] tracking-tight">{title}</h3>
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
  step,
  unit,
  decimals = 2,
  onChange,
}) => {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs text-[#5A6070]">
          {label}
        </label>
        <div className="flex items-center gap-1">
          <input
            id={id}
            type="number"
            min={min}
            max={max}
            step={step}
            value={Number(value.toFixed(decimals))}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) onChange(v);
            }}
            className="w-[74px] px-1.5 py-0.5 text-right font-mono text-xs bg-white border border-[#E2E4E9] rounded text-[#111318] focus:outline-none focus:border-[#1D4ED8]"
          />
          {unit && (
            <span className="font-mono text-[11px] text-[#5A6070] min-w-[24px]">
              {unit}
            </span>
          )}
        </div>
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

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (val: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex p-0.5 bg-[#F0F1F4] border border-[#E2E4E9] rounded-md gap-0.5"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`flex-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap truncate ${
              active
                ? 'bg-white text-[#111318] border border-[#E2E4E9]'
                : 'text-[#5A6070] hover:text-[#111318] border border-transparent'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export const InlineNotice: React.FC<{
  tone: 'error' | 'warning' | 'info';
  title: string;
  message: string;
}> = ({ tone, title, message }) => {
  const styles =
    tone === 'error'
      ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
      : tone === 'warning'
      ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
      : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E40AF]';
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`px-3 py-2 text-xs border rounded ${styles}`}>
      <span className="font-semibold">{title}: </span>
      <span>{message}</span>
    </div>
  );
};
