import test from 'node:test';
import assert from 'node:assert/strict';

import {
  analyzeTaucPlot,
  analyzeUrbachTail,
  applySavitzkyGolayOptical,
  autoDetectTaucEdge,
  suggestUrbachWindow,
  transmittancePctToAbsorbance,
} from './tauc';
import {
  analyzeBetIsotherm,
  analyzeTPlot,
  classifyIupacIsotherm,
  computeBjhDistribution,
  findOptimalRouquerolWindow,
  harkinsJuraThicknessNm,
  kelvinRadiusNm,
  splitIsothermBranches,
} from './bet';
import { BET_PRESETS, TAUC_PRESETS } from '../data/presets';

test('UV-Vis Tauc supports %T transmittance, Savitzky-Golay smoothing, and all 5 presets', () => {
  assert.ok(Math.abs((transmittancePctToAbsorbance(10) ?? 0) - 1.0) < 1e-9);
  assert.equal(transmittancePctToAbsorbance(0), null);

  const tio2 = TAUC_PRESETS[0];
  const smoothed = applySavitzkyGolayOptical(tio2.points, 9);
  assert.equal(smoothed.length, tio2.points.length);

  // g-C3N4 (~2.70 eV)
  const gc3n4 = TAUC_PRESETS.find((p) => p.id === 'g-c3n4')!;
  const resGc = analyzeTaucPlot(
    gc3n4.points,
    gc3n4.inputMode,
    gc3n4.defaultTransition,
    gc3n4.defaultWindowEv[0],
    gc3n4.defaultWindowEv[1],
    { smoothWindow: 5 }
  );
  assert.equal(resGc.valid, true);
  assert.ok(resGc.bandGapEv !== null && Math.abs(resGc.bandGapEv - 2.7) < 0.08, `g-C3N4 Eg=${resGc.bandGapEv}`);

  // ZnO (~3.30 eV)
  const zno = TAUC_PRESETS.find((p) => p.id === 'zno-opt')!;
  const resZno = analyzeTaucPlot(
    zno.points,
    zno.inputMode,
    zno.defaultTransition,
    zno.defaultWindowEv[0],
    zno.defaultWindowEv[1]
  );
  assert.equal(resZno.valid, true);
  assert.ok(resZno.bandGapEv !== null && Math.abs(resZno.bandGapEv - 3.3) < 0.08, `ZnO Eg=${resZno.bandGapEv}`);
});

test('Makula two-tangent baseline extrapolation computes exact intersection Eg = (b2 - b1)/(m1 - m2)', () => {
  const co3o4 = TAUC_PRESETS.find((p) => p.id === 'co3o4-opt')!;
  const res = analyzeTaucPlot(
    co3o4.points,
    co3o4.inputMode,
    co3o4.defaultTransition,
    co3o4.defaultWindowEv[0],
    co3o4.defaultWindowEv[1],
    {
      extrapolationMode: 'makula',
      baselineWindowEv: co3o4.defaultBaselineWindowEv,
    }
  );
  assert.equal(res.valid, true);
  assert.equal(res.extrapolationMode, 'makula');
  assert.ok(res.baselineLine.length === 2);
  assert.ok(res.intersectionPoint !== null && res.intersectionPoint.y > 0);
  assert.ok(res.bandGapEv !== null && res.bandGapEv > 2.0 && res.bandGapEv < 2.25, `Co3O4 Makula Eg=${res.bandGapEv}`);
  // Verify exact algebraic formula
  const expectedEg = (res.baselineIntercept! - res.intercept!) / (res.slope! - res.baselineSlope!);
  assert.ok(Math.abs(res.bandGapEv! - expectedEg) < 1e-9);
});

test('Auto-Detect Edge finds accurate absorption edge on TiO2, g-C3N4, and ZnO', () => {
  for (const [id, expectedEg] of [
    ['tio2', 3.2],
    ['g-c3n4', 2.7],
    ['zno-opt', 3.3],
  ] as const) {
    const preset = TAUC_PRESETS.find((p) => p.id === id)!;
    const det = autoDetectTaucEdge(preset.points, preset.inputMode, preset.defaultTransition, 5);
    assert.equal(det.valid, true, `${id} auto-detect should succeed`);
    assert.ok(det.rSquared !== null && det.rSquared > 0.985, `${id} R^2=${det.rSquared}`);
    assert.ok(
      det.bandGapEv !== null && Math.abs(det.bandGapEv - expectedEg) < 0.14,
      `${id} auto Eg=${det.bandGapEv} vs ${expectedEg}`
    );
  }
});

test('Urbach tail analysis computes positive Eu (meV) with strong linearity below Eg', () => {
  const tio2 = TAUC_PRESETS[0];
  const taucRes = analyzeTaucPlot(
    tio2.points,
    tio2.inputMode,
    tio2.defaultTransition,
    tio2.defaultWindowEv[0],
    tio2.defaultWindowEv[1]
  );
  const [uMin, uMax] = suggestUrbachWindow(taucRes.points, taucRes.bandGapEv);
  const urb = analyzeUrbachTail(taucRes.points, uMin, uMax);
  assert.equal(urb.valid, true);
  assert.ok(urb.urbachEnergyMev !== null && urb.urbachEnergyMev > 40 && urb.urbachEnergyMev < 250, `Eu=${urb.urbachEnergyMev}`);
  assert.ok(urb.rSquared !== null && urb.rSquared > 0.95, `Urbach R^2=${urb.rSquared}`);
});

test('BET branch splitter cleanly separates combined adsorption + desorption isotherm files', () => {
  const sba = BET_PRESETS[0];
  const combined = [...sba.adsorption, ...sba.desorption.slice(1)];
  const split = splitIsothermBranches(combined);
  assert.equal(split.hasDesorption, true);
  assert.ok(split.adsorption.length >= 25);
  assert.ok(split.desorption.length >= 25);
  assert.ok(split.adsorption[0].x < split.adsorption[split.adsorption.length - 1].x);
  assert.ok(split.desorption[0].x > split.desorption[split.desorption.length - 1].x);
});

test('BET 4-criterion ISO-9277 Rouquerol + Auto-Find window + IUPAC classification across all 4 presets', () => {
  assert.equal(BET_PRESETS.length, 4);

  // 1. SBA-15 Type IV H1
  const sba = BET_PRESETS[0];
  const sbaBet = analyzeBetIsotherm(sba.adsorption, sba.defaultRange[0], sba.defaultRange[1]);
  assert.equal(sbaBet.rouquerol.passedCriteriaCount, 4);
  assert.equal(sbaBet.rouquerol.status, 'pass');
  const sbaIupac = classifyIupacIsotherm(sba.adsorption, sba.desorption, sbaBet.betConstantC);
  assert.match(sbaIupac.badge, /Type IV.*H1/i);

  // 2. Layered Oxide Type II H3
  const oxide = BET_PRESETS[1];
  const oxideBet = analyzeBetIsotherm(oxide.adsorption, oxide.defaultRange[0], oxide.defaultRange[1]);
  assert.equal(oxideBet.rouquerol.passedCriteriaCount, 4);
  const oxideIupac = classifyIupacIsotherm(oxide.adsorption, oxide.desorption, oxideBet.betConstantC);
  assert.match(oxideIupac.badge, /Type II.*H3/i);

  // 3. Activated Carbon Type I(a) H4 + Auto-Find Rouquerol Window
  const carbon = BET_PRESETS[2];
  const optCarbon = findOptimalRouquerolWindow(carbon.adsorption);
  assert.equal(optCarbon.found, true);
  assert.equal(optCarbon.allFourPassed, true, 'Activated carbon Auto-Find must satisfy all 4 ISO-9277 criteria');
  assert.ok(optCarbon.pMax <= 0.15, `Microporous carbon optimal upper bound should be low P/P0, got ${optCarbon.pMax}`);
  const carbonBet = analyzeBetIsotherm(carbon.adsorption, optCarbon.pMin, optCarbon.pMax);
  assert.ok(carbonBet.surfaceAreaM2g !== null && carbonBet.surfaceAreaM2g > 800, `Carbon S_BET=${carbonBet.surfaceAreaM2g}`);
  const carbonIupac = classifyIupacIsotherm(carbon.adsorption, carbon.desorption, carbonBet.betConstantC);
  assert.match(carbonIupac.badge, /Type I.*H4/i);

  // 4. Commercial SiO2 Support (~250-300 m^2/g, strict IUPAC 2015 Type II · H3 Interparticle)
  const sio2 = BET_PRESETS[3];
  const sio2Bet = analyzeBetIsotherm(sio2.adsorption, sio2.defaultRange[0], sio2.defaultRange[1]);
  assert.equal(sio2Bet.rouquerol.passedCriteriaCount, 4);
  assert.ok(sio2Bet.surfaceAreaM2g !== null && sio2Bet.surfaceAreaM2g > 240 && sio2Bet.surfaceAreaM2g < 305, `Commercial SiO2 S_BET=${sio2Bet.surfaceAreaM2g}`);
  const sio2Iupac = classifyIupacIsotherm(sio2.adsorption, sio2.desorption, sio2Bet.betConstantC);
  assert.equal(sio2Iupac.typeLabel, 'Type II');
  assert.equal(sio2Iupac.hysteresisLabel, 'H3');
  assert.doesNotMatch(sio2Iupac.badge, /Type II–IV/);
});

test('IUPAC 2015 classifier covers Type I(b), Type IV(b), Type IV(a)+H2(a), and Type V isotherms', () => {
  const pGrid = [
    0.01, 0.03, 0.05, 0.08, 0.12, 0.18, 0.25, 0.35, 0.45, 0.52,
    0.58, 0.64, 0.70, 0.76, 0.82, 0.88, 0.94, 0.98,
  ];

  // Type I(b): broader micropores filling between P/P0 0.05 and 0.20, reversible
  const typeIbAds = pGrid.map((p) => ({
    x: p,
    y: 260 * (1 - Math.exp(-p / 0.06)) + 15 * p,
  }));
  const resIb = classifyIupacIsotherm(typeIbAds, [], 180);
  assert.equal(resIb.typeLabel, 'Type I(b)');
  assert.equal(resIb.hysteresisLabel, 'Reversible (no hysteresis)');

  // Type IV(b): reversible mesopore capillary step without hysteresis
  const typeIvbAds = pGrid.map((p) => ({
    x: p,
    y: 35 * (p / (0.04 + p)) + 150 / (1 + Math.exp(-(p - 0.56) / 0.03)),
  }));
  const resIvb = classifyIupacIsotherm(typeIvbAds, typeIvbAds.slice().reverse(), 90);
  assert.equal(resIvb.typeLabel, 'Type IV(b)');
  assert.equal(resIvb.hysteresisLabel, 'Reversible (no hysteresis)');

  // Type IV(a) + H2(a): gradual adsorption branch + steep cavitation desorption branch
  const h2aAds = pGrid.map((p) => ({
    x: p,
    y: 40 * (p / (0.04 + p)) + 180 / (1 + Math.exp(-(p - 0.70) / 0.075)),
  }));
  const h2aDes = pGrid
    .map((p, idx) => ({
      x: p,
      y: Math.max(
        h2aAds[idx].y,
        40 * (p / (0.04 + p)) + 180 / (1 + Math.exp(-(p - 0.52) / 0.012))
      ),
    }))
    .reverse();
  const resH2a = classifyIupacIsotherm(h2aAds, h2aDes, 85);
  assert.equal(resH2a.typeLabel, 'Type IV(a)');
  assert.equal(resH2a.hysteresisLabel, 'H2(a)');

  // Type V: weak affinity (C < 20) + mesopore capillary step
  const resV = classifyIupacIsotherm(h2aAds, h2aDes, 11);
  assert.equal(resV.typeLabel, 'Type V');
});

test('Harkins-Jura t-Plot separates micropore volume on Activated Carbon vs negligible micropores on Commercial SiO2', () => {
  const t05 = harkinsJuraThicknessNm(0.5);
  assert.ok(t05 !== null && Math.abs(t05 - 0.646) < 0.015, `t(0.5)=${t05}`);

  const carbon = BET_PRESETS[2];
  const cBet = analyzeBetIsotherm(carbon.adsorption, carbon.defaultRange[0], carbon.defaultRange[1]);
  const cTPlot = analyzeTPlot(carbon.adsorption, carbon.defaultTPlotRange[0], carbon.defaultTPlotRange[1], cBet.surfaceAreaM2g);
  assert.equal(cTPlot.valid, true);
  assert.ok(cTPlot.microporeVolumeCm3g !== null && cTPlot.microporeVolumeCm3g > 0.25, `Carbon V_micro=${cTPlot.microporeVolumeCm3g}`);
  assert.ok(cTPlot.externalAreaM2g !== null && cTPlot.externalAreaM2g < 150, `Carbon S_ext=${cTPlot.externalAreaM2g}`);
  assert.ok(cTPlot.microporeAreaM2g !== null && cTPlot.microporeAreaM2g > 700, `Carbon S_micro=${cTPlot.microporeAreaM2g}`);

  const sio2 = BET_PRESETS[3];
  const sBet = analyzeBetIsotherm(sio2.adsorption, sio2.defaultRange[0], sio2.defaultRange[1]);
  const sTPlot = analyzeTPlot(sio2.adsorption, sio2.defaultTPlotRange[0], sio2.defaultTPlotRange[1], sBet.surfaceAreaM2g);
  assert.equal(sTPlot.valid, true);
  assert.ok(sTPlot.microporeVolumeCm3g !== null && sTPlot.microporeVolumeCm3g < 0.02, `SiO2 V_micro=${sTPlot.microporeVolumeCm3g}`);
  assert.ok(sTPlot.externalAreaM2g !== null && sTPlot.externalAreaM2g > 200, `SiO2 S_ext=${sTPlot.externalAreaM2g}`);
});

test('BJH mesopore size distribution extracts sharp SBA-15 mesopore peak in 2-50 nm range', () => {
  const rK07 = kelvinRadiusNm(0.7);
  assert.ok(rK07 !== null && Math.abs(rK07 - 2.68) < 0.05, `rK(0.7)=${rK07}`);

  const sba = BET_PRESETS[0];
  const sbaBet = analyzeBetIsotherm(sba.adsorption, sba.defaultRange[0], sba.defaultRange[1]);
  const bjhDes = computeBjhDistribution(
    sba.adsorption,
    sba.desorption,
    'desorption',
    sbaBet.surfaceAreaM2g,
    sbaBet.totalPoreVolumeCm3g
  );
  assert.equal(bjhDes.valid, true);
  assert.equal(bjhDes.branchUsed, 'desorption');
  assert.ok(bjhDes.peakDiameterNm !== null && bjhDes.peakDiameterNm >= 4.0 && bjhDes.peakDiameterNm <= 10.0, `SBA-15 Des D_peak=${bjhDes.peakDiameterNm}`);
  assert.ok(bjhDes.cumulativeVolumeCm3g !== null && bjhDes.cumulativeVolumeCm3g > 0.3, `SBA-15 V_BJH=${bjhDes.cumulativeVolumeCm3g}`);
  assert.ok(
    sbaBet.totalPoreVolumeCm3g !== null &&
      bjhDes.cumulativeVolumeCm3g !== null &&
      bjhDes.cumulativeVolumeCm3g < sbaBet.totalPoreVolumeCm3g,
    `SBA-15 Des V_BJH (${bjhDes.cumulativeVolumeCm3g}) must not overshoot Vp (${sbaBet.totalPoreVolumeCm3g})`
  );
  assert.ok(bjhDes.avgPoreDiameterNm !== null && bjhDes.avgPoreDiameterNm > 4.0 && bjhDes.avgPoreDiameterNm < 12.0, `SBA-15 D_avg=${bjhDes.avgPoreDiameterNm}`);

  const bjhAds = computeBjhDistribution(
    sba.adsorption,
    sba.desorption,
    'adsorption',
    sbaBet.surfaceAreaM2g,
    sbaBet.totalPoreVolumeCm3g
  );
  assert.equal(bjhAds.valid, true);
  assert.equal(bjhAds.branchUsed, 'adsorption');
  assert.ok(bjhAds.peakDiameterNm !== null && bjhAds.peakDiameterNm > bjhDes.peakDiameterNm!, 'Adsorption branch peak diameter should exceed desorption branch for H1 hysteresis');
  assert.ok(
    sbaBet.totalPoreVolumeCm3g !== null &&
      bjhAds.cumulativeVolumeCm3g !== null &&
      bjhAds.cumulativeVolumeCm3g < sbaBet.totalPoreVolumeCm3g,
    `SBA-15 Ads V_BJH (${bjhAds.cumulativeVolumeCm3g}) must not overshoot Vp (${sbaBet.totalPoreVolumeCm3g})`
  );
});
