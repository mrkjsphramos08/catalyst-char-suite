import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Plus, Trash2 } from 'lucide-react';
import { TAUC_PRESETS } from '../data/presets';
import {
  TAUC_TRANSITIONS,
  analyzeTaucPlot,
  analyzeUrbachTail,
  autoDetectTaucEdge,
  suggestUrbachWindow,
  type ExtrapolationMode,
  type OpticalInputMode,
  type TaucSmoothWindow,
  type TaucTransitionType,
} from '../math/tauc';
import { formatNum, type Point2D } from '../math/regression';
import {
  ScientificPlot,
  type PlotAnnotation,
  type PlotSeries,
  type PlotShadedBand,
} from '../components/ScientificPlot';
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

export const TaucModule: React.FC = () => {
  const initial = TAUC_PRESETS[0];
  const { modules, setTaucState, publishTaucKpis } = useWorkspace();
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

  const activePreset = TAUC_PRESETS.find((p) => p.id === presetId) ?? null;
  const rawPoints = uploaded ? uploaded.points : activePreset?.points ?? initial.points;
  const activeName = uploaded
    ? uploaded.fileName.replace(/\.[^.]+$/, '')
    : activePreset?.shortName ?? initial.shortName;
  const activeFullName = uploaded
    ? uploaded.fileName.replace(/\.[^.]+$/, '')
    : activePreset?.name ?? initial.name;

  const analysis = useMemo(
    () =>
      analyzeTaucPlot(rawPoints, inputMode, transition, hvMin, hvMax, {
        smoothWindow,
        extrapolationMode,
        baselineWindowEv: [baseMin, baseMax],
      }),
    [rawPoints, inputMode, transition, hvMin, hvMax, smoothWindow, extrapolationMode, baseMin, baseMax]
  );

  const urbach = useMemo(
    () => analyzeUrbachTail(analysis.points, urbachMin, urbachMax),
    [analysis.points, urbachMin, urbachMax]
  );

  const energyBounds = useMemo(() => {
    if (analysis.points.length < 2) return { min: 1.0, max: 5.5 };
    const hvs = analysis.points.map((p) => p.hv);
    return {
      min: Number((Math.floor(Math.min(...hvs) * 10) / 10).toFixed(2)),
      max: Number((Math.ceil(Math.max(...hvs) * 10) / 10).toFixed(2)),
    };
  }, [analysis.points]);

  // Analyze each comparison sample
  const comparisonAnalyses = useMemo(
    () =>
      comparisons.map((sample) => {
        const res = analyzeTaucPlot(
          sample.points,
          sample.inputMode,
          sample.transition,
          sample.windowEv[0],
          sample.windowEv[1],
          {
            smoothWindow,
            extrapolationMode,
            baselineWindowEv: sample.baselineWindowEv,
          }
        );
        return { sample, res };
      }),
    [comparisons, smoothWindow, extrapolationMode]
  );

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

  const taucPlotSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [
      {
        id: 'tauc-primary',
        label: `${activeName} (Primary)`,
        points: analysis.points.map((p) => ({ x: p.hv, y: p.taucY })),
        color: '#1E3A5F',
        type: 'line',
        strokeWidth: 1.85,
      },
    ];

    if (analysis.valid && analysis.tangentLine.length === 2) {
      list.push({
        id: 'tauc-edge-tangent',
        label: `Edge Tangent (Eg = ${analysis.bandGapEv!.toFixed(2)} eV)`,
        points: analysis.tangentLine,
        color: '#C81E1E',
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
        color: '#6D28D9',
        type: 'line',
        strokeWidth: 1.65,
        dashed: true,
        includeInAutoScale: false,
      });
    }

    for (const { sample, res } of comparisonAnalyses) {
      list.push({
        id: `cmp-curve-${sample.id}`,
        label: `${sample.name}${res.bandGapEv !== null ? ` (${res.bandGapEv.toFixed(2)} eV)` : ''}`,
        points: res.points.map((p) => ({ x: p.hv, y: p.taucY })),
        color: sample.color,
        type: 'line',
        strokeWidth: 1.6,
        opacity: 0.9,
      });
      if (res.valid && res.tangentLine.length === 2) {
        list.push({
          id: `cmp-tan-${sample.id}`,
          label: `${sample.name} Tangent`,
          points: res.tangentLine,
          color: sample.color,
          type: 'line',
          strokeWidth: 1.35,
          dashed: true,
          opacity: 0.78,
          includeInAutoScale: false,
          showInLegend: false,
        });
      }
    }
    return list;
  }, [activeName, analysis, extrapolationMode, comparisonAnalyses]);

  const rawSpectrumSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [
      {
        id: 'raw-primary',
        label: `${activeName} · ${inputModeLabel(inputMode)}`,
        points: analysis.smoothedRaw,
        color: '#1E3A5F',
        type: 'line',
        strokeWidth: 1.75,
      },
    ];
    for (const { sample, res } of comparisonAnalyses) {
      list.push({
        id: `raw-cmp-${sample.id}`,
        label: sample.name,
        points: res.smoothedRaw,
        color: sample.color,
        type: 'line',
        strokeWidth: 1.55,
        opacity: 0.88,
      });
    }
    return list;
  }, [activeName, inputMode, analysis.smoothedRaw, comparisonAnalyses]);

  const urbachSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [
      {
        id: 'urbach-data',
        label:
          inputMode === 'absorbance' || inputMode === 'transmittance-pct'
            ? 'ln(A)'
            : 'ln(F(R))',
        points: urbach.points.map((p) => ({ x: p.hv, y: p.lnAlpha })),
        color: '#1E3A5F',
        type: 'line',
        strokeWidth: 1.65,
      },
    ];
    if (urbach.valid && urbach.fitLine.length === 2) {
      list.push({
        id: 'urbach-fit',
        label: `Urbach Fit (Eu = ${urbach.urbachEnergyMev!.toFixed(1)} meV)`,
        points: urbach.fitLine,
        color: '#C81E1E',
        type: 'line',
        strokeWidth: 1.85,
        dashed: true,
      });
    }
    return list;
  }, [urbach, inputMode]);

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

  // Publish latest UV-Vis / Tauc summary KPIs to shared WorkspaceContext
  useEffect(() => {
    const tMeta = TAUC_TRANSITIONS[transition];
    publishTaucKpis({
      datasetName: activeName,
      sourceType: presetId && !uploaded ? 'preset' : 'uploaded',
      transitionLabel: `${tMeta.shortLabel} (n = ${tMeta.formulaLabel})`,
      extrapolationMethod:
        extrapolationMode === 'makula' ? 'Makuła (2-Tangent)' : 'Standard (y = 0)',
      bandGapEv: analysis.valid ? analysis.bandGapEv : null,
      rSquared: analysis.valid ? analysis.rSquared : null,
      absorptionOnsetNm: analysis.valid ? analysis.edgeWavelengthNm : null,
      urbachEnergyMev: urbach.valid ? urbach.urbachEnergyMev : null,
    });
  }, [
    publishTaucKpis,
    activeName,
    presetId,
    uploaded,
    transition,
    extrapolationMode,
    analysis,
    urbach,
  ]);

  const kpiItems: KpiItem[] = [
    {
      label: 'Band Gap (Eg)',
      value: analysis.valid ? formatNum(analysis.bandGapEv, 2) : '—',
      unit: 'eV',
      detail: `${TAUC_TRANSITIONS[transition].shortLabel} · n = ${TAUC_TRANSITIONS[transition].formulaLabel}`,
      tone: analysis.valid ? 'accent' : 'warn',
    },
    {
      label: 'Method / Fit R²',
      value: analysis.rSquared !== null ? formatNum(analysis.rSquared, 4) : '—',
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
      value: analysis.valid ? formatNum(analysis.edgeWavelengthNm, 1) : '—',
      unit: 'nm',
      detail: 'λ = 1239.84 / Eg',
    },
    {
      label: 'Urbach Energy (Eu)',
      value: urbach.valid ? formatNum(urbach.urbachEnergyMev, 1) : '—',
      unit: 'meV',
      detail: urbach.rSquared !== null ? `R² = ${urbach.rSquared.toFixed(4)}` : 'Sub-bandgap tail',
      tone: urbach.valid && urbach.rSquared !== null && urbach.rSquared >= 0.96 ? 'good' : 'default',
    },
  ];

  const csvExport = useMemo(
    () => ({
      filename: `phaselab_tauc_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`,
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

      <InspectorAccordion title="Extrapolation & Fit Windows" defaultOpen>
        <button
          type="button"
          onClick={handleAutoDetectEdge}
          className="w-full inline-flex items-center justify-center gap-1.5 h-7 px-2.5 text-xs font-medium text-white bg-[#18181B] hover:bg-[#27272A] rounded transition-colors"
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
      </InspectorAccordion>
    </>
  );

  const libraryTabContent = (
    <InspectorAccordion
      title={`Compare Samples (${comparisons.length + 1}/3)`}
      defaultOpen
      meta={
        <span className="text-[10px] font-mono text-[#8A8A84]">Max 3</span>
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
                className="p-0.5 text-[#8A8A84] hover:text-[#141413] transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[11px] text-[#8A8A84] leading-snug pt-0.5">
          Add up to 2 comparison spectra to overlay Tauc tangents and compute ΔEg shifts.
        </p>
      )}
    </InspectorAccordion>
  );

  const dockTabs = [
    {
      id: 'urbach',
      label: 'Urbach Tail',
      content: (
        <div data-testid="urbach-card" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FAFAF9] border border-[#E4E4E0] rounded px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-[11px] font-semibold text-[#575753]">
                Urbach Window (hν &lt; Eg)
              </span>
              <label className="inline-flex items-center gap-1.5">
                <span className="text-[#575753]">Min</span>
                <input
                  type="number"
                  aria-label="Urbach min eV"
                  step={0.02}
                  value={Number(urbachMin.toFixed(2))}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) setUrbachMin(v);
                  }}
                  className="w-20 h-7 px-2 font-mono text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
                />
                <span className="font-mono text-[#8A8A84]">eV</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <span className="text-[#575753]">Max</span>
                <input
                  type="number"
                  aria-label="Urbach max eV"
                  step={0.02}
                  value={Number(urbachMax.toFixed(2))}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) setUrbachMax(v);
                  }}
                  className="w-20 h-7 px-2 font-mono text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
                />
                <span className="font-mono text-[#8A8A84]">eV</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
              <span className="text-[#141413] tabular-nums">
                Eu ={' '}
                <strong>
                  {urbach.valid ? `${urbach.urbachEnergyMev!.toFixed(1)} meV` : '—'}
                </strong>
              </span>
              <span className="text-[#575753] tabular-nums">
                R² = {urbach.rSquared !== null ? urbach.rSquared.toFixed(4) : '—'} ({urbach.fitCount} pts)
              </span>
              <button
                type="button"
                onClick={() => {
                  const [lo, hi] = suggestUrbachWindow(analysis.points, analysis.bandGapEv);
                  setUrbachMin(lo);
                  setUrbachMax(hi);
                }}
                className="h-7 px-2.5 text-xs font-sans font-medium bg-white hover:bg-[#EFEFEC] text-[#141413] border border-[#D4D4CE] rounded transition-colors"
              >
                Auto-Sync Below Eg
              </button>
            </div>
          </div>

          {!urbach.valid && urbach.error && (
            <InlineNotice tone="warning" title="Urbach Fit" message={urbach.error} />
          )}

          <ScientificPlot
            title="Urbach Sub-Bandgap Tail"
            subtitle={`${activeName} · ln(α) vs. hν · Eu = (1 / slope) × 1000`}
            xLabel="Photon Energy hν (eV)"
            yLabel={
              inputMode === 'absorbance' || inputMode === 'transmittance-pct'
                ? 'ln(A)'
                : 'ln(F(R))'
            }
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
            svgFilename={`phaselab_urbach_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.svg`}
            testId="tauc-urbach-plot"
          />
        </div>
      ),
    },
    {
      id: 'compare',
      label: `Sample Comparison (${comparisons.length + 1})`,
      content:
        comparisons.length > 0 ? (
          <div data-testid="tauc-comparison-table" className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#141413]">
                Multi-Sample Band Gap Comparison
              </span>
              <span className="text-[11px] font-mono text-[#575753]">
                ΔEg relative to {activeName}
              </span>
            </div>
            <div className="overflow-x-auto border border-[#E4E4E0] rounded">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="bg-[#FAFAF9] border-b border-[#E4E4E0] text-[10.5px] font-semibold tracking-[0.02em] text-[#575753]">
                    <th className="py-2 px-3">Sample</th>
                    <th className="py-2 px-3">Transition</th>
                    <th className="py-2 px-3 text-right">Band Gap Eg (eV)</th>
                    <th className="py-2 px-3 text-right">ΔEg (eV)</th>
                    <th className="py-2 px-3 text-right">Onset λ (nm)</th>
                    <th className="py-2 px-3 text-right">Fit R²</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E0] tabular-nums">
                  <tr className="bg-[#FAFAF9]">
                    <td className="py-2 px-3 font-medium text-[#141413]">
                      <span className="inline-flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-[#1E3A5F]" />
                        {activeName} (Primary)
                      </span>
                    </td>
                    <td className="py-2 px-3 text-[#575753]">{TAUC_TRANSITIONS[transition].shortLabel}</td>
                    <td className="py-2 px-3 text-right font-mono font-semibold text-[#141413]">
                      {analysis.bandGapEv !== null ? analysis.bandGapEv.toFixed(3) : '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-[#8A8A84]">Ref</td>
                    <td className="py-2 px-3 text-right font-mono text-[#141413]">
                      {analysis.edgeWavelengthNm !== null ? analysis.edgeWavelengthNm.toFixed(1) : '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-[#141413]">
                      {analysis.rSquared !== null ? analysis.rSquared.toFixed(4) : '—'}
                    </td>
                  </tr>
                  {comparisonAnalyses.map(({ sample, res }) => {
                    const delta =
                      res.bandGapEv !== null && analysis.bandGapEv !== null
                        ? res.bandGapEv - analysis.bandGapEv
                        : null;
                    return (
                      <tr key={sample.id} className="hover:bg-[#FAFAF9]">
                        <td className="py-2 px-3 font-medium text-[#141413]">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: sample.color }}
                            />
                            {sample.name}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-[#575753]">
                          {TAUC_TRANSITIONS[sample.transition].shortLabel}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-[#141413]">
                          {res.bandGapEv !== null ? res.bandGapEv.toFixed(3) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#141413]">
                          {delta !== null ? `${delta >= 0 ? '+' : ''}${delta.toFixed(3)}` : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#141413]">
                          {res.edgeWavelengthNm !== null ? res.edgeWavelengthNm.toFixed(1) : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#141413]">
                          {res.rSquared !== null ? res.rSquared.toFixed(4) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <InlineEmptyBar
            message="No comparison samples loaded. Add a preset or upload a spectrum from the Compare tab in the left inspector to overlay Tauc tangents and compute ΔEg shifts."
            actionLabel="Add Sample Preset"
            onAction={handleAddComparisonPreset}
          />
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
      libraryTabLabel="Compare"
      libraryBadgeCount={comparisons.length}
    >
      <KpiStrip items={kpiItems} />

      {/* Compact Optical View Mode Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E4E0] bg-white px-4 py-1.5 shrink-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#575753]">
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
        <div className="text-[11px] font-mono text-[#575753]">
          {extrapolationMode === 'makula'
            ? 'Makula: Eg = (b₂ − b₁) / (m₁ − m₂)'
            : 'Standard: Eg = −b / m (y = 0)'}
        </div>
      </div>

      {((!analysis.valid && analysis.error) || analysis.skippedPoints > 0) && (
        <div className="px-4 pt-2.5 space-y-2">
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
            ? 'grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-[#E4E4E0] bg-white shrink-0'
            : 'bg-white shrink-0'
        }
      >
        {(viewMode === 'tauc' || viewMode === 'split') && (
          <ScientificPlot
            frameless
            title="Tauc Band Gap Analysis"
            subtitle={`${activeName} · ${TAUC_TRANSITIONS[transition].label}`}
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
            guideLines={[{ axis: 'y', value: 0, color: '#8A8A84', dashed: false }]}
            annotations={taucAnnotations}
            onRangeSelect={handleTaucRangeSelect}
            rangeSelectLabel={
              extrapolationMode === 'makula' && dragTarget === 'baseline'
                ? 'Select Baseline'
                : 'Select Edge'
            }
            formatCrosshairX={(hv) =>
              `hν = ${hv.toFixed(2)} eV · λ = ${hv > 0.01 ? (1239.84193 / hv).toFixed(1) : '—'} nm`
            }
            svgFilename={`phaselab_tauc_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.svg`}
            csvExport={csvExport}
            testId="tauc-primary-plot"
          />
        )}

        {(viewMode === 'raw' || viewMode === 'split') && (
          <ScientificPlot
            frameless
            title="Raw UV-Vis / DRS Spectrum"
            subtitle={`${inputModeLabel(inputMode)} vs. Wavelength (380–750 nm visible band)`}
            xLabel="Wavelength λ (nm)"
            yLabel={inputModeLabel(inputMode)}
            series={rawSpectrumSeries}
            height={viewMode === 'split' ? 385 : 410}
            visibleSpectrumBar={true}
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
            svgFilename={`phaselab_uvvis_raw_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.svg`}
            csvExport={csvExport}
            testId="tauc-raw-plot"
          />
        )}
      </div>

      <AnalysisDock
        tabs={dockTabs}
        activeTabId={dockTab}
        onChangeTab={(id) => setDockTab(id as 'urbach' | 'compare' | 'equations')}
        ariaLabel="UV-Vis secondary analysis views"
      />
    </ModuleWorkbench>
  );
};
