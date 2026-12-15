import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  UNICODE_MINUS,
  formatFixed,
  formatR2,
  formatSigFigs,
  formatSignedDelta,
  formatUncertainty,
  normalizeMinus,
} from './formatters';
import {
  buildDossierRows,
  createDefaultModulesState,
} from './workspace';
import { deriveAllWorkspaceResults, deriveBetResults, deriveFtirResults, deriveTaucResults } from './derivedResults';
import { verifyWorkspaceIntegrity } from './integrityCheck';
import { BET_PRESETS, TAUC_PRESETS, XRD_PRESETS } from '../data/presets';
import { RAMAN_PRESETS } from '../math/raman';
import { FTIR_PRESETS, suggestFtirFunctionalGroup } from '../math/ftir';
import { MICROPORE_VOLUME_DETECTION_LIMIT } from '../math/bet';
import { suggestUrbachWindow } from '../math/tauc';

describe('Central scientific formatters', () => {
  it('enforces Unicode minus and prevents negative zero', () => {
    assert.equal(normalizeMinus('-12.34'), `${UNICODE_MINUS}12.34`);
    assert.equal(formatFixed(-0.0001, 2), '0.00');
    assert.equal(formatFixed(-0, 3), '0.000');
    assert.equal(formatFixed(-3.14159, 2), `${UNICODE_MINUS}3.14`);
    assert.equal(formatFixed(null, 2), '—');
    assert.equal(formatFixed(Number.NaN, 2), '—');
  });

  it('formats significant figures cleanly', () => {
    assert.equal(formatSigFigs(0.004567, 3), '0.00457');
    assert.equal(formatSigFigs(123.456, 4), '123.5');
    assert.equal(formatSigFigs(-0.01234, 2), `${UNICODE_MINUS}0.012`);
    assert.equal(formatSigFigs(0, 3), '0.00');
  });

  it('never rounds R² < 1 up to 1.0000 or 1.00000', () => {
    assert.equal(formatR2(0.9999591), '0.99996');
    assert.equal(formatR2(0.9999636), '0.99996');
    assert.equal(formatR2(0.9999981), '0.999998');
    assert.equal(formatR2(0.9999999), '0.999999');
    assert.equal(formatR2(0.99814), '0.9981');
    assert.equal(formatR2(0.9999999995), '1.0000');
    assert.equal(formatR2(1), '1.0000');
    assert.equal(formatR2(null), '—');
  });

  it('formats uncertainties and signed deltas with true Unicode minus', () => {
    assert.equal(formatUncertainty(2.8154, 0.0008, 4), '2.8154 ± 0.0008');
    assert.equal(formatSignedDelta(0.15, 2), '+0.15');
    assert.equal(formatSignedDelta(-0.15, 2), `${UNICODE_MINUS}0.15`);
    assert.equal(formatSignedDelta(-0.0001, 2), '0.00');
  });
});

describe('Phase 1 P0 Scientific Integrity across all 5 modules & presets', () => {
  it('passes verifyWorkspaceIntegrity with 0 issues on default workspace state', () => {
    const modules = createDefaultModulesState();
    const report = verifyWorkspaceIntegrity(modules);
    assert.equal(report.ok, true, `Unexpected integrity issues: ${JSON.stringify(report.issues, null, 2)}`);
    assert.ok(report.checkedCount >= 20);
  });

  it('passes verifyWorkspaceIntegrity across every preset in all 5 modules', () => {
    const base = createDefaultModulesState();

    for (const preset of XRD_PRESETS) {
      const modules = {
        ...base,
        xrd: {
          ...base.xrd,
          datasets: [{ id: 'slot-1', label: preset.shortName, presetId: preset.id, uploaded: null, points: preset.points }],
          peakMin: preset.defaultPeakWindow[0],
          peakMax: preset.defaultPeakWindow[1],
        },
      };
      const report = verifyWorkspaceIntegrity(modules);
      assert.equal(report.ok, true, `XRD preset ${preset.id}: ${JSON.stringify(report.issues)}`);
    }

    for (const preset of RAMAN_PRESETS) {
      const modules = {
        ...base,
        raman: {
          ...base.raman,
          datasets: [{ id: 'raman-slot-1', label: preset.shortName, presetId: preset.id, uploaded: null, points: preset.points }],
          winMin: preset.defaultWindow[0],
          winMax: preset.defaultWindow[1],
        },
      };
      const report = verifyWorkspaceIntegrity(modules);
      assert.equal(report.ok, true, `Raman preset ${preset.id}: ${JSON.stringify(report.issues)}`);
    }

    for (const preset of FTIR_PRESETS) {
      const modules = {
        ...base,
        ftir: {
          ...base.ftir,
          datasets: [
            {
              id: 'ftir-slot-1',
              label: preset.name,
              presetId: preset.id,
              uploaded: null,
              inputMode: preset.inputMode,
              points: preset.points,
            },
          ],
          materialFamily: preset.defaultMaterialFamily,
          winMin: preset.defaultWindow[0],
          winMax: preset.defaultWindow[1],
        },
      };
      const report = verifyWorkspaceIntegrity(modules);
      assert.equal(report.ok, true, `FTIR preset ${preset.id}: ${JSON.stringify(report.issues)}`);
    }

    for (const preset of TAUC_PRESETS) {
      const modules = {
        ...base,
        tauc: {
          ...base.tauc,
          presetId: preset.id,
          uploaded: null,
          inputMode: preset.inputMode,
          transition: preset.defaultTransition,
          hvMin: preset.defaultWindowEv[0],
          hvMax: preset.defaultWindowEv[1],
          baseMin: preset.defaultBaselineWindowEv[0],
          baseMax: preset.defaultBaselineWindowEv[1],
          urbachMin: preset.defaultUrbachWindowEv[0],
          urbachMax: preset.defaultUrbachWindowEv[1],
        },
      };
      const report = verifyWorkspaceIntegrity(modules);
      assert.equal(report.ok, true, `Tauc preset ${preset.id}: ${JSON.stringify(report.issues)}`);
    }

    for (const preset of BET_PRESETS) {
      const modules = {
        ...base,
        bet: {
          ...base.bet,
          presetId: preset.id,
          uploadedPrimary: null,
          pMin: preset.defaultRange[0],
          pMax: preset.defaultRange[1],
          tMin: preset.defaultTPlotRange[0],
          tMax: preset.defaultTPlotRange[1],
        },
      };
      const report = verifyWorkspaceIntegrity(modules);
      assert.equal(report.ok, true, `BET preset ${preset.id}: ${JSON.stringify(report.issues)}`);
    }
  });

  it('FTIR Silica preset uses silica material family and assigns all 5 SiO2 bands accurately', () => {
    assert.equal(suggestFtirFunctionalGroup(3428, 'silica'), 'O–H stretch (silanol / H₂O)');
    assert.equal(suggestFtirFunctionalGroup(1628, 'silica'), 'H–O–H bend (adsorbed H₂O)');
    assert.equal(suggestFtirFunctionalGroup(1096, 'silica'), 'Si–O–Si asym. stretch');
    assert.equal(suggestFtirFunctionalGroup(804, 'silica'), 'Si–O–Si sym. stretch');
    assert.equal(suggestFtirFunctionalGroup(468, 'silica'), 'Si–O–Si rock / bend');

    const modules = createDefaultModulesState();
    const ftir = deriveFtirResults(modules.ftir);
    assert.equal(ftir.materialFamily, 'silica');
    assert.equal(ftir.display.suggestedGroup, 'Si–O–Si asym. stretch');

    const groupByApproxWn = (target: number) =>
      ftir.detectedBands.find((b) => Math.abs(b.wavenumber - target) <= 25)?.suggestedGroup;
    assert.equal(groupByApproxWn(3428), 'O–H stretch (silanol / H₂O)');
    assert.equal(groupByApproxWn(1628), 'H–O–H bend (adsorbed H₂O)');
    assert.equal(groupByApproxWn(1096), 'Si–O–Si asym. stretch');
    assert.equal(groupByApproxWn(804), 'Si–O–Si sym. stretch');
    assert.equal(groupByApproxWn(468), 'Si–O–Si rock / bend');
  });

  it('BET enforces non-unity R² and Harkins-Jura micropore detection limit', () => {
    const base = createDefaultModulesState().bet;

    // SBA-15 (default): non-unity R² and negligible microporosity
    const sba = deriveBetResults(base);
    assert.equal(sba.display.rSquared, '0.99996');
    assert.notEqual(sba.display.rSquared, '1.0000');
    assert.ok((sba.tPlot.microporeVolumeCm3g ?? 0) < MICROPORE_VOLUME_DETECTION_LIMIT);
    assert.equal(sba.tPlot.isMicroporeNegligible, true);
    assert.equal(sba.tPlot.microporeAreaM2g, 0);
    assert.equal(sba.display.microporeArea, '0 (negligible)');
    assert.equal(sba.display.avgPeakPorePair, `${sba.display.avgPoreDiameter} / ${sba.display.bjhPeakDiameter}`);

    // Activated carbon: genuine microporosity preserved and 6-decimal R² without false 1.00000
    const acPreset = BET_PRESETS.find((p) => p.id === 'activated-carbon-i')!;
    const ac = deriveBetResults({
      ...base,
      presetId: acPreset.id,
      pMin: acPreset.defaultRange[0],
      pMax: acPreset.defaultRange[1],
      tMin: acPreset.defaultTPlotRange[0],
      tMax: acPreset.defaultTPlotRange[1],
    });
    assert.equal(ac.display.rSquared, '0.999998');
    assert.notEqual(ac.display.rSquared, '1.00000');
    assert.equal(ac.tPlot.isMicroporeNegligible, false);
    assert.ok((ac.tPlot.microporeAreaM2g ?? 0) > 500);
  });

  it('Tauc keeps all 5 presets Urbach windows strictly below Eg and flags manual exceedance', () => {
    const base = createDefaultModulesState().tauc;

    for (const preset of TAUC_PRESETS) {
      const derived = deriveTaucResults({
        ...base,
        presetId: preset.id,
        inputMode: preset.inputMode,
        transition: preset.defaultTransition,
        hvMin: preset.defaultWindowEv[0],
        hvMax: preset.defaultWindowEv[1],
        baseMin: preset.defaultBaselineWindowEv[0],
        baseMax: preset.defaultBaselineWindowEv[1],
        urbachMin: preset.defaultUrbachWindowEv[0],
        urbachMax: preset.defaultUrbachWindowEv[1],
      });
      assert.ok(derived.analysis.valid && derived.analysis.bandGapEv !== null);
      assert.ok(
        preset.defaultUrbachWindowEv[1] < derived.analysis.bandGapEv,
        `Preset ${preset.id}: defaultUrbachMax (${preset.defaultUrbachWindowEv[1]}) >= Eg (${derived.analysis.bandGapEv})`
      );
      assert.equal(derived.urbach.exceedsBandGap, false);
      assert.equal(derived.urbach.warning, undefined);

      const suggested = suggestUrbachWindow(derived.analysis.points, derived.analysis.bandGapEv);
      assert.ok(suggested[1] < derived.analysis.bandGapEv);
    }

    // Manual override exceeding Eg must trigger warning
    const exceeded = deriveTaucResults({
      ...base,
      urbachMin: 2.94,
      urbachMax: 3.25,
    });
    assert.equal(exceeded.urbach.exceedsBandGap, true);
    assert.ok(exceeded.urbach.warning && exceeded.urbach.warning.includes('Eg'));
  });

  it('XRD derived KPIs and Sample Dossier share identical Fit FWHM, R², and Scherrer values', () => {
    const modules = createDefaultModulesState();
    const derived = deriveAllWorkspaceResults(modules);
    const rows = buildDossierRows(derived.kpis);
    const row = (param: string) => rows.find((r) => r.moduleId === 'xrd' && r.parameter === param)?.value;

    assert.equal(
      row('Fit FWHM (β_obs / β_corr)'),
      `${derived.xrd.display.fwhmObs} / ${derived.xrd.display.fwhmCorr}`
    );
    assert.equal(row('Profile Fit Quality (R²)'), derived.xrd.display.activeR2);
    assert.equal(row('Crystallite Size (Scherrer D)'), derived.xrd.display.scherrerSize);
  });
});
