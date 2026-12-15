import { ordinaryLeastSquares, type Point2D } from './regression';

export type OpticalInputMode = 'reflectance-pct' | 'reflectance-frac' | 'absorbance';

export type TaucTransitionType =
  | 'direct-allowed'
  | 'indirect-allowed'
  | 'direct-forbidden'
  | 'indirect-forbidden';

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

export interface TaucPoint {
  wavelengthNm: number;
  rawSignal: number;
  hv: number;
  alphaLike: number; // F(R) or A
  taucY: number; // (alpha * hv)^n
}

export interface TaucAnalysisResult {
  valid: boolean;
  error?: string;
  points: TaucPoint[];
  bandGapEv: number | null;
  edgeWavelengthNm: number | null;
  slope: number | null;
  intercept: number | null;
  rSquared: number | null;
  fitCount: number;
  tangentLine: Point2D[];
  skippedPoints: number;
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

export function computeTaucSpectrum(
  rawPoints: Point2D[],
  inputMode: OpticalInputMode,
  transition: TaucTransitionType
): { points: TaucPoint[]; skipped: number } {
  const n = TAUC_TRANSITIONS[transition].exponent;
  const result: TaucPoint[] = [];
  let skipped = 0;

  for (let i = 0; i < rawPoints.length; i++) {
    const { x: wavelengthNm, y: rawSignal } = rawPoints[i];
    const hv = wavelengthToEv(wavelengthNm);
    if (hv === null || !Number.isFinite(rawSignal)) {
      skipped++;
      continue;
    }

    let alphaLike: number | null = null;
    if (inputMode === 'absorbance') {
      if (rawSignal < 0) {
        alphaLike = 0;
      } else {
        alphaLike = rawSignal;
      }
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
  return { points: result, skipped };
}

export function analyzeTaucPlot(
  rawPoints: Point2D[],
  inputMode: OpticalInputMode,
  transition: TaucTransitionType,
  hvMin: number,
  hvMax: number
): TaucAnalysisResult {
  const { points, skipped } = computeTaucSpectrum(rawPoints, inputMode, transition);

  if (points.length < 3) {
    return {
      valid: false,
      error:
        'Insufficient valid spectral points after transform. Check input mode (%R vs fractional R vs Absorbance) and ensure wavelengths > 0 nm.',
      points,
      bandGapEv: null,
      edgeWavelengthNm: null,
      slope: null,
      intercept: null,
      rSquared: null,
      fitCount: 0,
      tangentLine: [],
      skippedPoints: skipped,
    };
  }

  if (hvMin >= hvMax) {
    return {
      valid: false,
      error: 'Fit window minimum energy (hν min) must be less than maximum (hν max).',
      points,
      bandGapEv: null,
      edgeWavelengthNm: null,
      slope: null,
      intercept: null,
      rSquared: null,
      fitCount: 0,
      tangentLine: [],
      skippedPoints: skipped,
    };
  }

  const fitPts: Point2D[] = points
    .filter((p) => p.hv >= hvMin && p.hv <= hvMax)
    .map((p) => ({ x: p.hv, y: p.taucY }));

  const ols = ordinaryLeastSquares(fitPts);
  if (!ols.valid) {
    return {
      valid: false,
      error: ols.error || 'Not enough points inside the linear fit window.',
      points,
      bandGapEv: null,
      edgeWavelengthNm: null,
      slope: null,
      intercept: null,
      rSquared: null,
      fitCount: fitPts.length,
      tangentLine: [],
      skippedPoints: skipped,
    };
  }

  if (ols.slope <= 1e-12) {
    return {
      valid: false,
      error:
        'Linear fit has non-positive slope. Shift the fit window onto the steep rising absorption edge.',
      points,
      bandGapEv: null,
      edgeWavelengthNm: null,
      slope: ols.slope,
      intercept: ols.intercept,
      rSquared: ols.rSquared,
      fitCount: ols.n,
      tangentLine: [],
      skippedPoints: skipped,
    };
  }

  const bandGapEv = -ols.intercept / ols.slope;
  if (!Number.isFinite(bandGapEv) || bandGapEv <= 0) {
    return {
      valid: false,
      error:
        'Extrapolated x-intercept (Eg) is non-positive. Adjust the linear fit window closer to the onset edge.',
      points,
      bandGapEv: null,
      edgeWavelengthNm: null,
      slope: ols.slope,
      intercept: ols.intercept,
      rSquared: ols.rSquared,
      fitCount: ols.n,
      tangentLine: [],
      skippedPoints: skipped,
    };
  }

  const edgeWavelengthNm = HC_EV_NM / bandGapEv;
  const maxHvData = points[points.length - 1].hv;
  const tangentEndHv = Math.min(maxHvData, hvMax + (hvMax - hvMin) * 0.15);

  const tangentLine: Point2D[] = [
    { x: bandGapEv, y: 0 },
    { x: tangentEndHv, y: ols.slope * tangentEndHv + ols.intercept },
  ];

  return {
    valid: true,
    points,
    bandGapEv,
    edgeWavelengthNm,
    slope: ols.slope,
    intercept: ols.intercept,
    rSquared: ols.rSquared,
    fitCount: ols.n,
    tangentLine,
    skippedPoints: skipped,
  };
}
