import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  ListPlus,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { XRD_PRESETS } from '../data/presets';
import {
  RADIATION_WAVELENGTHS,
  computeDSpacing,
  convertTwoThetaWavelength,
  createWhPeakEntry,
  parseHklString,
  type BroadeningCorrectionMode,
  type CrystalSystem,
  type RadiationSource,
  type SavitzkyGolayWindow,
  type ScherrerBroadeningInput,
  type WhPeakEntry,
  type XrdPeakProfileModel,
} from '../math/xrd';
import {
  XRD_CALIBRATION_STANDARDS,
  getStandardTwoThetaForLambda,
  inverseTransformXrdX,
  transformXrdPointsX,
  transformXrdX,
  twoThetaToQ,
  type XrdBaselineMode,
  type XrdNormalizationMode,
  type XrdXAxisMode,
  type XrdYScaleMode,
} from '../math/xrdPreprocess';
import {
  PRESET_METAL_EXCLUSION_ZONE,
  XRD_SUPPORT_PRESETS,
  autoFitSupportSubtraction,
  type SupportAlignmentModel,
  type SupportExclusionZone,
  type SupportPreNormMode,
  type SupportSourceMode,
  type SupportViewMode,
  type XrdSupportSubtractionState,
} from '../math/xrdSubtraction';
import { FORM_FACTOR_B_EFF } from '../math/cifXrd';
import type { Point2D } from '../math/regression';
import { formatFixed, formatR2 } from '../utils/formatters';
import { sanitizeFilename } from '../utils/plotExport';
import {
  ScientificPlot,
  type PlotGuideLine,
  type PlotLegendToggle,
  type PlotPublicationStyle,
  type PlotSeries,
  type PlotSplitLowerPane,
  type StickMetadata,
} from '../components/ScientificPlot';
import { DataUploader, type UploadedDataset } from '../components/DataUploader';
import {
  CodReferencePanel,
  REFERENCE_PHASE_COLORS,
  type LoadedReferencePhase,
} from '../components/CodReferencePanel';
import { FigureStylePopover } from '../components/FigureStylePopover';
import { inferCrystalSystemFromSpaceGroup } from '../services/cod';
import { LatticeRefinementCard } from '../components/LatticeRefinementCard';
import { KpiStrip, type KpiItem } from '../components/KpiStrip';
import { EquationsDrawer } from '../components/EquationsDrawer';
import {
  InlineNotice,
  NumericSlider,
  SegmentedControl,
} from '../components/ControlPrimitives';
import { RangeControl } from '../components/RangeControl';
import {
  AnalysisDock,
  InlineEmptyBar,
  InspectorAccordion,
  ModuleWorkbench,
  PinnedDatasetHeader,
} from '../components/WorkbenchLayout';
import { DataTable, FitQualityChip, NumberField, ScientificCautionBanner, SplitPane } from '../components/ui';
import { getXrdScientificCautions } from '../utils/fitDiagnostics';
import { useWorkspace } from '../context/WorkspaceContext';
import { useToast } from '../components/ToastProvider';
import { useFileImport } from '../context/FileImportContext';
import type { XrdDatasetSlot } from '../utils/workspace';
import {
  createDefaultModuleFigureStyle,
  getPaletteStroke,
  matchPhaseSymbolsToPeaks,
  pickDefaultPhaseSymbol,
  type ModuleFigureStyle,
  type PhaseSymbol,
} from '../utils/figureStyle';

// Colorblind-safe 9-color archival palette (1 primary + up to 8 waterfall comparison scans)
const SERIES_COLORS = [
  '#1E3A5F',
  '#0F766E',
  '#B45309',
  '#6D28D9',
  '#C81E1E',
  '#0369A1',
  '#4D7C0F',
  '#BE185D',
  '#475569',
];
const DECONV_SUBPEAK_COLORS = ['#0F766E', '#B45309', '#6D28D9'];
const MAX_COMPARISON_DATASETS = 9;

function defaultCrystalSystemForPreset(presetId: string | null): CrystalSystem {
  if (presetId === 'licoo2') return 'hexagonal';
  return 'cubic';
}

interface XrdModuleProps {
  requestedSubTab?: { moduleId: string; subTab: string; seq: number } | null;
}

function readAccordionStored(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export const XrdModule: React.FC<XrdModuleProps> = ({ requestedSubTab }) => {
  const { modules, derived, figureStyles, setXrdState } = useWorkspace();
  const [dockTab, setDockTab] = useState<'fit' | 'wh' | 'lattice' | 'equations'>('fit');
  const [inspectorTab, setInspectorTab] = useState<'analyze' | 'library'>('analyze');
  const [radPrepOpen, setRadPrepOpen] = useState<boolean>(() =>
    readAccordionStored('phaselab_acc_radiation_preprocessing', true)
  );
  const [dxrdOpen, setDxrdOpen] = useState<boolean>(() =>
    readAccordionStored('phaselab_acc_xrd_support_subtraction_dxrd', false)
  );
  const [showCalibratePopover, setShowCalibratePopover] = useState(false);
  const [customStdTwoTheta, setCustomStdTwoTheta] = useState(28.443);
  const [showAdvancedDxrd, setShowAdvancedDxrd] = useState(false);
  const [deconvCopied, setDeconvCopied] = useState(false);

  useEffect(() => {
    if (
      requestedSubTab &&
      requestedSubTab.moduleId === 'xrd' &&
      (requestedSubTab.subTab === 'fit' ||
        requestedSubTab.subTab === 'wh' ||
        requestedSubTab.subTab === 'lattice' ||
        requestedSubTab.subTab === 'equations')
    ) {
      setDockTab(requestedSubTab.subTab);
    }
  }, [requestedSubTab]);

  const xrdState = modules.xrd;
  const {
    datasets,
    sourceRad,
    convertWavelength,
    targetRad,
    xAxisMode = 'twoTheta',
    yScaleMode = 'linear',
    cropEnabled = false,
    cropMin = 10,
    cropMax = 80,
    zeroOffsetDeg = 0,
    sgWindow,
    stripKAlpha2,
    baselineMode,
    snipWindow = 24,
    splineAnchors = 10,
    showFittedBaseline = false,
    normalizationMode,
    normalize,
    compareDisplayMode = 'overlay',
    verticalOffset,
    showRefSticks,
    showAmorphousHalo,
    prominencePct,
    peakMin,
    peakMax,
    deconvPeakCount,
    profileModel,
    eta,
    betaInst,
    corrMode,
    scherrerBroadeningInput = 'fwhm',
    showPeakFitOverlay = true,
    showFitResidualSubAxis = false,
    shapeFactorK,
    ratioPeakAId,
    ratioPeakBId,
    whPeaks,
    crystalSystem,
    loadedRefPhases,
    supportSubtraction: supportSub,
    figureStyle: rawFigureStyle,
  } = xrdState;

  const figureStyle: ModuleFigureStyle =
    figureStyles.xrd ?? rawFigureStyle ?? createDefaultModuleFigureStyle('xrd');

  const effectiveNormMode: XrdNormalizationMode =
    normalizationMode ?? (normalize ? 'minmax01' : 'none');

  const setDatasets = (u: XrdDatasetSlot[] | ((prev: XrdDatasetSlot[]) => XrdDatasetSlot[])) =>
    setXrdState((prev) => ({ ...prev, datasets: typeof u === 'function' ? u(prev.datasets) : u }));
  const setSourceRad = (v: RadiationSource) => setXrdState((p) => ({ ...p, sourceRad: v }));
  const setConvertWavelength = (v: boolean) => setXrdState((p) => ({ ...p, convertWavelength: v }));
  const setTargetRad = (v: RadiationSource) => setXrdState((p) => ({ ...p, targetRad: v }));
  const setXAxisMode = (v: XrdXAxisMode) => setXrdState((p) => ({ ...p, xAxisMode: v }));
  const setYScaleMode = (v: XrdYScaleMode) => setXrdState((p) => ({ ...p, yScaleMode: v }));
  const setCropEnabled = (v: boolean) =>
    setXrdState((p) => ({
      ...p,
      cropEnabled: v,
      cropMin: v ? Math.max(fullRawBounds.minX, p.cropMin) : p.cropMin,
      cropMax: v ? Math.min(fullRawBounds.maxX, p.cropMax) : p.cropMax,
    }));
  const setCropRange = (lo: number, hi: number) =>
    setXrdState((p) => ({ ...p, cropMin: lo, cropMax: hi }));
  const setZeroOffsetDeg = (v: number) =>
    setXrdState((p) => ({ ...p, zeroOffsetDeg: Math.max(-2, Math.min(2, v)) }));
  const setSgWindow = (v: SavitzkyGolayWindow) => setXrdState((p) => ({ ...p, sgWindow: v }));
  const setStripKAlpha2 = (v: boolean) => setXrdState((p) => ({ ...p, stripKAlpha2: v }));
  const setBaselineMode = (v: XrdBaselineMode) => setXrdState((p) => ({ ...p, baselineMode: v }));
  const setSnipWindow = (v: number) => setXrdState((p) => ({ ...p, snipWindow: v }));
  const setSplineAnchors = (v: number) => setXrdState((p) => ({ ...p, splineAnchors: v }));
  const setShowFittedBaseline = (v: boolean) =>
    setXrdState((p) => ({ ...p, showFittedBaseline: v }));
  const setNormalizationMode = (v: XrdNormalizationMode) =>
    setXrdState((p) => ({ ...p, normalizationMode: v, normalize: v === 'minmax01' }));
  const setCompareDisplayMode = (mode: 'overlay' | 'waterfall') =>
    setXrdState((p) => ({
      ...p,
      compareDisplayMode: mode,
      verticalOffset:
        mode === 'waterfall' ? (p.verticalOffset > 0 ? p.verticalOffset : 55) : 0,
    }));
  const setVerticalOffset = (v: number) =>
    setXrdState((p) => ({
      ...p,
      verticalOffset: v,
      compareDisplayMode: v > 0 ? 'waterfall' : 'overlay',
    }));
  const setShowRefSticks = (v: boolean) => setXrdState((p) => ({ ...p, showRefSticks: v }));
  const setShowAmorphousHalo = (v: boolean) => setXrdState((p) => ({ ...p, showAmorphousHalo: v }));
  const setProminencePct = (v: number) => setXrdState((p) => ({ ...p, prominencePct: v }));
  const setPeakMin = (v: number) => setXrdState((p) => ({ ...p, peakMin: v }));
  const setPeakMax = (v: number) => setXrdState((p) => ({ ...p, peakMax: v }));
  const setDeconvPeakCount = (v: 1 | 2 | 3) => setXrdState((p) => ({ ...p, deconvPeakCount: v }));
  const setProfileModel = (v: XrdPeakProfileModel) => setXrdState((p) => ({ ...p, profileModel: v }));
  const setEta = (v: number) => setXrdState((p) => ({ ...p, eta: v }));
  const setBetaInst = (v: number) => setXrdState((p) => ({ ...p, betaInst: v }));
  const setCorrMode = (v: BroadeningCorrectionMode) => setXrdState((p) => ({ ...p, corrMode: v }));
  const setScherrerBroadeningInput = (v: ScherrerBroadeningInput) =>
    setXrdState((p) => ({ ...p, scherrerBroadeningInput: v }));
  const setShowPeakFitOverlay = (v: boolean) =>
    setXrdState((p) => ({ ...p, showPeakFitOverlay: v }));
  const setShowFitResidualSubAxis = (v: boolean) =>
    setXrdState((p) => ({ ...p, showFitResidualSubAxis: v }));
  const setShapeFactorK = (v: number) => setXrdState((p) => ({ ...p, shapeFactorK: v }));
  const setRatioPeakAId = (v: string | null) => setXrdState((p) => ({ ...p, ratioPeakAId: v }));
  const setRatioPeakBId = (v: string | null) => setXrdState((p) => ({ ...p, ratioPeakBId: v }));
  const setWhPeaks = (u: WhPeakEntry[] | ((prev: WhPeakEntry[]) => WhPeakEntry[])) =>
    setXrdState((prev) => ({ ...prev, whPeaks: typeof u === 'function' ? u(prev.whPeaks) : u }));
  const setCrystalSystem = (v: CrystalSystem) => setXrdState((p) => ({ ...p, crystalSystem: v }));
  const setLoadedRefPhases = (
    u: LoadedReferencePhase[] | ((prev: LoadedReferencePhase[]) => LoadedReferencePhase[])
  ) =>
    setXrdState((prev) => ({
      ...prev,
      loadedRefPhases: typeof u === 'function' ? u(prev.loadedRefPhases) : u,
    }));
  const updateSupportSub = (
    patch:
      | Partial<XrdSupportSubtractionState>
      | ((prev: XrdSupportSubtractionState) => XrdSupportSubtractionState)
  ) =>
    setXrdState((prev) => ({
      ...prev,
      supportSubtraction:
        typeof patch === 'function'
          ? patch(prev.supportSubtraction)
          : { ...prev.supportSubtraction, ...patch },
    }));

  const {
    activeLambda,
    activeRadLabel,
    yAxisLabel,
    primarySlot,
    primaryPreset,
    processedSlots,
    primaryPts,
    preBaselinePrimaryPts,
    fittedBaselinePoints,
    supportSubtraction: derivedSub,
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
    display,
  } = derived.xrd;

  const isSplitDxrd =
    derivedSub.active && derivedSub.ready && (supportSub.viewMode ?? 'overlay') === 'split';

  const visibleProcessedCount = useMemo(
    () => processedSlots.filter((item) => item.visible).length,
    [processedSlots]
  );
  const isWaterfallStacked =
    !isSplitDxrd && (compareDisplayMode === 'waterfall' || verticalOffset > 0) && visibleProcessedCount >= 2;
  const showWaterfallLabels =
    isWaterfallStacked || (!isSplitDxrd && figureStyle.legendPlacement === 'right-inline');

  const txPts = React.useCallback(
    (pts: Point2D[]) => transformXrdPointsX(pts, xAxisMode, activeLambda),
    [xAxisMode, activeLambda]
  );

  // Build built-in preset reference sticks converted to active display wavelength & active X-axis
  const refStickSeries = useMemo<PlotSeries | null>(() => {
    if (!showRefSticks || !primaryPreset) return null;
    const cuLambda = RADIATION_WAVELENGTHS.Cu.lambdaAngstrom;
    const points: Point2D[] = [];
    const stickLabels: string[] = [];
    const stickMeta: StickMetadata[] = [];
    for (const st of primaryPreset.referenceSticks) {
      const twoThetaPos = convertTwoThetaWavelength(st.twoThetaCu, cuLambda, activeLambda);
      if (twoThetaPos !== null && twoThetaPos >= dataBounds.minX && twoThetaPos <= dataBounds.maxX) {
        const xVal = transformXrdX(twoThetaPos, xAxisMode, activeLambda);
        if (xVal === null) continue;
        points.push({ x: xVal, y: st.relIntensity });
        stickLabels.push(st.hkl);
        stickMeta.push({
          formula: primaryPreset.shortName,
          hkl: st.hkl,
          d: computeDSpacing(st.twoThetaCu, cuLambda) ?? NaN,
          relIntensityPct: st.relIntensity * 100,
        });
      }
    }
    return {
      id: 'ref-sticks',
      label: `${primaryPreset.shortName} Preset Ref.`,
      points,
      stickLabels,
      stickMeta,
      stickScale: 0.85,
      codTag: primaryPreset.shortName,
      color: '#5A6070',
      type: 'sticks',
      strokeWidth: 1.4,
      opacity: 0.8,
      includeInAutoScale: false,
      showInLegend: false,
    };
  }, [showRefSticks, primaryPreset, activeLambda, dataBounds, xAxisMode]);

  const codStickSeriesList = useMemo<PlotSeries[]>(() => {
    const out: PlotSeries[] = [];
    for (const { phase, projected } of projectedCodPhases) {
      if (!phase.visible || projected.length === 0) continue;
      const pts: Point2D[] = [];
      const labels: string[] = [];
      const metas: StickMetadata[] = [];
      for (const p of projected) {
        const xVal = transformXrdX(p.twoTheta, xAxisMode, activeLambda);
        if (xVal === null) continue;
        pts.push({ x: xVal, y: p.intensity / 100 });
        labels.push(p.hkl);
        metas.push({
          formula: phase.formula,
          hkl: p.hkl,
          d: p.d,
          relIntensityPct: p.intensity,
        });
      }
      if (pts.length === 0) continue;
      out.push({
        id: phase.id,
        label: phase.codId ? `${phase.formula} (COD ${phase.codId})` : `${phase.formula} (CIF)`,
        codTag: phase.codId ? `${phase.formula} (COD ${phase.codId})` : phase.formula,
        points: pts,
        stickLabels: labels,
        stickMeta: metas,
        stickScale: phase.scale,
        color: phase.color,
        type: 'sticks',
        strokeWidth: 1.75,
        opacity: 0.92,
        includeInAutoScale: false,
        showInLegend: false,
      });
    }
    return out;
  }, [projectedCodPhases, xAxisMode, activeLambda]);

  const activeFitLegendLabel = useMemo(() => {
    if (deconvPeakCount > 1 && deconvolution?.valid) {
      return `Composite (${deconvPeakCount}-Peak Fit)`;
    }
    if (peakAnalysis.valid && peakAnalysis.fittedCurve.length > 0) {
      const profileLabel =
        profileModel === 'gaussian'
          ? 'Gaussian'
          : profileModel === 'lorentzian'
          ? 'Lorentzian'
          : profileModel === 'split-pseudo-voigt'
          ? `Split P-Voigt (η=${eta.toFixed(2)})`
          : `P-Voigt (η=${eta.toFixed(2)})`;
      return `${profileLabel} Fit`;
    }
    return null;
  }, [deconvPeakCount, deconvolution, peakAnalysis, profileModel, eta]);

  const legendToggleSeries = useMemo<PlotLegendToggle[]>(() => {
    const toggles: PlotLegendToggle[] = [];
    if (activeFitLegendLabel) {
      toggles.push({
        id: 'peak-fit',
        label: activeFitLegendLabel,
        color: '#C81E1E',
        visible: showPeakFitOverlay,
        swatchType: 'line',
        strokeWidth: 2,
        title: 'Toggle peak fit overlay',
        onToggle: () => setShowPeakFitOverlay(!showPeakFitOverlay),
      });
    }
    if (primaryPreset) {
      toggles.push({
        id: 'ref-sticks',
        label: `${primaryPreset.shortName} Ref.`,
        color: '#5A6070',
        visible: showRefSticks,
        onToggle: () => setShowRefSticks(!showRefSticks),
      });
    }
    for (const phase of loadedRefPhases) {
      toggles.push({
        id: phase.id,
        label: phase.codId ? `${phase.formula} (COD ${phase.codId})` : `${phase.formula} (CIF)`,
        color: phase.color,
        visible: phase.visible,
        onToggle: () => handleToggleCodPhase(phase.id),
      });
    }
    return toggles;
  }, [activeFitLegendLabel, showPeakFitOverlay, primaryPreset, showRefSticks, loadedRefPhases]);

  // Build fit & deconvolution curve series (placed on main pane normally, or lower pane in Split Stack d-XRD)
  const fitAndDeconvSeries = useMemo<PlotSeries[]>(() => {
    if (!showPeakFitOverlay) return [];
    const out: PlotSeries[] = [];
    if (deconvPeakCount > 1 && deconvolution?.valid) {
      out.push({
        id: 'deconv-baseline',
        label: 'Local Baseline',
        points: txPts(deconvolution.baselineCurve),
        color: '#8A8A84',
        type: 'line',
        strokeWidth: 1.1,
        dashed: true,
        showInLegend: false,
        includeInAutoScale: false,
      });

      deconvolution.components.forEach((comp, idx) => {
        out.push({
          id: `deconv-sub-${comp.index}`,
          label: `Peak ${comp.index} (${comp.twoTheta0.toFixed(2)}°)`,
          points: txPts(comp.curve),
          color: DECONV_SUBPEAK_COLORS[idx % DECONV_SUBPEAK_COLORS.length],
          type: 'line',
          strokeWidth: 1.4,
          dashed: true,
          opacity: 0.9,
          includeInAutoScale: false,
        });
      });

      out.push({
        id: 'deconv-composite',
        label: `Composite (${deconvPeakCount}-Peak Fit)`,
        points: txPts(deconvolution.compositeCurve),
        color: '#C81E1E',
        type: 'line',
        strokeWidth: 2,
        showInLegend: false,
        includeInAutoScale: false,
      });

      if (!showFitResidualSubAxis && !isSplitDxrd && deconvolution.residualCurve.length > 0) {
        out.push({
          id: 'deconv-residual',
          label: 'Residual (I_obs − I_fit)',
          points: txPts(deconvolution.residualCurve),
          color: '#575753',
          type: 'line',
          strokeWidth: 1.1,
          opacity: 0.85,
          includeInAutoScale: false,
        });
      }
    } else if (peakAnalysis.valid && peakAnalysis.fittedCurve.length > 0) {
      out.push({
        id: 'peak-baseline',
        label: 'Local Baseline',
        points: txPts(peakAnalysis.baselineCurve),
        color: '#8A8A84',
        type: 'line',
        strokeWidth: 1.1,
        dashed: true,
        showInLegend: false,
        includeInAutoScale: false,
      });
      const profileLabel =
        profileModel === 'gaussian'
          ? 'Gaussian'
          : profileModel === 'lorentzian'
          ? 'Lorentzian'
          : profileModel === 'split-pseudo-voigt'
          ? `Split P-Voigt (η=${eta.toFixed(2)})`
          : `P-Voigt (η=${eta.toFixed(2)})`;
      out.push({
        id: 'peak-fit',
        label: `${profileLabel} Fit`,
        points: txPts(peakAnalysis.fittedCurve),
        color: '#C81E1E',
        type: 'line',
        strokeWidth: 2,
        showInLegend: false,
        includeInAutoScale: false,
      });
    }
    return out;
  }, [
    showPeakFitOverlay,
    deconvPeakCount,
    deconvolution,
    peakAnalysis,
    profileModel,
    eta,
    showFitResidualSubAxis,
    isSplitDxrd,
    txPts,
  ]);

  // Build SVG plot series for primary (or upper split) pane
  const plotSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [];

    if (isSplitDxrd) {
      // Upper pane of Split Stack: Raw Catalyst I_cat + Scaled Support k·I_sup
      if (derivedSub.originalPoints.length > 0) {
        list.push({
          id: 'dxrd-upper-original',
          label: `${primarySlot.label} (I_cat)`,
          points: txPts(derivedSub.originalPoints),
          color: '#1E3A5F',
          type: 'line',
          strokeWidth: 1.65,
        });
      }
      if (derivedSub.scaledSupportPoints.length > 0) {
        list.push({
          id: 'dxrd-upper-support',
          label: `Support (k=${formatFixed(derivedSub.scale, 2)})`,
          points: txPts(derivedSub.scaledSupportPoints),
          color: '#B45309',
          type: 'line',
          strokeWidth: 1.4,
          dashed: true,
          opacity: 0.85,
        });
      }
      if (refStickSeries) list.push(refStickSeries);
      for (const cs of codStickSeriesList) list.push(cs);
      return list;
    }

    const showDxrdOverlays = derivedSub.active && derivedSub.ready && supportSub.showOverlay;

    if (showDxrdOverlays && derivedSub.originalPoints.length > 0) {
      list.push({
        id: 'dxrd-original',
        label: `${primarySlot.label} (Original)`,
        points: txPts(derivedSub.originalPoints),
        color: '#A1A19A',
        type: 'line',
        strokeWidth: 1.25,
        opacity: 0.55,
      });
    }

    if (showDxrdOverlays && derivedSub.scaledSupportPoints.length > 0) {
      list.push({
        id: 'dxrd-support',
        label: `Support (k=${formatFixed(derivedSub.scale, 2)})`,
        points: txPts(derivedSub.scaledSupportPoints),
        color: '#B45309',
        type: 'line',
        strokeWidth: 1.3,
        dashed: true,
        opacity: 0.7,
      });
    }

    // Optional pre-baseline raw trace + fitted baseline overlay (SNIP / Anchor Spline / Piecewise)
    if (
      showFittedBaseline &&
      baselineMode !== 'none' &&
      !(derivedSub.active && derivedSub.ready) &&
      preBaselinePrimaryPts.length > 0 &&
      fittedBaselinePoints.length > 0
    ) {
      list.push({
        id: 'xrd-pre-baseline',
        label: `${primarySlot.label} (Pre-Baseline)`,
        points: txPts(preBaselinePrimaryPts),
        color: '#A1A19A',
        type: 'line',
        strokeWidth: 1.15,
        opacity: 0.62,
      });
      const baseLabel =
        baselineMode === 'snip'
          ? `SNIP Baseline (m=${snipWindow})`
          : baselineMode === 'anchor-spline'
          ? `Spline Baseline (${splineAnchors} pts)`
          : 'Piecewise Baseline';
      list.push({
        id: 'xrd-fitted-baseline',
        label: baseLabel,
        points: txPts(fittedBaselinePoints),
        color: '#B45309',
        type: 'line',
        strokeWidth: 1.5,
        dashed: true,
        opacity: 0.9,
      });
    }

    processedSlots.forEach((item, idx) => {
      if (!item.visible) return;
      const isActiveDxrdPrimary = idx === 0 && derivedSub.active && derivedSub.ready;
      const palStroke = getPaletteStroke(figureStyle.palette, idx);
      const traceColor =
        figureStyle.palette === 'archival'
          ? item.slot.color || SERIES_COLORS[idx % SERIES_COLORS.length]
          : palStroke.color;
      const isDefaultWbStroke =
        figureStyle.preset === 'workbench' && Math.abs(figureStyle.strokeWidth - 1.7) < 0.01;
      const strokeW = isDefaultWbStroke
        ? idx === 0
          ? 1.7
          : 1.4
        : idx === 0
          ? figureStyle.strokeWidth
          : Math.max(0.8, Number((figureStyle.strokeWidth * 0.88).toFixed(2)));

      let baselineY: number | undefined;
      if (figureStyle.waterfallAreaFill && yScaleMode !== 'log' && item.displayPts.length > 0) {
        let minVal = Infinity;
        for (const p of item.displayPts) {
          if (Number.isFinite(p.y) && p.y < minVal) minVal = p.y;
        }
        if (Number.isFinite(minVal)) baselineY = minVal;
      }

      list.push({
        id: item.slot.id,
        label:
          idx === 0
            ? isActiveDxrdPrimary
              ? `${item.slot.label} (d-XRD)`
              : item.slot.label
            : `${item.slot.label}${verticalOffset > 0 ? ` (+${verticalOffset * idx}%)` : ''}`,
        rightMarginLabel: showWaterfallLabels ? item.slot.label : undefined,
        points: txPts(item.displayPts),
        color: traceColor,
        dashArray: palStroke.dashArray,
        type: 'line',
        strokeWidth: strokeW,
        baselineY,
        areaFillOpacity: figureStyle.waterfallAreaFill ? 0.12 : undefined,
        negativeFill:
          isActiveDxrdPrimary && !supportSub.clampNegative && yScaleMode !== 'log'
            ? 'rgba(200, 30, 30, 0.14)'
            : undefined,
      });
    });

    if (showAmorphousHalo && crystallinity.valid && crystallinity.amorphousBaseline.length > 0) {
      list.push({
        id: 'amorphous-halo',
        label: 'Amorphous Halo Baseline',
        points: txPts(crystallinity.amorphousBaseline),
        color: '#6D28D9',
        type: 'line',
        strokeWidth: 1.25,
        dashed: true,
        opacity: 0.8,
        includeInAutoScale: false,
      });
    }

    for (const fs of fitAndDeconvSeries) {
      list.push(fs);
    }

    if (refStickSeries) {
      list.push(refStickSeries);
    }

    for (const cs of codStickSeriesList) {
      list.push(cs);
    }

    return list;
  }, [
    isSplitDxrd,
    processedSlots,
    primarySlot.label,
    derivedSub,
    supportSub.showOverlay,
    supportSub.clampNegative,
    showFittedBaseline,
    baselineMode,
    snipWindow,
    splineAnchors,
    preBaselinePrimaryPts,
    fittedBaselinePoints,
    verticalOffset,
    showWaterfallLabels,
    yScaleMode,
    showAmorphousHalo,
    crystallinity,
    fitAndDeconvSeries,
    refStickSeries,
    codStickSeriesList,
    txPts,
    figureStyle.palette,
    figureStyle.preset,
    figureStyle.strokeWidth,
    figureStyle.waterfallAreaFill,
  ]);

  // Synchronized Lower Pane for d-XRD Split Stack
  const splitLowerPane = useMemo<PlotSplitLowerPane | undefined>(() => {
    if (!isSplitDxrd || derivedSub.diffPoints.length === 0) return undefined;
    const diffSeries: PlotSeries[] = [
      {
        id: 'dxrd-split-diff',
        label: `${primarySlot.label} (I_diff)`,
        points: txPts(derivedSub.diffPoints),
        color: '#1E3A5F',
        type: 'line',
        strokeWidth: 1.7,
        negativeFill:
          !supportSub.clampNegative && yScaleMode !== 'log'
            ? 'rgba(200, 30, 30, 0.14)'
            : undefined,
      },
      ...fitAndDeconvSeries,
    ];
    return {
      title: `Difference Pattern (I_diff = I_cat − ${formatFixed(derivedSub.scale, 2)}·I_sup${
        derivedSub.fitLinearDrift ? ' − drift' : ''
      })`,
      yLabel: 'I_diff',
      yScale: yScaleMode,
      series: diffSeries,
      guideLines: [{ axis: 'y', value: 0, color: '#8A8A84', dashed: true }],
    };
  }, [
    isSplitDxrd,
    derivedSub,
    primarySlot.label,
    supportSub.clampNegative,
    yScaleMode,
    fitAndDeconvSeries,
    txPts,
  ]);

  // Residual sub-axis series when toggled in Peak Fit (only when fit overlay is visible and not in Split Stack)
  const residualSubAxisSeries = useMemo(() => {
    if (!showPeakFitOverlay || !showFitResidualSubAxis || isSplitDxrd) return undefined;
    const rawRes =
      deconvPeakCount > 1 && deconvolution?.valid
        ? deconvolution.residualCurve
        : peakAnalysis.valid
        ? peakAnalysis.residualCurve
        : [];
    if (rawRes.length < 2) return undefined;
    return {
      points: txPts(rawRes),
      label: 'Residual (I_obs − I_fit)',
      color: '#575753',
    };
  }, [
    showPeakFitOverlay,
    showFitResidualSubAxis,
    isSplitDxrd,
    deconvPeakCount,
    deconvolution,
    peakAnalysis,
    txPts,
  ]);

  // Provide negative Y headroom when rendering multi-peak residual trace or honest un-clamped d-XRD residuals
  const primaryYDomain = useMemo<[number, number] | undefined>(() => {
    if (yScaleMode === 'log' || isSplitDxrd) return undefined;
    const hasDeconvRes =
      showPeakFitOverlay &&
      deconvPeakCount > 1 &&
      Boolean(deconvolution?.valid) &&
      !showFitResidualSubAxis;
    const hasDxrdNeg = derivedSub.active && derivedSub.ready && derivedSub.hasNegativeResiduals;
    if ((!hasDeconvRes && !hasDxrdNeg) || primaryPts.length === 0) {
      return undefined;
    }
    let maxY = 0;
    let minY = 0;
    for (const slot of processedSlots) {
      if (!slot.visible) continue;
      for (const p of slot.displayPts) {
        if (Number.isFinite(p.y)) {
          if (p.y > maxY) maxY = p.y;
          if (p.y < minY) minY = p.y;
        }
      }
    }
    if (derivedSub.active && derivedSub.ready && supportSub.showOverlay) {
      for (const p of derivedSub.originalPoints) {
        if (Number.isFinite(p.y) && p.y > maxY) maxY = p.y;
      }
      for (const p of derivedSub.scaledSupportPoints) {
        if (Number.isFinite(p.y) && p.y > maxY) maxY = p.y;
      }
    }
    if (hasDeconvRes && deconvolution) {
      for (const r of deconvolution.residualCurve) {
        if (Number.isFinite(r.y) && r.y < minY) minY = r.y;
      }
    }
    const lowerFloor = Math.min(-maxY * 0.07, minY * 1.18);
    return [lowerFloor, Math.max(1e-6, maxY) * 1.12];
  }, [
    yScaleMode,
    isSplitDxrd,
    deconvPeakCount,
    deconvolution,
    showFitResidualSubAxis,
    derivedSub,
    supportSub.showOverlay,
    primaryPts,
    processedSlots,
  ]);

  const handleAddCodPhase = (phase: Omit<LoadedReferencePhase, 'color'>) => {
    setLoadedRefPhases((prev) => {
      if (prev.length >= 3) return prev;
      const usedColors = new Set(prev.map((p) => p.color));
      const color =
        REFERENCE_PHASE_COLORS.find((c) => !usedColors.has(c)) ??
        REFERENCE_PHASE_COLORS[prev.length % REFERENCE_PHASE_COLORS.length];
      return [
        ...prev,
        {
          ...phase,
          color,
          latticeShiftPct: 0,
          symbol: phase.symbol ?? pickDefaultPhaseSymbol(prev.length),
        },
      ];
    });
  };

  const handleToggleCodPhase = (id: string) => {
    setLoadedRefPhases((prev) =>
      prev.map((p) => (p.id === id ? { ...p, visible: !p.visible } : p))
    );
  };

  const handleUpdateCodPhaseScale = (id: string, scale: number) => {
    setLoadedRefPhases((prev) =>
      prev.map((p) => (p.id === id ? { ...p, scale } : p))
    );
  };

  const handleUpdateCodPhaseShift = (id: string, latticeShiftPct: number) => {
    setLoadedRefPhases((prev) =>
      prev.map((p) => (p.id === id ? { ...p, latticeShiftPct } : p))
    );
  };

  const handleUpdateCodPhaseSymbol = (id: string, symbol: PhaseSymbol) => {
    setLoadedRefPhases((prev) =>
      prev.map((p) => (p.id === id ? { ...p, symbol } : p))
    );
  };

  const handleRemoveCodPhase = (id: string) => {
    setLoadedRefPhases((prev) => prev.filter((p) => p.id !== id));
  };

  const handleIndexWhWithPhase = (phaseId: string): { matched: number; total: number } => {
    const found = projectedCodPhases.find((item) => item.phase.id === phaseId);
    if (!found) return { matched: 0, total: 0 };

    const sticks = found.projected.filter((s) => s.intensity >= 1);
    const findBestStick = (twoTheta: number): string | null => {
      let bestHkl: string | null = null;
      let bestDiff = 0.300001;
      let bestInt = -1;
      for (const st of sticks) {
        const diff = Math.abs(st.twoTheta - twoTheta);
        if (diff <= 0.3) {
          if (diff < bestDiff - 0.02 || (Math.abs(diff - bestDiff) <= 0.02 && st.intensity > bestInt)) {
            bestDiff = diff;
            bestInt = st.intensity;
            bestHkl = st.hkl;
          }
        }
      }
      return bestHkl;
    };

    const inferredSys = inferCrystalSystemFromSpaceGroup(found.phase.spaceGroup);
    if (inferredSys) {
      setCrystalSystem(inferredSys);
    }

    let baseEntries = whPeaks;
    if (baseEntries.length === 0 && detectedPeaks.length > 0) {
      const built: WhPeakEntry[] = [];
      detectedPeaks.forEach((pk, idx) => {
        if (!pk.analysis.valid || pk.analysis.fwhmCorr === null) return;
        const entry = createWhPeakEntry(
          `wh-auto-${idx}-${pk.analysis.twoTheta0.toFixed(2)}`,
          `Peak ${idx + 1}`,
          pk.analysis
        );
        if (entry) built.push(entry);
      });
      baseEntries = built;
    }

    if (baseEntries.length === 0) return { matched: 0, total: 0 };

    let matched = 0;
    const updated = baseEntries.map((pk, idx) => {
      const hklStr = findBestStick(pk.twoTheta0);
      const parsed = parseHklString(hklStr);
      if (parsed) {
        matched++;
        return {
          ...pk,
          label: `(${parsed.h}${parsed.k}${parsed.l})`,
          h: parsed.h,
          k: parsed.k,
          l: parsed.l,
        };
      }
      return {
        ...pk,
        label: `Peak ${idx + 1}`,
        h: null,
        k: null,
        l: null,
      };
    });

    setWhPeaks(updated);
    return { matched, total: updated.length };
  };

  const handleSelectPrimaryPreset = (presetId: string) => {
    const preset = XRD_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDatasets((prev) => [
      {
        id: 'slot-1',
        label: preset.shortName,
        presetId: preset.id,
        uploaded: null,
        points: preset.points,
        visible: true,
        color: SERIES_COLORS[0],
      },
      ...prev.slice(1),
    ]);
    const cuLambda = RADIATION_WAVELENGTHS.Cu.lambdaAngstrom;
    const minConv =
      convertTwoThetaWavelength(preset.defaultPeakWindow[0], cuLambda, activeLambda) ??
      preset.defaultPeakWindow[0];
    const maxConv =
      convertTwoThetaWavelength(preset.defaultPeakWindow[1], cuLambda, activeLambda) ??
      preset.defaultPeakWindow[1];
    setPeakMin(Number(minConv.toFixed(2)));
    setPeakMax(Number(maxConv.toFixed(2)));
    setWhPeaks([]);
    setRatioPeakAId(null);
    setRatioPeakBId(null);
    setCrystalSystem(defaultCrystalSystemForPreset(preset.id));
  };

  const handleUploadPrimary = (uploaded: UploadedDataset) => {
    setDatasets((prev) => [
      {
        id: 'slot-1',
        label: uploaded.fileName.replace(/\.[^.]+$/, ''),
        presetId: null,
        uploaded,
        points: uploaded.points,
        visible: true,
        color: SERIES_COLORS[0],
      },
      ...prev.slice(1),
    ]);
    if (uploaded.points.length > 5) {
      const sorted = [...uploaded.points].sort((a, b) => a.x - b.x);
      let maxPt = sorted[0];
      for (const p of sorted) {
        if (p.y > maxPt.y) maxPt = p;
      }
      setPeakMin(Number(Math.max(sorted[0].x, maxPt.x - 1.8).toFixed(2)));
      setPeakMax(Number(Math.min(sorted[sorted.length - 1].x, maxPt.x + 1.8).toFixed(2)));
    }
    setWhPeaks([]);
    setRatioPeakAId(null);
    setRatioPeakBId(null);
  };

  const handleAddComparisonPreset = (presetId: string) => {
    if (datasets.length >= MAX_COMPARISON_DATASETS) return;
    const preset = XRD_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const nextColor = SERIES_COLORS[datasets.length % SERIES_COLORS.length];
    setDatasets((prev) => [
      ...prev,
      {
        id: `slot-${Date.now()}-${prev.length}`,
        label: preset.shortName,
        presetId: preset.id,
        uploaded: null,
        points: preset.points,
        visible: true,
        color: nextColor,
        normMode: 'raw',
      },
    ]);
    if (verticalOffset === 0) {
      setXrdState((p) => ({ ...p, verticalOffset: 45, compareDisplayMode: 'waterfall' }));
    }
  };

  const handleUploadComparison = (uploaded: UploadedDataset) => {
    if (datasets.length >= MAX_COMPARISON_DATASETS) return;
    const nextColor = SERIES_COLORS[datasets.length % SERIES_COLORS.length];
    setDatasets((prev) => [
      ...prev,
      {
        id: `slot-${Date.now()}-${prev.length}`,
        label: uploaded.fileName.replace(/\.[^.]+$/, ''),
        presetId: null,
        uploaded,
        points: uploaded.points,
        visible: true,
        color: nextColor,
        normMode: 'raw',
      },
    ]);
    if (verticalOffset === 0) {
      setXrdState((p) => ({ ...p, verticalOffset: 45, compareDisplayMode: 'waterfall' }));
    }
  };

  const handleRemoveComparison = (id: string) => {
    setDatasets((prev) => prev.filter((d) => d.id !== id));
  };

  const handleToggleDatasetVisible = (id: string) => {
    setDatasets((prev) =>
      prev.map((d, idx) => (idx === 0 || d.id !== id ? d : { ...d, visible: d.visible === false }))
    );
  };

  const handleUpdateDatasetLabel = (id: string, label: string) => {
    setDatasets((prev) => prev.map((d) => (d.id === id ? { ...d, label } : d)));
  };

  const handleToggleDatasetNorm = (id: string) => {
    setDatasets((prev) =>
      prev.map((d, idx) =>
        idx === 0 || d.id !== id
          ? d
          : { ...d, normMode: d.normMode === 'max100' ? 'raw' : 'max100' }
      )
    );
  };

  const handleAddWhPeak = () => {
    if (!peakAnalysis.valid || peakAnalysis.fwhmCorr === null) return;
    const matchedHkl = matchNearestHkl(peakAnalysis.twoTheta0, 0.3);
    const label = matchedHkl ?? `Peak ${whPeaks.length + 1}`;
    const parsedHkl = parseHklString(matchedHkl);
    const entry = createWhPeakEntry(
      `wh-${Date.now()}`,
      label,
      peakAnalysis,
      parsedHkl ?? undefined
    );
    if (!entry) return;
    setWhPeaks((prev) => [...prev, entry]);
  };

  const { showToast } = useToast();
  const { registerModuleDropHandler } = useFileImport();

  const handleCalibrateToStandard = (targetTwoTheta: number, standardName: string) => {
    if (!peakAnalysis.valid) {
      showToast({ message: 'Fit a valid reference peak first to auto-calibrate Δ2θ.' });
      return;
    }
    const delta = targetTwoTheta - peakAnalysis.twoTheta0;
    const nextOffset = Math.max(-2, Math.min(2, Number((zeroOffsetDeg + delta).toFixed(4))));
    setZeroOffsetDeg(nextOffset);
    setShowCalibratePopover(false);
    showToast({
      message: `Calibrated to ${standardName} (${targetTwoTheta.toFixed(3)}°): Δ2θ_cal = ${
        nextOffset >= 0 ? '+' : ''
      }${nextOffset.toFixed(3)}°`,
    });
  };

  const handleUploadSupportScan = (uploaded: UploadedDataset) => {
    const label = uploaded.fileName.replace(/\.[^.]+$/, '');
    updateSupportSub({
      enabled: true,
      sourceMode: 'scan',
      presetId: null,
      uploadedLabel: label,
      uploadedPoints: uploaded.points,
    });
    showToast({ message: `Loaded bare-support scan "${label}"` });
  };

  const handleAutoFitSupport = () => {
    if (!derivedSub.ready || derivedSub.preparedSupportPoints.length < 2) return;
    const fit = autoFitSupportSubtraction(
      derivedSub.originalPoints,
      derivedSub.preparedSupportPoints,
      {
        preNormMode: supportSub.preNormMode ?? 'none',
        alignmentModel: supportSub.alignmentModel ?? 'rigid',
        fitLinearDrift: Boolean(supportSub.fitLinearDrift),
        widthBlurSigma: supportSub.widthBlurSigma ?? 0,
        anchorWindow: supportSub.useAnchorWindow
          ? [supportSub.anchorMin, supportSub.anchorMax]
          : null,
        rangeWindow: supportSub.rangeOnlyEnabled
          ? [supportSub.subRangeMin, supportSub.subRangeMax]
          : null,
        exclusionZones: supportSub.exclusionZones ?? [],
        clampNegative: supportSub.clampNegative,
      }
    );
    const nextScale = Math.max(0, Math.min(2, Number(fit.scale.toFixed(3))));
    const nextShift = Math.max(-0.5, Math.min(0.5, Number(fit.shift.toFixed(3))));
    updateSupportSub({
      scale: nextScale,
      shiftDeg: nextShift,
      displacementS: Number(fit.displacementS.toFixed(4)),
      strainEps: Number(fit.strainEps.toFixed(5)),
      driftB0: Number(fit.driftB0.toFixed(4)),
      driftB1: Number(fit.driftB1.toFixed(5)),
    });
    showToast({
      message: `Auto-fit d-XRD: k = ${formatFixed(nextScale, 3)}, Δ2θ = ${formatFixed(nextShift, 3)}°${
        supportSub.alignmentModel === 'displacement-strain'
          ? `, s = ${fit.displacementS.toFixed(3)}°`
          : ''
      }`,
    });
  };

  const handleAddExclusionZone = (zone?: SupportExclusionZone) => {
    updateSupportSub((prev) => {
      const existing = prev.exclusionZones ?? [];
      if (existing.length >= 3) return prev;
      const newZone: SupportExclusionZone = zone ?? {
        id: `zone-${Date.now()}`,
        label: `Mask ${existing.length + 1}`,
        min: Math.max(dataBounds.minX, Number((peakMin - 1).toFixed(1))),
        max: Math.min(dataBounds.maxX, Number((peakMax + 1).toFixed(1))),
      };
      // Avoid duplicate metal preset if already present
      if (zone && existing.some((z) => Math.abs(z.min - zone.min) < 0.2 && Math.abs(z.max - zone.max) < 0.2)) {
        return prev;
      }
      return { ...prev, exclusionZones: [...existing, { ...newZone, id: `zone-${Date.now()}-${existing.length}` }] };
    });
  };

  const handleUpdateExclusionZone = (id: string, field: 'min' | 'max', value: number) => {
    updateSupportSub((prev) => ({
      ...prev,
      exclusionZones: (prev.exclusionZones ?? []).map((z) =>
        z.id === id ? { ...z, [field]: value } : z
      ),
    }));
  };

  const handleRemoveExclusionZone = (id: string) => {
    updateSupportSub((prev) => ({
      ...prev,
      exclusionZones: (prev.exclusionZones ?? []).filter((z) => z.id !== id),
    }));
  };

  const handleUploadPrimaryRef = React.useRef(handleUploadPrimary);
  handleUploadPrimaryRef.current = handleUploadPrimary;

  useEffect(() => {
    return registerModuleDropHandler({
      moduleId: 'xrd',
      label: 'XRD',
      xLabelHint: '2θ (°)',
      yLabelHint: 'Intensity',
      onTabularData: (points, fileName) => {
        handleUploadPrimaryRef.current({
          fileName,
          table: {
            headers: ['2θ (°)', 'Intensity'],
            rows: points.map((p) => [p.x, p.y]),
            columnCount: 2,
            delimiterLabel: 'Dropped File',
            skippedHeaderLines: 0,
          },
          xCol: 0,
          yCol: 1,
          points,
        });
      },
    });
  }, [registerModuleDropHandler]);

  const handleSendAllDetectedToWh = () => {
    const entries: WhPeakEntry[] = [];
    detectedPeaks.forEach((pk, idx) => {
      if (!pk.analysis.valid || pk.analysis.fwhmCorr === null) return;
      const matchedHkl = matchNearestHkl(pk.analysis.twoTheta0, 0.3);
      const label = matchedHkl ?? `Peak ${idx + 1}`;
      const parsedHkl = parseHklString(matchedHkl);
      const entry = createWhPeakEntry(
        `wh-auto-${idx}-${pk.analysis.twoTheta0.toFixed(2)}`,
        label,
        pk.analysis,
        parsedHkl ?? undefined
      );
      if (entry) entries.push(entry);
    });
    if (entries.length > 0) {
      setWhPeaks(entries);
      showToast({
        message: `Sent ${entries.length} reflection${entries.length === 1 ? '' : 's'} to Williamson-Hall`,
        actionLabel: 'View W-H →',
        onAction: () => setDockTab('wh'),
      });
    }
  };

  const handleUpdateWhPeakHkl = (id: string, axis: 'h' | 'k' | 'l', raw: string) => {
    const trimmed = raw.trim();
    const parsed = trimmed === '' || trimmed === '-' ? null : Number(trimmed);
    if (parsed !== null && !Number.isInteger(parsed)) return;
    setWhPeaks((prev) =>
      prev.map((pk) => {
        if (pk.id !== id) return pk;
        const next = { ...pk, [axis]: parsed };
        if (next.h !== null && next.k !== null && next.l !== null) {
          next.label = `(${next.h}${next.k}${next.l})`;
        }
        return next;
      })
    );
  };

  const handleCopyDeconvCsv = () => {
    if (!deconvolution?.valid) return;
    const headers = ['Peak', 'two_theta_deg', 'd_A', 'height', 'fwhm_deg', 'beta_int_deg', 'area', 'area_pct', 'D_nm'];
    const rows = deconvolution.components.map((c) => [
      `Peak ${c.index}`,
      c.twoTheta0.toFixed(4),
      c.dSpacing.toFixed(5),
      c.amplitude.toFixed(2),
      c.fwhmObs.toFixed(4),
      c.integralBreadthDeg.toFixed(4),
      c.area.toFixed(2),
      c.areaPct.toFixed(2),
      c.scherrerSizeNm !== null ? c.scherrerSizeNm.toFixed(2) : '',
    ]);
    const csvText = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(csvText).catch(() => {});
    }
    setDeconvCopied(true);
    setTimeout(() => setDeconvCopied(false), 1800);
    showToast({ message: 'Copied deconvolution table CSV to clipboard' });
  };

  const handleExportDeconvCsv = () => {
    if (!deconvolution?.valid) return;
    const lines: string[] = [
      '# Module: XRD Multi-Peak Deconvolution',
      `# Dataset: ${primarySlot.label}`,
      `# Profile Model: ${profileModel}`,
      `# Fit Window (deg): ${peakMin.toFixed(2)} - ${peakMax.toFixed(2)}`,
      `# R^2: ${deconvolution.fitRSquared.toFixed(5)}`,
      `# R_wp (%): ${deconvolution.rWpPct.toFixed(2)}`,
      'peak,two_theta_deg,d_A,height,fwhm_deg,beta_int_deg,area,area_pct,scherrer_D_nm',
      ...deconvolution.components.map((c) =>
        [
          `Peak ${c.index}`,
          c.twoTheta0.toFixed(4),
          c.dSpacing.toFixed(5),
          c.amplitude.toFixed(2),
          c.fwhmObs.toFixed(4),
          c.integralBreadthDeg.toFixed(4),
          c.area.toFixed(2),
          c.areaPct.toFixed(2),
          c.scherrerSizeNm !== null ? c.scherrerSizeNm.toFixed(2) : '',
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `phaselab_xrd_${sanitizeFilename(primarySlot.label)}_deconvolution.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const kpiItems: KpiItem[] = [
    {
      label: 'Peak Center (2θ₀)',
      value: display.twoTheta0,
      unit: '°',
      detail:
        deconvPeakCount > 1 && deconvolution?.valid
          ? `R² ${display.deconvR2} · R_wp ${display.fitRWp}%`
          : peakAnalysis.valid
          ? `R² ${display.fitR2} · R_wp ${display.fitRWp}%`
          : undefined,
      tone: 'accent',
    },
    {
      label: 'd-Spacing',
      value: display.dSpacing,
      unit: 'Å',
      detail: `λ = ${formatFixed(activeLambda, 4)} Å`,
    },
    {
      label: 'Fit FWHM (β_obs)',
      value: display.fwhmObs,
      unit: '°',
      detail:
        peakAnalysis.fwhmCorr !== null
          ? `β_c ${display.fwhmCorr}° · β_int ${display.integralBreadth}°`
          : `β_int ${display.integralBreadth}°`,
    },
    {
      label: 'Scherrer Size (D)',
      value: display.scherrerSize,
      unit: 'nm',
      detail: `K=${formatFixed(shapeFactorK, 2)} · ${
        scherrerBroadeningInput === 'integral-breadth' ? 'β_int' : 'FWHM'
      } · ${corrMode === 'gaussian' ? 'Gauss' : 'Lin'}`,
      tone: peakAnalysis.scherrerSizeNm !== null ? 'good' : 'warn',
    },
    {
      label: 'Crystallinity Index',
      value: display.crystallinityIndex,
      unit: '%',
      detail: 'A_cryst / A_total',
      tone: crystallinity.ciPct >= 65 ? 'good' : 'default',
    },
  ];

  const csvExport = useMemo(() => {
    const isDxrd = derivedSub.active && derivedSub.ready;
    const metadata: Array<[string, string]> = [
      ['Module', 'XRD Powder Diffraction'],
      ['Primary Pattern', primarySlot.label],
      ['Active Wavelength', `${activeRadLabel}`],
      ['Display X-Axis', xAxisMode],
      ['Display Y-Scale', yScaleMode],
      ['Crop Range (2theta deg)', cropEnabled ? `${cropMin.toFixed(2)} - ${cropMax.toFixed(2)}` : 'Full Range'],
      ['Zero-Offset Calibration (deg)', `${zeroOffsetDeg.toFixed(4)}`],
      ['Savitzky-Golay Smoothing', sgWindow === 0 ? 'None' : `${sgWindow}-pt quadratic`],
      ['Rachinger K-alpha2 Stripping', stripKAlpha2 ? 'Enabled' : 'Disabled'],
      ['Baseline Subtraction', baselineMode],
      ['Intensity Normalization', effectiveNormMode],
      ...(isDxrd
        ? ([
            [
              'Support Subtraction (d-XRD)',
              derivedSub.isExploratoryCif
                ? `Active — Simulated CIF (Exploratory): ${derivedSub.sourceLabel}`
                : `Active — Bare Support Scan: ${derivedSub.sourceLabel}`,
            ],
            ['Support Pre-Normalization', derivedSub.preNormMode],
            ['Support Alignment Model', derivedSub.alignmentModel],
            ['Support Scale Factor (k)', derivedSub.scale.toFixed(4)],
            ['Support 2theta Shift (deg)', derivedSub.shiftDeg.toFixed(4)],
            ['Clamp Negative Values', supportSub.clampNegative ? 'Yes' : 'No'],
          ] as Array<[string, string]>)
        : []),
      ['Crystallinity Index (%)', crystallinity.valid ? crystallinity.ciPct.toFixed(2) : 'N/A'],
      ['Peak Window (2theta deg)', `${peakMin.toFixed(2)} - ${peakMax.toFixed(2)}`],
      ['Peak Profile Model', profileModel],
      ['Peak Center 2theta_0 (deg)', peakAnalysis.valid ? peakAnalysis.twoTheta0.toFixed(4) : 'N/A'],
      ['d-Spacing (A)', peakAnalysis.valid ? peakAnalysis.dSpacing.toFixed(5) : 'N/A'],
      ['FWHM Observed (deg)', peakAnalysis.valid ? peakAnalysis.fwhmObs.toFixed(4) : 'N/A'],
      ['Integral Breadth beta_int (deg)', peakAnalysis.valid ? peakAnalysis.integralBreadthDeg.toFixed(4) : 'N/A'],
      ['FWHM Corrected (deg)', peakAnalysis.fwhmCorr !== null ? peakAnalysis.fwhmCorr.toFixed(4) : 'N/A'],
      [
        'Scherrer Crystallite Size D (nm)',
        peakAnalysis.scherrerSizeNm !== null ? peakAnalysis.scherrerSizeNm.toFixed(2) : 'N/A',
      ],
      ['Profile Fit R^2', peakAnalysis.valid ? peakAnalysis.fitRSquared.toFixed(5) : 'N/A'],
      ['Profile Fit R_wp (%)', peakAnalysis.valid ? peakAnalysis.rWpPct.toFixed(2) : 'N/A'],
    ];

    if (isDxrd) {
      return {
        filename: `phaselab_xrd_${sanitizeFilename(primarySlot.label)}_dxrd.csv`,
        metadata,
        headers: ['two_theta_deg', 'I_cat', 'k_I_sup', 'I_diff'],
        rows: derivedSub.diffPoints.map((pt, i) => [
          pt.x.toFixed(4),
          (derivedSub.originalPoints[i]?.y ?? 0).toFixed(4),
          (derivedSub.scaledSupportPoints[i]?.y ?? 0).toFixed(4),
          pt.y.toFixed(4),
        ]),
      };
    }

    return {
      filename: `phaselab_xrd_${sanitizeFilename(primarySlot.label)}.csv`,
      metadata,
      headers: ['two_theta_deg', 'intensity_processed'],
      rows: primaryPts.map((p) => [p.x.toFixed(4), p.y.toFixed(4)]),
    };
  }, [
    primarySlot.label,
    activeRadLabel,
    xAxisMode,
    yScaleMode,
    cropEnabled,
    cropMin,
    cropMax,
    zeroOffsetDeg,
    sgWindow,
    stripKAlpha2,
    baselineMode,
    effectiveNormMode,
    derivedSub,
    supportSub.clampNegative,
    crystallinity,
    peakMin,
    peakMax,
    profileModel,
    peakAnalysis,
    primaryPts,
  ]);

  const whPlotSeries: PlotSeries[] = useMemo(() => {
    const s: PlotSeries[] = [
      {
        id: 'wh-pts',
        label: 'Added Reflections',
        points: whPeaks.map((p) => ({ x: p.xWH, y: p.yWH })),
        color: '#1E3A5F',
        type: 'scatter',
        markerRadius: 4,
      },
    ];
    if (whResult.valid && whResult.linePoints.length === 2) {
      s.push({
        id: 'wh-fit',
        label: 'W-H Linear Fit',
        points: whResult.linePoints,
        color: '#C81E1E',
        type: 'line',
        strokeWidth: 1.75,
        dashed: true,
      });
    }
    return s;
  }, [whPeaks, whResult]);

  const handleSendAllWhRef = React.useRef(handleSendAllDetectedToWh);
  handleSendAllWhRef.current = handleSendAllDetectedToWh;

  useEffect(() => {
    const onSendAllWh = () => {
      handleSendAllWhRef.current();
    };
    window.addEventListener('phaselab:send-all-wh', onSendAllWh);
    return () => window.removeEventListener('phaselab:send-all-wh', onSendAllWh);
  }, []);

  const xrdCautions = useMemo(
    () => getXrdScientificCautions(modules.xrd, derived.xrd),
    [modules.xrd, derived.xrd],
  );
  const activeFitR2 =
    deconvPeakCount > 1 && deconvolution?.valid
      ? deconvolution.fitRSquared
      : peakAnalysis.valid
        ? peakAnalysis.fitRSquared
        : null;

  const libraryBadgeCount = loadedRefPhases.length + Math.max(0, datasets.length - 1);

  const analyzeInspector = (
    <>
      <InspectorAccordion
        title="Radiation & Preprocessing"
        defaultOpen
        open={radPrepOpen}
        onOpenChange={setRadPrepOpen}
      >
        <div className="space-y-2">
          <div>
            <span className="block text-[11px] text-[#575753] mb-1">Source Wavelength (λ₁)</span>
            <SegmentedControl
              ariaLabel="Source radiation wavelength"
              value={sourceRad}
              onChange={setSourceRad}
              options={[
                { value: 'Cu', label: 'Cu Kα' },
                { value: 'Co', label: 'Co Kα' },
                { value: 'Mo', label: 'Mo Kα' },
              ]}
            />
          </div>

          <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[#141413] cursor-pointer">
            <span>Convert 2θ via Bragg&apos;s Law</span>
            <input
              type="checkbox"
              checked={convertWavelength}
              onChange={(e) => setConvertWavelength(e.target.checked)}
              className="w-3.5 h-3.5"
            />
          </label>

          {convertWavelength && (
            <div>
              <span className="block text-[11px] text-[#575753] mb-1">
                Target Display Wavelength (λ₂)
              </span>
              <SegmentedControl
                ariaLabel="Target display wavelength"
                value={targetRad}
                onChange={setTargetRad}
                options={[
                  { value: 'Cu', label: 'Cu Kα' },
                  { value: 'Co', label: 'Co Kα' },
                  { value: 'Mo', label: 'Mo Kα' },
                ]}
              />
            </div>
          )}

          {/* Active 2θ Crop Range */}
          <div className="space-y-1.5">
            <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[#141413] cursor-pointer">
              <span>Active 2θ Crop Range</span>
              <input
                type="checkbox"
                data-testid="xrd-crop-toggle"
                checked={cropEnabled}
                onChange={(e) => setCropEnabled(e.target.checked)}
                className="w-3.5 h-3.5"
              />
            </label>
            {cropEnabled && (
              <div className="space-y-1.5 pl-2 border-l border-[var(--border-hairline)]">
                <RangeControl
                  label="Crop Window"
                  unit="°"
                  minLimit={fullRawBounds.minX}
                  maxLimit={fullRawBounds.maxX}
                  minValue={cropMin}
                  maxValue={cropMax}
                  step={0.5}
                  decimals={1}
                  onChange={setCropRange}
                />
                <button
                  type="button"
                  onClick={() => {
                    setCropRange(fullRawBounds.minX, fullRawBounds.maxX);
                    setCropEnabled(false);
                  }}
                  className="inline-flex items-center gap-1 h-6 px-2 text-[11px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)]"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset Full Range</span>
                </button>
              </div>
            )}
          </div>

          {/* Zero-Offset Calibration (Δ2θ_cal) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="xrd-zero-offset" className="text-[11px] text-[#575753]">
                Zero-Offset (Δ2θ_cal)
              </label>
              <button
                type="button"
                data-testid="xrd-calibrate-btn"
                onClick={() => setShowCalibratePopover((prev) => !prev)}
                className="inline-flex items-center gap-1 h-6 px-2 text-[10.5px] font-medium text-[var(--ink-primary)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] rounded-[var(--radius-control)]"
              >
                <Crosshair className="w-3 h-3 text-[var(--ink-secondary)]" aria-hidden="true" />
                <span>Align Std</span>
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <NumberField
                id="xrd-zero-offset"
                ariaLabel="Zero-offset calibration in degrees"
                value={Number(zeroOffsetDeg.toFixed(3))}
                min={-2.0}
                max={2.0}
                step={0.005}
                unit="°"
                widthClass="flex-1"
                onChange={setZeroOffsetDeg}
              />
              {Math.abs(zeroOffsetDeg) > 1e-6 && (
                <button
                  type="button"
                  onClick={() => setZeroOffsetDeg(0)}
                  aria-label="Reset zero-offset to 0 degrees"
                  className="h-7 px-2 text-[11px] font-mono text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)]"
                >
                  0°
                </button>
              )}
            </div>

            {showCalibratePopover && (
              <div
                data-testid="xrd-calibrate-popover"
                className="p-2 bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
                    Align Fitted Peak ({display.twoTheta0}°)
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCalibratePopover(false)}
                    aria-label="Close calibration standards"
                    className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-1">
                  {XRD_CALIBRATION_STANDARDS.map((std) => {
                    const targetTt = getStandardTwoThetaForLambda(std, activeLambda);
                    if (targetTt === null) return null;
                    return (
                      <button
                        key={std.id}
                        type="button"
                        onClick={() => handleCalibrateToStandard(targetTt, std.label)}
                        className="flex items-center justify-between h-6 px-2 text-[11px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] text-[var(--ink-primary)]"
                      >
                        <span className="font-medium">{std.label}</span>
                        <span className="font-mono text-[10.5px] text-[var(--ink-secondary)] tabular-nums">
                          {targetTt.toFixed(3)}°
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1 pt-0.5">
                  <NumberField
                    ariaLabel="Custom calibration standard 2-theta in degrees"
                    value={customStdTwoTheta}
                    min={5}
                    max={140}
                    step={0.01}
                    unit="°"
                    widthClass="flex-1"
                    onChange={setCustomStdTwoTheta}
                  />
                  <button
                    type="button"
                    onClick={() => handleCalibrateToStandard(customStdTwoTheta, 'Custom Std')}
                    className="h-7 px-2 text-[11px] font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] rounded-[var(--radius-control)]"
                  >
                    Apply
                  </button>
                </div>
              </div>
            )}
          </div>

          <div>
            <span className="block text-[11px] text-[#575753] mb-1">
              Savitzky-Golay Smoothing (Quadratic)
            </span>
            <SegmentedControl
              ariaLabel="Savitzky-Golay smoothing window"
              value={String(sgWindow) as '0' | '5' | '9' | '15'}
              onChange={(v) => setSgWindow(Number(v) as SavitzkyGolayWindow)}
              options={[
                { value: '0', label: 'None' },
                { value: '5', label: '5-pt' },
                { value: '9', label: '9-pt' },
                { value: '15', label: '15-pt' },
              ]}
            />
          </div>

          <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[#141413] cursor-pointer">
            <span>Strip K-alpha2 doublet</span>
            <input
              type="checkbox"
              checked={stripKAlpha2}
              onChange={(e) => setStripKAlpha2(e.target.checked)}
              className="w-3.5 h-3.5"
            />
          </label>

          {/* Background Removal */}
          <div className="space-y-1.5">
            <label htmlFor="xrd-baseline-mode" className="block text-[11px] text-[#575753]">
              Background Removal
            </label>
            <select
              id="xrd-baseline-mode"
              data-testid="xrd-baseline-mode"
              aria-label="Background removal mode"
              value={baselineMode}
              onChange={(e) => setBaselineMode(e.target.value as XrdBaselineMode)}
              className="w-full h-7 px-2 text-xs bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
            >
              <option value="none">None</option>
              <option value="piecewise-linear">Piecewise Linear</option>
              <option value="snip">SNIP (Amorphous Halo)</option>
              <option value="anchor-spline">Anchor Spline (PCHIP)</option>
            </select>

            {baselineMode === 'snip' && (
              <NumericSlider
                id="xrd-snip-window"
                label="SNIP Window (m)"
                value={snipWindow}
                min={8}
                max={60}
                step={2}
                decimals={0}
                onChange={setSnipWindow}
              />
            )}

            {baselineMode === 'anchor-spline' && (
              <NumericSlider
                id="xrd-spline-anchors"
                label="Spline Anchors"
                value={splineAnchors}
                min={6}
                max={16}
                step={1}
                decimals={0}
                onChange={setSplineAnchors}
              />
            )}

            {baselineMode !== 'none' && (
              <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[#141413] cursor-pointer">
                <span>Show Fitted Baseline</span>
                <input
                  type="checkbox"
                  data-testid="xrd-show-baseline-toggle"
                  checked={showFittedBaseline}
                  onChange={(e) => setShowFittedBaseline(e.target.checked)}
                  className="w-3.5 h-3.5"
                />
              </label>
            )}
          </div>

          {/* Intensity Normalization */}
          <div>
            <label htmlFor="xrd-norm-mode" className="block text-[11px] text-[#575753] mb-1">
              Intensity Normalization
            </label>
            <select
              id="xrd-norm-mode"
              data-testid="xrd-norm-mode"
              aria-label="Intensity normalization mode"
              value={effectiveNormMode}
              onChange={(e) => setNormalizationMode(e.target.value as XrdNormalizationMode)}
              className="w-full h-7 px-2 text-xs bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
            >
              <option value="none">None (Raw Counts)</option>
              <option value="max100">Max = 100 (%)</option>
              <option value="minmax01">Min–Max (0–1)</option>
              <option value="area1">Total Area = 1</option>
            </select>
          </div>

          <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[#141413] cursor-pointer">
            <span>Reference (hkl) Stick Overlay</span>
            <input
              type="checkbox"
              checked={showRefSticks}
              disabled={!primaryPreset}
              onChange={(e) => setShowRefSticks(e.target.checked)}
              className="w-3.5 h-3.5"
            />
          </label>

          <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[#141413] cursor-pointer">
            <span>Show Amorphous Halo (CI)</span>
            <input
              type="checkbox"
              checked={showAmorphousHalo}
              onChange={(e) => setShowAmorphousHalo(e.target.checked)}
              className="w-3.5 h-3.5"
            />
          </label>
        </div>
      </InspectorAccordion>

      <InspectorAccordion
        title="Support Subtraction"
        storageKey="xrd_support_subtraction_dxrd"
        defaultOpen={false}
        open={dxrdOpen}
        onOpenChange={(nextOpen) => {
          setDxrdOpen(nextOpen);
          if (nextOpen && radPrepOpen) {
            setRadPrepOpen(false);
          }
        }}
        meta={
          derivedSub.active && derivedSub.ready ? (
            <span
              data-testid="xrd-dxrd-meta"
              className="font-mono text-[10px] text-[var(--ink-primary)] tabular-nums whitespace-nowrap"
            >
              k={formatFixed(supportSub.scale, 2)} · Δ{formatFixed(supportSub.shiftDeg, 2)}°
            </span>
          ) : (
            <span
              data-testid="xrd-dxrd-meta"
              className="font-mono text-[10px] text-[var(--ink-muted)] whitespace-nowrap"
            >
              d-XRD · Off
            </span>
          )
        }
      >
        <div className="space-y-2.5">
          <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs font-medium text-[var(--ink-primary)] cursor-pointer">
            <span>Subtract Support (d-XRD)</span>
            <input
              type="checkbox"
              data-testid="xrd-dxrd-toggle"
              checked={supportSub.enabled}
              onChange={(e) => updateSupportSub({ enabled: e.target.checked })}
              className="w-3.5 h-3.5"
            />
          </label>

          <div>
            <span className="block text-[11px] text-[var(--ink-secondary)] mb-1">
              Support Source
            </span>
            <SegmentedControl<SupportSourceMode>
              ariaLabel="Support subtraction source mode"
              value={supportSub.sourceMode}
              onChange={(mode) => updateSupportSub({ sourceMode: mode })}
              options={[
                { value: 'scan', label: 'Measured Scan' },
                { value: 'cif', label: 'COD / .cif Sim' },
              ]}
            />
          </div>

          {supportSub.sourceMode === 'scan' ? (
            <div className="space-y-2">
              <div>
                <label
                  htmlFor="xrd-dxrd-preset"
                  className="block text-[11px] text-[var(--ink-secondary)] mb-1"
                >
                  Blank Support Pattern
                </label>
                <select
                  id="xrd-dxrd-preset"
                  aria-label="Blank support preset"
                  value={
                    supportSub.uploadedPoints.length >= 2
                      ? '__uploaded__'
                      : supportSub.presetId ?? XRD_SUPPORT_PRESETS[0].id
                  }
                  onChange={(e) => {
                    if (e.target.value === '__uploaded__') return;
                    updateSupportSub({
                      presetId: e.target.value,
                      uploadedLabel: null,
                      uploadedPoints: [],
                    });
                  }}
                  className="w-full h-7 px-2 text-xs bg-[var(--bg-surface)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                >
                  {supportSub.uploadedPoints.length >= 2 && (
                    <option value="__uploaded__">
                      Uploaded: {supportSub.uploadedLabel || 'Bare-Support Scan'}
                    </option>
                  )}
                  {XRD_SUPPORT_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
              </div>

              {supportSub.uploadedPoints.length >= 2 && (
                <div className="flex items-center justify-between gap-2 px-2 py-1 text-[11px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[var(--radius-control)]">
                  <span className="truncate text-[var(--ink-secondary)]">
                    {supportSub.uploadedLabel || 'Bare-Support Scan'} ({supportSub.uploadedPoints.length} pts)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateSupportSub({
                        presetId: XRD_SUPPORT_PRESETS[0].id,
                        uploadedLabel: null,
                        uploadedPoints: [],
                      })
                    }
                    className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                    aria-label="Clear uploaded bare-support scan"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              )}

              <DataUploader
                label="Upload Bare-Support Scan"
                hint=".xy, .csv, .tsv, .ras, .txt"
                moduleHint="xrd"
                onDataLoaded={handleUploadSupportScan}
                compact
              />
            </div>
          ) : (
            <div className="space-y-2">
              {loadedRefPhases.length === 0 ? (
                <div className="p-2.5 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] space-y-2">
                  <p className="text-[11px] leading-relaxed text-[var(--ink-secondary)]">
                    No COD or local .cif reference phases loaded. Add a crystalline support phase
                    from the Library &amp; Compare tab to simulate its powder profile.
                  </p>
                  <button
                    type="button"
                    data-testid="xrd-dxrd-goto-library"
                    onClick={() => setInspectorTab('library')}
                    className="w-full h-7 inline-flex items-center justify-center gap-1.5 px-2.5 text-xs font-medium text-[var(--ink-primary)] bg-[var(--bg-inspector)] hover:bg-[var(--border-hairline)]/60 border border-[var(--border-control)] rounded-[var(--radius-control)] transition-colors"
                  >
                    <span>Search COD in Library</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <>
                  <div>
                    <label
                      htmlFor="xrd-dxrd-cif-phase"
                      className="block text-[11px] text-[var(--ink-secondary)] mb-1"
                    >
                      Reference Phase (COD / .cif)
                    </label>
                    <select
                      id="xrd-dxrd-cif-phase"
                      aria-label="COD or CIF support phase"
                      value={supportSub.cifPhaseId ?? loadedRefPhases[0].id}
                      onChange={(e) => updateSupportSub({ cifPhaseId: e.target.value })}
                      className="w-full h-7 px-2 text-xs bg-[var(--bg-surface)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                    >
                      {loadedRefPhases.map((phase) => (
                        <option key={phase.id} value={phase.id}>
                          {phase.codId
                            ? `${phase.formula} (COD ${phase.codId})`
                            : `${phase.formula} — ${phase.name}`}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="xrd-dxrd-sim-fwhm"
                        className="block text-[11px] text-[var(--ink-secondary)]"
                      >
                        Sim. FWHM (°)
                      </label>
                      <NumberField
                        id="xrd-dxrd-sim-fwhm"
                        ariaLabel="Simulated CIF peak FWHM in degrees"
                        value={Number(supportSub.simFwhm.toFixed(2))}
                        min={0.05}
                        max={3.0}
                        step={0.05}
                        unit="°"
                        widthClass="w-full"
                        onChange={(v) => updateSupportSub({ simFwhm: v })}
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="xrd-dxrd-sim-eta"
                        className="block text-[11px] text-[var(--ink-secondary)]"
                      >
                        Mixing η
                      </label>
                      <NumberField
                        id="xrd-dxrd-sim-eta"
                        ariaLabel="Simulated CIF Pseudo-Voigt mixing eta"
                        value={Number(supportSub.simEta.toFixed(2))}
                        min={0}
                        max={1}
                        step={0.05}
                        widthClass="w-full"
                        onChange={(v) => updateSupportSub({ simEta: v })}
                      />
                    </div>
                  </div>
                </>
              )}

              <div
                role="status"
                data-testid="xrd-dxrd-cif-warning"
                className="px-2.5 py-2 text-[11px] leading-relaxed bg-[var(--status-warn-bg)] border border-[var(--status-warn)]/30 text-[var(--status-warn)] rounded-[var(--radius-control)]"
              >
                Exploratory simulated subtraction — CIF intensities ignore amorphous halos,
                preferred orientation, and lattice strain. Use a measured bare-support scan for
                quantitative d-XRD.
              </div>
            </div>
          )}

          {/* View Mode & Pre-Normalization */}
          <div className="grid grid-cols-1 gap-2">
            <div>
              <span className="block text-[11px] text-[var(--ink-secondary)] mb-1">
                Display View Mode
              </span>
              <SegmentedControl<SupportViewMode>
                ariaLabel="Difference XRD display view mode"
                value={supportSub.viewMode ?? 'overlay'}
                onChange={(mode) => updateSupportSub({ viewMode: mode })}
                options={[
                  { value: 'overlay', label: 'Overlay' },
                  { value: 'split', label: 'Split Stack' },
                ]}
              />
            </div>

            <div>
              <label
                htmlFor="xrd-dxrd-prenorm"
                className="block text-[11px] text-[var(--ink-secondary)] mb-1"
              >
                Pre-Normalization
              </label>
              <select
                id="xrd-dxrd-prenorm"
                data-testid="xrd-dxrd-prenorm"
                aria-label="Support pre-normalization mode"
                value={supportSub.preNormMode ?? 'none'}
                onChange={(e) => updateSupportSub({ preNormMode: e.target.value as SupportPreNormMode })}
                className="w-full h-7 px-2 text-xs bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
              >
                <option value="none">None (Raw Counts)</option>
                <option value="max100">Max = 100</option>
                <option value="area1">Total Area = 1</option>
                <option value="anchorMax">Anchor-Region Max</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            data-testid="xrd-dxrd-autofit"
            onClick={handleAutoFitSupport}
            disabled={!supportSub.enabled || !derivedSub.ready}
            className="w-full h-7 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] disabled:opacity-45 rounded-[var(--radius-control)] transition-colors"
          >
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Auto-Fit k &amp; {supportSub.alignmentModel === 'displacement-strain' ? 'Alignment' : 'Δ2θ'}
            </span>
          </button>

          <NumericSlider
            id="xrd-dxrd-scale"
            label="Scale Factor (k)"
            value={supportSub.scale}
            min={0}
            max={2}
            step={0.01}
            decimals={2}
            onChange={(v) => updateSupportSub({ scale: v })}
          />

          <NumericSlider
            id="xrd-dxrd-shift"
            label="2θ Shift (Δ2θ)"
            value={supportSub.shiftDeg}
            min={-0.5}
            max={0.5}
            step={0.005}
            unit="°"
            decimals={3}
            onChange={(v) => updateSupportSub({ shiftDeg: v })}
          />

          <div className="space-y-1 pt-0.5">
            {(supportSub.viewMode ?? 'overlay') === 'overlay' && (
              <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[var(--ink-primary)] cursor-pointer">
                <span>Show Original &amp; Support Overlay</span>
                <input
                  type="checkbox"
                  data-testid="xrd-dxrd-overlay-toggle"
                  checked={supportSub.showOverlay}
                  onChange={(e) => updateSupportSub({ showOverlay: e.target.checked })}
                  className="w-3.5 h-3.5"
                />
              </label>
            )}

            <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[var(--ink-primary)] cursor-pointer">
              <span>Clamp Negative Values</span>
              <input
                type="checkbox"
                data-testid="xrd-dxrd-clamp-toggle"
                checked={supportSub.clampNegative}
                onChange={(e) => updateSupportSub({ clampNegative: e.target.checked })}
                className="w-3.5 h-3.5"
              />
            </label>
          </div>

          {/* Collapsible Advanced Alignment & Masking Sub-Drawer */}
          <div className="border border-[var(--border-hairline)] rounded-[var(--radius-control)] bg-[var(--bg-canvas)] overflow-hidden">
            <button
              type="button"
              data-testid="xrd-dxrd-advanced-toggle"
              aria-expanded={showAdvancedDxrd}
              onClick={() => setShowAdvancedDxrd((prev) => !prev)}
              className="w-full min-h-[28px] px-2.5 py-1 flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] bg-[var(--bg-subtle)]"
            >
              <span className="inline-flex items-center gap-1">
                {showAdvancedDxrd ? (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Advanced Alignment &amp; Masking</span>
              </span>
              {((supportSub.exclusionZones?.length ?? 0) > 0 ||
                supportSub.alignmentModel === 'displacement-strain' ||
                supportSub.fitLinearDrift ||
                supportSub.rangeOnlyEnabled ||
                (supportSub.widthBlurSigma ?? 0) > 0) && (
                <span className="font-mono text-[10px] text-[var(--ink-primary)]">Active</span>
              )}
            </button>

            {showAdvancedDxrd && (
              <div className="p-2.5 space-y-2.5 border-t border-[var(--border-hairline)]">
                <div>
                  <span className="block text-[11px] text-[var(--ink-secondary)] mb-1">
                    Alignment Model
                  </span>
                  <SegmentedControl<SupportAlignmentModel>
                    ariaLabel="Support alignment model"
                    value={supportSub.alignmentModel ?? 'rigid'}
                    onChange={(mode) => updateSupportSub({ alignmentModel: mode })}
                    options={[
                      { value: 'rigid', label: 'Rigid Δ2θ₀' },
                      { value: 'displacement-strain', label: 'Displ. + Strain' },
                    ]}
                  />
                  {supportSub.alignmentModel === 'displacement-strain' && (
                    <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-[var(--ink-secondary)] tabular-nums">
                      <span>s·cosθ: {(supportSub.displacementS ?? 0).toFixed(3)}°</span>
                      <span>ε·tanθ: {((supportSub.strainEps ?? 0) * 100).toFixed(2)}%</span>
                    </div>
                  )}
                </div>

                <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[var(--ink-primary)] cursor-pointer">
                  <span>Linear Background Drift (+ b₀ + b₁·2θ)</span>
                  <input
                    type="checkbox"
                    data-testid="xrd-dxrd-drift-toggle"
                    checked={Boolean(supportSub.fitLinearDrift)}
                    onChange={(e) => updateSupportSub({ fitLinearDrift: e.target.checked })}
                    className="w-3.5 h-3.5"
                  />
                </label>

                <NumericSlider
                  id="xrd-dxrd-blur"
                  label="Width-Match Blur (σ)"
                  value={supportSub.widthBlurSigma ?? 0}
                  min={0}
                  max={0.2}
                  step={0.005}
                  unit="°"
                  decimals={3}
                  onChange={(v) => updateSupportSub({ widthBlurSigma: v })}
                />

                <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[var(--ink-primary)] cursor-pointer">
                  <span>Range-Only Subtraction</span>
                  <input
                    type="checkbox"
                    data-testid="xrd-dxrd-rangeonly-toggle"
                    checked={Boolean(supportSub.rangeOnlyEnabled)}
                    onChange={(e) => updateSupportSub({ rangeOnlyEnabled: e.target.checked })}
                    className="w-3.5 h-3.5"
                  />
                </label>

                {supportSub.rangeOnlyEnabled && (
                  <RangeControl
                    label="Subtract Range"
                    unit="°"
                    minLimit={dataBounds.minX}
                    maxLimit={dataBounds.maxX}
                    minValue={supportSub.subRangeMin ?? 15}
                    maxValue={supportSub.subRangeMax ?? 65}
                    step={0.5}
                    decimals={1}
                    onChange={(lo, hi) => updateSupportSub({ subRangeMin: lo, subRangeMax: hi })}
                  />
                )}

                <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[var(--ink-primary)] cursor-pointer">
                  <span>Anchor Window (Support-Only)</span>
                  <input
                    type="checkbox"
                    data-testid="xrd-dxrd-anchor-toggle"
                    checked={supportSub.useAnchorWindow}
                    onChange={(e) => updateSupportSub({ useAnchorWindow: e.target.checked })}
                    className="w-3.5 h-3.5"
                  />
                </label>

                {supportSub.useAnchorWindow && (
                  <RangeControl
                    label="Anchor Window"
                    unit="°"
                    minLimit={dataBounds.minX}
                    maxLimit={dataBounds.maxX}
                    minValue={supportSub.anchorMin}
                    maxValue={supportSub.anchorMax}
                    step={0.1}
                    decimals={2}
                    onChange={(lo, hi) => updateSupportSub({ anchorMin: lo, anchorMax: hi })}
                  />
                )}

                {/* Active-Phase Exclusion Zones */}
                <div className="space-y-1.5 pt-1 border-t border-[var(--border-hairline)]">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] text-[var(--ink-secondary)]">
                      Exclusion Zones ({supportSub.exclusionZones?.length ?? 0}/3)
                    </span>
                    <button
                      type="button"
                      disabled={(supportSub.exclusionZones?.length ?? 0) >= 3}
                      onClick={() => handleAddExclusionZone()}
                      className="h-6 px-2 text-[10.5px] font-medium text-[var(--ink-primary)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] disabled:opacity-45 rounded-[var(--radius-control)]"
                    >
                      + Add Zone
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="xrd-dxrd-preset-metal-mask"
                    disabled={(supportSub.exclusionZones?.length ?? 0) >= 3}
                    onClick={() => handleAddExclusionZone(PRESET_METAL_EXCLUSION_ZONE)}
                    className="w-full h-6 px-2 text-[10.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] disabled:opacity-45 rounded-[var(--radius-control)] text-left truncate"
                  >
                    + Exclude Pt/Cu/Ni Active Region (38–52°)
                  </button>

                  {(supportSub.exclusionZones ?? []).map((zone) => (
                    <div
                      key={zone.id}
                      className="flex items-center gap-1 text-[11px] bg-[var(--bg-subtle)] px-1.5 py-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)]"
                    >
                      <input
                        type="number"
                        aria-label={`Exclusion zone ${zone.label} minimum 2-theta`}
                        value={zone.min}
                        step={0.5}
                        onChange={(e) =>
                          handleUpdateExclusionZone(zone.id, 'min', Number(e.target.value))
                        }
                        className="w-14 h-6 px-1 font-mono text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded text-right tabular-nums"
                      />
                      <span className="text-[var(--ink-muted)]">–</span>
                      <input
                        type="number"
                        aria-label={`Exclusion zone ${zone.label} maximum 2-theta`}
                        value={zone.max}
                        step={0.5}
                        onChange={(e) =>
                          handleUpdateExclusionZone(zone.id, 'max', Number(e.target.value))
                        }
                        className="w-14 h-6 px-1 font-mono text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded text-right tabular-nums"
                      />
                      <span className="text-[10px] text-[var(--ink-muted)] flex-1 truncate">°</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveExclusionZone(zone.id)}
                        aria-label={`Remove exclusion zone ${zone.label}`}
                        className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--status-error)]"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {derivedSub.active && derivedSub.overSubtractionWarning && (
            <InlineNotice
              tone="warning"
              title="Over-Subtraction / Alignment"
              message={derivedSub.overSubtractionWarning}
            />
          )}
        </div>
      </InspectorAccordion>

      <InspectorAccordion
        title="Peak Fit"
        defaultOpen
        meta={<FitQualityChip rSquared={activeFitR2} />}
      >
        <RangeControl
          label="Peak Window"
          unit="°"
          minLimit={dataBounds.minX}
          maxLimit={dataBounds.maxX}
          minValue={peakMin}
          maxValue={peakMax}
          step={0.1}
          decimals={2}
          onChange={(lo, hi) => {
            setPeakMin(lo);
            setPeakMax(hi);
          }}
        />

        <div>
          <span className="block text-[11px] text-[#575753] mb-1">Deconvolution Components</span>
          <SegmentedControl
            ariaLabel="Number of peaks in fit window"
            value={String(deconvPeakCount) as '1' | '2' | '3'}
            onChange={(v) => setDeconvPeakCount(Number(v) as 1 | 2 | 3)}
            options={[
              { value: '1', label: '1 Peak' },
              { value: '2', label: '2 Peaks' },
              { value: '3', label: '3 Peaks' },
            ]}
          />
        </div>

        <div>
          <span className="block text-[11px] text-[#575753] mb-1">Peak Profile Model</span>
          <SegmentedControl<XrdPeakProfileModel>
            ariaLabel="Peak profile model"
            value={profileModel}
            onChange={setProfileModel}
            options={[
              { value: 'gaussian', label: 'Gauss' },
              { value: 'lorentzian', label: 'Lorentz' },
              { value: 'pseudo-voigt', label: 'P-Voigt' },
              { value: 'split-pseudo-voigt', label: 'Split PV' },
            ]}
          />
        </div>

        {(profileModel === 'pseudo-voigt' || profileModel === 'split-pseudo-voigt') && (
          <NumericSlider
            id="xrd-eta"
            label="Lorentzian Mixing (η)"
            value={eta}
            min={0}
            max={1}
            step={0.05}
            decimals={2}
            onChange={setEta}
          />
        )}

        {profileModel === 'split-pseudo-voigt' &&
          peakAnalysis.valid &&
          peakAnalysis.fwhmLeft !== undefined &&
          peakAnalysis.fwhmRight !== undefined && (
            <div
              data-testid="xrd-split-pv-readout"
              className="grid grid-cols-3 gap-1 px-2 py-1.5 bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] font-mono text-[10.5px] tabular-nums"
            >
              <div>
                <span className="block text-[9.5px] text-[var(--ink-muted)] font-sans">FWHM_L</span>
                <span className="text-[var(--ink-primary)]">{peakAnalysis.fwhmLeft.toFixed(3)}°</span>
              </div>
              <div>
                <span className="block text-[9.5px] text-[var(--ink-muted)] font-sans">FWHM_R</span>
                <span className="text-[var(--ink-primary)]">{peakAnalysis.fwhmRight.toFixed(3)}°</span>
              </div>
              <div>
                <span className="block text-[9.5px] text-[var(--ink-muted)] font-sans">Asym (L/R)</span>
                <span className="text-[var(--ink-primary)]">{display.asymmetryIndex}</span>
              </div>
            </div>
          )}

        <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[var(--ink-primary)] cursor-pointer">
          <span>Show Fit Overlay on Plot</span>
          <input
            type="checkbox"
            data-testid="xrd-show-fit-overlay-toggle"
            checked={showPeakFitOverlay}
            onChange={(e) => setShowPeakFitOverlay(e.target.checked)}
            className="w-3.5 h-3.5"
          />
        </label>

        <label className="flex items-center justify-between gap-2 min-h-[24px] text-xs text-[var(--ink-primary)] cursor-pointer">
          <span>Show Fit Residual Sub-Axis</span>
          <input
            type="checkbox"
            data-testid="xrd-show-residual-toggle"
            checked={showFitResidualSubAxis}
            onChange={(e) => setShowFitResidualSubAxis(e.target.checked)}
            className="w-3.5 h-3.5"
          />
        </label>

        <button
          type="button"
          onClick={() => {
            handleAddWhPeak();
            setDockTab('wh');
          }}
          disabled={!peakAnalysis.valid || peakAnalysis.fwhmCorr === null}
          className="w-full h-7 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] disabled:opacity-45 rounded-[var(--radius-control)] transition-colors"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Add Fitted Peak to W-H Table</span>
        </button>

        <ScientificCautionBanner cautions={xrdCautions} />
      </InspectorAccordion>

      <InspectorAccordion
        title="Instrument Constants"
        defaultOpen={false}
        meta={
          <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
            βᵢ {betaInst.toFixed(2)}° · K {shapeFactorK.toFixed(2)}
          </span>
        }
      >
        <NumericSlider
          id="xrd-beta-inst"
          label="Instrumental FWHM (β_inst)"
          value={betaInst}
          min={0}
          max={0.5}
          step={0.01}
          unit="°"
          decimals={2}
          onChange={setBetaInst}
        />

        <div>
          <span className="block text-[11px] text-[#575753] mb-1">Broadening Correction</span>
          <SegmentedControl
            ariaLabel="Broadening correction formula"
            value={corrMode}
            onChange={setCorrMode}
            options={[
              { value: 'gaussian', label: 'Gaussian √(β²−βᵢ²)' },
              { value: 'linear', label: 'Linear (β−βᵢ)' },
            ]}
          />
        </div>

        <div>
          <span className="block text-[11px] text-[#575753] mb-1">Scherrer Broadening Input</span>
          <SegmentedControl<ScherrerBroadeningInput>
            ariaLabel="Scherrer broadening input metric"
            value={scherrerBroadeningInput}
            onChange={setScherrerBroadeningInput}
            options={[
              { value: 'fwhm', label: 'FWHM (β)' },
              { value: 'integral-breadth', label: 'Integral (β_int)' },
            ]}
          />
        </div>

        <NumericSlider
          id="xrd-shape-k"
          label="Scherrer Shape Factor (K)"
          value={shapeFactorK}
          min={0}
          max={1.2}
          strictMin
          step={0.01}
          decimals={2}
          onChange={setShapeFactorK}
        />
      </InspectorAccordion>

      <InspectorAccordion
        title="Auto-Detect Peaks"
        defaultOpen={false}
        meta={
          <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
            {detectedPeaks.length} found
          </span>
        }
      >
        <NumericSlider
          id="xrd-prominence"
          label="Prominence Threshold"
          value={prominencePct}
          min={2}
          max={40}
          step={1}
          unit="%"
          decimals={0}
          onChange={setProminencePct}
        />

        <button
          type="button"
          onClick={handleSendAllDetectedToWh}
          disabled={detectedPeaks.length === 0}
          className="w-full h-7 inline-flex items-center justify-center gap-1.5 px-2.5 text-xs font-medium text-[#141413] bg-white hover:bg-[#EFEFEC] border border-[#D4D4CE] disabled:opacity-45 rounded transition-colors"
        >
          <ListPlus className="w-3.5 h-3.5 text-[#575753]" aria-hidden="true" />
          <span>Send All to W-H ({detectedPeaks.length})</span>
        </button>
      </InspectorAccordion>
    </>
  );

  const libraryInspector = (
    <>
      <CodReferencePanel
        loadedPhases={loadedRefPhases}
        phaseMatchScores={phaseMatchScores}
        activeLambda={activeLambda}
        activeRadLabel={activeRadLabel}
        onAddPhase={handleAddCodPhase}
        onTogglePhaseVisible={handleToggleCodPhase}
        onUpdatePhaseScale={handleUpdateCodPhaseScale}
        onUpdatePhaseShift={handleUpdateCodPhaseShift}
        onUpdatePhaseSymbol={handleUpdateCodPhaseSymbol}
        onRemovePhase={handleRemoveCodPhase}
        onIndexWhWithPhase={handleIndexWhWithPhase}
      />

      <InspectorAccordion
        title="Multi-Scan Waterfall Stack"
        defaultOpen
        meta={
          <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
            {datasets.length}/{MAX_COMPARISON_DATASETS}
          </span>
        }
      >
        <div>
          <span className="block text-[11px] text-[#575753] mb-1">Stack Display Mode</span>
          <SegmentedControl<'overlay' | 'waterfall'>
            ariaLabel="Multi-scan comparison display mode"
            value={compareDisplayMode}
            onChange={setCompareDisplayMode}
            options={[
              { value: 'overlay', label: 'Overlay' },
              { value: 'waterfall', label: 'Waterfall Stack' },
            ]}
          />
        </div>

        <NumericSlider
          id="xrd-offset"
          label="Vertical Waterfall Offset"
          value={verticalOffset}
          min={0}
          max={150}
          step={5}
          unit="%"
          decimals={0}
          onChange={setVerticalOffset}
        />

        <div className="space-y-1.5" data-testid="xrd-waterfall-scan-list">
          {datasets.map((slot, idx) => {
            const isPrimary = idx === 0;
            const isVisible = isPrimary ? true : slot.visible !== false;
            const dotColor =
              figureStyle.palette !== 'archival'
                ? getPaletteStroke(figureStyle.palette, idx).color
                : slot.color || SERIES_COLORS[idx % SERIES_COLORS.length];
            return (
              <div
                key={slot.id}
                className="flex items-center gap-1.5 px-2 py-1 bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-[var(--radius-control)] text-xs"
              >
                <button
                  type="button"
                  disabled={isPrimary}
                  onClick={() => handleToggleDatasetVisible(slot.id)}
                  aria-label={`${isVisible ? 'Hide' : 'Show'} scan ${slot.label}`}
                  title={isPrimary ? 'Primary scan is always visible' : isVisible ? 'Hide scan' : 'Show scan'}
                  className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-35 rounded"
                >
                  {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0"
                  style={{ backgroundColor: dotColor }}
                />
                <input
                  type="text"
                  aria-label={`Label for scan ${idx + 1}`}
                  value={slot.label}
                  onChange={(e) => handleUpdateDatasetLabel(slot.id, e.target.value)}
                  className="flex-1 min-w-0 h-6 px-1.5 text-[11px] font-medium text-[var(--ink-primary)] bg-transparent hover:bg-[var(--bg-subtle)] focus:bg-[var(--bg-canvas)] border border-transparent focus:border-[var(--border-control)] rounded focus:outline-none"
                />
                {!isPrimary && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleToggleDatasetNorm(slot.id)}
                      title="Toggle per-scan normalization (Raw vs. Peak = 100%)"
                      className={`h-6 px-1.5 text-[10px] font-mono rounded border transition-colors shrink-0 ${
                        slot.normMode === 'max100'
                          ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)] border-[var(--cta-bg)]'
                          : 'bg-[var(--bg-subtle)] text-[var(--ink-secondary)] border-[var(--border-control)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {slot.normMode === 'max100' ? '100%' : 'Raw'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveComparison(slot.id)}
                      aria-label={`Remove comparison dataset ${slot.label}`}
                      className="text-[var(--ink-secondary)] hover:text-[var(--status-error)] min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-[var(--radius-control)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {datasets.length < MAX_COMPARISON_DATASETS && (
          <div className="space-y-2 pt-1">
            <select
              aria-label="Add comparison preset"
              data-testid="xrd-add-comparison-preset"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  handleAddComparisonPreset(e.target.value);
                  e.target.value = '';
                }
              }}
              className="w-full h-7 px-2 text-xs bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
            >
              <option value="" disabled>
                + Add scan preset (up to 8 extra)...
              </option>
              {XRD_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <DataUploader
              label="Upload Comparison Scan"
              hint="Stack up to 9 scans"
              moduleHint="xrd"
              onDataLoaded={handleUploadComparison}
              compact
            />
          </div>
        )}
      </InspectorAccordion>
    </>
  );

  const dockTabs = [
    {
      id: 'fit',
      label: 'Peak Fit & Ratios',
      flush: true,
      content: (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden divide-y divide-[var(--border-hairline)]">
          {deconvPeakCount > 1 && deconvolution?.valid && (
            <section data-testid="xrd-deconv-table" className="shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                    Multi-Peak Deconvolution ({deconvPeakCount} Components)
                  </h3>
                  <p className="text-[11px] font-mono text-[var(--ink-secondary)]">
                    Levenberg-Marquardt ({profileModel}) · [{peakMin.toFixed(2)}°, {peakMax.toFixed(2)}°]
                  </p>
                </div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums text-[var(--ink-secondary)]">
                    <span>
                      R² = <strong className="text-[var(--ink-primary)]">{display.deconvR2}</strong>
                    </span>
                    <span>
                      R_wp = <strong className="text-[var(--ink-primary)]">{formatFixed(deconvolution.rWpPct, 2)}%</strong>
                    </span>
                    <span>
                      RMSE = <strong className="text-[var(--ink-primary)]">{formatFixed(deconvolution.rmseIntensity, 2)}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleCopyDeconvCsv}
                      data-testid="xrd-deconv-copy-csv"
                      className="inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium text-[var(--ink-primary)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] rounded-[var(--radius-control)]"
                    >
                      <Copy className="w-3 h-3 text-[var(--ink-secondary)]" aria-hidden="true" />
                      <span>{deconvCopied ? 'Copied' : 'Copy CSV'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportDeconvCsv}
                      data-testid="xrd-deconv-export-csv"
                      className="inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium text-[var(--ink-primary)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] rounded-[var(--radius-control)]"
                    >
                      <Download className="w-3 h-3 text-[var(--ink-secondary)]" aria-hidden="true" />
                      <span>CSV</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] text-[10.5px] tracking-[0.02em] text-[var(--ink-secondary)] bg-[var(--bg-canvas)]">
                      <th className="py-1.5 pl-4 pr-2 font-medium">Peak</th>
                      <th className="py-1.5 px-2 font-medium text-right">2θ₀ (°)</th>
                      <th className="py-1.5 px-2 font-medium text-right">d (Å)</th>
                      <th className="py-1.5 px-2 font-medium text-right">Height</th>
                      <th className="py-1.5 px-2 font-medium text-right">FWHM (°)</th>
                      <th className="py-1.5 px-2 font-medium text-right">β_int (°)</th>
                      <th className="py-1.5 px-2 font-medium text-right">Area</th>
                      <th className="py-1.5 px-2 font-medium text-right">% Area</th>
                      <th className="py-1.5 pl-2 pr-4 font-medium text-right">D (nm)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)] font-mono text-xs tabular-nums text-[var(--ink-primary)]">
                    {deconvolution.components.map((comp, idx) => (
                      <tr key={comp.index} className="hover:bg-[var(--bg-subtle)]">
                        <td className="py-1.5 pl-4 pr-2 font-sans font-medium flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{
                              backgroundColor:
                                DECONV_SUBPEAK_COLORS[idx % DECONV_SUBPEAK_COLORS.length],
                            }}
                          />
                          <span>Peak {comp.index}</span>
                        </td>
                        <td className="py-1.5 px-2 text-right">{comp.twoTheta0.toFixed(3)}</td>
                        <td className="py-1.5 px-2 text-right">{comp.dSpacing.toFixed(4)}</td>
                        <td className="py-1.5 px-2 text-right text-[var(--ink-secondary)]">
                          {comp.amplitude.toFixed(1)}
                        </td>
                        <td className="py-1.5 px-2 text-right">{comp.fwhmObs.toFixed(3)}</td>
                        <td className="py-1.5 px-2 text-right text-[var(--ink-secondary)]">
                          {comp.integralBreadthDeg.toFixed(3)}
                        </td>
                        <td className="py-1.5 px-2 text-right">{comp.area.toFixed(1)}</td>
                        <td className="py-1.5 px-2 text-right font-semibold">
                          {comp.areaPct.toFixed(1)}%
                        </td>
                        <td className="py-1.5 pl-2 pr-4 text-right">
                          {comp.scherrerSizeNm !== null ? comp.scherrerSizeNm.toFixed(1) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[var(--border-hairline)] overflow-hidden">
            {/* Detected Peaks Quick-Snap Table */}
            <div className="xl:col-span-7 min-w-0 flex flex-col min-h-0 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] shrink-0">
                <div className="min-w-0">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                    Detected Reflections ({detectedPeaks.length})
                  </h3>
                  <p className="text-[11px] text-[var(--ink-secondary)] truncate">
                    Click any row to snap the peak fit window · Prominence ≥ {prominencePct}%
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSendAllDetectedToWh}
                  disabled={detectedPeaks.length === 0}
                  className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] disabled:opacity-45 rounded-[var(--radius-control)] transition-colors whitespace-nowrap shrink-0"
                >
                  <ListPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Send All to W-H</span>
                </button>
              </div>

              {detectedPeaks.length === 0 ? (
                <div className="p-4">
                  <InlineEmptyBar
                    message={`No reflections exceed ${prominencePct}% prominence. Lower the threshold in the Auto-Detect Peaks inspector accordion.`}
                  />
                </div>
              ) : (
                <DataTable
                  testId="detected-peaks-table"
                  rows={detectedPeaks}
                  rowKey={(pk) => pk.id}
                  isRowActive={(pk) =>
                    Math.abs(pk.windowMin - peakMin) < 0.08 &&
                    Math.abs(pk.windowMax - peakMax) < 0.08
                  }
                  onRowClick={(pk) => {
                    setPeakMin(pk.windowMin);
                    setPeakMax(pk.windowMax);
                  }}
                  columns={[
                    {
                      key: 'twoTheta',
                      header: '2θ (°)',
                      mono: true,
                      render: (pk) => (
                        <span
                          title={`Snap Peak Fit Window to [${pk.windowMin.toFixed(2)}°, ${pk.windowMax.toFixed(2)}°]`}
                          className="text-[var(--ink-primary)]"
                        >
                          {pk.twoTheta.toFixed(2)}
                        </span>
                      ),
                    },
                    {
                      key: 'dSpacing',
                      header: 'd (Å)',
                      align: 'right',
                      mono: true,
                      render: (pk) => (
                        <span className="text-[var(--ink-secondary)]">
                          {Number.isFinite(pk.dSpacing) ? pk.dSpacing.toFixed(4) : '—'}
                        </span>
                      ),
                    },
                    {
                      key: 'relI',
                      header: 'Rel. I',
                      align: 'right',
                      mono: true,
                      render: (pk) => `${pk.relIntensityPct.toFixed(0)}%`,
                    },
                    {
                      key: 'fwhm',
                      header: 'Est. FWHM (°)',
                      headerTitle:
                        'Quick adaptive-window half-maximum estimate for peak detection; click a row to snap the active Peak Fit window for exact profile FWHM & Scherrer D.',
                      align: 'right',
                      mono: true,
                      render: (pk) =>
                        Number.isFinite(pk.fwhmObs) ? pk.fwhmObs.toFixed(3) : '—',
                    },
                    {
                      key: 'refMatch',
                      header: 'Ref. Match',
                      align: 'right',
                      mono: true,
                      render: (pk) => (
                        <span className="text-[var(--ink-secondary)]">
                          {matchNearestHkl(pk.twoTheta, 0.3) ?? '—'}
                        </span>
                      ),
                    },
                  ]}
                />
              )}
            </div>

            {/* Peak Ratio & Texture Pane (seamless edge-to-edge) */}
            <div
              className="xl:col-span-5 min-h-0 overflow-y-auto p-4 space-y-3 bg-[var(--bg-canvas)]"
              data-testid="peak-ratio-widget"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                Peak Ratio &amp; Texture (I_A / I_B)
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="block text-[10px] uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                    Peak A
                  </span>
                  <select
                    aria-label="Peak A for intensity ratio"
                    value={resolvedRatioIds.idA}
                    onChange={(e) => setRatioPeakAId(e.target.value)}
                    className="w-full h-7 px-2 text-xs font-mono bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
                  >
                    {ratioPeakOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="block text-[10px] uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                    Peak B
                  </span>
                  <select
                    aria-label="Peak B for intensity ratio"
                    value={resolvedRatioIds.idB}
                    onChange={(e) => setRatioPeakBId(e.target.value)}
                    className="w-full h-7 px-2 text-xs font-mono bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
                  >
                    {ratioPeakOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {peakRatioResult.valid && (
                <div className="grid grid-cols-2 divide-x divide-[var(--border-hairline)] border-y border-[var(--border-hairline)] py-2.5 font-mono tabular-nums">
                  <div className="pr-3">
                    <div className="text-[10px] font-sans uppercase tracking-wider text-[var(--ink-muted)]">
                      Height I_A / I_B
                    </div>
                    <div className="text-base font-semibold text-[var(--ink-primary)] mt-0.5">
                      {formatFixed(peakRatioResult.heightRatio, 3)}
                    </div>
                  </div>
                  <div className="pl-3">
                    <div className="text-[10px] font-sans uppercase tracking-wider text-[var(--ink-muted)]">
                      Area A_A / A_B
                    </div>
                    <div className="text-base font-semibold text-[var(--ink-primary)] mt-0.5">
                      {formatFixed(peakRatioResult.areaRatio, 3)}
                    </div>
                  </div>
                </div>
              )}

              {peakRatioResult.isLayered003To104 && (
                <p className="text-[11px] leading-snug text-[var(--ink-secondary)]">
                  I(003)/I(104) &gt; 1.2 indicates low cation mixing in layered R-3m oxides.
                </p>
              )}
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 'wh',
      label: `Williamson-Hall (${whPeaks.length})`,
      flush: true,
      content: (
        <section
          data-testid="xrd-wh-section"
          className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--bg-canvas)]"
        >
          {whPeaks.length === 0 ? (
            <div className="p-4">
              <InlineEmptyBar
                message="No peaks in Williamson-Hall table yet. Populate detected peaks automatically or add the active fitted peak."
                actionLabel={
                  detectedPeaks.length > 0 ? 'Send All Detected Peaks →' : 'Add Fitted Peak'
                }
                onAction={detectedPeaks.length > 0 ? handleSendAllDetectedToWh : handleAddWhPeak}
                disabled={
                  detectedPeaks.length === 0 &&
                  (!peakAnalysis.valid || peakAnalysis.fwhmCorr === null)
                }
              />
            </div>
          ) : (
            <>
              <div className="h-8 px-3 py-1 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-between gap-2 shrink-0">
                <p className="text-[11px] text-[var(--ink-secondary)] truncate min-w-0">
                  Edit <span className="font-mono text-[var(--ink-primary)]">(h, k, l)</span> indices below to feed least-squares lattice refinement.
                </p>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleSendAllDetectedToWh}
                    disabled={detectedPeaks.length === 0}
                    className="inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium text-[var(--ink-primary)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] border border-[var(--border-control)] disabled:opacity-45 rounded-[var(--radius-control)] transition-colors whitespace-nowrap"
                  >
                    <ListPlus className="w-3 h-3 text-[var(--ink-secondary)]" aria-hidden="true" />
                    <span>Send All to W-H</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddWhPeak}
                    disabled={!peakAnalysis.valid || peakAnalysis.fwhmCorr === null}
                    className="inline-flex items-center gap-1 h-6 px-2 text-[11px] font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] disabled:opacity-45 rounded-[var(--radius-control)] transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    <span>Add Fitted Peak</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWhPeaks([])}
                    className="h-6 px-2 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--status-error)] border border-[var(--border-control)] rounded-[var(--radius-control)] bg-[var(--bg-canvas)] whitespace-nowrap"
                  >
                    Clear ({whPeaks.length})
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[var(--border-hairline)] overflow-hidden">
                <div className="xl:col-span-7 min-h-0 flex flex-col overflow-hidden">
                  <div className="flex-1 min-h-0 overflow-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 z-10 bg-[var(--bg-subtle)]">
                        <tr className="border-b border-[var(--border-hairline)] text-[10.5px] tracking-[0.02em] text-[var(--ink-secondary)]">
                          <th className="py-1 pl-3 pr-2 font-medium">h k l</th>
                          <th className="py-1 px-1.5 font-medium text-right">2θ₀ (°)</th>
                          <th className="py-1 px-1.5 font-medium text-right">d (Å)</th>
                          <th className="py-1 px-1.5 font-medium text-right">β_obs</th>
                          <th className="py-1 px-1.5 font-medium text-right">β_corr</th>
                          <th className="py-1 px-1.5 font-medium text-right">D (nm)</th>
                          <th className="py-1 pl-1.5 pr-3 font-medium text-right">Del</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)] font-mono text-xs tabular-nums text-[var(--ink-primary)]">
                        {whPeaks.map((pk) => (
                          <tr key={pk.id} className="hover:bg-[var(--bg-subtle)]">
                            <td className="py-1 pl-3 pr-2">
                              <div className="inline-flex items-center gap-0.5">
                                {(['h', 'k', 'l'] as const).map((axis) => (
                                  <input
                                    key={axis}
                                    type="number"
                                    step={1}
                                    aria-label={`${axis} index for peak at ${pk.twoTheta0.toFixed(2)} degrees`}
                                    value={pk[axis] ?? ''}
                                    placeholder={axis}
                                    onChange={(e) =>
                                      handleUpdateWhPeakHkl(pk.id, axis, e.target.value)
                                    }
                                    className="w-8 h-6 px-1 text-center font-mono text-[11px] bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
                                  />
                                ))}
                              </div>
                            </td>
                            <td className="py-1 px-1.5 text-right">{pk.twoTheta0.toFixed(2)}</td>
                            <td className="py-1 px-1.5 text-right text-[var(--ink-secondary)]">
                              {pk.dSpacing.toFixed(4)}
                            </td>
                            <td className="py-1 px-1.5 text-right">{pk.fwhmObs.toFixed(3)}</td>
                            <td className="py-1 px-1.5 text-right">{pk.fwhmCorr.toFixed(3)}</td>
                            <td className="py-1 px-1.5 text-right font-semibold">
                              {pk.scherrerSizeNm.toFixed(1)}
                            </td>
                            <td className="py-1 pl-1.5 pr-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setWhPeaks((prev) => prev.filter((item) => item.id !== pk.id))
                                }
                                aria-label={`Delete peak ${pk.label} at ${pk.twoTheta0.toFixed(2)} degrees`}
                                className="text-[var(--ink-muted)] hover:text-[var(--status-error)] min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-[var(--radius-control)]"
                              >
                                <Trash2 className="w-3.5 h-3.5 inline" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {whResult.valid && (
                    <div className="shrink-0 grid grid-cols-3 border-t border-[var(--border-hairline)] divide-x divide-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                      <div className="px-3 py-1.5">
                        <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                          Microstrain (ε)
                        </div>
                        <div className="font-mono tabular-nums text-xs font-semibold text-[var(--ink-primary)]">
                          {whResult.microstrainPercent !== null
                            ? `${display.whMicrostrain}%`
                            : '—'}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                          slope = {formatFixed(whResult.microstrain, 5)}
                        </div>
                      </div>
                      <div className="px-3 py-1.5">
                        <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                          W-H Crystallite Size
                        </div>
                        <div className="font-mono tabular-nums text-xs font-semibold text-[var(--ink-primary)]">
                          {whResult.crystalliteSizeNm !== null
                            ? `${display.whCrystalliteSize} nm`
                            : 'Intercept ≤ 0'}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                          int = {formatFixed(whResult.intercept, 5)}
                        </div>
                      </div>
                      <div className="px-3 py-1.5">
                        <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                          Linearity (R²)
                        </div>
                        <div className="font-mono tabular-nums text-xs font-semibold text-[var(--ink-primary)]">
                          {formatR2(whResult.rSquared)}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                          n = {whPeaks.length} reflections
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="xl:col-span-5 min-h-[165px] flex-1 flex flex-col overflow-hidden bg-[var(--bg-canvas)]">
                  {whPeaks.length >= 2 ? (
                    <ScientificPlot
                      frameless
                      fillHeight
                      title="Williamson-Hall Plot"
                      xLabel="4 sin(θ)"
                      yLabel="β · cos(θ) (rad)"
                      series={whPlotSeries}
                      height={195}
                      xTickDecimals={2}
                      yTickDecimals={4}
                      testId="xrd-wh-plot"
                      svgFilename="phaselab_williamson_hall.svg"
                      csvExport={{
                        filename: 'phaselab_williamson_hall.csv',
                        metadata: [
                          ['Module', 'XRD Williamson-Hall'],
                          ['Microstrain (%)', whResult.microstrainPercent?.toFixed(4) ?? 'N/A'],
                          ['W-H Size (nm)', whResult.crystalliteSizeNm?.toFixed(2) ?? 'N/A'],
                          ['R^2', whResult.rSquared?.toFixed(5) ?? 'N/A'],
                        ],
                        headers: [
                          'peak',
                          'h',
                          'k',
                          'l',
                          'two_theta_deg',
                          '4_sin_theta',
                          'beta_cos_theta_rad',
                          'scherrer_D_nm',
                        ],
                        rows: whPeaks.map((p) => [
                          p.label,
                          p.h ?? '',
                          p.k ?? '',
                          p.l ?? '',
                          p.twoTheta0.toFixed(3),
                          p.xWH.toFixed(5),
                          p.yWH.toFixed(6),
                          p.scherrerSizeNm.toFixed(2),
                        ]),
                      }}
                    />
                  ) : (
                    <div className="p-3">
                      <InlineEmptyBar
                        message={`Add at least 2 reflections (${whPeaks.length}/2 added) to plot β·cos(θ) vs. 4·sin(θ).`}
                      />
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      ),
    },
    {
      id: 'lattice',
      label: 'Lattice Refinement',
      content: (
        <LatticeRefinementCard
          crystalSystem={crystalSystem}
          onChangeCrystalSystem={setCrystalSystem}
          refinement={latticeRefinement}
          whPeaks={whPeaks}
          onSendAllDetected={handleSendAllDetectedToWh}
          hasDetectedPeaks={detectedPeaks.length > 0}
        />
      ),
    },
    {
      id: 'equations',
      label: 'Equations',
      content: (
        <EquationsDrawer
          inline
          moduleTitle="XRD Powder Diffraction, Preprocessing & Crystallographic Refinement"
          equations={[
            {
              name: "Bragg's Law & Wavelength Conversion",
              formula: 'n·λ = 2·d·sin(θ)  ⇒  2θ₂ = 2·arcsin((λ₂ / λ₁)·sin(θ₁))',
              notes:
                'Interplanar d-spacing (Å) is invariant to X-ray source wavelength (Cu Kα₁ = 1.54056 Å, Co Kα₁ = 1.78897 Å, Mo Kα₁ = 0.70930 Å).',
            },
            {
              name: 'Savitzky-Golay Quadratic Smoothing',
              formula: 'I_smooth(i) = (1/N) · Σ_{k=−m}^{m} c_k · I(i + k),   2m+1 ∈ {5, 9, 15}',
              notes:
                'Symmetric local degree-2/3 polynomial convolution preserves peak centers and lower moments without phase shift.',
            },
            {
              name: 'Rachinger K-alpha2 Doublet Stripping',
              formula:
                'I₁(2θ) = I_obs(2θ) − 0.5 · I₁(2θ − δ),   δ = 2·arcsin((λ₂/λ₁)·sin(θ)) − 2θ',
              notes:
                'Strips the 0.5-intensity Kα₂ doublet for Cu (1.54056/1.54439 Å), Co (1.78897/1.79285 Å), and Mo (0.70930/0.71359 Å) after subtracting constant floor.',
            },
            {
              name: 'Lattice Parameter OLS Refinement (1/d²)',
              formula:
                'Cubic: (h²+k²+l²)/a²  |  Hex: (4/3)(h²+hk+k²)/a² + l²/c²  |  Tet: (h²+k²)/a² + l²/c²  |  Ortho: h²/a² + k²/b² + l²/c²',
              notes:
                'Solves linear normal equations (XᵀX)β = Xᵀy for y = 1/d² and propagates standard error σ_L = (L³/2)·σ_(1/L²).',
            },
            {
              name: 'Multi-Peak Pseudo-Voigt Deconvolution',
              formula:
                'I_fit(2θ) = B(2θ) + Σ_{m=1}^{K} A_m · [η_m·L_m(2θ) + (1−η_m)·G_m(2θ)],   K ∈ {1, 2, 3}',
              notes:
                'Optimized via damped Gauss-Newton (Levenberg-Marquardt) over center, amplitude, FWHM, and mixing factor η; analytical area integrates Gaussian and Lorentzian weights.',
            },
            {
              name: 'Crystallinity Index (Rolling-Minimum Halo Method)',
              formula: 'CI (%) = (Area_crystalline / Area_total) × 100',
              notes:
                'Area_total integrates above the 2nd-percentile floor; Area_crystalline integrates above a smoothed ±3.5° rolling-minimum amorphous halo baseline.',
            },
            {
              name: 'Triclinic CIF Structure Factor & Lorentz-Polarization',
              formula:
                'F(hkl) = Σ_j occ_j·Z_j·exp(−2.5·s²)·exp(2πi(hx_j+ky_j+lz_j)),   I ∝ |F|²·(1+cos²2θ)/(sin²θ·cosθ)',
              notes: `Uses exact atomic numbers Z (H–U) with exponential form-factor decay B_eff = ${FORM_FACTOR_B_EFF.toFixed(
                1
              )} Å² and general triclinic reciprocal metric tensor.`,
            },
            {
              name: 'Scherrer & Williamson-Hall Models',
              formula:
                'D = (K·λ_nm)/(β_rad·cosθ),   β_rad·cosθ = (K·λ_nm / D_WH) + 4·ε·sinθ',
              notes:
                'Supports Gaussian √(β²−βᵢ²) and linear (β−βᵢ) instrumental broadening corrections.',
            },
          ]}
          assumptions={[
            'Crystallinity Index (CI) via rolling-minimum amorphous halo subtraction provides a consistent comparative metric across samples measured under identical 2θ ranges and slits; absolute crystallinity depends on background scatter, air/holder scattering, and choice of halo window width (±3.5°).',
            'Rachinger K-alpha2 stripping assumes an ideal Kα₂/Kα₁ intensity ratio of 0.5 and uniform step spacing; noisy scans benefit from applying 5-pt or 9-pt Savitzky-Golay smoothing prior to stripping.',
            'Lattice parameter refinement assumes negligible zero-shift / sample-displacement error; large systematic Δ2θ trends versus 2θ indicate sample height offset.',
            'CIF powder XRD stick simulation uses f_j(s) = Z_j·exp(−2.5·s²) for H–U, neglecting anomalous dispersion and anisotropic thermal displacement.',
          ]}
        />
      ),
    },
  ];

  return (
    <ModuleWorkbench
      datasetHeader={
        <PinnedDatasetHeader
          presetAriaLabel="Primary XRD Preset"
          presetValue={primarySlot.presetId ?? '__custom__'}
          presetOptions={XRD_PRESETS.map((p) => ({ id: p.id, label: p.name }))}
          customLabel={primarySlot.label}
          onSelectPreset={handleSelectPrimaryPreset}
          uploadHint=".xy, .csv, .ras, .txt"
          moduleHint="xrd"
          activeUpload={primarySlot.uploaded}
          onDataLoaded={handleUploadPrimary}
          onClearUpload={() => handleSelectPrimaryPreset(XRD_PRESETS[0].id)}
        />
      }
      analyzeTabContent={analyzeInspector}
      libraryTabContent={libraryInspector}
      libraryBadgeCount={libraryBadgeCount}
      inspectorTab={inspectorTab}
      onInspectorTabChange={setInspectorTab}
    >
      <KpiStrip items={kpiItems} />

      <SplitPane
        storageKey="xrd"
        defaultRatio={0.52}
        top={
          <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg-canvas)] overflow-hidden">
            {((!peakAnalysis.valid && peakAnalysis.error) ||
              (peakAnalysis.valid && peakAnalysis.warning && deconvPeakCount === 1) ||
              (deconvPeakCount > 1 && deconvolution && !deconvolution.valid && deconvolution.error)) && (
              <div className="px-4 pt-2 space-y-1.5 shrink-0">
                {!peakAnalysis.valid && peakAnalysis.error && (
                  <InlineNotice tone="error" title="Peak Window" message={peakAnalysis.error} />
                )}
                {peakAnalysis.valid && peakAnalysis.warning && deconvPeakCount === 1 && (
                  <InlineNotice tone="warning" title="Resolution Limit" message={peakAnalysis.warning} />
                )}
                {deconvPeakCount > 1 && deconvolution && !deconvolution.valid && deconvolution.error && (
                  <InlineNotice tone="warning" title="Deconvolution" message={deconvolution.error} />
                )}
              </div>
            )}

            <ScientificPlot
              frameless
              fillHeight
              title="Powder X-Ray Diffraction Pattern"
              subtitle={`${primarySlot.label} · ${activeRadLabel}${
                Math.abs(zeroOffsetDeg) > 1e-4
                  ? ` · Δ2θ ${zeroOffsetDeg >= 0 ? '+' : ''}${zeroOffsetDeg.toFixed(3)}°`
                  : ''
              }${sgWindow > 0 ? ` · SG ${sgWindow}-pt` : ''}${
                stripKAlpha2 ? ' · Kα₂ stripped' : ''
              }${
                baselineMode !== 'none'
                  ? ` · ${
                      baselineMode === 'snip'
                        ? `SNIP(m=${snipWindow})`
                        : baselineMode === 'anchor-spline'
                        ? `Spline(${splineAnchors})`
                        : 'Piecewise'
                    }`
                  : ''
              }${
                derivedSub.active && derivedSub.ready
                  ? ` · d-XRD (k=${formatFixed(derivedSub.scale, 2)}${
                      derivedSub.isExploratoryCif ? ', CIF Sim' : ''
                    })`
                  : ''
              }`}
              headerRight={
                <div className="flex items-center gap-1.5">
                  <div
                    role="group"
                    aria-label="X-axis coordinate"
                    className="inline-flex items-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-subtle)] p-0.5"
                  >
                    {(
                      [
                        { id: 'twoTheta', label: '2θ' },
                        { id: 'd', label: 'd' },
                        { id: 'q', label: 'Q' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`xrd-xaxis-${opt.id}`}
                        aria-pressed={xAxisMode === opt.id}
                        onClick={() => setXAxisMode(opt.id)}
                        className={`min-h-[24px] min-w-[24px] inline-flex items-center justify-center px-1.5 text-[10.5px] font-mono rounded-[2px] transition-colors ${
                          xAxisMode === opt.id
                            ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)] font-semibold'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div
                    role="group"
                    aria-label="Y-axis intensity scale"
                    className="inline-flex items-center rounded-[var(--radius-control)] border border-[var(--border-control)] bg-[var(--bg-subtle)] p-0.5"
                  >
                    {(
                      [
                        { id: 'linear', label: 'Lin' },
                        { id: 'sqrt', label: '√I' },
                        { id: 'log', label: 'Log' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`xrd-yscale-${opt.id}`}
                        aria-pressed={yScaleMode === opt.id}
                        onClick={() => setYScaleMode(opt.id)}
                        className={`min-h-[24px] min-w-[24px] inline-flex items-center justify-center px-1.5 text-[10.5px] font-mono rounded-[2px] transition-colors ${
                          yScaleMode === opt.id
                            ? 'bg-[var(--cta-bg)] text-[var(--cta-fg)] font-semibold'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              }
              toolbarBeforeExport={
                <FigureStylePopover
                  moduleId="xrd"
                  isStacked={isWaterfallStacked}
                  loadedRefPhaseCount={loadedRefPhases.length}
                  activePeakTwoTheta={peakAnalysis.valid ? peakAnalysis.twoTheta0 : undefined}
                  activePeakHkl={
                    peakAnalysis.valid
                      ? matchNearestHkl(peakAnalysis.twoTheta0, 0.3) ?? undefined
                      : undefined
                  }
                  activePeakWindow={peakMax > peakMin ? [peakMin, peakMax] : undefined}
                  xAxisIsTwoTheta={xAxisMode === 'twoTheta'}
                />
              }
              publicationStyle={(() => {
                // Multi-phase symbol stamps (±0.25° match against visible loaded COD/.cif phases)
                let stampedPhaseSymbols: PlotPublicationStyle['stampedPhaseSymbols'];
                let phaseSymbolKey: PlotPublicationStyle['phaseSymbolKey'];
                if (figureStyle.stampPhaseSymbols && projectedCodPhases.length > 0) {
                  const visiblePhaseInputs = projectedCodPhases
                    .filter((item) => item.phase.visible && item.projected.length > 0)
                    .map((item, idx) => ({
                      id: item.phase.id,
                      label: item.phase.codId
                        ? `${item.phase.formula} (COD ${item.phase.codId})`
                        : item.phase.formula,
                      color: item.phase.color,
                      symbol: item.phase.symbol ?? pickDefaultPhaseSymbol(idx),
                      peakTwoThetas: item.projected.map((p) => p.twoTheta),
                    }));
                  const primaryPlottedData = plotSeries[0]?.points ?? [];
                  const matched = matchPhaseSymbolsToPeaks(
                    detectedPeaks.map((pk) => ({
                      id: pk.id,
                      twoTheta: pk.twoTheta,
                      intensity: pk.amplitude,
                    })),
                    visiblePhaseInputs,
                    0.25
                  );
                  stampedPhaseSymbols = matched
                    .map((st) => {
                      const xVal = transformXrdX(st.twoTheta, xAxisMode, activeLambda);
                      if (xVal === null) return null;
                      // Snap Y to actual plotted apex near xVal so symbols track Linear/√I/Log10 & normalization
                      let apexY = st.intensity;
                      if (primaryPlottedData.length > 0) {
                        const tol = xAxisMode === 'twoTheta' ? 0.3 : 0.08;
                        let bestY = -Infinity;
                        for (let i = 0; i < primaryPlottedData.length; i++) {
                          if (Math.abs(primaryPlottedData[i].x - xVal) <= tol) {
                            if (primaryPlottedData[i].y > bestY) bestY = primaryPlottedData[i].y;
                          }
                        }
                        if (Number.isFinite(bestY)) apexY = bestY;
                      }
                      return { ...st, twoTheta: xVal, intensity: apexY };
                    })
                    .filter((s): s is NonNullable<typeof s> => s !== null);
                  phaseSymbolKey = visiblePhaseInputs.map((p) => ({
                    id: p.id,
                    symbol: p.symbol,
                    label: p.label,
                    color: p.color,
                  }));
                }

                // Project Zoom Inset bounds onto active X-axis
                const insetX1 = transformXrdX(figureStyle.zoomInset.minTwoTheta, xAxisMode, activeLambda);
                const insetX2 = transformXrdX(figureStyle.zoomInset.maxTwoTheta, xAxisMode, activeLambda);
                const zoomInset =
                  figureStyle.zoomInset.enabled && insetX1 !== null && insetX2 !== null
                    ? {
                        enabled: true,
                        minX: Math.min(insetX1, insetX2),
                        maxX: Math.max(insetX1, insetX2),
                        corner: figureStyle.zoomInset.corner,
                        showCalloutBox: figureStyle.zoomInset.showCalloutBox,
                      }
                    : undefined;

                // Project X-axis breaks onto active X-axis
                const projectedBreaks = figureStyle.axisBreaksEnabled
                  ? figureStyle.axisBreaks
                      .map((b) => {
                        const x1 = transformXrdX(b.start, xAxisMode, activeLambda);
                        const x2 = transformXrdX(b.end, xAxisMode, activeLambda);
                        if (x1 === null || x2 === null) return null;
                        return { start: Math.min(x1, x2), end: Math.max(x1, x2) };
                      })
                      .filter((b): b is { start: number; end: number } => b !== null)
                  : [];

                return {
                  preset: figureStyle.preset,
                  axisBox: figureStyle.axisBox,
                  mirroredTicks: figureStyle.mirroredTicks,
                  tickDirection: figureStyle.tickDirection,
                  minorTicks: figureStyle.minorTicks,
                  gridlines: figureStyle.gridlines,
                  hideYNumbers: figureStyle.hideYNumbers,
                  frameStrokeWidth: figureStyle.frameStrokeWidth,
                  fontFamily: figureStyle.fontFamily,
                  fontScale: figureStyle.fontScale,
                  panelLabel: figureStyle.panelLabel,
                  panelLabelPlacement: figureStyle.panelLabelPlacement,
                  legendPlacement: figureStyle.legendPlacement,
                  hklOrientation: figureStyle.hklOrientation,
                  refTrackStyle: figureStyle.refTrackStyle,
                  stampedPhaseSymbols,
                  phaseSymbolKey,
                  zoomInset,
                  axisBreaksEnabled: figureStyle.axisBreaksEnabled,
                  axisBreaks: projectedBreaks,
                };
              })()}
              xLabel={
                xAxisMode === 'd'
                  ? 'd-spacing (Å, descending)'
                  : xAxisMode === 'q'
                  ? 'Scattering Vector Q (Å⁻¹)'
                  : `2θ (degrees, ${activeRadLabel.split(' ')[0]} Kα)`
              }
              yLabel={figureStyle.hideYNumbers ? 'Intensity (a.u.)' : yAxisLabel}
              yScale={yScaleMode}
              reverseX={xAxisMode === 'd'}
              xTickDecimals={xAxisMode === 'twoTheta' ? 1 : 2}
              series={plotSeries}
              legendToggleSeries={legendToggleSeries}
              splitLowerPane={splitLowerPane}
              residualSeries={residualSubAxisSeries}
              height={425}
              defaultYDomain={primaryYDomain}
              highlightRange={(() => {
                if (!showPeakFitOverlay || peakMax <= peakMin) return undefined;
                const x1 = transformXrdX(peakMin, xAxisMode, activeLambda);
                const x2 = transformXrdX(peakMax, xAxisMode, activeLambda);
                if (x1 === null || x2 === null) return undefined;
                return {
                  min: Math.min(x1, x2),
                  max: Math.max(x1, x2),
                  label: 'Peak Fit Window',
                };
              })()}
              onRangeSelect={(lo, hi) => {
                const tt1 = inverseTransformXrdX(lo, xAxisMode, activeLambda);
                const tt2 = inverseTransformXrdX(hi, xAxisMode, activeLambda);
                if (tt1 === null || tt2 === null) return;
                const minTt = Math.min(tt1, tt2);
                const maxTt = Math.max(tt1, tt2);
                setPeakMin(Number(Math.max(dataBounds.minX, minTt).toFixed(2)));
                setPeakMax(Number(Math.min(dataBounds.maxX, maxTt).toFixed(2)));
              }}
              rangeSelectLabel="Select Fit Window"
              formatCrosshairX={(xVal) => {
                const tt = inverseTransformXrdX(xVal, xAxisMode, activeLambda);
                if (tt === null || !Number.isFinite(tt)) return `${xVal.toFixed(3)}`;
                const d = computeDSpacing(tt, activeLambda);
                const q = twoThetaToQ(tt, activeLambda);
                return `2θ: ${tt.toFixed(2)}° · d: ${
                  d !== null && Number.isFinite(d) ? d.toFixed(3) : '—'
                } Å · Q: ${q !== null && Number.isFinite(q) ? q.toFixed(3) : '—'} Å⁻¹`;
              }}
              snapPeaks={detectedPeaks
                .map((pk) => {
                  const xPos = transformXrdX(pk.twoTheta, xAxisMode, activeLambda);
                  if (xPos === null) return null;
                  const hkl = matchNearestHkl(pk.twoTheta, 0.3);
                  return {
                    x: xPos,
                    label: hkl ? `${hkl} ${pk.twoTheta.toFixed(2)}°` : `${pk.twoTheta.toFixed(2)}°`,
                  };
                })
                .filter((v): v is { x: number; label: string } => v !== null)}
              guideLines={(() => {
                const guides: PlotGuideLine[] = [];
                if (
                  !isSplitDxrd &&
                  yScaleMode !== 'log' &&
                  ((showPeakFitOverlay &&
                    deconvPeakCount > 1 &&
                    deconvolution?.valid &&
                    !showFitResidualSubAxis) ||
                    (derivedSub.active && derivedSub.ready && derivedSub.hasNegativeResiduals))
                ) {
                  guides.push({ axis: 'y', value: 0, color: '#D4D4CE', dashed: false });
                }
                for (const sg of figureStyle.shiftGuides) {
                  const xPos = transformXrdX(sg.twoTheta, xAxisMode, activeLambda);
                  if (xPos !== null) {
                    guides.push({
                      axis: 'x',
                      value: xPos,
                      label: sg.label,
                      color: sg.color ?? '#575753',
                      dashed: true,
                    });
                  }
                }
                return guides;
              })()}
              annotations={(() => {
                if (!showPeakFitOverlay || isSplitDxrd || deconvPeakCount !== 1 || !peakAnalysis.valid) {
                  return [];
                }
                const xPos = transformXrdX(peakAnalysis.twoTheta0, xAxisMode, activeLambda);
                if (xPos === null) return [];
                return [
                  {
                    x: xPos,
                    y:
                      (peakAnalysis.baselineLeft.y + peakAnalysis.baselineRight.y) / 2 +
                      peakAnalysis.amplitude,
                    label: `2θ₀ = ${peakAnalysis.twoTheta0.toFixed(2)}°`,
                    color: '#C81E1E',
                  },
                ];
              })()}
              svgFilename={`phaselab_xrd_${sanitizeFilename(primarySlot.label)}.svg`}
              csvExport={csvExport}
              testId="xrd-primary-plot"
            />
          </div>
        }
        bottom={
          <AnalysisDock
            tabs={dockTabs}
            activeTabId={dockTab}
            onChangeTab={(id) => setDockTab(id as 'fit' | 'wh' | 'lattice' | 'equations')}
            ariaLabel="XRD secondary analysis views"
          />
        }
      />
    </ModuleWorkbench>
  );
};
