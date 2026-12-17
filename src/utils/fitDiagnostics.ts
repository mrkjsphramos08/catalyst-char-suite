/**
 * Pure scientific input validators, fit-quality classifiers, and domain caution
 * generators across all 5 PhaseLab characterization modules.
 *
 * Strictly read-only / diagnostic: never alters numerical math algorithms.
 */

import type {
  DerivedBetResults,
  DerivedRamanResults,
  DerivedTaucResults,
  DerivedXrdResults,
} from './derivedResults';
import type {
  BetWorkspaceState,
  RamanWorkspaceState,
  TaucWorkspaceState,
  XrdWorkspaceState,
} from './workspace';
import { formatFixed, formatR2 } from './formatters';

export type FitQualityTier = 'good' | 'moderate' | 'poor';
export type DiagnosticTone = 'pass' | 'warn' | 'error';

export interface FitQualityAssessment {
  tier: FitQualityTier;
  label: 'Good' | 'Moderate' | 'Poor fit';
  tone: DiagnosticTone;
  formattedR2: string;
}

export interface ScientificCaution {
  id: string;
  tone: 'warn' | 'error';
  message: string;
}

export function classifyFitQuality(
  rSquared: number | null | undefined,
  options: { goodMin?: number; moderateMin?: number } = {},
): FitQualityAssessment | null {
  if (rSquared === null || rSquared === undefined || !Number.isFinite(rSquared)) {
    return null;
  }
  const goodMin = options.goodMin ?? 0.99;
  const moderateMin = options.moderateMin ?? 0.95;
  const formattedR2 = formatR2(rSquared);

  if (rSquared >= goodMin) {
    return { tier: 'good', label: 'Good', tone: 'pass', formattedR2 };
  }
  if (rSquared >= moderateMin) {
    return { tier: 'moderate', label: 'Moderate', tone: 'warn', formattedR2 };
  }
  return { tier: 'poor', label: 'Poor fit', tone: 'error', formattedR2 };
}

export function validateRangeBounds(
  minVal: number,
  maxVal: number,
  domainMin: number,
  domainMax: number,
  options: {
    label?: string;
    unit?: string;
    decimals?: number;
    minSpan?: number;
  } = {},
): string | null {
  const label = options.label ?? 'Window';
  const unit = options.unit ? ` ${options.unit}` : '';
  const decimals = options.decimals ?? 2;
  const minSpan = options.minSpan ?? 0;

  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return `${label} bounds must be finite numbers.`;
  }
  if (minVal >= maxVal) {
    return `${label} min (${formatFixed(minVal, decimals)}${unit}) must be less than max (${formatFixed(maxVal, decimals)}${unit}).`;
  }
  if (minSpan > 0 && maxVal - minVal < minSpan - 1e-12) {
    return `${label} span must be at least ${formatFixed(minSpan, decimals)}${unit}.`;
  }
  const eps = Math.max(1e-6, (domainMax - domainMin) * 1e-4);
  if (minVal < domainMin - eps || maxVal > domainMax + eps) {
    return `${label} must stay within dataset domain (${formatFixed(domainMin, decimals)}–${formatFixed(domainMax, decimals)}${unit}).`;
  }
  return null;
}

export function validatePositiveConstant(
  value: number,
  label: string,
  options: {
    allowZero?: boolean;
    max?: number;
    unit?: string;
  } = {},
): string | null {
  const unit = options.unit ? ` ${options.unit}` : '';
  if (!Number.isFinite(value)) {
    return `${label} must be a valid number.`;
  }
  if (options.allowZero) {
    if (value < 0) {
      return `${label} cannot be negative (must be ≥ 0${unit}).`;
    }
  } else if (value <= 0) {
    return `${label} must be strictly positive (> 0${unit}).`;
  }
  if (options.max !== undefined && value > options.max) {
    return `${label} must be ≤ ${options.max}${unit}.`;
  }
  return null;
}

export function validateUrbachBounds(
  uMin: number,
  uMax: number,
  bandGapEv: number | null,
  domainMin: number,
  domainMax: number,
): string | null {
  const baseErr = validateRangeBounds(uMin, uMax, domainMin, domainMax, {
    label: 'Urbach window',
    unit: 'eV',
    decimals: 2,
    minSpan: 0.05,
  });
  if (baseErr) return baseErr;
  if (bandGapEv !== null && Number.isFinite(bandGapEv) && uMax >= bandGapEv) {
    return `Urbach upper bound (${formatFixed(uMax, 2)} eV) must be strictly below Eg (${formatFixed(bandGapEv, 2)} eV).`;
  }
  return null;
}

export function getXrdScientificCautions(
  state: XrdWorkspaceState,
  derivedXrd: DerivedXrdResults,
): ScientificCaution[] {
  const cautions: ScientificCaution[] = [];
  const pa = derivedXrd.peakAnalysis;

  if (state.betaInst < 0) {
    cautions.push({
      id: 'xrd-beta-inst-negative',
      tone: 'error',
      message: 'Instrumental broadening β_inst cannot be negative (must be ≥ 0°).',
    });
  }
  if (state.shapeFactorK <= 0) {
    cautions.push({
      id: 'xrd-k-nonpositive',
      tone: 'error',
      message: 'Scherrer shape factor K must be strictly positive (> 0).',
    });
  }

  if (pa.valid && (pa.fwhmCorr === null || pa.fwhmObs <= state.betaInst)) {
    cautions.push({
      id: 'xrd-instrument-limited',
      tone: 'warn',
      message: `Instrument-limited peak: observed β (${formatFixed(pa.fwhmObs, 3)}°) ≤ β_inst (${formatFixed(state.betaInst, 3)}°). Crystallite size is unresolved.`,
    });
  } else if (pa.valid && pa.scherrerSizeNm !== null && state.whPeaks.length < 2) {
    cautions.push({
      id: 'xrd-scherrer-microstrain',
      tone: 'warn',
      message:
        'Single-peak Scherrer neglects lattice microstrain. Send ≥3 peaks to Williamson-Hall to separate size and strain.',
    });
  }

  return cautions;
}

export function getRamanScientificCautions(
  state: RamanWorkspaceState,
  derivedRaman: DerivedRamanResults,
): ScientificCaution[] {
  const cautions: ScientificCaution[] = [];
  const laserNm = derivedRaman.activeLaserNm;

  if (!Number.isFinite(laserNm) || laserNm <= 0) {
    cautions.push({
      id: 'raman-laser-invalid',
      tone: 'error',
      message: 'Excitation wavelength λ_L must be strictly positive (> 0 nm).',
    });
    return cautions;
  }

  const laserOutsideCal = laserNm < 325 || laserNm > 633;
  const presetId = derivedRaman.primaryPreset?.id ?? '';
  const isCarbonPreset = presetId === 'rgo' || presetId === 'graphite' || presetId.includes('carbon');

  if ((isCarbonPreset || derivedRaman.bandRatio.isCarbonDGRatio) && laserOutsideCal) {
    cautions.push({
      id: 'raman-cancado-laser',
      tone: 'warn',
      message: `Cançado La calibration applies to 325–633 nm excitation (active laser: ${formatFixed(laserNm, laserNm % 1 === 0 ? 0 : 1)} nm).`,
    });
  }

  if (!derivedRaman.bandRatio.isCarbonDGRatio && derivedRaman.bandRatio.laNm === null) {
    cautions.push({
      id: 'raman-cancado-non-carbon',
      tone: 'warn',
      message: isCarbonPreset
        ? 'Cançado La unavailable: ensure both D (~1350 cm⁻¹) and G (~1580 cm⁻¹) bands are detected.'
        : 'Cançado La applies only to sp² carbon with resolved D (~1350 cm⁻¹) and G (~1580 cm⁻¹) bands.',
    });
  }

  return cautions;
}

export function getTaucScientificCautions(
  state: TaucWorkspaceState,
  derivedTauc: DerivedTaucResults,
): ScientificCaution[] {
  const cautions: ScientificCaution[] = [];

  if (
    derivedTauc.analysis.valid &&
    derivedTauc.analysis.rSquared !== null &&
    Number.isFinite(derivedTauc.analysis.rSquared) &&
    derivedTauc.analysis.rSquared < 0.98
  ) {
    cautions.push({
      id: 'tauc-low-r2',
      tone: 'warn',
      message: `Linear edge fit R² = ${formatR2(derivedTauc.analysis.rSquared)} (< 0.98). Narrow the absorption-edge window to the steepest linear segment.`,
    });
  }

  if (state.urbachOpen) {
    const urbachPoints = derivedTauc.urbach.fitCount;
    if (urbachPoints < 5) {
      cautions.push({
        id: 'tauc-urbach-few-pts',
        tone: 'warn',
        message: `Urbach window has ${urbachPoints} point${urbachPoints === 1 ? '' : 's'} (< 5 required for stable exponential tail slope).`,
      });
    }
    if (
      derivedTauc.urbach.exceedsBandGap ||
      (derivedTauc.analysis.valid &&
        derivedTauc.analysis.bandGapEv !== null &&
        state.urbachMax >= derivedTauc.analysis.bandGapEv)
    ) {
      cautions.push({
        id: 'tauc-urbach-exceeds-eg',
        tone: 'warn',
        message: `Urbach upper bound (${formatFixed(state.urbachMax, 2)} eV) meets or exceeds Eg (${formatFixed(derivedTauc.analysis.bandGapEv, 2)} eV). Keep Urbach strictly below Eg.`,
      });
    }
  }

  return cautions;
}

export function getBetScientificCautions(
  state: BetWorkspaceState,
  derivedBet: DerivedBetResults,
): ScientificCaution[] {
  const cautions: ScientificCaution[] = [];

  if (!Number.isFinite(state.crossSection) || state.crossSection <= 0) {
    cautions.push({
      id: 'bet-sigma-invalid',
      tone: 'error',
      message: 'Adsorbate cross-section σ_N₂ must be strictly positive (> 0 nm²).',
    });
  }

  const r = derivedBet.analysis.rouquerol;
  if (r.passedCriteriaCount < 4) {
    const failedSteps: string[] = [];
    if (!r.positiveC) failedSteps.push('C ≤ 0 (shift P/P₀ window to lower pressure)');
    if (!r.monotonicRouquerol) failedSteps.push('V(1−P/P₀) not monotonic (lower upper P/P₀ bound)');
    if (!r.vmInWindow) failedSteps.push('(P/P₀)_Vm outside selected range (recenter window)');
    if (!r.pVmAgreement) failedSteps.push('1/(√C+1) deviates >10% from (P/P₀)_Vm');
    cautions.push({
      id: 'bet-rouquerol-guidance',
      tone: 'warn',
      message: `ISO-9277 Rouquerol ${r.passedCriteriaCount}/4: ${failedSteps.join('; ')}. Use Auto-Find Rouquerol Window to optimize.`,
    });
  }

  return cautions;
}
