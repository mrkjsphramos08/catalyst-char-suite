import React, { useEffect, useRef, useState } from 'react';
import {
  Palette,
  Sparkles,
  RotateCcw,
  Plus,
  Trash2,
  Pin,
  X,
} from 'lucide-react';
import {
  applyJournalPreset,
  createDefaultXrdFigureStyle,
  FIGURE_PALETTE_LIST,
  JOURNAL_PRESET_LIST,
  type AxisBoxStyle,
  type FigureFontFamily,
  type FigureFontScale,
  type GridlineStyle,
  type HklOrientation,
  type InsetCorner,
  type JournalPresetId,
  type LegendPlacement,
  type MinorTickSubdivision,
  type PanelLabelPlacement,
  type RefTrackStyle,
  type TickDirection,
  type XrdFigureStyle,
} from '../utils/xrdFigureStyle';

interface XrdFigureStylePopoverProps {
  style: XrdFigureStyle;
  onChange: (next: XrdFigureStyle) => void;
  isWaterfallStacked: boolean;
  loadedRefPhaseCount: number;
  activePeakTwoTheta?: number;
  activePeakHkl?: string;
  activePeakWindow?: [number, number];
  xAxisIsTwoTheta: boolean;
}

type StudioTab = 'presets' | 'axes' | 'annotations' | 'inset';

export const XrdFigureStylePopover: React.FC<XrdFigureStylePopoverProps> = ({
  style,
  onChange,
  isWaterfallStacked,
  loadedRefPhaseCount,
  activePeakTwoTheta,
  activePeakHkl,
  activePeakWindow,
  xAxisIsTwoTheta,
}) => {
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

  const patch = (partial: Partial<XrdFigureStyle>) => {
    onChange({ ...style, ...partial });
  };

  const handleTogglePubMode = () => {
    if (isPubMode) {
      onChange(applyJournalPreset(style, 'workbench', { isWaterfallStacked }));
    } else {
      onChange(
        applyJournalPreset(style, style.lastJournalPreset || 'acs-single', {
          isWaterfallStacked,
        })
      );
    }
  };

  const handleSelectPreset = (presetId: JournalPresetId) => {
    onChange(applyJournalPreset(style, presetId, { isWaterfallStacked }));
  };

  const handlePinActivePeak = () => {
    if (!Number.isFinite(activePeakTwoTheta) || style.shiftGuides.length >= 3) return;
    const xVal = Number((activePeakTwoTheta as number).toFixed(2));
    const lbl = activePeakHkl
      ? `${activePeakHkl} (${xVal.toFixed(2)}°)`
      : `${xVal.toFixed(2)}°`;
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

  const handleToggleInset = (enabled: boolean) => {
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
      style.axisBreaks.length === 0
        ? { id: `brk-${Date.now()}`, start: 24, end: 34 }
        : { id: `brk-${Date.now()}`, start: 50, end: 57 };
    patch({
      axisBreaksEnabled: true,
      axisBreaks: [...style.axisBreaks, nextBreak],
    });
  };

  const segBtn = (active: boolean) =>
    `min-h-[24px] px-2 py-0.5 text-[11px] font-medium rounded-[2px] border transition-colors ${
      active
        ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)] border-[var(--cta-bg)]'
        : 'bg-[var(--bg-canvas)] text-[var(--ink-secondary)] border-[var(--border-control)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
    }`;

  return (
    <div ref={containerRef} className="relative inline-flex items-center gap-1">
      {/* 1-Click Publication Mode Toggle */}
      <button
        type="button"
        onClick={handleTogglePubMode}
        aria-pressed={isPubMode}
        data-testid="xrd-pub-mode-btn"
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
        <Sparkles className="w-3 h-3" />
        <span>Pub Mode</span>
      </button>

      {/* Publication Figure Style Studio Popover Trigger */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="xrd-figure-style-btn"
        title="Configure journal presets, axis frame, palettes, vertical (hkl), inset & breaks"
        className={`h-6 px-2 rounded-[var(--radius-control)] border text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
          open
            ? 'bg-[var(--bg-subtle)] text-[var(--ink-primary)] border-[var(--ink-primary)]'
            : 'bg-[var(--bg-canvas)] text-[var(--ink-secondary)] border-[var(--border-control)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]'
        }`}
      >
        <Palette className="w-3 h-3" />
        <span>Figure Style</span>
      </button>

      {/* Publication Figure Studio Popover */}
      {open && (
        <div
          role="dialog"
          aria-label="Publication Figure Studio"
          data-testid="xrd-figure-style-popover"
          className="absolute right-0 top-7 z-40 w-[352px] max-w-[calc(100vw-2rem)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] shadow-lg overflow-hidden"
        >
          {/* Header */}
          <div className="px-3 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-inspector)] flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-[var(--ink-primary)] tracking-tight">
                Publication Figure Studio
              </div>
              <div className="text-[10px] text-[var(--ink-muted)]">
                WYSIWYG journal styling · vector SVG &amp; 600 DPI PNG
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onChange(createDefaultXrdFigureStyle())}
                title="Reset all figure styles to default Workbench"
                data-testid="figure-style-reset-btn"
                className="min-h-[24px] min-w-[24px] px-1.5 inline-flex items-center justify-center rounded-[2px] border border-[var(--border-control)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close Figure Style popover"
                className="min-h-[24px] min-w-[24px] inline-flex items-center justify-center rounded-[2px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* 4 Studio Tabs */}
          <div
            role="tablist"
            aria-label="Figure style sections"
            className="grid grid-cols-4 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1 gap-1"
          >
            {(
              [
                ['presets', 'Presets'],
                ['axes', 'Axes'],
                ['annotations', 'Labels'],
                ['inset', 'Inset/Break'],
              ] as const
            ).map(([id, label]) => (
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
          <div className="p-3 max-h-[64vh] overflow-y-auto space-y-3 text-[11px] text-[var(--ink-primary)]">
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

                <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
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
              </>
            )}

            {tab === 'axes' && (
              <>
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

                <div className="space-y-1.5 pt-1">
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
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[var(--border-hairline)]">
                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Frame Stroke
                    </div>
                    <div className="grid grid-cols-3 gap-1">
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
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Line Width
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
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[var(--border-hairline)]">
                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                      Font Family
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['plex', 'Plex'],
                          ['helvetica', 'Arial'],
                          ['serif', 'Serif'],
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
                      Font Scale
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          ['compact', 'Sm'],
                          ['standard', 'Md'],
                          ['large', 'Lg'],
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

                <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                    Legend Placement
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        ['top', 'Top'],
                        ['right-inline', 'Right'],
                        ['inside-box', 'Inside'],
                        ['hidden', 'Hidden'],
                      ] as [LegendPlacement, string][]
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => patch({ legendPlacement: val })}
                        className={segBtn(style.legendPlacement === val)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border-hairline)]">
                  <div className="space-y-1">
                    <label
                      htmlFor="figure-panel-label-input"
                      className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                    >
                      Panel Label
                    </label>
                    <input
                      id="figure-panel-label-input"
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
              </>
            )}

            {tab === 'annotations' && (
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
                      ? `Stamps matching COD / .cif phase symbols (±0.25°) above detected peaks with auto vertical stacking.`
                      : `Load one or more COD or .cif reference phases in the Library & Compare tab to stamp multi-phase peak symbols.`}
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
                        <Pin className="w-2.5 h-2.5" />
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
                            <Trash2 className="w-3 h-3" />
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
                        <Plus className="w-3 h-3" /> Add
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}

            {tab === 'inset' && (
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
                      onChange={(e) => handleToggleInset(e.target.checked)}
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
                      <Plus className="w-3 h-3" /> Add Break
                    </button>
                  </div>

                  {!xAxisIsTwoTheta && (
                    <p className="text-[10px] text-[var(--ink-secondary)]">
                      Break intervals are specified in 2θ (°) and projected onto the active X axis.
                    </p>
                  )}

                  {style.axisBreaks.length === 0 ? (
                    <p className="text-[10px] text-[var(--ink-secondary)]">
                      Skip empty featureless regions (e.g., 24°–34°) with clean double-slash (//) axis breaks.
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
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
