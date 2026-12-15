import React from 'react';
import {
  type CrystalSystem,
  type LatticeRefinementResult,
  type WhPeakEntry,
} from '../math/xrd';
import { formatNum } from '../math/regression';
import { InlineEmptyBar } from './WorkbenchLayout';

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
    <div className="space-y-4" data-testid="xrd-lattice-section">
      {/* Header Row with Crystal System Segmented Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-[#141413]">
            Unit-Cell Lattice Parameter Refinement
          </h3>
          <p className="text-[11px] text-[#575753] font-mono mt-0.5">
            {CRYSTAL_SYSTEM_FORMULAS[crystalSystem]}
          </p>
        </div>

        <div
          role="radiogroup"
          aria-label="Crystal system for lattice refinement"
          className="inline-flex flex-wrap items-center bg-[#EBEBE6] rounded p-[2px] gap-0.5"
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
                className={`px-2.5 h-6 text-[11px] rounded-[3px] border whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-white text-[#141413] font-medium border-[#D4D4CE] shadow-[0_1px_1px_rgba(0,0,0,0.05)]'
                    : 'text-[#575753] hover:text-[#141413] font-normal border-transparent'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {!refinement.valid ? (
        <InlineEmptyBar
          message={
            refinement.error ||
            'No indexed (h k l) reflections available. Populate detected peaks or enter integer (h, k, l) indices in the Williamson-Hall tab.'
          }
          actionLabel={
            whPeaks.length === 0 && hasDetectedPeaks
              ? 'Send All Detected Peaks →'
              : undefined
          }
          onAction={
            whPeaks.length === 0 && hasDetectedPeaks ? onSendAllDetected : undefined
          }
        />
      ) : (
        <>
          {/* Monochrome Refined Cell Parameter Strip */}
          <div className="border border-[#E4E4E0] rounded bg-[#FAFAF9] overflow-hidden">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#E4E4E0]">
              <div className="px-3.5 py-2.5">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#575753]">
                  a (Å)
                </div>
                <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-0.5">
                  {formatParamWithError(refinement.a, refinement.sigmaA)}
                </div>
              </div>

              {crystalSystem === 'orthorhombic' && (
                <div className="px-3.5 py-2.5">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-[#575753]">
                    b (Å)
                  </div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-0.5">
                    {formatParamWithError(refinement.b, refinement.sigmaB)}
                  </div>
                </div>
              )}

              {crystalSystem !== 'cubic' && (
                <div className="px-3.5 py-2.5">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-[#575753]">
                    c (Å)
                  </div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-0.5">
                    {formatParamWithError(refinement.c, refinement.sigmaC)}
                  </div>
                </div>
              )}

              <div className="px-3.5 py-2.5">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#575753]">
                  Volume V (Å³)
                </div>
                <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-0.5">
                  {formatNum(refinement.volume, 2)}
                </div>
              </div>

              {(crystalSystem === 'hexagonal' || crystalSystem === 'tetragonal') && (
                <div className="px-3.5 py-2.5">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-[#575753]">
                    c / a Ratio
                  </div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-0.5">
                    {formatNum(refinement.cOverA, 4)}
                  </div>
                </div>
              )}

              <div className="px-3.5 py-2.5">
                <div className="text-[10px] font-medium uppercase tracking-wider text-[#575753]">
                  Overall RMSE
                </div>
                <div className="font-mono tabular-nums text-sm font-semibold text-[#141413] mt-0.5">
                  {formatNum(refinement.rmseDeg, 4)}°
                </div>
                <div className="font-mono text-[10px] text-[#8A8A84]">
                  n = {refinement.usedPeakCount} indexed
                </div>
              </div>
            </div>
          </div>

          {/* Per-Peak Residual Table */}
          <div className="overflow-x-auto border border-[#E4E4E0] rounded">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E4E0] bg-[#FAFAF9] text-[10px] uppercase tracking-wider text-[#575753]">
                  <th className="py-2 pl-3 pr-2 font-medium">(h k l)</th>
                  <th className="py-2 px-2 font-medium text-right">2θ_obs (°)</th>
                  <th className="py-2 px-2 font-medium text-right">2θ_calc (°)</th>
                  <th className="py-2 px-2 font-medium text-right">Δ2θ (°)</th>
                  <th className="py-2 px-2 font-medium text-right">d_obs (Å)</th>
                  <th className="py-2 pl-2 pr-3 font-medium text-right">d_calc (Å)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E0] font-mono text-xs tabular-nums">
                {refinement.residuals.map((r) => (
                  <tr key={r.id} className="hover:bg-[#FAFAF9]">
                    <td className="py-1.5 pl-3 pr-2 font-semibold text-[#141413]">
                      ({r.h} {r.k} {r.l})
                    </td>
                    <td className="py-1.5 px-2 text-right text-[#141413]">
                      {r.twoThetaObs.toFixed(3)}
                    </td>
                    <td className="py-1.5 px-2 text-right text-[#141413]">
                      {r.twoThetaCalc.toFixed(3)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-medium text-[#141413]">
                      {r.deltaTwoTheta >= 0 ? '+' : ''}
                      {r.deltaTwoTheta.toFixed(4)}
                    </td>
                    <td className="py-1.5 px-2 text-right text-[#575753]">
                      {r.dObs.toFixed(4)}
                    </td>
                    <td className="py-1.5 pl-2 pr-3 text-right text-[#575753]">
                      {r.dCalc.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
