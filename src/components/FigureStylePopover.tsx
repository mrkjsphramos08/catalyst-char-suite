import React, { useEffect, useRef, useState } from 'react';
import {
  Palette,
  Sparkles,
  RotateCcw,
  Plus,
  Trash2,
  Pin,
  X,
  Link2,
  Tags,
  Scissors,
} from 'lucide-react';
import {
  applyJournalPreset,
  createDefaultModuleFigureStyle,
  FIGURE_PALETTE_LIST,
  JOURNAL_PRESET_LIST,
  type AxisBoxStyle,
  type BetInsetMode,
  type FigureFontFamily,
  type FigureFontScale,
  type FigureModuleId,
  type GridlineStyle,
  type HklOrientation,
  type InsetCorner,
  type JournalPresetId,
  type LegendPlacement,
  type MinorTickSubdivision,
  type ModuleFigureStyle,
  type PanelLabelPlacement,
  type RefTrackStyle,
  type TaucInsetMode,
  type TickDirection,
} from '../utils/figureStyle';
import { useWorkspace } from '../context/WorkspaceContext';
import { useToast } from './ToastProvider';

export interface FigureStylePopoverProps {
  moduleId: FigureModuleId;
  isStacked?: boolean;
  /** XRD-specific context */
  loadedRefPhaseCount?: number;
  activePeakTwoTheta?: number;
  activePeakHkl?: string;
  activePeakWindow?: [number, number];
  xAxisIsTwoTheta?: boolean;
  /** FTIR-specific context */
  ftirIsReversed?: boolean;
}

type StudioTab = 'presets' | 'curves' | 'technique' | 'inset';

const MODULE_SHORT_TITLE: Record<FigureModuleId, string> = {
  xrd: 'XRD',
  raman: 'Raman',
  ftir: 'FTIR',
  tauc: 'UV-Vis / Tauc',
  bet: 'BET',
};

export const FigureStylePopover: React.FC<FigureStylePopoverProps> = ({
  moduleId,
  isStacked = false,
  loadedRefPhaseCount = 0,
  activePeakTwoTheta,
  activePeakHkl,
  activePeakWindow,
  xAxisIsTwoTheta = true,
  ftirIsReversed = true,
}) => {
  const {
    modules,
    setXrdState,
    figureStyles,
    syncFigureStyleGlobally,
    setSyncFigureStyleGlobally,
    setModuleFigureStyle,
    syncFigureStyleAcrossAllTabs,
    autoLabelFigurePanels,
  } = useWorkspace();
  const { showToast } = useToast();

  const style: ModuleFigureStyle =
    figureStyles[moduleId] ?? createDefaultModuleFigureStyle(moduleId);

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<StudioTab>('presets');
  const [customGuideX, setCustomGuideX] = useState<string>(
    activePeakTwoTheta ? activePeakTwoTheta.toFixed(2) : '18.92'
  );
  const [customGuideLabel, setCustomGuideLabel] = useState<string>(
    activePeakHkl ? `${activePeakHkl}` : '(003)'
  );
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isPubMode = style.preset !== 'workbench';
  const hasInsetOrBreakTab = moduleId !== 'raman';

  useEffect(() => {
    if (!hasInsetOrBreakTab && tab === 'inset') {
      setTab('technique');
    }
  }, [hasInsetOrBreakTab, tab]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const setStyle = (next: ModuleFigureStyle) => {
    setModuleFigureStyle(moduleId, next);
  };

  const patch = (partial: Partial<ModuleFigureStyle>) => {
    setModuleFigureStyle(moduleId, (prev) => ({ ...prev, ...partial }));
  };

  const handleTogglePubMode = () => {
    if (isPubMode) {
      setStyle(
        applyJournalPreset(style, 'workbench', {
          isWaterfallStacked: isStacked,
          moduleId,
        })
      );
    } else {
      setStyle(
        applyJournalPreset(style, style.lastJournalPreset || 'acs-single', {
          isWaterfallStacked: isStacked,
          moduleId,
        })
      );
    }
  };

  const handleSelectPreset = (presetId: JournalPresetId) => {
    setStyle(
      applyJournalPreset(style, presetId, {
        isWaterfallStacked: isStacked,
        moduleId,
      })
    );
  };

  const handleSyncAllTabs = () => {
    syncFigureStyleAcrossAllTabs(moduleId);
    showToast({
      message: `Synced ${MODULE_SHORT_TITLE[moduleId]} figure style across all 5 modules`,
    });
  };

  const handleAutoLabelPanels = () => {
    const format = style.preset === 'nature' ? 'nature' : 'paren';
    autoLabelFigurePanels(format);
    showToast({
      message:
        format === 'nature'
          ? 'Assigned multi-panel labels a–e across all 5 tabs'
          : 'Assigned multi-panel labels (a)–(e) across all 5 tabs',
    });
  };

  // XRD-specific helpers
  const handlePinActivePeak = () => {
    if (!Number.isFinite(activePeakTwoTheta) || style.shiftGuides.length >= 3) return;
    const xVal = Number((activePeakTwoTheta as number).toFixed(2));
    const lbl = activePeakHkl ? `${activePeakHkl} (${xVal.toFixed(2)}°)` : `${xVal.toFixed(2)}°`;
    patch({
      shiftGuides: [
        ...style.shiftGuides,
        { id: `sg-${Date.now()}`, twoTheta: xVal, label: lbl, color: '#575753' },
      ],
    });
  };

  const handleAddCustomGuide = () => {
    const val = Number(customGuideX);
    if (!Number.isFinite(val) || style.shiftGuides.length >= 3) return;
    const lbl = customGuideLabel.trim() || `${val.toFixed(2)}°`;
    patch({
      shiftGuides: [
        ...style.shiftGuides,
        { id: `sg-${Date.now()}`, twoTheta: Number(val.toFixed(2)), label: lbl, color: '#575753' },
      ],
    });
  };

  const handleToggleZoomInset = (enabled: boolean) => {
    if (enabled && activePeakWindow && !style.zoomInset.enabled) {
      const span = activePeakWindow[1] - activePeakWindow[0];
      const pad = Math.max(0.4, span * 0.25);
      patch({
        zoomInset: {
          ...style.zoomInset,
          enabled: true,
          minTwoTheta: Number(Math.max(5, activePeakWindow[0] - pad).toFixed(2)),
          maxTwoTheta: Number((activePeakWindow[1] + pad).toFixed(2)),
        },
      });
    } else {
      patch({ zoomInset: { ...style.zoomInset, enabled } });
    }
  };

  const handleAddAxisBreak = () => {
    if (style.axisBreaks.length >= 2) return;
    const nextBreak =
      moduleId === 'ftir'
        ? style.axisBreaks.length === 0
          ? { id: `brk-${Date.now()}`, start: 1900, end: 2700 }
          : { id: `brk-${Date.now()}`, start: 1000, end: 1300 }
        : style.axisBreaks.length === 0
          ? { id: `brk-${Date.now()}`, start: 24, end: 34 }
          : { id: `brk-${Date.now()}`, start: 50, end: 57 };
    patch({
      axisBreaksEnabled: true,
      axisBreaks: [...style.axisBreaks, nextBreak],
    });
  };

  const handleBreakFtirSilentRegion = () => {
    const hasSilent = style.axisBreaks.some(
      (b) => Math.abs(b.start - 1900) <= 50 && Math.abs(b.end - 2700) <= 50
    );
    if (hasSilent && style.axisBreaksEnabled) {
      patch({ axisBreaksEnabled: false });
      return;
    }
    patch({
      axisBreaksEnabled: true,
      axisBreaks: hasSilent
        ? style.axisBreaks
        : [{ id: `brk-silent-${Date.now()}`, start: 1900, end: 2700 }],
    });
  };

  const segBtn = (active: boolean) =>
    `min-h-[24px] px-2 py-0.5 text-[11px] font-medium rounded-[2px] border transition-colors ${
      active
        ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)] border-[var(--cta-bg)]'
        : 'bg-[var(--bg-canvas)] text-[var(--ink-secondary)] border-[var(--border-control)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
    }`;

  const tabs: Array<[StudioTab, string]> = hasInsetOrBreakTab
    ? [
        ['presets', 'Frame'],
        ['curves', 'Curves'],
        ['technique', MODULE_SHORT_TITLE[moduleId]],
        ['inset', moduleId === 'ftir' ? 'Breaks' : moduleId === 'xrd' ? 'Inset/Break' : 'Inset'],
      ]
    : [
        ['presets', 'Frame'],
        ['curves', 'Curves'],
        ['technique', MODULE_SHORT_TITLE[moduleId]],
      ];

  const isFtirSilentActive =
    moduleId === 'ftir' &&
    style.axisBreaksEnabled &&
    style.axisBreaks.some((b) => Math.abs(b.start - 1900) <= 50 && Math.abs(b.end - 2700) <= 50);

  return (
    <div ref={containerRef} className="relative inline-flex items-center gap-1">
      {/* 1-Click Publication Mode Toggle */}
      <button
        type="button"
        onClick={handleTogglePubMode}
        aria-pressed={isPubMode}
        data-testid={`${moduleId}-pub-mode-btn`}
        title={
          isPubMode
            ? 'Return to default Workbench styling'
            : `Apply ${style.lastJournalPreset.toUpperCase()} journal publication style`
        }
        className={`h-6 px-2 rounded-[var(--radius-control)] border text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
          isPubMode
            ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)] border-[var(--cta-bg)]'
            : 'bg-[var(--bg-canvas)] text-[var(--ink-secondary)] border-[var(--border-control)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
        }`}
      >
        <Sparkles className="w-3 h-3" aria-hidden="true" />
        <span>Pub Mode</span>
      </button>

      {/* Publication Figure Style Studio Popover Trigger */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid={`${moduleId}-figure-style-btn`}
        title="Configure journal presets, axis frame, palettes, technique annotations, insets & global sync"
        className={`h-6 px-2 rounded-[var(--radius-control)] border text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
          open
            ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] border-[var(--ink-primary)]'
            : 'bg-[var(--bg-canvas)] text-[var(--ink-secondary)] border-[var(--border-control)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
        }`}
      >
        <Palette className="w-3 h-3" aria-hidden="true" />
        <span>Figure Style</span>
      </button>

      {/* Publication Figure Studio Popover */}
      {open && (
        <div
          role="dialog"
          aria-label={`${MODULE_SHORT_TITLE[moduleId]} Publication Figure Studio`}
          data-testid="figure-style-popover"
          className="absolute right-0 top-7 z-40 w-[364px] max-w-[calc(100vw-2rem)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] shadow-lg overflow-hidden"
        >
          {/* Header */}
          <div className="px-3 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-inspector)] flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-[var(--ink-primary)] tracking-tight">
                Publication Figure Studio · {MODULE_SHORT_TITLE[moduleId]}
              </div>
              <div className="text-[10px] text-[var(--ink-muted)]">
                WYSIWYG journal styling · vector SVG &amp; 600 DPI PNG
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setStyle(createDefaultModuleFigureStyle(moduleId))}
                title="Reset this module's figure styles to default Workbench"
                data-testid="figure-style-reset-btn"
                className="min-h-[24px] min-w-[24px] px-1.5 inline-flex items-center justify-center rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close Figure Style popover"
                className="min-h-[24px] min-w-[24px] inline-flex items-center justify-center rounded-[2px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Multi-Panel Sync Strip */}
          <div className="px-3 py-1.5 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleSyncAllTabs}
                data-testid="sync-all-tabs-btn"
                title="Copy current journal preset, palette, frame, font, and legend style to all 5 tabs"
                className="min-h-[24px] px-2 py-0.5 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[10.5px] font-medium text-[var(--ink-primary)] inline-flex items-center gap-1"
              >
                <Link2 className="w-3 h-3" aria-hidden="true" />
                <span>Sync All 5 Tabs</span>
              </button>
              <button
                type="button"
                onClick={handleAutoLabelPanels}
                data-testid="auto-label-panels-btn"
                title="Automatically label XRD–BET as (a)–(e) (or a–e for Nature)"
                className="min-h-[24px] px-2 py-0.5 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[10.5px] font-medium text-[var(--ink-primary)] inline-flex items-center gap-1"
              >
                <Tags className="w-3 h-3" aria-hidden="true" />
                <span>{style.preset === 'nature' ? 'Auto a–e' : 'Auto (a)–(e)'}</span>
              </button>
            </div>
            <label className="inline-flex items-center gap-1 min-h-[24px] text-[10.5px] text-[var(--ink-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="global-sync-toggle"
                checked={syncFigureStyleGlobally}
                onChange={(e) => setSyncFigureStyleGlobally(e.target.checked)}
                className="accent-[var(--cta-bg)] w-3.5 h-3.5"
              />
              <span>Auto-Sync</span>
            </label>
          </div>

          {/* Studio Tabs */}
          <div
            role="tablist"
            aria-label="Figure style sections"
            className={`grid ${hasInsetOrBreakTab ? 'grid-cols-4' : 'grid-cols-3'} border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1 gap-1`}
          >
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                data-testid={`figure-tab-${id}`}
                onClick={() => setTab(id)}
                className={`min-h-[24px] text-[11px] font-medium rounded-[2px] transition-colors ${
                  tab === id
                    ? 'bg-[var(--bg-canvas)] text-[var(--ink-primary)] border border-[var(--border-control)] shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Body */}
          <div className="p-3 max-h-[60vh] overflow-y-auto space-y-3 text-[11px] text-[var(--ink-primary)]">
            {/* TAB 1: PRESET & FRAME */}
            {tab === 'presets' && (
              <>
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Journal Template Preset
                  </div>
                  <div className="space-y-1">
                    {JOURNAL_PRESET_LIST.map((preset) => {
                      const active = style.preset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectPreset(preset.id)}
                          data-testid={`journal-preset-${preset.id}`}
                          aria-pressed={active}
                          className={`w-full text-left px-2.5 py-1.5 rounded-[2px] border transition-colors ${
                            active
                              ? 'border-[var(--cta-bg)] bg-[var(--bg-subtle)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-control)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[11px] text-[var(--ink-primary)]">
                              {preset.label}
                            </span>
                            {active && (
                              <span className="text-[10px] font-mono text-[var(--ink-primary)] font-semibold">
                                Active
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-[var(--ink-secondary)] mt-0.5">
                            {preset.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Frame, Ticks & Grid */}
                <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Axis Frame
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            ['closed-box', 'Box'],
                            ['l-axis', 'L-Axis'],
                          ] as [AxisBoxStyle, string][]
                        ).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            data-testid={`axis-box-${val}`}
                            onClick={() =>
                              patch({
                                axisBox: val,
                                mirroredTicks: val === 'closed-box' ? style.mirroredTicks : false,
                              })
                            }
                            className={segBtn(style.axisBox === val)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Tick Direction
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            ['inward', 'Inward'],
                            ['outward', 'Outward'],
                          ] as [TickDirection, string][]
                        ).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => patch({ tickDirection: val })}
                            className={segBtn(style.tickDirection === val)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Minor Ticks
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {([0, 2, 5] as MinorTickSubdivision[]).map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => patch({ minorTicks: val })}
                            className={segBtn(style.minorTicks === val)}
                          >
                            {val === 0 ? 'Off' : `${val}×`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Gridlines
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            ['subtle', 'Subtle'],
                            ['off', 'Off'],
                          ] as [GridlineStyle, string][]
                        ).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => patch({ gridlines: val })}
                            className={segBtn(style.gridlines === val)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                      <span className="text-[11px] text-[var(--ink-primary)]">
                        Hide Y-axis tick numbers (a.u. stack)
                      </span>
                      <input
                        type="checkbox"
                        data-testid="hide-y-numbers-toggle"
                        checked={style.hideYNumbers}
                        onChange={(e) => patch({ hideYNumbers: e.target.checked })}
                        className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                      <span className="text-[11px] text-[var(--ink-primary)]">
                        Mirrored top &amp; right ticks
                      </span>
                      <input
                        type="checkbox"
                        checked={style.axisBox === 'closed-box' && style.mirroredTicks}
                        disabled={style.axisBox !== 'closed-box'}
                        onChange={(e) => patch({ mirroredTicks: e.target.checked })}
                        className="accent-[var(--cta-bg)] w-3.5 h-3.5 disabled:opacity-40"
                      />
                    </label>
                  </div>

                  {/* Frame Weight + Typography */}
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border-hairline)]">
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Frame px
                      </div>
                      <div className="grid grid-cols-3 gap-0.5">
                        {([1.0, 1.25, 1.5] as const).map((w) => (
                          <button
                            key={w}
                            type="button"
                            onClick={() => patch({ frameStrokeWidth: w })}
                            className={segBtn(style.frameStrokeWidth === w)}
                          >
                            {w}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Font
                      </div>
                      <div className="grid grid-cols-3 gap-0.5">
                        {(
                          [
                            ['plex', 'Plx'],
                            ['helvetica', 'Ari'],
                            ['serif', 'Srf'],
                          ] as [FigureFontFamily, string][]
                        ).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => patch({ fontFamily: val })}
                            className={segBtn(style.fontFamily === val)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Scale
                      </div>
                      <div className="grid grid-cols-3 gap-0.5">
                        {(
                          [
                            ['compact', 'S'],
                            ['standard', 'M'],
                            ['large', 'L'],
                          ] as [FigureFontScale, string][]
                        ).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => patch({ fontScale: val })}
                            className={segBtn(style.fontScale === val)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Panel Label */}
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border-hairline)]">
                    <div className="space-y-1">
                      <label
                        htmlFor={`figure-panel-label-${moduleId}`}
                        className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                      >
                        Panel Label
                      </label>
                      <input
                        id={`figure-panel-label-${moduleId}`}
                        type="text"
                        maxLength={8}
                        placeholder="(a)"
                        value={style.panelLabel}
                        onChange={(e) => patch({ panelLabel: e.target.value })}
                        className="w-full h-6 px-2 font-mono text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[2px] text-[var(--ink-primary)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Label Position
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            ['inside', 'Inside'],
                            ['outside', 'Outside'],
                          ] as [PanelLabelPlacement, string][]
                        ).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => patch({ panelLabelPlacement: val })}
                            className={segBtn(style.panelLabelPlacement === val)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: CURVES & PALETTE */}
            {tab === 'curves' && (
              <>
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Publication Color Palette
                  </div>
                  <div className="space-y-1">
                    {FIGURE_PALETTE_LIST.map((pal) => {
                      const active = style.palette === pal.id;
                      return (
                        <button
                          key={pal.id}
                          type="button"
                          onClick={() => patch({ palette: pal.id })}
                          data-testid={`figure-palette-${pal.id}`}
                          aria-pressed={active}
                          className={`w-full min-h-[28px] px-2.5 py-1 rounded-[2px] border flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'border-[var(--cta-bg)] bg-[var(--bg-subtle)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:border-[var(--border-control)]'
                          }`}
                        >
                          <span className="font-medium text-[11px] text-[var(--ink-primary)]">
                            {pal.label}
                          </span>
                          <span className="inline-flex items-center gap-1" aria-hidden="true">
                            {pal.colors.slice(0, 5).map((hex, i) => (
                              <span
                                key={`${pal.id}-${i}`}
                                className="inline-block w-3 h-2 rounded-[1px]"
                                style={{
                                  backgroundColor: pal.dashArrays ? 'transparent' : hex,
                                  borderTop: pal.dashArrays
                                    ? `2px ${i === 0 ? 'solid' : i === 1 ? 'dashed' : 'dotted'} ${hex}`
                                    : undefined,
                                }}
                              />
                            ))}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Curve Stroke Width
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-[var(--ink-secondary)]">
                      {style.strokeWidth.toFixed(2)} px
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Curve stroke width"
                    min={0.8}
                    max={2.5}
                    step={0.05}
                    value={style.strokeWidth}
                    onChange={(e) => patch({ strokeWidth: Number(e.target.value) })}
                    className="w-full accent-[var(--cta-bg)]"
                  />
                </div>

                <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Legend Placement
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['top', 'Top Bar'],
                        ['inside-top-right', 'In Top-R'],
                        ['inside-top-left', 'In Top-L'],
                        ['right-inline', 'Right Inline'],
                        ['hidden', 'Hidden'],
                      ] as [LegendPlacement, string][]
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        data-testid={`legend-place-${val}`}
                        onClick={() => patch({ legendPlacement: val })}
                        className={segBtn(
                          style.legendPlacement === val ||
                            (val === 'inside-top-right' && style.legendPlacement === 'inside-box')
                        )}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* TAB 3: TECHNIQUE-SPECIFIC FEATURES */}
            {tab === 'technique' && moduleId === 'xrd' && (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      (hkl) Labels
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          ['horizontal', 'Horiz.'],
                          ['vertical', 'Vert. 90°'],
                        ] as [HklOrientation, string][]
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          data-testid={`hkl-orient-${val}`}
                          onClick={() => patch({ hklOrientation: val })}
                          className={segBtn(style.hklOrientation === val)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Ref. Track
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          ['bar-jcpds', 'JCPDS'],
                          ['bragg-ticks', 'Bragg'],
                        ] as [RefTrackStyle, string][]
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          data-testid={`ref-track-${val}`}
                          onClick={() => patch({ refTrackStyle: val })}
                          className={segBtn(style.refTrackStyle === val)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1.5">
                  <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                    <span className="font-medium text-[11px] text-[var(--ink-primary)]">
                      Show Peak Fit &amp; Window
                    </span>
                    <input
                      type="checkbox"
                      data-testid="pub-show-peak-fit-toggle"
                      checked={modules.xrd.showPeakFitOverlay !== false}
                      onChange={(e) =>
                        setXrdState((prev) => ({
                          ...prev,
                          showPeakFitOverlay: e.target.checked,
                        }))
                      }
                      className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                    <span className="text-[11px] text-[var(--ink-primary)]">
                      Waterfall translucent area fill (12%)
                    </span>
                    <input
                      type="checkbox"
                      data-testid="waterfall-area-fill-toggle"
                      checked={style.waterfallAreaFill}
                      onChange={(e) => patch({ waterfallAreaFill: e.target.checked })}
                      className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                    <span className="font-medium text-[11px] text-[var(--ink-primary)]">
                      Stamp Phase Symbols (● ▲ ■ ◆ ★ ▼)
                    </span>
                    <input
                      type="checkbox"
                      data-testid="stamp-phase-symbols-toggle"
                      checked={style.stampPhaseSymbols}
                      onChange={(e) => patch({ stampPhaseSymbols: e.target.checked })}
                      className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                    />
                  </label>
                  <p className="text-[10px] text-[var(--ink-secondary)] leading-snug">
                    {loadedRefPhaseCount > 0
                      ? 'Stamps matching COD / .cif phase symbols (±0.25°) above detected peaks with auto vertical stacking.'
                      : 'Load one or more COD or .cif reference phases in Library & Compare to stamp multi-phase symbols.'}
                  </p>
                </div>

                <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Vertical Shift Guides ({style.shiftGuides.length}/3)
                    </span>
                    {Number.isFinite(activePeakTwoTheta) && (
                      <button
                        type="button"
                        disabled={style.shiftGuides.length >= 3}
                        onClick={handlePinActivePeak}
                        data-testid="pin-active-shift-guide-btn"
                        className="min-h-[24px] px-2 py-0.5 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[10px] font-medium text-[var(--ink-primary)] inline-flex items-center gap-1 disabled:opacity-40"
                      >
                        <Pin className="w-2.5 h-2.5" aria-hidden="true" />
                        Pin {activePeakTwoTheta!.toFixed(2)}°
                      </button>
                    )}
                  </div>

                  {style.shiftGuides.length > 0 && (
                    <div className="space-y-1">
                      {style.shiftGuides.map((g) => (
                        <div
                          key={g.id}
                          className="flex items-center justify-between gap-2 px-2 py-1 rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-inspector)]"
                        >
                          <span className="font-mono text-[10px] text-[var(--ink-primary)] truncate">
                            {g.twoTheta.toFixed(2)}° · {g.label}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove shift guide ${g.label}`}
                            onClick={() =>
                              patch({
                                shiftGuides: style.shiftGuides.filter((item) => item.id !== g.id),
                              })
                            }
                            className="min-h-[24px] min-w-[24px] inline-flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {style.shiftGuides.length < 3 && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.01"
                        aria-label="Shift guide 2-theta"
                        value={customGuideX}
                        onChange={(e) => setCustomGuideX(e.target.value)}
                        className="w-16 h-6 px-1.5 font-mono text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[2px]"
                        placeholder="2θ°"
                      />
                      <input
                        type="text"
                        aria-label="Shift guide label"
                        value={customGuideLabel}
                        onChange={(e) => setCustomGuideLabel(e.target.value)}
                        className="flex-1 min-w-0 h-6 px-1.5 text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[2px]"
                        placeholder="Label e.g. (003)"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomGuide}
                        data-testid="add-shift-guide-btn"
                        className="min-h-[24px] px-2 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[11px] font-medium inline-flex items-center gap-0.5"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" /> Add
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            {tab === 'technique' && moduleId === 'raman' && (
              <div className="space-y-2.5">
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Deconvolved Component Styling
                  </div>
                  <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                    <span className="text-[11px] text-[var(--ink-primary)]">
                      Translucent component peak fills (16%)
                    </span>
                    <input
                      type="checkbox"
                      data-testid="raman-component-fills-toggle"
                      checked={style.ramanComponentFills}
                      onChange={(e) => patch({ ramanComponentFills: e.target.checked })}
                      className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                    <span className="text-[11px] text-[var(--ink-primary)]">
                      Vertical band-center guide lines
                    </span>
                    <input
                      type="checkbox"
                      data-testid="raman-band-guides-toggle"
                      checked={style.ramanBandCenterGuides}
                      onChange={(e) => patch({ ramanBandCenterGuides: e.target.checked })}
                      className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                    <span className="text-[11px] text-[var(--ink-primary)]">
                      Show fit residual sub-axis
                    </span>
                    <input
                      type="checkbox"
                      data-testid="raman-show-residual-toggle"
                      checked={style.ramanShowResidual}
                      onChange={(e) => patch({ ramanShowResidual: e.target.checked })}
                      className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                    <span className="text-[11px] text-[var(--ink-primary)]">
                      Inline metrics callout (I_D/I_G, L_a, R²)
                    </span>
                    <input
                      type="checkbox"
                      data-testid="raman-metrics-callout-toggle"
                      checked={style.ramanMetricsCallout}
                      onChange={(e) => patch({ ramanMetricsCallout: e.target.checked })}
                      className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                    />
                  </label>
                </div>

                <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Band Label Orientation
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ['horizontal', 'Horizontal (0°)'],
                        ['vertical', 'Vertical (90°)'],
                      ] as [HklOrientation, string][]
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        data-testid={`raman-label-orient-${val}`}
                        onClick={() => patch({ ramanLabelOrientation: val })}
                        className={segBtn(style.ramanLabelOrientation === val)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'technique' && moduleId === 'ftir' && (
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Band Annotation Orientation
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ['horizontal', 'Horizontal (0°)'],
                        ['vertical', 'Vertical (90°)'],
                      ] as [HklOrientation, string][]
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        data-testid={`ftir-label-orient-${val}`}
                        onClick={() => patch({ ftirLabelOrientation: val })}
                        className={segBtn(style.ftirLabelOrientation === val)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1.5">
                  <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                    <span className="text-[11px] text-[var(--ink-primary)]">
                      Show diagnostic region shading
                    </span>
                    <input
                      type="checkbox"
                      data-testid="ftir-diagnostic-brackets-toggle"
                      checked={style.ftirShowDiagnosticBrackets}
                      onChange={(e) => patch({ ftirShowDiagnosticBrackets: e.target.checked })}
                      className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleBreakFtirSilentRegion}
                    data-testid="ftir-silent-break-quick-btn"
                    aria-pressed={isFtirSilentActive}
                    className={`w-full min-h-[28px] px-2.5 py-1 rounded-[2px] border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                      isFtirSilentActive
                        ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)] border-[var(--cta-bg)]'
                        : 'bg-[var(--bg-canvas)] text-[var(--ink-primary)] border-[var(--border-control)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <Scissors className="w-3 h-3" aria-hidden="true" />
                    <span>
                      {isFtirSilentActive
                        ? 'Silent Region Break Active (2700–1900 cm⁻¹)'
                        : 'Break Silent Region (2700–1900 cm⁻¹)'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {tab === 'technique' && moduleId === 'tauc' && (
              <div className="space-y-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  Optical Band-Gap Publication Annotations
                </div>
                <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                  <span className="text-[11px] text-[var(--ink-primary)]">
                    Inline E_g callout box (E_g, transition, R²)
                  </span>
                  <input
                    type="checkbox"
                    data-testid="tauc-eg-callout-toggle"
                    checked={style.taucInlineEgCallout}
                    onChange={(e) => patch({ taucInlineEgCallout: e.target.checked })}
                    className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                  <span className="text-[11px] text-[var(--ink-primary)]">
                    Vertical dashed drop-line at E_g intercept
                  </span>
                  <input
                    type="checkbox"
                    data-testid="tauc-dropline-toggle"
                    checked={style.taucDropLine}
                    onChange={(e) => patch({ taucDropLine: e.target.checked })}
                    className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                  <span className="text-[11px] text-[var(--ink-primary)]">
                    Visible spectrum bar (380–750 nm)
                  </span>
                  <input
                    type="checkbox"
                    data-testid="tauc-vis-bar-toggle"
                    checked={style.taucShowVisibleBar}
                    onChange={(e) => patch({ taucShowVisibleBar: e.target.checked })}
                    className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                  />
                </label>
              </div>
            )}

            {tab === 'technique' && moduleId === 'bet' && (
              <div className="space-y-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  IUPAC 2015 Isotherm Publication Styling
                </div>
                <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                  <span className="text-[11px] text-[var(--ink-primary)]">
                    IUPAC filled ads. (●) / hollow des. (○) markers
                  </span>
                  <input
                    type="checkbox"
                    data-testid="bet-iupac-markers-toggle"
                    checked={style.betIupacMarkers}
                    onChange={(e) => patch({ betIupacMarkers: e.target.checked })}
                    className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                  <span className="text-[11px] text-[var(--ink-primary)]">
                    Inline summary box (S_BET, V_p, D_peak, Type)
                  </span>
                  <input
                    type="checkbox"
                    data-testid="bet-summary-callout-toggle"
                    checked={style.betSummaryCallout}
                    onChange={(e) => patch({ betSummaryCallout: e.target.checked })}
                    className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                  <span className="text-[11px] text-[var(--ink-primary)]">
                    Rouquerol BET window shading
                  </span>
                  <input
                    type="checkbox"
                    data-testid="bet-rouquerol-window-toggle"
                    checked={style.betShowRouquerolWindow}
                    onChange={(e) => patch({ betShowRouquerolWindow: e.target.checked })}
                    className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                  />
                </label>
              </div>
            )}

            {/* TAB 4: INSET & BREAKS */}
            {tab === 'inset' && moduleId === 'xrd' && (
              <>
                <div className="space-y-2">
                  <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                    <span className="font-semibold text-[11px] text-[var(--ink-primary)]">
                      Floating Zoomed Inset
                    </span>
                    <input
                      type="checkbox"
                      data-testid="zoom-inset-toggle"
                      checked={style.zoomInset.enabled}
                      onChange={(e) => handleToggleZoomInset(e.target.checked)}
                      className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                    />
                  </label>

                  {style.zoomInset.enabled && (
                    <div className="space-y-2 pl-2 border-l-2 border-[var(--border-control)]">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor="inset-min-2theta"
                            className="block text-[10px] text-[var(--ink-secondary)] mb-0.5"
                          >
                            Min 2θ (°)
                          </label>
                          <input
                            id="inset-min-2theta"
                            type="number"
                            step="0.1"
                            value={style.zoomInset.minTwoTheta}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isFinite(v)) {
                                patch({ zoomInset: { ...style.zoomInset, minTwoTheta: v } });
                              }
                            }}
                            className="w-full h-6 px-1.5 font-mono text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[2px]"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="inset-max-2theta"
                            className="block text-[10px] text-[var(--ink-secondary)] mb-0.5"
                          >
                            Max 2θ (°)
                          </label>
                          <input
                            id="inset-max-2theta"
                            type="number"
                            step="0.1"
                            value={style.zoomInset.maxTwoTheta}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isFinite(v)) {
                                patch({ zoomInset: { ...style.zoomInset, maxTwoTheta: v } });
                              }
                            }}
                            className="w-full h-6 px-1.5 font-mono text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[2px]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            ['top-right', 'Top-Right'],
                            ['top-left', 'Top-Left'],
                          ] as ['top-left' | 'top-right', string][]
                        ).map(([val, lbl]) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => patch({ zoomInset: { ...style.zoomInset, corner: val } })}
                            className={segBtn(style.zoomInset.corner === val)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>

                      <label className="flex items-center justify-between gap-2 min-h-[24px] cursor-pointer">
                        <span className="text-[11px] text-[var(--ink-secondary)]">
                          Show dashed callout box on main plot
                        </span>
                        <input
                          type="checkbox"
                          checked={style.zoomInset.showCalloutBox}
                          onChange={(e) =>
                            patch({
                              zoomInset: { ...style.zoomInset, showCalloutBox: e.target.checked },
                            })
                          }
                          className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                        />
                      </label>
                    </div>
                  )}
                </div>

                <div className="pt-2.5 border-t border-[var(--border-hairline)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 min-h-[24px] cursor-pointer">
                      <input
                        type="checkbox"
                        data-testid="axis-breaks-toggle"
                        checked={style.axisBreaksEnabled}
                        onChange={(e) => patch({ axisBreaksEnabled: e.target.checked })}
                        className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                      />
                      <span className="font-semibold text-[11px] text-[var(--ink-primary)]">
                        X-Axis Breaks (// Gap Skip)
                      </span>
                    </label>
                    <button
                      type="button"
                      disabled={style.axisBreaks.length >= 2}
                      onClick={handleAddAxisBreak}
                      data-testid="add-axis-break-btn"
                      className="min-h-[24px] px-2 py-0.5 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[10px] font-medium inline-flex items-center gap-0.5 disabled:opacity-40"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" /> Add Break
                    </button>
                  </div>

                  {!xAxisIsTwoTheta && (
                    <p className="text-[10px] text-[var(--ink-secondary)]">
                      Break intervals are specified in 2θ (°) and projected onto the active X axis.
                    </p>
                  )}

                  {style.axisBreaks.length === 0 ? (
                    <p className="text-[10px] text-[var(--ink-secondary)]">
                      Skip featureless regions (e.g., 24°–34°) with clean double-slash (//) breaks.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {style.axisBreaks.map((brk, idx) => (
                        <div
                          key={brk.id}
                          className="flex items-center gap-1.5 p-1.5 rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-inspector)]"
                        >
                          <span className="text-[10px] font-mono text-[var(--ink-secondary)]">
                            #{idx + 1}
                          </span>
                          <input
                            type="number"
                            step="0.5"
                            aria-label={`Axis break ${idx + 1} start`}
                            value={brk.start}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v)) return;
                              patch({
                                axisBreaks: style.axisBreaks.map((b) =>
                                  b.id === brk.id ? { ...b, start: v } : b
                                ),
                              });
                            }}
                            className="w-16 h-6 px-1.5 font-mono text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[2px]"
                          />
                          <span className="text-[10px] text-[var(--ink-muted)]">to</span>
                          <input
                            type="number"
                            step="0.5"
                            aria-label={`Axis break ${idx + 1} end`}
                            value={brk.end}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v)) return;
                              patch({
                                axisBreaks: style.axisBreaks.map((b) =>
                                  b.id === brk.id ? { ...b, end: v } : b
                                ),
                              });
                            }}
                            className="w-16 h-6 px-1.5 font-mono text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[2px]"
                          />
                          <span className="text-[10px] text-[var(--ink-secondary)]">°</span>
                          <button
                            type="button"
                            aria-label={`Remove axis break ${idx + 1}`}
                            onClick={() =>
                              patch({
                                axisBreaks: style.axisBreaks.filter((b) => b.id !== brk.id),
                              })
                            }
                            className="ml-auto min-h-[24px] min-w-[24px] inline-flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {tab === 'inset' && moduleId === 'ftir' && (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleBreakFtirSilentRegion}
                  data-testid="ftir-silent-break-btn"
                  aria-pressed={isFtirSilentActive}
                  className={`w-full min-h-[28px] px-2.5 py-1 rounded-[2px] border text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                    isFtirSilentActive
                      ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)] border-[var(--cta-bg)]'
                      : 'bg-[var(--bg-canvas)] text-[var(--ink-primary)] border-[var(--border-control)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <Scissors className="w-3 h-3" aria-hidden="true" />
                  <span>Break Silent Region (2700–1900 cm⁻¹)</span>
                </button>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 min-h-[24px] cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="axis-breaks-toggle"
                      checked={style.axisBreaksEnabled}
                      onChange={(e) => patch({ axisBreaksEnabled: e.target.checked })}
                      className="accent-[var(--cta-bg)] w-3.5 h-3.5"
                    />
                    <span className="font-semibold text-[11px] text-[var(--ink-primary)]">
                      Enable Wavenumber Breaks (//)
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={style.axisBreaks.length >= 2}
                    onClick={handleAddAxisBreak}
                    data-testid="add-axis-break-btn"
                    className="min-h-[24px] px-2 py-0.5 rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[10px] font-medium inline-flex items-center gap-0.5 disabled:opacity-40"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" /> Add Break
                  </button>
                </div>

                <p className="text-[10px] text-[var(--ink-secondary)]">
                  {ftirIsReversed
                    ? 'Reversed IUPAC axis (4000 → 400 cm⁻¹): a break from 1900 to 2700 renders 4000 → 2700 // 1900 → 400 cm⁻¹.'
                    : 'Enter low–high wavenumber bounds (cm⁻¹) to skip featureless regions.'}
                </p>

                {style.axisBreaks.length > 0 && (
                  <div className="space-y-1.5">
                    {style.axisBreaks.map((brk, idx) => (
                      <div
                        key={brk.id}
                        className="flex items-center gap-1.5 p-1.5 rounded-[2px] border border-[var(--border-hairline)] bg-[var(--bg-inspector)]"
                      >
                        <span className="text-[10px] font-mono text-[var(--ink-secondary)]">
                          #{idx + 1}
                        </span>
                        <input
                          type="number"
                          step="50"
                          aria-label={`Wavenumber break ${idx + 1} low bound`}
                          value={brk.start}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isFinite(v)) return;
                            patch({
                              axisBreaks: style.axisBreaks.map((b) =>
                                b.id === brk.id ? { ...b, start: v } : b
                              ),
                            });
                          }}
                          className="w-16 h-6 px-1.5 font-mono text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[2px]"
                        />
                        <span className="text-[10px] text-[var(--ink-muted)]">–</span>
                        <input
                          type="number"
                          step="50"
                          aria-label={`Wavenumber break ${idx + 1} high bound`}
                          value={brk.end}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isFinite(v)) return;
                            patch({
                              axisBreaks: style.axisBreaks.map((b) =>
                                b.id === brk.id ? { ...b, end: v } : b
                              ),
                            });
                          }}
                          className="w-16 h-6 px-1.5 font-mono text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[2px]"
                        />
                        <span className="text-[10px] text-[var(--ink-secondary)]">cm⁻¹</span>
                        <button
                          type="button"
                          aria-label={`Remove break ${idx + 1}`}
                          onClick={() =>
                            patch({
                              axisBreaks: style.axisBreaks.filter((b) => b.id !== brk.id),
                            })
                          }
                          className="ml-auto min-h-[24px] min-w-[24px] inline-flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'inset' && moduleId === 'tauc' && (
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Floating Optical Inset
                  </div>
                  <div className="grid grid-cols-1 gap-1">
                    {(
                      [
                        ['none', 'None'],
                        ['raw-drs', 'Raw DRS / Abs vs Wavelength (nm)'],
                        ['urbach', 'Urbach Tail ln F(R) vs hν'],
                      ] as [TaucInsetMode, string][]
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        data-testid={`tauc-inset-${val}`}
                        onClick={() => patch({ taucInsetMode: val })}
                        className={`${segBtn(style.taucInsetMode === val)} text-left`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {style.taucInsetMode !== 'none' && (
                  <div className="space-y-1 pt-2 border-t border-[var(--border-hairline)]">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Inset Corner
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          ['top-left', 'Top-Left'],
                          ['top-right', 'Top-Right'],
                        ] as ['top-left' | 'top-right', string][]
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => patch({ taucInsetCorner: val })}
                          className={segBtn(style.taucInsetCorner === val)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'inset' && moduleId === 'bet' && (
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Floating Porosity Inset
                  </div>
                  <div className="grid grid-cols-1 gap-1">
                    {(
                      [
                        ['none', 'None'],
                        ['bjh', 'BJH Pore Distribution (dV/dD)'],
                        ['bet-linear', 'BET Linear Transform (Rouquerol)'],
                      ] as [BetInsetMode, string][]
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        data-testid={`bet-inset-${val}`}
                        onClick={() => patch({ betInsetMode: val })}
                        className={`${segBtn(style.betInsetMode === val)} text-left`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {style.betInsetMode !== 'none' && (
                  <div className="space-y-1 pt-2 border-t border-[var(--border-hairline)]">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Inset Corner
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['top-left', 'Top-Left'],
                          ['top-right', 'Top-Right'],
                          ['bottom-right', 'Bot-Right'],
                        ] as [InsetCorner, string][]
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => patch({ betInsetCorner: val })}
                          className={segBtn(style.betInsetCorner === val)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
