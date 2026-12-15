import type { Point2D } from '../math/regression';
import type { XrdReferenceStick } from '../math/xrd';
import type { OpticalInputMode, TaucTransitionType } from '../math/tauc';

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
  shortName: string;
  inputMode: OpticalInputMode;
  defaultTransition: TaucTransitionType;
  defaultWindowEv: [number, number];
  defaultBaselineWindowEv: [number, number];
  defaultUrbachWindowEv: [number, number];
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
    // Strictly monotonic: exponential Urbach tail (Eu ~ 95 meV) joining smoothly into indirect-allowed Tauc edge
    let fR: number;
    if (hv <= eg) {
      fR = 0.018 * Math.exp((hv - eg) / 0.095) + 0.00025;
    } else if (hv <= 3.85) {
      const taucVal = 2.6 * (hv - eg);
      fR = 0.018 + (taucVal * taucVal) / hv + 0.00025;
    } else {
      const lin = 2.6 * (3.85 - eg);
      const taucVal = lin + 1.45 * (1 - Math.exp(-(hv - 3.85) / 0.6));
      fR = 0.018 + (taucVal * taucVal) / hv + 0.00025;
    }
    const rPct = kmToReflectancePct(fR) + gaussianNoise(rng) * 0.03;
    pts.push({ x: wl, y: Number(Math.max(0.5, Math.min(99.6, rPct)).toFixed(3)) });
  }
  return pts;
}

function synthesizeNiOOptical(): Point2D[] {
  const rng = createRng(502);
  const pts: Point2D[] = [];
  const eg = 3.60;
  for (let wl = 245; wl <= 750; wl += 2) {
    const hv = 1239.84193 / wl;
    // Strictly monotonic direct-allowed edge + exponential Urbach tail (Eu ~ 100 meV)
    let fR: number;
    if (hv <= eg) {
      fR = 0.042 * Math.exp((hv - eg) / 0.10) + 0.0004;
    } else if (hv <= 4.25) {
      const taucSq = 42.0 * (hv - eg);
      fR = Math.hypot(0.042, Math.sqrt(Math.max(0, taucSq)) / hv) + 0.0004;
    } else {
      const lin = 42.0 * (4.25 - eg);
      const taucSq = lin + 18.0 * (1 - Math.exp(-(hv - 4.25) / 0.45));
      fR = Math.hypot(0.042, Math.sqrt(Math.max(0, taucSq)) / hv) + 0.0004;
    }
    const rPct = kmToReflectancePct(fR) + gaussianNoise(rng) * 0.035;
    pts.push({ x: wl, y: Number(Math.max(0.5, Math.min(99.6, rPct)).toFixed(3)) });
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
    // Direct allowed dual optical gap with colored sub-bandgap absorption (ideal for Makula two-tangent):
    const u1 = hv > eg1 ? 18.0 * (hv - eg1) : 0.12 * Math.exp((hv - eg1) / 0.10);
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

function synthesizeGC3N4(): Point2D[] {
  const rng = createRng(504);
  const pts: Point2D[] = [];
  const eg = 2.70;
  for (let wl = 280; wl <= 760; wl += 2) {
    const hv = 1239.84193 / wl;
    // Strictly monotonic indirect-allowed g-C3N4 (onset ~460 nm, Eu ~ 115 meV)
    let fR: number;
    if (hv <= eg) {
      fR = 0.016 * Math.exp((hv - eg) / 0.115) + 0.00025;
    } else if (hv <= 3.35) {
      const taucVal = 2.35 * (hv - eg);
      fR = 0.016 + (taucVal * taucVal) / hv + 0.00025;
    } else {
      const lin = 2.35 * (3.35 - eg);
      const taucVal = lin + 1.35 * (1 - Math.exp(-(hv - 3.35) / 0.55));
      fR = 0.016 + (taucVal * taucVal) / hv + 0.00025;
    }
    const rPct = kmToReflectancePct(fR) + gaussianNoise(rng) * 0.03;
    pts.push({ x: wl, y: Number(Math.max(0.5, Math.min(99.6, rPct)).toFixed(3)) });
  }
  return pts;
}

function synthesizeZnOOptical(): Point2D[] {
  const rng = createRng(505);
  const pts: Point2D[] = [];
  const eg = 3.30;
  for (let wl = 250; wl <= 750; wl += 2) {
    const hv = 1239.84193 / wl;
    // Strictly monotonic direct-allowed ZnO (~3.30 eV, onset ~376 nm, Eu ~ 78 meV)
    let fR: number;
    if (hv <= eg) {
      fR = 0.038 * Math.exp((hv - eg) / 0.078) + 0.0003;
    } else if (hv <= 3.92) {
      const taucSq = 46.0 * (hv - eg);
      fR = Math.hypot(0.038, Math.sqrt(Math.max(0, taucSq)) / hv) + 0.0003;
    } else {
      const lin = 46.0 * (3.92 - eg);
      const taucSq = lin + 19.0 * (1 - Math.exp(-(hv - 3.92) / 0.42));
      fR = Math.hypot(0.038, Math.sqrt(Math.max(0, taucSq)) / hv) + 0.0003;
    }
    const rPct = kmToReflectancePct(fR) + gaussianNoise(rng) * 0.03;
    pts.push({ x: wl, y: Number(Math.max(0.5, Math.min(99.6, rPct)).toFixed(3)) });
  }
  return pts;
}

export const TAUC_PRESETS: TaucPreset[] = [
  {
    id: 'tio2',
    name: 'TiO2 Anatase (Indirect, ~3.20 eV)',
    shortName: 'TiO₂ Anatase',
    inputMode: 'reflectance-pct',
    defaultTransition: 'indirect-allowed',
    defaultWindowEv: [3.32, 3.74],
    defaultBaselineWindowEv: [2.40, 2.95],
    defaultUrbachWindowEv: [2.87, 3.11],
    points: synthesizeTiO2(),
  },
  {
    id: 'nio-opt',
    name: 'NiO Nanopowder (Direct, ~3.60 eV)',
    shortName: 'NiO',
    inputMode: 'reflectance-pct',
    defaultTransition: 'direct-allowed',
    defaultWindowEv: [3.68, 4.14],
    defaultBaselineWindowEv: [2.60, 3.25],
    defaultUrbachWindowEv: [3.30, 3.55],
    points: synthesizeNiOOptical(),
  },
  {
    id: 'co3o4-opt',
    name: 'Co3O4 Spinel (Dual-edge / Colored, ~1.50 & ~2.10 eV)',
    shortName: 'Co₃O₄ Spinel',
    inputMode: 'reflectance-pct',
    defaultTransition: 'direct-allowed',
    defaultWindowEv: [2.22, 2.66],
    defaultBaselineWindowEv: [1.62, 1.94],
    defaultUrbachWindowEv: [1.26, 1.48],
    altWindows: [
      { label: 'Eg1 Window (~1.50 eV)', range: [1.58, 1.88] },
      { label: 'Eg2 Window (~2.10 eV)', range: [2.22, 2.66] },
    ],
    points: synthesizeCo3O4DualGap(),
  },
  {
    id: 'g-c3n4',
    name: 'g-C3N4 Photocatalyst (Indirect, ~2.70 eV)',
    shortName: 'g-C₃N₄',
    inputMode: 'reflectance-pct',
    defaultTransition: 'indirect-allowed',
    defaultWindowEv: [2.82, 3.24],
    defaultBaselineWindowEv: [1.95, 2.45],
    defaultUrbachWindowEv: [2.37, 2.62],
    points: synthesizeGC3N4(),
  },
  {
    id: 'zno-opt',
    name: 'ZnO Wurtzite (Direct, ~3.30 eV)',
    shortName: 'ZnO',
    inputMode: 'reflectance-pct',
    defaultTransition: 'direct-allowed',
    defaultWindowEv: [3.38, 3.82],
    defaultBaselineWindowEv: [2.35, 2.95],
    defaultUrbachWindowEv: [3.00, 3.25],
    points: synthesizeZnOOptical(),
  },
];

// ============================================================================
// MODULE 3: N2 PHYSISORPTION (BET) PRESETS
// ============================================================================

export interface BetPreset {
  id: string;
  name: string;
  shortName: string;
  isothermType: string;
  defaultRange: [number, number];
  defaultTPlotRange: [number, number];
  adsorption: Point2D[];
  desorption: Point2D[];
}

function synthesizeBetSba15(): { adsorption: Point2D[]; desorption: Point2D[] } {
  const rng = createRng(601);
  const vm = 68.92; // => S_BET ~ 300.0 m^2/g
  const c = 96;
  const pGrid = [
    0.01, 0.025, 0.04, 0.055, 0.075, 0.10, 0.125, 0.15, 0.175, 0.20, 0.225, 0.25,
    0.275, 0.30, 0.34, 0.38, 0.42, 0.46, 0.50, 0.54, 0.58, 0.61, 0.64, 0.67, 0.70,
    0.73, 0.76, 0.79, 0.83, 0.87, 0.91, 0.95, 0.975, 0.99,
  ];

  const ads: Point2D[] = [];
  const des: Point2D[] = [];

  for (const p of pGrid) {
    const exactBet = (vm * c * p) / ((1 - p) * (1 + (c - 1) * p));
    const pEff = Math.min(0.56, p);
    const dampedMulti = (vm * c * pEff) / ((1 - pEff * 0.985) * (1 + (c - 1) * pEff));
    const baseMulti = p <= 0.32 ? exactBet : dampedMulti * (0.94 + 0.16 * pEff);

    // Geometrically self-consistent SBA-15 H1 capillary condensation step (P/P0 ~ 0.67 des, 0.74 ads)
    // plus external surface slope and high-P interparticle tail so Vp ~ 0.736 cm^3/g and V_BJH < Vp
    const capAds = 212 / (1 + Math.exp(-(p - 0.74) / 0.021));
    const extSlope = p > 0.42 ? 20 * (p - 0.42) : 0;
    const highPTail = 96 * Math.pow(Math.max(0, p - 0.90) / 0.09, 2.0);
    const vAds =
      p <= 0.42
        ? baseMulti + 225 / (1 + Math.exp(-(p - 0.71) / 0.021)) + gaussianNoise(rng) * 0.22
        : baseMulti + capAds + extSlope + highPTail + gaussianNoise(rng) * 0.22;
    ads.push({ x: p, y: Number(Math.max(0.1, vAds).toFixed(2)) });

    const capDes = 212 / (1 + Math.exp(-(p - 0.67) / 0.019));
    const vDes =
      p < 0.48
        ? vAds
        : baseMulti + Math.max(capAds, capDes) + extSlope + highPTail + gaussianNoise(rng) * 0.2;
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
        ? exactBet + gaussianNoise(rng) * 0.014
        : vm * (1.28 + 1.05 * Math.pow(p, 2.1) + 5.2 * Math.pow(Math.max(0, p - 0.68) / 0.31, 3.0)) +
          gaussianNoise(rng) * 0.035;
    ads.push({ x: p, y: Number(Math.max(0.05, vAds).toFixed(3)) });

    // Interparticle slit-pore H3 loop at high P/P0 (0.55 - 0.97)
    const hyst = p > 0.55 && p < 0.97 ? 1.45 * Math.sin(((p - 0.55) / 0.42) * Math.PI) : 0;
    des.push({ x: p, y: Number(Math.max(0.05, vAds + hyst).toFixed(3)) });
  }

  return { adsorption: ads, desorption: des.reverse() };
}

function synthesizeBetActivatedCarbon(): { adsorption: Point2D[]; desorption: Point2D[] } {
  const rng = createRng(603);
  // Microporous Type I(a) + narrow H4 hysteresis:
  // Exact high-C BET behavior in P/P0 = 0.01-0.09 (Vm ~ 212 => S_BET ~ 922 m^2/g, C ~ 520)
  // transitioning smoothly into micropore plateau + modest external multilayer uptake (~85 m^2/g)
  const vm = 212.0;
  const c = 520;
  const pGrid = [
    0.006, 0.010, 0.015, 0.022, 0.030, 0.040, 0.052, 0.065, 0.080, 0.10,
    0.13, 0.16, 0.20, 0.25, 0.30, 0.36, 0.42, 0.48, 0.55, 0.62,
    0.70, 0.78, 0.85, 0.90, 0.94, 0.97, 0.99,
  ];

  const ads: Point2D[] = [];
  const des: Point2D[] = [];

  for (const p of pGrid) {
    const exactBet = (vm * c * p) / ((1 - p) * (1 + (c - 1) * p));
    // Harkins-Jura thickness t(nm) for external area (~82 m^2/g => slope ~ 53 cm^3 STP/(g*nm)) + V_micro (~225 cm^3 STP/g ~ 0.35 cm^3/g liq)
    const tNm = 0.1 * Math.sqrt(13.99 / Math.max(0.01, 0.034 - Math.log10(p)));
    const microPlusExt = 214 + 54 * tNm + 16 * Math.pow(Math.max(0, p - 0.82) / 0.17, 2.4);

    let vAds: number;
    if (p <= 0.085) {
      vAds = exactBet;
    } else if (p <= 0.16) {
      const w = (p - 0.085) / 0.075;
      vAds = (1 - w) * exactBet + w * microPlusExt;
    } else {
      vAds = microPlusExt;
    }
    vAds += gaussianNoise(rng) * 0.35;
    ads.push({ x: p, y: Number(Math.max(1, vAds).toFixed(2)) });

    // Narrow H4 slit-pore hysteresis between P/P0 = 0.45 and 0.96
    const h4 =
      p > 0.45 && p < 0.97
        ? 18.0 * Math.pow(Math.sin(((p - 0.45) / 0.52) * Math.PI), 0.75)
        : 0;
    des.push({ x: p, y: Number(Math.max(1, vAds + h4).toFixed(2)) });
  }

  return { adsorption: ads, desorption: des.reverse() };
}

function synthesizeBetCommercialSiO2(): { adsorption: Point2D[]; desorption: Point2D[] } {
  const rng = createRng(604);
  // Aerosil-like fumed silica support (Type II-IV, S_BET ~ 265 m^2/g, high external area, negligible micropores)
  const vm = 60.88; // => S_BET ~ 265 m^2/g
  const c = 82;
  const pGrid = [
    0.012, 0.025, 0.045, 0.07, 0.10, 0.13, 0.16, 0.19, 0.22, 0.25, 0.28, 0.31,
    0.36, 0.42, 0.48, 0.55, 0.62, 0.70, 0.76, 0.82, 0.86, 0.90, 0.93, 0.96, 0.98, 0.99,
  ];

  const ads: Point2D[] = [];
  const des: Point2D[] = [];

  for (const p of pGrid) {
    const exactBet = (vm * c * p) / ((1 - p) * (1 + (c - 1) * p));
    const tNm = 0.1 * Math.sqrt(13.99 / Math.max(0.01, 0.034 - Math.log10(p)));
    // High external area ~ 255 m^2/g (slope ~ 165 cm^3 STP / (g nm), zero micropore intercept) + interparticle condensation > 0.80
    const extCurve = 165 * tNm - 4 + 215 / (1 + Math.exp(-(p - 0.89) / 0.035));

    let vAds: number;
    if (p <= 0.30) {
      vAds = exactBet;
    } else if (p <= 0.40) {
      const w = (p - 0.30) / 0.10;
      vAds = (1 - w) * exactBet + w * extCurve;
    } else {
      vAds = extCurve;
    }
    vAds += gaussianNoise(rng) * 0.26;
    ads.push({ x: p, y: Number(Math.max(0.2, vAds).toFixed(2)) });

    // Interparticle H3 hysteresis at high P/P0 (0.72 - 0.98)
    const capDes = 215 / (1 + Math.exp(-(p - 0.84) / 0.032));
    const capAds = 215 / (1 + Math.exp(-(p - 0.89) / 0.035));
    const vDes = p < 0.70 ? vAds : vAds + Math.max(0, capDes - capAds);
    des.push({ x: p, y: Number(Math.max(0.2, vDes).toFixed(2)) });
  }

  return { adsorption: ads, desorption: des.reverse() };
}

const sba15Bet = synthesizeBetSba15();
const oxideBet = synthesizeBetLayeredOxide();
const carbonBet = synthesizeBetActivatedCarbon();
const aerosilBet = synthesizeBetCommercialSiO2();

export const BET_PRESETS: BetPreset[] = [
  {
    id: 'silica-iv',
    name: 'Mesoporous Silica (SBA-15 / Type IV(a), H1)',
    shortName: 'SBA-15 Silica',
    isothermType: 'IUPAC Type IV(a) · H1 Mesoporous',
    defaultRange: [0.05, 0.30],
    defaultTPlotRange: [0.35, 0.55],
    adsorption: sba15Bet.adsorption,
    desorption: sba15Bet.desorption,
  },
  {
    id: 'oxide-ii',
    name: 'Layered Oxide Catalyst (Non-porous / Type II + H3)',
    shortName: 'Layered Oxide',
    isothermType: 'IUPAC Type II · H3 Non-porous / Slit',
    defaultRange: [0.05, 0.30],
    defaultTPlotRange: [0.35, 0.55],
    adsorption: oxideBet.adsorption,
    desorption: oxideBet.desorption,
  },
  {
    id: 'activated-carbon-i',
    name: 'Activated Carbon (Microporous / Type I(a) + H4)',
    shortName: 'Activated Carbon',
    isothermType: 'IUPAC Type I(a) · H4 Microporous',
    defaultRange: [0.01, 0.08],
    defaultTPlotRange: [0.40, 0.65],
    adsorption: carbonBet.adsorption,
    desorption: carbonBet.desorption,
  },
  {
    id: 'commercial-sio2',
    name: 'Commercial SiO2 Support (Aerosil-like / Type II + H3)',
    shortName: 'Commercial SiO₂',
    isothermType: 'IUPAC Type II · H3 Interparticle',
    defaultRange: [0.05, 0.30],
    defaultTPlotRange: [0.38, 0.58],
    adsorption: aerosilBet.adsorption,
    desorption: aerosilBet.desorption,
  },
];
