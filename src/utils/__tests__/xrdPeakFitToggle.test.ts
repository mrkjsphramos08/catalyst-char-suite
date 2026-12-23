import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultModulesState,
  createDefaultSampleMetadata,
  hydrateModulesState,
  parseWorkspaceJson,
  serializeWorkspaceToJson,
} from '../workspace';
import { deriveAllWorkspaceResults } from '../derivedResults';
import { verifyWorkspaceIntegrity } from '../integrityCheck';
import { buildDossierFigureSvg } from '../dossierFigurePack';
import { applyJournalPreset, createDefaultAllFigureStyles } from '../figureStyle';

describe('XRD showPeakFitOverlay toggle & persistence', () => {
  it('defaults showPeakFitOverlay to true and hydrates legacy sessions without the field to true', () => {
    const defaults = createDefaultModulesState();
    assert.equal(defaults.xrd.showPeakFitOverlay, true);

    // Strip showPeakFitOverlay to simulate a v1.0–v1.4.1 session file
    const { showPeakFitOverlay: _omit, ...legacyXrd } = defaults.xrd;
    void _omit;
    const hydratedLegacy = hydrateModulesState({
      ...defaults,
      xrd: legacyXrd as unknown as typeof defaults.xrd,
    });
    assert.equal(hydratedLegacy.xrd.showPeakFitOverlay, true);

    // Round-trip explicit false through JSON export/import
    const hiddenModules = {
      ...defaults,
      xrd: { ...defaults.xrd, showPeakFitOverlay: false },
    };
    const derivedHidden = deriveAllWorkspaceResults(hiddenModules);
    const json = serializeWorkspaceToJson({
      sampleMetadata: createDefaultSampleMetadata(),
      modules: hiddenModules,
      kpis: derivedHidden.kpis,
    });
    const parsed = parseWorkspaceJson(json);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.session.modules.xrd.showPeakFitOverlay, false);
    }
  });

  it('produces zero numerical drift in derived XRD results when showPeakFitOverlay is false', () => {
    const visibleModules = createDefaultModulesState();
    const hiddenModules = {
      ...visibleModules,
      xrd: { ...visibleModules.xrd, showPeakFitOverlay: false },
    };

    const visibleDerived = deriveAllWorkspaceResults(visibleModules);
    const hiddenDerived = deriveAllWorkspaceResults(hiddenModules);

    assert.deepEqual(hiddenDerived.kpis.xrd, visibleDerived.kpis.xrd);
    assert.deepEqual(hiddenDerived.xrd.display, visibleDerived.xrd.display);
    assert.equal(hiddenDerived.xrd.peakAnalysis.twoTheta0, visibleDerived.xrd.peakAnalysis.twoTheta0);
    assert.equal(hiddenDerived.xrd.peakAnalysis.fwhmObs, visibleDerived.xrd.peakAnalysis.fwhmObs);
    assert.equal(
      hiddenDerived.xrd.peakAnalysis.fitRSquared,
      visibleDerived.xrd.peakAnalysis.fitRSquared
    );
    assert.equal(hiddenDerived.xrd.peakAnalysis.rWpPct, visibleDerived.xrd.peakAnalysis.rWpPct);
    assert.equal(
      hiddenDerived.xrd.peakAnalysis.scherrerSizeNm,
      visibleDerived.xrd.peakAnalysis.scherrerSizeNm
    );

    const integrity = verifyWorkspaceIntegrity(hiddenModules);
    assert.equal(integrity.ok, true);
    assert.equal(integrity.checkedCount, 67);
    assert.equal(integrity.issues.length, 0);
  });

  it('omits XRD fit curve and P-Voigt legend entry in Figure Pack export when showPeakFitOverlay is false', () => {
    const visibleModules = createDefaultModulesState();
    const hiddenModules = {
      ...visibleModules,
      xrd: { ...visibleModules.xrd, showPeakFitOverlay: false },
    };
    const styles = createDefaultAllFigureStyles();
    styles.xrd = applyJournalPreset(styles.xrd, 'acs-single', { moduleId: 'xrd' });

    const visibleSvg = buildDossierFigureSvg(
      'xrd',
      visibleModules,
      deriveAllWorkspaceResults(visibleModules),
      styles
    );
    const hiddenSvg = buildDossierFigureSvg(
      'xrd',
      hiddenModules,
      deriveAllWorkspaceResults(hiddenModules),
      styles
    );

    assert.ok(visibleSvg.svg.includes('#C81E1E'), 'visible XRD figure pack should include red fit curve');
    assert.ok(!hiddenSvg.svg.includes('P-Voigt'), 'hidden XRD figure pack must omit P-Voigt fit');
    assert.ok(!hiddenSvg.svg.includes('#C81E1E'), 'hidden XRD figure pack must omit red fit curve');
    assert.ok(!hiddenSvg.svg.includes('Peak Fit Window'), 'hidden XRD figure pack must omit Peak Fit Window');
    assert.ok(!hiddenSvg.svg.includes('NaN'), 'hidden XRD figure pack must contain zero NaNs');
    assert.equal(hiddenSvg.svgWidthAttr, '3.33in');
    assert.equal(hiddenSvg.svgHeightAttr, '2.56in');
  });
});
