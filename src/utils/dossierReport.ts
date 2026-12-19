/**
 * Pure Sample Dossier Report Builder — Single Source of Truth for the
 * Sample Dossier modal, Markdown/CSV exporters, and Print/PDF sheet.
 *
 * Consumes WorkspaceState + DerivedWorkspaceResults directly without
 * independent numerical recomputation.
 */

import { RADIATION_WAVELENGTHS } from '../math/xrd';
import { FTIR_MATERIAL_FAMILIES } from '../math/ftir';
import type { DerivedWorkspaceResults } from './derivedResults';
import { formatFixed, formatR2 } from './formatters';
import {
  PHASELAB_VERSION,
  type DataSourceOrigin,
  type ModuleId,
  type SampleMetadata,
  type WorkspaceModulesState,
} from './workspace';

export type DossierRowStatus = 'ok' | 'not_run' | 'not_applicable';

export interface DossierActionTarget {
  tab: ModuleId;
  subTab?: string;
  label?: string;
}

export interface DossierRow {
  id: string;
  moduleId: ModuleId;
  parameter: string;
  value: string | null;
  uncertainty: string | null;
  unit: string;
  method: string;
  status: DossierRowStatus;
  actionTarget?: DossierActionTarget;
  note?: string;
}

export interface DossierSection {
  moduleId: ModuleId;
  pillarNumber: number;
  title: string;
  shortTitle: string;
  datasetName: string;
  sourceType: DataSourceOrigin;
  sourceBadgeLabel: 'Demo / Preset Data' | 'Uploaded Data';
  figureCaption: string;
  rows: DossierRow[];
}

export interface MixedMaterialAssessment {
  isMixed: boolean;
  distinctMaterialCount: number;
  distinctNames: string[];
  presetCount: number;
  uploadedCount: number;
  warningMessage: string | null;
}

export interface ReproducibilityParamItem {
  moduleId: ModuleId;
  moduleLabel: string;
  key: string;
  value: string;
}

export interface AppendixEquationGroup {
  moduleId: ModuleId;
  title: string;
  items: Array<{ name: string; formula: string; notes: string }>;
}

export interface SampleDossierReport {
  softwareVersion: string;
  generatedAt: string;
  sampleMetadata: {
    sampleName: string;
    formula: string;
    operator: string;
    date: string;
    notes: string;
  };
  mixedMaterial: MixedMaterialAssessment;
  sections: DossierSection[];
  appendixEquations: AppendixEquationGroup[];
  reproducibilityParams: ReproducibilityParamItem[];
}

const SUBSCRIPT_TO_ASCII: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
};

/**
 * Normalize dataset names and preset IDs to a canonical material stem so we can
 * detect when multiple distinct materials or unrelated built-in demo presets are
 * combined under one Sample Dossier header.
 */
export function normalizeMaterialKey(datasetName: string, presetId?: string | null): string {
  if (presetId) {
    return `preset:${presetId.toLowerCase()}`;
  }

  let s = datasetName
    .trim()
    .replace(/[₀-₉]/g, (ch) => SUBSCRIPT_TO_ASCII[ch] ?? ch)
    .toLowerCase();

  // Strip common file extensions
  s = s.replace(/\.(xy|csv|tsv|ras|txt|jdx|dx|cif|json)$/i, '');

  // Strip common characterization technique suffixes/prefixes so
  // "Sample42_XRD.xy", "Sample42_Raman.txt", "Sample42_BET.csv" normalize to "sample42"
  s = s.replace(
    /(?:^|[_\-\s.])(xrd|pxrd|raman|ftir|ir|uv[\-_]?vis|tauc|bet|isotherm|n2|physisorption|spectrum|pattern|data)(?=$|[_\-\s.])/g,
    ' '
  );
  s = s.replace(/[^a-z0-9]+/g, ' ').trim();
  return s || datasetName.trim().toLowerCase();
}

export function assessMixedMaterials(
  items: Array<{
    moduleId: ModuleId;
    datasetName: string;
    sourceType: DataSourceOrigin;
    presetId?: string | null;
  }>
): MixedMaterialAssessment {
  const keys = new Set<string>();
  const distinctNames: string[] = [];
  let presetCount = 0;
  let uploadedCount = 0;

  for (const item of items) {
    if (item.sourceType === 'preset') presetCount += 1;
    else uploadedCount += 1;

    const key = normalizeMaterialKey(
      item.datasetName,
      item.sourceType === 'preset' ? item.presetId : null
    );
    if (!keys.has(key)) {
      keys.add(key);
      distinctNames.push(item.datasetName);
    }
  }

  const distinctMaterialCount = keys.size;
  const isMixed = distinctMaterialCount >= 2;
  const warningMessage = isMixed
    ? `Mixed material datasets detected across sections (${distinctMaterialCount} distinct datasets / demo presets under one sample header). Upload matching datasets for this sample before citing this dossier as a unified material profile.`
    : null;

  return {
    isMixed,
    distinctMaterialCount,
    distinctNames,
    presetCount,
    uploadedCount,
    warningMessage,
  };
}

function formatProfileModelLabel(
  model: 'gaussian' | 'lorentzian' | 'pseudo-voigt' | 'split-pseudo-voigt',
  eta: number
): string {
  if (model === 'gaussian') return 'Gaussian';
  if (model === 'lorentzian') return 'Lorentzian';
  if (model === 'split-pseudo-voigt') return `Split P-Voigt (η = ${formatFixed(eta, 2)})`;
  return `P-Voigt (η = ${formatFixed(eta, 2)})`;
}

function formatCorrModeLabel(mode: 'gaussian' | 'linear'): string {
  return mode === 'gaussian' ? 'Gaussian instr. corr.' : 'Linear instr. corr.';
}

/**
 * Analytical OLS standard error on slope: SE(slope) = s_yx / sqrt(S_xx), where
 * s_yx = sqrt(sum(e_i^2) / (n - 2)). Returns null when n < 3 or degenerate.
 */
function computeOlsSlopeStdError(points: Array<{ x: number; y: number }>): number | null {
  const clean = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const n = clean.length;
  if (n < 3) return null;
  const meanX = clean.reduce((s, p) => s + p.x, 0) / n;
  const meanY = clean.reduce((s, p) => s + p.y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const p of clean) {
    const dx = p.x - meanX;
    sxx += dx * dx;
    sxy += dx * (p.y - meanY);
  }
  if (sxx <= 1e-18) return null;
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  let ssRes = 0;
  for (const p of clean) {
    const err = p.y - (slope * p.x + intercept);
    ssRes += err * err;
  }
  const sYx = Math.sqrt(ssRes / (n - 2));
  const seSlope = sYx / Math.sqrt(sxx);
  return Number.isFinite(seSlope) ? seSlope : null;
}

const APPENDIX_EQUATIONS: AppendixEquationGroup[] = [
  {
    moduleId: 'xrd',
    title: '1. X-Ray Diffraction (XRD)',
    items: [
      {
        name: "Bragg's Law",
        formula: 'nλ = 2 d sin θ   ⇒   d = λ / (2 sin θ)',
        notes: 'Converts fitted 2θ₀ peak position and Kα₁ wavelength λ into interplanar lattice spacing d.',
      },
      {
        name: 'Scherrer Equation',
        formula: 'D = K λ / (β_corr cos θ),   β_corr = √(β_obs² − β_i²)  or  β_obs − β_i',
        notes: 'Estimates coherent domain size D using shape factor K and instrumental FWHM β_i.',
      },
      {
        name: 'Williamson-Hall (UDM)',
        formula: 'β_corr cos θ = (K λ / D) + 4 ε sin θ',
        notes: 'Separates size broadening (intercept) from lattice microstrain ε (slope) across multiple reflections.',
      },
      {
        name: 'Pseudo-Voigt Profile & Cell Refinement',
        formula: 'I(2θ) = A [η L(2θ; Γ) + (1 − η) G(2θ; Γ)]',
        notes: 'Levenberg-Marquardt peak deconvolution; least-squares d-spacing inversion refines a, b, c and V.',
      },
    ],
  },
  {
    moduleId: 'raman',
    title: '2. Raman Spectroscopy',
    items: [
      {
        name: 'Fluorescence Baseline (ModPoly)',
        formula: 'I_corr(ν̃) = I_raw(ν̃) − P_m(ν̃)',
        notes: 'Iterative polynomial upper-envelope clipping isolates sharp Raman bands from broad luminescence.',
      },
      {
        name: 'Cançado Empirical La Relation',
        formula: 'L_a (nm) = (2.4 × 10⁻¹⁰) · λ_L⁴ · (A_D / A_G)⁻¹',
        notes: 'Estimates sp² graphitic nanocrystallite size L_a from excitation λ_L (nm) and integrated D/G area ratio.',
      },
    ],
  },
  {
    moduleId: 'ftir',
    title: '3. Fourier Transform Infrared (FTIR)',
    items: [
      {
        name: 'Beer-Lambert Scale Conversion',
        formula: 'A = −log₁₀(%T / 100),   %T = 100 · 10^(−A)',
        notes: 'Preserves quantitative linearity when toggling between Transmittance (%T) and Absorbance (A).',
      },
      {
        name: 'Integrated Band Area',
        formula: 'Area = ∫ [A(ν̃) − A_base(ν̃)] dν̃  (Abs·cm⁻¹)',
        notes: 'Trapezoidal integration above a local linear endpoint baseline drawn across the active band window.',
      },
    ],
  },
  {
    moduleId: 'tauc',
    title: '4. UV-Vis Diffuse Reflectance & Tauc',
    items: [
      {
        name: 'Kubelka-Munk & Tauc Relation',
        formula: 'F(R) = (1 − R)² / (2R);   (α hν)^n = B (hν − E_g)',
        notes: 'n = 2 (direct allowed), n = 1/2 (indirect allowed); E_g found at y = 0 or Makuła 2-tangent intercept.',
      },
      {
        name: 'Urbach Sub-Bandgap Tail',
        formula: 'ln α = ln α₀ + hν / E_u   ⇒   E_u (meV) = 1000 / slope',
        notes: 'Quantifies structural and thermal band-tail disorder strictly below the optical band gap E_g.',
      },
    ],
  },
  {
    moduleId: 'bet',
    title: '5. N₂ Physisorption (BET / t-Plot / BJH)',
    items: [
      {
        name: 'ISO-9277 BET Linear Transform',
        formula: '1 / [V(P₀/P − 1)] = 1/(V_m C) + [(C − 1)/(V_m C)]·(P/P₀)',
        notes: 'S_BET = (V_m / 22414) · N_A · σ_N₂ (0.162 nm²), validated by 4-point Rouquerol criteria.',
      },
      {
        name: 'Harkins-Jura t-Plot & BJH Kelvin Model',
        formula: 't (nm) = 0.1 · [13.99 / (0.034 − log₁₀(P/P₀))]^(1/2);   r_K = −2γV_L / [RT ln(P/P₀)]',
        notes: 't-Plot separates external & micropore area (V_micro limit 0.002 cm³/g); BJH resolves mesopore D_peak.',
      },
    ],
  },
];

export function buildSampleDossierReport(
  workspace: {
    sampleMetadata: SampleMetadata;
    modules: WorkspaceModulesState;
  },
  derived: DerivedWorkspaceResults,
  options?: { generatedAt?: string }
): SampleDossierReport {
  const { sampleMetadata, modules } = workspace;
  const generatedAt = options?.generatedAt ?? new Date().toISOString();

  // -------------------------------------------------------------------------
  // 1. XRD Section
  // -------------------------------------------------------------------------
  const x = derived.xrd.kpis;
  const xd = derived.xrd.display;
  const xm = modules.xrd;
  const xrdSub = derived.xrd.supportSubtraction;
  const xrdSubCfg = xm.supportSubtraction;
  const isDxrdActive = xrdSub.active && xrdSub.ready;
  const xrdProfileLabel = formatProfileModelLabel(xm.profileModel, xm.eta);
  const xrdCorrLabel = formatCorrModeLabel(xm.corrMode);
  const lat = derived.xrd.latticeRefinement;

  const latticeParts: string[] = [];
  if (x.latticeA !== null) latticeParts.push(`a = ${formatFixed(x.latticeA, 4)}`);
  if (x.latticeB !== null && x.latticeSystem === 'orthorhombic') {
    latticeParts.push(`b = ${formatFixed(x.latticeB, 4)}`);
  }
  if (
    x.latticeC !== null &&
    (x.latticeSystem === 'tetragonal' ||
      x.latticeSystem === 'hexagonal' ||
      x.latticeSystem === 'orthorhombic')
  ) {
    latticeParts.push(`c = ${formatFixed(x.latticeC, 4)}`);
  }
  if (x.cOverA !== null) {
    latticeParts.push(`c/a = ${formatFixed(x.cOverA, 4)}`);
  }

  const latticeUncertainty = (() => {
    if (!lat.valid || lat.sigmaA === null) return null;
    if (
      lat.sigmaC !== null &&
      (x.latticeSystem === 'hexagonal' || x.latticeSystem === 'tetragonal')
    ) {
      return `± ${formatFixed(lat.sigmaA, 4)} / ± ${formatFixed(lat.sigmaC, 4)}`;
    }
    return `± ${formatFixed(lat.sigmaA, 4)}`;
  })();

  const whStrainUncertainty = (() => {
    if (!derived.xrd.whResult.valid) return null;
    const se = computeOlsSlopeStdError(derived.xrd.whResult.linePoints);
    return se !== null ? `± ${formatFixed(se * 100, 3)}` : null;
  })();

  const xrdRows: DossierRow[] = [
    {
      id: 'xrd-radiation',
      moduleId: 'xrd',
      parameter: 'Radiation Source',
      value: x.radiationSource,
      uncertainty: null,
      unit: '—',
      method: xm.convertWavelength
        ? `Bragg Conversion (${xm.sourceRad} → ${xm.targetRad})`
        : 'Native Pattern Radiation',
      status: 'ok',
    },
    ...(isDxrdActive
      ? [
          {
            id: 'xrd-dxrd',
            moduleId: 'xrd' as const,
            parameter: 'Support Subtraction (d-XRD)',
            value: xrdSub.isExploratoryCif
              ? `d-XRD active — ${xrdSub.sourceLabel} (Simulated CIF — Exploratory)`
              : `d-XRD active — ${xrdSub.sourceLabel}`,
            uncertainty: null,
            unit: '—',
            method: `${
              xrdSub.isExploratoryCif ? 'Simulated CIF — Exploratory' : 'Measured / Blank Scan'
            } · k = ${formatFixed(xrdSub.scale, 3)}, Δ2θ = ${formatFixed(xrdSub.shiftDeg, 3)}°`,
            status: 'ok' as const,
            note: xrdSub.isExploratoryCif
              ? 'Simulated CIF — Exploratory (ignores amorphous halos, preferred orientation, and lattice strain)'
              : undefined,
            actionTarget: { tab: 'xrd' as const, subTab: 'fit' },
          },
        ]
      : []),
    {
      id: 'xrd-two-theta',
      moduleId: 'xrd',
      parameter: 'Primary Peak Position (2θ₀)',
      value: x.primaryTwoThetaDeg !== null ? xd.twoTheta0 : null,
      uncertainty: null,
      unit: '°',
      method: `${xrdProfileLabel} · [${formatFixed(xm.peakMin, 2)}–${formatFixed(xm.peakMax, 2)}°]`,
      status: x.primaryTwoThetaDeg !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'xrd', subTab: 'fit' },
    },
    {
      id: 'xrd-d-spacing',
      moduleId: 'xrd',
      parameter: 'Interplanar Spacing (d)',
      value: x.dSpacingAngstrom !== null ? xd.dSpacing : null,
      uncertainty: null,
      unit: 'Å',
      method: `Bragg's Law (n = 1, ${x.radiationSource.split(' ')[0]} Kα₁)`,
      status: x.dSpacingAngstrom !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'xrd', subTab: 'fit' },
    },
    {
      id: 'xrd-fwhm',
      moduleId: 'xrd',
      parameter: 'Fit FWHM (β_obs / β_corr)',
      value: x.fwhmObsDeg !== null ? `${xd.fwhmObs} / ${xd.fwhmCorr}` : null,
      uncertainty: null,
      unit: '°',
      method: `${xrdCorrLabel} (βᵢ = ${formatFixed(xm.betaInst, 2)}°)`,
      status: x.fwhmObsDeg !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'xrd', subTab: 'fit' },
    },
    {
      id: 'xrd-r2',
      moduleId: 'xrd',
      parameter: 'Profile Fit Quality (R²)',
      value: x.fitRSquared !== null ? xd.activeR2 : null,
      uncertainty: null,
      unit: '—',
      method: `${
        xm.deconvPeakCount > 1
          ? `LM ${xm.deconvPeakCount}-Peak ${xrdProfileLabel}`
          : `LM Single-Peak ${xrdProfileLabel}`
      }${x.fitRWpPct !== null && x.fitRWpPct !== undefined ? ` · R_wp = ${xd.fitRWp}%` : ''}`,
      status: x.fitRSquared !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'xrd', subTab: 'fit' },
    },
    {
      id: 'xrd-scherrer',
      moduleId: 'xrd',
      parameter: 'Crystallite Size (Scherrer D)',
      value: x.scherrerSizeNm !== null ? xd.scherrerSize : null,
      uncertainty: null,
      unit: 'nm',
      method: `Scherrer (K = ${formatFixed(xm.shapeFactorK, 2)}, ${xrdCorrLabel}${
        xm.scherrerBroadeningInput === 'integral-breadth' ? ', β_int' : ''
      })`,
      status: x.scherrerSizeNm !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'xrd', subTab: 'fit' },
    },
    {
      id: 'xrd-wh-size',
      moduleId: 'xrd',
      parameter: 'Williamson-Hall Crystallite Size (D_W-H)',
      value: x.whCrystalliteSizeNm !== null ? xd.whCrystalliteSize : null,
      uncertainty: null,
      unit: 'nm',
      method: `Uniform Deformation Model (${xm.whPeaks.length} peaks)`,
      status: x.whCrystalliteSizeNm !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'xrd', subTab: 'wh' },
    },
    {
      id: 'xrd-wh-strain',
      moduleId: 'xrd',
      parameter: 'W-H Lattice Microstrain (ε)',
      value: x.whMicrostrainPct !== null ? xd.whMicrostrain : null,
      uncertainty: whStrainUncertainty,
      unit: '%',
      method: `Williamson-Hall Slope (${xm.whPeaks.length} peaks)`,
      status: x.whMicrostrainPct !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'xrd', subTab: 'wh' },
    },
    {
      id: 'xrd-lattice',
      moduleId: 'xrd',
      parameter: `Refined Lattice Parameters (${x.latticeSystem})`,
      value: latticeParts.length > 0 ? latticeParts.join(', ') : null,
      uncertainty: latticeUncertainty,
      unit: 'Å',
      method: `Least-Squares d-Spacing (${x.latticeSystem}, ${lat.usedPeakCount} hkl)`,
      status: latticeParts.length > 0 ? 'ok' : 'not_run',
      actionTarget: { tab: 'xrd', subTab: 'lattice' },
    },
    {
      id: 'xrd-volume',
      moduleId: 'xrd',
      parameter: 'Unit Cell Volume (V)',
      value: x.cellVolumeA3 !== null ? xd.cellVolume : null,
      uncertainty: null,
      unit: 'Å³',
      method: `Derived from refined ${x.latticeSystem} cell`,
      status: x.cellVolumeA3 !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'xrd', subTab: 'lattice' },
    },
    {
      id: 'xrd-ci',
      moduleId: 'xrd',
      parameter: 'Crystallinity Index (CI)',
      value: x.crystallinityIndexPct !== null ? xd.crystallinityIndex : null,
      uncertainty: null,
      unit: '%',
      method: 'Area Ratio (A_cryst / A_total)',
      status: x.crystallinityIndexPct !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'xrd', subTab: 'fit' },
    },
    {
      id: 'xrd-cod',
      moduleId: 'xrd',
      parameter: 'Active COD Reference Phases',
      value: x.activeCodReferences.length > 0 ? x.activeCodReferences.join('; ') : null,
      uncertainty: null,
      unit: '—',
      method: 'CIF Structure Factor Projection',
      status: x.activeCodReferences.length > 0 ? 'ok' : 'not_run',
      actionTarget: { tab: 'xrd', subTab: 'fit' },
    },
  ];

  // -------------------------------------------------------------------------
  // 2. Raman Section
  // -------------------------------------------------------------------------
  const r = derived.raman.kpis;
  const rd = derived.raman.display;
  const rm = modules.raman;
  const ramanModelLabel = formatProfileModelLabel(rm.profileModel, rm.eta);
  const ramanBaseLabel =
    rm.baselineMode === 'modpoly'
      ? `ModPoly (deg ${rm.modPolyDegree})`
      : rm.baselineMode === 'piecewise-linear'
      ? 'Piecewise Linear'
      : 'None';

  const ramanRows: DossierRow[] = [
    {
      id: 'raman-laser',
      moduleId: 'raman',
      parameter: 'Excitation Laser (λ_L)',
      value: rd.laserNm,
      uncertainty: null,
      unit: 'nm',
      method: rm.laserMode === 'custom' ? 'Custom Excitation' : 'Preset Laser Line',
      status: 'ok',
    },
    {
      id: 'raman-primary-shift',
      moduleId: 'raman',
      parameter: r.primaryBandLabel || 'Dominant Peak Shift',
      value: r.dominantShiftCm !== null ? rd.dominantShift : null,
      uncertainty: null,
      unit: 'cm⁻¹',
      method: `LM ${rm.deconvCount}-Peak ${ramanModelLabel} · [${rm.winMin}–${rm.winMax} cm⁻¹]`,
      status: r.dominantShiftCm !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'raman', subTab: 'deconv' },
    },
    {
      id: 'raman-fwhm',
      moduleId: 'raman',
      parameter: 'Dominant Peak FWHM',
      value: r.dominantFwhmCm !== null ? rd.dominantFwhm : null,
      uncertainty: null,
      unit: 'cm⁻¹',
      method: `LM ${ramanModelLabel} Deconvolution`,
      status: r.dominantFwhmCm !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'raman', subTab: 'deconv' },
    },
    {
      id: 'raman-r2',
      moduleId: 'raman',
      parameter: 'Deconvolution Fit Quality (R²)',
      value: r.fitRSquared !== null ? rd.fitR2 : null,
      uncertainty: null,
      unit: '—',
      method: `Baseline: ${ramanBaseLabel}`,
      status: r.fitRSquared !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'raman', subTab: 'deconv' },
    },
    {
      id: 'raman-ratio',
      moduleId: 'raman',
      parameter: `Band Ratio (${r.bandRatioLabel})`,
      value:
        r.bandRatioHeight !== null
          ? `${rd.bandRatioHeight}${r.bandRatioArea !== null ? ` (Area: ${rd.bandRatioArea})` : ''}`
          : null,
      uncertainty: null,
      unit: 'ratio',
      method: 'Peak Height I_A/I_B & Area A_A/A_B',
      status: r.bandRatioHeight !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'raman', subTab: 'deconv' },
    },
    {
      id: 'raman-cancado',
      moduleId: 'raman',
      parameter: 'Carbon Crystallite Size (La, Cançado)',
      value: r.carbonLaNm !== null ? rd.carbonLa : null,
      uncertainty: null,
      unit: 'nm',
      method: 'Cançado (2.4×10⁻¹⁰)·λ_L⁴·(A_D/A_G)⁻¹',
      status: r.carbonLaNm !== null ? 'ok' : 'not_applicable',
      note:
        r.carbonLaNm === null
          ? 'Non-carbon spectrum (Cançado La requires D/G bands)'
          : undefined,
    },
    {
      id: 'raman-rruff',
      moduleId: 'raman',
      parameter: 'Top Matched RRUFF Phase',
      value: r.topRruffMatch,
      uncertainty: null,
      unit: '—',
      method: 'Peak-Position Scoring (±15 cm⁻¹)',
      status: r.topRruffMatch !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'raman', subTab: 'peaks' },
    },
  ];

  // -------------------------------------------------------------------------
  // 3. FTIR Section
  // -------------------------------------------------------------------------
  const f = derived.ftir.kpis;
  const fd = derived.ftir.display;
  const fm = modules.ftir;
  const ftirInputMode = derived.ftir.primarySlot?.inputMode ?? fm.displayMode;
  const ftirConverted = ftirInputMode !== f.displayMode;

  const ftirRows: DossierRow[] = [
    {
      id: 'ftir-scale',
      moduleId: 'ftir',
      parameter: 'Display Scale Mode',
      value: f.displayMode === 'transmittance' ? 'Transmittance (%T)' : 'Absorbance (A)',
      uncertainty: null,
      unit: '—',
      method: ftirConverted
        ? ftirInputMode === 'transmittance'
          ? 'Converted via A = −log₁₀(%T/100)'
          : 'Converted via %T = 100·10^(−A)'
        : 'Native Input Scale',
      status: 'ok',
    },
    {
      id: 'ftir-family',
      moduleId: 'ftir',
      parameter: 'Material Family Context',
      value: fd.materialFamilyLabel,
      uncertainty: null,
      unit: '—',
      method: 'Rule-Based Wavenumber Correlation',
      status: 'ok',
    },
    {
      id: 'ftir-top-bands',
      moduleId: 'ftir',
      parameter: 'Top Detected Bands & Assignments',
      value:
        f.topBands.length > 0
          ? f.topBands.map((b) => `${b.wavenumber} cm⁻¹ (${b.group})`).join('; ')
          : null,
      uncertainty: null,
      unit: 'cm⁻¹',
      method: `Auto-Detection (Prominence ≥ ${fm.prominencePct}%)`,
      status: f.topBands.length > 0 ? 'ok' : 'not_run',
      actionTarget: { tab: 'ftir', subTab: 'bands' },
    },
    {
      id: 'ftir-active-group',
      moduleId: 'ftir',
      parameter: 'Active Band Assignment',
      value: f.activeBandGroup,
      uncertainty: null,
      unit: '—',
      method: `Band Window [${fm.winMin}–${fm.winMax} cm⁻¹]`,
      status: f.activeBandGroup !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'ftir', subTab: 'groups' },
    },
    {
      id: 'ftir-area',
      moduleId: 'ftir',
      parameter: 'Active Integrated Band Area',
      value:
        f.integratedAreaAbsCm !== null
          ? `${fd.integratedArea}${f.activeBandCenterCm !== null ? ` @ ${fd.bandCenter} cm⁻¹` : ''}`
          : null,
      uncertainty: null,
      unit: 'Abs·cm⁻¹',
      method: 'Trapezoidal Integration (Local Baseline)',
      status: f.integratedAreaAbsCm !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'ftir', subTab: 'groups' },
    },
  ];

  // -------------------------------------------------------------------------
  // 4. UV-Vis / Tauc Section
  // -------------------------------------------------------------------------
  const t = derived.tauc.kpis;
  const td = derived.tauc.display;
  const tm = modules.tauc;
  const taucPtsInWin = derived.tauc.analysis.points.filter(
    (p) => p.hv >= Math.min(tm.hvMin, tm.hvMax) && p.hv <= Math.max(tm.hvMin, tm.hvMax)
  );
  const taucSlopeSe = computeOlsSlopeStdError(
    taucPtsInWin.map((p) => ({ x: p.hv, y: p.taucY }))
  );
  const egUncertainty = (() => {
    const res = derived.tauc.analysis;
    if (!res.valid || res.bandGapEv === null || !res.slope || taucSlopeSe === null) return null;
    if (tm.extrapolationMode !== 'standard') return null;
    const estSe = Math.abs((res.bandGapEv * taucSlopeSe) / res.slope);
    return Number.isFinite(estSe) && estSe < 1 ? `± ${formatFixed(estSe, 3)}` : null;
  })();

  const taucRows: DossierRow[] = [
    {
      id: 'tauc-transition',
      moduleId: 'tauc',
      parameter: 'Optical Transition Model',
      value: t.transitionLabel,
      uncertainty: null,
      unit: '—',
      method: t.extrapolationMethod,
      status: 'ok',
    },
    {
      id: 'tauc-eg',
      moduleId: 'tauc',
      parameter: 'Optical Band Gap (Eg)',
      value: t.bandGapEv !== null ? td.bandGapEv : null,
      uncertainty: egUncertainty,
      unit: 'eV',
      method: `${t.extrapolationMethod} · [${formatFixed(tm.hvMin, 2)}–${formatFixed(tm.hvMax, 2)} eV]`,
      status: t.bandGapEv !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'tauc', subTab: 'urbach' },
    },
    {
      id: 'tauc-r2',
      moduleId: 'tauc',
      parameter: 'Tauc Edge Fit Quality (R²)',
      value: t.rSquared !== null ? td.rSquared : null,
      uncertainty: null,
      unit: '—',
      method: `OLS Linear Regression (${derived.tauc.analysis.fitCount} pts)`,
      status: t.rSquared !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'tauc', subTab: 'urbach' },
    },
    {
      id: 'tauc-onset',
      moduleId: 'tauc',
      parameter: 'Absorption Onset Wavelength (λ_onset)',
      value: t.absorptionOnsetNm !== null ? td.absorptionOnsetNm : null,
      uncertainty: null,
      unit: 'nm',
      method: 'λ = 1239.84 / Eg',
      status: t.absorptionOnsetNm !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'tauc', subTab: 'urbach' },
    },
    {
      id: 'tauc-urbach',
      moduleId: 'tauc',
      parameter: 'Urbach Tail Energy (Eu)',
      value: t.urbachEnergyMev !== null ? td.urbachEnergyMev : null,
      uncertainty: null,
      unit: 'meV',
      method: `ln(α) Linear Slope · [${formatFixed(tm.urbachMin, 2)}–${formatFixed(tm.urbachMax, 2)} eV]`,
      status: t.urbachEnergyMev !== null ? 'ok' : 'not_run',
      note: t.urbachExceedsBandGap ? 'Warning: Urbach window ≥ Eg' : undefined,
      actionTarget: { tab: 'tauc', subTab: 'urbach' },
    },
  ];

  // -------------------------------------------------------------------------
  // 5. BET Physisorption Section
  // -------------------------------------------------------------------------
  const b = derived.bet.kpis;
  const bd = derived.bet.display;
  const bm = modules.bet;

  const betRows: DossierRow[] = [
    {
      id: 'bet-iupac',
      moduleId: 'bet',
      parameter: 'IUPAC Isotherm Classification',
      value: b.iupacClassification,
      uncertainty: null,
      unit: '—',
      method: 'IUPAC 2015 Physisorption & Hysteresis',
      status: 'ok',
    },
    {
      id: 'bet-sbet',
      moduleId: 'bet',
      parameter: 'BET Specific Surface Area (S_BET)',
      value: b.betSurfaceAreaM2g !== null ? bd.betSurfaceArea : null,
      uncertainty: null,
      unit: 'm²/g',
      method: `ISO-9277 BET (${formatFixed(bm.pMin, 3)}–${formatFixed(bm.pMax, 3)} P/P₀)`,
      status: b.betSurfaceAreaM2g !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'bet', subTab: 'bet' },
    },
    {
      id: 'bet-c',
      moduleId: 'bet',
      parameter: 'BET C-Constant',
      value: b.betConstantC !== null ? bd.betConstantC : null,
      uncertainty: null,
      unit: '—',
      method: '1 + slope / intercept (ISO-9277)',
      status: b.betConstantC !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'bet', subTab: 'bet' },
    },
    {
      id: 'bet-r2',
      moduleId: 'bet',
      parameter: 'BET Linearity (R²)',
      value: b.rSquared !== null ? bd.rSquared : null,
      uncertainty: null,
      unit: '—',
      method: `OLS Transform (${derived.bet.analysis.fitPoints.length} pts)`,
      status: b.rSquared !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'bet', subTab: 'bet' },
    },
    {
      id: 'bet-sext',
      moduleId: 'bet',
      parameter: 'External Surface Area (S_ext)',
      value: b.externalAreaM2g !== null ? bd.externalArea : null,
      uncertainty: null,
      unit: 'm²/g',
      method: `Harkins-Jura t-Plot (${formatFixed(bm.tMin, 2)}–${formatFixed(bm.tMax, 2)} nm)`,
      status: b.externalAreaM2g !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'bet', subTab: 'tplot' },
    },
    {
      id: 'bet-smicro',
      moduleId: 'bet',
      parameter: 'Micropore Area (S_micro)',
      value: b.isMicroporeNegligible
        ? null
        : b.microporeAreaM2g !== null
        ? bd.microporeArea
        : null,
      uncertainty: null,
      unit: 'm²/g',
      method: 'Harkins-Jura t-Plot (S_BET − S_ext)',
      status: b.isMicroporeNegligible
        ? 'not_applicable'
        : b.microporeAreaM2g !== null
        ? 'ok'
        : 'not_run',
      note: b.isMicroporeNegligible ? 'Non-microporous (V_micro < 0.002 cm³/g)' : undefined,
      actionTarget: { tab: 'bet', subTab: 'tplot' },
    },
    {
      id: 'bet-vtotal',
      moduleId: 'bet',
      parameter: 'Total Pore Volume (V_total)',
      value: b.totalPoreVolumeCm3g !== null ? bd.totalPoreVolume : null,
      uncertainty: null,
      unit: 'cm³/g',
      method: `Single-Point Gurvich (P/P₀ ≈ ${formatFixed(derived.bet.analysis.poreVolumeRefPRel ?? 0.99, 2)})`,
      status: b.totalPoreVolumeCm3g !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'bet', subTab: 'bet' },
    },
    {
      id: 'bet-vmicro',
      moduleId: 'bet',
      parameter: 'Micropore Volume (V_micro)',
      value: b.microporeVolumeCm3g !== null ? bd.microporeVolume : null,
      uncertainty: null,
      unit: 'cm³/g',
      method: 'Harkins-Jura t-Plot Intercept',
      status: b.microporeVolumeCm3g !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'bet', subTab: 'tplot' },
    },
    {
      id: 'bet-davg',
      moduleId: 'bet',
      parameter: 'Average Pore Diameter (D_avg)',
      value: b.avgPoreDiameterNm !== null ? bd.avgPoreDiameter : null,
      uncertainty: null,
      unit: 'nm',
      method: '4 · V_total / S_BET (Cylindrical)',
      status: b.avgPoreDiameterNm !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'bet', subTab: 'bet' },
    },
    {
      id: 'bet-dpeak',
      moduleId: 'bet',
      parameter: 'BJH Peak Pore Diameter (D_peak)',
      value: b.bjhPeakDiameterNm !== null ? bd.bjhPeakDiameter : null,
      uncertainty: null,
      unit: 'nm',
      method: bm.bjhBranch === 'desorption' ? 'BJH Desorption (Kelvin + HJ)' : 'BJH Adsorption (Kelvin + HJ)',
      status: b.bjhPeakDiameterNm !== null ? 'ok' : 'not_run',
      actionTarget: { tab: 'bet', subTab: 'bjh' },
    },
    {
      id: 'bet-rouquerol',
      moduleId: 'bet',
      parameter: 'ISO-9277 Rouquerol Validation',
      value: b.rouquerolStatus,
      uncertainty: null,
      unit: '—',
      method: '4-Point ISO-9277 Consistency Check',
      status: 'ok',
    },
  ];

  // -------------------------------------------------------------------------
  // Assemble Sections + Figure Captions + Mixed-Material Assessment
  // -------------------------------------------------------------------------
  const sections: DossierSection[] = [
    {
      moduleId: 'xrd',
      pillarNumber: 1,
      title: isDxrdActive
        ? '1. Crystal Structure — XRD (d-XRD active)'
        : '1. Crystal Structure — XRD',
      shortTitle: 'XRD',
      datasetName: x.datasetName,
      sourceType: x.sourceType,
      sourceBadgeLabel: x.sourceType === 'uploaded' ? 'Uploaded Data' : 'Demo / Preset Data',
      figureCaption: `Fig. 1 — ${x.radiationSource} XRD pattern${
        isDxrdActive
          ? ` (d-XRD active: ${xrdSub.sourceLabel}, k = ${formatFixed(xrdSub.scale, 2)}, Δ2θ = ${formatFixed(xrdSub.shiftDeg, 2)}°${
              xrdSub.isExploratoryCif ? '; Simulated CIF — Exploratory' : ''
            })`
          : ''
      }${
        x.primaryTwoThetaDeg !== null
          ? ` with ${xrdProfileLabel} fit at 2θ₀ = ${xd.twoTheta0}°`
          : ''
      }.`,
      rows: xrdRows,
    },
    {
      moduleId: 'raman',
      pillarNumber: 2,
      title: '2. Vibrational & Defect Structure — Raman',
      shortTitle: 'Raman',
      datasetName: r.datasetName,
      sourceType: r.sourceType,
      sourceBadgeLabel: r.sourceType === 'uploaded' ? 'Uploaded Data' : 'Demo / Preset Data',
      figureCaption: `Fig. 2 — ${rd.laserNm} nm Raman spectrum${
        r.dominantShiftCm !== null
          ? ` (${r.primaryBandLabel}: ${rd.dominantShift} cm⁻¹)`
          : ''
      }.`,
      rows: ramanRows,
    },
    {
      moduleId: 'ftir',
      pillarNumber: 3,
      title: '3. Surface Functional Groups — FTIR',
      shortTitle: 'FTIR',
      datasetName: f.datasetName,
      sourceType: f.sourceType,
      sourceBadgeLabel: f.sourceType === 'uploaded' ? 'Uploaded Data' : 'Demo / Preset Data',
      figureCaption: `Fig. 3 — FTIR ${f.displayMode === 'transmittance' ? '%T' : 'Abs'} spectrum${
        f.activeBandCenterCm !== null ? ` (active band @ ${fd.bandCenter} cm⁻¹)` : ''
      }.`,
      rows: ftirRows,
    },
    {
      moduleId: 'tauc',
      pillarNumber: 4,
      title: '4. Electronic Band Structure — UV-Vis / Tauc',
      shortTitle: 'UV-Vis / Tauc',
      datasetName: t.datasetName,
      sourceType: t.sourceType,
      sourceBadgeLabel: t.sourceType === 'uploaded' ? 'Uploaded Data' : 'Demo / Preset Data',
      figureCaption: `Fig. 4 — Tauc ${t.transitionLabel} plot${
        t.bandGapEv !== null ? ` yielding Eg = ${td.bandGapEv} eV` : ''
      }.`,
      rows: taucRows,
    },
    {
      moduleId: 'bet',
      pillarNumber: 5,
      title: '5. Textural & Pore Properties — BET Physisorption',
      shortTitle: 'BET',
      datasetName: b.datasetName,
      sourceType: b.sourceType,
      sourceBadgeLabel: b.sourceType === 'uploaded' ? 'Uploaded Data' : 'Demo / Preset Data',
      figureCaption: `Fig. 5 — N₂ isotherm at 77 K (${b.iupacClassification}${
        b.betSurfaceAreaM2g !== null ? `, S_BET = ${bd.betSurfaceArea} m²/g` : ''
      }).`,
      rows: betRows,
    },
  ];

  const mixedMaterial = assessMixedMaterials([
    {
      moduleId: 'xrd',
      datasetName: x.datasetName,
      sourceType: x.sourceType,
      presetId: xm.datasets[0]?.presetId,
    },
    {
      moduleId: 'raman',
      datasetName: r.datasetName,
      sourceType: r.sourceType,
      presetId: rm.datasets[0]?.presetId,
    },
    {
      moduleId: 'ftir',
      datasetName: f.datasetName,
      sourceType: f.sourceType,
      presetId: fm.datasets[0]?.presetId,
    },
    {
      moduleId: 'tauc',
      datasetName: t.datasetName,
      sourceType: t.sourceType,
      presetId: tm.presetId,
    },
    {
      moduleId: 'bet',
      datasetName: b.datasetName,
      sourceType: b.sourceType,
      presetId: bm.presetId,
    },
  ]);

  // -------------------------------------------------------------------------
  // Appendix B — Reproducibility Parameter Snapshot
  // -------------------------------------------------------------------------
  const xrdRadMeta = RADIATION_WAVELENGTHS[derived.xrd.activeRadSource];
  const ftirFamilyMeta =
    FTIR_MATERIAL_FAMILIES.find((item) => item.value === (fm.materialFamily ?? 'auto')) ??
    FTIR_MATERIAL_FAMILIES[0];

  const reproducibilityParams: ReproducibilityParamItem[] = [
    // XRD
    { moduleId: 'xrd', moduleLabel: 'XRD', key: 'Radiation Wavelength (λ₁)', value: xrdRadMeta.symbol },
    {
      moduleId: 'xrd',
      moduleLabel: 'XRD',
      key: 'Preprocessing',
      value: `SG ${xm.sgWindow === 0 ? 'Off' : `${xm.sgWindow}-pt`} · Kα₂ ${xm.stripKAlpha2 ? 'Stripped' : 'Kept'} · Baseline ${
        xm.baselineMode === 'snip'
          ? `SNIP (m=${xm.snipWindow ?? 24})`
          : xm.baselineMode === 'anchor-spline'
            ? `Anchor Spline (${xm.splineAnchors ?? 10} pts)`
            : xm.baselineMode
      }${
        derived.xrd.effectiveNormalizationMode !== 'none'
          ? ` · Norm ${derived.xrd.effectiveNormalizationMode}`
          : ''
      }${xm.cropEnabled ? ` · Crop [${formatFixed(xm.cropMin, 1)}–${formatFixed(xm.cropMax, 1)}°]` : ''}${
        Math.abs(xm.zeroOffsetDeg ?? 0) > 1e-4 ? ` · Δ2θ_cal ${formatFixed(xm.zeroOffsetDeg, 3)}°` : ''
      }`,
    },
    { moduleId: 'xrd', moduleLabel: 'XRD', key: 'Peak Window & Model', value: `[${formatFixed(xm.peakMin, 2)}, ${formatFixed(xm.peakMax, 2)}°] · ${xm.deconvPeakCount}-peak ${xrdProfileLabel}` },
    {
      moduleId: 'xrd',
      moduleLabel: 'XRD',
      key: 'Scherrer Constants',
      value: `βᵢ = ${formatFixed(xm.betaInst, 2)}° · K = ${formatFixed(xm.shapeFactorK, 2)} · ${xm.corrMode} (${
        xm.scherrerBroadeningInput === 'integral-breadth' ? 'β_int' : 'FWHM'
      })`,
    },
    { moduleId: 'xrd', moduleLabel: 'XRD', key: 'Lattice System & W-H Peaks', value: `${xm.crystalSystem} · ${xm.whPeaks.length} peaks` },
    ...(isDxrdActive
      ? [
          {
            moduleId: 'xrd' as const,
            moduleLabel: 'XRD',
            key: 'd-XRD Support Source',
            value: `${xrdSub.sourceLabel} (${
              xrdSub.isExploratoryCif ? 'Simulated CIF — Exploratory' : 'Experimental / Blank Scan'
            })`,
          },
          {
            moduleId: 'xrd' as const,
            moduleLabel: 'XRD',
            key: 'd-XRD Scale & Shift',
            value: `k = ${formatFixed(xrdSub.scale, 3)} · Δ2θ = ${formatFixed(xrdSub.shiftDeg, 3)}°${
              xrdSub.alignmentModel === 'displacement-strain'
                ? ` + s·cosθ (${formatFixed(xrdSub.displacementS, 3)}°) + ε·tanθ (${formatFixed(xrdSub.strainEps, 3)}°)`
                : ''
            }${xrdSub.preNormMode !== 'none' ? ` · Pre-Norm ${xrdSub.preNormMode}` : ''}${
              xrdSub.widthBlurSigma > 1e-4 ? ` · Blur σ = ${formatFixed(xrdSub.widthBlurSigma, 3)}°` : ''
            } · Clamp Neg. ${xrdSubCfg.clampNegative ? 'On' : 'Off'}`,
          },
          ...(xrdSubCfg.useAnchorWindow
            ? [
                {
                  moduleId: 'xrd' as const,
                  moduleLabel: 'XRD',
                  key: 'd-XRD Anchor Window',
                  value: `[${formatFixed(xrdSubCfg.anchorMin, 2)}, ${formatFixed(xrdSubCfg.anchorMax, 2)}°]`,
                },
              ]
            : []),
          ...(xrdSubCfg.rangeOnlyEnabled
            ? [
                {
                  moduleId: 'xrd' as const,
                  moduleLabel: 'XRD',
                  key: 'd-XRD Active Range',
                  value: `[${formatFixed(xrdSubCfg.subRangeMin, 1)}, ${formatFixed(xrdSubCfg.subRangeMax, 1)}°]`,
                },
              ]
            : []),
          ...(xrdSubCfg.exclusionZones && xrdSubCfg.exclusionZones.length > 0
            ? [
                {
                  moduleId: 'xrd' as const,
                  moduleLabel: 'XRD',
                  key: 'd-XRD Exclusion Zones',
                  value: xrdSubCfg.exclusionZones
                    .map((z) => `${z.label ? `${z.label} ` : ''}[${formatFixed(z.min, 1)}–${formatFixed(z.max, 1)}°]`)
                    .join('; '),
                },
              ]
            : []),
          ...(xrdSub.isExploratoryCif
            ? [
                {
                  moduleId: 'xrd' as const,
                  moduleLabel: 'XRD',
                  key: 'd-XRD CIF Simulation',
                  value: `FWHM = ${formatFixed(xrdSubCfg.simFwhm, 2)}° · η = ${formatFixed(xrdSubCfg.simEta, 2)}`,
                },
              ]
            : []),
        ]
      : []),

    // Raman
    { moduleId: 'raman', moduleLabel: 'Raman', key: 'Laser Excitation (λ_L)', value: `${rd.laserNm} nm (${rm.laserMode})` },
    { moduleId: 'raman', moduleLabel: 'Raman', key: 'Baseline & Smoothing', value: `${ramanBaseLabel} · SG ${rm.sgWindow === 0 ? 'Off' : `${rm.sgWindow}-pt`}` },
    { moduleId: 'raman', moduleLabel: 'Raman', key: 'Deconvolution Window', value: `[${rm.winMin}, ${rm.winMax} cm⁻¹] · ${rm.deconvCount}-peak ${ramanModelLabel}` },

    // FTIR
    { moduleId: 'ftir', moduleLabel: 'FTIR', key: 'Input / Display Scale', value: `Input ${ftirInputMode === 'transmittance' ? '%T' : 'Abs'} → Display ${fm.displayMode === 'transmittance' ? '%T' : 'Abs'} · Axis ${fm.reverseAxis ? '4000→400' : '400→4000'}` },
    { moduleId: 'ftir', moduleLabel: 'FTIR', key: 'Material Family & Preprocessing', value: `${ftirFamilyMeta.label} · Baseline ${fm.baselineMode} · SG ${fm.sgWindow === 0 ? 'Off' : `${fm.sgWindow}-pt`}` },
    { moduleId: 'ftir', moduleLabel: 'FTIR', key: 'Active Band Window', value: `[${fm.winMin}, ${fm.winMax} cm⁻¹] · Prominence ≥ ${fm.prominencePct}%` },

    // UV-Vis / Tauc
    { moduleId: 'tauc', moduleLabel: 'UV-Vis', key: 'Optical Input & Transition', value: `${tm.inputMode} · ${t.transitionLabel} · SG ${tm.smoothWindow === 0 ? 'Off' : `${tm.smoothWindow}-pt`}` },
    { moduleId: 'tauc', moduleLabel: 'UV-Vis', key: 'Edge & Extrapolation', value: `[${formatFixed(tm.hvMin, 2)}, ${formatFixed(tm.hvMax, 2)} eV] · ${t.extrapolationMethod}` },
    { moduleId: 'tauc', moduleLabel: 'UV-Vis', key: 'Urbach & Baseline Windows', value: `Urbach [${formatFixed(tm.urbachMin, 2)}, ${formatFixed(tm.urbachMax, 2)} eV] · Base [${formatFixed(tm.baseMin, 2)}, ${formatFixed(tm.baseMax, 2)} eV]` },

    // BET
    { moduleId: 'bet', moduleLabel: 'BET', key: 'BET Fit Window & Adsorbate', value: `P/P₀ [${formatFixed(bm.pMin, 3)}, ${formatFixed(bm.pMax, 3)}] · σ_N₂ = ${formatFixed(bm.crossSection, 3)} nm²` },
    { moduleId: 'bet', moduleLabel: 'BET', key: 't-Plot & BJH Configuration', value: `t [${formatFixed(bm.tMin, 2)}, ${formatFixed(bm.tMax, 2)} nm] · BJH ${bm.bjhBranch} (${bm.bjhYMode})` },
  ];

  return {
    softwareVersion: PHASELAB_VERSION,
    generatedAt,
    sampleMetadata: {
      sampleName: sampleMetadata.sampleName,
      formula: sampleMetadata.formula ?? '',
      operator: sampleMetadata.operator ?? '',
      date: sampleMetadata.date,
      notes: sampleMetadata.notes ?? '',
    },
    mixedMaterial,
    sections,
    appendixEquations: APPENDIX_EQUATIONS,
    reproducibilityParams,
  };
}
