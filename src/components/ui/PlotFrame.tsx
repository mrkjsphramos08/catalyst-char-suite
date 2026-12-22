import React from 'react';
import { Minus, Move, MoveHorizontal, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { ExportPlotMenu, type PlotCsvExportConfig } from '../ExportPlotMenu';
import type { PlotExportOptions } from '../../utils/plotExport';
import type { JournalPresetId } from '../../utils/xrdFigureStyle';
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
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  svgFilename: string;
  getSvgString: (options?: PlotExportOptions) => {
    svg: string;
    width: number;
    height: number;
    svgWidthAttr?: string;
    svgHeightAttr?: string;
  } | null;
  csvExport?: PlotCsvExportConfig;
  headerRight?: React.ReactNode;
  /** Optional control cluster rendered directly beside Axes & Export (e.g. XRD Figure Style popover) */
  toolbarBeforeExport?: React.ReactNode;
  journalPreset?: JournalPresetId;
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
  onZoomIn,
  onZoomOut,
  svgFilename,
  getSvgString,
  csvExport,
  headerRight,
  toolbarBeforeExport,
  journalPreset,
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

        {(onZoomIn || onZoomOut) && (
          <div className="inline-flex items-center border border-[var(--border-hairline)] rounded-[var(--radius-control)] overflow-hidden bg-[var(--bg-canvas)]">
            {onZoomOut && (
              <button
                type="button"
                onClick={onZoomOut}
                aria-label="Zoom out"
                title="Zoom out"
                data-testid="zoom-out-btn"
                className="h-6 w-6 inline-flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              >
                <Minus className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
            {onZoomIn && (
              <button
                type="button"
                onClick={onZoomIn}
                aria-label="Zoom in"
                title="Zoom in"
                data-testid="zoom-in-btn"
                className="h-6 w-6 inline-flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] border-l border-[var(--border-hairline)] transition-colors"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {isModifiedView && (
          <button
            type="button"
            onClick={onResetView}
            data-testid="reset-zoom-btn"
            className="inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-canvas)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Reset Zoom</span>
          </button>
        )}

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

        {toolbarBeforeExport}

        <ExportPlotMenu
          baseFilename={svgFilename}
          getSvgString={getSvgString}
          csvExport={csvExport}
          journalPreset={journalPreset}
        />
      </div>
    </div>
  );
};
