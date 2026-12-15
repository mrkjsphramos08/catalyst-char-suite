import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RAMAN_PRESETS,
  computeCancadoLaNm,
  computeModPolyBaseline,
  computeRamanBandRatio,
  deconvolveRamanWindow,
  detectRamanPeaks,
  preprocessRamanSpectrum,
} from './raman';
import {
  FTIR_FUNCTIONAL_GROUPS,
  FTIR_PRESETS,
  absorbanceToTransmittance,
  analyzeFtirBandWindow,
  detectFtirBands,
  preprocessFtirSpectrum,
  suggestFtirFunctionalGroup,
  transmittanceToAbsorbance,
} from './ftir';

test('Raman ModPoly removes broad fluorescence background while preserving D/G/2D peaks', () => {
  const rgo = RAMAN_PRESETS.find((p) => p.id === 'rgo');
  assert.ok(rgo, 'Expected rGO preset');

  const rawMin = Math.min(...rgo.points.map((p) => p.y));
  assert.ok(rawMin > 100, `Expected non-trivial fluorescence background, got min=${rawMin}`);

  const base = computeModPolyBaseline(rgo.points, 3);
  assert.equal(base.corrected.length, rgo.points.length);

  // Off-peak quiet region near 900-1050 cm⁻¹ should drop by >85% after ModPoly removal
  const rawQuiet = rgo.points.filter((p) => p.x >= 900 && p.x <= 1050);
  const rawAvgQuiet = rawQuiet.reduce((acc, p) => acc + p.y, 0) / rawQuiet.length;
  const quietRegion = base.corrected.filter((p) => p.x >= 900 && p.x <= 1050);
  const avgQuiet = quietRegion.reduce((acc, p) => acc + p.y, 0) / quietRegion.length;
  assert.ok(
    avgQuiet < rawAvgQuiet * 0.15,
    `Expected >85% fluorescence reduction in quiet region (raw=${rawAvgQuiet.toFixed(1)}, corr=${avgQuiet.toFixed(1)})`
  );

  // D and G bands should remain prominent
  const dRegionMax = Math.max(
    ...base.corrected.filter((p) => p.x >= 1320 && p.x <= 1380).map((p) => p.y)
  );
  const gRegionMax = Math.max(
    ...base.corrected.filter((p) => p.x >= 1560 && p.x <= 1615).map((p) => p.y)
  );
  assert.ok(dRegionMax > 400, `D band should remain tall after ModPoly, got ${dRegionMax}`);
  assert.ok(gRegionMax > 400, `G band should remain tall after ModPoly, got ${gRegionMax}`);
});

test('Raman 2-peak Pseudo-Voigt deconvolution accurately resolves rGO D and G bands', () => {
  const rgo = RAMAN_PRESETS.find((p) => p.id === 'rgo')!;
  const pre = preprocessRamanSpectrum(rgo.points, {
    sgWindow: 5,
    baselineMode: 'modpoly',
    modPolyDegree: 3,
    normalize: false,
  });

  const deconv = deconvolveRamanWindow({
    points: pre.processed,
    minShift: 1120,
    maxShift: 1780,
    peakCount: 2,
    model: 'pseudo-voigt',
    initialEta: 0.7,
  });

  assert.equal(deconv.valid, true, deconv.error);
  assert.equal(deconv.components.length, 2);
  assert.ok(deconv.fitRSquared > 0.985, `Expected R² > 0.985, got ${deconv.fitRSquared}`);

  const sortedCenters = deconv.components.map((c) => c.shift0).sort((a, b) => a - b);
  assert.ok(Math.abs(sortedCenters[0] - 1350) < 12, `Expected D band ~1350, got ${sortedCenters[0]}`);
  assert.ok(Math.abs(sortedCenters[1] - 1585) < 12, `Expected G band ~1585, got ${sortedCenters[1]}`);
});

test('Cançado equation scales with λ_L^4 and (I_D/I_G)^-1', () => {
  // Exact formula: La (nm) = (2.4e-10) * lambda_L^4 * (I_D / I_G)^(-1)
  const la532 = computeCancadoLaNm(532, 1.0);
  const la633 = computeCancadoLaNm(633, 1.0);
  const laHalf = computeCancadoLaNm(532, 2.0);

  assert.ok(la532 !== null && Math.abs(la532 - 2.4e-10 * Math.pow(532, 4)) < 1e-6);
  assert.ok(la633 !== null && la532 !== null && la633 > la532 * 1.9);
  assert.ok(laHalf !== null && la532 !== null && Math.abs(laHalf - la532 / 2) < 1e-6);

  // End-to-end auto-peak detection + Cançado on rGO
  const rgo = RAMAN_PRESETS.find((p) => p.id === 'rgo')!;
  const pre = preprocessRamanSpectrum(rgo.points, {
    sgWindow: 0,
    baselineMode: 'modpoly',
    modPolyDegree: 3,
    normalize: false,
  });
  const peaks = detectRamanPeaks({
    points: pre.processed,
    prominencePct: 8,
    referenceModes: rgo.referenceModes,
  });
  const dPeak = peaks.find((p) => p.shiftCm >= 1300 && p.shiftCm <= 1400) ?? null;
  const gPeak = peaks.find((p) => p.shiftCm >= 1550 && p.shiftCm <= 1620) ?? null;
  assert.ok(dPeak && gPeak, 'Expected both D and G bands detected on rGO');

  const ratio = computeRamanBandRatio(dPeak, gPeak, 532);
  assert.equal(ratio.valid, true);
  assert.equal(ratio.isCarbonDGRatio, true);
  assert.ok(ratio.laNm !== null && ratio.laNm > 5 && ratio.laNm < 80);
});

test('Raman auto-peak detection finds Co3O4 and TiO2 Anatase signature modes', () => {
  const co3o4 = RAMAN_PRESETS.find((p) => p.id === 'raman-co3o4')!;
  const preCo = preprocessRamanSpectrum(co3o4.points, {
    sgWindow: 0,
    baselineMode: 'modpoly',
    modPolyDegree: 3,
    normalize: false,
  });
  const coPeaks = detectRamanPeaks({
    points: preCo.processed,
    prominencePct: 8,
    referenceModes: co3o4.referenceModes,
  });
  assert.ok(
    coPeaks.some((p) => Math.abs(p.shiftCm - 691) < 10),
    'Expected Co3O4 A1g (~691 cm⁻¹) detected'
  );

  const tio2 = RAMAN_PRESETS.find((p) => p.id === 'raman-tio2')!;
  const preTi = preprocessRamanSpectrum(tio2.points, {
    sgWindow: 0,
    baselineMode: 'modpoly',
    modPolyDegree: 3,
    normalize: false,
  });
  const tiPeaks = detectRamanPeaks({
    points: preTi.processed,
    prominencePct: 6,
    referenceModes: tio2.referenceModes,
  });
  assert.ok(
    tiPeaks.some((p) => Math.abs(p.shiftCm - 144) < 8),
    'Expected TiO2 Anatase Eg (~144 cm⁻¹) detected'
  );
});

test('FTIR %T <-> Absorbance Beer-Lambert conversion is exact and safely clamped', () => {
  assert.ok(Math.abs(transmittanceToAbsorbance(100) - 0) < 1e-9);
  assert.ok(Math.abs(transmittanceToAbsorbance(10) - 1.0) < 1e-9);
  assert.ok(Math.abs(transmittanceToAbsorbance(1) - 2.0) < 1e-9);
  assert.ok(Math.abs(transmittanceToAbsorbance(0) - 4.0) < 1e-9); // clamped at 0.01%
  assert.ok(Math.abs(absorbanceToTransmittance(1.0) - 10.0) < 1e-9);
  assert.ok(Math.abs(absorbanceToTransmittance(transmittanceToAbsorbance(37.5)) - 37.5) < 1e-6);
});

test('FTIR auto-detect finds downward %T troughs and upward Absorbance peaks consistently', () => {
  const silica = FTIR_PRESETS.find((p) => p.id === 'silica-sio2')!;
  assert.equal(FTIR_FUNCTIONAL_GROUPS.length, 7);

  const preT = preprocessFtirSpectrum(silica.points, {
    inputMode: 'transmittance',
    displayMode: 'transmittance',
    baselineMode: 'none',
    sgWindow: 0,
  });
  const bandsT = detectFtirBands(preT.displayPts, {
    displayMode: 'transmittance',
    prominencePct: 8,
  });

  const preA = preprocessFtirSpectrum(silica.points, {
    inputMode: 'transmittance',
    displayMode: 'absorbance',
    baselineMode: 'linear',
    sgWindow: 0,
  });
  const bandsA = detectFtirBands(preA.displayPts, {
    displayMode: 'absorbance',
    prominencePct: 8,
  });

  // Both modes must identify the strong Si-O-Si (~1095 cm⁻¹) and O-H (~3420 cm⁻¹) bands
  const sioT = bandsT.find((b) => Math.abs(b.wavenumber - 1095) < 20);
  const sioA = bandsA.find((b) => Math.abs(b.wavenumber - 1095) < 20);
  assert.ok(sioT, 'Expected Si-O-Si band detected in %T mode');
  assert.ok(sioA, 'Expected Si-O-Si band detected in Absorbance mode');
  assert.equal(sioT.suggestedGroup, 'C–O / Si–O–Si');
  assert.equal(sioA.suggestedGroup, 'C–O / Si–O–Si');
  assert.ok(sioT.intensity < 25, `Expected deep %T trough (<25%T), got ${sioT.intensity}`);
  assert.ok(sioA.intensity > 0.7, `Expected strong Absorbance peak (>0.7 A), got ${sioA.intensity}`);

  // Integrated trapezoidal area in Absorbance mode must be positive and physical
  const analysis = analyzeFtirBandWindow(preA.displayPts, preA.absorbancePts, {
    minCm: 920,
    maxCm: 1290,
    displayMode: 'absorbance',
  });
  assert.ok(analysis !== null);
  assert.ok(Math.abs(analysis.centerCm - 1095) < 16);
  assert.ok(analysis.fwhmCm > 70 && analysis.fwhmCm < 220);
  assert.ok(
    analysis.integratedAreaAbsCm > 60 && analysis.integratedAreaAbsCm < 350,
    `Expected realistic integrated area (Abs·cm⁻¹), got ${analysis.integratedAreaAbsCm}`
  );
  assert.equal(analysis.suggestedGroup, 'C–O / Si–O–Si');
});

test('FTIR functional-group suggestion matches Co3O4 M-O and GO carbonyl bands', () => {
  assert.equal(suggestFtirFunctionalGroup(3420), 'O–H');
  assert.equal(suggestFtirFunctionalGroup(2925), 'C–H');
  assert.equal(suggestFtirFunctionalGroup(1728), 'C=O');
  assert.equal(suggestFtirFunctionalGroup(1620), 'C=C / H₂O');
  assert.equal(suggestFtirFunctionalGroup(1410), 'CO₃²⁻');
  assert.equal(suggestFtirFunctionalGroup(1095), 'C–O / Si–O–Si');
  assert.equal(suggestFtirFunctionalGroup(570), 'M–O');

  const co3o4 = FTIR_PRESETS.find((p) => p.id === 'co3o4-spinel-ftir')!;
  const preCo = preprocessFtirSpectrum(co3o4.points, {
    inputMode: 'transmittance',
    displayMode: 'transmittance',
    baselineMode: 'none',
    sgWindow: 0,
  });
  const coBands = detectFtirBands(preCo.displayPts, {
    displayMode: 'transmittance',
    prominencePct: 8,
  });
  assert.ok(
    coBands.some((b) => Math.abs(b.wavenumber - 662) < 15 && b.suggestedGroup === 'M–O'),
    'Expected Co3O4 662 cm⁻¹ M-O band'
  );
  assert.ok(
    coBands.some((b) => Math.abs(b.wavenumber - 570) < 15 && b.suggestedGroup === 'M–O'),
    'Expected Co3O4 570 cm⁻¹ M-O band'
  );
});
