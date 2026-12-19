/**
 * Single Source of Truth — Derived Results Selectors for all 5 PhaseLab modules.
 *
 * Every KPI strip, plot annotation, bottom-dock table, CSV export, and Sample Dossier row
 * MUST consume these pure selectors (via WorkspaceContext `derived`) so that zero
 * independent recomputation or divergent rounding can occur across views.
 */

import { BET_PRESETS, TAUC_PRESETS, XRD_PRESETS, type BetPreset, type TaucPreset, type XrdPreset } from '../data/presets';
import {
  RADIATION_WAVELENGTHS,
  analyzePeakWindow,
  applySavitzkyGolaySmoothing,
  computeCrystallinityIndex,
  computePeakIntensityRatio,
  computePhaseMatchScore,
  computeWilliamsonHall,
  convertPatternWavelength,
  convertTwoThetaWavelength,
  deconvolvePeakWindow,
  detectXrdPeaks,
  normalizePattern,
  parseHklString,
  refineLatticeParameters,
  stripKAlpha2Rachinger,
  subtractPiecewiseLinearBaseline,
  type CrystallinityIndexResult,
  type DeconvolutionResult,
  type DetectedXrdPeak,
  type LatticeRefinementResult,
  type PeakAnalysisResult,
  type PeakRatioResult,
  type PhaseMatchScore,
  type RadiationSource,
  type WilliamsonHallResult,
} from '../math/xrd';
import { projectSticksToWavelength, type SimulatedStickPeak } from '../math/cifXrd';
import {
  applyXrdBaselineRemoval,
  applyZeroOffsetCalibration,
  cropXrdPattern,
  getXrdYAxisLabel,
  normalizeXrdIntensity,
  type XrdNormalizationMode,
} from '../math/xrdPreprocess';
import {
  XRD_SUPPORT_PRESETS,
  evaluateSupportSubtraction,
  simulateCifPattern,
  type DerivedXrdSubtraction,
} from '../math/xrdSubtraction';
import {
  RAMAN_PRESETS,
  computeRamanBandRatio,
  deconvolveRamanWindow,
  detectRamanPeaks,
  isCarbonDBand,
  isCarbonGBand,
  preprocessRamanSpectrum,
  type DetectedRamanPeak,
  type RamanBandRatioResult,
  type RamanDeconvComponent,
  type RamanDeconvolutionResult,
  type RamanPreset,
} from '../math/raman';
import { RRUFF_BUILTIN_LIBRARY, type RruffReferencePhase } from '../data/rruffLibrary';
import { scoreRruffPhaseMatch } from '../math/rruff';
import {
  FTIR_MATERIAL_FAMILIES,
  analyzeFtirBandWindow,
  detectFtirBands,
  preprocessFtirSpectrum,
  type FtirBandAnalysis,
  type FtirDetectedBand,
  type FtirMaterialFamily,
  type FtirPreprocessResult,
} from '../math/ftir';
import {
  TAUC_TRANSITIONS,
  analyzeTaucPlot,
  analyzeUrbachTail,
  type TaucAnalysisResult,
  type UrbachAnalysisResult,
} from '../math/tauc';
import {
  analyzeBetIsotherm,
  analyzeTPlot,
  classifyIupacIsotherm,
  computeBjhDistribution,
  type BetAnalysisResult,
  type BjhResult,
  type IupacClassification,
  type TPlotResult,
} from '../math/bet';
import type { Point2D } from '../math/regression';
import type { LoadedReferencePhase } from '../components/CodReferencePanel';
import { formatFixed, formatR2 } from './formatters';
import type {
  BetKpis,
  BetWorkspaceState,
  ComparisonBetSample,
  ComparisonOpticalSample,
  FtirDatasetSlot,
  FtirKpis,
  FtirWorkspaceState,
  RamanDatasetSlot,
  RamanKpis,
  RamanWorkspaceState,
  TaucKpis,
  TaucWorkspaceState,
  WorkspaceKpis,
  WorkspaceModulesState,
  XrdDatasetSlot,
  XrdKpis,
  XrdWorkspaceState,
} from './workspace';

// ---------------------------------------------------------------------------
// 1. XRD Derived Results
// ---------------------------------------------------------------------------

export interface ProcessedXrdSlot {
  slot: XrdDatasetSlot;
  pts: Point2D[];
  displayPts: Point2D[];
  shift: number;
  visible: boolean;
}

export interface XrdRatioPeakOption {
  id: string;
  label: string;
  hklLabel?: string;
  twoTheta: number;
  amplitude: number;
  area: number;
  relIntensityPct: number;
}

export interface DerivedXrdDisplay {
  twoTheta0: string;
  dSpacing: string;
  fwhmObs: string;
  fwhmCorr: string;
  integralBreadth: string;
  asymmetryIndex: string;
  scherrerSize: string;
  fitR2: string;
  deconvR2: string;
  activeR2: string;
  fitRWp: string;
  crystallinityIndex: string;
  whCrystalliteSize: string;
  whMicrostrain: string;
  cellVolume: string;
  cOverA: string;
}

export interface DerivedXrdResults {
  activeRadSource: RadiationSource;
  activeLambda: number;
  sourceLambda: number;
  activeRadLabel: string;
  effectiveNormalizationMode: XrdNormalizationMode;
  yAxisLabel: string;
  primarySlot: XrdDatasetSlot;
  primaryPreset: XrdPreset | null;
  processedSlots: ProcessedXrdSlot[];
  primaryPts: Point2D[];
  preBaselinePrimaryPts: Point2D[];
  fittedBaselinePoints: Point2D[];
  supportSubtraction: DerivedXrdSubtraction;
  dataBounds: { minX: number; maxX: number };
  fullRawBounds: { minX: number; maxX: number };
  crystallinity: CrystallinityIndexResult;
  detectedPeaks: DetectedXrdPeak[];
  peakAnalysis: PeakAnalysisResult;
  deconvolution: DeconvolutionResult | null;
  projectedCodPhases: Array<{
    phase: LoadedReferencePhase;
    projected: Array<SimulatedStickPeak & { twoTheta: number }>;
  }>;
  phaseMatchScores: Record<string, PhaseMatchScore>;
  matchNearestHkl: (twoTheta: number, tolerance?: number) => string | null;
  whResult: WilliamsonHallResult;
  latticeRefinement: LatticeRefinementResult;
  ratioPeakOptions: XrdRatioPeakOption[];
  resolvedRatioIds: { idA: string; idB: string };
  peakRatioResult: PeakRatioResult;
  kpis: XrdKpis;
  display: DerivedXrdDisplay;
}

export function deriveXrdResults(s: XrdWorkspaceState): DerivedXrdResults {
  const activeRadSource: RadiationSource = s.convertWavelength ? s.targetRad : s.sourceRad;
  const activeLambda = RADIATION_WAVELENGTHS[activeRadSource].lambdaAngstrom;
  const sourceLambda = RADIATION_WAVELENGTHS[s.sourceRad].lambdaAngstrom;
  const activeRadLabel = RADIATION_WAVELENGTHS[activeRadSource].symbol;

  const primarySlot = s.datasets[0] ?? {
    id: 'slot-1',
    label: XRD_PRESETS[0].shortName,
    presetId: XRD_PRESETS[0].id,
    uploaded: null,
    points: XRD_PRESETS[0].points,
  };
  const primaryPreset = XRD_PRESETS.find((p) => p.id === primarySlot.presetId) ?? null;

  const effectiveNormalizationMode: XrdNormalizationMode =
    s.normalizationMode && s.normalizationMode !== 'none'
      ? s.normalizationMode
      : s.normalize
        ? 'minmax01'
        : 'none';
  const yAxisLabel = getXrdYAxisLabel(effectiveNormalizationMode, s.yScaleMode ?? 'linear');

  // Raw uncropped bounds for Crop Range Reset / validation
  const rawPrimaryPts = primarySlot.points;
  const fullRawBounds =
    rawPrimaryPts.length === 0
      ? { minX: 5, maxX: 90 }
      : {
          minX: Math.floor(Math.min(...rawPrimaryPts.map((p) => p.x))),
          maxX: Math.ceil(Math.max(...rawPrimaryPts.map((p) => p.x))),
        };

  const preprocessXrdPoints = (
    inputPts: Point2D[],
    applyCrop = true
  ): { pts: Point2D[]; preBaselinePts: Point2D[]; baselinePts: Point2D[] } => {
    let pts = inputPts;
    if (applyCrop && s.cropEnabled) {
      pts = cropXrdPattern(pts, s.cropMin, s.cropMax);
    }
    if (Math.abs(s.zeroOffsetDeg ?? 0) > 1e-9) {
      pts = applyZeroOffsetCalibration(pts, s.zeroOffsetDeg);
    }
    if (s.convertWavelength && s.sourceRad !== s.targetRad) {
      pts = convertPatternWavelength(pts, sourceLambda, activeLambda);
    }
    if (s.sgWindow !== 0) {
      pts = applySavitzkyGolaySmoothing(pts, s.sgWindow);
    }
    if (s.stripKAlpha2) {
      pts = stripKAlpha2Rachinger(pts, activeRadSource);
    }

    const preBaselineRaw = pts;
    let baselineRaw: Point2D[] = [];
    if (s.baselineMode === 'piecewise-linear') {
      const corrected = subtractPiecewiseLinearBaseline(pts);
      baselineRaw = preBaselineRaw.map((p, idx) => ({
        x: p.x,
        y: p.y - (corrected[idx]?.y ?? 0),
      }));
      pts = corrected;
    } else if (s.baselineMode === 'snip' || s.baselineMode === 'anchor-spline') {
      const baseRes = applyXrdBaselineRemoval(pts, s.baselineMode, {
        snipWindow: s.snipWindow ?? 24,
        splineAnchors: s.splineAnchors ?? 10,
      });
      pts = baseRes.corrected;
      baselineRaw = baseRes.baseline;
    }

    let preBaselinePts = preBaselineRaw;
    let baselinePts = baselineRaw;
    if (effectiveNormalizationMode === 'minmax01') {
      const ys = pts.map((p) => p.y);
      const minY = ys.length > 0 ? Math.min(...ys) : 0;
      const maxY = ys.length > 0 ? Math.max(...ys) : 1;
      const span = maxY - minY;
      pts = normalizePattern(pts);
      if (span > 1e-12) {
        preBaselinePts = preBaselineRaw.map((p) => ({ x: p.x, y: (p.y - minY) / span }));
        baselinePts = baselineRaw.map((p) => ({ x: p.x, y: (p.y - minY) / span }));
      }
    } else if (effectiveNormalizationMode === 'max100') {
      let maxY = -Infinity;
      for (const p of pts) if (p.y > maxY) maxY = p.y;
      pts = normalizeXrdIntensity(pts, 'max100');
      if (maxY > 1e-12) {
        const factor = 100 / maxY;
        preBaselinePts = preBaselineRaw.map((p) => ({ x: p.x, y: p.y * factor }));
        baselinePts = baselineRaw.map((p) => ({ x: p.x, y: p.y * factor }));
      }
    } else if (effectiveNormalizationMode === 'area1') {
      const sorted = [...pts].sort((a, b) => a.x - b.x);
      let area = 0;
      for (let i = 1; i < sorted.length; i++) {
        const dx = sorted[i].x - sorted[i - 1].x;
        if (dx > 0) area += 0.5 * (Math.max(0, sorted[i - 1].y) + Math.max(0, sorted[i].y)) * dx;
      }
      pts = normalizeXrdIntensity(pts, 'area1');
      if (area > 1e-12) {
        const inv = 1 / area;
        preBaselinePts = preBaselineRaw.map((p) => ({ x: p.x, y: p.y * inv }));
        baselinePts = baselineRaw.map((p) => ({ x: p.x, y: p.y * inv }));
      }
    }

    return { pts, preBaselinePts, baselinePts };
  };

  const rawProcessed = s.datasets.map((slot) => ({
    slot,
    ...preprocessXrdPoints(slot.points, true),
  }));

  const originalPrimaryPts = rawProcessed[0]?.pts ?? [];
  const preBaselinePrimaryPts = rawProcessed[0]?.preBaselinePts ?? [];
  const fittedBaselinePoints = rawProcessed[0]?.baselinePts ?? [];

  const dataBounds =
    originalPrimaryPts.length === 0
      ? { minX: 5, maxX: 90 }
      : {
          minX: Math.floor(Math.min(...originalPrimaryPts.map((p) => p.x))),
          maxX: Math.ceil(Math.max(...originalPrimaryPts.map((p) => p.x))),
        };

  const projectedCodPhases = s.loadedRefPhases.map((phase) => {
    const shiftPct = Number.isFinite(phase.latticeShiftPct) ? (phase.latticeShiftPct as number) : 0;
    const shiftFactor = 1 + shiftPct / 100;
    const shiftedPeaks =
      Math.abs(shiftPct) > 1e-9
        ? phase.peaks.map((pk) => ({ ...pk, d: pk.d * shiftFactor }))
        : phase.peaks;
    return {
      phase,
      projected: projectSticksToWavelength(
        shiftedPeaks,
        activeLambda,
        Math.max(1, dataBounds.minX),
        Math.min(175, dataBounds.maxX)
      ),
    };
  });

  const subCfg = s.supportSubtraction;
  const supportSubtraction: DerivedXrdSubtraction = (() => {
    const emptyInactive: DerivedXrdSubtraction = {
      active: subCfg.enabled,
      ready: false,
      sourceMode: subCfg.sourceMode,
      sourceLabel: '',
      isExploratoryCif: subCfg.sourceMode === 'cif',
      scale: subCfg.scale,
      shiftDeg: subCfg.shiftDeg,
      displacementS: subCfg.displacementS ?? 0,
      strainEps: subCfg.strainEps ?? 0,
      driftB0: subCfg.driftB0 ?? 0,
      driftB1: subCfg.driftB1 ?? 0,
      widthBlurSigma: subCfg.widthBlurSigma ?? 0,
      preNormMode: subCfg.preNormMode ?? 'none',
      preNormFactor: 1,
      alignmentModel: subCfg.alignmentModel ?? 'rigid',
      viewMode: subCfg.viewMode ?? 'overlay',
      rangeOnlyEnabled: Boolean(subCfg.rangeOnlyEnabled),
      subRangeMin: subCfg.subRangeMin ?? 15,
      subRangeMax: subCfg.subRangeMax ?? 65,
      exclusionZones: subCfg.exclusionZones ?? [],
      fitLinearDrift: Boolean(subCfg.fitLinearDrift),
      residualRms: 0,
      negativeFraction: 0,
      deepNegativeRatio: 0,
      hasNegativeResiduals: false,
      overSubtractionWarning: null,
      originalPoints: originalPrimaryPts,
      preparedSupportPoints: [],
      scaledSupportPoints: [],
      diffPoints: originalPrimaryPts,
    };

    if (!subCfg.enabled || originalPrimaryPts.length < 2) {
      return emptyInactive;
    }

    let preparedSupportPoints: Point2D[] = [];
    let sourceLabel = '';

    if (subCfg.sourceMode === 'scan') {
      if (subCfg.uploadedPoints.length >= 2) {
        preparedSupportPoints = preprocessXrdPoints(subCfg.uploadedPoints, false).pts;
        sourceLabel = subCfg.uploadedLabel?.trim() || 'Uploaded Bare-Support Scan';
      } else {
        const preset =
          XRD_SUPPORT_PRESETS.find((p) => p.id === subCfg.presetId) ?? XRD_SUPPORT_PRESETS[0];
        if (preset && preset.points.length >= 2) {
          preparedSupportPoints = preprocessXrdPoints(preset.points, false).pts;
          sourceLabel = preset.name;
        }
      }
    } else {
      const selectedCod =
        projectedCodPhases.find((p) => p.phase.id === subCfg.cifPhaseId) ??
        projectedCodPhases[0] ??
        null;
      if (selectedCod && selectedCod.projected.length > 0) {
        const targetGrid = originalPrimaryPts.map((p) => p.x);
        const simNorm100 = simulateCifPattern(selectedCod.projected, targetGrid, {
          fwhmDeg: subCfg.simFwhm,
          eta: subCfg.simEta,
        });
        let catMaxY = 0;
        for (const p of originalPrimaryPts) {
          if (p.y > catMaxY) catMaxY = p.y;
        }
        const ampScale = catMaxY > 1e-9 ? catMaxY / 100 : 1;
        preparedSupportPoints = simNorm100.map((p) => ({ x: p.x, y: p.y * ampScale }));
        sourceLabel = selectedCod.phase.codId
          ? `${selectedCod.phase.formula} (COD ${selectedCod.phase.codId})`
          : selectedCod.phase.name || selectedCod.phase.formula;
      }
    }

    if (preparedSupportPoints.length < 2) {
      return emptyInactive;
    }

    const evalRes = evaluateSupportSubtraction(originalPrimaryPts, preparedSupportPoints, {
      scale: subCfg.scale,
      shiftDeg: subCfg.shiftDeg,
      displacementS: subCfg.alignmentModel === 'displacement-strain' ? (subCfg.displacementS ?? 0) : 0,
      strainEps: subCfg.alignmentModel === 'displacement-strain' ? (subCfg.strainEps ?? 0) : 0,
      driftB0: subCfg.fitLinearDrift ? (subCfg.driftB0 ?? 0) : 0,
      driftB1: subCfg.fitLinearDrift ? (subCfg.driftB1 ?? 0) : 0,
      widthBlurSigma: subCfg.widthBlurSigma ?? 0,
      preNormMode: subCfg.preNormMode ?? 'none',
      anchorWindow: subCfg.useAnchorWindow ? [subCfg.anchorMin, subCfg.anchorMax] : null,
      rangeWindow: subCfg.rangeOnlyEnabled ? [subCfg.subRangeMin, subCfg.subRangeMax] : null,
      rangeTaperDeg: subCfg.rangeTaperDeg ?? 0.5,
      alignmentModel: subCfg.alignmentModel ?? 'rigid',
      clampNegative: subCfg.clampNegative,
    });

    return {
      active: true,
      ready: true,
      sourceMode: subCfg.sourceMode,
      sourceLabel,
      isExploratoryCif: subCfg.sourceMode === 'cif',
      scale: evalRes.scale,
      shiftDeg: evalRes.shift,
      displacementS: evalRes.displacementS,
      strainEps: evalRes.strainEps,
      driftB0: evalRes.driftB0,
      driftB1: evalRes.driftB1,
      widthBlurSigma: evalRes.widthBlurSigma,
      preNormMode: evalRes.preNormMode,
      preNormFactor: evalRes.preNormFactor,
      alignmentModel: evalRes.alignmentModel,
      viewMode: subCfg.viewMode ?? 'overlay',
      rangeOnlyEnabled: Boolean(subCfg.rangeOnlyEnabled),
      subRangeMin: subCfg.subRangeMin ?? 15,
      subRangeMax: subCfg.subRangeMax ?? 65,
      exclusionZones: subCfg.exclusionZones ?? [],
      fitLinearDrift: Boolean(subCfg.fitLinearDrift),
      residualRms: evalRes.residualRms,
      negativeFraction: evalRes.negativeFraction,
      deepNegativeRatio: evalRes.deepNegativeRatio,
      hasNegativeResiduals: evalRes.hasNegativeResiduals,
      overSubtractionWarning: evalRes.overSubtractionWarning,
      originalPoints: originalPrimaryPts,
      preparedSupportPoints,
      scaledSupportPoints: evalRes.scaledSupportPoints,
      diffPoints: evalRes.diffPoints,
    };
  })();

  const effectiveRawProcessed = rawProcessed.map((item, idx) =>
    idx === 0 && supportSubtraction.active && supportSubtraction.ready
      ? { ...item, pts: supportSubtraction.diffPoints }
      : item
  );

  const primaryYs = effectiveRawProcessed[0]?.pts.map((p) => p.y) ?? [0, 1];
  const primaryMaxY = primaryYs.length > 0 ? Math.max(...primaryYs) : 1;
  const primaryMinY = primaryYs.length > 0 ? Math.min(...primaryYs) : 0;
  const spanY = Math.max(1e-6, primaryMaxY - primaryMinY);
  const offsetUnit =
    effectiveNormalizationMode === 'minmax01'
      ? 1.0
      : effectiveNormalizationMode === 'max100'
        ? 100
        : spanY;

  let visibleOrderIdx = 0;
  const processedSlots: ProcessedXrdSlot[] = effectiveRawProcessed.map((item, idx) => {
    const visible = idx === 0 ? true : item.slot.visible !== false;
    let slotPts = item.pts;

    // Optional per-scan normalization for secondary comparison traces
    if (idx > 0 && item.slot.normMode === 'max100' && slotPts.length > 0) {
      let maxSlotY = 0;
      for (const p of slotPts) if (p.y > maxSlotY) maxSlotY = p.y;
      if (maxSlotY > 1e-12) {
        const targetPeak =
          effectiveNormalizationMode === 'minmax01'
            ? 1
            : effectiveNormalizationMode === 'max100'
              ? 100
              : primaryMaxY > 1e-9
                ? primaryMaxY
                : 100;
        const scaleFac = targetPeak / maxSlotY;
        slotPts = slotPts.map((p) => ({ x: p.x, y: p.y * scaleFac }));
      }
    }

    const orderIdx = visible ? visibleOrderIdx++ : 0;
    const shift = visible ? orderIdx * (s.verticalOffset / 100) * offsetUnit : 0;
    return {
      slot: item.slot,
      pts: slotPts,
      displayPts:
        shift === 0
          ? slotPts
          : slotPts.map((p) => ({ x: p.x, y: p.y + shift })),
      shift,
      visible,
    };
  });

  const primaryPts = processedSlots[0]?.pts ?? [];

  const crystallinity = computeCrystallinityIndex(primaryPts);

  const broadeningInput = s.scherrerBroadeningInput ?? 'fwhm';

  const detectedPeaks = detectXrdPeaks({
    points: primaryPts,
    prominencePct: s.prominencePct,
    lambdaAngstrom: activeLambda,
    betaInstDeg: s.betaInst,
    correctionMode: s.corrMode,
    shapeFactorK: s.shapeFactorK,
    model: s.profileModel,
    eta: s.eta,
    broadeningInput,
  });

  const peakAnalysis = analyzePeakWindow({
    points: primaryPts,
    minTwoTheta: s.peakMin,
    maxTwoTheta: s.peakMax,
    lambdaAngstrom: activeLambda,
    betaInstDeg: s.betaInst,
    correctionMode: s.corrMode,
    shapeFactorK: s.shapeFactorK,
    model: s.profileModel,
    eta: s.eta,
    broadeningInput,
  });

  const deconvolution =
    s.deconvPeakCount > 1
      ? deconvolvePeakWindow({
          points: primaryPts,
          minTwoTheta: s.peakMin,
          maxTwoTheta: s.peakMax,
          peakCount: s.deconvPeakCount,
          lambdaAngstrom: activeLambda,
          model: s.profileModel,
          initialEta: s.eta,
          betaInstDeg: s.betaInst,
          correctionMode: s.corrMode,
          shapeFactorK: s.shapeFactorK,
          broadeningInput,
        })
      : null;

  const expTwoThetas = detectedPeaks.map((p) => p.twoTheta);
  const expRelInts = detectedPeaks.map((p) => p.relIntensityPct);
  const phaseMatchScores: Record<string, PhaseMatchScore> = {};
  for (const { phase, projected } of projectedCodPhases) {
    phaseMatchScores[phase.id] = computePhaseMatchScore(
      projected.map((st) => ({ twoTheta: st.twoTheta, intensity: st.intensity })),
      expTwoThetas,
      0.25,
      expRelInts
    );
  }

  const allSticks: Array<{ twoTheta: number; hkl: string; priority: number }> = [];
  for (const { phase, projected } of projectedCodPhases) {
    if (!phase.visible) continue;
    for (const st of projected) {
      if (st.intensity >= 5) {
        allSticks.push({ twoTheta: st.twoTheta, hkl: st.hkl, priority: 2 });
      }
    }
  }
  if (primaryPreset) {
    const cuLambda = RADIATION_WAVELENGTHS.Cu.lambdaAngstrom;
    for (const st of primaryPreset.referenceSticks) {
      const pos = convertTwoThetaWavelength(st.twoThetaCu, cuLambda, activeLambda);
      if (pos !== null) {
        allSticks.push({ twoTheta: pos, hkl: st.hkl, priority: 1 });
      }
    }
  }

  const matchNearestHkl = (twoTheta: number, tolerance = 0.3): string | null => {
    let bestHkl: string | null = null;
    let bestScore = Infinity;
    for (const st of allSticks) {
      const diff = Math.abs(st.twoTheta - twoTheta);
      if (diff <= tolerance) {
        const weighted = diff - (st.priority === 2 ? 0.03 : 0);
        if (weighted < bestScore) {
          bestScore = weighted;
          bestHkl = st.hkl;
        }
      }
    }
    return bestHkl;
  };

  const whResult = computeWilliamsonHall(s.whPeaks, activeLambda, s.shapeFactorK);
  const latticeRefinement = refineLatticeParameters(s.whPeaks, s.crystalSystem, activeLambda);

  const ratioPeakOptions: XrdRatioPeakOption[] = detectedPeaks.map((pk, idx) => {
    const hkl = matchNearestHkl(pk.twoTheta, 0.3);
    return {
      id: pk.id,
      label: hkl
        ? `${formatFixed(pk.twoTheta, 2)}° ${hkl}`
        : `${formatFixed(pk.twoTheta, 2)}° (#${idx + 1})`,
      hklLabel: hkl ?? undefined,
      twoTheta: pk.twoTheta,
      amplitude: pk.amplitude,
      area: pk.area,
      relIntensityPct: pk.relIntensityPct,
    };
  });

  const resolvedRatioIds = (() => {
    if (ratioPeakOptions.length === 0) return { idA: '', idB: '' };
    const validIds = new Set(ratioPeakOptions.map((o) => o.id));
    const p003 = ratioPeakOptions.find((o) => {
      const p = parseHklString(o.hklLabel);
      return p && p.h === 0 && p.k === 0 && p.l === 3;
    });
    const p104 = ratioPeakOptions.find((o) => {
      const p = parseHklString(o.hklLabel);
      return p && p.h === 1 && p.k === 0 && p.l === 4;
    });
    const byStrength = [...ratioPeakOptions].sort((a, b) => b.amplitude - a.amplitude);
    const defaultA = p003?.id ?? byStrength[0]?.id ?? '';
    const defaultB = p104?.id ?? byStrength[1]?.id ?? byStrength[0]?.id ?? '';
    return {
      idA: s.ratioPeakAId && validIds.has(s.ratioPeakAId) ? s.ratioPeakAId : defaultA,
      idB: s.ratioPeakBId && validIds.has(s.ratioPeakBId) ? s.ratioPeakBId : defaultB,
    };
  })();

  const pkA = ratioPeakOptions.find((o) => o.id === resolvedRatioIds.idA) ?? null;
  const pkB = ratioPeakOptions.find((o) => o.id === resolvedRatioIds.idB) ?? null;
  const peakRatioResult = computePeakIntensityRatio(
    pkA ? { amplitude: pkA.amplitude, area: pkA.area, label: pkA.hklLabel, twoTheta: pkA.twoTheta } : null,
    pkB ? { amplitude: pkB.amplitude, area: pkB.area, label: pkB.hklLabel, twoTheta: pkB.twoTheta } : null
  );

  const activeRSquared =
    s.deconvPeakCount > 1 && deconvolution?.valid
      ? deconvolution.fitRSquared
      : peakAnalysis.valid
      ? peakAnalysis.fitRSquared
      : null;

  const activeRWpPct =
    s.deconvPeakCount > 1 && deconvolution?.valid
      ? deconvolution.rWpPct
      : peakAnalysis.valid
      ? peakAnalysis.rWpPct
      : null;

  const kpis: XrdKpis = {
    datasetName: primarySlot.label,
    sourceType: primarySlot.presetId && !primarySlot.uploaded ? 'preset' : 'uploaded',
    radiationSource: activeRadLabel,
    primaryTwoThetaDeg: peakAnalysis.valid ? peakAnalysis.twoTheta0 : null,
    dSpacingAngstrom: peakAnalysis.valid ? peakAnalysis.dSpacing : null,
    fwhmObsDeg: peakAnalysis.valid ? peakAnalysis.fwhmObs : null,
    fwhmCorrDeg: peakAnalysis.valid ? peakAnalysis.fwhmCorr : null,
    integralBreadthDeg: peakAnalysis.valid ? peakAnalysis.integralBreadthDeg : null,
    fitRSquared: activeRSquared,
    fitRWpPct: activeRWpPct,
    scherrerSizeNm: peakAnalysis.valid ? peakAnalysis.scherrerSizeNm : null,
    whCrystalliteSizeNm: whResult.valid ? whResult.crystalliteSizeNm : null,
    whMicrostrainPct:
      whResult.valid && whResult.microstrain !== null ? whResult.microstrain * 100 : null,
    latticeSystem: s.crystalSystem,
    latticeA: latticeRefinement.valid ? latticeRefinement.a : null,
    latticeB: latticeRefinement.valid ? latticeRefinement.b : null,
    latticeC: latticeRefinement.valid ? latticeRefinement.c : null,
    cellVolumeA3: latticeRefinement.valid ? latticeRefinement.volume : null,
    cOverA: latticeRefinement.valid ? latticeRefinement.cOverA : null,
    crystallinityIndexPct: crystallinity.valid ? crystallinity.ciPct : null,
    activeCodReferences: s.loadedRefPhases
      .filter((p) => p.visible)
      .map((p) => (p.codId ? `${p.formula} (COD ${p.codId})` : p.name || p.formula)),
  };

  const display: DerivedXrdDisplay = {
    twoTheta0: formatFixed(kpis.primaryTwoThetaDeg, 2),
    dSpacing: formatFixed(kpis.dSpacingAngstrom, 4),
    fwhmObs: formatFixed(kpis.fwhmObsDeg, 3),
    fwhmCorr: formatFixed(kpis.fwhmCorrDeg, 3),
    integralBreadth: formatFixed(kpis.integralBreadthDeg ?? null, 3),
    asymmetryIndex: formatFixed(peakAnalysis.valid ? (peakAnalysis.asymmetryIndex ?? null) : null, 2),
    scherrerSize: formatFixed(kpis.scherrerSizeNm, 1),
    fitR2: formatR2(peakAnalysis.valid ? peakAnalysis.fitRSquared : null),
    deconvR2: formatR2(deconvolution?.valid ? deconvolution.fitRSquared : null),
    activeR2: formatR2(activeRSquared),
    fitRWp: formatFixed(activeRWpPct, 2),
    crystallinityIndex: formatFixed(kpis.crystallinityIndexPct, 1),
    whCrystalliteSize: formatFixed(kpis.whCrystalliteSizeNm, 1),
    whMicrostrain: formatFixed(kpis.whMicrostrainPct, 3),
    cellVolume: formatFixed(kpis.cellVolumeA3, 2),
    cOverA: formatFixed(kpis.cOverA, 4),
  };

  return {
    activeRadSource,
    activeLambda,
    sourceLambda,
    activeRadLabel,
    effectiveNormalizationMode,
    yAxisLabel,
    primarySlot,
    primaryPreset,
    processedSlots,
    primaryPts,
    preBaselinePrimaryPts,
    fittedBaselinePoints,
    supportSubtraction,
    dataBounds,
    fullRawBounds,
    crystallinity,
    detectedPeaks,
    peakAnalysis,
    deconvolution,
    projectedCodPhases,
    phaseMatchScores,
    matchNearestHkl,
    whResult,
    latticeRefinement,
    ratioPeakOptions,
    resolvedRatioIds,
    peakRatioResult,
    kpis,
    display,
  };
}

// ---------------------------------------------------------------------------
// 2. Raman Derived Results
// ---------------------------------------------------------------------------

export type ProcessedRamanSlot = ReturnType<typeof preprocessRamanSpectrum> & {
  slot: RamanDatasetSlot;
  displayPts: Point2D[];
  shift: number;
};

export interface DerivedRamanDisplay {
  laserNm: string;
  dominantShift: string;
  dominantFwhm: string;
  fitR2: string;
  bandRatioHeight: string;
  bandRatioArea: string;
  carbonLa: string;
}

export interface DerivedRamanResults {
  primarySlot: RamanDatasetSlot;
  primaryPreset: RamanPreset | null;
  activeLaserNm: number;
  processedSlots: ProcessedRamanSlot[];
  primaryPre: ProcessedRamanSlot | undefined;
  primaryPts: Point2D[];
  dataBounds: { minX: number; maxX: number };
  detectedPeaks: DetectedRamanPeak[];
  detectedPeakShifts: number[];
  deconv: RamanDeconvolutionResult;
  primaryComp: RamanDeconvComponent | null;
  resolvedRatioIds: { idA: string; idB: string };
  bandRatio: RamanBandRatioResult;
  topRruffMatch: string | null;
  kpis: RamanKpis;
  display: DerivedRamanDisplay;
}

export function deriveRamanResults(
  s: RamanWorkspaceState,
  customLibrary: RruffReferencePhase[] = []
): DerivedRamanResults {
  const primarySlot = s.datasets[0] ?? {
    id: 'raman-slot-1',
    label: RAMAN_PRESETS[0].shortName,
    presetId: RAMAN_PRESETS[0].id,
    uploaded: null,
    points: RAMAN_PRESETS[0].points,
  };
  const primaryPreset = RAMAN_PRESETS.find((p) => p.id === primarySlot.presetId) ?? null;
  const activeLaserNm = s.laserMode === 'custom' ? s.customLaserNm : Number(s.laserMode);

  const rawPre = s.datasets.map((slot) => ({
    slot,
    ...preprocessRamanSpectrum(slot.points, {
      sgWindow: s.sgWindow,
      baselineMode: s.baselineMode,
      modPolyDegree: s.modPolyDegree,
      normalize: s.normalize,
    }),
  }));

  const primaryYs = rawPre[0]?.processed.map((p) => p.y) ?? [0, 1];
  const spanY = Math.max(1e-6, Math.max(...primaryYs) - Math.min(...primaryYs));
  const offsetUnit = s.normalize ? 1.0 : spanY;

  const processedSlots: ProcessedRamanSlot[] = rawPre.map((item, idx) => {
    const shift = idx * (s.verticalOffset / 100) * offsetUnit;
    return {
      ...item,
      displayPts:
        shift === 0
          ? item.processed
          : item.processed.map((p) => ({ x: p.x, y: p.y + shift })),
      shift,
    };
  });

  const primaryPre = processedSlots[0];
  const primaryPts = primaryPre?.processed ?? [];

  const dataBounds =
    primaryPts.length === 0
      ? { minX: 100, maxX: 3200 }
      : {
          minX: Math.floor(Math.min(...primaryPts.map((p) => p.x))),
          maxX: Math.ceil(Math.max(...primaryPts.map((p) => p.x))),
        };

  const detectedPeaks = detectRamanPeaks({
    points: primaryPts,
    prominencePct: s.prominencePct,
    referenceModes: primaryPreset?.referenceModes ?? [],
  });

  const detectedPeakShifts = detectedPeaks.map((p) => p.shiftCm);

  const deconv = deconvolveRamanWindow({
    points: primaryPts,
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

  const resolvedRatioIds = (() => {
    if (detectedPeaks.length === 0) return { idA: '', idB: '' };
    const validIds = new Set(detectedPeaks.map((p) => p.id));
    const dBand = detectedPeaks.find((p) => isCarbonDBand(p.shiftCm));
    const gBand = detectedPeaks.find((p) => isCarbonGBand(p.shiftCm));
    const byHeight = [...detectedPeaks].sort((a, b) => b.amplitude - a.amplitude);
    const defA = dBand?.id ?? byHeight[0]?.id ?? '';
    const defB = gBand?.id ?? byHeight[1]?.id ?? byHeight[0]?.id ?? '';
    return {
      idA: s.bandAId && validIds.has(s.bandAId) ? s.bandAId : defA,
      idB: s.bandBId && validIds.has(s.bandBId) ? s.bandBId : defB,
    };
  })();

  const pkA = detectedPeaks.find((p) => p.id === resolvedRatioIds.idA) ?? null;
  const pkB = detectedPeaks.find((p) => p.id === resolvedRatioIds.idB) ?? null;
  const bandRatio = computeRamanBandRatio(pkA, pkB, activeLaserNm);

  let topRruffMatch: string | null = null;
  if (detectedPeakShifts.length > 0) {
    const allPhases: RruffReferencePhase[] = [...customLibrary, ...RRUFF_BUILTIN_LIBRARY];
    let bestPhase: RruffReferencePhase | null = null;
    let bestScore = 0;
    let bestMatched = 0;
    for (const phase of allPhases) {
      const m = scoreRruffPhaseMatch(phase.peaks, detectedPeakShifts, 15, 15);
      if (
        m.scorePct > bestScore ||
        (m.scorePct === bestScore && m.matchedCount > bestMatched)
      ) {
        bestScore = m.scorePct;
        bestMatched = m.matchedCount;
        bestPhase = phase;
      }
    }
    if (bestPhase && bestScore > 0) {
      topRruffMatch = `${bestPhase.name} (${bestScore}%)`;
    }
  }

  const ratioHeight = bandRatio.valid
    ? bandRatio.isCarbonDGRatio
      ? bandRatio.idOverIgHeight
      : bandRatio.heightRatio
    : null;
  const ratioArea = bandRatio.valid
    ? bandRatio.isCarbonDGRatio
      ? bandRatio.idOverIgArea
      : bandRatio.areaRatio
    : null;

  const primaryBandAssignment = (() => {
    if (!deconv.valid || !primaryComp) return null;
    if (isCarbonDBand(primaryComp.shift0)) return 'D';
    if (isCarbonGBand(primaryComp.shift0)) return 'G';
    if (primaryPreset?.referenceModes?.length) {
      let best: { label: string; diff: number } | null = null;
      for (const m of primaryPreset.referenceModes) {
        const diff = Math.abs(m.shiftCm - primaryComp.shift0);
        if (diff <= 25 && (!best || diff < best.diff)) {
          best = { label: m.label, diff };
        }
      }
      if (best) return best.label;
    }
    return null;
  })();

  const primaryBandLabel =
    !deconv.valid || !primaryComp
      ? 'Peak Center'
      : deconv.peakCount === 1
      ? primaryBandAssignment
        ? `${primaryBandAssignment}-Band Center`
        : 'Peak Center'
      : primaryBandAssignment
      ? `Band ${primaryComp.index} (${primaryBandAssignment}) Center`
      : `Band ${primaryComp.index} Center`;

  const kpis: RamanKpis = {
    datasetName: primarySlot.label,
    sourceType: primarySlot.presetId && !primarySlot.uploaded ? 'preset' : 'uploaded',
    laserNm: activeLaserNm,
    primaryBandLabel,
    dominantShiftCm: primaryComp ? primaryComp.shift0 : null,
    dominantFwhmCm: primaryComp ? primaryComp.fwhm : null,
    fitRSquared: deconv.valid ? deconv.fitRSquared : null,
    bandRatioLabel: bandRatio.isCarbonDGRatio ? 'I_D / I_G' : 'I_A / I_B',
    bandRatioHeight: ratioHeight,
    bandRatioArea: ratioArea,
    carbonLaNm: bandRatio.isCarbonDGRatio ? bandRatio.laNm : null,
    topRruffMatch,
  };

  const display: DerivedRamanDisplay = {
    laserNm: formatFixed(activeLaserNm, activeLaserNm % 1 === 0 ? 0 : 1),
    dominantShift: formatFixed(kpis.dominantShiftCm, 1),
    dominantFwhm: formatFixed(kpis.dominantFwhmCm, 1),
    fitR2: formatR2(kpis.fitRSquared),
    bandRatioHeight: formatFixed(kpis.bandRatioHeight, 3),
    bandRatioArea: formatFixed(kpis.bandRatioArea, 3),
    carbonLa: formatFixed(kpis.carbonLaNm, 1),
  };

  return {
    primarySlot,
    primaryPreset,
    activeLaserNm,
    processedSlots,
    primaryPre,
    primaryPts,
    dataBounds,
    detectedPeaks,
    detectedPeakShifts,
    deconv,
    primaryComp,
    resolvedRatioIds,
    bandRatio,
    topRruffMatch,
    kpis,
    display,
  };
}

// ---------------------------------------------------------------------------
// 3. FTIR Derived Results
// ---------------------------------------------------------------------------

export interface ProcessedFtirSlot extends FtirPreprocessResult {
  slot: FtirDatasetSlot;
  shiftedDisplayPts: Point2D[];
}

export interface DerivedFtirDisplay {
  bandCenter: string;
  intensity: string;
  fwhm: string;
  integratedArea: string;
  suggestedGroup: string;
  materialFamilyLabel: string;
}

export interface DerivedFtirResults {
  primarySlot: FtirDatasetSlot;
  materialFamily: FtirMaterialFamily;
  processedSlots: ProcessedFtirSlot[];
  primaryPre: ProcessedFtirSlot | undefined;
  primaryDisplayPts: Point2D[];
  primaryAbsPts: Point2D[];
  dataBounds: { minX: number; maxX: number };
  detectedBands: FtirDetectedBand[];
  bandAnalysis: FtirBandAnalysis | null;
  kpis: FtirKpis;
  display: DerivedFtirDisplay;
}

export function deriveFtirResults(s: FtirWorkspaceState): DerivedFtirResults {
  const primarySlot = s.datasets[0];
  const materialFamily: FtirMaterialFamily = s.materialFamily ?? 'auto';

  const raw = s.datasets.map((slot) => ({
    slot,
    ...preprocessFtirSpectrum(slot.points, {
      inputMode: slot.inputMode,
      displayMode: s.displayMode,
      baselineMode: s.baselineMode,
      sgWindow: s.sgWindow,
    }),
  }));

  const primaryYs = raw[0]?.displayPts.map((p) => p.y) ?? [0, 1];
  const spanY = Math.max(
    s.displayMode === 'transmittance' ? 100 : 0.25,
    Math.max(...primaryYs) - Math.min(...primaryYs)
  );

  const processedSlots: ProcessedFtirSlot[] = raw.map((item, idx) => {
    const shift = idx * (s.verticalOffset / 100) * spanY;
    return {
      ...item,
      shiftedDisplayPts:
        shift === 0
          ? item.displayPts
          : item.displayPts.map((p) => ({ x: p.x, y: p.y + shift })),
    };
  });

  const primaryPre = processedSlots[0];
  const primaryDisplayPts = primaryPre?.displayPts ?? [];
  const primaryAbsPts = primaryPre?.absorbancePts ?? [];

  const dataBounds =
    primaryDisplayPts.length === 0
      ? { minX: 400, maxX: 4000 }
      : {
          minX: Math.floor(Math.min(...primaryDisplayPts.map((p) => p.x))),
          maxX: Math.ceil(Math.max(...primaryDisplayPts.map((p) => p.x))),
        };

  const detectedBands = detectFtirBands(primaryDisplayPts, {
    displayMode: s.displayMode,
    prominencePct: s.prominencePct,
    minSeparationCm: 45,
    materialFamily,
  });

  const bandAnalysis = analyzeFtirBandWindow(primaryDisplayPts, primaryAbsPts, {
    minCm: s.winMin,
    maxCm: s.winMax,
    displayMode: s.displayMode,
    materialFamily,
  });

  const topBands = [...detectedBands]
    .sort((a, b) => b.prominence - a.prominence)
    .slice(0, 4)
    .map((b) => ({
      wavenumber: Math.round(b.wavenumber),
      group: b.suggestedGroup,
    }));

  const familyMeta =
    FTIR_MATERIAL_FAMILIES.find((f) => f.value === materialFamily) ?? FTIR_MATERIAL_FAMILIES[0];

  const kpis: FtirKpis = {
    datasetName: primarySlot?.label ?? 'FTIR Spectrum',
    sourceType: primarySlot?.presetId && !primarySlot?.uploaded ? 'preset' : 'uploaded',
    displayMode: s.displayMode,
    materialFamily,
    topBands,
    activeBandCenterCm: bandAnalysis ? bandAnalysis.centerCm : null,
    activeBandIntensity: bandAnalysis ? bandAnalysis.intensity : null,
    activeBandFwhmCm: bandAnalysis ? bandAnalysis.fwhmCm : null,
    activeBandGroup: bandAnalysis ? bandAnalysis.suggestedGroup : null,
    integratedAreaAbsCm: bandAnalysis ? bandAnalysis.integratedAreaAbsCm : null,
  };

  const display: DerivedFtirDisplay = {
    bandCenter: formatFixed(kpis.activeBandCenterCm, 0),
    intensity: formatFixed(
      kpis.activeBandIntensity,
      s.displayMode === 'transmittance' ? 1 : 3
    ),
    fwhm: formatFixed(kpis.activeBandFwhmCm, 1),
    integratedArea: formatFixed(kpis.integratedAreaAbsCm, 1),
    suggestedGroup: kpis.activeBandGroup ?? '—',
    materialFamilyLabel: familyMeta.label,
  };

  return {
    primarySlot,
    materialFamily,
    processedSlots,
    primaryPre,
    primaryDisplayPts,
    primaryAbsPts,
    dataBounds,
    detectedBands,
    bandAnalysis,
    kpis,
    display,
  };
}

// ---------------------------------------------------------------------------
// 4. UV-Vis / Tauc Derived Results
// ---------------------------------------------------------------------------

export interface DerivedTaucDisplay {
  bandGapEv: string;
  rSquared: string;
  absorptionOnsetNm: string;
  urbachEnergyMev: string;
  urbachRSquared: string;
}

export interface DerivedTaucResults {
  activePreset: TaucPreset | null;
  rawPoints: Point2D[];
  activeName: string;
  activeFullName: string;
  analysis: TaucAnalysisResult;
  urbach: UrbachAnalysisResult;
  energyBounds: { min: number; max: number };
  comparisonAnalyses: Array<{ sample: ComparisonOpticalSample; res: TaucAnalysisResult }>;
  opticalLogLabel: 'ln(A)' | 'ln(F(R))';
  kpis: TaucKpis;
  display: DerivedTaucDisplay;
}

export function deriveTaucResults(s: TaucWorkspaceState): DerivedTaucResults {
  const initial = TAUC_PRESETS[0];
  const activePreset = TAUC_PRESETS.find((p) => p.id === s.presetId) ?? null;
  const rawPoints = s.uploaded ? s.uploaded.points : activePreset?.points ?? initial.points;
  const activeName = s.uploaded
    ? s.uploaded.fileName.replace(/\.[^.]+$/, '')
    : activePreset?.shortName ?? initial.shortName;
  const activeFullName = s.uploaded
    ? s.uploaded.fileName.replace(/\.[^.]+$/, '')
    : activePreset?.name ?? initial.name;

  const analysis = analyzeTaucPlot(rawPoints, s.inputMode, s.transition, s.hvMin, s.hvMax, {
    smoothWindow: s.smoothWindow,
    extrapolationMode: s.extrapolationMode,
    baselineWindowEv: [s.baseMin, s.baseMax],
  });

  const urbach = analyzeUrbachTail(
    analysis.points,
    s.urbachMin,
    s.urbachMax,
    analysis.valid ? analysis.bandGapEv : null
  );

  const energyBounds =
    analysis.points.length < 2
      ? { min: 1.0, max: 5.5 }
      : {
          min: Number(
            (Math.floor(Math.min(...analysis.points.map((p) => p.hv)) * 10) / 10).toFixed(2)
          ),
          max: Number(
            (Math.ceil(Math.max(...analysis.points.map((p) => p.hv)) * 10) / 10).toFixed(2)
          ),
        };

  const comparisonAnalyses = s.comparisons.map((sample) => {
    const res = analyzeTaucPlot(
      sample.points,
      sample.inputMode,
      sample.transition,
      sample.windowEv[0],
      sample.windowEv[1],
      {
        smoothWindow: s.smoothWindow,
        extrapolationMode: s.extrapolationMode,
        baselineWindowEv: sample.baselineWindowEv,
      }
    );
    return { sample, res };
  });

  const opticalLogLabel: 'ln(A)' | 'ln(F(R))' =
    s.inputMode === 'absorbance' || s.inputMode === 'transmittance-pct'
      ? 'ln(A)'
      : 'ln(F(R))';

  const tMeta = TAUC_TRANSITIONS[s.transition];
  const kpis: TaucKpis = {
    datasetName: activeName,
    sourceType: s.presetId && !s.uploaded ? 'preset' : 'uploaded',
    transitionLabel: `${tMeta.shortLabel} (n = ${tMeta.formulaLabel})`,
    extrapolationMethod:
      s.extrapolationMode === 'makula' ? 'Makuła (2-Tangent)' : 'Standard (y = 0)',
    bandGapEv: analysis.valid ? analysis.bandGapEv : null,
    rSquared: analysis.valid ? analysis.rSquared : null,
    absorptionOnsetNm: analysis.valid ? analysis.edgeWavelengthNm : null,
    urbachEnergyMev: urbach.valid ? urbach.urbachEnergyMev : null,
    urbachRSquared: urbach.valid ? urbach.rSquared : null,
    urbachExceedsBandGap: urbach.exceedsBandGap,
  };

  const display: DerivedTaucDisplay = {
    bandGapEv: formatFixed(kpis.bandGapEv, 2),
    rSquared: formatR2(kpis.rSquared),
    absorptionOnsetNm: formatFixed(kpis.absorptionOnsetNm, 1),
    urbachEnergyMev: formatFixed(kpis.urbachEnergyMev, 1),
    urbachRSquared: formatR2(urbach.rSquared),
  };

  return {
    activePreset,
    rawPoints,
    activeName,
    activeFullName,
    analysis,
    urbach,
    energyBounds,
    comparisonAnalyses,
    opticalLogLabel,
    kpis,
    display,
  };
}

// ---------------------------------------------------------------------------
// 5. BET Physisorption Derived Results
// ---------------------------------------------------------------------------

export interface BetRouquerolTone {
  dotColor: string;
  label: string;
  kpiTone: 'good' | 'warn' | 'bad';
}

export interface DerivedBetDisplay {
  betSurfaceArea: string;
  betConstantC: string;
  rSquared: string;
  monolayerVm: string;
  externalArea: string;
  microporeArea: string;
  extMicroPair: string;
  totalPoreVolume: string;
  microporeVolume: string;
  avgPoreDiameter: string;
  bjhPeakDiameter: string;
  avgPeakPorePair: string;
  tPlotR2: string;
  bjhCumulativeVolume: string;
  bjhAvgPoreDiameter: string;
}

export interface DerivedBetResults {
  activePreset: BetPreset | null;
  adsorptionPts: Point2D[];
  desorptionPts: Point2D[];
  activeName: string;
  activeFullName: string;
  analysis: BetAnalysisResult;
  iupac: IupacClassification;
  tPlot: TPlotResult;
  bjh: BjhResult;
  comparisonMetrics: Array<{
    cmp: ComparisonBetSample;
    betRes: BetAnalysisResult;
    tRes: TPlotResult;
  }>;
  rouqTone: BetRouquerolTone;
  kpis: BetKpis;
  display: DerivedBetDisplay;
}

export function deriveBetResults(s: BetWorkspaceState): DerivedBetResults {
  const initial = BET_PRESETS[0];
  const activePreset = BET_PRESETS.find((p) => p.id === s.presetId) ?? null;
  const adsorptionPts = s.uploadedPrimary
    ? s.uploadedPrimary.adsorption
    : activePreset?.adsorption ?? initial.adsorption;
  const desorptionPts = s.uploadedDesOverride
    ? [...s.uploadedDesOverride.points].sort((a, b) => b.x - a.x)
    : s.uploadedPrimary
    ? s.uploadedPrimary.desorption
    : activePreset?.desorption ?? initial.desorption;

  const activeName = s.uploadedPrimary
    ? s.uploadedPrimary.dataset.fileName.replace(/\.[^.]+$/, '')
    : activePreset?.shortName ?? initial.shortName;
  const activeFullName = s.uploadedPrimary
    ? s.uploadedPrimary.dataset.fileName.replace(/\.[^.]+$/, '')
    : activePreset?.name ?? initial.name;

  const analysis = analyzeBetIsotherm(adsorptionPts, s.pMin, s.pMax, s.crossSection);
  const iupac = classifyIupacIsotherm(adsorptionPts, desorptionPts, analysis.betConstantC);
  const tPlot = analyzeTPlot(adsorptionPts, s.tMin, s.tMax, analysis.surfaceAreaM2g);
  const bjh = computeBjhDistribution(
    adsorptionPts,
    desorptionPts,
    s.bjhBranch,
    analysis.surfaceAreaM2g,
    analysis.totalPoreVolumeCm3g
  );

  const comparisonMetrics = s.comparisons.map((cmp) => {
    const betRes = analyzeBetIsotherm(
      cmp.adsorption,
      cmp.defaultRange[0],
      cmp.defaultRange[1],
      s.crossSection
    );
    const tRes = analyzeTPlot(
      cmp.adsorption,
      cmp.defaultTPlotRange[0],
      cmp.defaultTPlotRange[1],
      betRes.surfaceAreaM2g
    );
    return { cmp, betRes, tRes };
  });

  const rouqTone: BetRouquerolTone =
    analysis.rouquerol.status === 'pass'
      ? {
          dotColor: '#0F766E',
          label: `Pass (${analysis.rouquerol.passedCriteriaCount}/4)`,
          kpiTone: 'good',
        }
      : analysis.rouquerol.status === 'warn'
      ? {
          dotColor: '#B45309',
          label: `Caution (${analysis.rouquerol.passedCriteriaCount}/4)`,
          kpiTone: 'warn',
        }
      : {
          dotColor: '#C81E1E',
          label: `Fail (${analysis.rouquerol.passedCriteriaCount}/4)`,
          kpiTone: 'bad',
        };

  const kpis: BetKpis = {
    datasetName: activeName,
    sourceType: s.presetId && !s.uploadedPrimary ? 'preset' : 'uploaded',
    iupacClassification: iupac.badge,
    betSurfaceAreaM2g: analysis.surfaceAreaM2g,
    betConstantC: analysis.betConstantC,
    rSquared: analysis.rSquared,
    externalAreaM2g: tPlot.externalAreaM2g,
    microporeAreaM2g: tPlot.microporeAreaM2g,
    isMicroporeNegligible: tPlot.isMicroporeNegligible,
    totalPoreVolumeCm3g: analysis.totalPoreVolumeCm3g,
    microporeVolumeCm3g: tPlot.microporeVolumeCm3g,
    avgPoreDiameterNm: analysis.avgPoreDiameterNm,
    bjhPeakDiameterNm: bjh.peakDiameterNm,
    rouquerolStatus: rouqTone.label,
  };

  const externalArea = formatFixed(tPlot.externalAreaM2g, 1);
  const microporeArea = !tPlot.valid || tPlot.microporeAreaM2g === null
    ? '—'
    : tPlot.isMicroporeNegligible
    ? '0 (negligible)'
    : formatFixed(tPlot.microporeAreaM2g, 1);
  const extMicroPair =
    tPlot.valid && tPlot.externalAreaM2g !== null
      ? `${externalArea} / ${microporeArea}`
      : '—';

  const avgPoreDiameter = formatFixed(analysis.avgPoreDiameterNm, 2);
  const bjhPeakDiameter = formatFixed(bjh.peakDiameterNm, 2);
  const avgPeakPorePair = `${avgPoreDiameter} / ${bjhPeakDiameter}`;

  const display: DerivedBetDisplay = {
    betSurfaceArea: formatFixed(analysis.surfaceAreaM2g, 1),
    betConstantC: formatFixed(analysis.betConstantC, 1),
    rSquared: formatR2(analysis.rSquared),
    monolayerVm: formatFixed(analysis.monolayerVm, 2),
    externalArea,
    microporeArea,
    extMicroPair,
    totalPoreVolume: formatFixed(analysis.totalPoreVolumeCm3g, 3),
    microporeVolume: formatFixed(tPlot.microporeVolumeCm3g, 3),
    avgPoreDiameter,
    bjhPeakDiameter,
    avgPeakPorePair,
    tPlotR2: formatR2(tPlot.rSquared),
    bjhCumulativeVolume: formatFixed(bjh.cumulativeVolumeCm3g, 3),
    bjhAvgPoreDiameter: formatFixed(bjh.avgPoreDiameterNm, 2),
  };

  return {
    activePreset,
    adsorptionPts,
    desorptionPts,
    activeName,
    activeFullName,
    analysis,
    iupac,
    tPlot,
    bjh,
    comparisonMetrics,
    rouqTone,
    kpis,
    display,
  };
}

// ---------------------------------------------------------------------------
// Unified Workspace Derived Container
// ---------------------------------------------------------------------------

export interface DerivedWorkspaceResults {
  xrd: DerivedXrdResults;
  raman: DerivedRamanResults;
  ftir: DerivedFtirResults;
  tauc: DerivedTaucResults;
  bet: DerivedBetResults;
  kpis: WorkspaceKpis;
}

export function deriveAllWorkspaceResults(
  modules: WorkspaceModulesState,
  customRamanLibrary: RruffReferencePhase[] = []
): DerivedWorkspaceResults {
  const xrd = deriveXrdResults(modules.xrd);
  const raman = deriveRamanResults(modules.raman, customRamanLibrary);
  const ftir = deriveFtirResults(modules.ftir);
  const tauc = deriveTaucResults(modules.tauc);
  const bet = deriveBetResults(modules.bet);

  return {
    xrd,
    raman,
    ftir,
    tauc,
    bet,
    kpis: {
      xrd: xrd.kpis,
      raman: raman.kpis,
      ftir: ftir.kpis,
      tauc: tauc.kpis,
      bet: bet.kpis,
    },
  };
}
