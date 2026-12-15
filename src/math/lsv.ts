import {
  interpolateXAtY,
  ordinaryLeastSquares,
  safeLog10,
  type Point2D,
} from './regression';

export type ReferenceElectrodeKey = 'AgAgCl' | 'HgHgO' | 'SCE' | 'Custom';

export const REFERENCE_ELECTRODES: Record<
  ReferenceElectrodeKey,
  { label: string; potentialV: number }
> = {
  AgAgCl: { label: 'Ag/AgCl (sat. KCl, 0.197 V)', potentialV: 0.197 },
  HgHgO: { label: 'Hg/HgO (1 M KOH, 0.098 V)', potentialV: 0.098 },
  SCE: { label: 'SCE (0.241 V)', potentialV: 0.241 },
  Custom: { label: 'Custom Reference', potentialV: 0.0 },
};

export type PotentialScaleMode = 'raw' | 'rhe';

export interface LsvParameters {
  scaleMode: PotentialScaleMode;
  eRefV: number;
  pH: number;
  ruOhm: number;
  areaCm2: number;
  irCompPct: number; // 0 to 100
  eEqV: number; // 1.229 for OER, 0.000 for HER
  tafelLogJMin: number;
  tafelLogJMax: number;
}

export interface ProcessedLsvPoint {
  eRawV: number;
  eRheV: number;
  eCorrV: number;
  jMaCm2: number;
  etaMv: number;
  log10AbsJ: number | null;
}

export interface LsvAnalysisResult {
  valid: boolean;
  error?: string;
  processed: ProcessedLsvPoint[];
  uncompensatedCurve: Point2D[];
  compensatedCurve: Point2D[];
  eta10Mv: number | null;
  eta50Mv: number | null;
  tafelPoints: Point2D[]; // x = log10(|j|), y = eta (mV)
  tafelSlopeMvDec: number | null;
  exchangeCurrentJ0MaCm2: number | null;
  tafelRSquared: number | null;
  tafelFitCount: number;
  tafelFitLine: Point2D[];
  tafelError?: string;
}

export function convertToRhe(eMeasV: number, eRefV: number, pH: number): number {
  return eMeasV + eRefV + 0.0591 * pH;
}

export function analyzeLsvData(
  rawPoints: Point2D[], // x = E_meas (V), y = j (mA/cm^2)
  params: LsvParameters
): LsvAnalysisResult {
  const {
    scaleMode,
    eRefV,
    pH,
    ruOhm,
    areaCm2,
    irCompPct,
    eEqV,
    tafelLogJMin,
    tafelLogJMax,
  } = params;

  const clean = rawPoints.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (clean.length < 3) {
    return {
      valid: false,
      error: 'At least 3 valid (Potential, Current Density) points are required.',
      processed: [],
      uncompensatedCurve: [],
      compensatedCurve: [],
      eta10Mv: null,
      eta50Mv: null,
      tafelPoints: [],
      tafelSlopeMvDec: null,
      exchangeCurrentJ0MaCm2: null,
      tafelRSquared: null,
      tafelFitCount: 0,
      tafelFitLine: [],
    };
  }

  const safeArea = Math.max(1e-6, Number.isFinite(areaCm2) ? areaCm2 : 0.1963);
  const safeRu = Math.max(0, Number.isFinite(ruOhm) ? ruOhm : 0);
  const compFrac = Math.min(1, Math.max(0, (Number.isFinite(irCompPct) ? irCompPct : 0) / 100));

  const processed: ProcessedLsvPoint[] = clean.map((p) => {
    const eRheV = scaleMode === 'rhe' ? convertToRhe(p.x, eRefV, pH) : p.x;
    const currentAmps = (p.y * safeArea) / 1000;
    const eCorrV = eRheV - compFrac * currentAmps * safeRu;
    const etaMv = Math.abs(eCorrV - eEqV) * 1000;
    const absJ = Math.abs(p.y);
    const log10AbsJ = absJ > 1e-6 ? safeLog10(absJ) : null;
    return {
      eRawV: p.x,
      eRheV,
      eCorrV,
      jMaCm2: p.y,
      etaMv,
      log10AbsJ,
    };
  });

  const uncompensatedCurve: Point2D[] = processed.map((p) => ({
    x: p.eRheV,
    y: p.jMaCm2,
  }));
  const compensatedCurve: Point2D[] = processed.map((p) => ({
    x: p.eCorrV,
    y: p.jMaCm2,
  }));

  // Interpolate overpotential at |j| = 10 and 50 mA/cm^2
  const absJCurve: Point2D[] = processed.map((p) => ({
    x: p.etaMv,
    y: Math.abs(p.jMaCm2),
  }));
  const eta10Mv = interpolateXAtY(absJCurve, 10);
  const eta50Mv = interpolateXAtY(absJCurve, 50);

  // Build Tafel points (exclude capacitive background noise below 0.15 mA/cm^2)
  const tafelPoints: Point2D[] = [];
  for (let i = 0; i < processed.length; i++) {
    const pt = processed[i];
    if (pt.log10AbsJ !== null && Math.abs(pt.jMaCm2) >= 0.15 && pt.etaMv > 1) {
      tafelPoints.push({ x: pt.log10AbsJ, y: pt.etaMv });
    }
  }
  tafelPoints.sort((a, b) => a.x - b.x);

  let tafelSlopeMvDec: number | null = null;
  let exchangeCurrentJ0MaCm2: number | null = null;
  let tafelRSquared: number | null = null;
  let tafelFitCount = 0;
  let tafelFitLine: Point2D[] = [];
  let tafelError: string | undefined;

  if (tafelLogJMin >= tafelLogJMax) {
    tafelError = 'Tafel fit window minimum log₁₀(|j|) must be less than maximum.';
  } else {
    const fitWindow = tafelPoints.filter(
      (p) => p.x >= tafelLogJMin && p.x <= tafelLogJMax
    );
    tafelFitCount = fitWindow.length;
    const ols = ordinaryLeastSquares(fitWindow);
    if (!ols.valid) {
      tafelError =
        ols.error || 'Not enough valid points in Tafel log₁₀(|j|) window.';
    } else if (ols.slope <= 1e-6) {
      tafelError =
        'Tafel slope is non-positive in selected window. Shift window into kinetic region.';
    } else {
      tafelSlopeMvDec = ols.slope;
      tafelRSquared = ols.rSquared;
      const logJ0 = -ols.intercept / ols.slope;
      if (Number.isFinite(logJ0) && logJ0 >= -25 && logJ0 <= 6) {
        exchangeCurrentJ0MaCm2 = Math.pow(10, logJ0);
      }
      const xStart = fitWindow[0].x;
      const xEnd = fitWindow[fitWindow.length - 1].x;
      tafelFitLine = [
        { x: xStart, y: ols.slope * xStart + ols.intercept },
        { x: xEnd, y: ols.slope * xEnd + ols.intercept },
      ];
    }
  }

  return {
    valid: true,
    processed,
    uncompensatedCurve,
    compensatedCurve,
    eta10Mv,
    eta50Mv,
    tafelPoints,
    tafelSlopeMvDec,
    exchangeCurrentJ0MaCm2,
    tafelRSquared,
    tafelFitCount,
    tafelFitLine,
    tafelError,
  };
}
