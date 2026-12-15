import React from 'react';
import { Move, MoveHorizontal, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { ExportPlotMenu, type PlotCsvExportConfig } from '../ExportPlotMenu';
import { SegmentedControl } from './SegmentedControl';

export interface PlotFrameProps {
  title: string;
  subtitle?: string;
  frameless?: boolean;
  hasRangeSelect: boolean;
  interactionMode: 'pan' | 'select';
  onInteractionModeChange: (mode: 'pan' | 'select') => void;
  rangeSelectLabel: string;
  showRangeControls: boolean;
  onToggleRangeControls: () => void;
  isModifiedView: boolean;
  onResetView: () => void;
  svgFilename: string;
  getSvgString: () => { svg: string; width: number; height: number } | null;
  csvExport?: PlotCsvExportConfig;
  headerRight?: React.ReactNode;
}

export const PlotFrame: React.FC<PlotFrameProps> = ({
  title,
  subtitle,
  frameless = false,
  hasRangeSelect,
  interactionMode,
  onInteractionModeChange,
  rangeSelectLabel,
  showRangeControls,
  onToggleRangeControls,
  isModifiedView,
  onResetView,
  svgFilename,
  getSvgString,
  csvExport,
  headerRight,
}) => {
  return (
    <div
      data-testid="plot-frame-toolbar"
      className={`min-h-[36px] shrink-0 flex items-center justify-between gap-2 px-4 ${
        frameless
          ? 'bg-[var(--bg-canvas)] border-b border-[var(--border-hairline)]/60'
          : 'bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)]'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        {hasRangeSelect && (
          <SegmentedControl<'pan' | 'select'>
            ariaLabel="Plot drag mode"
            autoWidth
            value={interactionMode}
            onChange={onInteractionModeChange}
            options={[
              {
                value: 'pan',
                label: 'Pan',
                icon: <Move className="w-3 h-3 shrink-0" aria-hidden="true" />,
              },
              {
                value: 'select',
                label: rangeSelectLabel,
                icon: <MoveHorizontal className="w-3 h-3 shrink-0" aria-hidden="true" />,
              },
            ]}
          />
        )}

        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-xs font-semibold text-[var(--ink-primary)] tracking-tight whitespace-nowrap shrink-0">
            {title}
          </h2>
          {subtitle && (
            <span
              title={subtitle}
              className="text-[11px] font-mono text-[var(--ink-muted)] truncate"
            >
              {subtitle}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {headerRight}

        <button
          type="button"
          onClick={onToggleRangeControls}
          aria-expanded={showRangeControls}
          className={`inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium rounded-[var(--radius-control)] border transition-colors whitespace-nowrap ${
            showRangeControls
              ? 'bg-[var(--bg-canvas)] text-[var(--ink-primary)] border-[var(--border-control)] shadow-[0_1px_1px_rgba(0,0,0,0.05)]'
              : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] border-transparent'
          }`}
        >
          <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
          <span>Axes</span>
        </button>

        {isModifiedView && (
          <button
            type="button"
            onClick={onResetView}
            className="inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium rounded-[var(--radius-control)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        )}

        <ExportPlotMenu
          baseFilename={svgFilename}
          getSvgString={getSvgString}
          csvExport={csvExport}
        />
      </div>
    </div>
  );
};
