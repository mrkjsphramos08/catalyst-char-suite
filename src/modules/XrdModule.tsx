import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { XRD_PRESETS } from '../data/presets';
import {
  RADIATION_WAVELENGTHS,
  analyzePeakWindow,
  computeDSpacing,
  computeWilliamsonHall,
  convertPatternWavelength,
  convertTwoThetaWavelength,
  createWhPeakEntry,
  normalizePattern,
  subtractPiecewiseLinearBaseline,
  type BaselineMode,
  type BroadeningCorrectionMode,
  type PeakProfileModel,
  type RadiationSource,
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

  // Radiation & wavelength conversion
  const [sourceRad, setSourceRad] = useState<RadiationSource>('Cu');
  const [convertWavelength, setConvertWavelength] = useState(false);
  const [targetRad, setTargetRad] = useState<RadiationSource>('Co');

  // Display / preprocessing controls
  const [baselineMode, setBaselineMode] = useState<BaselineMode>('none');
  const [normalize, setNormalize] = useState(false);
  const [verticalOffset, setVerticalOffset] = useState(0);
  const [showRefSticks, setShowRefSticks] = useState(true);

  // Peak analysis window & Scherrer parameters
  const [peakMin, setPeakMin] = useState(initialPreset.defaultPeakWindow[0]);
  const [peakMax, setPeakMax] = useState(initialPreset.defaultPeakWindow[1]);
  const [profileModel, setProfileModel] = useState<PeakProfileModel>('pseudo-voigt');
  const [eta, setEta] = useState(0.5);
  const [betaInst, setBetaInst] = useState(0.08);
  const [corrMode, setCorrMode] = useState<BroadeningCorrectionMode>('gaussian');
  const [shapeFactorK, setShapeFactorK] = useState(0.9);

  // Williamson-Hall accumulated peaks
  const [whPeaks, setWhPeaks] = useState<WhPeakEntry[]>([]);

  // Loaded COD / local CIF reference stick overlays (max 3)
  const [loadedRefPhases, setLoadedRefPhases] = useState<LoadedReferencePhase[]>([]);

  const activeLambda = convertWavelength
    ? RADIATION_WAVELENGTHS[targetRad].lambdaAngstrom
    : RADIATION_WAVELENGTHS[sourceRad].lambdaAngstrom;
  const sourceLambda = RADIATION_WAVELENGTHS[sourceRad].lambdaAngstrom;

  const activeRadLabel = convertWavelength
    ? RADIATION_WAVELENGTHS[targetRad].symbol
    : RADIATION_WAVELENGTHS[sourceRad].symbol;

  const primarySlot = datasets[0];
  const primaryPreset = XRD_PRESETS.find((p) => p.id === primarySlot.presetId) ?? null;

  // Preprocess all datasets (wavelength conversion, baseline subtraction, normalization)
  const processedSlots = useMemo(() => {
    const rawProcessed = datasets.map((slot) => {
      let pts = slot.points;
      if (convertWavelength && sourceRad !== targetRad) {
        pts = convertPatternWavelength(pts, sourceLambda, activeLambda);
      }
      if (baselineMode === 'piecewise-linear') {
        pts = subtractPiecewiseLinearBaseline(pts);
      }
      if (normalize) {
        pts = normalizePattern(pts);
      }
      return { slot, pts };
    });

    // Compute waterfall vertical step scale based on primary dataset span
    const primaryYs = rawProcessed[0]?.pts.map((p) => p.y) ?? [0, 1];
    const spanY = Math.max(
      1e-6,
      Math.max(...primaryYs) - Math.min(...primaryYs)
    );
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

  // Run peak analysis on primary pattern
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

  // Williamson-Hall analysis
  const whResult = useMemo(
    () => computeWilliamsonHall(whPeaks, activeLambda, shapeFactorK),
    [whPeaks, activeLambda, shapeFactorK]
  );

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
  const codStickSeriesList = useMemo<PlotSeries[]>(() => {
    const out: PlotSeries[] = [];
    for (const phase of loadedRefPhases) {
      if (!phase.visible) continue;
      const projected = projectSticksToWavelength(
        phase.peaks,
        activeLambda,
        Math.max(1, dataBounds.minX),
        Math.min(175, dataBounds.maxX)
      );
      if (projected.length === 0) continue;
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
  }, [loadedRefPhases, activeLambda, dataBounds]);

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

    if (peakAnalysis.valid && peakAnalysis.fittedCurve.length > 0) {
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
    peakAnalysis,
    profileModel,
    eta,
    refStickSeries,
    codStickSeriesList,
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
    // Match nearest reference (hkl) if close
    let label = `Peak ${whPeaks.length + 1}`;
    if (primaryPreset) {
      const cuLambda = RADIATION_WAVELENGTHS.Cu.lambdaAngstrom;
      let bestHkl: string | null = null;
      let bestDiff = 0.65;
      for (const st of primaryPreset.referenceSticks) {
        const pos = convertTwoThetaWavelength(st.twoThetaCu, cuLambda, activeLambda);
        if (pos !== null) {
          const diff = Math.abs(pos - peakAnalysis.twoTheta0);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestHkl = st.hkl;
          }
        }
      }
      if (bestHkl) label = bestHkl;
    }

    const entry = createWhPeakEntry(`wh-${Date.now()}`, label, peakAnalysis);
    if (!entry) return;
    setWhPeaks((prev) => [...prev, entry]);
  };

  const kpiItems: KpiItem[] = [
    {
      label: 'Peak Center (2θ₀)',
      value: peakAnalysis.valid ? formatNum(peakAnalysis.twoTheta0, 2) : '—',
      unit: '°',
      detail: peakAnalysis.valid ? `Fit R² = ${formatNum(peakAnalysis.fitRSquared, 4)}` : undefined,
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
  ];

  const csvExport = useMemo(
    () => ({
      filename: `phaselab_xrd_${primarySlot.label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`,
      metadata: [
        ['Module', 'XRD Powder Diffraction'],
        ['Primary Pattern', primarySlot.label],
        ['Active Wavelength', `${activeRadLabel}`],
        ['Baseline Subtraction', baselineMode],
        ['Normalized (0-1)', normalize ? 'Yes' : 'No'],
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
      baselineMode,
      normalize,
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
          activeLambda={activeLambda}
          activeRadLabel={activeRadLabel}
          onAddPhase={handleAddCodPhase}
          onTogglePhaseVisible={handleToggleCodPhase}
          onUpdatePhaseScale={handleUpdateCodPhaseScale}
          onRemovePhase={handleRemoveCodPhase}
        />

        <SidebarSection
          title={`Multi-Pattern Comparison (${datasets.length}/3)`}
        >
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

        <SidebarSection title="Radiation & Baseline">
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
          </div>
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
        </SidebarSection>
      </aside>

      {/* Fluid Main Canvas */}
      <div className="flex-1 min-w-0 space-y-4 w-full">
        <KpiStrip items={kpiItems} />

        {!peakAnalysis.valid && peakAnalysis.error && (
          <InlineNotice tone="error" title="Peak Window" message={peakAnalysis.error} />
        )}
        {peakAnalysis.valid && peakAnalysis.warning && (
          <InlineNotice tone="warning" title="Resolution Limit" message={peakAnalysis.warning} />
        )}

        <ScientificPlot
          title="Powder X-Ray Diffraction Pattern"
          subtitle={`${primarySlot.label} · ${activeRadLabel}`}
          xLabel={`2θ (degrees, ${activeRadLabel.split(' ')[0]} Kα)`}
          yLabel={normalize ? 'Normalized Intensity (a.u.)' : 'Intensity (counts)'}
          series={plotSeries}
          height={435}
          highlightRange={
            peakMax > peakMin
              ? { min: peakMin, max: peakMax, label: 'Peak Fit Window' }
              : undefined
          }
          annotations={
            peakAnalysis.valid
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

        {/* Williamson-Hall Table & Mini-Plot */}
        <section
          className="bg-white border border-[#E2E4E9] rounded-md overflow-hidden"
          data-testid="xrd-wh-section"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#E2E4E9] bg-[#FCFCFB]">
            <div>
              <h2 className="text-sm font-semibold text-[#111318]">
                Williamson-Hall Analysis
              </h2>
              <p className="text-xs text-[#5A6070]">
                Separate crystallite size and lattice microstrain across 2+ indexed reflections
              </p>
            </div>
            <div className="flex items-center gap-2">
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
                  Clear Table ({whPeaks.length})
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
                    Position the Peak Fit Window over a reflection and click &ldquo;Add Fitted Peak to W-H Table&rdquo;.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#E2E4E9] text-[11px] text-[#5A6070]">
                        <th className="py-1.5 pr-3 font-medium">Peak</th>
                        <th className="py-1.5 px-2 font-medium text-right">2θ₀ (°)</th>
                        <th className="py-1.5 px-2 font-medium text-right">d (Å)</th>
                        <th className="py-1.5 px-2 font-medium text-right">β_obs (°)</th>
                        <th className="py-1.5 px-2 font-medium text-right">β_corr (°)</th>
                        <th className="py-1.5 px-2 font-medium text-right">D (nm)</th>
                        <th className="py-1.5 pl-2 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E4E9] font-mono text-xs tabular-nums">
                      {whPeaks.map((pk) => (
                        <tr key={pk.id} className="hover:bg-[#F7F7F5]">
                          <td className="py-1.5 pr-3 font-sans font-medium text-[#111318]">
                            {pk.label}
                          </td>
                          <td className="py-1.5 px-2 text-right">{pk.twoTheta0.toFixed(2)}</td>
                          <td className="py-1.5 px-2 text-right">{pk.dSpacing.toFixed(4)}</td>
                          <td className="py-1.5 px-2 text-right">{pk.fwhmObs.toFixed(3)}</td>
                          <td className="py-1.5 px-2 text-right">{pk.fwhmCorr.toFixed(3)}</td>
                          <td className="py-1.5 px-2 text-right text-[#1D4ED8] font-medium">
                            {pk.scherrerSizeNm.toFixed(1)}
                          </td>
                          <td className="py-1.5 pl-2 text-right">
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
                    headers: ['peak', 'two_theta_deg', '4_sin_theta', 'beta_cos_theta_rad', 'scherrer_D_nm'],
                    rows: whPeaks.map((p) => [
                      p.label,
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

        <EquationsDrawer
          moduleTitle="XRD Powder Diffraction & CIF Simulation"
          equations={[
            {
              name: "Bragg's Law & Wavelength Conversion",
              formula: 'n·λ = 2·d·sin(θ)  ⇒  2θ₂ = 2·arcsin((λ₂ / λ₁)·sin(θ₁))',
              notes: 'Interplanar d-spacing (Å) is invariant to X-ray source wavelength (Cu Kα = 1.5406 Å, Co Kα = 1.78897 Å, Mo Kα = 0.71073 Å).',
            },
            {
              name: 'Triclinic Inverse Metric Tensor (All 7 Crystal Systems)',
              formula: '1/d²(hkl) = (S₁₁h² + S₂₂k² + S₃₃l² + 2S₁₂hk + 2S₂₃kl + 2S₁₃hl) / V²',
              notes: 'Exact general reciprocal metric tensor computed from CIF unit cell (a, b, c, α, β, γ) and volume V.',
            },
            {
              name: 'Structure Factor & Exponential Atomic Form Factor',
              formula: 'F(hkl) = Σ_j occ_j · f_j(s) · exp(2πi(hx_j + ky_j + lz_j)),  f_j(s) = Z_j · exp(−2.5·s²)',
              notes: `Uses exact atomic numbers Z (H through U) with exponential form-factor decay B_eff = ${FORM_FACTOR_B_EFF.toFixed(1)} Å² where s = sin(θ)/λ (Å⁻¹).`,
            },
            {
              name: 'Unpolarized Lorentz-Polarization & Stick Intensity',
              formula: 'I(hkl) = |F(hkl)|² · (1 + cos²(2θ)) / (sin²(θ) · cos(θ))',
              notes: 'Reflections within 0.02° 2θ are summed; sticks below 0.5% relative intensity are discarded and stored as wavelength-independent {d, I, hkl}.',
            },
            {
              name: 'Scherrer Crystallite Size & Broadening Correction',
              formula: 'D (nm) = (K · λ_nm) / (β_rad · cos(θ_rad)),   β_corr = √(β_obs² − β_inst²) or β_obs − β_inst',
              notes: 'K is the dimensionless shape factor (typically 0.89–0.90) and β_rad is the instrument-corrected FWHM in radians.',
            },
            {
              name: 'Williamson-Hall Uniform Deformation Model',
              formula: 'β_rad · cos(θ) = (K · λ_nm / D_WH) + 4·ε·sin(θ)',
              notes: 'OLS slope yields lattice microstrain ε; y-intercept yields strain-corrected crystallite size D_WH = K·λ_nm / intercept.',
            },
          ]}
          assumptions={[
            'CIF powder XRD stick simulation uses an exponential atomic scattering factor approximation f_j(s) = Z_j·exp(−2.5·s²) for elements H (Z=1) through U (Z=92), neglecting anomalous dispersion and anisotropic Debye-Waller thermal displacement.',
            'Symmetry expansion evaluates affine CIF expressions without eval(), wraps fractional coordinates into [0, 1), and deduplicates overlapping sites of the same element within 1e-3.',
            'Scherrer analysis assumes negligible lattice microstrain; Pseudo-Voigt profile is parameterized as pV(x) = η·L(x) + (1 − η)·G(x).',
          ]}
        />
      </div>
    </div>
  );
};
