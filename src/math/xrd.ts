import { ordinaryLeastSquares, safeSqrt, type Point2D } from './regression';

export type RadiationSource = 'Cu' | 'Co' | 'Mo';

export const RADIATION_WAVELENGTHS: Record<
  RadiationSource,
  { label: string; symbol: string; lambdaAngstrom: number }
> = {
  Cu: { label: 'Cu Kα', symbol: 'Cu Kα (1.5406 Å)', lambdaAngstrom: 1.5406 },
  Co: { label: 'Co Kα', symbol: 'Co Kα (1.78897 Å)', lambdaAngstrom: 1.78897 },
  Mo: { label: 'Mo Kα', symbol: 'Mo Kα (0.71073 Å)', lambdaAngstrom: 0.71073 },
};

export type PeakProfileModel = 'gaussian' | 'lorentzian' | 'pseudo-voigt';
export type BroadeningCorrectionMode = 'gaussian' | 'linear';
export type BaselineMode = 'none' | 'piecewise-linear';

export interface XrdReferenceStick {
  twoThetaCu: number;
  hkl: string;
  relIntensity: number; // 0 to 1
}

export interface PeakAnalysisResult {
  valid: boolean;
  error?: string;
  warning?: string;
  twoTheta0: number;
  dSpacing: number;
  amplitude: number;
  baselineLeft: Point2D;
  baselineRight: Point2D;
  fwhmObs: number;
  fwhmCorr: number | null;
  scherrerSizeNm: number | null;
  fitRSquared: number;
  fittedCurve: Point2D[];
  baselineCurve: Point2D[];
  modelUsed: PeakProfileModel;
  eta: number;
}

export interface WhPeakEntry {
  id: string;
  label: string;
  twoTheta0: number;
  dSpacing: number;
  fwhmObs: number;
  fwhmCorr: number;
  scherrerSizeNm: number;
  xWH: number; // 4 * sin(theta)
  yWH: number; // beta_rad * cos(theta)
}

export interface WilliamsonHallResult {
  valid: boolean;
  error?: string;
  microstrain: number | null; // dimensionless (slope)
  microstrainPercent: number | null;
  crystalliteSizeNm: number | null; // K * lambda_nm / intercept
  intercept: number | null;
  rSquared: number | null;
  linePoints: Point2D[];
}

/**
 * Convert 2theta (degrees) from source wavelength to target wavelength via Bragg's Law:
 * lambda1 / (2 sin(theta1)) = d = lambda2 / (2 sin(theta2))
 */
export function convertTwoThetaWavelength(
  twoThetaDeg: number,
  fromLambda: number,
  toLambda: number
): number | null {
  if (
    !Number.isFinite(twoThetaDeg) ||
    !Number.isFinite(fromLambda) ||
    !Number.isFinite(toLambda) ||
    fromLambda <= 0 ||
    toLambda <= 0 ||
    twoThetaDeg <= 0 ||
    twoThetaDeg >= 180
  ) {
    return null;
  }
  if (Math.abs(fromLambda - toLambda) < 1e-9) return twoThetaDeg;

  const theta1Rad = (twoThetaDeg * Math.PI) / 360;
  const sinTheta2 = (toLambda / fromLambda) * Math.sin(theta1Rad);
  if (Math.abs(sinTheta2) >= 0.999999) return null;
  return (360 / Math.PI) * Math.asin(sinTheta2);
}

export function convertPatternWavelength(
  points: Point2D[],
  fromLambda: number,
  toLambda: number
): Point2D[] {
  if (Math.abs(fromLambda - toLambda) < 1e-9) return points;
  const out: Point2D[] = [];
  for (let i = 0; i < points.length; i++) {
    const converted = convertTwoThetaWavelength(points[i].x, fromLambda, toLambda);
    if (converted !== null && Number.isFinite(converted)) {
      out.push({ x: converted, y: points[i].y });
    }
  }
  return out;
}

export function computeDSpacing(twoThetaDeg: number, lambdaAngstrom: number): number | null {
  if (!Number.isFinite(twoThetaDeg) || twoThetaDeg <= 0 || twoThetaDeg >= 180) return null;
  const sinTheta = Math.sin((twoThetaDeg * Math.PI) / 360);
  if (sinTheta <= 1e-12) return null;
  return lambdaAngstrom / (2 * sinTheta);
}

/**
 * Piecewise linear baseline subtraction using lower-envelope local minima across segments
 * plus pattern endpoints.
 */
export function subtractPiecewiseLinearBaseline(points: Point2D[], segments = 14): Point2D[] {
  if (points.length < 4) return points;

  const sorted = [...points].sort((a, b) => a.x - b.x);
  const n = sorted.length;
  const segCount = Math.max(3, Math.min(segments, Math.floor(n / 6)));
  const anchors: Point2D[] = [sorted[0]];

  for (let s = 0; s < segCount; s++) {
    const startIdx = Math.floor((s * n) / segCount);
    const endIdx = Math.min(n - 1, Math.floor(((s + 1) * n) / segCount));
    let minPt = sorted[startIdx];
    for (let i = startIdx + 1; i <= endIdx; i++) {
      if (sorted[i].y < minPt.y) {
        minPt = sorted[i];
      }
    }
    if (minPt.x > anchors[anchors.length - 1].x + 1e-6) {
      anchors.push(minPt);
    }
  }

  if (sorted[n - 1].x > anchors[anchors.length - 1].x + 1e-6) {
    anchors.push(sorted[n - 1]);
  }

  // Filter out upward spikes in anchors (keep gentle lower baseline)
  const refined: Point2D[] = [anchors[0]];
  for (let i = 1; i < anchors.length - 1; i++) {
    const prev = refined[refined.length - 1];
    const curr = anchors[i];
    const next = anchors[i + 1];
    const t = (curr.x - prev.x) / Math.max(1e-9, next.x - prev.x);
    const interpY = prev.y + t * (next.y - prev.y);
    if (curr.y <= interpY * 1.08 + 1e-6) {
      refined.push(curr);
    }
  }
  refined.push(anchors[anchors.length - 1]);

  // Interpolate baseline at every x
  let aIdx = 0;
  return sorted.map((p) => {
    while (aIdx < refined.length - 2 && refined[aIdx + 1].x < p.x) {
      aIdx++;
    }
    const left = refined[aIdx];
    const right = refined[aIdx + 1];
    const denom = right.x - left.x;
    const base =
      denom > 1e-9
        ? left.y + ((p.x - left.x) / denom) * (right.y - left.y)
        : left.y;
    return { x: p.x, y: Math.max(0, p.y - base) };
  });
}

export function normalizePattern(points: Point2D[]): Point2D[] {
  if (points.length === 0) return [];
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    if (points[i].y < minY) minY = points[i].y;
    if (points[i].y > maxY) maxY = points[i].y;
  }
  const span = maxY - minY;
  if (span <= 1e-12) {
    return points.map((p) => ({ x: p.x, y: 0 }));
  }
  return points.map((p) => ({ x: p.x, y: (p.y - minY) / span }));
}

export function evalPeakProfile(
  x: number,
  x0: number,
  fwhm: number,
  amplitude: number,
  model: PeakProfileModel,
  eta: number
): number {
  const safeW = Math.max(1e-4, fwhm);
  const u = (x - x0) / safeW;
  const g = Math.exp(-4 * Math.LN2 * u * u);
  const l = 1 / (1 + 4 * u * u);

  if (model === 'gaussian') return amplitude * g;
  if (model === 'lorentzian') return amplitude * l;
  const clampedEta = Math.min(1, Math.max(0, eta));
  return amplitude * (clampedEta * l + (1 - clampedEta) * g);
}

export interface AnalyzePeakParams {
  points: Point2D[];
  minTwoTheta: number;
  maxTwoTheta: number;
  lambdaAngstrom: number;
  betaInstDeg: number;
  correctionMode: BroadeningCorrectionMode;
  shapeFactorK: number;
  model: PeakProfileModel;
  eta: number;
}

export function analyzePeakWindow(params: AnalyzePeakParams): PeakAnalysisResult {
  const {
    points,
    minTwoTheta,
    maxTwoTheta,
    lambdaAngstrom,
    betaInstDeg,
    correctionMode,
    shapeFactorK,
    model,
    eta,
  } = params;

  const emptyResult = (error: string): PeakAnalysisResult => ({
    valid: false,
    error,
    twoTheta0: NaN,
    dSpacing: NaN,
    amplitude: NaN,
    baselineLeft: { x: minTwoTheta, y: 0 },
    baselineRight: { x: maxTwoTheta, y: 0 },
    fwhmObs: NaN,
    fwhmCorr: null,
    scherrerSizeNm: null,
    fitRSquared: NaN,
    fittedCurve: [],
    baselineCurve: [],
    modelUsed: model,
    eta,
  });

  if (minTwoTheta >= maxTwoTheta) {
    return emptyResult('Peak window minimum must be less than maximum.');
  }

  const windowPts = points
    .filter((p) => p.x >= minTwoTheta && p.x <= maxTwoTheta && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);

  if (windowPts.length < 5) {
    return emptyResult('Fewer than 5 data points in peak window. Widen the 2θ range.');
  }

  // Local linear baseline anchored on edges (average of up to 3 points on each side)
  const edgeN = Math.min(3, Math.floor(windowPts.length / 4));
  let leftX = 0;
  let leftY = 0;
  let rightX = 0;
  let rightY = 0;
  for (let i = 0; i < edgeN; i++) {
    leftX += windowPts[i].x;
    leftY += windowPts[i].y;
    rightX += windowPts[windowPts.length - 1 - i].x;
    rightY += windowPts[windowPts.length - 1 - i].y;
  }
  const bLeft: Point2D = { x: leftX / edgeN, y: leftY / edgeN };
  const bRight: Point2D = { x: rightX / edgeN, y: rightY / edgeN };

  const baselineAt = (x: number): number => {
    const dx = bRight.x - bLeft.x;
    if (Math.abs(dx) < 1e-9) return bLeft.y;
    return bLeft.y + ((x - bLeft.x) / dx) * (bRight.y - bLeft.y);
  };

  const netPts = windowPts.map((p) => ({
    x: p.x,
    y: p.y - baselineAt(p.x),
  }));

  // Locate peak maximum
  let maxIdx = 0;
  for (let i = 1; i < netPts.length; i++) {
    if (netPts[i].y > netPts[maxIdx].y) maxIdx = i;
  }

  const rawAmp = netPts[maxIdx].y;
  if (rawAmp <= 1e-9) {
    return emptyResult('No positive peak detected above local baseline in selected window.');
  }

  // Parabolic refinement around peak top
  let x0Est = netPts[maxIdx].x;
  if (maxIdx > 0 && maxIdx < netPts.length - 1) {
    const y1 = netPts[maxIdx - 1].y;
    const y2 = netPts[maxIdx].y;
    const y3 = netPts[maxIdx + 1].y;
    const denom = y1 - 2 * y2 + y3;
    if (Math.abs(denom) > 1e-12) {
      const step = netPts[maxIdx + 1].x - netPts[maxIdx].x;
      const delta = (0.5 * (y1 - y3)) / denom;
      if (Math.abs(delta) <= 1) {
        x0Est = netPts[maxIdx].x + delta * step;
      }
    }
  }

  // Estimate FWHM by interpolating left & right half-max crossings
  const halfMax = rawAmp * 0.5;
  let leftCross: number | null = null;
  for (let i = maxIdx; i > 0; i--) {
    if (netPts[i].y >= halfMax && netPts[i - 1].y <= halfMax) {
      const dy = netPts[i].y - netPts[i - 1].y;
      const t = Math.abs(dy) > 1e-12 ? (halfMax - netPts[i - 1].y) / dy : 0.5;
      leftCross = netPts[i - 1].x + t * (netPts[i].x - netPts[i - 1].x);
      break;
    }
  }

  let rightCross: number | null = null;
  for (let i = maxIdx; i < netPts.length - 1; i++) {
    if (netPts[i].y >= halfMax && netPts[i + 1].y <= halfMax) {
      const dy = netPts[i].y - netPts[i + 1].y;
      const t = Math.abs(dy) > 1e-12 ? (netPts[i].y - halfMax) / dy : 0.5;
      rightCross = netPts[i].x + t * (netPts[i + 1].x - netPts[i].x);
      break;
    }
  }

  let wEst =
    leftCross !== null && rightCross !== null
      ? Math.max(0.02, rightCross - leftCross)
      : Math.max(0.08, (maxTwoTheta - minTwoTheta) * 0.15);

  // Coordinate-descent refinement of (x0, w, amp) to match the selected profile model
  let bestX0 = x0Est;
  let bestW = wEst;
  let bestAmp = rawAmp;

  const evalSSR = (cx: number, cw: number, ca: number): number => {
    let ssr = 0;
    for (let i = 0; i < netPts.length; i++) {
      const pred = evalPeakProfile(netPts[i].x, cx, cw, ca, model, eta);
      const diff = netPts[i].y - pred;
      ssr += diff * diff;
    }
    return ssr;
  };

  let bestSSR = evalSSR(bestX0, bestW, bestAmp);
  let stepX = Math.max(0.01, bestW * 0.1);
  let stepW = Math.max(0.01, bestW * 0.15);
  let stepA = Math.max(1e-6, bestAmp * 0.08);

  for (let iter = 0; iter < 24; iter++) {
    let improved = false;
    // Optimize x0
    for (const dir of [-1, 1]) {
      const cand = bestX0 + dir * stepX;
      if (cand >= minTwoTheta && cand <= maxTwoTheta) {
        const ssr = evalSSR(cand, bestW, bestAmp);
        if (ssr < bestSSR) {
          bestSSR = ssr;
          bestX0 = cand;
          improved = true;
        }
      }
    }
    // Optimize FWHM
    for (const dir of [-1, 1]) {
      const cand = bestW + dir * stepW;
      if (cand >= 0.015 && cand <= maxTwoTheta - minTwoTheta) {
        const ssr = evalSSR(bestX0, cand, bestAmp);
        if (ssr < bestSSR) {
          bestSSR = ssr;
          bestW = cand;
          improved = true;
        }
      }
    }
    // Optimize Amplitude
    for (const dir of [-1, 1]) {
      const cand = bestAmp + dir * stepA;
      if (cand > 0) {
        const ssr = evalSSR(bestX0, bestW, cand);
        if (ssr < bestSSR) {
          bestSSR = ssr;
          bestAmp = cand;
          improved = true;
        }
      }
    }
    if (!improved) {
      stepX *= 0.55;
      stepW *= 0.55;
      stepA *= 0.55;
    }
  }

  // Compute R^2 for profile fit
  let meanNet = 0;
  for (let i = 0; i < netPts.length; i++) meanNet += netPts[i].y;
  meanNet /= netPts.length;
  let ssTot = 0;
  for (let i = 0; i < netPts.length; i++) {
    const d = netPts[i].y - meanNet;
    ssTot += d * d;
  }
  const fitRSquared = ssTot > 1e-12 ? Math.max(0, Math.min(1, 1 - bestSSR / ssTot)) : 1;

  // Generate smooth fitted curve (80 points across window)
  const fittedCurve: Point2D[] = [];
  const curveSteps = 80;
  for (let i = 0; i <= curveSteps; i++) {
    const x = minTwoTheta + (i / curveSteps) * (maxTwoTheta - minTwoTheta);
    const y =
      baselineAt(x) + evalPeakProfile(x, bestX0, bestW, bestAmp, model, eta);
    fittedCurve.push({ x, y });
  }

  const baselineCurve: Point2D[] = [
    { x: minTwoTheta, y: baselineAt(minTwoTheta) },
    { x: maxTwoTheta, y: baselineAt(maxTwoTheta) },
  ];

  const dSpacing = computeDSpacing(bestX0, lambdaAngstrom) ?? NaN;

  // Instrumental broadening correction
  const safeInst = Math.max(0, Number.isFinite(betaInstDeg) ? betaInstDeg : 0);
  let fwhmCorr: number | null = null;
  let warning: string | undefined;

  if (correctionMode === 'gaussian') {
    const diffSq = bestW * bestW - safeInst * safeInst;
    if (diffSq <= 1e-8) {
      warning =
        'Observed FWHM is less than or equal to instrumental broadening (β_inst); Scherrer size cannot be resolved.';
    } else {
      fwhmCorr = safeSqrt(diffSq);
    }
  } else {
    const diff = bestW - safeInst;
    if (diff <= 1e-6) {
      warning =
        'Observed FWHM is less than or equal to instrumental broadening (β_inst); Scherrer size cannot be resolved.';
    } else {
      fwhmCorr = diff;
    }
  }

  // Scherrer equation: D (nm) = (K * lambda_nm) / (beta_rad * cos(theta_rad))
  let scherrerSizeNm: number | null = null;
  if (fwhmCorr !== null && fwhmCorr > 0 && Number.isFinite(shapeFactorK) && shapeFactorK > 0) {
    const lambdaNm = lambdaAngstrom / 10;
    const betaRad = (fwhmCorr * Math.PI) / 180;
    const thetaRad = (bestX0 * Math.PI) / 360;
    const cosTheta = Math.cos(thetaRad);
    if (cosTheta > 1e-6 && betaRad > 1e-9) {
      scherrerSizeNm = (shapeFactorK * lambdaNm) / (betaRad * cosTheta);
    }
  }

  return {
    valid: true,
    warning,
    twoTheta0: bestX0,
    dSpacing,
    amplitude: bestAmp,
    baselineLeft: bLeft,
    baselineRight: bRight,
    fwhmObs: bestW,
    fwhmCorr,
    scherrerSizeNm,
    fitRSquared,
    fittedCurve,
    baselineCurve,
    modelUsed: model,
    eta,
  };
}

export function createWhPeakEntry(
  id: string,
  label: string,
  result: PeakAnalysisResult
): WhPeakEntry | null {
  if (!result.valid || result.fwhmCorr === null || result.scherrerSizeNm === null) {
    return null;
  }
  const thetaRad = (result.twoTheta0 * Math.PI) / 360;
  const betaRad = (result.fwhmCorr * Math.PI) / 180;
  return {
    id,
    label,
    twoTheta0: result.twoTheta0,
    dSpacing: result.dSpacing,
    fwhmObs: result.fwhmObs,
    fwhmCorr: result.fwhmCorr,
    scherrerSizeNm: result.scherrerSizeNm,
    xWH: 4 * Math.sin(thetaRad),
    yWH: betaRad * Math.cos(thetaRad),
  };
}

export function computeWilliamsonHall(
  peaks: WhPeakEntry[],
  lambdaAngstrom: number,
  shapeFactorK: number
): WilliamsonHallResult {
  if (peaks.length < 2) {
    return {
      valid: false,
      error: 'Add at least 2 distinct peaks to run Williamson-Hall regression.',
      microstrain: null,
      microstrainPercent: null,
      crystalliteSizeNm: null,
      intercept: null,
      rSquared: null,
      linePoints: [],
    };
  }

  const pts = peaks.map((p) => ({ x: p.xWH, y: p.yWH }));
  const ols = ordinaryLeastSquares(pts);
  if (!ols.valid) {
    return {
      valid: false,
      error: ols.error || 'Williamson-Hall regression failed.',
      microstrain: null,
      microstrainPercent: null,
      crystalliteSizeNm: null,
      intercept: null,
      rSquared: null,
      linePoints: [],
    };
  }

  const lambdaNm = lambdaAngstrom / 10;
  const crystalliteSizeNm =
    ols.intercept > 1e-9 ? (shapeFactorK * lambdaNm) / ols.intercept : null;

  const xs = pts.map((p) => p.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const pad = Math.max(0.05, (maxX - minX) * 0.12);
  const xStart = Math.max(0, minX - pad);
  const xEnd = maxX + pad;

  return {
    valid: true,
    microstrain: ols.slope,
    microstrainPercent: ols.slope * 100,
    crystalliteSizeNm,
    intercept: ols.intercept,
    rSquared: ols.rSquared,
    linePoints: [
      { x: xStart, y: ols.slope * xStart + ols.intercept },
      { x: xEnd, y: ols.slope * xEnd + ols.intercept },
    ],
  };
}
