import test from 'node:test';
import assert from 'node:assert/strict';

import { ordinaryLeastSquares, interpolateXAtY, safeLog10, safeSqrt } from './regression';
import { parseTabularData, extractXYColumns } from './parser';
import {
  RADIATION_WAVELENGTHS,
  convertTwoThetaWavelength,
  computeDSpacing,
  subtractPiecewiseLinearBaseline,
  normalizePattern,
  analyzePeakWindow,
  createWhPeakEntry,
  computeWilliamsonHall,
} from './xrd';
import { analyzeTaucPlot, kubelkaMunk, wavelengthToEv } from './tauc';
import { analyzeBetIsotherm } from './bet';
import { analyzeLsvData } from './lsv';
import { XRD_PRESETS, TAUC_PRESETS, BET_PRESETS, LSV_PRESETS } from '../data/presets';

test('regression OLS handles exact line and guards invalid inputs', () => {
  const res = ordinaryLeastSquares([
    { x: 1, y: 3 },
    { x: 2, y: 5 },
    { x: 3, y: 7 },
    { x: 4, y: 9 },
  ]);
  assert.equal(res.valid, true);
  assert.ok(Math.abs(res.slope - 2) < 1e-9);
  assert.ok(Math.abs(res.intercept - 1) < 1e-9);
  assert.ok(Math.abs(res.rSquared - 1) < 1e-9);

  const single = ordinaryLeastSquares([{ x: 1, y: 2 }]);
  assert.equal(single.valid, false);

  const flatX = ordinaryLeastSquares([
    { x: 5, y: 1 },
    { x: 5, y: 3 },
  ]);
  assert.equal(flatX.valid, false);

  assert.equal(safeLog10(0), null);
  assert.equal(safeLog10(-5), null);
  assert.equal(safeSqrt(-0.01), null);
  assert.equal(interpolateXAtY([{ x: 0, y: 0 }, { x: 10, y: 20 }], 10), 5);
});

test('universal parser skips non-numeric headers, detects delimiters, and rejects malformed data', () => {
  const csvWithHeaders = `
# Instrument: Rigaku MiniFlex
Sample: LiCoO2
2theta_deg, Intensity_cps, Background
10.0, 120.5, 100.0
10.5, 130.2, 99.5
11.0, 140.8, 99.0
`;
  const parsed = parseTabularData(csvWithHeaders);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.table.columnCount, 3);
    assert.equal(parsed.table.rows.length, 3);
    assert.equal(parsed.table.headers[0], '2theta_deg');
    const xy = extractXYColumns(parsed.table, 0, 2);
    assert.equal(xy.length, 3);
    assert.equal(xy[1].y, 99.5);
  }

  const xyWhitespace = `
Header metadata line
15.0   450.0
16.0   520.0
17.0   610.0
`;
  const parsedXY = parseTabularData(xyWhitespace);
  assert.equal(parsedXY.ok, true);
  if (parsedXY.ok) {
    assert.equal(parsedXY.table.columnCount, 2);
    assert.equal(parsedXY.table.rows.length, 3);
  }

  const empty = parseTabularData('   \n  ');
  assert.equal(empty.ok, false);

  const malformed = parseTabularData('foo,bar\nbaz,qux\nnot,numbers');
  assert.equal(malformed.ok, false);
});

test('XRD Bragg conversion preserves d-spacing, Scherrer and Williamson-Hall compute accurately', () => {
  const cu = RADIATION_WAVELENGTHS.Cu.lambdaAngstrom;
  const co = RADIATION_WAVELENGTHS.Co.lambdaAngstrom;
  const twoThetaCu = 18.92;
  const twoThetaCo = convertTwoThetaWavelength(twoThetaCu, cu, co);
  assert.ok(twoThetaCo !== null);

  const dCu = computeDSpacing(twoThetaCu, cu)!;
  const dCo = computeDSpacing(twoThetaCo!, co)!;
  assert.ok(Math.abs(dCu - dCo) < 1e-6);

  const licoo2 = XRD_PRESETS[0];
  const baseSub = subtractPiecewiseLinearBaseline(licoo2.points);
  assert.equal(baseSub.length, licoo2.points.length);
  const norm = normalizePattern(baseSub);
  const maxNorm = Math.max(...norm.map((p) => p.y));
  assert.ok(Math.abs(maxNorm - 1) < 1e-6);

  const peak1 = analyzePeakWindow({
    points: licoo2.points,
    minTwoTheta: 17.4,
    maxTwoTheta: 20.4,
    lambdaAngstrom: cu,
    betaInstDeg: 0.08,
    correctionMode: 'gaussian',
    shapeFactorK: 0.9,
    model: 'pseudo-voigt',
    eta: 0.45,
  });
  assert.equal(peak1.valid, true);
  assert.ok(Math.abs(peak1.twoTheta0 - 18.92) < 0.08);
  assert.ok(peak1.scherrerSizeNm !== null && peak1.scherrerSizeNm > 20 && peak1.scherrerSizeNm < 60);
  assert.ok(peak1.fitRSquared > 0.95);

  // Guard: beta_inst larger than observed FWHM returns warning and null scherrerSizeNm
  const unresolved = analyzePeakWindow({
    points: licoo2.points,
    minTwoTheta: 17.4,
    maxTwoTheta: 20.4,
    lambdaAngstrom: cu,
    betaInstDeg: 1.5,
    correctionMode: 'gaussian',
    shapeFactorK: 0.9,
    model: 'gaussian',
    eta: 0.5,
  });
  assert.equal(unresolved.valid, true);
  assert.equal(unresolved.scherrerSizeNm, null);
  assert.ok(Boolean(unresolved.warning));

  // Williamson-Hall on 3 LiCoO2 peaks
  const peak2 = analyzePeakWindow({
    points: licoo2.points,
    minTwoTheta: 43.8,
    maxTwoTheta: 46.6,
    lambdaAngstrom: cu,
    betaInstDeg: 0.08,
    correctionMode: 'gaussian',
    shapeFactorK: 0.9,
    model: 'pseudo-voigt',
    eta: 0.45,
  });
  const peak3 = analyzePeakWindow({
    points: licoo2.points,
    minTwoTheta: 58.2,
    maxTwoTheta: 61.0,
    lambdaAngstrom: cu,
    betaInstDeg: 0.08,
    correctionMode: 'gaussian',
    shapeFactorK: 0.9,
    model: 'pseudo-voigt',
    eta: 0.45,
  });

  const whEntries = [
    createWhPeakEntry('1', '(003)', peak1)!,
    createWhPeakEntry('2', '(104)', peak2)!,
    createWhPeakEntry('3', '(107)', peak3)!,
  ];
  const wh = computeWilliamsonHall(whEntries, cu, 0.9);
  assert.equal(wh.valid, true);
  assert.ok(wh.rSquared !== null && wh.rSquared > 0.9);
  assert.ok(wh.microstrain !== null && wh.microstrain > 0);
});

test('UV-Vis / Tauc presets yield accurate band gaps and handle invalid reflectance', () => {
  assert.equal(wavelengthToEv(0), null);
  assert.equal(kubelkaMunk(0), null);
  assert.equal(kubelkaMunk(-0.1), null);

  // TiO2 ~ 3.20 eV
  const tio2 = TAUC_PRESETS[0];
  const resTiO2 = analyzeTaucPlot(
    tio2.points,
    tio2.inputMode,
    tio2.defaultTransition,
    tio2.defaultWindowEv[0],
    tio2.defaultWindowEv[1]
  );
  assert.equal(resTiO2.valid, true);
  assert.ok(resTiO2.bandGapEv !== null && Math.abs(resTiO2.bandGapEv - 3.20) < 0.06, `TiO2 Eg=${resTiO2.bandGapEv}`);
  assert.ok(resTiO2.rSquared !== null && resTiO2.rSquared > 0.99);

  // NiO ~ 3.60 eV
  const nio = TAUC_PRESETS[1];
  const resNiO = analyzeTaucPlot(
    nio.points,
    nio.inputMode,
    nio.defaultTransition,
    nio.defaultWindowEv[0],
    nio.defaultWindowEv[1]
  );
  assert.equal(resNiO.valid, true);
  assert.ok(resNiO.bandGapEv !== null && Math.abs(resNiO.bandGapEv - 3.60) < 0.06, `NiO Eg=${resNiO.bandGapEv}`);

  // Co3O4 Dual-gap (~1.50 & ~2.10 eV)
  const co3o4 = TAUC_PRESETS[2];
  const resEg1 = analyzeTaucPlot(
    co3o4.points,
    co3o4.inputMode,
    co3o4.defaultTransition,
    co3o4.altWindows![0].range[0],
    co3o4.altWindows![0].range[1]
  );
  const resEg2 = analyzeTaucPlot(
    co3o4.points,
    co3o4.inputMode,
    co3o4.defaultTransition,
    co3o4.altWindows![1].range[0],
    co3o4.altWindows![1].range[1]
  );
  assert.equal(resEg1.valid, true);
  assert.ok(resEg1.bandGapEv !== null && Math.abs(resEg1.bandGapEv - 1.50) < 0.08, `Co3O4 Eg1=${resEg1.bandGapEv}`);
  assert.equal(resEg2.valid, true);
  assert.ok(resEg2.bandGapEv !== null && Math.abs(resEg2.bandGapEv - 2.10) < 0.12, `Co3O4 Eg2=${resEg2.bandGapEv}`);
});

test('BET physisorption presets yield expected surface areas and pass Rouquerol checks', () => {
  const silica = BET_PRESETS[0];
  const resSilica = analyzeBetIsotherm(silica.adsorption, 0.05, 0.30, 0.162);
  assert.equal(resSilica.valid, true);
  assert.ok(
    resSilica.surfaceAreaM2g !== null && Math.abs(resSilica.surfaceAreaM2g - 300) < 8,
    `Silica S_BET=${resSilica.surfaceAreaM2g}`
  );
  assert.equal(resSilica.rouquerol.status, 'pass');
  assert.ok(resSilica.totalPoreVolumeCm3g !== null && resSilica.totalPoreVolumeCm3g > 0.4);

  const oxide = BET_PRESETS[1];
  const resOxide = analyzeBetIsotherm(oxide.adsorption, 0.05, 0.30, 0.162);
  assert.equal(resOxide.valid, true);
  assert.ok(
    resOxide.surfaceAreaM2g !== null && Math.abs(resOxide.surfaceAreaM2g - 15) < 1.5,
    `Oxide S_BET=${resOxide.surfaceAreaM2g}`
  );
  assert.equal(resOxide.rouquerol.status, 'pass');
});

test('LSV & Tafel presets yield target overpotentials and Tafel slopes with iR compensation', () => {
  const pristine = LSV_PRESETS[0];
  const resPristine = analyzeLsvData(pristine.points, {
    scaleMode: 'rhe',
    eRefV: pristine.eRefV,
    pH: pristine.pH,
    ruOhm: pristine.ruOhm,
    areaCm2: pristine.areaCm2,
    irCompPct: 100,
    eEqV: pristine.eEqV,
    tafelLogJMin: pristine.defaultTafelWindow[0],
    tafelLogJMax: pristine.defaultTafelWindow[1],
  });
  assert.equal(resPristine.valid, true);
  assert.ok(resPristine.eta10Mv !== null && Math.abs(resPristine.eta10Mv - 390) < 6, `Pristine eta10=${resPristine.eta10Mv}`);
  assert.ok(resPristine.tafelSlopeMvDec !== null && Math.abs(resPristine.tafelSlopeMvDec - 78) < 5, `Pristine Tafel=${resPristine.tafelSlopeMvDec}`);
  assert.ok(resPristine.tafelRSquared !== null && resPristine.tafelRSquared > 0.99);

  // At 0% iR compensation, overpotential should be higher due to ohmic drop
  const resUncomp = analyzeLsvData(pristine.points, {
    scaleMode: 'rhe',
    eRefV: pristine.eRefV,
    pH: pristine.pH,
    ruOhm: pristine.ruOhm,
    areaCm2: pristine.areaCm2,
    irCompPct: 0,
    eEqV: pristine.eEqV,
    tafelLogJMin: pristine.defaultTafelWindow[0],
    tafelLogJMax: pristine.defaultTafelWindow[1],
  });
  assert.ok(resUncomp.eta50Mv! > resPristine.eta50Mv! + 40);

  const modified = LSV_PRESETS[1];
  const resModified = analyzeLsvData(modified.points, {
    scaleMode: 'rhe',
    eRefV: modified.eRefV,
    pH: modified.pH,
    ruOhm: modified.ruOhm,
    areaCm2: modified.areaCm2,
    irCompPct: 100,
    eEqV: modified.eEqV,
    tafelLogJMin: modified.defaultTafelWindow[0],
    tafelLogJMax: modified.defaultTafelWindow[1],
  });
  assert.equal(resModified.valid, true);
  assert.ok(resModified.eta10Mv !== null && Math.abs(resModified.eta10Mv - 295) < 6, `Modified eta10=${resModified.eta10Mv}`);
  assert.ok(resModified.tafelSlopeMvDec !== null && Math.abs(resModified.tafelSlopeMvDec - 54) < 5, `Modified Tafel=${resModified.tafelSlopeMvDec}`);
});
