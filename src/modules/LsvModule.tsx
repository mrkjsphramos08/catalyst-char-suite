import React, { useMemo, useState } from 'react';
import { LSV_PRESETS } from '../data/presets';
import {
  REFERENCE_ELECTRODES,
  analyzeLsvData,
  type PotentialScaleMode,
  type ReferenceElectrodeKey,
} from '../math/lsv';
import { formatNum } from '../math/regression';
import { ScientificPlot, type PlotSeries } from '../components/ScientificPlot';
import { DataUploader, type UploadedDataset } from '../components/DataUploader';
import { KpiStrip, type KpiItem } from '../components/KpiStrip';
import { EquationsDrawer } from '../components/EquationsDrawer';
import {
  DualWindowControl,
  InlineNotice,
  NumericSlider,
  SegmentedControl,
  SidebarSection,
} from '../components/ControlPrimitives';

export const LsvModule: React.FC = () => {
  const initial = LSV_PRESETS[0];

  const [presetId, setPresetId] = useState<string | null>(initial.id);
  const [uploaded, setUploaded] = useState<UploadedDataset | null>(null);

  const [scaleMode, setScaleMode] = useState<PotentialScaleMode>('rhe');
  const [refKey, setRefKey] = useState<ReferenceElectrodeKey>(initial.referenceElectrode);
  const [eRefV, setERefV] = useState(initial.eRefV);
  const [pH, setPH] = useState(initial.pH);
  const [ruOhm, setRuOhm] = useState(initial.ruOhm);
  const [areaCm2, setAreaCm2] = useState(initial.areaCm2);
  const [irCompPct, setIrCompPct] = useState(100);
  const [eEqV, setEEqV] = useState(initial.eEqV);
  const [tafelMin, setTafelMin] = useState(initial.defaultTafelWindow[0]);
  const [tafelMax, setTafelMax] = useState(initial.defaultTafelWindow[1]);

  const activePreset = LSV_PRESETS.find((p) => p.id === presetId) ?? null;
  const rawPoints = uploaded ? uploaded.points : activePreset?.points ?? initial.points;
  const activeName = uploaded
    ? uploaded.fileName.replace(/\.[^.]+$/, '')
    : activePreset?.name ?? initial.name;

  const analysis = useMemo(
    () =>
      analyzeLsvData(rawPoints, {
        scaleMode,
        eRefV,
        pH,
        ruOhm,
        areaCm2,
        irCompPct,
        eEqV,
        tafelLogJMin: tafelMin,
        tafelLogJMax: tafelMax,
      }),
    [
      rawPoints,
      scaleMode,
      eRefV,
      pH,
      ruOhm,
      areaCm2,
      irCompPct,
      eEqV,
      tafelMin,
      tafelMax,
    ]
  );

  const handleSelectPreset = (id: string) => {
    const p = LSV_PRESETS.find((item) => item.id === id);
    if (!p) return;
    setPresetId(p.id);
    setUploaded(null);
    setScaleMode('rhe');
    setRefKey(p.referenceElectrode);
    setERefV(p.eRefV);
    setPH(p.pH);
    setRuOhm(p.ruOhm);
    setAreaCm2(p.areaCm2);
    setEEqV(p.eEqV);
    setIrCompPct(100);
    setTafelMin(p.defaultTafelWindow[0]);
    setTafelMax(p.defaultTafelWindow[1]);
  };

  const handleRefSelect = (key: ReferenceElectrodeKey) => {
    setRefKey(key);
    if (key !== 'Custom') {
      setERefV(REFERENCE_ELECTRODES[key].potentialV);
    }
  };

  const tafelBounds = useMemo(() => {
    if (analysis.tafelPoints.length < 2) return { min: -1.5, max: 2.5 };
    const xs = analysis.tafelPoints.map((p) => p.x);
    return {
      min: Number(Math.floor(Math.min(...xs) * 10) / 10),
      max: Number(Math.ceil(Math.max(...xs) * 10) / 10),
    };
  }, [analysis.tafelPoints]);

  const lsvSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [
      {
        id: 'lsv-uncomp',
        label: 'Uncompensated (0% iR)',
        points: analysis.uncompensatedCurve,
        color: '#64748B',
        type: 'line',
        strokeWidth: 1.4,
        dashed: true,
        opacity: 0.72,
      },
      {
        id: 'lsv-comp',
        label: `iR-Compensated (${irCompPct}%)`,
        points: analysis.compensatedCurve,
        color: '#1D4ED8',
        type: 'line',
        strokeWidth: 2,
      },
    ];
    return list;
  }, [analysis, irCompPct]);

  const tafelSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [
      {
        id: 'tafel-data',
        label: 'Tafel Curve',
        points: analysis.tafelPoints,
        color: '#1D4ED8',
        type: 'line',
        strokeWidth: 1.8,
      },
    ];
    if (analysis.tafelFitLine.length === 2) {
      list.push({
        id: 'tafel-fit',
        label: `OLS Fit (${formatNum(analysis.tafelSlopeMvDec, 1)} mV/dec)`,
        points: analysis.tafelFitLine,
        color: '#DC2626',
        type: 'line',
        strokeWidth: 2,
        dashed: true,
      });
    }
    return list;
  }, [analysis]);

  const formatJ0 = (j0: number | null) => {
    if (j0 === null || !Number.isFinite(j0)) return '—';
    if (j0 < 0.001) return j0.toExponential(2);
    return j0.toFixed(4);
  };

  const kpiItems: KpiItem[] = [
    {
      label: 'Overpotential η₁₀',
      value: analysis.eta10Mv !== null ? formatNum(analysis.eta10Mv, 1) : '—',
      unit: 'mV',
      detail: 'at |j| = 10 mA/cm²',
      tone: 'accent',
    },
    {
      label: 'Overpotential η₅₀',
      value: analysis.eta50Mv !== null ? formatNum(analysis.eta50Mv, 1) : '—',
      unit: 'mV',
      detail: 'at |j| = 50 mA/cm²',
    },
    {
      label: 'Tafel Slope (b)',
      value:
        analysis.tafelSlopeMvDec !== null
          ? formatNum(analysis.tafelSlopeMvDec, 1)
          : '—',
      unit: 'mV/dec',
      detail: `n = ${analysis.tafelFitCount} pts`,
      tone: 'good',
    },
    {
      label: 'Exchange Current (j₀)',
      value: formatJ0(analysis.exchangeCurrentJ0MaCm2),
      unit: 'mA/cm²',
      detail: 'Extrapolated at η = 0',
    },
    {
      label: 'Tafel R²',
      value:
        analysis.tafelRSquared !== null ? formatNum(analysis.tafelRSquared, 4) : '—',
      detail: `iR Comp = ${irCompPct}%`,
      tone:
        analysis.tafelRSquared !== null && analysis.tafelRSquared >= 0.99
          ? 'good'
          : 'warn',
    },
  ];

  const csvExport = useMemo(
    () => ({
      filename: `phaselab_lsv_tafel_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`,
      metadata: [
        ['Module', 'LSV & Tafel Electrocatalysis'],
        ['Dataset', activeName],
        ['Potential Scale', scaleMode === 'rhe' ? `RHE (E_ref=${eRefV} V, pH=${pH})` : 'Raw (vs. Reference)'],
        ['Uncompensated Resistance Ru (Ohm)', ruOhm.toFixed(2)],
        ['Electrode Area (cm^2)', areaCm2.toFixed(4)],
        ['iR Compensation (%)', String(irCompPct)],
        ['Equilibrium Potential E_eq (V)', eEqV.toFixed(3)],
        ['eta_10 (mV)', analysis.eta10Mv !== null ? analysis.eta10Mv.toFixed(2) : 'N/A'],
        ['eta_50 (mV)', analysis.eta50Mv !== null ? analysis.eta50Mv.toFixed(2) : 'N/A'],
        ['Tafel Slope (mV/dec)', analysis.tafelSlopeMvDec !== null ? analysis.tafelSlopeMvDec.toFixed(2) : 'N/A'],
        ['Exchange Current j0 (mA/cm^2)', formatJ0(analysis.exchangeCurrentJ0MaCm2)],
        ['Tafel R^2', analysis.tafelRSquared !== null ? analysis.tafelRSquared.toFixed(5) : 'N/A'],
      ] as Array<[string, string]>,
      headers: ['e_raw_v', 'e_rhe_v', 'e_corr_v', 'j_ma_cm2', 'eta_mv', 'log10_abs_j'],
      rows: analysis.processed.map((p) => [
        p.eRawV.toFixed(5),
        p.eRheV.toFixed(5),
        p.eCorrV.toFixed(5),
        p.jMaCm2.toFixed(4),
        p.etaMv.toFixed(2),
        p.log10AbsJ !== null ? p.log10AbsJ.toFixed(5) : '',
      ]),
    }),
    [
      activeName,
      scaleMode,
      eRefV,
      pH,
      ruOhm,
      areaCm2,
      irCompPct,
      eEqV,
      analysis,
    ]
  );

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <aside className="w-full lg:w-[320px] shrink-0 bg-white border border-[#E2E4E9] rounded-md px-4 py-1 lg:max-h-[calc(100vh-88px)] lg:overflow-y-auto">
        <SidebarSection title="Polarization Dataset">
          <label className="block">
            <span className="block text-[11px] text-[#5A6070] mb-1">Built-in OER Preset (1 M KOH)</span>
            <select
              aria-label="LSV Catalyst Preset"
              title={activeName}
              value={presetId ?? '__custom__'}
              onChange={(e) => {
                if (e.target.value !== '__custom__') handleSelectPreset(e.target.value);
              }}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E2E4E9] rounded text-[#111318] focus:outline-none focus:border-[#1D4ED8]"
            >
              {LSV_PRESETS.map((p) => (
                <option key={p.id} value={p.id} title={p.name}>
                  {p.name}
                </option>
              ))}
              {!presetId && <option value="__custom__">Uploaded: {activeName}</option>}
            </select>
          </label>

          <DataUploader
            label="Upload LSV Curve"
            hint=".csv, .tsv, .xy, .txt (E, j)"
            onDataLoaded={(ds) => {
              setUploaded(ds);
              setPresetId(null);
            }}
            activeDataset={uploaded}
            onClear={() => handleSelectPreset(LSV_PRESETS[0].id)}
            compact
          />
        </SidebarSection>

        <SidebarSection title="Potential Scale (RHE Conversion)">
          <SegmentedControl
            ariaLabel="Potential scale mode"
            value={scaleMode}
            onChange={setScaleMode}
            options={[
              { value: 'raw', label: 'Raw (vs. Ref)' },
              { value: 'rhe', label: 'Convert to RHE' },
            ]}
          />

          {scaleMode === 'rhe' && (
            <div className="space-y-2 pt-1">
              <label className="block">
                <span className="block text-[11px] text-[#5A6070] mb-1">Reference Electrode</span>
                <select
                  aria-label="Reference electrode preset"
                  value={refKey}
                  onChange={(e) => handleRefSelect(e.target.value as ReferenceElectrodeKey)}
                  className="w-full px-2 py-1.5 text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
                >
                  {(Object.keys(REFERENCE_ELECTRODES) as ReferenceElectrodeKey[]).map((k) => (
                    <option key={k} value={k}>
                      {REFERENCE_ELECTRODES[k].label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="block text-[11px] text-[#5A6070] mb-0.5">E_ref (V)</span>
                  <input
                    type="number"
                    step="0.001"
                    value={eRefV}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        setERefV(v);
                        setRefKey('Custom');
                      }
                    }}
                    className="w-full px-2 py-1 font-mono text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
                  />
                </label>
                <label className="block">
                  <span className="block text-[11px] text-[#5A6070] mb-0.5">Electrolyte pH</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="14.5"
                    value={pH}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) setPH(v);
                    }}
                    className="w-full px-2 py-1 font-mono text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
                  />
                </label>
              </div>
            </div>
          )}
        </SidebarSection>

        <SidebarSection title="iR Compensation & Equilibrium">
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="block text-[11px] text-[#5A6070] mb-0.5">R_u (Ω)</span>
              <input
                type="number"
                step="0.1"
                min="0"
                value={ruOhm}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 0) setRuOhm(v);
                }}
                className="w-full px-2 py-1 font-mono text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#5A6070] mb-0.5">Area A (cm²)</span>
              <input
                type="number"
                step="0.001"
                min="0.001"
                value={areaCm2}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v > 0) setAreaCm2(v);
                }}
                className="w-full px-2 py-1 font-mono text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
              />
            </label>
          </div>

          <NumericSlider
            id="lsv-ir-comp"
            label="iR Compensation"
            value={irCompPct}
            min={0}
            max={100}
            step={5}
            unit="%"
            decimals={0}
            onChange={setIrCompPct}
          />

          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="lsv-eeq" className="text-xs text-[#5A6070]">
                Equilibrium E_eq (V)
              </label>
              <input
                id="lsv-eeq"
                type="number"
                step="0.001"
                value={eEqV}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) setEEqV(v);
                }}
                className="w-20 px-2 py-0.5 text-right font-mono text-xs bg-white border border-[#E2E4E9] rounded text-[#111318]"
              />
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setEEqV(1.229)}
                className={`flex-1 py-1 text-[11px] font-medium rounded border transition-colors ${
                  Math.abs(eEqV - 1.229) < 0.005
                    ? 'bg-[#1D4ED8]/10 text-[#1D4ED8] border-[#1D4ED8]/30'
                    : 'bg-[#F7F7F5] text-[#5A6070] border-[#E2E4E9] hover:text-[#111318]'
                }`}
              >
                OER (1.229 V)
              </button>
              <button
                type="button"
                onClick={() => setEEqV(0.0)}
                className={`flex-1 py-1 text-[11px] font-medium rounded border transition-colors ${
                  Math.abs(eEqV) < 0.005
                    ? 'bg-[#1D4ED8]/10 text-[#1D4ED8] border-[#1D4ED8]/30'
                    : 'bg-[#F7F7F5] text-[#5A6070] border-[#E2E4E9] hover:text-[#111318]'
                }`}
              >
                HER (0.000 V)
              </button>
            </div>
          </div>
        </SidebarSection>

        <SidebarSection title="Tafel Linear Window">
          <DualWindowControl
            idPrefix="tafel-logj"
            minLabel="log₁₀(|j|) Min"
            maxLabel="log₁₀(|j|) Max"
            minVal={tafelMin}
            maxVal={tafelMax}
            boundMin={tafelBounds.min}
            boundMax={tafelBounds.max}
            step={0.05}
            decimals={2}
            onChange={(lo, hi) => {
              setTafelMin(lo);
              setTafelMax(hi);
            }}
          />
        </SidebarSection>
      </aside>

      <div className="flex-1 min-w-0 space-y-4 w-full">
        <KpiStrip items={kpiItems} />

        {!analysis.valid && analysis.error && (
          <InlineNotice tone="error" title="LSV Data" message={analysis.error} />
        )}
        {analysis.tafelError && (
          <InlineNotice tone="warning" title="Tafel Window" message={analysis.tafelError} />
        )}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <ScientificPlot
            title="LSV Polarization Curve"
            subtitle={activePreset ? activePreset.electrolyte : activeName}
            xLabel={scaleMode === 'rhe' ? 'Potential E (V vs. RHE)' : 'Potential E (V vs. Ref.)'}
            yLabel="Current Density j (mA cm⁻²)"
            series={lsvSeries}
            height={365}
            guideLines={[
              { axis: 'y', value: 10, label: '10 mA/cm²', color: '#0F766E' },
              { axis: 'y', value: 50, label: '50 mA/cm²', color: '#B45309' },
            ]}
            svgFilename={`phaselab_lsv_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.svg`}
            csvExport={csvExport}
            testId="lsv-polarization-plot"
          />

          <ScientificPlot
            title="Tafel Kinetic Analysis"
            subtitle={
              analysis.tafelSlopeMvDec !== null
                ? `b = ${analysis.tafelSlopeMvDec.toFixed(1)} mV/dec · R² = ${formatNum(
                    analysis.tafelRSquared,
                    4
                  )}`
                : 'Select kinetic log₁₀(|j|) window'
            }
            xLabel="log₁₀(|j| / mA cm⁻²)"
            yLabel="Overpotential η (mV)"
            series={tafelSeries}
            height={365}
            highlightRange={
              tafelMax > tafelMin
                ? { min: tafelMin, max: tafelMax, label: 'Tafel Fit Window' }
                : undefined
            }
            svgFilename={`phaselab_tafel_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.svg`}
            csvExport={csvExport}
            testId="lsv-tafel-plot"
          />
        </div>

        <EquationsDrawer
          moduleTitle="LSV & Tafel Electrocatalysis"
          equations={[
            {
              name: 'Nernstian RHE Scale Conversion (25 °C)',
              formula: 'E_RHE = E_meas + E_ref + 0.0591 · pH',
              notes: 'Standard reference potentials at 25 °C: Ag/AgCl (sat. KCl) = 0.197 V, Hg/HgO (1 M KOH) = 0.098 V, SCE = 0.241 V.',
            },
            {
              name: 'Ohmic Drop (iR) Compensation',
              formula: 'E_corr = E_RHE − (pct / 100) · I · R_u    where I (A) = j (mA/cm²) · A (cm²) / 1000',
              notes: 'Corrects uncompensated solution resistance R_u (typically measured via high-frequency EIS).',
            },
            {
              name: 'Overpotential',
              formula: 'η (mV) = |E_corr − E_eq| × 1000',
              notes: 'Thermodynamic equilibrium potential E_eq = 1.229 V vs. RHE for OER and 0.000 V vs. RHE for HER.',
            },
            {
              name: 'Tafel Equation',
              formula: 'η = a + b · log₁₀(|j|)   ⇒   j₀ = 10^(−a / b)',
              notes: 'Slope b (mV/dec) diagnoses rate-determining electron-transfer kinetics; intercept yields exchange current density j₀.',
            },
          ]}
          assumptions={[
            'Tafel regression is valid strictly in the activation-controlled kinetic region (typically 1–20 mA/cm²), free of capacitive double-layer background and high-current mass-transport limitation.',
            'Overpotentials η₁₀ and η₅₀ are linearly interpolated on the iR-compensated polarization curve.',
          ]}
        />
      </div>
    </div>
  );
};
