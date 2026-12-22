/**
 * PhaseLab v1.3.0 — Publication Figure Studio data model, journal presets,
 * color palettes, physical export sizing (300/600 DPI), piecewise X-axis break
 * mapping, and multi-phase peak symbol matching.
 *
 * Pure TypeScript module (zero React/DOM dependencies) so every calculation is
 * unit-tested via `node:test` and shared identically between live SVG rendering
 * and publication SVG / 600 DPI PNG export.
 */

export type JournalPresetId =
  | 'workbench'
  | 'acs-single'
  | 'acs-double'
  | 'nature'
  | 'elsevier'
  | 'poster';

export type FigurePaletteId =
  | 'archival'
  | 'nature-npg'
  | 'acs-classic'
  | 'okabe-ito'
  | 'grayscale';

export type AxisBoxStyle = 'l-axis' | 'closed-box';
export type TickDirection = 'inward' | 'outward';
export type MinorTickSubdivision = 0 | 2 | 5;
export type GridlineStyle = 'subtle' | 'off';
export type FigureFontFamily = 'plex' | 'helvetica' | 'serif';
export type FigureFontScale = 'compact' | 'standard' | 'large';
export type PanelLabelPlacement = 'inside' | 'outside';
export type LegendPlacement = 'top' | 'right-inline' | 'inside-box' | 'hidden';
export type HklOrientation = 'horizontal' | 'vertical';
export type RefTrackStyle = 'bar-jcpds' | 'bragg-ticks';
export type InsetCorner = 'top-right' | 'top-left';
export type PhaseSymbol = '●' | '▲' | '■' | '◆' | '★' | '▼';

export const PHASE_SYMBOLS: readonly PhaseSymbol[] = ['●', '▲', '■', '◆', '★', '▼'] as const;

export interface ShiftGuideEntry {
  id: string;
  twoTheta: number;
  label: string;
  color?: string;
}

export interface AxisBreakInterval {
  id: string;
  start: number;
  end: number;
}

export interface ZoomInsetConfig {
  enabled: boolean;
  minTwoTheta: number;
  maxTwoTheta: number;
  corner: InsetCorner;
  showCalloutBox: boolean;
}

export interface XrdFigureStyle {
  preset: JournalPresetId;
  palette: FigurePaletteId;
  /** Remember last chosen non-workbench journal preset for 1-click "Pub Mode" toggle */
  lastJournalPreset: Exclude<JournalPresetId, 'workbench'>;

  // Frame & Axes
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

  // Curve Styling
  strokeWidth: number; // 0.8 to 2.5 px
  waterfallAreaFill: boolean;
  legendPlacement: LegendPlacement;

  // Publication Annotations
  hklOrientation: HklOrientation;
  stampPhaseSymbols: boolean;
  refTrackStyle: RefTrackStyle;
  shiftGuides: ShiftGuideEntry[];

  // Floating Zoomed Inset & X-Axis Breaks
  zoomInset: ZoomInsetConfig;
  axisBreaksEnabled: boolean;
  axisBreaks: AxisBreakInterval[];
}

export interface JournalPresetSpec {
  id: JournalPresetId;
  label: string;
  shortLabel: string;
  description: string;
  /** Physical export dimensions in millimeters (null for screen-proportional Workbench) */
  widthMm: number | null;
  heightMm: number | null;
  /** Preferred SVG physical unit attribute ('mm' | 'in' | 'px') */
  physicalUnit: 'mm' | 'in' | 'px';
  /** Base point size hint */
  baseFontPt: number;
  /** Whether transparent background is recommended */
  preferTransparent?: boolean;
  /** Style overrides applied when selecting this preset */
  style: Omit<
    XrdFigureStyle,
    'preset' | 'lastJournalPreset' | 'shiftGuides' | 'zoomInset' | 'axisBreaksEnabled' | 'axisBreaks'
  >;
}

export interface FigurePaletteSpec {
  id: FigurePaletteId;
  label: string;
  colors: readonly string[];
  /** Optional SVG stroke-dasharray per trace index (used for Grayscale Print) */
  dashArrays?: readonly (string | undefined)[];
}

export const FIGURE_PALETTES: Record<FigurePaletteId, FigurePaletteSpec> = {
  archival: {
    id: 'archival',
    label: 'Archival (Default)',
    colors: [
      '#1E3A5F',
      '#0F766E',
      '#B45309',
      '#6D28D9',
      '#BE123C',
      '#0369A1',
      '#3F6212',
      '#9D174D',
      '#475569',
    ],
  },
  'nature-npg': {
    id: 'nature-npg',
    label: 'Nature (NPG)',
    colors: [
      '#3C5488',
      '#E64B35',
      '#00A087',
      '#4DBBD5',
      '#F39B7F',
      '#8491B4',
      '#91D1C2',
      '#DC0000',
      '#7E6148',
    ],
  },
  'acs-classic': {
    id: 'acs-classic',
    label: 'ACS Classic',
    colors: [
      '#1F2937',
      '#C81E1E',
      '#1D4ED8',
      '#047857',
      '#B45309',
      '#6D28D9',
      '#0E7490',
      '#9F1239',
      '#4B5563',
    ],
  },
  'okabe-ito': {
    id: 'okabe-ito',
    label: 'Okabe-Ito (Colorblind)',
    colors: [
      '#0072B2',
      '#D55E00',
      '#009E73',
      '#CC79A7',
      '#E69F00',
      '#56B4E9',
      '#000000',
      '#7F6000',
      '#5B2C6F',
    ],
  },
  grayscale: {
    id: 'grayscale',
    label: 'Grayscale Print',
    colors: [
      '#111111',
      '#3F3F46',
      '#52525B',
      '#27272A',
      '#71717A',
      '#18181B',
      '#52525B',
      '#3F3F46',
      '#27272A',
    ],
    dashArrays: [
      undefined,
      '6 3',
      '2 2.5',
      '8 3 2 3',
      '4 2',
      '10 3',
      '2 2 2 5',
      '6 2 2 2 2 2',
      undefined,
    ],
  },
};

export const JOURNAL_PRESETS: Record<JournalPresetId, JournalPresetSpec> = {
  workbench: {
    id: 'workbench',
    label: 'Workbench (Default)',
    shortLabel: 'Workbench',
    description: 'Archival PhaseLab desktop layout',
    widthMm: null,
    heightMm: null,
    physicalUnit: 'px',
    baseFontPt: 10,
    style: {
      palette: 'archival',
      axisBox: 'closed-box',
      mirroredTicks: true,
      tickDirection: 'inward',
      minorTicks: 0,
      gridlines: 'subtle',
      hideYNumbers: false,
      frameStrokeWidth: 1.0,
      fontFamily: 'plex',
      fontScale: 'standard',
      panelLabel: '',
      panelLabelPlacement: 'inside',
      strokeWidth: 1.7,
      waterfallAreaFill: false,
      legendPlacement: 'top',
      hklOrientation: 'horizontal',
      stampPhaseSymbols: false,
      refTrackStyle: 'bar-jcpds',
    },
  },
  'acs-single': {
    id: 'acs-single',
    label: 'ACS Single-Column (3.33 in)',
    shortLabel: 'ACS 1-Col',
    description: '84.6 × 65 mm · 9 pt sans · 1.25 px box · inward ticks',
    widthMm: 84.6,
    heightMm: 65,
    physicalUnit: 'in',
    baseFontPt: 9,
    style: {
      palette: 'acs-classic',
      axisBox: 'closed-box',
      mirroredTicks: true,
      tickDirection: 'inward',
      minorTicks: 5,
      gridlines: 'off',
      hideYNumbers: false,
      frameStrokeWidth: 1.25,
      fontFamily: 'helvetica',
      fontScale: 'compact',
      panelLabel: '(a)',
      panelLabelPlacement: 'inside',
      strokeWidth: 1.25,
      waterfallAreaFill: false,
      legendPlacement: 'inside-box',
      hklOrientation: 'vertical',
      stampPhaseSymbols: false,
      refTrackStyle: 'bragg-ticks',
    },
  },
  'acs-double': {
    id: 'acs-double',
    label: 'ACS Double-Column (7.0 in)',
    shortLabel: 'ACS 2-Col',
    description: '177.8 × 95 mm · 10 pt sans · ideal for waterfall + inset',
    widthMm: 177.8,
    heightMm: 95,
    physicalUnit: 'in',
    baseFontPt: 10,
    style: {
      palette: 'acs-classic',
      axisBox: 'closed-box',
      mirroredTicks: true,
      tickDirection: 'inward',
      minorTicks: 5,
      gridlines: 'off',
      hideYNumbers: false,
      frameStrokeWidth: 1.25,
      fontFamily: 'helvetica',
      fontScale: 'standard',
      panelLabel: '(a)',
      panelLabelPlacement: 'inside',
      strokeWidth: 1.35,
      waterfallAreaFill: false,
      legendPlacement: 'right-inline',
      hklOrientation: 'horizontal',
      stampPhaseSymbols: false,
      refTrackStyle: 'bar-jcpds',
    },
  },
  nature: {
    id: 'nature',
    label: 'Nature / Science (89 mm)',
    shortLabel: 'Nature',
    description: '89 × 68 mm · bold panel a · outward ticks · NPG palette',
    widthMm: 89,
    heightMm: 68,
    physicalUnit: 'mm',
    baseFontPt: 8,
    style: {
      palette: 'nature-npg',
      axisBox: 'l-axis',
      mirroredTicks: false,
      tickDirection: 'outward',
      minorTicks: 2,
      gridlines: 'off',
      hideYNumbers: false,
      frameStrokeWidth: 1.0,
      fontFamily: 'helvetica',
      fontScale: 'compact',
      panelLabel: 'a',
      panelLabelPlacement: 'outside',
      strokeWidth: 1.25,
      waterfallAreaFill: false,
      legendPlacement: 'inside-box',
      hklOrientation: 'horizontal',
      stampPhaseSymbols: false,
      refTrackStyle: 'bragg-ticks',
    },
  },
  elsevier: {
    id: 'elsevier',
    label: 'Elsevier / Chem. Eng. J. (90 mm)',
    shortLabel: 'Elsevier',
    description: '90 × 70 mm · closed box · inward ticks · vertical (hkl)',
    widthMm: 90,
    heightMm: 70,
    physicalUnit: 'mm',
    baseFontPt: 9,
    style: {
      palette: 'acs-classic',
      axisBox: 'closed-box',
      mirroredTicks: true,
      tickDirection: 'inward',
      minorTicks: 5,
      gridlines: 'off',
      hideYNumbers: false,
      frameStrokeWidth: 1.25,
      fontFamily: 'helvetica',
      fontScale: 'standard',
      panelLabel: '(a)',
      panelLabelPlacement: 'inside',
      strokeWidth: 1.4,
      waterfallAreaFill: false,
      legendPlacement: 'inside-box',
      hklOrientation: 'vertical',
      stampPhaseSymbols: false,
      refTrackStyle: 'bar-jcpds',
    },
  },
  poster: {
    id: 'poster',
    label: 'Conference Poster (16:9)',
    shortLabel: 'Poster 16:9',
    description: '240 × 135 mm · 14 pt labels · bold 2.2 px strokes',
    widthMm: 240,
    heightMm: 135,
    physicalUnit: 'mm',
    baseFontPt: 14,
    preferTransparent: true,
    style: {
      palette: 'okabe-ito',
      axisBox: 'l-axis',
      mirroredTicks: false,
      tickDirection: 'outward',
      minorTicks: 2,
      gridlines: 'off',
      hideYNumbers: false,
      frameStrokeWidth: 1.5,
      fontFamily: 'plex',
      fontScale: 'large',
      panelLabel: '',
      panelLabelPlacement: 'inside',
      strokeWidth: 2.2,
      waterfallAreaFill: true,
      legendPlacement: 'top',
      hklOrientation: 'horizontal',
      stampPhaseSymbols: false,
      refTrackStyle: 'bar-jcpds',
    },
  },
};

export const JOURNAL_PRESET_LIST: readonly JournalPresetSpec[] = [
  JOURNAL_PRESETS.workbench,
  JOURNAL_PRESETS['acs-single'],
  JOURNAL_PRESETS['acs-double'],
  JOURNAL_PRESETS.nature,
  JOURNAL_PRESETS.elsevier,
  JOURNAL_PRESETS.poster,
];

export const FIGURE_PALETTE_LIST: readonly FigurePaletteSpec[] = [
  FIGURE_PALETTES.archival,
  FIGURE_PALETTES['nature-npg'],
  FIGURE_PALETTES['acs-classic'],
  FIGURE_PALETTES['okabe-ito'],
  FIGURE_PALETTES.grayscale,
];

export function createDefaultXrdFigureStyle(): XrdFigureStyle {
  const wb = JOURNAL_PRESETS.workbench.style;
  return {
    preset: 'workbench',
    lastJournalPreset: 'acs-single',
    ...wb,
    shiftGuides: [],
    zoomInset: {
      enabled: false,
      minTwoTheta: 17.5,
      maxTwoTheta: 20.5,
      corner: 'top-right',
      showCalloutBox: true,
    },
    axisBreaksEnabled: false,
    axisBreaks: [],
  };
}

/**
 * Apply a journal preset while preserving user-created annotations
 * (shiftGuides, zoomInset bounds, axisBreaks) and auto-hiding Y numbers
 * when stacked waterfall mode is active in journal presets.
 */
export function applyJournalPreset(
  current: XrdFigureStyle,
  presetId: JournalPresetId,
  options: { isWaterfallStacked?: boolean } = {}
): XrdFigureStyle {
  const spec = JOURNAL_PRESETS[presetId] ?? JOURNAL_PRESETS.workbench;
  const isJournal = presetId !== 'workbench';
  return {
    ...current,
    ...spec.style,
    preset: presetId,
    lastJournalPreset: isJournal ? presetId : current.lastJournalPreset,
    hideYNumbers:
      isJournal && options.isWaterfallStacked ? true : spec.style.hideYNumbers,
  };
}

/**
 * Hydrate partial or legacy (v1.0–v1.2) XrdFigureStyle safely with defaults.
 */
export function hydrateXrdFigureStyle(
  raw: Partial<XrdFigureStyle> | undefined | null
): XrdFigureStyle {
  const def = createDefaultXrdFigureStyle();
  if (!raw || typeof raw !== 'object') return def;

  const preset: JournalPresetId =
    raw.preset && raw.preset in JOURNAL_PRESETS ? raw.preset : def.preset;
  const rawLast = raw.lastJournalPreset as string | undefined;
  const lastJournalPreset: Exclude<JournalPresetId, 'workbench'> =
    rawLast && rawLast in JOURNAL_PRESETS && rawLast !== 'workbench'
      ? (rawLast as Exclude<JournalPresetId, 'workbench'>)
      : def.lastJournalPreset;
  const palette: FigurePaletteId =
    raw.palette && raw.palette in FIGURE_PALETTES ? raw.palette : def.palette;

  return {
    ...def,
    ...raw,
    preset,
    lastJournalPreset,
    palette,
    strokeWidth:
      typeof raw.strokeWidth === 'number' && Number.isFinite(raw.strokeWidth)
        ? Math.max(0.8, Math.min(2.5, raw.strokeWidth))
        : def.strokeWidth,
    shiftGuides: Array.isArray(raw.shiftGuides)
      ? raw.shiftGuides
          .filter(
            (g): g is ShiftGuideEntry =>
              Boolean(g) && typeof g.twoTheta === 'number' && Number.isFinite(g.twoTheta)
          )
          .slice(0, 3)
      : [],
    zoomInset: {
      ...def.zoomInset,
      ...(raw.zoomInset && typeof raw.zoomInset === 'object' ? raw.zoomInset : {}),
    },
    axisBreaks: Array.isArray(raw.axisBreaks)
      ? raw.axisBreaks
          .filter(
            (b): b is AxisBreakInterval =>
              Boolean(b) &&
              typeof b.start === 'number' &&
              typeof b.end === 'number' &&
              Number.isFinite(b.start) &&
              Number.isFinite(b.end)
          )
          .slice(0, 2)
      : [],
  };
}

/**
 * Resolve color and optional dasharray for trace `index` under the chosen palette.
 */
export function getPaletteStroke(
  paletteId: FigurePaletteId,
  index: number
): { color: string; dashArray?: string } {
  const pal = FIGURE_PALETTES[paletteId] ?? FIGURE_PALETTES.archival;
  const color = pal.colors[index % pal.colors.length];
  const dashArray = pal.dashArrays ? pal.dashArrays[index % pal.dashArrays.length] : undefined;
  return { color, dashArray };
}

/**
 * Resolve CSS font stacks & scale multiplier for a given FigureFontFamily & FigureFontScale.
 */
export function resolveFigureTypography(
  family: FigureFontFamily,
  scale: FigureFontScale
): {
  sansStack: string;
  monoStack: string;
  scaleFactor: number;
} {
  const sansStack =
    family === 'helvetica'
      ? 'Arial, Helvetica, "Liberation Sans", sans-serif'
      : family === 'serif'
      ? '"Times New Roman", Times, Georgia, serif'
      : '"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const monoStack =
    family === 'helvetica'
      ? 'Arial, Helvetica, "Liberation Sans", sans-serif'
      : family === 'serif'
      ? '"Times New Roman", Times, Georgia, serif'
      : '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

  const scaleFactor = scale === 'compact' ? 0.9 : scale === 'large' ? 1.24 : 1.0;

  return { sansStack, monoStack, scaleFactor };
}

// ---------------------------------------------------------------------------
// Physical Export Dimensions & 300/600 DPI Raster Pixel Sizing
// ---------------------------------------------------------------------------

export interface PhysicalExportDimensions {
  isPhysicalJournal: boolean;
  widthMm: number | null;
  heightMm: number | null;
  widthIn: number | null;
  heightIn: number | null;
  /** Exact SVG width/height attribute string (e.g. "3.33in", "89mm", or "820") */
  svgWidthAttr: string;
  svgHeightAttr: string;
  /** Target raster pixel dimensions at the requested DPI */
  pixelWidth: number;
  pixelHeight: number;
  aspectRatio: number;
  summaryLabel: string;
}

const MM_PER_INCH = 25.4;

/**
 * Compute exact physical SVG attributes and DPI raster pixel dimensions
 * for a Journal Preset (or screen-proportional fallback for Workbench).
 *
 * Example: ACS Single-Column (84.6 mm × 65 mm ≈ 3.33 in × 2.56 in) at 600 DPI
 * → 1998 × 1535 px (rounded to nearest integer pixel).
 */
export function computePhysicalExportDimensions(
  presetId: JournalPresetId,
  dpi: 300 | 600,
  fallbackSvgWidth: number,
  fallbackSvgHeight: number
): PhysicalExportDimensions {
  const spec = JOURNAL_PRESETS[presetId] ?? JOURNAL_PRESETS.workbench;
  const safeW = Math.max(100, Math.round(fallbackSvgWidth));
  const safeH = Math.max(100, Math.round(fallbackSvgHeight));

  if (spec.widthMm === null || spec.heightMm === null) {
    const scale = dpi === 600 ? 6 : 3;
    return {
      isPhysicalJournal: false,
      widthMm: null,
      heightMm: null,
      widthIn: null,
      heightIn: null,
      svgWidthAttr: String(safeW),
      svgHeightAttr: String(safeH),
      pixelWidth: Math.round(safeW * scale),
      pixelHeight: Math.round(safeH * scale),
      aspectRatio: safeW / safeH,
      summaryLabel: `${Math.round(safeW * scale)} × ${Math.round(safeH * scale)} px`,
    };
  }

  const widthIn = spec.widthMm / MM_PER_INCH;
  const heightIn = spec.heightMm / MM_PER_INCH;
  const pixelWidth = Math.max(1, Math.round(widthIn * dpi));
  const pixelHeight = Math.max(1, Math.round(heightIn * dpi));

  const svgWidthAttr =
    spec.physicalUnit === 'in'
      ? `${widthIn.toFixed(2)}in`
      : `${spec.widthMm.toFixed(1).replace(/\.0$/, '')}mm`;
  const svgHeightAttr =
    spec.physicalUnit === 'in'
      ? `${heightIn.toFixed(2)}in`
      : `${spec.heightMm.toFixed(1).replace(/\.0$/, '')}mm`;

  const dimLabel =
    spec.physicalUnit === 'in'
      ? `${widthIn.toFixed(2)} × ${heightIn.toFixed(2)} in`
      : `${spec.widthMm} × ${spec.heightMm} mm`;

  return {
    isPhysicalJournal: true,
    widthMm: spec.widthMm,
    heightMm: spec.heightMm,
    widthIn,
    heightIn,
    svgWidthAttr,
    svgHeightAttr,
    pixelWidth,
    pixelHeight,
    aspectRatio: spec.widthMm / spec.heightMm,
    summaryLabel: `${dimLabel} · ${pixelWidth} × ${pixelHeight} px`,
  };
}

// ---------------------------------------------------------------------------
// Piecewise X-Axis Break Mapping (Gap Skipping)
// ---------------------------------------------------------------------------

export interface AxisBreakSegment {
  /** Data-space start and end of this visible segment (min < max) */
  dataStart: number;
  dataEnd: number;
  /** Pixel-space start and end along the X axis (visual left-to-right) */
  pxStart: number;
  pxEnd: number;
}

export interface BrokenAxisLayout {
  active: boolean;
  /** Validated, non-overlapping breaks strictly inside (domainMin, domainMax) */
  breaks: Array<{ start: number; end: number }>;
  /** Visible data segments in ascending data order */
  segments: AxisBreakSegment[];
  /** Visual center X pixel of each break gap where `//` marks are drawn */
  breakCentersPx: number[];
  /** Map data X to screen X (returns null if x falls strictly inside a skipped gap) */
  mapX: (x: number) => number | null;
  /** Map data X clamped to nearest valid edge (for annotations / handles) */
  mapXClamped: (x: number) => number;
  /** Inverse map screen X back to data X */
  unmapX: (px: number) => number;
  /** Whether x lies strictly inside a skipped gap */
  isInGap: (x: number) => boolean;
}

/**
 * Sanitize and validate 1–2 user X-axis break intervals against [domainMin, domainMax].
 * Rejects inverted, empty, out-of-range, overlapping, or excessively wide (>80% of span) breaks.
 */
export function sanitizeAxisBreaks(
  rawBreaks: readonly { start: number; end: number }[],
  domainMin: number,
  domainMax: number
): Array<{ start: number; end: number }> {
  const totalSpan = domainMax - domainMin;
  if (!Number.isFinite(totalSpan) || totalSpan <= 1e-6) return [];

  const pad = totalSpan * 0.03; // leave at least 3% visible data on each outer edge
  const valid = rawBreaks
    .filter(
      (b) =>
        Number.isFinite(b.start) &&
        Number.isFinite(b.end) &&
        b.end > b.start + totalSpan * 0.01 &&
        b.start > domainMin + pad &&
        b.end < domainMax - pad
    )
    .map((b) => ({ start: b.start, end: b.end }))
    .sort((a, b) => a.start - b.start);

  if (valid.length === 0) return [];

  // Reject overlapping or touching breaks (require at least 2% span between two breaks)
  const nonOverlapping: Array<{ start: number; end: number }> = [valid[0]];
  for (let i = 1; i < valid.length && nonOverlapping.length < 2; i++) {
    const prev = nonOverlapping[nonOverlapping.length - 1];
    if (valid[i].start > prev.end + totalSpan * 0.02) {
      nonOverlapping.push(valid[i]);
    }
  }

  const totalSkipped = nonOverlapping.reduce((acc, b) => acc + (b.end - b.start), 0);
  if (totalSkipped >= totalSpan * 0.82) return [];

  return nonOverlapping;
}

/**
 * Build a monotonic piecewise-linear X-axis mapper supporting 0, 1, or 2 skipped gaps.
 * Works cleanly for both ascending (2θ, Q) and reversed (d-spacing) axes.
 */
export function createBrokenAxisMapper(params: {
  domainMin: number;
  domainMax: number;
  plotLeft: number;
  plotWidth: number;
  reverseX?: boolean;
  breaks: readonly { start: number; end: number }[];
  gapPx?: number;
}): BrokenAxisLayout {
  const {
    domainMin,
    domainMax,
    plotLeft,
    plotWidth,
    reverseX = false,
    breaks: rawBreaks,
    gapPx = 12,
  } = params;

  const safeSpan = domainMax - domainMin || 1;
  const sanitized = sanitizeAxisBreaks(rawBreaks, domainMin, domainMax);

  if (sanitized.length === 0 || plotWidth < 80) {
    const mapLinear = (x: number) => {
      const frac = (x - domainMin) / safeSpan;
      return reverseX ? plotLeft + (1 - frac) * plotWidth : plotLeft + frac * plotWidth;
    };
    const unmapLinear = (px: number) => {
      const frac = (px - plotLeft) / (plotWidth || 1);
      return reverseX ? domainMax - frac * safeSpan : domainMin + frac * safeSpan;
    };
    return {
      active: false,
      breaks: [],
      segments: [
        {
          dataStart: domainMin,
          dataEnd: domainMax,
          pxStart: plotLeft,
          pxEnd: plotLeft + plotWidth,
        },
      ],
      breakCentersPx: [],
      mapX: mapLinear,
      mapXClamped: mapLinear,
      unmapX: unmapLinear,
      isInGap: () => false,
    };
  }

  // Construct visible data segments in ascending data order
  const dataRanges: Array<{ start: number; end: number }> = [];
  let cursor = domainMin;
  for (const br of sanitized) {
    dataRanges.push({ start: cursor, end: br.start });
    cursor = br.end;
  }
  dataRanges.push({ start: cursor, end: domainMax });

  const visibleDataSpan = dataRanges.reduce((acc, r) => acc + (r.end - r.start), 0) || 1;
  const totalGapPx = sanitized.length * gapPx;
  const usablePlotW = Math.max(20, plotWidth - totalGapPx);

  // Order segments left-to-right visually (reversed when reverseX is true)
  const orderedIndices = reverseX
    ? dataRanges.map((_, idx) => idx).reverse()
    : dataRanges.map((_, idx) => idx);

  const segmentsByDataIdx: AxisBreakSegment[] = new Array(dataRanges.length);
  const breakCentersPx: number[] = [];

  let pxCursor = plotLeft;
  orderedIndices.forEach((dataIdx, visualPos) => {
    const range = dataRanges[dataIdx];
    const segW = ((range.end - range.start) / visibleDataSpan) * usablePlotW;
    segmentsByDataIdx[dataIdx] = {
      dataStart: range.start,
      dataEnd: range.end,
      pxStart: pxCursor,
      pxEnd: pxCursor + segW,
    };
    pxCursor += segW;
    if (visualPos < orderedIndices.length - 1) {
      breakCentersPx.push(pxCursor + gapPx / 2);
      pxCursor += gapPx;
    }
  });

  const isInGap = (x: number): boolean => {
    for (const br of sanitized) {
      if (x > br.start + 1e-9 && x < br.end - 1e-9) return true;
    }
    return false;
  };

  const mapWithinSegment = (x: number, seg: AxisBreakSegment): number => {
    const span = seg.dataEnd - seg.dataStart || 1;
    const frac = (x - seg.dataStart) / span;
    return reverseX
      ? seg.pxEnd - frac * (seg.pxEnd - seg.pxStart)
      : seg.pxStart + frac * (seg.pxEnd - seg.pxStart);
  };

  const mapX = (x: number): number | null => {
    if (!Number.isFinite(x)) return null;
    if (isInGap(x)) return null;
    // Before domainMin -> extrapolate from first segment
    if (x <= segmentsByDataIdx[0].dataEnd + 1e-9) {
      return mapWithinSegment(x, segmentsByDataIdx[0]);
    }
    for (let i = 1; i < segmentsByDataIdx.length - 1; i++) {
      const seg = segmentsByDataIdx[i];
      if (x >= seg.dataStart - 1e-9 && x <= seg.dataEnd + 1e-9) {
        return mapWithinSegment(x, seg);
      }
    }
    return mapWithinSegment(x, segmentsByDataIdx[segmentsByDataIdx.length - 1]);
  };

  const mapXClamped = (x: number): number => {
    const direct = mapX(x);
    if (direct !== null) return direct;
    // Snap points inside a gap to the nearer gap boundary
    for (let i = 0; i < sanitized.length; i++) {
      const br = sanitized[i];
      if (x >= br.start && x <= br.end) {
        const mid = (br.start + br.end) / 2;
        if (x <= mid) {
          return mapWithinSegment(br.start, segmentsByDataIdx[i]);
        }
        return mapWithinSegment(br.end, segmentsByDataIdx[i + 1]);
      }
    }
    return plotLeft;
  };

  const unmapX = (px: number): number => {
    // Check which visual segment px falls into
    for (let i = 0; i < orderedIndices.length; i++) {
      const seg = segmentsByDataIdx[orderedIndices[i]];
      if (px >= seg.pxStart && px <= seg.pxEnd) {
        const frac = (px - seg.pxStart) / (seg.pxEnd - seg.pxStart || 1);
        return reverseX
          ? seg.dataEnd - frac * (seg.dataEnd - seg.dataStart)
          : seg.dataStart + frac * (seg.dataEnd - seg.dataStart);
      }
      // Inside gap between visual segment i and i+1
      if (i < orderedIndices.length - 1) {
        const nextSeg = segmentsByDataIdx[orderedIndices[i + 1]];
        if (px > seg.pxEnd && px < nextSeg.pxStart) {
          const midPx = (seg.pxEnd + nextSeg.pxStart) / 2;
          return px <= midPx
            ? reverseX
              ? seg.dataStart
              : seg.dataEnd
            : reverseX
            ? nextSeg.dataEnd
            : nextSeg.dataStart;
        }
      }
    }
    // Extrapolate outside outer plot bounds
    const firstVisual = segmentsByDataIdx[orderedIndices[0]];
    const lastVisual = segmentsByDataIdx[orderedIndices[orderedIndices.length - 1]];
    if (px < firstVisual.pxStart) {
      const frac = (px - firstVisual.pxStart) / (firstVisual.pxEnd - firstVisual.pxStart || 1);
      return reverseX
        ? firstVisual.dataEnd - frac * (firstVisual.dataEnd - firstVisual.dataStart)
        : firstVisual.dataStart + frac * (firstVisual.dataEnd - firstVisual.dataStart);
    }
    const frac = (px - lastVisual.pxStart) / (lastVisual.pxEnd - lastVisual.pxStart || 1);
    return reverseX
      ? lastVisual.dataEnd - frac * (lastVisual.dataEnd - lastVisual.dataStart)
      : lastVisual.dataStart + frac * (lastVisual.dataEnd - lastVisual.dataStart);
  };

  return {
    active: true,
    breaks: sanitized,
    segments: segmentsByDataIdx,
    breakCentersPx,
    mapX,
    mapXClamped,
    unmapX,
    isInGap,
  };
}

// ---------------------------------------------------------------------------
// Multi-Phase Symbol Assignment & Peak Stamping (±0.25° tolerance)
// ---------------------------------------------------------------------------

export interface PhaseSymbolReferenceInput {
  id: string;
  label: string;
  color: string;
  symbol: PhaseSymbol;
  /** Reference peak positions in 2θ degrees (already shifted by Vegard Δd/d if any) */
  peakTwoThetas: number[];
}

export interface DetectedPeakInput {
  id: string;
  twoTheta: number;
  intensity: number;
}

export interface StampedPhaseSymbol {
  id: string;
  peakId: string;
  twoTheta: number;
  intensity: number;
  phaseId: string;
  phaseLabel: string;
  symbol: PhaseSymbol;
  color: string;
  /** Vertical stack level (0 = closest to peak apex, 1 = stacked above level 0, etc.) */
  stackIndex: number;
}

/**
 * Assign matching phase symbols (`●`, `▲`, `■`, `◆`, `★`, `▼`) to experimental
 * detected peaks whenever a reference reflection falls within `±toleranceDeg`
 * (default `±0.25°`). When multiple phases match the same experimental peak,
 * their symbols receive sequential `stackIndex` values (0, 1, 2, …) so they
 * stack vertically with zero overlap.
 */
export function matchPhaseSymbolsToPeaks(
  detectedPeaks: readonly DetectedPeakInput[],
  phases: readonly PhaseSymbolReferenceInput[],
  toleranceDeg = 0.25
): StampedPhaseSymbol[] {
  if (detectedPeaks.length === 0 || phases.length === 0) return [];
  const stamps: StampedPhaseSymbol[] = [];

  for (const peak of detectedPeaks) {
    if (!Number.isFinite(peak.twoTheta) || !Number.isFinite(peak.intensity)) continue;
    let stackIdx = 0;
    for (const phase of phases) {
      let bestDelta = Infinity;
      for (const refX of phase.peakTwoThetas) {
        if (!Number.isFinite(refX)) continue;
        const delta = Math.abs(refX - peak.twoTheta);
        if (delta < bestDelta) bestDelta = delta;
      }
      if (bestDelta <= toleranceDeg + 1e-9) {
        stamps.push({
          id: `${peak.id}::${phase.id}`,
          peakId: peak.id,
          twoTheta: peak.twoTheta,
          intensity: peak.intensity,
          phaseId: phase.id,
          phaseLabel: phase.label,
          symbol: phase.symbol,
          color: phase.color,
          stackIndex: stackIdx,
        });
        stackIdx += 1;
      }
    }
  }

  return stamps;
}

/**
 * Return the next default geometric phase symbol in deterministic order
 * (`●`, `▲`, `■`, `◆`, `★`, `▼`).
 */
export function pickDefaultPhaseSymbol(index: number): PhaseSymbol {
  return PHASE_SYMBOLS[Math.abs(index) % PHASE_SYMBOLS.length];
}
