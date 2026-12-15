import type { Point2D } from './regression';
import { applySavitzkyGolaySmoothing, type SavitzkyGolayWindow } from './xrd';

export type FtirScaleMode = 'transmittance' | 'absorbance';
export type FtirBaselineMode = 'none' | 'linear';
export type FtirMaterialFamily = 'auto' | 'silica' | 'oxides' | 'carbon' | 'carbonates';

export const FTIR_MATERIAL_FAMILIES: Array<{
  value: FtirMaterialFamily;
  label: string;
  shortLabel: string;
}> = [
  { value: 'auto', label: 'Auto / General', shortLabel: 'Auto' },
  { value: 'silica', label: 'Silica / Silicates', shortLabel: 'Silica' },
  { value: 'oxides', label: 'Transition-Metal Oxides', shortLabel: 'Oxides' },
  { value: 'carbon', label: 'Carbon / Organics', shortLabel: 'Carbon' },
  { value: 'carbonates', label: 'Carbonates / Hydroxides', shortLabel: 'Carbonates' },
];

export interface FtirFunctionalGroup {
  id: string;
  label: string;
  shortLabel: string;
  minCm: number;
  maxCm: number;
  color: string;
  description: string;
}

export interface FtirPreset {
  id: string;
  name: string;
  subtitle: string;
  inputMode: FtirScaleMode;
  defaultMaterialFamily: FtirMaterialFamily;
  defaultWindow: [number, number];
  defaultActiveGroups: string[];
  points: Point2D[];
}

export interface FtirDetectedBand {
  id: string;
  wavenumber: number;
  intensity: number;
  prominence: number;
  fwhm: number;
  windowMin: number;
  windowMax: number;
  suggestedGroup: string;
}

export interface FtirBandAnalysis {
  centerCm: number;
  intensity: number;
  fwhmCm: number;
  integratedAreaAbsCm: number;
  suggestedGroup: string;
  localBaselinePts: Point2D[];
  windowPts: Point2D[];
}

export interface FtirPreprocessOptions {
  inputMode: FtirScaleMode;
  displayMode: FtirScaleMode;
  baselineMode: FtirBaselineMode;
  sgWindow: SavitzkyGolayWindow;
}

export interface FtirPreprocessResult {
  displayPts: Point2D[];
  absorbancePts: Point2D[];
  baselinePts: Point2D[];
}

export const FTIR_FUNCTIONAL_GROUPS: FtirFunctionalGroup[] = [
  {
    id: 'oh',
    label: 'O–H stretch (3200–3650 cm⁻¹)',
    shortLabel: 'O–H',
    minCm: 3200,
    maxCm: 3650,
    color: '#2563EB',
    description: 'Hydrogen-bonded hydroxyl stretching (surface silanols, adsorbed H₂O, alcohols)',
  },
  {
    id: 'ch',
    label: 'C–H stretch (2850–3000 cm⁻¹)',
    shortLabel: 'C–H',
    minCm: 2850,
    maxCm: 3000,
    color: '#0D9488',
    description: 'Aliphatic sp³ C–H symmetric and asymmetric stretching',
  },
  {
    id: 'co-double',
    label: 'C=O stretch (1680–1760 cm⁻¹)',
    shortLabel: 'C=O',
    minCm: 1680,
    maxCm: 1760,
    color: '#D97706',
    description: 'Carboxylic acid, ketone, aldehyde, and ester carbonyl stretching',
  },
  {
    id: 'cc-h2o',
    label: 'C=C / H₂O (1580–1660 cm⁻¹)',
    shortLabel: 'C=C / H₂O',
    minCm: 1580,
    maxCm: 1660,
    color: '#059669',
    description: 'Aromatic sp² C=C skeletal vibration and H–O–H bending of adsorbed water',
  },
  {
    id: 'carbonate',
    label: 'CO₃²⁻ (1350–1500 cm⁻¹)',
    shortLabel: 'CO₃²⁻',
    minCm: 1350,
    maxCm: 1500,
    color: '#9333EA',
    description: 'Surface carbonate asymmetric stretching and C–OH / C–H deformation',
  },
  {
    id: 'co-sio',
    label: 'C–O / Si–O–Si (1000–1250 cm⁻¹)',
    shortLabel: 'C–O / Si–O–Si',
    minCm: 1000,
    maxCm: 1250,
    color: '#DC2626',
    description: 'Siloxane Si–O–Si asymmetric stretch and epoxy/alkoxy C–O stretching',
  },
  {
    id: 'mo-lattice',
    label: 'M–O lattice (400–750 cm⁻¹)',
    shortLabel: 'M–O',
    minCm: 400,
    maxCm: 750,
    color: '#4F46E5',
    description: 'Transition-metal–oxygen (Co–O, Fe–O, Ti–O) and Si–O bending lattice modes',
  },
];

interface FamilyBandRule {
  minCm: number;
  maxCm: number;
  label: string;
  color: string;
}

const FAMILY_BAND_RULES: Record<Exclude<FtirMaterialFamily, 'auto'>, FamilyBandRule[]> = {
  silica: [
    { minCm: 3200, maxCm: 3650, label: 'O–H stretch (silanol / H₂O)', color: '#2563EB' },
    { minCm: 1600, maxCm: 1660, label: 'H–O–H bend (adsorbed H₂O)', color: '#059669' },
    { minCm: 1000, maxCm: 1250, label: 'Si–O–Si asym. stretch', color: '#DC2626' },
    { minCm: 900, maxCm: 985, label: 'Si–OH stretch', color: '#0D9488' },
    { minCm: 780, maxCm: 830, label: 'Si–O–Si sym. stretch', color: '#D97706' },
    { minCm: 760, maxCm: 860, label: 'Si–O–Si sym. stretch', color: '#D97706' },
    { minCm: 440, maxCm: 500, label: 'Si–O–Si rock / bend', color: '#4F46E5' },
    { minCm: 400, maxCm: 560, label: 'Si–O–Si rock / bend', color: '#4F46E5' },
  ],
  oxides: [
    { minCm: 3200, maxCm: 3650, label: 'O–H stretch (surface OH / H₂O)', color: '#2563EB' },
    { minCm: 1580, maxCm: 1660, label: 'H–O–H bend (adsorbed H₂O)', color: '#059669' },
    { minCm: 1350, maxCm: 1500, label: 'Surface CO₃²⁻', color: '#9333EA' },
    { minCm: 400, maxCm: 750, label: 'M–O lattice stretch', color: '#4F46E5' },
  ],
  carbon: [
    { minCm: 3200, maxCm: 3650, label: 'O–H stretch', color: '#2563EB' },
    { minCm: 2850, maxCm: 3000, label: 'C–H stretch', color: '#0D9488' },
    { minCm: 1680, maxCm: 1760, label: 'C=O stretch', color: '#D97706' },
    { minCm: 1580, maxCm: 1660, label: 'Aromatic C=C', color: '#059669' },
    { minCm: 1350, maxCm: 1500, label: 'C–OH / C–H deform.', color: '#9333EA' },
    { minCm: 1000, maxCm: 1250, label: 'C–O (epoxy / alkoxy)', color: '#DC2626' },
  ],
  carbonates: [
    { minCm: 3200, maxCm: 3650, label: 'O–H stretch (hydroxide)', color: '#2563EB' },
    { minCm: 1580, maxCm: 1660, label: 'H–O–H bend', color: '#059669' },
    { minCm: 1350, maxCm: 1500, label: 'CO₃²⁻ asym. stretch (ν₃)', color: '#9333EA' },
    { minCm: 840, maxCm: 900, label: 'CO₃²⁻ out-of-plane bend (ν₂)', color: '#D97706' },
    { minCm: 680, maxCm: 760, label: 'CO₃²⁻ in-plane bend (ν₄)', color: '#4F46E5' },
    { minCm: 400, maxCm: 650, label: 'M–O / M–OH lattice', color: '#4F46E5' },
  ],
};

export function suggestFtirFunctionalGroup(
  wavenumberCm: number,
  family: FtirMaterialFamily = 'auto'
): string {
  if (family !== 'auto') {
    const rules = FAMILY_BAND_RULES[family];
    for (const rule of rules) {
      if (wavenumberCm >= rule.minCm && wavenumberCm <= rule.maxCm) {
        return rule.label;
      }
    }
  }
  for (const g of FTIR_FUNCTIONAL_GROUPS) {
    if (wavenumberCm >= g.minCm && wavenumberCm <= g.maxCm) {
      return g.shortLabel;
    }
  }
  if (wavenumberCm >= 760 && wavenumberCm <= 860) {
    return 'Si–O–Si sym.';
  }
  return 'Unassigned';
}

export function getFtirFunctionalGroupColor(groupLabel: string): string {
  const general = FTIR_FUNCTIONAL_GROUPS.find((g) => g.shortLabel === groupLabel);
  if (general) return general.color;
  for (const rules of Object.values(FAMILY_BAND_RULES)) {
    const found = rules.find((r) => r.label === groupLabel);
    if (found) return found.color;
  }
  if (groupLabel.includes('Si–O–Si sym')) return '#D97706';
  return '#8A8A84';
}

export function transmittanceToAbsorbance(transmittancePct: number): number {
  const clamped = Math.max(transmittancePct, 0.01);
  return Math.max(0, -Math.log10(clamped / 100));
}

export function absorbanceToTransmittance(absorbance: number): number {
  const clamped = Math.max(0, absorbance);
  return 100 * Math.pow(10, -clamped);
}

function deterministicNoise(seed: number, idx: number): number {
  const x = Math.sin(seed * 127.1 + idx * 311.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

interface SynthBandSpec {
  center: number;
  ampAbs: number;
  fwhm: number;
  eta?: number; // Lorentzian fraction
}

function evalSynthVoigt(x: number, spec: SynthBandSpec): number {
  const eta = spec.eta ?? 0.55;
  const half = Math.max(spec.fwhm / 2, 1e-6);
  const dx = x - spec.center;
  const g = Math.exp(-Math.LN2 * (dx / half) * (dx / half));
  const l = 1 / (1 + (dx / half) * (dx / half));
  return spec.ampAbs * (eta * l + (1 - eta) * g);
}

function generateFtirTransmittanceSpectrum(
  bands: SynthBandSpec[],
  baselineFn: (wn: number) => number,
  noiseAmpPct: number,
  seed: number,
  minCm = 400,
  maxCm = 4000,
  stepCm = 4
): Point2D[] {
  const pts: Point2D[] = [];
  let idx = 0;
  for (let wn = minCm; wn <= maxCm + 1e-6; wn += stepCm) {
    let abs = baselineFn(wn);
    for (const b of bands) {
      abs += evalSynthVoigt(wn, b);
    }
    const baseT = absorbanceToTransmittance(abs);
    const noisyT = Math.min(100, Math.max(0.5, baseT + deterministicNoise(seed, idx) * noiseAmpPct));
    pts.push({ x: Number(wn.toFixed(1)), y: Number(noisyT.toFixed(3)) });
    idx += 1;
  }
  return pts;
}

export const FTIR_PRESETS: FtirPreset[] = [
  {
    id: 'silica-sio2',
    name: 'Hydroxylated Silica (SiO₂)',
    subtitle: 'O–H (3420), H₂O (1630), asym. Si–O–Si (1095), sym. Si–O–Si (805), Si–O bend (468 cm⁻¹)',
    inputMode: 'transmittance',
    defaultMaterialFamily: 'silica',
    defaultWindow: [920, 1290],
    defaultActiveGroups: ['oh', 'cc-h2o', 'co-sio', 'mo-lattice'],
    points: generateFtirTransmittanceSpectrum(
      [
        { center: 3420, ampAbs: 0.42, fwhm: 260, eta: 0.45 },
        { center: 1630, ampAbs: 0.19, fwhm: 75, eta: 0.5 },
        { center: 1205, ampAbs: 0.25, fwhm: 95, eta: 0.4 },
        { center: 1095, ampAbs: 0.96, fwhm: 120, eta: 0.55 },
        { center: 805, ampAbs: 0.34, fwhm: 58, eta: 0.6 },
        { center: 468, ampAbs: 0.65, fwhm: 62, eta: 0.6 },
      ],
      (wn) => 0.025 + 0.032 * ((4000 - wn) / 3600),
      0.22,
      71
    ),
  },
  {
    id: 'co3o4-spinel-ftir',
    name: 'Co₃O₄ Spinel Oxide',
    subtitle: 'Co²⁺–O tetrahedral (662 cm⁻¹) & Co³⁺–O octahedral (570 cm⁻¹) lattice stretches',
    inputMode: 'transmittance',
    defaultMaterialFamily: 'oxides',
    defaultWindow: [490, 740],
    defaultActiveGroups: ['oh', 'mo-lattice'],
    points: generateFtirTransmittanceSpectrum(
      [
        { center: 3440, ampAbs: 0.24, fwhm: 230, eta: 0.45 },
        { center: 1635, ampAbs: 0.14, fwhm: 72, eta: 0.5 },
        { center: 1412, ampAbs: 0.12, fwhm: 95, eta: 0.5 },
        { center: 662, ampAbs: 0.85, fwhm: 56, eta: 0.6 },
        { center: 570, ampAbs: 0.94, fwhm: 64, eta: 0.6 },
      ],
      (wn) => 0.03 + 0.038 * ((4000 - wn) / 3600),
      0.24,
      83
    ),
  },
  {
    id: 'graphene-oxide-go',
    name: 'Graphene Oxide (GO)',
    subtitle: 'O–H (3380), carboxyl C=O (1728), aromatic C=C (1620), epoxy/alkoxy C–O (1225, 1055 cm⁻¹)',
    inputMode: 'transmittance',
    defaultMaterialFamily: 'carbon',
    defaultWindow: [1520, 1840],
    defaultActiveGroups: ['oh', 'co-double', 'cc-h2o', 'co-sio'],
    points: generateFtirTransmittanceSpectrum(
      [
        { center: 3380, ampAbs: 0.78, fwhm: 340, eta: 0.4 },
        { center: 2925, ampAbs: 0.15, fwhm: 58, eta: 0.5 },
        { center: 1728, ampAbs: 0.58, fwhm: 62, eta: 0.55 },
        { center: 1620, ampAbs: 0.5, fwhm: 72, eta: 0.55 },
        { center: 1385, ampAbs: 0.32, fwhm: 86, eta: 0.5 },
        { center: 1225, ampAbs: 0.42, fwhm: 76, eta: 0.5 },
        { center: 1055, ampAbs: 0.56, fwhm: 84, eta: 0.55 },
      ],
      (wn) => 0.04 + 0.045 * ((4000 - wn) / 3600),
      0.25,
      97
    ),
  },
];

function computeEdgeLinearBaseline(absPts: Point2D[]): Point2D[] {
  if (absPts.length < 2) return absPts.map((p) => ({ x: p.x, y: 0 }));

  const edgeCount = Math.max(4, Math.min(18, Math.floor(absPts.length * 0.04)));
  const leftSlice = absPts.slice(0, edgeCount);
  const rightSlice = absPts.slice(absPts.length - edgeCount);

  let leftAnchor = leftSlice[0];
  for (const p of leftSlice) {
    if (p.y < leftAnchor.y) leftAnchor = p;
  }

  let rightAnchor = rightSlice[0];
  for (const p of rightSlice) {
    if (p.y < rightAnchor.y) rightAnchor = p;
  }

  const dx = rightAnchor.x - leftAnchor.x;
  const slope = Math.abs(dx) > 1e-9 ? (rightAnchor.y - leftAnchor.y) / dx : 0;

  return absPts.map((p) => ({
    x: p.x,
    y: Math.max(0, leftAnchor.y + slope * (p.x - leftAnchor.x)),
  }));
}

export function preprocessFtirSpectrum(
  rawPoints: Point2D[],
  options: FtirPreprocessOptions
): FtirPreprocessResult {
  const sorted = [...rawPoints]
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x);

  if (sorted.length === 0) {
    return { displayPts: [], absorbancePts: [], baselinePts: [] };
  }

  const rawAbsPts: Point2D[] = sorted.map((p) => ({
    x: p.x,
    y: options.inputMode === 'transmittance' ? transmittanceToAbsorbance(p.y) : Math.max(0, p.y),
  }));

  const smoothedAbs =
    options.sgWindow !== 0
      ? applySavitzkyGolaySmoothing(rawAbsPts, options.sgWindow).map((p) => ({
          x: p.x,
          y: Math.max(0, p.y),
        }))
      : rawAbsPts;

  const linearAbsBaseline =
    options.baselineMode === 'linear'
      ? computeEdgeLinearBaseline(smoothedAbs)
      : smoothedAbs.map((p) => ({ x: p.x, y: 0 }));

  const correctedAbsPts: Point2D[] = smoothedAbs.map((p, i) => ({
    x: p.x,
    y: options.baselineMode === 'linear' ? Math.max(0, p.y - linearAbsBaseline[i].y) : p.y,
  }));

  const displayPts: Point2D[] =
    options.displayMode === 'absorbance'
      ? correctedAbsPts
      : correctedAbsPts.map((p) => ({
          x: p.x,
          y: Number(absorbanceToTransmittance(p.y).toFixed(4)),
        }));

  const baselinePts: Point2D[] =
    options.displayMode === 'absorbance'
      ? linearAbsBaseline
      : linearAbsBaseline.map((p) => ({
          x: p.x,
          y: Number(absorbanceToTransmittance(p.y).toFixed(4)),
        }));

  return {
    displayPts,
    absorbancePts: correctedAbsPts,
    baselinePts,
  };
}

export function detectFtirBands(
  displayPts: Point2D[],
  options: {
    displayMode: FtirScaleMode;
    prominencePct?: number;
    minSeparationCm?: number;
    maxBands?: number;
    materialFamily?: FtirMaterialFamily;
  }
): FtirDetectedBand[] {
  if (displayPts.length < 7) return [];

  const {
    displayMode,
    prominencePct = 8,
    minSeparationCm = 45,
    maxBands = 14,
    materialFamily = 'auto',
  } = options;

  // Map both modes into an upward-pointing band strength signal
  const sig = displayPts.map((p) => (displayMode === 'transmittance' ? 100 - p.y : p.y));

  // Light 5-point moving average solely for candidate index stability
  const smoothSig = sig.map((_, i) => {
    let sum = 0;
    let cnt = 0;
    for (let k = -2; k <= 2; k++) {
      const idx = i + k;
      if (idx >= 0 && idx < sig.length) {
        sum += sig[idx];
        cnt += 1;
      }
    }
    return sum / cnt;
  });

  let sMin = Infinity;
  let sMax = -Infinity;
  for (const v of smoothSig) {
    if (v < sMin) sMin = v;
    if (v > sMax) sMax = v;
  }
  const span = sMax - sMin;
  if (span <= 1e-9) return [];

  const minProm = (prominencePct / 100) * span;
  const xMin = displayPts[0].x;
  const xMax = displayPts[displayPts.length - 1].x;

  interface Candidate {
    index: number;
    prominence: number;
    strength: number;
  }
  const candidates: Candidate[] = [];

  for (let i = 2; i < smoothSig.length - 2; i++) {
    const v = smoothSig[i];
    if (v >= smoothSig[i - 1] && v > smoothSig[i + 1] && v >= smoothSig[i - 2] && v >= smoothSig[i + 2]) {
      let leftMin = v;
      for (let l = i - 1; l >= 0; l--) {
        if (smoothSig[l] < leftMin) leftMin = smoothSig[l];
        if (smoothSig[l] > v) break;
      }

      let rightMin = v;
      for (let r = i + 1; r < smoothSig.length; r++) {
        if (smoothSig[r] < rightMin) rightMin = smoothSig[r];
        if (smoothSig[r] > v) break;
      }

      const prominence = v - Math.max(leftMin, rightMin);
      if (prominence >= minProm) {
        // Refine index in raw signal within ±2 points
        let bestIdx = i;
        for (let k = Math.max(0, i - 2); k <= Math.min(sig.length - 1, i + 2); k++) {
          if (sig[k] > sig[bestIdx]) bestIdx = k;
        }
        candidates.push({ index: bestIdx, prominence, strength: sig[bestIdx] });
      }
    }
  }

  candidates.sort((a, b) => b.prominence - a.prominence);

  const selected: Candidate[] = [];
  for (const c of candidates) {
    const wn = displayPts[c.index].x;
    if (selected.every((s) => Math.abs(displayPts[s.index].x - wn) >= minSeparationCm)) {
      selected.push(c);
      if (selected.length >= maxBands) break;
    }
  }

  const bands: FtirDetectedBand[] = selected.map((c, idx) => {
    const pt = displayPts[c.index];
    const halfLevel = sig[c.index] - c.prominence * 0.5;

    let leftX = pt.x - 20;
    for (let l = c.index; l > 0; l--) {
      if (sig[l] <= halfLevel) {
        const denom = sig[l + 1] - sig[l];
        const frac = Math.abs(denom) > 1e-9 ? (halfLevel - sig[l]) / denom : 0;
        leftX = displayPts[l].x + frac * (displayPts[l + 1].x - displayPts[l].x);
        break;
      }
    }

    let rightX = pt.x + 20;
    for (let r = c.index; r < sig.length - 1; r++) {
      if (sig[r] <= halfLevel) {
        const denom = sig[r - 1] - sig[r];
        const frac = Math.abs(denom) > 1e-9 ? (halfLevel - sig[r]) / denom : 0;
        rightX = displayPts[r].x - frac * (displayPts[r].x - displayPts[r - 1].x);
        break;
      }
    }

    const fwhm = Math.max(12, Math.min(480, rightX - leftX));
    const halfWin = Math.max(55, Math.min(280, fwhm * 1.45));
    const windowMin = Math.max(xMin, Math.round((pt.x - halfWin) / 5) * 5);
    const windowMax = Math.min(xMax, Math.round((pt.x + halfWin) / 5) * 5);

    return {
      id: `ftir-band-${idx}-${Math.round(pt.x)}`,
      wavenumber: pt.x,
      intensity: pt.y,
      prominence: c.prominence,
      fwhm,
      windowMin,
      windowMax,
      suggestedGroup: suggestFtirFunctionalGroup(pt.x, materialFamily),
    };
  });

  // Sort high-to-low wavenumber (standard FTIR 4000 -> 400 cm⁻¹ reading order)
  bands.sort((a, b) => b.wavenumber - a.wavenumber);
  return bands;
}

export function analyzeFtirBandWindow(
  displayPts: Point2D[],
  absorbancePts: Point2D[],
  options: {
    minCm: number;
    maxCm: number;
    displayMode: FtirScaleMode;
    materialFamily?: FtirMaterialFamily;
  }
): FtirBandAnalysis | null {
  const lo = Math.min(options.minCm, options.maxCm);
  const hi = Math.max(options.minCm, options.maxCm);

  const winDisp: Point2D[] = [];
  const winAbs: Point2D[] = [];

  for (let i = 0; i < displayPts.length; i++) {
    const p = displayPts[i];
    if (p.x >= lo && p.x <= hi) {
      winDisp.push(p);
      winAbs.push(absorbancePts[i] ?? { x: p.x, y: transmittanceToAbsorbance(p.y) });
    }
  }

  if (winDisp.length < 3) return null;

  const x0 = winDisp[0].x;
  const x1 = winDisp[winDisp.length - 1].x;
  const spanX = Math.max(1e-9, x1 - x0);

  const d0 = winDisp[0].y;
  const d1 = winDisp[winDisp.length - 1].y;
  const localBaselinePts: Point2D[] = winDisp.map((p) => ({
    x: p.x,
    y: d0 + ((d1 - d0) * (p.x - x0)) / spanX,
  }));

  // Find band extremum relative to local baseline (or absolute extremum in window)
  let bestIdx = 0;
  let bestDepth = -Infinity;
  const heights: number[] = [];

  for (let i = 0; i < winDisp.length; i++) {
    const h =
      options.displayMode === 'transmittance'
        ? localBaselinePts[i].y - winDisp[i].y
        : winDisp[i].y - localBaselinePts[i].y;
    heights.push(h);
    if (h > bestDepth) {
      bestDepth = h;
      bestIdx = i;
    }
  }

  // Fallback to absolute extremum if window endpoints sit deeper than interior
  if (bestDepth <= 1e-6) {
    bestIdx = 0;
    for (let i = 1; i < winDisp.length; i++) {
      const better =
        options.displayMode === 'transmittance'
          ? winDisp[i].y < winDisp[bestIdx].y
          : winDisp[i].y > winDisp[bestIdx].y;
      if (better) bestIdx = i;
    }
  }

  const centerPt = winDisp[bestIdx];
  const halfH = Math.max(bestDepth * 0.5, 1e-6);

  let leftX = winDisp[0].x;
  for (let l = bestIdx; l > 0; l--) {
    if (heights[l] <= halfH) {
      const denom = heights[l + 1] - heights[l];
      const frac = Math.abs(denom) > 1e-9 ? (halfH - heights[l]) / denom : 0;
      leftX = winDisp[l].x + frac * (winDisp[l + 1].x - winDisp[l].x);
      break;
    }
  }

  let rightX = winDisp[winDisp.length - 1].x;
  for (let r = bestIdx; r < winDisp.length - 1; r++) {
    if (heights[r] <= halfH) {
      const denom = heights[r - 1] - heights[r];
      const frac = Math.abs(denom) > 1e-9 ? (halfH - heights[r]) / denom : 0;
      rightX = winDisp[r].x - frac * (winDisp[r].x - winDisp[r - 1].x);
      break;
    }
  }

  const fwhmCm = Math.max(0, rightX - leftX);

  // Trapezoidal integrated band area in true Absorbance units (Abs·cm⁻¹) above local linear baseline
  const a0 = winAbs[0].y;
  const a1 = winAbs[winAbs.length - 1].y;
  let integratedAreaAbsCm = 0;
  for (let i = 0; i < winAbs.length - 1; i++) {
    const baseI = a0 + ((a1 - a0) * (winAbs[i].x - x0)) / spanX;
    const baseNext = a0 + ((a1 - a0) * (winAbs[i + 1].x - x0)) / spanX;
    const hI = Math.max(0, winAbs[i].y - baseI);
    const hNext = Math.max(0, winAbs[i + 1].y - baseNext);
    const dx = winAbs[i + 1].x - winAbs[i].x;
    integratedAreaAbsCm += 0.5 * (hI + hNext) * dx;
  }

  return {
    centerCm: centerPt.x,
    intensity: centerPt.y,
    fwhmCm,
    integratedAreaAbsCm,
    suggestedGroup: suggestFtirFunctionalGroup(centerPt.x, options.materialFamily ?? 'auto'),
    localBaselinePts,
    windowPts: winDisp,
  };
}
