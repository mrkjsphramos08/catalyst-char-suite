import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Point2D } from '../regression';
import {
  DEEP_NEGATIVE_RATIO_THRESHOLD,
  XRD_SUPPORT_PRESETS,
  autoFitSupportSubtraction,
  createDefaultSupportSubtractionState,
  evaluateSupportSubtraction,
  interpolateSpectrum,
  simulateCifPattern,
} from '../xrdSubtraction';
import { XRD_PRESETS } from '../../data/presets';
import {
  PHASELAB_VERSION,
  createDefaultSampleMetadata,
  createDefaultModulesState,
  parseWorkspaceJson,
  serializeWorkspaceToJson,
  computeAllWorkspaceKpis,
} from '../../utils/workspace';
import { deriveAllWorkspaceResults } from '../../utils/derivedResults';
import { buildSampleDossierReport } from '../../utils/dossierReport';

function pseudoVoigt(x: number, center: number, fwhm: number, eta: number): number {
  const half = fwhm / 2;
  const dx = x - center;
  const lorentz = 1 / (1 + (dx / half) ** 2);
  const gauss = Math.exp(-Math.LN2 * (dx / half) ** 2);
  return eta * lorentz + (1 - eta) * gauss;
}

function buildGrid(start: number, end: number, step: number): number[] {
  const xs: number[] = [];
  const n = Math.round((end - start) / step);
  for (let i = 0; i <= n; i++) {
    xs.push(Number((start + i * step).toFixed(4)));
  }
  return xs;
}

describe('Difference XRD (d-XRD) Math Engine', () => {
  it('interpolates shifted support spectra cleanly onto target 2theta grid without NaN', () => {
    const source: Point2D[] = buildGrid(10, 80, 0.1).map((x) => ({
      x,
      y: 100 * pseudoVoigt(x, 30.0, 1.0, 0.5),
    }));
    const targetX = buildGrid(10, 80, 0.05);
    const shifted = interpolateSpectrum(source, targetX, 0.15);

    assert.equal(shifted.length, targetX.length);
    for (const pt of shifted) {
      assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y), 'No NaN or Infinity values');
    }

    // Peak originally at 30.0° shifted by +0.15° should peak near 30.15°
    const maxPt = shifted.reduce((best, pt) => (pt.y > best.y ? pt : best), shifted[0]);
    assert.ok(Math.abs(maxPt.x - 30.15) <= 0.06, `Expected peak near 30.15°, got ${maxPt.x}°`);
  });

  it('recovers scale k (|Δk| < 0.03) and 2theta shift (|Δ2θ| < 0.01°) on synthetic supported catalyst without crushing active peak', () => {
    const trueK = 0.85;
    const trueShift = 0.04;
    const gridSup = buildGrid(10, 80, 0.05);
    const gridCat = buildGrid(10, 80, 0.04);

    // Bare support: broad amorphous halo at 22° + sharp crystalline support peaks at 45.6° and 66.8°
    const supportFn = (x: number) =>
      25 +
      420 * pseudoVoigt(x, 22.0, 7.5, 0.25) +
      900 * pseudoVoigt(x, 45.6, 0.7, 0.45) +
      620 * pseudoVoigt(x, 66.8, 0.85, 0.45);

    // Active catalyst phase: dispersed Au/Pt(111) peak at 38.2°
    const activeFn = (x: number) => 480 * pseudoVoigt(x, 38.2, 0.55, 0.4);

    const supportPoints: Point2D[] = gridSup.map((x) => ({ x, y: supportFn(x) }));
    const catalystPoints: Point2D[] = gridCat.map((x) => ({
      x,
      y: trueK * supportFn(x - trueShift) + activeFn(x),
    }));

    const fit = autoFitSupportSubtraction(catalystPoints, supportPoints);

    assert.ok(
      Math.abs(fit.scale - trueK) < 0.03,
      `Expected |k - ${trueK}| < 0.03, got k = ${fit.scale.toFixed(4)}`
    );
    assert.ok(
      Math.abs(fit.shift - trueShift) < 0.01,
      `Expected |shift - ${trueShift}| < 0.01°, got shift = ${fit.shift.toFixed(4)}°`
    );

    // Verify active peak at 38.2° is preserved and support peak at 45.64° is suppressed
    const activeAt382 = fit.diffPoints.find((p) => Math.abs(p.x - 38.2) < 0.025);
    const supportAt4564 = fit.diffPoints.find((p) => Math.abs(p.x - 45.64) < 0.025);
    assert.ok(activeAt382 && activeAt382.y > 430, `Active peak should remain strong, got ${activeAt382?.y}`);
    assert.ok(
      supportAt4564 && Math.abs(supportAt4564.y) < 40,
      `Support peak should be cleanly subtracted, got ${supportAt4564?.y}`
    );

    // Also verify Anchor Window OLS mode on a support-only region [43, 48]
    const anchorFit = autoFitSupportSubtraction(catalystPoints, supportPoints, {
      anchorWindow: [43, 48],
    });
    assert.ok(
      Math.abs(anchorFit.scale - trueK) < 0.02,
      `Anchor window k expected near ${trueK}, got ${anchorFit.scale.toFixed(4)}`
    );
    assert.ok(
      Math.abs(anchorFit.shift - trueShift) < 0.01,
      `Anchor window shift expected near ${trueShift}, got ${anchorFit.shift.toFixed(4)}`
    );
  });

  it('asymmetric weighting prevents over-subtraction even in presence of a dominant active phase peak', () => {
    const trueK = 0.78;
    const grid = buildGrid(10, 80, 0.05);
    const supportPoints: Point2D[] = grid.map((x) => ({
      x,
      y:
        30 +
        500 * pseudoVoigt(x, 22.0, 8.0, 0.2) +
        600 * pseudoVoigt(x, 66.5, 0.9, 0.5),
    }));
    // Very strong active phase peaks at 38.2° and 44.4° (2x support height)
    const catalystPoints: Point2D[] = grid.map((x) => ({
      x,
      y:
        trueK * supportPoints[Math.round((x - 10) / 0.05)].y +
        1400 * pseudoVoigt(x, 38.2, 0.45, 0.4) +
        900 * pseudoVoigt(x, 44.4, 0.5, 0.4),
    }));

    const fit = autoFitSupportSubtraction(catalystPoints, supportPoints);

    assert.ok(
      fit.scale <= trueK + 0.05 && fit.scale >= trueK - 0.05,
      `Asymmetric IRLS must not inflate k toward active peaks; expected ~${trueK}, got ${fit.scale.toFixed(4)}`
    );
    assert.ok(
      fit.negativeFraction <= 0.15,
      `Negative fraction should stay <= 0.15, got ${fit.negativeFraction.toFixed(3)}`
    );
    assert.equal(fit.overSubtractionWarning, null);

    // Deliberate over-subtraction triggers honest negative residuals & warning
    const overSub = evaluateSupportSubtraction(catalystPoints, supportPoints, {
      scale: 1.5,
      shiftDeg: 0,
      clampNegative: false,
    });
    assert.equal(overSub.hasNegativeResiduals, true);
    assert.ok(overSub.negativeFraction > 0.15);
    assert.ok(overSub.overSubtractionWarning !== null);
  });

  it('simulateCifPattern convolves Bragg sticks with Pseudo-Voigt and normalizes strictly to max = 100', () => {
    const grid = buildGrid(15, 70, 0.05);
    const sticks = [
      { twoTheta: 25.3, intensity: 100 },
      { twoTheta: 48.05, intensity: 35 },
      { twoTheta: 55.1, intensity: 20 },
    ];

    const narrow = simulateCifPattern(sticks, grid, { fwhmDeg: 0.35, eta: 0.5 });
    const broad = simulateCifPattern(sticks, grid, { fwhmDeg: 1.0, eta: 0.5 });

    assert.equal(narrow.length, grid.length);
    const maxNarrow = Math.max(...narrow.map((p) => p.y));
    const maxBroad = Math.max(...broad.map((p) => p.y));
    assert.ok(Math.abs(maxNarrow - 100) < 1e-6, `Expected max = 100, got ${maxNarrow}`);
    assert.ok(Math.abs(maxBroad - 100) < 1e-6, `Expected max = 100, got ${maxBroad}`);

    // Peak near 25.3°
    const peak1 = narrow.reduce((best, pt) => (pt.y > best.y ? pt : best), narrow[0]);
    assert.ok(Math.abs(peak1.x - 25.3) <= 0.05, `Expected main simulated peak near 25.3°, got ${peak1.x}°`);

    // Peak near 48.05° should be ~35% of max
    const near48 = narrow.find((p) => Math.abs(p.x - 48.05) < 0.03);
    assert.ok(near48 && Math.abs(near48.y - 35) < 2.5, `Expected ~35 at 48.05°, got ${near48?.y}`);

    // Broader FWHM yields larger area above 50%
    const countNarrowHalf = narrow.filter((p) => p.x < 30 && p.y >= 50).length;
    const countBroadHalf = broad.filter((p) => p.x < 30 && p.y >= 50).length;
    assert.ok(countBroadHalf > countNarrowHalf * 2, 'Broader FWHM should visibly widen simulated peak');
  });

  it('flows through deriveAllWorkspaceResults and Sample Dossier with full parity and v1.0 backward compatibility', () => {
    const modules = createDefaultModulesState();
    const meta = createDefaultSampleMetadata();

    // 1. Verify v1.0 backward compatibility when supportSubtraction is omitted
    const jsonStr = serializeWorkspaceToJson({
      sampleMetadata: meta,
      modules,
      kpis: computeAllWorkspaceKpis(modules),
    });
    const legacyObj = JSON.parse(jsonStr);
    delete legacyObj.modules.xrd.supportSubtraction;
    const parsedLegacy = parseWorkspaceJson(JSON.stringify(legacyObj));
    assert.equal(parsedLegacy.ok, true);
    if (parsedLegacy.ok) {
      assert.deepEqual(
        parsedLegacy.session.modules.xrd.supportSubtraction,
        createDefaultSupportSubtractionState()
      );
    }

    // 2. Verify Scan d-XRD flows through single-source-of-truth derived results & Dossier
    const withScanDxrd = {
      ...modules,
      xrd: {
        ...modules.xrd,
        supportSubtraction: {
          ...createDefaultSupportSubtractionState(),
          enabled: true,
          sourceMode: 'scan' as const,
          presetId: XRD_SUPPORT_PRESETS[0].id,
          scale: 0.5,
          shiftDeg: -0.02,
        },
      },
    };
    const derivedScan = deriveAllWorkspaceResults(withScanDxrd);
    assert.equal(derivedScan.xrd.supportSubtraction.active, true);
    assert.equal(derivedScan.xrd.supportSubtraction.ready, true);
    assert.deepEqual(derivedScan.xrd.primaryPts, derivedScan.xrd.supportSubtraction.diffPoints);

    const dossierScan = buildSampleDossierReport(
      { sampleMetadata: meta, modules: withScanDxrd },
      derivedScan
    );
    const xrdSec = dossierScan.sections.find((s) => s.moduleId === 'xrd')!;
    assert.ok(xrdSec.title.includes('d-XRD active'));
    assert.ok(xrdSec.figureCaption.includes('d-XRD active'));
    assert.ok(
      dossierScan.reproducibilityParams.some((p) => p.key === 'd-XRD Support Source'),
      'Appendix B must include d-XRD Support Source'
    );
    assert.ok(
      dossierScan.reproducibilityParams.some((p) => p.key === 'd-XRD Scale & Shift'),
      'Appendix B must include d-XRD Scale & Shift'
    );

    // 3. Verify Simulated CIF d-XRD marks Exploratory status in Dossier
    const withCifDxrd = {
      ...modules,
      xrd: {
        ...modules.xrd,
        loadedRefPhases: [
          {
            id: 'cod-test-1',
            codId: '9008213',
            formula: 'TiO2',
            name: 'Anatase',
            spaceGroup: 'I 41/a m d',
            sourceLabel: 'COD 9008213',
            expandedAtomCount: 12,
            color: '#0F766E',
            visible: true,
            scale: 1,
            peaks: [
              { h: 1, k: 0, l: 1, hkl: '(101)', d: 3.516, twoTheta: 25.31, intensity: 100, multiplicity: 8 },
              { h: 2, k: 0, l: 0, hkl: '(200)', d: 1.892, twoTheta: 48.05, intensity: 35, multiplicity: 4 },
            ],
          },
        ],
        supportSubtraction: {
          ...createDefaultSupportSubtractionState(),
          enabled: true,
          sourceMode: 'cif' as const,
          cifPhaseId: 'cod-test-1',
          simFwhm: 0.4,
          simEta: 0.5,
          scale: 0.35,
          shiftDeg: 0.0,
        },
      },
    };
    const derivedCif = deriveAllWorkspaceResults(withCifDxrd);
    assert.equal(derivedCif.xrd.supportSubtraction.ready, true);
    assert.equal(derivedCif.xrd.supportSubtraction.isExploratoryCif, true);

    const dossierCif = buildSampleDossierReport(
      { sampleMetadata: meta, modules: withCifDxrd },
      derivedCif
    );
    const xrdSecCif = dossierCif.sections.find((s) => s.moduleId === 'xrd')!;
    assert.ok(xrdSecCif.figureCaption.includes('Simulated CIF — Exploratory'));
    assert.ok(
      dossierCif.reproducibilityParams.some((p) => p.key === 'd-XRD CIF Simulation'),
      'Appendix B must include d-XRD CIF Simulation params'
    );
  });

  it('triggers localized deep-negative misalignment warning on crystalline Bare LiCoO2 subtraction with Δ2θ = +0.08°', () => {
    const licoo2Cat = XRD_PRESETS.find((p) => p.id === 'licoo2') ?? XRD_PRESETS[0];
    const bareLicoo2 = XRD_SUPPORT_PRESETS.find((p) => p.id === 'bare-licoo2');
    assert.ok(bareLicoo2, 'Bare LiCoO2 support preset must exist');

    const res = evaluateSupportSubtraction(licoo2Cat.points, bareLicoo2.points, {
      scale: 1.0,
      shiftDeg: 0.08,
      clampNegative: false,
    });

    assert.ok(
      res.deepNegativeRatio > DEEP_NEGATIVE_RATIO_THRESHOLD,
      `Expected deepNegativeRatio > ${DEEP_NEGATIVE_RATIO_THRESHOLD}, got ${res.deepNegativeRatio.toFixed(4)}`
    );
    assert.equal(res.hasNegativeResiduals, true);
    assert.ok(
      res.overSubtractionWarning !== null &&
        /deep negative residual lobes|fall below zero/i.test(res.overSubtractionWarning),
      `Expected misalignment warning, got: ${res.overSubtractionWarning}`
    );
  });

  it('reports PhaseLab v1.4.0 across workspace version metadata', () => {
    assert.equal(PHASELAB_VERSION, 'PhaseLab v1.4.1');
  });
});
