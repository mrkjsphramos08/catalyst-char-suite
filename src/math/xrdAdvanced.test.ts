import test from 'node:test';
import assert from 'node:assert/strict';

import {
  RADIATION_WAVELENGTHS,
  applySavitzkyGolaySmoothing,
  stripKAlpha2Rachinger,
  detectXrdPeaks,
  computePhaseMatchScore,
  refineLatticeParameters,
  computePeakIntensityRatio,
  deconvolvePeakWindow,
  computeCrystallinityIndex,
  evalPeakProfile,
  parseHklString,
  computeDSpacing,
} from './xrd';
import { XRD_PRESETS } from '../data/presets';

test('Savitzky-Golay quadratic smoothing preserves peak center and reduces noise', () => {
  const xs = Array.from({ length: 201 }, (_, i) => 30 + i * 0.05); // 30 to 40 deg
  const clean = xs.map((x) => ({
    x,
    y: 100 + evalPeakProfile(x, 35.0, 0.5, 2000, 'gaussian', 0),
  }));
  // Deterministic alternating noise
  const noisy = clean.map((p, idx) => ({
    x: p.x,
    y: p.y + (idx % 2 === 0 ? 45 : -45),
  }));

  const sm9 = applySavitzkyGolaySmoothing(noisy, 9);
  assert.equal(sm9.length, noisy.length);

  // Peak center stays at 35.0 deg
  let maxPt = sm9[0];
  for (const p of sm9) if (p.y > maxPt.y) maxPt = p;
  assert.ok(Math.abs(maxPt.x - 35.0) <= 0.05, `Peak shifted to ${maxPt.x}`);

  // Baseline noise variance drops dramatically
  const rawBase = noisy.slice(0, 40).map((p) => p.y - 100);
  const smBase = sm9.slice(5, 40).map((p) => p.y - 100);
  const rms = (arr: number[]) => Math.sqrt(arr.reduce((s, v) => s + v * v, 0) / arr.length);
  assert.ok(rms(smBase) < rms(rawBase) * 0.35, 'SG 9-pt should reduce high-frequency noise');

  // Exact degree-2 polynomial preservation on interior points
  const quad = xs.map((x) => ({ x, y: 2 * x * x - 10 * x + 5 }));
  const sm15 = applySavitzkyGolaySmoothing(quad, 15);
  for (let i = 10; i < quad.length - 10; i++) {
    assert.ok(Math.abs(sm15[i].y - quad[i].y) < 1e-6);
  }
});

test('Rachinger K-alpha2 stripping removes synthetic 0.5x K-alpha2 doublet for Cu, Co, Mo', () => {
  for (const rad of ['Cu', 'Co', 'Mo'] as const) {
    const { lambda1Angstrom, lambda2Angstrom } = RADIATION_WAVELENGTHS[rad];
    const x1 = 45.0; // K-alpha1 peak center
    const theta1 = (x1 * Math.PI) / 360;
    const x2 = (360 / Math.PI) * Math.asin((lambda2Angstrom / lambda1Angstrom) * Math.sin(theta1));

    const pts = Array.from({ length: 401 }, (_, i) => {
      const x = 42 + i * 0.015;
      const y1 = evalPeakProfile(x, x1, 0.12, 1000, 'gaussian', 0);
      const y2 = 0.5 * evalPeakProfile(x, x2, 0.12, 1000, 'gaussian', 0);
      return { x, y: 50 + y1 + y2 };
    });

    const stripped = stripKAlpha2Rachinger(pts, rad);
    const atAlpha1 = stripped.reduce((best, p) =>
      Math.abs(p.x - x1) < Math.abs(best.x - x1) ? p : best
    );
    const atAlpha2 = stripped.reduce((best, p) =>
      Math.abs(p.x - x2) < Math.abs(best.x - x2) ? p : best
    );

    const expectedAlpha1AtX2 = 50 + evalPeakProfile(atAlpha2.x, x1, 0.12, 1000, 'gaussian', 0);

    // K-alpha1 preserved (~1050), K-alpha2 shoulder stripped to match true K-alpha1 tail
    assert.ok(atAlpha1.y > 950, `${rad}: alpha1 peak should stay strong (${atAlpha1.y})`);
    assert.ok(
      Math.abs(atAlpha2.y - expectedAlpha1AtX2) < 25,
      `${rad}: alpha2 shoulder (${atAlpha2.y}) should match pure K-alpha1 (${expectedAlpha1AtX2})`
    );
  }
});

test('Auto-peak finder detects LiCoO2 reflections and computes accurate Phase Match Score', () => {
  const lco = XRD_PRESETS[0]; // LiCoO2
  const peaks = detectXrdPeaks({
    points: lco.points,
    prominencePct: 8,
    lambdaAngstrom: 1.5406,
    betaInstDeg: 0.08,
    correctionMode: 'gaussian',
    shapeFactorK: 0.9,
    model: 'pseudo-voigt',
    eta: 0.5,
  });

  assert.ok(peaks.length >= 6, `Expected >=6 LiCoO2 peaks, got ${peaks.length}`);
  assert.ok(peaks.some((p) => Math.abs(p.twoTheta - 18.92) < 0.2), 'Should detect (003) near 18.92°');
  assert.ok(peaks.some((p) => Math.abs(p.twoTheta - 45.22) < 0.2), 'Should detect (104) near 45.22°');

  // High match score against LiCoO2 reference sticks
  const refSticks = lco.referenceSticks.map((s) => ({
    twoTheta: s.twoThetaCu,
    intensity: s.relIntensity * 100,
  }));
  const expTwoThetas = peaks.map((p) => p.twoTheta);
  const match = computePhaseMatchScore(refSticks, expTwoThetas, 0.25);
  assert.ok(match.scorePct >= 70, `Expected high LiCoO2 self-match, got ${match.scorePct}%`);

  // Low match score against an unrelated set of peaks
  const mismatch = computePhaseMatchScore(
    [
      { twoTheta: 25.0, intensity: 100 },
      { twoTheta: 33.0, intensity: 80 },
      { twoTheta: 52.0, intensity: 60 },
      { twoTheta: 55.0, intensity: 5 }, // < 10% should be excluded
    ],
    expTwoThetas,
    0.25
  );
  assert.equal(mismatch.total, 3);
  assert.equal(mismatch.scorePct, 0);
});

test('Lattice parameter refinement accurately solves Cubic, Hexagonal, Tetragonal, and Orthorhombic cells', () => {
  const lambda = 1.5406;
  const makePeak = (id: string, h: number, k: number, l: number, d: number) => ({
    id,
    label: `(${h}${k}${l})`,
    h,
    k,
    l,
    dSpacing: d,
    twoTheta0: (360 / Math.PI) * Math.asin(lambda / (2 * d)),
  });

  // 1. Cubic NiO: a = 4.1770 A
  const aCube = 4.177;
  const cubicPeaks = [
    [1, 1, 1],
    [2, 0, 0],
    [2, 2, 0],
    [3, 1, 1],
  ].map(([h, k, l], i) => makePeak(`c${i}`, h, k, l, aCube / Math.sqrt(h * h + k * k + l * l)));
  const resCube = refineLatticeParameters(cubicPeaks, 'cubic', lambda);
  assert.equal(resCube.valid, true);
  assert.ok(Math.abs(resCube.a! - aCube) < 1e-4);
  assert.ok(Math.abs(resCube.volume! - aCube ** 3) < 1e-2);
  assert.ok(resCube.rmseDeg! < 1e-4);

  // 2. Hexagonal LiCoO2: a = 2.8160 A, c = 14.0540 A
  const aHex = 2.816;
  const cHex = 14.054;
  const hexPeaks = [
    [0, 0, 3],
    [1, 0, 1],
    [1, 0, 4],
    [1, 0, 8],
    [1, 1, 0],
  ].map(([h, k, l], i) => {
    const invD2 = (4 / 3) * (h * h + h * k + k * k) / (aHex * aHex) + (l * l) / (cHex * cHex);
    return makePeak(`h${i}`, h, k, l, 1 / Math.sqrt(invD2));
  });
  const resHex = refineLatticeParameters(hexPeaks, 'hexagonal', lambda);
  assert.equal(resHex.valid, true);
  assert.ok(Math.abs(resHex.a! - aHex) < 1e-4);
  assert.ok(Math.abs(resHex.c! - cHex) < 1e-4);
  assert.ok(Math.abs(resHex.cOverA! - cHex / aHex) < 1e-4);
  assert.ok(Math.abs(resHex.volume! - (Math.sqrt(3) / 2) * aHex * aHex * cHex) < 1e-2);

  // 3. Tetragonal Anatase TiO2: a = 3.785 A, c = 9.514 A
  const aTet = 3.785;
  const cTet = 9.514;
  const tetPeaks = [
    [1, 0, 1],
    [0, 0, 4],
    [2, 0, 0],
    [1, 0, 5],
  ].map(([h, k, l], i) => {
    const invD2 = (h * h + k * k) / (aTet * aTet) + (l * l) / (cTet * cTet);
    return makePeak(`t${i}`, h, k, l, 1 / Math.sqrt(invD2));
  });
  const resTet = refineLatticeParameters(tetPeaks, 'tetragonal', lambda);
  assert.equal(resTet.valid, true);
  assert.ok(Math.abs(resTet.a! - aTet) < 1e-4);
  assert.ok(Math.abs(resTet.c! - cTet) < 1e-4);

  // 4. Orthorhombic LiFePO4: a = 4.70 A, b = 10.33 A, c = 6.01 A
  const aO = 4.7;
  const bO = 10.33;
  const cO = 6.01;
  const orthoPeaks = [
    [1, 0, 1],
    [0, 2, 0],
    [1, 1, 1],
    [2, 1, 1],
    [0, 0, 2],
  ].map(([h, k, l], i) => {
    const invD2 = (h * h) / (aO * aO) + (k * k) / (bO * bO) + (l * l) / (cO * cO);
    return makePeak(`o${i}`, h, k, l, 1 / Math.sqrt(invD2));
  });
  const resOrtho = refineLatticeParameters(orthoPeaks, 'orthorhombic', lambda);
  assert.equal(resOrtho.valid, true);
  assert.ok(Math.abs(resOrtho.a! - aO) < 1e-4);
  assert.ok(Math.abs(resOrtho.b! - bO) < 1e-4);
  assert.ok(Math.abs(resOrtho.c! - cO) < 1e-4);
  assert.ok(Math.abs(resOrtho.volume! - aO * bO * cO) < 1e-2);

  assert.deepEqual(parseHklString('(003)'), { h: 0, k: 0, l: 3 });
  assert.deepEqual(parseHklString('(-1 1 2)'), { h: -1, k: 1, l: 2 });
});

test('Multi-peak deconvolution resolves 2 overlapping peaks with R^2 > 0.998 and areaPct summing to 100%', () => {
  const pts = Array.from({ length: 161 }, (_, i) => {
    const x = 37.0 + i * 0.025; // 37.0 to 41.0 deg
    const p1 = evalPeakProfile(x, 38.4, 0.32, 1200, 'pseudo-voigt', 0.4);
    const p2 = evalPeakProfile(x, 39.1, 0.36, 900, 'pseudo-voigt', 0.6);
    return { x, y: 120 + p1 + p2 };
  });

  const dec = deconvolvePeakWindow({
    points: pts,
    minTwoTheta: 37.2,
    maxTwoTheta: 40.6,
    peakCount: 2,
    lambdaAngstrom: 1.5406,
    model: 'pseudo-voigt',
    initialEta: 0.5,
    betaInstDeg: 0.08,
    correctionMode: 'gaussian',
    shapeFactorK: 0.9,
  });

  assert.equal(dec.valid, true);
  assert.equal(dec.components.length, 2);
  assert.ok(dec.fitRSquared > 0.998, `Expected R^2 > 0.998, got ${dec.fitRSquared}`);
  assert.ok(Math.abs(dec.components[0].twoTheta0 - 38.4) < 0.04);
  assert.ok(Math.abs(dec.components[1].twoTheta0 - 39.1) < 0.04);
  const pctSum = dec.components.reduce((s, c) => s + c.areaPct, 0);
  assert.ok(Math.abs(pctSum - 100) < 1e-6);
  assert.ok(Math.abs(dec.components[0].dSpacing - computeDSpacing(38.4, 1.5406)!) < 0.01);
});

test('Peak intensity ratio and Crystallinity Index compute accurate physical metrics', () => {
  const ratio = computePeakIntensityRatio(
    { amplitude: 5000, area: 1400, label: '(003)' },
    { amplitude: 3200, area: 1000, label: '(104)' }
  );
  assert.equal(ratio.valid, true);
  assert.ok(Math.abs(ratio.heightRatio! - 1.5625) < 1e-6);
  assert.ok(Math.abs(ratio.areaRatio! - 1.4) < 1e-6);
  assert.equal(ratio.isLayered003To104, true);

  const lcoCi = computeCrystallinityIndex(XRD_PRESETS[0].points); // sharp crystalline LiCoO2
  const ptcCi = computeCrystallinityIndex(XRD_PRESETS[3].points); // Pt/C with broad amorphous carbon halo
  assert.equal(lcoCi.valid, true);
  assert.equal(ptcCi.valid, true);
  assert.ok(lcoCi.ciPct > ptcCi.ciPct, `Expected LiCoO2 CI (${lcoCi.ciPct}%) > Pt/C CI (${ptcCi.ciPct}%)`);
});
