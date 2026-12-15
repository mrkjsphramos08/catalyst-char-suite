/**
 * Runtime Scientific Integrity Guard — verifies that every shared value across
 * all 5 PhaseLab modules matches the Sample Dossier to the exact displayed string,
 * that R² values strictly < 1 never round up to 1.0000 / 1.00000, that BET
 * micropore area obeys the Harkins-Jura detection limit, and that Tauc Urbach
 * upper bounds exceeding Eg are properly flagged.
 */

import { MICROPORE_VOLUME_DETECTION_LIMIT } from '../math/bet';
import type { RruffReferencePhase } from '../data/rruffLibrary';
import { deriveAllWorkspaceResults } from './derivedResults';
import { formatR2 } from './formatters';
import { buildDossierRows, type WorkspaceModulesState } from './workspace';

export interface IntegrityIssue {
  code: string;
  moduleId: 'xrd' | 'raman' | 'ftir' | 'tauc' | 'bet';
  parameter: string;
  expected: string;
  actual: string;
  message: string;
}

export interface IntegrityReport {
  ok: boolean;
  checkedCount: number;
  issues: IntegrityIssue[];
}

function isFalseUnityR2(raw: number | null, formatted: string): boolean {
  if (raw === null || !Number.isFinite(raw)) return false;
  if (raw >= 1 - 1e-9) return false;
  return /^1\.0+$/.test(formatted);
}

export function verifyWorkspaceIntegrity(
  modules: WorkspaceModulesState,
  customRamanLibrary: RruffReferencePhase[] = []
): IntegrityReport {
  const derived = deriveAllWorkspaceResults(modules, customRamanLibrary);
  const rows = buildDossierRows(derived.kpis);
  const issues: IntegrityIssue[] = [];
  let checkedCount = 0;

  const findRow = (moduleId: string, parameter: string): string | undefined =>
    rows.find((r) => r.moduleId === moduleId && r.parameter === parameter)?.value;

  const expectEqual = (
    moduleId: IntegrityIssue['moduleId'],
    parameter: string,
    tabValue: string,
    dossierValue: string | undefined
  ) => {
    checkedCount += 1;
    if (dossierValue === undefined) {
      issues.push({
        code: 'MISSING_DOSSIER_ROW',
        moduleId,
        parameter,
        expected: tabValue,
        actual: '<missing>',
        message: `Sample Dossier is missing row "${parameter}" for ${moduleId.toUpperCase()}.`,
      });
      return;
    }
    if (tabValue !== dossierValue) {
      issues.push({
        code: 'TAB_DOSSIER_MISMATCH',
        moduleId,
        parameter,
        expected: tabValue,
        actual: dossierValue,
        message: `${moduleId.toUpperCase()} "${parameter}" differs between tab ("${tabValue}") and Dossier ("${dossierValue}").`,
      });
    }
  };

  const checkR2 = (
    moduleId: IntegrityIssue['moduleId'],
    parameter: string,
    raw: number | null,
    formatted: string
  ) => {
    checkedCount += 1;
    if (isFalseUnityR2(raw, formatted)) {
      issues.push({
        code: 'FALSE_UNITY_R2',
        moduleId,
        parameter,
        expected: formatR2(raw),
        actual: formatted,
        message: `${moduleId.toUpperCase()} "${parameter}" rounded R²=${raw} up to "${formatted}".`,
      });
    }
  };

  // 1. XRD checks
  const xDisp = derived.xrd.display;
  const xKpi = derived.xrd.kpis;
  expectEqual('xrd', 'Primary Peak Position (2θ₀)', xDisp.twoTheta0, findRow('xrd', 'Primary Peak Position (2θ₀)'));
  expectEqual('xrd', 'Interplanar Spacing (d)', xDisp.dSpacing, findRow('xrd', 'Interplanar Spacing (d)'));
  const xFwhmExpected = xKpi.fwhmObsDeg !== null ? `${xDisp.fwhmObs} / ${xDisp.fwhmCorr}` : '—';
  expectEqual('xrd', 'Fit FWHM (β_obs / β_corr)', xFwhmExpected, findRow('xrd', 'Fit FWHM (β_obs / β_corr)'));
  expectEqual('xrd', 'Profile Fit Quality (R²)', xDisp.activeR2, findRow('xrd', 'Profile Fit Quality (R²)'));
  expectEqual('xrd', 'Crystallite Size (Scherrer D)', xDisp.scherrerSize, findRow('xrd', 'Crystallite Size (Scherrer D)'));
  expectEqual('xrd', 'Williamson-Hall Crystallite Size (D_W-H)', xDisp.whCrystalliteSize, findRow('xrd', 'Williamson-Hall Crystallite Size (D_W-H)'));
  expectEqual('xrd', 'Crystallinity Index (CI)', xDisp.crystallinityIndex, findRow('xrd', 'Crystallinity Index (CI)'));
  checkR2('xrd', 'Profile Fit Quality (R²)', xKpi.fitRSquared, xDisp.activeR2);

  // 2. Raman checks
  const rDisp = derived.raman.display;
  const rKpi = derived.raman.kpis;
  expectEqual('raman', 'Excitation Laser (λ_L)', rDisp.laserNm, findRow('raman', 'Excitation Laser (λ_L)'));
  const rPrimaryBandParam = rKpi.primaryBandLabel || 'Dominant Peak Shift';
  expectEqual('raman', rPrimaryBandParam, rDisp.dominantShift, findRow('raman', rPrimaryBandParam));
  expectEqual('raman', 'Dominant Peak FWHM', rDisp.dominantFwhm, findRow('raman', 'Dominant Peak FWHM'));
  expectEqual('raman', 'Deconvolution Fit Quality (R²)', rDisp.fitR2, findRow('raman', 'Deconvolution Fit Quality (R²)'));
  const rRatioExpected =
    rKpi.bandRatioHeight !== null
      ? `${rDisp.bandRatioHeight}${rKpi.bandRatioArea !== null ? ` (Area: ${rDisp.bandRatioArea})` : ''}`
      : '—';
  expectEqual('raman', `Band Ratio (${rKpi.bandRatioLabel})`, rRatioExpected, findRow('raman', `Band Ratio (${rKpi.bandRatioLabel})`));
  expectEqual('raman', 'Carbon Crystallite Size (La, Cançado)', rDisp.carbonLa, findRow('raman', 'Carbon Crystallite Size (La, Cançado)'));
  expectEqual('raman', 'Top Matched RRUFF Phase', rKpi.topRruffMatch ?? '—', findRow('raman', 'Top Matched RRUFF Phase'));
  checkR2('raman', 'Deconvolution Fit Quality (R²)', rKpi.fitRSquared, rDisp.fitR2);

  // 3. FTIR checks
  const fDisp = derived.ftir.display;
  const fKpi = derived.ftir.kpis;
  expectEqual('ftir', 'Material Family Context', fDisp.materialFamilyLabel, findRow('ftir', 'Material Family Context'));
  expectEqual('ftir', 'Active Band Assignment', fDisp.suggestedGroup, findRow('ftir', 'Active Band Assignment'));
  const fAreaExpected =
    fKpi.integratedAreaAbsCm !== null
      ? `${fDisp.integratedArea}${fKpi.activeBandCenterCm !== null ? ` @ ${fDisp.bandCenter} cm⁻¹` : ''}`
      : '—';
  expectEqual('ftir', 'Active Integrated Band Area', fAreaExpected, findRow('ftir', 'Active Integrated Band Area'));

  // 4. UV-Vis / Tauc checks
  const tDisp = derived.tauc.display;
  const tKpi = derived.tauc.kpis;
  expectEqual('tauc', 'Optical Band Gap (Eg)', tDisp.bandGapEv, findRow('tauc', 'Optical Band Gap (Eg)'));
  expectEqual('tauc', 'Tauc Edge Fit Quality (R²)', tDisp.rSquared, findRow('tauc', 'Tauc Edge Fit Quality (R²)'));
  expectEqual('tauc', 'Absorption Onset Wavelength (λ_onset)', tDisp.absorptionOnsetNm, findRow('tauc', 'Absorption Onset Wavelength (λ_onset)'));
  expectEqual('tauc', 'Urbach Tail Energy (Eu)', tDisp.urbachEnergyMev, findRow('tauc', 'Urbach Tail Energy (Eu)'));
  checkR2('tauc', 'Tauc Edge Fit Quality (R²)', tKpi.rSquared, tDisp.rSquared);
  checkR2('tauc', 'Urbach Tail Fit (R²)', derived.tauc.urbach.rSquared, tDisp.urbachRSquared);

  checkedCount += 1;
  if (
    derived.tauc.analysis.valid &&
    derived.tauc.analysis.bandGapEv !== null &&
    modules.tauc.urbachMax >= derived.tauc.analysis.bandGapEv &&
    !derived.tauc.urbach.exceedsBandGap
  ) {
    issues.push({
      code: 'URBACH_BOUND_UNFLAGGED',
      moduleId: 'tauc',
      parameter: 'Urbach Window',
      expected: 'exceedsBandGap = true',
      actual: 'exceedsBandGap = false',
      message: `Urbach max (${modules.tauc.urbachMax} eV) >= Eg (${derived.tauc.analysis.bandGapEv} eV) was not flagged.`,
    });
  }

  // 5. BET checks
  const bDisp = derived.bet.display;
  const bKpi = derived.bet.kpis;
  expectEqual('bet', 'BET Specific Surface Area (S_BET)', bDisp.betSurfaceArea, findRow('bet', 'BET Specific Surface Area (S_BET)'));
  expectEqual('bet', 'BET C-Constant', bDisp.betConstantC, findRow('bet', 'BET C-Constant'));
  expectEqual('bet', 'BET Linearity (R²)', bDisp.rSquared, findRow('bet', 'BET Linearity (R²)'));
  expectEqual('bet', 'External / Micropore Area (S_ext / S_micro)', bDisp.extMicroPair, findRow('bet', 'External / Micropore Area (S_ext / S_micro)'));
  expectEqual(
    'bet',
    'Total / Micropore Volume (V_total / V_micro)',
    `${bDisp.totalPoreVolume} / ${bDisp.microporeVolume}`,
    findRow('bet', 'Total / Micropore Volume (V_total / V_micro)')
  );
  expectEqual('bet', 'Average / BJH Peak Pore Diameter (D_avg / D_peak)', bDisp.avgPeakPorePair, findRow('bet', 'Average / BJH Peak Pore Diameter (D_avg / D_peak)'));
  expectEqual('bet', 'ISO-9277 Rouquerol Validation', bKpi.rouquerolStatus, findRow('bet', 'ISO-9277 Rouquerol Validation'));
  checkR2('bet', 'BET Linearity (R²)', bKpi.rSquared, bDisp.rSquared);
  checkR2('bet', 't-Plot Linearity (R²)', derived.bet.tPlot.rSquared, bDisp.tPlotR2);

  checkedCount += 1;
  if (
    derived.bet.tPlot.valid &&
    derived.bet.tPlot.microporeVolumeCm3g !== null &&
    derived.bet.tPlot.microporeVolumeCm3g < MICROPORE_VOLUME_DETECTION_LIMIT &&
    (derived.bet.tPlot.microporeAreaM2g !== 0 || !derived.bet.tPlot.isMicroporeNegligible)
  ) {
    issues.push({
      code: 'BET_CONTRADICTORY_MICROPORE',
      moduleId: 'bet',
      parameter: 'External / Micropore Area (S_ext / S_micro)',
      expected: 'S_micro = 0 (negligible)',
      actual: `S_micro = ${derived.bet.tPlot.microporeAreaM2g}`,
      message: `BET t-Plot reported non-zero S_micro despite V_micro=${derived.bet.tPlot.microporeVolumeCm3g} < ${MICROPORE_VOLUME_DETECTION_LIMIT} cm³/g.`,
    });
  }

  return {
    ok: issues.length === 0,
    checkedCount,
    issues,
  };
}
