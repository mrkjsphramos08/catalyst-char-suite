import React from 'react';

export interface KpiItem {
  label: string;
  value: string;
  unit?: string;
  detail?: string;
  tone?: 'default' | 'accent' | 'good' | 'warn' | 'bad';
  showStatusDot?: boolean;
  title?: string;
}

const STATUS_DOT_VAR: Record<'good' | 'warn' | 'bad', string> = {
  good: 'var(--status-pass)',
  warn: 'var(--status-warn)',
  bad: 'var(--status-error)',
};

export const KpiCell: React.FC<{ item: KpiItem }> = ({ item }) => {
  const dotColor =
    item.showStatusDot &&
    (item.tone === 'good' || item.tone === 'warn' || item.tone === 'bad')
      ? STATUS_DOT_VAR[item.tone]
      : null;

  return (
    <div
      className="h-full px-3.5 py-2 min-w-0 flex flex-col justify-center"
      title={item.title ?? `${item.label}: ${item.value}${item.unit ? ` ${item.unit}` : ''}${item.detail ? ` (${item.detail})` : ''}`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        {dotColor && (
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: dotColor }}
            aria-hidden="true"
          />
        )}
        <span className="text-[10.5px] font-semibold tracking-[0.02em] text-[var(--ink-secondary)] leading-tight truncate">
          {item.label}
        </span>
      </div>
      <div className="mt-0.5 flex items-baseline gap-1 min-w-0">
        <span className="font-mono tabular-nums text-[16px] leading-tight font-semibold tracking-tight text-[var(--ink-primary)] truncate">
          {item.value}
        </span>
        {item.unit && (
          <span className="font-mono text-[10.5px] text-[var(--ink-secondary)] shrink-0">
            {item.unit}
          </span>
        )}
      </div>
      <div className="mt-0.5 text-[10px] font-mono tabular-nums text-[var(--ink-muted)] leading-tight truncate min-h-[13px]">
        {item.detail ?? '\u00A0'}
      </div>
    </div>
  );
};

export interface KpiStripProps {
  items: KpiItem[];
}

export const KpiStrip: React.FC<KpiStripProps> = ({ items }) => {
  const gridColsClass =
    items.length >= 5
      ? 'grid-cols-5'
      : items.length === 4
      ? 'grid-cols-4'
      : 'grid-cols-3';

  return (
    <div
      data-testid="instrument-telemetry-strip"
      className="h-[var(--kpi-height)] bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] shrink-0 overflow-hidden"
    >
      <div className={`grid ${gridColsClass} h-full divide-x divide-[var(--border-hairline)]`}>
        {items.map((item, idx) => (
          <KpiCell key={`${item.label}-${idx}`} item={item} />
        ))}
      </div>
    </div>
  );
};
