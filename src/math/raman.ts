import type { Point2D } from './regression';
import {
  applySavitzkyGolaySmoothing,
  computePeakArea,
  evalPeakProfile,
  normalizePattern,
  type PeakProfileModel,
  type SavitzkyGolayWindow,
} from './xrd';

export type RamanBaselineMode = 'none' | 'modpoly' | 'piecewise-linear';
export type ModPolyDegree = 2 | 3 | 4 | 5;

export interface RamanReferenceMode {
  shiftCm: number;
  label: string;
}

export interface RamanPreset {
  id: string;
  name: string;
  shortName: string;
  description: string;
  defaultWindow: [number, number];
  referenceModes: RamanReferenceMode[];
  points: Point2D[];
}

export interface RamanBaselineResult {
  baseline: Point2D[];
  corrected: Point2D[];
}

export interface DetectedRamanPeak {
  id: string;
  shiftCm: number;
  amplitude: number;
  area: number;
  relIntensityPct: number;
  prominencePct: number;
  fwhmCm: number;
  windowMin: number;
  windowMax: number;
  modeLabel?: string;
}

export interface RamanDeconvComponent {
  index: number;
  shift0: number;
  amplitude: number;
  fwhm: number;
  eta: number;
  area: number;
  areaPct: number;
  curve: Point2D[];
}

export interface RamanDeconvolutionResult {
  valid: boolean;
  error?: string;
  peakCount: 1 | 2 | 3;
  components: RamanDeconvComponent[];
  compositeCurve: Point2D[];
  baselineCurve: Point2D[];
  residualCurve: Point2D[];
  fitRSquared: number;
  rmseIntensity: number;
}

export interface RamanBandRatioResult {
  valid: boolean;
  heightRatio: number | null;
  areaRatio: number | null;
  isCarbonDGRatio: boolean;
  idOverIgHeight: number | null;
  idOverIgArea: number | null;
  laNm: number | null;
  laAreaNm: number | null;
}

// ============================================================================
// DETERMINISTIC SYNTHETIC RAMAN PRESETS
// ============================================================================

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

interface SynthRamanBand {
  center: number;
  intensity: number;
  fwhm: number;
  eta: number;
}

function synthesizeRamanSpectrum(
  seed: number,
  bands: SynthRamanBand[],
  options: {
    start: number;
    end: number;
    step: number;
    bgFn: (x: number) => number;
    noiseStd: number;
  }
): Point2D[] {
  const { start, end, step, bgFn, noiseStd } = options;
  const rng = createRng(seed);
  const pts: Point2D[] = [];
  const count = Math.round((end - start) / step);

  for (let i = 0; i <= count; i++) {
    const x = Number((start + i * step).toFixed(2));
    let y = bgFn(x);
    for (let k = 0; k < bands.length; k++) {
      const b = bands[k];
      const u = (x - b.center) / b.fwhm;
      const g = Math.exp(-4 * Math.LN2 * u * u);
      const l = 1 / (1 + 4 * u * u);
      y += b.intensity * (b.eta * l + (1 - b.eta) * g);
    }
    y += gaussianNoise(rng) * noiseStd;
    pts.push({ x, y: Math.max(0, Number(y.toFixed(2))) });
  }
  return pts;
}

export const RAMAN_PRESETS: RamanPreset[] = [
  {
    id: 'rgo',
    name: 'Disordered Carbon / rGO (D, G, 2D)',
    shortName: 'rGO Carbon',
    description: 'sp² carbon with defect-activated D (~1350), G (~1585), and 2D (~2690 cm⁻¹) bands',
    defaultWindow: [1200, 1740],
    referenceModes: [
      { shiftCm: 1350, label: 'D' },
      { shiftCm: 1585, label: 'G' },
      { shiftCm: 2690, label: '2D' },
    ],
    points: synthesizeRamanSpectrum(
      801,
      [
        { center: 1350, intensity: 1840, fwhm: 78, eta: 0.72 },
        { center: 1585, intensity: 1600, fwhm: 54, eta: 0.65 },
        { center: 2690, intensity: 540, fwhm: 125, eta: 0.68 },
      ],
      {
        start: 800,
        end: 3100,
        step: 2,
        // Broad photoluminescence / fluorescence background hump
        bgFn: (x) => {
          const t = (x - 800) / 2300;
          return 260 + 820 * Math.exp(-Math.pow((t - 0.36) / 0.44, 2)) + 140 * t;
        },
        noiseStd: 14,
      }
    ),
  },
  {
    id: 'raman-licoo2',
    name: 'LiCoO2 (Layered R-3m · Eg, A1g)',
    shortName: 'LiCoO₂',
    description: 'O–Co–O bending Eg (~486 cm⁻¹) and Co–O stretching A1g (~596 cm⁻¹)',
    defaultWindow: [420, 670],
    referenceModes: [
      { shiftCm: 486, label: 'Eg' },
      { shiftCm: 596, label: 'A1g' },
    ],
    points: synthesizeRamanSpectrum(
      802,
      [
        { center: 486, intensity: 1480, fwhm: 26, eta: 0.7 },
        { center: 596, intensity: 3150, fwhm: 22, eta: 0.75 },
      ],
      {
        start: 150,
        end: 900,
        step: 1,
        bgFn: (x) => 180 + 380 * Math.exp(-Math.pow((x - 520) / 360, 2)) + 0.14 * (x - 150),
        noiseStd: 12,
      }
    ),
  },
  {
    id: 'raman-co3o4',
    name: 'Co3O4 (Spinel Fd-3m · 5 Active Modes)',
    shortName: 'Co₃O₄',
    description: 'F2g(1) (194), Eg (482), F2g(2) (521), F2g(3) (618), and A1g (691 cm⁻¹)',
    defaultWindow: [635, 745],
    referenceModes: [
      { shiftCm: 194, label: 'F2g(1)' },
      { shiftCm: 482, label: 'Eg' },
      { shiftCm: 521, label: 'F2g(2)' },
      { shiftCm: 618, label: 'F2g(3)' },
      { shiftCm: 691, label: 'A1g' },
    ],
    points: synthesizeRamanSpectrum(
      803,
      [
        { center: 194, intensity: 1120, fwhm: 14, eta: 0.7 },
        { center: 482, intensity: 1640, fwhm: 19, eta: 0.72 },
        { center: 521, intensity: 920, fwhm: 18, eta: 0.7 },
        { center: 618, intensity: 880, fwhm: 20, eta: 0.7 },
        { center: 691, intensity: 3650, fwhm: 21, eta: 0.78 },
      ],
      {
        start: 100,
        end: 850,
        step: 1,
        bgFn: (x) => 160 + 290 * Math.exp(-(x - 100) / 380) + 0.08 * (x - 100),
        noiseStd: 13,
      }
    ),
  },
  {
    id: 'raman-tio2',
    name: 'TiO2 Anatase (Eg, B1g, A1g/B1g, Eg)',
    shortName: 'TiO₂ Anatase',
    description: 'Sharp low-frequency Eg (~144 cm⁻¹) plus 399, 516, and 639 cm⁻¹ modes',
    defaultWindow: [110, 185],
    referenceModes: [
      { shiftCm: 144, label: 'Eg(1)' },
      { shiftCm: 399, label: 'B1g' },
      { shiftCm: 516, label: 'A1g/B1g' },
      { shiftCm: 639, label: 'Eg(3)' },
    ],
    points: synthesizeRamanSpectrum(
      804,
      [
        { center: 144, intensity: 4900, fwhm: 13, eta: 0.8 },
        { center: 399, intensity: 980, fwhm: 22, eta: 0.72 },
        { center: 516, intensity: 1120, fwhm: 25, eta: 0.7 },
        { center: 639, intensity: 1460, fwhm: 24, eta: 0.72 },
      ],
      {
        start: 80,
        end: 800,
        step: 1,
        bgFn: (x) => 140 + 260 * Math.exp(-(x - 80) / 260) + 0.06 * (x - 80),
        noiseStd: 11,
      }
    ),
  },
];

// ============================================================================
// LINEAR SOLVER FOR POLYNOMIAL & LEVENBERG-MARQUARDT
// ============================================================================

function solveLinearSystem(matrix: number[][], rhs: number[]): number[] | null {
  const n = rhs.length;
  const aug = matrix.map((row, i) => [...row, rhs[i]]);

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
    for (let j = col; j <= n; j++) aug[col][j] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (Math.abs(factor) < 1e-18) continue;
      for (let j = col; j <= n; j++) {
        aug[r][j] -= factor * aug[col][j];
      }
    }
  }

  return aug.map((row) => row[n]);
}

// ============================================================================
// FLUORESCENCE BASELINE REMOVAL (MODPOLY & PIECEWISE LINEAR)
// ============================================================================

/**
 * Lieber & Mahadevan-Jansen Modified Multi-Polynomial Fitting (ModPoly):
 * Fits a degree-d polynomial to the spectrum, iteratively replacing points above
 * the polynomial with the fitted value so sharp Raman peaks do not pull the
 * fluorescence baseline upward.
 */
export function computeModPolyBaseline(
  points: Point2D[],
  degree: ModPolyDegree = 3,
  maxIterations = 40
): RamanBaselineResult {
  if (points.length <= degree + 2) {
    return {
      baseline: points.map((p) => ({ x: p.x, y: 0 })),
      corrected: points,
    };
  }

  const sorted = [...points]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  const n = sorted.length;
  if (n <= degree + 2) {
    return { baseline: sorted.map((p) => ({ x: p.x, y: 0 })), corrected: sorted };
  }

  const minX = sorted[0].x;
  const maxX = sorted[n - 1].x;
  const halfSpan = (maxX - minX) / 2 || 1;
  const midX = (minX + maxX) / 2;

  // Normalize x to u in [-1, 1] for stable Vandermonde normal equations
  const u = new Float64Array(n);
  const yOrig = new Float64Array(n);
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    u[i] = (sorted[i].x - midX) / halfSpan;
    yOrig[i] = sorted[i].y;
    if (yOrig[i] < minY) minY = yOrig[i];
    if (yOrig[i] > maxY) maxY = yOrig[i];
  }
  const ySpan = Math.max(1e-6, maxY - minY);

  const m = degree + 1;
  // Precompute Vandermonde powers and Gram matrix X^T X (constant across iterations!)
  const powU: Float64Array[] = Array.from({ length: m }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    powU[0][i] = 1;
    for (let p = 1; p < m; p++) {
      powU[p][i] = powU[p - 1][i] * u[i];
    }
  }

  const XtX: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
  for (let r = 0; r < m; r++) {
    for (let c = r; c < m; c++) {
      let acc = 0;
      for (let i = 0; i < n; i++) {
        acc += powU[r][i] * powU[c][i];
      }
      XtX[r][c] = acc;
      XtX[c][r] = acc;
    }
    XtX[r][r] += 1e-10;
  }

  const yWork = new Float64Array(yOrig);
  let yFit = new Float64Array(n);

  for (let iter = 0; iter < maxIterations; iter++) {
    const Xty = new Array<number>(m).fill(0);
    for (let r = 0; r < m; r++) {
      let acc = 0;
      for (let i = 0; i < n; i++) {
        acc += powU[r][i] * yWork[i];
      }
      Xty[r] = acc;
    }

    const coeffs = solveLinearSystem(XtX, Xty);
    if (!coeffs) break;

    const nextFit = new Float64Array(n);
    let maxDelta = 0;
    for (let i = 0; i < n; i++) {
      let val = 0;
      for (let p = 0; p < m; p++) val += coeffs[p] * powU[p][i];
      nextFit[i] = val;
      if (iter > 0) {
        const d = Math.abs(val - yFit[i]);
        if (d > maxDelta) maxDelta = d;
      }
      // Clip points above fitted polynomial (ModPoly criterion)
      if (yWork[i] > val) {
        yWork[i] = val;
      }
    }
    yFit = nextFit;
    if (iter > 0 && maxDelta < ySpan * 1e-4) {
      break;
    }
  }

  const baseline: Point2D[] = sorted.map((p, i) => ({ x: p.x, y: yFit[i] }));
  const corrected: Point2D[] = sorted.map((p, i) => ({
    x: p.x,
    y: Math.max(0, yOrig[i] - yFit[i]),
  }));

  return { baseline, corrected };
}

/**
 * Piecewise-linear lower-envelope baseline for Raman spectra.
 */
export function computePiecewiseLinearRamanBaseline(
  points: Point2D[],
  segments = 14
): RamanBaselineResult {
  if (points.length < 6) {
    return {
      baseline: points.map((p) => ({ x: p.x, y: 0 })),
      corrected: points,
    };
  }

  const sorted = [...points]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  const n = sorted.length;
  const actualSegs = Math.max(3, Math.min(segments, Math.floor(n / 5)));
  const anchors: Point2D[] = [];

  for (let s = 0; s < actualSegs; s++) {
    const start = Math.floor((s * n) / actualSegs);
    const end = Math.max(start + 1, Math.floor(((s + 1) * n) / actualSegs));
    let minPt = sorted[start];
    for (let i = start + 1; i < end; i++) {
      if (sorted[i].y < minPt.y) minPt = sorted[i];
    }
    anchors.push(minPt);
  }

  const evalAnchor = (x: number): number => {
    if (x <= anchors[0].x) return anchors[0].y;
    const last = anchors[anchors.length - 1];
    if (x >= last.x) return last.y;
    for (let j = 0; j < anchors.length - 1; j++) {
      const a = anchors[j];
      const b = anchors[j + 1];
      if (x >= a.x && x <= b.x) {
        const dx = b.x - a.x;
        const t = dx > 1e-12 ? (x - a.x) / dx : 0;
        return a.y + t * (b.y - a.y);
      }
    }
    return last.y;
  };

  const baseline = sorted.map((p) => ({ x: p.x, y: evalAnchor(p.x) }));
  const corrected = sorted.map((p, i) => ({
    x: p.x,
    y: Math.max(0, p.y - baseline[i].y),
  }));

  return { baseline, corrected };
}

export function preprocessRamanSpectrum(
  points: Point2D[],
  options: {
    sgWindow: SavitzkyGolayWindow;
    baselineMode: RamanBaselineMode;
    modPolyDegree: ModPolyDegree;
    normalize: boolean;
  }
): {
  smoothed: Point2D[];
  baseline: Point2D[];
  processed: Point2D[];
} {
  const sorted = [...points]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  const smoothed =
    options.sgWindow !== 0 ? applySavitzkyGolaySmoothing(sorted, options.sgWindow) : sorted;

  let baseline: Point2D[] = [];
  let corrected = smoothed;

  if (options.baselineMode === 'modpoly') {
    const res = computeModPolyBaseline(smoothed, options.modPolyDegree);
    baseline = res.baseline;
    corrected = res.corrected;
  } else if (options.baselineMode === 'piecewise-linear') {
    const res = computePiecewiseLinearRamanBaseline(smoothed, 14);
    baseline = res.baseline;
    corrected = res.corrected;
  }

  const processed = options.normalize ? normalizePattern(corrected) : corrected;
  return { smoothed, baseline, processed };
}

// ============================================================================
// RAMAN 1/2/3-PEAK PSEUDO-VOIGT DECONVOLUTION (LEVENBERG-MARQUARDT)
// ============================================================================

export function deconvolveRamanWindow(params: {
  points: Point2D[];
  minShift: number;
  maxShift: number;
  peakCount: 1 | 2 | 3;
  model?: PeakProfileModel;
  initialEta?: number;
  maxIterations?: number;
}): RamanDeconvolutionResult {
  const {
    points,
    minShift,
    maxShift,
    peakCount,
    model = 'pseudo-voigt',
    initialEta = 0.65,
    maxIterations = 120,
  } = params;

  const empty = (error: string): RamanDeconvolutionResult => ({
    valid: false,
    error,
    peakCount,
    components: [],
    compositeCurve: [],
    baselineCurve: [],
    residualCurve: [],
    fitRSquared: NaN,
    rmseIntensity: NaN,
  });

  if (minShift >= maxShift) {
    return empty('Peak window minimum must be less than maximum.');
  }

  const windowPts = points
    .filter((p) => p.x >= minShift && p.x <= maxShift && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);

  const minPtsNeeded = peakCount * 4 + 2;
  if (windowPts.length < minPtsNeeded) {
    return empty(
      `Need at least ${minPtsNeeded} data points in window for ${peakCount}-peak Raman fit.`
    );
  }

  // Local linear baseline anchored on window edges
  const edgeN = Math.max(1, Math.min(4, Math.floor(windowPts.length / 6)));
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
  const winWidth = maxShift - minShift;

  let maxNet = -Infinity;
  for (let i = 0; i < n; i++) {
    if (netPts[i].y > maxNet) maxNet = netPts[i].y;
  }
  if (maxNet <= 1e-9) {
    return empty('No positive Raman band signal above local baseline in selected window.');
  }

  // Seed peak centers from distinct local maxima inside the window
  const minSep = Math.max(winWidth * 0.06, Math.min(28, winWidth / (peakCount * 3.2)));
  const localMax: Array<{ x: number; y: number }> = [];
  for (let i = 1; i < n - 1; i++) {
    if (
      netPts[i].y >= netPts[i - 1].y &&
      netPts[i].y > netPts[i + 1].y &&
      netPts[i].y > maxNet * 0.08
    ) {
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

  for (let k = seedCenters.length; k < peakCount; k++) {
    const candidates = Array.from({ length: peakCount + 2 }, (_, idx) => {
      const frac = (idx + 1) / (peakCount + 3);
      return minShift + frac * winWidth;
    });
    let bestX = minShift + ((k + 1) / (peakCount + 1)) * winWidth;
    let bestDist = -1;
    for (const cx of candidates) {
      const d =
        seedCenters.length === 0
          ? winWidth
          : Math.min(...seedCenters.map((s) => Math.abs(s.x0 - cx)));
      if (d > bestDist) {
        bestDist = d;
        bestX = cx;
      }
    }
    let nearY = maxNet * 0.4;
    let minD = Infinity;
    for (const p of netPts) {
      const d = Math.abs(p.x - bestX);
      if (d < minD) {
        minD = d;
        nearY = Math.max(maxNet * 0.12, p.y);
      }
    }
    seedCenters.push({ x0: bestX, amp: nearY });
  }
  seedCenters.sort((a, b) => a.x0 - b.x0);

  // Estimate initial FWHM from half-max crossing for single peak, or proportional for multi-peak
  let initW = Math.max(3, Math.min(winWidth * 0.35, winWidth / (peakCount * 3.2)));
  if (peakCount === 1) {
    let apexIdx = 0;
    for (let i = 1; i < n; i++) {
      if (netPts[i].y > netPts[apexIdx].y) apexIdx = i;
    }
    const halfMax = netPts[apexIdx].y * 0.5;
    let leftHalf = netPts[0].x;
    for (let i = apexIdx; i >= 0; i--) {
      if (netPts[i].y <= halfMax) {
        leftHalf = netPts[i].x;
        break;
      }
    }
    let rightHalf = netPts[n - 1].x;
    for (let i = apexIdx; i < n; i++) {
      if (netPts[i].y <= halfMax) {
        rightHalf = netPts[i].x;
        break;
      }
    }
    const est = rightHalf - leftHalf;
    if (Number.isFinite(est) && est > 2 && est < winWidth * 0.85) {
      initW = est;
    }
  }

  const optimizeEta = model === 'pseudo-voigt';
  const stride = optimizeEta ? 4 : 3;
  const totalParams = peakCount * stride;

  let theta = new Array<number>(totalParams);
  for (let k = 0; k < peakCount; k++) {
    const base = k * stride;
    theta[base] = seedCenters[k].x0;
    theta[base + 1] = seedCenters[k].amp;
    theta[base + 2] = initW;
    if (optimizeEta) theta[base + 3] = Math.max(0, Math.min(1, initialEta));
  }

  const minW = Math.max(1.5, winWidth * 0.004);
  const maxW = winWidth * 0.92;
  const edgePad = Math.min(2, winWidth * 0.01);

  const clampParams = (p: number[]): number[] => {
    const out = [...p];
    for (let k = 0; k < peakCount; k++) {
      const base = k * stride;
      out[base] = Math.max(minShift + edgePad, Math.min(maxShift - edgePad, out[base]));
      out[base + 1] = Math.max(maxNet * 0.005, Math.min(maxNet * 3.5, out[base + 1]));
      out[base + 2] = Math.max(minW, Math.min(maxW, out[base + 2]));
      if (optimizeEta) out[base + 3] = Math.max(0, Math.min(1, out[base + 3]));
    }
    return out;
  };

  const evalComposite = (x: number, p: number[]): number => {
    let sum = 0;
    for (let k = 0; k < peakCount; k++) {
      const base = k * stride;
      const etaK = optimizeEta ? p[base + 3] : initialEta;
      sum += evalPeakProfile(x, p[base], p[base + 2], p[base + 1], model, etaK);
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
  const epsFor = (idx: number): number => {
    const mod = idx % stride;
    if (mod === 0) return Math.max(1e-3, winWidth * 1e-4);
    if (mod === 1) return Math.max(1e-4, Math.abs(theta[idx]) * 1e-4);
    if (mod === 2) return Math.max(1e-3, winWidth * 1e-4);
    return 1e-3;
  };

  for (let iter = 0; iter < maxIterations; iter++) {
    const JtJ: number[][] = Array.from({ length: totalParams }, () =>
      new Array<number>(totalParams).fill(0)
    );
    const Jtr = new Array<number>(totalParams).fill(0);

    for (let i = 0; i < n; i++) {
      const xi = netPts[i].x;
      const fi = evalComposite(xi, theta);
      const ri = netPts[i].y - fi;

      const jacRow = new Array<number>(totalParams);
      for (let j = 0; j < totalParams; j++) {
        const h = epsFor(j);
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
      for (let c = 0; c < r; c++) JtJ[r][c] = JtJ[c][r];
      JtJ[r][r] += damping * Math.max(1e-6, JtJ[r][r]);
    }

    const step = solveLinearSystem(JtJ, Jtr);
    if (!step) {
      damping *= 5;
      if (damping > 1e8) break;
      continue;
    }

    const candidate = clampParams(theta.map((v, j) => v + step[j]));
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

  const rawComps: Array<{
    shift0: number;
    amplitude: number;
    fwhm: number;
    eta: number;
    area: number;
  }> = [];

  for (let k = 0; k < peakCount; k++) {
    const base = k * stride;
    const shift0 = theta[base];
    const amp = theta[base + 1];
    const fwhm = theta[base + 2];
    const etaK = optimizeEta ? theta[base + 3] : model === 'lorentzian' ? 1 : 0;
    const area = computePeakArea(amp, fwhm, model, etaK);
    rawComps.push({ shift0, amplitude: amp, fwhm, eta: etaK, area });
  }
  rawComps.sort((a, b) => a.shift0 - b.shift0);

  const totalArea = rawComps.reduce((acc, c) => acc + c.area, 0) || 1;
  const curveSteps = 120;
  const xsGrid = Array.from(
    { length: curveSteps + 1 },
    (_, i) => minShift + (i / curveSteps) * winWidth
  );

  const components: RamanDeconvComponent[] = rawComps.map((c, idx) => ({
    index: idx + 1,
    shift0: c.shift0,
    amplitude: c.amplitude,
    fwhm: c.fwhm,
    eta: c.eta,
    area: c.area,
    areaPct: (c.area / totalArea) * 100,
    curve: xsGrid.map((x) => ({
      x,
      y: baselineAt(x) + evalPeakProfile(x, c.shift0, c.fwhm, c.amplitude, model, c.eta),
    })),
  }));

  const compositeCurve: Point2D[] = xsGrid.map((x) => {
    let sum = baselineAt(x);
    for (const c of rawComps) {
      sum += evalPeakProfile(x, c.shift0, c.fwhm, c.amplitude, model, c.eta);
    }
    return { x, y: sum };
  });

  const baselineCurve: Point2D[] = [
    { x: minShift, y: baselineAt(minShift) },
    { x: maxShift, y: baselineAt(maxShift) },
  ];

  let meanNet = 0;
  for (let i = 0; i < n; i++) meanNet += netPts[i].y;
  meanNet /= n;
  let ssTot = 0;
  let ssRes = 0;
  const residualCurve: Point2D[] = windowPts.map((p, i) => {
    let predNet = 0;
    for (const c of rawComps) {
      predNet += evalPeakProfile(p.x, c.shift0, c.fwhm, c.amplitude, model, c.eta);
    }
    const r = netPts[i].y - predNet;
    ssRes += r * r;
    const dMean = netPts[i].y - meanNet;
    ssTot += dMean * dMean;
    return { x: p.x, y: r };
  });

  const fitRSquared = ssTot > 1e-12 ? Math.max(0, Math.min(1, 1 - ssRes / ssTot)) : 1;

  return {
    valid: true,
    peakCount,
    components,
    compositeCurve,
    baselineCurve,
    residualCurve,
    fitRSquared,
    rmseIntensity: Math.sqrt(ssRes / n),
  };
}

// ============================================================================
// AUTO-PEAK FINDER & CANÇADO BAND RATIO CALCULATOR
// ============================================================================

export function detectRamanPeaks(params: {
  points: Point2D[];
  prominencePct: number;
  referenceModes?: RamanReferenceMode[];
  minSeparationCm?: number;
}): DetectedRamanPeak[] {
  const { points, prominencePct, referenceModes = [], minSeparationCm = 18 } = params;
  if (points.length < 9) return [];

  const sorted = [...points]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);
  const { corrected: netPts } = computePiecewiseLinearRamanBaseline(sorted, 14);
  const n = netPts.length;

  let maxNet = 0;
  for (let i = 0; i < n; i++) {
    if (netPts[i].y > maxNet) maxNet = netPts[i].y;
  }
  if (maxNet <= 1e-9) return [];

  const promThreshold = (Math.max(1, prominencePct) / 100) * maxNet;
  interface RawCand {
    idx: number;
    x: number;
    netY: number;
    prominence: number;
  }
  const candidates: RawCand[] = [];

  for (let i = 1; i < n - 1; i++) {
    const y = netPts[i].y;
    if (y < promThreshold) continue;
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

  // Non-maximum suppression
  candidates.sort((a, b) => b.netY - a.netY);
  const kept: RawCand[] = [];
  for (const c of candidates) {
    if (kept.every((k) => Math.abs(k.x - c.x) >= minSeparationCm)) {
      kept.push(c);
    }
  }
  kept.sort((a, b) => a.x - b.x);

  const minDataX = sorted[0].x;
  const maxDataX = sorted[n - 1].x;

  return kept.map((c, idx) => {
    const prevX = idx > 0 ? kept[idx - 1].x : minDataX;
    const nextX = idx < kept.length - 1 ? kept[idx + 1].x : maxDataX;

    // Walk to half-maximum to estimate band width & adaptive fit window
    const halfLevel = c.netY * 0.5;
    let leftHalfX = c.x - 10;
    for (let j = c.idx - 1; j >= 0; j--) {
      if (netPts[j].y <= halfLevel) {
        leftHalfX = netPts[j].x;
        break;
      }
    }
    let rightHalfX = c.x + 10;
    for (let j = c.idx + 1; j < n; j++) {
      if (netPts[j].y <= halfLevel) {
        rightHalfX = netPts[j].x;
        break;
      }
    }
    const rawFwhm = Math.max(4, rightHalfX - leftHalfX);

    const leftCap = idx > 0 ? Math.max(18, (c.x - prevX) * 0.48) : 220;
    const rightCap = idx < kept.length - 1 ? Math.max(18, (nextX - c.x) * 0.48) : 220;
    const halfWinL = Math.min(leftCap, Math.max(25, rawFwhm * 1.9));
    const halfWinR = Math.min(rightCap, Math.max(25, rawFwhm * 1.9));

    const winMin = Math.round(Math.max(minDataX, c.x - halfWinL));
    const winMax = Math.round(Math.min(maxDataX, c.x + halfWinR));

    const fit = deconvolveRamanWindow({
      points: sorted,
      minShift: winMin,
      maxShift: winMax,
      peakCount: 1,
      model: 'pseudo-voigt',
      initialEta: 0.7,
      maxIterations: 60,
    });
    const comp = fit.valid ? fit.components[0] : null;
    const shiftCm = comp ? comp.shift0 : c.x;

    // Auto-match reference vibrational mode within ±22 cm^-1
    let modeLabel: string | undefined;
    let bestModeDist = 22;
    for (const m of referenceModes) {
      const d = Math.abs(m.shiftCm - shiftCm);
      if (d <= bestModeDist) {
        bestModeDist = d;
        modeLabel = m.label;
      }
    }

    return {
      id: `raman-pk-${idx}-${Math.round(shiftCm)}`,
      shiftCm,
      amplitude: comp ? comp.amplitude : c.netY,
      area: comp ? comp.area : computePeakArea(c.netY, rawFwhm, 'pseudo-voigt', 0.7),
      relIntensityPct: (c.netY / maxNet) * 100,
      prominencePct: (c.prominence / maxNet) * 100,
      fwhmCm: comp ? comp.fwhm : rawFwhm,
      windowMin: winMin,
      windowMax: winMax,
      modeLabel,
    };
  });
}

/**
 * Cançado equation for in-plane crystallite size La of nanographite / disordered sp² carbon:
 *   La (nm) = (2.4e-10) * (lambda_L^4) * (I_D / I_G)^(-1)
 * where lambda_L is the laser excitation wavelength in nm.
 */
export function computeCancadoLaNm(lambdaLaserNm: number, idOverIg: number): number | null {
  if (
    !Number.isFinite(lambdaLaserNm) ||
    lambdaLaserNm <= 0 ||
    !Number.isFinite(idOverIg) ||
    idOverIg <= 1e-9
  ) {
    return null;
  }
  return 2.4e-10 * Math.pow(lambdaLaserNm, 4) * (1 / idOverIg);
}

export function isCarbonDBand(shiftCm: number): boolean {
  return shiftCm >= 1300 && shiftCm <= 1400;
}

export function isCarbonGBand(shiftCm: number): boolean {
  return shiftCm >= 1550 && shiftCm <= 1620;
}

export function computeRamanBandRatio(
  bandA: { shiftCm: number; amplitude: number; area: number } | null,
  bandB: { shiftCm: number; amplitude: number; area: number } | null,
  lambdaLaserNm: number
): RamanBandRatioResult {
  if (
    !bandA ||
    !bandB ||
    !Number.isFinite(bandA.amplitude) ||
    !Number.isFinite(bandB.amplitude) ||
    bandB.amplitude <= 1e-12
  ) {
    return {
      valid: false,
      heightRatio: null,
      areaRatio: null,
      isCarbonDGRatio: false,
      idOverIgHeight: null,
      idOverIgArea: null,
      laNm: null,
      laAreaNm: null,
    };
  }

  const heightRatio = bandA.amplitude / bandB.amplitude;
  const areaRatio =
    Number.isFinite(bandA.area) && Number.isFinite(bandB.area) && bandB.area > 1e-12
      ? bandA.area / bandB.area
      : null;

  const aIsD = isCarbonDBand(bandA.shiftCm);
  const bIsG = isCarbonGBand(bandB.shiftCm);
  const aIsG = isCarbonGBand(bandA.shiftCm);
  const bIsD = isCarbonDBand(bandB.shiftCm);

  let isCarbonDGRatio = false;
  let idOverIgHeight: number | null = null;
  let idOverIgArea: number | null = null;
  let laNm: number | null = null;
  let laAreaNm: number | null = null;

  if (aIsD && bIsG) {
    isCarbonDGRatio = true;
    idOverIgHeight = heightRatio;
    idOverIgArea = areaRatio;
  } else if (aIsG && bIsD) {
    isCarbonDGRatio = true;
    idOverIgHeight = bandB.amplitude / Math.max(1e-12, bandA.amplitude);
    idOverIgArea =
      bandA.area > 1e-12 && bandB.area > 1e-12 ? bandB.area / bandA.area : null;
  }

  if (isCarbonDGRatio && idOverIgHeight !== null) {
    laNm = computeCancadoLaNm(lambdaLaserNm, idOverIgHeight);
    if (idOverIgArea !== null) {
      laAreaNm = computeCancadoLaNm(lambdaLaserNm, idOverIgArea);
    }
  }

  return {
    valid: true,
    heightRatio,
    areaRatio,
    isCarbonDGRatio,
    idOverIgHeight,
    idOverIgArea,
    laNm,
    laAreaNm,
  };
}
