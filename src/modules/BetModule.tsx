import React, { useMemo, useState } from 'react';
import { Check, AlertTriangle, X } from 'lucide-react';
import { BET_PRESETS } from '../data/presets';
import { analyzeBetIsotherm } from '../math/bet';
import { formatNum } from '../math/regression';
import { ScientificPlot, type PlotSeries } from '../components/ScientificPlot';
import { DataUploader, type UploadedDataset } from '../components/DataUploader';
import { KpiStrip, type KpiItem } from '../components/KpiStrip';
import { EquationsDrawer } from '../components/EquationsDrawer';
import {
  DualWindowControl,
  InlineNotice,
  NumericSlider,
  SidebarSection,
} from '../components/ControlPrimitives';

export const BetModule: React.FC = () => {
  const initial = BET_PRESETS[0];

  const [presetId, setPresetId] = useState<string | null>(initial.id);
  const [uploadedAds, setUploadedAds] = useState<UploadedDataset | null>(null);
  const [uploadedDes, setUploadedDes] = useState<UploadedDataset | null>(null);
  const [showDesorption, setShowDesorption] = useState(true);
  const [pMin, setPMin] = useState(initial.defaultRange[0]);
  const [pMax, setPMax] = useState(initial.defaultRange[1]);
  const [crossSection, setCrossSection] = useState(0.162);

  const activePreset = BET_PRESETS.find((p) => p.id === presetId) ?? null;
  const adsorptionPts = uploadedAds
    ? uploadedAds.points
    : activePreset?.adsorption ?? initial.adsorption;
  const desorptionPts = uploadedDes
    ? uploadedDes.points
    : uploadedAds
    ? []
    : activePreset?.desorption ?? initial.desorption;

  const activeName = uploadedAds
    ? uploadedAds.fileName.replace(/\.[^.]+$/, '')
    : activePreset?.name ?? initial.name;

  const analysis = useMemo(
    () => analyzeBetIsotherm(adsorptionPts, pMin, pMax, crossSection),
    [adsorptionPts, pMin, pMax, crossSection]
  );

  const handleSelectPreset = (id: string) => {
    const p = BET_PRESETS.find((item) => item.id === id);
    if (!p) return;
    setPresetId(p.id);
    setUploadedAds(null);
    setUploadedDes(null);
    setPMin(p.defaultRange[0]);
    setPMax(p.defaultRange[1]);
  };

  const handleUploadAdsorption = (dataset: UploadedDataset) => {
    setUploadedAds(dataset);
    setPresetId(null);
  };

  const isothermSeries = useMemo<PlotSeries[]>(() => {
    const list: PlotSeries[] = [
      {
        id: 'bet-ads',
        label: 'Adsorption Branch',
        points: [...adsorptionPts].sort((a, b) => a.x - b.x),
        color: '#1D4ED8',
        type: 'line-scatter',
        strokeWidth: 1.75,
        markerRadius: 3,
      },
    ];
    if (showDesorption && desorptionPts.length > 0) {
      list.push({
        id: 'bet-des',
        label: 'Desorption Branch',
        points: [...desorptionPts].sort((a, b) => b.x - a.x),
        color: '#B45309',
        type: 'line-scatter',
        strokeWidth: 1.5,
        markerRadius: 3,
        hollowMarkers: true,
      });
    }
    return list;
  }, [adsorptionPts, desorptionPts, showDesorption]);

  // Display BET transform points up to P/P0 = 0.50 (or slightly beyond pMax)
  const betPlotSeries = useMemo<PlotSeries[]>(() => {
    const maxDisplayP = Math.max(0.45, Math.min(0.65, pMax + 0.1));
    const visiblePts = analysis.transformPoints
      .filter((p) => p.pRel <= maxDisplayP)
      .map((p) => ({ x: p.pRel, y: p.betY }));

    const list: PlotSeries[] = [
      {
        id: 'bet-transform-pts',
        label: 'BET Transform Points',
        points: visiblePts,
        color: '#1D4ED8',
        type: 'scatter',
        markerRadius: 3.5,
      },
    ];

    if (analysis.valid && analysis.fitLine.length === 2) {
      list.push({
        id: 'bet-fit-line',
        label: `OLS Fit (R² = ${formatNum(analysis.rSquared, 5)})`,
        points: analysis.fitLine,
        color: '#DC2626',
        type: 'line',
        strokeWidth: 1.9,
        dashed: true,
      });
    }
    return list;
  }, [analysis, pMax]);

  const kpiItems: KpiItem[] = [
    {
      label: 'BET Surface Area (S_BET)',
      value: analysis.surfaceAreaM2g !== null ? formatNum(analysis.surfaceAreaM2g, 1) : '—',
      unit: 'm²/g',
      detail: `σ = ${crossSection.toFixed(3)} nm²`,
      tone: 'accent',
    },
    {
      label: 'Monolayer Capacity (Vm)',
      value: analysis.monolayerVm !== null ? formatNum(analysis.monolayerVm, 2) : '—',
      unit: 'cm³/g',
      detail: 'STP · Vm = 1/(s + i)',
    },
    {
      label: 'BET Constant (C)',
      value: analysis.betConstantC !== null ? formatNum(analysis.betConstantC, 1) : '—',
      detail: analysis.rouquerol.positiveC ? 'C > 0 (Physical)' : 'C ≤ 0 (Unphysical)',
      tone: analysis.rouquerol.positiveC ? 'good' : 'bad',
    },
    {
      label: 'Total Pore Volume (Vp)',
      value:
        analysis.totalPoreVolumeCm3g !== null
          ? formatNum(analysis.totalPoreVolumeCm3g, 3)
          : '—',
      unit: 'cm³/g',
      detail:
        analysis.poreVolumeRefPRel !== null
          ? `at P/P₀ = ${analysis.poreVolumeRefPRel.toFixed(2)}`
          : 'No point near 0.99',
    },
    {
      label: 'BET Linearity (R²)',
      value: analysis.rSquared !== null ? formatNum(analysis.rSquared, 5) : '—',
      detail: `${analysis.fitPoints.length} pts in [${pMin.toFixed(2)}, ${pMax.toFixed(2)}]`,
      tone:
        analysis.rSquared !== null && analysis.rSquared >= 0.995
          ? 'good'
          : analysis.rSquared !== null
          ? 'warn'
          : 'default',
    },
  ];

  const rouqTone =
    analysis.rouquerol.status === 'pass'
      ? {
          box: 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]',
          label: 'Pass',
          icon: <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
        }
      : analysis.rouquerol.status === 'warn'
      ? {
          box: 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]',
          label: 'Caution',
          icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
        }
      : {
          box: 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]',
          label: 'Fail',
          icon: <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
        };

  const csvExport = useMemo(
    () => ({
      filename: `phaselab_bet_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`,
      metadata: [
        ['Module', 'N2 Physisorption (BET)'],
        ['Dataset', activeName],
        ['BET Range (P/P0)', `${pMin.toFixed(3)} - ${pMax.toFixed(3)}`],
        ['N2 Cross-Sectional Area (nm^2)', crossSection.toFixed(4)],
        ['S_BET (m^2/g)', analysis.surfaceAreaM2g !== null ? analysis.surfaceAreaM2g.toFixed(3) : 'N/A'],
        ['Monolayer Vm (cm^3/g STP)', analysis.monolayerVm !== null ? analysis.monolayerVm.toFixed(4) : 'N/A'],
        ['BET Constant C', analysis.betConstantC !== null ? analysis.betConstantC.toFixed(3) : 'N/A'],
        ['BET Slope s', analysis.slope !== null ? analysis.slope.toFixed(6) : 'N/A'],
        ['BET Intercept i', analysis.intercept !== null ? analysis.intercept.toFixed(6) : 'N/A'],
        ['BET R^2', analysis.rSquared !== null ? analysis.rSquared.toFixed(6) : 'N/A'],
        ['Single-Point Total Pore Volume (cm^3/g)', analysis.totalPoreVolumeCm3g !== null ? analysis.totalPoreVolumeCm3g.toFixed(5) : 'N/A'],
        ['Rouquerol Consistency', `${rouqTone.label} - ${analysis.rouquerol.summary}`],
      ] as Array<[string, string]>,
      headers: ['p_over_p0', 'volume_stp_cm3_g', 'bet_transform_y', 'rouquerol_v_1_minus_p'],
      rows: analysis.transformPoints.map((p) => [
        p.pRel.toFixed(4),
        p.volumeStp.toFixed(4),
        p.betY.toFixed(7),
        p.rouquerolY.toFixed(4),
      ]),
    }),
    [activeName, pMin, pMax, crossSection, analysis, rouqTone.label]
  );

  return (
    <div className="flex flex-col lg:flex-row gap-5 items-start">
      <aside className="w-full lg:w-[320px] shrink-0 bg-white border border-[#E2E4E9] rounded-md px-4 py-1 lg:max-h-[calc(100vh-88px)] lg:overflow-y-auto">
        <SidebarSection title="Physisorption Isotherm">
          <label className="block">
            <span className="block text-[11px] text-[#5A6070] mb-1">Built-in N₂ (77 K) Preset</span>
            <select
              aria-label="BET Isotherm Preset"
              title={activeName}
              value={presetId ?? '__custom__'}
              onChange={(e) => {
                if (e.target.value !== '__custom__') handleSelectPreset(e.target.value);
              }}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E2E4E9] rounded text-[#111318] focus:outline-none focus:border-[#1D4ED8]"
            >
              {BET_PRESETS.map((p) => (
                <option key={p.id} value={p.id} title={p.name}>
                  {p.name}
                </option>
              ))}
              {!presetId && <option value="__custom__">Uploaded: {activeName}</option>}
            </select>
          </label>

          <DataUploader
            label="Adsorption Branch"
            hint=".csv, .tsv, .xy, .txt (P/P₀, V)"
            onDataLoaded={handleUploadAdsorption}
            activeDataset={uploadedAds}
            onClear={() => handleSelectPreset(BET_PRESETS[0].id)}
            compact
          />

          <DataUploader
            label="Desorption Branch (Opt.)"
            hint="Hysteresis loop overlay"
            onDataLoaded={setUploadedDes}
            activeDataset={uploadedDes}
            onClear={() => setUploadedDes(null)}
            compact
          />

          <label className="flex items-center justify-between gap-2 text-xs text-[#111318] cursor-pointer pt-1">
            <span>Show Desorption Branch</span>
            <input
              type="checkbox"
              checked={showDesorption}
              disabled={desorptionPts.length === 0}
              onChange={(e) => setShowDesorption(e.target.checked)}
              className="accent-[#1D4ED8] w-3.5 h-3.5"
            />
          </label>
        </SidebarSection>

        <SidebarSection title="BET Linear Fit Region">
          <DualWindowControl
            idPrefix="bet-p"
            minLabel="P/P₀ Min"
            maxLabel="P/P₀ Max"
            minVal={pMin}
            maxVal={pMax}
            boundMin={0.01}
            boundMax={0.5}
            step={0.01}
            decimals={2}
            onChange={(lo, hi) => {
              setPMin(lo);
              setPMax(hi);
            }}
          />

          <NumericSlider
            id="bet-sigma"
            label="N₂ Cross-Sectional Area (σ)"
            value={crossSection}
            min={0.12}
            max={0.22}
            step={0.001}
            unit="nm²"
            decimals={3}
            onChange={setCrossSection}
          />
        </SidebarSection>

        <SidebarSection title="Rouquerol Consistency Check">
          <div
            data-testid="rouquerol-badge"
            className={`p-2.5 border rounded space-y-2 ${rouqTone.box}`}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              {rouqTone.icon}
              <span>Rouquerol Status: {rouqTone.label}</span>
            </div>
            <p className="text-[11px] leading-snug">{analysis.rouquerol.summary}</p>
            <ul className="space-y-1 text-[11px] font-mono pt-1 border-t border-current/15">
              <li>
                {analysis.rouquerol.positiveC ? '[PASS]' : '[FAIL]'} C &gt; 0 (
                {analysis.betConstantC !== null ? analysis.betConstantC.toFixed(1) : 'N/A'})
              </li>
              <li>
                {analysis.rouquerol.highR2 ? '[PASS]' : '[FAIL]'} R² ≥ 0.995 (
                {analysis.rSquared !== null ? analysis.rSquared.toFixed(5) : 'N/A'})
              </li>
              <li>
                {analysis.rouquerol.monotonicRouquerol ? '[PASS]' : '[FAIL]'} V·(1 − P/P₀) monotonic
              </li>
            </ul>
          </div>
        </SidebarSection>
      </aside>

      <div className="flex-1 min-w-0 space-y-4 w-full">
        <KpiStrip items={kpiItems} />

        {!analysis.valid && analysis.error && (
          <InlineNotice tone="error" title="BET Fit" message={analysis.error} />
        )}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <ScientificPlot
            title="N₂ Adsorption–Desorption Isotherm (77 K)"
            subtitle={activePreset ? activePreset.isothermType : activeName}
            xLabel="Relative Pressure (P / P₀)"
            yLabel="Volume Adsorbed (cm³ g⁻¹ STP)"
            series={isothermSeries}
            height={360}
            defaultXDomain={[0, 1.02]}
            highlightRange={
              pMax > pMin ? { min: pMin, max: pMax, label: 'BET Region' } : undefined
            }
            svgFilename={`phaselab_isotherm_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.svg`}
            csvExport={csvExport}
            testId="bet-isotherm-plot"
          />

          <ScientificPlot
            title="BET Linear Transform"
            subtitle={`P/P₀ ∈ [${pMin.toFixed(2)}, ${pMax.toFixed(2)}]`}
            xLabel="Relative Pressure (P / P₀)"
            yLabel="1 / [V · (P₀/P − 1)] (g cm⁻³ STP)"
            series={betPlotSeries}
            height={360}
            highlightRange={
              pMax > pMin ? { min: pMin, max: pMax, label: 'OLS Fit' } : undefined
            }
            svgFilename={`phaselab_bet_transform_${activeName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.svg`}
            csvExport={csvExport}
            testId="bet-transform-plot"
          />
        </div>

        <EquationsDrawer
          moduleTitle="N₂ Physisorption (BET Surface Area)"
          equations={[
            {
              name: 'Linearized BET Equation',
              formula: '1 / [V · (P₀/P − 1)] = (1 / (Vm · C)) + ((C − 1) / (Vm · C)) · (P / P₀)',
              notes: 'OLS yields slope s = (C − 1)/(Vm·C) and y-intercept i = 1/(Vm·C).',
            },
            {
              name: 'Monolayer Capacity & BET Constant',
              formula: 'Vm = 1 / (s + i)    |    C = 1 + (s / i)',
              notes: 'Vm is the STP volume of N₂ forming a statistical monolayer (cm³/g STP); C reflects adsorbate-adsorbent affinity.',
            },
            {
              name: 'Specific Surface Area',
              formula: 'S_BET (m²/g) = (Vm · N_A · σ) / (22414 · 10¹⁸)',
              notes: 'N_A = 6.02214 × 10²³ mol⁻¹, molar gas volume at STP = 22414 cm³/mol, and N₂ cross-section σ = 0.162 nm².',
            },
            {
              name: 'Single-Point Total Pore Volume',
              formula: 'Vp (cm³/g) = V_ads(P/P₀ ≈ 0.99) × 0.0015468',
              notes: 'Converts adsorbed N₂ gas volume at STP near saturation (P/P₀ = 0.99) to equivalent liquid N₂ volume at 77 K.',
            },
          ]}
          assumptions={[
            'Rouquerol consistency criteria require C > 0, strong linearity (R² ≥ 0.995), and strictly increasing V·(1 − P/P₀) across the fitted P/P₀ interval.',
            'For microporous materials, the valid BET linear range often shifts below P/P₀ = 0.15; adjust the range sliders until Rouquerol checks pass.',
          ]}
        />
      </div>
    </div>
  );
};
