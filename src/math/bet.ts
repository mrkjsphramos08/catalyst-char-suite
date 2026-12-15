import { ordinaryLeastSquares, type Point2D } from './regression';

export const AVOGADRO = 6.02214076e23;
export const STP_MOLAR_VOLUME_CM3 = 22414;
export const N2_LIQUID_CONVERSION_FACTOR = 0.0015468;

export interface BetTransformPoint {
  pRel: number; // P/P0
  volumeStp: number; // cm^3/g STP
  betY: number; // 1 / [V * (P0/P - 1)]
  rouquerolY: number; // V * (1 - P/P0)
}

export type RouquerolStatus = 'pass' | 'warn' | 'fail';

export interface RouquerolChecks {
  status: RouquerolStatus;
  positiveC: boolean;
  highR2: boolean;
  monotonicRouquerol: boolean;
  summary: string;
}

export interface BetAnalysisResult {
  valid: boolean;
  error?: string;
  transformPoints: BetTransformPoint[];
  fitPoints: BetTransformPoint[];
  slope: number | null;
  intercept: number | null;
  rSquared: number | null;
  monolayerVm: number | null; // cm^3/g STP
  betConstantC: number | null;
  surfaceAreaM2g: number | null; // m^2/g
  totalPoreVolumeCm3g: number | null; // cm^3/g
  poreVolumeRefPRel: number | null;
  fitLine: Point2D[];
  rouquerol: RouquerolChecks;
}

export function analyzeBetIsotherm(
  adsorptionPoints: Point2D[],
  pMin: number,
  pMax: number,
  crossSectionNm2 = 0.162
): BetAnalysisResult {
  const emptyRouquerol: RouquerolChecks = {
    status: 'fail',
    positiveC: false,
    highR2: false,
    monotonicRouquerol: false,
    summary: 'Insufficient points for Rouquerol consistency validation.',
  };

  const sorted = [...adsorptionPoints]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);

  // Single-point total pore volume nearest P/P0 = 0.99
  let totalPoreVolumeCm3g: number | null = null;
  let poreVolumeRefPRel: number | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < sorted.length; i++) {
    const pt = sorted[i];
    if (pt.x >= 0.85 && pt.x <= 1.0 && pt.y >= 0) {
      const dist = Math.abs(pt.x - 0.99);
      if (dist < bestDist) {
        bestDist = dist;
        poreVolumeRefPRel = pt.x;
        totalPoreVolumeCm3g = pt.y * N2_LIQUID_CONVERSION_FACTOR;
      }
    }
  }

  // Build BET transform points for valid (0 < P/P0 < 0.55, V > 0)
  const transformPoints: BetTransformPoint[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const { x: pRel, y: volumeStp } = sorted[i];
    if (pRel <= 1e-6 || pRel >= 0.999999 || volumeStp <= 1e-9) continue;
    const denom = volumeStp * (1 / pRel - 1);
    if (!Number.isFinite(denom) || Math.abs(denom) <= 1e-15) continue;
    const betY = 1 / denom;
    if (!Number.isFinite(betY)) continue;
    transformPoints.push({
      pRel,
      volumeStp,
      betY,
      rouquerolY: volumeStp * (1 - pRel),
    });
  }

  if (pMin >= pMax) {
    return {
      valid: false,
      error: 'BET range minimum (P/P₀ min) must be less than maximum (P/P₀ max).',
      transformPoints,
      fitPoints: [],
      slope: null,
      intercept: null,
      rSquared: null,
      monolayerVm: null,
      betConstantC: null,
      surfaceAreaM2g: null,
      totalPoreVolumeCm3g,
      poreVolumeRefPRel,
      fitLine: [],
      rouquerol: emptyRouquerol,
    };
  }

  if (!Number.isFinite(crossSectionNm2) || crossSectionNm2 <= 0) {
    return {
      valid: false,
      error: 'N₂ molecular cross-sectional area (σ) must be a positive number.',
      transformPoints,
      fitPoints: [],
      slope: null,
      intercept: null,
      rSquared: null,
      monolayerVm: null,
      betConstantC: null,
      surfaceAreaM2g: null,
      totalPoreVolumeCm3g,
      poreVolumeRefPRel,
      fitLine: [],
      rouquerol: emptyRouquerol,
    };
  }

  const fitPoints = transformPoints.filter(
    (p) => p.pRel >= pMin && p.pRel <= pMax
  );

  const ols = ordinaryLeastSquares(
    fitPoints.map((p) => ({ x: p.pRel, y: p.betY }))
  );

  if (!ols.valid) {
    return {
      valid: false,
      error: ols.error || 'Select at least 2 valid points in the BET linear region.',
      transformPoints,
      fitPoints,
      slope: null,
      intercept: null,
      rSquared: null,
      monolayerVm: null,
      betConstantC: null,
      surfaceAreaM2g: null,
      totalPoreVolumeCm3g,
      poreVolumeRefPRel,
      fitLine: [],
      rouquerol: emptyRouquerol,
    };
  }

  const s = ols.slope;
  const iVal = ols.intercept;
  const denomVm = s + iVal;
  const monolayerVm =
    Number.isFinite(denomVm) && denomVm > 1e-12 ? 1 / denomVm : null;
  const betConstantC =
    Number.isFinite(iVal) && Math.abs(iVal) > 1e-12 ? 1 + s / iVal : null;
  const surfaceAreaM2g =
    monolayerVm !== null
      ? (monolayerVm * AVOGADRO * crossSectionNm2) / (STP_MOLAR_VOLUME_CM3 * 1e18)
      : null;

  // Rouquerol consistency checks
  const positiveC = betConstantC !== null && betConstantC > 0;
  const highR2 = ols.rSquared >= 0.995;
  let monotonicRouquerol = fitPoints.length >= 2;
  for (let k = 1; k < fitPoints.length; k++) {
    // Allow tiny floating point tolerance (1e-6)
    if (fitPoints[k].rouquerolY + 1e-6 < fitPoints[k - 1].rouquerolY) {
      monotonicRouquerol = false;
      break;
    }
  }

  const passCount =
    (positiveC ? 1 : 0) + (highR2 ? 1 : 0) + (monotonicRouquerol ? 1 : 0);

  let status: RouquerolStatus = 'fail';
  let summary = '';
  if (passCount === 3) {
    status = 'pass';
    summary = 'Consistent (C > 0, R² ≥ 0.995, monotonic V(1 − P/P₀))';
  } else if (positiveC && passCount === 2) {
    status = 'warn';
    summary = !highR2
      ? 'Marginal linearity (R² < 0.995); narrow the P/P₀ window.'
      : 'V(1 − P/P₀) decreases within range; lower P/P₀ upper bound.';
  } else {
    status = 'fail';
    summary = !positiveC
      ? 'Unphysical BET constant (C ≤ 0); adjust linear range.'
      : 'Fails multiple Rouquerol criteria; narrow P/P₀ window.';
  }

  const xStart = fitPoints[0].pRel;
  const xEnd = fitPoints[fitPoints.length - 1].pRel;
  const fitLine: Point2D[] = [
    { x: xStart, y: s * xStart + iVal },
    { x: xEnd, y: s * xEnd + iVal },
  ];

  return {
    valid: monolayerVm !== null && surfaceAreaM2g !== null,
    error:
      monolayerVm === null
        ? 'Slope + intercept ≤ 0; monolayer capacity cannot be determined in this range.'
        : undefined,
    transformPoints,
    fitPoints,
    slope: s,
    intercept: iVal,
    rSquared: ols.rSquared,
    monolayerVm,
    betConstantC,
    surfaceAreaM2g,
    totalPoreVolumeCm3g,
    poreVolumeRefPRel,
    fitLine,
    rouquerol: {
      status,
      positiveC,
      highR2,
      monotonicRouquerol,
      summary,
    },
  };
}
