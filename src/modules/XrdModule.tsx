import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Crosshair, ListPlus, Plus, Trash2, X } from 'lucide-react';
import { XRD_PRESETS } from '../data/presets';
import {
  RADIATION_WAVELENGTHS,
  computeDSpacing,
  convertTwoThetaWavelength,
  createWhPeakEntry,
  parseHklString,
  type BaselineMode,
  type BroadeningCorrectionMode,
  type CrystalSystem,
  type PeakProfileModel,
  type RadiationSource,
  type SavitzkyGolayWindow,
  type WhPeakEntry,
} from '../math/xrd';
import {
  XRD_SUPPORT_PRESETS,
  autoFitSupportSubtraction,
  type SupportSourceMode,
  type XrdSupportSubtractionState,
} from '../math/xrdSubtraction';
import { FORM_FACTOR_B_EFF } from '../math/cifXrd';
import type { Point2D } from '../math/regression';
import { formatFixed, formatR2 } from '../utils/formatters';
import { sanitizeFilename } from '../utils/plotExport';
import {
  ScientificPlot,
  type PlotLegendToggle,
  type PlotSeries,
  type StickMetadata,
} from '../components/ScientificPlot';
import { DataUploader, type UploadedDataset } from '../components/DataUploader';
import {
  CodReferencePanel,
  REFERENCE_PHASE_COLORS,
  type LoadedReferencePhase,
} from '../components/CodReferencePanel';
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

const SERIES_COLORS = ['#1E3A5F', '#0F766E', '#B45309'];
const DECONV_SUBPEAK_COLORS = ['#0F766E', '#B45309', '#6D28D9'];

function defaultCrystalSystemForPreset(presetId: string | null): CrystalSystem {
  if (presetId === 'licoo2') return 'hexagonal';
  return 'cubic';
}

interface XrdModuleProps {
  requestedSubTab?: { moduleId: string; subTab: string; seq: number } | null;
}

export const XrdModule: React.FC<XrdModuleProps> = ({ requestedSubTab }) => {
  const { modules, derived, setXrdState } = useWorkspace();
  const [dockTab, setDockTab] = useState<'fit' | 'wh' | 'lattice' | 'equations'>('fit');
  const [inspectorTab, setInspectorTab] = useState<'analyze' | 'library'>('analyze');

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
    sgWindow,
    stripKAlpha2,
    baselineMode,
    normalize,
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
    shapeFactorK,
    ratioPeakAId,
    ratioPeakBId,
    whPeaks,
    crystalSystem,
    loadedRefPhases,
    supportSubtraction: supportSub,
  } = xrdState;

  const setDatasets = (u: XrdDatasetSlot[] | ((prev: XrdDatasetSlot[]) => XrdDatasetSlot[])) =>
    setXrdState((prev) => ({ ...prev, datasets: typeof u === 'function' ? u(prev.datasets) : u }));
  const setSourceRad = (v: RadiationSource) => setXrdState((p) => ({ ...p, sourceRad: v }));
  const setConvertWavelength = (v: boolean) => setXrdState((p) => ({ ...p, convertWavelength: v }));
  const setTargetRad = (v: RadiationSource) => setXrdState((p) => ({ ...p, targetRad: v }));
  const setSgWindow = (v: SavitzkyGolayWindow) => setXrdState((p) => ({ ...p, sgWindow: v }));
  const setStripKAlpha2 = (v: boolean) => setXrdState((p) => ({ ...p, stripKAlpha2: v }));
  const setBaselineMode = (v: BaselineMode) => setXrdState((p) => ({ ...p, baselineMode: v }));
  const setNormalize = (v: boolean) => setXrdState((p) => ({ ...p, normalize: v }));
  const setVerticalOffset = (v: number) => setXrdState((p) => ({ ...p, verticalOffset: v }));
  const setShowRefSticks = (v: boolean) => setXrdState((p) => ({ ...p, showRefSticks: v }));
  const setShowAmorphousHalo = (v: boolean) => setXrdState((p) => ({ ...p, showAmorphousHalo: v }));
  const setProminencePct = (v: number) => setXrdState((p) => ({ ...p, prominencePct: v }));
  const setPeakMin = (v: number) => setXrdState((p) => ({ ...p, peakMin: v }));
  const setPeakMax = (v: number) => setXrdState((p) => ({ ...p, peakMax: v }));
  const setDeconvPeakCount = (v: 1 | 2 | 3) => setXrdState((p) => ({ ...p, deconvPeakCount: v }));
  const setProfileModel = (v: PeakProfileModel) => setXrdState((p) => ({ ...p, profileModel: v }));
  const setEta = (v: number) => setXrdState((p) => ({ ...p, eta: v }));
  const setBetaInst = (v: number) => setXrdState((p) => ({ ...p, betaInst: v }));
  const setCorrMode = (v: BroadeningCorrectionMode) => setXrdState((p) => ({ ...p, corrMode: v }));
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
    primarySlot,
    primaryPreset,
    processedSlots,
    primaryPts,
    supportSubtraction: derivedSub,
    dataBounds,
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

  // Build built-in preset reference sticks converted to active display wavelength
  const refStickSeries = useMemo<PlotSeries | null>(() => {
    if (!showRefSticks || !primaryPreset) return null;
    const cuLambda = RADIATION_WAVELENGTHS.Cu.lambdaAngstrom;
    const points: Point2D[] = [];
    const stickLabels: string[] = [];
    const stickMeta: StickMetadata[] = [];
    for (const st of primaryPreset.referenceSticks) {
      const xPos = convertTwoThetaWavelength(st.twoThetaCu, cuLambda, activeLambda);
      if (xPos !== null && xPos >= dataBounds.minX && xPos <= dataBounds.maxX) {
        points.push({ x: xPos, y: st.relIntensity });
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
      color: '#5A6070',
      type: 'sticks',
      strokeWidth: 1.4,
      opacity: 0.8,
      includeInAutoScale: false,
      showInLegend: false,
    };
  }, [showRefSticks, primaryPreset, activeLambda, dataBounds]);

  const codStickSeriesList = useMemo<PlotSeries[]>(() => {
    const out: PlotSeries[] = [];
    for (const { phase, projected } of projectedCodPhases) {
      if (!phase.visible || projected.length === 0) continue;
      out.push({
        id: phase.id,
        label: phase.codId ? `${phase.formula} (COD ${phase.codId})` : `${phase.formula} (CIF)`,
        points: projected.map((p) => ({ x: p.twoTheta, y: p.intensity / 100 })),
        stickLabels: projected.map((p) => p.hkl),
        stickMeta: projected.map((p) => ({
          formula: phase.formula,
          hkl: p.hkl,
          d: p.d,
          relIntensityPct: p.intensity,
        })),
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
  }, [projectedCodPhases]);

  const legendToggleSeries = useMemo<PlotLegendToggle[]>(() => {
    const toggles: PlotLegendToggle[] = [];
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
  }, [primaryPreset, showRefSticks, loadedRefPhases]);

  // Build SVG plot series
  const plotSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [];
    const showDxrdOverlays = derivedSub.active && derivedSub.ready && supportSub.showOverlay;

    if (showDxrdOverlays && derivedSub.originalPoints.length > 0) {
      list.push({
        id: 'dxrd-original',
        label: `${primarySlot.label} (Original)`,
        points: derivedSub.originalPoints,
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
        points: derivedSub.scaledSupportPoints,
        color: '#B45309',
        type: 'line',
        strokeWidth: 1.3,
        dashed: true,
        opacity: 0.7,
      });
    }

    processedSlots.forEach((item, idx) => {
      list.push({
        id: item.slot.id,
        label:
          idx === 0
            ? derivedSub.active && derivedSub.ready
              ? `${item.slot.label} (d-XRD)`
              : item.slot.label
            : `${item.slot.label}${verticalOffset > 0 ? ` (+${verticalOffset * idx}%)` : ''}`,
        points: item.displayPts,
        color: SERIES_COLORS[idx % SERIES_COLORS.length],
        type: 'line',
        strokeWidth: idx === 0 ? 1.7 : 1.4,
      });
    });

    if (showAmorphousHalo && crystallinity.valid && crystallinity.amorphousBaseline.length > 0) {
      list.push({
        id: 'amorphous-halo',
        label: 'Amorphous Halo Baseline',
        points: crystallinity.amorphousBaseline,
        color: '#6D28D9',
        type: 'line',
        strokeWidth: 1.25,
        dashed: true,
        opacity: 0.8,
        includeInAutoScale: false,
      });
    }

    if (deconvPeakCount > 1 && deconvolution?.valid) {
      list.push({
        id: 'deconv-baseline',
        label: 'Local Baseline',
        points: deconvolution.baselineCurve,
        color: '#8A8A84',
        type: 'line',
        strokeWidth: 1.1,
        dashed: true,
        showInLegend: false,
        includeInAutoScale: false,
      });

      deconvolution.components.forEach((comp, idx) => {
        list.push({
          id: `deconv-sub-${comp.index}`,
          label: `Peak ${comp.index} (${comp.twoTheta0.toFixed(2)}°)`,
          points: comp.curve,
          color: DECONV_SUBPEAK_COLORS[idx % DECONV_SUBPEAK_COLORS.length],
          type: 'line',
          strokeWidth: 1.4,
          dashed: true,
          opacity: 0.9,
          includeInAutoScale: false,
        });
      });

      list.push({
        id: 'deconv-composite',
        label: `Composite (${deconvPeakCount}-Peak Fit)`,
        points: deconvolution.compositeCurve,
        color: '#C81E1E',
        type: 'line',
        strokeWidth: 2,
        includeInAutoScale: false,
      });

      if (deconvolution.residualCurve.length > 0) {
        list.push({
          id: 'deconv-residual',
          label: 'Residual (I_obs − I_fit)',
          points: deconvolution.residualCurve,
          color: '#575753',
          type: 'line',
          strokeWidth: 1.1,
          opacity: 0.85,
          includeInAutoScale: false,
        });
      }
    } else if (peakAnalysis.valid && peakAnalysis.fittedCurve.length > 0) {
      list.push({
        id: 'peak-baseline',
        label: 'Local Baseline',
        points: peakAnalysis.baselineCurve,
        color: '#8A8A84',
        type: 'line',
        strokeWidth: 1.1,
        dashed: true,
        showInLegend: false,
        includeInAutoScale: false,
      });
      list.push({
        id: 'peak-fit',
        label: `${
          profileModel === 'gaussian'
            ? 'Gaussian'
            : profileModel === 'lorentzian'
            ? 'Lorentzian'
            : `P-Voigt (η=${eta.toFixed(2)})`
        } Fit`,
        points: peakAnalysis.fittedCurve,
        color: '#C81E1E',
        type: 'line',
        strokeWidth: 2,
        includeInAutoScale: false,
      });
    }

    if (refStickSeries) {
      list.push(refStickSeries);
    }

    for (const cs of codStickSeriesList) {
      list.push(cs);
    }

    return list;
  }, [
    processedSlots,
    primarySlot.label,
    derivedSub,
    supportSub.showOverlay,
    verticalOffset,
    showAmorphousHalo,
    crystallinity,
    deconvPeakCount,
    deconvolution,
    peakAnalysis,
    profileModel,
    eta,
    refStickSeries,
    codStickSeriesList,
  ]);

  // Provide negative Y headroom when rendering multi-peak residual trace or honest un-clamped d-XRD residuals
  const primaryYDomain = useMemo<[number, number] | undefined>(() => {
    const hasDeconvRes = deconvPeakCount > 1 && Boolean(deconvolution?.valid);
    const hasDxrdNeg = derivedSub.active && derivedSub.ready && derivedSub.hasNegativeResiduals;
    if ((!hasDeconvRes && !hasDxrdNeg) || primaryPts.length === 0) {
      return undefined;
    }
    let maxY = 0;
    let minY = 0;
    for (const slot of processedSlots) {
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
    deconvPeakCount,
    deconvolution,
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
      return [...prev, { ...phase, color }];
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

    // If W-H table is currently empty, auto-populate from detected peaks first so Index W-H always works in one click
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
    if (datasets.length >= 3) return;
    const preset = XRD_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDatasets((prev) => [
      ...prev,
      {
        id: `slot-${Date.now()}`,
        label: preset.shortName,
        presetId: preset.id,
        uploaded: null,
        points: preset.points,
      },
    ]);
    if (verticalOffset === 0) setVerticalOffset(35);
  };

  const handleUploadComparison = (uploaded: UploadedDataset) => {
    if (datasets.length >= 3) return;
    setDatasets((prev) => [
      ...prev,
      {
        id: `slot-${Date.now()}`,
        label: uploaded.fileName.replace(/\.[^.]+$/, ''),
        presetId: null,
        uploaded,
        points: uploaded.points,
      },
    ]);
    if (verticalOffset === 0) setVerticalOffset(35);
  };

  const handleRemoveComparison = (id: string) => {
    setDatasets((prev) => prev.filter((d) => d.id !== id));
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
        anchorWindow: supportSub.useAnchorWindow
          ? [supportSub.anchorMin, supportSub.anchorMax]
          : null,
        clampNegative: supportSub.clampNegative,
      }
    );
    const nextScale = Math.max(0, Math.min(2, Number(fit.scale.toFixed(3))));
    const nextShift = Math.max(-0.5, Math.min(0.5, Number(fit.shift.toFixed(3))));
    updateSupportSub({ scale: nextScale, shiftDeg: nextShift });
    showToast({
      message: `Auto-fit d-XRD: k = ${formatFixed(nextScale, 3)}, Δ2θ = ${formatFixed(nextShift, 3)}°`,
    });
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

  const kpiItems: KpiItem[] = [
    {
      label: 'Peak Center (2θ₀)',
      value: display.twoTheta0,
      unit: '°',
      detail:
        deconvPeakCount > 1 && deconvolution?.valid
          ? `${deconvPeakCount}-Pk R² = ${display.deconvR2}`
          : peakAnalysis.valid
          ? `Fit R² = ${display.fitR2}`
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
          ? `β_corr = ${display.fwhmCorr}°`
          : `β_inst = ${formatFixed(betaInst, 2)}°`,
    },
    {
      label: 'Scherrer Size (D)',
      value: display.scherrerSize,
      unit: 'nm',
      detail: `K = ${formatFixed(shapeFactorK, 2)} · ${corrMode === 'gaussian' ? 'Gauss' : 'Linear'}`,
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
      ['Savitzky-Golay Smoothing', sgWindow === 0 ? 'None' : `${sgWindow}-pt quadratic`],
      ['Rachinger K-alpha2 Stripping', stripKAlpha2 ? 'Enabled' : 'Disabled'],
      ['Baseline Subtraction', baselineMode],
      ['Normalized (0-1)', normalize ? 'Yes' : 'No'],
      ...(isDxrd
        ? ([
            [
              'Support Subtraction (d-XRD)',
              derivedSub.isExploratoryCif
                ? `Active — Simulated CIF (Exploratory): ${derivedSub.sourceLabel}`
                : `Active — Bare Support Scan: ${derivedSub.sourceLabel}`,
            ],
            ['Support Scale Factor (k)', derivedSub.scale.toFixed(4)],
            ['Support 2theta Shift (deg)', derivedSub.shiftDeg.toFixed(4)],
            ['Clamp Negative Values', supportSub.clampNegative ? 'Yes' : 'No'],
          ] as Array<[string, string]>)
        : []),
      ['Crystallinity Index (%)', crystallinity.valid ? crystallinity.ciPct.toFixed(2) : 'N/A'],
      ['Peak Window (2theta deg)', `${peakMin.toFixed(2)} - ${peakMax.toFixed(2)}`],
      ['Peak Center 2theta_0 (deg)', peakAnalysis.valid ? peakAnalysis.twoTheta0.toFixed(4) : 'N/A'],
      ['d-Spacing (A)', peakAnalysis.valid ? peakAnalysis.dSpacing.toFixed(5) : 'N/A'],
      ['FWHM Observed (deg)', peakAnalysis.valid ? peakAnalysis.fwhmObs.toFixed(4) : 'N/A'],
      ['FWHM Corrected (deg)', peakAnalysis.fwhmCorr !== null ? peakAnalysis.fwhmCorr.toFixed(4) : 'N/A'],
      [
        'Scherrer Crystallite Size D (nm)',
        peakAnalysis.scherrerSizeNm !== null ? peakAnalysis.scherrerSizeNm.toFixed(2) : 'N/A',
      ],
      ['Profile Fit R^2', peakAnalysis.valid ? peakAnalysis.fitRSquared.toFixed(5) : 'N/A'],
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
    sgWindow,
    stripKAlpha2,
    baselineMode,
    normalize,
    derivedSub,
    supportSub.clampNegative,
    crystallinity,
    peakMin,
    peakMax,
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
      <InspectorAccordion title="Radiation & Preprocessing" defaultOpen>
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

          <label className="flex items-center justify-between gap-2 text-xs text-[#141413] cursor-pointer">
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

          <label className="flex items-center justify-between gap-2 text-xs text-[#141413] cursor-pointer">
            <span>Strip K-alpha2 doublet</span>
            <input
              type="checkbox"
              checked={stripKAlpha2}
              onChange={(e) => setStripKAlpha2(e.target.checked)}
              className="w-3.5 h-3.5"
            />
          </label>

          <div>
            <span className="block text-[11px] text-[#575753] mb-1">Baseline Subtraction</span>
            <SegmentedControl
              ariaLabel="Baseline subtraction mode"
              value={baselineMode}
              onChange={setBaselineMode}
              options={[
                { value: 'none', label: 'None' },
                { value: 'piecewise-linear', label: 'Piecewise Linear' },
              ]}
            />
          </div>

          <label className="flex items-center justify-between gap-2 text-xs text-[#141413] cursor-pointer">
            <span>Reference (hkl) Stick Overlay</span>
            <input
              type="checkbox"
              checked={showRefSticks}
              disabled={!primaryPreset}
              onChange={(e) => setShowRefSticks(e.target.checked)}
              className="w-3.5 h-3.5"
            />
          </label>

          <label className="flex items-center justify-between gap-2 text-xs text-[#141413] cursor-pointer">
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
          <label className="flex items-center justify-between gap-2 text-xs font-medium text-[var(--ink-primary)] cursor-pointer">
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
                { value: 'scan', label: 'Upload Scan' },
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
                    className="p-0.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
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

          <button
            type="button"
            data-testid="xrd-dxrd-autofit"
            onClick={handleAutoFitSupport}
            disabled={!supportSub.enabled || !derivedSub.ready}
            className="w-full h-7 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] disabled:opacity-45 rounded-[var(--radius-control)] transition-colors"
          >
            <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Auto-Fit k &amp; Δ2θ</span>
          </button>

          <label className="flex items-center justify-between gap-2 text-xs text-[var(--ink-primary)] cursor-pointer">
            <span>Anchor Window (Support-Only Region)</span>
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

          <div className="space-y-1.5 pt-0.5">
            <label className="flex items-center justify-between gap-2 text-xs text-[var(--ink-primary)] cursor-pointer">
              <span>Show Original &amp; Support Overlay</span>
              <input
                type="checkbox"
                data-testid="xrd-dxrd-overlay-toggle"
                checked={supportSub.showOverlay}
                onChange={(e) => updateSupportSub({ showOverlay: e.target.checked })}
                className="w-3.5 h-3.5"
              />
            </label>

            <label className="flex items-center justify-between gap-2 text-xs text-[var(--ink-primary)] cursor-pointer">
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

          {derivedSub.active && derivedSub.overSubtractionWarning && (
            <InlineNotice
              tone="warning"
              title="Over-Subtraction"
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
          <SegmentedControl
            ariaLabel="Peak profile model"
            value={profileModel}
            onChange={setProfileModel}
            options={[
              { value: 'gaussian', label: 'Gaussian' },
              { value: 'lorentzian', label: 'Lorentzian' },
              { value: 'pseudo-voigt', label: 'P-Voigt' },
            ]}
          />
        </div>

        {profileModel === 'pseudo-voigt' && (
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
        onRemovePhase={handleRemoveCodPhase}
        onIndexWhWithPhase={handleIndexWhWithPhase}
      />

      <InspectorAccordion
        title="Multi-Pattern Comparison"
        defaultOpen
        meta={
          <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
            {datasets.length}/3
          </span>
        }
      >
        {datasets.length > 1 && (
          <div className="space-y-1.5">
            {datasets.slice(1).map((slot, i) => (
              <div
                key={slot.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white border border-[#E4E4E0] rounded text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: SERIES_COLORS[(i + 1) % SERIES_COLORS.length] }}
                  />
                  <span className="truncate font-medium text-[#141413]">{slot.label}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveComparison(slot.id)}
                  aria-label={`Remove comparison dataset ${slot.label}`}
                  className="text-[var(--ink-secondary)] hover:text-[var(--status-error)] min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-[var(--radius-control)]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {datasets.length < 3 && (
          <div className="space-y-2">
            <select
              aria-label="Add comparison preset"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  handleAddComparisonPreset(e.target.value);
                  e.target.value = '';
                }
              }}
              className="w-full h-7 px-2 text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
            >
              <option value="" disabled>
                + Add comparison preset...
              </option>
              {XRD_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <DataUploader
              label="Upload Comparison Pattern"
              hint="Overlay up to 3 datasets"
              moduleHint="xrd"
              onDataLoaded={handleUploadComparison}
              compact
            />
          </div>
        )}

        <div className="space-y-2 pt-1">
          <NumericSlider
            id="xrd-offset"
            label="Vertical Waterfall Offset"
            value={verticalOffset}
            min={0}
            max={120}
            step={5}
            unit="%"
            decimals={0}
            onChange={setVerticalOffset}
          />
          <label className="flex items-center justify-between gap-2 text-xs text-[#141413] cursor-pointer">
            <span>Normalize Intensity (0–1)</span>
            <input
              type="checkbox"
              checked={normalize}
              onChange={(e) => setNormalize(e.target.checked)}
              className="w-3.5 h-3.5"
            />
          </label>
        </div>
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
                    Levenberg-Marquardt decomposition · [{peakMin.toFixed(2)}°, {peakMax.toFixed(2)}°]
                  </p>
                </div>
                <div className="flex items-center gap-3 font-mono text-xs tabular-nums text-[var(--ink-secondary)]">
                  <span>
                    R² = <strong className="text-[var(--ink-primary)]">{display.deconvR2}</strong>
                  </span>
                  <span>
                    RMSE = <strong className="text-[var(--ink-primary)]">{formatFixed(deconvolution.rmseIntensity, 2)}</strong>
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-hairline)] text-[10.5px] tracking-[0.02em] text-[var(--ink-secondary)] bg-[var(--bg-canvas)]">
                      <th className="py-1.5 pl-4 pr-2 font-medium">Component</th>
                      <th className="py-1.5 px-2 font-medium text-right">2θ₀ (°)</th>
                      <th className="py-1.5 px-2 font-medium text-right">d (Å)</th>
                      <th className="py-1.5 px-2 font-medium text-right">FWHM (°)</th>
                      <th className="py-1.5 px-2 font-medium text-right">η</th>
                      <th className="py-1.5 px-2 font-medium text-right">Area</th>
                      <th className="py-1.5 pl-2 pr-4 font-medium text-right">% Area</th>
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
                        <td className="py-1.5 px-2 text-right">{comp.fwhmObs.toFixed(3)}</td>
                        <td className="py-1.5 px-2 text-right text-[var(--ink-secondary)]">
                          {comp.eta.toFixed(2)}
                        </td>
                        <td className="py-1.5 px-2 text-right">{comp.area.toFixed(1)}</td>
                        <td className="py-1.5 pl-2 pr-4 text-right font-semibold">
                          {comp.areaPct.toFixed(1)}%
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
      content: (
        <section data-testid="xrd-wh-section" className="space-y-3">
          {whPeaks.length === 0 ? (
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
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[#575753]">
                  Edit <span className="font-mono text-[#141413]">(h, k, l)</span> indices below to feed ordinary least-squares lattice parameter refinement.
                </p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handleSendAllDetectedToWh}
                    disabled={detectedPeaks.length === 0}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium text-[#141413] bg-white hover:bg-[#EFEFEC] border border-[#D4D4CE] disabled:opacity-45 rounded transition-colors whitespace-nowrap"
                  >
                    <ListPlus className="w-3.5 h-3.5 text-[#575753]" aria-hidden="true" />
                    <span>Send All to W-H</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddWhPeak}
                    disabled={!peakAnalysis.valid || peakAnalysis.fwhmCorr === null}
                    className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] disabled:opacity-45 rounded transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Fitted Peak</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWhPeaks([])}
                    className="h-7 px-2.5 text-xs font-medium text-[#575753] hover:text-[#C81E1E] border border-[#D4D4CE] rounded bg-white whitespace-nowrap"
                  >
                    Clear ({whPeaks.length})
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                <div className="xl:col-span-7 space-y-3">
                  <div className="border border-[#E4E4E0] rounded overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#E4E4E0] bg-[#FAFAF9] text-[10.5px] tracking-[0.02em] text-[#575753]">
                          <th className="py-1.5 pl-3 pr-2 font-medium">h k l</th>
                          <th className="py-1.5 px-1.5 font-medium text-right">2θ₀ (°)</th>
                          <th className="py-1.5 px-1.5 font-medium text-right">d (Å)</th>
                          <th className="py-1.5 px-1.5 font-medium text-right">β_obs</th>
                          <th className="py-1.5 px-1.5 font-medium text-right">β_corr</th>
                          <th className="py-1.5 px-1.5 font-medium text-right">D (nm)</th>
                          <th className="py-1.5 pl-1.5 pr-3 font-medium text-right">Del</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E0] font-mono text-xs tabular-nums text-[#141413]">
                        {whPeaks.map((pk) => (
                          <tr key={pk.id} className="hover:bg-[#FAFAF9]">
                            <td className="py-1.5 pl-3 pr-2">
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
                                    className="w-8 h-6 px-1 text-center font-mono text-[11px] bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
                                  />
                                ))}
                              </div>
                            </td>
                            <td className="py-1.5 px-1.5 text-right">{pk.twoTheta0.toFixed(2)}</td>
                            <td className="py-1.5 px-1.5 text-right text-[#575753]">
                              {pk.dSpacing.toFixed(4)}
                            </td>
                            <td className="py-1.5 px-1.5 text-right">{pk.fwhmObs.toFixed(3)}</td>
                            <td className="py-1.5 px-1.5 text-right">{pk.fwhmCorr.toFixed(3)}</td>
                            <td className="py-1.5 px-1.5 text-right font-semibold">
                              {pk.scherrerSizeNm.toFixed(1)}
                            </td>
                            <td className="py-1.5 pl-1.5 pr-3 text-right">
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
                    <div className="grid grid-cols-3 border border-[#E4E4E0] rounded divide-x divide-[#E4E4E0] bg-[#FAFAF9]">
                      <div className="px-3 py-2">
                        <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                          Microstrain (ε)
                        </div>
                        <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-0.5">
                          {whResult.microstrainPercent !== null
                            ? `${display.whMicrostrain}%`
                            : '—'}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                          slope = {formatFixed(whResult.microstrain, 5)}
                        </div>
                      </div>
                      <div className="px-3 py-2">
                        <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                          W-H Crystallite Size
                        </div>
                        <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-0.5">
                          {whResult.crystalliteSizeNm !== null
                            ? `${display.whCrystalliteSize} nm`
                            : 'Intercept ≤ 0'}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                          int = {formatFixed(whResult.intercept, 5)}
                        </div>
                      </div>
                      <div className="px-3 py-2">
                        <div className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">
                          Linearity (R²)
                        </div>
                        <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-0.5">
                          {formatR2(whResult.rSquared)}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--ink-muted)]">
                          n = {whPeaks.length} reflections
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="xl:col-span-5">
                  {whPeaks.length >= 2 ? (
                    <ScientificPlot
                      title="Williamson-Hall Plot"
                      xLabel="4 sin(θ)"
                      yLabel="β · cos(θ) (rad)"
                      series={whPlotSeries}
                      height={240}
                      xTickDecimals={2}
                      yTickDecimals={4}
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
                    <InlineEmptyBar
                      message={`Add at least 2 reflections (${whPeaks.length}/2 added) to plot β·cos(θ) vs. 4·sin(θ).`}
                    />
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
                sgWindow > 0 ? ` · SG ${sgWindow}-pt` : ''
              }${stripKAlpha2 ? ' · Kα₂ stripped' : ''}${
                derivedSub.active && derivedSub.ready
                  ? ` · d-XRD (k=${formatFixed(derivedSub.scale, 2)}${
                      derivedSub.isExploratoryCif ? ', CIF Sim' : ''
                    })`
                  : ''
              }`}
              xLabel={`2θ (degrees, ${activeRadLabel.split(' ')[0]} Kα)`}
              yLabel={normalize ? 'Normalized Intensity (a.u.)' : 'Intensity (counts)'}
              series={plotSeries}
              legendToggleSeries={legendToggleSeries}
              height={425}
              defaultYDomain={primaryYDomain}
              highlightRange={
                peakMax > peakMin
                  ? { min: peakMin, max: peakMax, label: 'Peak Fit Window' }
                  : undefined
              }
              onRangeSelect={(lo, hi) => {
                setPeakMin(Math.max(dataBounds.minX, lo));
                setPeakMax(Math.min(dataBounds.maxX, hi));
              }}
              rangeSelectLabel="Select Fit Window"
              formatCrosshairX={(twoTheta) => {
                const d = computeDSpacing(twoTheta, activeLambda);
                return `2θ = ${twoTheta.toFixed(2)}° · d = ${d !== null && Number.isFinite(d) ? d.toFixed(3) : '—'} Å`;
              }}
              snapPeaks={detectedPeaks.map((pk) => {
                const hkl = matchNearestHkl(pk.twoTheta, 0.3);
                return {
                  x: pk.twoTheta,
                  label: hkl ? `${hkl} ${pk.twoTheta.toFixed(2)}°` : `${pk.twoTheta.toFixed(2)}°`,
                };
              })}
              guideLines={
                (deconvPeakCount > 1 && deconvolution?.valid) ||
                (derivedSub.active && derivedSub.ready && derivedSub.hasNegativeResiduals)
                  ? [{ axis: 'y', value: 0, color: '#D4D4CE', dashed: false }]
                  : []
              }
              annotations={
                deconvPeakCount === 1 && peakAnalysis.valid
                  ? [
                      {
                        x: peakAnalysis.twoTheta0,
                        y:
                          (peakAnalysis.baselineLeft.y + peakAnalysis.baselineRight.y) / 2 +
                          peakAnalysis.amplitude,
                        label: `2θ₀ = ${peakAnalysis.twoTheta0.toFixed(2)}°`,
                        color: '#C81E1E',
                      },
                    ]
                  : []
              }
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
