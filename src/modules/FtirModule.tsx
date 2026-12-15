import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import {
  FTIR_FUNCTIONAL_GROUPS,
  FTIR_PRESETS,
  analyzeFtirBandWindow,
  detectFtirBands,
  preprocessFtirSpectrum,
  type FtirBaselineMode,
  type FtirScaleMode,
} from '../math/ftir';
import type { SavitzkyGolayWindow } from '../math/xrd';
import { formatNum, type Point2D } from '../math/regression';
import {
  ScientificPlot,
  type PlotSeries,
  type PlotShadedBand,
} from '../components/ScientificPlot';
import { DataUploader, type UploadedDataset } from '../components/DataUploader';
import { NistReferencePanel } from '../components/NistReferencePanel';
import { KpiStrip, type KpiItem } from '../components/KpiStrip';
import { EquationsDrawer } from '../components/EquationsDrawer';
import type { JcampSpectrum } from '../math/jcamp';
import type { NistIrSearchResult } from '../services/nist';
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
import type { FtirDatasetSlot } from '../utils/workspace';

const SERIES_COLORS = ['#1E3A5F', '#0F766E', '#B45309'];

export const FtirModule: React.FC = () => {
  const { modules, setFtirState, publishFtirKpis } = useWorkspace();
  const { registerModuleDropHandler } = useFileImport();
  const [dockTab, setDockTab] = useState<'groups' | 'bands' | 'equations'>('groups');
  const ftirState = modules.ftir;
  const {
    datasets,
    displayMode,
    reverseAxis,
    baselineMode,
    sgWindow,
    verticalOffset,
    activeGroupIds,
    prominencePct,
    winMin,
    winMax,
  } = ftirState;

  const setDatasets = (u: FtirDatasetSlot[] | ((prev: FtirDatasetSlot[]) => FtirDatasetSlot[])) =>
    setFtirState((prev) => ({ ...prev, datasets: typeof u === 'function' ? u(prev.datasets) : u }));
  const setDisplayMode = (v: FtirScaleMode) => setFtirState((p) => ({ ...p, displayMode: v }));
  const setReverseAxis = (v: boolean) => setFtirState((p) => ({ ...p, reverseAxis: v }));
  const setBaselineMode = (v: FtirBaselineMode) => setFtirState((p) => ({ ...p, baselineMode: v }));
  const setSgWindow = (v: SavitzkyGolayWindow) => setFtirState((p) => ({ ...p, sgWindow: v }));
  const setVerticalOffset = (v: number) => setFtirState((p) => ({ ...p, verticalOffset: v }));
  const setActiveGroupIds = (u: string[] | ((prev: string[]) => string[])) =>
    setFtirState((prev) => ({
      ...prev,
      activeGroupIds: typeof u === 'function' ? u(prev.activeGroupIds) : u,
    }));
  const setProminencePct = (v: number) => setFtirState((p) => ({ ...p, prominencePct: v }));
  const setWinMin = (v: number) => setFtirState((p) => ({ ...p, winMin: v }));
  const setWinMax = (v: number) => setFtirState((p) => ({ ...p, winMax: v }));

  const primarySlot = datasets[0];

  // Preprocess all spectra
  const processedSlots = useMemo(() => {
    const raw = datasets.map((slot) => ({
      slot,
      ...preprocessFtirSpectrum(slot.points, {
        inputMode: slot.inputMode,
        displayMode,
        baselineMode,
        sgWindow,
      }),
    }));

    const primaryYs = raw[0]?.displayPts.map((p) => p.y) ?? [0, 1];
    const spanY = Math.max(
      displayMode === 'transmittance' ? 100 : 0.25,
      Math.max(...primaryYs) - Math.min(...primaryYs)
    );

    return raw.map((item, idx) => {
      const shift = idx * (verticalOffset / 100) * spanY;
      return {
        ...item,
        shiftedDisplayPts:
          shift === 0
            ? item.displayPts
            : item.displayPts.map((p) => ({ x: p.x, y: p.y + shift })),
      };
    });
  }, [datasets, displayMode, baselineMode, sgWindow, verticalOffset]);

  const primaryPre = processedSlots[0];
  const primaryDisplayPts = primaryPre?.displayPts ?? [];
  const primaryAbsPts = primaryPre?.absorbancePts ?? [];

  const dataBounds = useMemo(() => {
    if (primaryDisplayPts.length === 0) return { minX: 400, maxX: 4000 };
    const xs = primaryDisplayPts.map((p) => p.x);
    return {
      minX: Math.floor(Math.min(...xs)),
      maxX: Math.ceil(Math.max(...xs)),
    };
  }, [primaryDisplayPts]);

  // Auto-detected bands (troughs in %T, peaks in Absorbance)
  const detectedBands = useMemo(
    () =>
      detectFtirBands(primaryDisplayPts, {
        displayMode,
        prominencePct,
        minSeparationCm: 45,
      }),
    [primaryDisplayPts, displayMode, prominencePct]
  );

  // Active band window analysis (center, intensity, FWHM, integrated area)
  const bandAnalysis = useMemo(
    () =>
      analyzeFtirBandWindow(primaryDisplayPts, primaryAbsPts, {
        minCm: winMin,
        maxCm: winMax,
        displayMode,
      }),
    [primaryDisplayPts, primaryAbsPts, winMin, winMax, displayMode]
  );

  // Functional-group shaded vertical bands
  const activeShadedBands = useMemo<PlotShadedBand[]>(() => {
    const selected = new Set(activeGroupIds);
    return FTIR_FUNCTIONAL_GROUPS.filter((g) => selected.has(g.id)).map((g) => ({
      id: g.id,
      min: g.minCm,
      max: g.maxCm,
      label: g.shortLabel,
      color: g.color,
      opacity: 0.09,
    }));
  }, [activeGroupIds]);

  // Build SVG plot series
  const plotSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [];

    processedSlots.forEach((item, idx) => {
      list.push({
        id: item.slot.id,
        label:
          idx === 0
            ? item.slot.label
            : `${item.slot.label}${verticalOffset > 0 ? ` (+${verticalOffset * idx}%)` : ''}`,
        points: item.shiftedDisplayPts,
        color: SERIES_COLORS[idx % SERIES_COLORS.length],
        type: 'line',
        strokeWidth: idx === 0 ? 1.65 : 1.35,
      });
    });

    if (bandAnalysis && bandAnalysis.localBaselinePts.length >= 2) {
      list.push({
        id: 'ftir-local-baseline',
        label: 'Local Band Baseline',
        points: bandAnalysis.localBaselinePts,
        color: '#C81E1E',
        type: 'line',
        strokeWidth: 1.35,
        dashed: true,
        includeInAutoScale: false,
      });
    }

    return list;
  }, [processedSlots, verticalOffset, bandAnalysis]);

  const defaultYDomain = useMemo<[number, number] | undefined>(() => {
    if (datasets.length > 1 && verticalOffset > 0) return undefined;
    if (displayMode === 'transmittance') {
      return [0, 105];
    }
    if (primaryDisplayPts.length === 0) return [0, 1.2];
    const maxY = Math.max(...primaryDisplayPts.map((p) => p.y), 0.2);
    return [0, Number((maxY * 1.24).toFixed(3))];
  }, [datasets.length, verticalOffset, displayMode, primaryDisplayPts]);

  const handleSelectPrimaryPreset = (presetId: string) => {
    const preset = FTIR_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDatasets((prev) => [
      {
        id: 'ftir-slot-1',
        label: preset.name,
        presetId: preset.id,
        uploaded: null,
        inputMode: preset.inputMode,
        points: preset.points,
      },
      ...prev.slice(1),
    ]);
    setWinMin(preset.defaultWindow[0]);
    setWinMax(preset.defaultWindow[1]);
    setActiveGroupIds(preset.defaultActiveGroups);
  };

  const snapWindowToSpectrum = (points: Point2D[], mode: FtirScaleMode) => {
    if (points.length < 5) return;
    const pre = preprocessFtirSpectrum(points, {
      inputMode: mode,
      displayMode: mode,
      baselineMode: 'none',
      sgWindow: 0,
    });
    const bands = detectFtirBands(pre.displayPts, {
      displayMode: mode,
      prominencePct: 8,
      minSeparationCm: 45,
    });
    if (bands.length > 0) {
      const strongest = bands.reduce((best, b) => (b.prominence > best.prominence ? b : best));
      setWinMin(strongest.windowMin);
      setWinMax(strongest.windowMax);
      return;
    }
    const sorted = [...points].sort((a, b) => a.x - b.x);
    const lo = sorted[0].x;
    const hi = sorted[sorted.length - 1].x;
    const span = Math.max(120, (hi - lo) * 0.12);
    const mid = (lo + hi) * 0.45;
    setWinMin(Math.round(Math.max(lo, mid - span)));
    setWinMax(Math.round(Math.min(hi, mid + span)));
  };

  const handleUploadPrimary = (uploaded: UploadedDataset) => {
    const inferredInput: FtirScaleMode = uploaded.jcamp
      ? uploaded.jcamp.yMode
      : (() => {
          const ys = uploaded.points.map((p) => p.y);
          const maxY = ys.length > 0 ? Math.max(...ys) : 100;
          return maxY > 5 ? 'transmittance' : 'absorbance';
        })();

    const label =
      uploaded.jcamp && uploaded.jcamp.title && uploaded.jcamp.title !== 'Untitled JCAMP-DX Spectrum'
        ? uploaded.jcamp.title
        : uploaded.fileName.replace(/\.[^.]+$/, '');

    setDatasets((prev) => [
      {
        id: 'ftir-slot-1',
        label,
        presetId: null,
        uploaded,
        inputMode: inferredInput,
        points: uploaded.points,
      },
      ...prev.slice(1),
    ]);

    snapWindowToSpectrum(uploaded.points, inferredInput);
  };

  const handleUploadPrimaryRef = useRef(handleUploadPrimary);
  handleUploadPrimaryRef.current = handleUploadPrimary;

  useEffect(() => {
    return registerModuleDropHandler({
      moduleId: 'ftir',
      label: 'FTIR',
      xLabelHint: 'Wavenumber (cm⁻¹)',
      yLabelHint: 'Transmittance (%T) or Absorbance',
      onTabularData: (points, fileName) => {
        handleUploadPrimaryRef.current({
          fileName,
          table: {
            headers: ['Wavenumber (cm⁻¹)', 'Intensity'],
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

  const handleLoadNistPrimary = (entry: NistIrSearchResult, spectrum: JcampSpectrum) => {
    const label = entry.name || spectrum.title || `NIST ${entry.nistId}`;
    setDatasets((prev) => [
      {
        id: 'ftir-slot-1',
        label: `${label} (NIST ${entry.nistId})`,
        presetId: null,
        uploaded: null,
        inputMode: spectrum.yMode,
        points: spectrum.points,
      },
      ...prev.slice(1),
    ]);
    snapWindowToSpectrum(spectrum.points, spectrum.yMode);
  };

  const handleOverlayNist = (entry: NistIrSearchResult, spectrum: JcampSpectrum) => {
    if (datasets.length >= 3) return;
    const label = entry.name || spectrum.title || `NIST ${entry.nistId}`;
    setDatasets((prev) => [
      ...prev,
      {
        id: `ftir-nist-${entry.nistId}-${Date.now()}`,
        label: `${label} (NIST ${entry.nistId})`,
        presetId: null,
        uploaded: null,
        inputMode: spectrum.yMode,
        points: spectrum.points,
      },
    ]);
    if (verticalOffset === 0) setVerticalOffset(35);
  };

  const handleSetPrimaryInputMode = (mode: FtirScaleMode) => {
    setDatasets((prev) =>
      prev.map((slot, idx) => (idx === 0 ? { ...slot, inputMode: mode } : slot))
    );
  };

  const handleAddComparisonPreset = (presetId: string) => {
    if (datasets.length >= 3) return;
    const preset = FTIR_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDatasets((prev) => [
      ...prev,
      {
        id: `ftir-slot-${Date.now()}`,
        label: preset.name,
        presetId: preset.id,
        uploaded: null,
        inputMode: preset.inputMode,
        points: preset.points,
      },
    ]);
    if (verticalOffset === 0) setVerticalOffset(35);
  };

  const handleUploadComparison = (uploaded: UploadedDataset) => {
    if (datasets.length >= 3) return;
    const inferredInput: FtirScaleMode = uploaded.jcamp
      ? uploaded.jcamp.yMode
      : (() => {
          const ys = uploaded.points.map((p) => p.y);
          const maxY = ys.length > 0 ? Math.max(...ys) : 100;
          return maxY > 5 ? 'transmittance' : 'absorbance';
        })();
    const label =
      uploaded.jcamp && uploaded.jcamp.title && uploaded.jcamp.title !== 'Untitled JCAMP-DX Spectrum'
        ? uploaded.jcamp.title
        : uploaded.fileName.replace(/\.[^.]+$/, '');
    setDatasets((prev) => [
      ...prev,
      {
        id: `ftir-slot-${Date.now()}`,
        label,
        presetId: null,
        uploaded,
        inputMode: inferredInput,
        points: uploaded.points,
      },
    ]);
    if (verticalOffset === 0) setVerticalOffset(35);
  };

  const toggleGroup = (groupId: string) => {
    setActiveGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  // Publish latest FTIR summary KPIs to shared WorkspaceContext
  useEffect(() => {
    const topBands = [...detectedBands]
      .sort((a, b) => b.prominence - a.prominence)
      .slice(0, 4)
      .map((b) => ({
        wavenumber: Math.round(b.wavenumber),
        group: b.suggestedGroup,
      }));
    publishFtirKpis({
      datasetName: primarySlot.label,
      sourceType: primarySlot.presetId && !primarySlot.uploaded ? 'preset' : 'uploaded',
      displayMode,
      topBands,
      activeBandCenterCm: bandAnalysis ? bandAnalysis.centerCm : null,
      activeBandGroup: bandAnalysis ? bandAnalysis.suggestedGroup : null,
      integratedAreaAbsCm: bandAnalysis ? bandAnalysis.integratedAreaAbsCm : null,
    });
  }, [
    publishFtirKpis,
    primarySlot.label,
    primarySlot.presetId,
    primarySlot.uploaded,
    displayMode,
    detectedBands,
    bandAnalysis,
  ]);

  const kpiItems: KpiItem[] = [
    {
      label: 'Band Center',
      value: bandAnalysis ? formatNum(bandAnalysis.centerCm, 0) : '—',
      unit: 'cm⁻¹',
      detail: `Window ${winMin}–${winMax} cm⁻¹`,
      tone: 'accent',
    },
    {
      label: 'Intensity',
      value: bandAnalysis
        ? formatNum(bandAnalysis.intensity, displayMode === 'transmittance' ? 1 : 3)
        : '—',
      unit: displayMode === 'transmittance' ? '%T' : 'A',
      detail: displayMode === 'transmittance' ? 'Band trough minimum' : 'Band peak maximum',
    },
    {
      label: 'FWHM',
      value: bandAnalysis ? formatNum(bandAnalysis.fwhmCm, 1) : '—',
      unit: 'cm⁻¹',
      detail: 'Half-prominence width',
    },
    {
      label: 'Integrated Area',
      value: bandAnalysis ? formatNum(bandAnalysis.integratedAreaAbsCm, 1) : '—',
      unit: 'Abs·cm⁻¹',
      detail:
        displayMode === 'absorbance'
          ? 'Trapezoidal above baseline'
          : 'Via A = −log₁₀(%T/100)',
      tone: displayMode === 'absorbance' ? 'good' : 'default',
    },
    {
      label: 'Suggested Group',
      value: bandAnalysis ? bandAnalysis.suggestedGroup : '—',
      detail:
        bandAnalysis && bandAnalysis.suggestedGroup !== 'Unassigned'
          ? 'Diagnostic IR region'
          : 'Outside library bands',
      tone:
        bandAnalysis && bandAnalysis.suggestedGroup !== 'Unassigned' ? 'good' : 'default',
    },
  ];

  const csvExport = useMemo(
    () => ({
      filename: `phaselab_ftir_${primarySlot.label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`,
      metadata: [
        ['Module', 'FTIR Spectroscopy'],
        ['Primary Spectrum', primarySlot.label],
        ['Input Format', primarySlot.inputMode === 'transmittance' ? 'Transmittance (%T)' : 'Absorbance (A)'],
        ['Display Scale', displayMode === 'transmittance' ? 'Transmittance (%T)' : 'Absorbance (A)'],
        ['Wavenumber Axis Order', reverseAxis ? '4000 -> 400 cm^-1 (Standard FTIR)' : '400 -> 4000 cm^-1'],
        ['Baseline Correction', baselineMode === 'linear' ? 'Edge Linear' : 'None'],
        ['Savitzky-Golay Smoothing', sgWindow === 0 ? 'None' : `${sgWindow}-pt quadratic`],
        ['Inspection Window (cm^-1)', `${winMin} - ${winMax}`],
        ['Band Center (cm^-1)', bandAnalysis ? bandAnalysis.centerCm.toFixed(1) : 'N/A'],
        [
          displayMode === 'transmittance' ? 'Band Minimum (%T)' : 'Band Maximum (Abs)',
          bandAnalysis
            ? bandAnalysis.intensity.toFixed(displayMode === 'transmittance' ? 2 : 4)
            : 'N/A',
        ],
        ['Band FWHM (cm^-1)', bandAnalysis ? bandAnalysis.fwhmCm.toFixed(1) : 'N/A'],
        [
          'Integrated Band Area (Abs*cm^-1)',
          bandAnalysis ? bandAnalysis.integratedAreaAbsCm.toFixed(3) : 'N/A',
        ],
        ['Suggested Functional Group', bandAnalysis ? bandAnalysis.suggestedGroup : 'N/A'],
      ] as Array<[string, string]>,
      headers: [
        'wavenumber_cm-1',
        displayMode === 'transmittance' ? 'transmittance_pct' : 'absorbance_a_u',
        'absorbance_a_u',
      ],
      rows: primaryDisplayPts.map((p, idx) => [
        p.x.toFixed(1),
        p.y.toFixed(4),
        (primaryAbsPts[idx]?.y ?? 0).toFixed(4),
      ]),
    }),
    [
      primarySlot.label,
      primarySlot.inputMode,
      displayMode,
      reverseAxis,
      baselineMode,
      sgWindow,
      winMin,
      winMax,
      bandAnalysis,
      primaryDisplayPts,
      primaryAbsPts,
    ]
  );

  const libraryBadgeCount = Math.max(0, datasets.length - 1);

  const analyzeInspector = (
    <>
      <InspectorAccordion title="Scale, Axis & Preprocessing" defaultOpen>
        <div className="space-y-2.5">
          <div>
            <span className="block text-[11px] text-[#575753] mb-1">Display Mode</span>
            <SegmentedControl
              ariaLabel="FTIR display mode"
              value={displayMode}
              onChange={setDisplayMode}
              options={[
                { value: 'transmittance', label: 'Transmittance (%T)' },
                { value: 'absorbance', label: 'Absorbance (A)' },
              ]}
            />
          </div>

          <div>
            <span className="block text-[11px] text-[#575753] mb-1">Source Data Format</span>
            <SegmentedControl
              ariaLabel="FTIR source input format"
              value={primarySlot.inputMode}
              onChange={handleSetPrimaryInputMode}
              options={[
                { value: 'transmittance', label: 'Input: %T' },
                { value: 'absorbance', label: 'Input: Abs' },
              ]}
            />
          </div>

          <label className="flex items-center justify-between gap-2 text-xs text-[#141413] cursor-pointer">
            <span>Reverse Axis (4000 → 400 cm⁻¹)</span>
            <input
              type="checkbox"
              checked={reverseAxis}
              onChange={(e) => setReverseAxis(e.target.checked)}
              className="w-3.5 h-3.5"
            />
          </label>

          <div>
            <span className="block text-[11px] text-[#575753] mb-1">Baseline Correction</span>
            <SegmentedControl
              ariaLabel="FTIR baseline correction"
              value={baselineMode}
              onChange={setBaselineMode}
              options={[
                { value: 'none', label: 'None' },
                { value: 'linear', label: 'Linear' },
              ]}
            />
          </div>

          <div>
            <span className="block text-[11px] text-[#575753] mb-1">
              Savitzky-Golay Smoothing (Quadratic)
            </span>
            <SegmentedControl
              ariaLabel="FTIR Savitzky-Golay smoothing window"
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
        </div>
      </InspectorAccordion>

      <InspectorAccordion
        title="Band Window & Detection"
        defaultOpen
        meta={
          <span className="font-mono text-[10px] text-[#8A8A84] tabular-nums">
            {detectedBands.length} bands
          </span>
        }
      >
        <div className="space-y-2.5">
          <NumericSlider
            id="ftir-prominence"
            label="Auto-Detect Prominence"
            value={prominencePct}
            min={2}
            max={40}
            step={1}
            unit="%"
            decimals={0}
            onChange={setProminencePct}
          />

          <RangeControl
            label="Band Window"
            unit="cm⁻¹"
            minLimit={dataBounds.minX}
            maxLimit={dataBounds.maxX}
            minValue={winMin}
            maxValue={winMax}
            step={4}
            decimals={0}
            accentColor="#C81E1E"
            onChange={(lo, hi) => {
              setWinMin(Math.round(lo));
              setWinMax(Math.round(hi));
            }}
          />
        </div>
      </InspectorAccordion>
    </>
  );

  const libraryInspector = (
    <>
      <NistReferencePanel
        datasetCount={datasets.length}
        maxDatasets={3}
        onLoadPrimary={handleLoadNistPrimary}
        onOverlaySpectrum={handleOverlayNist}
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
              aria-label="Add FTIR comparison preset"
              value=""
              onChange={(e) => {
                if (e.target.value) handleAddComparisonPreset(e.target.value);
              }}
              className="w-full h-7 px-2 text-xs bg-white border border-[#D4D4CE] rounded text-[#141413] focus:outline-none focus:border-[#18181B]"
            >
              <option value="" disabled>
                + Add comparison preset...
              </option>
              {FTIR_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <DataUploader
              label="Upload Comparison Spectrum"
              hint=".jdx, .dx, .csv, .tsv, .xy, .txt (up to 3)"
              accept=".jdx,.dx,.csv,.tsv,.xy,.txt,text/plain,text/csv"
              moduleHint="ftir"
              allowJcamp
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
                    style={{
                      backgroundColor: SERIES_COLORS[(i + 1) % SERIES_COLORS.length],
                    }}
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

        <div className="pt-1">
          <NumericSlider
            id="ftir-offset"
            label="Vertical Stack Offset"
            value={verticalOffset}
            min={0}
            max={120}
            step={5}
            unit="%"
            decimals={0}
            onChange={setVerticalOffset}
          />
        </div>
      </InspectorAccordion>
    </>
  );

  const dockTabs = [
    {
      id: 'groups',
      label: 'Functional Groups & Area',
      content: (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-baseline gap-2 flex-wrap">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#141413]">
                Functional-Group Overlays
              </h3>
              <span className="font-mono text-[11px] text-[#8A8A84] tabular-nums">
                {activeGroupIds.length}/{FTIR_FUNCTIONAL_GROUPS.length} active
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setActiveGroupIds(FTIR_FUNCTIONAL_GROUPS.map((g) => g.id))}
                className="h-6 px-2 text-[11px] font-medium text-[#141413] bg-white hover:bg-[#EFEFEC] border border-[#D4D4CE] rounded-[3px] transition-colors"
              >
                Show All
              </button>
              <button
                type="button"
                onClick={() => setActiveGroupIds([])}
                className="h-6 px-2 text-[11px] font-medium text-[#575753] hover:text-[#141413] bg-white hover:bg-[#EFEFEC] border border-[#D4D4CE] rounded-[3px] transition-colors"
              >
                Clear
              </button>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            data-testid="ftir-group-library"
          >
            {FTIR_FUNCTIONAL_GROUPS.map((group) => {
              const active = activeGroupIds.includes(group.id);
              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-pressed={active}
                  title={group.description}
                  className={`inline-flex items-center gap-1.5 h-7 px-2.5 text-xs rounded-[3px] border transition-colors ${
                    active
                      ? 'bg-white border-[#18181B] text-[#141413] font-medium shadow-[0_1px_1px_rgba(0,0,0,0.05)]'
                      : 'bg-[#F7F7F5] border-[#E4E4E0] text-[#575753] hover:bg-white hover:border-[#D4D4CE]'
                  }`}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-[1px] shrink-0"
                    style={{
                      backgroundColor: active ? group.color : '#C4C4BE',
                    }}
                    aria-hidden="true"
                  />
                  <span>{group.shortLabel}</span>
                  <span className="font-mono text-[10.5px] text-[#8A8A84] tabular-nums">
                    {group.minCm}–{group.maxCm}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ),
    },
    {
      id: 'bands',
      label: `Detected Bands (${detectedBands.length})`,
      content: (
        <section data-testid="ftir-detected-bands">
          {detectedBands.length === 0 ? (
            <InlineEmptyBar
              message={`No IR absorption bands exceed ${prominencePct}% prominence. Lower the threshold in the Band Window & Detection accordion.`}
            />
          ) : (
            <div className="border border-[#E4E4E0] rounded overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[#E4E4E0] bg-[#FAFAF9]">
                <span className="text-[11px] text-[#575753]">
                  {displayMode === 'transmittance'
                    ? 'Detecting downward transmittance troughs — click any row to inspect FWHM & integrated area'
                    : 'Detecting upward absorbance peaks — click any row to snap the trapezoidal integration window'}
                </span>
                <span className="font-mono text-[11px] text-[#8A8A84]">
                  Prominence ≥ {prominencePct}%
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E4E4E0] bg-white text-[10px] uppercase tracking-wider text-[#8A8A84]">
                      <th className="py-1.5 pl-3 pr-2 font-medium">Wavenumber (cm⁻¹)</th>
                      <th className="py-1.5 px-2 font-medium text-right">
                        Intensity ({displayMode === 'transmittance' ? '%T' : 'A'})
                      </th>
                      <th className="py-1.5 px-2 font-medium text-right">FWHM (cm⁻¹)</th>
                      <th className="py-1.5 px-2 font-medium text-right">Window (cm⁻¹)</th>
                      <th className="py-1.5 pl-3 pr-3 font-medium">Suggested Functional Group</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E0] font-mono text-xs tabular-nums">
                    {detectedBands.map((band) => {
                      const isSelected =
                        band.wavenumber >= winMin &&
                        band.wavenumber <= winMax &&
                        bandAnalysis !== null &&
                        Math.abs(bandAnalysis.centerCm - band.wavenumber) <= 12;
                      const matchedGroup = FTIR_FUNCTIONAL_GROUPS.find(
                        (g) => g.shortLabel === band.suggestedGroup
                      );
                      return (
                        <tr
                          key={band.id}
                          onClick={() => {
                            setWinMin(band.windowMin);
                            setWinMax(band.windowMax);
                          }}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#EFEFEC] text-[#141413] font-semibold'
                              : 'hover:bg-[#FAFAF9] text-[#141413]'
                          }`}
                          title={`Snap band window to [${band.windowMin}, ${band.windowMax}] cm⁻¹`}
                        >
                          <td className="py-1.5 pl-3 pr-2 font-semibold">
                            {band.wavenumber.toFixed(0)}
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            {band.intensity.toFixed(displayMode === 'transmittance' ? 1 : 3)}
                          </td>
                          <td className="py-1.5 px-2 text-right">{band.fwhm.toFixed(1)}</td>
                          <td className="py-1.5 px-2 text-right text-[#8A8A84]">
                            {band.windowMin}–{band.windowMax}
                          </td>
                          <td className="py-1.5 pl-3 pr-3 font-sans">
                            <span className="inline-flex items-center gap-1.5 text-xs text-[#141413]">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{
                                  backgroundColor: matchedGroup ? matchedGroup.color : '#8A8A84',
                                }}
                                aria-hidden="true"
                              />
                              <span>{band.suggestedGroup}</span>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      ),
    },
    {
      id: 'equations',
      label: 'Equations',
      content: (
        <EquationsDrawer
          inline
          moduleTitle="FTIR Spectroscopy & Functional-Group Analysis"
          equations={[
            {
              name: 'Beer-Lambert Transmittance ↔ Absorbance Conversion',
              formula: 'A(ν̃) = −log₁₀( max(%T(ν̃), 0.01) / 100 ),   %T(ν̃) = 100 · 10^(−A(ν̃))',
              notes:
                'Converts percent transmittance spectra into linear absorbance units proportional to absorber concentration and optical path length (A = ε·b·c).',
            },
            {
              name: 'Trapezoidal Integrated Band Area',
              formula:
                'Area = ∫_{ν̃₁}^{ν̃₂} [ A(ν̃) − A_base(ν̃) ] dν̃  ≈  Σ ½ (ΔA_i + ΔA_{i+1}) (ν̃_{i+1} − ν̃_i)',
              notes:
                'Integrates positive absorbance above the local linear chord connecting the two window endpoints, yielding quantitative band area in Abs·cm⁻¹.',
            },
            {
              name: 'Edge Linear Baseline Correction',
              formula:
                'A_corr(ν̃) = max(0,  A(ν̃) − [ A_1 + (A_2 − A_1)(ν̃ − ν̃_1)/(ν̃_2 − ν̃_1) ])',
              notes:
                'Corrects broad scattering tilt across the mid-IR scan (4000–400 cm⁻¹) by anchoring a linear baseline to the lowest edge points in Absorbance space.',
            },
            {
              name: 'Savitzky-Golay Quadratic Smoothing',
              formula: 'A_s[i] = (1 / N_m) Σ c_k · A[i + k]   (m ∈ {5, 9, 15})',
              notes:
                'Preserves IR band centers and linewidths while reducing detector noise prior to trough/peak detection and FWHM estimation.',
            },
          ]}
          assumptions={[
            'Quantitative band-area comparisons require Absorbance mode (Beer-Lambert linearity); %T peak depths are nonlinear with concentration.',
            'Standard mid-IR conventions plot wavenumber decreasing left-to-right (4000 → 400 cm⁻¹) so high-frequency stretching modes appear on the left and M–O lattice vibrations on the right.',
            'Strong broad bands (e.g., H-bonded O–H or overlapping C=O / C=C in graphene oxide) may overlap neighboring functional-group regions; verify assignments alongside XRD/Raman.',
          ]}
        />
      ),
    },
  ];

  return (
    <ModuleWorkbench
      datasetHeader={
        <PinnedDatasetHeader
          presetAriaLabel="Primary FTIR Preset"
          presetValue={primarySlot.presetId ?? '__custom__'}
          presetOptions={FTIR_PRESETS.map((p) => ({ id: p.id, label: p.name }))}
          customLabel={primarySlot.label}
          onSelectPreset={handleSelectPrimaryPreset}
          uploadAccept=".jdx,.dx,.csv,.tsv,.xy,.txt,text/plain,text/csv"
          uploadHint=".jdx, .csv, .xy"
          moduleHint="ftir"
          allowJcamp
          activeUpload={primarySlot.uploaded}
          onDataLoaded={handleUploadPrimary}
          onClearUpload={() => handleSelectPrimaryPreset(FTIR_PRESETS[0].id)}
        />
      }
      analyzeTabContent={analyzeInspector}
      libraryTabContent={libraryInspector}
      libraryBadgeCount={libraryBadgeCount}
    >
      <KpiStrip items={kpiItems} />

      {!bandAnalysis && (
        <div className="px-4 pt-2.5">
          <InlineNotice
            tone="warning"
            title="Band Window Empty"
            message="Widen the wavenumber inspection window to capture at least 3 spectrum points."
          />
        </div>
      )}

      <div className="bg-white shrink-0">
        <ScientificPlot
          frameless
          title="FTIR Spectrum"
          subtitle={`${primarySlot.label} · ${
            displayMode === 'transmittance' ? 'Transmittance (%T)' : 'Absorbance (A)'
          } · ${reverseAxis ? '4000 → 400 cm⁻¹' : '400 → 4000 cm⁻¹'}`}
          xLabel="Wavenumber (cm⁻¹)"
          yLabel={displayMode === 'transmittance' ? 'Transmittance (%T)' : 'Absorbance (a.u.)'}
          series={plotSeries}
          height={420}
          reverseX={reverseAxis}
          defaultYDomain={defaultYDomain}
          shadedBands={activeShadedBands}
          highlightRange={{
            min: winMin,
            max: winMax,
            label: displayMode === 'absorbance' ? 'Integration Window' : 'Band Window',
          }}
          onRangeSelect={(lo, hi) => {
            setWinMin(Math.round(lo));
            setWinMax(Math.round(hi));
          }}
          rangeSelectLabel="Select Band Window"
          formatCrosshairX={(wn) => `ν̃ = ${Math.round(wn)} cm⁻¹`}
          annotations={
            bandAnalysis
              ? [
                  {
                    x: bandAnalysis.centerCm,
                    y: bandAnalysis.intensity,
                    label: `${bandAnalysis.centerCm.toFixed(0)} cm⁻¹`,
                    color: '#C81E1E',
                    placement: displayMode === 'transmittance' ? 'below' : 'above',
                  },
                ]
              : []
          }
          svgFilename={`phaselab_ftir_${primarySlot.label
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')}.svg`}
          csvExport={csvExport}
          testId="ftir-primary-plot"
        />
      </div>

      <AnalysisDock
        tabs={dockTabs}
        activeTabId={dockTab}
        onChangeTab={(id) => setDockTab(id as 'groups' | 'bands' | 'equations')}
        ariaLabel="FTIR secondary analysis views"
      />
    </ModuleWorkbench>
  );
};
