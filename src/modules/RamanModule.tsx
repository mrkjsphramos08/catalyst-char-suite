import React, { useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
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
import type { PeakProfileModel, SavitzkyGolayWindow } from '../math/xrd';
import { formatNum, type Point2D } from '../math/regression';
import {
  ScientificPlot,
  type PlotGuideLine,
  type PlotSeries,
} from '../components/ScientificPlot';
import { DataUploader, type UploadedDataset } from '../components/DataUploader';
import {
  RAMAN_REF_COLORS,
  RruffReferencePanel,
  type LoadedRamanReference,
  type RamanRefDisplayStyle,
} from '../components/RruffReferencePanel';
import {
  loadCustomRruffLibrary,
  saveCustomRruffLibrary,
  type RruffReferencePhase,
} from '../data/rruffLibrary';
import { simulateRamanReferenceCurve } from '../math/rruff';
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
import { useWorkspace } from '../context/WorkspaceContext';
import { useFileImport } from '../context/FileImportContext';
import { findTopRruffMatchLabel, type RamanDatasetSlot } from '../utils/workspace';

const SERIES_COLORS = ['#1E3A5F', '#0F766E', '#B45309'];
const DECONV_SUBPEAK_COLORS = ['#0F766E', '#B45309', '#6D28D9'];
const LASER_PRESETS = ['532', '633', '785'] as const;

export const RamanModule: React.FC = () => {
  const { modules, setRamanState, publishRamanKpis } = useWorkspace();
  const [dockTab, setDockTab] = useState<'deconv' | 'peaks' | 'equations'>('deconv');
  const ramanState = modules.raman;
  const {
    datasets,
    baselineMode,
    modPolyDegree,
    showFittedBaseline,
    sgWindow,
    showModeMarkers,
    normalize,
    verticalOffset,
    laserMode,
    customLaserNm,
    prominencePct,
    winMin,
    winMax,
    deconvCount,
    profileModel,
    eta,
    bandAId,
    bandBId,
    loadedRefs,
    refDisplayStyle,
  } = ramanState;

  const setDatasets = (u: RamanDatasetSlot[] | ((prev: RamanDatasetSlot[]) => RamanDatasetSlot[])) =>
    setRamanState((prev) => ({ ...prev, datasets: typeof u === 'function' ? u(prev.datasets) : u }));
  const setBaselineMode = (v: RamanBaselineMode) => setRamanState((p) => ({ ...p, baselineMode: v }));
  const setModPolyDegree = (v: ModPolyDegree) => setRamanState((p) => ({ ...p, modPolyDegree: v }));
  const setShowFittedBaseline = (v: boolean) => setRamanState((p) => ({ ...p, showFittedBaseline: v }));
  const setSgWindow = (v: SavitzkyGolayWindow) => setRamanState((p) => ({ ...p, sgWindow: v }));
  const setShowModeMarkers = (v: boolean) => setRamanState((p) => ({ ...p, showModeMarkers: v }));
  const setNormalize = (v: boolean) => setRamanState((p) => ({ ...p, normalize: v }));
  const setVerticalOffset = (v: number) => setRamanState((p) => ({ ...p, verticalOffset: v }));
  const setLaserMode = (v: '532' | '633' | '785' | 'custom') =>
    setRamanState((p) => ({ ...p, laserMode: v }));
  const setCustomLaserNm = (v: number) => setRamanState((p) => ({ ...p, customLaserNm: v }));
  const setProminencePct = (v: number) => setRamanState((p) => ({ ...p, prominencePct: v }));
  const setWinMin = (v: number) => setRamanState((p) => ({ ...p, winMin: v }));
  const setWinMax = (v: number) => setRamanState((p) => ({ ...p, winMax: v }));
  const setDeconvCount = (v: 1 | 2 | 3) => setRamanState((p) => ({ ...p, deconvCount: v }));
  const setProfileModel = (v: PeakProfileModel) => setRamanState((p) => ({ ...p, profileModel: v }));
  const setEta = (v: number) => setRamanState((p) => ({ ...p, eta: v }));
  const setBandAId = (v: string | null) => setRamanState((p) => ({ ...p, bandAId: v }));
  const setBandBId = (v: string | null) => setRamanState((p) => ({ ...p, bandBId: v }));
  const setLoadedRefs = (
    u: LoadedRamanReference[] | ((prev: LoadedRamanReference[]) => LoadedRamanReference[])
  ) =>
    setRamanState((prev) => ({ ...prev, loadedRefs: typeof u === 'function' ? u(prev.loadedRefs) : u }));
  const setRefDisplayStyle = (v: RamanRefDisplayStyle) =>
    setRamanState((p) => ({ ...p, refDisplayStyle: v }));

  const activeLaserNm = laserMode === 'custom' ? customLaserNm : Number(laserMode);

  // Persistent custom RRUFF phases stored in localStorage
  const [customLibrary, setCustomLibrary] = useState<RruffReferencePhase[]>(() =>
    loadCustomRruffLibrary()
  );

  const primarySlot = datasets[0];
  const primaryPreset = RAMAN_PRESETS.find((p) => p.id === primarySlot.presetId) ?? null;

  // Preprocess all spectra
  const processedSlots = useMemo(() => {
    const raw = datasets.map((slot) => ({
      slot,
      ...preprocessRamanSpectrum(slot.points, {
        sgWindow,
        baselineMode,
        modPolyDegree,
        normalize,
      }),
    }));

    const primaryYs = raw[0]?.processed.map((p) => p.y) ?? [0, 1];
    const spanY = Math.max(1e-6, Math.max(...primaryYs) - Math.min(...primaryYs));
    const offsetUnit = normalize ? 1.0 : spanY;

    return raw.map((item, idx) => {
      const shift = idx * (verticalOffset / 100) * offsetUnit;
      return {
        ...item,
        displayPts:
          shift === 0
            ? item.processed
            : item.processed.map((p) => ({ x: p.x, y: p.y + shift })),
      };
    });
  }, [datasets, sgWindow, baselineMode, modPolyDegree, normalize, verticalOffset]);

  const primaryPre = processedSlots[0];
  const primaryPts = primaryPre?.processed ?? [];

  const dataBounds = useMemo(() => {
    if (primaryPts.length === 0) return { minX: 100, maxX: 3200 };
    const xs = primaryPts.map((p) => p.x);
    return {
      minX: Math.floor(Math.min(...xs)),
      maxX: Math.ceil(Math.max(...xs)),
    };
  }, [primaryPts]);

  // Auto-detect Raman bands
  const detectedPeaks = useMemo(
    () =>
      detectRamanPeaks({
        points: primaryPts,
        prominencePct,
        referenceModes: primaryPreset?.referenceModes ?? [],
      }),
    [primaryPts, prominencePct, primaryPreset]
  );

  const detectedPeakShifts = useMemo(
    () => detectedPeaks.map((p) => p.shiftCm),
    [detectedPeaks]
  );

  // Run 1 / 2 / 3-peak Pseudo-Voigt deconvolution in active fit window
  const deconv = useMemo(
    () =>
      deconvolveRamanWindow({
        points: primaryPts,
        minShift: winMin,
        maxShift: winMax,
        peakCount: deconvCount,
        model: profileModel,
        initialEta: eta,
      }),
    [primaryPts, winMin, winMax, deconvCount, profileModel, eta]
  );

  // Dominant fitted component for KPI display
  const primaryComp = useMemo(() => {
    if (!deconv.valid || deconv.components.length === 0) return null;
    return deconv.components.reduce((best, c) => (c.amplitude > best.amplitude ? c : best));
  }, [deconv]);

  // Band ratio options (prefer D and G bands by default when present)
  const resolvedRatioIds = useMemo(() => {
    if (detectedPeaks.length === 0) return { idA: '', idB: '' };
    const validIds = new Set(detectedPeaks.map((p) => p.id));
    const dBand = detectedPeaks.find((p) => isCarbonDBand(p.shiftCm));
    const gBand = detectedPeaks.find((p) => isCarbonGBand(p.shiftCm));
    const byHeight = [...detectedPeaks].sort((a, b) => b.amplitude - a.amplitude);

    const defA = dBand?.id ?? byHeight[0]?.id ?? '';
    const defB = gBand?.id ?? byHeight[1]?.id ?? byHeight[0]?.id ?? '';

    return {
      idA: bandAId && validIds.has(bandAId) ? bandAId : defA,
      idB: bandBId && validIds.has(bandBId) ? bandBId : defB,
    };
  }, [detectedPeaks, bandAId, bandBId]);

  const bandRatio = useMemo(() => {
    const pkA = detectedPeaks.find((p) => p.id === resolvedRatioIds.idA) ?? null;
    const pkB = detectedPeaks.find((p) => p.id === resolvedRatioIds.idB) ?? null;
    return computeRamanBandRatio(pkA, pkB, activeLaserNm);
  }, [detectedPeaks, resolvedRatioIds, activeLaserNm]);

  // Build SVG plot series
  const plotSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [];

    if (showFittedBaseline && baselineMode !== 'none' && primaryPre && !normalize) {
      list.push({
        id: 'raman-raw-ref',
        label: 'Raw (Pre-Baseline)',
        points: primaryPre.smoothed,
        color: '#94A3B8',
        type: 'line',
        strokeWidth: 1.15,
        opacity: 0.75,
      });
      list.push({
        id: 'raman-fitted-baseline',
        label:
          baselineMode === 'modpoly'
            ? `ModPoly Baseline (deg ${modPolyDegree})`
            : 'Piecewise Baseline',
        points: primaryPre.baseline,
        color: '#B45309',
        type: 'line',
        strokeWidth: 1.4,
        dashed: true,
        opacity: 0.9,
      });
    }

    processedSlots.forEach((item, idx) => {
      list.push({
        id: item.slot.id,
        label:
          idx === 0
            ? item.slot.label
            : `${item.slot.label}${verticalOffset > 0 ? ` (+${verticalOffset * idx}%)` : ''}`,
        points: item.displayPts,
        color: SERIES_COLORS[idx % SERIES_COLORS.length],
        type: 'line',
        strokeWidth: idx === 0 ? 1.65 : 1.35,
      });
    });

    if (deconv.valid) {
      list.push({
        id: 'raman-local-base',
        label: 'Local Baseline',
        points: deconv.baselineCurve,
        color: '#64748B',
        type: 'line',
        strokeWidth: 1.05,
        dashed: true,
        showInLegend: false,
        includeInAutoScale: false,
      });

      if (deconv.peakCount > 1) {
        deconv.components.forEach((comp, idx) => {
          list.push({
            id: `raman-sub-${comp.index}`,
            label: `Band ${comp.index} (${comp.shift0.toFixed(1)} cm⁻¹)`,
            points: comp.curve,
            color: DECONV_SUBPEAK_COLORS[idx % DECONV_SUBPEAK_COLORS.length],
            type: 'line',
            strokeWidth: 1.35,
            dashed: true,
            opacity: 0.9,
            includeInAutoScale: false,
          });
        });
      }

      list.push({
        id: 'raman-composite',
        label:
          deconv.peakCount > 1
            ? `Composite (${deconv.peakCount}-Peak Fit)`
            : `${
                profileModel === 'gaussian'
                  ? 'Gaussian'
                  : profileModel === 'lorentzian'
                  ? 'Lorentzian'
                  : 'P-Voigt'
              } Fit`,
        points: deconv.compositeCurve,
        color: '#C81E1E',
        type: 'line',
        strokeWidth: 1.9,
        includeInAutoScale: false,
      });

      if (deconv.peakCount > 1 && deconv.residualCurve.length > 0) {
        list.push({
          id: 'raman-residual',
          label: 'Residual (I_obs − I_fit)',
          points: deconv.residualCurve,
          color: '#575753',
          type: 'line',
          strokeWidth: 1.05,
          opacity: 0.85,
          includeInAutoScale: false,
        });
      }
    }

    // RRUFF Reference Overlays (Reference Sticks or Simulated Lorentzian Curve)
    const primaryMaxY = primaryPts.reduce((mx, p) => (p.y > mx ? p.y : mx), 0) || 1;
    loadedRefs.forEach((ref) => {
      if (!ref.visible || ref.peaks.length === 0) return;

      if (refDisplayStyle === 'sticks') {
        list.push({
          id: ref.id,
          label: `${ref.name} Ref.`,
          points: ref.peaks.map((pk) => ({
            x: pk.shift,
            y: Math.max(0.05, Math.min(1, pk.relIntensity / 100)),
          })),
          color: ref.color,
          type: 'sticks',
          stickScale: ref.scale,
          stickLabels: ref.peaks.map((pk) => pk.mode || `${Math.round(pk.shift)}`),
          stickMeta: ref.peaks.map((pk) => ({
            formula: ref.name,
            hkl: pk.mode || `${pk.shift.toFixed(0)} cm⁻¹`,
            d: NaN,
            relIntensityPct: pk.relIntensity,
          })),
          includeInAutoScale: false,
        });
      } else {
        let curvePts: Point2D[];
        if (ref.rawPoints && ref.rawPoints.length >= 2) {
          const rawMin = ref.rawPoints.reduce((mn, p) => (p.y < mn ? p.y : mn), Infinity);
          const rawMax = ref.rawPoints.reduce((mx, p) => (p.y > mx ? p.y : mx), -Infinity);
          const span = Math.max(1e-9, rawMax - rawMin);
          curvePts = ref.rawPoints.map((p) => ({
            x: p.x,
            y: ((p.y - rawMin) / span) * primaryMaxY * ref.scale,
          }));
        } else {
          curvePts = simulateRamanReferenceCurve(ref.peaks, {
            minX: dataBounds.minX,
            maxX: dataBounds.maxX,
            targetMaxY: primaryMaxY,
            scale: ref.scale,
            fwhmCm: 18,
          });
        }
        if (curvePts.length >= 2) {
          list.push({
            id: ref.id,
            label: `${ref.name} (Sim.)`,
            points: curvePts,
            color: ref.color,
            type: 'line',
            strokeWidth: 1.4,
            opacity: 0.85,
            includeInAutoScale: false,
          });
        }
      }
    });

    return list;
  }, [
    showFittedBaseline,
    baselineMode,
    modPolyDegree,
    primaryPre,
    normalize,
    processedSlots,
    verticalOffset,
    deconv,
    profileModel,
    primaryPts,
    loadedRefs,
    refDisplayStyle,
    dataBounds.minX,
    dataBounds.maxX,
  ]);

  // Reference vibrational mode markers
  const modeGuideLines = useMemo<PlotGuideLine[]>(() => {
    if (!showModeMarkers || !primaryPreset) return [];
    return primaryPreset.referenceModes.map((m) => ({
      axis: 'x',
      value: m.shiftCm,
      label: `${m.label} (${m.shiftCm})`,
      color: '#0F766E',
      dashed: true,
    }));
  }, [showModeMarkers, primaryPreset]);

  // Negative Y headroom for residual trace during multi-peak deconvolution
  const primaryYDomain = useMemo<[number, number] | undefined>(() => {
    if (!deconv.valid || deconv.peakCount === 1 || primaryPts.length === 0) {
      return undefined;
    }
    let maxY = 0;
    for (const s of plotSeries) {
      if (s.includeInAutoScale === false) continue;
      for (const p of s.points) {
        if (Number.isFinite(p.y) && p.y > maxY) maxY = p.y;
      }
    }
    let minRes = 0;
    for (const r of deconv.residualCurve) {
      if (r.y < minRes) minRes = r.y;
    }
    const lowerFloor = Math.min(-maxY * 0.08, minRes * 1.3);
    return [lowerFloor, maxY * 1.15];
  }, [deconv, primaryPts, plotSeries]);

  const handleSelectPrimaryPreset = (presetId: string) => {
    const preset = RAMAN_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDatasets((prev) => [
      {
        id: 'raman-slot-1',
        label: preset.shortName,
        presetId: preset.id,
        uploaded: null,
        points: preset.points,
      },
      ...prev.slice(1),
    ]);
    setWinMin(preset.defaultWindow[0]);
    setWinMax(preset.defaultWindow[1]);
    setDeconvCount(preset.id === 'rgo' || preset.id === 'raman-licoo2' ? 2 : 1);
    setBandAId(null);
    setBandBId(null);
  };

  const handleUploadPrimary = (uploaded: UploadedDataset) => {
    const label = uploaded.rruff
      ? uploaded.rruff.rruffId
        ? `${uploaded.rruff.name} (${uploaded.rruff.rruffId})`
        : uploaded.rruff.name
      : uploaded.fileName.replace(/\.[^.]+$/, '');

    if (uploaded.rruff?.laserNm) {
      const nm = uploaded.rruff.laserNm;
      if (nm === 532 || nm === 633 || nm === 785) {
        setLaserMode(String(nm) as '532' | '633' | '785');
      } else {
        setLaserMode('custom');
        setCustomLaserNm(nm);
      }
    }

    setDatasets((prev) => [
      {
        id: 'raman-slot-1',
        label,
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
      const span = Math.max(40, (sorted[sorted.length - 1].x - sorted[0].x) * 0.12);
      setWinMin(Math.round(Math.max(sorted[0].x, maxPt.x - span)));
      setWinMax(Math.round(Math.min(sorted[sorted.length - 1].x, maxPt.x + span)));
    }
    setDeconvCount(1);
    setBandAId(null);
    setBandBId(null);
  };

  const { registerModuleDropHandler } = useFileImport();
  const handleUploadPrimaryRef = React.useRef(handleUploadPrimary);
  handleUploadPrimaryRef.current = handleUploadPrimary;

  useEffect(() => {
    return registerModuleDropHandler({
      moduleId: 'raman',
      label: 'Raman',
      xLabelHint: 'Raman Shift (cm⁻¹)',
      yLabelHint: 'Intensity',
      onTabularData: (points, fileName) => {
        handleUploadPrimaryRef.current({
          fileName,
          table: {
            headers: ['Raman Shift (cm⁻¹)', 'Intensity'],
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

  const handleAddComparisonPreset = (presetId: string) => {
    if (datasets.length >= 3) return;
    const preset = RAMAN_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDatasets((prev) => [
      ...prev,
      {
        id: `raman-slot-${Date.now()}`,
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
    const label = uploaded.rruff
      ? uploaded.rruff.rruffId
        ? `${uploaded.rruff.name} (${uploaded.rruff.rruffId})`
        : uploaded.rruff.name
      : uploaded.fileName.replace(/\.[^.]+$/, '');
    setDatasets((prev) => [
      ...prev,
      {
        id: `raman-slot-${Date.now()}`,
        label,
        presetId: null,
        uploaded,
        points: uploaded.points,
      },
    ]);
    if (verticalOffset === 0) setVerticalOffset(35);
  };

  const handleAddReference = (ref: Omit<LoadedRamanReference, 'color'>) => {
    setLoadedRefs((prev) => {
      if (prev.length >= 3) return prev;
      const usedColors = new Set(prev.map((r) => r.color));
      const color =
        RAMAN_REF_COLORS.find((c) => !usedColors.has(c)) ??
        RAMAN_REF_COLORS[prev.length % RAMAN_REF_COLORS.length];
      return [...prev, { ...ref, color }];
    });
  };

  const handleToggleRefVisible = (id: string) => {
    setLoadedRefs((prev) =>
      prev.map((r) => (r.id === id ? { ...r, visible: !r.visible } : r))
    );
  };

  const handleUpdateRefScale = (id: string, scale: number) => {
    setLoadedRefs((prev) => prev.map((r) => (r.id === id ? { ...r, scale } : r)));
  };

  const handleRemoveRef = (id: string) => {
    setLoadedRefs((prev) => prev.filter((r) => r.id !== id));
  };

  const handleSaveCustomPhase = (phase: RruffReferencePhase) => {
    setCustomLibrary((prev) => {
      const next = [phase, ...prev];
      saveCustomRruffLibrary(next);
      return next;
    });
  };

  const handleDeleteCustomPhase = (phaseId: string) => {
    setCustomLibrary((prev) => {
      const next = prev.filter((p) => p.id !== phaseId);
      saveCustomRruffLibrary(next);
      return next;
    });
    setLoadedRefs((prev) => prev.filter((r) => r.phaseId !== phaseId));
  };

  // Publish latest Raman summary KPIs to shared WorkspaceContext
  const topRruffMatch = useMemo(
    () => findTopRruffMatchLabel(detectedPeakShifts, customLibrary),
    [detectedPeakShifts, customLibrary]
  );

  useEffect(() => {
    publishRamanKpis({
      datasetName: primarySlot.label,
      sourceType: primarySlot.presetId && !primarySlot.uploaded ? 'preset' : 'uploaded',
      laserNm: activeLaserNm,
      dominantShiftCm: primaryComp ? primaryComp.shift0 : null,
      dominantFwhmCm: primaryComp ? primaryComp.fwhm : null,
      bandRatioLabel: bandRatio.isCarbonDGRatio ? 'I_D / I_G' : 'I_A / I_B',
      bandRatioHeight: bandRatio.valid
        ? bandRatio.isCarbonDGRatio
          ? bandRatio.idOverIgHeight
          : bandRatio.heightRatio
        : null,
      bandRatioArea: bandRatio.valid
        ? bandRatio.isCarbonDGRatio
          ? bandRatio.idOverIgArea
          : bandRatio.areaRatio
        : null,
      carbonLaNm: bandRatio.isCarbonDGRatio ? bandRatio.laNm : null,
      topRruffMatch,
    });
  }, [
    publishRamanKpis,
    primarySlot.label,
    primarySlot.presetId,
    primarySlot.uploaded,
    activeLaserNm,
    primaryComp,
    bandRatio,
    topRruffMatch,
  ]);

  const kpiItems: KpiItem[] = [
    {
      label: 'Peak Center',
      value: primaryComp ? formatNum(primaryComp.shift0, 1) : '—',
      unit: 'cm⁻¹',
      detail: deconv.valid ? `Fit R² = ${formatNum(deconv.fitRSquared, 4)}` : undefined,
      tone: 'accent',
    },
    {
      label: 'FWHM',
      value: primaryComp ? formatNum(primaryComp.fwhm, 1) : '—',
      unit: 'cm⁻¹',
      detail: primaryComp ? `η = ${primaryComp.eta.toFixed(2)}` : undefined,
    },
    {
      label: bandRatio.isCarbonDGRatio ? 'Band Ratio (I_D / I_G)' : 'Band Ratio (I_A / I_B)',
      value: bandRatio.valid
        ? formatNum(
            bandRatio.isCarbonDGRatio ? bandRatio.idOverIgHeight : bandRatio.heightRatio,
            3
          )
        : '—',
      detail:
        bandRatio.valid && bandRatio.areaRatio !== null
          ? `Area = ${formatNum(
              bandRatio.isCarbonDGRatio ? bandRatio.idOverIgArea : bandRatio.areaRatio,
              3
            )}`
          : undefined,
    },
    bandRatio.isCarbonDGRatio && bandRatio.laNm !== null
      ? {
          label: 'Carbon La (Cançado)',
          value: formatNum(bandRatio.laNm, 1),
          unit: 'nm',
          detail: `λ_L = ${activeLaserNm} nm`,
          tone: 'good',
        }
      : {
          label: 'Deconvolution R²',
          value: deconv.valid ? formatNum(deconv.fitRSquared, 4) : '—',
          detail: deconv.valid ? `RMSE = ${formatNum(deconv.rmseIntensity, 1)}` : undefined,
          tone: deconv.valid && deconv.fitRSquared >= 0.99 ? 'good' : 'default',
        },
  ];

  const csvExport = useMemo(
    () => ({
      filename: `phaselab_raman_${primarySlot.label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`,
      metadata: [
        ['Module', 'Raman Spectroscopy'],
        ['Primary Spectrum', primarySlot.label],
        ['Laser Excitation (nm)', String(activeLaserNm)],
        [
          'Fluorescence Baseline',
          baselineMode === 'modpoly'
            ? `ModPoly (degree ${modPolyDegree})`
            : baselineMode,
        ],
        ['Savitzky-Golay Smoothing', sgWindow === 0 ? 'None' : `${sgWindow}-pt quadratic`],
        ['Normalized (0-1)', normalize ? 'Yes' : 'No'],
        ['Peak Fit Window (cm^-1)', `${winMin} - ${winMax}`],
        ['Deconvolution Peaks', String(deconvCount)],
        ['Primary Peak Center (cm^-1)', primaryComp ? primaryComp.shift0.toFixed(2) : 'N/A'],
        ['Primary FWHM (cm^-1)', primaryComp ? primaryComp.fwhm.toFixed(2) : 'N/A'],
        ['Fit R^2', deconv.valid ? deconv.fitRSquared.toFixed(5) : 'N/A'],
        [
          'Band Height Ratio (I_A/I_B)',
          bandRatio.heightRatio !== null ? bandRatio.heightRatio.toFixed(4) : 'N/A',
        ],
        [
          'Band Area Ratio (A_A/A_B)',
          bandRatio.areaRatio !== null ? bandRatio.areaRatio.toFixed(4) : 'N/A',
        ],
        [
          'Carbon Crystallite Size La (nm)',
          bandRatio.laNm !== null ? bandRatio.laNm.toFixed(2) : 'N/A',
        ],
      ] as Array<[string, string]>,
      headers: ['raman_shift_cm-1', 'intensity_processed'],
      rows: primaryPts.map((p) => [p.x.toFixed(2), p.y.toFixed(4)]),
    }),
    [
      primarySlot.label,
      activeLaserNm,
      baselineMode,
      modPolyDegree,
      sgWindow,
      normalize,
      winMin,
      winMax,
      deconvCount,
      primaryComp,
      deconv,
      bandRatio,
      primaryPts,
    ]
  );

  const libraryBadgeCount = loadedRefs.length + Math.max(0, datasets.length - 1);

  const analyzeInspector = (
    <>
      <InspectorAccordion title="Preprocessing & Fluorescence" defaultOpen>
        <div className="space-y-2.5">
          <div>
            <span className="block text-[11px] text-[#575753] mb-1">
              Fluorescence Baseline Removal
            </span>
            <SegmentedControl
              ariaLabel="Raman fluorescence baseline mode"
              value={baselineMode}
              onChange={setBaselineMode}
              options={[
                { value: 'none', label: 'None' },
                { value: 'modpoly', label: 'ModPoly' },
                { value: 'piecewise-linear', label: 'Linear' },
              ]}
            />
          </div>

          {baselineMode === 'modpoly' && (
            <div>
              <span className="block text-[11px] text-[#575753] mb-1">
                ModPoly Polynomial Degree
              </span>
              <SegmentedControl
                ariaLabel="ModPoly polynomial degree"
                value={String(modPolyDegree) as '2' | '3' | '4' | '5'}
                onChange={(v) => setModPolyDegree(Number(v) as ModPolyDegree)}
                options={[
                  { value: '2', label: 'Deg 2' },
                  { value: '3', label: 'Deg 3' },
                  { value: '4', label: 'Deg 4' },
                  { value: '5', label: 'Deg 5' },
                ]}
              />
            </div>
          )}

          <label className="flex items-center justify-between gap-2 text-xs text-[#141413] cursor-pointer">
            <span>Show Fitted Baseline</span>
            <input
              type="checkbox"
              checked={showFittedBaseline}
              disabled={baselineMode === 'none' || normalize}
              onChange={(e) => setShowFittedBaseline(e.target.checked)}
              className="w-3.5 h-3.5"
            />
          </label>

          <div>
            <span className="block text-[11px] text-[#575753] mb-1">
              Savitzky-Golay Smoothing (Quadratic)
            </span>
            <SegmentedControl
              ariaLabel="Raman Savitzky-Golay smoothing window"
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
            <span>Reference Mode Markers</span>
            <input
              type="checkbox"
              checked={showModeMarkers}
              disabled={!primaryPreset}
              onChange={(e) => setShowModeMarkers(e.target.checked)}
              className="w-3.5 h-3.5"
            />
          </label>
        </div>
      </InspectorAccordion>

      <InspectorAccordion title="Peak Fit & Laser" defaultOpen>
        <div className="space-y-2.5">
          <div>
            <span className="block text-[11px] text-[#575753] mb-1">
              Laser Excitation (λ_L)
            </span>
            <SegmentedControl
              ariaLabel="Laser excitation wavelength"
              value={laserMode}
              onChange={setLaserMode}
              options={[
                ...LASER_PRESETS.map((v) => ({ value: v, label: `${v} nm` })),
                { value: 'custom', label: 'Custom' },
              ]}
            />
            {laserMode === 'custom' && (
              <label className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[#575753]">
                <span>Custom λ_L (nm)</span>
                <input
                  type="number"
                  aria-label="Custom laser wavelength in nm"
                  min={200}
                  max={1200}
                  step={0.5}
                  value={customLaserNm}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 200) setCustomLaserNm(v);
                  }}
                  className="w-20 h-7 px-2 font-mono text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] text-right focus:outline-none focus:border-[#18181B]"
                />
              </label>
            )}
          </div>

          <RangeControl
            label="Fit Window"
            unit="cm⁻¹"
            minLimit={dataBounds.minX}
            maxLimit={dataBounds.maxX}
            minValue={winMin}
            maxValue={winMax}
            step={2}
            decimals={0}
            onChange={(lo, hi) => {
              setWinMin(Math.round(lo));
              setWinMax(Math.round(hi));
            }}
          />

          <div>
            <span className="block text-[11px] text-[#575753] mb-1">
              Deconvolution Components
            </span>
            <SegmentedControl
              ariaLabel="Raman deconvolution peak count"
              value={String(deconvCount) as '1' | '2' | '3'}
              onChange={(v) => setDeconvCount(Number(v) as 1 | 2 | 3)}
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
              ariaLabel="Raman peak profile model"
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
              id="raman-eta"
              label="Initial Lorentzian Mixing (η)"
              value={eta}
              min={0}
              max={1}
              step={0.05}
              decimals={2}
              onChange={setEta}
            />
          )}
        </div>
      </InspectorAccordion>

      <InspectorAccordion
        title="Peak Detection"
        defaultOpen={false}
        meta={
          <span className="font-mono text-[10px] text-[#8A8A84] tabular-nums">
            {detectedPeaks.length} found
          </span>
        }
      >
        <NumericSlider
          id="raman-prominence"
          label="Prominence Threshold"
          value={prominencePct}
          min={2}
          max={40}
          step={1}
          unit="%"
          decimals={0}
          onChange={setProminencePct}
        />
      </InspectorAccordion>
    </>
  );

  const libraryInspector = (
    <>
      <RruffReferencePanel
        detectedPeakShifts={detectedPeakShifts}
        customLibrary={customLibrary}
        loadedRefs={loadedRefs}
        refDisplayStyle={refDisplayStyle}
        onChangeRefDisplayStyle={setRefDisplayStyle}
        onAddReference={handleAddReference}
        onToggleRefVisible={handleToggleRefVisible}
        onUpdateRefScale={handleUpdateRefScale}
        onRemoveRef={handleRemoveRef}
        onSaveCustomPhase={handleSaveCustomPhase}
        onDeleteCustomPhase={handleDeleteCustomPhase}
      />

      <InspectorAccordion
        title="Multi-Spectrum Overlay"
        defaultOpen
        meta={
          <span className="font-mono text-[10px] text-[#8A8A84] tabular-nums">
            {datasets.length}/3
          </span>
        }
      >
        {datasets.length < 3 && (
          <div className="space-y-2">
            <select
              aria-label="Add Raman comparison preset"
              value=""
              onChange={(e) => {
                if (e.target.value) handleAddComparisonPreset(e.target.value);
              }}
              className="w-full h-7 px-2 text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
            >
              <option value="" disabled>
                + Add comparison preset...
              </option>
              {RAMAN_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <DataUploader
              label="Upload Comparison Spectrum"
              hint="RRUFF .txt, .csv, .xy (up to 3 spectra)"
              moduleHint="raman"
              allowRruff
              onDataLoaded={handleUploadComparison}
              compact
            />
          </div>
        )}

        {datasets.length > 1 && (
          <div className="space-y-1.5 pt-1">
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
                  onClick={() => setDatasets((prev) => prev.filter((d) => d.id !== slot.id))}
                  aria-label={`Remove ${slot.label}`}
                  className="text-[#575753] hover:text-[#C81E1E] p-0.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 pt-1">
          <NumericSlider
            id="raman-waterfall"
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
      id: 'deconv',
      label: 'Deconvolution & Ratios',
      flush: true,
      content: (
        <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[#E4E4E0]">
          {/* Deconvolution Component Table */}
          <div className="xl:col-span-7 min-w-0">
            {deconv.valid ? (
              <section data-testid="raman-deconv-table">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#E4E4E0] bg-[#FAFAF9]">
                  <div>
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#141413]">
                      {deconv.peakCount > 1
                        ? `Multi-Peak Deconvolution (${deconv.peakCount} Components)`
                        : 'Single-Peak Profile Fit'}
                    </h3>
                    <p className="text-[11px] font-mono text-[#575753]">
                      Pseudo-Voigt fit across [{winMin}, {winMax} cm⁻¹]
                    </p>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-xs tabular-nums text-[#575753]">
                    <span>
                      R² = <strong className="text-[#141413]">{deconv.fitRSquared.toFixed(5)}</strong>
                    </span>
                    <span>
                      RMSE ={' '}
                      <strong className="text-[#141413]">{deconv.rmseIntensity.toFixed(2)}</strong>
                    </span>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E4E4E0] text-[10.5px] tracking-[0.02em] text-[#575753] bg-white">
                        <th className="py-1.5 pl-4 pr-2 font-medium">Component</th>
                        <th className="py-1.5 px-2 font-medium text-right">Center (cm⁻¹)</th>
                        <th className="py-1.5 px-2 font-medium text-right">Height</th>
                        <th className="py-1.5 px-2 font-medium text-right">FWHM</th>
                        <th className="py-1.5 px-2 font-medium text-right">η</th>
                        <th className="py-1.5 px-2 font-medium text-right">Area</th>
                        <th className="py-1.5 pl-2 pr-4 font-medium text-right">% Area</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E4E0] font-mono text-xs tabular-nums text-[#141413]">
                      {deconv.components.map((c, idx) => (
                        <tr key={c.index} className="hover:bg-[#FAFAF9]">
                          <td className="py-1.5 pl-4 pr-2 font-sans font-medium">
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                style={{
                                  backgroundColor:
                                    deconv.peakCount > 1
                                      ? DECONV_SUBPEAK_COLORS[idx % DECONV_SUBPEAK_COLORS.length]
                                      : '#C81E1E',
                                }}
                              />
                              Band {c.index}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-right font-semibold">
                            {c.shift0.toFixed(1)}
                          </td>
                          <td className="py-1.5 px-2 text-right">{c.amplitude.toFixed(1)}</td>
                          <td className="py-1.5 px-2 text-right">{c.fwhm.toFixed(1)}</td>
                          <td className="py-1.5 px-2 text-right text-[#575753]">
                            {c.eta.toFixed(2)}
                          </td>
                          <td className="py-1.5 px-2 text-right">{c.area.toFixed(0)}</td>
                          <td className="py-1.5 pl-2 pr-4 text-right font-semibold">
                            {c.areaPct.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : (
              <div className="p-4">
                <InlineEmptyBar message="Adjust the fit window to cover a Raman band for Pseudo-Voigt fitting." />
              </div>
            )}
          </div>

          {/* Band Ratio & Carbon La Calculator (seamless edge-to-edge) */}
          <div
            className="xl:col-span-5 p-4 space-y-3 bg-white"
            data-testid="raman-band-ratio"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#141413]">
              Band Ratio &amp; Carbon La (Cançado)
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="block text-[10px] uppercase tracking-wider text-[#8A8A84] mb-1">
                  Band A
                </span>
                <select
                  aria-label="Raman Band A"
                  value={resolvedRatioIds.idA}
                  onChange={(e) => setBandAId(e.target.value)}
                  className="w-full h-7 px-2 text-xs font-mono bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
                >
                  {detectedPeaks.map((pk) => (
                    <option key={pk.id} value={pk.id}>
                      {pk.shiftCm.toFixed(0)} cm⁻¹{pk.modeLabel ? ` (${pk.modeLabel})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-[10px] uppercase tracking-wider text-[#8A8A84] mb-1">
                  Band B
                </span>
                <select
                  aria-label="Raman Band B"
                  value={resolvedRatioIds.idB}
                  onChange={(e) => setBandBId(e.target.value)}
                  className="w-full h-7 px-2 text-xs font-mono bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
                >
                  {detectedPeaks.map((pk) => (
                    <option key={pk.id} value={pk.id}>
                      {pk.shiftCm.toFixed(0)} cm⁻¹{pk.modeLabel ? ` (${pk.modeLabel})` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {bandRatio.valid && (
              <div className="grid grid-cols-2 divide-x divide-[#E4E4E0] border-y border-[#E4E4E0] py-2.5 font-mono tabular-nums">
                <div className="pr-3">
                  <div className="text-[10px] font-sans uppercase tracking-wider text-[#8A8A84]">
                    Height I_A / I_B
                  </div>
                  <div className="text-base font-semibold text-[#141413] mt-0.5">
                    {formatNum(bandRatio.heightRatio, 3)}
                  </div>
                </div>
                <div className="pl-3">
                  <div className="text-[10px] font-sans uppercase tracking-wider text-[#8A8A84]">
                    Area A_A / A_B
                  </div>
                  <div className="text-base font-semibold text-[#141413] mt-0.5">
                    {formatNum(bandRatio.areaRatio, 3)}
                  </div>
                </div>
              </div>
            )}

            {bandRatio.isCarbonDGRatio && bandRatio.laNm !== null && (
              <div className="space-y-0.5 pt-0.5">
                <div className="flex items-baseline justify-between font-mono text-xs">
                  <span className="text-[11px] font-sans font-medium text-[#575753]">
                    Cançado La (λ_L = {activeLaserNm} nm)
                  </span>
                  <span className="text-sm font-semibold text-[#141413] tabular-nums">
                    {bandRatio.laNm.toFixed(1)} nm
                  </span>
                </div>
                {bandRatio.laAreaNm !== null && (
                  <div className="text-[10px] font-mono text-[#8A8A84] tabular-nums">
                    Using A_D/A_G: {bandRatio.laAreaNm.toFixed(1)} nm
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ),
    },
    {
      id: 'peaks',
      label: `Detected Peaks (${detectedPeaks.length})`,
      content:
        detectedPeaks.length === 0 ? (
          <InlineEmptyBar
            message={`No Raman bands exceed ${prominencePct}% prominence. Lower the threshold in the Peak Detection accordion.`}
          />
        ) : (
          <div
            className="border border-[#E4E4E0] rounded overflow-hidden"
            data-testid="raman-detected-peaks"
          >
            <div className="flex items-center justify-between px-3 py-2 bg-[#FAFAF9] border-b border-[#E4E4E0] text-[11px] text-[#575753]">
              <span>Click any detected band to snap the fit window</span>
              <span className="font-mono text-[#8A8A84]">Prominence ≥ {prominencePct}%</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E0] bg-white text-[10px] uppercase tracking-wider text-[#8A8A84]">
                    <th className="py-1.5 pl-3 pr-2 font-medium">Shift (cm⁻¹)</th>
                    <th className="py-1.5 px-2 font-medium">Mode</th>
                    <th className="py-1.5 px-2 font-medium text-right">Rel. I</th>
                    <th className="py-1.5 px-2 font-medium text-right">FWHM (cm⁻¹)</th>
                    <th className="py-1.5 pl-2 pr-3 font-medium text-right">Window (cm⁻¹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E0] font-mono text-xs tabular-nums">
                  {detectedPeaks.map((pk) => {
                    const active =
                      Math.abs(pk.windowMin - winMin) < 10 &&
                      Math.abs(pk.windowMax - winMax) < 10;
                    return (
                      <tr
                        key={pk.id}
                        onClick={() => {
                          setWinMin(pk.windowMin);
                          setWinMax(pk.windowMax);
                          setDeconvCount(1);
                        }}
                        className={`cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#EFEFEC] text-[#141413] font-semibold'
                            : 'hover:bg-[#FAFAF9] text-[#141413]'
                        }`}
                        title={`Snap fit window to [${pk.windowMin}, ${pk.windowMax}] cm⁻¹`}
                      >
                        <td className="py-1.5 pl-3 pr-2">{pk.shiftCm.toFixed(1)}</td>
                        <td className="py-1.5 px-2 font-sans text-[#575753]">
                          {pk.modeLabel || '—'}
                        </td>
                        <td className="py-1.5 px-2 text-right">{pk.relIntensityPct.toFixed(0)}%</td>
                        <td className="py-1.5 px-2 text-right">{pk.fwhmCm.toFixed(1)}</td>
                        <td className="py-1.5 pl-2 pr-3 text-right text-[#8A8A84]">
                          {pk.windowMin}–{pk.windowMax}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ),
    },
    {
      id: 'equations',
      label: 'Equations',
      content: (
        <EquationsDrawer
          inline
          moduleTitle="Raman Spectroscopy & Vibrational Analysis"
          equations={[
            {
              name: 'ModPoly Iterative Fluorescence Baseline',
              formula: 'y_k(ν) = min(y_{k-1}(ν), P_d(ν)),   I_corr(ν) = I_obs(ν) − P_d*(ν)',
              notes:
                'Lieber & Mahadevan-Jansen iterative polynomial fitting (degrees 2–5) clips spectral intensities above the polynomial each iteration so narrow Raman bands do not distort the broad photoluminescence baseline.',
            },
            {
              name: 'Pseudo-Voigt Band Deconvolution',
              formula: 'I(ν) = B(ν) + Σ A_k [ η_k L(ν; ν₀,k, Γ_k) + (1 − η_k) G(ν; ν₀,k, Γ_k) ]',
              notes:
                'Damped Gauss-Newton (Levenberg-Marquardt) simultaneously optimizes band center ν₀, amplitude A, FWHM Γ, and Lorentzian fraction η for up to 3 overlapping modes.',
            },
            {
              name: 'Cançado In-Plane Carbon Crystallite Size',
              formula: 'La (nm) = (2.4 × 10⁻¹⁰) · λ_L⁴ · (I_D / I_G)⁻¹',
              notes:
                'Relates defect-activated D (~1350 cm⁻¹) to graphitic G (~1585 cm⁻¹) intensity ratio and laser excitation wavelength λ_L (in nm) to sp² domain size La in disordered nanographite and rGO (Cançado et al., Appl. Phys. Lett. 2006).',
            },
            {
              name: 'Savitzky-Golay Quadratic Smoothing',
              formula: 'y_s[i] = (1 / N_m) Σ c_k · y[i + k]   (m ∈ {5, 9, 15})',
              notes:
                'Symmetric polynomial convolution preserves vibrational band centers and linewidths while attenuating high-frequency shot noise.',
            },
          ]}
          assumptions={[
            'The Cançado equation applies to sp² nanocrystalline graphitic domains (La ≈ 2–100 nm) in Stage 1 of the Ferrari-Robertson amorphization trajectory; highly amorphous carbons (Stage 2) invert the I_D/I_G trend.',
            'ModPoly polynomial degree should match the curvature of the fluorescence background (typically degree 3–4); excessive degree on narrow spectra can overfit broad carbon bands.',
          ]}
        />
      ),
    },
  ];

  return (
    <ModuleWorkbench
      datasetHeader={
        <PinnedDatasetHeader
          presetAriaLabel="Primary Raman Preset"
          presetValue={primarySlot.presetId ?? '__custom__'}
          presetOptions={RAMAN_PRESETS.map((p) => ({ id: p.id, label: p.name }))}
          customLabel={primarySlot.label}
          onSelectPreset={handleSelectPrimaryPreset}
          uploadHint="RRUFF .txt, .csv, .xy"
          moduleHint="raman"
          allowRruff
          activeUpload={primarySlot.uploaded}
          onDataLoaded={handleUploadPrimary}
          onClearUpload={() => handleSelectPrimaryPreset(RAMAN_PRESETS[0].id)}
        />
      }
      analyzeTabContent={analyzeInspector}
      libraryTabContent={libraryInspector}
      libraryBadgeCount={libraryBadgeCount}
    >
      <KpiStrip items={kpiItems} />

      {!deconv.valid && deconv.error && (
        <div className="px-4 pt-2.5">
          <InlineNotice tone="warning" title="Peak Fit Window" message={deconv.error} />
        </div>
      )}

      <div className="bg-white shrink-0">
        <ScientificPlot
          frameless
          title="Raman Spectrum"
          subtitle={`${primarySlot.label} · λ_L = ${activeLaserNm} nm${
            baselineMode === 'modpoly'
              ? ` · ModPoly deg ${modPolyDegree}`
              : baselineMode === 'piecewise-linear'
              ? ' · Linear Baseline'
              : ''
          }`}
          xLabel="Raman Shift (cm⁻¹)"
          yLabel={normalize ? 'Normalized Intensity (a.u.)' : 'Intensity (counts)'}
          series={plotSeries}
          height={420}
          defaultYDomain={primaryYDomain}
          highlightRange={{ min: winMin, max: winMax, label: 'Fit Window' }}
          onRangeSelect={(lo, hi) => {
            setWinMin(Math.round(lo));
            setWinMax(Math.round(hi));
          }}
          rangeSelectLabel="Select Fit Window"
          formatCrosshairX={(shift) => `Shift = ${shift.toFixed(1)} cm⁻¹`}
          guideLines={modeGuideLines}
          annotations={
            deconv.valid && deconv.peakCount === 1 && primaryComp
              ? [
                  {
                    x: primaryComp.shift0,
                    y:
                      deconv.compositeCurve.reduce(
                        (best, pt) =>
                          Math.abs(pt.x - primaryComp.shift0) <
                          Math.abs(best.x - primaryComp.shift0)
                            ? pt
                            : best,
                        deconv.compositeCurve[0]
                      )?.y ?? primaryComp.amplitude,
                    label: `${primaryComp.shift0.toFixed(1)} cm⁻¹`,
                    color: '#C81E1E',
                  },
                ]
              : []
          }
          svgFilename={`phaselab_raman_${primarySlot.label
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')}.svg`}
          csvExport={csvExport}
          testId="raman-primary-plot"
        />
      </div>

      <AnalysisDock
        tabs={dockTabs}
        activeTabId={dockTab}
        onChangeTab={(id) => setDockTab(id as 'deconv' | 'peaks' | 'equations')}
        ariaLabel="Raman secondary analysis views"
      />
    </ModuleWorkbench>
  );
};
