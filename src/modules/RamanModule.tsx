import React, { useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  RAMAN_PRESETS,
  type ModPolyDegree,
  type RamanBaselineMode,
} from '../math/raman';
import type { PeakProfileModel, SavitzkyGolayWindow } from '../math/xrd';
import type { Point2D } from '../math/regression';
import {
  ScientificPlot,
  type PlotAnnotation,
  type PlotGuideLine,
  type PlotMetricsCallout,
  type PlotPublicationStyle,
  type PlotSeries,
} from '../components/ScientificPlot';
import { FigureStylePopover } from '../components/FigureStylePopover';
import {
  createDefaultModuleFigureStyle,
  getPaletteStroke,
  type ModuleFigureStyle,
} from '../utils/figureStyle';
import { DataUploader, type UploadedDataset } from '../components/DataUploader';
import {
  RAMAN_REF_COLORS,
  RruffReferencePanel,
  type LoadedRamanReference,
  type RamanRefDisplayStyle,
} from '../components/RruffReferencePanel';
import type { RruffReferencePhase } from '../data/rruffLibrary';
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
import {
  DataTable,
  FitQualityChip,
  NumberField,
  ScientificCautionBanner,
  SplitPane,
} from '../components/ui';
import { getRamanScientificCautions } from '../utils/fitDiagnostics';
import { useWorkspace } from '../context/WorkspaceContext';
import { useFileImport } from '../context/FileImportContext';
import type { RamanDatasetSlot } from '../utils/workspace';
import { formatFixed } from '../utils/formatters';
import { sanitizeFilename } from '../utils/plotExport';

const SERIES_COLORS = ['#1E3A5F', '#0F766E', '#B45309'];
const DECONV_SUBPEAK_COLORS = ['#0F766E', '#B45309', '#6D28D9'];
const LASER_PRESETS = ['532', '633', '785'] as const;

interface RamanModuleProps {
  requestedSubTab?: { moduleId: string; subTab: string; seq: number } | null;
}

export const RamanModule: React.FC<RamanModuleProps> = ({ requestedSubTab }) => {
  const {
    modules,
    derived,
    figureStyles,
    customRamanLibrary,
    saveCustomRamanPhase,
    deleteCustomRamanPhase,
    setRamanState,
  } = useWorkspace();
  const figureStyle: ModuleFigureStyle =
    figureStyles.raman ?? createDefaultModuleFigureStyle('raman');
  const [dockTab, setDockTab] = useState<'deconv' | 'peaks' | 'equations'>('deconv');

  useEffect(() => {
    if (
      requestedSubTab &&
      requestedSubTab.moduleId === 'raman' &&
      (requestedSubTab.subTab === 'deconv' ||
        requestedSubTab.subTab === 'peaks' ||
        requestedSubTab.subTab === 'equations')
    ) {
      setDockTab(requestedSubTab.subTab);
    }
  }, [requestedSubTab]);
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

  const {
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
    kpis,
    display,
  } = derived.raman;

  const isPubStyled = figureStyle.preset !== 'workbench' || figureStyle.palette !== 'archival';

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
      const palStroke = getPaletteStroke(figureStyle.palette, idx);
      const strokeColor = isPubStyled
        ? palStroke.color
        : SERIES_COLORS[idx % SERIES_COLORS.length];
      list.push({
        id: item.slot.id,
        label:
          idx === 0
            ? item.slot.label
            : `${item.slot.label}${verticalOffset > 0 ? ` (+${verticalOffset * idx}%)` : ''}`,
        points: item.displayPts,
        color: strokeColor,
        type: 'line',
        strokeWidth: isPubStyled ? figureStyle.strokeWidth : idx === 0 ? 1.65 : 1.35,
        dashArray: isPubStyled ? palStroke.dashArray : undefined,
      });
    });

    if (deconv.valid) {
      const localBaseY =
        deconv.baselineCurve.length > 0
          ? Math.min(...deconv.baselineCurve.map((pt) => pt.y))
          : 0;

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
          const compColor =
            figureStyle.palette === 'archival'
              ? DECONV_SUBPEAK_COLORS[idx % DECONV_SUBPEAK_COLORS.length]
              : getPaletteStroke(figureStyle.palette, idx + 1).color;
          list.push({
            id: `raman-sub-${comp.index}`,
            label: `Band ${comp.index} (${comp.shift0.toFixed(1)} cm⁻¹)`,
            points: comp.curve,
            color: compColor,
            type: 'line',
            strokeWidth: 1.35,
            dashed: !figureStyle.ramanComponentFills,
            opacity: 0.92,
            baselineY: figureStyle.ramanComponentFills ? localBaseY : undefined,
            areaFillOpacity: figureStyle.ramanComponentFills ? 0.16 : undefined,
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
        color: figureStyle.palette === 'grayscale' ? '#000000' : '#C81E1E',
        type: 'line',
        strokeWidth: 1.9,
        dashArray: figureStyle.palette === 'grayscale' ? '5 3' : undefined,
        baselineY:
          deconv.peakCount === 1 && figureStyle.ramanComponentFills ? localBaseY : undefined,
        areaFillOpacity:
          deconv.peakCount === 1 && figureStyle.ramanComponentFills ? 0.14 : undefined,
        includeInAutoScale: false,
      });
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
    figureStyle.palette,
    figureStyle.strokeWidth,
    figureStyle.ramanComponentFills,
    isPubStyled,
  ]);

  // Reference vibrational mode markers + optional Publication band-center guides
  const modeGuideLines = useMemo<PlotGuideLine[]>(() => {
    const guides: PlotGuideLine[] = [];
    if (showModeMarkers && primaryPreset) {
      primaryPreset.referenceModes.forEach((m) => {
        guides.push({
          axis: 'x',
          value: m.shiftCm,
          label: `${m.label} (${m.shiftCm})`,
          color: '#0F766E',
          dashed: true,
        });
      });
    }
    if (figureStyle.ramanBandCenterGuides && deconv.valid) {
      deconv.components.forEach((comp, idx) => {
        const matchedMode = detectedPeaks.find(
          (pk) => pk.modeLabel && Math.abs(pk.shiftCm - comp.shift0) <= 30
        );
        const lbl = matchedMode?.modeLabel
          ? `${matchedMode.modeLabel} ${comp.shift0.toFixed(0)}`
          : `${comp.shift0.toFixed(0)} cm⁻¹`;
        guides.push({
          axis: 'x',
          value: comp.shift0,
          label: lbl,
          color:
            figureStyle.palette === 'archival'
              ? DECONV_SUBPEAK_COLORS[idx % DECONV_SUBPEAK_COLORS.length]
              : getPaletteStroke(figureStyle.palette, idx + 1).color,
          dashed: true,
        });
      });
    }
    return guides;
  }, [
    showModeMarkers,
    primaryPreset,
    figureStyle.ramanBandCenterGuides,
    figureStyle.palette,
    deconv,
    detectedPeaks,
  ]);

  const ramanAnnotations = useMemo<PlotAnnotation[]>(() => {
    if (!deconv.valid) return [];
    if (figureStyle.ramanLabelOrientation === 'vertical') {
      return deconv.components.map((comp, idx) => {
        const yPt = comp.curve.reduce(
          (best, pt) =>
            Math.abs(pt.x - comp.shift0) < Math.abs(best.x - comp.shift0) ? pt : best,
          comp.curve[0] ?? { x: comp.shift0, y: comp.amplitude }
        );
        const matchedMode = detectedPeaks.find(
          (pk) => pk.modeLabel && Math.abs(pk.shiftCm - comp.shift0) <= 30
        );
        return {
          x: comp.shift0,
          y: yPt.y,
          label: matchedMode?.modeLabel
            ? `${matchedMode.modeLabel} (${comp.shift0.toFixed(0)} cm⁻¹)`
            : `${comp.shift0.toFixed(0)} cm⁻¹`,
          color:
            figureStyle.palette === 'archival'
              ? DECONV_SUBPEAK_COLORS[idx % DECONV_SUBPEAK_COLORS.length]
              : getPaletteStroke(figureStyle.palette, idx + 1).color,
        };
      });
    }
    if (deconv.peakCount === 1 && primaryComp) {
      return [
        {
          x: primaryComp.shift0,
          y:
            deconv.compositeCurve.reduce(
              (best, pt) =>
                Math.abs(pt.x - primaryComp.shift0) < Math.abs(best.x - primaryComp.shift0)
                  ? pt
                  : best,
              deconv.compositeCurve[0]
            )?.y ?? primaryComp.amplitude,
          label: `${primaryComp.shift0.toFixed(1)} cm⁻¹`,
          color: '#C81E1E',
        },
      ];
    }
    return [];
  }, [
    deconv,
    primaryComp,
    detectedPeaks,
    figureStyle.ramanLabelOrientation,
    figureStyle.palette,
  ]);

  const ramanMetricsCallout = useMemo<PlotMetricsCallout | undefined>(() => {
    if (!figureStyle.ramanMetricsCallout) return undefined;
    const lines: string[] = [];
    if (bandRatio.isCarbonDGRatio && bandRatio.valid) {
      lines.push(`I_D / I_G = ${display.bandRatioHeight}`);
      if (bandRatio.areaRatio !== null) {
        lines.push(`A_D / A_G = ${display.bandRatioArea}`);
      }
      if (bandRatio.laNm !== null) {
        lines.push(`L_a = ${display.carbonLa} nm (λ=${display.laserNm} nm)`);
      }
      if (deconv.valid) {
        lines.push(`Fit R² = ${display.fitR2}`);
      }
    } else if (deconv.valid && primaryComp) {
      lines.push(`ν₀ = ${primaryComp.shift0.toFixed(1)} cm⁻¹`);
      lines.push(`FWHM = ${primaryComp.fwhm.toFixed(1)} cm⁻¹`);
      lines.push(`Fit R² = ${display.fitR2}`);
    }
    if (lines.length === 0) return undefined;
    return {
      title: bandRatio.isCarbonDGRatio ? 'Carbon Order' : 'Deconvolution',
      lines,
      corner: 'top-left',
    };
  }, [figureStyle.ramanMetricsCallout, bandRatio, display, deconv, primaryComp]);

  const ramanPublicationStyle = useMemo<PlotPublicationStyle>(
    () => ({
      preset: figureStyle.preset,
      axisBox: figureStyle.axisBox,
      tickDirection: figureStyle.tickDirection,
      mirroredTicks: figureStyle.mirroredTicks,
      minorTicks: figureStyle.minorTicks,
      gridlines: figureStyle.gridlines,
      hideYNumbers: figureStyle.hideYNumbers,
      frameStrokeWidth: figureStyle.frameStrokeWidth,
      fontFamily: figureStyle.fontFamily,
      fontScale: figureStyle.fontScale,
      legendPlacement: figureStyle.legendPlacement,
      panelLabel: figureStyle.panelLabel,
      panelLabelPlacement: figureStyle.panelLabelPlacement,
      annotationOrientation: figureStyle.ramanLabelOrientation,
      metricsCallout: ramanMetricsCallout,
    }),
    [figureStyle, ramanMetricsCallout]
  );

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
    saveCustomRamanPhase(phase);
  };

  const handleDeleteCustomPhase = (phaseId: string) => {
    deleteCustomRamanPhase(phaseId);
    setLoadedRefs((prev) => prev.filter((r) => r.phaseId !== phaseId));
  };

  const kpiItems: KpiItem[] = [
    {
      label: kpis.primaryBandLabel,
      value: display.dominantShift,
      unit: 'cm⁻¹',
      detail: deconv.valid ? `Fit R² = ${display.fitR2}` : undefined,
      tone: 'accent',
    },
    {
      label: 'FWHM',
      value: display.dominantFwhm,
      unit: 'cm⁻¹',
      detail: primaryComp ? `η = ${formatFixed(primaryComp.eta, 2)}` : undefined,
    },
    {
      label: bandRatio.isCarbonDGRatio ? 'Band Ratio (I_D / I_G)' : 'Band Ratio (I_A / I_B)',
      value: display.bandRatioHeight,
      detail:
        bandRatio.valid && bandRatio.areaRatio !== null
          ? `Area = ${display.bandRatioArea}`
          : undefined,
    },
    bandRatio.isCarbonDGRatio && bandRatio.laNm !== null
      ? {
          label: 'Carbon La (Cançado)',
          value: display.carbonLa,
          unit: 'nm',
          detail: `λ_L = ${display.laserNm} nm`,
          tone: 'good',
        }
      : {
          label: 'Deconvolution R²',
          value: display.fitR2,
          detail: deconv.valid ? `RMSE = ${formatFixed(deconv.rmseIntensity, 1)}` : undefined,
          tone: deconv.valid && deconv.fitRSquared >= 0.99 ? 'good' : 'default',
        },
  ];

  const csvExport = useMemo(
    () => ({
      filename: `phaselab_raman_${sanitizeFilename(primarySlot.label)}.csv`,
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

  const ramanCautions = useMemo(
    () => getRamanScientificCautions(modules.raman, derived.raman),
    [modules.raman, derived.raman],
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

      <InspectorAccordion
        title="Peak Fit & Laser"
        defaultOpen
        meta={<FitQualityChip rSquared={deconv.valid ? deconv.fitRSquared : null} />}
      >
        <div className="space-y-2.5">
          <div>
            <span className="block text-[11px] text-[var(--ink-secondary)] mb-1">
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
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[var(--ink-secondary)]">
                <span>Custom λ_L</span>
                <NumberField
                  ariaLabel="Custom laser wavelength"
                  min={0}
                  max={1200}
                  strictMin
                  step={0.5}
                  unit="nm"
                  widthClass="w-24"
                  value={customLaserNm}
                  onChange={(v) => {
                    if (Number.isFinite(v) && v > 0) setCustomLaserNm(v);
                  }}
                />
              </div>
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

          <ScientificCautionBanner cautions={ramanCautions} />
        </div>
      </InspectorAccordion>

      <InspectorAccordion
        title="Peak Detection"
        defaultOpen={false}
        meta={
          <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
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
        customLibrary={customRamanLibrary}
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
          <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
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
                  className="text-[var(--ink-secondary)] hover:text-[var(--status-error)] min-w-[24px] min-h-[24px] inline-flex items-center justify-center rounded-[var(--radius-control)]"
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
        <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[var(--border-hairline)] overflow-hidden">
          {/* Deconvolution Component Table */}
          <div className="xl:col-span-7 min-w-0 flex flex-col min-h-0 overflow-hidden">
            {deconv.valid ? (
              <section
                data-testid="raman-deconv-table"
                className="flex-1 min-h-0 flex flex-col overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] shrink-0">
                  <div>
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                      {deconv.peakCount > 1
                        ? `Multi-Peak Deconvolution (${deconv.peakCount} Components)`
                        : 'Single-Peak Profile Fit'}
                    </h3>
                    <p className="text-[11px] font-mono text-[var(--ink-secondary)]">
                      Pseudo-Voigt fit across [{winMin}, {winMax} cm⁻¹]
                    </p>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-xs tabular-nums text-[var(--ink-secondary)]">
                    <span>
                      R² = <strong className="text-[var(--ink-primary)]">{display.fitR2}</strong>
                    </span>
                    <span>
                      RMSE ={' '}
                      <strong className="text-[var(--ink-primary)]">{formatFixed(deconv.rmseIntensity, 2)}</strong>
                    </span>
                  </div>
                </div>
                <DataTable
                  rows={deconv.components}
                  rowKey={(c) => String(c.index)}
                  columns={[
                    {
                      key: 'comp',
                      header: 'Component',
                      render: (c, idx) => (
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ink-primary)]">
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
                      ),
                    },
                    {
                      key: 'center',
                      header: 'Center (cm⁻¹)',
                      align: 'right',
                      mono: true,
                      render: (c) => (
                        <span className="font-semibold text-[var(--ink-primary)]">
                          {c.shift0.toFixed(1)}
                        </span>
                      ),
                    },
                    {
                      key: 'height',
                      header: 'Height',
                      align: 'right',
                      mono: true,
                      render: (c) => c.amplitude.toFixed(1),
                    },
                    {
                      key: 'fwhm',
                      header: 'FWHM',
                      align: 'right',
                      mono: true,
                      render: (c) => c.fwhm.toFixed(1),
                    },
                    {
                      key: 'eta',
                      header: 'η',
                      align: 'right',
                      mono: true,
                      render: (c) => (
                        <span className="text-[var(--ink-secondary)]">{c.eta.toFixed(2)}</span>
                      ),
                    },
                    {
                      key: 'area',
                      header: 'Area',
                      align: 'right',
                      mono: true,
                      render: (c) => c.area.toFixed(0),
                    },
                    {
                      key: 'areaPct',
                      header: '% Area',
                      align: 'right',
                      mono: true,
                      render: (c) => (
                        <span className="font-semibold text-[var(--ink-primary)]">
                          {c.areaPct.toFixed(1)}%
                        </span>
                      ),
                    },
                  ]}
                />
              </section>
            ) : (
              <div className="p-4">
                <InlineEmptyBar message="Adjust the fit window to cover a Raman band for Pseudo-Voigt fitting." />
              </div>
            )}
          </div>

          {/* Band Ratio & Carbon La Calculator (seamless edge-to-edge) */}
          <div
            className="xl:col-span-5 min-h-0 overflow-y-auto p-4 space-y-3 bg-[var(--bg-canvas)]"
            data-testid="raman-band-ratio"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
              Band Ratio &amp; Carbon La (Cançado)
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="block text-[10px] uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                  Band A
                </span>
                <select
                  aria-label="Raman Band A"
                  value={resolvedRatioIds.idA}
                  onChange={(e) => setBandAId(e.target.value)}
                  className="w-full h-7 px-2 text-xs font-mono bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
                >
                  {detectedPeaks.map((pk) => (
                    <option key={pk.id} value={pk.id}>
                      {pk.shiftCm.toFixed(0)} cm⁻¹{pk.modeLabel ? ` (${pk.modeLabel})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-[10px] uppercase tracking-wider text-[var(--ink-muted)] mb-1">
                  Band B
                </span>
                <select
                  aria-label="Raman Band B"
                  value={resolvedRatioIds.idB}
                  onChange={(e) => setBandBId(e.target.value)}
                  className="w-full h-7 px-2 text-xs font-mono bg-[var(--bg-canvas)] border border-[var(--border-control)] rounded-[var(--radius-control)] text-[var(--ink-primary)] focus:outline-none focus:border-[var(--cta-bg)]"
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
              <div className="grid grid-cols-2 divide-x divide-[var(--border-hairline)] border-y border-[var(--border-hairline)] py-2.5 font-mono tabular-nums">
                <div className="pr-3">
                  <div className="text-[10px] font-sans uppercase tracking-wider text-[var(--ink-muted)]">
                    Height I_A / I_B
                  </div>
                  <div className="text-base font-semibold text-[var(--ink-primary)] mt-0.5">
                    {formatFixed(bandRatio.heightRatio, 3)}
                  </div>
                </div>
                <div className="pl-3">
                  <div className="text-[10px] font-sans uppercase tracking-wider text-[var(--ink-muted)]">
                    Area A_A / A_B
                  </div>
                  <div className="text-base font-semibold text-[var(--ink-primary)] mt-0.5">
                    {formatFixed(bandRatio.areaRatio, 3)}
                  </div>
                </div>
              </div>
            )}

            {bandRatio.isCarbonDGRatio && bandRatio.laNm !== null && (
              <div className="space-y-0.5 pt-0.5">
                <div className="flex items-baseline justify-between font-mono text-xs">
                  <span className="text-[11px] font-sans font-medium text-[var(--ink-secondary)]">
                    Cançado La (λ_L = {display.laserNm} nm)
                  </span>
                  <span className="text-sm font-semibold text-[var(--ink-primary)] tabular-nums">
                    {display.carbonLa} nm
                  </span>
                </div>
                {bandRatio.laAreaNm !== null && (
                  <div className="text-[10px] font-mono text-[var(--ink-muted)] tabular-nums">
                    Using A_D/A_G: {formatFixed(bandRatio.laAreaNm, 1)} nm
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
      flush: true,
      content:
        detectedPeaks.length === 0 ? (
          <div className="p-4">
            <InlineEmptyBar
              message={`No Raman bands exceed ${prominencePct}% prominence. Lower the threshold in the Peak Detection accordion.`}
            />
          </div>
        ) : (
          <div
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
            data-testid="raman-detected-peaks"
          >
            <div className="flex items-center justify-between px-4 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[11px] text-[var(--ink-secondary)] shrink-0">
              <span>Click any detected band to snap the fit window</span>
              <span className="font-mono text-[var(--ink-muted)]">Prominence ≥ {prominencePct}%</span>
            </div>
            <DataTable
              rows={detectedPeaks}
              rowKey={(pk) => pk.id}
              isRowActive={(pk) =>
                Math.abs(pk.windowMin - winMin) < 10 &&
                Math.abs(pk.windowMax - winMax) < 10
              }
              onRowClick={(pk) => {
                setWinMin(pk.windowMin);
                setWinMax(pk.windowMax);
                setDeconvCount(1);
              }}
              columns={[
                {
                  key: 'shift',
                  header: 'Shift (cm⁻¹)',
                  mono: true,
                  render: (pk) => (
                    <span
                      title={`Snap fit window to [${pk.windowMin}, ${pk.windowMax}] cm⁻¹`}
                      className="text-[var(--ink-primary)]"
                    >
                      {pk.shiftCm.toFixed(1)}
                    </span>
                  ),
                },
                {
                  key: 'mode',
                  header: 'Mode',
                  render: (pk) => (
                    <span className="text-[var(--ink-secondary)]">{pk.modeLabel || '—'}</span>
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
                  header: 'FWHM (cm⁻¹)',
                  align: 'right',
                  mono: true,
                  render: (pk) => pk.fwhmCm.toFixed(1),
                },
                {
                  key: 'window',
                  header: 'Window (cm⁻¹)',
                  align: 'right',
                  mono: true,
                  render: (pk) => (
                    <span className="text-[var(--ink-muted)]">
                      {pk.windowMin}–{pk.windowMax}
                    </span>
                  ),
                },
              ]}
            />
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

      <SplitPane
        storageKey="raman"
        top={
          <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg-canvas)] overflow-hidden">
            {!deconv.valid && deconv.error && (
              <div className="px-4 pt-2 shrink-0">
                <InlineNotice tone="warning" title="Peak Fit Window" message={deconv.error} />
              </div>
            )}

            <ScientificPlot
              frameless
              fillHeight
              title="Raman Spectrum"
              subtitle={`${primarySlot.label} · λ_L = ${activeLaserNm} nm${
                baselineMode === 'modpoly'
                  ? ` · ModPoly deg ${modPolyDegree}`
                  : baselineMode === 'piecewise-linear'
                  ? ' · Linear Baseline'
                  : ''
              }`}
              toolbarBeforeExport={
                <FigureStylePopover
                  moduleId="raman"
                  isStacked={datasets.length > 1 && verticalOffset > 0}
                />
              }
              publicationStyle={ramanPublicationStyle}
              xLabel="Raman Shift (cm⁻¹)"
              yLabel={
                figureStyle.hideYNumbers || normalize
                  ? 'Intensity (a.u.)'
                  : 'Intensity (counts)'
              }
              series={plotSeries}
              height={420}
              residualSeries={
                figureStyle.ramanShowResidual &&
                deconv.valid &&
                deconv.peakCount > 1 &&
                deconv.residualCurve.length > 0
                  ? {
                      label: 'Resid. (I_obs − I_fit)',
                      points: deconv.residualCurve,
                      color: '#575753',
                    }
                  : undefined
              }
              highlightRange={{ min: winMin, max: winMax, label: 'Fit Window' }}
              onRangeSelect={(lo, hi) => {
                setWinMin(Math.round(lo));
                setWinMax(Math.round(hi));
              }}
              rangeSelectLabel="Select Fit Window"
              formatCrosshairX={(shift) => `Shift = ${shift.toFixed(1)} cm⁻¹`}
              guideLines={modeGuideLines}
              snapPeaks={detectedPeaks.map((pk) => ({
                x: pk.shiftCm,
                label: pk.modeLabel
                  ? `${pk.modeLabel} ${pk.shiftCm.toFixed(1)} cm⁻¹`
                  : `${pk.shiftCm.toFixed(1)} cm⁻¹`,
              }))}
              annotations={ramanAnnotations}
              svgFilename={`phaselab_raman_${sanitizeFilename(primarySlot.label)}.svg`}
              csvExport={csvExport}
              testId="raman-primary-plot"
            />
          </div>
        }
        bottom={
          <AnalysisDock
            tabs={dockTabs}
            activeTabId={dockTab}
            onChangeTab={(id) => setDockTab(id as 'deconv' | 'peaks' | 'equations')}
            ariaLabel="Raman secondary analysis views"
          />
        }
      />
    </ModuleWorkbench>
  );
};
