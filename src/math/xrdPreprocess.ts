/**
 * Pro XRD Preprocessing, Axis Transform, Zero-Calibration & Background Removal Engine
 *
 * Pure, deterministic TypeScript implementations of:
 * - Axis transforms: 2θ (°) ↔ d-spacing (Å) ↔ Q (Å⁻¹)
 * - Y-scale transforms: Linear, signed √I, safe Log₁₀
 * - Active 2θ scan cropping & internal-standard zero-offset calibration
 * - SNIP (Statistics-sensitive Non-linear Iterative Peak-clipping in LLS space)
 * - Anchor Spline (Monotone cubic Hermite / PCHIP lower-envelope baseline)
 * - Intensity normalization modes: None, Max = 100, Min–Max (0–1), Total Area = 1
 */

import type { Point2D } from './regression';
import { normalizePattern, subtractPiecewiseLinearBaseline } from './xrd';

export type XrdXAxisMode = 'twoTheta' | 'd' | 'q';
export type XrdYScaleMode = 'linear' | 'sqrt' | 'log';
export type XrdBaselineMode = 'none' | 'piecewise-linear' | 'snip' | 'anchor-spline';
export type XrdNormalizationMode = 'none' | 'max100' | 'minmax01' | 'area1';

export interface XrdCalibrationStandard {
  id: string;
  label: string;
  reflection: string;
  /** Interplanar d-spacing in Angstroms (wavelength-independent NIST SRM reference) */
  dAngstrom: number;
  /** Reference 2θ in degrees for Cu Kα (1.5406 Å) */
  twoThetaCuDeg: number;
}

export const XRD_CALIBRATION_STANDARDS: XrdCalibrationStandard[] = [
  {
    id: 'si-111',
    label: 'Si (111)',
    reflection: 'NIST SRM 640f',
    dAngstrom: 3.1356,
    twoThetaCuDeg: 28.443,
  },
  {
    id: 'lab6-110',
    label: 'LaB₆ (110)',
    reflection: 'NIST SRM 660c',
    dAngstrom: 2.9396,
    twoThetaCuDeg: 30.385,
  },
  {
    id: 'al2o3-113',
    label: 'Al₂O₃ (113)',
    reflection: 'NIST SRM 676a',
    dAngstrom: 2.0854,
    twoThetaCuDeg: 43.355,
  },
];

// ---------------------------------------------------------------------------
// 1. Coupled X-Axis Transforms (2θ ↔ d ↔ Q) & Y-Scale Transforms
// ---------------------------------------------------------------------------

/** Convert 2θ (deg) to interplanar spacing d (Å) = λ / (2 sin θ). */
export function twoThetaToD(twoThetaDeg: number, lambdaAngstrom: number): number | null {
  if (!Number.isFinite(twoThetaDeg) || !Number.isFinite(lambdaAngstrom) || lambdaAngstrom <= 0) {
    return null;
  }
  if (twoThetaDeg <= 0.05 || twoThetaDeg >= 179.95) return null;
  const sinTheta = Math.sin((twoThetaDeg * Math.PI) / 360);
  if (sinTheta <= 1e-9) return null;
  return lambdaAngstrom / (2 * sinTheta);
}

/** Convert interplanar spacing d (Å) back to 2θ (deg) = 2 arcsin(λ / (2d)). */
export function dToTwoTheta(dAngstrom: number, lambdaAngstrom: number): number | null {
  if (!Number.isFinite(dAngstrom) || !Number.isFinite(lambdaAngstrom) || dAngstrom <= 0 || lambdaAngstrom <= 0) {
    return null;
  }
  const sinTheta = lambdaAngstrom / (2 * dAngstrom);
  if (sinTheta <= 0 || sinTheta >= 0.999999) return null;
  return (360 / Math.PI) * Math.asin(sinTheta);
}

/** Convert 2θ (deg) to momentum transfer Q (Å⁻¹) = 4π sin θ / λ. */
export function twoThetaToQ(twoThetaDeg: number, lambdaAngstrom: number): number | null {
  if (!Number.isFinite(twoThetaDeg) || !Number.isFinite(lambdaAngstrom) || lambdaAngstrom <= 0) {
    return null;
  }
  if (twoThetaDeg <= 0 || twoThetaDeg >= 180) return null;
  const sinTheta = Math.sin((twoThetaDeg * Math.PI) / 360);
  if (sinTheta <= 0) return null;
  return (4 * Math.PI * sinTheta) / lambdaAngstrom;
}

/** Convert momentum transfer Q (Å⁻¹) back to 2θ (deg). */
export function qToTwoTheta(qInvAngstrom: number, lambdaAngstrom: number): number | null {
  if (!Number.isFinite(qInvAngstrom) || !Number.isFinite(lambdaAngstrom) || qInvAngstrom <= 0 || lambdaAngstrom <= 0) {
    return null;
  }
  const sinTheta = (qInvAngstrom * lambdaAngstrom) / (4 * Math.PI);
  if (sinTheta <= 0 || sinTheta >= 0.999999) return null;
  return (360 / Math.PI) * Math.asin(sinTheta);
}

/** Compute standard 2θ target for active wavelength λ. */
export function getStandardTwoThetaForLambda(
  std: XrdCalibrationStandard,
  lambdaAngstrom: number
): number {
  if (Math.abs(lambdaAngstrom - 1.5406) < 1e-4) return std.twoThetaCuDeg;
  return dToTwoTheta(std.dAngstrom, lambdaAngstrom) ?? std.twoThetaCuDeg;
}

/** Transform 2θ (deg) to active display X coordinate. */
export function transformXrdX(
  twoThetaDeg: number,
  mode: XrdXAxisMode,
  lambdaAngstrom: number
): number | null {
  if (mode === 'twoTheta') return Number.isFinite(twoThetaDeg) ? twoThetaDeg : null;
  if (mode === 'd') return twoThetaToD(twoThetaDeg, lambdaAngstrom);
  return twoThetaToQ(twoThetaDeg, lambdaAngstrom);
}

/** Invert active display X coordinate back to 2θ (deg). */
export function inverseTransformXrdX(
  xVal: number,
  mode: XrdXAxisMode,
  lambdaAngstrom: number
): number | null {
  if (mode === 'twoTheta') return Number.isFinite(xVal) ? xVal : null;
  if (mode === 'd') return dToTwoTheta(xVal, lambdaAngstrom);
  return qToTwoTheta(xVal, lambdaAngstrom);
}

/** Transform an array of (2θ, I) points into the active X-axis representation. */
export function transformXrdPointsX(
  points: Point2D[],
  mode: XrdXAxisMode,
  lambdaAngstrom: number
): Point2D[] {
  if (mode === 'twoTheta') return points;
  const out: Point2D[] = [];
  for (let i = 0; i < points.length; i++) {
    const tx = transformXrdX(points[i].x, mode, lambdaAngstrom);
    if (tx !== null && Number.isFinite(tx) && Number.isFinite(points[i].y)) {
      out.push({ x: tx, y: points[i].y });
    }
  }
  return out;
}

/** Signed square-root Y transform: preserves negative d-XRD lobes without NaN. */
export function signedSqrt(y: number): number {
  if (!Number.isFinite(y)) return 0;
  return Math.sign(y) * Math.sqrt(Math.abs(y));
}

/** Inverse of signed square-root transform. */
export function inverseSignedSqrt(s: number): number {
  if (!Number.isFinite(s)) return 0;
  return Math.sign(s) * s * s;
}

/** Safe base-10 logarithm with configurable positive floor. */
export function safeLog10(y: number, floor = 1e-2): number {
  const safeFloor = Math.max(1e-9, Number.isFinite(floor) ? floor : 1e-2);
  const clamped = Number.isFinite(y) ? Math.max(y, safeFloor) : safeFloor;
  return Math.log10(clamped);
}

// ---------------------------------------------------------------------------
// 2. Scan Cropping, Zero-Offset Calibration & Normalization
// ---------------------------------------------------------------------------

/** Crop a 2θ scan to [cropMin, cropMax] (inclusive). Returns original if invalid or < 3 pts. */
export function cropXrdPattern(
  points: Point2D[],
  cropMin: number | null,
  cropMax: number | null
): Point2D[] {
  if (points.length === 0) return [];
  if (cropMin === null && cropMax === null) return points;
  const lo = cropMin !== null && Number.isFinite(cropMin) ? cropMin : -Infinity;
  const hi = cropMax !== null && Number.isFinite(cropMax) ? cropMax : Infinity;
  if (lo >= hi) return points;
  const cropped = points.filter((p) => Number.isFinite(p.x) && p.x >= lo - 1e-9 && p.x <= hi + 1e-9);
  return cropped.length >= 3 ? cropped : points;
}

/** Shift 2θ positions by a constant calibration zero-offset Δ2θ_cal (degrees). */
export function applyZeroOffsetCalibration(
  points: Point2D[],
  zeroOffsetDeg: number
): Point2D[] {
  if (!Number.isFinite(zeroOffsetDeg) || Math.abs(zeroOffsetDeg) < 1e-9) return points;
  return points.map((p) => ({ x: p.x + zeroOffsetDeg, y: p.y }));
}

/** Normalize XRD intensity according to selected mode. */
export function normalizeXrdIntensity(
  points: Point2D[],
  mode: XrdNormalizationMode
): Point2D[] {
  if (mode === 'none' || points.length === 0) return points;

  if (mode === 'minmax01') {
    return normalizePattern(points);
  }

  if (mode === 'max100') {
    let maxY = -Infinity;
    for (let i = 0; i < points.length; i++) {
      if (Number.isFinite(points[i].y) && points[i].y > maxY) {
        maxY = points[i].y;
      }
    }
    if (!Number.isFinite(maxY) || maxY <= 1e-12) return points;
    const scale = 100 / maxY;
    return points.map((p) => ({ x: p.x, y: p.y * scale }));
  }

  // 'area1': normalize by total positive trapezoidal area ∫ max(0, I) d(2θ) = 1
  const sorted = [...points].sort((a, b) => a.x - b.x);
  let area = 0;
  for (let i = 1; i < sorted.length; i++) {
    const dx = sorted[i].x - sorted[i - 1].x;
    if (dx <= 0) continue;
    const y0 = Math.max(0, sorted[i - 1].y);
    const y1 = Math.max(0, sorted[i].y);
    area += 0.5 * (y0 + y1) * dx;
  }
  if (!Number.isFinite(area) || area <= 1e-12) return points;
  const invArea = 1 / area;
  return points.map((p) => ({ x: p.x, y: p.y * invArea }));
}

export function getXrdYAxisLabel(
  normMode: XrdNormalizationMode,
  yScale: XrdYScaleMode
): string {
  const base =
    normMode === 'max100'
      ? 'Rel. Intensity (%)'
      : normMode === 'minmax01' || normMode === 'area1'
      ? 'Norm. Intensity (a.u.)'
      : 'Intensity (counts)';

  if (yScale === 'sqrt') return `${base} [√I]`;
  if (yScale === 'log') return `${base} [log₁₀]`;
  return base;
}

// ---------------------------------------------------------------------------
// 3. Background Removal Engines (SNIP, Anchor Spline / PCHIP, Piecewise Linear)
// ---------------------------------------------------------------------------

export interface BaselineRemovalResult {
  corrected: Point2D[];
  baseline: Point2D[];
  anchors?: Point2D[];
}

/**
 * SNIP (Statistics-sensitive Non-linear Iterative Peak-clipping) background estimator
 * in LLS space:
 *   v(i) = ln(ln(sqrt(max(0, y_i - y_min) + 1) + 1) + 1)
 *   For p = m, m-1, ..., 1 (decreasing window order for smoother curvature):
 *     v_new(i) = min(v(i), 0.5 * (v(i - p) + v(i + p)))
 *   Inverse LLS returns smooth background strictly beneath sharp Bragg peaks.
 */
export function computeSnipBaseline(
  points: Point2D[],
  windowWidth = 24
): BaselineRemovalResult {
  if (points.length < 5) {
    return {
      corrected: points,
      baseline: points.map((p) => ({ x: p.x, y: 0 })),
    };
  }

  const sorted = [...points].sort((a, b) => a.x - b.x);
  const n = sorted.length;
  const m = Math.max(4, Math.min(Math.floor(n / 3), Math.round(windowWidth)));

  // Floor offset so LLS is strictly well-defined even if points dip slightly below zero
  let minY = Infinity;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(sorted[i].y) && sorted[i].y < minY) minY = sorted[i].y;
  }
  const shiftY = Number.isFinite(minY) && minY < 0 ? -minY : 0;

  // Forward LLS operator
  let v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const val = Math.max(0, (Number.isFinite(sorted[i].y) ? sorted[i].y : 0) + shiftY);
    v[i] = Math.log(Math.log(Math.sqrt(val + 1) + 1) + 1);
  }

  // Decreasing-window SNIP clipping (Morháč et al., 1997 — avoids peak-shoulder ridges)
  let next = new Float64Array(n);
  for (let p = m; p >= 1; p--) {
    for (let i = 0; i < n; i++) {
      const iL = Math.max(0, i - p);
      const iR = Math.min(n - 1, i + p);
      const avg = 0.5 * (v[iL] + v[iR]);
      next[i] = Math.min(v[i], avg);
    }
    const tmp = v;
    v = next;
    next = tmp;
  }

  // Inverse LLS operator
  const baseline: Point2D[] = new Array(n);
  const corrected: Point2D[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const inner = Math.exp(Math.exp(v[i]) - 1) - 1;
    const rawBase = Math.max(0, inner * inner - 1) - shiftY;
    const clampedBase = Math.min(sorted[i].y, rawBase);
    baseline[i] = { x: sorted[i].x, y: clampedBase };
    corrected[i] = { x: sorted[i].x, y: Math.max(0, sorted[i].y - clampedBase) };
  }

  return { corrected, baseline };
}

/**
 * Monotone Cubic Hermite (PCHIP — Fritsch-Carlson 1980) interpolation.
 * Guarantees zero overshoot/ringing between anchor points on steep or curved halos.
 */
export function evaluatePchipSpline(anchors: Point2D[], targetXs: number[]): number[] {
  const m = anchors.length;
  if (m === 0) return targetXs.map(() => 0);
  if (m === 1) return targetXs.map(() => anchors[0].y);
  if (m === 2) {
    const dx = anchors[1].x - anchors[0].x;
    const slope = Math.abs(dx) > 1e-12 ? (anchors[1].y - anchors[0].y) / dx : 0;
    return targetXs.map((x) => anchors[0].y + slope * (x - anchors[0].x));
  }

  const h = new Float64Array(m - 1);
  const delta = new Float64Array(m - 1);
  for (let k = 0; k < m - 1; k++) {
    h[k] = Math.max(1e-12, anchors[k + 1].x - anchors[k].x);
    delta[k] = (anchors[k + 1].y - anchors[k].y) / h[k];
  }

  const d = new Float64Array(m);
  // Interior slopes: weighted harmonic mean when secants have same sign
  for (let k = 1; k < m - 1; k++) {
    if (delta[k - 1] * delta[k] <= 0) {
      d[k] = 0;
    } else {
      const w1 = 2 * h[k] + h[k - 1];
      const w2 = h[k] + 2 * h[k - 1];
      d[k] = (w1 + w2) / (w1 / delta[k - 1] + w2 / delta[k]);
    }
  }

  // Endpoint slopes (non-centered three-point shape-preserving formula)
  let d0 = ((2 * h[0] + h[1]) * delta[0] - h[0] * delta[1]) / (h[0] + h[1]);
  if (Math.sign(d0) !== Math.sign(delta[0])) d0 = 0;
  else if (Math.sign(delta[0]) !== Math.sign(delta[1]) && Math.abs(d0) > Math.abs(3 * delta[0])) {
    d0 = 3 * delta[0];
  }
  d[0] = d0;

  let dm =
    ((2 * h[m - 2] + h[m - 3]) * delta[m - 2] - h[m - 2] * delta[m - 3]) /
    (h[m - 2] + h[m - 3]);
  if (Math.sign(dm) !== Math.sign(delta[m - 2])) dm = 0;
  else if (
    Math.sign(delta[m - 2]) !== Math.sign(delta[m - 3]) &&
    Math.abs(dm) > Math.abs(3 * delta[m - 2])
  ) {
    dm = 3 * delta[m - 2];
  }
  d[m - 1] = dm;

  // Evaluate Hermite cubic at each target x
  const out = new Array<number>(targetXs.length);
  let k = 0;
  for (let i = 0; i < targetXs.length; i++) {
    const x = targetXs[i];
    if (x <= anchors[0].x) {
      out[i] = anchors[0].y;
      continue;
    }
    if (x >= anchors[m - 1].x) {
      out[i] = anchors[m - 1].y;
      continue;
    }
    while (k < m - 2 && anchors[k + 1].x < x) k++;
    while (k > 0 && anchors[k].x > x) k--;

    const hk = h[k];
    const t = (x - anchors[k].x) / hk;
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;

    out[i] =
      h00 * anchors[k].y +
      h10 * hk * d[k] +
      h01 * anchors[k + 1].y +
      h11 * hk * d[k + 1];
  }

  return out;
}

/**
 * OriginPro Peak Analyzer–style Anchor Spline baseline:
 * Extracts `anchorCount` evenly distributed PCHIP spline knots along the
 * peak-stripped lower envelope (suppressing narrow crystalline Bragg peaks
 * while faithfully tracking broad amorphous glass/silica halos through their
 * crests) and interpolates them with a shape-preserving monotone PCHIP spline.
 */
export function computeAnchorSplineBaseline(
  points: Point2D[],
  anchorCount = 10
): BaselineRemovalResult {
  if (points.length < 6) {
    return {
      corrected: points,
      baseline: points.map((p) => ({ x: p.x, y: 0 })),
      anchors: [],
    };
  }

  const sorted = [...points].sort((a, b) => a.x - b.x);
  const n = sorted.length;
  const knotCount = Math.max(4, Math.min(20, Math.round(anchorCount)));

  // Use a narrow SNIP pre-filter sized to strip crystalline Bragg peaks
  // without eroding broad amorphous halos, giving clean anchor heights even
  // when an evenly spaced knot lands directly underneath a Bragg reflection.
  const narrowWindow = Math.max(4, Math.min(14, Math.round(n / (knotCount * 3.5))));
  const { baseline: envPts } = computeSnipBaseline(sorted, narrowWindow);

  const anchors: Point2D[] = [];
  for (let k = 0; k < knotCount; k++) {
    const idx = Math.min(n - 1, Math.round((k * (n - 1)) / (knotCount - 1)));
    const x = sorted[idx].x;
    const y = Math.min(sorted[idx].y, envPts[idx]?.y ?? sorted[idx].y);
    if (anchors.length === 0 || x > anchors[anchors.length - 1].x + 1e-6) {
      anchors.push({ x, y });
    }
  }

  const xs = sorted.map((p) => p.x);
  const baseYs = evaluatePchipSpline(anchors, xs);

  const baseline: Point2D[] = new Array(n);
  const corrected: Point2D[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const bVal = Math.min(sorted[i].y, baseYs[i]);
    baseline[i] = { x: sorted[i].x, y: bVal };
    corrected[i] = { x: sorted[i].x, y: Math.max(0, sorted[i].y - bVal) };
  }

  return { corrected, baseline, anchors };
}

/**
 * Unified XRD baseline removal dispatcher returning both corrected pattern and fitted baseline curve.
 */
export function applyXrdBaselineRemoval(
  points: Point2D[],
  mode: XrdBaselineMode,
  options: { snipWindow?: number; splineAnchors?: number } = {}
): BaselineRemovalResult {
  if (mode === 'none' || points.length < 4) {
    return { corrected: points, baseline: [] };
  }
  if (mode === 'snip') {
    return computeSnipBaseline(points, options.snipWindow ?? 24);
  }
  if (mode === 'anchor-spline') {
    return computeAnchorSplineBaseline(points, options.splineAnchors ?? 10);
  }

  // 'piecewise-linear': preserve exact legacy subtractPiecewiseLinearBaseline output
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const corrected = subtractPiecewiseLinearBaseline(sorted);
  const baseline = sorted.map((p, idx) => ({
    x: p.x,
    y: p.y - (corrected[idx]?.y ?? p.y),
  }));
  return { corrected, baseline };
}
