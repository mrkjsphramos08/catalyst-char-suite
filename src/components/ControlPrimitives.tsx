import React from 'react';

export const SidebarSection: React.FC<{
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, action, children }) => (
  <div className="p-3 border-b border-[#E4E4E0] last:border-b-0 space-y-2.5">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#575753]">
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
        <label htmlFor={id} className="text-xs text-[#575753]">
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
            className="w-[70px] h-7 px-1.5 text-right font-mono tabular-nums text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
          />
          {unit && (
            <span className="font-mono text-[10px] text-[#8A8A84] min-w-[22px]">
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
  autoWidth = false,
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (val: T) => void;
  ariaLabel: string;
  autoWidth?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`${
        autoWidth ? 'inline-flex' : 'flex'
      } p-[2px] bg-[#EBEBE6] rounded gap-0.5`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`${
              autoWidth ? 'px-2.5' : 'flex-1 px-2 truncate'
            } h-6 text-[11px] rounded-[3px] border transition-colors whitespace-nowrap flex items-center justify-center ${
              active
                ? 'bg-white text-[#141413] font-medium border-[#D4D4CE] shadow-[0_1px_1px_rgba(0,0,0,0.05)]'
                : 'text-[#575753] hover:text-[#141413] font-normal border-transparent'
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
      ? 'bg-[#FAFAF9] border-[#D4D4CE] text-[#575753]'
      : 'bg-[#F7F7F5] border-[#E4E4E0] text-[#575753]';
  const dotColor =
    tone === 'error' ? '#C81E1E' : tone === 'warning' ? '#B45309' : '#575753';
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`px-3 py-1.5 text-xs border rounded flex items-center gap-2 ${styles}`}
    >
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{ backgroundColor: dotColor }}
        aria-hidden="true"
      />
      <span>
        <span className="font-semibold text-[#141413]">{title}: </span>
        <span>{message}</span>
      </span>
    </div>
  );
};
