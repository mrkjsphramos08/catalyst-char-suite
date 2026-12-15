import React, { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import {
  Download,
  FileSpreadsheet,
  Move,
  MoveHorizontal,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import type { Point2D } from '../math/regression';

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
  stickLabels?: string[];
  stickMeta?: StickMetadata[];
  stickScale?: number; // 0.1 to 1.0 height multiplier inside stick sub-band
  includeInAutoScale?: boolean;
  showInLegend?: boolean;
}

export interface PlotAnnotation {
  x: number;
  y: number;
  label: string;
  color?: string;
  placement?: 'auto' | 'below-right' | 'above-right';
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
}

export interface PlotExportCsvConfig {
  filename: string;
  metadata: Array<[string, string]>;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export interface ScientificPlotProps {
  title: string;
  subtitle?: string;
  xLabel: string;
  yLabel: string;
  series: PlotSeries[];
  height?: number;
  reverseX?: boolean;
  highlightRange?: {
    min: number;
    max: number;
    label?: string;
  };
  shadedBands?: PlotShadedBand[];
  annotations?: PlotAnnotation[];
  guideLines?: PlotGuideLine[];
  defaultXDomain?: [number, number];
  defaultYDomain?: [number, number];
  xTickDecimals?: number;
  yTickDecimals?: number;
  svgFilename?: string;
  csvExport?: PlotExportCsvConfig;
  headerRight?: React.ReactNode;
  onRangeSelect?: (min: number, max: number) => void;
  rangeSelectLabel?: string;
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

function triggerFileDownload(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export const ScientificPlot: React.FC<ScientificPlotProps> = ({
  title,
  subtitle,
  xLabel,
  yLabel,
  series,
  height = 360,
  reverseX = false,
  highlightRange,
  shadedBands = [],
  annotations = [],
  guideLines = [],
  defaultXDomain,
  defaultYDomain,
  xTickDecimals,
  yTickDecimals,
  svgFilename = 'phaselab_figure.svg',
  csvExport,
  headerRight,
  onRangeSelect,
  rangeSelectLabel = 'Select Fit Window',
  testId,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [svgWidth, setSvgWidth] = useState(760);

  // Axis override state (zoom/pan or manual range inputs)
  const [customX, setCustomX] = useState<[number, number] | null>(null);
  const [customY, setCustomY] = useState<[number, number] | null>(null);
  const [showRangeControls, setShowRangeControls] = useState(false);
  const [interactionMode, setInteractionMode] = useState<'pan' | 'select'>('pan');

  // Interactive hover crosshair & stick tooltip state
  const [hoverInfo, setHoverInfo] = useState<{
    svgX: number;
    svgY: number;
    dataX: number;
    dataY: number;
    snappedY: number | null;
    snappedLabel: string | null;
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

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 220) setSvgWidth(Math.floor(w));
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute automatic data bounds
  const autoBounds = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const s of series) {
      if (s.includeInAutoScale === false || s.type === 'sticks') continue;
      for (const p of s.points) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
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

    const xDom: [number, number] = defaultXDomain ?? [
      minX - spanX * 0.02,
      maxX + spanX * 0.02,
    ];
    const yDom: [number, number] = defaultYDomain ?? [
      minY >= 0 && minY < spanY * 0.12 ? 0 : minY - spanY * 0.06,
      maxY + spanY * 0.15,
    ];

    return { xDom, yDom };
  }, [series, defaultXDomain, defaultYDomain]);

  const xDomain = customX ?? autoBounds.xDom;
  const yDomain = customY ?? autoBounds.yDom;
  const isModifiedView = customX !== null || customY !== null;

  const stickSeriesList = useMemo(
    () => series.filter((s) => s.type === 'sticks' && s.points.length > 0),
    [series]
  );
  const hasStickSubBand = stickSeriesList.length > 0;
  const stickBandH = hasStickSubBand ? 78 : 0;

  const margin = { top: 20, right: 24, bottom: 52, left: 68 };
  const plotW = Math.max(120, svgWidth - margin.left - margin.right);
  const totalPlotH = Math.max(140, height - margin.top - margin.bottom);
  const plotH = Math.max(110, totalPlotH - stickBandH);
  const stickTop = margin.top + plotH;
  const stickBottom = margin.top + totalPlotH;

  const mapX = useCallback(
    (x: number) => {
      const span = xDomain[1] - xDomain[0] || 1;
      const frac = (x - xDomain[0]) / span;
      return reverseX
        ? margin.left + (1 - frac) * plotW
        : margin.left + frac * plotW;
    },
    [xDomain, plotW, margin.left, reverseX]
  );

  const mapY = useCallback(
    (y: number) => {
      const span = yDomain[1] - yDomain[0] || 1;
      return margin.top + plotH - ((y - yDomain[0]) / span) * plotH;
    },
    [yDomain, plotH, margin.top]
  );

  const unmapX = useCallback(
    (px: number) => {
      const span = xDomain[1] - xDomain[0] || 1;
      const frac = (px - margin.left) / plotW;
      return reverseX
        ? xDomain[1] - frac * span
        : xDomain[0] + frac * span;
    },
    [xDomain, plotW, margin.left, reverseX]
  );

  const unmapY = useCallback(
    (py: number) => {
      const span = yDomain[1] - yDomain[0] || 1;
      return yDomain[0] + ((margin.top + plotH - py) / plotH) * span;
    },
    [yDomain, plotH, margin.top]
  );

  const xTicks = useMemo(
    () => generateTicks(xDomain[0], xDomain[1], Math.max(4, Math.floor(plotW / 105))),
    [xDomain, plotW]
  );
  const yTicks = useMemo(
    () => generateTicks(yDomain[0], yDomain[1], Math.max(4, Math.floor(plotH / 56))),
    [yDomain, plotH]
  );

  const clipId = useMemo(
    () => `plot-clip-${Math.random().toString(36).slice(2, 9)}`,
    []
  );

  // Mouse handlers for crosshair & drag-pan
  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    if (rangeDragRef.current && onRangeSelect) {
      const clampedPx = Math.max(margin.left, Math.min(margin.left + plotW, px));
      const currX = unmapX(clampedPx);
      rangeDragRef.current.currentXData = currX;
      const lo = Math.min(rangeDragRef.current.startXData, currX);
      const hi = Math.max(rangeDragRef.current.startXData, currX);
      setDragSelection([lo, hi]);
      if (hi - lo >= 0.15) {
        onRangeSelect(Number(lo.toFixed(2)), Number(hi.toFixed(2)));
      }
      return;
    }

    if (dragRef.current) {
      const dxPx = e.clientX - dragRef.current.startClientX;
      const dyPx = e.clientY - dragRef.current.startClientY;
      const xSpan = dragRef.current.startXDom[1] - dragRef.current.startXDom[0];
      const ySpan = dragRef.current.startYDom[1] - dragRef.current.startYDom[0];
      const shiftX = (reverseX ? 1 : -1) * (dxPx / plotW) * xSpan;
      const shiftY = (dyPx / plotH) * ySpan;
      setCustomX([
        dragRef.current.startXDom[0] + shiftX,
        dragRef.current.startXDom[1] + shiftX,
      ]);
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

    // Find nearest point on first non-stick series
    let snappedY: number | null = null;
    let snappedLabel: string | null = null;
    const primary = series.find((s) => s.type !== 'sticks' && s.points.length > 0);
    if (primary) {
      let bestDist = Infinity;
      for (let i = 0; i < primary.points.length; i++) {
        const pt = primary.points[i];
        const d = Math.abs(pt.x - dataX);
        if (d < bestDist) {
          bestDist = d;
          snappedY = pt.y;
          snappedLabel = primary.label;
        }
      }
    }

    setHoverInfo({
      svgX: px,
      svgY: py,
      dataX,
      dataY,
      snappedY,
      snappedLabel,
      hoveredStick,
    });
  };

  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    if (
      px < margin.left ||
      px > margin.left + plotW ||
      py < margin.top ||
      py > margin.top + plotH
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
    if (rangeDragRef.current && onRangeSelect) {
      const lo = Math.min(rangeDragRef.current.startXData, rangeDragRef.current.currentXData);
      const hi = Math.max(rangeDragRef.current.startXData, rangeDragRef.current.currentXData);
      if (hi - lo >= 0.15) {
        onRangeSelect(Number(lo.toFixed(2)), Number(hi.toFixed(2)));
      }
      rangeDragRef.current = null;
      setDragSelection(null);
    }
    dragRef.current = null;
    setIsPanning(false);
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    if (
      px < margin.left ||
      px > margin.left + plotW ||
      py < margin.top ||
      py > margin.top + plotH
    ) {
      return;
    }
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.12 : 0.89;
    const cursorX = unmapX(px);
    const cursorY = unmapY(py);
    setCustomX([
      cursorX - (cursorX - xDomain[0]) * factor,
      cursorX + (xDomain[1] - cursorX) * factor,
    ]);
    setCustomY([
      cursorY - (cursorY - yDomain[0]) * factor,
      cursorY + (yDomain[1] - cursorY) * factor,
    ]);
  };

  const handleExportSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    // Remove transient crosshair hover layer if present
    clone.querySelectorAll('[data-export-ignore="true"]').forEach((n) => n.remove());
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(svgWidth));
    clone.setAttribute('height', String(height));
    clone.setAttribute('viewBox', `0 0 ${svgWidth} ${height}`);

    const styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    styleEl.textContent = `
      text { font-family: "IBM Plex Sans", "Inter", system-ui, sans-serif; }
      .tick-label { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 11px; fill: #3E4452; }
      .axis-title { font-family: "IBM Plex Sans", system-ui, sans-serif; font-size: 12px; font-weight: 600; fill: #111318; }
      .legend-text { font-family: "IBM Plex Sans", system-ui, sans-serif; font-size: 11px; fill: #111318; }
    `;
    clone.insertBefore(styleEl, clone.firstChild);

    // Ensure solid white background rect
    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', '0');
    bgRect.setAttribute('y', '0');
    bgRect.setAttribute('width', String(svgWidth));
    bgRect.setAttribute('height', String(height));
    bgRect.setAttribute('fill', '#FFFFFF');
    clone.insertBefore(bgRect, styleEl.nextSibling);

    const serializer = new XMLSerializer();
    const svgStr = '<?xml version="1.0" encoding="UTF-8"?>\n' + serializer.serializeToString(clone);
    triggerFileDownload(svgStr, 'image/svg+xml;charset=utf-8', svgFilename);
  };

  const handleExportCsv = () => {
    if (!csvExport) return;
    const lines: string[] = [];
    lines.push('# PhaseLab Offline Scientific Workbench Export');
    for (const [key, val] of csvExport.metadata) {
      lines.push(`# ${key}: ${val}`);
    }
    lines.push(csvExport.headers.join(','));
    for (const row of csvExport.rows) {
      lines.push(row.join(','));
    }
    triggerFileDownload(
      lines.join('\n') + '\n',
      'text/csv;charset=utf-8',
      csvExport.filename
    );
  };

  const legendItems = series.filter(
    (s) => s.showInLegend !== false && s.points.length > 0
  );

  // Build SVG polyline path string
  const buildPath = (pts: Point2D[]) => {
    let d = '';
    let started = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
        started = false;
        continue;
      }
      const sx = mapX(p.x);
      const sy = mapY(p.y);
      d += `${started ? 'L' : 'M'}${sx.toFixed(2)},${sy.toFixed(2)}`;
      started = true;
    }
    return d;
  };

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

  return (
    <section
      className="bg-white border border-[#E2E4E9] rounded-md overflow-hidden"
      data-testid={testId}
    >
      {/* Plot Header & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-[#E2E4E9] bg-[#FCFCFB]">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h2 className="text-sm font-semibold text-[#111318] tracking-tight">
              {title}
            </h2>
            {subtitle && (
              <span className="text-xs text-[#5A6070] truncate">{subtitle}</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          {headerRight}
          {onRangeSelect && (
            <div
              role="group"
              aria-label="Plot drag mode"
              className="inline-flex items-center bg-[#F7F7F5] border border-[#E2E4E9] rounded p-0.5"
            >
              <button
                type="button"
                aria-pressed={interactionMode === 'pan'}
                onClick={() => setInteractionMode('pan')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-xs transition-colors whitespace-nowrap ${
                  interactionMode === 'pan'
                    ? 'bg-white text-[#111318] border border-[#E2E4E9]'
                    : 'text-[#5A6070] hover:text-[#111318] border border-transparent'
                }`}
              >
                <Move className="w-3 h-3" aria-hidden="true" />
                <span>Pan</span>
              </button>
              <button
                type="button"
                aria-pressed={interactionMode === 'select'}
                onClick={() => setInteractionMode('select')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-xs transition-colors whitespace-nowrap ${
                  interactionMode === 'select'
                    ? 'bg-[#1D4ED8] text-white border border-[#1D4ED8]'
                    : 'text-[#5A6070] hover:text-[#111318] border border-transparent'
                }`}
              >
                <MoveHorizontal className="w-3 h-3" aria-hidden="true" />
                <span>{rangeSelectLabel}</span>
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setShowRangeControls((v) => !v)}
            aria-expanded={showRangeControls}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
              showRangeControls
                ? 'bg-[#1D4ED8]/10 text-[#1D4ED8] border-[#1D4ED8]/30'
                : 'bg-white text-[#5A6070] border-[#E2E4E9] hover:text-[#111318] hover:border-[#C7CBD4]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Axes</span>
          </button>

          {isModifiedView && (
            <button
              type="button"
              onClick={() => {
                setCustomX(null);
                setCustomY(null);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[#E2E4E9] bg-white text-[#5A6070] hover:text-[#111318] hover:border-[#C7CBD4] transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset View</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportSvg}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-[#E2E4E9] bg-white text-[#111318] hover:bg-[#F7F7F5] hover:border-[#C7CBD4] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
            <span>Export SVG</span>
          </button>

          {csvExport && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-[#E2E4E9] bg-white text-[#111318] hover:bg-[#F7F7F5] hover:border-[#C7CBD4] transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#0F766E]" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          )}
        </div>
      </div>

      {/* Optional Axis Range Controls */}
      {showRangeControls && (
        <div className="px-4 py-2 bg-[#F7F7F5] border-b border-[#E2E4E9] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          <div className="flex items-center gap-1.5">
            <label className="text-[#5A6070] font-medium">X min</label>
            <input
              type="number"
              step="any"
              aria-label={`${title} X min`}
              value={Number(xDomain[0].toFixed(4))}
              onChange={(e) => updateManualBound('x', 0, e.target.value)}
              className="w-20 px-2 py-0.5 font-mono text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
            />
            <label className="text-[#5A6070] font-medium ml-1">X max</label>
            <input
              type="number"
              step="any"
              aria-label={`${title} X max`}
              value={Number(xDomain[1].toFixed(4))}
              onChange={(e) => updateManualBound('x', 1, e.target.value)}
              className="w-20 px-2 py-0.5 font-mono text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <label className="text-[#5A6070] font-medium">Y min</label>
            <input
              type="number"
              step="any"
              aria-label={`${title} Y min`}
              value={Number(yDomain[0].toFixed(4))}
              onChange={(e) => updateManualBound('y', 0, e.target.value)}
              className="w-20 px-2 py-0.5 font-mono text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
            />
            <label className="text-[#5A6070] font-medium ml-1">Y max</label>
            <input
              type="number"
              step="any"
              aria-label={`${title} Y max`}
              value={Number(yDomain[1].toFixed(4))}
              onChange={(e) => updateManualBound('y', 1, e.target.value)}
              className="w-20 px-2 py-0.5 font-mono text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setCustomX(null);
              setCustomY(null);
            }}
            className="text-[#1D4ED8] hover:underline font-medium ml-auto"
          >
            Auto-fit axes
          </button>
        </div>
      )}

      {/* Legend Strip (compact, single-line wrap) */}
      {legendItems.length > 0 && (
        <div className="px-4 pt-2.5 pb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#5A6070]">
          {legendItems.map((item) => (
            <div key={item.id} className="inline-flex items-center gap-1.5">
              {item.type === 'scatter' ? (
                <span
                  className="inline-block w-2.5 h-2.5 rounded-full"
                  style={{
                    backgroundColor: item.hollowMarkers ? '#FFFFFF' : item.color,
                    border: `1.5px solid ${item.color}`,
                  }}
                />
              ) : item.type === 'sticks' ? (
                <span
                  className="inline-block w-2.5 h-3 border-l-2"
                  style={{ borderColor: item.color }}
                />
              ) : (
                <span
                  className="inline-block w-4 h-0"
                  style={{
                    borderTop: `${item.strokeWidth ?? 1.75}px ${
                      item.dashed ? 'dashed' : 'solid'
                    } ${item.color}`,
                    opacity: item.opacity ?? 1,
                  }}
                />
              )}
              <span className="text-[#111318] font-medium">{item.label}</span>
            </div>
          ))}
          <span className="ml-auto text-[11px] text-[#5A6070] hidden sm:inline">
            {onRangeSelect
              ? interactionMode === 'select'
                ? 'Drag horizontally across a peak to set fit window'
                : 'Scroll to zoom · Drag to pan · Shift+Drag for fit window'
              : 'Scroll to zoom · Drag to pan'}
          </span>
        </div>
      )}

      {/* Main Responsive SVG Canvas */}
      <div ref={containerRef} className="relative w-full select-none px-1 pb-1">
        <svg
          ref={svgRef}
          width={svgWidth}
          height={height}
          viewBox={`0 0 ${svgWidth} ${height}`}
          className={`block w-full ${
            isPanning
              ? 'cursor-grabbing'
              : onRangeSelect && interactionMode === 'select'
              ? 'cursor-col-resize'
              : 'cursor-crosshair'
          }`}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            setHoverInfo(null);
            handleMouseUp();
          }}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onWheel={handleWheel}
          role="img"
          aria-label={`${title}: ${yLabel} versus ${xLabel}`}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={margin.left} y={margin.top} width={plotW} height={plotH} />
            </clipPath>
            <clipPath id={`${clipId}-sticks`}>
              <rect x={margin.left} y={stickTop} width={plotW} height={stickBandH} />
            </clipPath>
          </defs>

          {/* Plot interior background */}
          <rect
            x={margin.left}
            y={margin.top}
            width={plotW}
            height={plotH}
            fill="#FFFFFF"
          />

          {/* Optional dedicated lower stick sub-band background */}
          {hasStickSubBand && (
            <rect
              x={margin.left}
              y={stickTop}
              width={plotW}
              height={stickBandH}
              fill="#FAFAF8"
            />
          )}

          {/* Subtle dashed gridlines */}
          <g stroke="#E2E4E9" strokeWidth="1" strokeDasharray="3 3">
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

          {/* Clipped Data Area */}
          <g clipPath={`url(#${clipId})`}>
            {/* Functional-group / reference shaded vertical bands */}
            {shadedBands.map((band, bandIdx) => {
              if (band.max <= band.min) return null;
              const xA = mapX(band.min);
              const xB = mapX(band.max);
              const rectX = Math.min(xA, xB);
              const rectW = Math.max(0, Math.abs(xB - xA));
              const fill = band.color ?? '#0F766E';
              const labelY = margin.top + 14 + (bandIdx % 2) * 13;
              return (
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
                    x={rectX + rectW / 2}
                    y={labelY}
                    textAnchor="middle"
                    fontSize={9.5}
                    fontWeight={600}
                    fill={fill}
                    stroke="#FFFFFF"
                    strokeWidth={2.5}
                    style={{ paintOrder: 'stroke' }}
                  >
                    {band.label}
                  </text>
                </g>
              );
            })}

            {/* Shaded fit/analysis window (safe for normal & reversed X axes) */}
            {highlightRange && highlightRange.max > highlightRange.min && (() => {
              const xA = mapX(highlightRange.min);
              const xB = mapX(highlightRange.max);
              const rectX = Math.min(xA, xB);
              const rectW = Math.max(0, Math.abs(xB - xA));
              return (
                <g>
                  <rect
                    x={rectX}
                    y={margin.top}
                    width={rectW}
                    height={plotH}
                    fill="#1D4ED8"
                    fillOpacity={0.075}
                  />
                  <line
                    x1={rectX}
                    y1={margin.top}
                    x2={rectX}
                    y2={margin.top + plotH}
                    stroke="#1D4ED8"
                    strokeOpacity={0.45}
                    strokeWidth={1}
                    strokeDasharray="4 3"
                  />
                  <line
                    x1={rectX + rectW}
                    y1={margin.top}
                    x2={rectX + rectW}
                    y2={margin.top + plotH}
                    stroke="#1D4ED8"
                    strokeOpacity={0.45}
                    strokeWidth={1}
                    strokeDasharray="4 3"
                  />
                  {highlightRange.label && (
                    <text
                      x={rectX + rectW / 2}
                      y={shadedBands.length > 0 ? margin.top + plotH - 8 : margin.top + 14}
                      textAnchor="middle"
                      fontSize={10}
                      fontWeight={600}
                      fill="#1D4ED8"
                      stroke="#FFFFFF"
                      strokeWidth={3}
                      style={{ paintOrder: 'stroke' }}
                    >
                      {highlightRange.label}
                    </text>
                  )}
                </g>
              );
            })()}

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
                    fill="#1D4ED8"
                    fillOpacity={0.14}
                  />
                  <line
                    x1={rectX}
                    y1={margin.top}
                    x2={rectX}
                    y2={margin.top + plotH}
                    stroke="#1D4ED8"
                    strokeWidth={1.5}
                  />
                  <line
                    x1={rectX + rectW}
                    y1={margin.top}
                    x2={rectX + rectW}
                    y2={margin.top + plotH}
                    stroke="#1D4ED8"
                    strokeWidth={1.5}
                  />
                </g>
              );
            })()}

            {/* Reference guide lines (with vertical label staggering for dense x-markers) */}
            {(() => {
              const placedXLabels: Array<{ x: number; y: number; padX: number }> = [];
              if (highlightRange && highlightRange.max > highlightRange.min && highlightRange.label && shadedBands.length === 0) {
                const hlMidX = (mapX(highlightRange.min) + mapX(highlightRange.max)) / 2;
                placedXLabels.push({ x: hlMidX, y: margin.top + 14, padX: 78 });
              }
              return guideLines.map((gl, idx) => {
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
                let labelY = margin.top + 14;
                if (gl.label) {
                  for (let row = 0; row < 4; row++) {
                    const candY = margin.top + 14 + row * 14;
                    const hits = placedXLabels.some(
                      (p) => Math.abs(p.x - px) < p.padX && Math.abs(p.y - candY) < 12
                    );
                    if (!hits) {
                      labelY = candY;
                      break;
                    }
                  }
                  placedXLabels.push({ x: px, y: labelY, padX: 52 });
                }
                const flipAnchor = px > margin.left + plotW - 44;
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
                    {gl.label && (
                      <text
                        x={flipAnchor ? px - 4 : px + 4}
                        y={labelY}
                        textAnchor={flipAnchor ? 'end' : 'start'}
                        fontSize={10}
                        className="tick-label"
                        fill={stroke}
                        stroke="#FFFFFF"
                        strokeWidth={2.5}
                        style={{ paintOrder: 'stroke' }}
                      >
                        {gl.label}
                      </text>
                    )}
                  </g>
                );
              });
            })()}

            {/* Data Series (curves & scatter in main panel; sticks rendered in dedicated sub-band below) */}
            {series.map((s) => {
              if (s.points.length === 0 || s.type === 'sticks') return null;

              const showLine = !s.type || s.type === 'line' || s.type === 'line-scatter';
              const showMarkers = s.type === 'scatter' || s.type === 'line-scatter';
              const r = s.markerRadius ?? 3;

              return (
                <g key={s.id} opacity={s.opacity ?? 1}>
                  {showLine && (
                    <path
                      d={buildPath(s.points)}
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
                      return (
                        <circle
                          key={`${s.id}-pt-${idx}`}
                          cx={mapX(pt.x)}
                          cy={mapY(pt.y)}
                          r={r}
                          fill={s.hollowMarkers ? '#FFFFFF' : s.color}
                          stroke={s.color}
                          strokeWidth={1.5}
                        />
                      );
                    })}
                </g>
              );
            })}

            {/* Callout Annotations (e.g. peak apex or Eg intercept dot) */}
            {annotations.map((ann, idx) => {
              const ax = mapX(ann.x);
              const ay = mapY(ann.y);
              const color = ann.color ?? '#DC2626';
              const anchorRight =
                ann.placement === 'below-right' || ann.placement === 'above-right'
                  ? false
                  : ax > margin.left + plotW * 0.68;
              const nearTop = ay < margin.top + 42;
              const nearBottom = ay > margin.top + plotH - 22;

              let labelY: number;
              if (ann.placement === 'below-right') {
                labelY = Math.min(margin.top + plotH - 5, ay + 14);
              } else if (ann.placement === 'above-right') {
                labelY = Math.max(margin.top + 16, ay - 10);
              } else {
                labelY = nearTop
                  ? Math.max(margin.top + 30, ay + 4)
                  : nearBottom
                  ? ay - 12
                  : ay - 8;
              }

              return (
                <g key={`ann-${idx}`}>
                  <circle cx={ax} cy={ay} r={4} fill={color} stroke="#FFFFFF" strokeWidth={1.5} />
                  <text
                    x={anchorRight ? ax - 9 : ax + 9}
                    y={labelY}
                    textAnchor={anchorRight ? 'end' : 'start'}
                    fontSize={11}
                    fontWeight={600}
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                    fill={color}
                    stroke="#FFFFFF"
                    strokeWidth={3.5}
                    style={{ paintOrder: 'stroke' }}
                  >
                    {ann.label}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Dedicated Lower Reference Stick Sub-Band */}
          {hasStickSubBand && (
            <g>
              {/* Horizontal divider separating diffraction curves from reference sticks */}
              <line
                x1={margin.left}
                y1={stickTop}
                x2={margin.left + plotW}
                y2={stickTop}
                stroke="#111318"
                strokeWidth={1}
              />
              <text
                x={margin.left - 8}
                y={stickTop + stickBandH / 2 + 3}
                textAnchor="end"
                fontSize={10}
                fontWeight={600}
                fill="#5A6070"
              >
                Ref.
              </text>

              <g clipPath={`url(#${clipId}-sticks)`}>
                {(() => {
                  const maxStickPx = Math.max(18, stickBandH - 24);
                  // Global 2D (x, y) label de-collision across all stick overlays.
                  // Prioritize later (user-loaded COD/CIF) overlays first, then higher intensity.
                  const placedLabels: Array<{ x: number; y: number }> = [];
                  const allowedBySeries = new Map<string, Set<number>>();
                  const candidates: Array<{
                    seriesId: string;
                    seriesOrder: number;
                    idx: number;
                    x: number;
                    labelY: number;
                    intensity: number;
                  }> = [];

                  stickSeriesList.forEach((s, sOrder) => {
                    allowedBySeries.set(s.id, new Set<number>());
                    const scale = s.stickScale ?? 1;
                    s.points.forEach((pt, idx) => {
                      if (pt.y < 0.08) return;
                      const sx = mapX(pt.x);
                      if (sx < margin.left + 12 || sx > margin.left + plotW - 12) return;
                      const topY = stickBottom - Math.max(5, pt.y * scale * maxStickPx);
                      const labelY = Math.max(stickTop + 10, topY - 4);
                      candidates.push({
                        seriesId: s.id,
                        seriesOrder: sOrder,
                        idx,
                        x: sx,
                        labelY,
                        intensity: pt.y,
                      });
                    });
                  });

                  // Later series (COD/CIF overlays) take precedence over background preset sticks,
                  // and within each tier strongest reflections win.
                  candidates.sort((a, b) => {
                    if (b.seriesOrder !== a.seriesOrder) return b.seriesOrder - a.seriesOrder;
                    return b.intensity - a.intensity;
                  });

                  for (const c of candidates) {
                    const collides = placedLabels.some(
                      (p) => Math.abs(p.x - c.x) < 28 && Math.abs(p.y - c.labelY) < 11,
                    );
                    if (!collides) {
                      placedLabels.push({ x: c.x, y: c.labelY });
                      allowedBySeries.get(c.seriesId)?.add(c.idx);
                    }
                  }

                  return stickSeriesList.map((s) => {
                    const scale = s.stickScale ?? 1;
                    const labelAllowed = allowedBySeries.get(s.id) ?? new Set<number>();

                    return (
                      <g key={s.id} opacity={s.opacity ?? 0.92}>
                        {s.points.map((pt, idx) => {
                          const sx = mapX(pt.x);
                          if (sx < margin.left - 2 || sx > margin.left + plotW + 2) return null;
                          const topY = stickBottom - Math.max(5, pt.y * scale * maxStickPx);
                          const lbl = s.stickLabels?.[idx];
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
                              {lbl && labelAllowed.has(idx) && (
                                <text
                                  x={sx}
                                  y={Math.max(stickTop + 10, topY - 4)}
                                  textAnchor="middle"
                                  fontSize={8.5}
                                  fontFamily="JetBrains Mono, ui-monospace, monospace"
                                  fill={s.color}
                                  stroke="#FAFAF8"
                                  strokeWidth={2.5}
                                  style={{ paintOrder: 'stroke' }}
                                >
                                  {lbl}
                                </text>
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
            stroke="#111318"
            strokeWidth={1.2}
          />

          {/* Inward & Outward Ticks + Monospace Tick Labels */}
          <g stroke="#111318" strokeWidth={1}>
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
                    y={stickBottom + 17}
                    textAnchor="middle"
                    stroke="none"
                    className="tick-label"
                    fontSize={11}
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                    fill="#3E4452"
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
                    fontSize={11}
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                    fill="#3E4452"
                  >
                    {formatTickValue(t, yTickDecimals)}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Bold Axis Titles */}
          <text
            x={margin.left + plotW / 2}
            y={height - 10}
            textAnchor="middle"
            className="axis-title"
            fontSize={12}
            fontWeight={600}
            fill="#111318"
          >
            {xLabel}
          </text>

          <text
            x={16}
            y={margin.top + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 16 ${margin.top + plotH / 2})`}
            className="axis-title"
            fontSize={12}
            fontWeight={600}
            fill="#111318"
          >
            {yLabel}
          </text>

          {/* Interactive Crosshair & Stick Hover Overlay (ignored on SVG export) */}
          {hoverInfo && !isPanning && (
            <g data-export-ignore="true" pointerEvents="none">
              <line
                x1={hoverInfo.hoveredStick ? hoverInfo.hoveredStick.sx : hoverInfo.svgX}
                y1={margin.top}
                x2={hoverInfo.hoveredStick ? hoverInfo.hoveredStick.sx : hoverInfo.svgX}
                y2={stickBottom}
                stroke={hoverInfo.hoveredStick ? hoverInfo.hoveredStick.color : '#5A6070'}
                strokeWidth={hoverInfo.hoveredStick ? 1.1 : 0.9}
                strokeDasharray="2 2"
              />
              {!hoverInfo.hoveredStick && hoverInfo.svgY <= margin.top + plotH && (
                <line
                  x1={margin.left}
                  y1={hoverInfo.svgY}
                  x2={margin.left + plotW}
                  y2={hoverInfo.svgY}
                  stroke="#5A6070"
                  strokeWidth={0.9}
                  strokeDasharray="2 2"
                />
              )}

              {hoverInfo.hoveredStick ? (
                (() => {
                  const st = hoverInfo.hoveredStick;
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
                        fill="#111318"
                        fillOpacity={0.94}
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
                        fontFamily="JetBrains Mono, ui-monospace, monospace"
                        fill="#93C5FD"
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
                        fontFamily="JetBrains Mono, ui-monospace, monospace"
                        fill="#E2E4E9"
                      >
                        Rel. Intensity: {st.relIntensityPct.toFixed(1)}%
                      </text>
                    </g>
                  );
                })()
              ) : (
                (() => {
                  const boxW = hoverInfo.snappedY !== null ? 184 : 158;
                  const boxH = hoverInfo.snappedY !== null ? 46 : 30;
                  const flipLeft = hoverInfo.svgX + boxW + 14 > margin.left + plotW;
                  const bx = flipLeft ? hoverInfo.svgX - boxW - 10 : hoverInfo.svgX + 10;
                  const by = Math.min(
                    margin.top + plotH - boxH - 6,
                    Math.max(margin.top + 6, hoverInfo.svgY - boxH - 8)
                  );
                  return (
                    <g>
                      <rect
                        x={bx}
                        y={by}
                        width={boxW}
                        height={boxH}
                        rx={3}
                        fill="#111318"
                        fillOpacity={0.92}
                      />
                      <text
                        x={bx + 8}
                        y={by + 14}
                        fontSize={10.5}
                        fontFamily="JetBrains Mono, ui-monospace, monospace"
                        fill="#F7F7F5"
                      >
                        x: {formatTickValue(hoverInfo.dataX)} · y: {formatTickValue(hoverInfo.dataY)}
                      </text>
                      {hoverInfo.snappedY !== null && (
                        <text
                          x={bx + 8}
                          y={by + 32}
                          fontSize={10}
                          fontFamily="JetBrains Mono, ui-monospace, monospace"
                          fill="#93C5FD"
                        >
                          curve y: {formatTickValue(hoverInfo.snappedY)}
                        </text>
                      )}
                    </g>
                  );
                })()
              )}
            </g>
          )}
        </svg>
      </div>
    </section>
  );
};
