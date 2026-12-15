import type { Point2D } from '../math/regression';
import type { XrdReferenceStick } from '../math/xrd';
import type { OpticalInputMode, TaucTransitionType } from '../math/tauc';
import type { ReferenceElectrodeKey } from '../math/lsv';

/**
 * Deterministic PRNG (Mulberry32) so all synthetic datasets are 100% reproducible.
 */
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

// ============================================================================
// MODULE 1: XRD PRESETS (Cu K-alpha, lambda = 1.5406 A)
// ============================================================================

export interface XrdPreset {
  id: string;
  name: string;
  shortName: string;
  formula: string;
  spaceGroup: string;
  defaultPeakWindow: [number, number];
  referenceSticks: XrdReferenceStick[];
  points: Point2D[];
}

interface SynthPeakSpec {
  center: number;
  intensity: number;
  fwhm: number;
  eta: number;
  hkl?: string;
}

function synthesizeXrdPattern(
  seed: number,
  peaks: SynthPeakSpec[],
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
    baseLevel = 160,
    driftSlope = -1.1,
    noiseStd = 14,
    hump,
  } = options;
  const rng = createRng(seed);
  const pts: Point2D[] = [];
  const count = Math.round((end - start) / step);

  for (let i = 0; i <= count; i++) {
    const x = Number((start + i * step).toFixed(3));
    let y = baseLevel + driftSlope * (x - start) + 32 * Math.exp(-(x - start) / 14);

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

const LICOO2_PEAKS: SynthPeakSpec[] = [
  { center: 18.92, intensity: 4800, fwhm: 0.25, eta: 0.45, hkl: '(003)' },
  { center: 37.38, intensity: 1750, fwhm: 0.29, eta: 0.45, hkl: '(101)' },
  { center: 38.42, intensity: 880, fwhm: 0.30, eta: 0.45, hkl: '(006)' },
  { center: 39.08, intensity: 1020, fwhm: 0.30, eta: 0.45, hkl: '(102)' },
  { center: 45.22, intensity: 3150, fwhm: 0.32, eta: 0.45, hkl: '(104)' },
  { center: 49.45, intensity: 760, fwhm: 0.33, eta: 0.45, hkl: '(105)' },
  { center: 59.58, intensity: 1120, fwhm: 0.37, eta: 0.45, hkl: '(107)' },
  { center: 65.42, intensity: 1240, fwhm: 0.40, eta: 0.45, hkl: '(108)' },
  { center: 66.38, intensity: 1410, fwhm: 0.40, eta: 0.45, hkl: '(110)' },
];

const CO3O4_PEAKS: SynthPeakSpec[] = [
  { center: 19.01, intensity: 1050, fwhm: 0.36, eta: 0.55, hkl: '(111)' },
  { center: 31.28, intensity: 1680, fwhm: 0.39, eta: 0.55, hkl: '(220)' },
  { center: 36.85, intensity: 4600, fwhm: 0.41, eta: 0.55, hkl: '(311)' },
  { center: 38.55, intensity: 540, fwhm: 0.42, eta: 0.55, hkl: '(222)' },
  { center: 44.82, intensity: 1180, fwhm: 0.44, eta: 0.55, hkl: '(400)' },
  { center: 55.66, intensity: 620, fwhm: 0.48, eta: 0.55, hkl: '(422)' },
  { center: 59.36, intensity: 1580, fwhm: 0.50, eta: 0.55, hkl: '(511)' },
  { center: 65.24, intensity: 1920, fwhm: 0.53, eta: 0.55, hkl: '(440)' },
];

const NIO_PEAKS: SynthPeakSpec[] = [
  { center: 37.24, intensity: 2850, fwhm: 0.33, eta: 0.5, hkl: '(111)' },
  { center: 43.28, intensity: 4550, fwhm: 0.35, eta: 0.5, hkl: '(200)' },
  { center: 62.88, intensity: 2200, fwhm: 0.43, eta: 0.5, hkl: '(220)' },
];

const PTC_PEAKS: SynthPeakSpec[] = [
  { center: 39.78, intensity: 3100, fwhm: 1.55, eta: 0.6, hkl: 'Pt (111)' },
  { center: 46.24, intensity: 1480, fwhm: 1.65, eta: 0.6, hkl: 'Pt (200)' },
  { center: 67.48, intensity: 1020, fwhm: 1.85, eta: 0.6, hkl: 'Pt (220)' },
];

function toSticks(peaks: SynthPeakSpec[]): XrdReferenceStick[] {
  const maxI = Math.max(...peaks.map((p) => p.intensity));
  return peaks
    .filter((p) => p.hkl)
    .map((p) => ({
      twoThetaCu: p.center,
      hkl: p.hkl!,
      relIntensity: p.intensity / maxI,
    }));
}

export const XRD_PRESETS: XrdPreset[] = [
  {
    id: 'licoo2',
    name: 'LiCoO2 (Layered R-3m)',
    shortName: 'LiCoO₂',
    formula: 'LiCoO₂',
    spaceGroup: 'R-3m',
    defaultPeakWindow: [17.4, 20.4],
    referenceSticks: toSticks(LICOO2_PEAKS),
    points: synthesizeXrdPattern(101, LICOO2_PEAKS, { baseLevel: 190, driftSlope: -1.4, noiseStd: 14 }),
  },
  {
    id: 'co3o4',
    name: 'Co3O4 (Spinel Fd-3m)',
    shortName: 'Co₃O₄',
    formula: 'Co₃O₄',
    spaceGroup: 'Fd-3m',
    defaultPeakWindow: [34.8, 38.4],
    referenceSticks: toSticks(CO3O4_PEAKS),
    points: synthesizeXrdPattern(202, CO3O4_PEAKS, { baseLevel: 170, driftSlope: -1.1, noiseStd: 15 }),
  },
  {
    id: 'nio',
    name: 'NiO (Rock Salt Fm-3m)',
    shortName: 'NiO',
    formula: 'NiO',
    spaceGroup: 'Fm-3m',
    defaultPeakWindow: [41.5, 45.0],
    referenceSticks: toSticks(NIO_PEAKS),
    points: synthesizeXrdPattern(303, NIO_PEAKS, { baseLevel: 155, driftSlope: -0.9, noiseStd: 13 }),
  },
  {
    id: 'ptc',
    name: 'Pt/C (FCC + broad carbon hump)',
    shortName: 'Pt/C',
    formula: '20 wt% Pt/C',
    spaceGroup: 'Fm-3m + C(002)',
    defaultPeakWindow: [35.5, 43.5],
    referenceSticks: [
      { twoThetaCu: 25.0, hkl: 'C (002)', relIntensity: 0.42 },
      ...toSticks(PTC_PEAKS),
    ],
    points: synthesizeXrdPattern(404, PTC_PEAKS, {
      baseLevel: 210,
      driftSlope: -1.5,
      noiseStd: 16,
      hump: { center: 25.0, intensity: 1250, fwhm: 8.2 },
    }),
  },
];

// ============================================================================
// MODULE 2: UV-VIS / DRS TAUC PRESETS
// ============================================================================

export interface TaucPreset {
  id: string;
  name: string;
  inputMode: OpticalInputMode;
  defaultTransition: TaucTransitionType;
  defaultWindowEv: [number, number];
  altWindows?: Array<{ label: string; range: [number, number] }>;
  points: Point2D[]; // x = wavelength (nm), y = %R
}

function kmToReflectancePct(fR: number): number {
  const f = Math.max(1e-4, fR);
  const r = 1 + f - Math.sqrt(f * f + 2 * f);
  return Math.max(0.5, Math.min(99.5, r * 100));
}

function synthesizeTiO2(): Point2D[] {
  const rng = createRng(501);
  const pts: Point2D[] = [];
  const eg = 3.20;
  for (let wl = 250; wl <= 750; wl += 2) {
    const hv = 1239.84193 / wl;
    // Indirect allowed: (F(R)*hv)^0.5 = k * (hv - eg) => F(R) = (k*(hv - eg))^2 / hv
    let taucVal: number;
    if (hv <= eg) {
      taucVal = 0.09 * Math.exp((hv - eg) / 0.11);
    } else if (hv <= 3.85) {
      taucVal = 0.09 * Math.exp(-(hv - eg) / 0.06) + 2.6 * (hv - eg);
    } else {
      // Gentle saturation above 3.85 eV
      const lin = 2.6 * (3.85 - eg);
      taucVal = lin + 1.45 * (1 - Math.exp(-(hv - 3.85) / 0.6));
    }
    const fR = (taucVal * taucVal) / hv + 0.004;
    const rPct = kmToReflectancePct(fR) + gaussianNoise(rng) * 0.08;
    pts.push({ x: wl, y: Number(Math.max(0.5, Math.min(99.2, rPct)).toFixed(3)) });
  }
  return pts;
}

function synthesizeNiOOptical(): Point2D[] {
  const rng = createRng(502);
  const pts: Point2D[] = [];
  const eg = 3.60;
  for (let wl = 245; wl <= 750; wl += 2) {
    const hv = 1239.84193 / wl;
    // Direct allowed: (F(R)*hv)^2 = k * (hv - eg) => F(R) = sqrt(k*(hv - eg)) / hv
    let taucSq: number;
    if (hv <= eg) {
      taucSq = 0.08 * Math.exp((hv - eg) / 0.09);
    } else if (hv <= 4.25) {
      taucSq = 0.08 * Math.exp(-(hv - eg) / 0.05) + 42.0 * (hv - eg);
    } else {
      const lin = 42.0 * (4.25 - eg);
      taucSq = lin + 18.0 * (1 - Math.exp(-(hv - 4.25) / 0.45));
    }
    const fR = Math.sqrt(Math.max(1e-6, taucSq)) / hv + 0.012;
    const rPct = kmToReflectancePct(fR) + gaussianNoise(rng) * 0.07;
    pts.push({ x: wl, y: Number(Math.max(0.5, Math.min(99.2, rPct)).toFixed(3)) });
  }
  return pts;
}

function synthesizeCo3O4DualGap(): Point2D[] {
  const rng = createRng(503);
  const pts: Point2D[] = [];
  const eg1 = 1.50;
  const eg2 = 2.10;
  for (let wl = 360; wl <= 1050; wl += 3) {
    const hv = 1239.84193 / wl;
    // Direct allowed dual optical gap:
    // Segment 1 (1.50 -> 1.95 eV): (F*hv)^2 linear with slope 18*(hv - 1.50)
    // Segment 2 (> 2.10 eV): steeper charge-transfer edge with (F*hv)^2 linear with slope 95*(hv - 2.10)
    const u1 = hv > eg1 ? 18.0 * (hv - eg1) : 0.12 * Math.exp((hv - eg1) / 0.10);
    // Slight plateau of first transition above 2.0 eV
    const edge1 = hv > 2.02 ? 18.0 * (2.02 - eg1) * Math.exp(-(hv - 2.02) * 1.1) : u1;
    const edge2 =
      hv > eg2
        ? 95.0 * (hv - eg2) * (hv > 2.75 ? 1 / (1 + 0.45 * (hv - 2.75)) : 1)
        : 0.25 * Math.exp((hv - eg2) / 0.08);

    const taucSq = Math.max(0.02, edge1 + edge2);
    const fR = Math.sqrt(taucSq) / hv + 0.02;
    const rPct = kmToReflectancePct(fR) + gaussianNoise(rng) * 0.06;
    pts.push({ x: wl, y: Number(Math.max(0.5, Math.min(99.0, rPct)).toFixed(3)) });
  }
  return pts;
}

export const TAUC_PRESETS: TaucPreset[] = [
  {
    id: 'tio2',
    name: 'TiO2 Anatase (Indirect, ~3.20 eV)',
    inputMode: 'reflectance-pct',
    defaultTransition: 'indirect-allowed',
    defaultWindowEv: [3.32, 3.74],
    points: synthesizeTiO2(),
  },
  {
    id: 'nio-opt',
    name: 'NiO Nanopowder (Direct, ~3.60 eV)',
    inputMode: 'reflectance-pct',
    defaultTransition: 'direct-allowed',
    defaultWindowEv: [3.68, 4.14],
    points: synthesizeNiOOptical(),
  },
  {
    id: 'co3o4-opt',
    name: 'Co3O4 Spinel (Dual-gap, ~1.50 & ~2.10 eV)',
    inputMode: 'reflectance-pct',
    defaultTransition: 'direct-allowed',
    defaultWindowEv: [2.22, 2.66],
    altWindows: [
      { label: 'Eg1 Window (~1.50 eV)', range: [1.58, 1.88] },
      { label: 'Eg2 Window (~2.10 eV)', range: [2.22, 2.66] },
    ],
    points: synthesizeCo3O4DualGap(),
  },
];

// ============================================================================
// MODULE 3: N2 PHYSISORPTION (BET) PRESETS
// ============================================================================

export interface BetPreset {
  id: string;
  name: string;
  isothermType: string;
  defaultRange: [number, number];
  adsorption: Point2D[];
  desorption: Point2D[];
}

function synthesizeBetSilica(): { adsorption: Point2D[]; desorption: Point2D[] } {
  const rng = createRng(601);
  const vm = 68.92; // => S_BET ~ 300.0 m^2/g
  const c = 96;
  const pGrid = [
    0.01, 0.025, 0.04, 0.055, 0.075, 0.10, 0.125, 0.15, 0.175, 0.20, 0.225, 0.25,
    0.275, 0.30, 0.34, 0.38, 0.42, 0.46, 0.50, 0.54, 0.58, 0.62, 0.65, 0.68, 0.71,
    0.74, 0.78, 0.82, 0.86, 0.90, 0.94, 0.97, 0.99,
  ];

  const ads: Point2D[] = [];
  const des: Point2D[] = [];

  for (const p of pGrid) {
    // Exact BET equation in low-to-mid pressure, damped at high P/P0 + mesoporous H1 capillary condensation
    const betTerm = (vm * c * p) / ((1 - Math.min(0.68, p) * 0.985) * (1 + (c - 1) * p));
    const exactBet = (vm * c * p) / ((1 - p) * (1 + (c - 1) * p));
    const baseMulti = p <= 0.32 ? exactBet : betTerm * (0.94 + 0.18 * p);

    const capAds = 290 / (1 + Math.exp(-(p - 0.67) / 0.024));
    const highPTail = 22 * Math.pow(Math.max(0, p - 0.88) / 0.11, 2.2);
    const vAds = baseMulti + capAds + highPTail + gaussianNoise(rng) * 0.28;
    ads.push({ x: p, y: Number(Math.max(0.1, vAds).toFixed(2)) });

    // Desorption branch with H1 hysteresis loop closing at P/P0 ~ 0.44
    const capDes = 290 / (1 + Math.exp(-(p - 0.54) / 0.022));
    const vDes =
      p < 0.42
        ? vAds
        : baseMulti + Math.max(capAds, capDes) + highPTail + gaussianNoise(rng) * 0.25;
    des.push({ x: p, y: Number(Math.max(0.1, vDes).toFixed(2)) });
  }

  return { adsorption: ads, desorption: des.reverse() };
}

function synthesizeBetLayeredOxide(): { adsorption: Point2D[]; desorption: Point2D[] } {
  const rng = createRng(602);
  const vm = 3.45; // => S_BET ~ 15.0 m^2/g
  const c = 68;
  const pGrid = [
    0.015, 0.03, 0.05, 0.075, 0.10, 0.13, 0.16, 0.19, 0.22, 0.25, 0.28, 0.31,
    0.36, 0.42, 0.48, 0.55, 0.62, 0.70, 0.78, 0.85, 0.90, 0.94, 0.97, 0.99,
  ];

  const ads: Point2D[] = [];
  const des: Point2D[] = [];

  for (const p of pGrid) {
    const exactBet = (vm * c * p) / ((1 - p) * (1 + (c - 1) * p));
    const vAds =
      p <= 0.32
        ? exactBet + gaussianNoise(rng) * 0.015
        : vm * (1.28 + 1.05 * Math.pow(p, 2.1) + 4.8 * Math.pow(Math.max(0, p - 0.65) / 0.34, 3.2)) +
          gaussianNoise(rng) * 0.04;
    ads.push({ x: p, y: Number(Math.max(0.05, vAds).toFixed(3)) });

    // Minimal H3 hysteresis loop typical of non-porous / plate-like layered oxides
    const hyst = p > 0.50 && p < 0.97 ? 0.65 * Math.sin(((p - 0.50) / 0.47) * Math.PI) : 0;
    des.push({ x: p, y: Number(Math.max(0.05, vAds + hyst).toFixed(3)) });
  }

  return { adsorption: ads, desorption: des.reverse() };
}

const silicaBet = synthesizeBetSilica();
const oxideBet = synthesizeBetLayeredOxide();

export const BET_PRESETS: BetPreset[] = [
  {
    id: 'silica-iv',
    name: 'Mesoporous Silica (Type IV, ~300 m²/g, H1)',
    isothermType: 'IUPAC Type IV · H1 Hysteresis',
    defaultRange: [0.05, 0.30],
    adsorption: silicaBet.adsorption,
    desorption: silicaBet.desorption,
  },
  {
    id: 'oxide-ii',
    name: 'Layered Oxide Powder (Type II, ~15 m²/g)',
    isothermType: 'IUPAC Type II · Non-porous / Macroporous',
    defaultRange: [0.05, 0.30],
    adsorption: oxideBet.adsorption,
    desorption: oxideBet.desorption,
  },
];

// ============================================================================
// MODULE 4: LSV & TAFEL PRESETS (OER in 1.0 M KOH)
// ============================================================================

export interface LsvPreset {
  id: string;
  name: string;
  electrolyte: string;
  referenceElectrode: ReferenceElectrodeKey;
  eRefV: number;
  pH: number;
  ruOhm: number;
  areaCm2: number;
  eEqV: number;
  defaultTafelWindow: [number, number];
  points: Point2D[]; // x = E_meas (V vs Reference), y = j (mA/cm^2)
}

function synthesizeOerLsv(
  seed: number,
  eta10Mv: number,
  tafelSlopeMvDec: number,
  ruOhm: number,
  areaCm2: number,
  eRefV: number,
  pH: number,
  eEqV = 1.229
): Point2D[] {
  const rng = createRng(seed);
  const pts: Point2D[] = [];
  const rheOffset = eRefV + 0.0591 * pH;

  // Sweep true kinetic overpotential from 80 mV up to enough to reach ~110 mA/cm^2
  const maxEtaMv = eta10Mv + tafelSlopeMvDec * 1.15;
  const steps = 160;

  for (let i = 0; i <= steps; i++) {
    const etaMv = 60 + (i / steps) * (maxEtaMv - 60);
    // Butler-Volmer anodic branch + slight high-current mass-transport roll-off above 80 mA/cm^2
    const jKin = 10 * Math.pow(10, (etaMv - eta10Mv) / tafelSlopeMvDec);
    const jLim = 380;
    const jNet = (jKin * jLim) / (jKin + jLim);
    const jNoisy = Math.max(
      0.02,
      jNet + 0.02 + gaussianNoise(rng) * Math.min(0.16, 0.002 + jNet * 0.003)
    );

    const eCorrRhe = eEqV + etaMv / 1000;
    const currentAmps = (jNoisy * areaCm2) / 1000;
    const eUncompRhe = eCorrRhe + currentAmps * ruOhm;
    const eMeasRaw = eUncompRhe - rheOffset;

    pts.push({
      x: Number(eMeasRaw.toFixed(5)),
      y: Number(jNoisy.toFixed(4)),
    });
  }

  return pts;
}

export const LSV_PRESETS: LsvPreset[] = [
  {
    id: 'pristine-oxide',
    name: 'Pristine Oxide (η₁₀ ~ 390 mV, Tafel ~ 78 mV/dec)',
    electrolyte: '1.0 M KOH (pH 14.0) · OER',
    referenceElectrode: 'HgHgO',
    eRefV: 0.098,
    pH: 14.0,
    ruOhm: 6.5,
    areaCm2: 0.1963,
    eEqV: 1.229,
    defaultTafelWindow: [0.25, 1.25],
    points: synthesizeOerLsv(701, 390, 78, 6.5, 0.1963, 0.098, 14.0, 1.229),
  },
  {
    id: 'modified-catalyst',
    name: 'Modified Catalyst (η₁₀ ~ 295 mV, Tafel ~ 54 mV/dec)',
    electrolyte: '1.0 M KOH (pH 14.0) · OER',
    referenceElectrode: 'HgHgO',
    eRefV: 0.098,
    pH: 14.0,
    ruOhm: 6.5,
    areaCm2: 0.1963,
    eEqV: 1.229,
    defaultTafelWindow: [0.25, 1.25],
    points: synthesizeOerLsv(702, 295, 54, 6.5, 0.1963, 0.098, 14.0, 1.229),
  },
];
