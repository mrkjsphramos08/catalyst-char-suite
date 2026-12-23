import React, { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Point2D } from '../math/regression';
import { PlotFrame } from './ui/PlotFrame';
import {
  layoutPointAnnotations,
  layoutStickLabels,
  layoutTopBracketBands,
  layoutVerticalGuideLabels,
  layoutWindowBadge,
  rectsOverlap,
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
import {
  createBrokenAxisMapper,
  getJournalExportDimensions,
  resolveFigureTypography,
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
  type PhaseSymbol,
  type RefTrackStyle,
  type StampedPhaseSymbol,
  type TickDirection,
} from '../utils/figureStyle';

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
  /** Optional custom SVG stroke-dasharray (e.g. Grayscale Print palette) */
  dashArray?: string;
  opacity?: number;
  markerRadius?: number;
  hollowMarkers?: boolean;
  /** Render a crisp white inner ring + outer stroke around solid markers (e.g. BET Rouquerol window points) */
  markerRing?: boolean;
  stickLabels?: string[];
  stickMeta?: StickMetadata[];
  stickScale?: number; // 0.1 to 1.0 height multiplier inside stick sub-band
  /** Short reference tag (e.g. "COD 1534995") shown in publication reference tracks */
  codTag?: string;
  /** Optional fill color for shading negative excursions below y = 0 (e.g. d-XRD misalignment lobes) */
  negativeFill?: string;
  /** Optional vertical baseline in data Y coordinates for Waterfall translucent area fills */
  baselineY?: number;
  /** Optional translucent fill opacity (0–1) beneath curve down to baselineY */
  areaFillOpacity?: number;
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
  /** Swatch glyph in the interactive header & exported legend (defaults to 'sticks') */
  swatchType?: 'sticks' | 'line';
  dashed?: boolean;
  strokeWidth?: number;
  title?: string;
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

export interface PlotCustomInset {
  title?: string;
  xLabel?: string;
  yLabel?: string;
  corner: InsetCorner;
  xScale?: 'linear' | 'log';
  visibleSpectrumBar?: boolean;
  series: Array<{
    id: string;
    points: Point2D[];
    color: string;
    type?: 'line' | 'scatter' | 'line-scatter';
    strokeWidth?: number;
    dashed?: boolean;
    hollowMarkers?: boolean;
    markerRadius?: number;
    areaFillOpacity?: number;
  }>;
  guideLines?: Array<{
    axis: 'x' | 'y';
    value: number;
    color?: string;
    dashed?: boolean;
  }>;
}

export interface PlotMetricsCallout {
  title?: string;
  lines: string[];
  preferredCorner?: 'top-right' | 'top-left' | 'bottom-right';
}

export interface PlotPublicationStyle {
  preset: JournalPresetId;
  axisBox: AxisBoxStyle;
  mirroredTicks: boolean;
  tickDirection: TickDirection;
  minorTicks: MinorTickSubdivision;
  gridlines: GridlineStyle;
  hideYNumbers: boolean;
  frameStrokeWidth: 1.0 | 1.25 | 1.5;
  fontFamily: FigureFontFamily;
  fontScale: FigureFontScale;
  panelLabel: string;
  panelLabelPlacement: PanelLabelPlacement;
  legendPlacement: LegendPlacement;
  hklOrientation?: HklOrientation;
  refTrackStyle?: RefTrackStyle;
  /** Optional vertical (90°) orientation for point/band callout annotations (Raman, FTIR) */
  annotationOrientation?: HklOrientation;
  stampedPhaseSymbols?: StampedPhaseSymbol[];
  phaseSymbolKey?: Array<{
    id: string;
    symbol: PhaseSymbol;
    label: string;
    color: string;
  }>;
  zoomInset?: {
    enabled: boolean;
    minX: number;
    maxX: number;
    corner: 'top-right' | 'top-left';
    showCalloutBox: boolean;
  };
  /** Custom floating secondary mini-plot (Tauc DRS/Urbach inset, BET BJH/BET-linear inset) */
  customInset?: PlotCustomInset;
  /** Framed monospace inline summary box (Raman I_D/I_G & L_a, Tauc E_g, BET S_BET & IUPAC) */
  metricsCallout?: PlotMetricsCallout;
  axisBreaksEnabled?: boolean;
  axisBreaks?: Array<{ start: number; end: number }>;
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
  toolbarBeforeExport?: React.ReactNode;
  publicationStyle?: PlotPublicationStyle;
  onRangeSelect?: (min: number, max: number) => void;
  rangeSelectLabel?: string;
  rangeSelectDecimals?: number;
  formatCrosshairX?: (x: number) => string;
  formatCrosshairY?: (y: number) => string;
  frameless?: boolean;
  testId?: string;
  /** Internal off-screen physical-aspect journal export dimensions (skips chrome & ResizeObserver) */
  forcedExportSize?: { width: number; height: number };
  initialCustomX?: [number, number] | null;
  initialCustomY?: [number, number] | null;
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

export const ScientificPlot: React.FC<ScientificPlotProps> = (props) => {
  const {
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
    toolbarBeforeExport,
    publicationStyle,
    onRangeSelect,
    rangeSelectLabel = 'Select Window',
    rangeSelectDecimals = 2,
    formatCrosshairX,
    formatCrosshairY,
    frameless = false,
    testId,
    forcedExportSize,
    initialCustomX = null,
    initialCustomY = null,
  } = props;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [liveSvgWidth, setSvgWidth] = useState(forcedExportSize?.width ?? 760);
  const [liveSvgHeight, setSvgHeight] = useState(forcedExportSize?.height ?? height);
  const svgWidth = forcedExportSize?.width ?? liveSvgWidth;
  const svgHeight = forcedExportSize?.height ?? liveSvgHeight;

  // Axis override state (zoom/pan or manual range inputs)
  const [customX, setCustomX] = useState<[number, number] | null>(initialCustomX);
  const [customY, setCustomY] = useState<[number, number] | null>(initialCustomY);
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

  useEffect(() => {
    if (!highlightRange) {
      edgeDragRef.current = null;
      setHoveredEdge(null);
      setActiveDragEdge(null);
    }
  }, [highlightRange]);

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
    if (forcedExportSize) return;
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
  }, [fillHeight, forcedExportSize]);

  // Reset zoomed axes automatically when axis coordinate representation changes
  useEffect(() => {
    if (forcedExportSize) return;
    setCustomX(null);
  }, [xLabel, reverseX, xScale, forcedExportSize]);

  useEffect(() => {
    if (forcedExportSize) return;
    setCustomY(null);
  }, [yScale, forcedExportSize]);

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

  // Publication Figure Studio resolved styling (neutral Workbench defaults when omitted)
  const typo = useMemo(
    () =>
      publicationStyle
        ? resolveFigureTypography(publicationStyle.fontFamily, publicationStyle.fontScale)
        : {
            sansStack: 'IBM Plex Sans, system-ui, sans-serif',
            monoStack: 'IBM Plex Mono, ui-monospace, monospace',
            scaleFactor: 1.0,
          },
    [publicationStyle]
  );
  const axisBox: AxisBoxStyle = publicationStyle?.axisBox ?? 'closed-box';
  const mirroredTicks = publicationStyle
    ? axisBox === 'closed-box' && publicationStyle.mirroredTicks
    : true;
  const tickDir: TickDirection = publicationStyle?.tickDirection ?? 'inward';
  const minorSub: MinorTickSubdivision = publicationStyle?.minorTicks ?? 0;
  const showGridlines = (publicationStyle?.gridlines ?? 'subtle') !== 'off';
  const hideYNums = Boolean(publicationStyle?.hideYNumbers);
  const effectiveFrameStroke = publicationStyle
    ? publicationStyle.preset === 'workbench' && publicationStyle.frameStrokeWidth === 1.0
      ? 1.15
      : publicationStyle.frameStrokeWidth
    : 1.15;
  const legendPlacement: LegendPlacement = publicationStyle?.legendPlacement ?? 'top';
  const hklOrientation: HklOrientation = publicationStyle?.hklOrientation ?? 'horizontal';
  const refTrackStyle: RefTrackStyle = publicationStyle?.refTrackStyle ?? 'bar-jcpds';
  const panelLabelText = (publicationStyle?.panelLabel ?? '').trim();
  const panelLabelPlacement: PanelLabelPlacement = publicationStyle?.panelLabelPlacement ?? 'inside';

  const effectiveHeight = forcedExportSize
    ? forcedExportSize.height
    : fillHeight
    ? Math.max(180, svgHeight)
    : height;
  const stickSeriesList = useMemo(
    () => series.filter((s) => s.type === 'sticks' && s.points.length > 0),
    [series]
  );
  const hasStickSubBand = stickSeriesList.length > 0;
  const stickBandH = hasStickSubBand
    ? refTrackStyle === 'bragg-ticks'
      ? Math.min(72, Math.max(24, stickSeriesList.length * 14 + 10))
      : Math.min(78, Math.max(54, Math.floor(effectiveHeight * 0.21)))
    : 0;

  const hasResidualSubBand = Boolean(
    !hasSplitLowerPane && residualSeries && residualSeries.points.length >= 2
  );
  const residualGap = hasResidualSubBand ? 10 : 0;
  const residualBandH = hasResidualSubBand
    ? Math.min(82, Math.max(54, Math.floor(effectiveHeight * 0.17)))
    : 0;

  const hasRightMarginLabels = useMemo(
    () => series.some((s) => Boolean(s.rightMarginLabel) && s.points.length > 0),
    [series]
  );

  const spectrumBarH = visibleSpectrumBar ? 8 : 0;
  const margin = {
    top: panelLabelText && panelLabelPlacement === 'outside' ? 28 : 24,
    right: hasRightMarginLabels ? 116 : 24,
    bottom: visibleSpectrumBar ? 62 : tickDir === 'outward' ? 56 : 52,
    left: hideYNums ? 34 : tickDir === 'outward' ? 72 : 68,
  };
  const plotW = Math.max(120, svgWidth - margin.left - margin.right);
  const totalPlotH = Math.max(120, effectiveHeight - margin.top - margin.bottom);
  const availableMainH = Math.max(84, totalPlotH - residualBandH - residualGap - stickBandH);
  const splitGap = hasSplitLowerPane ? 10 : 0;
  const splitLowerH = hasSplitLowerPane ? Math.max(76, Math.floor((availableMainH - splitGap) * 0.48)) : 0;
  const plotH = hasSplitLowerPane
    ? Math.max(84, availableMainH - splitGap - splitLowerH)
    : availableMainH;
  const splitLowerTop = margin.top + plotH + splitGap;
  const splitLowerBottom = splitLowerTop + splitLowerH;
  const residualTop = (hasSplitLowerPane ? splitLowerBottom : margin.top + plotH) + residualGap;
  const residualBottom = residualTop + residualBandH;
  const stickTop = residualBottom;
  const stickBottom = margin.top + totalPlotH;

  // Piecewise X-axis break mapper (disabled safely during log-X or interactive range drags)
  const brokenAxis = useMemo(() => {
    const activeReq = Boolean(
      publicationStyle?.axisBreaksEnabled &&
        (publicationStyle.axisBreaks?.length ?? 0) > 0 &&
        xScale !== 'log' &&
        !activeDragEdge &&
        !dragSelection
    );
    return createBrokenAxisMapper({
      domainMin: xDomain[0],
      domainMax: xDomain[1],
      plotLeft: margin.left,
      plotWidth: plotW,
      reverseX,
      breaks: activeReq ? (publicationStyle?.axisBreaks ?? []) : [],
      gapPx: 12,
    });
  }, [
    publicationStyle?.axisBreaksEnabled,
    publicationStyle?.axisBreaks,
    xScale,
    activeDragEdge,
    dragSelection,
    xDomain,
    margin.left,
    plotW,
    reverseX,
  ]);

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
      const pad = 8;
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
      if (brokenAxis.active) {
        return brokenAxis.mapXClamped(x);
      }
      const span = xDomain[1] - xDomain[0] || 1;
      const frac = (x - xDomain[0]) / span;
      return reverseX
        ? margin.left + (1 - frac) * plotW
        : margin.left + frac * plotW;
    },
    [xDomain, plotW, margin.left, reverseX, xScale, brokenAxis]
  );

  const mapXStrict = useCallback(
    (x: number): number | null => {
      if (xScale !== 'log' && brokenAxis.active) {
        return brokenAxis.mapX(x);
      }
      return mapX(x);
    },
    [xScale, brokenAxis, mapX]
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
      if (xScale !== 'log' && brokenAxis.active) {
        return brokenAxis.unmapX(px);
      }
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
    [xDomain, plotW, margin.left, reverseX, xScale, brokenAxis]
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

  const xTicks = useMemo(() => {
    if (xScale === 'log') return generateLogTicks(xDomain[0], xDomain[1]);
    if (brokenAxis.active) {
      const totalTarget = Math.max(4, Math.floor(plotW / 100));
      const collected: number[] = [];
      for (const seg of brokenAxis.segments) {
        const segPxW = Math.max(1, seg.pxEnd - seg.pxStart);
        const segTarget = Math.max(2, Math.round((segPxW / plotW) * totalTarget));
        const segTicks = generateTicks(seg.dataStart, seg.dataEnd, segTarget);
        for (const t of segTicks) {
          const px = brokenAxis.mapX(t);
          if (px === null) continue;
          const tooCloseToBreak = brokenAxis.breakCentersPx.some((bc) => Math.abs(px - bc) < 11);
          if (!tooCloseToBreak) collected.push(t);
        }
      }
      return collected;
    }
    return generateTicks(xDomain[0], xDomain[1], Math.max(4, Math.floor(plotW / 105)));
  }, [xDomain, plotW, xScale, brokenAxis]);

  const yTicks = useMemo(() => {
    const count = Math.max(4, Math.floor(plotH / 56));
    if (yScale === 'sqrt') return generateSqrtTicks(yDomain[0], yDomain[1], count);
    if (yScale === 'log') return generateLogYTicks(yDomain[0], yDomain[1]);
    return generateTicks(yDomain[0], yDomain[1], count);
  }, [yDomain, plotH, yScale]);

  const xMinorTickPx = useMemo(() => {
    if (minorSub <= 0 || xScale === 'log') return [];
    const out: number[] = [];
    const addSubdivisions = (dMin: number, dMax: number, majorList: number[]) => {
      const inSeg = majorList.filter((t) => t >= dMin - 1e-6 && t <= dMax + 1e-6).sort((a, b) => a - b);
      if (inSeg.length < 2) return;
      const step = inSeg[1] - inSeg[0];
      if (!Number.isFinite(step) || step <= 0) return;
      const minorStep = step / minorSub;
      const start = Math.floor((dMin - inSeg[0]) / minorStep) * minorStep + inSeg[0];
      for (let v = start; v <= dMax + minorStep * 0.25; v += minorStep) {
        if (v < dMin || v > dMax) continue;
        // Skip major ticks
        if (inSeg.some((m) => Math.abs(m - v) < minorStep * 0.2)) continue;
        const px = mapXStrict(v);
        if (px !== null && px >= margin.left + 0.5 && px <= margin.left + plotW - 0.5) {
          out.push(px);
        }
      }
    };
    if (brokenAxis.active) {
      for (const seg of brokenAxis.segments) {
        addSubdivisions(seg.dataStart, seg.dataEnd, xTicks);
      }
    } else {
      addSubdivisions(xDomain[0], xDomain[1], xTicks);
    }
    return out;
  }, [minorSub, xScale, brokenAxis, xTicks, xDomain, mapXStrict, margin.left, plotW]);

  const yMinorTickPx = useMemo(() => {
    if (minorSub <= 0 || yScale !== 'linear' || hideYNums) return [];
    if (yTicks.length < 2) return [];
    const step = yTicks[1] - yTicks[0];
    if (!Number.isFinite(step) || step <= 0) return [];
    const minorStep = step / minorSub;
    const start = Math.floor((yDomain[0] - yTicks[0]) / minorStep) * minorStep + yTicks[0];
    const out: number[] = [];
    for (let v = start; v <= yDomain[1] + minorStep * 0.25; v += minorStep) {
      if (v < yDomain[0] || v > yDomain[1]) continue;
      if (yTicks.some((m) => Math.abs(m - v) < minorStep * 0.2)) continue;
      const py = mapY(v);
      if (py >= margin.top + 0.5 && py <= margin.top + plotH - 0.5) {
        out.push(py);
      }
    }
    return out;
  }, [minorSub, yScale, hideYNums, yTicks, yDomain, mapY, margin.top, plotH]);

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
      dashArray: s.dashArray,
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
          type: tog.swatchType === 'line' ? 'line' : 'sticks',
          dashed: tog.dashed,
          strokeWidth: tog.strokeWidth ?? (tog.swatchType === 'line' ? 2 : undefined),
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
    (
      options?: PlotExportOptions
    ): {
      svg: string;
      width: number;
      height: number;
      svgWidthAttr: string;
      svgHeightAttr: string;
    } | null => {
      const activePreset = publicationStyle?.preset;
      const isJournalExport =
        Boolean(activePreset && activePreset !== 'workbench') &&
        !forcedExportSize &&
        typeof document !== 'undefined';

      if (isJournalExport && activePreset) {
        const dims = getJournalExportDimensions(activePreset, 600);
        const includeTitle = options?.includeTitle ?? false;
        const hideLegendHeader = legendPlacement !== 'top';
        const titleBlockH = includeTitle ? (effectiveSubtitle ? 36 : 22) : 0;
        const estLegendRows =
          !hideLegendHeader && exportLegendItems.length > 0
            ? Math.max(1, Math.ceil(exportLegendItems.length / 3))
            : 0;
        const legendBlockH = estLegendRows > 0 ? estLegendRows * 16 + 8 : 0;
        const headerReserve =
          titleBlockH > 0 || legendBlockH > 0 ? 10 + titleBlockH + legendBlockH + 4 : 0;
        const targetPlotH = Math.max(220, dims.logicalHeight - headerReserve);

        const host = document.createElement('div');
        host.style.position = 'fixed';
        host.style.left = '-100000px';
        host.style.top = '0';
        host.style.width = `${dims.logicalWidth}px`;
        host.style.height = `${targetPlotH}px`;
        host.style.pointerEvents = 'none';
        host.style.visibility = 'hidden';
        document.body.appendChild(host);

        const root = createRoot(host);
        try {
          flushSync(() => {
            root.render(
              <ScientificPlot
                {...props}
                fillHeight={false}
                height={targetPlotH}
                forcedExportSize={{ width: dims.logicalWidth, height: targetPlotH }}
                initialCustomX={customX}
                initialCustomY={customY}
              />
            );
          });
          const offSvg = host.querySelector('svg');
          if (offSvg) {
            return buildPublicationSvg(offSvg, {
              width: dims.logicalWidth,
              height: targetPlotH,
              title,
              subtitle: effectiveSubtitle,
              legendItems: exportLegendItems,
              options,
              journalPreset: activePreset,
              fontFamilySans: typo.sansStack,
              fontFamilyMono: typo.monoStack,
              hideLegendHeader,
            });
          }
        } finally {
          root.unmount();
          if (host.parentNode) {
            host.parentNode.removeChild(host);
          }
        }
      }

      const svg = svgRef.current;
      if (!svg) return null;
      return buildPublicationSvg(svg, {
        width: svgWidth,
        height: effectiveHeight,
        title,
        subtitle: effectiveSubtitle,
        legendItems: exportLegendItems,
        options,
        journalPreset: publicationStyle?.preset,
        fontFamilySans: typo.sansStack,
        fontFamilyMono: typo.monoStack,
        hideLegendHeader: legendPlacement !== 'top',
      });
    },
    [
      props,
      forcedExportSize,
      customX,
      customY,
      svgWidth,
      effectiveHeight,
      title,
      effectiveSubtitle,
      exportLegendItems,
      publicationStyle?.preset,
      typo.sansStack,
      typo.monoStack,
      legendPlacement,
    ]
  );

  // Build SVG polyline path string (splits cleanly across X-axis break gaps with zero bridging)
  const buildPath = useCallback(
    (pts: Point2D[], yMapper: (y: number) => number = mapY) => {
      let d = '';
      let started = false;
      let prevSegIdx = -1;
      const findSegIdx = (x: number) => {
        if (!brokenAxis.active) return 0;
        for (let s = 0; s < brokenAxis.segments.length; s++) {
          const seg = brokenAxis.segments[s];
          if (x >= seg.dataStart - 1e-9 && x <= seg.dataEnd + 1e-9) return s;
        }
        return x < brokenAxis.segments[0].dataStart ? 0 : brokenAxis.segments.length - 1;
      };
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
          started = false;
          prevSegIdx = -1;
          continue;
        }
        const sx = mapXStrict(p.x);
        if (sx === null || !Number.isFinite(sx)) {
          started = false;
          prevSegIdx = -1;
          continue;
        }
        const sy = yMapper(p.y);
        if (!Number.isFinite(sy)) {
          started = false;
          prevSegIdx = -1;
          continue;
        }
        const segIdx = findSegIdx(p.x);
        if (started && brokenAxis.active && segIdx !== prevSegIdx) {
          started = false;
        }
        d += `${started ? 'L' : 'M'}${sx.toFixed(2)},${sy.toFixed(2)}`;
        started = true;
        prevSegIdx = segIdx;
      }
      return d;
    },
    [mapXStrict, mapY, brokenAxis]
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

  // Memoized Waterfall translucent area-fill polygons down to each scan's baselineY
  const areaFillPaths = useMemo(() => {
    const map = new Map<string, string>();
    if (yScale === 'log') return map;
    const findSegIdx = (x: number) => {
      if (!brokenAxis.active) return 0;
      for (let s = 0; s < brokenAxis.segments.length; s++) {
        const seg = brokenAxis.segments[s];
        if (x >= seg.dataStart - 1e-9 && x <= seg.dataEnd + 1e-9) return s;
      }
      return x < brokenAxis.segments[0].dataStart ? 0 : brokenAxis.segments.length - 1;
    };
    for (const s of displaySeriesInfo.series) {
      if (
        !s.areaFillOpacity ||
        s.areaFillOpacity <= 0 ||
        s.baselineY === undefined ||
        s.type === 'sticks' ||
        s.points.length < 2
      ) {
        continue;
      }
      const baseYPx = mapY(s.baselineY);
      if (!Number.isFinite(baseYPx)) continue;
      let d = '';
      let runOpen = false;
      let lastSx = 0;
      let prevSegIdx = -1;
      const closeRun = () => {
        if (runOpen) {
          d += `L${lastSx.toFixed(2)},${baseYPx.toFixed(2)}Z`;
          runOpen = false;
        }
      };
      for (let i = 0; i < s.points.length; i++) {
        const pt = s.points[i];
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
          closeRun();
          prevSegIdx = -1;
          continue;
        }
        const sx = mapXStrict(pt.x);
        if (sx === null || !Number.isFinite(sx)) {
          closeRun();
          prevSegIdx = -1;
          continue;
        }
        const sy = mapY(pt.y);
        if (!Number.isFinite(sy)) {
          closeRun();
          prevSegIdx = -1;
          continue;
        }
        const segIdx = findSegIdx(pt.x);
        if (runOpen && brokenAxis.active && segIdx !== prevSegIdx) {
          closeRun();
        }
        if (!runOpen) {
          d += `M${sx.toFixed(2)},${baseYPx.toFixed(2)}L${sx.toFixed(2)},${sy.toFixed(2)}`;
          runOpen = true;
        } else {
          d += `L${sx.toFixed(2)},${sy.toFixed(2)}`;
        }
        lastSx = sx;
        prevSegIdx = segIdx;
      }
      closeRun();
      if (d) map.set(s.id, d);
    }
    return map;
  }, [displaySeriesInfo.series, yScale, mapY, mapXStrict, brokenAxis]);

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

  // Precompute active inset bounds + inside-plot legend box + panel label rect as obstacles BEFORE annotation layout
  const insideLegendLayout = useMemo(() => {
    const isInsideLegend =
      (legendPlacement === 'inside-box' ||
        legendPlacement === 'inside-top-right' ||
        legendPlacement === 'inside-top-left') &&
      exportLegendItems.length > 0;
    if (!isInsideLegend) return null;

    const items = exportLegendItems.slice(0, 6);
    const fontSize = 9 * typo.scaleFactor;
    const lineH = Math.max(13, Math.round(13.5 * typo.scaleFactor));
    const maxChars = Math.max(...items.map((it) => Math.min(26, it.label.length)));
    const boxW = Math.min(210, Math.max(94, Math.ceil(maxChars * fontSize * 0.56) + 32));
    const boxH = items.length * lineH + 10;
    const hasTopBrackets = shadedBands.some((b) => b.style === 'top-bracket');
    const by =
      margin.top +
      (publicationStyle?.phaseSymbolKey?.length
        ? 26
        : hasTopBrackets
        ? 22
        : 10);

    const minLeft =
      margin.left + (panelLabelText && panelLabelPlacement === 'inside' ? 34 : 10);
    const maxLeft = Math.max(minLeft, margin.left + plotW - boxW - 10);

    // Lightweight inset bounds preview matching zoomInsetLayout / customInsetLayout geometry
    let activeInsetBox: { x: number; y: number; w: number; h: number; corner: InsetCorner } | null =
      null;
    const zCfg = publicationStyle?.zoomInset;
    const cCfg = publicationStyle?.customInset;
    const leftOffset = panelLabelText && panelLabelPlacement === 'inside' ? 32 : 10;
    if (zCfg && zCfg.enabled && zCfg.maxX > zCfg.minX && plotW >= 180 && plotH >= 120) {
      const iw = Math.min(224, Math.max(128, Math.floor(plotW * 0.34)));
      const ih = Math.min(144, Math.max(88, Math.floor(plotH * 0.42)));
      const ix = zCfg.corner === 'top-left' ? margin.left + leftOffset : margin.left + plotW - iw - 10;
      activeInsetBox = { x: ix, y: margin.top + 10, w: iw, h: ih, corner: zCfg.corner };
    } else if (cCfg && cCfg.series && cCfg.series.length > 0 && plotW >= 210 && plotH >= 140) {
      const iw = Math.min(242, Math.max(150, Math.floor(plotW * 0.37)));
      const ih = Math.min(148, Math.max(96, Math.floor(plotH * 0.44)));
      const ix = cCfg.corner === 'top-left' ? margin.left + leftOffset : margin.left + plotW - iw - 10;
      const iy = cCfg.corner === 'bottom-right' ? margin.top + plotH - ih - 10 : margin.top + 10;
      activeInsetBox = { x: ix, y: iy, w: iw, h: ih, corner: cCfg.corner };
    }

    let bx = maxLeft;
    if (legendPlacement === 'inside-top-left') {
      bx = minLeft;
      if (
        activeInsetBox &&
        bx < activeInsetBox.x + activeInsetBox.w + 8 &&
        bx + boxW > activeInsetBox.x - 8 &&
        by < activeInsetBox.y + activeInsetBox.h + 8
      ) {
        bx = Math.min(maxLeft, activeInsetBox.x + activeInsetBox.w + 12);
      }
    } else if (legendPlacement === 'inside-top-right') {
      bx = maxLeft;
      if (
        activeInsetBox &&
        bx < activeInsetBox.x + activeInsetBox.w + 8 &&
        bx + boxW > activeInsetBox.x - 8 &&
        by < activeInsetBox.y + activeInsetBox.h + 8
      ) {
        bx = Math.max(minLeft, activeInsetBox.x - boxW - 12);
      }
    } else {
      const rawCandidates: number[] = [
        maxLeft,
        margin.left + plotW * 0.54 - boxW * 0.5,
        margin.left + plotW * 0.38 - boxW * 0.5,
        margin.left + plotW * 0.25 - boxW * 0.5,
        minLeft,
      ];
      if (activeInsetBox && activeInsetBox.corner === 'top-right') {
        rawCandidates.unshift(activeInsetBox.x - boxW - 14);
      } else if (activeInsetBox && activeInsetBox.corner === 'top-left') {
        rawCandidates.unshift(maxLeft);
      }

      const candidates = rawCandidates
        .map((cx) => Math.max(minLeft, Math.min(maxLeft, cx)))
        .filter((cx, i, arr) => arr.findIndex((o) => Math.abs(o - cx) < 6) === i);

      const scoreCandidate = (cx: number, prefIdx: number): number => {
        let penalty = prefIdx * 0.35;
        if (activeInsetBox) {
          const ix1 = activeInsetBox.x - 8;
          const ix2 = activeInsetBox.x + activeInsetBox.w + 8;
          const iy1 = activeInsetBox.y - 8;
          const iy2 = activeInsetBox.y + activeInsetBox.h + 8;
          if (cx < ix2 && cx + boxW > ix1 && by < iy2 && by + boxH > iy1) {
            penalty += 10000;
          }
        }
        for (const b of shadedBands) {
          const bx1 = mapX(Math.min(b.min, b.max));
          const bx2 = mapX(Math.max(b.min, b.max));
          if (bx1 !== null && bx2 !== null) {
            const l = Math.min(bx1, bx2) - 6;
            const r = Math.max(bx1, bx2) + 6;
            if (cx < r && cx + boxW > l) penalty += 180;
          }
        }
        // Mildly prefer avoiding vertical guide lines so guide labels never crowd the legend
        for (const gl of guideLines) {
          if (gl.axis === 'x') {
            const gx = mapX(gl.value);
            if (gx >= cx - 6 && gx <= cx + boxW + 6) penalty += 60;
          }
        }
        for (const s of series) {
          const pts = s.points;
          const step = Math.max(1, Math.floor(pts.length / 260));
          for (let k = 0; k < pts.length; k += step) {
            const px = mapX(pts[k].x);
            if (px === null) continue;
            if (px >= cx - 4 && px <= cx + boxW + 4) {
              const py = mapY(pts[k].y);
              if (py >= by - 12 && py <= by + boxH + 14) {
                penalty += 25;
              }
            }
          }
        }
        return penalty;
      };

      let bestScore = Infinity;
      candidates.forEach((cx, idx) => {
        const sc = scoreCandidate(cx, idx);
        if (sc < bestScore) {
          bestScore = sc;
          bx = cx;
        }
      });
    }

    return {
      items,
      fontSize,
      lineH,
      boxW,
      boxH,
      bx,
      by,
      rect: { x: bx, y: by, width: boxW, height: boxH } as Rect2D,
    };
  }, [
    legendPlacement,
    exportLegendItems,
    typo.scaleFactor,
    shadedBands,
    margin.top,
    margin.left,
    publicationStyle?.phaseSymbolKey,
    publicationStyle?.zoomInset,
    publicationStyle?.customInset,
    panelLabelText,
    panelLabelPlacement,
    plotW,
    plotH,
    guideLines,
    series,
    mapX,
    mapY,
  ]);

  // Unified obstacle list (inside legend, panel badge, active insets) respected by window badges, guides & labels
  const plotObstacles = useMemo<Rect2D[]>(() => {
    const list: Rect2D[] = [];
    if (panelLabelText && panelLabelPlacement === 'inside') {
      list.push({
        x: margin.left + 6,
        y: margin.top + 3,
        width: Math.max(24, Math.ceil(panelLabelText.length * 8.5 * typo.scaleFactor) + 8),
        height: Math.ceil(16 * typo.scaleFactor),
      });
    }
    if (insideLegendLayout) {
      list.push(insideLegendLayout.rect);
    }
    const leftOffset = panelLabelText && panelLabelPlacement === 'inside' ? 32 : 10;
    const zCfg = publicationStyle?.zoomInset;
    if (zCfg && zCfg.enabled && zCfg.maxX > zCfg.minX && plotW >= 180 && plotH >= 120) {
      const iw = Math.min(224, Math.max(128, Math.floor(plotW * 0.34)));
      const ih = Math.min(144, Math.max(88, Math.floor(plotH * 0.42)));
      const ix = zCfg.corner === 'top-left' ? margin.left + leftOffset : margin.left + plotW - iw - 10;
      list.push({ x: ix, y: margin.top + 10, width: iw, height: ih });
    }
    const cCfg = publicationStyle?.customInset;
    if (cCfg && cCfg.series && cCfg.series.length > 0 && plotW >= 210 && plotH >= 140) {
      const iw = Math.min(242, Math.max(150, Math.floor(plotW * 0.37)));
      const ih = Math.min(148, Math.max(96, Math.floor(plotH * 0.44)));
      const ix = cCfg.corner === 'top-left' ? margin.left + leftOffset : margin.left + plotW - iw - 10;
      const iy = cCfg.corner === 'bottom-right' ? margin.top + plotH - ih - 10 : margin.top + 10;
      list.push({ x: ix, y: iy, width: iw, height: ih });
    }
    if (publicationStyle?.phaseSymbolKey && publicationStyle.phaseSymbolKey.length > 0) {
      list.push({
        x: margin.left + 8,
        y: margin.top + 4,
        width: Math.min(plotW - 16, publicationStyle.phaseSymbolKey.length * 95),
        height: 18,
      });
    }
    return list;
  }, [
    panelLabelText,
    panelLabelPlacement,
    margin.left,
    margin.top,
    typo.scaleFactor,
    insideLegendLayout,
    publicationStyle?.zoomInset,
    publicationStyle?.customInset,
    publicationStyle?.phaseSymbolKey,
    plotW,
    plotH,
  ]);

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
          plotBottom: plotBounds.bottom,
          hasTopBracketBand:
            topBracketBands.length > 0 ||
            overlapsFullBand ||
            Boolean(publicationStyle?.customInset),
          guideXs: visibleGuideXs,
          obstacles: plotObstacles,
        });
      }
    }

    const occupiedInsidePlot: Rect2D[] = [...topBracketLayout.occupied, ...plotObstacles];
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
    publicationStyle?.customInset,
    plotObstacles,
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

  // Floating Zoomed Inset geometry & local coordinate mapping (WYSIWYG in SVG + 600 DPI PNG export)
  const zoomInsetLayout = useMemo(() => {
    const cfg = publicationStyle?.zoomInset;
    if (!cfg || !cfg.enabled || !Number.isFinite(cfg.minX) || !Number.isFinite(cfg.maxX) || cfg.maxX <= cfg.minX) {
      return null;
    }
    if (plotW < 180 || plotH < 120) return null;

    const insetW = Math.min(224, Math.max(128, Math.floor(plotW * 0.34)));
    const insetH = Math.min(144, Math.max(88, Math.floor(plotH * 0.42)));
    const leftOffset = panelLabelText && panelLabelPlacement === 'inside' ? 32 : 10;
    const insetX =
      cfg.corner === 'top-left'
        ? margin.left + leftOffset
        : margin.left + plotW - insetW - 10;
    const insetY = margin.top + 10;

    const padL = 7;
    const padR = 7;
    const padT = 8;
    const padB = 18;
    const innerW = Math.max(40, insetW - padL - padR);
    const innerH = Math.max(30, insetH - padT - padB);
    const innerX = insetX + padL;
    const innerY = insetY + padT;

    // Scan local Y bounds inside [cfg.minX, cfg.maxX]
    let locMinY = Infinity;
    let locMaxY = -Infinity;
    for (const s of displaySeriesInfo.series) {
      if (s.type === 'sticks' || s.includeInAutoScale === false) continue;
      for (const pt of s.points) {
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
        if (pt.x >= cfg.minX && pt.x <= cfg.maxX) {
          if (pt.y < locMinY) locMinY = pt.y;
          if (pt.y > locMaxY) locMaxY = pt.y;
        }
      }
    }
    if (!Number.isFinite(locMinY) || !Number.isFinite(locMaxY)) {
      locMinY = yDomain[0];
      locMaxY = yDomain[1];
    }
    const locSpanY = locMaxY - locMinY || 1;
    const yDomLocal: [number, number] =
      yScale === 'log'
        ? [Math.max(autoBounds.logFloor, locMinY * 0.9), Math.max(autoBounds.logFloor * 10, locMaxY * 1.25)]
        : [locMinY - locSpanY * 0.08, locMaxY + locSpanY * 0.14];

    const spanX = cfg.maxX - cfg.minX || 1;
    const mapIX = (x: number) => {
      const frac = (x - cfg.minX) / spanX;
      return reverseX ? innerX + (1 - frac) * innerW : innerX + frac * innerW;
    };
    const t0 = transformMainY(yDomLocal[0]);
    const t1 = transformMainY(yDomLocal[1]);
    const tSpan = t1 - t0 || 1;
    const mapIY = (y: number) => innerY + innerH - ((transformMainY(y) - t0) / tSpan) * innerH;

    const traces: Array<{
      id: string;
      color: string;
      strokeWidth: number;
      dashArray?: string;
      opacity: number;
      pathD: string;
      areaFillD?: string;
      areaFillOpacity?: number;
    }> = [];

    const padXMargin = spanX * 0.08;
    for (const s of displaySeriesInfo.series) {
      if (s.type === 'sticks' || s.points.length < 2) continue;
      const showLine = !s.type || s.type === 'line' || s.type === 'line-scatter';
      if (!showLine) continue;
      let d = '';
      let started = false;
      let areaD = '';
      let areaOpen = false;
      let lastAreaX = 0;
      const baseYPx =
        s.areaFillOpacity && s.baselineY !== undefined && yScale !== 'log'
          ? Math.min(innerY + innerH, Math.max(innerY, mapIY(s.baselineY)))
          : null;

      for (let i = 0; i < s.points.length; i++) {
        const pt = s.points[i];
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
          started = false;
          if (areaOpen && baseYPx !== null) {
            areaD += `L${lastAreaX.toFixed(2)},${baseYPx.toFixed(2)}Z`;
            areaOpen = false;
          }
          continue;
        }
        if (pt.x < cfg.minX - padXMargin || pt.x > cfg.maxX + padXMargin) {
          started = false;
          if (areaOpen && baseYPx !== null) {
            areaD += `L${lastAreaX.toFixed(2)},${baseYPx.toFixed(2)}Z`;
            areaOpen = false;
          }
          continue;
        }
        const sx = mapIX(pt.x);
        const sy = mapIY(pt.y);
        d += `${started ? 'L' : 'M'}${sx.toFixed(2)},${sy.toFixed(2)}`;
        started = true;
        if (baseYPx !== null) {
          if (!areaOpen) {
            areaD += `M${sx.toFixed(2)},${baseYPx.toFixed(2)}L${sx.toFixed(2)},${sy.toFixed(2)}`;
            areaOpen = true;
          } else {
            areaD += `L${sx.toFixed(2)},${sy.toFixed(2)}`;
          }
          lastAreaX = sx;
        }
      }
      if (areaOpen && baseYPx !== null) {
        areaD += `L${lastAreaX.toFixed(2)},${baseYPx.toFixed(2)}Z`;
      }
      if (d) {
        traces.push({
          id: s.id,
          color: s.color,
          strokeWidth: Math.max(0.95, (s.strokeWidth ?? 1.5) * 0.9),
          dashArray: s.dashArray ?? (s.dashed ? '5 3' : undefined),
          opacity: s.opacity ?? 1,
          pathD: d,
          areaFillD: areaD || undefined,
          areaFillOpacity: s.areaFillOpacity,
        });
      }
    }

    const insetTicks = generateTicks(cfg.minX, cfg.maxX, 3).filter(
      (t) => t >= cfg.minX - 1e-6 && t <= cfg.maxX + 1e-6
    );
    const localGuides = guideLines
      .filter((gl) => gl.axis === 'x' && gl.value >= cfg.minX && gl.value <= cfg.maxX)
      .map((gl, idx) => ({
        id: `ig-${idx}`,
        px: mapIX(gl.value),
        color: gl.color ?? '#94A3B8',
        dashed: gl.dashed !== false,
      }));

    // Callout box on main plot
    const mainX1 = mapX(cfg.minX);
    const mainX2 = mapX(cfg.maxX);
    const calloutX = Math.max(margin.left, Math.min(mainX1, mainX2));
    const calloutRight = Math.min(margin.left + plotW, Math.max(mainX1, mainX2));
    const calloutW = Math.max(4, calloutRight - calloutX);
    const calloutTop = Math.max(margin.top + 3, mapY(locMaxY) - 6);
    const calloutBottom = Math.min(margin.top + plotH - 3, mapY(locMinY) + 4);
    const calloutH = Math.max(14, calloutBottom - calloutTop);

    return {
      cfg,
      insetX,
      insetY,
      insetW,
      insetH,
      innerX,
      innerY,
      innerW,
      innerH,
      traces,
      insetTicks,
      localGuides,
      mapIX,
      calloutX,
      calloutTop,
      calloutW,
      calloutH,
    };
  }, [
    publicationStyle?.zoomInset,
    plotW,
    plotH,
    panelLabelText,
    panelLabelPlacement,
    margin.left,
    margin.top,
    displaySeriesInfo.series,
    yDomain,
    yScale,
    autoBounds.logFloor,
    reverseX,
    transformMainY,
    guideLines,
    mapX,
    mapY,
  ]);

  // Custom floating data inset layout (Tauc Raw DRS/Urbach, BET BJH Pore Dist./BET Linear)
  const customInsetLayout = useMemo(() => {
    const cfg = publicationStyle?.customInset;
    if (!cfg || !cfg.series || cfg.series.length === 0) return null;
    if (plotW < 210 || plotH < 140) return null;

    const validSeries = cfg.series
      .map((s) => ({
        ...s,
        points: s.points.filter(
          (p) =>
            Number.isFinite(p.x) &&
            Number.isFinite(p.y) &&
            (cfg.xScale !== 'log' || p.x > 0)
        ),
      }))
      .filter((s) => s.points.length >= 2);
    if (validSeries.length === 0) return null;

    const insetW = Math.min(242, Math.max(150, Math.floor(plotW * 0.37)));
    const insetH = Math.min(148, Math.max(96, Math.floor(plotH * 0.44)));
    const leftOffset = panelLabelText && panelLabelPlacement === 'inside' ? 32 : 10;
    const insetX =
      cfg.corner === 'top-left'
        ? margin.left + leftOffset
        : margin.left + plotW - insetW - 10;
    const insetY =
      cfg.corner === 'bottom-right'
        ? margin.top + plotH - insetH - 10
        : margin.top + 10;

    const padLeft = cfg.yLabel ? 32 : 20;
    const padRight = 8;
    const padTop = cfg.title ? 16 : 8;
    const specBarH = cfg.visibleSpectrumBar ? 5 : 0;
    const padBottom = (cfg.xLabel ? 26 : 16) + specBarH;
    const innerX = insetX + padLeft;
    const innerY = insetY + padTop;
    const innerW = Math.max(40, insetW - padLeft - padRight);
    const innerH = Math.max(30, insetH - padTop - padBottom);

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const s of validSeries) {
      for (const p of s.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
    }
    if (!Number.isFinite(minX) || !Number.isFinite(maxX) || maxX <= minX) return null;
    if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return null;
    const ySpan = maxY - minY || 1;
    const yLo = minY - ySpan * 0.06;
    const yHi = maxY + ySpan * 0.1;

    const isLogX = cfg.xScale === 'log' && minX > 0;
    const logMin = isLogX ? Math.log10(minX) : 0;
    const logMax = isLogX ? Math.log10(maxX) : 1;
    const mapIX = (x: number): number => {
      if (isLogX) {
        const lx = Math.log10(Math.max(minX, x));
        return innerX + ((lx - logMin) / (logMax - logMin || 1)) * innerW;
      }
      return innerX + ((x - minX) / (maxX - minX || 1)) * innerW;
    };
    const mapIY = (y: number): number =>
      innerY + innerH - ((y - yLo) / (yHi - yLo || 1)) * innerH;

    const traces = validSeries.map((s) => {
      let pathD = '';
      let areaD = '';
      let firstX = 0;
      let lastX = 0;
      const baseY = mapIY(Math.max(yLo, 0));
      const markerPts: Array<{ cx: number; cy: number }> = [];
      const markerStep = Math.max(1, Math.floor(s.points.length / 26));
      for (let i = 0; i < s.points.length; i++) {
        const px = mapIX(s.points[i].x);
        const py = mapIY(s.points[i].y);
        if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
        if (!pathD) {
          pathD = `M${px.toFixed(1)},${py.toFixed(1)}`;
          firstX = px;
          areaD = `M${px.toFixed(1)},${baseY.toFixed(1)}L${px.toFixed(1)},${py.toFixed(1)}`;
        } else {
          pathD += `L${px.toFixed(1)},${py.toFixed(1)}`;
          areaD += `L${px.toFixed(1)},${py.toFixed(1)}`;
        }
        lastX = px;
        if ((s.type === 'scatter' || s.type === 'line-scatter') && i % markerStep === 0) {
          markerPts.push({ cx: px, cy: py });
        }
      }
      if (areaD) {
        areaD += `L${lastX.toFixed(1)},${baseY.toFixed(1)}L${firstX.toFixed(1)},${baseY.toFixed(1)}Z`;
      }
      return {
        id: s.id,
        color: s.color,
        type: s.type ?? 'line',
        strokeWidth: s.strokeWidth ?? 1.25,
        dashed: s.dashed,
        hollowMarkers: s.hollowMarkers,
        areaFillOpacity: s.areaFillOpacity,
        pathD,
        areaD,
        markerPts,
      };
    });

    const xTicks = isLogX
      ? [1, 2, 5, 10, 20, 50, 100].filter((v) => v >= minX * 0.98 && v <= maxX * 1.02)
      : generateTicks(minX, maxX, 3).filter((t) => t >= minX - 1e-6 && t <= maxX + 1e-6);
    const yTicks = generateTicks(yLo, yHi, 2).filter((t) => t >= yLo - 1e-6 && t <= yHi + 1e-6);

    const localGuides = (cfg.guideLines ?? []).map((gl, idx) => ({
      id: `cig-${idx}`,
      axis: gl.axis,
      pos: gl.axis === 'x' ? mapIX(gl.value) : mapIY(gl.value),
      color: gl.color ?? '#94A3B8',
      dashed: gl.dashed !== false,
    }));

    return {
      cfg,
      insetX,
      insetY,
      insetW,
      insetH,
      innerX,
      innerY,
      innerW,
      innerH,
      specBarH,
      traces,
      xTicks,
      yTicks,
      localGuides,
      mapIX,
      mapIY,
      isLogX,
    };
  }, [
    publicationStyle?.customInset,
    plotW,
    plotH,
    panelLabelText,
    panelLabelPlacement,
    margin.left,
    margin.top,
  ]);

  // Precomputed stamped phase symbols (● ▲ ■ ◆ ★ ▼) with deterministic collision tracking
  const placedPhaseStamps = useMemo(() => {
    const raw = publicationStyle?.stampedPhaseSymbols;
    if (!raw || raw.length === 0) return [];
    const fontSize = 10.5 * typo.scaleFactor;
    const placed: Array<{
      id: string;
      sx: number;
      sy: number;
      symbol: PhaseSymbol;
      color: string;
      rect: Rect2D;
    }> = [];
    const occupied: Rect2D[] = [
      ...plotObstacles,
      ...annotationLayouts.placedAnnotations.map((p) => p.rect),
      ...Array.from(annotationLayouts.verticalGuideById.values()).map((g) => g.rect),
    ];
    if (annotationLayouts.windowBadge && !annotationLayouts.windowBadge.anchoredAboveSpine) {
      occupied.push(annotationLayouts.windowBadge.rect);
    }

    for (const stamp of raw) {
      const sx = mapXStrict(stamp.twoTheta);
      if (sx === null || sx < margin.left + 6 || sx > margin.left + plotW - 6) continue;
      let sy = Math.max(margin.top + 14, mapY(stamp.intensity) - 8 - stamp.stackIndex * 12);
      const halfW = Math.max(6, fontSize * 0.62);
      const symH = Math.max(11, fontSize * 1.15);
      let rect: Rect2D = { x: sx - halfW, y: sy - symH + 2, width: halfW * 2, height: symH };
      // If another symbol or obstacle overlaps at the same Y, stack cleanly upward
      let guard = 0;
      while (occupied.some((occ) => rectsOverlap(rect, occ, 2)) && sy - 12 >= margin.top + 12 && guard < 4) {
        sy -= 12;
        rect = { x: sx - halfW, y: sy - symH + 2, width: halfW * 2, height: symH };
        guard++;
      }
      if (occupied.some((occ) => rectsOverlap(rect, occ, 1.5))) continue;
      occupied.push(rect);
      placed.push({ id: stamp.id, sx, sy, symbol: stamp.symbol, color: stamp.color, rect });
    }
    return placed;
  }, [
    publicationStyle?.stampedPhaseSymbols,
    typo.scaleFactor,
    plotObstacles,
    annotationLayouts,
    mapXStrict,
    margin.left,
    margin.top,
    plotW,
    mapY,
  ]);

  // Vertical (hkl) peak labels rendered directly above experimental peaks in Bragg-tick mode
  // Respects stamped phase symbols (≥10px clearance above highest symbol), legend, insets, point callouts, and peer labels
  const verticalPeakHklLabels = useMemo(() => {
    if (!hasStickSubBand || refTrackStyle !== 'bragg-ticks' || hklOrientation !== 'vertical') {
      return [];
    }
    const primary = displaySeriesInfo.series.find((s) => s.type !== 'sticks' && s.points.length > 0);
    if (!primary) return [];

    const fontSize = 9 * typo.scaleFactor;
    const candidates: Array<{
      id: string;
      x: number;
      sx: number;
      baseY: number;
      label: string;
      color: string;
      intensity: number;
    }> = [];

    for (const stick of stickSeriesList) {
      for (let i = 0; i < stick.points.length; i++) {
        const pt = stick.points[i];
        const lbl = stick.stickLabels?.[i];
        if (!lbl || pt.y < 0.12) continue;
        const sx = mapXStrict(pt.x);
        if (sx === null || sx < margin.left + 10 || sx > margin.left + plotW - 10) continue;
        // Find local max intensity in primary curve within ±0.45° of reference position
        let localMaxY = -Infinity;
        for (const dp of primary.points) {
          if (Math.abs(dp.x - pt.x) <= 0.45 && Number.isFinite(dp.y) && dp.y > localMaxY) {
            localMaxY = dp.y;
          }
        }
        if (!Number.isFinite(localMaxY)) continue;
        candidates.push({
          id: `vphkl-${stick.id}-${i}`,
          x: pt.x,
          sx,
          baseY: mapY(localMaxY) - 8,
          label: lbl,
          color: stick.color,
          intensity: pt.y,
        });
      }
    }

    candidates.sort((a, b) => b.intensity - a.intensity);
    const occupied: Rect2D[] = [
      ...plotObstacles,
      ...placedPhaseStamps.map((s) => s.rect),
      ...annotationLayouts.placedAnnotations.map((p) => p.rect),
      ...Array.from(annotationLayouts.verticalGuideById.values()).map((g) => g.rect),
    ];
    if (annotationLayouts.windowBadge && !annotationLayouts.windowBadge.anchoredAboveSpine) {
      occupied.push(annotationLayouts.windowBadge.rect);
    }
    if (zoomInsetLayout) {
      occupied.push({
        x: zoomInsetLayout.insetX - 4,
        y: zoomInsetLayout.insetY - 4,
        width: zoomInsetLayout.insetW + 8,
        height: zoomInsetLayout.insetH + 8,
      });
    }

    const placed: Array<{
      id: string;
      x: number;
      sx: number;
      sy: number;
      label: string;
      color: string;
      intensity: number;
    }> = [];

    for (const c of candidates) {
      const estLen = Math.max(24, Math.ceil(c.label.length * fontSize * 0.65) + 4);
      const halfThick = Math.max(6, fontSize * 0.65);

      // Check if stamped phase symbols sit on this peak — start ≥10px above highest symbol
      const nearStamps = placedPhaseStamps.filter((st) => Math.abs(st.sx - c.sx) <= 13);
      const preferredSy =
        nearStamps.length > 0
          ? Math.min(...nearStamps.map((st) => st.rect.y)) - 10
          : c.baseY;

      // Candidate placements: directly above symbol/peak, or slight horizontal offset if top-clipped
      const attempts: Array<{ sx: number; sy: number }> = [
        { sx: c.sx, sy: preferredSy },
      ];
      if (preferredSy - estLen < margin.top + 4) {
        const clampedTopSy = Math.min(margin.top + plotH - 8, margin.top + estLen + 6);
        // Try flanking right/left of the peak/symbol so tall peaks near top spine still get 0-overlap labels
        attempts.push({ sx: c.sx + 13, sy: clampedTopSy });
        attempts.push({ sx: c.sx - 13, sy: clampedTopSy });
        attempts.push({ sx: c.sx + 20, sy: clampedTopSy });
        attempts.push({ sx: c.sx - 20, sy: clampedTopSy });
      } else {
        attempts.push({ sx: c.sx + 13, sy: preferredSy });
        attempts.push({ sx: c.sx - 13, sy: preferredSy });
      }

      for (const att of attempts) {
        if (att.sx < margin.left + halfThick + 2 || att.sx > margin.left + plotW - halfThick - 2) {
          continue;
        }
        if (att.sy - estLen < margin.top + 3 || att.sy > margin.top + plotH - 4) {
          continue;
        }
        const rect: Rect2D = {
          x: att.sx - halfThick,
          y: att.sy - estLen,
          width: halfThick * 2,
          height: estLen,
        };
        if (!occupied.some((occ) => rectsOverlap(rect, occ, 2.5))) {
          occupied.push(rect);
          placed.push({
            id: c.id,
            x: c.x,
            sx: att.sx,
            sy: att.sy,
            label: c.label,
            color: c.color,
            intensity: c.intensity,
          });
          break;
        }
      }
      if (placed.length >= 14) break;
    }
    return placed;
  }, [
    hasStickSubBand,
    refTrackStyle,
    hklOrientation,
    displaySeriesInfo.series,
    stickSeriesList,
    mapXStrict,
    margin.left,
    margin.top,
    plotW,
    plotH,
    mapY,
    typo.scaleFactor,
    plotObstacles,
    placedPhaseStamps,
    annotationLayouts,
    zoomInsetLayout,
  ]);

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
      {/* Unified Plot Frame Toolbar (suppressed during headless off-screen journal export) */}
      {!forcedExportSize && (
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
          toolbarBeforeExport={toolbarBeforeExport}
          journalPreset={publicationStyle?.preset}
        />
      )}

      {/* Optional Axis Range Controls */}
      {!forcedExportSize && showRangeControls && (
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

      {/* Minimal Inline Legend + Optional Clickable Per-Phase Visibility Toggles (hidden when legendPlacement !== 'top') */}
      {!forcedExportSize &&
        legendPlacement === 'top' &&
        (legendItems.length > 0 || legendToggleSeries.length > 0) && (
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
              title={
                tog.title ??
                (tog.visible
                  ? `Hide ${tog.label} reference sticks`
                  : `Show ${tog.label} reference sticks`)
              }
              className={`min-h-[24px] inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-[3px] border text-[11px] transition-colors ${
                tog.visible
                  ? 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--ink-primary)] hover:border-[var(--border-control)]'
                  : 'border-dashed border-[var(--border-hairline)] bg-transparent text-[var(--ink-muted)] line-through hover:border-[var(--border-control)] hover:text-[var(--ink-primary)]'
              }`}
            >
              {tog.swatchType === 'line' ? (
                <span
                  className="inline-block w-3.5 h-0 shrink-0"
                  style={{
                    borderTop: `${tog.strokeWidth ?? 2}px ${tog.dashed ? 'dashed' : 'solid'} ${
                      tog.color
                    }`,
                    opacity: tog.visible ? 1 : 0.45,
                  }}
                />
              ) : (
                <span
                  className="inline-block w-1.5 h-2.5 border-l-2 shrink-0"
                  style={{ borderColor: tog.color, opacity: tog.visible ? 1 : 0.45 }}
                />
              )}
              <span className="font-medium truncate max-w-[180px]">{tog.label}</span>
            </button>
          ))}

          <span className="ml-auto text-[10px] font-mono text-[var(--ink-muted)] hidden md:inline">
            {onRangeSelect
              ? interactionMode === 'select'
                ? 'Drag horizontally to set window · Esc to pan'
                : highlightRange
                ? 'Drag edges · Scroll zoom · ←/→ step (Shift: peaks)'
                : 'Scroll zoom · ←/→ step (Shift: peaks)'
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
            {zoomInsetLayout && (
              <clipPath id={`${clipId}-inset`}>
                <rect
                  x={zoomInsetLayout.innerX}
                  y={zoomInsetLayout.innerY}
                  width={zoomInsetLayout.innerW}
                  height={zoomInsetLayout.innerH}
                />
              </clipPath>
            )}
            {customInsetLayout && (
              <clipPath id={`${clipId}-custom-inset`}>
                <rect
                  x={customInsetLayout.innerX}
                  y={customInsetLayout.innerY}
                  width={customInsetLayout.innerW}
                  height={customInsetLayout.innerH}
                />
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

          {/* Ultra-faint archival gridlines (suppressed in journal Off mode) */}
          {showGridlines && (
            <g stroke="#EFEFEC" strokeWidth="1">
              {xTicks.map((t) => {
                const px = mapXStrict(t);
                if (px === null || px < margin.left - 0.5 || px > margin.left + plotW + 0.5) return null;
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
              {!hideYNums &&
                yTicks.map((t) => {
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
          )}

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
              const areaFillD = areaFillPaths.get(s.id) ?? '';
              const effectiveDash = s.dashArray ?? (s.dashed ? '6 4' : undefined);

              return (
                <g key={s.id} opacity={s.opacity ?? 1}>
                  {areaFillD && s.areaFillOpacity && (
                    <path
                      data-testid="waterfall-area-fill"
                      d={areaFillD}
                      fill={s.color}
                      fillOpacity={s.areaFillOpacity}
                      stroke="none"
                    />
                  )}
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
                      strokeDasharray={effectiveDash}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}
                  {showMarkers &&
                    s.points.map((pt, idx) => {
                      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
                      const cx = mapXStrict(pt.x);
                      if (cx === null) return null;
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

            {/* Vertical 90°-rotated (hkl) labels directly above matched peaks in Bragg-tick mode */}
            {verticalPeakHklLabels.length > 0 && (
              <g data-testid="vertical-peak-hkl-labels">
                {verticalPeakHklLabels.map((lbl) => (
                  <text
                    key={lbl.id}
                    data-plot-annotation="true"
                    data-font="mono"
                    x={lbl.sx}
                    y={lbl.sy}
                    transform={`rotate(-90 ${lbl.sx.toFixed(1)} ${lbl.sy.toFixed(1)})`}
                    textAnchor="start"
                    dominantBaseline="central"
                    fontSize={9 * typo.scaleFactor}
                    fontWeight={600}
                    fontFamily={typo.monoStack}
                    fill={lbl.color}
                    stroke="#FFFFFF"
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                    style={{ paintOrder: 'stroke' }}
                  >
                    {lbl.label}
                  </text>
                ))}
              </g>
            )}

            {/* Multi-phase geometric symbol stamps above detected experimental peaks (●, ▲, ■, ◆, ★, ▼) */}
            {placedPhaseStamps.length > 0 && (
              <g data-testid="phase-symbol-stamps">
                {placedPhaseStamps.map((stamp) => (
                  <text
                    key={stamp.id}
                    data-plot-annotation="true"
                    x={stamp.sx}
                    y={stamp.sy}
                    textAnchor="middle"
                    fontSize={10.5 * typo.scaleFactor}
                    fontWeight={700}
                    fill={stamp.color}
                    stroke="#FFFFFF"
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                    style={{ paintOrder: 'stroke' }}
                  >
                    {stamp.symbol}
                  </text>
                ))}
              </g>
            )}

            {/* Collision-Free Callout Annotations (Horizontal or Vertical 90° with crisp leader lines) */}
            {publicationStyle?.annotationOrientation === 'vertical' ? (
              <g data-testid="vertical-band-annotations">
                {(() => {
                  const placedX: number[] = [];
                  return annotations
                    .filter((a) => Number.isFinite(a.x) && Number.isFinite(a.y))
                    .map((a, idx) => {
                      const ax = mapX(a.x);
                      if (ax === null || ax < margin.left + 6 || ax > margin.left + plotW - 6) {
                        return null;
                      }
                      const ay = mapY(a.y);
                      // Small horizontal nudge if two vertical labels are < 12px apart
                      let lx = ax;
                      for (const prevX of placedX) {
                        if (Math.abs(lx - prevX) < 12) {
                          lx = prevX + (lx >= prevX ? 12 : -12);
                        }
                      }
                      lx = Math.max(margin.left + 8, Math.min(margin.left + plotW - 8, lx));
                      placedX.push(lx);

                      const leaderLen = 14;
                      const estTextLen = Math.max(46, a.label.length * 5.7 * typo.scaleFactor);
                      const spaceBelow = margin.top + plotH - (ay + leaderLen + 4);
                      const spaceAbove = ay - leaderLen - 4 - margin.top;
                      const wantsBelow =
                        a.placement === 'below' ||
                        a.placement === 'below-right' ||
                        ay < margin.top + 54;
                      const placeBelow =
                        wantsBelow && (spaceBelow >= estTextLen || spaceBelow >= spaceAbove);
                      const lyEnd = placeBelow
                        ? Math.min(margin.top + plotH - 8, ay + leaderLen)
                        : Math.max(margin.top + 10, ay - leaderLen);
                      const textY = placeBelow ? lyEnd + 3 : lyEnd - 3;
                      const color = a.color ?? '#141413';
                      return (
                        <g key={`va-${idx}`}>
                          <line
                            x1={ax}
                            y1={ay}
                            x2={lx}
                            y2={lyEnd}
                            stroke={color}
                            strokeOpacity={0.65}
                            strokeWidth={0.85}
                            strokeDasharray="2 1.5"
                          />
                          <circle cx={ax} cy={ay} r={2.6} fill={color} stroke="#FFFFFF" strokeWidth={1.1} />
                          <text
                            data-plot-annotation="true"
                            data-font="mono"
                            transform={`translate(${lx + 3}, ${textY}) rotate(-90)`}
                            textAnchor={placeBelow ? 'end' : 'start'}
                            fontSize={9.2 * typo.scaleFactor}
                            fontWeight={600}
                            fontFamily={typo.monoStack}
                            fill={color}
                            stroke="#FFFFFF"
                            strokeWidth={2.8}
                            strokeLinejoin="round"
                            style={{ paintOrder: 'stroke' }}
                          >
                            {a.label}
                          </text>
                        </g>
                      );
                    });
                })()}
              </g>
            ) : (
              annotationLayouts.placedAnnotations.map((pa) => (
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
                    fontSize={10.5 * typo.scaleFactor}
                    fontWeight={600}
                    fontFamily={typo.monoStack}
                    fill={pa.color}
                    stroke="#FFFFFF"
                    strokeWidth={3.5}
                    strokeLinejoin="round"
                    style={{ paintOrder: 'stroke' }}
                  >
                    {pa.label}
                  </text>
                </g>
              ))
            )}

            {/* Zoom Inset Dashed Callout Box on Main Plot */}
            {zoomInsetLayout && zoomInsetLayout.cfg.showCalloutBox && (() => {
              const {
                calloutX,
                calloutTop,
                calloutW,
                calloutH,
                insetX,
                insetY,
                insetW,
                insetH,
              } = zoomInsetLayout;
              const calloutMidX = calloutX + calloutW / 2;
              const connectToRight = insetX > calloutMidX;
              const startX = connectToRight ? calloutX + calloutW : calloutX;
              const endX = connectToRight ? insetX : insetX + insetW;
              const endY = insetY + insetH * 0.5;
              return (
                <g data-testid="zoom-inset-callout" pointerEvents="none">
                  <rect
                    x={calloutX}
                    y={calloutTop}
                    width={calloutW}
                    height={calloutH}
                    fill="#18181B"
                    fillOpacity={0.03}
                    stroke="#575753"
                    strokeWidth={0.9}
                    strokeDasharray="3 2.5"
                  />
                  <line
                    x1={startX}
                    y1={calloutTop + Math.min(18, calloutH * 0.35)}
                    x2={endX}
                    y2={endY}
                    stroke="#575753"
                    strokeWidth={0.8}
                    strokeDasharray="3 2.5"
                    strokeOpacity={0.75}
                  />
                </g>
              );
            })()}

            {/* Log-scale clipped-negative honesty notice */}
            {autoBounds.hasClippedLogNegatives && (
              <text
                data-testid="log-clipped-note"
                x={margin.left + 8}
                y={margin.top + plotH - 7}
                fontSize={9}
                fontFamily={typo.monoStack}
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
          {hasResidualSubBand && residualSeries && (() => {
            const visibleMainTickYs = !hideYNums
              ? yTicks
                  .map((t) => mapY(t))
                  .filter((py) => py >= margin.top - 0.5 && py <= margin.top + plotH + 0.5)
              : [];
            const lowestMainTickY =
              visibleMainTickYs.length > 0 ? Math.max(...visibleMainTickYs) : -Infinity;
            return (
              <g data-testid="residual-subaxis">
                {/* Crisp white 10px gutter separating main plot box from residual sub-axis */}
                {residualGap > 0 && (
                  <rect
                    x={margin.left - effectiveFrameStroke}
                    y={margin.top + plotH}
                    width={plotW + effectiveFrameStroke * 2}
                    height={residualGap}
                    fill="#FFFFFF"
                  />
                )}
                {/* Bottom spine on main plot above the residual gap */}
                <line
                  x1={margin.left}
                  y1={margin.top + plotH}
                  x2={margin.left + plotW}
                  y2={margin.top + plotH}
                  stroke="#141413"
                  strokeWidth={effectiveFrameStroke}
                />
                {/* Horizontal top spine on residual track */}
                <line
                  x1={margin.left}
                  y1={residualTop}
                  x2={margin.left + plotW}
                  y2={residualTop}
                  stroke="#141413"
                  strokeWidth={effectiveFrameStroke}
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
                {/* Symmetric Y ticks (+max, 0, -max) with collision suppression near main 0 tick */}
                {[residualDomain.maxAbs, 0, -residualDomain.maxAbs].map((val, idx) => {
                  const ty = mapResidualY(val);
                  const suppressLabel = val > 0 && Math.abs(ty - lowestMainTickY) < 16;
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
                      {!suppressLabel && (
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
                      )}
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
            );
          })()}

          {/* Dedicated Lower Reference Stick / Bragg Tick Sub-Band */}
          {hasStickSubBand && (
            <g data-testid={refTrackStyle === 'bragg-ticks' ? 'bragg-tick-track' : 'bar-jcpds-track'}>
              {/* Horizontal divider separating upper panels from reference track */}
              <line
                x1={margin.left}
                y1={stickTop}
                x2={margin.left + plotW}
                y2={stickTop}
                stroke="#141413"
                strokeWidth={Math.min(1.25, effectiveFrameStroke)}
              />
              {!hideYNums && (
                <text
                  x={margin.left - 8}
                  y={stickTop + stickBandH / 2 + 3}
                  textAnchor="end"
                  fontSize={9.5 * typo.scaleFactor}
                  fontWeight={600}
                  fontFamily={typo.sansStack}
                  fill="#575753"
                >
                  {refTrackStyle === 'bragg-ticks' ? 'Bragg' : 'Ref.'}
                </text>
              )}

              <g clipPath={`url(#${clipId}-sticks)`}>
                {refTrackStyle === 'bragg-ticks' ? (
                  (() => {
                    const rowH = Math.max(12, Math.floor((stickBandH - 6) / Math.max(1, stickSeriesList.length)));
                    const tickH = Math.min(9, Math.max(6, rowH - 4));
                    return stickSeriesList.map((s, rowIdx) => {
                      const rowCenterY = stickTop + 4 + rowIdx * rowH + rowH / 2;
                      const y1 = rowCenterY - tickH / 2;
                      const y2 = rowCenterY + tickH / 2;
                      const tagText = s.codTag ?? s.label.replace(/^Ref:\s*/i, '').slice(0, 18);
                      return (
                        <g key={s.id} opacity={s.opacity ?? 0.95}>
                          {s.points.map((pt, idx) => {
                            const sx = mapXStrict(pt.x);
                            if (sx === null || sx < margin.left - 2 || sx > margin.left + plotW + 2) return null;
                            const isHovered =
                              hoverInfo?.hoveredStick?.seriesId === s.id &&
                              hoverInfo?.hoveredStick?.index === idx;
                            return (
                              <line
                                key={`${s.id}-bt-${idx}`}
                                x1={sx}
                                y1={y1}
                                x2={sx}
                                y2={y2}
                                stroke={s.color}
                                strokeWidth={isHovered ? 2.5 : Math.max(1.25, (s.strokeWidth ?? 1.45) * 0.85)}
                              />
                            );
                          })}
                          {tagText && (
                            <text
                              x={margin.left + plotW - 5}
                              y={rowCenterY + 3}
                              textAnchor="end"
                              fontSize={8 * typo.scaleFactor}
                              fontWeight={600}
                              fontFamily={typo.sansStack}
                              fill={s.color}
                              stroke="#FAFAF8"
                              strokeWidth={2.5}
                              style={{ paintOrder: 'stroke' }}
                            >
                              {tagText}
                            </text>
                          )}
                        </g>
                      );
                    });
                  })()
                ) : (
                  (() => {
                    const isVertHkl = hklOrientation === 'vertical';
                    const maxStickPx = isVertHkl
                      ? Math.max(14, stickBandH - 36)
                      : Math.max(18, stickBandH - 22);
                    // Pre-filter collision-free vertical stick labels inside bar-jcpds track
                    const vertStickLabelSet = new Set<string>();
                    if (isVertHkl) {
                      const cands: Array<{ key: string; sx: number; intensity: number }> = [];
                      for (const s of stickSeriesList) {
                        for (let i = 0; i < s.points.length; i++) {
                          const pt = s.points[i];
                          const lbl = s.stickLabels?.[i];
                          if (!lbl || pt.y < 0.09) continue;
                          const sx = mapXStrict(pt.x);
                          if (sx === null || sx < margin.left + 8 || sx > margin.left + plotW - 8) continue;
                          cands.push({ key: `${s.id}::${i}`, sx, intensity: pt.y });
                        }
                      }
                      cands.sort((a, b) => b.intensity - a.intensity);
                      const placedXs: number[] = [];
                      for (const c of cands) {
                        if (placedXs.some((px) => Math.abs(px - c.sx) < 10.5)) continue;
                        placedXs.push(c.sx);
                        vertStickLabelSet.add(c.key);
                      }
                    }

                    return stickSeriesList.map((s, sIdx) => {
                      const scale = s.stickScale ?? 1;
                      const tagText =
                        publicationStyle && publicationStyle.preset !== 'workbench'
                          ? s.codTag ?? s.label.replace(/^Ref:\s*/i, '').slice(0, 20)
                          : null;

                      return (
                        <g key={s.id} opacity={s.opacity ?? 0.92}>
                          {s.points.map((pt, idx) => {
                            const sx = mapXStrict(pt.x);
                            if (sx === null || sx < margin.left - 2 || sx > margin.left + plotW + 2) return null;
                            const topY = stickBottom - Math.max(5, pt.y * scale * maxStickPx);
                            const key = `${s.id}::${idx}`;
                            const placedLbl = !isVertHkl ? annotationLayouts.stickLabelsByKey.get(key) : undefined;
                            const vertLbl =
                              isVertHkl && vertStickLabelSet.has(key) ? s.stickLabels?.[idx] : undefined;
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
                                {vertLbl && (
                                  <text
                                    data-plot-annotation="true"
                                    data-font="mono"
                                    x={sx}
                                    y={topY - 3}
                                    transform={`rotate(-90 ${sx.toFixed(1)} ${(topY - 3).toFixed(1)})`}
                                    textAnchor="start"
                                    dominantBaseline="central"
                                    fontSize={8 * typo.scaleFactor}
                                    fontFamily={typo.monoStack}
                                    fill={s.color}
                                    stroke="#FAFAF8"
                                    strokeWidth={2}
                                    style={{ paintOrder: 'stroke' }}
                                  >
                                    {vertLbl}
                                  </text>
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
                                      fontSize={8.5 * typo.scaleFactor}
                                      fontFamily={typo.monoStack}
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
                          {tagText && sIdx < 3 && (
                            <text
                              x={margin.left + plotW - 5}
                              y={stickTop + 11 + sIdx * 11}
                              textAnchor="end"
                              fontSize={8 * typo.scaleFactor}
                              fontWeight={600}
                              fontFamily={typo.sansStack}
                              fill={s.color}
                              stroke="#FAFAF8"
                              strokeWidth={2.5}
                              style={{ paintOrder: 'stroke' }}
                            >
                              {tagText}
                            </text>
                          )}
                        </g>
                      );
                    });
                  })()
                )}
              </g>
            </g>
          )}

          {/* Scientific Axis Frame: 4-Sided Closed Box or Open L-Axis */}
          {axisBox === 'closed-box' ? (
            hasResidualSubBand && residualGap > 0 ? (
              <g data-testid="plot-frame-box" fill="none" stroke="#141413" strokeWidth={effectiveFrameStroke}>
                <rect x={margin.left} y={margin.top} width={plotW} height={plotH} />
                <rect x={margin.left} y={residualTop} width={plotW} height={stickBottom - residualTop} />
              </g>
            ) : (
              <rect
                data-testid="plot-frame-box"
                x={margin.left}
                y={margin.top}
                width={plotW}
                height={totalPlotH}
                fill="none"
                stroke="#141413"
                strokeWidth={effectiveFrameStroke}
              />
            )
          ) : (
            <g data-testid="plot-frame-l-axis" stroke="#141413" strokeWidth={effectiveFrameStroke} strokeLinecap="square">
              <line x1={margin.left} y1={margin.top} x2={margin.left} y2={margin.top + plotH} />
              {hasResidualSubBand && residualGap > 0 ? (
                <line x1={margin.left} y1={residualTop} x2={margin.left} y2={stickBottom} />
              ) : (
                <line x1={margin.left} y1={margin.top + plotH} x2={margin.left} y2={stickBottom} />
              )}
              <line x1={margin.left} y1={stickBottom} x2={margin.left + plotW} y2={stickBottom} />
            </g>
          )}

          {/* Piecewise X-Axis Break Marks (`//`) on Bottom (and Top if Closed Box) Spines */}
          {brokenAxis.active && brokenAxis.breakCentersPx.length > 0 && (
            <g data-testid="axis-break-marks">
              {brokenAxis.breakCentersPx.map((cx, bIdx) => (
                <g key={`brk-${bIdx}`} data-testid="axis-break-mark">
                  {/* Subtle clean white vertical gap inside the plot so traces & grids separate cleanly */}
                  <rect
                    x={cx - 4.5}
                    y={margin.top + 1}
                    width={9}
                    height={Math.max(10, totalPlotH - 2)}
                    fill="#FFFFFF"
                    fillOpacity={0.92}
                  />
                  {/* Bottom spine white mask + double-slash // */}
                  <rect x={cx - 6} y={stickBottom - 5} width={12} height={10} fill="#FFFFFF" />
                  <line
                    x1={cx - 4.5}
                    y1={stickBottom + 5}
                    x2={cx - 1}
                    y2={stickBottom - 5}
                    stroke="#141413"
                    strokeWidth={effectiveFrameStroke}
                  />
                  <line
                    x1={cx + 1}
                    y1={stickBottom + 5}
                    x2={cx + 4.5}
                    y2={stickBottom - 5}
                    stroke="#141413"
                    strokeWidth={effectiveFrameStroke}
                  />
                  {/* Top spine double-slash // when 4-sided Closed Box is active */}
                  {axisBox === 'closed-box' && (
                    <>
                      <rect x={cx - 6} y={margin.top - 5} width={12} height={10} fill="#FFFFFF" />
                      <line
                        x1={cx - 4.5}
                        y1={margin.top + 5}
                        x2={cx - 1}
                        y2={margin.top - 5}
                        stroke="#141413"
                        strokeWidth={effectiveFrameStroke}
                      />
                      <line
                        x1={cx + 1}
                        y1={margin.top + 5}
                        x2={cx + 4.5}
                        y2={margin.top - 5}
                        stroke="#141413"
                        strokeWidth={effectiveFrameStroke}
                      />
                    </>
                  )}
                </g>
              ))}
            </g>
          )}

          {/* Panel Label (e.g. "(a)" or bold "a") */}
          {panelLabelText && (
            <text
              data-testid="figure-panel-label"
              x={panelLabelPlacement === 'outside' ? Math.max(8, margin.left - 18) : margin.left + 8}
              y={panelLabelPlacement === 'outside' ? margin.top - 8 : margin.top + 16}
              fontSize={(panelLabelPlacement === 'outside' ? 13 : 12) * typo.scaleFactor}
              fontWeight={700}
              fontFamily={typo.sansStack}
              fill="#141413"
              stroke={panelLabelPlacement === 'inside' ? '#FFFFFF' : 'none'}
              strokeWidth={panelLabelPlacement === 'inside' ? 3 : 0}
              style={panelLabelPlacement === 'inside' ? { paintOrder: 'stroke' } : undefined}
            >
              {panelLabelText}
            </text>
          )}

          {/* Inline Multi-Phase Symbol Key (e.g. ● LiCoO₂ (COD 1534995)  ★ Pt (COD 1011103)) */}
          {publicationStyle?.phaseSymbolKey && publicationStyle.phaseSymbolKey.length > 0 && (() => {
            const keyItems = publicationStyle.phaseSymbolKey.slice(0, 5);
            const startX =
              margin.left +
              (panelLabelText && panelLabelPlacement === 'inside' ? 34 : 10) +
              (zoomInsetLayout && zoomInsetLayout.cfg.corner === 'top-left' ? zoomInsetLayout.insetW + 12 : 0);
            const startY = margin.top + 15;
            let cursorX = startX;
            const rendered = keyItems.map((ki) => {
              const txt = `${ki.symbol} ${ki.label}`;
              const w = Math.ceil(txt.length * 5.8 * typo.scaleFactor) + 12;
              const xPos = cursorX;
              cursorX += w;
              return { ...ki, txt, xPos };
            });
            const totalW = Math.min(plotW - (startX - margin.left) - 6, cursorX - startX + 4);
            if (totalW < 40) return null;
            return (
              <g data-testid="phase-symbol-key">
                <rect
                  x={startX - 4}
                  y={startY - 10}
                  width={totalW}
                  height={15}
                  rx={2}
                  fill="#FFFFFF"
                  fillOpacity={0.9}
                />
                {rendered.map((item) =>
                  item.xPos < margin.left + plotW - 24 ? (
                    <text
                      key={item.id}
                      x={item.xPos}
                      y={startY}
                      fontSize={9 * typo.scaleFactor}
                      fontWeight={600}
                      fontFamily={typo.sansStack}
                      fill={item.color}
                    >
                      {item.txt}
                    </text>
                  ) : null
                )}
              </g>
            );
          })()}

          {/* Inside-Plot Archival Legend Box (inside-box | inside-top-right | inside-top-left) */}
          {insideLegendLayout &&
            (() => {
              const { items, fontSize, lineH, boxW, boxH, bx, by } = insideLegendLayout;
              return (
                <g data-testid="inside-plot-legend">
                  <rect
                    x={bx}
                    y={by}
                    width={boxW}
                    height={boxH}
                    rx={1.5}
                    fill="#FFFFFF"
                    fillOpacity={0.94}
                    stroke="#D4D4CE"
                    strokeWidth={0.85}
                  />
                  {items.map((item, idx) => {
                    const rowY = by + 11 + idx * lineH;
                    const dash = item.dashArray ?? (item.dashed ? '4 2.5' : undefined);
                    return (
                      <g key={`il-${idx}`}>
                        {item.type === 'sticks' ? (
                          <line
                            x1={bx + 12}
                            y1={rowY - 5}
                            x2={bx + 12}
                            y2={rowY + 2}
                            stroke={item.color}
                            strokeWidth={1.75}
                          />
                        ) : item.type === 'scatter' || item.type === 'line-scatter' ? (
                          <>
                            {item.type === 'line-scatter' && (
                              <line
                                x1={bx + 7}
                                y1={rowY - 2.5}
                                x2={bx + 21}
                                y2={rowY - 2.5}
                                stroke={item.color}
                                strokeWidth={1.25}
                                strokeDasharray={dash}
                              />
                            )}
                            <circle
                              cx={bx + 14}
                              cy={rowY - 2.5}
                              r={3}
                              fill={item.hollowMarkers ? '#FFFFFF' : item.color}
                              stroke={item.color}
                              strokeWidth={1.4}
                            />
                          </>
                        ) : (
                          <line
                            x1={bx + 7}
                            y1={rowY - 2.5}
                            x2={bx + 21}
                            y2={rowY - 2.5}
                            stroke={item.color}
                            strokeWidth={Math.min(2.2, item.strokeWidth ?? 1.5)}
                            strokeDasharray={dash}
                            strokeOpacity={item.opacity ?? 1}
                          />
                        )}
                        <text
                          x={bx + 26}
                          y={rowY + 0.5}
                          fontSize={fontSize}
                          fontWeight={500}
                          fontFamily={typo.sansStack}
                          fill="#141413"
                        >
                          {item.label.length > 26 ? `${item.label.slice(0, 25)}…` : item.label}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })()}

          {/* Floating Zoomed Inset Mini-Plot (100% WYSIWYG vector SVG + 600 DPI PNG export) */}
          {zoomInsetLayout && (
            <g data-testid="figure-zoom-inset">
              <rect
                x={zoomInsetLayout.insetX}
                y={zoomInsetLayout.insetY}
                width={zoomInsetLayout.insetW}
                height={zoomInsetLayout.insetH}
                fill="#FFFFFF"
                stroke="#141413"
                strokeWidth={effectiveFrameStroke}
              />
              <g clipPath={`url(#${clipId}-inset)`}>
                {zoomInsetLayout.localGuides.map((lg) => (
                  <line
                    key={lg.id}
                    x1={lg.px}
                    y1={zoomInsetLayout.innerY}
                    x2={lg.px}
                    y2={zoomInsetLayout.innerY + zoomInsetLayout.innerH}
                    stroke={lg.color}
                    strokeWidth={0.9}
                    strokeDasharray={lg.dashed ? '3 2.5' : undefined}
                  />
                ))}
                {zoomInsetLayout.traces.map((tr) => (
                  <g key={`it-${tr.id}`} opacity={tr.opacity}>
                    {tr.areaFillD && tr.areaFillOpacity && (
                      <path
                        d={tr.areaFillD}
                        fill={tr.color}
                        fillOpacity={tr.areaFillOpacity}
                        stroke="none"
                      />
                    )}
                    <path
                      d={tr.pathD}
                      fill="none"
                      stroke={tr.color}
                      strokeWidth={tr.strokeWidth}
                      strokeDasharray={tr.dashArray}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  </g>
                ))}
              </g>
              {/* Inset local X baseline & tick marks */}
              <line
                x1={zoomInsetLayout.insetX}
                y1={zoomInsetLayout.innerY + zoomInsetLayout.innerH}
                x2={zoomInsetLayout.insetX + zoomInsetLayout.insetW}
                y2={zoomInsetLayout.innerY + zoomInsetLayout.innerH}
                stroke="#141413"
                strokeWidth={0.75}
              />
              {zoomInsetLayout.insetTicks.map((t) => {
                const tx = zoomInsetLayout.mapIX(t);
                if (tx < zoomInsetLayout.innerX - 1 || tx > zoomInsetLayout.innerX + zoomInsetLayout.innerW + 1) {
                  return null;
                }
                const by = zoomInsetLayout.innerY + zoomInsetLayout.innerH;
                return (
                  <g key={`itk-${t}`}>
                    <line x1={tx} y1={by} x2={tx} y2={by - 3.5} stroke="#141413" strokeWidth={0.8} />
                    <text
                      x={tx}
                      y={by + 11.5}
                      textAnchor="middle"
                      fontSize={8 * typo.scaleFactor}
                      fontFamily={typo.monoStack}
                      fill="#575753"
                    >
                      {formatTickValue(t, 1)}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Custom Floating Secondary Data Inset (Tauc Raw DRS/Urbach, BET BJH/BET Linear) */}
          {customInsetLayout && (
            <g data-testid="figure-custom-inset">
              <rect
                x={customInsetLayout.insetX}
                y={customInsetLayout.insetY}
                width={customInsetLayout.insetW}
                height={customInsetLayout.insetH}
                fill="#FFFFFF"
                stroke="#141413"
                strokeWidth={Math.max(1, effectiveFrameStroke * 0.9)}
              />
              {customInsetLayout.cfg.title && (
                <text
                  x={customInsetLayout.innerX + customInsetLayout.innerW / 2}
                  y={customInsetLayout.insetY + 11}
                  textAnchor="middle"
                  fontSize={8 * typo.scaleFactor}
                  fontWeight={600}
                  fontFamily={typo.sansStack}
                  fill="#141413"
                >
                  {customInsetLayout.cfg.title}
                </text>
              )}
              <rect
                x={customInsetLayout.innerX}
                y={customInsetLayout.innerY}
                width={customInsetLayout.innerW}
                height={customInsetLayout.innerH}
                fill="#FFFFFF"
                stroke="#141413"
                strokeWidth={0.75}
              />
              <g clipPath={`url(#${clipId}-custom-inset)`}>
                {customInsetLayout.localGuides.map((gl) =>
                  gl.axis === 'x' ? (
                    <line
                      key={gl.id}
                      x1={gl.pos}
                      y1={customInsetLayout.innerY}
                      x2={gl.pos}
                      y2={customInsetLayout.innerY + customInsetLayout.innerH}
                      stroke={gl.color}
                      strokeWidth={0.85}
                      strokeDasharray={gl.dashed ? '3 2' : undefined}
                    />
                  ) : (
                    <line
                      key={gl.id}
                      x1={customInsetLayout.innerX}
                      y1={gl.pos}
                      x2={customInsetLayout.innerX + customInsetLayout.innerW}
                      y2={gl.pos}
                      stroke={gl.color}
                      strokeWidth={0.85}
                      strokeDasharray={gl.dashed ? '3 2' : undefined}
                    />
                  )
                )}
                {customInsetLayout.traces.map((tr) => (
                  <g key={`ci-${tr.id}`}>
                    {tr.areaD && tr.areaFillOpacity && (
                      <path
                        d={tr.areaD}
                        fill={tr.color}
                        fillOpacity={tr.areaFillOpacity}
                        stroke="none"
                      />
                    )}
                    {tr.type !== 'scatter' && tr.pathD && (
                      <path
                        d={tr.pathD}
                        fill="none"
                        stroke={tr.color}
                        strokeWidth={tr.strokeWidth}
                        strokeDasharray={tr.dashed ? '4 2.5' : undefined}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    )}
                    {tr.markerPts.map((pt, mIdx) => (
                      <circle
                        key={`cm-${mIdx}`}
                        cx={pt.cx}
                        cy={pt.cy}
                        r={2.2}
                        fill={tr.hollowMarkers ? '#FFFFFF' : tr.color}
                        stroke={tr.color}
                        strokeWidth={1.1}
                      />
                    ))}
                  </g>
                ))}
              </g>
              {/* Optional Visible Spectrum Bar (380–750 nm) inside Raw UV-Vis/DRS inset */}
              {customInsetLayout.cfg.visibleSpectrumBar && (() => {
                const vx1 = Math.max(
                  customInsetLayout.innerX,
                  Math.min(customInsetLayout.innerX + customInsetLayout.innerW, customInsetLayout.mapIX(380))
                );
                const vx2 = Math.max(
                  customInsetLayout.innerX,
                  Math.min(customInsetLayout.innerX + customInsetLayout.innerW, customInsetLayout.mapIX(750))
                );
                const vw = Math.max(0, vx2 - vx1);
                if (vw < 4) return null;
                return (
                  <g data-testid="inset-visible-spectrum-bar">
                    <defs>
                      <linearGradient id={`${clipId}-inset-vis-grad`} x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#7C3AED" />
                        <stop offset="22%" stopColor="#2563EB" />
                        <stop offset="45%" stopColor="#10B981" />
                        <stop offset="68%" stopColor="#EAB308" />
                        <stop offset="85%" stopColor="#F97316" />
                        <stop offset="100%" stopColor="#DC2626" />
                      </linearGradient>
                    </defs>
                    <rect
                      x={vx1}
                      y={customInsetLayout.innerY + customInsetLayout.innerH + 1}
                      width={vw}
                      height={customInsetLayout.specBarH - 1}
                      fill={`url(#${clipId}-inset-vis-grad)`}
                      opacity={0.78}
                    />
                  </g>
                );
              })()}
              {/* Inset X Ticks */}
              {customInsetLayout.xTicks.map((t) => {
                const tx = customInsetLayout.mapIX(t);
                if (
                  tx < customInsetLayout.innerX - 1 ||
                  tx > customInsetLayout.innerX + customInsetLayout.innerW + 1
                ) {
                  return null;
                }
                const by = customInsetLayout.innerY + customInsetLayout.innerH;
                return (
                  <g key={`cxtk-${t}`}>
                    <line x1={tx} y1={by} x2={tx} y2={by - 3} stroke="#141413" strokeWidth={0.75} />
                    <text
                      x={tx}
                      y={by + customInsetLayout.specBarH + 9.5}
                      textAnchor="middle"
                      fontSize={7.5 * typo.scaleFactor}
                      fontFamily={typo.monoStack}
                      fill="#575753"
                    >
                      {customInsetLayout.isLogX ? String(t) : formatTickValue(t, 1)}
                    </text>
                  </g>
                );
              })}
              {/* Inset Y Ticks */}
              {customInsetLayout.yTicks.slice(0, 3).map((t) => {
                const ty = customInsetLayout.mapIY(t);
                if (
                  ty < customInsetLayout.innerY + 2 ||
                  ty > customInsetLayout.innerY + customInsetLayout.innerH - 2
                ) {
                  return null;
                }
                return (
                  <g key={`cytk-${t}`}>
                    <line
                      x1={customInsetLayout.innerX}
                      y1={ty}
                      x2={customInsetLayout.innerX + 3}
                      y2={ty}
                      stroke="#141413"
                      strokeWidth={0.75}
                    />
                  </g>
                );
              })}
              {/* Inset X & Y Axis Labels */}
              {customInsetLayout.cfg.xLabel && (
                <text
                  x={customInsetLayout.innerX + customInsetLayout.innerW / 2}
                  y={customInsetLayout.insetY + customInsetLayout.insetH - 4}
                  textAnchor="middle"
                  fontSize={7.5 * typo.scaleFactor}
                  fontWeight={600}
                  fontFamily={typo.sansStack}
                  fill="#141413"
                >
                  {customInsetLayout.cfg.xLabel}
                </text>
              )}
              {customInsetLayout.cfg.yLabel && (
                <text
                  transform={`translate(${customInsetLayout.insetX + 10}, ${
                    customInsetLayout.innerY + customInsetLayout.innerH / 2
                  }) rotate(-90)`}
                  textAnchor="middle"
                  fontSize={7.2 * typo.scaleFactor}
                  fontWeight={600}
                  fontFamily={typo.sansStack}
                  fill="#141413"
                >
                  {customInsetLayout.cfg.yLabel}
                </text>
              )}
            </g>
          )}

          {/* Inline Publication Metrics Callout Box (Raman I_D/I_G & L_a, Tauc E_g, BET S_BET & IUPAC) */}
          {publicationStyle?.metricsCallout &&
            publicationStyle.metricsCallout.lines.length > 0 &&
            (() => {
              const mc = publicationStyle.metricsCallout;
              const fontSize = 8.8 * typo.scaleFactor;
              const lineH = Math.max(12.5, Math.round(13 * typo.scaleFactor));
              const allRows = mc.title ? [mc.title, ...mc.lines] : mc.lines;
              const maxLen = Math.max(...allRows.map((l) => l.length));
              const boxW = Math.min(224, Math.max(114, Math.ceil(maxLen * fontSize * 0.6) + 16));
              const boxH = allRows.length * lineH + 10;

              const minX =
                margin.left + (panelLabelText && panelLabelPlacement === 'inside' ? 34 : 10);
              const maxX = Math.max(minX, margin.left + plotW - boxW - 10);
              const topY = margin.top + 10;
              const botY = Math.max(topY, margin.top + plotH - boxH - 10);

              const activeInset = zoomInsetLayout
                ? {
                    x: zoomInsetLayout.insetX,
                    y: zoomInsetLayout.insetY,
                    w: zoomInsetLayout.insetW,
                    h: zoomInsetLayout.insetH,
                  }
                : customInsetLayout
                ? {
                    x: customInsetLayout.insetX,
                    y: customInsetLayout.insetY,
                    w: customInsetLayout.insetW,
                    h: customInsetLayout.insetH,
                  }
                : null;

              const legendShowsInside =
                legendPlacement === 'inside-box' ||
                legendPlacement === 'inside-top-right' ||
                legendPlacement === 'inside-top-left';

              const slots: Array<{ x: number; y: number; pref: number }> = [
                { x: maxX, y: botY, pref: mc.preferredCorner === 'bottom-right' ? 0 : 2 },
                { x: maxX, y: topY, pref: mc.preferredCorner === 'top-right' ? 0 : 1 },
                { x: minX, y: topY, pref: mc.preferredCorner === 'top-left' ? 0 : 2 },
                { x: minX, y: botY, pref: 3 },
                { x: Math.max(minX, Math.min(maxX, margin.left + plotW * 0.5 - boxW * 0.5)), y: topY, pref: 3 },
              ];

              const scoreSlot = (slot: { x: number; y: number; pref: number }): number => {
                let p = slot.pref * 4;
                if (activeInset) {
                  if (
                    slot.x < activeInset.x + activeInset.w + 8 &&
                    slot.x + boxW > activeInset.x - 8 &&
                    slot.y < activeInset.y + activeInset.h + 8 &&
                    slot.y + boxH > activeInset.y - 8
                  ) {
                    p += 10000;
                  }
                }
                if (legendShowsInside && slot.y === topY) {
                  if (
                    (legendPlacement === 'inside-top-right' && slot.x === maxX) ||
                    (legendPlacement === 'inside-top-left' && slot.x === minX) ||
                    (legendPlacement === 'inside-box' && slot.x === maxX && !activeInset)
                  ) {
                    p += 500;
                  }
                }
                for (const s of series) {
                  const pts = s.points;
                  const step = Math.max(1, Math.floor(pts.length / 220));
                  for (let k = 0; k < pts.length; k += step) {
                    const px = mapX(pts[k].x);
                    if (px === null) continue;
                    if (px >= slot.x - 4 && px <= slot.x + boxW + 4) {
                      const py = mapY(pts[k].y);
                      if (py >= slot.y - 6 && py <= slot.y + boxH + 6) {
                        p += 20;
                      }
                    }
                  }
                }
                return p;
              };

              let chosen = slots[0];
              let best = Infinity;
              for (const s of slots) {
                const sc = scoreSlot(s);
                if (sc < best) {
                  best = sc;
                  chosen = s;
                }
              }

              return (
                <g data-testid="figure-metrics-callout">
                  <rect
                    x={chosen.x}
                    y={chosen.y}
                    width={boxW}
                    height={boxH}
                    rx={1.5}
                    fill="#FFFFFF"
                    fillOpacity={0.95}
                    stroke="#141413"
                    strokeOpacity={0.55}
                    strokeWidth={0.85}
                  />
                  {allRows.map((line, idx) => {
                    const isTitle = Boolean(mc.title) && idx === 0;
                    return (
                      <text
                        key={`mc-${idx}`}
                        x={chosen.x + 8}
                        y={chosen.y + 11.5 + idx * lineH}
                        fontSize={isTitle ? fontSize * 0.96 : fontSize}
                        fontWeight={isTitle ? 700 : 500}
                        fontFamily={isTitle ? typo.sansStack : typo.monoStack}
                        fill="#141413"
                      >
                        {line}
                      </text>
                    );
                  })}
                </g>
              );
            })()}

          {/* Waterfall Stack Right-Margin Trace Labels (preserved in SVG & 300/600 DPI PNG exports) */}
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
                    fontSize={9.5 * typo.scaleFactor}
                    fontWeight={600}
                    fontFamily={typo.sansStack}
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
                fontFamily={typo.monoStack}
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

          {/* Major & Minor Axis Ticks (Inward or Outward, optional Mirrored Top/Right) */}
          <g stroke="#141413" strokeWidth={Math.max(0.95, effectiveFrameStroke * 0.85)}>
            {/* Minor X ticks */}
            {xMinorTickPx.map((px, idx) => (
              <g key={`xmt-${idx}`} strokeWidth={Math.max(0.7, effectiveFrameStroke * 0.65)}>
                <line
                  x1={px}
                  y1={stickBottom}
                  x2={px}
                  y2={tickDir === 'inward' ? stickBottom - 2.6 : stickBottom + 2.6}
                />
                {mirroredTicks && (
                  <line
                    x1={px}
                    y1={margin.top}
                    x2={px}
                    y2={tickDir === 'inward' ? margin.top + 2.4 : margin.top - 2.4}
                  />
                )}
              </g>
            ))}

            {/* Minor Y ticks */}
            {yMinorTickPx.map((py, idx) => (
              <g key={`ymt-${idx}`} strokeWidth={Math.max(0.7, effectiveFrameStroke * 0.65)}>
                <line
                  x1={margin.left}
                  y1={py}
                  x2={tickDir === 'inward' ? margin.left + 2.6 : margin.left - 2.6}
                  y2={py}
                />
                {mirroredTicks && (
                  <line
                    x1={margin.left + plotW}
                    y1={py}
                    x2={tickDir === 'inward' ? margin.left + plotW - 2.4 : margin.left + plotW + 2.4}
                    y2={py}
                  />
                )}
              </g>
            ))}

            {/* Major X ticks */}
            {xTicks.map((t) => {
              const px = mapXStrict(t);
              if (px === null || px < margin.left - 0.5 || px > margin.left + plotW + 0.5) return null;
              return (
                <g key={`xt-${t}`}>
                  <line
                    x1={px}
                    y1={stickBottom}
                    x2={px}
                    y2={tickDir === 'inward' ? stickBottom - 5 : stickBottom + 5}
                  />
                  {mirroredTicks && (
                    <line
                      x1={px}
                      y1={margin.top}
                      x2={px}
                      y2={tickDir === 'inward' ? margin.top + 4 : margin.top - 4}
                    />
                  )}
                  <text
                    x={px}
                    y={stickBottom + (visibleSpectrumBar ? 24 : tickDir === 'outward' ? 20 : 17)}
                    textAnchor="middle"
                    stroke="none"
                    className="tick-label"
                    data-font="mono"
                    fontSize={10.5 * typo.scaleFactor}
                    fontFamily={typo.monoStack}
                    fill="#575753"
                  >
                    {formatTickValue(t, xTickDecimals)}
                  </text>
                </g>
              );
            })}

            {/* Major Y ticks (hidden cleanly when Hide Y-Axis Tick Numbers is active for stacked XRD) */}
            {!hideYNums &&
              yTicks.map((t) => {
                const py = mapY(t);
                if (py < margin.top - 0.5 || py > margin.top + plotH + 0.5) return null;
                return (
                  <g key={`yt-${t}`}>
                    <line
                      x1={margin.left}
                      y1={py}
                      x2={tickDir === 'inward' ? margin.left + 5 : margin.left - 5}
                      y2={py}
                    />
                    {mirroredTicks && (
                      <line
                        x1={margin.left + plotW}
                        y1={py}
                        x2={tickDir === 'inward' ? margin.left + plotW - 4 : margin.left + plotW + 4}
                        y2={py}
                      />
                    )}
                    <text
                      x={margin.left - (tickDir === 'outward' ? 10 : 8)}
                      y={py + 3.5}
                      textAnchor="end"
                      stroke="none"
                      className="tick-label"
                      data-font="mono"
                      fontSize={10.5 * typo.scaleFactor}
                      fontFamily={typo.monoStack}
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
            fontSize={11.5 * typo.scaleFactor}
            fontWeight={600}
            fontFamily={typo.sansStack}
            fill="#141413"
          >
            {xLabel}
          </text>

          <text
            x={hideYNums ? 14 : 16}
            y={margin.top + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 ${hideYNums ? 14 : 16} ${margin.top + plotH / 2})`}
            className="axis-title"
            fontSize={11.5 * typo.scaleFactor}
            fontWeight={600}
            fontFamily={typo.sansStack}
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
