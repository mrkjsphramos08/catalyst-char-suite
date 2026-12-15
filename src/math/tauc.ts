import { ordinaryLeastSquares, type Point2D } from './regression';

export type OpticalInputMode =
  | 'reflectance-pct'
  | 'reflectance-frac'
  | 'absorbance'
  | 'transmittance-pct';

export type TaucTransitionType =
  | 'direct-allowed'
  | 'indirect-allowed'
  | 'direct-forbidden'
  | 'indirect-forbidden';

export type TaucSmoothWindow = 0 | 5 | 9 | 15;
export type ExtrapolationMode = 'standard' | 'makula';

export const TAUC_TRANSITIONS: Record<
  TaucTransitionType,
  { label: string; shortLabel: string; exponent: number; formulaLabel: string }
> = {
  'direct-allowed': {
    label: 'Direct Allowed (n = 2)',
    shortLabel: 'Direct Allowed',
    exponent: 2,
    formulaLabel: '2',
  },
  'indirect-allowed': {
    label: 'Indirect Allowed (n = 1/2)',
    shortLabel: 'Indirect Allowed',
    exponent: 0.5,
    formulaLabel: '1/2',
  },
  'direct-forbidden': {
    label: 'Direct Forbidden (n = 2/3)',
    shortLabel: 'Direct Forbidden',
    exponent: 2 / 3,
    formulaLabel: '2/3',
  },
  'indirect-forbidden': {
    label: 'Indirect Forbidden (n = 1/3)',
    shortLabel: 'Indirect Forbidden',
    exponent: 1 / 3,
    formulaLabel: '1/3',
  },
};

export const HC_EV_NM = 1239.84193;

const SG_COEFFS: Record<Exclude<TaucSmoothWindow, 0>, { coeffs: number[]; norm: number }> = {
  5: { coeffs: [-3, 12, 17, 12, -3], norm: 35 },
  9: { coeffs: [-21, 14, 39, 54, 59, 54, 39, 14, -21], norm: 231 },
  15: {
    coeffs: [-78, -13, 42, 87, 122, 147, 162, 167, 162, 147, 122, 87, 42, -13, -78],
    norm: 1105,
  },
};

export function applySavitzkyGolayOptical(
  points: Point2D[],
  windowSize: TaucSmoothWindow
): Point2D[] {
  const sorted = [...points]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  if (windowSize === 0 || sorted.length < windowSize) return sorted;

  const { coeffs, norm } = SG_COEFFS[windowSize];
  const half = Math.floor(windowSize / 2);
  const out: Point2D[] = new Array(sorted.length);

  for (let i = 0; i < sorted.length; i++) {
    let sum = 0;
    for (let k = -half; k <= half; k++) {
      const idx = Math.min(sorted.length - 1, Math.max(0, i + k));
      sum += sorted[idx].y * coeffs[k + half];
    }
    out[i] = { x: sorted[i].x, y: sum / norm };
  }
  return out;
}

export interface TaucPoint {
  wavelengthNm: number;
  rawSignal: number;
  hv: number;
  alphaLike: number; // F(R) or A
  taucY: number; // (alpha * hv)^n
}

export interface TaucAnalysisOptions {
  smoothWindow?: TaucSmoothWindow;
  extrapolationMode?: ExtrapolationMode;
  baselineWindowEv?: [number, number];
}

export interface TaucAnalysisResult {
  valid: boolean;
  error?: string;
  points: TaucPoint[];
  smoothedRaw: Point2D[];
  bandGapEv: number | null;
  edgeWavelengthNm: number | null;
  slope: number | null;
  intercept: number | null;
  rSquared: number | null;
  fitCount: number;
  tangentLine: Point2D[];
  extrapolationMode: ExtrapolationMode;
  baselineSlope: number | null;
  baselineIntercept: number | null;
  baselineRSquared: number | null;
  baselineFitCount: number;
  baselineLine: Point2D[];
  intersectionPoint: Point2D | null;
  skippedPoints: number;
}

export interface AutoEdgeResult {
  valid: boolean;
  hvMin: number;
  hvMax: number;
  baselineMin: number;
  baselineMax: number;
  bandGapEv: number | null;
  rSquared: number | null;
  inflectionHv: number | null;
}

export interface UrbachPoint {
  wavelengthNm: number;
  hv: number;
  lnAlpha: number;
}

export interface UrbachAnalysisResult {
  valid: boolean;
  error?: string;
  warning?: string;
  exceedsBandGap: boolean;
  points: UrbachPoint[];
  urbachEnergyMev: number | null;
  slope: number | null;
  intercept: number | null;
  rSquared: number | null;
  fitCount: number;
  fitLine: Point2D[];
}

export function wavelengthToEv(wavelengthNm: number): number | null {
  if (!Number.isFinite(wavelengthNm) || wavelengthNm <= 0) return null;
  return HC_EV_NM / wavelengthNm;
}

export function kubelkaMunk(reflectanceFraction: number): number | null {
  if (!Number.isFinite(reflectanceFraction) || reflectanceFraction <= 1e-6) {
    return null;
  }
  const r = Math.min(1, reflectanceFraction);
  return ((1 - r) * (1 - r)) / (2 * r);
}

export function transmittancePctToAbsorbance(transmittancePct: number): number | null {
  if (!Number.isFinite(transmittancePct) || transmittancePct <= 1e-5) {
    return null;
  }
  const tFrac = Math.min(1, transmittancePct / 100);
  return Math.max(0, -Math.log10(tFrac));
}

export function computeTaucSpectrum(
  rawPoints: Point2D[],
  inputMode: OpticalInputMode,
  transition: TaucTransitionType,
  smoothWindow: TaucSmoothWindow = 0
): { points: TaucPoint[]; smoothedRaw: Point2D[]; skipped: number } {
  const n = TAUC_TRANSITIONS[transition].exponent;
  const smoothedRaw = applySavitzkyGolayOptical(rawPoints, smoothWindow);
  const result: TaucPoint[] = [];
  let skipped = 0;

  for (let i = 0; i < smoothedRaw.length; i++) {
    const { x: wavelengthNm, y: rawSignal } = smoothedRaw[i];
    const hv = wavelengthToEv(wavelengthNm);
    if (hv === null || !Number.isFinite(rawSignal)) {
      skipped++;
      continue;
    }

    let alphaLike: number | null = null;
    if (inputMode === 'absorbance') {
      alphaLike = rawSignal < 0 ? 0 : rawSignal;
    } else if (inputMode === 'transmittance-pct') {
      alphaLike = transmittancePctToAbsorbance(rawSignal);
    } else {
      const rFrac = inputMode === 'reflectance-pct' ? rawSignal / 100 : rawSignal;
      alphaLike = kubelkaMunk(rFrac);
    }

    if (alphaLike === null || !Number.isFinite(alphaLike)) {
      skipped++;
      continue;
    }

    const base = Math.max(0, alphaLike * hv);
    const taucY = Math.pow(base, n);
    if (!Number.isFinite(taucY)) {
      skipped++;
      continue;
    }

    result.push({
      wavelengthNm,
      rawSignal,
      hv,
      alphaLike,
      taucY,
    });
  }

  result.sort((a, b) => a.hv - b.hv);
  return { points: result, smoothedRaw, skipped };
}

export function analyzeTaucPlot(
  rawPoints: Point2D[],
  inputMode: OpticalInputMode,
  transition: TaucTransitionType,
  hvMin: number,
  hvMax: number,
  options: TaucAnalysisOptions = {}
): TaucAnalysisResult {
  const smoothWindow = options.smoothWindow ?? 0;
  const extrapolationMode = options.extrapolationMode ?? 'standard';
  const baselineWindowEv = options.baselineWindowEv;

  const { points, smoothedRaw, skipped } = computeTaucSpectrum(
    rawPoints,
    inputMode,
    transition,
    smoothWindow
  );

  const emptyBase = {
    points,
    smoothedRaw,
    bandGapEv: null,
    edgeWavelengthNm: null,
    slope: null,
    intercept: null,
    rSquared: null,
    fitCount: 0,
    tangentLine: [] as Point2D[],
    extrapolationMode,
    baselineSlope: null,
    baselineIntercept: null,
    baselineRSquared: null,
    baselineFitCount: 0,
    baselineLine: [] as Point2D[],
    intersectionPoint: null as Point2D | null,
    skippedPoints: skipped,
  };

  if (points.length < 3) {
    return {
      ...emptyBase,
      valid: false,
      error:
        'Insufficient valid spectral points after transform. Check input mode (%R, R, %T, or Absorbance) and ensure wavelengths > 0 nm.',
    };
  }

  if (hvMin >= hvMax) {
    return {
      ...emptyBase,
      valid: false,
      error: 'Fit window minimum energy (hν min) must be less than maximum (hν max).',
    };
  }

  const fitPts: Point2D[] = points
    .filter((p) => p.hv >= hvMin && p.hv <= hvMax)
    .map((p) => ({ x: p.hv, y: p.taucY }));

  const ols = ordinaryLeastSquares(fitPts);
  if (!ols.valid) {
    return {
      ...emptyBase,
      valid: false,
      fitCount: fitPts.length,
      error: ols.error || 'Not enough points inside the linear fit window.',
    };
  }

  if (ols.slope <= 1e-12) {
    return {
      ...emptyBase,
      valid: false,
      slope: ols.slope,
      intercept: ols.intercept,
      rSquared: ols.rSquared,
      fitCount: ols.n,
      error:
        'Linear fit has non-positive slope. Shift the fit window onto the steep rising absorption edge.',
    };
  }

  const maxHvData = points[points.length - 1].hv;
  const minHvData = points[0].hv;
  const tangentEndHv = Math.min(maxHvData, hvMax + (hvMax - hvMin) * 0.16);

  if (extrapolationMode === 'makula') {
    if (!baselineWindowEv || baselineWindowEv[0] >= baselineWindowEv[1]) {
      return {
        ...emptyBase,
        valid: false,
        slope: ols.slope,
        intercept: ols.intercept,
        rSquared: ols.rSquared,
        fitCount: ols.n,
        error: 'Makula baseline window minimum must be less than maximum.',
      };
    }

    const [bMin, bMax] = baselineWindowEv;
    const basePts: Point2D[] = points
      .filter((p) => p.hv >= bMin && p.hv <= bMax)
      .map((p) => ({ x: p.hv, y: p.taucY }));

    const baseOls = ordinaryLeastSquares(basePts);
    if (!baseOls.valid) {
      return {
        ...emptyBase,
        valid: false,
        slope: ols.slope,
        intercept: ols.intercept,
        rSquared: ols.rSquared,
        fitCount: ols.n,
        baselineFitCount: basePts.length,
        error:
          baseOls.error || 'Not enough points in the sub-bandgap baseline window for Makula fit.',
      };
    }

    const denom = ols.slope - baseOls.slope;
    if (denom <= 1e-10) {
      return {
        ...emptyBase,
        valid: false,
        slope: ols.slope,
        intercept: ols.intercept,
        rSquared: ols.rSquared,
        fitCount: ols.n,
        baselineSlope: baseOls.slope,
        baselineIntercept: baseOls.intercept,
        baselineRSquared: baseOls.rSquared,
        baselineFitCount: baseOls.n,
        error:
          'Absorption edge slope must exceed the sub-bandgap baseline slope for Makula intersection.',
      };
    }

    const bandGapEv = (baseOls.intercept - ols.intercept) / denom;
    const yInt = ols.slope * bandGapEv + ols.intercept;
    if (!Number.isFinite(bandGapEv) || bandGapEv <= 0) {
      return {
        ...emptyBase,
        valid: false,
        slope: ols.slope,
        intercept: ols.intercept,
        rSquared: ols.rSquared,
        fitCount: ols.n,
        baselineSlope: baseOls.slope,
        baselineIntercept: baseOls.intercept,
        baselineRSquared: baseOls.rSquared,
        baselineFitCount: baseOls.n,
        error:
          'Makula two-tangent intersection energy (Eg) is non-positive. Adjust the edge or baseline windows.',
      };
    }

    const edgeWavelengthNm = HC_EV_NM / bandGapEv;
    const tangentStartHv = Math.max(minHvData, Math.min(bandGapEv, hvMin) - (hvMax - hvMin) * 0.08);
    const tangentLine: Point2D[] = [
      { x: tangentStartHv, y: ols.slope * tangentStartHv + ols.intercept },
      { x: tangentEndHv, y: ols.slope * tangentEndHv + ols.intercept },
    ];

    const baseStartHv = Math.max(minHvData, Math.min(bMin, bandGapEv) - (bMax - bMin) * 0.08);
    const baseEndHv = Math.min(maxHvData, Math.max(bMax, bandGapEv) + (hvMax - hvMin) * 0.25);
    const baselineLine: Point2D[] = [
      { x: baseStartHv, y: baseOls.slope * baseStartHv + baseOls.intercept },
      { x: baseEndHv, y: baseOls.slope * baseEndHv + baseOls.intercept },
    ];

    return {
      ...emptyBase,
      valid: true,
      bandGapEv,
      edgeWavelengthNm,
      slope: ols.slope,
      intercept: ols.intercept,
      rSquared: ols.rSquared,
      fitCount: ols.n,
      tangentLine,
      baselineSlope: baseOls.slope,
      baselineIntercept: baseOls.intercept,
      baselineRSquared: baseOls.rSquared,
      baselineFitCount: baseOls.n,
      baselineLine,
      intersectionPoint: { x: bandGapEv, y: yInt },
    };
  }

  // Standard y = 0 extrapolation
  const bandGapEv = -ols.intercept / ols.slope;
  if (!Number.isFinite(bandGapEv) || bandGapEv <= 0) {
    return {
      ...emptyBase,
      valid: false,
      slope: ols.slope,
      intercept: ols.intercept,
      rSquared: ols.rSquared,
      fitCount: ols.n,
      error:
        'Extrapolated x-intercept (Eg) is non-positive. Adjust the linear fit window closer to the onset edge.',
    };
  }

  const edgeWavelengthNm = HC_EV_NM / bandGapEv;
  const tangentLine: Point2D[] = [
    { x: bandGapEv, y: 0 },
    { x: tangentEndHv, y: ols.slope * tangentEndHv + ols.intercept },
  ];

  return {
    ...emptyBase,
    valid: true,
    bandGapEv,
    edgeWavelengthNm,
    slope: ols.slope,
    intercept: ols.intercept,
    rSquared: ols.rSquared,
    fitCount: ols.n,
    tangentLine,
    intersectionPoint: { x: bandGapEv, y: 0 },
  };
}

/**
 * Automatically locate the steepest linear absorption edge by scanning candidate
 * windows around the dY/d(hv) inflection maximum and maximizing linearity + slope.
 */
export function autoDetectTaucEdge(
  rawPoints: Point2D[],
  inputMode: OpticalInputMode,
  transition: TaucTransitionType,
  smoothWindow: TaucSmoothWindow = 0
): AutoEdgeResult {
  const { points } = computeTaucSpectrum(rawPoints, inputMode, transition, smoothWindow);
  if (points.length < 10) {
    return {
      valid: false,
      hvMin: 2.0,
      hvMax: 3.0,
      baselineMin: 1.5,
      baselineMax: 1.9,
      bandGapEv: null,
      rSquared: null,
      inflectionHv: null,
    };
  }

  const maxY = Math.max(...points.map((p) => p.taucY));
  const minHv = points[0].hv;
  const maxHv = points[points.length - 1].hv;
  if (maxY <= 1e-12 || maxHv - minHv <= 0.1) {
    return {
      valid: false,
      hvMin: minHv,
      hvMax: maxHv,
      baselineMin: minHv,
      baselineMax: minHv + 0.2,
      bandGapEv: null,
      rSquared: null,
      inflectionHv: null,
    };
  }

  // Smooth derivative dY/d(hv) using local 5-point linear slope around each index
  const slopes: number[] = new Array(points.length).fill(0);
  let maxSlope = 0;
  let inflectionIdx = Math.floor(points.length / 2);

  for (let i = 2; i < points.length - 2; i++) {
    const p = points[i];
    // Exclude extreme bottom tail (< 4% maxY) and top saturation (> 92% maxY)
    if (p.taucY < maxY * 0.04 || p.taucY > maxY * 0.92) continue;
    const localPts: Point2D[] = [];
    for (let k = i - 2; k <= i + 2; k++) {
      localPts.push({ x: points[k].hv, y: points[k].taucY });
    }
    const fit = ordinaryLeastSquares(localPts);
    if (fit.valid && fit.slope > 0) {
      slopes[i] = fit.slope;
      if (fit.slope > maxSlope) {
        maxSlope = fit.slope;
        inflectionIdx = i;
      }
    }
  }

  if (maxSlope <= 1e-12) {
    return {
      valid: false,
      hvMin: Number((minHv + (maxHv - minHv) * 0.45).toFixed(2)),
      hvMax: Number((minHv + (maxHv - minHv) * 0.7).toFixed(2)),
      baselineMin: Number((minHv + (maxHv - minHv) * 0.1).toFixed(2)),
      baselineMax: Number((minHv + (maxHv - minHv) * 0.3).toFixed(2)),
      bandGapEv: null,
      rSquared: null,
      inflectionHv: null,
    };
  }

  const inflectionHv = points[inflectionIdx].hv;
  const widthCandidates = [0.24, 0.30, 0.38, 0.46, 0.56];
  const centerOffsets = [-0.14, -0.08, -0.04, 0, 0.04, 0.08, 0.14];

  let bestScore = -Infinity;
  let bestHvMin = inflectionHv - 0.18;
  let bestHvMax = inflectionHv + 0.18;
  let bestEg: number | null = null;
  let bestR2: number | null = null;

  for (const w of widthCandidates) {
    for (const off of centerOffsets) {
      const c = inflectionHv + off;
      const lo = Math.max(minHv, c - w / 2);
      const hi = Math.min(maxHv, c + w / 2);
      if (hi - lo < 0.18) continue;

      const sub = points
        .filter((p) => p.hv >= lo && p.hv <= hi)
        .map((p) => ({ x: p.hv, y: p.taucY }));
      if (sub.length < 6) continue;

      const ols = ordinaryLeastSquares(sub);
      if (!ols.valid || ols.slope <= 0) continue;
      const eg = -ols.intercept / ols.slope;
      if (!Number.isFinite(eg) || eg < minHv * 0.5 || eg >= lo + 0.05) continue;

      const relSlope = ols.slope / maxSlope;
      if (relSlope < 0.55) continue;

      // Strongly reward R^2 close to 1.0, steep slope, and reasonable window width
      const linearityTerm = Math.pow(Math.max(0, ols.rSquared), 8);
      const widthBonus = 1 + Math.min(0.18, (hi - lo) * 0.25);
      const score = linearityTerm * (0.45 + 0.55 * relSlope) * widthBonus;

      if (score > bestScore) {
        bestScore = score;
        bestHvMin = lo;
        bestHvMax = hi;
        bestEg = eg;
        bestR2 = ols.rSquared;
      }
    }
  }

  const egEst = bestEg ?? bestHvMin - 0.15;
  const baseMax = Math.max(minHv + 0.18, Math.min(bestHvMin - 0.14, egEst - 0.08));
  const baseMin = Math.max(minHv + 0.04, baseMax - 0.35);

  return {
    valid: bestEg !== null,
    hvMin: Number(bestHvMin.toFixed(2)),
    hvMax: Number(bestHvMax.toFixed(2)),
    baselineMin: Number(Math.min(baseMin, baseMax - 0.12).toFixed(2)),
    baselineMax: Number(baseMax.toFixed(2)),
    bandGapEv: bestEg,
    rSquared: bestR2,
    inflectionHv,
  };
}

export function suggestUrbachWindow(
  points: TaucPoint[],
  bandGapEv: number | null
): [number, number] {
  const validPts = points.filter((p) => p.alphaLike > 1e-6);
  if (validPts.length < 5) return [2.5, 3.0];

  const minHv = validPts[0].hv;
  const maxHv = validPts[validPts.length - 1].hv;
  if (bandGapEv !== null && Number.isFinite(bandGapEv)) {
    // Target [Eg - 0.30, Eg - 0.05] eV strictly below Eg
    const rawHi = Math.min(maxHv - 0.04, bandGapEv - 0.05);
    const hi = Math.floor(rawHi * 100) / 100;
    const rawLo = Math.max(minHv + 0.02, bandGapEv - 0.30);
    const lo = Math.round(rawLo * 100) / 100;
    if (hi > lo + 0.05 && hi < bandGapEv) {
      return [Number(lo.toFixed(2)), Number(hi.toFixed(2))];
    }
  }

  const span = maxHv - minHv;
  return [
    Number((minHv + span * 0.25).toFixed(2)),
    Number((minHv + span * 0.45).toFixed(2)),
  ];
}

export function analyzeUrbachTail(
  taucPoints: TaucPoint[],
  urbachMinEv: number,
  urbachMaxEv: number,
  bandGapEv: number | null = null
): UrbachAnalysisResult {
  const points: UrbachPoint[] = [];
  for (let i = 0; i < taucPoints.length; i++) {
    const p = taucPoints[i];
    if (p.alphaLike > 1e-7 && Number.isFinite(p.alphaLike)) {
      points.push({
        wavelengthNm: p.wavelengthNm,
        hv: p.hv,
        lnAlpha: Math.log(p.alphaLike),
      });
    }
  }

  const exceedsBandGap =
    bandGapEv !== null && Number.isFinite(bandGapEv) && urbachMaxEv >= bandGapEv;
  const warning = exceedsBandGap
    ? `Window extends at or above Eg (${bandGapEv!.toFixed(2)} eV). Shift Max below Eg for a valid sub-bandgap Urbach tail.`
    : undefined;

  if (points.length < 3 || urbachMinEv >= urbachMaxEv) {
    return {
      valid: false,
      error: 'Select a valid sub-bandgap energy window below Eg for Urbach tail fitting.',
      warning,
      exceedsBandGap,
      points,
      urbachEnergyMev: null,
      slope: null,
      intercept: null,
      rSquared: null,
      fitCount: 0,
      fitLine: [],
    };
  }

  const fitPts = points
    .filter((p) => p.hv >= urbachMinEv && p.hv <= urbachMaxEv)
    .map((p) => ({ x: p.hv, y: p.lnAlpha }));

  const ols = ordinaryLeastSquares(fitPts);
  if (!ols.valid || ols.slope <= 1e-9) {
    return {
      valid: false,
      error:
        ols.valid && ols.slope <= 1e-9
          ? 'Urbach slope is non-positive. Move the window onto the rising exponential tail below Eg.'
          : ols.error || 'Need at least 2 points in the Urbach tail window.',
      warning,
      exceedsBandGap,
      points,
      urbachEnergyMev: null,
      slope: ols.valid ? ols.slope : null,
      intercept: ols.valid ? ols.intercept : null,
      rSquared: ols.valid ? ols.rSquared : null,
      fitCount: fitPts.length,
      fitLine: [],
    };
  }

  const urbachEnergyMev = (1 / ols.slope) * 1000;
  const x0 = fitPts[0].x;
  const x1 = fitPts[fitPts.length - 1].x;

  return {
    valid: Number.isFinite(urbachEnergyMev) && urbachEnergyMev > 0,
    warning,
    exceedsBandGap,
    points,
    urbachEnergyMev,
    slope: ols.slope,
    intercept: ols.intercept,
    rSquared: ols.rSquared,
    fitCount: ols.n,
    fitLine: [
      { x: x0, y: ols.slope * x0 + ols.intercept },
      { x: x1, y: ols.slope * x1 + ols.intercept },
    ],
  };
}
