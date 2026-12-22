import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Plus, Trash2 } from 'lucide-react';
import { TAUC_PRESETS } from '../data/presets';
import {
  TAUC_TRANSITIONS,
  analyzeTaucPlot,
  autoDetectTaucEdge,
  suggestUrbachWindow,
  type ExtrapolationMode,
  type OpticalInputMode,
  type TaucSmoothWindow,
  type TaucTransitionType,
} from '../math/tauc';
import type { Point2D } from '../math/regression';
import { formatFixed, formatR2, formatSignedDelta } from '../utils/formatters';
import { sanitizeFilename } from '../utils/plotExport';
import {
  ScientificPlot,
  type PlotAnnotation,
  type PlotCustomInset,
  type PlotGuideLine,
  type PlotMetricsCallout,
  type PlotPublicationStyle,
  type PlotSeries,
  type PlotShadedBand,
} from '../components/ScientificPlot';
import { FigureStylePopover } from '../components/FigureStylePopover';
import {
  createDefaultModuleFigureStyle,
  getPaletteStroke,
  type ModuleFigureStyle,
} from '../utils/figureStyle';
import { DataUploader, type UploadedDataset } from '../components/DataUploader';
import { KpiStrip, type KpiItem } from '../components/KpiStrip';
import { EquationsDrawer } from '../components/EquationsDrawer';
import {
  InlineNotice,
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
import { getTaucScientificCautions } from '../utils/fitDiagnostics';
import { useWorkspace } from '../context/WorkspaceContext';
import { useFileImport } from '../context/FileImportContext';
import type { ComparisonOpticalSample, OpticalViewMode } from '../utils/workspace';

const COMPARE_PALETTE = ['#0F766E', '#B45309'];

function inputModeLabel(mode: OpticalInputMode): string {
  switch (mode) {
    case 'absorbance':
      return 'Absorbance (A)';
    case 'transmittance-pct':
      return 'Transmittance (%T)';
    case 'reflectance-frac':
      return 'Diffuse Reflectance (R)';
    default:
      return 'Diffuse Reflectance (%R)';
  }
}

interface TaucModuleProps {
  requestedSubTab?: { moduleId: string; subTab: string; seq: number } | null;
}

export const TaucModule: React.FC<TaucModuleProps> = ({ requestedSubTab }) => {
  const { modules, derived, figureStyles, setTaucState } = useWorkspace();
  const figureStyle: ModuleFigureStyle =
    figureStyles.tauc ?? createDefaultModuleFigureStyle('tauc');
  const { registerModuleDropHandler } = useFileImport();
  const taucState = modules.tauc;
  const {
    presetId,
    uploaded,
    inputMode,
    transition,
    smoothWindow,
    extrapolationMode,
    hvMin,
    hvMax,
    baseMin,
    baseMax,
    dragTarget,
    viewMode,
    urbachMin,
    urbachMax,
    comparisons,
    comparePresetPick,
  } = taucState;

  const [dockTab, setDockTab] = useState<'urbach' | 'compare' | 'equations'>('urbach');

  useEffect(() => {
    if (
      requestedSubTab &&
      requestedSubTab.moduleId === 'tauc' &&
      (requestedSubTab.subTab === 'urbach' ||
        requestedSubTab.subTab === 'compare' ||
        requestedSubTab.subTab === 'equations')
    ) {
      setDockTab(requestedSubTab.subTab);
    }
  }, [requestedSubTab]);

  const setPresetId = (v: string | null) => setTaucState((p) => ({ ...p, presetId: v }));
  const setUploaded = (v: UploadedDataset | null) => setTaucState((p) => ({ ...p, uploaded: v }));
  const setInputMode = (v: OpticalInputMode) => setTaucState((p) => ({ ...p, inputMode: v }));
  const setTransition = (v: TaucTransitionType) => setTaucState((p) => ({ ...p, transition: v }));
  const setSmoothWindow = (v: TaucSmoothWindow) => setTaucState((p) => ({ ...p, smoothWindow: v }));
  const setExtrapolationMode = (v: ExtrapolationMode) =>
    setTaucState((p) => ({ ...p, extrapolationMode: v }));
  const setHvMin = (v: number) => setTaucState((p) => ({ ...p, hvMin: v }));
  const setHvMax = (v: number) => setTaucState((p) => ({ ...p, hvMax: v }));
  const setBaseMin = (v: number) => setTaucState((p) => ({ ...p, baseMin: v }));
  const setBaseMax = (v: number) => setTaucState((p) => ({ ...p, baseMax: v }));
  const setDragTarget = (v: 'edge' | 'baseline') => setTaucState((p) => ({ ...p, dragTarget: v }));
  const setViewMode = (v: OpticalViewMode) => setTaucState((p) => ({ ...p, viewMode: v }));
  const setUrbachMin = (v: number) => setTaucState((p) => ({ ...p, urbachMin: v }));
  const setUrbachMax = (v: number) => setTaucState((p) => ({ ...p, urbachMax: v }));
  const setComparisons = (
    u:
      | ComparisonOpticalSample[]
      | ((prev: ComparisonOpticalSample[]) => ComparisonOpticalSample[])
  ) =>
    setTaucState((prev) => ({
      ...prev,
      comparisons: typeof u === 'function' ? u(prev.comparisons) : u,
    }));
  const setComparePresetPick = (v: string) => setTaucState((p) => ({ ...p, comparePresetPick: v }));

  const {
    activePreset,
    rawPoints,
    activeName,
    activeFullName,
    analysis,
    urbach,
    energyBounds,
    comparisonAnalyses,
    opticalLogLabel,
    display,
  } = derived.tauc;

  const syncUrbachToDataset = (
    pts: Point2D[],
    mode: OpticalInputMode,
    trans: TaucTransitionType,
    win: [number, number],
    sm: TaucSmoothWindow
  ) => {
    const tmp = analyzeTaucPlot(pts, mode, trans, win[0], win[1], { smoothWindow: sm });
    const [uLo, uHi] = suggestUrbachWindow(tmp.points, tmp.bandGapEv);
    setUrbachMin(uLo);
    setUrbachMax(uHi);
  };

  const handleSelectPreset = (id: string) => {
    const p = TAUC_PRESETS.find((item) => item.id === id);
    if (!p) return;
    setPresetId(p.id);
    setUploaded(null);
    setInputMode(p.inputMode);
    setTransition(p.defaultTransition);
    setHvMin(p.defaultWindowEv[0]);
    setHvMax(p.defaultWindowEv[1]);
    setBaseMin(p.defaultBaselineWindowEv[0]);
    setBaseMax(p.defaultBaselineWindowEv[1]);
    setUrbachMin(p.defaultUrbachWindowEv[0]);
    setUrbachMax(p.defaultUrbachWindowEv[1]);
  };

  const handleUpload = (dataset: UploadedDataset) => {
    setUploaded(dataset);
    setPresetId(null);
    const detected = autoDetectTaucEdge(dataset.points, inputMode, transition, smoothWindow);
    if (detected.valid) {
      setHvMin(detected.hvMin);
      setHvMax(detected.hvMax);
      setBaseMin(detected.baselineMin);
      setBaseMax(detected.baselineMax);
      syncUrbachToDataset(
        dataset.points,
        inputMode,
        transition,
        [detected.hvMin, detected.hvMax],
        smoothWindow
      );
    } else {
      const hvs = dataset.points
        .map((pt) => (pt.x > 0 ? 1239.84193 / pt.x : NaN))
        .filter((v) => Number.isFinite(v));
      if (hvs.length >= 4) {
        const lo = Math.min(...hvs);
        const hi = Math.max(...hvs);
        const span = hi - lo;
        setHvMin(Number((lo + span * 0.45).toFixed(2)));
        setHvMax(Number((lo + span * 0.72).toFixed(2)));
        setBaseMin(Number((lo + span * 0.12).toFixed(2)));
        setBaseMax(Number((lo + span * 0.34).toFixed(2)));
      }
    }
  };

  const handleUploadRef = useRef(handleUpload);
  handleUploadRef.current = handleUpload;

  useEffect(() => {
    return registerModuleDropHandler({
      moduleId: 'tauc',
      label: 'UV-Vis / Tauc',
      xLabelHint: 'Wavelength λ (nm)',
      yLabelHint: 'Reflectance (%R) / Absorbance',
      onTabularData: (points, fileName) => {
        handleUploadRef.current({
          fileName,
          table: {
            headers: ['Wavelength (nm)', 'Signal'],
            rows: points.map((p) => [p.x, p.y]),
            columnCount: 2,
            delimiterLabel: 'Tabular',
            skippedHeaderLines: 0,
          },
          xCol: 0,
          yCol: 1,
          points,
        });
      },
    });
  }, [registerModuleDropHandler]);

  const handleAutoDetectEdge = () => {
    const det = autoDetectTaucEdge(rawPoints, inputMode, transition, smoothWindow);
    if (!det.valid) return;
    setHvMin(det.hvMin);
    setHvMax(det.hvMax);
    setBaseMin(det.baselineMin);
    setBaseMax(det.baselineMax);
    const [uLo, uHi] = suggestUrbachWindow(analysis.points, det.bandGapEv);
    setUrbachMin(uLo);
    setUrbachMax(uHi);
  };

  const handleAutoDetectEdgeRef = useRef(handleAutoDetectEdge);
  handleAutoDetectEdgeRef.current = handleAutoDetectEdge;

  useEffect(() => {
    const onAutoEdge = () => {
      handleAutoDetectEdgeRef.current();
    };
    window.addEventListener('phaselab:auto-detect-edge', onAutoEdge);
    return () => window.removeEventListener('phaselab:auto-detect-edge', onAutoEdge);
  }, []);

  const taucCautions = useMemo(
    () => getTaucScientificCautions(taucState, derived.tauc),
    [taucState, derived.tauc],
  );

  const handleAddComparisonPreset = () => {
    if (comparisons.length >= 2) return;
    const p = TAUC_PRESETS.find((item) => item.id === comparePresetPick);
    if (!p) return;
    if (comparisons.some((c) => c.id === p.id)) return;
    const usedColors = new Set(comparisons.map((c) => c.color));
    const nextColor = COMPARE_PALETTE.find((c) => !usedColors.has(c)) ?? '#0F766E';
    setComparisons((prev) => [
      ...prev,
      {
        id: p.id,
        name: p.shortName,
        color: nextColor,
        inputMode: p.inputMode,
        transition: p.defaultTransition,
        windowEv: [...p.defaultWindowEv] as [number, number],
        baselineWindowEv: [...p.defaultBaselineWindowEv] as [number, number],
        points: p.points,
      },
    ]);
  };

  const handleUploadComparison = (dataset: UploadedDataset) => {
    if (comparisons.length >= 2) return;
    const det = autoDetectTaucEdge(dataset.points, inputMode, transition, smoothWindow);
    const usedColors = new Set(comparisons.map((c) => c.color));
    const nextColor = COMPARE_PALETTE.find((c) => !usedColors.has(c)) ?? '#B45309';
    setComparisons((prev) => [
      ...prev,
      {
        id: `upload-${Date.now()}`,
        name: dataset.fileName.replace(/\.[^.]+$/, ''),
        color: nextColor,
        inputMode,
        transition,
        windowEv: det.valid ? [det.hvMin, det.hvMax] : [hvMin, hvMax],
        baselineWindowEv: det.valid ? [det.baselineMin, det.baselineMax] : [baseMin, baseMax],
        points: dataset.points,
      },
    ]);
  };

  const taucYAxisLabel = useMemo(() => {
    const base =
      inputMode === 'absorbance' || inputMode === 'transmittance-pct' ? 'A·hν' : 'F(R)·hν';
    const exp = TAUC_TRANSITIONS[transition].formulaLabel;
    return `(${base})^(${exp}) (a.u.)`;
  }, [inputMode, transition]);

  const isPubStyled = figureStyle.preset !== 'workbench' || figureStyle.palette !== 'archival';

  const taucPlotSeries = useMemo<PlotSeries[]>(() => {
    const primaryPal = getPaletteStroke(figureStyle.palette, 0);
    const list: PlotSeries[] = [
      {
        id: 'tauc-primary',
        label: `${activeName} (Primary)`,
        points: analysis.points.map((p) => ({ x: p.hv, y: p.taucY })),
        color: isPubStyled ? primaryPal.color : '#1E3A5F',
        type: 'line',
        strokeWidth: isPubStyled ? figureStyle.strokeWidth : 1.85,
        dashArray: isPubStyled ? primaryPal.dashArray : undefined,
      },
    ];

    if (analysis.valid && analysis.tangentLine.length === 2) {
      list.push({
        id: 'tauc-edge-tangent',
        label: `Edge Tangent (Eg = ${analysis.bandGapEv!.toFixed(2)} eV)`,
        points: analysis.tangentLine,
        color: figureStyle.palette === 'grayscale' ? '#000000' : '#C81E1E',
        type: 'line',
        strokeWidth: 1.85,
        dashed: true,
        includeInAutoScale: false,
      });
    }

    if (
      extrapolationMode === 'makula' &&
      analysis.valid &&
      analysis.baselineLine.length === 2
    ) {
      list.push({
        id: 'tauc-makula-baseline',
        label: 'Sub-Bandgap Baseline (Makula)',
        points: analysis.baselineLine,
        color: figureStyle.palette === 'grayscale' ? '#444444' : '#6D28D9',
        type: 'line',
        strokeWidth: 1.65,
        dashed: true,
        includeInAutoScale: false,
      });
    }

    comparisonAnalyses.forEach(({ sample, res }, idx) => {
      const cmpPal = getPaletteStroke(figureStyle.palette, idx + 1);
      const cmpColor = isPubStyled ? cmpPal.color : sample.color;
      list.push({
        id: `cmp-curve-${sample.id}`,
        label: `${sample.name}${res.bandGapEv !== null ? ` (${res.bandGapEv.toFixed(2)} eV)` : ''}`,
        points: res.points.map((p) => ({ x: p.hv, y: p.taucY })),
        color: cmpColor,
        type: 'line',
        strokeWidth: isPubStyled ? figureStyle.strokeWidth : 1.6,
        dashArray: isPubStyled ? cmpPal.dashArray : undefined,
        opacity: 0.92,
      });
      if (res.valid && res.tangentLine.length === 2) {
        list.push({
          id: `cmp-tan-${sample.id}`,
          label: `${sample.name} Tangent`,
          points: res.tangentLine,
          color: cmpColor,
          type: 'line',
          strokeWidth: 1.35,
          dashed: true,
          opacity: 0.78,
          includeInAutoScale: false,
          showInLegend: false,
        });
      }
    });
    return list;
  }, [
    activeName,
    analysis,
    extrapolationMode,
    comparisonAnalyses,
    figureStyle.palette,
    figureStyle.strokeWidth,
    isPubStyled,
  ]);

  const rawSpectrumSeries = useMemo<PlotSeries[]>(() => {
    const primaryPal = getPaletteStroke(figureStyle.palette, 0);
    const list: PlotSeries[] = [
      {
        id: 'raw-primary',
        label: `${activeName} · ${inputModeLabel(inputMode)}`,
        points: analysis.smoothedRaw,
        color: isPubStyled ? primaryPal.color : '#1E3A5F',
        type: 'line',
        strokeWidth: isPubStyled ? figureStyle.strokeWidth : 1.75,
        dashArray: isPubStyled ? primaryPal.dashArray : undefined,
      },
    ];
    comparisonAnalyses.forEach(({ sample, res }, idx) => {
      const cmpPal = getPaletteStroke(figureStyle.palette, idx + 1);
      list.push({
        id: `raw-cmp-${sample.id}`,
        label: sample.name,
        points: res.smoothedRaw,
        color: isPubStyled ? cmpPal.color : sample.color,
        type: 'line',
        strokeWidth: isPubStyled ? figureStyle.strokeWidth : 1.55,
        dashArray: isPubStyled ? cmpPal.dashArray : undefined,
        opacity: 0.88,
      });
    });
    return list;
  }, [
    activeName,
    inputMode,
    analysis.smoothedRaw,
    comparisonAnalyses,
    figureStyle.palette,
    figureStyle.strokeWidth,
    isPubStyled,
  ]);

  const taucGuideLines = useMemo<PlotGuideLine[]>(() => {
    const guides: PlotGuideLine[] = [{ axis: 'y', value: 0, color: '#8A8A84', dashed: false }];
    if (figureStyle.taucDropLine && analysis.valid && analysis.bandGapEv !== null) {
      guides.push({
        axis: 'x',
        value: analysis.bandGapEv,
        label: `Eg = ${analysis.bandGapEv.toFixed(2)} eV`,
        color: figureStyle.palette === 'grayscale' ? '#222222' : '#C81E1E',
        dashed: true,
      });
    }
    return guides;
  }, [figureStyle.taucDropLine, figureStyle.palette, analysis.valid, analysis.bandGapEv]);

  const taucCustomInset = useMemo<PlotCustomInset | undefined>(() => {
    if (figureStyle.taucInsetMode === 'raw-drs' && analysis.smoothedRaw.length >= 2) {
      const primaryColor = isPubStyled ? getPaletteStroke(figureStyle.palette, 0).color : '#1E3A5F';
      return {
        corner: figureStyle.taucInsetCorner,
        title: 'UV-Vis / DRS',
        xLabel: 'λ (nm)',
        yLabel:
          inputMode === 'absorbance'
            ? 'Abs'
            : inputMode === 'transmittance-pct'
              ? '%T'
              : inputMode === 'reflectance-frac'
                ? 'R'
                : '%R',
        visibleSpectrumBar: figureStyle.taucShowVisibleBar,
        series: [
          {
            id: 'inset-raw-primary',
            points: analysis.smoothedRaw,
            color: primaryColor,
            strokeWidth: 1.35,
          },
          ...comparisonAnalyses.map(({ sample, res }, idx) => ({
            id: `inset-raw-cmp-${sample.id}`,
            points: res.smoothedRaw,
            color: isPubStyled ? getPaletteStroke(figureStyle.palette, idx + 1).color : sample.color,
            strokeWidth: 1.15,
          })),
        ],
        guideLines:
          analysis.valid && analysis.edgeWavelengthNm !== null
            ? [
                {
                  axis: 'x',
                  value: analysis.edgeWavelengthNm,
                  color: figureStyle.palette === 'grayscale' ? '#333333' : '#C81E1E',
                  dashed: true,
                },
              ]
            : [],
      };
    }
    if (figureStyle.taucInsetMode === 'urbach' && urbach.points.length >= 2) {
      const primaryColor = isPubStyled ? getPaletteStroke(figureStyle.palette, 0).color : '#1E3A5F';
      const insetSeries: PlotCustomInset['series'] = [
        {
          id: 'inset-urbach-data',
          points: urbach.points.map((p) => ({ x: p.hv, y: p.lnAlpha })),
          color: primaryColor,
          strokeWidth: 1.3,
        },
      ];
      if (urbach.valid && urbach.fitLine.length === 2) {
        insetSeries.push({
          id: 'inset-urbach-fit',
          points: urbach.fitLine,
          color: figureStyle.palette === 'grayscale' ? '#000000' : '#C81E1E',
          strokeWidth: 1.4,
          dashed: true,
        });
      }
      return {
        corner: figureStyle.taucInsetCorner,
        title: urbach.valid ? `Urbach (Eu = ${display.urbachEnergyMev} meV)` : 'Urbach Tail',
        xLabel: 'hν (eV)',
        yLabel: 'ln F(R)',
        series: insetSeries,
      };
    }
    return undefined;
  }, [
    figureStyle.taucInsetMode,
    figureStyle.taucInsetCorner,
    figureStyle.taucShowVisibleBar,
    figureStyle.palette,
    isPubStyled,
    inputMode,
    analysis,
    comparisonAnalyses,
    urbach,
    display.urbachEnergyMev,
  ]);

  const taucMetricsCallout = useMemo<PlotMetricsCallout | undefined>(() => {
    if (!figureStyle.taucInlineEgCallout || !analysis.valid || analysis.bandGapEv === null) {
      return undefined;
    }
    const lines = [
      `E_g = ${display.bandGapEv} eV (${display.absorptionOnsetNm} nm)`,
      `${TAUC_TRANSITIONS[transition].shortLabel} (n = ${TAUC_TRANSITIONS[transition].formulaLabel})`,
      extrapolationMode === 'makula'
        ? `Makula 2-Tangent · R² = ${display.rSquared}`
        : `Fit R² = ${display.rSquared}`,
    ];
    return {
      title: 'Optical Band Gap',
      lines,
      corner:
        figureStyle.taucInsetMode !== 'none' && figureStyle.taucInsetCorner === 'top-left'
          ? 'bottom-right'
          : 'top-left',
    };
  }, [
    figureStyle.taucInlineEgCallout,
    figureStyle.taucInsetMode,
    figureStyle.taucInsetCorner,
    analysis.valid,
    analysis.bandGapEv,
    display,
    transition,
    extrapolationMode,
  ]);

  const taucPublicationStyle = useMemo<PlotPublicationStyle>(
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
      customInset: taucCustomInset,
      metricsCallout: taucMetricsCallout,
    }),
    [figureStyle, taucCustomInset, taucMetricsCallout]
  );

  const rawPublicationStyle = useMemo<PlotPublicationStyle>(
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
    }),
    [figureStyle]
  );

  const urbachSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [
      {
        id: 'urbach-data',
        label: opticalLogLabel,
        points: urbach.points.map((p) => ({ x: p.hv, y: p.lnAlpha })),
        color: '#1E3A5F',
        type: 'line',
        strokeWidth: 1.65,
      },
    ];
    if (urbach.valid && urbach.fitLine.length === 2) {
      list.push({
        id: 'urbach-fit',
        label: `Urbach Fit (Eu = ${display.urbachEnergyMev} meV)`,
        points: urbach.fitLine,
        color: '#C81E1E',
        type: 'line',
        strokeWidth: 1.85,
        dashed: true,
      });
    }
    return list;
  }, [urbach, opticalLogLabel, display.urbachEnergyMev]);

  const taucShadedBands = useMemo<PlotShadedBand[]>(() => {
    if (extrapolationMode !== 'makula' || baseMax <= baseMin) return [];
    return [
      {
        id: 'makula-base-window',
        min: baseMin,
        max: baseMax,
        label: 'Sub-Bandgap Baseline',
        color: '#6D28D9',
      },
    ];
  }, [extrapolationMode, baseMin, baseMax]);

  const taucAnnotations = useMemo<PlotAnnotation[]>(() => {
    if (!analysis.valid || !analysis.intersectionPoint || analysis.bandGapEv === null) {
      return [];
    }
    return [
      {
        x: analysis.intersectionPoint.x,
        y: analysis.intersectionPoint.y,
        label:
          extrapolationMode === 'makula'
            ? `Eg (Makula) = ${analysis.bandGapEv.toFixed(2)} eV`
            : `Eg = ${analysis.bandGapEv.toFixed(2)} eV`,
        color: '#C81E1E',
        placement: extrapolationMode === 'makula' ? 'above-right' : 'below-right',
      },
    ];
  }, [analysis, extrapolationMode]);

  const taucYDomain = useMemo<[number, number]>(() => {
    let maxY = 0.5;
    for (const p of analysis.points) {
      if (Number.isFinite(p.taucY) && p.taucY > maxY) maxY = p.taucY;
    }
    for (const { res } of comparisonAnalyses) {
      for (const p of res.points) {
        if (Number.isFinite(p.taucY) && p.taucY > maxY) maxY = p.taucY;
      }
    }
    return [-maxY * 0.09, maxY * 1.12];
  }, [analysis.points, comparisonAnalyses]);

  const kpiItems: KpiItem[] = [
    {
      label: 'Band Gap (Eg)',
      value: display.bandGapEv,
      unit: 'eV',
      detail: `${TAUC_TRANSITIONS[transition].shortLabel} · n = ${TAUC_TRANSITIONS[transition].formulaLabel}`,
      tone: analysis.valid ? 'accent' : 'warn',
    },
    {
      label: 'Method / Fit R²',
      value: display.rSquared,
      detail:
        extrapolationMode === 'makula'
          ? `Makula 2-Tangent · ${analysis.fitCount}+${analysis.baselineFitCount} pts`
          : `Standard y=0 · ${analysis.fitCount} pts`,
      tone:
        analysis.rSquared !== null && analysis.rSquared >= 0.99
          ? 'good'
          : analysis.rSquared !== null
          ? 'warn'
          : 'default',
    },
    {
      label: 'Absorption Onset',
      value: display.absorptionOnsetNm,
      unit: 'nm',
      detail: 'λ = 1239.84 / Eg',
    },
    {
      label: 'Urbach Energy (Eu)',
      value: display.urbachEnergyMev,
      unit: 'meV',
      detail: urbach.exceedsBandGap
        ? 'Window ≥ Eg — adjust below Eg'
        : urbach.rSquared !== null
        ? `R² = ${display.urbachRSquared}`
        : 'Sub-bandgap tail',
      tone: urbach.exceedsBandGap
        ? 'warn'
        : urbach.valid && urbach.rSquared !== null && urbach.rSquared >= 0.96
        ? 'good'
        : 'default',
    },
  ];

  const csvExport = useMemo(
    () => ({
      filename: `phaselab_tauc_${sanitizeFilename(activeName)}.csv`,
      metadata: [
        ['Module', 'UV-Vis / DRS Tauc Band Gap'],
        ['Dataset', activeFullName],
        ['Input Mode', inputMode],
        ['Transition Type', TAUC_TRANSITIONS[transition].label],
        ['Savitzky-Golay Smoothing', smoothWindow === 0 ? 'None' : `${smoothWindow}-pt`],
        ['Extrapolation Mode', extrapolationMode === 'makula' ? 'Baseline Tangent (Makula)' : 'Standard (y = 0)'],
        ['Absorption Edge Window (eV)', `${hvMin.toFixed(3)} - ${hvMax.toFixed(3)}`],
        ...(extrapolationMode === 'makula'
          ? [['Sub-Bandgap Baseline Window (eV)', `${baseMin.toFixed(3)} - ${baseMax.toFixed(3)}`] as [string, string]]
          : []),
        ['Band Gap Eg (eV)', analysis.bandGapEv !== null ? analysis.bandGapEv.toFixed(4) : 'N/A'],
        ['Absorption Onset (nm)', analysis.edgeWavelengthNm !== null ? analysis.edgeWavelengthNm.toFixed(2) : 'N/A'],
        ['Edge Slope', analysis.slope !== null ? analysis.slope.toFixed(5) : 'N/A'],
        ['Edge R^2', analysis.rSquared !== null ? analysis.rSquared.toFixed(5) : 'N/A'],
        ['Urbach Energy Eu (meV)', urbach.urbachEnergyMev !== null ? urbach.urbachEnergyMev.toFixed(2) : 'N/A'],
      ] as Array<[string, string]>,
      headers: ['wavelength_nm', 'hv_ev', 'raw_signal', 'alpha_or_FR', 'tauc_y'],
      rows: analysis.points.map((p) => [
        p.wavelengthNm.toFixed(2),
        p.hv.toFixed(5),
        p.rawSignal.toFixed(4),
        p.alphaLike.toFixed(6),
        p.taucY.toFixed(6),
      ]),
    }),
    [
      activeName,
      activeFullName,
      inputMode,
      transition,
      smoothWindow,
      extrapolationMode,
      hvMin,
      hvMax,
      baseMin,
      baseMax,
      analysis,
      urbach.urbachEnergyMev,
    ]
  );

  const handleTaucRangeSelect = (lo: number, hi: number) => {
    const clampedLo = Math.max(energyBounds.min, lo);
    const clampedHi = Math.min(energyBounds.max, hi);
    if (clampedHi <= clampedLo + 0.04) return;
    if (extrapolationMode === 'makula' && dragTarget === 'baseline') {
      setBaseMin(Number(clampedLo.toFixed(2)));
      setBaseMax(Number(clampedHi.toFixed(2)));
    } else {
      setHvMin(Number(clampedLo.toFixed(2)));
      setHvMax(Number(clampedHi.toFixed(2)));
    }
  };

  const datasetHeader = (
    <PinnedDatasetHeader
      presetAriaLabel="UV-Vis Preset"
      presetValue={presetId ?? '__custom__'}
      presetOptions={TAUC_PRESETS.map((p) => ({ id: p.id, label: p.name }))}
      customLabel={activeName}
      onSelectPreset={handleSelectPreset}
      uploadHint=".csv, .tsv, .xy, .txt"
      moduleHint="tauc"
      activeUpload={uploaded}
      onDataLoaded={handleUpload}
      onClearUpload={() => handleSelectPreset(TAUC_PRESETS[0].id)}
    />
  );

  const analyzeTabContent = (
    <>
      <InspectorAccordion title="Transform & Preprocessing" defaultOpen>
        <div>
          <span className="block text-[11px] text-[#575753] mb-1">Input Signal Mode</span>
          <SegmentedControl
            ariaLabel="Optical input signal mode"
            value={inputMode}
            onChange={setInputMode}
            options={[
              { value: 'reflectance-pct', label: '%R' },
              { value: 'reflectance-frac', label: 'R (0–1)' },
              { value: 'absorbance', label: 'Abs (A)' },
              { value: 'transmittance-pct', label: '%T' },
            ]}
          />
        </div>

        <label className="block">
          <span className="block text-[11px] text-[#575753] mb-1">Tauc Transition Exponent (n)</span>
          <select
            aria-label="Tauc transition exponent"
            value={transition}
            onChange={(e) => setTransition(e.target.value as TaucTransitionType)}
            className="w-full h-7 px-2 text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
          >
            {(Object.keys(TAUC_TRANSITIONS) as TaucTransitionType[]).map((key) => (
              <option key={key} value={key}>
                {TAUC_TRANSITIONS[key].label}
              </option>
            ))}
          </select>
        </label>

        <div>
          <span className="block text-[11px] text-[#575753] mb-1">Savitzky-Golay Smoothing</span>
          <SegmentedControl
            ariaLabel="Savitzky-Golay smoothing window"
            value={String(smoothWindow)}
            onChange={(v) => setSmoothWindow(Number(v) as TaucSmoothWindow)}
            options={[
              { value: '0', label: 'None' },
              { value: '5', label: '5-pt' },
              { value: '9', label: '9-pt' },
              { value: '15', label: '15-pt' },
            ]}
          />
        </div>
      </InspectorAccordion>

      <InspectorAccordion
        title="Extrapolation"
        defaultOpen
        meta={<FitQualityChip rSquared={analysis.valid ? analysis.rSquared : null} goodMin={0.98} />}
      >
        <button
          type="button"
          onClick={handleAutoDetectEdge}
          className="w-full inline-flex items-center justify-center gap-1.5 h-7 px-2.5 text-xs font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] rounded-[var(--radius-control)] transition-colors"
        >
          <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Auto-Detect Absorption Edge</span>
        </button>

        <div>
          <span className="block text-[11px] text-[#575753] mb-1">Extrapolation Mode</span>
          <SegmentedControl
            ariaLabel="Tauc extrapolation mode"
            value={extrapolationMode}
            onChange={setExtrapolationMode}
            options={[
              { value: 'standard', label: 'Standard (y = 0)' },
              { value: 'makula', label: 'Makula (2-Tangent)' },
            ]}
          />
        </div>

        {activePreset?.altWindows && (
          <div className="flex gap-1.5 pt-0.5">
            {activePreset.altWindows.map((win) => (
              <button
                key={win.label}
                type="button"
                onClick={() => {
                  setHvMin(win.range[0]);
                  setHvMax(win.range[1]);
                }}
                className="flex-1 h-7 px-2 text-[11px] font-medium bg-white hover:bg-[#EFEFEC] text-[#141413] border border-[#D4D4CE] rounded transition-colors"
              >
                {win.label}
              </button>
            ))}
          </div>
        )}

        <div className="pt-1">
          <RangeControl
            label="Absorption Edge"
            unit="eV"
            minLimit={energyBounds.min}
            maxLimit={energyBounds.max}
            minValue={hvMin}
            maxValue={hvMax}
            step={0.02}
            decimals={2}
            accentColor="#C81E1E"
            rightSlot={
              extrapolationMode === 'makula' ? (
                <button
                  type="button"
                  onClick={() => setDragTarget('edge')}
                  className={`text-[10px] px-1.5 py-0.5 rounded-[3px] border transition-colors ${
                    dragTarget === 'edge'
                      ? 'bg-white text-[#141413] border-[#18181B] font-medium shadow-[0_1px_1px_rgba(0,0,0,0.05)]'
                      : 'bg-[#EBEBE6]/70 text-[#575753] border-transparent hover:bg-white'
                  }`}
                >
                  Drag
                </button>
              ) : undefined
            }
            onChange={(lo, hi) => {
              setHvMin(Number(lo.toFixed(2)));
              setHvMax(Number(hi.toFixed(2)));
            }}
          />
        </div>

        {extrapolationMode === 'makula' && (
          <div className="pt-2 border-t border-[#E4E4E0]">
            <RangeControl
              label="Sub-Bandgap Base"
              unit="eV"
              minLimit={energyBounds.min}
              maxLimit={energyBounds.max}
              minValue={baseMin}
              maxValue={baseMax}
              step={0.02}
              decimals={2}
              accentColor="#6D28D9"
              rightSlot={
                <button
                  type="button"
                  onClick={() => setDragTarget('baseline')}
                  className={`text-[10px] px-1.5 py-0.5 rounded-[3px] border transition-colors ${
                    dragTarget === 'baseline'
                      ? 'bg-white text-[#141413] border-[#18181B] font-medium shadow-[0_1px_1px_rgba(0,0,0,0.05)]'
                      : 'bg-[#EBEBE6]/70 text-[#575753] border-transparent hover:bg-white'
                  }`}
                >
                  Drag
                </button>
              }
              onChange={(lo, hi) => {
                setBaseMin(Number(lo.toFixed(2)));
                setBaseMax(Number(hi.toFixed(2)));
              }}
            />
          </div>
        )}

        <ScientificCautionBanner cautions={taucCautions} />
      </InspectorAccordion>
    </>
  );

  const libraryTabContent = (
    <InspectorAccordion
      title={`Compare Samples (${comparisons.length + 1}/3)`}
      defaultOpen
      meta={
        <span className="text-[10px] font-mono text-[var(--ink-muted)]">Max 3</span>
      }
    >
      <div className="flex gap-1.5">
        <select
          aria-label="Comparison optical preset"
          value={comparePresetPick}
          onChange={(e) => setComparePresetPick(e.target.value)}
          disabled={comparisons.length >= 2}
          className="flex-1 min-w-0 h-7 px-2 text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B] disabled:opacity-50"
        >
          {TAUC_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.shortName} ({p.defaultTransition === 'direct-allowed' ? 'Direct' : 'Indirect'})
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={handleAddComparisonPreset}
          disabled={comparisons.length >= 2 || comparisons.some((c) => c.id === comparePresetPick)}
          className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium bg-[#18181B] hover:bg-[#27272A] text-white rounded disabled:opacity-40 transition-colors shrink-0"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Add</span>
        </button>
      </div>

      {comparisons.length < 2 && (
        <DataUploader
          label="Upload Comparison Spectrum"
          hint="Overlay up to 3 total samples"
          moduleHint="tauc"
          onDataLoaded={handleUploadComparison}
          activeDataset={null}
          compact
        />
      )}

      {comparisons.length > 0 ? (
        <ul className="space-y-1.5 pt-1">
          {comparisons.map((cmp) => (
            <li
              key={cmp.id}
              className="flex items-center justify-between gap-2 px-2 py-1.5 bg-white border border-[#E4E4E0] rounded text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: cmp.color }}
                />
                <span className="font-medium text-[#141413] truncate">{cmp.name}</span>
              </div>
              <button
                type="button"
                aria-label={`Remove ${cmp.name}`}
                onClick={() => setComparisons((prev) => prev.filter((item) => item.id !== cmp.id))}
                className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] rounded-[var(--radius-control)] transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[11px] text-[var(--ink-muted)] leading-snug pt-0.5">
          Add up to 2 comparison spectra to overlay Tauc tangents and compute ΔEg shifts.
        </p>
      )}
    </InspectorAccordion>
  );

  const dockTabs = [
    {
      id: 'urbach',
      label: 'Urbach Tail',
      flush: true,
      content: (
        <div
          data-testid="urbach-card"
          className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--bg-canvas)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] px-4 py-1.5 text-xs shrink-0">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="text-[11px] font-semibold text-[var(--ink-secondary)]">
                Urbach Window (hν &lt; Eg)
              </span>
              <div className="inline-flex items-center gap-1.5">
                <span className="text-[var(--ink-secondary)]">Min</span>
                <NumberField
                  ariaLabel="Urbach min eV"
                  step={0.02}
                  unit="eV"
                  widthClass="w-24"
                  value={Number(urbachMin.toFixed(2))}
                  onChange={(v) => {
                    if (Number.isFinite(v)) setUrbachMin(v);
                  }}
                />
              </div>
              <div className="inline-flex items-center gap-1.5">
                <span className="text-[var(--ink-secondary)]">Max</span>
                <NumberField
                  ariaLabel="Urbach max eV"
                  step={0.02}
                  unit="eV"
                  widthClass="w-24"
                  invalid={urbach.exceedsBandGap}
                  value={Number(urbachMax.toFixed(2))}
                  onChange={(v) => {
                    if (Number.isFinite(v)) setUrbachMax(v);
                  }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
              <span className="text-[var(--ink-primary)] tabular-nums">
                Eu ={' '}
                <strong>
                  {urbach.valid ? `${display.urbachEnergyMev} meV` : '—'}
                </strong>
              </span>
              <span className="text-[var(--ink-secondary)] tabular-nums">
                R² = {display.urbachRSquared} ({urbach.fitCount} pts)
              </span>
              <button
                type="button"
                onClick={() => {
                  const [lo, hi] = suggestUrbachWindow(analysis.points, analysis.bandGapEv);
                  setUrbachMin(lo);
                  setUrbachMax(hi);
                }}
                className="h-7 px-2.5 text-xs font-sans font-medium bg-[var(--bg-canvas)] hover:bg-[var(--bg-hover)] text-[var(--ink-primary)] border border-[var(--border-control)] rounded-[var(--radius-control)] transition-colors"
              >
                Auto-Sync Below Eg
              </button>
            </div>
          </div>

          {((!urbach.valid && urbach.error) ||
            (urbach.valid && urbach.exceedsBandGap && urbach.warning)) && (
            <div className="px-4 pt-2 space-y-1.5 shrink-0">
              {!urbach.valid && urbach.error && (
                <InlineNotice tone="warning" title="Urbach Fit" message={urbach.error} />
              )}
              {urbach.valid && urbach.exceedsBandGap && urbach.warning && (
                <InlineNotice tone="warning" title="Urbach Window" message={urbach.warning} />
              )}
            </div>
          )}

          <ScientificPlot
            frameless
            fillHeight
            title="Urbach Sub-Bandgap Tail"
            subtitle={`${activeName} · ${opticalLogLabel} vs. hν · Eu = (1 / slope) × 1000`}
            xLabel="Photon Energy hν (eV)"
            yLabel={opticalLogLabel}
            series={urbachSeries}
            height={270}
            highlightRange={
              urbachMax > urbachMin
                ? { min: urbachMin, max: urbachMax, label: 'Urbach Tail', color: '#0F766E' }
                : undefined
            }
            guideLines={
              analysis.valid && analysis.bandGapEv !== null
                ? [
                    {
                      axis: 'x',
                      value: analysis.bandGapEv,
                      label: `Eg = ${analysis.bandGapEv.toFixed(2)} eV`,
                      color: '#C81E1E',
                    },
                  ]
                : []
            }
            onRangeSelect={(lo, hi) => {
              if (hi > lo + 0.04) {
                setUrbachMin(lo);
                setUrbachMax(hi);
              }
            }}
            rangeSelectLabel="Select Tail"
            formatCrosshairX={(hv) =>
              `hν = ${hv.toFixed(2)} eV · λ = ${hv > 0.01 ? (1239.84193 / hv).toFixed(1) : '—'} nm`
            }
            svgFilename={`phaselab_urbach_${sanitizeFilename(activeName)}.svg`}
            testId="tauc-urbach-plot"
          />
        </div>
      ),
    },
    {
      id: 'compare',
      label: `Sample Comparison (${comparisons.length + 1})`,
      flush: true,
      content:
        comparisons.length > 0 ? (
          <div
            data-testid="tauc-comparison-table"
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-xs shrink-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                Multi-Sample Band Gap Comparison
              </span>
              <span className="text-[11px] font-mono text-[var(--ink-secondary)]">
                ΔEg relative to {activeName}
              </span>
            </div>
            <DataTable
              rows={[
                {
                  id: '__primary__',
                  isPrimary: true,
                  color: '#1E3A5F',
                  name: `${activeName} (Primary)`,
                  transitionLabel: TAUC_TRANSITIONS[transition].shortLabel,
                  eg: display.bandGapEv,
                  delta: 'Ref',
                  onset: display.absorptionOnsetNm,
                  r2: display.rSquared,
                },
                ...comparisonAnalyses.map(({ sample, res }) => {
                  const delta =
                    res.bandGapEv !== null && analysis.bandGapEv !== null
                      ? res.bandGapEv - analysis.bandGapEv
                      : null;
                  return {
                    id: sample.id,
                    isPrimary: false,
                    color: sample.color,
                    name: sample.name,
                    transitionLabel: TAUC_TRANSITIONS[sample.transition].shortLabel,
                    eg: formatFixed(res.bandGapEv, 2),
                    delta: formatSignedDelta(delta, 2),
                    onset: formatFixed(res.edgeWavelengthNm, 1),
                    r2: formatR2(res.rSquared),
                  };
                }),
              ]}
              rowKey={(r) => r.id}
              isRowActive={(r) => r.isPrimary}
              columns={[
                {
                  key: 'sample',
                  header: 'Sample',
                  render: (r) => (
                    <span className="inline-flex items-center gap-2 font-medium text-[var(--ink-primary)]">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: r.color }}
                      />
                      {r.name}
                    </span>
                  ),
                },
                {
                  key: 'transition',
                  header: 'Transition',
                  render: (r) => (
                    <span className="text-[var(--ink-secondary)]">{r.transitionLabel}</span>
                  ),
                },
                {
                  key: 'eg',
                  header: 'Band Gap Eg (eV)',
                  align: 'right',
                  mono: true,
                  render: (r) => (
                    <span className="font-semibold text-[var(--ink-primary)]">{r.eg}</span>
                  ),
                },
                {
                  key: 'delta',
                  header: 'ΔEg (eV)',
                  align: 'right',
                  mono: true,
                  render: (r) => (
                    <span className={r.isPrimary ? 'text-[var(--ink-muted)]' : 'text-[var(--ink-primary)]'}>
                      {r.delta}
                    </span>
                  ),
                },
                {
                  key: 'onset',
                  header: 'Onset λ (nm)',
                  align: 'right',
                  mono: true,
                  render: (r) => r.onset,
                },
                {
                  key: 'r2',
                  header: 'Fit R²',
                  align: 'right',
                  mono: true,
                  render: (r) => r.r2,
                },
              ]}
            />
          </div>
        ) : (
          <div className="p-4">
            <InlineEmptyBar
              message="No comparison samples loaded. Add a preset or upload a spectrum from the Library & Compare tab in the left inspector to overlay Tauc tangents and compute ΔEg shifts."
              actionLabel="Add Sample Preset"
              onAction={handleAddComparisonPreset}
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
          moduleTitle="UV-Vis / DRS Tauc & Urbach Analysis"
          equations={[
            {
              name: 'Photon Energy Conversion',
              formula: 'hν (eV) = h·c / λ = 1239.84193 / λ (nm)',
              notes: 'Converts wavelength in nanometers to photon energy using CODATA h·c.',
            },
            {
              name: 'Kubelka-Munk & Beer-Lambert Transform',
              formula: 'F(R∞) = (1 − R∞)² / (2 · R∞)    |    A = −log₁₀(%T / 100)',
              notes: 'Maps diffuse reflectance R∞ or percent transmittance %T into an absorption-proportional quantity.',
            },
            {
              name: 'Tauc Relation (All 4 Electronic Transitions)',
              formula: '(F(R) · hν)^n = B · (hν − Eg)',
              notes: 'n = 2 (direct allowed), n = 1/2 (indirect allowed), n = 2/3 (direct forbidden), n = 1/3 (indirect forbidden).',
            },
            {
              name: 'Baseline Tangent Method (Makula et al.)',
              formula: 'y₁ = m₁·hν + b₁,   y₂ = m₂·hν + b₂   ⇒   Eg = (b₂ − b₁) / (m₁ − m₂)',
              notes: 'For colored, doped, or defect-rich oxides with sub-bandgap absorption, Eg is the intersection of the absorption-edge tangent and sub-bandgap baseline tangent.',
            },
            {
              name: 'Urbach Tail Energy (Structural Disorder)',
              formula: 'ln(F(R)) = ln(α₀) + (hν / Eu)   ⇒   Eu (meV) = (1 / slope) × 1000',
              notes: 'Quantifies band-tail broadening induced by oxygen vacancies, lattice disorder, or amorphous domains immediately below Eg.',
            },
          ]}
          assumptions={[
            'Kubelka-Munk assumes an optically thick, diffusely scattering powder bed with wavelength-independent scattering coefficient S.',
            'Savitzky-Golay quadratic smoothing reduces measurement noise while preserving absorption-edge inflection positions.',
            'Use Baseline Tangent (Makula) mode when strong d–d transitions or defect states elevate the sub-bandgap baseline (e.g., Co₃O₄ spinel or doped TiO₂).',
          ]}
        />
      ),
    },
  ];

  return (
    <ModuleWorkbench
      datasetHeader={datasetHeader}
      analyzeTabContent={analyzeTabContent}
      libraryTabContent={libraryTabContent}
      libraryBadgeCount={comparisons.length}
    >
      <KpiStrip items={kpiItems} />

      <SplitPane
        storageKey="tauc"
        top={
          <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg-canvas)] overflow-hidden">
            {/* Compact Optical View Mode Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-1.5 shrink-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
                  View
                </span>
                <SegmentedControl
                  ariaLabel="Optical plot view mode"
                  autoWidth
                  value={viewMode}
                  onChange={setViewMode}
                  options={[
                    { value: 'tauc', label: 'Tauc Plot' },
                    { value: 'raw', label: 'Raw UV-Vis (λ nm)' },
                    { value: 'split', label: 'Split View' },
                  ]}
                />
              </div>
              <div className="text-[11px] font-mono text-[var(--ink-secondary)]">
                {extrapolationMode === 'makula'
                  ? 'Makula: Eg = (b₂ − b₁) / (m₁ − m₂)'
                  : 'Standard: Eg = −b / m (y = 0)'}
              </div>
            </div>

            {((!analysis.valid && analysis.error) || analysis.skippedPoints > 0) && (
              <div className="px-4 pt-2 space-y-1.5 shrink-0">
                {!analysis.valid && analysis.error && (
                  <InlineNotice tone="error" title="Tauc Fit" message={analysis.error} />
                )}
                {analysis.skippedPoints > 0 && (
                  <InlineNotice
                    tone="info"
                    title="Filtered Points"
                    message={`Skipped ${analysis.skippedPoints} out-of-domain points (λ ≤ 0 or signal ≤ 0).`}
                  />
                )}
              </div>
            )}

            {/* Hero Primary Plot Area */}
            <div
              className={
                viewMode === 'split'
                  ? 'flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-[var(--border-hairline)] bg-[var(--bg-canvas)] overflow-hidden'
                  : 'flex-1 min-h-0 flex flex-col bg-[var(--bg-canvas)] overflow-hidden'
              }
            >
              {(viewMode === 'tauc' || viewMode === 'split') && (
                <ScientificPlot
                  frameless
                  fillHeight
                  title="Tauc Band Gap Analysis"
                  subtitle={
                    viewMode === 'split'
                      ? undefined
                      : `${activeName} · ${TAUC_TRANSITIONS[transition].label}`
                  }
                  toolbarBeforeExport={<FigureStylePopover moduleId="tauc" />}
                  publicationStyle={taucPublicationStyle}
                  xLabel="Photon Energy hν (eV)"
                  yLabel={taucYAxisLabel}
                  series={taucPlotSeries}
                  height={viewMode === 'split' ? 385 : 410}
                  defaultYDomain={taucYDomain}
                  highlightRange={
                    hvMax > hvMin
                      ? {
                          min: hvMin,
                          max: hvMax,
                          label: 'Absorption Edge',
                          color: '#C81E1E',
                        }
                      : undefined
                  }
                  shadedBands={taucShadedBands}
                  guideLines={taucGuideLines}
                  annotations={taucAnnotations}
                  snapPeaks={
                    analysis.valid && analysis.bandGapEv !== null
                      ? [{ x: analysis.bandGapEv, label: `Eg ${analysis.bandGapEv.toFixed(2)} eV` }]
                      : []
                  }
                  onRangeSelect={handleTaucRangeSelect}
                  rangeSelectLabel={
                    extrapolationMode === 'makula' && dragTarget === 'baseline'
                      ? 'Select Baseline'
                      : 'Select Edge'
                  }
                  formatCrosshairX={(hv) =>
                    `hν = ${hv.toFixed(2)} eV · λ = ${hv > 0.01 ? (1239.84193 / hv).toFixed(1) : '—'} nm`
                  }
                  svgFilename={`phaselab_tauc_${sanitizeFilename(activeName)}.svg`}
                  csvExport={csvExport}
                  testId="tauc-primary-plot"
                />
              )}

              {(viewMode === 'raw' || viewMode === 'split') && (
                <ScientificPlot
                  frameless
                  fillHeight
                  title="Raw UV-Vis / DRS Spectrum"
                  subtitle={
                    viewMode === 'split'
                      ? undefined
                      : `${inputModeLabel(inputMode)} vs. Wavelength (380–750 nm visible band)`
                  }
                  toolbarBeforeExport={
                    viewMode === 'raw' ? <FigureStylePopover moduleId="tauc" /> : undefined
                  }
                  publicationStyle={rawPublicationStyle}
                  xLabel="Wavelength λ (nm)"
                  yLabel={inputModeLabel(inputMode)}
                  series={rawSpectrumSeries}
                  height={viewMode === 'split' ? 385 : 410}
                  visibleSpectrumBar={figureStyle.taucShowVisibleBar}
                  formatCrosshairX={(lam) =>
                    `λ = ${lam.toFixed(0)} nm · hν = ${lam > 0.1 ? (1239.84193 / lam).toFixed(2) : '—'} eV`
                  }
                  guideLines={
                    analysis.valid && analysis.edgeWavelengthNm !== null
                      ? [
                          {
                            axis: 'x',
                            value: analysis.edgeWavelengthNm,
                            label: `λ_onset = ${analysis.edgeWavelengthNm.toFixed(0)} nm`,
                            color: '#C81E1E',
                          },
                        ]
                      : []
                  }
                  snapPeaks={
                    analysis.valid && analysis.edgeWavelengthNm !== null
                      ? [
                          {
                            x: analysis.edgeWavelengthNm,
                            label: `Onset ${analysis.edgeWavelengthNm.toFixed(0)} nm`,
                          },
                        ]
                      : []
                  }
                  svgFilename={`phaselab_uvvis_raw_${sanitizeFilename(activeName)}.svg`}
                  csvExport={csvExport}
                  testId="tauc-raw-plot"
                />
              )}
            </div>
          </div>
        }
        bottom={
          <AnalysisDock
            tabs={dockTabs}
            activeTabId={dockTab}
            onChangeTab={(id) => setDockTab(id as 'urbach' | 'compare' | 'equations')}
            ariaLabel="UV-Vis secondary analysis views"
          />
        }
      />
    </ModuleWorkbench>
  );
};
