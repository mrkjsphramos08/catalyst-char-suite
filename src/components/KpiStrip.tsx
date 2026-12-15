import React from 'react';

export interface KpiItem {
  label: string;
  value: string;
  unit?: string;
  detail?: string;
  tone?: 'default' | 'accent' | 'good' | 'warn' | 'bad';
  showStatusDot?: boolean;
}

interface KpiStripProps {
  items: KpiItem[];
}

export const KpiStrip: React.FC<KpiStripProps> = ({ items }) => {
  const statusDotColor = (tone?: KpiItem['tone']): string | null => {
    switch (tone) {
      case 'good':
        return '#0F766E';
      case 'warn':
        return '#B45309';
      case 'bad':
        return '#C81E1E';
      default:
        return null;
    }
  };

  const gridColsClass =
    items.length >= 5
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
      : items.length === 4
      ? 'grid-cols-2 lg:grid-cols-4'
      : 'grid-cols-1 sm:grid-cols-3';

  return (
    <div
      data-testid="instrument-telemetry-strip"
      className="bg-[#FAFAF9] border-b border-[#E4E4E0] shrink-0"
    >
      <div className={`grid ${gridColsClass} divide-y sm:divide-y-0 sm:divide-x divide-[#E4E4E0]`}>
        {items.map((item, idx) => {
          const dot = item.showStatusDot ? statusDotColor(item.tone) : null;
          return (
            <div key={idx} className="px-4 py-2.5 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                {dot && (
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: dot }}
                    aria-hidden="true"
                  />
                )}
                <span className="text-[10.5px] font-semibold tracking-[0.02em] text-[#575753] truncate">
                  {item.label}
                </span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-1 min-w-0">
                <span className="font-mono tabular-nums text-[17px] leading-snug font-semibold tracking-tight text-[#141413] truncate">
                  {item.value}
                </span>
                {item.unit && (
                  <span className="font-mono text-[11px] text-[#575753] shrink-0">
                    {item.unit}
                  </span>
                )}
              </div>
              {item.detail && (
                <div className="mt-0.5 text-[10px] font-mono tabular-nums text-[#8A8A84] truncate">
                  {item.detail}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
