import type { Point2D } from './regression';

export type SupportSourceMode = 'scan' | 'cif';
export type SupportPreNormMode = 'none' | 'max100' | 'area1' | 'anchorMax';
export type SupportAlignmentModel = 'rigid' | 'displacement-strain';
export type SupportViewMode = 'overlay' | 'split';

export interface SupportExclusionZone {
  id: string;
  min: number;
  max: number;
  label?: string;
}

export const PRESET_METAL_EXCLUSION_ZONE: SupportExclusionZone = {
  id: 'excl-pt-cu-ni',
  min: 38,
  max: 52,
  label: 'Pt / Cu / Ni (38–52°)',
};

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
  // v1.2.0 Precision Difference XRD v2 fields (default to neutral/off)
  preNormMode: SupportPreNormMode;
  rangeOnlyEnabled: boolean;
  subRangeMin: number;
  subRangeMax: number;
  rangeTaperDeg: number;
  exclusionZones: SupportExclusionZone[];
  alignmentModel: SupportAlignmentModel;
  displacementS: number;
  strainEps: number;
  fitLinearDrift: boolean;
  driftB0: number;
  driftB1: number;
  widthBlurSigma: number;
  viewMode: SupportViewMode;
}

export interface SupportAlignmentParams {
  shiftDeg: number;
  displacementS?: number;
  strainEps?: number;
}

export interface SupportFitOptions {
  anchorWindow?: [number, number] | null;
  exclusionZones?: SupportExclusionZone[];
  preNormMode?: SupportPreNormMode;
  rangeWindow?: [number, number] | null;
  rangeTaperDeg?: number;
  alignmentModel?: SupportAlignmentModel;
  fitLinearDrift?: boolean;
  widthBlurSigma?: number;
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
  displacementS: number;
  strainEps: number;
  driftB0: number;
  driftB1: number;
  widthBlurSigma: number;
  preNormFactor: number;
  preNormMode: SupportPreNormMode;
  alignmentModel: SupportAlignmentModel;
  residualRms: number;
  negativeFraction: number;
  minDiff: number;
  maxCat: number;
  deepNegativeRatio: number;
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
  displacementS: number;
  strainEps: number;
  driftB0: number;
  driftB1: number;
  widthBlurSigma: number;
  preNormMode: SupportPreNormMode;
  preNormFactor: number;
  alignmentModel: SupportAlignmentModel;
  viewMode: SupportViewMode;
  rangeOnlyEnabled: boolean;
  subRangeMin: number;
  subRangeMax: number;
  exclusionZones: SupportExclusionZone[];
  fitLinearDrift: boolean;
  residualRms: number;
  negativeFraction: number;
  deepNegativeRatio: number;
  hasNegativeResiduals: boolean;
  overSubtractionWarning: string | null;
  originalPoints: Point2D[];
  preparedSupportPoints: Point2D[];
  scaledSupportPoints: Point2D[];
  diffPoints: Point2D[];
}

export const OVER_SUBTRACTION_NEG_FRACTION_THRESHOLD = 0.15;
export const DEEP_NEGATIVE_RATIO_THRESHOLD = 0.05;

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
    preNormMode: 'none',
    rangeOnlyEnabled: false,
    subRangeMin: 15,
    subRangeMax: 65,
    rangeTaperDeg: 0.5,
    exclusionZones: [],
    alignmentModel: 'rigid',
    displacementS: 0,
    strainEps: 0,
    fitLinearDrift: false,
    driftB0: 0,
    driftB1: 0,
    widthBlurSigma: 0,
    viewMode: 'overlay',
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
// 1. Gaussian Width-Match Blur & Angle-Dependent Alignment Interpolation
// ---------------------------------------------------------------------------

/**
 * Convolve a support spectrum with a normalized 1D Gaussian kernel of width σ (deg 2θ)
 * to match slightly broader support peaks after catalyst calcination/impregnation.
 */
export function applyGaussianBlur(points: Point2D[], sigmaDeg: number): Point2D[] {
  if (!Number.isFinite(sigmaDeg) || sigmaDeg <= 1e-4 || points.length < 3) {
    return points;
  }
  const sorted = [...points]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  const n = sorted.length;
  if (n < 3) return sorted;

  const cutoff = sigmaDeg * 3.5;
  const invTwoSigma2 = 1 / (2 * sigmaDeg * sigmaDeg);
  const out: Point2D[] = new Array(n);

  let left = 0;
  let right = 0;
  for (let i = 0; i < n; i++) {
    const xi = sorted[i].x;
    while (left < i && xi - sorted[left].x > cutoff) left++;
    while (right < n - 1 && sorted[right + 1].x - xi <= cutoff) right++;

    let sumW = 0;
    let sumWY = 0;
    for (let j = left; j <= right; j++) {
      const dx = sorted[j].x - xi;
      const w = Math.exp(-dx * dx * invTwoSigma2);
      // Trapezoidal spacing weight handles non-uniform grids gracefully
      const stepLeft = j > 0 ? sorted[j].x - sorted[j - 1].x : j + 1 < n ? sorted[j + 1].x - sorted[j].x : 1;
      const stepRight = j + 1 < n ? sorted[j + 1].x - sorted[j].x : stepLeft;
      const ds = 0.5 * (Math.max(1e-6, stepLeft) + Math.max(1e-6, stepRight));
      const wt = w * ds;
      sumW += wt;
      sumWY += wt * sorted[j].y;
    }
    out[i] = { x: xi, y: sumW > 1e-12 ? sumWY / sumW : sorted[i].y };
  }
  return out;
}

/**
 * Compute angle-dependent shift Δ2θ(2θ) = Δ2θ₀ + s·cos(θ) + ε·tan(θ) (in degrees).
 * When s = 0 and ε = 0, reduces strictly to rigid Δ2θ₀.
 */
export function computeAlignmentShiftDeg(
  twoThetaDeg: number,
  alignment: SupportAlignmentParams
): number {
  const s0 = Number.isFinite(alignment.shiftDeg) ? alignment.shiftDeg : 0;
  const disp = Number.isFinite(alignment.displacementS) ? (alignment.displacementS as number) : 0;
  const strain = Number.isFinite(alignment.strainEps) ? (alignment.strainEps as number) : 0;
  if (Math.abs(disp) < 1e-12 && Math.abs(strain) < 1e-12) return s0;
  const thetaRad = Math.max(0.01, Math.min(Math.PI / 2 - 0.05, (twoThetaDeg * Math.PI) / 360));
  return s0 + disp * Math.cos(thetaRad) + strain * Math.tan(thetaRad);
}

function dedupeSortedPoints(sourcePoints: Point2D[]): Point2D[] {
  const validSource = sourcePoints
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  if (validSource.length === 0) return [];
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
  return deduped;
}

function interpolateDeduped(
  deduped: Point2D[],
  targetXGrid: number[],
  alignment: SupportAlignmentParams
): Point2D[] {
  if (targetXGrid.length === 0) return [];
  if (deduped.length === 0) {
    return targetXGrid.map((x) => ({ x: Number.isFinite(x) ? x : 0, y: 0 }));
  }

  const n = deduped.length;
  const minX = deduped[0].x;
  const maxX = deduped[n - 1].x;
  const out: Point2D[] = new Array(targetXGrid.length);

  for (let idx = 0; idx < targetXGrid.length; idx++) {
    const tx = targetXGrid[idx];
    if (!Number.isFinite(tx)) {
      out[idx] = { x: 0, y: 0 };
      continue;
    }
    const queryX = tx - computeAlignmentShiftDeg(tx, alignment);
    if (queryX < minX || queryX > maxX) {
      out[idx] = { x: tx, y: 0 };
      continue;
    }
    if (n === 1) {
      out[idx] = { x: tx, y: deduped[0].y };
      continue;
    }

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

/**
 * Resample a support scan I_sup(2θ - Δ2θ(2θ)) onto the active catalyst's exact 2θ grid.
 */
export function interpolateSpectrumAdvanced(
  sourcePoints: Point2D[],
  targetXGrid: number[],
  alignment: SupportAlignmentParams
): Point2D[] {
  return interpolateDeduped(dedupeSortedPoints(sourcePoints), targetXGrid, alignment);
}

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
  return interpolateSpectrumAdvanced(sourcePoints, targetXGrid, { shiftDeg });
}

// ---------------------------------------------------------------------------
// 2. Pre-Subtraction Intensity Harmonization & Range Taper
// ---------------------------------------------------------------------------

/**
 * Compute multiplicative pre-normalization factor to bring a bare-support scan
 * onto a comparable intensity scale with the catalyst scan before scaling by k.
 * Returns 1 when mode === 'none' (neutral default).
 */
export function computeSupportPreNormFactor(
  catalystPoints: Point2D[],
  rawSupportPoints: Point2D[],
  mode: SupportPreNormMode,
  anchorWindow?: [number, number] | null
): number {
  if (mode === 'none' || catalystPoints.length === 0 || rawSupportPoints.length === 0) {
    return 1;
  }

  const catSorted = [...catalystPoints]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  const supSorted = [...rawSupportPoints]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  if (catSorted.length === 0 || supSorted.length === 0) return 1;

  if (mode === 'max100') {
    let maxCat = 0;
    let maxSup = 0;
    for (const p of catSorted) if (p.y > maxCat) maxCat = p.y;
    for (const p of supSorted) if (p.y > maxSup) maxSup = p.y;
    return maxSup > 1e-12 && maxCat > 1e-12 ? maxCat / maxSup : 1;
  }

  if (mode === 'area1') {
    const lo = Math.max(catSorted[0].x, supSorted[0].x);
    const hi = Math.min(catSorted[catSorted.length - 1].x, supSorted[supSorted.length - 1].x);
    const trapArea = (pts: Point2D[]) => {
      let area = 0;
      for (let i = 1; i < pts.length; i++) {
        if (pts[i].x < lo || pts[i - 1].x > hi) continue;
        const dx = pts[i].x - pts[i - 1].x;
        if (dx <= 0) continue;
        area += 0.5 * (Math.max(0, pts[i - 1].y) + Math.max(0, pts[i].y)) * dx;
      }
      return area;
    };
    const areaCat = trapArea(catSorted);
    const areaSup = trapArea(supSorted);
    return areaSup > 1e-12 && areaCat > 1e-12 ? areaCat / areaSup : 1;
  }

  if (mode === 'anchorMax') {
    const aLo =
      anchorWindow && Number.isFinite(anchorWindow[0]) && Number.isFinite(anchorWindow[1])
        ? Math.min(anchorWindow[0], anchorWindow[1])
        : -Infinity;
    const aHi =
      anchorWindow && Number.isFinite(anchorWindow[0]) && Number.isFinite(anchorWindow[1])
        ? Math.max(anchorWindow[0], anchorWindow[1])
        : Infinity;

    let maxCat = 0;
    let maxSup = 0;
    for (const p of catSorted) {
      if (p.x >= aLo && p.x <= aHi && p.y > maxCat) maxCat = p.y;
    }
    for (const p of supSorted) {
      if (p.x >= aLo && p.x <= aHi && p.y > maxSup) maxSup = p.y;
    }
    if (maxCat <= 1e-12 || maxSup <= 1e-12) {
      for (const p of catSorted) if (p.y > maxCat) maxCat = p.y;
      for (const p of supSorted) if (p.y > maxSup) maxSup = p.y;
    }
    return maxSup > 1e-12 && maxCat > 1e-12 ? maxCat / maxSup : 1;
  }

  return 1;
}

function rangeTaperWeight(
  x: number,
  rangeWindow: [number, number] | null | undefined,
  taperDeg: number
): number {
  if (!rangeWindow) return 1;
  const lo = Math.min(rangeWindow[0], rangeWindow[1]);
  const hi = Math.max(rangeWindow[0], rangeWindow[1]);
  if (x >= lo && x <= hi) return 1;
  const taper = Math.max(0, taperDeg);
  if (taper <= 1e-6) return 0;
  const dist = x < lo ? lo - x : x - hi;
  if (dist >= taper) return 0;
  return 0.5 * (1 + Math.cos((Math.PI * dist) / taper));
}

function isExcludedX(x: number, zones?: SupportExclusionZone[]): boolean {
  if (!zones || zones.length === 0) return false;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    const lo = Math.min(z.min, z.max);
    const hi = Math.max(z.min, z.max);
    if (x >= lo && x <= hi) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 3. COD / .cif Continuous Profile Simulation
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
// 4. Support Subtraction Evaluation & Precision Asymmetric Auto-Fit (d-XRD v2)
// ---------------------------------------------------------------------------

/**
 * Compute I_diff(2θ) = I_cat(2θ) - w_range(2θ) · [k · f_norm · I_sup_blur(2θ - Δ2θ(2θ)) + b₀ + b₁·2θ]
 * and honesty diagnostics.
 */
export function evaluateSupportSubtraction(
  catalystPoints: Point2D[],
  rawSupportPoints: Point2D[],
  options: {
    scale: number;
    shiftDeg: number;
    displacementS?: number;
    strainEps?: number;
    driftB0?: number;
    driftB1?: number;
    widthBlurSigma?: number;
    preNormMode?: SupportPreNormMode;
    anchorWindow?: [number, number] | null;
    rangeWindow?: [number, number] | null;
    rangeTaperDeg?: number;
    alignmentModel?: SupportAlignmentModel;
    clampNegative?: boolean;
  }
): SupportSubtractionEval {
  const scale = Number.isFinite(options.scale) ? Math.max(0, options.scale) : 1;
  const shift = Number.isFinite(options.shiftDeg) ? options.shiftDeg : 0;
  const displacementS = Number.isFinite(options.displacementS) ? (options.displacementS as number) : 0;
  const strainEps = Number.isFinite(options.strainEps) ? (options.strainEps as number) : 0;
  const driftB0 = Number.isFinite(options.driftB0) ? (options.driftB0 as number) : 0;
  const driftB1 = Number.isFinite(options.driftB1) ? (options.driftB1 as number) : 0;
  const widthBlurSigma = Number.isFinite(options.widthBlurSigma) ? Math.max(0, options.widthBlurSigma as number) : 0;
  const preNormMode: SupportPreNormMode = options.preNormMode ?? 'none';
  const alignmentModel: SupportAlignmentModel =
    options.alignmentModel ??
    (Math.abs(displacementS) > 1e-9 || Math.abs(strainEps) > 1e-9 ? 'displacement-strain' : 'rigid');
  const clampNegative = Boolean(options.clampNegative);
  const rangeWindow = options.rangeWindow ?? null;
  const rangeTaperDeg = options.rangeTaperDeg ?? 0.5;

  const blurredSupport =
    widthBlurSigma > 1e-4 ? applyGaussianBlur(rawSupportPoints, widthBlurSigma) : rawSupportPoints;
  const preNormFactor = computeSupportPreNormFactor(
    catalystPoints,
    blurredSupport,
    preNormMode,
    options.anchorWindow
  );

  const xGrid = catalystPoints.map((p) => p.x);
  const resampled = interpolateSpectrumAdvanced(blurredSupport, xGrid, {
    shiftDeg: shift,
    displacementS,
    strainEps,
  });

  const scaledSupportPoints: Point2D[] = new Array(catalystPoints.length);
  const diffPoints: Point2D[] = new Array(catalystPoints.length);

  let sumSq = 0;
  let negCount = 0;
  let validCount = 0;
  let hasNegativeResiduals = false;
  let minDiff = Infinity;

  let maxCat = 0;
  for (let i = 0; i < catalystPoints.length; i++) {
    const cy = catalystPoints[i].y;
    if (Number.isFinite(cy) && cy > maxCat) maxCat = cy;
  }
  const negNoiseTol = Math.max(1e-6, maxCat * 0.005);

  for (let i = 0; i < catalystPoints.length; i++) {
    const cx = catalystPoints[i].x;
    const cy = Number.isFinite(catalystPoints[i].y) ? catalystPoints[i].y : 0;
    const wRange = rangeTaperWeight(cx, rangeWindow, rangeTaperDeg);
    const syRaw = (resampled[i]?.y ?? 0) * preNormFactor * scale + driftB0 + driftB1 * cx;
    const sy = wRange * syRaw;
    const rawDiff = cy - sy;

    const inDiagRange = !rangeWindow || wRange > 0.5;
    if (inDiagRange) {
      if (rawDiff < minDiff) minDiff = rawDiff;

      if (rawDiff < -negNoiseTol) {
        negCount += 1;
        hasNegativeResiduals = true;
      } else if (rawDiff < 0) {
        hasNegativeResiduals = true;
      }

      sumSq += rawDiff * rawDiff;
      validCount += 1;
    }

    scaledSupportPoints[i] = { x: cx, y: sy };
    diffPoints[i] = {
      x: cx,
      y: clampNegative ? Math.max(0, rawDiff) : rawDiff,
    };
  }

  if (validCount === 0 || !Number.isFinite(minDiff)) {
    minDiff = 0;
  }

  const residualRms = validCount > 0 ? Math.sqrt(sumSq / validCount) : 0;
  const negativeFraction = validCount > 0 ? negCount / validCount : 0;
  const deepNegativeRatio = maxCat > 0 ? Math.abs(Math.min(0, minDiff)) / maxCat : 0;

  let overSubtractionWarning: string | null = null;
  if (negativeFraction > OVER_SUBTRACTION_NEG_FRACTION_THRESHOLD) {
    overSubtractionWarning = `${(negativeFraction * 100).toFixed(1)}% of channels fall below zero (min −${(
      deepNegativeRatio * 100
    ).toFixed(1)}% of peak) — possible over-subtraction, zero-shift mismatch, or preferred-orientation difference.`;
  } else if (deepNegativeRatio > DEEP_NEGATIVE_RATIO_THRESHOLD) {
    overSubtractionWarning = `Deep negative residual lobes detected (−${(
      deepNegativeRatio * 100
    ).toFixed(1)}% of peak height) — check 2θ alignment (Δ2θ / Displacement+Strain), scale factor k, or Width-Match Blur.`;
  }

  return {
    scale,
    shift,
    displacementS,
    strainEps,
    driftB0,
    driftB1,
    widthBlurSigma,
    preNormFactor,
    preNormMode,
    alignmentModel,
    residualRms,
    negativeFraction,
    minDiff,
    maxCat,
    deepNegativeRatio,
    diffPoints,
    scaledSupportPoints,
    hasNegativeResiduals,
    overSubtractionWarning,
  };
}

/** Solve small symmetric positive-definite 3x3 linear system A * x = b via Gaussian elimination with partial pivoting. */
function solve3x3(A: number[][], b: number[]): number[] | null {
  const M = [
    [A[0][0], A[0][1], A[0][2], b[0]],
    [A[1][0], A[1][1], A[1][2], b[1]],
    [A[2][0], A[2][1], A[2][2], b[2]],
  ];
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(M[r][col]) > maxAbs) {
        maxAbs = Math.abs(M[r][col]);
        pivot = r;
      }
    }
    if (maxAbs < 1e-12) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const diag = M[col][col];
    for (let j = col; j < 4; j++) M[col][j] /= diag;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j < 4; j++) M[r][j] -= factor * M[col][j];
    }
  }
  return [M[0][3], M[1][3], M[2][3]];
}

/**
 * Automatically optimize support scale factor (k), alignment (Δ2θ₀ or Δ2θ₀ + s·cosθ + ε·tanθ),
 * and optional linear background drift (b₀ + b₁·2θ).
 *
 * - Full-pattern mode uses asymmetric IRLS weighting (w_neg = 8.0, w_pos = 1.0) so strong
 *   active-phase reflections do not pull k upward.
 * - Optional anchorWindow restricts fitting to a support-only angular region.
 * - Optional exclusionZones mask out known active-phase peaks (e.g., Pt/Cu/Ni 38–52°).
 * - Optional preNormMode harmonizes exposure/intensity scales before solving k.
 */
export function autoFitSupportSubtraction(
  catalystPoints: Point2D[],
  rawSupportPoints: Point2D[],
  options: SupportFitOptions = {}
): SupportSubtractionEval {
  const preNormMode: SupportPreNormMode = options.preNormMode ?? 'none';
  const alignmentModel: SupportAlignmentModel = options.alignmentModel ?? 'rigid';
  const fitLinearDrift = Boolean(options.fitLinearDrift);
  const widthBlurSigma = Number.isFinite(options.widthBlurSigma)
    ? Math.max(0, options.widthBlurSigma as number)
    : 0;
  const rangeWindow = options.rangeWindow ?? null;
  const rangeTaperDeg = options.rangeTaperDeg ?? 0.5;

  if (catalystPoints.length === 0 || rawSupportPoints.length === 0) {
    return evaluateSupportSubtraction(catalystPoints, rawSupportPoints, {
      scale: 0,
      shiftDeg: 0,
      preNormMode,
      alignmentModel,
      widthBlurSigma,
      rangeWindow,
      rangeTaperDeg,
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
  const exclusionZones = options.exclusionZones ?? [];

  const blurredSupport =
    widthBlurSigma > 1e-4 ? applyGaussianBlur(rawSupportPoints, widthBlurSigma) : rawSupportPoints;
  const preNormFactor = computeSupportPreNormFactor(
    catalystPoints,
    blurredSupport,
    preNormMode,
    anchor
  );
  const dedupedSupport = dedupeSortedPoints(blurredSupport);

  const xGrid = catalystPoints.map((p) => p.x);
  const catY = catalystPoints.map((p) => (Number.isFinite(p.y) ? p.y : 0));

  // Build fit index subset respecting rangeWindow, anchorWindow, and exclusionZones
  const inRange = (x: number) => {
    if (!rangeWindow) return true;
    const lo = Math.min(rangeWindow[0], rangeWindow[1]);
    const hi = Math.max(rangeWindow[0], rangeWindow[1]);
    return x >= lo && x <= hi;
  };

  let fitIndices: number[] = [];
  let useAnchor = false;
  if (anchor && Number.isFinite(anchor[0]) && Number.isFinite(anchor[1])) {
    const aLo = Math.min(anchor[0], anchor[1]);
    const aHi = Math.max(anchor[0], anchor[1]);
    for (let i = 0; i < xGrid.length; i++) {
      const xi = xGrid[i];
      if (xi >= aLo && xi <= aHi && inRange(xi) && !isExcludedX(xi, exclusionZones)) {
        fitIndices.push(i);
      }
    }
    useAnchor = fitIndices.length >= 3;
  }

  if (!useAnchor) {
    fitIndices = [];
    for (let i = 0; i < xGrid.length; i++) {
      const xi = xGrid[i];
      if (inRange(xi) && !isExcludedX(xi, exclusionZones)) {
        fitIndices.push(i);
      }
    }
    // Graceful fallback if exclusion zones masked everything
    if (fitIndices.length < 3) {
      fitIndices = [];
      for (let i = 0; i < xGrid.length; i++) {
        if (inRange(xGrid[i])) fitIndices.push(i);
      }
    }
    if (fitIndices.length < 3) {
      fitIndices = xGrid.map((_, idx) => idx);
    }
  }

  const fitX = fitIndices.map((idx) => xGrid[idx]);
  const n = fitIndices.length;
  let xMean = 0;
  for (let j = 0; j < n; j++) xMean += fitX[j];
  xMean = n > 0 ? xMean / n : 0;

  const solveForAlignment = (
    alignment: SupportAlignmentParams
  ): { scale: number; driftB0: number; driftB1: number; loss: number } => {
    const supPts = interpolateDeduped(dedupedSupport, fitX, alignment);

    // Initial OLS estimate for k (and b0, b1 if fitLinearDrift)
    let num = 0;
    let den = 0;
    for (let j = 0; j < n; j++) {
      const y = catY[fitIndices[j]];
      const s = supPts[j].y * preNormFactor;
      num += y * s;
      den += s * s;
    }
    if (den <= 1e-12) {
      return { scale: 0, driftB0: 0, driftB1: 0, loss: Number.POSITIVE_INFINITY };
    }

    let k = Math.max(0, num / den);
    let b0Center = 0;
    let b1 = 0;

    const solveStep = (weights: Float64Array) => {
      if (!fitLinearDrift) {
        let wNum = 0;
        let wDen = 0;
        for (let j = 0; j < n; j++) {
          const w = weights[j];
          const y = catY[fitIndices[j]];
          const s = supPts[j].y * preNormFactor;
          wNum += w * y * s;
          wDen += w * s * s;
        }
        k = wDen > 1e-12 ? Math.max(0, wNum / wDen) : 0;
        b0Center = 0;
        b1 = 0;
        return;
      }

      // Weighted 3x3 normal equations for [k, b0Center, b1] with centered x_c = x - xMean
      let a00 = 0, a01 = 0, a02 = 0, a11 = 0, a12 = 0, a22 = 0;
      let r0 = 0, r1 = 0, r2 = 0;
      for (let j = 0; j < n; j++) {
        const w = weights[j];
        const y = catY[fitIndices[j]];
        const s = supPts[j].y * preNormFactor;
        const xc = fitX[j] - xMean;
        a00 += w * s * s;
        a01 += w * s;
        a02 += w * s * xc;
        a11 += w;
        a12 += w * xc;
        a22 += w * xc * xc;
        r0 += w * s * y;
        r1 += w * y;
        r2 += w * xc * y;
      }
      // Small ridge regularization on drift terms for numerical stability
      const solved = solve3x3(
        [
          [a00 + 1e-9, a01, a02],
          [a01, a11 + 1e-6, a12],
          [a02, a12, a22 + 1e-6],
        ],
        [r0, r1, r2]
      );
      if (solved && Number.isFinite(solved[0]) && solved[0] >= 0) {
        k = solved[0];
        b0Center = solved[1];
        b1 = solved[2];
      } else {
        // Fallback: clamp k >= 0 without drift if degenerate
        let wNum = 0;
        let wDen = 0;
        for (let j = 0; j < n; j++) {
          const w = weights[j];
          const s = supPts[j].y * preNormFactor;
          wNum += w * catY[fitIndices[j]] * s;
          wDen += w * s * s;
        }
        k = wDen > 1e-12 ? Math.max(0, wNum / wDen) : 0;
        b0Center = 0;
        b1 = 0;
      }
    };

    const weights = new Float64Array(n);
    weights.fill(1);
    if (fitLinearDrift) {
      solveStep(weights);
    }

    if (!useAnchor) {
      for (let iter = 0; iter < irlsIterations; iter++) {
        const prevK = k;
        const prevB0 = b0Center;
        for (let j = 0; j < n; j++) {
          const y = catY[fitIndices[j]];
          const s = supPts[j].y * preNormFactor;
          const xc = fitX[j] - xMean;
          const r = y - (k * s + b0Center + b1 * xc);
          weights[j] = r < 0 ? negWeight : posWeight;
        }
        solveStep(weights);
        if (Math.abs(k - prevK) < 1e-6 && Math.abs(b0Center - prevB0) < 1e-5) {
          break;
        }
      }
    }

    let loss = 0;
    for (let j = 0; j < n; j++) {
      const y = catY[fitIndices[j]];
      const s = supPts[j].y * preNormFactor;
      const xc = fitX[j] - xMean;
      const r = y - (k * s + b0Center + b1 * xc);
      const w = useAnchor ? 1.0 : r < 0 ? negWeight : posWeight;
      loss += w * r * r;
    }

    const driftB0 = fitLinearDrift ? b0Center - b1 * xMean : 0;
    const driftB1 = fitLinearDrift ? b1 : 0;
    return { scale: k, driftB0, driftB1, loss };
  };

  // Phase 1: Coarse grid scan over rigid shift [minShift, maxShift]
  let bestShift = 0;
  let bestDisp = 0;
  let bestStrain = 0;
  let bestScale = 0;
  let bestB0 = 0;
  let bestB1 = 0;
  let bestLoss = Number.POSITIVE_INFINITY;

  const steps = Math.max(1, Math.round((maxShift - minShift) / coarseStep));
  for (let i = 0; i <= steps; i++) {
    const s = Number((minShift + i * ((maxShift - minShift) / steps)).toFixed(6));
    const res = solveForAlignment({ shiftDeg: s, displacementS: 0, strainEps: 0 });
    if (res.loss < bestLoss) {
      bestLoss = res.loss;
      bestShift = s;
      bestScale = res.scale;
      bestB0 = res.driftB0;
      bestB1 = res.driftB1;
    }
  }

  // Phase 2: Golden-section refinement around best coarse rigid shift to `precision` (0.002°)
  const invPhi = (Math.sqrt(5) - 1) / 2;
  let a = Math.max(minShift, bestShift - coarseStep);
  let b = Math.min(maxShift, bestShift + coarseStep);
  let c = b - invPhi * (b - a);
  let d = a + invPhi * (b - a);
  let fc = solveForAlignment({ shiftDeg: c, displacementS: 0, strainEps: 0 });
  let fd = solveForAlignment({ shiftDeg: d, displacementS: 0, strainEps: 0 });

  for (let iter = 0; iter < 32 && b - a > precision; iter++) {
    if (fc.loss < fd.loss) {
      b = d;
      d = c;
      fd = fc;
      c = b - invPhi * (b - a);
      fc = solveForAlignment({ shiftDeg: c, displacementS: 0, strainEps: 0 });
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + invPhi * (b - a);
      fd = solveForAlignment({ shiftDeg: d, displacementS: 0, strainEps: 0 });
    }
  }

  const finalRigidShift = Number(((a + b) / 2).toFixed(4));
  const finalRigidSolved = solveForAlignment({
    shiftDeg: finalRigidShift,
    displacementS: 0,
    strainEps: 0,
  });
  if (finalRigidSolved.loss <= bestLoss) {
    bestShift = finalRigidShift;
    bestScale = finalRigidSolved.scale;
    bestB0 = finalRigidSolved.driftB0;
    bestB1 = finalRigidSolved.driftB1;
    bestLoss = finalRigidSolved.loss;
  }

  // Phase 3 (Optional): Displacement + Strain (Δ2θ₀ + s·cosθ + ε·tanθ) coordinate pattern refinement
  if (alignmentModel === 'displacement-strain') {
    const bounds: Array<[number, number]> = [
      [minShift, maxShift],
      [-0.35, 0.35],
      [-0.35, 0.35],
    ];
    const params = [bestShift, 0, 0];
    let stepSize = 0.04;

    while (stepSize >= 0.0025) {
      let improved = false;
      for (let dim = 0; dim < 3; dim++) {
        for (const dir of [-1, 1]) {
          const cand = params[dim] + dir * stepSize;
          if (cand < bounds[dim][0] || cand > bounds[dim][1]) continue;
          const prev = params[dim];
          params[dim] = cand;
          const res = solveForAlignment({
            shiftDeg: params[0],
            displacementS: params[1],
            strainEps: params[2],
          });
          if (res.loss < bestLoss * (1 - 1e-7)) {
            bestLoss = res.loss;
            bestShift = params[0];
            bestDisp = params[1];
            bestStrain = params[2];
            bestScale = res.scale;
            bestB0 = res.driftB0;
            bestB1 = res.driftB1;
            improved = true;
            break;
          } else {
            params[dim] = prev;
          }
        }
      }
      if (!improved) {
        stepSize *= 0.5;
      }
    }
  }

  return evaluateSupportSubtraction(catalystPoints, rawSupportPoints, {
    scale: Number(bestScale.toFixed(4)),
    shiftDeg: Number(bestShift.toFixed(4)),
    displacementS: Number(bestDisp.toFixed(4)),
    strainEps: Number(bestStrain.toFixed(4)),
    driftB0: Number(bestB0.toFixed(4)),
    driftB1: Number(bestB1.toFixed(6)),
    widthBlurSigma,
    preNormMode,
    anchorWindow: anchor,
    rangeWindow,
    rangeTaperDeg,
    alignmentModel,
    clampNegative: options.clampNegative,
  });
}
