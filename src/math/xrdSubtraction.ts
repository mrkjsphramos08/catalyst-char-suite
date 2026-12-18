import type { Point2D } from './regression';

export type SupportSourceMode = 'scan' | 'cif';

export interface XrdSupportPreset {
  id: string;
  name: string;
  shortName: string;
  description: string;
  points: Point2D[];
}

export interface XrdSupportSubtractionState {
  enabled: boolean;
  sourceMode: SupportSourceMode;
  presetId: string | null;
  uploadedLabel: string | null;
  uploadedPoints: Point2D[];
  cifPhaseId: string | null;
  simFwhm: number;
  simEta: number;
  scale: number;
  shiftDeg: number;
  useAnchorWindow: boolean;
  anchorMin: number;
  anchorMax: number;
  showOverlay: boolean;
  clampNegative: boolean;
}

export interface SupportFitOptions {
  anchorWindow?: [number, number] | null;
  minShift?: number;
  maxShift?: number;
  coarseStep?: number;
  precision?: number;
  negWeight?: number;
  posWeight?: number;
  irlsIterations?: number;
  clampNegative?: boolean;
}

export interface SupportSubtractionEval {
  scale: number;
  shift: number;
  residualRms: number;
  negativeFraction: number;
  diffPoints: Point2D[];
  scaledSupportPoints: Point2D[];
  hasNegativeResiduals: boolean;
  overSubtractionWarning: string | null;
}

export interface DerivedXrdSubtraction {
  active: boolean;
  ready: boolean;
  sourceMode: SupportSourceMode;
  sourceLabel: string;
  isExploratoryCif: boolean;
  scale: number;
  shiftDeg: number;
  residualRms: number;
  negativeFraction: number;
  hasNegativeResiduals: boolean;
  overSubtractionWarning: string | null;
  originalPoints: Point2D[];
  preparedSupportPoints: Point2D[];
  scaledSupportPoints: Point2D[];
  diffPoints: Point2D[];
}

export const OVER_SUBTRACTION_NEG_FRACTION_THRESHOLD = 0.15;

export function createDefaultSupportSubtractionState(): XrdSupportSubtractionState {
  return {
    enabled: false,
    sourceMode: 'scan',
    presetId: 'sio2-halo',
    uploadedLabel: null,
    uploadedPoints: [],
    cifPhaseId: null,
    simFwhm: 0.35,
    simEta: 0.5,
    scale: 1.0,
    shiftDeg: 0.0,
    useAnchorWindow: false,
    anchorMin: 18,
    anchorMax: 28,
    showOverlay: true,
    clampNegative: false,
  };
}

// ---------------------------------------------------------------------------
// Built-In Blank Support Presets (Deterministic)
// ---------------------------------------------------------------------------

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussianNoise(rng: () => number): number {
  const u1 = Math.max(1e-9, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function synthSupport(
  seed: number,
  peaks: Array<{ center: number; intensity: number; fwhm: number; eta: number }>,
  options: {
    start?: number;
    end?: number;
    step?: number;
    baseLevel?: number;
    driftSlope?: number;
    noiseStd?: number;
    hump?: { center: number; intensity: number; fwhm: number };
  } = {}
): Point2D[] {
  const {
    start = 10,
    end = 75,
    step = 0.05,
    baseLevel = 95,
    driftSlope = -0.6,
    noiseStd = 6,
    hump,
  } = options;
  const rng = createRng(seed);
  const pts: Point2D[] = [];
  const count = Math.round((end - start) / step);
  for (let i = 0; i <= count; i++) {
    const x = Number((start + i * step).toFixed(3));
    let y = baseLevel + driftSlope * (x - start) + 24 * Math.exp(-(x - start) / 14);
    if (hump) {
      const u = (x - hump.center) / hump.fwhm;
      y += hump.intensity * Math.exp(-4 * Math.LN2 * u * u);
    }
    for (let k = 0; k < peaks.length; k++) {
      const pk = peaks[k];
      const u = (x - pk.center) / pk.fwhm;
      const g = Math.exp(-4 * Math.LN2 * u * u);
      const l = 1 / (1 + 4 * u * u);
      y += pk.intensity * (pk.eta * l + (1 - pk.eta) * g);
    }
    y += gaussianNoise(rng) * noiseStd;
    pts.push({ x, y: Math.max(0, Number(y.toFixed(2))) });
  }
  return pts;
}

export const XRD_SUPPORT_PRESETS: XrdSupportPreset[] = [
  {
    id: 'sio2-halo',
    name: 'Amorphous SiO₂ Halo (22°)',
    shortName: 'Amorphous SiO₂',
    description: 'Broad mesoporous silica / glass capillary amorphous scattering halo centered near 22.2° (Cu Kα).',
    points: synthSupport(4201, [], {
      start: 8,
      end: 85,
      step: 0.05,
      baseLevel: 110,
      driftSlope: -0.75,
      noiseStd: 7,
      hump: { center: 22.2, intensity: 640, fwhm: 7.4 },
    }),
  },
  {
    id: 'bare-licoo2',
    name: 'Bare LiCoO₂ (R-3m)',
    shortName: 'Bare LiCoO₂',
    description: 'Reference layered LiCoO₂ (R-3m) bare-substrate scan with slight zero offset for testing d-XRD alignment.',
    points: synthSupport(
      4202,
      [
        { center: 18.90, intensity: 4650, fwhm: 0.25, eta: 0.45 },
        { center: 37.36, intensity: 1700, fwhm: 0.29, eta: 0.45 },
        { center: 38.40, intensity: 860, fwhm: 0.30, eta: 0.45 },
        { center: 39.06, intensity: 1020, fwhm: 0.30, eta: 0.45 },
        { center: 45.20, intensity: 3000, fwhm: 0.33, eta: 0.50 },
        { center: 49.43, intensity: 720, fwhm: 0.34, eta: 0.50 },
        { center: 59.56, intensity: 1060, fwhm: 0.38, eta: 0.50 },
        { center: 65.39, intensity: 1160, fwhm: 0.39, eta: 0.50 },
        { center: 66.37, intensity: 1360, fwhm: 0.40, eta: 0.50 },
      ],
      {
        start: 10,
        end: 75,
        step: 0.05,
        baseLevel: 155,
        driftSlope: -1.05,
        noiseStd: 10,
      }
    ),
  },
  {
    id: 'gamma-al2o3',
    name: 'γ-Al₂O₃ Support (Nanocrystalline)',
    shortName: 'γ-Al₂O₃',
    description: 'Broad nanocrystalline γ-Al₂O₃ catalyst support reflections (37.6°, 45.8°, 66.8°).',
    points: synthSupport(
      4203,
      [
        { center: 19.5, intensity: 280, fwhm: 2.4, eta: 0.5 },
        { center: 32.8, intensity: 420, fwhm: 2.2, eta: 0.5 },
        { center: 37.6, intensity: 980, fwhm: 1.9, eta: 0.55 },
        { center: 39.5, intensity: 560, fwhm: 2.1, eta: 0.5 },
        { center: 45.8, intensity: 1450, fwhm: 1.8, eta: 0.55 },
        { center: 60.9, intensity: 340, fwhm: 2.3, eta: 0.5 },
        { center: 66.8, intensity: 1620, fwhm: 1.7, eta: 0.55 },
      ],
      {
        start: 8,
        end: 85,
        step: 0.05,
        baseLevel: 130,
        driftSlope: -0.9,
        noiseStd: 9,
      }
    ),
  },
];

// ---------------------------------------------------------------------------
// 1. Linear Grid Interpolation
// ---------------------------------------------------------------------------

/**
 * Resample a support scan I_sup(2θ - Δ2θ) onto the active catalyst's exact 2θ grid.
 * Safely handles unsorted inputs, mismatched step sizes, non-uniform spacing, and
 * out-of-range queries (returning 0 outside the support's measured 2θ domain, never NaN).
 */
export function interpolateSpectrum(
  sourcePoints: Point2D[],
  targetXGrid: number[],
  shiftDeg = 0
): Point2D[] {
  if (targetXGrid.length === 0) return [];

  const validSource = sourcePoints
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);

  if (validSource.length === 0) {
    return targetXGrid.map((x) => ({ x: Number.isFinite(x) ? x : 0, y: 0 }));
  }

  // Deduplicate identical x positions by averaging their y values
  const deduped: Point2D[] = [];
  let i = 0;
  while (i < validSource.length) {
    const x0 = validSource[i].x;
    let sumY = validSource[i].y;
    let count = 1;
    while (i + 1 < validSource.length && Math.abs(validSource[i + 1].x - x0) <= 1e-9) {
      i += 1;
      sumY += validSource[i].y;
      count += 1;
    }
    deduped.push({ x: x0, y: sumY / count });
    i += 1;
  }

  const n = deduped.length;
  const minX = deduped[0].x;
  const maxX = deduped[n - 1].x;
  const safeShift = Number.isFinite(shiftDeg) ? shiftDeg : 0;

  const out: Point2D[] = new Array(targetXGrid.length);

  for (let idx = 0; idx < targetXGrid.length; idx++) {
    const tx = targetXGrid[idx];
    if (!Number.isFinite(tx)) {
      out[idx] = { x: 0, y: 0 };
      continue;
    }
    const queryX = tx - safeShift;
    if (queryX < minX || queryX > maxX) {
      out[idx] = { x: tx, y: 0 };
      continue;
    }
    if (n === 1) {
      out[idx] = { x: tx, y: deduped[0].y };
      continue;
    }

    // Binary search for largest lo with deduped[lo].x <= queryX
    let lo = 0;
    let hi = n - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (deduped[mid].x <= queryX) lo = mid;
      else hi = mid;
    }

    const p0 = deduped[lo];
    const p1 = deduped[hi];
    const dx = p1.x - p0.x;
    const t = dx > 1e-12 ? (queryX - p0.x) / dx : 0;
    const y = p0.y + t * (p1.y - p0.y);
    out[idx] = { x: tx, y: Number.isFinite(y) ? y : 0 };
  }

  return out;
}

// ---------------------------------------------------------------------------
// 2. COD / .cif Continuous Profile Simulation
// ---------------------------------------------------------------------------

/**
 * Convolve a Bragg reflection stick list (2θ_j, intensity_j) with a Pseudo-Voigt
 * profile onto the catalyst's 2θ grid, normalized so peak maximum = 100.
 */
export function simulateCifPattern(
  sticks: Array<{ twoTheta: number; intensity: number }>,
  targetXGrid: number[],
  options: { fwhmDeg?: number; eta?: number } = {}
): Point2D[] {
  if (targetXGrid.length === 0) return [];
  const fwhm = Math.max(0.02, Number.isFinite(options.fwhmDeg) ? (options.fwhmDeg as number) : 0.35);
  const eta = Math.max(0, Math.min(1, Number.isFinite(options.eta) ? (options.eta as number) : 0.5));
  const validSticks = sticks.filter(
    (s) => Number.isFinite(s.twoTheta) && Number.isFinite(s.intensity) && s.intensity > 0
  );

  if (validSticks.length === 0) {
    return targetXGrid.map((x) => ({ x, y: 0 }));
  }

  const invFwhm = 1 / fwhm;
  const fourLn2 = 4 * Math.LN2;
  const cutoffDist = fwhm * 18; // Beyond 18×FWHM Lorentzian tail is < 0.08%

  const rawY = new Float64Array(targetXGrid.length);
  let maxVal = 0;

  for (let i = 0; i < targetXGrid.length; i++) {
    const x = targetXGrid[i];
    if (!Number.isFinite(x)) continue;
    let acc = 0;
    for (let j = 0; j < validSticks.length; j++) {
      const st = validSticks[j];
      const dx = x - st.twoTheta;
      if (Math.abs(dx) > cutoffDist) continue;
      const u = dx * invFwhm;
      const u2 = u * u;
      const g = Math.exp(-fourLn2 * u2);
      const l = 1 / (1 + 4 * u2);
      acc += st.intensity * (eta * l + (1 - eta) * g);
    }
    rawY[i] = acc;
    if (acc > maxVal) maxVal = acc;
  }

  const normFactor = maxVal > 1e-12 ? 100 / maxVal : 0;
  return targetXGrid.map((x, idx) => ({
    x,
    y: Number.isFinite(x) ? rawY[idx] * normFactor : 0,
  }));
}

// ---------------------------------------------------------------------------
// 3. Support Subtraction Evaluation & Asymmetric Auto-Fit
// ---------------------------------------------------------------------------

/**
 * Compute I_diff(2θ) = I_cat(2θ) - k · I_sup(2θ - Δ2θ) and honesty diagnostics.
 */
export function evaluateSupportSubtraction(
  catalystPoints: Point2D[],
  rawSupportPoints: Point2D[],
  options: {
    scale: number;
    shiftDeg: number;
    clampNegative?: boolean;
  }
): SupportSubtractionEval {
  const scale = Number.isFinite(options.scale) ? Math.max(0, options.scale) : 1;
  const shift = Number.isFinite(options.shiftDeg) ? options.shiftDeg : 0;
  const clampNegative = Boolean(options.clampNegative);

  const xGrid = catalystPoints.map((p) => p.x);
  const resampled = interpolateSpectrum(rawSupportPoints, xGrid, shift);

  const scaledSupportPoints: Point2D[] = new Array(catalystPoints.length);
  const diffPoints: Point2D[] = new Array(catalystPoints.length);

  let sumSq = 0;
  let negCount = 0;
  let validCount = 0;
  let hasNegativeResiduals = false;

  // Estimate tiny noise floor (~0.5% of max catalyst amplitude) so trivial zero-noise
  // jitter doesn't falsely trigger over-subtraction warnings
  let maxCat = 0;
  for (let i = 0; i < catalystPoints.length; i++) {
    const cy = catalystPoints[i].y;
    if (Number.isFinite(cy) && cy > maxCat) maxCat = cy;
  }
  const negNoiseTol = Math.max(1e-6, maxCat * 0.005);

  for (let i = 0; i < catalystPoints.length; i++) {
    const cx = catalystPoints[i].x;
    const cy = Number.isFinite(catalystPoints[i].y) ? catalystPoints[i].y : 0;
    const sy = (resampled[i]?.y ?? 0) * scale;
    const rawDiff = cy - sy;

    if (rawDiff < -negNoiseTol) {
      negCount += 1;
      hasNegativeResiduals = true;
    } else if (rawDiff < 0) {
      hasNegativeResiduals = true;
    }

    sumSq += rawDiff * rawDiff;
    validCount += 1;

    scaledSupportPoints[i] = { x: cx, y: sy };
    diffPoints[i] = {
      x: cx,
      y: clampNegative ? Math.max(0, rawDiff) : rawDiff,
    };
  }

  const residualRms = validCount > 0 ? Math.sqrt(sumSq / validCount) : 0;
  const negativeFraction = validCount > 0 ? negCount / validCount : 0;
  const overSubtractionWarning =
    negativeFraction > OVER_SUBTRACTION_NEG_FRACTION_THRESHOLD
      ? `${(negativeFraction * 100).toFixed(1)}% of channels fall below zero — possible over-subtraction, zero-shift mismatch, or preferred-orientation difference.`
      : null;

  return {
    scale,
    shift,
    residualRms,
    negativeFraction,
    diffPoints,
    scaledSupportPoints,
    hasNegativeResiduals,
    overSubtractionWarning,
  };
}

/**
 * Automatically optimize support scale factor (k) and zero-shift (Δ2θ).
 *
 * - Full-pattern mode uses asymmetric IRLS weighting (w_neg = 8.0 for over-subtraction,
 *   w_pos = 1.0 for positive active-phase peaks) across 6–8 iterations so strong catalyst
 *   reflections do not pull k upward.
 * - Optional anchorWindow [min2Theta, max2Theta] runs standard least squares strictly
 *   inside a support-only angular region.
 * - Δ2θ is optimized over [-0.30°, +0.30°] via coarse grid (0.02° step) followed by
 *   golden-section refinement to 0.002° precision.
 */
export function autoFitSupportSubtraction(
  catalystPoints: Point2D[],
  rawSupportPoints: Point2D[],
  options: SupportFitOptions = {}
): SupportSubtractionEval {
  if (catalystPoints.length === 0 || rawSupportPoints.length === 0) {
    return evaluateSupportSubtraction(catalystPoints, rawSupportPoints, {
      scale: 0,
      shiftDeg: 0,
      clampNegative: options.clampNegative,
    });
  }

  const minShift = options.minShift ?? -0.3;
  const maxShift = options.maxShift ?? 0.3;
  const coarseStep = Math.max(0.005, options.coarseStep ?? 0.02);
  const precision = Math.max(0.0005, options.precision ?? 0.002);
  const negWeight = options.negWeight ?? 8.0;
  const posWeight = options.posWeight ?? 1.0;
  const irlsIterations = Math.max(1, Math.min(16, options.irlsIterations ?? 8));
  const anchor = options.anchorWindow ?? null;

  const xGrid = catalystPoints.map((p) => p.x);
  const catY = catalystPoints.map((p) => (Number.isFinite(p.y) ? p.y : 0));

  // Determine active index subset for fitting
  const fitIndices: number[] = [];
  if (anchor && Number.isFinite(anchor[0]) && Number.isFinite(anchor[1])) {
    const aLo = Math.min(anchor[0], anchor[1]);
    const aHi = Math.max(anchor[0], anchor[1]);
    for (let i = 0; i < xGrid.length; i++) {
      if (xGrid[i] >= aLo && xGrid[i] <= aHi) fitIndices.push(i);
    }
  }
  const useAnchor = anchor !== null && fitIndices.length >= 3;
  if (!useAnchor) {
    fitIndices.length = 0;
    for (let i = 0; i < xGrid.length; i++) fitIndices.push(i);
  }

  const fitX = fitIndices.map((idx) => xGrid[idx]);

  const solveForShift = (shiftDeg: number): { scale: number; loss: number } => {
    const supPts = interpolateSpectrum(rawSupportPoints, fitX, shiftDeg);
    const n = fitIndices.length;

    // Initial OLS estimate k0 = sum(y*s) / sum(s^2)
    let num = 0;
    let den = 0;
    for (let j = 0; j < n; j++) {
      const y = catY[fitIndices[j]];
      const s = supPts[j].y;
      num += y * s;
      den += s * s;
    }
    if (den <= 1e-12) {
      return { scale: 0, loss: Number.POSITIVE_INFINITY };
    }

    let k = Math.max(0, num / den);

    if (!useAnchor) {
      // Asymmetric IRLS: heavily penalize over-subtraction (y - k*s < 0)
      for (let iter = 0; iter < irlsIterations; iter++) {
        let wNum = 0;
        let wDen = 0;
        for (let j = 0; j < n; j++) {
          const y = catY[fitIndices[j]];
          const s = supPts[j].y;
          const r = y - k * s;
          const w = r < 0 ? negWeight : posWeight;
          wNum += w * y * s;
          wDen += w * s * s;
        }
        const kNext = wDen > 1e-12 ? Math.max(0, wNum / wDen) : 0;
        if (Math.abs(kNext - k) < 1e-6) {
          k = kNext;
          break;
        }
        k = kNext;
      }
    }

    // Evaluate objective at solved k
    let loss = 0;
    for (let j = 0; j < n; j++) {
      const y = catY[fitIndices[j]];
      const s = supPts[j].y;
      const r = y - k * s;
      const w = useAnchor ? 1.0 : r < 0 ? negWeight : posWeight;
      loss += w * r * r;
    }
    return { scale: k, loss };
  };

  // Phase 1: Coarse grid scan over [minShift, maxShift]
  let bestShift = 0;
  let bestScale = 0;
  let bestLoss = Number.POSITIVE_INFINITY;

  const steps = Math.max(1, Math.round((maxShift - minShift) / coarseStep));
  for (let i = 0; i <= steps; i++) {
    const s = Number((minShift + i * ((maxShift - minShift) / steps)).toFixed(6));
    const res = solveForShift(s);
    if (res.loss < bestLoss) {
      bestLoss = res.loss;
      bestShift = s;
      bestScale = res.scale;
    }
  }

  // Phase 2: Golden-section refinement around best coarse shift to `precision` (0.002°)
  const invPhi = (Math.sqrt(5) - 1) / 2; // ~0.618034
  let a = Math.max(minShift, bestShift - coarseStep);
  let b = Math.min(maxShift, bestShift + coarseStep);
  let c = b - invPhi * (b - a);
  let d = a + invPhi * (b - a);
  let fc = solveForShift(c);
  let fd = solveForShift(d);

  for (let iter = 0; iter < 32 && b - a > precision; iter++) {
    if (fc.loss < fd.loss) {
      b = d;
      d = c;
      fd = fc;
      c = b - invPhi * (b - a);
      fc = solveForShift(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + invPhi * (b - a);
      fd = solveForShift(d);
    }
  }

  const finalShift = Number(((a + b) / 2).toFixed(4));
  const finalSolved = solveForShift(finalShift);
  if (finalSolved.loss <= bestLoss) {
    bestShift = finalShift;
    bestScale = finalSolved.scale;
  }

  return evaluateSupportSubtraction(catalystPoints, rawSupportPoints, {
    scale: Number(bestScale.toFixed(4)),
    shiftDeg: Number(bestShift.toFixed(4)),
    clampNegative: options.clampNegative,
  });
}
