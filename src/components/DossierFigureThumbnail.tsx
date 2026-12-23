import React, { useMemo } from 'react';
import type { Point2D } from '../math/regression';
import type { DerivedWorkspaceResults } from '../utils/derivedResults';
import { formatFixed } from '../utils/formatters';
import type { ModuleId, WorkspaceModulesState } from '../utils/workspace';

interface DossierFigureThumbnailProps {
  moduleId: ModuleId;
  caption: string;
  modules: WorkspaceModulesState;
  derived: DerivedWorkspaceResults;
}

const VIEW_W = 260;
const VIEW_H = 112;
const PAD = { top: 8, right: 8, bottom: 20, left: 10 };
const PLOT_W = VIEW_W - PAD.left - PAD.right;
const PLOT_H = VIEW_H - PAD.top - PAD.bottom;

function downsamplePoints(pts: Point2D[], maxPts = 140): Point2D[] {
  if (pts.length <= maxPts) return pts;
  const step = Math.max(1, Math.floor(pts.length / maxPts));
  const out: Point2D[] = [];
  for (let i = 0; i < pts.length; i += step) {
    out.push(pts[i]);
  }
  const last = pts[pts.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

function buildPath(
  pts: Point2D[],
  mapX: (x: number) => number,
  mapY: (y: number) => number
): string {
  if (pts.length === 0) return '';
  const parts: string[] = [];
  for (let i = 0; i < pts.length; i++) {
    const px = mapX(pts[i].x);
    const py = mapY(pts[i].y);
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    parts.push(`${parts.length === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
  }
  return parts.join(' ');
}

export const DossierFigureThumbnail: React.FC<DossierFigureThumbnailProps> = ({
  moduleId,
  caption,
  modules,
  derived,
}) => {
  const geometry = useMemo(() => {
    let primary: Point2D[] = [];
    let secondary: Point2D[] = [];
    let fitCurve: Point2D[] = [];
    let auxLine: Point2D[] = [];
    let highlightRange: [number, number] | null = null;
    let markerDot: Point2D | null = null;
    let reverseX = false;
    let xUnit = '';

    if (moduleId === 'xrd') {
      primary = derived.xrd.primaryPts;
      const showFit = modules.xrd.showPeakFitOverlay !== false;
      fitCurve = showFit
        ? modules.xrd.deconvPeakCount > 1 && derived.xrd.deconvolution?.valid
          ? derived.xrd.deconvolution.compositeCurve
          : derived.xrd.peakAnalysis.valid
          ? derived.xrd.peakAnalysis.fittedCurve
          : []
        : [];
      highlightRange = showFit ? [modules.xrd.peakMin, modules.xrd.peakMax] : null;
      xUnit = '°';
    } else if (moduleId === 'raman') {
      primary = derived.raman.primaryPts;
      fitCurve = derived.raman.deconv.valid ? derived.raman.deconv.compositeCurve : [];
      highlightRange = [modules.raman.winMin, modules.raman.winMax];
      xUnit = ' cm⁻¹';
    } else if (moduleId === 'ftir') {
      primary = derived.ftir.primaryDisplayPts;
      const basePts = derived.ftir.bandAnalysis?.localBaselinePts ?? [];
      fitCurve =
        modules.ftir.displayMode === 'transmittance'
          ? basePts.map((p) => ({ x: p.x, y: 100 * Math.pow(10, -p.y) }))
          : basePts;
      highlightRange = [modules.ftir.winMin, modules.ftir.winMax];
      reverseX = modules.ftir.reverseAxis;
      xUnit = ' cm⁻¹';
    } else if (moduleId === 'tauc') {
      primary = derived.tauc.analysis.points.map((p) => ({ x: p.hv, y: p.taucY }));
      fitCurve = derived.tauc.analysis.valid ? derived.tauc.analysis.tangentLine : [];
      auxLine = derived.tauc.analysis.valid ? derived.tauc.analysis.baselineLine : [];
      highlightRange = [modules.tauc.hvMin, modules.tauc.hvMax];
      if (derived.tauc.analysis.valid && derived.tauc.analysis.bandGapEv !== null) {
        markerDot = derived.tauc.analysis.intersectionPoint ?? {
          x: derived.tauc.analysis.bandGapEv,
          y: 0,
        };
      }
      xUnit = ' eV';
    } else {
      primary = derived.bet.adsorptionPts;
      secondary = modules.bet.showDesorption ? derived.bet.desorptionPts : [];
      highlightRange = [modules.bet.pMin, modules.bet.pMax];
      xUnit = '';
    }

    const validPrimary = primary.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    if (validPrimary.length < 2) {
      return null;
    }

    const allPts = [...validPrimary, ...secondary, ...fitCurve, ...auxLine].filter(
      (p) => Number.isFinite(p.x) && Number.isFinite(p.y)
    );
    const minX = Math.min(...allPts.map((p) => p.x));
    const maxX = Math.max(...allPts.map((p) => p.x));
    const minY = Math.min(...allPts.map((p) => p.y));
    const maxY = Math.max(...allPts.map((p) => p.y));

    const spanX = Math.max(1e-6, maxX - minX);
    const spanY = Math.max(1e-6, maxY - minY);
    const yPad = spanY * 0.08;
    const y0 = minY - yPad;
    const y1 = maxY + yPad;

    const mapX = (x: number) => {
      const t = (x - minX) / spanX;
      return PAD.left + (reverseX ? 1 - t : t) * PLOT_W;
    };
    const mapY = (y: number) => {
      const t = (y - y0) / Math.max(1e-6, y1 - y0);
      return PAD.top + (1 - t) * PLOT_H;
    };

    const primaryDown = downsamplePoints(
      reverseX ? [...validPrimary].sort((a, b) => b.x - a.x) : [...validPrimary].sort((a, b) => a.x - b.x)
    );
    const secondaryDown = downsamplePoints(
      [...secondary].filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    );

    const winRect = (() => {
      if (!highlightRange) return null;
      const px0 = mapX(highlightRange[0]);
      const px1 = mapX(highlightRange[1]);
      const rx = Math.max(PAD.left, Math.min(px0, px1));
      const rxEnd = Math.min(PAD.left + PLOT_W, Math.max(px0, px1));
      if (rxEnd <= rx) return null;
      return { x: rx, width: rxEnd - rx };
    })();

    const leftBoundLabel = `${formatFixed(reverseX ? maxX : minX, moduleId === 'bet' ? 2 : moduleId === 'tauc' ? 1 : 0)}${xUnit}`;
    const rightBoundLabel = `${formatFixed(reverseX ? minX : maxX, moduleId === 'bet' ? 2 : moduleId === 'tauc' ? 1 : 0)}${xUnit}`;

    return {
      primaryPath: buildPath(primaryDown, mapX, mapY),
      secondaryPath: buildPath(secondaryDown, mapX, mapY),
      fitPath: buildPath(fitCurve, mapX, mapY),
      auxPath: buildPath(auxLine, mapX, mapY),
      winRect,
      dot: markerDot
        ? { cx: mapX(markerDot.x), cy: mapY(markerDot.y) }
        : null,
      leftBoundLabel,
      rightBoundLabel,
    };
  }, [moduleId, modules, derived]);

  return (
    <figure
      data-testid={`dossier-thumbnail-${moduleId}`}
      className="break-inside-avoid rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2 space-y-1.5"
    >
      {geometry ? (
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={caption}
          className="w-full h-auto block"
        >
          {/* Plot Background & Frame */}
          <rect
            x={PAD.left}
            y={PAD.top}
            width={PLOT_W}
            height={PLOT_H}
            fill="var(--bg-canvas)"
            stroke="var(--border-control)"
            strokeWidth={0.75}
          />

          {/* Highlight Window */}
          {geometry.winRect && (
            <rect
              x={geometry.winRect.x}
              y={PAD.top}
              width={geometry.winRect.width}
              height={PLOT_H}
              fill="var(--series-fit)"
              fillOpacity={0.07}
              stroke="var(--series-fit)"
              strokeOpacity={0.35}
              strokeWidth={0.6}
              strokeDasharray="2 2"
            />
          )}

          {/* Auxiliary Baseline (Makuła) */}
          {geometry.auxPath && (
            <path
              d={geometry.auxPath}
              fill="none"
              stroke="var(--series-secondary)"
              strokeWidth={1.0}
              strokeDasharray="2.5 2"
            />
          )}

          {/* Primary Experimental Trace */}
          <path
            d={geometry.primaryPath}
            fill="none"
            stroke="var(--series-primary)"
            strokeWidth={1.35}
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* Secondary / Desorption Trace */}
          {geometry.secondaryPath && (
            <path
              d={geometry.secondaryPath}
              fill="none"
              stroke="var(--series-secondary)"
              strokeWidth={1.15}
              strokeDasharray="3 2"
              strokeLinejoin="round"
            />
          )}

          {/* Fit Envelope / Tangent / Local Baseline */}
          {geometry.fitPath && (
            <path
              d={geometry.fitPath}
              fill="none"
              stroke="var(--series-fit)"
              strokeWidth={1.35}
              strokeDasharray={moduleId === 'tauc' || moduleId === 'ftir' ? '3 2' : undefined}
              strokeLinejoin="round"
            />
          )}

          {/* Optical Band Gap Marker */}
          {geometry.dot && (
            <circle
              cx={geometry.dot.cx}
              cy={geometry.dot.cy}
              r={2.5}
              fill="var(--series-fit)"
              stroke="var(--bg-canvas)"
              strokeWidth={0.8}
            />
          )}

          {/* Bottom X-Bounds Readout */}
          <text
            x={PAD.left}
            y={VIEW_H - 5}
            fontSize={8}
            fontFamily="var(--font-mono)"
            fill="var(--ink-muted)"
            textAnchor="start"
          >
            {geometry.leftBoundLabel}
          </text>
          <text
            x={PAD.left + PLOT_W}
            y={VIEW_H - 5}
            fontSize={8}
            fontFamily="var(--font-mono)"
            fill="var(--ink-muted)"
            textAnchor="end"
          >
            {geometry.rightBoundLabel}
          </text>
        </svg>
      ) : (
        <div className="h-[112px] flex items-center justify-center text-[11px] font-mono text-[var(--ink-muted)] bg-[var(--bg-subtle)] rounded-[var(--radius-control)]">
          No curve points loaded
        </div>
      )}
      <figcaption className="text-[10.5px] text-[var(--ink-secondary)] leading-snug">
        {caption}
      </figcaption>
    </figure>
  );
};
