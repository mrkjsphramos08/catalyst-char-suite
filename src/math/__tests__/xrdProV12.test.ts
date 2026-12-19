import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Point2D } from '../regression';
import {
  applyXrdBaselineRemoval,
  computeAnchorSplineBaseline,
  computeSnipBaseline,
  dToTwoTheta,
  inverseSignedSqrt,
  inverseTransformXrdX,
  qToTwoTheta,
  signedSqrt,
  transformXrdX,
  twoThetaToD,
  twoThetaToQ,
} from '../xrdPreprocess';
import {
  RADIATION_WAVELENGTHS,
  analyzePeakWindow,
  computePhaseMatchScore,
} from '../xrd';
import {
  DEEP_NEGATIVE_RATIO_THRESHOLD,
  PRESET_METAL_EXCLUSION_ZONE,
  XRD_SUPPORT_PRESETS,
  autoFitSupportSubtraction,
  evaluateSupportSubtraction,
} from '../xrdSubtraction';
import { XRD_PRESETS } from '../../data/presets';
import {
  PHASELAB_VERSION,
  createDefaultModulesState,
  createDefaultSampleMetadata,
  parseWorkspaceJson,
  serializeWorkspaceToJson,
} from '../../utils/workspace';
import { deriveAllWorkspaceResults } from '../../utils/derivedResults';

function makeSyntheticHaloWithPeaks(): {
  points: Point2D[];
  trueBaseline: Point2D[];
  peakCenters: number[];
} {
  const peakCenters = [25.3, 48.05, 62.7];
  const points: Point2D[] = [];
  const trueBaseline: Point2D[] = [];
  for (let tt = 10; tt <= 80 + 1e-9; tt += 0.1) {
    const x = Number(tt.toFixed(4));
    // Broad amorphous halo centered at 22° + gentle low-angle air scatter
    const halo =
      180 +
      420 * Math.exp(-0.5 * Math.pow((x - 22) / 6.5, 2)) +
      95 * Math.exp(-(x - 10) / 14);
    const p1 = 900 * Math.exp(-0.5 * Math.pow((x - 25.3) / 0.28, 2));
    const p2 = 620 * Math.exp(-0.5 * Math.pow((x - 48.05) / 0.34, 2));
    const p3 = 480 * Math.exp(-0.5 * Math.pow((x - 62.7) / 0.38, 2));
    trueBaseline.push({ x, y: halo });
    points.push({ x, y: halo + p1 + p2 + p3 });
  }
  return { points, trueBaseline, peakCenters };
}

describe('PhaseLab v1.2.0 — Pro XRD Workstation & Precision d-XRD v2', () => {
  it('SNIP and Anchor Spline baselines remove amorphous halo (>85% error reduction) while preserving peak centers within ±0.03°', () => {
    const { points, trueBaseline, peakCenters } = makeSyntheticHaloWithPeaks();

    // Baseline error before removal on non-peak background points
    const isBackground = (x: number) => peakCenters.every((c) => Math.abs(x - c) > 2.0);
    const rawBgRms = Math.sqrt(
      points
        .filter((p) => isBackground(p.x))
        .reduce((acc, p) => acc + p.y * p.y, 0) /
        points.filter((p) => isBackground(p.x)).length
    );

    const snipRes = applyXrdBaselineRemoval(points, 'snip', { snipWindow: 14 });
    const snipBgRms = Math.sqrt(
      snipRes.corrected
        .filter((p) => isBackground(p.x))
        .reduce((acc, p) => acc + p.y * p.y, 0) /
        snipRes.corrected.filter((p) => isBackground(p.x)).length
    );
    assert.ok(
      snipBgRms < rawBgRms * 0.15,
      `SNIP must reduce background RMS by >85% (raw=${rawBgRms.toFixed(1)}, snip=${snipBgRms.toFixed(1)})`
    );

    const splineRes = applyXrdBaselineRemoval(points, 'anchor-spline', { splineAnchors: 12 });
    const splineBgRms = Math.sqrt(
      splineRes.corrected
        .filter((p) => isBackground(p.x))
        .reduce((acc, p) => acc + p.y * p.y, 0) /
        splineRes.corrected.filter((p) => isBackground(p.x)).length
    );
    assert.ok(
      splineBgRms < rawBgRms * 0.15,
      `Anchor Spline must reduce background RMS by >85% (raw=${rawBgRms.toFixed(1)}, spline=${splineBgRms.toFixed(1)})`
    );

    // Check peak center preservation on the strongest peak at 25.3° (sitting right on the amorphous halo slope!)
    const lambda = RADIATION_WAVELENGTHS.Cu.lambdaAngstrom;
    const fitSnip = analyzePeakWindow({
      points: snipRes.corrected,
      minTwoTheta: 23.5,
      maxTwoTheta: 27.0,
      lambdaAngstrom: lambda,
      betaInstDeg: 0.08,
      correctionMode: 'gaussian',
      shapeFactorK: 0.9,
      model: 'gaussian',
      eta: 0.5,
    });
    assert.equal(fitSnip.valid, true);
    assert.ok(
      Math.abs(fitSnip.twoTheta0 - 25.3) <= 0.03,
      `SNIP peak center drifted too far: ${fitSnip.twoTheta0.toFixed(4)}° vs 25.3°`
    );

    const fitSpline = analyzePeakWindow({
      points: splineRes.corrected,
      minTwoTheta: 23.5,
      maxTwoTheta: 27.0,
      lambdaAngstrom: lambda,
      betaInstDeg: 0.08,
      correctionMode: 'gaussian',
      shapeFactorK: 0.9,
      model: 'gaussian',
      eta: 0.5,
    });
    assert.equal(fitSpline.valid, true);
    assert.ok(
      Math.abs(fitSpline.twoTheta0 - 25.3) <= 0.03,
      `Spline peak center drifted too far: ${fitSpline.twoTheta0.toFixed(4)}° vs 25.3°`
    );

    // Direct baseline sanity check
    assert.equal(computeSnipBaseline(points, 24).baseline.length, trueBaseline.length);
    assert.equal(computeAnchorSplineBaseline(points, 10).baseline.length, trueBaseline.length);
  });

  it('performs exact round-trip 2θ ↔ d ↔ Q conversions and signed √I transforms with zero NaNs', () => {
    const lambda = RADIATION_WAVELENGTHS.Cu.lambdaAngstrom;
    for (const tt of [10.0, 28.443, 47.303, 69.131, 88.025]) {
      const d = twoThetaToD(tt, lambda)!;
      const q = twoThetaToQ(tt, lambda)!;
      assert.ok(Number.isFinite(d) && d > 0);
      assert.ok(Number.isFinite(q) && q > 0);
      assert.ok(Math.abs(q - (2 * Math.PI) / d) < 1e-9);

      const ttFromD = dToTwoTheta(d, lambda)!;
      const ttFromQ = qToTwoTheta(q, lambda)!;
      assert.ok(Math.abs(ttFromD - tt) < 1e-8);
      assert.ok(Math.abs(ttFromQ - tt) < 1e-8);

      for (const mode of ['twoTheta', 'd', 'q'] as const) {
        const fwd = transformXrdX(tt, mode, lambda)!;
        const inv = inverseTransformXrdX(fwd, mode, lambda)!;
        assert.ok(Math.abs(inv - tt) < 1e-8, `Round-trip failed for ${mode} at ${tt}°`);
      }
    }

    // Signed sqrt round-trip including negative d-XRD residual intensities
    for (const y of [-250.5, -1, 0, 1, 144.25, 12000]) {
      const s = signedSqrt(y);
      assert.ok(Number.isFinite(s));
      const inv = inverseSignedSqrt(s);
      assert.ok(Math.abs(inv - y) < 1e-9, `signedSqrt round-trip failed for ${y}`);
    }
  });

  it('d-XRD v2: Anchor-Region pre-normalization recovers exact subtraction on 5× scaled support scan', () => {
    const grid: Point2D[] = [];
    const supRaw: Point2D[] = [];
    for (let tt = 10; tt <= 70 + 1e-9; tt += 0.1) {
      const x = Number(tt.toFixed(3));
      const supportSignal =
        250 * Math.exp(-0.5 * Math.pow((x - 22.0) / 3.5, 2)) +
        600 * Math.exp(-0.5 * Math.pow((x - 32.0) / 0.45, 2));
      const activeSignal = 420 * Math.exp(-0.5 * Math.pow((x - 43.3) / 0.4, 2));
      grid.push({ x, y: supportSignal + activeSignal });
      // Support scan acquired with 5× longer counting time
      supRaw.push({ x, y: supportSignal * 5.0 });
    }

    const fit = autoFitSupportSubtraction(grid, supRaw, {
      preNormMode: 'anchorMax',
      anchorWindow: [29, 35],
    });
    assert.ok(Math.abs(fit.scale - 1.0) < 0.05, `Expected k ≈ 1.0 after anchorMax pre-norm, got ${fit.scale}`);

    const evalRes = evaluateSupportSubtraction(grid, supRaw, {
      scale: fit.scale,
      shiftDeg: fit.shift,
      preNormMode: 'anchorMax',
      anchorWindow: [29, 35],
    });
    // Support peak at 32° should be cancelled out while active peak at 43.3° stays intact
    const at32 = evalRes.diffPoints.find((p) => Math.abs(p.x - 32.0) < 0.06)!;
    const at43 = evalRes.diffPoints.find((p) => Math.abs(p.x - 43.3) < 0.06)!;
    assert.ok(Math.abs(at32.y) < 35, `Support peak at 32° not suppressed: ${at32.y}`);
    assert.ok(Math.abs(at43.y - 420) < 30, `Active peak at 43.3° distorted: ${at43.y}`);
  });

  it('d-XRD v2: Range-Only tapered subtraction leaves out-of-range intensities untouched', () => {
    const cat: Point2D[] = [];
    const sup: Point2D[] = [];
    for (let tt = 10; tt <= 70 + 1e-9; tt += 0.2) {
      const x = Number(tt.toFixed(3));
      const sVal = 200;
      cat.push({ x, y: 500 });
      sup.push({ x, y: sVal });
    }
    const res = evaluateSupportSubtraction(cat, sup, {
      scale: 1.0,
      shiftDeg: 0,
      rangeWindow: [25, 45],
      rangeTaperDeg: 0.5,
    });
    const inside = res.diffPoints.find((p) => Math.abs(p.x - 35) < 0.11)!;
    const outsideLow = res.diffPoints.find((p) => Math.abs(p.x - 15) < 0.11)!;
    const outsideHigh = res.diffPoints.find((p) => Math.abs(p.x - 60) < 0.11)!;
    assert.ok(Math.abs(inside.y - 300) < 1e-6);
    assert.ok(Math.abs(outsideLow.y - 500) < 1e-6);
    assert.ok(Math.abs(outsideHigh.y - 500) < 1e-6);
  });

  it('d-XRD v2: Active-Phase Exclusion Zone (38–52°) prevents Pt/Cu/Ni active peak from biasing scale k', () => {
    const cat: Point2D[] = [];
    const sup: Point2D[] = [];
    for (let tt = 15; tt <= 75 + 1e-9; tt += 0.1) {
      const x = Number(tt.toFixed(3));
      const sVal =
        300 * Math.exp(-0.5 * Math.pow((x - 25.0) / 0.5, 2)) +
        450 * Math.exp(-0.5 * Math.pow((x - 45.0) / 1.2, 2)) +
        280 * Math.exp(-0.5 * Math.pow((x - 65.0) / 0.5, 2));
      const metalPeak = 700 * Math.exp(-0.5 * Math.pow((x - 44.5) / 0.7, 2));
      cat.push({ x, y: 0.85 * sVal + metalPeak });
      sup.push({ x, y: sVal });
    }

    const fitWithMask = autoFitSupportSubtraction(cat, sup, {
      exclusionZones: [PRESET_METAL_EXCLUSION_ZONE],
    });
    assert.ok(
      Math.abs(fitWithMask.scale - 0.85) < 0.03,
      `Expected masked k ≈ 0.85, got ${fitWithMask.scale}`
    );
  });

  it('d-XRD v2: Displacement + Strain alignment suppresses angle-dependent crystalline shift artifacts', () => {
    const cat: Point2D[] = [];
    const sup: Point2D[] = [];
    const trueS = 0.18; // deg·cos(theta)
    const trueEps = 0.0025; // strain
    const peakList = [
      { c: 20.0, a: 700 },
      { c: 42.0, a: 900 },
      { c: 68.0, a: 650 },
    ];
    for (let tt = 12; tt <= 78 + 1e-9; tt += 0.08) {
      const x = Number(tt.toFixed(4));
      let ySup = 20;
      let yCat = 20;
      for (const pk of peakList) {
        const thetaRad = ((pk.c / 2) * Math.PI) / 180;
        const shift = trueS * Math.cos(thetaRad) + (360 / Math.PI) * trueEps * Math.tan(thetaRad);
        ySup += pk.a * Math.exp(-0.5 * Math.pow((x - pk.c) / 0.22, 2));
        yCat += pk.a * Math.exp(-0.5 * Math.pow((x - (pk.c + shift)) / 0.22, 2));
      }
      sup.push({ x, y: ySup });
      cat.push({ x, y: yCat });
    }

    const rigidFit = autoFitSupportSubtraction(cat, sup, { alignmentModel: 'rigid' });
    const strainFit = autoFitSupportSubtraction(cat, sup, {
      alignmentModel: 'displacement-strain',
    });

    assert.ok(
      strainFit.residualRms < rigidFit.residualRms * 0.45,
      `Displacement+Strain RMS (${strainFit.residualRms.toFixed(2)}) should be much lower than rigid RMS (${rigidFit.residualRms.toFixed(2)})`
    );
  });

  it('d-XRD v2: Triggers deep-negative misalignment warning (>5% peak max) on Bare LiCoO2 +0.08° shift', () => {
    const licoo2 = XRD_PRESETS.find((p) => p.id === 'licoo2') ?? XRD_PRESETS[0];
    const bare = XRD_SUPPORT_PRESETS.find((p) => p.id === 'bare-licoo2')!;
    const evalRes = evaluateSupportSubtraction(licoo2.points, bare.points, {
      scale: 1.0,
      shiftDeg: 0.08,
      clampNegative: false,
    });
    assert.ok(evalRes.deepNegativeRatio > DEEP_NEGATIVE_RATIO_THRESHOLD);
    assert.ok(evalRes.overSubtractionWarning !== null);
  });

  it('fits asymmetric peaks with Split Pseudo-Voigt (FWHM_L, FWHM_R, Asym), R_wp %, Integral Breadth β_int, and COD FOM %', () => {
    // Generate synthetic asymmetric low-angle diffraction peak (left tail broader than right)
    const pts: Point2D[] = [];
    const center = 22.5;
    const sigmaL = 0.42;
    const sigmaR = 0.22;
    for (let tt = 19.5; tt <= 25.5 + 1e-9; tt += 0.04) {
      const x = Number(tt.toFixed(4));
      const s = x < center ? sigmaL : sigmaR;
      const y = 30 + 1200 * Math.exp(-0.5 * Math.pow((x - center) / s, 2));
      pts.push({ x, y });
    }

    const lambda = RADIATION_WAVELENGTHS.Cu.lambdaAngstrom;
    const fitSym = analyzePeakWindow({
      points: pts,
      minTwoTheta: 19.8,
      maxTwoTheta: 25.2,
      lambdaAngstrom: lambda,
      betaInstDeg: 0.08,
      correctionMode: 'gaussian',
      shapeFactorK: 0.9,
      model: 'pseudo-voigt',
      eta: 0.2,
    });
    const fitSplit = analyzePeakWindow({
      points: pts,
      minTwoTheta: 19.8,
      maxTwoTheta: 25.2,
      lambdaAngstrom: lambda,
      betaInstDeg: 0.08,
      correctionMode: 'gaussian',
      shapeFactorK: 0.9,
      model: 'split-pseudo-voigt',
      eta: 0.2,
    });

    assert.equal(fitSplit.valid, true);
    assert.ok(fitSplit.fwhmLeft !== undefined && fitSplit.fwhmRight !== undefined);
    assert.ok(
      fitSplit.fwhmLeft! > fitSplit.fwhmRight! * 1.4,
      `Expected FWHM_L > 1.4 * FWHM_R, got L=${fitSplit.fwhmLeft}, R=${fitSplit.fwhmRight}`
    );
    assert.ok(fitSplit.asymmetryIndex !== undefined && fitSplit.asymmetryIndex > 1.4);
    assert.ok(fitSplit.rWpPct < fitSym.rWpPct, `Split PV R_wp (${fitSplit.rWpPct}%) should beat symmetric PV (${fitSym.rWpPct}%)`);
    assert.ok(fitSplit.integralBreadthDeg > 0 && Number.isFinite(fitSplit.integralBreadthDeg));

    // Integral breadth broadening input produces slightly smaller Scherrer D than FWHM for Gaussian/PV peaks (since β_int >= FWHM)
    const fitIntBreadth = analyzePeakWindow({
      points: pts,
      minTwoTheta: 19.8,
      maxTwoTheta: 25.2,
      lambdaAngstrom: lambda,
      betaInstDeg: 0.08,
      correctionMode: 'gaussian',
      shapeFactorK: 0.9,
      model: 'split-pseudo-voigt',
      eta: 0.2,
      broadeningInput: 'integral-breadth',
    });
    assert.ok(
      fitIntBreadth.scherrerSizeNm !== null &&
        fitSplit.scherrerSizeNm !== null &&
        fitIntBreadth.scherrerSizeNm <= fitSplit.scherrerSizeNm
    );

    // Intensity-weighted COD FOM %
    const fomHigh = computePhaseMatchScore(
      [
        { twoTheta: 25.3, intensity: 100 },
        { twoTheta: 48.0, intensity: 40 },
        { twoTheta: 55.1, intensity: 20 },
      ],
      [25.31, 48.02, 55.08],
      0.25,
      [100, 38, 22]
    );
    assert.ok(fomHigh.fomPct >= 90, `Expected FOM >= 90%, got ${fomHigh.fomPct}%`);
    assert.equal(fomHigh.matched, 3);
  });

  it('maintains v1.0/v1.1 .phaselab.json backward compatibility and neutral v1.2.0 defaults', () => {
    assert.equal(PHASELAB_VERSION, 'PhaseLab v1.2.0');

    const defaults = createDefaultModulesState();
    const derived = deriveAllWorkspaceResults(defaults);
    assert.equal(defaults.xrd.xAxisMode, 'twoTheta');
    assert.equal(defaults.xrd.yScaleMode, 'linear');
    assert.equal(defaults.xrd.normalizationMode, 'none');
    assert.equal(defaults.xrd.cropEnabled, false);
    assert.equal(defaults.xrd.baselineMode, 'none');
    assert.equal(defaults.xrd.supportSubtraction.alignmentModel, 'rigid');
    assert.ok(derived.xrd.peakAnalysis.valid);

    // Simulate legacy v1.1.0 JSON without v1.2.0 fields
    const rawJson = serializeWorkspaceToJson({
      sampleMetadata: createDefaultSampleMetadata(),
      modules: defaults,
      kpis: derived.kpis,
    });
    const parsedObj = JSON.parse(rawJson);
    parsedObj.appVersion = 'PhaseLab v1.1.0';
    delete parsedObj.modules.xrd.xAxisMode;
    delete parsedObj.modules.xrd.yScaleMode;
    delete parsedObj.modules.xrd.normalizationMode;
    delete parsedObj.modules.xrd.cropEnabled;
    delete parsedObj.modules.xrd.snipWindow;
    delete parsedObj.modules.xrd.supportSubtraction.alignmentModel;
    delete parsedObj.modules.xrd.supportSubtraction.exclusionZones;
    parsedObj.modules.xrd.normalize = true; // legacy flag

    const hydrated = parseWorkspaceJson(JSON.stringify(parsedObj));
    assert.equal(hydrated.ok, true);
    if (hydrated.ok) {
      assert.equal(hydrated.session.modules.xrd.xAxisMode, 'twoTheta');
      assert.equal(hydrated.session.modules.xrd.yScaleMode, 'linear');
      assert.equal(hydrated.session.modules.xrd.normalizationMode, 'minmax01');
      assert.deepEqual(hydrated.session.modules.xrd.supportSubtraction.exclusionZones, []);
      assert.equal(hydrated.session.modules.xrd.supportSubtraction.alignmentModel, 'rigid');
    }
  });
});
