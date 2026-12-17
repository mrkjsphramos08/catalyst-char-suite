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
import { buildSampleDossierReport, type DossierRow } from './dossierReport';
import { formatR2 } from './formatters';
import {
  buildDossierRows,
  createDefaultSampleMetadata,
  type WorkspaceModulesState,
} from './workspace';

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
  const report = buildSampleDossierReport(
    { sampleMetadata: createDefaultSampleMetadata(), modules },
    derived,
    { generatedAt: '2026-01-01T00:00:00.000Z' }
  );
  const issues: IntegrityIssue[] = [];
  let checkedCount = 0;

  const findRow = (moduleId: string, parameter: string): string | undefined =>
    rows.find((r) => r.moduleId === moduleId && r.parameter === parameter)?.value;

  const findReportRow = (moduleId: IntegrityIssue['moduleId'], id: string): DossierRow | undefined =>
    report.sections.find((s) => s.moduleId === moduleId)?.rows.find((r) => r.id === id);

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

  const expectReportRowParity = (
    moduleId: IntegrityIssue['moduleId'],
    rowId: string,
    tabValue: string,
    isPresent: boolean,
    expectedNonOkStatus: 'not_run' | 'not_applicable' = 'not_run'
  ) => {
    checkedCount += 1;
    const row = findReportRow(moduleId, rowId);
    if (!row) {
      issues.push({
        code: 'MISSING_DOSSIER_REPORT_ROW',
        moduleId,
        parameter: rowId,
        expected: isPresent ? tabValue : expectedNonOkStatus,
        actual: '<missing>',
        message: `SampleDossierReport is missing row "${rowId}" for ${moduleId.toUpperCase()}.`,
      });
      return;
    }
    if (isPresent) {
      if (row.status !== 'ok' || row.value !== tabValue) {
        issues.push({
          code: 'REPORT_TAB_MISMATCH',
          moduleId,
          parameter: row.parameter,
          expected: tabValue,
          actual: `${row.status}:${row.value ?? 'null'}`,
          message: `${moduleId.toUpperCase()} report row "${row.parameter}" (${row.value}) does not match tab ("${tabValue}").`,
        });
      }
    } else if (row.status !== expectedNonOkStatus || row.value !== null) {
      issues.push({
        code: 'REPORT_NON_OK_MISMATCH',
        moduleId,
        parameter: row.parameter,
        expected: `${expectedNonOkStatus}:null`,
        actual: `${row.status}:${row.value ?? 'null'}`,
        message: `${moduleId.toUpperCase()} report row "${row.parameter}" should be ${expectedNonOkStatus} with null value.`,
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

  expectReportRowParity('xrd', 'xrd-two-theta', xDisp.twoTheta0, xKpi.primaryTwoThetaDeg !== null);
  expectReportRowParity('xrd', 'xrd-d-spacing', xDisp.dSpacing, xKpi.dSpacingAngstrom !== null);
  expectReportRowParity('xrd', 'xrd-fwhm', xFwhmExpected, xKpi.fwhmObsDeg !== null);
  expectReportRowParity('xrd', 'xrd-r2', xDisp.activeR2, xKpi.fitRSquared !== null);
  expectReportRowParity('xrd', 'xrd-scherrer', xDisp.scherrerSize, xKpi.scherrerSizeNm !== null);
  expectReportRowParity('xrd', 'xrd-wh-size', xDisp.whCrystalliteSize, xKpi.whCrystalliteSizeNm !== null);
  expectReportRowParity('xrd', 'xrd-ci', xDisp.crystallinityIndex, xKpi.crystallinityIndexPct !== null);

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

  expectReportRowParity('raman', 'raman-laser', rDisp.laserNm, true);
  expectReportRowParity('raman', 'raman-primary-shift', rDisp.dominantShift, rKpi.dominantShiftCm !== null);
  expectReportRowParity('raman', 'raman-fwhm', rDisp.dominantFwhm, rKpi.dominantFwhmCm !== null);
  expectReportRowParity('raman', 'raman-r2', rDisp.fitR2, rKpi.fitRSquared !== null);
  expectReportRowParity('raman', 'raman-ratio', rRatioExpected, rKpi.bandRatioHeight !== null);
  expectReportRowParity('raman', 'raman-cancado', rDisp.carbonLa, rKpi.carbonLaNm !== null, 'not_applicable');
  expectReportRowParity('raman', 'raman-rruff', rKpi.topRruffMatch ?? '—', rKpi.topRruffMatch !== null);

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

  expectReportRowParity('ftir', 'ftir-family', fDisp.materialFamilyLabel, true);
  expectReportRowParity('ftir', 'ftir-active-group', fKpi.activeBandGroup ?? '', fKpi.activeBandGroup !== null);
  expectReportRowParity('ftir', 'ftir-area', fAreaExpected, fKpi.integratedAreaAbsCm !== null);

  // 4. UV-Vis / Tauc checks
  const tDisp = derived.tauc.display;
  const tKpi = derived.tauc.kpis;
  expectEqual('tauc', 'Optical Band Gap (Eg)', tDisp.bandGapEv, findRow('tauc', 'Optical Band Gap (Eg)'));
  expectEqual('tauc', 'Tauc Edge Fit Quality (R²)', tDisp.rSquared, findRow('tauc', 'Tauc Edge Fit Quality (R²)'));
  expectEqual('tauc', 'Absorption Onset Wavelength (λ_onset)', tDisp.absorptionOnsetNm, findRow('tauc', 'Absorption Onset Wavelength (λ_onset)'));
  expectEqual('tauc', 'Urbach Tail Energy (Eu)', tDisp.urbachEnergyMev, findRow('tauc', 'Urbach Tail Energy (Eu)'));
  checkR2('tauc', 'Tauc Edge Fit Quality (R²)', tKpi.rSquared, tDisp.rSquared);
  checkR2('tauc', 'Urbach Tail Fit (R²)', derived.tauc.urbach.rSquared, tDisp.urbachRSquared);

  expectReportRowParity('tauc', 'tauc-eg', tDisp.bandGapEv, tKpi.bandGapEv !== null);
  expectReportRowParity('tauc', 'tauc-r2', tDisp.rSquared, tKpi.rSquared !== null);
  expectReportRowParity('tauc', 'tauc-onset', tDisp.absorptionOnsetNm, tKpi.absorptionOnsetNm !== null);
  expectReportRowParity('tauc', 'tauc-urbach', tDisp.urbachEnergyMev, tKpi.urbachEnergyMev !== null);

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

  expectReportRowParity('bet', 'bet-sbet', bDisp.betSurfaceArea, bKpi.betSurfaceAreaM2g !== null);
  expectReportRowParity('bet', 'bet-c', bDisp.betConstantC, bKpi.betConstantC !== null);
  expectReportRowParity('bet', 'bet-r2', bDisp.rSquared, bKpi.rSquared !== null);
  expectReportRowParity('bet', 'bet-sext', bDisp.externalArea, bKpi.externalAreaM2g !== null);
  expectReportRowParity(
    'bet',
    'bet-smicro',
    bDisp.microporeArea,
    !bKpi.isMicroporeNegligible && bKpi.microporeAreaM2g !== null,
    bKpi.isMicroporeNegligible ? 'not_applicable' : 'not_run'
  );
  expectReportRowParity('bet', 'bet-vtotal', bDisp.totalPoreVolume, bKpi.totalPoreVolumeCm3g !== null);
  expectReportRowParity('bet', 'bet-vmicro', bDisp.microporeVolume, bKpi.microporeVolumeCm3g !== null);
  expectReportRowParity('bet', 'bet-davg', bDisp.avgPoreDiameter, bKpi.avgPoreDiameterNm !== null);
  expectReportRowParity('bet', 'bet-dpeak', bDisp.bjhPeakDiameter, bKpi.bjhPeakDiameterNm !== null);
  expectReportRowParity('bet', 'bet-rouquerol', bKpi.rouquerolStatus, true);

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
