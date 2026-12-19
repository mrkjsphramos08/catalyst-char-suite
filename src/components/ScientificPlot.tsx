import React, { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import type { Point2D } from '../math/regression';
import { PlotFrame } from './ui/PlotFrame';
import {
  layoutPointAnnotations,
  layoutStickLabels,
  layoutTopBracketBands,
  layoutVerticalGuideLabels,
  layoutWindowBadge,
  type PlacedStickLabel,
  type Rect2D,
} from '../utils/labelLayout';
import {
  buildPublicationSvg,
  type LegendExportEntry,
  type PlotExportOptions,
} from '../utils/plotExport';
import {
  DEFAULT_LTTB_THRESHOLD,
  detectXMonotonicity,
  downsampleLTTB,
  findNearestPointByX,
} from '../utils/downsample';

export interface StickMetadata {
  formula: string;
  hkl: string;
  d: number;
  relIntensityPct: number;
}

export interface PlotSeries {
  id: string;
  label: string;
  points: Point2D[];
  color: string;
  type?: 'line' | 'scatter' | 'line-scatter' | 'sticks';
  strokeWidth?: number;
  dashed?: boolean;
  opacity?: number;
  markerRadius?: number;
  hollowMarkers?: boolean;
  /** Render a crisp white inner ring + outer stroke around solid markers (e.g. BET Rouquerol window points) */
  markerRing?: boolean;
  stickLabels?: string[];
  stickMeta?: StickMetadata[];
  stickScale?: number; // 0.1 to 1.0 height multiplier inside stick sub-band
  /** Optional fill color for shading negative excursions below y = 0 (e.g. d-XRD misalignment lobes) */
  negativeFill?: string;
  /** Optional short label rendered in the right margin of a Waterfall Stack trace (included in PNG/SVG export) */
  rightMarginLabel?: string;
  includeInAutoScale?: boolean;
  showInLegend?: boolean;
}

export interface PlotAnnotation {
  x: number;
  y: number;
  label: string;
  color?: string;
  placement?: 'auto' | 'below-right' | 'above-right' | 'below' | 'above';
}

export interface PlotGuideLine {
  axis: 'x' | 'y';
  value: number;
  label?: string;
  color?: string;
  dashed?: boolean;
}

export interface PlotShadedBand {
  id: string;
  min: number;
  max: number;
  label: string;
  color?: string;
  /** 'full' = full-height tinted band; 'top-bracket' = 14px top-margin architectural range bracket */
  style?: 'full' | 'top-bracket';
}

export interface PlotSnapPeak {
  x: number;
  label: string;
  y?: number;
}

export interface PlotResidualSeries {
  label?: string;
  points: Point2D[];
  color?: string;
}

export interface PlotLegendToggle {
  id: string;
  label: string;
  color: string;
  visible: boolean;
  onToggle: () => void;
}

export interface PlotExportCsvConfig {
  filename: string;
  metadata: Array<[string, string]>;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export interface PlotSplitLowerPane {
  title?: string;
  yLabel: string;
  series: PlotSeries[];
  guideLines?: PlotGuideLine[];
  defaultYDomain?: [number, number];
  yScale?: 'linear' | 'sqrt' | 'log';
}

export interface ScientificPlotProps {
  title: string;
  subtitle?: string;
  xLabel: string;
  yLabel: string;
  series: PlotSeries[];
  height?: number;
  fillHeight?: boolean;
  reverseX?: boolean;
  xScale?: 'linear' | 'log';
  yScale?: 'linear' | 'sqrt' | 'log';
  visibleSpectrumBar?: boolean;
  highlightRange?: {
    min: number;
    max: number;
    label?: string;
    color?: string;
  };
  shadedBands?: PlotShadedBand[];
  annotations?: PlotAnnotation[];
  guideLines?: PlotGuideLine[];
  snapPeaks?: PlotSnapPeak[];
  residualSeries?: PlotResidualSeries;
  splitLowerPane?: PlotSplitLowerPane;
  legendToggleSeries?: PlotLegendToggle[];
  defaultXDomain?: [number, number];
  defaultYDomain?: [number, number];
  xTickDecimals?: number;
  yTickDecimals?: number;
  svgFilename?: string;
  csvExport?: PlotExportCsvConfig;
  headerRight?: React.ReactNode;
  onRangeSelect?: (min: number, max: number) => void;
  rangeSelectLabel?: string;
  rangeSelectDecimals?: number;
  formatCrosshairX?: (x: number) => string;
  formatCrosshairY?: (y: number) => string;
  frameless?: boolean;
  testId?: string;
}

function niceStep(range: number, targetTicks: number): number {
  if (!Number.isFinite(range) || range <= 0) return 1;
  const rough = range / Math.max(2, targetTicks);
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  let nice = 1;
  if (norm < 1.5) nice = 1;
  else if (norm < 3) nice = 2;
  else if (norm < 7) nice = 5;
  else nice = 10;
  return nice * mag;
}

function generateTicks(min: number, max: number, targetTicks = 6): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [min];
  const step = niceStep(max - min, targetTicks);
  const start = Math.ceil((min - 1e-12) / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) {
    const rounded = Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(10));
    ticks.push(rounded);
    if (ticks.length > 20) break;
  }
  return ticks;
}

function generateLogTicks(min: number, max: number): number[] {
  const safeMin = Math.max(1e-6, min);
  const safeMax = Math.max(safeMin * 1.1, max);
  const minExp = Math.floor(Math.log10(safeMin));
  const maxExp = Math.ceil(Math.log10(safeMax));
  const multipliers = [1, 2, 3, 5];
  const ticks: number[] = [];
  for (let exp = minExp; exp <= maxExp; exp++) {
    const base = Math.pow(10, exp);
    for (const m of multipliers) {
      const val = Number((m * base).toPrecision(6));
      if (val >= safeMin * 0.999 && val <= safeMax * 1.001) {
        ticks.push(val);
      }
    }
  }
  return ticks.length >= 2 ? ticks : [safeMin, safeMax];
}

function formatTickValue(val: number, forcedDecimals?: number): string {
  if (!Number.isFinite(val)) return '';
  if (forcedDecimals !== undefined) return val.toFixed(forcedDecimals);
  const abs = Math.abs(val);
  if (abs === 0) return '0';
  if (abs >= 10000 || (abs > 0 && abs < 0.001)) {
    return val.toExponential(1);
  }
  if (abs >= 100) return Number(val.toFixed(0)).toString();
  if (abs >= 10) return Number(val.toFixed(1)).toString();
  if (abs >= 1) return Number(val.toFixed(2)).toString();
  return Number(val.toFixed(3)).toString();
}

function signedSqrtY(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return val < 0 ? -Math.sqrt(-val) : Math.sqrt(val);
}

function inverseSignedSqrtY(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return val < 0 ? -(val * val) : val * val;
}

function generateSqrtTicks(min: number, max: number, targetTicks = 5): number[] {
  const sMin = signedSqrtY(min);
  const sMax = signedSqrtY(max);
  if (!Number.isFinite(sMin) || !Number.isFinite(sMax) || sMax <= sMin) return [min];
  const rawSqrtTicks = generateTicks(sMin, sMax, targetTicks);
  const seen = new Set<number>();
  const out: number[] = [];
  for (const st of rawSqrtTicks) {
    const inv = inverseSignedSqrtY(st);
    const cleaned =
      Math.abs(inv) < 1e-9
        ? 0
        : Math.abs(inv) >= 10
          ? Math.round(inv)
          : Number(inv.toPrecision(3));
    if (!seen.has(cleaned) && cleaned >= min - 1e-6 && cleaned <= max + 1e-6) {
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out.length >= 2 ? out : [min, max];
}

function generateLogYTicks(min: number, max: number): number[] {
  const safeMin = Math.max(1e-6, min);
  const safeMax = Math.max(safeMin * 1.1, max);
  const minExp = Math.floor(Math.log10(safeMin));
  const maxExp = Math.ceil(Math.log10(safeMax));
  const decades = maxExp - minExp;
  const multipliers = decades <= 2 ? [1, 2, 5] : [1];
  const ticks: number[] = [];
  for (let exp = minExp; exp <= maxExp; exp++) {
    const base = Math.pow(10, exp);
    for (const m of multipliers) {
      const val = Number((m * base).toPrecision(6));
      if (val >= safeMin * 0.999 && val <= safeMax * 1.001) {
        ticks.push(val);
      }
    }
  }
  return ticks.length >= 2 ? ticks : [safeMin, safeMax];
}

export const ScientificPlot: React.FC<ScientificPlotProps> = ({
  title,
  subtitle,
  xLabel,
  yLabel,
  series,
  height = 360,
  fillHeight = false,
  reverseX = false,
  xScale = 'linear',
  yScale = 'linear',
  visibleSpectrumBar = false,
  highlightRange,
  shadedBands = [],
  annotations = [],
  guideLines = [],
  snapPeaks = [],
  residualSeries,
  splitLowerPane,
  legendToggleSeries = [],
  defaultXDomain,
  defaultYDomain,
  xTickDecimals,
  yTickDecimals,
  svgFilename = 'phaselab_figure.svg',
  csvExport,
  headerRight,
  onRangeSelect,
  rangeSelectLabel = 'Select Window',
  rangeSelectDecimals = 2,
  formatCrosshairX,
  formatCrosshairY,
  frameless = false,
  testId,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [svgWidth, setSvgWidth] = useState(760);
  const [svgHeight, setSvgHeight] = useState(height);

  // Axis override state (zoom/pan or manual range inputs)
  const [customX, setCustomX] = useState<[number, number] | null>(null);
  const [customY, setCustomY] = useState<[number, number] | null>(null);
  const [showRangeControls, setShowRangeControls] = useState(false);
  const [interactionMode, setInteractionMode] = useState<'pan' | 'select'>('pan');

  // Keyboard cursor stepping index into visually-ordered primary series points
  const [keyboardCursorIdx, setKeyboardCursorIdx] = useState<number | null>(null);

  // Interactive hover crosshair & stick tooltip state
  const [hoverInfo, setHoverInfo] = useState<{
    svgX: number;
    svgY: number;
    dataX: number;
    dataY: number;
    snappedY: number | null;
    snappedLabel: string | null;
    nearestPeakLabel: string | null;
    hoveredStick: {
      seriesId: string;
      index: number;
      color: string;
      sx: number;
      topY: number;
      twoTheta: number;
      formula: string;
      hkl: string;
      d: number;
      relIntensityPct: number;
    } | null;
  } | null>(null);

  // Drag pan state
  const dragRef = useRef<{
    startClientX: number;
    startClientY: number;
    startXDom: [number, number];
    startYDom: [number, number];
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  // Horizontal range selection drag state (Shift+Drag or Select Fit Window mode)
  const rangeDragRef = useRef<{ startXData: number; currentXData: number } | null>(null);
  const [dragSelection, setDragSelection] = useState<[number, number] | null>(null);

  // Direct draggable edge state for shaded highlightRange boundaries
  const edgeDragRef = useRef<{ edge: 'min' | 'max'; fixedValue: number } | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<'min' | 'max' | null>(null);
  const [activeDragEdge, setActiveDragEdge] = useState<'min' | 'max' | null>(null);

  // requestAnimationFrame throttle refs for high-frequency pointer moves & drags
  const rafMoveIdRef = useRef<number | null>(null);
  const pendingPointerRef = useRef<{ clientX: number; clientY: number } | null>(null);

  useEffect(() => {
    return () => {
      if (rafMoveIdRef.current !== null) {
        window.cancelAnimationFrame(rafMoveIdRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onResetZoom = () => {
      setCustomX(null);
      setCustomY(null);
    };
    const onEscape = () => {
      setInteractionMode('pan');
      setShowRangeControls(false);
      setKeyboardCursorIdx(null);
    };
    window.addEventListener('phaselab:reset-zoom', onResetZoom);
    window.addEventListener('phaselab:escape', onEscape);
    return () => {
      window.removeEventListener('phaselab:reset-zoom', onResetZoom);
      window.removeEventListener('phaselab:escape', onEscape);
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const w = el.clientWidth;
      if (w > 220) setSvgWidth(Math.floor(w));
      if (fillHeight) {
        const h = el.clientHeight;
        if (h >= 160) setSvgHeight(Math.floor(h));
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fillHeight]);

  // Reset zoomed axes automatically when axis coordinate representation changes
  useEffect(() => {
    setCustomX(null);
  }, [xLabel, reverseX, xScale]);

  useEffect(() => {
    setCustomY(null);
  }, [yScale]);

  const hasSplitLowerPane = Boolean(
    splitLowerPane && splitLowerPane.series.some((s) => s.points.length > 0)
  );
  const splitYScale: 'linear' | 'sqrt' | 'log' = splitLowerPane?.yScale ?? yScale;

  // Compute automatic data bounds (including log floor and clipped-negative flag)
  const autoBounds = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minPosY = Infinity;
    let hasClippedLogNegatives = false;

    const scanSeriesList = hasSplitLowerPane && splitLowerPane
      ? [...series, ...splitLowerPane.series]
      : series;

    for (const s of scanSeriesList) {
      if (s.includeInAutoScale === false || s.type === 'sticks') continue;
      for (const p of s.points) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
      }
    }

    for (const s of series) {
      if (s.includeInAutoScale === false || s.type === 'sticks') continue;
      for (const p of s.points) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
        if (p.y > 0 && p.y < minPosY) minPosY = p.y;
        if (p.y <= 0) hasClippedLogNegatives = true;
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(maxX)) {
      minX = 0;
      maxX = 1;
    }
    if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
      minY = 0;
      maxY = 1;
    }

    const spanX = maxX - minX || 1;
    const spanY = maxY - minY || 1;
    const logFloor =
      maxY > 50
        ? 1
        : maxY > 5
          ? 0.1
          : Math.max(1e-4, Number.isFinite(minPosY) ? minPosY * 0.5 : 1e-3);

    const xDom: [number, number] = defaultXDomain ?? (
      xScale === 'log'
        ? [Math.max(0.5, minX * 0.92), Math.max(minX * 1.2, maxX * 1.08)]
        : [minX - spanX * 0.02, maxX + spanX * 0.02]
    );
    const yDom: [number, number] = defaultYDomain ?? (
      yScale === 'log'
        ? [
            Math.max(logFloor, Number.isFinite(minPosY) ? Math.min(minPosY * 0.85, maxY * 0.1) : logFloor),
            Math.max(logFloor * 10, maxY * 1.35),
          ]
        : [
            minY >= 0 && minY < spanY * 0.12 ? 0 : minY - spanY * 0.06,
            maxY + spanY * 0.15,
          ]
    );

    return {
      xDom,
      yDom,
      logFloor,
      hasClippedLogNegatives: yScale === 'log' && hasClippedLogNegatives,
    };
  }, [series, defaultXDomain, defaultYDomain, xScale, yScale, hasSplitLowerPane, splitLowerPane]);

  const splitLowerBounds = useMemo(() => {
    if (!hasSplitLowerPane || !splitLowerPane) {
      return { yDom: [0, 1] as [number, number], logFloor: 1, hasClippedLogNegatives: false };
    }
    let minY = Infinity;
    let maxY = -Infinity;
    let minPosY = Infinity;
    let hasClippedLogNegatives = false;
    for (const s of splitLowerPane.series) {
      if (s.includeInAutoScale === false || s.type === 'sticks') continue;
      for (const p of s.points) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
        if (p.y > 0 && p.y < minPosY) minPosY = p.y;
        if (p.y <= 0) hasClippedLogNegatives = true;
      }
    }
    if (!Number.isFinite(minY) || !Number.isFinite(maxY)) {
      minY = 0;
      maxY = 1;
    }
    const spanY = maxY - minY || 1;
    const logFloor =
      maxY > 50
        ? 1
        : maxY > 5
          ? 0.1
          : Math.max(1e-4, Number.isFinite(minPosY) ? minPosY * 0.5 : 1e-3);
    const yDom: [number, number] = splitLowerPane.defaultYDomain ?? (
      splitYScale === 'log'
        ? [
            Math.max(logFloor, Number.isFinite(minPosY) ? Math.min(minPosY * 0.85, maxY * 0.1) : logFloor),
            Math.max(logFloor * 10, maxY * 1.35),
          ]
        : [
            minY >= 0 && minY < spanY * 0.12 ? 0 : minY - spanY * 0.08,
            maxY + spanY * 0.14,
          ]
    );
    return {
      yDom,
      logFloor,
      hasClippedLogNegatives: splitYScale === 'log' && hasClippedLogNegatives,
    };
  }, [hasSplitLowerPane, splitLowerPane, splitYScale]);

  const xDomain = customX ?? autoBounds.xDom;
  const yDomain = customY ?? autoBounds.yDom;
  const isModifiedView = customX !== null || customY !== null;

  const effectiveHeight = fillHeight ? Math.max(180, svgHeight) : height;
  const stickSeriesList = useMemo(
    () => series.filter((s) => s.type === 'sticks' && s.points.length > 0),
    [series]
  );
  const hasStickSubBand = stickSeriesList.length > 0;
  const stickBandH = hasStickSubBand
    ? Math.min(78, Math.max(54, Math.floor(effectiveHeight * 0.21)))
    : 0;

  const hasResidualSubBand = Boolean(
    !hasSplitLowerPane && residualSeries && residualSeries.points.length >= 2
  );
  const residualBandH = hasResidualSubBand
    ? Math.min(82, Math.max(54, Math.floor(effectiveHeight * 0.17)))
    : 0;

  const hasRightMarginLabels = useMemo(
    () => series.some((s) => Boolean(s.rightMarginLabel) && s.points.length > 0),
    [series]
  );

  const spectrumBarH = visibleSpectrumBar ? 8 : 0;
  const margin = {
    top: 24,
    right: hasRightMarginLabels ? 116 : 24,
    bottom: visibleSpectrumBar ? 62 : 52,
    left: 68,
  };
  const plotW = Math.max(120, svgWidth - margin.left - margin.right);
  const totalPlotH = Math.max(120, effectiveHeight - margin.top - margin.bottom);
  const availableMainH = Math.max(84, totalPlotH - residualBandH - stickBandH);
  const splitGap = hasSplitLowerPane ? 10 : 0;
  const splitLowerH = hasSplitLowerPane ? Math.max(76, Math.floor((availableMainH - splitGap) * 0.48)) : 0;
  const plotH = hasSplitLowerPane
    ? Math.max(84, availableMainH - splitGap - splitLowerH)
    : availableMainH;
  const splitLowerTop = margin.top + plotH + splitGap;
  const splitLowerBottom = splitLowerTop + splitLowerH;
  const residualTop = hasSplitLowerPane ? splitLowerBottom : margin.top + plotH;
  const residualBottom = residualTop + residualBandH;
  const stickTop = residualBottom;
  const stickBottom = margin.top + totalPlotH;

  // Symmetric Y-domain for dedicated residual sub-axis
  const residualDomain = useMemo(() => {
    if (!hasResidualSubBand || !residualSeries) return { maxAbs: 1 };
    let maxAbs = 0;
    for (const pt of residualSeries.points) {
      if (Number.isFinite(pt.y)) {
        const a = Math.abs(pt.y);
        if (a > maxAbs) maxAbs = a;
      }
    }
    const raw = maxAbs > 1e-12 ? maxAbs * 1.15 : 1;
    // Snap to a clean nice number for symmetric ticks
    const step = niceStep(raw * 2, 2);
    const niceMax = Math.max(raw, Math.ceil(raw / step) * step);
    return { maxAbs: Number(niceMax.toPrecision(4)) };
  }, [hasResidualSubBand, residualSeries]);

  const mapResidualY = useCallback(
    (y: number) => {
      const pad = 6;
      const innerH = Math.max(12, residualBandH - pad * 2);
      const frac = (y + residualDomain.maxAbs) / (2 * residualDomain.maxAbs || 1);
      return residualBottom - pad - frac * innerH;
    },
    [residualBandH, residualBottom, residualDomain.maxAbs]
  );

  const mapX = useCallback(
    (x: number) => {
      if (xScale === 'log') {
        const logMin = Math.log10(Math.max(1e-6, xDomain[0]));
        const logMax = Math.log10(Math.max(1e-5, xDomain[1]));
        const span = logMax - logMin || 1;
        const frac = (Math.log10(Math.max(1e-6, x)) - logMin) / span;
        return reverseX
          ? margin.left + (1 - frac) * plotW
          : margin.left + frac * plotW;
      }
      const span = xDomain[1] - xDomain[0] || 1;
      const frac = (x - xDomain[0]) / span;
      return reverseX
        ? margin.left + (1 - frac) * plotW
        : margin.left + frac * plotW;
    },
    [xDomain, plotW, margin.left, reverseX, xScale]
  );

  const transformMainY = useCallback(
    (y: number) => {
      if (yScale === 'sqrt') return signedSqrtY(y);
      if (yScale === 'log') return Math.log10(Math.max(autoBounds.logFloor, y));
      return y;
    },
    [yScale, autoBounds.logFloor]
  );

  const inverseTransformMainY = useCallback(
    (ty: number) => {
      if (yScale === 'sqrt') return inverseSignedSqrtY(ty);
      if (yScale === 'log') return Math.pow(10, ty);
      return ty;
    },
    [yScale]
  );

  const mapY = useCallback(
    (y: number) => {
      const t0 = transformMainY(yDomain[0]);
      const t1 = transformMainY(yDomain[1]);
      const span = t1 - t0 || 1;
      return margin.top + plotH - ((transformMainY(y) - t0) / span) * plotH;
    },
    [yDomain, plotH, margin.top, transformMainY]
  );

  const mapSplitY = useCallback(
    (y: number) => {
      const tr = (v: number) => {
        if (splitYScale === 'sqrt') return signedSqrtY(v);
        if (splitYScale === 'log') return Math.log10(Math.max(splitLowerBounds.logFloor, v));
        return v;
      };
      const t0 = tr(splitLowerBounds.yDom[0]);
      const t1 = tr(splitLowerBounds.yDom[1]);
      const span = t1 - t0 || 1;
      return splitLowerTop + splitLowerH - ((tr(y) - t0) / span) * splitLowerH;
    },
    [splitLowerBounds, splitLowerTop, splitLowerH, splitYScale]
  );

  const unmapX = useCallback(
    (px: number) => {
      const frac = (px - margin.left) / plotW;
      if (xScale === 'log') {
        const logMin = Math.log10(Math.max(1e-6, xDomain[0]));
        const logMax = Math.log10(Math.max(1e-5, xDomain[1]));
        const span = logMax - logMin || 1;
        const logVal = reverseX ? logMax - frac * span : logMin + frac * span;
        return Math.pow(10, logVal);
      }
      const span = xDomain[1] - xDomain[0] || 1;
      return reverseX
        ? xDomain[1] - frac * span
        : xDomain[0] + frac * span;
    },
    [xDomain, plotW, margin.left, reverseX, xScale]
  );

  const unmapY = useCallback(
    (py: number) => {
      const t0 = transformMainY(yDomain[0]);
      const t1 = transformMainY(yDomain[1]);
      const span = t1 - t0 || 1;
      const tVal = t0 + ((margin.top + plotH - py) / plotH) * span;
      return inverseTransformMainY(tVal);
    },
    [yDomain, plotH, margin.top, transformMainY, inverseTransformMainY]
  );

  // Display-only LTTB downsampling for large datasets (> 2,500 pts).
  // Raw points remain untouched for mathematical fits, auto-bounds, hover snap, and CSV export.
  const displaySeriesInfo = useMemo(() => {
    let isDownsampled = false;
    let maxRawPoints = 0;
    const mapped = series.map((s) => {
      if (
        s.type !== 'sticks' &&
        s.type !== 'scatter' &&
        s.points.length > DEFAULT_LTTB_THRESHOLD
      ) {
        isDownsampled = true;
        if (s.points.length > maxRawPoints) maxRawPoints = s.points.length;
        return {
          ...s,
          points: downsampleLTTB(s.points, DEFAULT_LTTB_THRESHOLD),
        };
      }
      return s;
    });
    return { series: mapped, isDownsampled, maxRawPoints };
  }, [series]);

  const displayResidualPoints = useMemo(() => {
    if (!residualSeries) return [];
    if (residualSeries.points.length > DEFAULT_LTTB_THRESHOLD) {
      return downsampleLTTB(residualSeries.points, DEFAULT_LTTB_THRESHOLD);
    }
    return residualSeries.points;
  }, [residualSeries]);

  const effectiveSubtitle = useMemo(() => {
    if (!displaySeriesInfo.isDownsampled) return subtitle;
    const tag = `${displaySeriesInfo.maxRawPoints.toLocaleString()} pts · display LTTB`;
    return subtitle ? `${subtitle} · ${tag}` : tag;
  }, [subtitle, displaySeriesInfo.isDownsampled, displaySeriesInfo.maxRawPoints]);

  // Cached primary series & monotonicity for O(log N) hover snapping
  const primaryHoverLookup = useMemo(() => {
    const primary = series.find((s) => s.type !== 'sticks' && s.points.length > 0);
    if (!primary) return null;
    return {
      series: primary,
      monotonicity: detectXMonotonicity(primary.points),
    };
  }, [series]);

  // Visually left-to-right ordered points from primary series for keyboard stepping
  const primaryPointsVisual = useMemo(() => {
    const primary = displaySeriesInfo.series.find((s) => s.type !== 'sticks' && s.points.length > 0);
    if (!primary) return [];
    const valid = primary.points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    return [...valid].sort((a, b) => (reverseX ? b.x - a.x : a.x - b.x));
  }, [displaySeriesInfo.series, reverseX]);

  // Visually left-to-right ordered snap peaks for Shift+Arrow jumping
  const snapPeaksVisual = useMemo(() => {
    const valid = snapPeaks.filter((p) => Number.isFinite(p.x) && Boolean(p.label));
    return [...valid].sort((a, b) => (reverseX ? b.x - a.x : a.x - b.x));
  }, [snapPeaks, reverseX]);

  // Keep keyboard cursor index valid if dataset changes
  useEffect(() => {
    if (keyboardCursorIdx !== null && keyboardCursorIdx >= primaryPointsVisual.length) {
      setKeyboardCursorIdx(primaryPointsVisual.length > 0 ? primaryPointsVisual.length - 1 : null);
    }
  }, [keyboardCursorIdx, primaryPointsVisual.length]);

  const findNearestSnapPeakLabel = useCallback(
    (px: number): string | null => {
      if (snapPeaksVisual.length === 0) return null;
      let bestDist = 28; // 28px proximity threshold for rich peak snap readout
      let bestLabel: string | null = null;
      for (const pk of snapPeaksVisual) {
        const pkX = mapX(pk.x);
        if (pkX < margin.left - 4 || pkX > margin.left + plotW + 4) continue;
        const d = Math.abs(pkX - px);
        if (d < bestDist) {
          bestDist = d;
          bestLabel = pk.label;
        }
      }
      return bestLabel;
    },
    [snapPeaksVisual, mapX, margin.left, plotW]
  );

  const handleZoomStep = useCallback(
    (factor: number) => {
      const centerX =
        xScale === 'log'
          ? Math.pow(
              10,
              (Math.log10(Math.max(1e-6, xDomain[0])) + Math.log10(Math.max(1e-5, xDomain[1]))) / 2
            )
          : (xDomain[0] + xDomain[1]) / 2;
      const centerY = (yDomain[0] + yDomain[1]) / 2;
      if (xScale === 'log') {
        const logC = Math.log10(Math.max(1e-6, centerX));
        const log0 = Math.log10(Math.max(1e-6, xDomain[0]));
        const log1 = Math.log10(Math.max(1e-5, xDomain[1]));
        setCustomX([
          Math.pow(10, logC - (logC - log0) * factor),
          Math.pow(10, logC + (log1 - logC) * factor),
        ]);
      } else {
        setCustomX([
          centerX - (centerX - xDomain[0]) * factor,
          centerX + (xDomain[1] - centerX) * factor,
        ]);
      }
      setCustomY([
        centerY - (centerY - yDomain[0]) * factor,
        centerY + (yDomain[1] - centerY) * factor,
      ]);
    },
    [xDomain, yDomain, xScale]
  );

  const xTicks = useMemo(
    () =>
      xScale === 'log'
        ? generateLogTicks(xDomain[0], xDomain[1])
        : generateTicks(xDomain[0], xDomain[1], Math.max(4, Math.floor(plotW / 105))),
    [xDomain, plotW, xScale]
  );
  const yTicks = useMemo(() => {
    const count = Math.max(4, Math.floor(plotH / 56));
    if (yScale === 'sqrt') return generateSqrtTicks(yDomain[0], yDomain[1], count);
    if (yScale === 'log') return generateLogYTicks(yDomain[0], yDomain[1]);
    return generateTicks(yDomain[0], yDomain[1], count);
  }, [yDomain, plotH, yScale]);

  const splitYTicks = useMemo(() => {
    if (!hasSplitLowerPane) return [];
    const count = Math.max(3, Math.floor(splitLowerH / 46));
    const [d0, d1] = splitLowerBounds.yDom;
    if (splitYScale === 'sqrt') return generateSqrtTicks(d0, d1, count);
    if (splitYScale === 'log') return generateLogYTicks(d0, d1);
    return generateTicks(d0, d1, count);
  }, [hasSplitLowerPane, splitLowerH, splitLowerBounds.yDom, splitYScale]);

  const clipId = useMemo(
    () => `plot-clip-${Math.random().toString(36).slice(2, 9)}`,
    []
  );

  // Keyboard stepping handler (ArrowLeft/Right steps points, Shift+Arrow jumps peaks, Home/End, R reset, Escape)
  const handleKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      setCustomX(null);
      setCustomY(null);
      return;
    }

    if (primaryPointsVisual.length === 0) return;

    if (e.key === 'Escape') {
      if (keyboardCursorIdx !== null) {
        e.preventDefault();
        setKeyboardCursorIdx(null);
      }
      return;
    }

    if (e.key === 'Home') {
      e.preventDefault();
      setHoverInfo(null);
      setKeyboardCursorIdx(0);
      return;
    }

    if (e.key === 'End') {
      e.preventDefault();
      setHoverInfo(null);
      setKeyboardCursorIdx(primaryPointsVisual.length - 1);
      return;
    }

    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setHoverInfo(null);
      const dir = e.key === 'ArrowRight' ? 1 : -1;

      if (e.shiftKey && snapPeaksVisual.length > 0) {
        // Jump to next/prev detected peak in visual order
        const currentX =
          keyboardCursorIdx !== null
            ? primaryPointsVisual[keyboardCursorIdx].x
            : hoverInfo?.dataX ?? (dir > 0 ? primaryPointsVisual[0].x : primaryPointsVisual[primaryPointsVisual.length - 1].x);
        const currentVisualPx = mapX(currentX);

        let targetPeak: PlotSnapPeak | null = null;
        if (dir > 0) {
          targetPeak =
            snapPeaksVisual.find((pk) => mapX(pk.x) > currentVisualPx + 1.5) ??
            snapPeaksVisual[0];
        } else {
          for (let i = snapPeaksVisual.length - 1; i >= 0; i--) {
            if (mapX(snapPeaksVisual[i].x) < currentVisualPx - 1.5) {
              targetPeak = snapPeaksVisual[i];
              break;
            }
          }
          if (!targetPeak) targetPeak = snapPeaksVisual[snapPeaksVisual.length - 1];
        }

        if (targetPeak) {
          let bestIdx = 0;
          let bestDiff = Infinity;
          for (let i = 0; i < primaryPointsVisual.length; i++) {
            const diff = Math.abs(primaryPointsVisual[i].x - targetPeak.x);
            if (diff < bestDiff) {
              bestDiff = diff;
              bestIdx = i;
            }
          }
          setKeyboardCursorIdx(bestIdx);
        }
        return;
      }

      // Single-point stepping (visual left-to-right)
      setKeyboardCursorIdx((prev) => {
        if (prev === null) {
          return dir > 0 ? Math.floor(primaryPointsVisual.length / 2) : Math.max(0, Math.floor(primaryPointsVisual.length / 2) - 1);
        }
        return Math.max(0, Math.min(primaryPointsVisual.length - 1, prev + dir));
      });
    }
  };

  // Process pointer coordinates (called inside requestAnimationFrame to prevent main-thread thrash)
  const processPointerCoords = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;

      if (edgeDragRef.current && onRangeSelect) {
        const clampedPx = Math.max(margin.left, Math.min(margin.left + plotW, px));
        const currX = unmapX(clampedPx);
        const fixedVal = edgeDragRef.current.fixedValue;
        const minSpan = Math.max(1e-4, Math.abs(xDomain[1] - xDomain[0]) * 0.01);
        const lo = Math.min(fixedVal, currX);
        const hi = Math.max(fixedVal, currX);
        if (hi - lo >= minSpan) {
          onRangeSelect(
            Number(lo.toFixed(rangeSelectDecimals)),
            Number(hi.toFixed(rangeSelectDecimals))
          );
        }
        return;
      }

      if (rangeDragRef.current && onRangeSelect) {
        const clampedPx = Math.max(margin.left, Math.min(margin.left + plotW, px));
        const currX = unmapX(clampedPx);
        rangeDragRef.current.currentXData = currX;
        const lo = Math.min(rangeDragRef.current.startXData, currX);
        const hi = Math.max(rangeDragRef.current.startXData, currX);
        setDragSelection([lo, hi]);
        const minSpan = Math.max(1e-4, Math.abs(xDomain[1] - xDomain[0]) * 0.015);
        if (hi - lo >= minSpan) {
          onRangeSelect(
            Number(lo.toFixed(rangeSelectDecimals)),
            Number(hi.toFixed(rangeSelectDecimals))
          );
        }
        return;
      }

      if (dragRef.current) {
        const dxPx = clientX - dragRef.current.startClientX;
        const dyPx = clientY - dragRef.current.startClientY;
        const ySpan = dragRef.current.startYDom[1] - dragRef.current.startYDom[0];
        const shiftY = (dyPx / plotH) * ySpan;
        if (xScale === 'log') {
          const log0 = Math.log10(Math.max(1e-6, dragRef.current.startXDom[0]));
          const log1 = Math.log10(Math.max(1e-5, dragRef.current.startXDom[1]));
          const logSpan = log1 - log0;
          const shiftLog = (reverseX ? 1 : -1) * (dxPx / plotW) * logSpan;
          setCustomX([Math.pow(10, log0 + shiftLog), Math.pow(10, log1 + shiftLog)]);
        } else {
          const xSpan = dragRef.current.startXDom[1] - dragRef.current.startXDom[0];
          const shiftX = (reverseX ? 1 : -1) * (dxPx / plotW) * xSpan;
          setCustomX([
            dragRef.current.startXDom[0] + shiftX,
            dragRef.current.startXDom[1] + shiftX,
          ]);
        }
        setCustomY([
          dragRef.current.startYDom[0] + shiftY,
          dragRef.current.startYDom[1] + shiftY,
        ]);
        return;
      }

      if (
        px < margin.left ||
        px > margin.left + plotW ||
        py < margin.top ||
        py > stickBottom
      ) {
        setHoverInfo(null);
        return;
      }

      if (keyboardCursorIdx !== null) {
        setKeyboardCursorIdx(null);
      }

      const dataX = unmapX(px);
      const dataY = unmapY(Math.min(py, margin.top + plotH));

      // Detect hovered reference stick when inside lower stick sub-band
      let hoveredStick: {
        seriesId: string;
        index: number;
        color: string;
        sx: number;
        topY: number;
        twoTheta: number;
        formula: string;
        hkl: string;
        d: number;
        relIntensityPct: number;
      } | null = null;

      if (hasStickSubBand && py >= stickTop - 4 && py <= stickBottom) {
        let bestPxDist = 9; // 9px hit radius around stick
        const maxStickPx = Math.max(18, stickBandH - 22);
        for (const s of stickSeriesList) {
          const scale = s.stickScale ?? 1;
          for (let idx = 0; idx < s.points.length; idx++) {
            const pt = s.points[idx];
            const sx = mapX(pt.x);
            if (sx < margin.left || sx > margin.left + plotW) continue;
            const dist = Math.abs(sx - px);
            if (dist < bestPxDist) {
              bestPxDist = dist;
              const meta = s.stickMeta?.[idx];
              const topY = stickBottom - Math.max(6, pt.y * scale * maxStickPx);
              hoveredStick = {
                seriesId: s.id,
                index: idx,
                color: s.color,
                sx,
                topY,
                twoTheta: pt.x,
                formula: meta?.formula ?? s.label,
                hkl: meta?.hkl ?? s.stickLabels?.[idx] ?? '—',
                d: meta?.d ?? NaN,
                relIntensityPct: meta?.relIntensityPct ?? pt.y * 100,
              };
            }
          }
        }
      }

      // O(log N) nearest point snap on primary raw series
      let snappedY: number | null = null;
      let snappedLabel: string | null = null;
      if (primaryHoverLookup) {
        const nearest = findNearestPointByX(
          primaryHoverLookup.series.points,
          dataX,
          primaryHoverLookup.monotonicity
        );
        if (nearest) {
          snappedY = nearest.y;
          snappedLabel = primaryHoverLookup.series.label;
        }
      }

      const nearestPeakLabel = findNearestSnapPeakLabel(px);

      setHoverInfo({
        svgX: px,
        svgY: py,
        dataX,
        dataY,
        snappedY,
        snappedLabel,
        nearestPeakLabel,
        hoveredStick,
      });
    },
    [
      onRangeSelect,
      margin.left,
      margin.top,
      plotW,
      plotH,
      unmapX,
      unmapY,
      xDomain,
      rangeSelectDecimals,
      xScale,
      reverseX,
      stickBottom,
      keyboardCursorIdx,
      hasStickSubBand,
      stickTop,
      stickBandH,
      stickSeriesList,
      mapX,
      primaryHoverLookup,
      findNearestSnapPeakLabel,
    ]
  );

  // Mouse handlers for crosshair & drag-pan (throttled via requestAnimationFrame)
  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    pendingPointerRef.current = { clientX: e.clientX, clientY: e.clientY };
    if (rafMoveIdRef.current === null) {
      rafMoveIdRef.current = window.requestAnimationFrame(() => {
        rafMoveIdRef.current = null;
        const coords = pendingPointerRef.current;
        if (coords) {
          processPointerCoords(coords.clientX, coords.clientY);
        }
      });
    }
  };

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const interactiveBottom = hasSplitLowerPane ? splitLowerBottom : margin.top + plotH;
    if (
      px < margin.left ||
      px > margin.left + plotW ||
      py < margin.top ||
      py > interactiveBottom
    ) {
      return;
    }
    if (onRangeSelect && (interactionMode === 'select' || e.shiftKey)) {
      e.preventDefault();
      const startXData = unmapX(px);
      rangeDragRef.current = { startXData, currentXData: startXData };
      setDragSelection([startXData, startXData]);
      setHoverInfo(null);
      return;
    }

    dragRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startXDom: [...xDomain] as [number, number],
      startYDom: [...yDomain] as [number, number],
    };
    setIsPanning(true);
  };

  const handleMouseUp = () => {
    if (edgeDragRef.current) {
      edgeDragRef.current = null;
      setActiveDragEdge(null);
    }
    if (rangeDragRef.current && onRangeSelect) {
      const lo = Math.min(rangeDragRef.current.startXData, rangeDragRef.current.currentXData);
      const hi = Math.max(rangeDragRef.current.startXData, rangeDragRef.current.currentXData);
      const minSpan = Math.max(1e-4, Math.abs(xDomain[1] - xDomain[0]) * 0.015);
      if (hi - lo >= minSpan) {
        onRangeSelect(
          Number(lo.toFixed(rangeSelectDecimals)),
          Number(hi.toFixed(rangeSelectDecimals))
        );
      }
      rangeDragRef.current = null;
      setDragSelection(null);
    }
    dragRef.current = null;
    setIsPanning(false);
  };

  const handleNativeWheel = (e: WheelEvent) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const interactiveBottom = hasSplitLowerPane ? splitLowerBottom : margin.top + plotH;
    if (
      px < margin.left ||
      px > margin.left + plotW ||
      py < margin.top ||
      py > interactiveBottom
    ) {
      return;
    }
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.12 : 0.89;
    const cursorX = unmapX(px);
    if (xScale === 'log') {
      const logC = Math.log10(Math.max(1e-6, cursorX));
      const log0 = Math.log10(Math.max(1e-6, xDomain[0]));
      const log1 = Math.log10(Math.max(1e-5, xDomain[1]));
      setCustomX([
        Math.pow(10, logC - (logC - log0) * factor),
        Math.pow(10, logC + (log1 - logC) * factor),
      ]);
    } else {
      setCustomX([
        cursorX - (cursorX - xDomain[0]) * factor,
        cursorX + (xDomain[1] - cursorX) * factor,
      ]);
    }
    // Keep Y-zoom on upper pane (or linear Y); in split lower pane keep Y auto-scaled while zooming synchronized X
    if (py <= margin.top + plotH && yScale === 'linear') {
      const cursorY = unmapY(py);
      setCustomY([
        cursorY - (cursorY - yDomain[0]) * factor,
        cursorY + (yDomain[1] - cursorY) * factor,
      ]);
    }
  };

  const wheelHandlerRef = useRef(handleNativeWheel);
  wheelHandlerRef.current = handleNativeWheel;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const listener = (e: WheelEvent) => wheelHandlerRef.current(e);
    svg.addEventListener('wheel', listener, { passive: false });
    return () => {
      svg.removeEventListener('wheel', listener);
    };
  }, []);

  const legendItems = useMemo(() => {
    const main = series.filter((s) => s.showInLegend !== false && s.points.length > 0);
    if (hasSplitLowerPane && splitLowerPane) {
      const lower = splitLowerPane.series.filter((s) => s.showInLegend !== false && s.points.length > 0);
      return [...main, ...lower];
    }
    return main;
  }, [series, hasSplitLowerPane, splitLowerPane]);

  const exportLegendItems = useMemo<LegendExportEntry[]>(() => {
    const entries: LegendExportEntry[] = legendItems.map((s) => ({
      label: s.label,
      color: s.color,
      type: s.type,
      dashed: s.dashed,
      hollowMarkers: s.hollowMarkers,
      markerRing: s.markerRing,
      strokeWidth: s.strokeWidth,
      opacity: s.opacity,
    }));
    for (const tog of legendToggleSeries) {
      if (tog.visible) {
        entries.push({
          label: tog.label,
          color: tog.color,
          type: 'sticks',
        });
      }
    }
    if (hasResidualSubBand && residualSeries) {
      entries.push({
        label: residualSeries.label ?? 'Residual (I_obs − I_fit)',
        color: residualSeries.color ?? '#575753',
        type: 'line',
        strokeWidth: 1.15,
      });
    }
    return entries;
  }, [legendItems, legendToggleSeries, hasResidualSubBand, residualSeries]);

  const buildStandaloneSvg = useCallback(
    (options?: PlotExportOptions): { svg: string; width: number; height: number } | null => {
      const svg = svgRef.current;
      if (!svg) return null;
      return buildPublicationSvg(svg, {
        width: svgWidth,
        height: effectiveHeight,
        title,
        subtitle: effectiveSubtitle,
        legendItems: exportLegendItems,
        options,
      });
    },
    [svgWidth, effectiveHeight, title, effectiveSubtitle, exportLegendItems]
  );

  // Build SVG polyline path string
  const buildPath = useCallback(
    (pts: Point2D[], yMapper: (y: number) => number = mapY) => {
      let d = '';
      let started = false;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
          started = false;
          continue;
        }
        const sx = mapX(p.x);
        const sy = yMapper(p.y);
        d += `${started ? 'L' : 'M'}${sx.toFixed(2)},${sy.toFixed(2)}`;
        started = true;
      }
      return d;
    },
    [mapX, mapY]
  );

  // Memoized SVG paths per series so crosshair hover never rebuilds large path strings
  const seriesPaths = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of displaySeriesInfo.series) {
      if (s.points.length === 0 || s.type === 'sticks') continue;
      const showLine = !s.type || s.type === 'line' || s.type === 'line-scatter';
      if (showLine) {
        map.set(s.id, buildPath(s.points, mapY));
      }
    }
    return map;
  }, [displaySeriesInfo.series, buildPath, mapY]);

  // Split lower pane display series, paths, and negative-lobe fills
  const splitDisplaySeries = useMemo(() => {
    if (!hasSplitLowerPane || !splitLowerPane) return [];
    return splitLowerPane.series.map((s) =>
      s.type !== 'sticks' && s.type !== 'scatter' && s.points.length > DEFAULT_LTTB_THRESHOLD
        ? { ...s, points: downsampleLTTB(s.points, DEFAULT_LTTB_THRESHOLD) }
        : s
    );
  }, [hasSplitLowerPane, splitLowerPane]);

  const splitSeriesPaths = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of splitDisplaySeries) {
      if (s.points.length === 0 || s.type === 'sticks') continue;
      map.set(s.id, buildPath(s.points, mapSplitY));
    }
    return map;
  }, [splitDisplaySeries, buildPath, mapSplitY]);

  const splitNegativeFillPaths = useMemo(() => {
    const map = new Map<string, string>();
    if (!hasSplitLowerPane || splitYScale === 'log') return map;
    const yZeroPx = mapSplitY(0);
    for (const s of splitDisplaySeries) {
      if (!s.negativeFill || s.points.length < 2 || s.type === 'sticks') continue;
      let d = '';
      let inNeg = false;
      let lastValidNegX: number | null = null;
      let prev: Point2D | null = null;
      const closeRunAtX = (xVal: number) => {
        d += `L${mapX(xVal).toFixed(2)},${yZeroPx.toFixed(2)}Z`;
        inNeg = false;
        lastValidNegX = null;
      };
      for (let i = 0; i < s.points.length; i++) {
        const pt = s.points[i];
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
          if (inNeg && lastValidNegX !== null) closeRunAtX(lastValidNegX);
          prev = null;
          continue;
        }
        if (pt.y < 0) {
          if (!inNeg) {
            let startX = pt.x;
            if (prev && prev.y >= 0 && prev.y - pt.y > 1e-12) {
              const t = prev.y / (prev.y - pt.y);
              startX = prev.x + t * (pt.x - prev.x);
            }
            d += `M${mapX(startX).toFixed(2)},${yZeroPx.toFixed(2)}L${mapX(pt.x).toFixed(2)},${mapSplitY(pt.y).toFixed(2)}`;
            inNeg = true;
          } else {
            d += `L${mapX(pt.x).toFixed(2)},${mapSplitY(pt.y).toFixed(2)}`;
          }
          lastValidNegX = pt.x;
        } else if (inNeg) {
          let endX = pt.x;
          if (prev && prev.y < 0 && pt.y - prev.y > 1e-12) {
            const t = -prev.y / (pt.y - prev.y);
            endX = prev.x + t * (pt.x - prev.x);
          }
          closeRunAtX(endX);
        }
        prev = pt;
      }
      if (inNeg && lastValidNegX !== null) closeRunAtX(lastValidNegX);
      if (d) map.set(s.id, d);
    }
    return map;
  }, [hasSplitLowerPane, splitYScale, splitDisplaySeries, mapX, mapSplitY]);

  // Right-margin Waterfall labels positioned cleanly at each trace's right-most baseline with collision avoidance
  const rightMarginLabelItems = useMemo(() => {
    if (!hasRightMarginLabels) return [];
    const items: Array<{ id: string; label: string; color: string; yPx: number }> = [];
    for (const s of displaySeriesInfo.series) {
      if (!s.rightMarginLabel || s.points.length === 0) continue;
      // Pick the visually right-most point inside the active xDomain (or fallback to last point)
      let bestPt: Point2D | null = null;
      let bestPx = -Infinity;
      for (const pt of s.points) {
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
        const px = mapX(pt.x);
        if (px >= margin.left - 2 && px <= margin.left + plotW + 2 && px > bestPx) {
          bestPx = px;
          bestPt = pt;
        }
      }
      if (!bestPt) bestPt = s.points[s.points.length - 1];
      const rawY = mapY(bestPt.y);
      const clampedY = Math.max(margin.top + 10, Math.min(margin.top + plotH - 6, rawY));
      items.push({
        id: s.id,
        label: s.rightMarginLabel.slice(0, 15),
        color: s.color,
        yPx: clampedY,
      });
    }
    // Sort bottom-to-top and nudge upward if overlapping within 12px
    items.sort((a, b) => b.yPx - a.yPx);
    for (let i = 1; i < items.length; i++) {
      if (items[i - 1].yPx - items[i].yPx < 12.5) {
        items[i].yPx = Math.max(margin.top + 9, items[i - 1].yPx - 12.5);
      }
    }
    return items;
  }, [hasRightMarginLabels, displaySeriesInfo.series, mapX, mapY, margin.left, margin.top, plotW, plotH]);

  // Memoized negative-excursion fill polygons (between y = 0 baseline and curve where y < 0)
  const negativeFillPaths = useMemo(() => {
    const map = new Map<string, string>();
    const yZeroPx = mapY(0);
    for (const s of displaySeriesInfo.series) {
      if (!s.negativeFill || s.points.length < 2 || s.type === 'sticks') continue;
      let d = '';
      let inNeg = false;
      let lastValidNegX: number | null = null;
      let prev: Point2D | null = null;

      const closeRunAtX = (xVal: number) => {
        d += `L${mapX(xVal).toFixed(2)},${yZeroPx.toFixed(2)}Z`;
        inNeg = false;
        lastValidNegX = null;
      };

      for (let i = 0; i < s.points.length; i++) {
        const pt = s.points[i];
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
          if (inNeg && lastValidNegX !== null) {
            closeRunAtX(lastValidNegX);
          }
          prev = null;
          continue;
        }

        if (pt.y < 0) {
          if (!inNeg) {
            let startX = pt.x;
            if (prev && prev.y >= 0 && prev.y - pt.y > 1e-12) {
              const t = prev.y / (prev.y - pt.y);
              startX = prev.x + t * (pt.x - prev.x);
            }
            d += `M${mapX(startX).toFixed(2)},${yZeroPx.toFixed(2)}L${mapX(pt.x).toFixed(2)},${mapY(pt.y).toFixed(2)}`;
            inNeg = true;
          } else {
            d += `L${mapX(pt.x).toFixed(2)},${mapY(pt.y).toFixed(2)}`;
          }
          lastValidNegX = pt.x;
        } else if (inNeg) {
          let endX = pt.x;
          if (prev && prev.y < 0 && pt.y - prev.y > 1e-12) {
            const t = -prev.y / (pt.y - prev.y);
            endX = prev.x + t * (pt.x - prev.x);
          }
          closeRunAtX(endX);
        }
        prev = pt;
      }

      if (inNeg && lastValidNegX !== null) {
        closeRunAtX(lastValidNegX);
      }

      if (d) {
        map.set(s.id, d);
      }
    }
    return map;
  }, [displaySeriesInfo.series, mapX, mapY]);

  const residualPath = useMemo(() => {
    if (!hasResidualSubBand || displayResidualPoints.length === 0) return '';
    return buildPath(displayResidualPoints, mapResidualY);
  }, [hasResidualSubBand, displayResidualPoints, buildPath, mapResidualY]);

  // Dynamic screen-reader summary of chart data, ranges, peaks, and keyboard controls
  const accessibleSummaryId = `${clipId}-sr-summary`;
  const accessibleSummaryText = useMemo(() => {
    const activeSeriesDesc = series
      .filter((s) => s.points.length > 0)
      .slice(0, 6)
      .map((s) => `${s.label} (${s.points.length.toLocaleString()} points)`)
      .join(', ');
    const peakSummary =
      annotations.length > 0
        ? ` Annotated features: ${annotations
            .slice(0, 6)
            .map((a) => a.label)
            .join(', ')}.`
        : '';
    const downsampleNote = displaySeriesInfo.isDownsampled
      ? ` Display trace downsampled with LTTB to ${DEFAULT_LTTB_THRESHOLD.toLocaleString()} points while preserving full raw data for analysis.`
      : '';
    return `${title}. ${yLabel} versus ${xLabel}. X range ${xDomain[0].toFixed(
      xTickDecimals
    )} to ${xDomain[1].toFixed(xTickDecimals)}; Y range ${yDomain[0].toFixed(
      yTickDecimals
    )} to ${yDomain[1].toFixed(yTickDecimals)}. Series: ${
      activeSeriesDesc || 'none'
    }.${peakSummary}${downsampleNote} Press Left or Right arrow keys to step data points, Shift plus Arrow to jump peaks, or R to reset zoom.`;
  }, [
    title,
    yLabel,
    xLabel,
    xDomain,
    yDomain,
    xTickDecimals,
    yTickDecimals,
    series,
    annotations,
    displaySeriesInfo.isDownsampled,
  ]);

  const updateManualBound = (
    axis: 'x' | 'y',
    idx: 0 | 1,
    raw: string
  ) => {
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    if (axis === 'x') {
      const next: [number, number] = [...xDomain] as [number, number];
      next[idx] = val;
      if (next[0] < next[1]) setCustomX(next);
    } else {
      const next: [number, number] = [...yDomain] as [number, number];
      next[idx] = val;
      if (next[0] < next[1]) setCustomY(next);
    }
  };

  // Precompute unified collision-free layout for shaded brackets, window badge, guides, annotations & sticks
  const annotationLayouts = useMemo(() => {
    const plotBounds = {
      left: margin.left,
      right: margin.left + plotW,
      top: margin.top,
      bottom: margin.top + plotH,
    };

    const topBracketBands = shadedBands.filter((b) => b.style === 'top-bracket' && b.max > b.min);
    const fullShadedBands = shadedBands.filter((b) => b.style !== 'top-bracket' && b.max > b.min);

    const topBracketLayout = layoutTopBracketBands(
      topBracketBands.map((b) => ({
        id: b.id,
        x0: mapX(b.min),
        x1: mapX(b.max),
        label: b.label,
        color: b.color ?? '#0F766E',
      })),
      { plotLeft: plotBounds.left, plotRight: plotBounds.right, plotTop: plotBounds.top }
    );

    const hasHl = Boolean(highlightRange && highlightRange.max > highlightRange.min);
    let hlMinPx = 0;
    let hlMaxPx = 0;
    let hlRectX = 0;
    let hlRectW = 0;
    let hlVisible = false;
    let windowBadge: ReturnType<typeof layoutWindowBadge> | null = null;

    const visibleGuideXs = guideLines
      .filter((gl) => gl.axis === 'x')
      .map((gl) => mapX(gl.value))
      .filter((gx) => gx >= plotBounds.left && gx <= plotBounds.right);

    if (hasHl && highlightRange) {
      hlMinPx = mapX(highlightRange.min);
      hlMaxPx = mapX(highlightRange.max);
      hlRectX = Math.min(hlMinPx, hlMaxPx);
      hlRectW = Math.max(0, Math.abs(hlMaxPx - hlMinPx));
      hlVisible = hlRectX + hlRectW >= plotBounds.left && hlRectX <= plotBounds.right;

      if (highlightRange.label && hlVisible) {
        const overlapsFullBand = fullShadedBands.some(
          (b) => b.max > highlightRange.min && b.min < highlightRange.max
        );
        windowBadge = layoutWindowBadge({
          label: highlightRange.label,
          rectX: hlRectX,
          rectW: hlRectW,
          plotLeft: plotBounds.left,
          plotRight: plotBounds.right,
          plotTop: plotBounds.top,
          hasTopBracketBand: topBracketBands.length > 0 || overlapsFullBand,
          guideXs: visibleGuideXs,
        });
      }
    }

    const occupiedInsidePlot: Rect2D[] = [...topBracketLayout.occupied];
    if (windowBadge && !windowBadge.anchoredAboveSpine) {
      occupiedInsidePlot.push(windowBadge.rect);
    }

    // Reserve full-shaded band label rectangles if any non-bracket shaded bands exist
    const placedFullBands = fullShadedBands.map((band, bandIdx) => {
      const xA = mapX(band.min);
      const xB = mapX(band.max);
      const rectX = Math.min(xA, xB);
      const rectW = Math.max(0, Math.abs(xB - xA));
      const fill = band.color ?? '#0F766E';
      const bandCenterX = rectX + rectW / 2;
      const labelY = margin.top + 14 + (bandIdx % 2) * 14;
      const w = Math.ceil(band.label.length * 5.8 + 8);
      occupiedInsidePlot.push({
        x: bandCenterX - w / 2,
        y: labelY - 10,
        width: w,
        height: 13,
      });
      return { band, rectX, rectW, fill, bandCenterX, labelY };
    });

    const verticalGuides = layoutVerticalGuideLabels(
      guideLines
        .map((gl, idx) => ({ gl, idx }))
        .filter(({ gl }) => gl.axis === 'x' && Boolean(gl.label))
        .map(({ gl, idx }) => ({
          id: `guide-x-${idx}`,
          px: mapX(gl.value),
          label: gl.label ?? '',
          color: gl.color ?? '#94A3B8',
        })),
      plotBounds,
      occupiedInsidePlot,
      10,
      Math.max(14, topBracketLayout.totalBandHeight + 12)
    );

    const verticalGuideById = new Map(verticalGuides.placed.map((p) => [p.id, p]));

    const placedAnnotations = layoutPointAnnotations(
      annotations
        .map((ann, idx) => ({
          id: `ann-${idx}`,
          anchorX: mapX(ann.x),
          anchorY: mapY(ann.y),
          label: ann.label,
          color: ann.color ?? '#C81E1E',
          priority: annotations.length - idx,
          preferredPlacement: ann.placement ?? 'auto',
        }))
        .filter(
          (a) =>
            a.anchorX >= plotBounds.left - 2 &&
            a.anchorX <= plotBounds.right + 2 &&
            a.anchorY >= plotBounds.top - 2 &&
            a.anchorY <= plotBounds.bottom + 2
        ),
      plotBounds,
      verticalGuides.occupied,
      10.5
    );

    // Collision-free staggered stick labels inside the lower Ref. band
    const stickLabelsByKey = new Map<string, PlacedStickLabel>();
    if (hasStickSubBand) {
      const maxStickPx = Math.max(18, stickBandH - 22);
      const stickCandidates: Array<{
        id: string;
        seriesId: string;
        seriesOrder: number;
        index: number;
        anchorX: number;
        stickTopY: number;
        label: string;
        intensity: number;
      }> = [];

      stickSeriesList.forEach((s, sOrder) => {
        const scale = s.stickScale ?? 1;
        s.points.forEach((pt, idx) => {
          const lbl = s.stickLabels?.[idx];
          if (!lbl || pt.y < 0.08) return;
          const sx = mapX(pt.x);
          if (sx < plotBounds.left + 8 || sx > plotBounds.right - 8) return;
          const topY = stickBottom - Math.max(5, pt.y * scale * maxStickPx);
          stickCandidates.push({
            id: `${s.id}::${idx}`,
            seriesId: s.id,
            seriesOrder: sOrder,
            index: idx,
            anchorX: sx,
            stickTopY: topY,
            label: lbl,
            intensity: pt.y,
          });
        });
      });

      const placedSticks = layoutStickLabels(stickCandidates, {
        plotLeft: plotBounds.left,
        plotRight: plotBounds.right,
        bandTop: stickTop + 2,
        bandBottom: stickBottom - 2,
        fontSize: 8.5,
        maxTiers: 3,
      });

      for (const ps of placedSticks) {
        stickLabelsByKey.set(ps.id, ps);
      }
    }

    return {
      topBracketLayout,
      placedFullBands,
      hasHl,
      hlMinPx,
      hlMaxPx,
      hlRectX,
      hlRectW,
      hlVisible,
      windowBadge,
      verticalGuideById,
      placedAnnotations,
      stickLabelsByKey,
    };
  }, [
    shadedBands,
    highlightRange,
    guideLines,
    annotations,
    hasStickSubBand,
    stickSeriesList,
    stickBandH,
    stickTop,
    stickBottom,
    margin.left,
    margin.top,
    plotW,
    plotH,
    mapX,
    mapY,
  ]);

  // Unified active crosshair (either live hover or keyboard-stepped cursor)
  const activeCrosshair = useMemo(() => {
    if (hoverInfo && !isPanning) {
      return { ...hoverInfo, isKeyboard: false };
    }
    if (keyboardCursorIdx !== null && primaryPointsVisual[keyboardCursorIdx]) {
      const pt = primaryPointsVisual[keyboardCursorIdx];
      const sx = mapX(pt.x);
      const sy = mapY(pt.y);
      if (sx < margin.left - 2 || sx > margin.left + plotW + 2) return null;
      return {
        svgX: sx,
        svgY: Math.max(margin.top, Math.min(margin.top + plotH, sy)),
        dataX: pt.x,
        dataY: pt.y,
        snappedY: pt.y,
        snappedLabel: null,
        nearestPeakLabel: findNearestSnapPeakLabel(sx),
        hoveredStick: null,
        isKeyboard: true,
      };
    }
    return null;
  }, [
    hoverInfo,
    isPanning,
    keyboardCursorIdx,
    primaryPointsVisual,
    mapX,
    mapY,
    margin.left,
    margin.top,
    plotW,
    plotH,
    findNearestSnapPeakLabel,
  ]);

  const minEdgeActive = hoveredEdge === 'min' || activeDragEdge === 'min';
  const maxEdgeActive = hoveredEdge === 'max' || activeDragEdge === 'max';
  const hlColor = highlightRange?.color ?? '#1E3A5F';

  return (
    <section
      className={
        fillHeight
          ? frameless
            ? 'flex-1 min-h-0 flex flex-col bg-[var(--bg-canvas)] overflow-hidden'
            : 'flex-1 min-h-0 flex flex-col bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] overflow-hidden'
          : frameless
          ? 'bg-[var(--bg-canvas)] overflow-hidden shrink-0'
          : 'bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] overflow-hidden shrink-0'
      }
      data-testid={testId}
    >
      {/* Unified Plot Frame Toolbar */}
      <PlotFrame
        title={title}
        subtitle={effectiveSubtitle}
        frameless={frameless}
        hasRangeSelect={Boolean(onRangeSelect)}
        interactionMode={interactionMode}
        onInteractionModeChange={setInteractionMode}
        rangeSelectLabel={rangeSelectLabel}
        showRangeControls={showRangeControls}
        onToggleRangeControls={() => setShowRangeControls((v) => !v)}
        isModifiedView={isModifiedView}
        onResetView={() => {
          setCustomX(null);
          setCustomY(null);
        }}
        onZoomIn={() => handleZoomStep(0.78)}
        onZoomOut={() => handleZoomStep(1.28)}
        svgFilename={svgFilename}
        getSvgString={buildStandaloneSvg}
        csvExport={csvExport}
        headerRight={headerRight}
      />

      {/* Optional Axis Range Controls */}
      {showRangeControls && (
        <div className="mx-4 mt-1.5 mb-1 px-3 py-1.5 bg-[var(--bg-inspector)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs shrink-0">
          <div className="flex items-center gap-1.5">
            <label className="text-[var(--ink-secondary)] text-[11px] font-medium">X min</label>
            <input
              type="number"
              step="any"
              aria-label={`${title} X min`}
              value={Number(xDomain[0].toFixed(4))}
              onChange={(e) => updateManualBound('x', 0, e.target.value)}
              className="w-20 h-6 px-1.5 font-mono tabular-nums text-xs bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
            />
            <label className="text-[var(--ink-secondary)] text-[11px] font-medium ml-1">X max</label>
            <input
              type="number"
              step="any"
              aria-label={`${title} X max`}
              value={Number(xDomain[1].toFixed(4))}
              onChange={(e) => updateManualBound('x', 1, e.target.value)}
              className="w-20 h-6 px-1.5 font-mono tabular-nums text-xs bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <label className="text-[var(--ink-secondary)] text-[11px] font-medium">Y min</label>
            <input
              type="number"
              step="any"
              aria-label={`${title} Y min`}
              value={Number(yDomain[0].toFixed(4))}
              onChange={(e) => updateManualBound('y', 0, e.target.value)}
              className="w-20 h-6 px-1.5 font-mono tabular-nums text-xs bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
            />
            <label className="text-[var(--ink-secondary)] text-[11px] font-medium ml-1">Y max</label>
            <input
              type="number"
              step="any"
              aria-label={`${title} Y max`}
              value={Number(yDomain[1].toFixed(4))}
              onChange={(e) => updateManualBound('y', 1, e.target.value)}
              className="w-20 h-6 px-1.5 font-mono tabular-nums text-xs bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setCustomX(null);
              setCustomY(null);
            }}
            className="text-[var(--ink-primary)] hover:underline text-[11px] font-medium ml-auto"
          >
            Auto-fit axes
          </button>
        </div>
      )}

      {/* Minimal Inline Legend + Optional Clickable Per-Phase Visibility Toggles */}
      {(legendItems.length > 0 || legendToggleSeries.length > 0) && (
        <div className="px-4 pt-1.5 pb-0.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] text-[var(--ink-secondary)] shrink-0">
          {legendItems.map((item) => (
            <div key={item.id} className="inline-flex items-center gap-1.5">
              {item.type === 'scatter' ? (
                <span
                  className="inline-block w-2 h-2 rounded-full"
                  style={{
                    backgroundColor: item.hollowMarkers ? '#FFFFFF' : item.color,
                    border: `1.5px solid ${item.color}`,
                    boxShadow: item.markerRing ? `0 0 0 1px #FFFFFF, 0 0 0 2px ${item.color}` : undefined,
                  }}
                />
              ) : item.type === 'line-scatter' ? (
                <span className="relative inline-flex items-center justify-center w-4 h-3">
                  <span
                    className="block w-full h-0"
                    style={{
                      borderTop: `${item.strokeWidth ?? 1.65}px ${
                        item.dashed ? 'dashed' : 'solid'
                      } ${item.color}`,
                      opacity: item.opacity ?? 1,
                    }}
                  />
                  <span
                    className="absolute w-1.5 h-1.5 rounded-full"
                    style={{
                      backgroundColor: item.hollowMarkers ? '#FFFFFF' : item.color,
                      border: `1.5px solid ${item.color}`,
                    }}
                  />
                </span>
              ) : item.type === 'sticks' ? (
                <span
                  className="inline-block w-2 h-2.5 border-l-2"
                  style={{ borderColor: item.color }}
                />
              ) : (
                <span
                  className="inline-block w-3.5 h-0"
                  style={{
                    borderTop: `${item.strokeWidth ?? 1.75}px ${
                      item.dashed ? 'dashed' : 'solid'
                    } ${item.color}`,
                    opacity: item.opacity ?? 1,
                  }}
                />
              )}
              <span className="text-[var(--ink-primary)] font-medium">{item.label}</span>
            </div>
          ))}

          {legendToggleSeries.map((tog) => (
            <button
              key={tog.id}
              type="button"
              onClick={tog.onToggle}
              aria-pressed={tog.visible}
              data-testid={`legend-toggle-${tog.id}`}
              title={tog.visible ? `Hide ${tog.label} reference sticks` : `Show ${tog.label} reference sticks`}
              className={`min-h-[24px] inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-[3px] border text-[11px] transition-colors ${
                tog.visible
                  ? 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-primary)] hover:border-[var(--border-control)]'
                  : 'border-transparent bg-transparent text-[var(--ink-muted)] opacity-55 line-through hover:opacity-80'
              }`}
            >
              <span
                className="inline-block w-1.5 h-2.5 border-l-2 shrink-0"
                style={{ borderColor: tog.color, opacity: tog.visible ? 1 : 0.45 }}
              />
              <span className="font-medium truncate max-w-[180px]">{tog.label}</span>
            </button>
          ))}

          <span className="ml-auto text-[10px] font-mono text-[var(--ink-muted)] hidden md:inline">
            {onRangeSelect
              ? interactionMode === 'select'
                ? 'Drag horizontally to set window · Esc to pan'
                : 'Drag edges · Scroll zoom · ←/→ step (Shift: peaks)'
              : 'Scroll zoom · Drag pan · ←/→ step (Shift: peaks)'}
          </span>
        </div>
      )}

      {/* Main Responsive SVG Canvas */}
      <div
        className={
          fillHeight
            ? 'flex-1 min-h-0 flex flex-col px-2 pb-1 overflow-hidden'
            : 'px-2 pb-2'
        }
      >
        <div
          ref={containerRef}
          className={
            fillHeight
              ? 'relative flex-1 min-h-0 w-full select-none overflow-hidden'
              : 'relative w-full select-none'
          }
        >
        <p id={accessibleSummaryId} className="sr-only">
          {accessibleSummaryText}
        </p>
        <svg
          ref={svgRef}
          tabIndex={0}
          width={svgWidth}
          height={effectiveHeight}
          viewBox={`0 0 ${svgWidth} ${effectiveHeight}`}
          className={`block w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] focus-visible:ring-inset rounded-[2px] ${
            activeDragEdge || hoveredEdge
              ? 'cursor-ew-resize'
              : isPanning
              ? 'cursor-grabbing'
              : onRangeSelect && interactionMode === 'select'
              ? 'cursor-col-resize'
              : 'cursor-crosshair'
          }`}
          onKeyDown={handleKeyDown}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            if (rafMoveIdRef.current !== null) {
              window.cancelAnimationFrame(rafMoveIdRef.current);
              rafMoveIdRef.current = null;
            }
            pendingPointerRef.current = null;
            setHoverInfo(null);
            setHoveredEdge(null);
            handleMouseUp();
          }}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onDoubleClick={() => {
            setCustomX(null);
            setCustomY(null);
          }}
          role="img"
          aria-label={`${title}: ${yLabel} versus ${xLabel}`}
          aria-describedby={accessibleSummaryId}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={margin.left} y={margin.top} width={plotW} height={plotH} />
            </clipPath>
            {hasSplitLowerPane && (
              <clipPath id={`${clipId}-split-lower`}>
                <rect x={margin.left} y={splitLowerTop} width={plotW} height={splitLowerH} />
              </clipPath>
            )}
            {hasResidualSubBand && (
              <clipPath id={`${clipId}-residual`}>
                <rect x={margin.left} y={residualTop} width={plotW} height={residualBandH} />
              </clipPath>
            )}
            {hasStickSubBand && (
              <clipPath id={`${clipId}-sticks`}>
                <rect x={margin.left} y={stickTop} width={plotW} height={stickBandH} />
              </clipPath>
            )}
            {visibleSpectrumBar && (
              <>
                <clipPath id={`${clipId}-visbar`}>
                  <rect x={margin.left} y={stickBottom + 2} width={plotW} height={spectrumBarH} />
                </clipPath>
                <linearGradient id={`${clipId}-visgrad`} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#6D28D9" />
                  <stop offset="16%" stopColor="#2563EB" />
                  <stop offset="30%" stopColor="#06B6D4" />
                  <stop offset="44%" stopColor="#16A34A" />
                  <stop offset="56%" stopColor="#EAB308" />
                  <stop offset="68%" stopColor="#F97316" />
                  <stop offset="82%" stopColor="#DC2626" />
                  <stop offset="100%" stopColor="#7F1D1D" />
                </linearGradient>
              </>
            )}
          </defs>

          {/* Plot interior background */}
          <rect
            data-plot-bg="true"
            x={margin.left}
            y={margin.top}
            width={plotW}
            height={plotH}
            fill="#FFFFFF"
          />

          {/* Optional synchronized lower split-stack pane background */}
          {hasSplitLowerPane && (
            <rect
              data-plot-bg="true"
              x={margin.left}
              y={splitLowerTop}
              width={plotW}
              height={splitLowerH}
              fill="#FFFFFF"
            />
          )}

          {/* Optional dedicated residual sub-axis background */}
          {hasResidualSubBand && (
            <rect
              data-plot-bg="true"
              x={margin.left}
              y={residualTop}
              width={plotW}
              height={residualBandH}
              fill="#FAFAF8"
            />
          )}

          {/* Optional dedicated lower stick sub-band background */}
          {hasStickSubBand && (
            <rect
              data-plot-bg="true"
              x={margin.left}
              y={stickTop}
              width={plotW}
              height={stickBandH}
              fill="#FAFAF8"
            />
          )}

          {/* Ultra-faint archival gridlines */}
          <g stroke="#EFEFEC" strokeWidth="1">
            {xTicks.map((t) => {
              const px = mapX(t);
              if (px < margin.left - 0.5 || px > margin.left + plotW + 0.5) return null;
              return (
                <line
                  key={`gx-${t}`}
                  x1={px}
                  y1={margin.top}
                  x2={px}
                  y2={stickBottom}
                />
              );
            })}
            {yTicks.map((t) => {
              const py = mapY(t);
              if (py < margin.top - 0.5 || py > margin.top + plotH + 0.5) return null;
              return (
                <line
                  key={`gy-${t}`}
                  x1={margin.left}
                  y1={py}
                  x2={margin.left + plotW}
                  y2={py}
                />
              );
            })}
          </g>

          {/* Clipped Main Data Area */}
          <g clipPath={`url(#${clipId})`}>
            {/* Architectural top-margin functional-group range brackets (FTIR) */}
            {annotationLayouts.topBracketLayout.placed.map((br) => (
              <g key={`top-bracket-${br.id}`} data-testid={`top-bracket-${br.id}`}>
                {/* Faint 6% vertical guides extending gently down the canvas */}
                <line
                  x1={br.x0}
                  y1={br.bandY}
                  x2={br.x0}
                  y2={margin.top + plotH}
                  stroke={br.color}
                  strokeOpacity={0.14}
                  strokeWidth={0.85}
                  strokeDasharray="2 3"
                />
                <line
                  x1={br.x1}
                  y1={br.bandY}
                  x2={br.x1}
                  y2={margin.top + plotH}
                  stroke={br.color}
                  strokeOpacity={0.14}
                  strokeWidth={0.85}
                  strokeDasharray="2 3"
                />
                {/* 14px muted top-margin bracket band */}
                <rect
                  x={br.x0}
                  y={br.bandY}
                  width={br.width}
                  height={14}
                  fill={br.color}
                  fillOpacity={0.07}
                />
                {/* Crisp 2px colored top cap */}
                <line
                  x1={br.x0}
                  y1={br.bandY + 1}
                  x2={br.x1}
                  y2={br.bandY + 1}
                  stroke={br.color}
                  strokeOpacity={0.75}
                  strokeWidth={2}
                />
                {br.showLabel && (
                  <text
                    data-plot-annotation="true"
                    data-font="mono"
                    x={br.labelX}
                    y={br.labelY}
                    textAnchor="middle"
                    fontSize={8.5}
                    fontWeight={600}
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    fill={br.color}
                    stroke="#FFFFFF"
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                    style={{ paintOrder: 'stroke' }}
                  >
                    {br.label}
                  </text>
                )}
              </g>
            ))}

            {/* Standard full-height shaded bands (when style !== 'top-bracket') */}
            {annotationLayouts.placedFullBands.map(({ band, rectX, rectW, fill, bandCenterX, labelY }) => (
              <g key={`band-${band.id}`}>
                <rect
                  x={rectX}
                  y={margin.top}
                  width={rectW}
                  height={plotH}
                  fill={fill}
                  fillOpacity={0.09}
                />
                <line
                  x1={rectX}
                  y1={margin.top}
                  x2={rectX}
                  y2={margin.top + plotH}
                  stroke={fill}
                  strokeOpacity={0.35}
                  strokeWidth={0.9}
                />
                <line
                  x1={rectX + rectW}
                  y1={margin.top}
                  x2={rectX + rectW}
                  y2={margin.top + plotH}
                  stroke={fill}
                  strokeOpacity={0.35}
                  strokeWidth={0.9}
                />
                <text
                  data-plot-annotation="true"
                  x={bandCenterX}
                  y={labelY}
                  textAnchor="middle"
                  fontSize={9.5}
                  fontWeight={600}
                  fill={fill}
                  stroke="#FFFFFF"
                  strokeWidth={3}
                  strokeLinejoin="round"
                  style={{ paintOrder: 'stroke' }}
                >
                  {band.label}
                </text>
              </g>
            ))}

            {/* Shaded fit/analysis window (safe for normal & reversed X axes, with draggable edges) */}
            {annotationLayouts.hasHl && highlightRange && (
              <g>
                <rect
                  x={annotationLayouts.hlRectX}
                  y={margin.top}
                  width={annotationLayouts.hlRectW}
                  height={plotH}
                  fill={hlColor}
                  fillOpacity={activeDragEdge ? 0.12 : 0.08}
                />
                <line
                  x1={annotationLayouts.hlMinPx}
                  y1={margin.top}
                  x2={annotationLayouts.hlMinPx}
                  y2={margin.top + plotH}
                  stroke={hlColor}
                  strokeOpacity={minEdgeActive ? 0.95 : 0.55}
                  strokeWidth={minEdgeActive ? 1.85 : 1}
                  strokeDasharray={minEdgeActive ? undefined : '4 3'}
                />
                <line
                  x1={annotationLayouts.hlMaxPx}
                  y1={margin.top}
                  x2={annotationLayouts.hlMaxPx}
                  y2={margin.top + plotH}
                  stroke={hlColor}
                  strokeOpacity={maxEdgeActive ? 0.95 : 0.55}
                  strokeWidth={maxEdgeActive ? 1.85 : 1}
                  strokeDasharray={maxEdgeActive ? undefined : '4 3'}
                />
                {/* Invisible interactive edge handles when onRangeSelect is wired */}
                {onRangeSelect && (
                  <g data-export-ignore="true">
                    <rect
                      data-testid="highlight-edge-min"
                      x={annotationLayouts.hlMinPx - 5}
                      y={margin.top}
                      width={10}
                      height={plotH}
                      fill="transparent"
                      style={{ cursor: 'ew-resize' }}
                      onMouseEnter={() => setHoveredEdge('min')}
                      onMouseLeave={() => setHoveredEdge((e) => (e === 'min' ? null : e))}
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        e.preventDefault();
                        edgeDragRef.current = { edge: 'min', fixedValue: highlightRange.max };
                        setActiveDragEdge('min');
                        setHoverInfo(null);
                      }}
                    />
                    <rect
                      data-testid="highlight-edge-max"
                      x={annotationLayouts.hlMaxPx - 5}
                      y={margin.top}
                      width={10}
                      height={plotH}
                      fill="transparent"
                      style={{ cursor: 'ew-resize' }}
                      onMouseEnter={() => setHoveredEdge('max')}
                      onMouseLeave={() => setHoveredEdge((e) => (e === 'max' ? null : e))}
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        e.preventDefault();
                        edgeDragRef.current = { edge: 'max', fixedValue: highlightRange.min };
                        setActiveDragEdge('max');
                        setHoverInfo(null);
                      }}
                    />
                  </g>
                )}
                {annotationLayouts.windowBadge && !annotationLayouts.windowBadge.anchoredAboveSpine && (
                  <g data-testid="window-badge">
                    <rect
                      x={annotationLayouts.windowBadge.badgeX}
                      y={annotationLayouts.windowBadge.badgeY}
                      width={annotationLayouts.windowBadge.badgeW}
                      height={annotationLayouts.windowBadge.badgeH}
                      rx={2}
                      fill="rgba(255, 255, 255, 0.92)"
                      stroke={hlColor}
                      strokeOpacity={0.28}
                      strokeWidth={0.75}
                    />
                    <text
                      data-plot-annotation="true"
                      data-font="mono"
                      x={annotationLayouts.windowBadge.badgeX + annotationLayouts.windowBadge.badgeW / 2}
                      y={annotationLayouts.windowBadge.badgeY + 10.5}
                      textAnchor="middle"
                      fontSize={9}
                      fontWeight={600}
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                      fill={hlColor}
                    >
                      {highlightRange.label}
                    </text>
                  </g>
                )}
              </g>
            )}

            {/* Live range-drag preview overlay (safe for normal & reversed X axes) */}
            {dragSelection && dragSelection[1] > dragSelection[0] && (() => {
              const xA = mapX(dragSelection[0]);
              const xB = mapX(dragSelection[1]);
              const rectX = Math.min(xA, xB);
              const rectW = Math.max(1, Math.abs(xB - xA));
              return (
                <g data-export-ignore="true">
                  <rect
                    x={rectX}
                    y={margin.top}
                    width={rectW}
                    height={plotH}
                    fill="#18181B"
                    fillOpacity={0.09}
                  />
                  <line
                    x1={rectX}
                    y1={margin.top}
                    x2={rectX}
                    y2={margin.top + plotH}
                    stroke="#18181B"
                    strokeWidth={1.25}
                  />
                  <line
                    x1={rectX + rectW}
                    y1={margin.top}
                    x2={rectX + rectW}
                    y2={margin.top + plotH}
                    stroke="#18181B"
                    strokeWidth={1.25}
                  />
                </g>
              );
            })()}

            {/* Reference guide lines (collision-free vertical labels via labelLayout.ts) */}
            {guideLines.map((gl, idx) => {
              const stroke = gl.color ?? '#94A3B8';
              if (gl.axis === 'y') {
                const py = mapY(gl.value);
                return (
                  <g key={`guide-y-${idx}`}>
                    <line
                      x1={margin.left}
                      y1={py}
                      x2={margin.left + plotW}
                      y2={py}
                      stroke={stroke}
                      strokeWidth={1}
                      strokeDasharray={gl.dashed === false ? undefined : '4 3'}
                    />
                    {gl.label && (
                      <text
                        data-plot-annotation="true"
                        data-font="mono"
                        x={margin.left + plotW - 6}
                        y={py - 4}
                        textAnchor="end"
                        fontSize={10}
                        className="tick-label"
                        fill={stroke}
                      >
                        {gl.label}
                      </text>
                    )}
                  </g>
                );
              }
              const px = mapX(gl.value);
              const placed = annotationLayouts.verticalGuideById.get(`guide-x-${idx}`);
              return (
                <g key={`guide-x-${idx}`}>
                  <line
                    x1={px}
                    y1={margin.top}
                    x2={px}
                    y2={margin.top + plotH}
                    stroke={stroke}
                    strokeWidth={1}
                    strokeDasharray={gl.dashed === false ? undefined : '4 3'}
                  />
                  {placed && !placed.hidden && (
                    <text
                      data-plot-annotation="true"
                      data-font="mono"
                      x={placed.labelX}
                      y={placed.labelY}
                      textAnchor={placed.textAnchor}
                      fontSize={10}
                      className="tick-label"
                      fill={placed.color}
                      stroke="#FFFFFF"
                      strokeWidth={3}
                      strokeLinejoin="round"
                      style={{ paintOrder: 'stroke' }}
                    >
                      {placed.label}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Data Series (curves & scatter in main panel; sticks rendered in dedicated sub-band below) */}
            {displaySeriesInfo.series.map((s) => {
              if (s.points.length === 0 || s.type === 'sticks') return null;

              const showLine = !s.type || s.type === 'line' || s.type === 'line-scatter';
              const showMarkers = s.type === 'scatter' || s.type === 'line-scatter';
              const r = s.markerRadius ?? 3;
              const pathD = seriesPaths.get(s.id) ?? '';
              const negFillD = negativeFillPaths.get(s.id) ?? '';

              return (
                <g key={s.id} opacity={s.opacity ?? 1}>
                  {s.negativeFill && negFillD && (
                    <path
                      data-testid="negative-lobe-shading"
                      d={negFillD}
                      fill={s.negativeFill}
                      stroke="none"
                    />
                  )}
                  {showLine && pathD && (
                    <path
                      d={pathD}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={s.strokeWidth ?? 1.75}
                      strokeDasharray={s.dashed ? '6 4' : undefined}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}
                  {showMarkers &&
                    s.points.map((pt, idx) => {
                      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
                      const cx = mapX(pt.x);
                      const cy = mapY(pt.y);
                      return (
                        <g key={`${s.id}-pt-${idx}`}>
                          {s.markerRing && !s.hollowMarkers && (
                            <circle
                              cx={cx}
                              cy={cy}
                              r={r + 1.4}
                              fill="#FFFFFF"
                              stroke={s.color}
                              strokeWidth={1}
                            />
                          )}
                          <circle
                            cx={cx}
                            cy={cy}
                            r={r}
                            fill={s.hollowMarkers ? '#FFFFFF' : s.color}
                            stroke={s.markerRing && !s.hollowMarkers ? '#FFFFFF' : s.color}
                            strokeWidth={s.markerRing && !s.hollowMarkers ? 0.9 : 1.5}
                          />
                        </g>
                      );
                    })}
                </g>
              );
            })}

            {/* Collision-Free Callout Annotations (with 0.75px leader lines when staggered) */}
            {annotationLayouts.placedAnnotations.map((pa) => (
              <g key={pa.id}>
                {pa.needsLeader && (
                  <line
                    x1={pa.anchorX}
                    y1={pa.anchorY}
                    x2={pa.leaderEndX}
                    y2={pa.leaderEndY}
                    stroke="#A1A19A"
                    strokeWidth={0.75}
                  />
                )}
                <circle cx={pa.anchorX} cy={pa.anchorY} r={4} fill={pa.color} stroke="#FFFFFF" strokeWidth={1.5} />
                <text
                  data-plot-annotation="true"
                  data-font="mono"
                  x={pa.labelX}
                  y={pa.labelY}
                  textAnchor={pa.textAnchor}
                  fontSize={10.5}
                  fontWeight={600}
                  fontFamily="IBM Plex Mono, ui-monospace, monospace"
                  fill={pa.color}
                  stroke="#FFFFFF"
                  strokeWidth={3.5}
                  strokeLinejoin="round"
                  style={{ paintOrder: 'stroke' }}
                >
                  {pa.label}
                </text>
              </g>
            ))}

            {/* Log-scale clipped-negative honesty notice */}
            {autoBounds.hasClippedLogNegatives && (
              <text
                data-testid="log-clipped-note"
                x={margin.left + 8}
                y={margin.top + plotH - 7}
                fontSize={9}
                fontFamily="IBM Plex Mono, ui-monospace, monospace"
                fill="#71717A"
              >
                Log scale: values ≤ 0 clipped at floor
              </text>
            )}
          </g>

          {/* Synchronized Split-Stack Lower Pane (e.g. d-XRD Difference Spectrum locked to identical X-axis) */}
          {hasSplitLowerPane && splitLowerPane && (
            <g data-testid="split-lower-pane">
              {/* Crisp upper-pane bottom border & gap separator */}
              <line
                x1={margin.left}
                y1={margin.top + plotH}
                x2={margin.left + plotW}
                y2={margin.top + plotH}
                stroke="#141413"
                strokeWidth={1}
              />
              <rect
                x={margin.left - 1}
                y={margin.top + plotH + 0.5}
                width={plotW + 2}
                height={Math.max(1, splitGap - 1)}
                fill="#FAFAF8"
              />
              <line
                x1={margin.left}
                y1={splitLowerTop}
                x2={margin.left + plotW}
                y2={splitLowerTop}
                stroke="#141413"
                strokeWidth={1}
              />

              {/* Horizontal gridlines & ticks for lower split pane */}
              {splitYTicks.map((t) => {
                const py = mapSplitY(t);
                if (py < splitLowerTop - 0.5 || py > splitLowerBottom + 0.5) return null;
                return (
                  <g key={`syt-${t}`}>
                    <line
                      x1={margin.left}
                      y1={py}
                      x2={margin.left + plotW}
                      y2={py}
                      stroke="#EFEFEC"
                      strokeWidth={1}
                    />
                    <line
                      x1={margin.left}
                      y1={py}
                      x2={margin.left + 5}
                      y2={py}
                      stroke="#141413"
                      strokeWidth={0.9}
                    />
                    <line
                      x1={margin.left + plotW}
                      y1={py}
                      x2={margin.left + plotW - 4}
                      y2={py}
                      stroke="#141413"
                      strokeWidth={0.9}
                    />
                    <text
                      x={margin.left - 8}
                      y={py + 3.5}
                      textAnchor="end"
                      className="tick-label"
                      data-font="mono"
                      fontSize={9.5}
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                      fill="#575753"
                    >
                      {formatTickValue(t, yTickDecimals)}
                    </text>
                  </g>
                );
              })}

              {/* Clipped lower split pane traces, guides & negative-lobe shading */}
              <g clipPath={`url(#${clipId}-split-lower)`}>
                {(splitLowerPane.guideLines ?? []).map((gl, idx) => {
                  const stroke = gl.color ?? '#94A3B8';
                  if (gl.axis === 'y') {
                    const py = mapSplitY(gl.value);
                    return (
                      <g key={`split-gy-${idx}`}>
                        <line
                          x1={margin.left}
                          y1={py}
                          x2={margin.left + plotW}
                          y2={py}
                          stroke={stroke}
                          strokeWidth={1}
                          strokeDasharray={gl.dashed === false ? undefined : '4 3'}
                        />
                        {gl.label && (
                          <text
                            data-plot-annotation="true"
                            data-font="mono"
                            x={margin.left + plotW - 6}
                            y={py - 3.5}
                            textAnchor="end"
                            fontSize={9}
                            fill={stroke}
                          >
                            {gl.label}
                          </text>
                        )}
                      </g>
                    );
                  }
                  const px = mapX(gl.value);
                  return (
                    <line
                      key={`split-gx-${idx}`}
                      x1={px}
                      y1={splitLowerTop}
                      x2={px}
                      y2={splitLowerBottom}
                      stroke={stroke}
                      strokeWidth={1}
                      strokeDasharray={gl.dashed === false ? undefined : '4 3'}
                    />
                  );
                })}

                {splitDisplaySeries.map((s) => {
                  const pathD = splitSeriesPaths.get(s.id) ?? '';
                  const negFillD = splitNegativeFillPaths.get(s.id) ?? '';
                  return (
                    <g key={`split-${s.id}`} opacity={s.opacity ?? 1}>
                      {s.negativeFill && negFillD && (
                        <path
                          data-testid="negative-lobe-shading"
                          d={negFillD}
                          fill={s.negativeFill}
                          stroke="none"
                        />
                      )}
                      {pathD && (
                        <path
                          d={pathD}
                          fill="none"
                          stroke={s.color}
                          strokeWidth={s.strokeWidth ?? 1.75}
                          strokeDasharray={s.dashed ? '6 4' : undefined}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                      )}
                    </g>
                  );
                })}

                {splitLowerPane.title && (
                  <g data-plot-annotation="true">
                    <rect
                      x={margin.left + 5}
                      y={splitLowerTop + 3}
                      width={Math.max(80, splitLowerPane.title.length * 5.8 + 8)}
                      height={14}
                      rx={2}
                      fill="#FFFFFF"
                      fillOpacity={0.9}
                    />
                    <text
                      x={margin.left + 9}
                      y={splitLowerTop + 13}
                      fontSize={9.5}
                      fontWeight={600}
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                      fill="#1E3A5F"
                    >
                      {splitLowerPane.title}
                    </text>
                  </g>
                )}

                {splitLowerBounds.hasClippedLogNegatives && (
                  <text
                    data-testid="log-clipped-note"
                    x={margin.left + 8}
                    y={splitLowerBottom - 6}
                    fontSize={9}
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    fill="#71717A"
                  >
                    Log scale: negative residuals clipped at floor
                  </text>
                )}
              </g>

              {/* Lower split pane rotated Y-axis title */}
              <text
                x={16}
                y={splitLowerTop + splitLowerH / 2}
                textAnchor="middle"
                transform={`rotate(-90 16 ${splitLowerTop + splitLowerH / 2})`}
                className="axis-title"
                fontSize={10.5}
                fontWeight={600}
                fill="#141413"
              >
                {splitLowerPane.yLabel}
              </text>
            </g>
          )}

          {/* Dedicated Lower Residual Sub-Axis (e.g. Raman I_obs − I_fit) */}
          {hasResidualSubBand && residualSeries && (
            <g data-testid="residual-subaxis">
              {/* Horizontal 1px spine separating main plot from residual track */}
              <line
                x1={margin.left}
                y1={residualTop}
                x2={margin.left + plotW}
                y2={residualTop}
                stroke="#141413"
                strokeWidth={1}
              />
              {/* Faint dashed 0 baseline */}
              <line
                x1={margin.left}
                y1={mapResidualY(0)}
                x2={margin.left + plotW}
                y2={mapResidualY(0)}
                stroke="#A1A19A"
                strokeWidth={0.9}
                strokeDasharray="3 3"
              />
              {/* Symmetric Y ticks (+max, 0, -max) */}
              {[residualDomain.maxAbs, 0, -residualDomain.maxAbs].map((val, idx) => {
                const ty = mapResidualY(val);
                return (
                  <g key={`resid-tick-${idx}`}>
                    <line
                      x1={margin.left}
                      y1={ty}
                      x2={margin.left + 4}
                      y2={ty}
                      stroke="#141413"
                      strokeWidth={0.9}
                    />
                    <line
                      x1={margin.left + plotW}
                      y1={ty}
                      x2={margin.left + plotW - 4}
                      y2={ty}
                      stroke="#141413"
                      strokeWidth={0.9}
                    />
                    <text
                      x={margin.left - 8}
                      y={ty + 3}
                      textAnchor="end"
                      className="tick-label"
                      data-font="mono"
                      fontSize={9}
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                      fill="#575753"
                    >
                      {val === 0 ? '0' : `${val > 0 ? '+' : ''}${formatTickValue(val)}`}
                    </text>
                  </g>
                );
              })}
              {/* Sub-axis title */}
              <text
                x={16}
                y={residualTop + residualBandH / 2}
                textAnchor="middle"
                transform={`rotate(-90 16 ${residualTop + residualBandH / 2})`}
                className="axis-title"
                fontSize={10}
                fontWeight={600}
                fill="#575753"
              >
                {residualSeries.label ?? 'Resid.'}
              </text>
              {/* Clipped residual trace */}
              <g clipPath={`url(#${clipId}-residual)`}>
                <path
                  d={residualPath}
                  fill="none"
                  stroke={residualSeries.color ?? '#575753'}
                  strokeWidth={1.15}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </g>
            </g>
          )}

          {/* Dedicated Lower Reference Stick Sub-Band */}
          {hasStickSubBand && (
            <g>
              {/* Horizontal divider separating upper panels from reference sticks */}
              <line
                x1={margin.left}
                y1={stickTop}
                x2={margin.left + plotW}
                y2={stickTop}
                stroke="#141413"
                strokeWidth={1}
              />
              <text
                x={margin.left - 8}
                y={stickTop + stickBandH / 2 + 3}
                textAnchor="end"
                fontSize={10}
                fontWeight={600}
                fill="#575753"
              >
                Ref.
              </text>

              <g clipPath={`url(#${clipId}-sticks)`}>
                {(() => {
                  const maxStickPx = Math.max(18, stickBandH - 22);
                  return stickSeriesList.map((s) => {
                    const scale = s.stickScale ?? 1;

                    return (
                      <g key={s.id} opacity={s.opacity ?? 0.92}>
                        {s.points.map((pt, idx) => {
                          const sx = mapX(pt.x);
                          if (sx < margin.left - 2 || sx > margin.left + plotW + 2) return null;
                          const topY = stickBottom - Math.max(5, pt.y * scale * maxStickPx);
                          const placedLbl = annotationLayouts.stickLabelsByKey.get(`${s.id}::${idx}`);
                          const isHovered =
                            hoverInfo?.hoveredStick?.seriesId === s.id &&
                            hoverInfo?.hoveredStick?.index === idx;
                          return (
                            <g key={`${s.id}-${idx}`}>
                              <line
                                x1={sx}
                                y1={stickBottom}
                                x2={sx}
                                y2={topY}
                                stroke={s.color}
                                strokeWidth={isHovered ? 3 : s.strokeWidth ?? 1.65}
                              />
                              {isHovered && (
                                <circle
                                  cx={sx}
                                  cy={topY}
                                  r={3}
                                  fill={s.color}
                                  stroke="#FFFFFF"
                                  strokeWidth={1.2}
                                />
                              )}
                              {placedLbl && (
                                <>
                                  {placedLbl.needsLeader && (
                                    <line
                                      x1={sx}
                                      y1={topY}
                                      x2={placedLbl.labelX}
                                      y2={placedLbl.labelY + 1}
                                      stroke="#A1A19A"
                                      strokeWidth={0.75}
                                    />
                                  )}
                                  <text
                                    data-plot-annotation="true"
                                    data-font="mono"
                                    x={placedLbl.labelX}
                                    y={placedLbl.labelY}
                                    textAnchor="middle"
                                    fontSize={8.5}
                                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                                    fill={s.color}
                                    stroke="#FAFAF8"
                                    strokeWidth={2.5}
                                    style={{ paintOrder: 'stroke' }}
                                  >
                                    {placedLbl.label}
                                  </text>
                                </>
                              )}
                            </g>
                          );
                        })}
                      </g>
                    );
                  });
                })()}
              </g>
            </g>
          )}

          {/* Scientific Box Frame (crisp 1px border on all 4 sides) */}
          <rect
            x={margin.left}
            y={margin.top}
            width={plotW}
            height={totalPlotH}
            fill="none"
            stroke="#141413"
            strokeWidth={1.15}
          />

          {/* Waterfall Stack Right-Margin Trace Labels (preserved in SVG & 300 DPI PNG exports) */}
          {rightMarginLabelItems.length > 0 && (
            <g data-testid="waterfall-right-labels">
              {rightMarginLabelItems.map((item) => (
                <g key={`rml-${item.id}`}>
                  <line
                    x1={margin.left + plotW + 2}
                    y1={item.yPx}
                    x2={margin.left + plotW + 7}
                    y2={item.yPx}
                    stroke={item.color}
                    strokeWidth={1.5}
                  />
                  <text
                    x={margin.left + plotW + 10}
                    y={item.yPx + 3}
                    fontSize={9.5}
                    fontWeight={600}
                    fontFamily="IBM Plex Sans, system-ui, sans-serif"
                    fill={item.color}
                  >
                    {item.label}
                  </text>
                </g>
              ))}
            </g>
          )}

          {/* Window Badge anchored cleanly above top spine when inner corners are crowded or narrow */}
          {annotationLayouts.windowBadge && annotationLayouts.windowBadge.anchoredAboveSpine && highlightRange?.label && (
            <g data-testid="narrow-window-badge">
              <rect
                x={annotationLayouts.windowBadge.badgeX}
                y={annotationLayouts.windowBadge.badgeY}
                width={annotationLayouts.windowBadge.badgeW}
                height={annotationLayouts.windowBadge.badgeH}
                rx={2}
                fill="#FFFFFF"
                stroke={hlColor}
                strokeOpacity={0.35}
                strokeWidth={0.75}
              />
              <text
                data-plot-annotation="true"
                data-font="mono"
                x={annotationLayouts.windowBadge.badgeX + annotationLayouts.windowBadge.badgeW / 2}
                y={annotationLayouts.windowBadge.badgeY + 10.5}
                textAnchor="middle"
                fontSize={9}
                fontWeight={600}
                fontFamily="IBM Plex Mono, ui-monospace, monospace"
                fill={hlColor}
              >
                {highlightRange.label}
              </text>
            </g>
          )}

          {/* Optional Visible Light Spectrum Strip (380-750 nm) beneath X-axis */}
          {visibleSpectrumBar && (() => {
            const visX1 = mapX(380);
            const visX2 = mapX(750);
            const barX = Math.min(visX1, visX2);
            const barW = Math.max(0, Math.abs(visX2 - visX1));
            return (
              <g data-testid="visible-spectrum-bar" clipPath={`url(#${clipId}-visbar)`}>
                <rect
                  x={margin.left}
                  y={stickBottom + 2}
                  width={plotW}
                  height={spectrumBarH}
                  fill="#F3F4F6"
                />
                {barW > 1 && (
                  <rect
                    x={barX}
                    y={stickBottom + 2}
                    width={barW}
                    height={spectrumBarH}
                    fill={`url(#${clipId}-visgrad)`}
                    opacity={0.72}
                  />
                )}
                <rect
                  x={margin.left}
                  y={stickBottom + 2}
                  width={plotW}
                  height={spectrumBarH}
                  fill="none"
                  stroke="#E2E4E9"
                  strokeWidth={0.8}
                />
              </g>
            );
          })()}

          {/* Inward & Outward Ticks + IBM Plex Mono Tick Labels */}
          <g stroke="#141413" strokeWidth={1}>
            {xTicks.map((t) => {
              const px = mapX(t);
              if (px < margin.left - 0.5 || px > margin.left + plotW + 0.5) return null;
              return (
                <g key={`xt-${t}`}>
                  {/* Bottom inward tick */}
                  <line
                    x1={px}
                    y1={stickBottom}
                    x2={px}
                    y2={stickBottom - 5}
                  />
                  {/* Top mirrored inward tick */}
                  <line x1={px} y1={margin.top} x2={px} y2={margin.top + 4} />
                  <text
                    x={px}
                    y={stickBottom + (visibleSpectrumBar ? 24 : 17)}
                    textAnchor="middle"
                    stroke="none"
                    className="tick-label"
                    data-font="mono"
                    fontSize={10.5}
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    fill="#575753"
                  >
                    {formatTickValue(t, xTickDecimals)}
                  </text>
                </g>
              );
            })}

            {yTicks.map((t) => {
              const py = mapY(t);
              if (py < margin.top - 0.5 || py > margin.top + plotH + 0.5) return null;
              return (
                <g key={`yt-${t}`}>
                  {/* Left inward tick */}
                  <line x1={margin.left} y1={py} x2={margin.left + 5} y2={py} />
                  {/* Right mirrored inward tick */}
                  <line
                    x1={margin.left + plotW}
                    y1={py}
                    x2={margin.left + plotW - 4}
                    y2={py}
                  />
                  <text
                    x={margin.left - 8}
                    y={py + 3.5}
                    textAnchor="end"
                    stroke="none"
                    className="tick-label"
                    data-font="mono"
                    fontSize={10.5}
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    fill="#575753"
                  >
                    {formatTickValue(t, yTickDecimals)}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Crisp Axis Titles */}
          <text
            x={margin.left + plotW / 2}
            y={effectiveHeight - 10}
            textAnchor="middle"
            className="axis-title"
            fontSize={11.5}
            fontWeight={600}
            fill="#141413"
          >
            {xLabel}
          </text>

          <text
            x={16}
            y={margin.top + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 16 ${margin.top + plotH / 2})`}
            className="axis-title"
            fontSize={11.5}
            fontWeight={600}
            fill="#141413"
          >
            {yLabel}
          </text>

          {/* Interactive Crosshair, Keyboard Cursor & Stick Hover Overlay (ignored on SVG export) */}
          {activeCrosshair && (
            <g data-export-ignore="true" pointerEvents="none">
              <line
                x1={activeCrosshair.hoveredStick ? activeCrosshair.hoveredStick.sx : activeCrosshair.svgX}
                y1={margin.top}
                x2={activeCrosshair.hoveredStick ? activeCrosshair.hoveredStick.sx : activeCrosshair.svgX}
                y2={stickBottom}
                stroke={activeCrosshair.hoveredStick ? activeCrosshair.hoveredStick.color : '#5A6070'}
                strokeWidth={activeCrosshair.hoveredStick ? 1.1 : 0.9}
                strokeDasharray="2 2"
              />
              {!activeCrosshair.hoveredStick && activeCrosshair.svgY <= margin.top + plotH && (
                <line
                  x1={margin.left}
                  y1={activeCrosshair.svgY}
                  x2={margin.left + plotW}
                  y2={activeCrosshair.svgY}
                  stroke="#5A6070"
                  strokeWidth={0.9}
                  strokeDasharray="2 2"
                />
              )}
              {activeCrosshair.isKeyboard && (
                <circle
                  cx={activeCrosshair.svgX}
                  cy={activeCrosshair.svgY}
                  r={4.5}
                  fill="#1E3A5F"
                  stroke="#FFFFFF"
                  strokeWidth={1.75}
                />
              )}

              {activeCrosshair.hoveredStick ? (
                (() => {
                  const st = activeCrosshair.hoveredStick;
                  const boxW = 216;
                  const boxH = 62;
                  const flipLeft = st.sx + boxW + 14 > margin.left + plotW;
                  const bx = flipLeft ? st.sx - boxW - 10 : st.sx + 10;
                  const by = Math.max(margin.top + 8, stickTop - boxH - 8);
                  return (
                    <g data-testid="stick-hover-tooltip">
                      <rect
                        x={bx}
                        y={by}
                        width={boxW}
                        height={boxH}
                        rx={3}
                        fill="#18181B"
                        fillOpacity={0.95}
                      />
                      <text
                        x={bx + 8}
                        y={by + 15}
                        fontSize={10.5}
                        fontWeight={600}
                        fontFamily="IBM Plex Sans, system-ui, sans-serif"
                        fill="#FFFFFF"
                      >
                        {st.formula.slice(0, 22)} · {st.hkl}
                      </text>
                      <text
                        x={bx + 8}
                        y={by + 33}
                        fontSize={10}
                        fontFamily="IBM Plex Mono, ui-monospace, monospace"
                        fill="#E4E4E0"
                      >
                        {!Number.isFinite(st.d) && /raman|cm⁻¹|cm-1/i.test(xLabel)
                          ? `Shift: ${st.twoTheta.toFixed(1)} cm⁻¹`
                          : `2θ: ${st.twoTheta.toFixed(2)}° · d: ${
                              Number.isFinite(st.d) ? `${st.d.toFixed(4)} Å` : '—'
                            }`}
                      </text>
                      <text
                        x={bx + 8}
                        y={by + 50}
                        fontSize={10}
                        fontFamily="IBM Plex Mono, ui-monospace, monospace"
                        fill="#A1A1AA"
                      >
                        Rel. Intensity: {st.relIntensityPct.toFixed(1)}%
                      </text>
                    </g>
                  );
                })()
              ) : (
                (() => {
                  let line1 = `x: ${formatTickValue(activeCrosshair.dataX)} · y: ${formatTickValue(activeCrosshair.dataY)}`;
                  let line2: string | null =
                    activeCrosshair.snappedY !== null
                      ? `curve y: ${formatTickValue(activeCrosshair.snappedY)}`
                      : null;

                  if (formatCrosshairX && formatCrosshairY) {
                    const yForFmt = activeCrosshair.snappedY ?? activeCrosshair.dataY;
                    line1 = `${formatCrosshairX(activeCrosshair.dataX)} · ${formatCrosshairY(yForFmt)}`;
                    line2 = null;
                  } else if (formatCrosshairX) {
                    line1 = formatCrosshairX(activeCrosshair.dataX);
                    line2 =
                      activeCrosshair.snappedY !== null
                        ? `curve y: ${formatTickValue(activeCrosshair.snappedY)}`
                        : `y: ${formatTickValue(activeCrosshair.dataY)}`;
                  } else if (formatCrosshairY) {
                    line1 = `x: ${formatTickValue(activeCrosshair.dataX)} · ${formatCrosshairY(activeCrosshair.dataY)}`;
                    line2 =
                      activeCrosshair.snappedY !== null
                        ? `curve: ${formatCrosshairY(activeCrosshair.snappedY)}`
                        : null;
                  }

                  const nearLine = activeCrosshair.nearestPeakLabel
                    ? `Near: ${activeCrosshair.nearestPeakLabel}`
                    : null;

                  const lines: Array<{ text: string; fill: string }> = [
                    { text: line1, fill: '#FFFFFF' },
                  ];
                  if (line2) lines.push({ text: line2, fill: '#D4D4CE' });
                  if (nearLine) lines.push({ text: nearLine, fill: '#93C5FD' });

                  const maxChars = Math.max(...lines.map((l) => l.text.length));
                  const boxW = Math.max(162, Math.ceil(maxChars * 6.35) + 18);
                  const boxH = 12 + lines.length * 16;
                  const flipLeft = activeCrosshair.svgX + boxW + 14 > margin.left + plotW;
                  const bx = Math.max(
                    margin.left + 4,
                    Math.min(
                      margin.left + plotW - boxW - 4,
                      flipLeft ? activeCrosshair.svgX - boxW - 10 : activeCrosshair.svgX + 10
                    )
                  );
                  const by = Math.min(
                    margin.top + plotH - boxH - 6,
                    Math.max(margin.top + 6, activeCrosshair.svgY - boxH - 8)
                  );
                  return (
                    <g data-testid="crosshair-tooltip">
                      <rect
                        x={bx}
                        y={by}
                        width={boxW}
                        height={boxH}
                        rx={3}
                        fill="#18181B"
                        fillOpacity={0.94}
                      />
                      {lines.map((ln, idx) => (
                        <text
                          key={idx}
                          x={bx + 8}
                          y={by + 16 + idx * 16}
                          fontSize={10}
                          fontFamily="IBM Plex Mono, ui-monospace, monospace"
                          fill={ln.fill}
                        >
                          {ln.text}
                        </text>
                      ))}
                    </g>
                  );
                })()
              )}
            </g>
          )}
        </svg>
        </div>
      </div>
    </section>
  );
};
