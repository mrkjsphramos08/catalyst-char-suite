import React, { useMemo, useState } from 'react';
import { ListPlus, Plus, Trash2 } from 'lucide-react';
import { XRD_PRESETS } from '../data/presets';
import {
  RADIATION_WAVELENGTHS,
  analyzePeakWindow,
  applySavitzkyGolaySmoothing,
  computeCrystallinityIndex,
  computeDSpacing,
  computePeakIntensityRatio,
  computePhaseMatchScore,
  computeWilliamsonHall,
  convertPatternWavelength,
  convertTwoThetaWavelength,
  createWhPeakEntry,
  deconvolvePeakWindow,
  detectXrdPeaks,
  normalizePattern,
  parseHklString,
  refineLatticeParameters,
  stripKAlpha2Rachinger,
  subtractPiecewiseLinearBaseline,
  type BaselineMode,
  type BroadeningCorrectionMode,
  type CrystalSystem,
  type PeakProfileModel,
  type PhaseMatchScore,
  type RadiationSource,
  type SavitzkyGolayWindow,
  type WhPeakEntry,
} from '../math/xrd';
import { FORM_FACTOR_B_EFF, projectSticksToWavelength } from '../math/cifXrd';
import { formatNum, type Point2D } from '../math/regression';
import {
  ScientificPlot,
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
  DualWindowControl,
  InlineNotice,
  NumericSlider,
  SegmentedControl,
  SidebarSection,
} from '../components/ControlPrimitives';

interface XrdDatasetSlot {
  id: string;
  label: string;
  presetId: string | null;
  uploaded: UploadedDataset | null;
  points: Point2D[];
}

const SERIES_COLORS = ['#1D4ED8', '#B45309', '#0F766E'];
const DECONV_SUBPEAK_COLORS = ['#0F766E', '#B45309', '#6D28D9'];

function defaultCrystalSystemForPreset(presetId: string | null): CrystalSystem {
  if (presetId === 'licoo2') return 'hexagonal';
  return 'cubic';
}

export const XrdModule: React.FC = () => {
  const initialPreset = XRD_PRESETS[0];

  const [datasets, setDatasets] = useState<XrdDatasetSlot[]>([
    {
      id: 'slot-1',
      label: initialPreset.shortName,
      presetId: initialPreset.id,
      uploaded: null,
      points: initialPreset.points,
    },
  ]);

  // Radiation, wavelength conversion & preprocessing
  const [sourceRad, setSourceRad] = useState<RadiationSource>('Cu');
  const [convertWavelength, setConvertWavelength] = useState(false);
  const [targetRad, setTargetRad] = useState<RadiationSource>('Co');
  const [sgWindow, setSgWindow] = useState<SavitzkyGolayWindow>(0);
  const [stripKAlpha2, setStripKAlpha2] = useState(false);
  const [baselineMode, setBaselineMode] = useState<BaselineMode>('none');
  const [normalize, setNormalize] = useState(false);
  const [verticalOffset, setVerticalOffset] = useState(0);
  const [showRefSticks, setShowRefSticks] = useState(true);
  const [showAmorphousHalo, setShowAmorphousHalo] = useState(false);

  // Auto-peak finder threshold
  const [prominencePct, setProminencePct] = useState(8);

  // Peak analysis window, deconvolution & Scherrer parameters
  const [peakMin, setPeakMin] = useState(initialPreset.defaultPeakWindow[0]);
  const [peakMax, setPeakMax] = useState(initialPreset.defaultPeakWindow[1]);
  const [deconvPeakCount, setDeconvPeakCount] = useState<1 | 2 | 3>(1);
  const [profileModel, setProfileModel] = useState<PeakProfileModel>('pseudo-voigt');
  const [eta, setEta] = useState(0.5);
  const [betaInst, setBetaInst] = useState(0.08);
  const [corrMode, setCorrMode] = useState<BroadeningCorrectionMode>('gaussian');
  const [shapeFactorK, setShapeFactorK] = useState(0.9);

  // Peak Intensity Ratio selection (user override IDs; null = smart default)
  const [ratioPeakAId, setRatioPeakAId] = useState<string | null>(null);
  const [ratioPeakBId, setRatioPeakBId] = useState<string | null>(null);

  // Williamson-Hall & Fitted Peaks table + Lattice refinement system
  const [whPeaks, setWhPeaks] = useState<WhPeakEntry[]>([]);
  const [crystalSystem, setCrystalSystem] = useState<CrystalSystem>(
    defaultCrystalSystemForPreset(initialPreset.id)
  );

  // Loaded COD / local CIF reference stick overlays (max 3)
  const [loadedRefPhases, setLoadedRefPhases] = useState<LoadedReferencePhase[]>([]);

  const activeRadSource: RadiationSource = convertWavelength ? targetRad : sourceRad;
  const activeLambda = RADIATION_WAVELENGTHS[activeRadSource].lambdaAngstrom;
  const sourceLambda = RADIATION_WAVELENGTHS[sourceRad].lambdaAngstrom;
  const activeRadLabel = RADIATION_WAVELENGTHS[activeRadSource].symbol;

  const primarySlot = datasets[0];
  const primaryPreset = XRD_PRESETS.find((p) => p.id === primarySlot.presetId) ?? null;

  // Preprocess all datasets:
  // Wavelength conversion -> Savitzky-Golay smoothing -> Rachinger K-alpha2 stripping -> Baseline -> Normalize
  const processedSlots = useMemo(() => {
    const rawProcessed = datasets.map((slot) => {
      let pts = slot.points;
      if (convertWavelength && sourceRad !== targetRad) {
        pts = convertPatternWavelength(pts, sourceLambda, activeLambda);
      }
      if (sgWindow !== 0) {
        pts = applySavitzkyGolaySmoothing(pts, sgWindow);
      }
      if (stripKAlpha2) {
        pts = stripKAlpha2Rachinger(pts, activeRadSource);
      }
      if (baselineMode === 'piecewise-linear') {
        pts = subtractPiecewiseLinearBaseline(pts);
      }
      if (normalize) {
        pts = normalizePattern(pts);
      }
      return { slot, pts };
    });

    const primaryYs = rawProcessed[0]?.pts.map((p) => p.y) ?? [0, 1];
    const spanY = Math.max(1e-6, Math.max(...primaryYs) - Math.min(...primaryYs));
    const offsetUnit = normalize ? 1.0 : spanY;

    return rawProcessed.map((item, idx) => {
      const shift = idx * (verticalOffset / 100) * offsetUnit;
      return {
        ...item,
        displayPts:
          shift === 0
            ? item.pts
            : item.pts.map((p) => ({ x: p.x, y: p.y + shift })),
        shift,
      };
    });
  }, [
    datasets,
    convertWavelength,
    sourceRad,
    targetRad,
    sourceLambda,
    activeLambda,
    activeRadSource,
    sgWindow,
    stripKAlpha2,
    baselineMode,
    normalize,
    verticalOffset,
  ]);

  const primaryPts = processedSlots[0]?.pts ?? [];

  // Peak bounds for sliders
  const dataBounds = useMemo(() => {
    if (primaryPts.length === 0) return { minX: 5, maxX: 90 };
    const xs = primaryPts.map((p) => p.x);
    return {
      minX: Math.floor(Math.min(...xs)),
      maxX: Math.ceil(Math.max(...xs)),
    };
  }, [primaryPts]);

  // Crystallinity Index over active pattern
  const crystallinity = useMemo(() => computeCrystallinityIndex(primaryPts), [primaryPts]);

  // Auto-detect experimental peaks on preprocessed primary pattern
  const detectedPeaks = useMemo(
    () =>
      detectXrdPeaks({
        points: primaryPts,
        prominencePct,
        lambdaAngstrom: activeLambda,
        betaInstDeg: betaInst,
        correctionMode: corrMode,
        shapeFactorK,
        model: profileModel,
        eta,
      }),
    [
      primaryPts,
      prominencePct,
      activeLambda,
      betaInst,
      corrMode,
      shapeFactorK,
      profileModel,
      eta,
    ]
  );

  // Run single-peak analysis (always available for KPI cards & Scherrer)
  const peakAnalysis = useMemo(
    () =>
      analyzePeakWindow({
        points: primaryPts,
        minTwoTheta: peakMin,
        maxTwoTheta: peakMax,
        lambdaAngstrom: activeLambda,
        betaInstDeg: betaInst,
        correctionMode: corrMode,
        shapeFactorK,
        model: profileModel,
        eta,
      }),
    [
      primaryPts,
      peakMin,
      peakMax,
      activeLambda,
      betaInst,
      corrMode,
      shapeFactorK,
      profileModel,
      eta,
    ]
  );

  // Multi-peak deconvolution when 2 Peaks or 3 Peaks is selected
  const deconvolution = useMemo(() => {
    if (deconvPeakCount === 1) return null;
    return deconvolvePeakWindow({
      points: primaryPts,
      minTwoTheta: peakMin,
      maxTwoTheta: peakMax,
      peakCount: deconvPeakCount,
      lambdaAngstrom: activeLambda,
      model: profileModel,
      initialEta: eta,
      betaInstDeg: betaInst,
      correctionMode: corrMode,
      shapeFactorK,
    });
  }, [
    deconvPeakCount,
    primaryPts,
    peakMin,
    peakMax,
    activeLambda,
    profileModel,
    eta,
    betaInst,
    corrMode,
    shapeFactorK,
  ]);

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
    };
  }, [showRefSticks, primaryPreset, activeLambda, dataBounds]);

  // Project loaded COD/CIF reference phases onto the active radiation wavelength via Bragg's law
  const projectedCodPhases = useMemo(() => {
    return loadedRefPhases.map((phase) => ({
      phase,
      projected: projectSticksToWavelength(
        phase.peaks,
        activeLambda,
        Math.max(1, dataBounds.minX),
        Math.min(175, dataBounds.maxX)
      ),
    }));
  }, [loadedRefPhases, activeLambda, dataBounds]);

  // Compute Peak Match Score (%) for every loaded COD/CIF reference phase against detected experimental peaks
  const phaseMatchScores = useMemo<Record<string, PhaseMatchScore>>(() => {
    const expTwoThetas = detectedPeaks.map((p) => p.twoTheta);
    const scores: Record<string, PhaseMatchScore> = {};
    for (const { phase, projected } of projectedCodPhases) {
      scores[phase.id] = computePhaseMatchScore(
        projected.map((s) => ({ twoTheta: s.twoTheta, intensity: s.intensity })),
        expTwoThetas,
        0.25
      );
    }
    return scores;
  }, [projectedCodPhases, detectedPeaks]);

  // Helper: find nearest reference (hkl) from loaded COD phases (priority) or built-in preset sticks within ±0.30°
  const matchNearestHkl = useMemo(() => {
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

    return (twoTheta: number, tolerance = 0.3): string | null => {
      let bestHkl: string | null = null;
      let bestScore = Infinity;
      for (const st of allSticks) {
        const diff = Math.abs(st.twoTheta - twoTheta);
        if (diff <= tolerance) {
          // Slightly prefer user-loaded COD sticks if similarly close
          const weighted = diff - (st.priority === 2 ? 0.03 : 0);
          if (weighted < bestScore) {
            bestScore = weighted;
            bestHkl = st.hkl;
          }
        }
      }
      return bestHkl;
    };
  }, [projectedCodPhases, primaryPreset, activeLambda]);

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
      });
    }
    return out;
  }, [projectedCodPhases]);

  // Williamson-Hall analysis
  const whResult = useMemo(
    () => computeWilliamsonHall(whPeaks, activeLambda, shapeFactorK),
    [whPeaks, activeLambda, shapeFactorK]
  );

  // Lattice Parameter Refinement using indexed peaks from W-H / Fitted Peaks table
  const latticeRefinement = useMemo(
    () => refineLatticeParameters(whPeaks, crystalSystem, activeLambda),
    [whPeaks, crystalSystem, activeLambda]
  );

  // Peak Ratio & Texture candidate list (detected peaks labeled by 2theta and matched (hkl))
  const ratioPeakOptions = useMemo(() => {
    return detectedPeaks.map((pk, idx) => {
      const hkl = matchNearestHkl(pk.twoTheta, 0.3);
      return {
        id: pk.id,
        label: hkl ? `${pk.twoTheta.toFixed(2)}° ${hkl}` : `${pk.twoTheta.toFixed(2)}° (#${idx + 1})`,
        hklLabel: hkl ?? undefined,
        twoTheta: pk.twoTheta,
        amplitude: pk.amplitude,
        area: pk.area,
        relIntensityPct: pk.relIntensityPct,
      };
    });
  }, [detectedPeaks, matchNearestHkl]);

  // Smart default selections for Peak A & Peak B (prefer (003)/(104) if present, else top-2 strongest)
  const resolvedRatioIds = useMemo(() => {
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

    const idA = ratioPeakAId && validIds.has(ratioPeakAId) ? ratioPeakAId : defaultA;
    const idB = ratioPeakBId && validIds.has(ratioPeakBId) ? ratioPeakBId : defaultB;
    return { idA, idB };
  }, [ratioPeakOptions, ratioPeakAId, ratioPeakBId]);

  const peakRatioResult = useMemo(() => {
    const pkA = ratioPeakOptions.find((o) => o.id === resolvedRatioIds.idA) ?? null;
    const pkB = ratioPeakOptions.find((o) => o.id === resolvedRatioIds.idB) ?? null;
    return computePeakIntensityRatio(
      pkA ? { amplitude: pkA.amplitude, area: pkA.area, label: pkA.hklLabel, twoTheta: pkA.twoTheta } : null,
      pkB ? { amplitude: pkB.amplitude, area: pkB.area, label: pkB.hklLabel, twoTheta: pkB.twoTheta } : null
    );
  }, [ratioPeakOptions, resolvedRatioIds]);

  // Build SVG plot series
  const plotSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = processedSlots.map((item, idx) => ({
      id: item.slot.id,
      label:
        idx === 0
          ? item.slot.label
          : `${item.slot.label}${verticalOffset > 0 ? ` (+${verticalOffset * idx}%)` : ''}`,
      points: item.displayPts,
      color: SERIES_COLORS[idx % SERIES_COLORS.length],
      type: 'line',
      strokeWidth: idx === 0 ? 1.65 : 1.4,
    }));

    if (showAmorphousHalo && crystallinity.valid && crystallinity.amorphousBaseline.length > 0) {
      list.push({
        id: 'amorphous-halo',
        label: 'Amorphous Halo Baseline',
        points: crystallinity.amorphousBaseline,
        color: '#9333EA',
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
        color: '#64748B',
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
        color: '#DC2626',
        type: 'line',
        strokeWidth: 2,
        includeInAutoScale: false,
      });

      if (deconvolution.residualCurve.length > 0) {
        list.push({
          id: 'deconv-residual',
          label: 'Residual (I_obs − I_fit)',
          points: deconvolution.residualCurve,
          color: '#475569',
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
        color: '#64748B',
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
        color: '#DC2626',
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

  // Provide slight negative Y headroom when rendering multi-peak residual trace near y = 0
  const primaryYDomain = useMemo<[number, number] | undefined>(() => {
    if (deconvPeakCount === 1 || !deconvolution?.valid || primaryPts.length === 0) {
      return undefined;
    }
    let maxY = 0;
    for (const slot of processedSlots) {
      for (const p of slot.displayPts) {
        if (Number.isFinite(p.y) && p.y > maxY) maxY = p.y;
      }
    }
    let minRes = 0;
    for (const r of deconvolution.residualCurve) {
      if (r.y < minRes) minRes = r.y;
    }
    const lowerFloor = Math.min(-maxY * 0.07, minRes * 1.25);
    return [lowerFloor, maxY * 1.15];
  }, [deconvPeakCount, deconvolution, primaryPts, processedSlots]);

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
      value: peakAnalysis.valid ? formatNum(peakAnalysis.twoTheta0, 2) : '—',
      unit: '°',
      detail:
        deconvPeakCount > 1 && deconvolution?.valid
          ? `${deconvPeakCount}-Pk R² = ${formatNum(deconvolution.fitRSquared, 4)}`
          : peakAnalysis.valid
          ? `Fit R² = ${formatNum(peakAnalysis.fitRSquared, 4)}`
          : undefined,
      tone: 'accent',
    },
    {
      label: 'd-Spacing',
      value: peakAnalysis.valid ? formatNum(peakAnalysis.dSpacing, 4) : '—',
      unit: 'Å',
      detail: `λ = ${activeLambda.toFixed(4)} Å`,
    },
    {
      label: 'Observed FWHM (β_obs)',
      value: peakAnalysis.valid ? formatNum(peakAnalysis.fwhmObs, 3) : '—',
      unit: '°',
      detail:
        peakAnalysis.fwhmCorr !== null
          ? `β_corr = ${formatNum(peakAnalysis.fwhmCorr, 3)}°`
          : `β_inst = ${betaInst.toFixed(2)}°`,
    },
    {
      label: 'Scherrer Size (D)',
      value:
        peakAnalysis.scherrerSizeNm !== null
          ? formatNum(peakAnalysis.scherrerSizeNm, 1)
          : '—',
      unit: 'nm',
      detail: `K = ${shapeFactorK.toFixed(2)} · ${corrMode === 'gaussian' ? 'Gauss' : 'Linear'}`,
      tone: peakAnalysis.scherrerSizeNm !== null ? 'good' : 'warn',
    },
    {
      label: 'Crystallinity Index',
      value: crystallinity.valid ? formatNum(crystallinity.ciPct, 1) : '—',
      unit: '%',
      detail: 'A_cryst / A_total',
      tone: crystallinity.ciPct >= 65 ? 'good' : 'default',
    },
  ];

  const csvExport = useMemo(
    () => ({
      filename: `phaselab_xrd_${primarySlot.label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`,
      metadata: [
        ['Module', 'XRD Powder Diffraction'],
        ['Primary Pattern', primarySlot.label],
        ['Active Wavelength', `${activeRadLabel}`],
        ['Savitzky-Golay Smoothing', sgWindow === 0 ? 'None' : `${sgWindow}-pt quadratic`],
        ['Rachinger K-alpha2 Stripping', stripKAlpha2 ? 'Enabled' : 'Disabled'],
        ['Baseline Subtraction', baselineMode],
        ['Normalized (0-1)', normalize ? 'Yes' : 'No'],
        ['Crystallinity Index (%)', crystallinity.valid ? crystallinity.ciPct.toFixed(2) : 'N/A'],
        ['Peak Window (2theta deg)', `${peakMin.toFixed(2)} - ${peakMax.toFixed(2)}`],
        ['Peak Center 2theta_0 (deg)', peakAnalysis.valid ? peakAnalysis.twoTheta0.toFixed(4) : 'N/A'],
        ['d-Spacing (A)', peakAnalysis.valid ? peakAnalysis.dSpacing.toFixed(5) : 'N/A'],
        ['FWHM Observed (deg)', peakAnalysis.valid ? peakAnalysis.fwhmObs.toFixed(4) : 'N/A'],
        ['FWHM Corrected (deg)', peakAnalysis.fwhmCorr !== null ? peakAnalysis.fwhmCorr.toFixed(4) : 'N/A'],
        ['Scherrer Crystallite Size D (nm)', peakAnalysis.scherrerSizeNm !== null ? peakAnalysis.scherrerSizeNm.toFixed(2) : 'N/A'],
        ['Profile Fit R^2', peakAnalysis.valid ? peakAnalysis.fitRSquared.toFixed(5) : 'N/A'],
      ] as Array<[string, string]>,
      headers: ['two_theta_deg', 'intensity_processed'],
      rows: primaryPts.map((p) => [p.x.toFixed(4), p.y.toFixed(4)]),
    }),
    [
      primarySlot.label,
      activeRadLabel,
      sgWindow,
      stripKAlpha2,
      baselineMode,
      normalize,
      crystallinity,
      peakMin,
      peakMax,
      peakAnalysis,
      primaryPts,
    ]
  );

  const whPlotSeries: PlotSeries[] = useMemo(() => {
    const s: PlotSeries[] = [
      {
        id: 'wh-pts',
        label: 'Added Reflections',
        points: whPeaks.map((p) => ({ x: p.xWH, y: p.yWH })),
        color: '#1D4ED8',
        type: 'scatter',
        markerRadius: 4,
      },
    ];
    if (whResult.valid && whResult.linePoints.length === 2) {
      s.push({
        id: 'wh-fit',
        label: 'W-H Linear Fit',
        points: whResult.linePoints,
        color: '#DC2626',
        type: 'line',
        strokeWidth: 1.75,
        dashed: true,
      });
    }
    return s;
  }, [whPeaks, whResult]);

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      {/* Fixed-Width Left Control Sidebar */}
      <aside className="w-full lg:w-[320px] shrink-0 bg-white border border-[#E2E4E9] rounded-md px-4 py-1 lg:max-h-[calc(100vh-88px)] lg:overflow-y-auto">
        <SidebarSection title="Primary Dataset">
          <label className="block">
            <span className="block text-[11px] text-[#5A6070] mb-1">Synthetic Preset (Cu Kα)</span>
            <select
              aria-label="Primary XRD Preset"
              value={primarySlot.presetId ?? '__custom__'}
              onChange={(e) => {
                if (e.target.value !== '__custom__') {
                  handleSelectPrimaryPreset(e.target.value);
                }
              }}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E2E4E9] rounded text-[#111318] focus:outline-none focus:border-[#1D4ED8]"
            >
              {XRD_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              {!primarySlot.presetId && (
                <option value="__custom__">Uploaded: {primarySlot.label}</option>
              )}
            </select>
          </label>

          <DataUploader
            label="Upload Primary XRD Pattern"
            hint=".xy, .csv, .tsv, .txt (2θ, Intensity)"
            onDataLoaded={handleUploadPrimary}
            activeDataset={primarySlot.uploaded}
            onClear={() => handleSelectPrimaryPreset(XRD_PRESETS[0].id)}
            compact
          />
        </SidebarSection>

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

        <SidebarSection title="Radiation & Preprocessing">
          <div className="space-y-2">
            <div>
              <span className="block text-[11px] text-[#5A6070] mb-1">Source Wavelength (λ₁)</span>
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

            <label className="flex items-center justify-between gap-2 text-xs text-[#111318] cursor-pointer">
              <span>Convert 2θ via Bragg&apos;s Law</span>
              <input
                type="checkbox"
                checked={convertWavelength}
                onChange={(e) => setConvertWavelength(e.target.checked)}
                className="accent-[#1D4ED8] w-3.5 h-3.5"
              />
            </label>

            {convertWavelength && (
              <div>
                <span className="block text-[11px] text-[#5A6070] mb-1">Target Display Wavelength (λ₂)</span>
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
              <span className="block text-[11px] text-[#5A6070] mb-1">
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

            <label className="flex items-center justify-between gap-2 text-xs text-[#111318] cursor-pointer">
              <span>Strip K-alpha2 doublet</span>
              <input
                type="checkbox"
                checked={stripKAlpha2}
                onChange={(e) => setStripKAlpha2(e.target.checked)}
                className="accent-[#1D4ED8] w-3.5 h-3.5"
              />
            </label>

            <div>
              <span className="block text-[11px] text-[#5A6070] mb-1">Baseline Subtraction</span>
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

            <label className="flex items-center justify-between gap-2 text-xs text-[#111318] cursor-pointer">
              <span>Reference (hkl) Stick Overlay</span>
              <input
                type="checkbox"
                checked={showRefSticks}
                disabled={!primaryPreset}
                onChange={(e) => setShowRefSticks(e.target.checked)}
                className="accent-[#1D4ED8] w-3.5 h-3.5"
              />
            </label>

            <label className="flex items-center justify-between gap-2 text-xs text-[#111318] cursor-pointer">
              <span>Show Amorphous Halo (CI)</span>
              <input
                type="checkbox"
                checked={showAmorphousHalo}
                onChange={(e) => setShowAmorphousHalo(e.target.checked)}
                className="accent-[#1D4ED8] w-3.5 h-3.5"
              />
            </label>
          </div>
        </SidebarSection>

        <SidebarSection
          title="Auto-Detect Peaks"
          action={
            <span className="font-mono text-[11px] text-[#5A6070]">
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

          {detectedPeaks.length === 0 ? (
            <p className="text-[11px] text-[#5A6070] py-1">
              No peaks above {prominencePct}% prominence. Lower the threshold to detect weaker reflections.
            </p>
          ) : (
            <div
              className="border border-[#E2E4E9] rounded overflow-hidden bg-[#FCFCFB]"
              data-testid="detected-peaks-table"
            >
              <div className="max-h-44 overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-[#F7F7F5] border-b border-[#E2E4E9] text-[10px] text-[#5A6070]">
                    <tr>
                      <th className="py-1 pl-2 pr-1 font-medium">2θ (°)</th>
                      <th className="py-1 px-1 font-medium text-right">d (Å)</th>
                      <th className="py-1 px-1 font-medium text-right">Rel. I</th>
                      <th className="py-1 pl-1 pr-2 font-medium text-right">FWHM</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E4E9] font-mono text-[11px] tabular-nums">
                    {detectedPeaks.map((pk) => {
                      const isActive =
                        Math.abs(pk.windowMin - peakMin) < 0.08 &&
                        Math.abs(pk.windowMax - peakMax) < 0.08;
                      return (
                        <tr
                          key={pk.id}
                          onClick={() => {
                            setPeakMin(pk.windowMin);
                            setPeakMax(pk.windowMax);
                          }}
                          className={`cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-[#1D4ED8]/10 text-[#1D4ED8] font-semibold'
                              : 'hover:bg-[#F7F7F5] text-[#111318]'
                          }`}
                          title={`Snap Peak Fit Window to [${pk.windowMin.toFixed(2)}°, ${pk.windowMax.toFixed(2)}°]`}
                        >
                          <td className="py-1 pl-2 pr-1">{pk.twoTheta.toFixed(2)}</td>
                          <td className="py-1 px-1 text-right text-[#5A6070]">
                            {Number.isFinite(pk.dSpacing) ? pk.dSpacing.toFixed(3) : '—'}
                          </td>
                          <td className="py-1 px-1 text-right">
                            {pk.relIntensityPct.toFixed(0)}%
                          </td>
                          <td className="py-1 pl-1 pr-2 text-right">
                            {Number.isFinite(pk.fwhmObs) ? pk.fwhmObs.toFixed(3) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleSendAllDetectedToWh}
            disabled={detectedPeaks.length === 0}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-[#1D4ED8]/8 hover:bg-[#1D4ED8]/15 border border-[#1D4ED8]/30 disabled:opacity-50 rounded transition-colors"
          >
            <ListPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Send All to W-H ({detectedPeaks.length})</span>
          </button>
        </SidebarSection>

        <SidebarSection title="Peak Analysis & Scherrer">
          <DualWindowControl
            idPrefix="xrd-peak"
            minLabel="Window Min 2θ"
            maxLabel="Window Max 2θ"
            minVal={peakMin}
            maxVal={peakMax}
            boundMin={dataBounds.minX}
            boundMax={dataBounds.maxX}
            step={0.1}
            unit="°"
            decimals={2}
            onChange={(lo, hi) => {
              setPeakMin(lo);
              setPeakMax(hi);
            }}
          />

          <div className="pt-1">
            <span className="block text-[11px] text-[#5A6070] mb-1">
              Deconvolution Components
            </span>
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

          <div className="pt-1">
            <span className="block text-[11px] text-[#5A6070] mb-1">Peak Profile Model</span>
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
            <span className="block text-[11px] text-[#5A6070] mb-1">Broadening Correction</span>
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
            min={0.6}
            max={1.2}
            step={0.01}
            decimals={2}
            onChange={setShapeFactorK}
          />

          <button
            type="button"
            onClick={handleAddWhPeak}
            disabled={!peakAnalysis.valid || peakAnalysis.fwhmCorr === null}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-[#94A3B8] rounded transition-colors"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Fitted Peak to W-H Table</span>
          </button>

          {/* Compact Peak Ratio & Texture Widget */}
          <div
            className="mt-2 pt-2.5 border-t border-[#E2E4E9] space-y-2"
            data-testid="peak-ratio-widget"
          >
            <div className="text-[11px] font-semibold text-[#111318]">
              Peak Ratio &amp; Texture (I_A / I_B)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="block">
                <span className="block text-[10px] text-[#5A6070] mb-0.5">Peak A</span>
                <select
                  aria-label="Peak A for intensity ratio"
                  value={resolvedRatioIds.idA}
                  onChange={(e) => setRatioPeakAId(e.target.value)}
                  className="w-full px-1.5 py-1 text-[11px] font-mono bg-white border border-[#E2E4E9] rounded text-[#111318]"
                >
                  {ratioPeakOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-[10px] text-[#5A6070] mb-0.5">Peak B</span>
                <select
                  aria-label="Peak B for intensity ratio"
                  value={resolvedRatioIds.idB}
                  onChange={(e) => setRatioPeakBId(e.target.value)}
                  className="w-full px-1.5 py-1 text-[11px] font-mono bg-white border border-[#E2E4E9] rounded text-[#111318]"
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
              <div className="grid grid-cols-2 gap-2 px-2.5 py-1.5 bg-[#F7F7F5] border border-[#E2E4E9] rounded font-mono tabular-nums">
                <div>
                  <div className="text-[10px] font-sans text-[#5A6070]">Height I_A / I_B</div>
                  <div className="text-xs font-semibold text-[#111318]">
                    {formatNum(peakRatioResult.heightRatio, 3)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-[#5A6070]">Area A_A / A_B</div>
                  <div className="text-xs font-semibold text-[#1D4ED8]">
                    {formatNum(peakRatioResult.areaRatio, 3)}
                  </div>
                </div>
              </div>
            )}

            {peakRatioResult.isLayered003To104 && (
              <p className="text-[10px] leading-snug text-[#0F766E] bg-[#0F766E]/8 border border-[#0F766E]/25 rounded px-2 py-1.5">
                I(003)/I(104) &gt; 1.2 indicates low cation mixing in layered R-3m oxides.
              </p>
            )}
          </div>
        </SidebarSection>

        <SidebarSection title={`Multi-Pattern Comparison (${datasets.length}/3)`}>
          {datasets.length > 1 && (
            <div className="space-y-1.5">
              {datasets.slice(1).map((slot, i) => (
                <div
                  key={slot.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#F7F7F5] border border-[#E2E4E9] rounded text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: SERIES_COLORS[(i + 1) % SERIES_COLORS.length] }}
                    />
                    <span className="truncate font-medium text-[#111318]">{slot.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveComparison(slot.id)}
                    aria-label={`Remove comparison dataset ${slot.label}`}
                    className="text-[#5A6070] hover:text-[#DC2626] p-0.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {datasets.length < 3 && (
            <div className="space-y-2">
              <div className="flex gap-1.5">
                <select
                  aria-label="Add comparison preset"
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) {
                      handleAddComparisonPreset(e.target.value);
                      e.target.value = '';
                    }
                  }}
                  className="flex-1 px-2 py-1.5 text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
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
              </div>
              <DataUploader
                label="Upload Comparison Pattern"
                hint="Overlay up to 3 datasets"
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
            <label className="flex items-center justify-between gap-2 text-xs text-[#111318] cursor-pointer">
              <span>Normalize Intensity (0–1)</span>
              <input
                type="checkbox"
                checked={normalize}
                onChange={(e) => setNormalize(e.target.checked)}
                className="accent-[#1D4ED8] w-3.5 h-3.5"
              />
            </label>
          </div>
        </SidebarSection>
      </aside>

      {/* Fluid Main Canvas */}
      <div className="flex-1 min-w-0 space-y-4 w-full">
        <KpiStrip items={kpiItems} />

        {!peakAnalysis.valid && peakAnalysis.error && (
          <InlineNotice tone="error" title="Peak Window" message={peakAnalysis.error} />
        )}
        {peakAnalysis.valid && peakAnalysis.warning && deconvPeakCount === 1 && (
          <InlineNotice tone="warning" title="Resolution Limit" message={peakAnalysis.warning} />
        )}
        {deconvPeakCount > 1 && deconvolution && !deconvolution.valid && deconvolution.error && (
          <InlineNotice tone="warning" title="Deconvolution" message={deconvolution.error} />
        )}

        <ScientificPlot
          title="Powder X-Ray Diffraction Pattern"
          subtitle={`${primarySlot.label} · ${activeRadLabel}${
            sgWindow > 0 ? ` · SG ${sgWindow}-pt` : ''
          }${stripKAlpha2 ? ' · Kα₂ stripped' : ''}`}
          xLabel={`2θ (degrees, ${activeRadLabel.split(' ')[0]} Kα)`}
          yLabel={normalize ? 'Normalized Intensity (a.u.)' : 'Intensity (counts)'}
          series={plotSeries}
          height={440}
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
          guideLines={
            deconvPeakCount > 1 && deconvolution?.valid
              ? [{ axis: 'y', value: 0, color: '#CBD5E1', dashed: false }]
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
                    color: '#DC2626',
                  },
                ]
              : []
          }
          svgFilename={`phaselab_xrd_${primarySlot.label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.svg`}
          csvExport={csvExport}
          testId="xrd-primary-plot"
        />

        {/* Multi-Peak Deconvolution Components Table (shown when 2 or 3 peaks selected) */}
        {deconvPeakCount > 1 && deconvolution?.valid && (
          <section
            className="bg-white border border-[#E2E4E9] rounded-md overflow-hidden"
            data-testid="xrd-deconv-table"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[#E2E4E9] bg-[#FCFCFB]">
              <div>
                <h2 className="text-xs font-semibold text-[#111318]">
                  Multi-Peak Deconvolution ({deconvPeakCount} Components)
                </h2>
                <p className="text-[11px] text-[#5A6070]">
                  Damped Gauss-Newton (Levenberg-Marquardt) decomposition across [{peakMin.toFixed(2)}°, {peakMax.toFixed(2)}°]
                </p>
              </div>
              <div className="flex items-center gap-3 font-mono text-xs tabular-nums text-[#5A6070]">
                <span>
                  R² = <strong className="text-[#111318]">{deconvolution.fitRSquared.toFixed(5)}</strong>
                </span>
                <span>
                  RMSE = <strong className="text-[#111318]">{deconvolution.rmseIntensity.toFixed(2)}</strong>
                </span>
              </div>
            </div>

            <div className="p-3 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E4E9] text-[11px] text-[#5A6070]">
                    <th className="py-1 pr-3 font-medium">Component</th>
                    <th className="py-1 px-2 font-medium text-right">2θ₀ (°)</th>
                    <th className="py-1 px-2 font-medium text-right">d (Å)</th>
                    <th className="py-1 px-2 font-medium text-right">FWHM (°)</th>
                    <th className="py-1 px-2 font-medium text-right">η</th>
                    <th className="py-1 px-2 font-medium text-right">Area</th>
                    <th className="py-1 pl-2 font-medium text-right">% Area</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E4E9] font-mono text-xs tabular-nums">
                  {deconvolution.components.map((comp, idx) => (
                    <tr key={comp.index} className="hover:bg-[#F7F7F5]">
                      <td className="py-1.5 pr-3 font-sans font-medium text-[#111318] flex items-center gap-2">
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
                      <td className="py-1.5 px-2 text-right text-[#5A6070]">
                        {comp.eta.toFixed(2)}
                      </td>
                      <td className="py-1.5 px-2 text-right">{comp.area.toFixed(1)}</td>
                      <td className="py-1.5 pl-2 text-right font-semibold text-[#1D4ED8]">
                        {comp.areaPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Williamson-Hall Table & Mini-Plot (with editable h, k, l inputs for Lattice Refinement) */}
        <section
          className="bg-white border border-[#E2E4E9] rounded-md overflow-hidden"
          data-testid="xrd-wh-section"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#E2E4E9] bg-[#FCFCFB]">
            <div>
              <h2 className="text-sm font-semibold text-[#111318]">
                Williamson-Hall Analysis &amp; Indexed Peaks
              </h2>
              <p className="text-xs text-[#5A6070]">
                Separate crystallite size and microstrain; edit (h, k, l) indices to refine lattice parameters below
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleSendAllDetectedToWh}
                disabled={detectedPeaks.length === 0}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1D4ED8] bg-[#1D4ED8]/8 hover:bg-[#1D4ED8]/15 border border-[#1D4ED8]/30 disabled:opacity-50 rounded transition-colors whitespace-nowrap"
              >
                <ListPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Send All to W-H</span>
              </button>
              <button
                type="button"
                onClick={handleAddWhPeak}
                disabled={!peakAnalysis.valid || peakAnalysis.fwhmCorr === null}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-[#94A3B8] rounded transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Fitted Peak</span>
              </button>
              {whPeaks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setWhPeaks([])}
                  className="px-2.5 py-1 text-xs font-medium text-[#5A6070] hover:text-[#DC2626] border border-[#E2E4E9] rounded bg-white whitespace-nowrap"
                >
                  Clear ({whPeaks.length})
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[#E2E4E9]">
            {/* Peak Table */}
            <div className="xl:col-span-7 p-4 space-y-3">
              {whPeaks.length === 0 ? (
                <div className="py-8 text-center border border-dashed border-[#E2E4E9] rounded bg-[#F7F7F5]/60">
                  <p className="text-xs font-medium text-[#111318]">
                    No peaks added to the Williamson-Hall table yet.
                  </p>
                  <p className="text-xs text-[#5A6070] mt-1">
                    Click &ldquo;Send All to W-H&rdquo; to populate detected peaks in one click, or position the fit window and click &ldquo;Add Fitted Peak&rdquo;.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E2E4E9] text-[11px] text-[#5A6070]">
                        <th className="py-1.5 pr-2 font-medium">h k l</th>
                        <th className="py-1.5 px-1.5 font-medium text-right">2θ₀ (°)</th>
                        <th className="py-1.5 px-1.5 font-medium text-right">d (Å)</th>
                        <th className="py-1.5 px-1.5 font-medium text-right">β_obs</th>
                        <th className="py-1.5 px-1.5 font-medium text-right">β_corr</th>
                        <th className="py-1.5 px-1.5 font-medium text-right">D (nm)</th>
                        <th className="py-1.5 pl-1.5 font-medium text-right">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E4E9] font-mono text-xs tabular-nums">
                      {whPeaks.map((pk) => (
                        <tr key={pk.id} className="hover:bg-[#F7F7F5]">
                          <td className="py-1.5 pr-2">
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
                                  className="w-8 px-1 py-0.5 text-center font-mono text-[11px] bg-white border border-[#E2E4E9] rounded text-[#111318] focus:outline-none focus:border-[#1D4ED8]"
                                />
                              ))}
                            </div>
                          </td>
                          <td className="py-1.5 px-1.5 text-right">{pk.twoTheta0.toFixed(2)}</td>
                          <td className="py-1.5 px-1.5 text-right">{pk.dSpacing.toFixed(4)}</td>
                          <td className="py-1.5 px-1.5 text-right">{pk.fwhmObs.toFixed(3)}</td>
                          <td className="py-1.5 px-1.5 text-right">{pk.fwhmCorr.toFixed(3)}</td>
                          <td className="py-1.5 px-1.5 text-right text-[#1D4ED8] font-medium">
                            {pk.scherrerSizeNm.toFixed(1)}
                          </td>
                          <td className="py-1.5 pl-1.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setWhPeaks((prev) => prev.filter((item) => item.id !== pk.id))
                              }
                              aria-label={`Delete peak ${pk.label} at ${pk.twoTheta0.toFixed(2)} degrees`}
                              className="text-[#5A6070] hover:text-[#DC2626] p-0.5"
                            >
                              <Trash2 className="w-3.5 h-3.5 inline" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {whResult.valid && (
                <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[#E2E4E9]">
                  <div>
                    <div className="text-[11px] text-[#5A6070]">Microstrain (ε)</div>
                    <div className="font-mono tabular-nums text-sm font-semibold text-[#111318]">
                      {whResult.microstrainPercent !== null
                        ? `${whResult.microstrainPercent.toFixed(3)}%`
                        : '—'}
                    </div>
                    <div className="font-mono text-[10px] text-[#5A6070]">
                      slope = {formatNum(whResult.microstrain, 5)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#5A6070]">W-H Crystallite Size</div>
                    <div className="font-mono tabular-nums text-sm font-semibold text-[#0F766E]">
                      {whResult.crystalliteSizeNm !== null
                        ? `${whResult.crystalliteSizeNm.toFixed(1)} nm`
                        : 'Intercept ≤ 0'}
                    </div>
                    <div className="font-mono text-[10px] text-[#5A6070]">
                      int = {formatNum(whResult.intercept, 5)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#5A6070]">Linearity (R²)</div>
                    <div className="font-mono tabular-nums text-sm font-semibold text-[#111318]">
                      {formatNum(whResult.rSquared, 4)}
                    </div>
                    <div className="font-mono text-[10px] text-[#5A6070]">
                      n = {whPeaks.length} reflections
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* W-H Mini-Plot */}
            <div className="xl:col-span-5 p-3">
              {whPeaks.length >= 2 ? (
                <ScientificPlot
                  title="Williamson-Hall Plot"
                  xLabel="4 sin(θ)"
                  yLabel="β · cos(θ) (rad)"
                  series={whPlotSeries}
                  height={235}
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
                    headers: ['peak', 'h', 'k', 'l', 'two_theta_deg', '4_sin_theta', 'beta_cos_theta_rad', 'scherrer_D_nm'],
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
                <div className="h-[235px] flex flex-col items-center justify-center text-center px-6 bg-[#F7F7F5]/60 border border-dashed border-[#E2E4E9] rounded">
                  <p className="text-xs font-medium text-[#111318]">
                    Williamson-Hall Regression Plot
                  </p>
                  <p className="text-xs text-[#5A6070] mt-1">
                    Add at least 2 peaks ({whPeaks.length}/2 added) to plot β·cos(θ) vs. 4·sin(θ) and extract microstrain.
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Lattice Parameter Refinement Card */}
        <LatticeRefinementCard
          crystalSystem={crystalSystem}
          onChangeCrystalSystem={setCrystalSystem}
          refinement={latticeRefinement}
          whPeaks={whPeaks}
          onSendAllDetected={handleSendAllDetectedToWh}
          hasDetectedPeaks={detectedPeaks.length > 0}
        />

        <EquationsDrawer
          moduleTitle="XRD Powder Diffraction, Preprocessing & Crystallographic Refinement"
          equations={[
            {
              name: "Bragg's Law & Wavelength Conversion",
              formula: 'n·λ = 2·d·sin(θ)  ⇒  2θ₂ = 2·arcsin((λ₂ / λ₁)·sin(θ₁))',
              notes: 'Interplanar d-spacing (Å) is invariant to X-ray source wavelength (Cu Kα₁ = 1.54056 Å, Co Kα₁ = 1.78897 Å, Mo Kα₁ = 0.70930 Å).',
            },
            {
              name: 'Savitzky-Golay Quadratic Smoothing',
              formula: 'I_smooth(i) = (1/N) · Σ_{k=−m}^{m} c_k · I(i + k),   2m+1 ∈ {5, 9, 15}',
              notes: 'Symmetric local degree-2/3 polynomial convolution preserves peak centers and lower moments without phase shift.',
            },
            {
              name: 'Rachinger K-alpha2 Doublet Stripping',
              formula: 'I₁(2θ) = I_obs(2θ) − 0.5 · I₁(2θ − δ),   δ = 2·arcsin((λ₂/λ₁)·sin(θ)) − 2θ',
              notes: 'Strips the 0.5-intensity Kα₂ doublet for Cu (1.54056/1.54439 Å), Co (1.78897/1.79285 Å), and Mo (0.70930/0.71359 Å) after subtracting constant floor.',
            },
            {
              name: 'Lattice Parameter OLS Refinement (1/d²)',
              formula: 'Cubic: (h²+k²+l²)/a²  |  Hex: (4/3)(h²+hk+k²)/a² + l²/c²  |  Tet: (h²+k²)/a² + l²/c²  |  Ortho: h²/a² + k²/b² + l²/c²',
              notes: 'Solves linear normal equations (XᵀX)β = Xᵀy for y = 1/d² and propagates standard error σ_L = (L³/2)·σ_(1/L²).',
            },
            {
              name: 'Multi-Peak Pseudo-Voigt Deconvolution',
              formula: 'I_fit(2θ) = B(2θ) + Σ_{m=1}^{K} A_m · [η_m·L_m(2θ) + (1−η_m)·G_m(2θ)],   K ∈ {1, 2, 3}',
              notes: 'Optimized via damped Gauss-Newton (Levenberg-Marquardt) over center, amplitude, FWHM, and mixing factor η; analytical area integrates Gaussian and Lorentzian weights.',
            },
            {
              name: 'Crystallinity Index (Rolling-Minimum Halo Method)',
              formula: 'CI (%) = (Area_crystalline / Area_total) × 100',
              notes: 'Area_total integrates above the 2nd-percentile floor; Area_crystalline integrates above a smoothed ±3.5° rolling-minimum amorphous halo baseline.',
            },
            {
              name: 'Triclinic CIF Structure Factor & Lorentz-Polarization',
              formula: 'F(hkl) = Σ_j occ_j·Z_j·exp(−2.5·s²)·exp(2πi(hx_j+ky_j+lz_j)),   I ∝ |F|²·(1+cos²2θ)/(sin²θ·cosθ)',
              notes: `Uses exact atomic numbers Z (H–U) with exponential form-factor decay B_eff = ${FORM_FACTOR_B_EFF.toFixed(1)} Å² and general triclinic reciprocal metric tensor.`,
            },
            {
              name: 'Scherrer & Williamson-Hall Models',
              formula: 'D = (K·λ_nm)/(β_rad·cosθ),   β_rad·cosθ = (K·λ_nm / D_WH) + 4·ε·sinθ',
              notes: 'Supports Gaussian √(β²−βᵢ²) and linear (β−βᵢ) instrumental broadening corrections.',
            },
          ]}
          assumptions={[
            'Crystallinity Index (CI) via rolling-minimum amorphous halo subtraction provides a consistent comparative metric across samples measured under identical 2θ ranges and slits; absolute crystallinity depends on background scatter, air/holder scattering, and choice of halo window width (±3.5°).',
            'Rachinger K-alpha2 stripping assumes an ideal Kα₂/Kα₁ intensity ratio of 0.5 and uniform step spacing; noisy scans benefit from applying 5-pt or 9-pt Savitzky-Golay smoothing prior to stripping.',
            'Lattice parameter refinement assumes negligible zero-shift / sample-displacement error; large systematic Δ2θ trends versus 2θ indicate sample height offset.',
            'CIF powder XRD stick simulation uses f_j(s) = Z_j·exp(−2.5·s²) for H–U, neglecting anomalous dispersion and anisotropic thermal displacement.',
          ]}
        />
      </div>
    </div>
  );
};
