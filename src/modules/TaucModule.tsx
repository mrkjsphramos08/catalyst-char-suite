import React, { useMemo, useState } from 'react';
import { TAUC_PRESETS } from '../data/presets';
import {
  TAUC_TRANSITIONS,
  analyzeTaucPlot,
  type OpticalInputMode,
  type TaucTransitionType,
} from '../math/tauc';
import { formatNum } from '../math/regression';
import { ScientificPlot, type PlotSeries } from '../components/ScientificPlot';
import { DataUploader, type UploadedDataset } from '../components/DataUploader';
import { KpiStrip, type KpiItem } from '../components/KpiStrip';
import { EquationsDrawer } from '../components/EquationsDrawer';
import {
  DualWindowControl,
  InlineNotice,
  SegmentedControl,
  SidebarSection,
} from '../components/ControlPrimitives';

export const TaucModule: React.FC = () => {
  const initial = TAUC_PRESETS[0];

  const [presetId, setPresetId] = useState<string | null>(initial.id);
  const [uploaded, setUploaded] = useState<UploadedDataset | null>(null);
  const [inputMode, setInputMode] = useState<OpticalInputMode>(initial.inputMode);
  const [transition, setTransition] = useState<TaucTransitionType>(initial.defaultTransition);
  const [hvMin, setHvMin] = useState(initial.defaultWindowEv[0]);
  const [hvMax, setHvMax] = useState(initial.defaultWindowEv[1]);
  const [showRawSpectrum, setShowRawSpectrum] = useState(true);

  const activePreset = TAUC_PRESETS.find((p) => p.id === presetId) ?? null;
  const rawPoints = uploaded ? uploaded.points : activePreset?.points ?? initial.points;
  const activeName = uploaded
    ? uploaded.fileName.replace(/\.[^.]+$/, '')
    : activePreset?.name ?? initial.name;

  const analysis = useMemo(
    () => analyzeTaucPlot(rawPoints, inputMode, transition, hvMin, hvMax),
    [rawPoints, inputMode, transition, hvMin, hvMax]
  );

  const energyBounds = useMemo(() => {
    if (analysis.points.length < 2) return { min: 1.0, max: 5.5 };
    const hvs = analysis.points.map((p) => p.hv);
    return {
      min: Number(Math.floor(Math.min(...hvs) * 10) / 10),
      max: Number(Math.ceil(Math.max(...hvs) * 10) / 10),
    };
  }, [analysis.points]);

  const handleSelectPreset = (id: string) => {
    const p = TAUC_PRESETS.find((item) => item.id === id);
    if (!p) return;
    setPresetId(p.id);
    setUploaded(null);
    setInputMode(p.inputMode);
    setTransition(p.defaultTransition);
    setHvMin(p.defaultWindowEv[0]);
    setHvMax(p.defaultWindowEv[1]);
  };

  const handleUpload = (dataset: UploadedDataset) => {
    setUploaded(dataset);
    setPresetId(null);
    // Estimate sensible energy window from uploaded wavelengths
    const hvs = dataset.points
      .map((pt) => (pt.x > 0 ? 1239.84193 / pt.x : NaN))
      .filter((v) => Number.isFinite(v));
    if (hvs.length >= 4) {
      const lo = Math.min(...hvs);
      const hi = Math.max(...hvs);
      const span = hi - lo;
      setHvMin(Number((lo + span * 0.45).toFixed(2)));
      setHvMax(Number((lo + span * 0.72).toFixed(2)));
    }
  };

  const taucYAxisLabel = useMemo(() => {
    const base = inputMode === 'absorbance' ? 'A·hν' : 'F(R)·hν';
    const exp = TAUC_TRANSITIONS[transition].formulaLabel;
    return `(${base})^(${exp}) (a.u.)`;
  }, [inputMode, transition]);

  const taucPlotSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [
      {
        id: 'tauc-curve',
        label: 'Tauc Transform',
        points: analysis.points.map((p) => ({ x: p.hv, y: p.taucY })),
        color: '#1D4ED8',
        type: 'line',
        strokeWidth: 1.8,
      },
    ];

    if (analysis.valid && analysis.tangentLine.length === 2) {
      list.push({
        id: 'tauc-tangent',
        label: `Linear Tangent (Eg = ${analysis.bandGapEv!.toFixed(2)} eV)`,
        points: analysis.tangentLine,
        color: '#DC2626',
        type: 'line',
        strokeWidth: 1.85,
        dashed: true,
        includeInAutoScale: false,
      });
    }
    return list;
  }, [analysis]);

  const rawSpectrumSeries = useMemo<PlotSeries[]>(() => {
    const sortedRaw = [...rawPoints].sort((a, b) => a.x - b.x);
    return [
      {
        id: 'raw-uvvis',
        label:
          inputMode === 'absorbance'
            ? 'Absorbance (A)'
            : inputMode === 'reflectance-pct'
            ? 'Diffuse Reflectance (%R)'
            : 'Diffuse Reflectance (R)',
        points: sortedRaw,
        color: '#0F766E',
        type: 'line',
        strokeWidth: 1.65,
      },
    ];
  }, [rawPoints, inputMode]);

  const kpiItems: KpiItem[] = [
    {
      label: 'Optical Band Gap (Eg)',
      value: analysis.valid ? formatNum(analysis.bandGapEv, 2) : '—',
      unit: 'eV',
      detail: TAUC_TRANSITIONS[transition].shortLabel,
      tone: analysis.valid ? 'accent' : 'warn',
    },
    {
      label: 'Absorption Edge (λ_edge)',
      value: analysis.valid ? formatNum(analysis.edgeWavelengthNm, 1) : '—',
      unit: 'nm',
      detail: 'λ = 1239.84 / Eg',
    },
    {
      label: 'Linear Fit Slope (m)',
      value: analysis.slope !== null ? formatNum(analysis.slope, 3) : '—',
      unit: 'eV⁻¹',
      detail: `n = ${analysis.fitCount} pts`,
    },
    {
      label: 'Regression R²',
      value: analysis.rSquared !== null ? formatNum(analysis.rSquared, 4) : '—',
      detail: `[${hvMin.toFixed(2)}, ${hvMax.toFixed(2)}] eV`,
      tone:
        analysis.rSquared !== null && analysis.rSquared >= 0.99
          ? 'good'
          : analysis.rSquared !== null
          ? 'warn'
          : 'default',
    },
  ];

  const csvExport = useMemo(
    () => ({
      filename: `phaselab_tauc_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`,
      metadata: [
        ['Module', 'UV-Vis / DRS Tauc Band Gap'],
        ['Dataset', activeName],
        ['Input Mode', inputMode],
        ['Transition Type', TAUC_TRANSITIONS[transition].label],
        ['Fit Window (eV)', `${hvMin.toFixed(3)} - ${hvMax.toFixed(3)}`],
        ['Band Gap Eg (eV)', analysis.bandGapEv !== null ? analysis.bandGapEv.toFixed(4) : 'N/A'],
        ['Absorption Edge (nm)', analysis.edgeWavelengthNm !== null ? analysis.edgeWavelengthNm.toFixed(2) : 'N/A'],
        ['Slope', analysis.slope !== null ? analysis.slope.toFixed(5) : 'N/A'],
        ['R^2', analysis.rSquared !== null ? analysis.rSquared.toFixed(5) : 'N/A'],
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
    [activeName, inputMode, transition, hvMin, hvMax, analysis]
  );

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <aside className="w-full lg:w-[320px] shrink-0 bg-white border border-[#E2E4E9] rounded-md px-4 py-1 lg:max-h-[calc(100vh-88px)] lg:overflow-y-auto">
        <SidebarSection title="Optical Spectrum Dataset">
          <label className="block">
            <span className="block text-[11px] text-[#5A6070] mb-1">Built-in DRS Preset</span>
            <select
              aria-label="UV-Vis Preset"
              value={presetId ?? '__custom__'}
              onChange={(e) => {
                if (e.target.value !== '__custom__') handleSelectPreset(e.target.value);
              }}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E2E4E9] rounded text-[#111318] focus:outline-none focus:border-[#1D4ED8]"
            >
              {TAUC_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              {!presetId && <option value="__custom__">Uploaded: {activeName}</option>}
            </select>
          </label>

          <DataUploader
            label="Upload UV-Vis / DRS File"
            hint=".csv, .tsv, .xy, .txt (λ nm, %R or A)"
            onDataLoaded={handleUpload}
            activeDataset={uploaded}
            onClear={() => handleSelectPreset(TAUC_PRESETS[0].id)}
            compact
          />
        </SidebarSection>

        <SidebarSection title="Transform & Transition">
          <div>
            <span className="block text-[11px] text-[#5A6070] mb-1">Input Signal Mode</span>
            <SegmentedControl
              ariaLabel="Optical input signal mode"
              value={inputMode}
              onChange={setInputMode}
              options={[
                { value: 'reflectance-pct', label: 'DRS %R' },
                { value: 'reflectance-frac', label: 'DRS R (0–1)' },
                { value: 'absorbance', label: 'Absorbance' },
              ]}
            />
          </div>

          <label className="block">
            <span className="block text-[11px] text-[#5A6070] mb-1">Transition Exponent (n)</span>
            <select
              aria-label="Tauc transition exponent"
              value={transition}
              onChange={(e) => setTransition(e.target.value as TaucTransitionType)}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E2E4E9] rounded text-[#111318] focus:outline-none focus:border-[#1D4ED8]"
            >
              {(Object.keys(TAUC_TRANSITIONS) as TaucTransitionType[]).map((key) => (
                <option key={key} value={key}>
                  {TAUC_TRANSITIONS[key].label}
                </option>
              ))}
            </select>
          </label>
        </SidebarSection>

        <SidebarSection title="Linear Fit Window (hν)">
          {activePreset?.altWindows && (
            <div className="flex gap-1.5 pb-1">
              {activePreset.altWindows.map((win) => (
                <button
                  key={win.label}
                  type="button"
                  onClick={() => {
                    setHvMin(win.range[0]);
                    setHvMax(win.range[1]);
                  }}
                  className="flex-1 px-2 py-1 text-[11px] font-medium bg-[#F7F7F5] hover:bg-[#1D4ED8]/10 hover:text-[#1D4ED8] text-[#111318] border border-[#E2E4E9] rounded transition-colors"
                >
                  {win.label}
                </button>
              ))}
            </div>
          )}

          <DualWindowControl
            idPrefix="tauc-hv"
            minLabel="hν Min"
            maxLabel="hν Max"
            minVal={hvMin}
            maxVal={hvMax}
            boundMin={energyBounds.min}
            boundMax={energyBounds.max}
            step={0.02}
            unit="eV"
            decimals={2}
            onChange={(lo, hi) => {
              setHvMin(lo);
              setHvMax(hi);
            }}
          />
        </SidebarSection>

        <SidebarSection title="Display Options">
          <label className="flex items-center justify-between gap-2 text-xs text-[#111318] cursor-pointer">
            <span>Show Raw Spectrum Panel</span>
            <input
              type="checkbox"
              checked={showRawSpectrum}
              onChange={(e) => setShowRawSpectrum(e.target.checked)}
              className="accent-[#1D4ED8] w-3.5 h-3.5"
            />
          </label>
        </SidebarSection>
      </aside>

      <div className="flex-1 min-w-0 space-y-4 w-full">
        <KpiStrip items={kpiItems} />

        {!analysis.valid && analysis.error && (
          <InlineNotice tone="error" title="Tauc Fit" message={analysis.error} />
        )}
        {analysis.skippedPoints > 0 && (
          <InlineNotice
            tone="info"
            title="Filtered Points"
            message={`Skipped ${analysis.skippedPoints} out-of-domain points (λ ≤ 0 or R ≤ 0).`}
          />
        )}

        <ScientificPlot
          title="Tauc Band Gap Analysis"
          subtitle={`${activeName} · ${TAUC_TRANSITIONS[transition].label}`}
          xLabel="Photon Energy hν (eV)"
          yLabel={taucYAxisLabel}
          series={taucPlotSeries}
          height={375}
          defaultYDomain={(() => {
            const maxTauc = Math.max(
              0.5,
              ...analysis.points.map((p) => (Number.isFinite(p.taucY) ? p.taucY : 0))
            );
            return [-maxTauc * 0.1, maxTauc * 1.12];
          })()}
          highlightRange={
            hvMax > hvMin
              ? { min: hvMin, max: hvMax, label: 'Linear Regression Window' }
              : undefined
          }
          guideLines={[{ axis: 'y', value: 0, color: '#94A3B8', dashed: false }]}
          annotations={
            analysis.valid && analysis.bandGapEv !== null
              ? [
                  {
                    x: analysis.bandGapEv,
                    y: 0,
                    label: `Eg = ${analysis.bandGapEv.toFixed(2)} eV`,
                    color: '#DC2626',
                    placement: 'below-right',
                  },
                ]
              : []
          }
          svgFilename={`phaselab_tauc_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.svg`}
          csvExport={csvExport}
          testId="tauc-primary-plot"
        />

        {showRawSpectrum && (
          <ScientificPlot
            title="Raw Optical Spectrum"
            subtitle={
              inputMode === 'absorbance'
                ? 'Absorbance vs. Wavelength'
                : 'Diffuse Reflectance vs. Wavelength'
            }
            xLabel="Wavelength λ (nm)"
            yLabel={
              inputMode === 'absorbance'
                ? 'Absorbance A (a.u.)'
                : inputMode === 'reflectance-pct'
                ? 'Diffuse Reflectance (%R)'
                : 'Diffuse Reflectance (R)'
            }
            series={rawSpectrumSeries}
            height={250}
            guideLines={
              analysis.valid && analysis.edgeWavelengthNm !== null
                ? [
                    {
                      axis: 'x',
                      value: analysis.edgeWavelengthNm,
                      label: `λ_edge = ${analysis.edgeWavelengthNm.toFixed(0)} nm`,
                      color: '#DC2626',
                    },
                  ]
                : []
            }
            svgFilename={`phaselab_uvvis_raw_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.svg`}
            testId="tauc-raw-plot"
          />
        )}

        <EquationsDrawer
          moduleTitle="UV-Vis / DRS Tauc Analysis"
          equations={[
            {
              name: 'Photon Energy Conversion',
              formula: 'hν (eV) = h·c / λ = 1239.84193 / λ (nm)',
              notes: 'Converts incident wavelength in nanometers directly into electron-volts using CODATA h·c.',
            },
            {
              name: 'Kubelka-Munk Remission Function',
              formula: 'F(R∞) = (1 − R∞)² / (2 · R∞)',
              notes: 'Transforms fractional diffuse reflectance R∞ (or %R / 100) into a quantity proportional to the absorption coefficient α.',
            },
            {
              name: 'Tauc Relation',
              formula: '(F(R) · hν)^n = B · (hν − Eg)',
              notes: 'n = 2 (direct allowed), n = 1/2 (indirect allowed), n = 2/3 (direct forbidden), n = 1/3 (indirect forbidden).',
            },
            {
              name: 'Linear Extrapolation to y = 0',
              formula: 'y = m · (hν) + b   ⇒   Eg = −b / m',
              notes: 'Optical band gap Eg is the x-axis intercept of the OLS tangent fitted across the steep linear absorption onset.',
            },
          ]}
          assumptions={[
            'Kubelka-Munk assumes an optically thick, diffusely scattering powder layer with wavelength-independent scattering coefficient S.',
            'Sub-gap Urbach tails and high-energy detector saturation should be excluded from the linear fit window.',
            'For dual-gap oxides (such as spinel Co₃O₄), fit each distinct linear absorption edge independently.',
          ]}
        />
      </div>
    </div>
  );
};
