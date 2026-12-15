import { XRD_PRESETS, TAUC_PRESETS, BET_PRESETS } from '../data/presets';
import {
  RADIATION_WAVELENGTHS,
  analyzePeakWindow,
  applySavitzkyGolaySmoothing,
  computeCrystallinityIndex,
  computeWilliamsonHall,
  convertPatternWavelength,
  normalizePattern,
  refineLatticeParameters,
  stripKAlpha2Rachinger,
  subtractPiecewiseLinearBaseline,
  type BaselineMode,
  type BroadeningCorrectionMode,
  type CrystalSystem,
  type PeakProfileModel,
  type RadiationSource,
  type SavitzkyGolayWindow,
  type WhPeakEntry,
} from '../math/xrd';
import {
  RAMAN_PRESETS,
  computeRamanBandRatio,
  deconvolveRamanWindow,
  detectRamanPeaks,
  isCarbonDBand,
  isCarbonGBand,
  preprocessRamanSpectrum,
  type ModPolyDegree,
  type RamanBaselineMode,
} from '../math/raman';
import { RRUFF_BUILTIN_LIBRARY, type RruffReferencePhase } from '../data/rruffLibrary';
import { scoreRruffPhaseMatch } from '../math/rruff';
import {
  FTIR_PRESETS,
  analyzeFtirBandWindow,
  detectFtirBands,
  preprocessFtirSpectrum,
  type FtirBaselineMode,
  type FtirScaleMode,
} from '../math/ftir';
import {
  TAUC_TRANSITIONS,
  analyzeTaucPlot,
  analyzeUrbachTail,
  type ExtrapolationMode,
  type OpticalInputMode,
  type TaucSmoothWindow,
  type TaucTransitionType,
} from '../math/tauc';
import {
  analyzeBetIsotherm,
  analyzeTPlot,
  classifyIupacIsotherm,
  computeBjhDistribution,
  type BjhBranch,
  type BjhYAxisMode,
} from '../math/bet';
import type { Point2D } from '../math/regression';
import type { UploadedDataset } from '../components/DataUploader';
import type { LoadedReferencePhase } from '../components/CodReferencePanel';
import type {
  LoadedRamanReference,
  RamanRefDisplayStyle,
} from '../components/RruffReferencePanel';

export const WORKSPACE_SCHEMA_VERSION = '1.0' as const;
export const WORKSPACE_STORAGE_KEY = 'phaselab_workspace_v1';

export type ModuleId = 'xrd' | 'raman' | 'ftir' | 'tauc' | 'bet';
export type DataSourceOrigin = 'preset' | 'uploaded';
export type StorageSaveStatus = 'idle' | 'full' | 'settings-only' | 'error';

export interface SampleMetadata {
  sampleName: string;
  formula: string;
  notes: string;
  date: string;
}

// ---------------------------------------------------------------------------
// Per-Module State Types
// ---------------------------------------------------------------------------

export interface XrdDatasetSlot {
  id: string;
  label: string;
  presetId: string | null;
  uploaded: UploadedDataset | null;
  points: Point2D[];
}

export interface XrdWorkspaceState {
  datasets: XrdDatasetSlot[];
  sourceRad: RadiationSource;
  convertWavelength: boolean;
  targetRad: RadiationSource;
  sgWindow: SavitzkyGolayWindow;
  stripKAlpha2: boolean;
  baselineMode: BaselineMode;
  normalize: boolean;
  verticalOffset: number;
  showRefSticks: boolean;
  showAmorphousHalo: boolean;
  prominencePct: number;
  peakMin: number;
  peakMax: number;
  deconvPeakCount: 1 | 2 | 3;
  profileModel: PeakProfileModel;
  eta: number;
  betaInst: number;
  corrMode: BroadeningCorrectionMode;
  shapeFactorK: number;
  ratioPeakAId: string | null;
  ratioPeakBId: string | null;
  whPeaks: WhPeakEntry[];
  crystalSystem: CrystalSystem;
  loadedRefPhases: LoadedReferencePhase[];
}

export interface RamanDatasetSlot {
  id: string;
  label: string;
  presetId: string | null;
  uploaded: UploadedDataset | null;
  points: Point2D[];
}

export interface RamanWorkspaceState {
  datasets: RamanDatasetSlot[];
  baselineMode: RamanBaselineMode;
  modPolyDegree: ModPolyDegree;
  showFittedBaseline: boolean;
  sgWindow: SavitzkyGolayWindow;
  showModeMarkers: boolean;
  normalize: boolean;
  verticalOffset: number;
  laserMode: '532' | '633' | '785' | 'custom';
  customLaserNm: number;
  prominencePct: number;
  winMin: number;
  winMax: number;
  deconvCount: 1 | 2 | 3;
  profileModel: PeakProfileModel;
  eta: number;
  bandAId: string | null;
  bandBId: string | null;
  loadedRefs: LoadedRamanReference[];
  refDisplayStyle: RamanRefDisplayStyle;
}

export interface FtirDatasetSlot {
  id: string;
  label: string;
  presetId: string | null;
  uploaded: UploadedDataset | null;
  inputMode: FtirScaleMode;
  points: Point2D[];
}

export interface FtirWorkspaceState {
  datasets: FtirDatasetSlot[];
  displayMode: FtirScaleMode;
  reverseAxis: boolean;
  baselineMode: FtirBaselineMode;
  sgWindow: SavitzkyGolayWindow;
  verticalOffset: number;
  activeGroupIds: string[];
  prominencePct: number;
  winMin: number;
  winMax: number;
}

export type OpticalViewMode = 'tauc' | 'raw' | 'split';

export interface ComparisonOpticalSample {
  id: string;
  name: string;
  color: string;
  inputMode: OpticalInputMode;
  transition: TaucTransitionType;
  windowEv: [number, number];
  baselineWindowEv: [number, number];
  points: Point2D[];
  presetId?: string | null;
}

export interface TaucWorkspaceState {
  presetId: string | null;
  uploaded: UploadedDataset | null;
  inputMode: OpticalInputMode;
  transition: TaucTransitionType;
  smoothWindow: TaucSmoothWindow;
  extrapolationMode: ExtrapolationMode;
  hvMin: number;
  hvMax: number;
  baseMin: number;
  baseMax: number;
  dragTarget: 'edge' | 'baseline';
  viewMode: OpticalViewMode;
  urbachOpen: boolean;
  urbachMin: number;
  urbachMax: number;
  comparisons: ComparisonOpticalSample[];
  comparePresetPick: string;
}

export interface ComparisonBetSample {
  id: string;
  name: string;
  color: string;
  adsorption: Point2D[];
  desorption: Point2D[];
  defaultRange: [number, number];
  defaultTPlotRange: [number, number];
  presetId?: string | null;
}

export interface BetWorkspaceState {
  presetId: string | null;
  uploadedPrimary: {
    dataset: UploadedDataset;
    adsorption: Point2D[];
    desorption: Point2D[];
  } | null;
  uploadedDesOverride: UploadedDataset | null;
  showDesorption: boolean;
  pMin: number;
  pMax: number;
  crossSection: number;
  tMin: number;
  tMax: number;
  bjhBranch: BjhBranch;
  bjhYMode: BjhYAxisMode;
  bjhXScale: 'log' | 'linear';
  comparisons: ComparisonBetSample[];
  comparePresetPick: string;
}

// ---------------------------------------------------------------------------
// Per-Module Summary KPI Types
// ---------------------------------------------------------------------------

export interface XrdKpis {
  datasetName: string;
  sourceType: DataSourceOrigin;
  radiationSource: string;
  primaryTwoThetaDeg: number | null;
  dSpacingAngstrom: number | null;
  scherrerSizeNm: number | null;
  whCrystalliteSizeNm: number | null;
  whMicrostrainPct: number | null;
  latticeSystem: CrystalSystem;
  latticeA: number | null;
  latticeB: number | null;
  latticeC: number | null;
  cellVolumeA3: number | null;
  cOverA: number | null;
  crystallinityIndexPct: number | null;
  activeCodReferences: string[];
}

export interface RamanKpis {
  datasetName: string;
  sourceType: DataSourceOrigin;
  laserNm: number;
  dominantShiftCm: number | null;
  dominantFwhmCm: number | null;
  bandRatioLabel: string;
  bandRatioHeight: number | null;
  bandRatioArea: number | null;
  carbonLaNm: number | null;
  topRruffMatch: string | null;
}

export interface FtirKpis {
  datasetName: string;
  sourceType: DataSourceOrigin;
  displayMode: FtirScaleMode;
  topBands: Array<{ wavenumber: number; group: string }>;
  activeBandCenterCm: number | null;
  activeBandGroup: string | null;
  integratedAreaAbsCm: number | null;
}

export interface TaucKpis {
  datasetName: string;
  sourceType: DataSourceOrigin;
  transitionLabel: string;
  extrapolationMethod: 'Standard (y = 0)' | 'Makuła (2-Tangent)';
  bandGapEv: number | null;
  rSquared: number | null;
  absorptionOnsetNm: number | null;
  urbachEnergyMev: number | null;
}

export interface BetKpis {
  datasetName: string;
  sourceType: DataSourceOrigin;
  iupacClassification: string;
  betSurfaceAreaM2g: number | null;
  betConstantC: number | null;
  externalAreaM2g: number | null;
  microporeAreaM2g: number | null;
  totalPoreVolumeCm3g: number | null;
  microporeVolumeCm3g: number | null;
  avgPoreDiameterNm: number | null;
  bjhPeakDiameterNm: number | null;
  rouquerolStatus: string;
}

export interface WorkspaceKpis {
  xrd: XrdKpis;
  raman: RamanKpis;
  ftir: FtirKpis;
  tauc: TaucKpis;
  bet: BetKpis;
}

export interface WorkspaceModulesState {
  xrd: XrdWorkspaceState;
  raman: RamanWorkspaceState;
  ftir: FtirWorkspaceState;
  tauc: TaucWorkspaceState;
  bet: BetWorkspaceState;
}

export interface WorkspaceSessionFile {
  schemaVersion: typeof WORKSPACE_SCHEMA_VERSION;
  exportedAt: string;
  sampleMetadata: SampleMetadata;
  modules: WorkspaceModulesState;
  kpis: WorkspaceKpis;
}

// ---------------------------------------------------------------------------
// Default State Builders
// ---------------------------------------------------------------------------

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createDefaultSampleMetadata(): SampleMetadata {
  return {
    sampleName: 'Sample-01',
    formula: '',
    notes: '',
    date: todayIsoDate(),
  };
}

export function createDefaultXrdState(): XrdWorkspaceState {
  const initialPreset = XRD_PRESETS[0];
  return {
    datasets: [
      {
        id: 'slot-1',
        label: initialPreset.shortName,
        presetId: initialPreset.id,
        uploaded: null,
        points: initialPreset.points,
      },
    ],
    sourceRad: 'Cu',
    convertWavelength: false,
    targetRad: 'Co',
    sgWindow: 0,
    stripKAlpha2: false,
    baselineMode: 'none',
    normalize: false,
    verticalOffset: 0,
    showRefSticks: true,
    showAmorphousHalo: false,
    prominencePct: 8,
    peakMin: initialPreset.defaultPeakWindow[0],
    peakMax: initialPreset.defaultPeakWindow[1],
    deconvPeakCount: 1,
    profileModel: 'pseudo-voigt',
    eta: 0.5,
    betaInst: 0.08,
    corrMode: 'gaussian',
    shapeFactorK: 0.9,
    ratioPeakAId: null,
    ratioPeakBId: null,
    whPeaks: [],
    crystalSystem: initialPreset.id === 'licoo2' ? 'hexagonal' : 'cubic',
    loadedRefPhases: [],
  };
}

export function createDefaultRamanState(): RamanWorkspaceState {
  const initialPreset = RAMAN_PRESETS[0];
  return {
    datasets: [
      {
        id: 'raman-slot-1',
        label: initialPreset.shortName,
        presetId: initialPreset.id,
        uploaded: null,
        points: initialPreset.points,
      },
    ],
    baselineMode: 'modpoly',
    modPolyDegree: 3,
    showFittedBaseline: false,
    sgWindow: 0,
    showModeMarkers: true,
    normalize: false,
    verticalOffset: 0,
    laserMode: '532',
    customLaserNm: 514.5,
    prominencePct: 8,
    winMin: initialPreset.defaultWindow[0],
    winMax: initialPreset.defaultWindow[1],
    deconvCount: 2,
    profileModel: 'pseudo-voigt',
    eta: 0.7,
    bandAId: null,
    bandBId: null,
    loadedRefs: [],
    refDisplayStyle: 'sticks',
  };
}

export function createDefaultFtirState(): FtirWorkspaceState {
  const initialPreset = FTIR_PRESETS[0];
  return {
    datasets: [
      {
        id: 'ftir-slot-1',
        label: initialPreset.name,
        presetId: initialPreset.id,
        uploaded: null,
        inputMode: initialPreset.inputMode,
        points: initialPreset.points,
      },
    ],
    displayMode: 'transmittance',
    reverseAxis: true,
    baselineMode: 'none',
    sgWindow: 0,
    verticalOffset: 0,
    activeGroupIds: [...initialPreset.defaultActiveGroups],
    prominencePct: 8,
    winMin: initialPreset.defaultWindow[0],
    winMax: initialPreset.defaultWindow[1],
  };
}

export function createDefaultTaucState(): TaucWorkspaceState {
  const initial = TAUC_PRESETS[0];
  return {
    presetId: initial.id,
    uploaded: null,
    inputMode: initial.inputMode,
    transition: initial.defaultTransition,
    smoothWindow: 0,
    extrapolationMode: 'standard',
    hvMin: initial.defaultWindowEv[0],
    hvMax: initial.defaultWindowEv[1],
    baseMin: initial.defaultBaselineWindowEv[0],
    baseMax: initial.defaultBaselineWindowEv[1],
    dragTarget: 'edge',
    viewMode: 'tauc',
    urbachOpen: true,
    urbachMin: initial.defaultUrbachWindowEv[0],
    urbachMax: initial.defaultUrbachWindowEv[1],
    comparisons: [],
    comparePresetPick: 'g-c3n4',
  };
}

export function createDefaultBetState(): BetWorkspaceState {
  const initial = BET_PRESETS[0];
  return {
    presetId: initial.id,
    uploadedPrimary: null,
    uploadedDesOverride: null,
    showDesorption: true,
    pMin: initial.defaultRange[0],
    pMax: initial.defaultRange[1],
    crossSection: 0.162,
    tMin: initial.defaultTPlotRange[0],
    tMax: initial.defaultTPlotRange[1],
    bjhBranch: 'desorption',
    bjhYMode: 'dVdLogD',
    bjhXScale: 'log',
    comparisons: [],
    comparePresetPick: 'activated-carbon-i',
  };
}

export function createDefaultModulesState(): WorkspaceModulesState {
  return {
    xrd: createDefaultXrdState(),
    raman: createDefaultRamanState(),
    ftir: createDefaultFtirState(),
    tauc: createDefaultTaucState(),
    bet: createDefaultBetState(),
  };
}

// ---------------------------------------------------------------------------
// Pure KPI Calculators (ensure all 5 modules have live KPIs even before visited)
// ---------------------------------------------------------------------------

export function computeXrdKpisFromState(s: XrdWorkspaceState): XrdKpis {
  const primarySlot = s.datasets[0];
  const activeRadSource = s.convertWavelength ? s.targetRad : s.sourceRad;
  const sourceLambda = RADIATION_WAVELENGTHS[s.sourceRad].lambdaAngstrom;
  const activeLambda = RADIATION_WAVELENGTHS[activeRadSource].lambdaAngstrom;
  const radInfo = RADIATION_WAVELENGTHS[activeRadSource];

  let pts = primarySlot?.points ?? [];
  if (s.convertWavelength && s.sourceRad !== s.targetRad) {
    pts = convertPatternWavelength(pts, sourceLambda, activeLambda);
  }
  if (s.sgWindow !== 0) pts = applySavitzkyGolaySmoothing(pts, s.sgWindow);
  if (s.stripKAlpha2) pts = stripKAlpha2Rachinger(pts, activeRadSource);
  if (s.baselineMode === 'piecewise-linear') pts = subtractPiecewiseLinearBaseline(pts);
  if (s.normalize) pts = normalizePattern(pts);

  const peak = analyzePeakWindow({
    points: pts,
    minTwoTheta: s.peakMin,
    maxTwoTheta: s.peakMax,
    lambdaAngstrom: activeLambda,
    betaInstDeg: s.betaInst,
    correctionMode: s.corrMode,
    shapeFactorK: s.shapeFactorK,
    model: s.profileModel,
    eta: s.eta,
  });
  const ci = computeCrystallinityIndex(pts);
  const wh = computeWilliamsonHall(s.whPeaks, activeLambda, s.shapeFactorK);
  const lat = refineLatticeParameters(s.whPeaks, s.crystalSystem, activeLambda);

  return {
    datasetName: primarySlot?.label ?? 'Untitled XRD',
    sourceType: primarySlot?.presetId && !primarySlot.uploaded ? 'preset' : 'uploaded',
    radiationSource: radInfo.symbol,
    primaryTwoThetaDeg: peak.valid ? peak.twoTheta0 : null,
    dSpacingAngstrom: peak.valid ? peak.dSpacing : null,
    scherrerSizeNm: peak.valid ? peak.scherrerSizeNm : null,
    whCrystalliteSizeNm: wh.valid ? wh.crystalliteSizeNm : null,
    whMicrostrainPct: wh.valid && wh.microstrain !== null ? wh.microstrain * 100 : null,
    latticeSystem: s.crystalSystem,
    latticeA: lat.valid ? lat.a : null,
    latticeB: lat.valid ? lat.b : null,
    latticeC: lat.valid ? lat.c : null,
    cellVolumeA3: lat.valid ? lat.volume : null,
    cOverA: lat.valid ? lat.cOverA : null,
    crystallinityIndexPct: ci.valid ? ci.ciPct : null,
    activeCodReferences: s.loadedRefPhases
      .filter((p) => p.visible)
      .map((p) => (p.codId ? `${p.formula} (COD ${p.codId})` : p.name || p.formula)),
  };
}

export function findTopRruffMatchLabel(
  detectedPeakShifts: number[],
  customLibrary: RruffReferencePhase[] = []
): string | null {
  if (detectedPeakShifts.length === 0) return null;
  const all = [...customLibrary, ...RRUFF_BUILTIN_LIBRARY];
  let bestPhase: RruffReferencePhase | null = null;
  let bestScore = 0;
  let bestMatched = 0;
  for (const phase of all) {
    const res = scoreRruffPhaseMatch(phase.peaks, detectedPeakShifts, 15, 15);
    if (
      res.scorePct > bestScore ||
      (res.scorePct === bestScore && res.matchedCount > bestMatched)
    ) {
      bestScore = res.scorePct;
      bestMatched = res.matchedCount;
      bestPhase = phase;
    }
  }
  if (!bestPhase || bestScore <= 0) return null;
  return `${bestPhase.name} (${bestScore}%)`;
}

export function computeRamanKpisFromState(
  s: RamanWorkspaceState,
  customLibrary: RruffReferencePhase[] = []
): RamanKpis {
  const primarySlot = s.datasets[0];
  const primaryPreset = RAMAN_PRESETS.find((p) => p.id === primarySlot?.presetId) ?? null;
  const activeLaserNm = s.laserMode === 'custom' ? s.customLaserNm : Number(s.laserMode);
  const pre = preprocessRamanSpectrum(primarySlot?.points ?? [], {
    sgWindow: s.sgWindow,
    baselineMode: s.baselineMode,
    modPolyDegree: s.modPolyDegree,
    normalize: s.normalize,
  });
  const detected = detectRamanPeaks({
    points: pre.processed,
    prominencePct: s.prominencePct,
    referenceModes: primaryPreset?.referenceModes ?? [],
  });
  const deconv = deconvolveRamanWindow({
    points: pre.processed,
    minShift: s.winMin,
    maxShift: s.winMax,
    peakCount: s.deconvCount,
    model: s.profileModel,
    initialEta: s.eta,
  });
  const primaryComp =
    deconv.valid && deconv.components.length > 0
      ? deconv.components.reduce((best, c) => (c.amplitude > best.amplitude ? c : best))
      : null;

  const validIds = new Set(detected.map((p) => p.id));
  const dBand = detected.find((p) => isCarbonDBand(p.shiftCm));
  const gBand = detected.find((p) => isCarbonGBand(p.shiftCm));
  const byHeight = [...detected].sort((a, b) => b.amplitude - a.amplitude);
  const idA = s.bandAId && validIds.has(s.bandAId) ? s.bandAId : dBand?.id ?? byHeight[0]?.id ?? '';
  const idB =
    s.bandBId && validIds.has(s.bandBId)
      ? s.bandBId
      : gBand?.id ?? byHeight[1]?.id ?? byHeight[0]?.id ?? '';
  const pkA = detected.find((p) => p.id === idA) ?? null;
  const pkB = detected.find((p) => p.id === idB) ?? null;
  const ratio = computeRamanBandRatio(pkA, pkB, activeLaserNm);

  const topRruff = findTopRruffMatchLabel(
    detected.map((p) => p.shiftCm),
    customLibrary
  );

  return {
    datasetName: primarySlot?.label ?? 'Untitled Raman',
    sourceType: primarySlot?.presetId && !primarySlot.uploaded ? 'preset' : 'uploaded',
    laserNm: activeLaserNm,
    dominantShiftCm: primaryComp ? primaryComp.shift0 : null,
    dominantFwhmCm: primaryComp ? primaryComp.fwhm : null,
    bandRatioLabel: ratio.isCarbonDGRatio ? 'I_D / I_G' : 'I_A / I_B',
    bandRatioHeight: ratio.valid
      ? ratio.isCarbonDGRatio
        ? ratio.idOverIgHeight
        : ratio.heightRatio
      : null,
    bandRatioArea: ratio.valid
      ? ratio.isCarbonDGRatio
        ? ratio.idOverIgArea
        : ratio.areaRatio
      : null,
    carbonLaNm: ratio.isCarbonDGRatio ? ratio.laNm : null,
    topRruffMatch: topRruff,
  };
}

export function computeFtirKpisFromState(s: FtirWorkspaceState): FtirKpis {
  const primarySlot = s.datasets[0];
  const pre = preprocessFtirSpectrum(primarySlot?.points ?? [], {
    inputMode: primarySlot?.inputMode ?? 'transmittance',
    displayMode: s.displayMode,
    baselineMode: s.baselineMode,
    sgWindow: s.sgWindow,
  });
  const bands = detectFtirBands(pre.displayPts, {
    displayMode: s.displayMode,
    prominencePct: s.prominencePct,
    minSeparationCm: 45,
  });
  const activeBand = analyzeFtirBandWindow(pre.displayPts, pre.absorbancePts, {
    minCm: s.winMin,
    maxCm: s.winMax,
    displayMode: s.displayMode,
  });

  const sortedByStrength = [...bands].sort((a, b) => b.prominence - a.prominence).slice(0, 4);

  return {
    datasetName: primarySlot?.label ?? 'Untitled FTIR',
    sourceType: primarySlot?.presetId && !primarySlot.uploaded ? 'preset' : 'uploaded',
    displayMode: s.displayMode,
    topBands: sortedByStrength.map((b) => ({
      wavenumber: Math.round(b.wavenumber),
      group: b.suggestedGroup,
    })),
    activeBandCenterCm: activeBand ? activeBand.centerCm : null,
    activeBandGroup: activeBand ? activeBand.suggestedGroup : null,
    integratedAreaAbsCm: activeBand ? activeBand.integratedAreaAbsCm : null,
  };
}

export function computeTaucKpisFromState(s: TaucWorkspaceState): TaucKpis {
  const activePreset = TAUC_PRESETS.find((p) => p.id === s.presetId) ?? TAUC_PRESETS[0];
  const rawPoints = s.uploaded ? s.uploaded.points : activePreset.points;
  const datasetName = s.uploaded
    ? s.uploaded.fileName.replace(/\.[^.]+$/, '')
    : activePreset.shortName;

  const analysis = analyzeTaucPlot(rawPoints, s.inputMode, s.transition, s.hvMin, s.hvMax, {
    smoothWindow: s.smoothWindow,
    extrapolationMode: s.extrapolationMode,
    baselineWindowEv: [s.baseMin, s.baseMax],
  });
  const urbach = analyzeUrbachTail(analysis.points, s.urbachMin, s.urbachMax);
  const tMeta = TAUC_TRANSITIONS[s.transition];

  return {
    datasetName,
    sourceType: s.presetId && !s.uploaded ? 'preset' : 'uploaded',
    transitionLabel: `${tMeta.shortLabel} (n = ${tMeta.formulaLabel})`,
    extrapolationMethod:
      s.extrapolationMode === 'makula' ? 'Makuła (2-Tangent)' : 'Standard (y = 0)',
    bandGapEv: analysis.valid ? analysis.bandGapEv : null,
    rSquared: analysis.valid ? analysis.rSquared : null,
    absorptionOnsetNm: analysis.valid ? analysis.edgeWavelengthNm : null,
    urbachEnergyMev: urbach.valid ? urbach.urbachEnergyMev : null,
  };
}

export function computeBetKpisFromState(s: BetWorkspaceState): BetKpis {
  const activePreset = BET_PRESETS.find((p) => p.id === s.presetId) ?? BET_PRESETS[0];
  const ads = s.uploadedPrimary ? s.uploadedPrimary.adsorption : activePreset.adsorption;
  const des = s.uploadedDesOverride
    ? [...s.uploadedDesOverride.points].sort((a, b) => b.x - a.x)
    : s.uploadedPrimary
    ? s.uploadedPrimary.desorption
    : activePreset.desorption;
  const datasetName = s.uploadedPrimary
    ? s.uploadedPrimary.dataset.fileName.replace(/\.[^.]+$/, '')
    : activePreset.shortName;

  const analysis = analyzeBetIsotherm(ads, s.pMin, s.pMax, s.crossSection);
  const iupac = classifyIupacIsotherm(ads, des, analysis.betConstantC);
  const tPlot = analyzeTPlot(ads, s.tMin, s.tMax, analysis.surfaceAreaM2g);
  const bjh = computeBjhDistribution(
    ads,
    des,
    s.bjhBranch,
    analysis.surfaceAreaM2g,
    analysis.totalPoreVolumeCm3g
  );

  const rouqLabel =
    analysis.rouquerol.status === 'pass'
      ? `Pass (${analysis.rouquerol.passedCriteriaCount}/4)`
      : analysis.rouquerol.status === 'warn'
      ? `Caution (${analysis.rouquerol.passedCriteriaCount}/4)`
      : `Fail (${analysis.rouquerol.passedCriteriaCount}/4)`;

  return {
    datasetName,
    sourceType: s.presetId && !s.uploadedPrimary ? 'preset' : 'uploaded',
    iupacClassification: iupac.badge,
    betSurfaceAreaM2g: analysis.surfaceAreaM2g,
    betConstantC: analysis.betConstantC,
    externalAreaM2g: tPlot.externalAreaM2g,
    microporeAreaM2g: tPlot.microporeAreaM2g,
    totalPoreVolumeCm3g: analysis.totalPoreVolumeCm3g,
    microporeVolumeCm3g: tPlot.microporeVolumeCm3g,
    avgPoreDiameterNm: analysis.avgPoreDiameterNm,
    bjhPeakDiameterNm: bjh.peakDiameterNm,
    rouquerolStatus: rouqLabel,
  };
}

export function computeAllWorkspaceKpis(modules: WorkspaceModulesState): WorkspaceKpis {
  return {
    xrd: computeXrdKpisFromState(modules.xrd),
    raman: computeRamanKpisFromState(modules.raman),
    ftir: computeFtirKpisFromState(modules.ftir),
    tauc: computeTaucKpisFromState(modules.tauc),
    bet: computeBetKpisFromState(modules.bet),
  };
}

// ---------------------------------------------------------------------------
// Hydration & Slim-Storage Serialization Helpers
// ---------------------------------------------------------------------------

/** Rehydrate preset point arrays if they were stripped for compact storage. */
export function hydrateModulesState(
  raw: Partial<WorkspaceModulesState> | undefined
): WorkspaceModulesState {
  const defaults = createDefaultModulesState();
  if (!raw || typeof raw !== 'object') return defaults;

  // XRD
  const xrdRaw = raw.xrd;
  const xrd: XrdWorkspaceState = xrdRaw
    ? {
        ...defaults.xrd,
        ...xrdRaw,
        datasets:
          Array.isArray(xrdRaw.datasets) && xrdRaw.datasets.length > 0
            ? xrdRaw.datasets.map((slot) => {
                if (slot.points && slot.points.length > 0) return slot;
                const preset = XRD_PRESETS.find((p) => p.id === slot.presetId) ?? XRD_PRESETS[0];
                return {
                  ...slot,
                  presetId: slot.presetId ?? preset.id,
                  label: slot.label || preset.shortName,
                  uploaded: null,
                  points: preset.points,
                };
              })
            : defaults.xrd.datasets,
        whPeaks: Array.isArray(xrdRaw.whPeaks) ? xrdRaw.whPeaks : [],
        loadedRefPhases: Array.isArray(xrdRaw.loadedRefPhases) ? xrdRaw.loadedRefPhases : [],
      }
    : defaults.xrd;

  // Raman
  const ramanRaw = raw.raman;
  const raman: RamanWorkspaceState = ramanRaw
    ? {
        ...defaults.raman,
        ...ramanRaw,
        datasets:
          Array.isArray(ramanRaw.datasets) && ramanRaw.datasets.length > 0
            ? ramanRaw.datasets.map((slot) => {
                if (slot.points && slot.points.length > 0) return slot;
                const preset =
                  RAMAN_PRESETS.find((p) => p.id === slot.presetId) ?? RAMAN_PRESETS[0];
                return {
                  ...slot,
                  presetId: slot.presetId ?? preset.id,
                  label: slot.label || preset.shortName,
                  uploaded: null,
                  points: preset.points,
                };
              })
            : defaults.raman.datasets,
        loadedRefs: Array.isArray(ramanRaw.loadedRefs) ? ramanRaw.loadedRefs : [],
      }
    : defaults.raman;

  // FTIR
  const ftirRaw = raw.ftir;
  const ftir: FtirWorkspaceState = ftirRaw
    ? {
        ...defaults.ftir,
        ...ftirRaw,
        datasets:
          Array.isArray(ftirRaw.datasets) && ftirRaw.datasets.length > 0
            ? ftirRaw.datasets.map((slot) => {
                if (slot.points && slot.points.length > 0) return slot;
                const preset = FTIR_PRESETS.find((p) => p.id === slot.presetId) ?? FTIR_PRESETS[0];
                return {
                  ...slot,
                  presetId: slot.presetId ?? preset.id,
                  label: slot.label || preset.name,
                  uploaded: null,
                  inputMode: slot.inputMode ?? preset.inputMode,
                  points: preset.points,
                };
              })
            : defaults.ftir.datasets,
        activeGroupIds: Array.isArray(ftirRaw.activeGroupIds)
          ? ftirRaw.activeGroupIds
          : defaults.ftir.activeGroupIds,
      }
    : defaults.ftir;

  // Tauc
  const taucRaw = raw.tauc;
  const tauc: TaucWorkspaceState = taucRaw
    ? {
        ...defaults.tauc,
        ...taucRaw,
        presetId:
          taucRaw.uploaded && taucRaw.uploaded.points?.length > 0
            ? null
            : taucRaw.presetId ?? defaults.tauc.presetId,
        uploaded:
          taucRaw.uploaded && taucRaw.uploaded.points?.length > 0 ? taucRaw.uploaded : null,
        comparisons: Array.isArray(taucRaw.comparisons)
          ? taucRaw.comparisons
              .map((c) => {
                if (c.points && c.points.length > 0) return c;
                const preset = TAUC_PRESETS.find((p) => p.id === (c.presetId ?? c.id));
                return preset ? { ...c, points: preset.points } : null;
              })
              .filter((c): c is ComparisonOpticalSample => c !== null)
          : [],
      }
    : defaults.tauc;

  // BET
  const betRaw = raw.bet;
  const bet: BetWorkspaceState = betRaw
    ? {
        ...defaults.bet,
        ...betRaw,
        presetId:
          betRaw.uploadedPrimary && betRaw.uploadedPrimary.adsorption?.length > 0
            ? null
            : betRaw.presetId ?? defaults.bet.presetId,
        uploadedPrimary:
          betRaw.uploadedPrimary && betRaw.uploadedPrimary.adsorption?.length > 0
            ? betRaw.uploadedPrimary
            : null,
        uploadedDesOverride:
          betRaw.uploadedDesOverride && betRaw.uploadedDesOverride.points?.length > 0
            ? betRaw.uploadedDesOverride
            : null,
        comparisons: Array.isArray(betRaw.comparisons)
          ? betRaw.comparisons
              .map((c) => {
                if (c.adsorption && c.adsorption.length > 0) return c;
                const preset = BET_PRESETS.find((p) => p.id === (c.presetId ?? c.id));
                return preset
                  ? { ...c, adsorption: preset.adsorption, desorption: preset.desorption }
                  : null;
              })
              .filter((c): c is ComparisonBetSample => c !== null)
          : [],
      }
    : defaults.bet;

  return { xrd, raman, ftir, tauc, bet };
}

/**
 * Strip preset point arrays (which are already bundled in presets.ts) to keep
 * localStorage snapshots lightweight while preserving uploaded datasets.
 * When `stripUploaded` is true (QuotaExceededError fallback), also strips uploaded
 * point arrays while retaining metadata, settings, fit windows, and summary KPIs.
 */
function buildStorageModulesPayload(
  modules: WorkspaceModulesState,
  stripUploaded: boolean
): WorkspaceModulesState {
  return {
    xrd: {
      ...modules.xrd,
      datasets: modules.xrd.datasets.map((slot) => {
        if (slot.presetId && !slot.uploaded) {
          return { ...slot, points: [] };
        }
        if (stripUploaded) {
          return { ...slot, uploaded: null, points: [] };
        }
        return slot;
      }),
    },
    raman: {
      ...modules.raman,
      datasets: modules.raman.datasets.map((slot) => {
        if (slot.presetId && !slot.uploaded) {
          return { ...slot, points: [] };
        }
        if (stripUploaded) {
          return { ...slot, uploaded: null, points: [] };
        }
        return slot;
      }),
      loadedRefs: stripUploaded
        ? modules.raman.loadedRefs.map((r) => ({ ...r, rawPoints: undefined }))
        : modules.raman.loadedRefs,
    },
    ftir: {
      ...modules.ftir,
      datasets: modules.ftir.datasets.map((slot) => {
        if (slot.presetId && !slot.uploaded) {
          return { ...slot, points: [] };
        }
        if (stripUploaded) {
          return { ...slot, uploaded: null, points: [] };
        }
        return slot;
      }),
    },
    tauc: {
      ...modules.tauc,
      uploaded: stripUploaded ? null : modules.tauc.uploaded,
      comparisons: modules.tauc.comparisons
        .map((c) => {
          const isPreset = TAUC_PRESETS.some((p) => p.id === (c.presetId ?? c.id));
          if (isPreset) return { ...c, presetId: c.presetId ?? c.id, points: [] };
          return stripUploaded ? null : c;
        })
        .filter((c): c is ComparisonOpticalSample => c !== null),
    },
    bet: {
      ...modules.bet,
      uploadedPrimary: stripUploaded ? null : modules.bet.uploadedPrimary,
      uploadedDesOverride: stripUploaded ? null : modules.bet.uploadedDesOverride,
      comparisons: modules.bet.comparisons
        .map((c) => {
          const isPreset = BET_PRESETS.some((p) => p.id === (c.presetId ?? c.id));
          if (isPreset) {
            return { ...c, presetId: c.presetId ?? c.id, adsorption: [], desorption: [] };
          }
          return stripUploaded ? null : c;
        })
        .filter((c): c is ComparisonBetSample => c !== null),
    },
  };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function saveWorkspaceToStorage(
  snapshot: {
    sampleMetadata: SampleMetadata;
    modules: WorkspaceModulesState;
    kpis: WorkspaceKpis;
  },
  storage: StorageLike | null = typeof window !== 'undefined' ? window.localStorage : null
): StorageSaveStatus {
  if (!storage) return 'idle';
  const base = {
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    sampleMetadata: snapshot.sampleMetadata,
    kpis: snapshot.kpis,
  };

  try {
    const fullPayload: WorkspaceSessionFile = {
      ...base,
      modules: buildStorageModulesPayload(snapshot.modules, false),
    };
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(fullPayload));
    return 'full';
  } catch {
    // Fallback when QuotaExceededError occurs: strip raw uploaded arrays
    try {
      const slimPayload: WorkspaceSessionFile = {
        ...base,
        modules: buildStorageModulesPayload(snapshot.modules, true),
      };
      storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(slimPayload));
      return 'settings-only';
    } catch {
      return 'error';
    }
  }
}

export function loadWorkspaceFromStorage(
  storage: StorageLike | null = typeof window !== 'undefined' ? window.localStorage : null
): {
  sampleMetadata: SampleMetadata;
  modules: WorkspaceModulesState;
  kpis: WorkspaceKpis;
} | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = parseWorkspaceJson(raw);
    if (!parsed.ok) return null;
    return {
      sampleMetadata: parsed.session.sampleMetadata,
      modules: parsed.session.modules,
      kpis: parsed.session.kpis,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// .phaselab.json Export / Import Serialization
// ---------------------------------------------------------------------------

export function sanitizeSampleFilename(sampleName: string): string {
  const cleaned = sampleName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'sample-01';
}

export function serializeWorkspaceToJson(snapshot: {
  sampleMetadata: SampleMetadata;
  modules: WorkspaceModulesState;
  kpis: WorkspaceKpis;
}): string {
  const payload: WorkspaceSessionFile = {
    schemaVersion: WORKSPACE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    sampleMetadata: snapshot.sampleMetadata,
    modules: snapshot.modules,
    kpis: snapshot.kpis,
  };
  return JSON.stringify(payload, null, 2);
}

export type ParseWorkspaceResult =
  | { ok: true; session: WorkspaceSessionFile }
  | { ok: false; error: string };

export function parseWorkspaceJson(rawText: string): ParseWorkspaceResult {
  let obj: unknown;
  try {
    obj = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Invalid JSON file. Could not parse .phaselab.json.' };
  }

  if (!obj || typeof obj !== 'object') {
    return { ok: false, error: 'Session file root must be a JSON object.' };
  }

  const record = obj as Record<string, unknown>;
  if (record.schemaVersion !== WORKSPACE_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported schemaVersion "${String(record.schemaVersion ?? 'missing')}". Expected "${WORKSPACE_SCHEMA_VERSION}".`,
    };
  }

  const metaRaw = (record.sampleMetadata ?? {}) as Partial<SampleMetadata>;
  const defaultsMeta = createDefaultSampleMetadata();
  const sampleMetadata: SampleMetadata = {
    sampleName:
      typeof metaRaw.sampleName === 'string' && metaRaw.sampleName.trim()
        ? metaRaw.sampleName.trim()
        : defaultsMeta.sampleName,
    formula: typeof metaRaw.formula === 'string' ? metaRaw.formula : '',
    notes: typeof metaRaw.notes === 'string' ? metaRaw.notes : '',
    date: typeof metaRaw.date === 'string' && metaRaw.date ? metaRaw.date : defaultsMeta.date,
  };

  const modules = hydrateModulesState(record.modules as Partial<WorkspaceModulesState> | undefined);
  const computedKpis = computeAllWorkspaceKpis(modules);
  // Preserve saved KPIs if raw uploaded arrays were stripped in settings-only fallback,
  // otherwise use freshly computed KPIs from hydrated modules.
  const rawKpis = record.kpis as Partial<WorkspaceKpis> | undefined;
  const kpis: WorkspaceKpis = {
    xrd: rawKpis?.xrd && modules.xrd.datasets[0]?.presetId && rawKpis.xrd.sourceType === 'uploaded'
      ? rawKpis.xrd
      : computedKpis.xrd,
    raman:
      rawKpis?.raman &&
      modules.raman.datasets[0]?.presetId &&
      rawKpis.raman.sourceType === 'uploaded'
        ? rawKpis.raman
        : computedKpis.raman,
    ftir:
      rawKpis?.ftir && modules.ftir.datasets[0]?.presetId && rawKpis.ftir.sourceType === 'uploaded'
        ? rawKpis.ftir
        : computedKpis.ftir,
    tauc:
      rawKpis?.tauc && modules.tauc.presetId && rawKpis.tauc.sourceType === 'uploaded'
        ? rawKpis.tauc
        : computedKpis.tauc,
    bet:
      rawKpis?.bet && modules.bet.presetId && rawKpis.bet.sourceType === 'uploaded'
        ? rawKpis.bet
        : computedKpis.bet,
  };

  return {
    ok: true,
    session: {
      schemaVersion: WORKSPACE_SCHEMA_VERSION,
      exportedAt: typeof record.exportedAt === 'string' ? record.exportedAt : new Date().toISOString(),
      sampleMetadata,
      modules,
      kpis,
    },
  };
}

// ---------------------------------------------------------------------------
// Sample Dossier Table / Markdown / CSV Builders
// ---------------------------------------------------------------------------

export interface DossierRow {
  moduleId: ModuleId;
  sectionTitle: string;
  moduleShort: string;
  parameter: string;
  value: string;
  unit: string;
  dataset: string;
  source: DataSourceOrigin;
}

function fmt(val: number | null | undefined, digits: number): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(digits);
}

export function buildDossierRows(kpis: WorkspaceKpis): DossierRow[] {
  const rows: DossierRow[] = [];

  // 1. XRD
  const x = kpis.xrd;
  const xSec = '1. Crystal Structure — XRD';
  const latticeParts: string[] = [];
  if (x.latticeA !== null) latticeParts.push(`a = ${x.latticeA.toFixed(4)}`);
  if (x.latticeB !== null && x.latticeSystem === 'orthorhombic') {
    latticeParts.push(`b = ${x.latticeB.toFixed(4)}`);
  }
  if (x.latticeC !== null && (x.latticeSystem === 'tetragonal' || x.latticeSystem === 'hexagonal' || x.latticeSystem === 'orthorhombic')) {
    latticeParts.push(`c = ${x.latticeC.toFixed(4)}`);
  }

  rows.push(
    {
      moduleId: 'xrd',
      sectionTitle: xSec,
      moduleShort: 'XRD',
      parameter: 'Radiation Source',
      value: x.radiationSource,
      unit: '—',
      dataset: x.datasetName,
      source: x.sourceType,
    },
    {
      moduleId: 'xrd',
      sectionTitle: xSec,
      moduleShort: 'XRD',
      parameter: 'Primary Peak Position (2θ₀)',
      value: fmt(x.primaryTwoThetaDeg, 2),
      unit: '°',
      dataset: x.datasetName,
      source: x.sourceType,
    },
    {
      moduleId: 'xrd',
      sectionTitle: xSec,
      moduleShort: 'XRD',
      parameter: 'Interplanar Spacing (d)',
      value: fmt(x.dSpacingAngstrom, 4),
      unit: 'Å',
      dataset: x.datasetName,
      source: x.sourceType,
    },
    {
      moduleId: 'xrd',
      sectionTitle: xSec,
      moduleShort: 'XRD',
      parameter: 'Crystallite Size (W-H / Scherrer)',
      value:
        x.whCrystalliteSizeNm !== null
          ? `${x.whCrystalliteSizeNm.toFixed(1)} (W-H)`
          : x.scherrerSizeNm !== null
          ? `${x.scherrerSizeNm.toFixed(1)} (Scherrer)`
          : '—',
      unit: 'nm',
      dataset: x.datasetName,
      source: x.sourceType,
    },
    {
      moduleId: 'xrd',
      sectionTitle: xSec,
      moduleShort: 'XRD',
      parameter: 'W-H Lattice Microstrain (ε)',
      value: fmt(x.whMicrostrainPct, 3),
      unit: '%',
      dataset: x.datasetName,
      source: x.sourceType,
    },
    {
      moduleId: 'xrd',
      sectionTitle: xSec,
      moduleShort: 'XRD',
      parameter: `Refined Lattice Parameters (${x.latticeSystem})`,
      value:
        latticeParts.length > 0
          ? `${latticeParts.join(', ')}${x.cOverA !== null ? ` · c/a = ${x.cOverA.toFixed(3)}` : ''}`
          : '—',
      unit: 'Å',
      dataset: x.datasetName,
      source: x.sourceType,
    },
    {
      moduleId: 'xrd',
      sectionTitle: xSec,
      moduleShort: 'XRD',
      parameter: 'Unit Cell Volume (V)',
      value: fmt(x.cellVolumeA3, 2),
      unit: 'Å³',
      dataset: x.datasetName,
      source: x.sourceType,
    },
    {
      moduleId: 'xrd',
      sectionTitle: xSec,
      moduleShort: 'XRD',
      parameter: 'Crystallinity Index (CI)',
      value: fmt(x.crystallinityIndexPct, 1),
      unit: '%',
      dataset: x.datasetName,
      source: x.sourceType,
    },
    {
      moduleId: 'xrd',
      sectionTitle: xSec,
      moduleShort: 'XRD',
      parameter: 'Active COD Reference Phases',
      value: x.activeCodReferences.length > 0 ? x.activeCodReferences.join('; ') : 'None loaded',
      unit: '—',
      dataset: x.datasetName,
      source: x.sourceType,
    }
  );

  // 2. Raman
  const r = kpis.raman;
  const rSec = '2. Vibrational & Defect Structure — Raman';
  rows.push(
    {
      moduleId: 'raman',
      sectionTitle: rSec,
      moduleShort: 'Raman',
      parameter: 'Excitation Laser (λ_L)',
      value: fmt(r.laserNm, r.laserNm % 1 === 0 ? 0 : 1),
      unit: 'nm',
      dataset: r.datasetName,
      source: r.sourceType,
    },
    {
      moduleId: 'raman',
      sectionTitle: rSec,
      moduleShort: 'Raman',
      parameter: 'Dominant Peak Shift',
      value: fmt(r.dominantShiftCm, 1),
      unit: 'cm⁻¹',
      dataset: r.datasetName,
      source: r.sourceType,
    },
    {
      moduleId: 'raman',
      sectionTitle: rSec,
      moduleShort: 'Raman',
      parameter: `Band Ratio (${r.bandRatioLabel})`,
      value:
        r.bandRatioHeight !== null
          ? `${r.bandRatioHeight.toFixed(3)}${
              r.bandRatioArea !== null ? ` (Area: ${r.bandRatioArea.toFixed(3)})` : ''
            }`
          : '—',
      unit: 'ratio',
      dataset: r.datasetName,
      source: r.sourceType,
    },
    {
      moduleId: 'raman',
      sectionTitle: rSec,
      moduleShort: 'Raman',
      parameter: 'Carbon Crystallite Size (La, Cançado)',
      value: fmt(r.carbonLaNm, 1),
      unit: 'nm',
      dataset: r.datasetName,
      source: r.sourceType,
    },
    {
      moduleId: 'raman',
      sectionTitle: rSec,
      moduleShort: 'Raman',
      parameter: 'Top Matched RRUFF Phase',
      value: r.topRruffMatch ?? '—',
      unit: '—',
      dataset: r.datasetName,
      source: r.sourceType,
    }
  );

  // 3. FTIR
  const f = kpis.ftir;
  const fSec = '3. Surface Functional Groups — FTIR';
  rows.push(
    {
      moduleId: 'ftir',
      sectionTitle: fSec,
      moduleShort: 'FTIR',
      parameter: 'Display Scale Mode',
      value: f.displayMode === 'transmittance' ? 'Transmittance (%T)' : 'Absorbance (A)',
      unit: '—',
      dataset: f.datasetName,
      source: f.sourceType,
    },
    {
      moduleId: 'ftir',
      sectionTitle: fSec,
      moduleShort: 'FTIR',
      parameter: 'Top Detected Bands & Assignments',
      value:
        f.topBands.length > 0
          ? f.topBands.map((b) => `${b.wavenumber} cm⁻¹ (${b.group})`).join('; ')
          : '—',
      unit: 'cm⁻¹',
      dataset: f.datasetName,
      source: f.sourceType,
    },
    {
      moduleId: 'ftir',
      sectionTitle: fSec,
      moduleShort: 'FTIR',
      parameter: 'Active Integrated Band Area',
      value:
        f.integratedAreaAbsCm !== null
          ? `${f.integratedAreaAbsCm.toFixed(1)}${
              f.activeBandCenterCm !== null
                ? ` @ ${f.activeBandCenterCm.toFixed(0)} cm⁻¹`
                : ''
            }`
          : '—',
      unit: 'Abs·cm⁻¹',
      dataset: f.datasetName,
      source: f.sourceType,
    }
  );

  // 4. UV-Vis / Tauc
  const t = kpis.tauc;
  const tSec = '4. Electronic Band Structure — UV-Vis / Tauc';
  rows.push(
    {
      moduleId: 'tauc',
      sectionTitle: tSec,
      moduleShort: 'UV-Vis / Tauc',
      parameter: 'Transition & Extrapolation',
      value: `${t.transitionLabel} · ${t.extrapolationMethod}`,
      unit: '—',
      dataset: t.datasetName,
      source: t.sourceType,
    },
    {
      moduleId: 'tauc',
      sectionTitle: tSec,
      moduleShort: 'UV-Vis / Tauc',
      parameter: 'Optical Band Gap (Eg)',
      value: fmt(t.bandGapEv, 2),
      unit: 'eV',
      dataset: t.datasetName,
      source: t.sourceType,
    },
    {
      moduleId: 'tauc',
      sectionTitle: tSec,
      moduleShort: 'UV-Vis / Tauc',
      parameter: 'Tauc Edge Fit Quality (R²)',
      value: fmt(t.rSquared, 4),
      unit: '—',
      dataset: t.datasetName,
      source: t.sourceType,
    },
    {
      moduleId: 'tauc',
      sectionTitle: tSec,
      moduleShort: 'UV-Vis / Tauc',
      parameter: 'Absorption Onset Wavelength (λ_onset)',
      value: fmt(t.absorptionOnsetNm, 1),
      unit: 'nm',
      dataset: t.datasetName,
      source: t.sourceType,
    },
    {
      moduleId: 'tauc',
      sectionTitle: tSec,
      moduleShort: 'UV-Vis / Tauc',
      parameter: 'Urbach Tail Energy (Eu)',
      value: fmt(t.urbachEnergyMev, 1),
      unit: 'meV',
      dataset: t.datasetName,
      source: t.sourceType,
    }
  );

  // 5. BET Physisorption
  const b = kpis.bet;
  const bSec = '5. Textural & Pore Properties — BET Physisorption';
  rows.push(
    {
      moduleId: 'bet',
      sectionTitle: bSec,
      moduleShort: 'BET',
      parameter: 'IUPAC Isotherm Classification',
      value: b.iupacClassification,
      unit: '—',
      dataset: b.datasetName,
      source: b.sourceType,
    },
    {
      moduleId: 'bet',
      sectionTitle: bSec,
      moduleShort: 'BET',
      parameter: 'BET Specific Surface Area (S_BET)',
      value: fmt(b.betSurfaceAreaM2g, 1),
      unit: 'm²/g',
      dataset: b.datasetName,
      source: b.sourceType,
    },
    {
      moduleId: 'bet',
      sectionTitle: bSec,
      moduleShort: 'BET',
      parameter: 'BET C-Constant',
      value: fmt(b.betConstantC, 1),
      unit: '—',
      dataset: b.datasetName,
      source: b.sourceType,
    },
    {
      moduleId: 'bet',
      sectionTitle: bSec,
      moduleShort: 'BET',
      parameter: 'External / Micropore Area (S_ext / S_micro)',
      value: `${fmt(b.externalAreaM2g, 1)} / ${fmt(b.microporeAreaM2g, 1)}`,
      unit: 'm²/g',
      dataset: b.datasetName,
      source: b.sourceType,
    },
    {
      moduleId: 'bet',
      sectionTitle: bSec,
      moduleShort: 'BET',
      parameter: 'Total / Micropore Volume (V_total / V_micro)',
      value: `${fmt(b.totalPoreVolumeCm3g, 3)} / ${fmt(b.microporeVolumeCm3g, 3)}`,
      unit: 'cm³/g',
      dataset: b.datasetName,
      source: b.sourceType,
    },
    {
      moduleId: 'bet',
      sectionTitle: bSec,
      moduleShort: 'BET',
      parameter: 'Average / BJH Peak Pore Diameter (D_avg / D_peak)',
      value: `${fmt(b.avgPoreDiameterNm, 2)} / ${fmt(b.bjhPeakDiameterNm, 2)}`,
      unit: 'nm',
      dataset: b.datasetName,
      source: b.sourceType,
    },
    {
      moduleId: 'bet',
      sectionTitle: bSec,
      moduleShort: 'BET',
      parameter: 'ISO-9277 Rouquerol Validation',
      value: b.rouquerolStatus,
      unit: '—',
      dataset: b.datasetName,
      source: b.sourceType,
    }
  );

  return rows;
}

export function formatDossierMarkdown(
  meta: SampleMetadata,
  kpis: WorkspaceKpis
): string {
  const rows = buildDossierRows(kpis);
  const lines: string[] = [
    `# PhaseLab Sample Characterization Dossier — ${meta.sampleName}`,
    '',
    `- **Sample Name:** ${meta.sampleName}`,
    `- **Chemical Formula:** ${meta.formula.trim() || '—'}`,
    `- **Date:** ${meta.date}`,
  ];
  if (meta.notes.trim()) {
    lines.push(`- **Characterization Notes:** ${meta.notes.trim().replace(/\n+/g, ' ')}`);
  }
  lines.push('');

  const headers = ['Module', 'Parameter', 'Value', 'Unit', 'Dataset', 'Source'];
  const tableRows = rows.map((r) => [
    r.moduleShort,
    r.parameter,
    r.value.replace(/\|/g, '/'),
    r.unit,
    r.dataset.replace(/\|/g, '/'),
    r.source === 'uploaded' ? 'Uploaded Data' : 'Built-in Preset',
  ]);

  const colWidths = headers.map((h, i) =>
    Math.max(h.length, ...tableRows.map((row) => row[i].length))
  );
  const padRow = (cols: string[]) =>
    `| ${cols.map((c, i) => c.padEnd(colWidths[i], ' ')).join(' | ')} |`;

  lines.push(padRow(headers));
  lines.push(`| ${colWidths.map((w) => '-'.repeat(w)).join(' | ')} |`);
  for (const row of tableRows) {
    lines.push(padRow(row));
  }
  lines.push('');

  return lines.join('\n');
}

function escapeCsvCell(val: string): string {
  if (/[",\n\r]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function formatDossierCsv(meta: SampleMetadata, kpis: WorkspaceKpis): string {
  const rows = buildDossierRows(kpis);
  const lines: string[] = [
    `# Sample Name,${escapeCsvCell(meta.sampleName)}`,
    `# Chemical Formula,${escapeCsvCell(meta.formula.trim() || '—')}`,
    `# Date,${escapeCsvCell(meta.date)}`,
    ...(meta.notes.trim()
      ? [`# Notes,${escapeCsvCell(meta.notes.trim().replace(/\r?\n/g, ' '))}`]
      : []),
    'Module,Parameter,Value,Unit,Dataset,Source',
  ];

  for (const r of rows) {
    lines.push(
      [
        r.moduleShort,
        r.parameter,
        r.value,
        r.unit,
        r.dataset,
        r.source === 'uploaded' ? 'Uploaded Data' : 'Built-in Preset',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}
