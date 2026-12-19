import { ordinaryLeastSquares, safeSqrt, type Point2D } from './regression';

export type RadiationSource = 'Cu' | 'Co' | 'Mo';

export const RADIATION_WAVELENGTHS: Record<
  RadiationSource,
  {
    label: string;
    symbol: string;
    lambdaAngstrom: number;
    lambda1Angstrom: number;
    lambda2Angstrom: number;
  }
> = {
  Cu: {
    label: 'Cu Kα',
    symbol: 'Cu Kα (1.5406 Å)',
    lambdaAngstrom: 1.5406,
    lambda1Angstrom: 1.54056,
    lambda2Angstrom: 1.54439,
  },
  Co: {
    label: 'Co Kα',
    symbol: 'Co Kα (1.78897 Å)',
    lambdaAngstrom: 1.78897,
    lambda1Angstrom: 1.78897,
    lambda2Angstrom: 1.79285,
  },
  Mo: {
    label: 'Mo Kα',
    symbol: 'Mo Kα (0.71073 Å)',
    lambdaAngstrom: 0.71073,
    lambda1Angstrom: 0.7093,
    lambda2Angstrom: 0.71359,
  },
};

export type PeakProfileModel = 'gaussian' | 'lorentzian' | 'pseudo-voigt';
export type XrdPeakProfileModel = PeakProfileModel | 'split-pseudo-voigt';
export type BroadeningCorrectionMode = 'gaussian' | 'linear';
export type ScherrerBroadeningInput = 'fwhm' | 'integral-breadth';
export type BaselineMode = 'none' | 'piecewise-linear' | 'snip' | 'anchor-spline';
export type SavitzkyGolayWindow = 0 | 5 | 9 | 15;

export interface XrdReferenceStick {
  twoThetaCu: number;
  hkl: string;
  relIntensity: number; // 0 to 1
}

export interface DetectedXrdPeak {
  id: string;
  twoTheta: number;
  dSpacing: number;
  amplitude: number;
  area: number;
  relIntensityPct: number; // 0 to 100
  prominencePct: number;
  fwhmObs: number;
  fwhmCorr: number | null;
  scherrerSizeNm: number | null;
  windowMin: number;
  windowMax: number;
  analysis: PeakAnalysisResult;
}

export interface PhaseMatchScore {
  matched: number;
  total: number;
  scorePct: number;
  /** DIFFRAC.EVA-style Figure of Merit (0–100%) combining position match and relative intensity cosine weight */
  fomPct: number;
}

export type CrystalSystem = 'cubic' | 'tetragonal' | 'hexagonal' | 'orthorhombic';

export interface LatticePeakResidual {
  id: string;
  label: string;
  h: number;
  k: number;
  l: number;
  twoThetaObs: number;
  twoThetaCalc: number;
  deltaTwoTheta: number; // obs - calc (deg)
  dObs: number;
  dCalc: number;
}

export interface LatticeRefinementResult {
  valid: boolean;
  error?: string;
  crystalSystem: CrystalSystem;
  a: number | null;
  b: number | null;
  c: number | null;
  sigmaA: number | null;
  sigmaB: number | null;
  sigmaC: number | null;
  volume: number | null;
  cOverA: number | null;
  rmseDeg: number | null;
  usedPeakCount: number;
  residuals: LatticePeakResidual[];
}

export interface DeconvolutedComponent {
  index: number;
  twoTheta0: number;
  dSpacing: number;
  amplitude: number;
  fwhmObs: number;
  fwhmLeft?: number;
  fwhmRight?: number;
  asymmetryIndex?: number;
  integralBreadthDeg: number;
  scherrerSizeNm: number | null;
  eta: number;
  area: number;
  areaPct: number;
  curve: Point2D[];
}

export interface DeconvolutionResult {
  valid: boolean;
  error?: string;
  peakCount: 1 | 2 | 3;
  components: DeconvolutedComponent[];
  compositeCurve: Point2D[];
  baselineCurve: Point2D[];
  residualCurve: Point2D[];
  fitRSquared: number;
  rWpPct: number;
  rmseIntensity: number;
}

export interface CrystallinityIndexResult {
  valid: boolean;
  ciPct: number;
  areaCrystalline: number;
  areaTotal: number;
  amorphousBaseline: Point2D[];
}

export interface PeakRatioResult {
  valid: boolean;
  heightRatio: number | null;
  areaRatio: number | null;
  isLayered003To104: boolean;
}

export interface PeakAnalysisResult {
  valid: boolean;
  error?: string;
  warning?: string;
  twoTheta0: number;
  dSpacing: number;
  amplitude: number;
  area: number;
  baselineLeft: Point2D;
  baselineRight: Point2D;
  fwhmObs: number;
  fwhmLeft?: number;
  fwhmRight?: number;
  asymmetryIndex?: number;
  integralBreadthDeg: number;
  fwhmCorr: number | null;
  scherrerSizeNm: number | null;
  fitRSquared: number;
  rWpPct: number;
  fittedCurve: Point2D[];
  baselineCurve: Point2D[];
  residualCurve: Point2D[];
  modelUsed: XrdPeakProfileModel;
  broadeningInputUsed: ScherrerBroadeningInput;
  eta: number;
}

export interface WhPeakEntry {
  id: string;
  label: string;
  h: number | null;
  k: number | null;
  l: number | null;
  twoTheta0: number;
  dSpacing: number;
  amplitude: number;
  area: number;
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
  model: XrdPeakProfileModel,
  eta: number,
  fwhmRight?: number
): number {
  const effectiveW =
    model === 'split-pseudo-voigt'
      ? Math.max(1e-4, x < x0 ? fwhm : fwhmRight ?? fwhm)
      : Math.max(1e-4, fwhm);
  const u = (x - x0) / effectiveW;
  const g = Math.exp(-4 * Math.LN2 * u * u);
  const l = 1 / (1 + 4 * u * u);

  if (model === 'gaussian') return amplitude * g;
  if (model === 'lorentzian') return amplitude * l;
  const clampedEta = Math.min(1, Math.max(0, eta));
  return amplitude * (clampedEta * l + (1 - clampedEta) * g);
}

const GAUSS_AREA_FACTOR = 0.5 * Math.sqrt(Math.PI / Math.LN2); // ~1.064467
const LORENTZ_AREA_FACTOR = Math.PI / 2; // ~1.570796

/**
 * Exact analytical integrated area of a Gaussian, Lorentzian, Pseudo-Voigt, or Split Pseudo-Voigt peak.
 */
export function computePeakArea(
  amplitude: number,
  fwhm: number,
  model: XrdPeakProfileModel,
  eta: number,
  fwhmRight?: number
): number {
  if (!Number.isFinite(amplitude) || !Number.isFinite(fwhm) || amplitude <= 0 || fwhm <= 0) {
    return 0;
  }
  if (model === 'gaussian') return amplitude * fwhm * GAUSS_AREA_FACTOR;
  if (model === 'lorentzian') return amplitude * fwhm * LORENTZ_AREA_FACTOR;
  const clampedEta = Math.min(1, Math.max(0, eta));
  const factor = clampedEta * LORENTZ_AREA_FACTOR + (1 - clampedEta) * GAUSS_AREA_FACTOR;
  if (model === 'split-pseudo-voigt') {
    const wR = Number.isFinite(fwhmRight) && (fwhmRight as number) > 0 ? (fwhmRight as number) : fwhm;
    return amplitude * 0.5 * (fwhm + wR) * factor;
  }
  return amplitude * fwhm * factor;
}

/**
 * Weighted profile R-factor R_wp (%) using Poisson counting weights w_i = 1 / max(y_obs_i, 1).
 */
export function computeWeightedProfileRwp(obsY: number[], calcY: number[]): number {
  const n = Math.min(obsY.length, calcY.length);
  if (n === 0) return NaN;
  let maxAbsY = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(obsY[i]);
    if (Number.isFinite(a) && a > maxAbsY) maxAbsY = a;
  }
  const varianceFloor = Math.max(1e-6, Math.min(1, maxAbsY * 0.02), maxAbsY * 0.02);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const yo = obsY[i];
    const yc = calcY[i];
    if (!Number.isFinite(yo) || !Number.isFinite(yc)) continue;
    const w = 1 / Math.max(Math.abs(yo), varianceFloor);
    const diff = yo - yc;
    num += w * diff * diff;
    den += w * yo * yo;
  }
  if (den <= 1e-12) return 0;
  return 100 * Math.sqrt(num / den);
}

export interface AnalyzePeakParams {
  points: Point2D[];
  minTwoTheta: number;
  maxTwoTheta: number;
  lambdaAngstrom: number;
  betaInstDeg: number;
  correctionMode: BroadeningCorrectionMode;
  shapeFactorK: number;
  model: XrdPeakProfileModel;
  eta: number;
  broadeningInput?: ScherrerBroadeningInput;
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
    broadeningInput = 'fwhm',
  } = params;

  const emptyResult = (error: string): PeakAnalysisResult => ({
    valid: false,
    error,
    twoTheta0: NaN,
    dSpacing: NaN,
    amplitude: NaN,
    area: NaN,
    baselineLeft: { x: minTwoTheta, y: 0 },
    baselineRight: { x: maxTwoTheta, y: 0 },
    fwhmObs: NaN,
    integralBreadthDeg: NaN,
    fwhmCorr: null,
    scherrerSizeNm: null,
    fitRSquared: NaN,
    rWpPct: NaN,
    fittedCurve: [],
    baselineCurve: [],
    residualCurve: [],
    modelUsed: model,
    broadeningInputUsed: broadeningInput,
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

  // Coordinate-descent refinement of (x0, w [or wL, wR], amp) to match the selected profile model
  let bestX0 = x0Est;
  let bestW = wEst;
  let bestWL =
    leftCross !== null ? Math.max(0.02, 2 * (x0Est - leftCross)) : wEst;
  let bestWR =
    rightCross !== null ? Math.max(0.02, 2 * (rightCross - x0Est)) : wEst;
  let bestAmp = rawAmp;

  const isSplitModel = model === 'split-pseudo-voigt';

  const evalSSR = (cx: number, cwL: number, cwR: number, ca: number): number => {
    let ssr = 0;
    for (let i = 0; i < netPts.length; i++) {
      const pred = evalPeakProfile(netPts[i].x, cx, cwL, ca, model, eta, cwR);
      const diff = netPts[i].y - pred;
      ssr += diff * diff;
    }
    return ssr;
  };

  let bestSSR = isSplitModel
    ? evalSSR(bestX0, bestWL, bestWR, bestAmp)
    : evalSSR(bestX0, bestW, bestW, bestAmp);
  let stepX = Math.max(0.01, bestW * 0.1);
  let stepW = Math.max(0.01, bestW * 0.15);
  let stepA = Math.max(1e-6, bestAmp * 0.08);

  if (isSplitModel) {
    let stepWL = Math.max(0.01, bestWL * 0.15);
    let stepWR = Math.max(0.01, bestWR * 0.15);
    for (let iter = 0; iter < 30; iter++) {
      let improved = false;
      for (const dir of [-1, 1]) {
        const cand = bestX0 + dir * stepX;
        if (cand >= minTwoTheta && cand <= maxTwoTheta) {
          const ssr = evalSSR(cand, bestWL, bestWR, bestAmp);
          if (ssr < bestSSR) {
            bestSSR = ssr;
            bestX0 = cand;
            improved = true;
          }
        }
      }
      for (const dir of [-1, 1]) {
        const cand = bestWL + dir * stepWL;
        if (cand >= 0.015 && cand <= maxTwoTheta - minTwoTheta) {
          const ssr = evalSSR(bestX0, cand, bestWR, bestAmp);
          if (ssr < bestSSR) {
            bestSSR = ssr;
            bestWL = cand;
            improved = true;
          }
        }
      }
      for (const dir of [-1, 1]) {
        const cand = bestWR + dir * stepWR;
        if (cand >= 0.015 && cand <= maxTwoTheta - minTwoTheta) {
          const ssr = evalSSR(bestX0, bestWL, cand, bestAmp);
          if (ssr < bestSSR) {
            bestSSR = ssr;
            bestWR = cand;
            improved = true;
          }
        }
      }
      for (const dir of [-1, 1]) {
        const cand = bestAmp + dir * stepA;
        if (cand > 0) {
          const ssr = evalSSR(bestX0, bestWL, bestWR, cand);
          if (ssr < bestSSR) {
            bestSSR = ssr;
            bestAmp = cand;
            improved = true;
          }
        }
      }
      if (!improved) {
        stepX *= 0.55;
        stepWL *= 0.55;
        stepWR *= 0.55;
        stepA *= 0.55;
      }
    }
    bestW = 0.5 * (bestWL + bestWR);
  } else {
    for (let iter = 0; iter < 24; iter++) {
      let improved = false;
      // Optimize x0
      for (const dir of [-1, 1]) {
        const cand = bestX0 + dir * stepX;
        if (cand >= minTwoTheta && cand <= maxTwoTheta) {
          const ssr = evalSSR(cand, bestW, bestW, bestAmp);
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
          const ssr = evalSSR(bestX0, cand, cand, bestAmp);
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
          const ssr = evalSSR(bestX0, bestW, bestW, cand);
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
    bestWL = bestW;
    bestWR = bestW;
  }

  // Compute R^2, R_wp (%), and point-wise residual curve
  let meanNet = 0;
  for (let i = 0; i < netPts.length; i++) meanNet += netPts[i].y;
  meanNet /= netPts.length;
  let ssTot = 0;
  const obsYArr: number[] = new Array(windowPts.length);
  const calcYArr: number[] = new Array(windowPts.length);
  const residualCurve: Point2D[] = new Array(windowPts.length);
  for (let i = 0; i < windowPts.length; i++) {
    const d = netPts[i].y - meanNet;
    ssTot += d * d;
    const predFull =
      baselineAt(windowPts[i].x) +
      evalPeakProfile(windowPts[i].x, bestX0, bestWL, bestAmp, model, eta, bestWR);
    obsYArr[i] = windowPts[i].y;
    calcYArr[i] = predFull;
    residualCurve[i] = { x: windowPts[i].x, y: windowPts[i].y - predFull };
  }
  const fitRSquared = ssTot > 1e-12 ? Math.max(0, Math.min(1, 1 - bestSSR / ssTot)) : 1;
  const rWpPct = computeWeightedProfileRwp(obsYArr, calcYArr);

  // Generate smooth fitted curve (80 points across window)
  const fittedCurve: Point2D[] = [];
  const curveSteps = 80;
  for (let i = 0; i <= curveSteps; i++) {
    const x = minTwoTheta + (i / curveSteps) * (maxTwoTheta - minTwoTheta);
    const y =
      baselineAt(x) + evalPeakProfile(x, bestX0, bestWL, bestAmp, model, eta, bestWR);
    fittedCurve.push({ x, y });
  }

  const baselineCurve: Point2D[] = [
    { x: minTwoTheta, y: baselineAt(minTwoTheta) },
    { x: maxTwoTheta, y: baselineAt(maxTwoTheta) },
  ];

  const dSpacing = computeDSpacing(bestX0, lambdaAngstrom) ?? NaN;
  const peakArea = computePeakArea(bestAmp, bestWL, model, eta, bestWR);
  const integralBreadthDeg = bestAmp > 1e-12 ? peakArea / bestAmp : NaN;

  // Instrumental broadening correction (FWHM or Integral Breadth β_int)
  const effectiveBroadening =
    broadeningInput === 'integral-breadth' && Number.isFinite(integralBreadthDeg)
      ? integralBreadthDeg
      : bestW;
  const safeInst = Math.max(0, Number.isFinite(betaInstDeg) ? betaInstDeg : 0);
  let fwhmCorr: number | null = null;
  let warning: string | undefined;

  if (correctionMode === 'gaussian') {
    const diffSq = effectiveBroadening * effectiveBroadening - safeInst * safeInst;
    if (diffSq <= 1e-8) {
      warning =
        'Observed broadening is less than or equal to instrumental broadening (β_inst); Scherrer size cannot be resolved.';
    } else {
      fwhmCorr = safeSqrt(diffSq);
    }
  } else {
    const diff = effectiveBroadening - safeInst;
    if (diff <= 1e-6) {
      warning =
        'Observed broadening is less than or equal to instrumental broadening (β_inst); Scherrer size cannot be resolved.';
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
    area: peakArea,
    baselineLeft: bLeft,
    baselineRight: bRight,
    fwhmObs: bestW,
    fwhmLeft: isSplitModel ? bestWL : undefined,
    fwhmRight: isSplitModel ? bestWR : undefined,
    asymmetryIndex: isSplitModel && bestWR > 1e-9 ? bestWL / bestWR : undefined,
    integralBreadthDeg,
    fwhmCorr,
    scherrerSizeNm,
    fitRSquared,
    rWpPct,
    fittedCurve,
    baselineCurve,
    residualCurve,
    modelUsed: model,
    broadeningInputUsed: broadeningInput,
    eta,
  };
}

export function parseHklString(
  raw?: string | null
): { h: number; k: number; l: number } | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[()[\]]/g, '').trim();
  if (!cleaned) return null;

  // Space/comma separated signed integers e.g. "-1 1 2" or "1 0 10"
  const spaced = cleaned.split(/[\s,]+/).filter(Boolean);
  if (spaced.length === 3 && spaced.every((t) => /^-?\d+$/.test(t))) {
    return { h: Number(spaced[0]), k: Number(spaced[1]), l: Number(spaced[2]) };
  }

  // Compact 3-digit Miller index e.g. "003", "104", "220"
  if (/^\d{3}$/.test(cleaned)) {
    return {
      h: Number(cleaned[0]),
      k: Number(cleaned[1]),
      l: Number(cleaned[2]),
    };
  }

  return null;
}

export function createWhPeakEntry(
  id: string,
  label: string,
  result: PeakAnalysisResult,
  hkl?: { h: number | null; k: number | null; l: number | null }
): WhPeakEntry | null {
  if (!result.valid || result.fwhmCorr === null || result.scherrerSizeNm === null) {
    return null;
  }
  const parsed = hkl ?? parseHklString(label);
  const thetaRad = (result.twoTheta0 * Math.PI) / 360;
  const betaRad = (result.fwhmCorr * Math.PI) / 180;
  return {
    id,
    label,
    h: parsed?.h ?? null,
    k: parsed?.k ?? null,
    l: parsed?.l ?? null,
    twoTheta0: result.twoTheta0,
    dSpacing: result.dSpacing,
    amplitude: result.amplitude,
    area: result.area,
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

// Quadratic/cubic Savitzky-Golay convolution kernels (exact for degree <= 3 polynomials)
const SG_KERNELS: Record<Exclude<SavitzkyGolayWindow, 0>, { weights: number[]; norm: number }> = {
  5: {
    weights: [-3, 12, 17, 12, -3],
    norm: 35,
  },
  9: {
    weights: [-21, 14, 39, 54, 59, 54, 39, 14, -21],
    norm: 231,
  },
  15: {
    weights: [-78, -13, 42, 87, 122, 147, 162, 167, 162, 147, 122, 87, 42, -13, -78],
    norm: 1105,
  },
};

/**
 * Apply symmetric quadratic Savitzky-Golay smoothing (5-pt, 9-pt, or 15-pt)
 * to preserve peak positions and widths without introducing phase shift.
 */
export function applySavitzkyGolaySmoothing(
  points: Point2D[],
  windowSize: SavitzkyGolayWindow
): Point2D[] {
  if (windowSize === 0 || points.length < windowSize) return points;
  const kernel = SG_KERNELS[windowSize];
  const half = (windowSize - 1) / 2;
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const n = sorted.length;
  const out: Point2D[] = new Array(n);

  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = -half; k <= half; k++) {
      // Mirror-reflect boundary indices to avoid artificial edge droop
      let idx = i + k;
      if (idx < 0) idx = -idx;
      if (idx >= n) idx = 2 * (n - 1) - idx;
      idx = Math.max(0, Math.min(n - 1, idx));
      acc += sorted[idx].y * kernel.weights[k + half];
    }
    out[i] = { x: sorted[i].x, y: acc / kernel.norm };
  }
  return out;
}

/**
 * Standard Rachinger K-alpha2 doublet stripping:
 *   I_1(2theta) = I_obs(2theta) - 0.5 * I_1(2theta - delta)
 * where delta = 2 * asin((lambda_2 / lambda_1) * sin(theta)) - 2theta.
 * Removes a constant minimum background floor before recurrence and restores it
 * so uniform backgrounds do not oscillate at the low-angle boundary.
 */
export function stripKAlpha2Rachinger(
  points: Point2D[],
  radiation: RadiationSource,
  intensityRatio = 0.5
): Point2D[] {
  if (points.length < 3) return points;
  const { lambda1Angstrom, lambda2Angstrom } = RADIATION_WAVELENGTHS[radiation];
  const ratioLambda = lambda2Angstrom / lambda1Angstrom;

  const sorted = [...points].sort((a, b) => a.x - b.x);
  const n = sorted.length;

  // Estimate constant floor (minimum finite intensity) to prevent background step artifact
  let floorY = Infinity;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(sorted[i].y) && sorted[i].y < floorY) {
      floorY = sorted[i].y;
    }
  }
  if (!Number.isFinite(floorY) || floorY < 0) floorY = 0;

  const xs = sorted.map((p) => p.x);
  const i1 = new Float64Array(n);

  // Helper: linear interpolation of already-computed I_1(xQuery) for xQuery < xs[i]
  let searchHint = 0;
  const interpI1 = (xQuery: number, upperIdx: number): number => {
    if (xQuery <= xs[0]) return 0;
    while (searchHint > 0 && xs[searchHint] > xQuery) {
      searchHint--;
    }
    while (searchHint < upperIdx - 1 && xs[searchHint + 1] < xQuery) {
      searchHint++;
    }
    const j = searchHint;
    const x0 = xs[j];
    const x1 = xs[j + 1];
    const dx = x1 - x0;
    if (dx <= 1e-12) return i1[j];
    const t = Math.max(0, Math.min(1, (xQuery - x0) / dx));
    return i1[j] + t * (i1[j + 1] - i1[j]);
  };

  for (let i = 0; i < n; i++) {
    const twoTheta = xs[i];
    const netObs = Math.max(0, sorted[i].y - floorY);
    const thetaRad = (twoTheta * Math.PI) / 360;
    const sinArg = ratioLambda * Math.sin(thetaRad);

    if (twoTheta <= 0 || sinArg >= 0.999999) {
      i1[i] = netObs;
      continue;
    }

    const twoThetaAlpha2 = (360 / Math.PI) * Math.asin(sinArg);
    const delta = twoThetaAlpha2 - twoTheta;
    const xShifted = twoTheta - delta;

    if (delta <= 1e-7 || xShifted <= xs[0]) {
      i1[i] = netObs;
    } else {
      const prevAlpha1 = interpI1(xShifted, i);
      i1[i] = Math.max(0, netObs - intensityRatio * prevAlpha1);
    }
  }

  return sorted.map((p, idx) => ({
    x: p.x,
    y: i1[idx] + floorY,
  }));
}

export interface DetectPeaksParams {
  points: Point2D[];
  prominencePct: number; // e.g. 8 (%)
  lambdaAngstrom: number;
  betaInstDeg: number;
  correctionMode: BroadeningCorrectionMode;
  shapeFactorK: number;
  model: XrdPeakProfileModel;
  eta: number;
  broadeningInput?: ScherrerBroadeningInput;
  minSeparationDeg?: number;
}

/**
 * Detect experimental XRD peaks using baseline-corrected topographic prominence,
 * compute an adaptive local window around each peak, and fit with analyzePeakWindow.
 */
export function detectXrdPeaks(params: DetectPeaksParams): DetectedXrdPeak[] {
  const {
    points,
    prominencePct,
    lambdaAngstrom,
    betaInstDeg,
    correctionMode,
    shapeFactorK,
    model,
    eta,
    broadeningInput = 'fwhm',
    minSeparationDeg = 0.45,
  } = params;

  if (points.length < 9) return [];

  const sorted = [...points].sort((a, b) => a.x - b.x);
  const netPts = subtractPiecewiseLinearBaseline(sorted, 16);
  const n = netPts.length;

  let maxNet = 0;
  for (let i = 0; i < n; i++) {
    if (netPts[i].y > maxNet) maxNet = netPts[i].y;
  }
  if (maxNet <= 1e-9) return [];

  const promThreshold = (Math.max(0.5, prominencePct) / 100) * maxNet;

  // Step 1: Collect local maxima with topographic prominence >= threshold
  interface RawCandidate {
    idx: number;
    x: number;
    netY: number;
    prominence: number;
  }
  const candidates: RawCandidate[] = [];

  for (let i = 1; i < n - 1; i++) {
    const y = netPts[i].y;
    if (y < promThreshold) continue;
    // Allow plateau peak start while avoiding duplicate flat-top indices
    if (y >= netPts[i - 1].y && y > netPts[i + 1].y) {
      let leftMin = y;
      for (let j = i - 1; j >= 0; j--) {
        if (netPts[j].y < leftMin) leftMin = netPts[j].y;
        if (netPts[j].y > y) break;
      }
      let rightMin = y;
      for (let j = i + 1; j < n; j++) {
        if (netPts[j].y < rightMin) rightMin = netPts[j].y;
        if (netPts[j].y > y) break;
      }
      const prominence = y - Math.max(leftMin, rightMin);
      if (prominence >= promThreshold) {
        candidates.push({ idx: i, x: netPts[i].x, netY: y, prominence });
      }
    }
  }

  // Step 2: Non-maximum suppression within minSeparationDeg (strongest peaks win)
  candidates.sort((a, b) => b.netY - a.netY);
  const kept: RawCandidate[] = [];
  for (const cand of candidates) {
    if (kept.every((k) => Math.abs(k.x - cand.x) >= minSeparationDeg)) {
      kept.push(cand);
    }
  }

  // Sort kept peaks by ascending 2theta
  kept.sort((a, b) => a.x - b.x);

  const minDataX = sorted[0].x;
  const maxDataX = sorted[n - 1].x;

  // Step 3: Build adaptive local window around each peak and fit profile
  const results: DetectedXrdPeak[] = [];
  for (let pIdx = 0; pIdx < kept.length; pIdx++) {
    const c = kept[pIdx];
    const prevPeakX = pIdx > 0 ? kept[pIdx - 1].x : minDataX;
    const nextPeakX = pIdx < kept.length - 1 ? kept[pIdx + 1].x : maxDataX;

    // Walk left/right to valley or 8% of peak height
    const stopLevel = c.netY * 0.08;
    let leftX = c.x;
    for (let j = c.idx - 1; j >= 0; j--) {
      leftX = netPts[j].x;
      if (c.x - leftX >= 1.8) break;
      if (netPts[j].y <= stopLevel) break;
      if (j < c.idx - 2 && netPts[j].y > netPts[j + 1].y && netPts[j + 1].y < c.netY * 0.55) {
        leftX = netPts[j + 1].x;
        break;
      }
    }

    let rightX = c.x;
    for (let j = c.idx + 1; j < n; j++) {
      rightX = netPts[j].x;
      if (rightX - c.x >= 1.8) break;
      if (netPts[j].y <= stopLevel) break;
      if (j > c.idx + 2 && netPts[j].y > netPts[j - 1].y && netPts[j - 1].y < c.netY * 0.55) {
        rightX = netPts[j - 1].x;
        break;
      }
    }

    // Add small baseline foot margin while respecting neighboring peak midpoints
    const leftGapCap = pIdx > 0 ? Math.max(0.35, (c.x - prevPeakX) * 0.48) : 1.8;
    const rightGapCap = pIdx < kept.length - 1 ? Math.max(0.35, (nextPeakX - c.x) * 0.48) : 1.8;

    const leftHalf = Math.max(0.45, Math.min(leftGapCap, c.x - leftX + 0.35));
    const rightHalf = Math.max(0.45, Math.min(rightGapCap, rightX - c.x + 0.35));

    const winMin = Number(Math.max(minDataX, c.x - leftHalf).toFixed(2));
    const winMax = Number(Math.min(maxDataX, c.x + rightHalf).toFixed(2));

    const analysis = analyzePeakWindow({
      points: sorted,
      minTwoTheta: winMin,
      maxTwoTheta: winMax,
      lambdaAngstrom,
      betaInstDeg,
      correctionMode,
      shapeFactorK,
      model,
      eta,
      broadeningInput,
    });

    const center = analysis.valid ? analysis.twoTheta0 : c.x;
    const dVal = analysis.valid
      ? analysis.dSpacing
      : (computeDSpacing(center, lambdaAngstrom) ?? NaN);

    results.push({
      id: `det-${pIdx}-${center.toFixed(2)}`,
      twoTheta: center,
      dSpacing: dVal,
      amplitude: analysis.valid ? analysis.amplitude : c.netY,
      area: analysis.valid ? analysis.area : c.netY * 0.25,
      relIntensityPct: (c.netY / maxNet) * 100,
      prominencePct: (c.prominence / maxNet) * 100,
      fwhmObs: analysis.valid ? analysis.fwhmObs : NaN,
      fwhmCorr: analysis.valid ? analysis.fwhmCorr : null,
      scherrerSizeNm: analysis.valid ? analysis.scherrerSizeNm : null,
      windowMin: winMin,
      windowMax: winMax,
      analysis,
    });
  }

  return results;
}

/**
 * Compute Peak Match Score (%) and DIFFRAC.EVA-style Figure of Merit (FOM %):
 * - Positional score: percentage of top-10 reference sticks (rel. I >= 10%) matching a
 *   detected experimental peak within ±toleranceDeg (default 0.25°).
 * - FOM (%): 65% positional match + 35% cosine intensity similarity (when experimental
 *   relative intensities are supplied; otherwise equals positional score).
 */
export function computePhaseMatchScore(
  referenceSticks: Array<{ twoTheta: number; intensity: number }>,
  detectedPeakTwoThetas: number[],
  toleranceDeg = 0.25,
  detectedPeakRelIntensities?: number[]
): PhaseMatchScore {
  const topSticks = referenceSticks
    .filter((s) => Number.isFinite(s.twoTheta) && Number.isFinite(s.intensity) && s.intensity >= 10)
    .sort((a, b) => b.intensity - a.intensity)
    .slice(0, 10);

  if (topSticks.length === 0) {
    return { matched: 0, total: 0, scorePct: 0, fomPct: 0 };
  }

  let matched = 0;
  let dot = 0;
  let normRefSq = 0;
  let normExpSq = 0;
  const hasIntensities =
    Array.isArray(detectedPeakRelIntensities) &&
    detectedPeakRelIntensities.length === detectedPeakTwoThetas.length;

  for (const st of topSticks) {
    normRefSq += st.intensity * st.intensity;
    let bestIdx = -1;
    let bestDist = toleranceDeg + 1e-9;
    for (let i = 0; i < detectedPeakTwoThetas.length; i++) {
      const expX = detectedPeakTwoThetas[i];
      if (!Number.isFinite(expX)) continue;
      const dist = Math.abs(expX - st.twoTheta);
      if (dist <= bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      matched++;
      if (hasIntensities) {
        const expI = Math.max(0, detectedPeakRelIntensities[bestIdx] ?? 0);
        dot += st.intensity * expI;
        normExpSq += expI * expI;
      }
    }
  }

  const posRatio = matched / topSticks.length;
  const scorePct = Math.round(posRatio * 100);
  const cosSim =
    hasIntensities && normRefSq > 1e-9 && normExpSq > 1e-9
      ? Math.min(1, dot / (Math.sqrt(normRefSq) * Math.sqrt(normExpSq)))
      : posRatio;
  const fomPct = Math.round((0.65 * posRatio + 0.35 * cosSim) * 100);

  return {
    matched,
    total: topSticks.length,
    scorePct,
    fomPct,
  };
}

/**
 * Solve small symmetric positive-definite linear system A * x = b via Gaussian elimination
 * with partial pivoting. Also returns matrix inverse A^{-1} for parameter variance propagation.
 */
function solveLinearSystemWithInverse(
  matrix: number[][],
  rhs: number[]
): { solution: number[]; inverse: number[][] } | null {
  const n = rhs.length;
  const aug: number[][] = matrix.map((row, i) => {
    const invRow = new Array<number>(n).fill(0);
    invRow[i] = 1;
    return [...row, rhs[i], ...invRow];
  });

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(aug[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }

    const pivot = aug[col][col];
    for (let j = col; j < 2 * n + 1; j++) {
      aug[col][j] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (Math.abs(factor) < 1e-18) continue;
      for (let j = col; j < 2 * n + 1; j++) {
        aug[r][j] -= factor * aug[col][j];
      }
    }
  }

  const solution = aug.map((row) => row[n]);
  const inverse = aug.map((row) => row.slice(n + 1));
  return { solution, inverse };
}

/**
 * Refine unit-cell lattice parameters (a, b, c) using Ordinary Least Squares on 1/d^2
 * for Cubic, Tetragonal, Hexagonal/Trigonal (R-3m), or Orthorhombic systems.
 */
export function refineLatticeParameters(
  peaks: Array<{
    id: string;
    label: string;
    twoTheta0: number;
    dSpacing: number;
    h: number | null;
    k: number | null;
    l: number | null;
  }>,
  crystalSystem: CrystalSystem,
  lambdaAngstrom: number
): LatticeRefinementResult {
  const empty = (error: string): LatticeRefinementResult => ({
    valid: false,
    error,
    crystalSystem,
    a: null,
    b: null,
    c: null,
    sigmaA: null,
    sigmaB: null,
    sigmaC: null,
    volume: null,
    cOverA: null,
    rmseDeg: null,
    usedPeakCount: 0,
    residuals: [],
  });

  const indexed = peaks.filter(
    (p) =>
      p.h !== null &&
      p.k !== null &&
      p.l !== null &&
      Number.isFinite(p.h) &&
      Number.isFinite(p.k) &&
      Number.isFinite(p.l) &&
      (p.h !== 0 || p.k !== 0 || p.l !== 0) &&
      Number.isFinite(p.dSpacing) &&
      p.dSpacing > 0
  ) as Array<{
    id: string;
    label: string;
    twoTheta0: number;
    dSpacing: number;
    h: number;
    k: number;
    l: number;
  }>;

  const minNeeded =
    crystalSystem === 'cubic' ? 1 : crystalSystem === 'orthorhombic' ? 3 : 2;

  if (indexed.length < minNeeded) {
    return empty(
      `Need at least ${minNeeded} indexed reflection${minNeeded > 1 ? 's' : ''} with (h, k, l) for ${crystalSystem} refinement.`
    );
  }

  const designRow = (h: number, k: number, l: number): number[] => {
    switch (crystalSystem) {
      case 'cubic':
        return [h * h + k * k + l * l];
      case 'tetragonal':
        return [h * h + k * k, l * l];
      case 'hexagonal':
        return [(4 / 3) * (h * h + h * k + k * k), l * l];
      case 'orthorhombic':
        return [h * h, k * k, l * l];
    }
  };

  const pCount = minNeeded;
  const X: number[][] = [];
  const y: number[] = [];

  for (const pk of indexed) {
    X.push(designRow(pk.h, pk.k, pk.l));
    y.push(1 / (pk.dSpacing * pk.dSpacing));
  }

  // Normal equations: (X^T X) * beta = X^T y
  const XtX: number[][] = Array.from({ length: pCount }, () => new Array<number>(pCount).fill(0));
  const Xty: number[] = new Array<number>(pCount).fill(0);
  for (let i = 0; i < indexed.length; i++) {
    for (let r = 0; r < pCount; r++) {
      Xty[r] += X[i][r] * y[i];
      for (let c = 0; c < pCount; c++) {
        XtX[r][c] += X[i][r] * X[i][c];
      }
    }
  }

  const solved = solveLinearSystemWithInverse(XtX, Xty);
  if (!solved) {
    return empty(
      `Indexed (hkl) planes are linearly dependent for ${crystalSystem} refinement (add reflections with independent h, k, l indices).`
    );
  }

  const params = solved.solution;
  if (params.some((v) => !Number.isFinite(v) || v <= 1e-10)) {
    return empty(
      'Refinement produced non-physical cell parameters (check (hkl) assignments and crystal system).'
    );
  }

  // Residual variance s^2 = RSS / dof
  let rss = 0;
  for (let i = 0; i < indexed.length; i++) {
    let pred = 0;
    for (let j = 0; j < pCount; j++) pred += X[i][j] * params[j];
    const diff = y[i] - pred;
    rss += diff * diff;
  }
  const dof = indexed.length - pCount;
  const s2 = dof > 0 ? rss / dof : 0;

  // Convert p = 1/L^2 -> L = 1/sqrt(p), sigma_L = 0.5 * L^3 * sigma_p
  const toLengthAndSigma = (paramIdx: number): { val: number; sigma: number | null } => {
    const p = params[paramIdx];
    const L = 1 / Math.sqrt(p);
    if (dof <= 0) return { val: L, sigma: null };
    const varP = Math.max(0, s2 * solved.inverse[paramIdx][paramIdx]);
    const sigma = 0.5 * L * L * L * Math.sqrt(varP);
    return { val: L, sigma };
  };

  let a: number;
  let b: number;
  let c: number;
  let sigmaA: number | null;
  let sigmaB: number | null;
  let sigmaC: number | null;
  let volume: number;
  let cOverA: number | null = null;

  if (crystalSystem === 'cubic') {
    const resA = toLengthAndSigma(0);
    a = b = c = resA.val;
    sigmaA = sigmaB = sigmaC = resA.sigma;
    volume = a * a * a;
  } else if (crystalSystem === 'tetragonal') {
    const resA = toLengthAndSigma(0);
    const resC = toLengthAndSigma(1);
    a = b = resA.val;
    c = resC.val;
    sigmaA = sigmaB = resA.sigma;
    sigmaC = resC.sigma;
    volume = a * a * c;
    cOverA = c / a;
  } else if (crystalSystem === 'hexagonal') {
    const resA = toLengthAndSigma(0);
    const resC = toLengthAndSigma(1);
    a = b = resA.val;
    c = resC.val;
    sigmaA = sigmaB = resA.sigma;
    sigmaC = resC.sigma;
    volume = (Math.sqrt(3) / 2) * a * a * c;
    cOverA = c / a;
  } else {
    const resA = toLengthAndSigma(0);
    const resB = toLengthAndSigma(1);
    const resC = toLengthAndSigma(2);
    a = resA.val;
    b = resB.val;
    c = resC.val;
    sigmaA = resA.sigma;
    sigmaB = resB.sigma;
    sigmaC = resC.sigma;
    volume = a * b * c;
  }

  // Per-peak calculated 2theta and angular residuals
  const residuals: LatticePeakResidual[] = [];
  let sumSqDeg = 0;
  for (let i = 0; i < indexed.length; i++) {
    const pk = indexed[i];
    let invD2Calc = 0;
    for (let j = 0; j < pCount; j++) invD2Calc += X[i][j] * params[j];
    const dCalc = invD2Calc > 1e-12 ? 1 / Math.sqrt(invD2Calc) : NaN;
    const sinTheta = Number.isFinite(dCalc) ? lambdaAngstrom / (2 * dCalc) : NaN;
    const twoThetaCalc =
      Number.isFinite(sinTheta) && sinTheta > 0 && sinTheta < 1
        ? (360 / Math.PI) * Math.asin(sinTheta)
        : NaN;
    const deltaTwoTheta = Number.isFinite(twoThetaCalc) ? pk.twoTheta0 - twoThetaCalc : NaN;
    if (Number.isFinite(deltaTwoTheta)) {
      sumSqDeg += deltaTwoTheta * deltaTwoTheta;
    }
    residuals.push({
      id: pk.id,
      label: pk.label,
      h: pk.h,
      k: pk.k,
      l: pk.l,
      twoThetaObs: pk.twoTheta0,
      twoThetaCalc,
      deltaTwoTheta,
      dObs: pk.dSpacing,
      dCalc,
    });
  }

  const rmseDeg = Math.sqrt(sumSqDeg / indexed.length);

  return {
    valid: true,
    crystalSystem,
    a,
    b,
    c,
    sigmaA,
    sigmaB,
    sigmaC,
    volume,
    cOverA,
    rmseDeg,
    usedPeakCount: indexed.length,
    residuals,
  };
}

/**
 * Compute Peak Intensity Ratio (height & integrated area) between two reflections
 * and flag layered R-3m (003)/(104) cation-mixing diagnostic pair.
 */
export function computePeakIntensityRatio(
  peakA: { amplitude: number; area: number; label?: string; twoTheta?: number } | null,
  peakB: { amplitude: number; area: number; label?: string; twoTheta?: number } | null
): PeakRatioResult {
  if (
    !peakA ||
    !peakB ||
    !Number.isFinite(peakA.amplitude) ||
    !Number.isFinite(peakB.amplitude) ||
    peakB.amplitude <= 1e-12
  ) {
    return { valid: false, heightRatio: null, areaRatio: null, isLayered003To104: false };
  }

  const heightRatio = peakA.amplitude / peakB.amplitude;
  const areaRatio =
    Number.isFinite(peakA.area) && Number.isFinite(peakB.area) && peakB.area > 1e-12
      ? peakA.area / peakB.area
      : null;

  const hklA = parseHklString(peakA.label);
  const hklB = parseHklString(peakB.label);
  const is003 = (h: { h: number; k: number; l: number } | null) =>
    h !== null && h.h === 0 && h.k === 0 && h.l === 3;
  const is104 = (h: { h: number; k: number; l: number } | null) =>
    h !== null && h.h === 1 && h.k === 0 && h.l === 4;

  const isLayered003To104 =
    (is003(hklA) && is104(hklB)) || (is104(hklA) && is003(hklB));

  return {
    valid: true,
    heightRatio,
    areaRatio,
    isLayered003To104,
  };
}

export interface DeconvolvePeakParams {
  points: Point2D[];
  minTwoTheta: number;
  maxTwoTheta: number;
  peakCount: 1 | 2 | 3;
  lambdaAngstrom: number;
  model: XrdPeakProfileModel;
  initialEta: number;
  betaInstDeg: number;
  correctionMode: BroadeningCorrectionMode;
  shapeFactorK: number;
  broadeningInput?: ScherrerBroadeningInput;
  maxIterations?: number;
}

/**
 * Multi-peak deconvolution (1, 2, or 3 overlapping peaks) inside the active 2theta window
 * using damped Gauss-Newton (Levenberg-Marquardt) in pure TypeScript.
 */
export function deconvolvePeakWindow(params: DeconvolvePeakParams): DeconvolutionResult {
  const {
    points,
    minTwoTheta,
    maxTwoTheta,
    peakCount,
    lambdaAngstrom,
    model,
    initialEta,
    betaInstDeg,
    correctionMode,
    shapeFactorK,
    broadeningInput = 'fwhm',
    maxIterations = 120,
  } = params;

  const empty = (error: string): DeconvolutionResult => ({
    valid: false,
    error,
    peakCount,
    components: [],
    compositeCurve: [],
    baselineCurve: [],
    residualCurve: [],
    fitRSquared: NaN,
    rWpPct: NaN,
    rmseIntensity: NaN,
  });

  if (peakCount === 1) {
    const single = analyzePeakWindow({
      points,
      minTwoTheta,
      maxTwoTheta,
      lambdaAngstrom,
      betaInstDeg,
      correctionMode,
      shapeFactorK,
      model,
      eta: initialEta,
      broadeningInput,
    });
    if (!single.valid) return empty(single.error ?? 'Peak fit failed.');
    const windowPts = points
      .filter((p) => p.x >= minTwoTheta && p.x <= maxTwoTheta && Number.isFinite(p.y))
      .sort((a, b) => a.x - b.x);
    let sqSum = 0;
    const residualCurve = single.residualCurve;
    for (let i = 0; i < residualCurve.length; i++) {
      sqSum += residualCurve[i].y * residualCurve[i].y;
    }
    return {
      valid: true,
      peakCount: 1,
      components: [
        {
          index: 1,
          twoTheta0: single.twoTheta0,
          dSpacing: single.dSpacing,
          amplitude: single.amplitude,
          fwhmObs: single.fwhmObs,
          fwhmLeft: single.fwhmLeft,
          fwhmRight: single.fwhmRight,
          asymmetryIndex: single.asymmetryIndex,
          integralBreadthDeg: single.integralBreadthDeg,
          scherrerSizeNm: single.scherrerSizeNm,
          eta: single.eta,
          area: single.area,
          areaPct: 100,
          curve: single.fittedCurve,
        },
      ],
      compositeCurve: single.fittedCurve,
      baselineCurve: single.baselineCurve,
      residualCurve,
      fitRSquared: single.fitRSquared,
      rWpPct: single.rWpPct,
      rmseIntensity: windowPts.length > 0 ? Math.sqrt(sqSum / windowPts.length) : 0,
    };
  }

  if (minTwoTheta >= maxTwoTheta) {
    return empty('Peak window minimum must be less than maximum.');
  }

  const windowPts = points
    .filter((p) => p.x >= minTwoTheta && p.x <= maxTwoTheta && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);

  const minPtsNeeded = peakCount * 4 + 2;
  if (windowPts.length < minPtsNeeded) {
    return empty(
      `Need at least ${minPtsNeeded} data points in window for ${peakCount}-peak deconvolution.`
    );
  }

  // Local linear baseline anchored on edges
  const edgeN = Math.min(3, Math.floor(windowPts.length / 5));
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

  const netPts = windowPts.map((p) => ({ x: p.x, y: p.y - baselineAt(p.x) }));
  const n = netPts.length;
  const winWidth = maxTwoTheta - minTwoTheta;

  let maxNet = -Infinity;
  for (let i = 0; i < n; i++) {
    if (netPts[i].y > maxNet) maxNet = netPts[i].y;
  }
  if (maxNet <= 1e-9) {
    return empty('No positive peak signal above local baseline in selected window.');
  }

  // Seed peak centers: find distinct local maxima first, then fill remaining seeds on residual maxima or evenly spaced
  const minSep = Math.max(0.12, winWidth / (peakCount * 3.2));
  const localMax: Array<{ x: number; y: number }> = [];
  for (let i = 1; i < n - 1; i++) {
    if (netPts[i].y >= netPts[i - 1].y && netPts[i].y > netPts[i + 1].y && netPts[i].y > maxNet * 0.08) {
      localMax.push(netPts[i]);
    }
  }
  localMax.sort((a, b) => b.y - a.y);

  const seedCenters: Array<{ x0: number; amp: number }> = [];
  for (const lm of localMax) {
    if (seedCenters.length >= peakCount) break;
    if (seedCenters.every((s) => Math.abs(s.x0 - lm.x) >= minSep)) {
      seedCenters.push({ x0: lm.x, amp: Math.max(maxNet * 0.1, lm.y) });
    }
  }

  // Fill any missing seeds evenly around the window / away from existing seeds
  for (let k = seedCenters.length; k < peakCount; k++) {
    const candidates = Array.from({ length: peakCount + 2 }, (_, idx) => {
      const frac = (idx + 1) / (peakCount + 3);
      return minTwoTheta + frac * winWidth;
    });
    let bestX = minTwoTheta + ((k + 1) / (peakCount + 1)) * winWidth;
    let bestScore = -1;
    for (const cx of candidates) {
      const minDist =
        seedCenters.length === 0
          ? winWidth
          : Math.min(...seedCenters.map((s) => Math.abs(s.x0 - cx)));
      if (minDist > bestScore) {
        bestScore = minDist;
        bestX = cx;
      }
    }
    // Nearest net y at bestX
    let nearY = maxNet * 0.4;
    let bestD = Infinity;
    for (const p of netPts) {
      const d = Math.abs(p.x - bestX);
      if (d < bestD) {
        bestD = d;
        nearY = Math.max(maxNet * 0.15, p.y);
      }
    }
    seedCenters.push({ x0: bestX, amp: nearY });
  }
  seedCenters.sort((a, b) => a.x0 - b.x0);

  const initW = Math.max(0.08, Math.min(0.6, winWidth / (peakCount * 3.5)));
  const isSplitModel = model === 'split-pseudo-voigt';
  const optimizeEta = model === 'pseudo-voigt' || isSplitModel;
  // Parameter layout per peak:
  //   gaussian/lorentzian: [x0, amp, w] (stride 3)
  //   pseudo-voigt:        [x0, amp, w, eta] (stride 4)
  //   split-pseudo-voigt:  [x0, amp, wL, wR, eta] (stride 5)
  const stride = isSplitModel ? 5 : optimizeEta ? 4 : 3;
  const totalParams = peakCount * stride;

  let theta = new Array<number>(totalParams);
  for (let k = 0; k < peakCount; k++) {
    const base = k * stride;
    theta[base] = seedCenters[k].x0;
    theta[base + 1] = seedCenters[k].amp;
    theta[base + 2] = initW;
    if (isSplitModel) {
      theta[base + 3] = initW;
      theta[base + 4] = Math.min(1, Math.max(0, initialEta));
    } else if (optimizeEta) {
      theta[base + 3] = Math.min(1, Math.max(0, initialEta));
    }
  }

  const clampParams = (p: number[]): number[] => {
    const out = [...p];
    for (let k = 0; k < peakCount; k++) {
      const base = k * stride;
      out[base] = Math.max(minTwoTheta + 0.02, Math.min(maxTwoTheta - 0.02, out[base]));
      out[base + 1] = Math.max(maxNet * 0.005, Math.min(maxNet * 3, out[base + 1]));
      out[base + 2] = Math.max(0.02, Math.min(winWidth * 0.85, out[base + 2]));
      if (isSplitModel) {
        out[base + 3] = Math.max(0.02, Math.min(winWidth * 0.85, out[base + 3]));
        out[base + 4] = Math.max(0, Math.min(1, out[base + 4]));
      } else if (optimizeEta) {
        out[base + 3] = Math.max(0, Math.min(1, out[base + 3]));
      }
    }
    return out;
  };

  const evalComposite = (x: number, p: number[]): number => {
    let sum = 0;
    for (let k = 0; k < peakCount; k++) {
      const base = k * stride;
      if (isSplitModel) {
        const wL = p[base + 2];
        const wR = p[base + 3];
        const etaK = p[base + 4];
        sum += evalPeakProfile(x, p[base], wL, p[base + 1], model, etaK, wR);
      } else {
        const etaK = optimizeEta ? p[base + 3] : initialEta;
        sum += evalPeakProfile(x, p[base], p[base + 2], p[base + 1], model, etaK);
      }
    }
    return sum;
  };

  const computeCost = (p: number[]): number => {
    let ssr = 0;
    for (let i = 0; i < n; i++) {
      const diff = netPts[i].y - evalComposite(netPts[i].x, p);
      ssr += diff * diff;
    }
    return ssr;
  };

  theta = clampParams(theta);
  let currentCost = computeCost(theta);
  let damping = 1e-2;
  const epsList = (idx: number): number => {
    const mod = idx % stride;
    if (mod === 0) return 1e-4; // x0
    if (mod === 1) return Math.max(1e-4, Math.abs(theta[idx]) * 1e-4); // amp
    if (mod === 2) return 1e-4; // fwhm or fwhmL
    if (isSplitModel && mod === 3) return 1e-4; // fwhmR
    return 1e-3; // eta
  };

  // Damped Gauss-Newton (Levenberg-Marquardt) loop
  for (let iter = 0; iter < maxIterations; iter++) {
    const JtJ: number[][] = Array.from({ length: totalParams }, () =>
      new Array<number>(totalParams).fill(0)
    );
    const Jtr: number[] = new Array<number>(totalParams).fill(0);

    for (let i = 0; i < n; i++) {
      const xi = netPts[i].x;
      const fi = evalComposite(xi, theta);
      const ri = netPts[i].y - fi;

      const jacRow = new Array<number>(totalParams);
      for (let j = 0; j < totalParams; j++) {
        const h = epsList(j);
        const orig = theta[j];
        theta[j] = orig + h;
        const fp = evalComposite(xi, theta);
        theta[j] = orig;
        jacRow[j] = (fp - fi) / h;
      }

      for (let r = 0; r < totalParams; r++) {
        Jtr[r] += jacRow[r] * ri;
        for (let c = r; c < totalParams; c++) {
          JtJ[r][c] += jacRow[r] * jacRow[c];
        }
      }
    }

    for (let r = 0; r < totalParams; r++) {
      for (let c = 0; c < r; c++) {
        JtJ[r][c] = JtJ[c][r];
      }
      // Marquardt diagonal scaling
      JtJ[r][r] += damping * Math.max(1e-6, JtJ[r][r]);
    }

    const solved = solveLinearSystemWithInverse(JtJ, Jtr);
    if (!solved) {
      damping *= 5;
      if (damping > 1e8) break;
      continue;
    }

    const candidate = clampParams(theta.map((v, j) => v + solved.solution[j]));
    const candCost = computeCost(candidate);

    if (candCost < currentCost) {
      const relImprove = (currentCost - candCost) / Math.max(1e-12, currentCost);
      theta = candidate;
      currentCost = candCost;
      damping = Math.max(1e-6, damping * 0.45);
      if (relImprove < 1e-7) break;
    } else {
      damping *= 4;
      if (damping > 1e8) break;
    }
  }

  // Build final sorted components, composite sum curve, and residuals
  const rawComps: Array<{
    twoTheta0: number;
    amplitude: number;
    fwhmObs: number;
    fwhmLeft?: number;
    fwhmRight?: number;
    asymmetryIndex?: number;
    integralBreadthDeg: number;
    scherrerSizeNm: number | null;
    eta: number;
    area: number;
  }> = [];

  for (let k = 0; k < peakCount; k++) {
    const base = k * stride;
    const x0 = theta[base];
    const amp = theta[base + 1];
    const wL = isSplitModel ? theta[base + 2] : theta[base + 2];
    const wR = isSplitModel ? theta[base + 3] : theta[base + 2];
    const w = isSplitModel ? 0.5 * (wL + wR) : theta[base + 2];
    const etaK = isSplitModel
      ? theta[base + 4]
      : optimizeEta
        ? theta[base + 3]
        : model === 'lorentzian'
          ? 1
          : 0;
    const area = computePeakArea(amp, isSplitModel ? wL : w, model, etaK, isSplitModel ? wR : undefined);
    const integralBreadthDeg = amp > 1e-12 ? area / amp : w;
    const breadthForScherrer = broadeningInput === 'integral-breadth' ? integralBreadthDeg : w;
    let betaCorr: number | null = null;
    if (breadthForScherrer > betaInstDeg) {
      betaCorr =
        correctionMode === 'gaussian'
          ? Math.sqrt(Math.max(0, breadthForScherrer * breadthForScherrer - betaInstDeg * betaInstDeg))
          : breadthForScherrer - betaInstDeg;
    }
    const cosTheta = Math.cos(((x0 / 2) * Math.PI) / 180);
    const betaRad = betaCorr !== null ? (betaCorr * Math.PI) / 180 : 0;
    const scherrerSizeNm =
      betaCorr !== null && betaRad > 1e-9 && cosTheta > 1e-9
        ? (shapeFactorK * (lambdaAngstrom / 10)) / (betaRad * cosTheta)
        : null;
    rawComps.push({
      twoTheta0: x0,
      amplitude: amp,
      fwhmObs: w,
      ...(isSplitModel
        ? { fwhmLeft: wL, fwhmRight: wR, asymmetryIndex: wR > 1e-9 ? wL / wR : 1 }
        : {}),
      integralBreadthDeg,
      scherrerSizeNm,
      eta: etaK,
      area,
    });
  }
  rawComps.sort((a, b) => a.twoTheta0 - b.twoTheta0);

  const totalArea = rawComps.reduce((acc, c) => acc + c.area, 0) || 1;
  const curveSteps = 100;
  const xsGrid = Array.from(
    { length: curveSteps + 1 },
    (_, i) => minTwoTheta + (i / curveSteps) * winWidth
  );

  const components: DeconvolutedComponent[] = rawComps.map((c, idx) => ({
    index: idx + 1,
    twoTheta0: c.twoTheta0,
    dSpacing: computeDSpacing(c.twoTheta0, lambdaAngstrom) ?? NaN,
    amplitude: c.amplitude,
    fwhmObs: c.fwhmObs,
    fwhmLeft: c.fwhmLeft,
    fwhmRight: c.fwhmRight,
    asymmetryIndex: c.asymmetryIndex,
    integralBreadthDeg: c.integralBreadthDeg,
    scherrerSizeNm: c.scherrerSizeNm,
    eta: c.eta,
    area: c.area,
    areaPct: (c.area / totalArea) * 100,
    curve: xsGrid.map((x) => ({
      x,
      y:
        baselineAt(x) +
        evalPeakProfile(
          x,
          c.twoTheta0,
          isSplitModel ? (c.fwhmLeft ?? c.fwhmObs) : c.fwhmObs,
          c.amplitude,
          model,
          c.eta,
          isSplitModel ? c.fwhmRight : undefined
        ),
    })),
  }));

  const compositeCurve: Point2D[] = xsGrid.map((x) => {
    let sum = baselineAt(x);
    for (const c of rawComps) {
      sum += evalPeakProfile(
        x,
        c.twoTheta0,
        isSplitModel ? (c.fwhmLeft ?? c.fwhmObs) : c.fwhmObs,
        c.amplitude,
        model,
        c.eta,
        isSplitModel ? c.fwhmRight : undefined
      );
    }
    return { x, y: sum };
  });

  const baselineCurve: Point2D[] = [
    { x: minTwoTheta, y: baselineAt(minTwoTheta) },
    { x: maxTwoTheta, y: baselineAt(maxTwoTheta) },
  ];

  // Residuals at experimental window points, R^2, and R_wp (%)
  let meanNet = 0;
  for (let i = 0; i < n; i++) meanNet += netPts[i].y;
  meanNet /= n;
  let ssTot = 0;
  let ssRes = 0;
  const yObsArr: number[] = [];
  const yCalcArr: number[] = [];
  const residualCurve: Point2D[] = windowPts.map((p, i) => {
    let predNet = 0;
    for (const c of rawComps) {
      predNet += evalPeakProfile(
        p.x,
        c.twoTheta0,
        isSplitModel ? (c.fwhmLeft ?? c.fwhmObs) : c.fwhmObs,
        c.amplitude,
        model,
        c.eta,
        isSplitModel ? c.fwhmRight : undefined
      );
    }
    const r = netPts[i].y - predNet;
    ssRes += r * r;
    const dMean = netPts[i].y - meanNet;
    ssTot += dMean * dMean;
    yObsArr.push(p.y);
    yCalcArr.push(baselineAt(p.x) + predNet);
    return { x: p.x, y: r };
  });

  const fitRSquared = ssTot > 1e-12 ? Math.max(0, Math.min(1, 1 - ssRes / ssTot)) : 1;
  const rWpPct = computeWeightedProfileRwp(yObsArr, yCalcArr);

  return {
    valid: true,
    peakCount,
    components,
    compositeCurve,
    baselineCurve,
    residualCurve,
    fitRSquared,
    rWpPct,
    rmseIntensity: Math.sqrt(ssRes / n),
  };
}

/**
 * Compute Crystallinity Index (%):
 *   CI (%) = (Area_crystalline / Area_total) * 100
 * where Area_total is the trapezoidal integral above the minimum baseline floor
 * and Area_crystalline is the trapezoidal integral above a smooth rolling-minimum
 * amorphous halo baseline (half-width ~3.5° 2theta).
 */
export function computeCrystallinityIndex(
  points: Point2D[],
  haloHalfWidthDeg = 3.5
): CrystallinityIndexResult {
  if (points.length < 10) {
    return {
      valid: false,
      ciPct: 0,
      areaCrystalline: 0,
      areaTotal: 0,
      amorphousBaseline: [],
    };
  }

  const sorted = [...points].filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y)).sort((a, b) => a.x - b.x);
  const n = sorted.length;
  if (n < 10) {
    return {
      valid: false,
      ciPct: 0,
      areaCrystalline: 0,
      areaTotal: 0,
      amorphousBaseline: [],
    };
  }

  // Robust minimum baseline floor (2nd percentile so single negative noise dip doesn't inflate total area)
  const ysSorted = sorted.map((p) => p.y).sort((a, b) => a - b);
  const floorY = ysSorted[Math.max(0, Math.floor(n * 0.02))];

  // Step 1: Rolling local minimum across ±haloHalfWidthDeg to strip sharp crystalline Bragg peaks
  // while preserving broad amorphous humps (width ~10–18 deg)
  const rollMin = new Float64Array(n);
  let left = 0;
  let right = 0;
  for (let i = 0; i < n; i++) {
    const xi = sorted[i].x;
    while (left < i && xi - sorted[left].x > haloHalfWidthDeg) left++;
    while (right < n - 1 && sorted[right + 1].x - xi <= haloHalfWidthDeg) right++;
    let minVal = sorted[left].y;
    for (let j = left + 1; j <= right; j++) {
      if (sorted[j].y < minVal) minVal = sorted[j].y;
    }
    rollMin[i] = Math.max(floorY, minVal);
  }

  // Step 2: Smooth the rolling-minimum envelope with a symmetric moving average (±haloHalfWidthDeg * 0.7)
  const smoothHalf = haloHalfWidthDeg * 0.7;
  const smoothHalo = new Float64Array(n);
  left = 0;
  right = 0;
  let runningSum = 0;
  // Initialize window for i = 0
  while (right < n && sorted[right].x - sorted[0].x <= smoothHalf) {
    runningSum += rollMin[right];
    right++;
  }
  for (let i = 0; i < n; i++) {
    const xi = sorted[i].x;
    while (right < n && sorted[right].x - xi <= smoothHalf) {
      runningSum += rollMin[right];
      right++;
    }
    while (left < i && xi - sorted[left].x > smoothHalf) {
      runningSum -= rollMin[left];
      left++;
    }
    const count = Math.max(1, right - left);
    const avg = runningSum / count;
    // Amorphous halo cannot exceed observed curve or fall below floor
    smoothHalo[i] = Math.max(floorY, Math.min(sorted[i].y, avg));
  }

  // Step 3: Trapezoidal integration
  let areaTotal = 0;
  let areaCrystalline = 0;
  for (let i = 1; i < n; i++) {
    const dx = sorted[i].x - sorted[i - 1].x;
    if (dx <= 0) continue;
    const tot0 = Math.max(0, sorted[i - 1].y - floorY);
    const tot1 = Math.max(0, sorted[i].y - floorY);
    areaTotal += 0.5 * (tot0 + tot1) * dx;

    const cry0 = Math.max(0, sorted[i - 1].y - smoothHalo[i - 1]);
    const cry1 = Math.max(0, sorted[i].y - smoothHalo[i]);
    areaCrystalline += 0.5 * (cry0 + cry1) * dx;
  }

  const ciPct =
    areaTotal > 1e-9 ? Math.max(0, Math.min(100, (areaCrystalline / areaTotal) * 100)) : 0;

  return {
    valid: areaTotal > 1e-9,
    ciPct,
    areaCrystalline,
    areaTotal,
    amorphousBaseline: sorted.map((p, i) => ({ x: p.x, y: smoothHalo[i] })),
  };
}
