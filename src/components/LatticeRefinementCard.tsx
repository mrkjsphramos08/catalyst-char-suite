import React from 'react';
import {
  type CrystalSystem,
  type LatticeRefinementResult,
  type WhPeakEntry,
} from '../math/xrd';
import { formatNum } from '../math/regression';

const CRYSTAL_SYSTEM_OPTIONS: { value: CrystalSystem; label: string }[] = [
  { value: 'cubic', label: 'Cubic' },
  { value: 'tetragonal', label: 'Tetragonal' },
  { value: 'hexagonal', label: 'Hexagonal (R-3m)' },
  { value: 'orthorhombic', label: 'Orthorhombic' },
];

interface LatticeRefinementCardProps {
  crystalSystem: CrystalSystem;
  onChangeCrystalSystem: (sys: CrystalSystem) => void;
  refinement: LatticeRefinementResult;
  whPeaks: WhPeakEntry[];
  onSendAllDetected: () => void;
  hasDetectedPeaks: boolean;
}

const CRYSTAL_SYSTEM_FORMULAS: Record<CrystalSystem, string> = {
  cubic: '1/d² = (h² + k² + l²) / a²',
  tetragonal: '1/d² = (h² + k²) / a² + l² / c²',
  hexagonal: '1/d² = (4/3)(h² + hk + k²) / a² + l² / c²',
  orthorhombic: '1/d² = h² / a² + k² / b² + l² / c²',
};

function formatParamWithError(val: number | null, sigma: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  if (sigma !== null && Number.isFinite(sigma)) {
    return `${val.toFixed(4)} ± ${sigma.toFixed(4)}`;
  }
  return val.toFixed(4);
}

export const LatticeRefinementCard: React.FC<LatticeRefinementCardProps> = ({
  crystalSystem,
  onChangeCrystalSystem,
  refinement,
  whPeaks,
  onSendAllDetected,
  hasDetectedPeaks,
}) => {
  return (
    <section
      className="bg-white border border-[#E2E4E9] rounded-md overflow-hidden"
      data-testid="xrd-lattice-section"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[#E2E4E9] bg-[#FCFCFB]">
        <div>
          <h2 className="text-sm font-semibold text-[#111318]">
            Lattice Parameter Refinement
          </h2>
          <p className="text-xs text-[#5A6070] font-mono">
            {CRYSTAL_SYSTEM_FORMULAS[crystalSystem]}
          </p>
        </div>

        <div
          role="radiogroup"
          aria-label="Crystal system for lattice refinement"
          className="inline-flex flex-wrap items-center bg-[#F7F7F5] border border-[#E2E4E9] rounded p-0.5 gap-0.5"
        >
          {CRYSTAL_SYSTEM_OPTIONS.map((opt) => {
            const active = crystalSystem === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChangeCrystalSystem(opt.value)}
                className={`px-2.5 py-1 text-xs font-medium rounded-sm whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white text-[#111318] border border-[#E2E4E9]'
                    : 'text-[#5A6070] hover:text-[#111318] border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-4 space-y-4">
        {!refinement.valid ? (
          <div className="py-5 px-4 text-center border border-dashed border-[#E2E4E9] rounded bg-[#F7F7F5]/60 space-y-2">
            <p className="text-xs font-medium text-[#111318]">
              {refinement.error || 'Add indexed (hkl) peaks to refine unit-cell parameters.'}
            </p>
            <p className="text-xs text-[#5A6070]">
              Edit integer <span className="font-mono">(h, k, l)</span> values in the Fitted Peaks / Williamson-Hall table above
              {whPeaks.length === 0 && hasDetectedPeaks
                ? ', or populate peaks automatically in one click.'
                : '.'}
            </p>
            {whPeaks.length === 0 && hasDetectedPeaks && (
              <button
                type="button"
                onClick={onSendAllDetected}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded transition-colors"
              >
                Populate from Detected Peaks
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Refined Cell Parameter Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 bg-[#F7F7F5] border border-[#E2E4E9] rounded p-3">
              <div>
                <div className="text-[11px] text-[#5A6070]">a (Å)</div>
                <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#1D4ED8] mt-0.5">
                  {formatParamWithError(refinement.a, refinement.sigmaA)}
                </div>
              </div>

              {crystalSystem === 'orthorhombic' && (
                <div>
                  <div className="text-[11px] text-[#5A6070]">b (Å)</div>
                  <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#1D4ED8] mt-0.5">
                    {formatParamWithError(refinement.b, refinement.sigmaB)}
                  </div>
                </div>
              )}

              {crystalSystem !== 'cubic' && (
                <div>
                  <div className="text-[11px] text-[#5A6070]">c (Å)</div>
                  <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#1D4ED8] mt-0.5">
                    {formatParamWithError(refinement.c, refinement.sigmaC)}
                  </div>
                </div>
              )}

              <div>
                <div className="text-[11px] text-[#5A6070]">Cell Volume V (Å³)</div>
                <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#111318] mt-0.5">
                  {formatNum(refinement.volume, 2)}
                </div>
              </div>

              {(crystalSystem === 'hexagonal' || crystalSystem === 'tetragonal') && (
                <div>
                  <div className="text-[11px] text-[#5A6070]">c / a Ratio</div>
                  <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#0F766E] mt-0.5">
                    {formatNum(refinement.cOverA, 4)}
                  </div>
                </div>
              )}

              <div>
                <div className="text-[11px] text-[#5A6070]">Overall RMSE</div>
                <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#111318] mt-0.5">
                  {formatNum(refinement.rmseDeg, 4)}°
                </div>
                <div className="font-mono text-[10px] text-[#5A6070]">
                  n = {refinement.usedPeakCount} indexed
                </div>
              </div>
            </div>

            {/* Per-Peak Residual Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E4E9] text-[11px] text-[#5A6070]">
                    <th className="py-1.5 pr-3 font-medium">(h k l)</th>
                    <th className="py-1.5 px-2 font-medium text-right">2θ_obs (°)</th>
                    <th className="py-1.5 px-2 font-medium text-right">2θ_calc (°)</th>
                    <th className="py-1.5 px-2 font-medium text-right">Δ2θ (°)</th>
                    <th className="py-1.5 px-2 font-medium text-right">d_obs (Å)</th>
                    <th className="py-1.5 pl-2 font-medium text-right">d_calc (Å)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E4E9] font-mono text-xs tabular-nums">
                  {refinement.residuals.map((r) => {
                    const highErr = Math.abs(r.deltaTwoTheta) > 0.15;
                    return (
                      <tr key={r.id} className="hover:bg-[#F7F7F5]">
                        <td className="py-1.5 pr-3 font-semibold text-[#111318]">
                          ({r.h} {r.k} {r.l})
                        </td>
                        <td className="py-1.5 px-2 text-right">{r.twoThetaObs.toFixed(3)}</td>
                        <td className="py-1.5 px-2 text-right">{r.twoThetaCalc.toFixed(3)}</td>
                        <td
                          className={`py-1.5 px-2 text-right font-medium ${
                            highErr ? 'text-[#B45309]' : 'text-[#0F766E]'
                          }`}
                        >
                          {r.deltaTwoTheta >= 0 ? '+' : ''}
                          {r.deltaTwoTheta.toFixed(4)}
                        </td>
                        <td className="py-1.5 px-2 text-right text-[#5A6070]">
                          {r.dObs.toFixed(4)}
                        </td>
                        <td className="py-1.5 pl-2 text-right text-[#5A6070]">
                          {r.dCalc.toFixed(4)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
