import { ordinaryLeastSquares, type Point2D } from './regression';

export const AVOGADRO = 6.02214076e23;
export const STP_MOLAR_VOLUME_CM3 = 22414;
export const N2_LIQUID_CONVERSION_FACTOR = 0.0015468;
export const HARKINS_JURA_AREA_FACTOR = 1.547;
export const MICROPORE_VOLUME_DETECTION_LIMIT = 0.002; // cm^3/g below which t-plot micropore area is negligible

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
  vmInWindow: boolean;
  pVmAgreement: boolean;
  pAtVmObs: number | null;
  pAtVmCalc: number | null;
  pVmErrorPct: number | null;
  passedCriteriaCount: number; // out of 4 ISO-9277 criteria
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
  avgPoreDiameterNm: number | null; // 4000 * V_total / S_BET
  fitLine: Point2D[];
  rouquerol: RouquerolChecks;
}

export interface SplitIsothermResult {
  adsorption: Point2D[];
  desorption: Point2D[];
  hasDesorption: boolean;
}

export interface IupacClassification {
  typeLabel: string;
  hysteresisLabel: string | null;
  badge: string;
  rationale: string;
}

export interface TPlotPoint {
  pRel: number;
  tNm: number;
  volumeStp: number;
}

export interface TPlotResult {
  valid: boolean;
  error?: string;
  points: TPlotPoint[];
  fitCount: number;
  slope: number | null;
  intercept: number | null;
  rSquared: number | null;
  rawExternalAreaM2g: number | null;
  externalAreaM2g: number | null;
  microporeVolumeCm3g: number | null;
  microporeAreaM2g: number | null;
  isMicroporeNegligible: boolean;
  fitLine: Point2D[];
}

export type BjhBranch = 'desorption' | 'adsorption';
export type BjhYAxisMode = 'dVdLogD' | 'dVdD';

export interface BjhBinPoint {
  diameterNm: number;
  kelvinRadiusNm: number;
  thicknessNm: number;
  deltaVpCm3g: number;
  dVdD: number; // cm^3 g^-1 nm^-1
  dVdLogD: number; // cm^3 g^-1
  cumulativeVolumeCm3g: number;
}

export interface BjhResult {
  valid: boolean;
  error?: string;
  branchUsed: BjhBranch;
  points: BjhBinPoint[];
  peakDiameterNm: number | null;
  cumulativeVolumeCm3g: number | null;
  avgPoreDiameterNm: number | null;
}

export interface RouquerolWindowSearchResult {
  found: boolean;
  allFourPassed: boolean;
  pMin: number;
  pMax: number;
  rSquared: number | null;
  passedCriteriaCount: number;
}

/**
 * Split a single combined isotherm file (ascending adsorption followed by descending desorption)
 * into clean adsorption (ascending P/P0) and desorption (descending P/P0) branches.
 */
export function splitIsothermBranches(rawPoints: Point2D[]): SplitIsothermResult {
  const clean = rawPoints.filter(
    (p) => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1.05
  );
  if (clean.length < 4) {
    return {
      adsorption: [...clean].sort((a, b) => a.x - b.x),
      desorption: [],
      hasDesorption: false,
    };
  }

  let peakIdx = 0;
  for (let i = 1; i < clean.length; i++) {
    if (clean[i].x >= clean[peakIdx].x) {
      peakIdx = i;
    }
  }

  const tail = clean.slice(peakIdx + 1);
  if (tail.length >= 3) {
    let descendingSteps = 0;
    for (let i = 1; i < tail.length; i++) {
      if (tail[i].x < tail[i - 1].x) descendingSteps++;
    }
    const minTailX = Math.min(...tail.map((p) => p.x));
    const dropSpan = clean[peakIdx].x - minTailX;
    if (dropSpan > 0.05 && descendingSteps >= Math.floor((tail.length - 1) * 0.6)) {
      const adsorption = clean.slice(0, peakIdx + 1).sort((a, b) => a.x - b.x);
      const desorption = [clean[peakIdx], ...tail].sort((a, b) => b.x - a.x);
      return { adsorption, desorption, hasDesorption: true };
    }
  }

  return {
    adsorption: [...clean].sort((a, b) => a.x - b.x),
    desorption: [],
    hasDesorption: false,
  };
}

function interpolatePRelAtVolume(sortedPts: Point2D[], targetV: number): number | null {
  if (sortedPts.length < 2 || !Number.isFinite(targetV)) return null;
  for (let i = 1; i < sortedPts.length; i++) {
    const p0 = sortedPts[i - 1];
    const p1 = sortedPts[i];
    if ((p0.y <= targetV && p1.y >= targetV) || (p0.y >= targetV && p1.y <= targetV)) {
      const dy = p1.y - p0.y;
      if (Math.abs(dy) < 1e-12) return p0.x;
      const frac = (targetV - p0.y) / dy;
      return p0.x + frac * (p1.x - p0.x);
    }
  }
  return null;
}

function interpolateVolumeAtPRel(sortedAsc: Point2D[], targetP: number): number | null {
  if (sortedAsc.length < 2) return null;
  if (targetP <= sortedAsc[0].x) return sortedAsc[0].y;
  if (targetP >= sortedAsc[sortedAsc.length - 1].x) return sortedAsc[sortedAsc.length - 1].y;
  for (let i = 1; i < sortedAsc.length; i++) {
    const p0 = sortedAsc[i - 1];
    const p1 = sortedAsc[i];
    if (targetP >= p0.x && targetP <= p1.x) {
      const dx = p1.x - p0.x;
      if (Math.abs(dx) < 1e-12) return p0.y;
      return p0.y + ((targetP - p0.x) / dx) * (p1.y - p0.y);
    }
  }
  return null;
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
    vmInWindow: false,
    pVmAgreement: false,
    pAtVmObs: null,
    pAtVmCalc: null,
    pVmErrorPct: null,
    passedCriteriaCount: 0,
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

  // Build BET transform points for valid (0 < P/P0 < 0.999999, V > 0)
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

  const invalidResult = (error: string, fitPts: BetTransformPoint[] = []): BetAnalysisResult => ({
    valid: false,
    error,
    transformPoints,
    fitPoints: fitPts,
    slope: null,
    intercept: null,
    rSquared: null,
    monolayerVm: null,
    betConstantC: null,
    surfaceAreaM2g: null,
    totalPoreVolumeCm3g,
    poreVolumeRefPRel,
    avgPoreDiameterNm: null,
    fitLine: [],
    rouquerol: emptyRouquerol,
  });

  if (pMin >= pMax) {
    return invalidResult('BET range minimum (P/P₀ min) must be less than maximum (P/P₀ max).');
  }

  if (!Number.isFinite(crossSectionNm2) || crossSectionNm2 <= 0) {
    return invalidResult('N₂ molecular cross-sectional area (σ) must be a positive number.');
  }

  const fitPoints = transformPoints.filter((p) => p.pRel >= pMin && p.pRel <= pMax);

  const ols = ordinaryLeastSquares(fitPoints.map((p) => ({ x: p.pRel, y: p.betY })));
  if (!ols.valid) {
    return invalidResult(
      ols.error || 'Select at least 2 valid points in the BET linear region.',
      fitPoints
    );
  }

  const s = ols.slope;
  const iVal = ols.intercept;
  const denomVm = s + iVal;
  const monolayerVm = Number.isFinite(denomVm) && denomVm > 1e-12 ? 1 / denomVm : null;
  const betConstantC =
    Number.isFinite(iVal) && Math.abs(iVal) > 1e-12 ? 1 + s / iVal : null;
  const surfaceAreaM2g =
    monolayerVm !== null
      ? (monolayerVm * AVOGADRO * crossSectionNm2) / (STP_MOLAR_VOLUME_CM3 * 1e18)
      : null;

  const avgPoreDiameterNm =
    totalPoreVolumeCm3g !== null && surfaceAreaM2g !== null && surfaceAreaM2g > 1e-6
      ? (4000 * totalPoreVolumeCm3g) / surfaceAreaM2g
      : null;

  // 4 ISO-9277 / Rouquerol consistency criteria:
  // 1. C > 0
  const positiveC = betConstantC !== null && betConstantC > 0;
  // 2. V * (1 - P/P0) increases monotonically across the selected window
  let monotonicRouquerol = fitPoints.length >= 2;
  for (let k = 1; k < fitPoints.length; k++) {
    if (fitPoints[k].rouquerolY + 1e-6 < fitPoints[k - 1].rouquerolY) {
      monotonicRouquerol = false;
      break;
    }
  }
  // 3. (P/P0)_Vm lies inside [pMin, pMax]
  const pAtVmObs = monolayerVm !== null ? interpolatePRelAtVolume(sorted, monolayerVm) : null;
  const vmInWindow =
    pAtVmObs !== null && pAtVmObs >= pMin - 1e-4 && pAtVmObs <= pMax + 1e-4;

  // 4. Theoretical 1 / (sqrt(C) + 1) agrees with (P/P0)_Vm within 10%
  const pAtVmCalc =
    positiveC && betConstantC !== null ? 1 / (Math.sqrt(betConstantC) + 1) : null;
  const pVmErrorPct =
    pAtVmObs !== null && pAtVmCalc !== null && pAtVmObs > 1e-6
      ? (Math.abs(pAtVmCalc - pAtVmObs) / pAtVmObs) * 100
      : null;
  const pVmAgreement = pVmErrorPct !== null && pVmErrorPct <= 10.0;

  const highR2 = ols.rSquared >= 0.995;

  const passedCriteriaCount =
    (positiveC ? 1 : 0) +
    (monotonicRouquerol ? 1 : 0) +
    (vmInWindow ? 1 : 0) +
    (pVmAgreement ? 1 : 0);

  let status: RouquerolStatus = 'fail';
  let summary = '';
  if (passedCriteriaCount === 4 && highR2) {
    status = 'pass';
    summary = 'All 4 ISO-9277 / Rouquerol criteria satisfied (R² ≥ 0.995).';
  } else if (positiveC && passedCriteriaCount >= 3) {
    status = 'warn';
    if (!monotonicRouquerol) {
      summary = 'V·(1 − P/P₀) decreases within range; lower P/P₀ upper bound.';
    } else if (!vmInWindow) {
      summary = '(P/P₀)_Vm falls outside the selected linear window.';
    } else if (!pVmAgreement) {
      summary = '1/(√C + 1) deviates >10% from (P/P₀)_Vm; refine P/P₀ range.';
    } else {
      summary = 'Marginal linearity (R² < 0.995); narrow the P/P₀ window.';
    }
  } else {
    status = 'fail';
    summary = !positiveC
      ? 'Unphysical BET constant (C ≤ 0); shift linear range to lower P/P₀.'
      : `Passes ${passedCriteriaCount}/4 ISO-9277 criteria; run Auto-Find Rouquerol Window.`;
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
    avgPoreDiameterNm,
    fitLine,
    rouquerol: {
      status,
      positiveC,
      highR2,
      monotonicRouquerol,
      vmInWindow,
      pVmAgreement,
      pAtVmObs,
      pAtVmCalc,
      pVmErrorPct,
      passedCriteriaCount,
      summary,
    },
  };
}

/**
 * Search all contiguous adsorption windows (>= 4 points) within 0.01 <= P/P0 <= 0.35
 * to find the highest-R^2 window satisfying all 4 ISO-9277 / Rouquerol criteria.
 */
export function findOptimalRouquerolWindow(
  adsorptionPoints: Point2D[],
  crossSectionNm2 = 0.162
): RouquerolWindowSearchResult {
  const candidates = [...adsorptionPoints]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0.008 && p.x <= 0.355 && p.y > 0)
    .sort((a, b) => a.x - b.x);

  if (candidates.length < 4) {
    return {
      found: false,
      allFourPassed: false,
      pMin: 0.05,
      pMax: 0.3,
      rSquared: null,
      passedCriteriaCount: 0,
    };
  }

  let bestAll4: { pMin: number; pMax: number; r2: number; score: number } | null = null;
  let bestFallback: { pMin: number; pMax: number; r2: number; passed: number } | null = null;

  for (let i = 0; i <= candidates.length - 4; i++) {
    for (let j = i + 3; j < candidates.length; j++) {
      const pMin = candidates[i].x;
      const pMax = candidates[j].x;
      if (pMin < 0.01 - 1e-4 || pMax > 0.35 + 1e-4) continue;
      const res = analyzeBetIsotherm(adsorptionPoints, pMin, pMax, crossSectionNm2);
      if (!res.valid || res.rSquared === null) continue;

      const passed = res.rouquerol.passedCriteriaCount;
      const count = j - i + 1;

      if (passed === 4) {
        // Primary criterion: highest R^2; tiny preference for 5-9 pts when R^2 is practically tied
        const pointTieBreak = Math.min(count, 9) * 1e-5;
        const score = res.rSquared + pointTieBreak;
        if (!bestAll4 || score > bestAll4.score) {
          bestAll4 = { pMin, pMax, r2: res.rSquared, score };
        }
      } else {
        if (
          !bestFallback ||
          passed > bestFallback.passed ||
          (passed === bestFallback.passed && res.rSquared > bestFallback.r2)
        ) {
          bestFallback = { pMin, pMax, r2: res.rSquared, passed };
        }
      }
    }
  }

  if (bestAll4) {
    return {
      found: true,
      allFourPassed: true,
      pMin: Number(bestAll4.pMin.toFixed(3)),
      pMax: Number(bestAll4.pMax.toFixed(3)),
      rSquared: bestAll4.r2,
      passedCriteriaCount: 4,
    };
  }

  if (bestFallback) {
    return {
      found: true,
      allFourPassed: false,
      pMin: Number(bestFallback.pMin.toFixed(3)),
      pMax: Number(bestFallback.pMax.toFixed(3)),
      rSquared: bestFallback.r2,
      passedCriteriaCount: bestFallback.passed,
    };
  }

  return {
    found: false,
    allFourPassed: false,
    pMin: 0.05,
    pMax: 0.3,
    rSquared: null,
    passedCriteriaCount: 0,
  };
}

interface BranchSlopeProfile {
  maxSlope: number;
  peakP: number;
  distinctStepPeaks: number;
}

function measureBranchSlopeProfile(
  sortedAsc: Point2D[],
  pStart: number,
  pEnd: number,
  step = 0.02
): BranchSlopeProfile {
  if (sortedAsc.length < 4) {
    return { maxSlope: 0, peakP: 0.5, distinctStepPeaks: 0 };
  }
  const samples: Array<{ p: number; slope: number }> = [];
  for (let p = pStart; p <= pEnd + 1e-6; p += step) {
    const vLo = interpolateVolumeAtPRel(sortedAsc, Math.max(0.005, p - step));
    const vHi = interpolateVolumeAtPRel(sortedAsc, Math.min(0.99, p + step));
    if (vLo !== null && vHi !== null) {
      const slope = Math.max(0, (vHi - vLo) / (2 * step));
      samples.push({ p, slope });
    }
  }
  if (samples.length === 0) {
    return { maxSlope: 0, peakP: 0.5, distinctStepPeaks: 0 };
  }
  let maxSlope = 0;
  let peakP = samples[0].p;
  for (const s of samples) {
    if (s.slope > maxSlope) {
      maxSlope = s.slope;
      peakP = s.p;
    }
  }
  // Count clearly separated slope peaks (>= 35% of maxSlope, separated by valley <= 55% of peak)
  const peaks: Array<{ p: number; slope: number }> = [];
  for (let i = 1; i < samples.length - 1; i++) {
    const prev = samples[i - 1].slope;
    const curr = samples[i].slope;
    const next = samples[i + 1].slope;
    if (curr >= prev && curr >= next && curr >= maxSlope * 0.35 && maxSlope > 1e-6) {
      if (peaks.length === 0) {
        peaks.push(samples[i]);
      } else {
        const last = peaks[peaks.length - 1];
        if (samples[i].p - last.p >= 0.1) {
          const valley = samples
            .filter((s) => s.p > last.p && s.p < samples[i].p)
            .reduce((mn, s) => Math.min(mn, s.slope), Infinity);
          if (valley <= Math.min(last.slope, curr) * 0.55) {
            peaks.push(samples[i]);
          } else if (curr > last.slope) {
            peaks[peaks.length - 1] = samples[i];
          }
        } else if (curr > last.slope) {
          peaks[peaks.length - 1] = samples[i];
        }
      }
    }
  }
  return { maxSlope, peakP, distinctStepPeaks: peaks.length };
}

/**
 * Strict IUPAC 2015 physisorption isotherm & hysteresis loop classifier
 * (Thommes et al., Pure Appl. Chem. 2015, 87(9-10): 1051-1069).
 */
export function classifyIupacIsotherm(
  adsorptionPoints: Point2D[],
  desorptionPoints: Point2D[],
  betConstantC: number | null
): IupacClassification {
  const ads = [...adsorptionPoints]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  const desAsc = [...desorptionPoints]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);

  if (ads.length < 5) {
    return {
      typeLabel: 'Unclassified',
      hysteresisLabel: null,
      badge: 'Insufficient Points',
      rationale: 'Load a full N₂ isotherm across P/P₀ = 0.01–0.99 for IUPAC 2015 classification.',
    };
  }

  const vMax = Math.max(...ads.map((p) => p.y), 1e-6);
  const v005 = interpolateVolumeAtPRel(ads, 0.05) ?? 0;
  const v020 = interpolateVolumeAtPRel(ads, 0.2) ?? 0;
  const v045 = interpolateVolumeAtPRel(ads, 0.45) ?? 0;
  const v082 = interpolateVolumeAtPRel(ads, 0.82) ?? 0;
  const v096 = interpolateVolumeAtPRel(ads, 0.96) ?? vMax;

  const lowUptakeRatio = v005 / Math.max(1e-6, v096);
  const broadMicroStep = (v020 - v005) / Math.max(1e-6, v096);
  const midStepRatio = (v082 - v045) / Math.max(1e-6, v096);
  const highTailRatio = (v096 - v082) / Math.max(1e-6, v096);

  // Measure hysteresis loop height, location, and closure point
  let maxLoopDiff = 0;
  let maxLoopP = 0.5;
  let closureP = 0.99;
  if (desAsc.length >= 4) {
    for (let p = 0.40; p <= 0.95; p += 0.02) {
      const va = interpolateVolumeAtPRel(ads, p);
      const vd = interpolateVolumeAtPRel(desAsc, p);
      if (va !== null && vd !== null) {
        const diff = vd - va;
        if (diff > maxLoopDiff) {
          maxLoopDiff = diff;
          maxLoopP = p;
        }
        if (diff > vMax * 0.025 && p < closureP) {
          closureP = p;
        }
      }
    }
  }
  const loopRelHeight = maxLoopDiff / vMax;

  const adsMesoSlope = measureBranchSlopeProfile(ads, 0.40, 0.92);
  const desMesoSlope =
    desAsc.length >= 4
      ? measureBranchSlopeProfile(desAsc, 0.40, 0.92)
      : { maxSlope: 0, peakP: 0.5, distinctStepPeaks: 0 };

  const classifyMesoporeHysteresis = (): string => {
    if (loopRelHeight < 0.05 || desAsc.length < 4) return 'Reversible (no hysteresis)';
    if (desMesoSlope.distinctStepPeaks >= 2 && midStepRatio >= 0.25) return 'H5';
    if (highTailRatio >= 0.24 && maxLoopP >= 0.75) return 'H3';
    const slopeRatio = desMesoSlope.maxSlope / Math.max(1e-6, adsMesoSlope.maxSlope);
    const adsNormSlope = adsMesoSlope.maxSlope / vMax;
    if (slopeRatio >= 2.05) return 'H2(a)';
    if (adsNormSlope >= 1.4 && slopeRatio <= 1.85 && maxLoopP >= 0.50 && maxLoopP <= 0.84) {
      return 'H1';
    }
    if (maxLoopP >= 0.45 && maxLoopP <= 0.86) return 'H2(b)';
    return 'H3';
  };

  // 1. Type I(a) / Type I(b) Microporous (IUPAC 2015)
  if (lowUptakeRatio >= 0.36 && midStepRatio < 0.22) {
    const typeLabel = broadMicroStep < 0.12 ? 'Type I(a)' : 'Type I(b)';
    const hyst = loopRelHeight >= 0.025 ? 'H4' : 'Reversible (no hysteresis)';
    const badge =
      hyst === 'H4' ? `${typeLabel} · H4 Microporous` : `${typeLabel} · Reversible Microporous`;
    return {
      typeLabel,
      hysteresisLabel: hyst,
      badge,
      rationale:
        typeLabel === 'Type I(a)'
          ? `Steep low-pressure uptake (${(lowUptakeRatio * 100).toFixed(0)}% by P/P₀ = 0.05) indicates narrow micropores (< 1 nm)${hyst === 'H4' ? ' with slit-like H4 hysteresis' : ''}.`
          : `Extended low-to-mid micropore filling knee up to P/P₀ ≈ 0.20 indicates wider micropores / narrow mesopores (Type I(b))${hyst === 'H4' ? ' with H4 hysteresis' : ''}.`,
    };
  }

  // 2. Type V Weak-Affinity Mesoporous (C < 20 with capillary step / hysteresis)
  if (betConstantC !== null && betConstantC < 20 && (midStepRatio >= 0.25 || loopRelHeight >= 0.06)) {
    const hyst = classifyMesoporeHysteresis();
    return {
      typeLabel: 'Type V',
      hysteresisLabel: hyst,
      badge: hyst === 'Reversible (no hysteresis)' ? 'Type V · Reversible' : `Type V · ${hyst}`,
      rationale: `Low BET constant C (${betConstantC.toFixed(1)}) with capillary condensation step indicates weak adsorbate–adsorbent affinity in mesopores (IUPAC Type V).`,
    };
  }

  // 3. Type IV(a) (hysteretic) & Type IV(b) (reversible) Mesoporous
  if (midStepRatio >= 0.28) {
    if (loopRelHeight >= 0.05 && desAsc.length >= 4) {
      const hyst = classifyMesoporeHysteresis();
      return {
        typeLabel: 'Type IV(a)',
        hysteresisLabel: hyst,
        badge: `Type IV(a) · ${hyst} Mesoporous`,
        rationale: `Capillary condensation step (${(midStepRatio * 100).toFixed(0)}% uptake across P/P₀ = 0.45–0.82) with ${hyst} hysteresis closing near P/P₀ ≈ ${closureP.toFixed(2)} (IUPAC 2015 Type IV(a)).`,
      };
    }
    return {
      typeLabel: 'Type IV(b)',
      hysteresisLabel: 'Reversible (no hysteresis)',
      badge: 'Type IV(b) · Reversible Mesoporous',
      rationale: `Reversible capillary condensation step (${(midStepRatio * 100).toFixed(0)}% uptake) without significant hysteresis indicates narrow mesopores (< ~4 nm) or conical/dead-end pores (IUPAC 2015 Type IV(b)).`,
    };
  }

  // 4. Type VI Stepped Layer-by-Layer Adsorption on Uniform Nonporous Surface
  const fullAdsProfile = measureBranchSlopeProfile(ads, 0.06, 0.90, 0.025);
  if (
    fullAdsProfile.distinctStepPeaks >= 2 &&
    loopRelHeight < 0.04 &&
    (betConstantC === null || betConstantC >= 20)
  ) {
    return {
      typeLabel: 'Type VI',
      hysteresisLabel: 'Reversible (no hysteresis)',
      badge: 'Type VI · Stepped Layer-by-Layer',
      rationale: `Multiple discrete adsorption steps (${fullAdsProfile.distinctStepPeaks} inflections) without hysteresis indicate layer-by-layer adsorption on a uniform nonporous surface (IUPAC Type VI).`,
    };
  }

  // 5. Type II Non-porous / Macroporous / Interparticle Aggregates
  if (betConstantC === null || betConstantC >= 20) {
    if (highTailRatio >= 0.35 && maxLoopP >= 0.78 && loopRelHeight >= 0.08) {
      return {
        typeLabel: 'Type II',
        hysteresisLabel: 'H3',
        badge: 'Type II · H3 Interparticle',
        rationale: `Strong monolayer knee (C ≈ ${betConstantC ? betConstantC.toFixed(0) : '—'}) with unrestricted asymptotic uptake and H3 hysteresis from non-rigid interparticle aggregates (IUPAC 2015 Type II).`,
      };
    }
    const hyst = loopRelHeight >= 0.02 ? 'H3' : 'Reversible (no hysteresis)';
    return {
      typeLabel: 'Type II',
      hysteresisLabel: hyst,
      badge: hyst === 'H3' ? 'Type II · H3 Non-porous / Slit' : 'Type II · Reversible Non-porous',
      rationale: `Classic monolayer–multilayer knee with steep high-P/P₀ uptake${hyst === 'H3' ? ' and narrow H3 slit-pore hysteresis' : ' and reversible desorption'}.`,
    };
  }

  // 6. Type III Weak Affinity Non-porous
  const hyst = loopRelHeight >= 0.04 ? 'H3' : 'Reversible (no hysteresis)';
  return {
    typeLabel: 'Type III',
    hysteresisLabel: hyst,
    badge: hyst === 'H3' ? 'Type III · H3 Weak Affinity' : 'Type III · Reversible Weak Affinity',
    rationale: 'Low BET constant C (< 20) without saturation plateau indicates weak adsorbate–adsorbent interactions (IUPAC Type III).',
  };
}

/**
 * Harkins-Jura statistical thickness of adsorbed N2 layer at 77 K (in nm).
 * t (nm) = 0.1 * sqrt(13.99 / (0.034 - log10(P/P0)))
 */
export function harkinsJuraThicknessNm(pRel: number): number | null {
  if (!Number.isFinite(pRel) || pRel <= 1e-5 || pRel >= 0.995) return null;
  const denom = 0.034 - Math.log10(pRel);
  if (denom <= 1e-6) return null;
  return 0.1 * Math.sqrt(13.99 / denom);
}

/**
 * Harkins-Jura t-Plot analysis separating External Surface Area (S_ext) and Micropore Volume (V_micro).
 */
export function analyzeTPlot(
  adsorptionPoints: Point2D[],
  tMinNm = 0.35,
  tMaxNm = 0.55,
  betAreaM2g: number | null = null
): TPlotResult {
  const sorted = [...adsorptionPoints]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x > 0.005 && p.x < 0.96)
    .sort((a, b) => a.x - b.x);

  const points: TPlotPoint[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const tNm = harkinsJuraThicknessNm(sorted[i].x);
    if (tNm !== null && Number.isFinite(tNm)) {
      points.push({ pRel: sorted[i].x, tNm, volumeStp: sorted[i].y });
    }
  }

  if (points.length < 3 || tMinNm >= tMaxNm) {
    return {
      valid: false,
      error: 'Select a valid statistical thickness window (t min < t max) for t-Plot regression.',
      points,
      fitCount: 0,
      slope: null,
      intercept: null,
      rSquared: null,
      rawExternalAreaM2g: null,
      externalAreaM2g: null,
      microporeVolumeCm3g: null,
      microporeAreaM2g: null,
      isMicroporeNegligible: false,
      fitLine: [],
    };
  }

  const fitPts = points
    .filter((p) => p.tNm >= tMinNm && p.tNm <= tMaxNm)
    .map((p) => ({ x: p.tNm, y: p.volumeStp }));

  const ols = ordinaryLeastSquares(fitPts);
  if (!ols.valid || ols.slope < 0) {
    return {
      valid: false,
      error:
        ols.valid && ols.slope < 0
          ? 't-Plot slope is negative; adjust thickness window.'
          : ols.error || 'Need at least 2 points inside the t-Plot window.',
      points,
      fitCount: fitPts.length,
      slope: ols.valid ? ols.slope : null,
      intercept: ols.valid ? ols.intercept : null,
      rSquared: ols.valid ? ols.rSquared : null,
      rawExternalAreaM2g: null,
      externalAreaM2g: null,
      microporeVolumeCm3g: null,
      microporeAreaM2g: null,
      isMicroporeNegligible: false,
      fitLine: [],
    };
  }

  const rawExternalAreaM2g = Math.max(0, HARKINS_JURA_AREA_FACTOR * ols.slope);
  const microporeVolumeCm3g = Math.max(0, ols.intercept) * 0.001547;
  const isMicroporeNegligible = microporeVolumeCm3g < MICROPORE_VOLUME_DETECTION_LIMIT;

  // When V_micro is below the Harkins-Jura detection limit (< 0.002 cm^3/g), any residual
  // S_BET - S_ext difference is regression/model noise rather than physical micropore area.
  const externalAreaM2g =
    isMicroporeNegligible && betAreaM2g !== null
      ? Math.min(betAreaM2g, rawExternalAreaM2g)
      : rawExternalAreaM2g;
  const microporeAreaM2g =
    betAreaM2g !== null
      ? isMicroporeNegligible
        ? 0
        : Math.max(0, betAreaM2g - externalAreaM2g)
      : null;

  const tEnd = Math.min(
    points[points.length - 1].tNm,
    tMaxNm + (tMaxNm - tMinNm) * 0.25
  );
  const fitLine: Point2D[] = [
    { x: 0, y: ols.intercept },
    { x: tEnd, y: ols.slope * tEnd + ols.intercept },
  ];

  return {
    valid: true,
    points,
    fitCount: ols.n,
    slope: ols.slope,
    intercept: ols.intercept,
    rSquared: ols.rSquared,
    rawExternalAreaM2g,
    externalAreaM2g,
    microporeVolumeCm3g,
    microporeAreaM2g,
    isMicroporeNegligible,
    fitLine,
  };
}

/**
 * N2 Kelvin radius at 77 K (in nm): r_K = 0.415 / (-log10(P/P0))
 */
export function kelvinRadiusNm(pRel: number): number | null {
  if (!Number.isFinite(pRel) || pRel <= 1e-4 || pRel >= 0.996) return null;
  const negLog = -Math.log10(pRel);
  if (negLog <= 1e-6) return null;
  return 0.415 / negLog;
}

/**
 * Pure client-side Barrett-Joyner-Halenda (BJH) mesopore size distribution (2–50 nm)
 * using N2 Kelvin radius, Harkins-Jura thickness, liquid factor 0.001547, and cumulative
 * core-emptying film-thinning correction from high P/P0 downward.
 */
export function computeBjhDistribution(
  adsorptionPoints: Point2D[],
  desorptionPoints: Point2D[],
  preferredBranch: BjhBranch = 'desorption',
  betAreaM2g: number | null = null,
  totalPoreVolumeCm3g: number | null = null
): BjhResult {
  const avgPoreDiameterNm =
    totalPoreVolumeCm3g !== null && betAreaM2g !== null && betAreaM2g > 1e-6
      ? (4000 * totalPoreVolumeCm3g) / betAreaM2g
      : null;

  const hasDes = desorptionPoints.length >= 6;
  const branchUsed: BjhBranch =
    preferredBranch === 'desorption' && hasDes ? 'desorption' : 'adsorption';
  const rawBranch = branchUsed === 'desorption' ? desorptionPoints : adsorptionPoints;

  // Sort descending from high P/P0 downward, keeping valid mesopore-relevant pressures
  const sortedDesc = [...rawBranch]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0.15 && p.x <= 0.992)
    .sort((a, b) => b.x - a.x);

  // Deduplicate nearly identical P/P0 values
  const branch: Point2D[] = [];
  for (let i = 0; i < sortedDesc.length; i++) {
    if (branch.length === 0 || branch[branch.length - 1].x - sortedDesc[i].x >= 0.004) {
      branch.push(sortedDesc[i]);
    }
  }

  if (branch.length < 4) {
    return {
      valid: false,
      error: 'Insufficient high-pressure isotherm points (P/P₀ = 0.15–0.99) for BJH mesopore analysis.',
      branchUsed,
      points: [],
      peakDiameterNm: null,
      cumulativeVolumeCm3g: null,
      avgPoreDiameterNm,
    };
  }

  // Track previously emptied cylindrical pore groups for exact BJH film-thinning correction
  const emptiedPores: Array<{ rpNm: number; areaM2g: number }> = [];
  const rawBins: BjhBinPoint[] = [];

  for (let i = 1; i < branch.length; i++) {
    const pHigh = branch[i - 1].x;
    const pLow = branch[i].x;
    const vHigh = branch[i - 1].y;
    const vLow = branch[i].y;

    const rKHigh = kelvinRadiusNm(pHigh);
    const rKLow = kelvinRadiusNm(pLow);
    const tHigh = harkinsJuraThicknessNm(pHigh);
    const tLow = harkinsJuraThicknessNm(pLow);

    if (rKHigh === null || rKLow === null || tHigh === null || tLow === null) continue;

    const rpHigh = rKHigh + tHigh;
    const rpLow = rKLow + tLow;
    const dHigh = 2 * rpHigh;
    const dLow = 2 * rpLow;
    const deltaD = dHigh - dLow;
    const deltaLogD = Math.log10(dHigh) - Math.log10(dLow);

    if (deltaD <= 1e-5 || deltaLogD <= 1e-6) continue;

    const rKMean = 0.5 * (rKHigh + rKLow);
    const tMean = 0.5 * (tHigh + tLow);
    const rpMean = 0.5 * (rpHigh + rpLow);
    const dMean = 2 * rpMean;
    const deltaT = Math.max(0, tHigh - tLow);

    // Step liquid volume change (cm^3/g) from STP volume difference
    const deltaVLiq = (vHigh - vLow) * 0.001547;

    // Film-thinning volume from previously emptied pores: dV_film (cm^3/g) = 0.001 * dt (nm) * sum(c_j * S_j (m^2/g))
    let effWallAreaM2g = 0;
    for (let j = 0; j < emptiedPores.length; j++) {
      const ep = emptiedPores[j];
      const cFactor = Math.max(0, (ep.rpNm - tMean) / ep.rpNm);
      effWallAreaM2g += ep.areaM2g * cFactor;
    }
    const vThin = 0.001 * deltaT * effWallAreaM2g;

    // Cylindrical core multiplier R_i = (r_p_avg / (r_k_avg + dt / 2))^2
    const denomR = Math.max(0.1, rKMean + 0.5 * deltaT);
    const qFactor = Math.pow(rpMean / denomR, 2);
    const deltaVp = Math.max(0, qFactor * (deltaVLiq - vThin));

    if (deltaVp > 0) {
      const deltaApM2g = (2000 * deltaVp) / rpMean;
      emptiedPores.push({ rpNm: rpMean, areaM2g: deltaApM2g });
    }

    if (dMean >= 1.8 && dMean <= 55) {
      rawBins.push({
        diameterNm: dMean,
        kelvinRadiusNm: rKMean,
        thicknessNm: tMean,
        deltaVpCm3g: deltaVp,
        dVdD: deltaVp / deltaD,
        dVdLogD: deltaVp / deltaLogD,
        cumulativeVolumeCm3g: 0,
      });
    }
  }

  // Sort ascending by pore diameter (2 to 50 nm) and accumulate BJH volume
  const mesoBins = rawBins
    .filter((b) => b.diameterNm >= 2.0 && b.diameterNm <= 50.0)
    .sort((a, b) => a.diameterNm - b.diameterNm);

  let cumVol = 0;
  let peakDiameterNm: number | null = null;
  let maxDistVal = -1;

  for (let i = 0; i < mesoBins.length; i++) {
    cumVol += mesoBins[i].deltaVpCm3g;
    mesoBins[i].cumulativeVolumeCm3g = cumVol;
    if (mesoBins[i].dVdLogD > maxDistVal) {
      maxDistVal = mesoBins[i].dVdLogD;
      peakDiameterNm = mesoBins[i].diameterNm;
    }
  }

  return {
    valid: mesoBins.length >= 2,
    error:
      mesoBins.length < 2
        ? 'No mesopore data points fell in the 2–50 nm BJH diameter range.'
        : undefined,
    branchUsed,
    points: mesoBins,
    peakDiameterNm: maxDistVal > 1e-6 ? peakDiameterNm : null,
    cumulativeVolumeCm3g: mesoBins.length >= 2 ? cumVol : null,
    avgPoreDiameterNm,
  };
}
