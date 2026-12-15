import React from 'react';

export interface KpiItem {
  label: string;
  value: string;
  unit?: string;
  detail?: string;
  tone?: 'default' | 'accent' | 'good' | 'warn' | 'bad';
}

interface KpiStripProps {
  items: KpiItem[];
}

export const KpiStrip: React.FC<KpiStripProps> = ({ items }) => {
  const toneClass = (tone?: KpiItem['tone']) => {
    switch (tone) {
      case 'accent':
        return 'text-[#1D4ED8]';
      case 'good':
        return 'text-[#0F766E]';
      case 'warn':
        return 'text-[#B45309]';
      case 'bad':
        return 'text-[#DC2626]';
      default:
        return 'text-[#111318]';
    }
  };

  const gridColsClass =
    items.length >= 5
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
      : items.length === 4
      ? 'grid-cols-2 lg:grid-cols-4'
      : 'grid-cols-1 sm:grid-cols-3';

  return (
    <div className="bg-white border border-[#E2E4E9] rounded-md overflow-hidden">
      <div className={`grid ${gridColsClass} divide-y sm:divide-y-0 sm:divide-x divide-[#E2E4E9]`}>
        {items.map((item, idx) => (
          <div key={idx} className="px-4 py-3 min-w-0">
            <div className="text-[11px] font-medium text-[#5A6070] truncate">
              {item.label}
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 min-w-0">
              <span
                className={`font-mono tabular-nums text-lg font-semibold tracking-tight truncate ${toneClass(
                  item.tone
                )}`}
              >
                {item.value}
              </span>
              {item.unit && (
                <span className="font-mono text-xs text-[#5A6070] shrink-0">
                  {item.unit}
                </span>
              )}
            </div>
            {item.detail && (
              <div className="mt-0.5 text-[11px] font-mono text-[#5A6070] truncate">
                {item.detail}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
