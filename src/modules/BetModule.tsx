import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Target, Trash2 } from 'lucide-react';
import { BET_PRESETS } from '../data/presets';
import {
  MICROPORE_VOLUME_DETECTION_LIMIT,
  findOptimalRouquerolWindow,
  splitIsothermBranches,
  type BjhBranch,
  type BjhYAxisMode,
} from '../math/bet';
import type { Point2D } from '../math/regression';
import { formatFixed } from '../utils/formatters';
import { sanitizeFilename } from '../utils/plotExport';
import {
  ScientificPlot,
  type PlotCustomInset,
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
import { getBetScientificCautions } from '../utils/fitDiagnostics';
import { useWorkspace } from '../context/WorkspaceContext';
import { useFileImport } from '../context/FileImportContext';
import type { ComparisonBetSample } from '../utils/workspace';

const COMPARE_PALETTE = ['#0F766E', '#6D28D9'];

interface BetModuleProps {
  requestedSubTab?: { moduleId: string; subTab: string; seq: number } | null;
}

export const BetModule: React.FC<BetModuleProps> = ({ requestedSubTab }) => {
  const { modules, derived, figureStyles, setBetState } = useWorkspace();
  const figureStyle: ModuleFigureStyle =
    figureStyles.bet ?? createDefaultModuleFigureStyle('bet');
  const { registerModuleDropHandler } = useFileImport();
  const betState = modules.bet;
  const {
    presetId,
    uploadedPrimary,
    uploadedDesOverride,
    showDesorption,
    pMin,
    pMax,
    crossSection,
    tMin,
    tMax,
    bjhBranch,
    bjhYMode,
    bjhXScale,
    comparisons,
    comparePresetPick,
  } = betState;

  const [dockTab, setDockTab] = useState<'bet' | 'tplot' | 'bjh' | 'compare' | 'equations'>('bet');

  useEffect(() => {
    if (
      requestedSubTab &&
      requestedSubTab.moduleId === 'bet' &&
      (requestedSubTab.subTab === 'bet' ||
        requestedSubTab.subTab === 'tplot' ||
        requestedSubTab.subTab === 'bjh' ||
        requestedSubTab.subTab === 'compare' ||
        requestedSubTab.subTab === 'equations')
    ) {
      setDockTab(requestedSubTab.subTab);
    }
  }, [requestedSubTab]);

  const setPresetId = (v: string | null) => setBetState((p) => ({ ...p, presetId: v }));
  const setUploadedPrimary = (
    v: { dataset: UploadedDataset; adsorption: Point2D[]; desorption: Point2D[] } | null
  ) => setBetState((p) => ({ ...p, uploadedPrimary: v }));
  const setUploadedDesOverride = (v: UploadedDataset | null) =>
    setBetState((p) => ({ ...p, uploadedDesOverride: v }));
  const setShowDesorption = (v: boolean) => setBetState((p) => ({ ...p, showDesorption: v }));
  const setPMin = (v: number) => setBetState((p) => ({ ...p, pMin: v }));
  const setPMax = (v: number) => setBetState((p) => ({ ...p, pMax: v }));
  const setCrossSection = (v: number) => setBetState((p) => ({ ...p, crossSection: v }));
  const setTMin = (v: number) => setBetState((p) => ({ ...p, tMin: v }));
  const setTMax = (v: number) => setBetState((p) => ({ ...p, tMax: v }));
  const setBjhBranch = (v: BjhBranch) => setBetState((p) => ({ ...p, bjhBranch: v }));
  const setBjhYMode = (v: BjhYAxisMode) => setBetState((p) => ({ ...p, bjhYMode: v }));
  const setBjhXScale = (v: 'log' | 'linear') => setBetState((p) => ({ ...p, bjhXScale: v }));
  const setComparisons = (
    u: ComparisonBetSample[] | ((prev: ComparisonBetSample[]) => ComparisonBetSample[])
  ) =>
    setBetState((prev) => ({
      ...prev,
      comparisons: typeof u === 'function' ? u(prev.comparisons) : u,
    }));
  const setComparePresetPick = (v: string) => setBetState((p) => ({ ...p, comparePresetPick: v }));

  const {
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
    display,
  } = derived.bet;

  const handleSelectPreset = (id: string) => {
    const p = BET_PRESETS.find((item) => item.id === id);
    if (!p) return;
    setPresetId(p.id);
    setUploadedPrimary(null);
    setUploadedDesOverride(null);
    setPMin(p.defaultRange[0]);
    setPMax(p.defaultRange[1]);
    setTMin(p.defaultTPlotRange[0]);
    setTMax(p.defaultTPlotRange[1]);
  };

  const handleUploadPrimary = (dataset: UploadedDataset) => {
    const split = splitIsothermBranches(dataset.points);
    setUploadedPrimary({
      dataset,
      adsorption: split.adsorption,
      desorption: split.desorption,
    });
    setUploadedDesOverride(null);
    setPresetId(null);
    const opt = findOptimalRouquerolWindow(split.adsorption, crossSection);
    if (opt.found) {
      setPMin(opt.pMin);
      setPMax(opt.pMax);
    }
  };

  const handleUploadPrimaryRef = useRef(handleUploadPrimary);
  handleUploadPrimaryRef.current = handleUploadPrimary;

  useEffect(() => {
    return registerModuleDropHandler({
      moduleId: 'bet',
      label: 'BET Physisorption',
      xLabelHint: 'Relative Pressure (P/P₀)',
      yLabelHint: 'Volume Adsorbed (cm³/g STP)',
      onTabularData: (points, fileName) => {
        handleUploadPrimaryRef.current({
          fileName,
          table: {
            headers: ['P/P₀', 'Volume Adsorbed (cm³/g STP)'],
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

  const handleAutoFindRouquerol = () => {
    const opt = findOptimalRouquerolWindow(adsorptionPts, crossSection);
    if (opt.found) {
      setPMin(opt.pMin);
      setPMax(opt.pMax);
    }
  };

  const handleAddComparisonPreset = () => {
    if (comparisons.length >= 2) return;
    const p = BET_PRESETS.find((item) => item.id === comparePresetPick);
    if (!p || comparisons.some((c) => c.id === p.id)) return;
    const usedColors = new Set(comparisons.map((c) => c.color));
    const nextColor = COMPARE_PALETTE.find((c) => !usedColors.has(c)) ?? '#0F766E';
    setComparisons((prev) => [
      ...prev,
      {
        id: p.id,
        name: p.shortName,
        color: nextColor,
        adsorption: p.adsorption,
        desorption: p.desorption,
        defaultRange: [...p.defaultRange] as [number, number],
        defaultTPlotRange: [...p.defaultTPlotRange] as [number, number],
      },
    ]);
  };

  const handleUploadComparison = (dataset: UploadedDataset) => {
    if (comparisons.length >= 2) return;
    const split = splitIsothermBranches(dataset.points);
    const opt = findOptimalRouquerolWindow(split.adsorption, crossSection);
    const usedColors = new Set(comparisons.map((c) => c.color));
    const nextColor = COMPARE_PALETTE.find((c) => !usedColors.has(c)) ?? '#6D28D9';
    setComparisons((prev) => [
      ...prev,
      {
        id: `cmp-${Date.now()}`,
        name: dataset.fileName.replace(/\.[^.]+$/, ''),
        color: nextColor,
        adsorption: split.adsorption,
        desorption: split.desorption,
        defaultRange: opt.found ? [opt.pMin, opt.pMax] : [0.05, 0.3],
        defaultTPlotRange: [0.35, 0.55],
      },
    ]);
  };

  const isPubStyled = figureStyle.preset !== 'workbench' || figureStyle.palette !== 'archival';

  const isothermSeries = useMemo<PlotSeries[]>(() => {
    const sortedAds = [...adsorptionPts].sort((a, b) => a.x - b.x);
    const inWindowAds = sortedAds.filter(
      (p) => p.x >= pMin - 1e-6 && p.x <= pMax + 1e-6
    );
    const outWindowAds = sortedAds.filter(
      (p) => p.x < pMin - 1e-6 || p.x > pMax + 1e-6
    );

    const primaryPal = getPaletteStroke(figureStyle.palette, 0);
    const primaryColor = isPubStyled ? primaryPal.color : '#1E3A5F';
    const strokeW = isPubStyled ? figureStyle.strokeWidth : 1.75;

    // IUPAC 2015 publication marker convention: filled markers for adsorption, crisp hollow white-filled markers for desorption
    if (figureStyle.betIupacMarkers) {
      const list: PlotSeries[] = [
        {
          id: 'bet-ads-primary',
          label: `${activeName} (Ads. ●)`,
          points: sortedAds,
          color: primaryColor,
          type: 'line-scatter',
          strokeWidth: strokeW,
          dashArray: isPubStyled ? primaryPal.dashArray : undefined,
          markerRadius: 3.1,
          hollowMarkers: false,
        },
      ];
      if (showDesorption && desorptionPts.length > 0) {
        list.push({
          id: 'bet-des-primary',
          label: `${activeName} (Des. ○)`,
          points: [...desorptionPts].sort((a, b) => b.x - a.x),
          color: primaryColor,
          type: 'line-scatter',
          strokeWidth: Math.max(1.1, strokeW - 0.2),
          markerRadius: 3.1,
          hollowMarkers: true,
        });
      }
      comparisons.forEach((cmp, idx) => {
        const cmpPal = getPaletteStroke(figureStyle.palette, idx + 1);
        const cmpColor = isPubStyled ? cmpPal.color : cmp.color;
        list.push({
          id: `bet-cmp-ads-${cmp.id}`,
          label: `${cmp.name} (Ads. ●)`,
          points: [...cmp.adsorption].sort((a, b) => a.x - b.x),
          color: cmpColor,
          type: 'line-scatter',
          strokeWidth: Math.max(1.2, strokeW - 0.1),
          dashArray: isPubStyled ? cmpPal.dashArray : undefined,
          markerRadius: 2.8,
          hollowMarkers: false,
          opacity: 0.92,
        });
        if (showDesorption && cmp.desorption.length > 0) {
          list.push({
            id: `bet-cmp-des-${cmp.id}`,
            label: `${cmp.name} (Des. ○)`,
            points: [...cmp.desorption].sort((a, b) => b.x - a.x),
            color: cmpColor,
            type: 'line-scatter',
            strokeWidth: Math.max(1.0, strokeW - 0.3),
            markerRadius: 2.8,
            hollowMarkers: true,
            opacity: 0.88,
            showInLegend: false,
          });
        }
      });
      return list;
    }

    const list: PlotSeries[] = [
      {
        id: 'bet-ads-primary',
        label: `${activeName} (Ads. Curve)`,
        points: sortedAds,
        color: primaryColor,
        type: 'line',
        strokeWidth: strokeW,
        dashArray: isPubStyled ? primaryPal.dashArray : undefined,
        showInLegend: false,
      },
    ];
    if (outWindowAds.length > 0) {
      list.push({
        id: 'bet-ads-outside',
        label: `${activeName} Ads. (Outside)`,
        points: outWindowAds,
        color: '#64748B',
        type: 'scatter',
        markerRadius: 2.8,
        hollowMarkers: true,
        includeInAutoScale: false,
      });
    }
    if (showDesorption && desorptionPts.length > 0) {
      list.push({
        id: 'bet-des-primary',
        label: `${activeName} (Des.)`,
        points: [...desorptionPts].sort((a, b) => b.x - a.x),
        color: isPubStyled ? getPaletteStroke(figureStyle.palette, 1).color : '#B45309',
        type: 'line-scatter',
        strokeWidth: 1.45,
        dashed: true,
        markerRadius: 3,
        hollowMarkers: true,
      });
    }

    comparisons.forEach((cmp, idx) => {
      const cmpPal = getPaletteStroke(figureStyle.palette, idx + 1);
      const cmpColor = isPubStyled ? cmpPal.color : cmp.color;
      list.push({
        id: `bet-cmp-ads-${cmp.id}`,
        label: `${cmp.name} (Ads.)`,
        points: [...cmp.adsorption].sort((a, b) => a.x - b.x),
        color: cmpColor,
        type: 'line-scatter',
        strokeWidth: 1.55,
        markerRadius: 2.6,
        opacity: 0.9,
      });
      if (showDesorption && cmp.desorption.length > 0) {
        list.push({
          id: `bet-cmp-des-${cmp.id}`,
          label: `${cmp.name} (Des.)`,
          points: [...cmp.desorption].sort((a, b) => b.x - a.x),
          color: cmpColor,
          type: 'line-scatter',
          strokeWidth: 1.25,
          dashed: true,
          markerRadius: 2.5,
          hollowMarkers: true,
          opacity: 0.82,
          showInLegend: false,
        });
      }
    });

    // Paint Rouquerol in-window adsorption bullseyes last so they remain cleanly above desorption curves/markers
    if (inWindowAds.length > 0) {
      list.push({
        id: 'bet-ads-window',
        label: `${activeName} Ads. (BET Window)`,
        points: inWindowAds,
        color: primaryColor,
        type: 'scatter',
        markerRadius: 4.1,
        markerRing: true,
        hollowMarkers: false,
        includeInAutoScale: false,
      });
    }
    return list;
  }, [
    activeName,
    adsorptionPts,
    desorptionPts,
    showDesorption,
    comparisons,
    pMin,
    pMax,
    figureStyle.betIupacMarkers,
    figureStyle.palette,
    figureStyle.strokeWidth,
    isPubStyled,
  ]);

  const betCustomInset = useMemo<PlotCustomInset | undefined>(() => {
    const primaryColor = isPubStyled ? getPaletteStroke(figureStyle.palette, 0).color : '#1E3A5F';
    if (figureStyle.betInsetMode === 'bjh' && bjh.valid && bjh.points.length >= 2) {
      const bjhPts = bjh.points.map((b) => ({
        x: b.diameterNm,
        y: bjhYMode === 'dVdLogD' ? b.dVdLogD : b.dVdD,
      }));
      return {
        corner: figureStyle.betInsetCorner,
        title:
          bjh.peakDiameterNm !== null
            ? `BJH (D_p = ${display.bjhPeakDiameter} nm)`
            : 'BJH Pore Dist.',
        xLabel: 'Pore Width (nm)',
        yLabel: bjhYMode === 'dVdLogD' ? 'dV/d(log D)' : 'dV/dD',
        xScale: bjhXScale,
        series: [
          {
            id: 'inset-bjh-curve',
            points: bjhPts,
            color: primaryColor,
            strokeWidth: 1.35,
            areaFillOpacity: 0.16,
          },
        ],
        guideLines:
          bjh.peakDiameterNm !== null
            ? [
                {
                  axis: 'x',
                  value: bjh.peakDiameterNm,
                  color: figureStyle.palette === 'grayscale' ? '#333333' : '#C81E1E',
                  dashed: true,
                },
              ]
            : [],
      };
    }
    if (figureStyle.betInsetMode === 'bet-linear' && analysis.transformPoints.length >= 2) {
      const inWin = analysis.transformPoints
        .filter((p) => p.pRel >= pMin - 1e-6 && p.pRel <= pMax + 1e-6)
        .map((p) => ({ x: p.pRel, y: p.betY }));
      const insetSeries: PlotCustomInset['series'] = [
        {
          id: 'inset-bet-pts',
          points: inWin.length >= 2 ? inWin : analysis.transformPoints.slice(0, 12).map((p) => ({ x: p.pRel, y: p.betY })),
          color: primaryColor,
          type: 'scatter',
          markerRadius: 2.2,
          hollowMarkers: false,
        },
      ];
      if (analysis.valid && analysis.fitLine.length === 2) {
        insetSeries.push({
          id: 'inset-bet-ols',
          points: analysis.fitLine,
          color: figureStyle.palette === 'grayscale' ? '#000000' : '#C81E1E',
          strokeWidth: 1.3,
          dashed: true,
        });
      }
      return {
        corner: figureStyle.betInsetCorner,
        title: `BET Linear (R² = ${display.rSquared})`,
        xLabel: 'P / P₀',
        yLabel: '1/[V(P₀/P−1)]',
        series: insetSeries,
      };
    }
    return undefined;
  }, [
    figureStyle.betInsetMode,
    figureStyle.betInsetCorner,
    figureStyle.palette,
    isPubStyled,
    bjh,
    bjhYMode,
    bjhXScale,
    analysis,
    pMin,
    pMax,
    display.bjhPeakDiameter,
    display.rSquared,
  ]);

  const betMetricsCallout = useMemo<PlotMetricsCallout | undefined>(() => {
    if (!figureStyle.betSummaryCallout || !analysis.valid) return undefined;
    const lines = [
      `S_BET = ${display.betSurfaceArea} m²/g`,
      `V_p = ${display.totalPoreVolume} cm³/g`,
      ...(bjh.peakDiameterNm !== null
        ? [`D_peak = ${display.bjhPeakDiameter} nm`]
        : [`D_avg = ${display.avgPoreDiameter} nm`]),
      `C = ${display.betConstantC} · ${iupac.badge}`,
    ];
    return {
      title: 'Textural Summary',
      lines,
      corner:
        figureStyle.betInsetMode !== 'none' && figureStyle.betInsetCorner === 'top-left'
          ? 'bottom-right'
          : 'top-left',
    };
  }, [
    figureStyle.betSummaryCallout,
    figureStyle.betInsetMode,
    figureStyle.betInsetCorner,
    analysis.valid,
    bjh.peakDiameterNm,
    display,
    iupac.badge,
  ]);

  const betPublicationStyle = useMemo<PlotPublicationStyle>(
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
      customInset: betCustomInset,
      metricsCallout: betMetricsCallout,
    }),
    [figureStyle, betCustomInset, betMetricsCallout]
  );

  const betPlotSeries = useMemo<PlotSeries[]>(() => {
    const maxDisplayP = Math.max(0.38, Math.min(0.58, pMax + 0.1));
    const visiblePts = analysis.transformPoints
      .filter((p) => p.pRel <= maxDisplayP)
      .map((p) => ({ x: p.pRel, y: p.betY }));
    const inWindowPts = visiblePts.filter(
      (p) => p.x >= pMin - 1e-6 && p.x <= pMax + 1e-6
    );
    const outWindowPts = visiblePts.filter(
      (p) => p.x < pMin - 1e-6 || p.x > pMax + 1e-6
    );

    const list: PlotSeries[] = [
      {
        id: 'bet-transform-pts',
        label: 'BET Window Pts',
        points: inWindowPts,
        color: '#1E3A5F',
        type: 'scatter',
        markerRadius: 4.2,
        markerRing: true,
        hollowMarkers: false,
      },
    ];

    if (outWindowPts.length > 0) {
      list.push({
        id: 'bet-transform-excluded',
        label: 'Excluded Pts',
        points: outWindowPts,
        color: '#64748B',
        type: 'scatter',
        markerRadius: 3.0,
        hollowMarkers: true,
      });
    }

    if (analysis.valid && analysis.fitLine.length === 2) {
      list.push({
        id: 'bet-fit-line',
        label: `OLS Fit (R² = ${display.rSquared})`,
        points: analysis.fitLine,
        color: '#C81E1E',
        type: 'line',
        strokeWidth: 1.9,
        dashed: true,
      });
    }
    return list;
  }, [analysis, pMin, pMax, display.rSquared]);

  const tPlotSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [
      {
        id: 'tplot-pts',
        label: 'V_ads vs. t (Harkins-Jura)',
        points: tPlot.points
          .filter((p) => p.tNm <= 1.25)
          .map((p) => ({ x: p.tNm, y: p.volumeStp })),
        color: '#0F766E',
        type: 'scatter',
        markerRadius: 3.2,
      },
    ];
    if (tPlot.valid && tPlot.fitLine.length === 2) {
      list.push({
        id: 'tplot-fit',
        label: `Linear Fit (S_ext = ${display.externalArea} m²/g)`,
        points: tPlot.fitLine,
        color: '#C81E1E',
        type: 'line',
        strokeWidth: 1.8,
        dashed: true,
        includeInAutoScale: false,
      });
    }
    return list;
  }, [tPlot, display.externalArea]);

  const bjhSeries = useMemo<PlotSeries[]>(() => {
    if (!bjh.valid) return [];
    return [
      {
        id: 'bjh-dist',
        label: `BJH ${bjh.branchUsed === 'desorption' ? 'Desorption' : 'Adsorption'} (${
          bjhYMode === 'dVdLogD' ? 'dV/d(log D)' : 'dV/dD'
        })`,
        points: bjh.points.map((b) => ({
          x: b.diameterNm,
          y: bjhYMode === 'dVdLogD' ? b.dVdLogD : b.dVdD,
        })),
        color: '#1E3A5F',
        type: 'line-scatter',
        strokeWidth: 1.75,
        markerRadius: 2.8,
      },
    ];
  }, [bjh, bjhYMode]);

  const kpiItems: KpiItem[] = [
    {
      label: 'BET Area (S_BET)',
      value: display.betSurfaceArea,
      unit: 'm²/g',
      detail: `C = ${display.betConstantC} · R² = ${display.rSquared}`,
      tone: 'accent',
    },
    {
      label: 'External / Micro Area',
      value:
        tPlot.valid && tPlot.externalAreaM2g !== null
          ? `${display.externalArea} / ${tPlot.isMicroporeNegligible ? '0' : display.microporeArea}`
          : '—',
      unit: 'm²/g',
      detail:
        tPlot.valid && tPlot.microporeVolumeCm3g !== null
          ? tPlot.isMicroporeNegligible
            ? `V_micro = ${display.microporeVolume} · negligible`
            : `V_micro = ${display.microporeVolume} cm³/g`
          : 'Harkins-Jura t-plot',
    },
    {
      label: 'Total Pore Vol (Vp)',
      value: display.totalPoreVolume,
      unit: 'cm³/g',
      detail:
        analysis.poreVolumeRefPRel !== null
          ? `at P/P₀ = ${formatFixed(analysis.poreVolumeRefPRel, 2)}`
          : 'No point near 0.99',
    },
    {
      label: 'Avg / Peak Pore',
      value: display.avgPeakPorePair,
      unit: 'nm',
      detail:
        bjh.cumulativeVolumeCm3g !== null
          ? `V_BJH = ${display.bjhCumulativeVolume} cm³/g`
          : '4V/S vs BJH peak',
    },
    {
      label: 'Rouquerol Status',
      value: rouqTone.label,
      detail: `[${formatFixed(pMin, 3)}, ${formatFixed(pMax, 3)}] · ${analysis.fitPoints.length} pts`,
      tone: rouqTone.kpiTone,
      showStatusDot: true,
    },
  ];

  const csvExport = useMemo(
    () => ({
      filename: `phaselab_bet_${sanitizeFilename(activeName)}.csv`,
      metadata: [
        ['Module', 'N2 Physisorption (BET + t-Plot + BJH)'],
        ['Dataset', activeFullName],
        ['IUPAC Heuristic', iupac.badge],
        ['BET Range (P/P0)', `${pMin.toFixed(3)} - ${pMax.toFixed(3)}`],
        ['N2 Cross-Sectional Area (nm^2)', crossSection.toFixed(4)],
        ['S_BET (m^2/g)', analysis.surfaceAreaM2g !== null ? analysis.surfaceAreaM2g.toFixed(3) : 'N/A'],
        ['External Area S_ext (m^2/g)', tPlot.externalAreaM2g !== null ? tPlot.externalAreaM2g.toFixed(3) : 'N/A'],
        ['Micropore Area S_micro (m^2/g)', tPlot.microporeAreaM2g !== null ? tPlot.microporeAreaM2g.toFixed(3) : 'N/A'],
        ['Micropore Volume V_micro (cm^3/g)', tPlot.microporeVolumeCm3g !== null ? tPlot.microporeVolumeCm3g.toFixed(5) : 'N/A'],
        ['Total Pore Volume Vp (cm^3/g)', analysis.totalPoreVolumeCm3g !== null ? analysis.totalPoreVolumeCm3g.toFixed(5) : 'N/A'],
        ['Average Pore Diameter D_avg (nm)', analysis.avgPoreDiameterNm !== null ? analysis.avgPoreDiameterNm.toFixed(2) : 'N/A'],
        ['BJH Peak Pore Diameter D_peak (nm)', bjh.peakDiameterNm !== null ? bjh.peakDiameterNm.toFixed(2) : 'N/A'],
        ['BJH Cumulative Pore Volume (cm^3/g)', bjh.cumulativeVolumeCm3g !== null ? bjh.cumulativeVolumeCm3g.toFixed(5) : 'N/A'],
        ['BET Constant C', analysis.betConstantC !== null ? analysis.betConstantC.toFixed(3) : 'N/A'],
        ['BET R^2', analysis.rSquared !== null ? analysis.rSquared.toFixed(6) : 'N/A'],
        ['ISO-9277 Rouquerol', `${rouqTone.label} - ${analysis.rouquerol.summary}`],
      ] as Array<[string, string]>,
      headers: ['p_over_p0', 'volume_stp_cm3_g', 'bet_transform_y', 'rouquerol_v_1_minus_p'],
      rows: analysis.transformPoints.map((p) => [
        p.pRel.toFixed(4),
        p.volumeStp.toFixed(4),
        p.betY.toFixed(7),
        p.rouquerolY.toFixed(4),
      ]),
    }),
    [activeName, activeFullName, iupac.badge, pMin, pMax, crossSection, analysis, tPlot, bjh, rouqTone.label]
  );

  const rouquerolCriteria = [
    {
      pass: analysis.rouquerol.positiveC,
      label: '1. C > 0',
      detail: analysis.betConstantC !== null ? analysis.betConstantC.toFixed(1) : 'N/A',
    },
    {
      pass: analysis.rouquerol.monotonicRouquerol,
      label: '2. V(1−P/P₀) ↑',
      detail: analysis.rouquerol.monotonicRouquerol ? 'OK' : 'Fail',
    },
    {
      pass: analysis.rouquerol.vmInWindow,
      label: '3. (P/P₀)_Vm ∈ window',
      detail:
        analysis.rouquerol.pAtVmObs !== null
          ? analysis.rouquerol.pAtVmObs.toFixed(3)
          : 'N/A',
    },
    {
      pass: analysis.rouquerol.pVmAgreement,
      label: '4. 1/(√C+1) Δ ≤ 10%',
      detail:
        analysis.rouquerol.pVmErrorPct !== null
          ? `${analysis.rouquerol.pVmErrorPct.toFixed(1)}%`
          : 'N/A',
    },
    {
      pass: analysis.rouquerol.highR2,
      warnOnly: true,
      label: 'R² ≥ 0.995',
      detail: analysis.rSquared !== null ? display.rSquared : 'N/A',
    },
  ];

  const datasetHeader = (
    <PinnedDatasetHeader
      presetAriaLabel="BET Isotherm Preset"
      presetValue={presetId ?? '__custom__'}
      presetOptions={BET_PRESETS.map((p) => ({ id: p.id, label: p.name, title: p.name }))}
      customLabel={activeName}
      onSelectPreset={handleSelectPreset}
      uploadHint=".csv, .tsv, .txt"
      moduleHint="bet"
      activeUpload={uploadedPrimary?.dataset ?? null}
      onDataLoaded={handleUploadPrimary}
      onClearUpload={() => handleSelectPreset(BET_PRESETS[0].id)}
    />
  );

  const betCautions = useMemo(
    () => getBetScientificCautions(betState, derived.bet),
    [betState, derived.bet],
  );

  const handleAutoRouquerolRef = useRef(handleAutoFindRouquerol);
  handleAutoRouquerolRef.current = handleAutoFindRouquerol;

  useEffect(() => {
    const onAutoRouq = () => {
      handleAutoRouquerolRef.current();
    };
    window.addEventListener('phaselab:auto-rouquerol', onAutoRouq);
    return () => window.removeEventListener('phaselab:auto-rouquerol', onAutoRouq);
  }, []);

  const analyzeTabContent = (
    <>
      <InspectorAccordion
        title="BET Linear Fit"
        defaultOpen
        meta={<FitQualityChip rSquared={analysis.valid ? analysis.rSquared : null} goodMin={0.995} />}
      >
        <button
          type="button"
          onClick={handleAutoFindRouquerol}
          className="w-full inline-flex items-center justify-center gap-1.5 h-7 px-2.5 text-xs font-medium text-[var(--cta-fg)] bg-[var(--cta-bg)] hover:bg-[var(--cta-hover)] rounded-[var(--radius-control)] transition-colors"
        >
          <Target className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Auto-Find Rouquerol Window</span>
        </button>

        <RangeControl
          label="BET P/P₀ Window"
          minLimit={0.005}
          maxLimit={0.45}
          minValue={pMin}
          maxValue={pMax}
          step={0.005}
          decimals={3}
          accentColor="#1E3A5F"
          onChange={(lo, hi) => {
            setPMin(Number(lo.toFixed(3)));
            setPMax(Number(hi.toFixed(3)));
          }}
        />

        <label className="flex items-center justify-between gap-2 text-xs text-[#141413] cursor-pointer pt-1">
          <span>Show Desorption Hysteresis</span>
          <input
            type="checkbox"
            checked={showDesorption}
            disabled={desorptionPts.length === 0}
            onChange={(e) => setShowDesorption(e.target.checked)}
            className="w-3.5 h-3.5"
          />
        </label>
      </InspectorAccordion>

      <InspectorAccordion
        title="Adsorbate Constants"
        defaultOpen={false}
        meta={
          <span className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
            N₂ · {crossSection.toFixed(3)} nm²
          </span>
        }
      >
        <NumericSlider
          id="bet-sigma"
          label="N₂ Cross-Section (σ)"
          value={crossSection}
          min={0}
          max={0.25}
          strictMin
          step={0.001}
          unit="nm²"
          decimals={3}
          onChange={setCrossSection}
        />
      </InspectorAccordion>

      <InspectorAccordion
        title="ISO-9277 / Rouquerol Check"
        defaultOpen
        meta={
          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-[#575753]">
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: rouqTone.dotColor }}
            />
            {analysis.rouquerol.passedCriteriaCount}/4
          </span>
        }
      >
        <div
          data-testid="rouquerol-badge"
          className="p-2.5 bg-white border border-[#E4E4E0] rounded space-y-2"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#141413]">
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: rouqTone.dotColor }}
            />
            <span>Rouquerol: {rouqTone.label}</span>
          </div>
          <p className="text-[11px] leading-snug text-[#575753]">{analysis.rouquerol.summary}</p>
          <ul className="space-y-1 text-[10.5px] font-mono pt-1.5 border-t border-[#E4E4E0] text-[#141413]">
            {rouquerolCriteria.map((c) => (
              <li key={c.label} className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: c.pass
                        ? '#0F766E'
                        : c.warnOnly
                        ? '#B45309'
                        : '#C81E1E',
                    }}
                  />
                  <span className="text-[#575753]">
                    {c.pass ? '[PASS]' : c.warnOnly ? '[WARN]' : '[FAIL]'}
                  </span>
                  <span className="truncate">{c.label}</span>
                </span>
                <span className="text-[#575753] shrink-0 tabular-nums">{c.detail}</span>
              </li>
            ))}
          </ul>
        </div>
        <ScientificCautionBanner cautions={betCautions} />
      </InspectorAccordion>

      <InspectorAccordion title="Desorption Override" defaultOpen={false}>
        <DataUploader
          label="Upload Separate Desorption Branch"
          hint="Optional override if not combined"
          moduleHint="bet"
          onDataLoaded={setUploadedDesOverride}
          activeDataset={uploadedDesOverride}
          onClear={() => setUploadedDesOverride(null)}
          compact
        />
      </InspectorAccordion>
    </>
  );

  const libraryTabContent = (
    <InspectorAccordion
      title={`Compare Isotherms (${comparisons.length + 1}/3)`}
      defaultOpen
      meta={<span className="text-[10px] font-mono text-[var(--ink-muted)]">Max 3</span>}
    >
      <div className="flex gap-1.5">
        <select
          aria-label="Comparison BET preset"
          value={comparePresetPick}
          onChange={(e) => setComparePresetPick(e.target.value)}
          disabled={comparisons.length >= 2}
          className="flex-1 min-w-0 h-7 px-2 text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B] disabled:opacity-50"
        >
          {BET_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.shortName}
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
          label="Upload Comparison Isotherm"
          hint="Overlay up to 3 total isotherms"
          moduleHint="bet"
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
          Add up to 2 comparison isotherms to overlay adsorption/desorption curves and compare textural metrics.
        </p>
      )}
    </InspectorAccordion>
  );

  const dockTabs = [
    {
      id: 'bet',
      label: 'BET Linear & Rouquerol',
      flush: true,
      content: (
        <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[var(--border-hairline)] overflow-hidden">
          <div className="xl:col-span-8 flex flex-col min-h-0 overflow-hidden bg-[var(--bg-canvas)]">
            <ScientificPlot
              frameless
              fillHeight
              title="BET Linear Transform"
              subtitle={`${formatFixed(pMin, 3)}–${formatFixed(pMax, 3)}`}
              xLabel="Relative Pressure (P / P₀)"
              yLabel="1 / [V · (P₀/P − 1)] (g cm⁻³ STP)"
              series={betPlotSeries}
              height={310}
              highlightRange={
                pMax > pMin ? { min: pMin, max: pMax, label: 'OLS Fit', color: '#C81E1E' } : undefined
              }
              onRangeSelect={(lo, hi) => {
                const clampedLo = Math.max(0.005, Math.min(0.42, lo));
                const clampedHi = Math.max(clampedLo + 0.015, Math.min(0.45, hi));
                setPMin(Number(clampedLo.toFixed(3)));
                setPMax(Number(clampedHi.toFixed(3)));
              }}
              rangeSelectLabel="Select Window"
              rangeSelectDecimals={3}
              formatCrosshairX={(x) => `P/P₀ = ${x.toFixed(3)}`}
              headerRight={
                <span
                  data-testid="bet-vm-readout"
                  className="font-mono text-[11px] text-[var(--ink-secondary)] whitespace-nowrap shrink-0 tabular-nums"
                >
                  Vm = {analysis.monolayerVm !== null ? `${display.monolayerVm} cm³/g` : '—'}
                </span>
              }
              svgFilename={`phaselab_bet_transform_${sanitizeFilename(activeName)}.svg`}
              csvExport={csvExport}
              testId="bet-transform-plot"
            />
          </div>

          <div className="xl:col-span-4 min-h-0 overflow-y-auto bg-[var(--bg-subtle)]/60 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                Regression &amp; Monolayer
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-secondary)]">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: rouqTone.dotColor }}
                />
                {rouqTone.label}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-3 tabular-nums">
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">Monolayer Vm</dt>
                <dd className="font-mono font-semibold text-[var(--ink-primary)]">
                  {analysis.monolayerVm !== null ? `${display.monolayerVm} cm³/g` : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">BET Constant C</dt>
                <dd className="font-mono font-semibold text-[var(--ink-primary)]">
                  {display.betConstantC}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">Linearity R²</dt>
                <dd className="font-mono font-semibold text-[var(--ink-primary)]">
                  {display.rSquared}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-[var(--ink-muted)]">Window Points</dt>
                <dd className="font-mono font-semibold text-[var(--ink-primary)]">
                  {analysis.fitPoints.length} pts
                </dd>
              </div>
            </dl>

            <div className="pt-2.5 border-t border-[var(--border-hairline)] space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
                IUPAC Classification
              </div>
              <div className="font-mono text-xs font-medium text-[var(--ink-primary)]">{iupac.badge}</div>
              <p className="text-[11px] text-[var(--ink-secondary)] leading-snug">{iupac.rationale}</p>
            </div>
          </div>
        </div>
      ),
    },
    {
      id: 'tplot',
      label: 't-Plot',
      flush: true,
      content: (
        <div
          data-testid="bet-tplot-card"
          className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--bg-canvas)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] px-4 py-1.5 text-xs shrink-0">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-secondary)]">
                Harkins-Jura Window
              </span>
              <div className="inline-flex items-center gap-1.5">
                <span className="text-[var(--ink-secondary)]">t Min</span>
                <NumberField
                  ariaLabel="t-Plot min nm"
                  step={0.02}
                  unit="nm"
                  widthClass="w-20"
                  value={Number(tMin.toFixed(2))}
                  onChange={(v) => {
                    if (Number.isFinite(v)) setTMin(v);
                  }}
                />
              </div>
              <div className="inline-flex items-center gap-1.5">
                <span className="text-[var(--ink-secondary)]">t Max</span>
                <NumberField
                  ariaLabel="t-Plot max nm"
                  step={0.02}
                  unit="nm"
                  widthClass="w-20"
                  value={Number(tMax.toFixed(2))}
                  onChange={(v) => {
                    if (Number.isFinite(v)) setTMax(v);
                  }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
              <span>
                <span className="text-[var(--ink-secondary)]">S_ext: </span>
                <strong className="text-[var(--ink-primary)]">
                  {tPlot.externalAreaM2g !== null ? `${display.externalArea} m²/g` : '—'}
                </strong>
              </span>
              <span>
                <span className="text-[var(--ink-secondary)]">V_micro: </span>
                <strong className="text-[var(--ink-primary)]">
                  {tPlot.microporeVolumeCm3g !== null
                    ? `${display.microporeVolume} cm³/g`
                    : '—'}
                </strong>
              </span>
              <span
                className={tPlot.isMicroporeNegligible ? 'cursor-help' : undefined}
                title={
                  tPlot.isMicroporeNegligible
                    ? `V_micro < ${MICROPORE_VOLUME_DETECTION_LIMIT.toFixed(3)} cm³/g (Harkins-Jura intercept detection limit), so S_micro is reported as 0 (negligible) rather than residual S_BET − S_ext noise.`
                    : undefined
                }
              >
                <span className="text-[var(--ink-secondary)]">S_micro: </span>
                <strong className="text-[var(--ink-primary)]">
                  {tPlot.microporeAreaM2g !== null
                    ? tPlot.isMicroporeNegligible
                      ? display.microporeArea
                      : `${display.microporeArea} m²/g`
                    : '—'}
                </strong>
              </span>
              <span className="text-[var(--ink-muted)]">
                R² = {display.tPlotR2} ({tPlot.fitCount} pts)
              </span>
            </div>
          </div>

          <ScientificPlot
            frameless
            fillHeight
            title="Harkins-Jura t-Plot Analysis"
            subtitle="Micropore Volume & External Area"
            xLabel="Statistical Thickness t (nm)"
            yLabel="Volume Adsorbed (cm³ g⁻¹ STP)"
            series={tPlotSeries}
            height={300}
            highlightRange={
              tMax > tMin
                ? { min: tMin, max: tMax, label: 't-Plot Window', color: '#0F766E' }
                : undefined
            }
            onRangeSelect={(lo, hi) => {
              const cLo = Math.max(0.25, Math.min(1.0, lo));
              const cHi = Math.max(cLo + 0.04, Math.min(1.1, hi));
              setTMin(Number(cLo.toFixed(2)));
              setTMax(Number(cHi.toFixed(2)));
            }}
            rangeSelectLabel="Select t-Window"
            formatCrosshairX={(x) => `t = ${x.toFixed(2)} nm`}
            svgFilename={`phaselab_tplot_${sanitizeFilename(activeName)}.svg`}
            testId="bet-tplot-plot"
          />
        </div>
      ),
    },
    {
      id: 'bjh',
      label: 'BJH Pore Dist.',
      flush: true,
      content: (
        <div
          data-testid="bet-bjh-card"
          className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--bg-canvas)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] px-4 py-1.5 text-xs shrink-0">
            <div className="flex items-center gap-2 flex-wrap">
              <SegmentedControl
                ariaLabel="BJH isotherm branch"
                autoWidth
                value={bjhBranch}
                onChange={setBjhBranch}
                options={[
                  { value: 'desorption', label: 'Desorption' },
                  { value: 'adsorption', label: 'Adsorption' },
                ]}
              />
              <SegmentedControl
                ariaLabel="BJH Y-axis derivative"
                autoWidth
                value={bjhYMode}
                onChange={setBjhYMode}
                options={[
                  { value: 'dVdLogD', label: 'dV/d(log D)' },
                  { value: 'dVdD', label: 'dV/dD' },
                ]}
              />
              <SegmentedControl
                ariaLabel="BJH X-axis scale"
                autoWidth
                value={bjhXScale}
                onChange={setBjhXScale}
                options={[
                  { value: 'log', label: 'Log X' },
                  { value: 'linear', label: 'Linear X' },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
              <span>
                <span className="text-[var(--ink-secondary)]">D_peak: </span>
                <strong className="text-[var(--ink-primary)]">
                  {bjh.peakDiameterNm !== null ? `${display.bjhPeakDiameter} nm` : '—'}
                </strong>
              </span>
              <span>
                <span className="text-[var(--ink-secondary)]">V_BJH: </span>
                <strong className="text-[var(--ink-primary)]">
                  {bjh.cumulativeVolumeCm3g !== null
                    ? `${display.bjhCumulativeVolume} cm³/g`
                    : '—'}
                </strong>
              </span>
              <span>
                <span className="text-[var(--ink-secondary)]">D_avg: </span>
                <strong className="text-[var(--ink-primary)]">
                  {bjh.avgPoreDiameterNm !== null ? `${display.bjhAvgPoreDiameter} nm` : '—'}
                </strong>
              </span>
            </div>
          </div>

          <ScientificPlot
            frameless
            fillHeight
            title="BJH Mesopore Size Distribution (2–50 nm)"
            subtitle={`${bjh.branchUsed === 'desorption' ? 'Desorption' : 'Adsorption'} Branch`}
            xLabel="Pore Diameter D_p (nm)"
            yLabel={
              bjhYMode === 'dVdLogD'
                ? 'dV / d(log D) (cm³ g⁻¹)'
                : 'dV / dD (cm³ g⁻¹ nm⁻¹)'
            }
            series={bjhSeries}
            height={300}
            xScale={bjhXScale}
            defaultXDomain={[2, 50]}
            guideLines={
              bjh.valid && bjh.peakDiameterNm !== null
                ? [
                    {
                      axis: 'x',
                      value: bjh.peakDiameterNm,
                      label: `D_peak = ${display.bjhPeakDiameter} nm`,
                      color: '#C81E1E',
                    },
                  ]
                : []
            }
            snapPeaks={
              bjh.valid && bjh.peakDiameterNm !== null
                ? [{ x: bjh.peakDiameterNm, label: `D_peak ${display.bjhPeakDiameter} nm` }]
                : []
            }
            formatCrosshairX={(x) => `D_p = ${x.toFixed(1)} nm`}
            svgFilename={`phaselab_bjh_${sanitizeFilename(activeName)}.svg`}
            testId="bet-bjh-plot"
          />
        </div>
      ),
    },
    {
      id: 'compare',
      label: `Comparison (${comparisons.length + 1})`,
      flush: true,
      content:
        comparisons.length > 0 ? (
          <div
            data-testid="bet-comparison-table"
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-2 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-xs shrink-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                Multi-Isotherm Textural Comparison
              </span>
              <span className="text-[11px] font-mono text-[var(--ink-secondary)]">
                N₂ (77 K) · σ = {crossSection.toFixed(3)} nm²
              </span>
            </div>
            <DataTable
              rows={[
                {
                  id: '__primary__',
                  isPrimary: true,
                  color: '#1E3A5F',
                  name: `${activeName} (Primary)`,
                  sBet: display.betSurfaceArea,
                  sExt: display.externalArea,
                  vTot: display.totalPoreVolume,
                  vMic: display.microporeVolume,
                  dAvg: display.avgPoreDiameter,
                },
                ...comparisonMetrics.map(({ cmp, betRes, tRes }) => ({
                  id: cmp.id,
                  isPrimary: false,
                  color: cmp.color,
                  name: cmp.name,
                  sBet: formatFixed(betRes.surfaceAreaM2g, 1),
                  sExt: formatFixed(tRes.externalAreaM2g, 1),
                  vTot: formatFixed(betRes.totalPoreVolumeCm3g, 3),
                  vMic: formatFixed(tRes.microporeVolumeCm3g, 3),
                  dAvg: formatFixed(betRes.avgPoreDiameterNm, 2),
                })),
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
                  key: 'sBet',
                  header: 'S_BET (m²/g)',
                  align: 'right',
                  mono: true,
                  render: (r) => (
                    <span className="font-semibold text-[var(--ink-primary)]">{r.sBet}</span>
                  ),
                },
                {
                  key: 'sExt',
                  header: 'S_ext (m²/g)',
                  align: 'right',
                  mono: true,
                  render: (r) => r.sExt,
                },
                {
                  key: 'vTot',
                  header: 'V_total (cm³/g)',
                  align: 'right',
                  mono: true,
                  render: (r) => r.vTot,
                },
                {
                  key: 'vMic',
                  header: 'V_micro (cm³/g)',
                  align: 'right',
                  mono: true,
                  render: (r) => r.vMic,
                },
                {
                  key: 'dAvg',
                  header: 'D_avg (nm)',
                  align: 'right',
                  mono: true,
                  render: (r) => r.dAvg,
                },
              ]}
            />
          </div>
        ) : (
          <div className="p-4">
            <InlineEmptyBar
              message="No comparison isotherms loaded. Add a preset or upload an isotherm from the Library & Compare tab in the left inspector to overlay curves and compare BET textural metrics."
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
          moduleTitle="N₂ Physisorption (BET, Harkins-Jura t-Plot & BJH)"
          equations={[
            {
              name: 'Linearized BET Equation',
              formula: '1 / [V · (P₀/P − 1)] = 1/(Vm·C) + ((C − 1)/(Vm·C)) · (P / P₀)',
              notes: 'OLS yields slope s = (C − 1)/(Vm·C) and intercept i = 1/(Vm·C), giving Vm = 1/(s + i) and C = 1 + s/i.',
            },
            {
              name: 'Specific Surface Area (S_BET)',
              formula: 'S_BET (m²/g) = (Vm · N_A · σ) / (22414 · 10¹⁸)',
              notes: 'N_A = 6.02214 × 10²³ mol⁻¹, STP molar volume = 22414 cm³/mol, N₂ cross-section σ = 0.162 nm².',
            },
            {
              name: 'ISO-9277 / Rouquerol 4 Consistency Criteria',
              formula: '1) C > 0   2) V(1 − P/P₀) ↑   3) (P/P₀)_Vm ∈ [min, max]   4) |1/(√C+1) − (P/P₀)_Vm| ≤ 10%',
              notes: 'Auto-Find searches all contiguous windows (≥ 4 pts) in P/P₀ = 0.01–0.35 to satisfy all 4 criteria.',
            },
            {
              name: 'Harkins-Jura Statistical Thickness & t-Plot',
              formula: 't (nm) = 0.1 · √[13.99 / (0.034 − log₁₀(P/P₀))]   |   S_ext = 1.547 · m   |   V_micro = max(0, b) · 0.001547',
              notes: 'Linear regression of V_ads vs. t (typically 0.35–0.55 nm) separates external surface area S_ext from micropore volume V_micro and S_micro = max(0, S_BET − S_ext).',
            },
            {
              name: 'BJH Kelvin Pore Diameter & Cumulative Correction',
              formula: 'r_K (nm) = 0.415 / (−log₁₀(P/P₀))   |   D_p = 2·(r_K + t)   |   D_avg = 4000 · V_total / S_BET',
              notes: 'Desorption/adsorption steps from high P/P₀ downward apply cylindrical core-emptying film-thinning corrections using liquid N₂ factor 0.001547.',
            },
          ]}
          assumptions={[
            'For microporous carbons (Type I), the valid ISO-9277 Rouquerol BET window shifts below P/P₀ = 0.10; use Auto-Find Rouquerol to locate it.',
            'Single-point total pore volume converts adsorbed N₂ STP volume near P/P₀ = 0.99 to liquid N₂ volume at 77 K via × 0.0015468.',
            'BJH assumes cylindrical mesopores (2–50 nm); tensile-strength cavitation artifacts near P/P₀ ≈ 0.45–0.50 can appear as sharp ~3.8 nm spikes on desorption branches.',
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
        storageKey="bet"
        defaultRatio={0.52}
        top={
          <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg-canvas)] overflow-hidden">
            {!analysis.valid && analysis.error && (
              <div className="px-4 pt-2 shrink-0">
                <InlineNotice tone="error" title="BET Fit" message={analysis.error} />
              </div>
            )}

            {/* Hero N2 Adsorption-Desorption Isotherm */}
            <ScientificPlot
              frameless
              fillHeight
              title="N₂ Adsorption–Desorption Isotherm (77 K)"
              subtitle={activeName}
              toolbarBeforeExport={<FigureStylePopover moduleId="bet" />}
              publicationStyle={betPublicationStyle}
              xLabel="Relative Pressure (P / P₀)"
              yLabel={
                figureStyle.hideYNumbers
                  ? 'Volume Adsorbed (a.u.)'
                  : 'Volume Adsorbed (cm³ g⁻¹ STP)'
              }
              series={isothermSeries}
              height={400}
              defaultXDomain={[0, 1.02]}
              highlightRange={
                figureStyle.betShowRouquerolWindow && pMax > pMin
                  ? { min: pMin, max: pMax, label: 'BET Window', color: '#1E3A5F' }
                  : undefined
              }
              onRangeSelect={(lo, hi) => {
                const clampedLo = Math.max(0.005, Math.min(0.42, lo));
                const clampedHi = Math.max(clampedLo + 0.015, Math.min(0.45, hi));
                setPMin(Number(clampedLo.toFixed(3)));
                setPMax(Number(clampedHi.toFixed(3)));
              }}
              rangeSelectLabel="Select BET Window"
              rangeSelectDecimals={3}
              formatCrosshairX={(x) => `P/P₀ = ${x.toFixed(3)}`}
              formatCrosshairY={(y) => `V = ${y.toFixed(1)} cm³/g`}
              snapPeaks={[
                ...(analysis.valid &&
                analysis.rouquerol.pAtVmObs !== null &&
                analysis.monolayerVm !== null
                  ? [
                      {
                        x: analysis.rouquerol.pAtVmObs,
                        label: `Vm ${analysis.monolayerVm.toFixed(1)} cm³/g`,
                      },
                    ]
                  : []),
                ...(analysis.poreVolumeRefPRel !== null && analysis.totalPoreVolumeCm3g !== null
                  ? [
                      {
                        x: analysis.poreVolumeRefPRel,
                        label: `Vp ${analysis.totalPoreVolumeCm3g.toFixed(3)} cm³/g`,
                      },
                    ]
                  : []),
              ]}
              headerRight={
                <span
                  data-testid="iupac-badge"
                  title={iupac.rationale}
                  className="inline-flex items-center px-2 py-0.5 text-[11px] font-mono font-medium bg-[var(--bg-inspector)] text-[var(--ink-primary)] border border-[var(--border-control)] rounded-[var(--radius-control)] whitespace-nowrap"
                >
                  {iupac.badge}
                </span>
              }
              svgFilename={`phaselab_isotherm_${sanitizeFilename(activeName)}.svg`}
              csvExport={csvExport}
              testId="bet-isotherm-plot"
            />
          </div>
        }
        bottom={
          <AnalysisDock
            tabs={dockTabs}
            activeTabId={dockTab}
            onChangeTab={(id) =>
              setDockTab(id as 'bet' | 'tplot' | 'bjh' | 'compare' | 'equations')
            }
            ariaLabel="BET secondary analysis views"
          />
        }
      />
    </ModuleWorkbench>
  );
};
