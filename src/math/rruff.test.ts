import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isRruffText,
  parseRruffTxt,
  scoreRruffPhaseMatch,
  simulateRamanReferenceCurve,
} from './rruff';
import { RRUFF_BUILTIN_LIBRARY } from '../data/rruffLibrary';
import { RAMAN_PRESETS, detectRamanPeaks, preprocessRamanSpectrum } from './raman';

const SAMPLE_RRUFF_QUARTZ_TXT = `##NAMES=Quartz
##LOCALITY=Hot Springs, Arkansas, USA
##RRUFFID=R040031
##IDEAL CHEMISTRY=SiO2
##OWNER=RRUFF
##DESCRIPTION=Raman 532 nm, unoriented, processed spectrum
464.0, 1000.0
206.0, 350.0
128.0, 250.0
355.0, 120.0
##END=
9999.0, 5000.0
`;

test('parseRruffTxt decodes ## metadata, infers laser & processing state, stops at ##END=, and sorts ascending', () => {
  const fileName = 'Quartz__R040031__Raman__532__0__unoriented__Raman_Data_Processed__123.txt';
  assert.equal(isRruffText(SAMPLE_RRUFF_QUARTZ_TXT, fileName), true);

  const parsed = parseRruffTxt(SAMPLE_RRUFF_QUARTZ_TXT, fileName);
  assert.equal(parsed.name, 'Quartz');
  assert.equal(parsed.rruffId, 'R040031');
  assert.equal(parsed.formula, 'SiO2');
  assert.equal(parsed.locality, 'Hot Springs, Arkansas, USA');
  assert.equal(parsed.owner, 'RRUFF');
  assert.equal(parsed.laserNm, 532);
  assert.equal(parsed.processingState, 'Processed');
  assert.equal(parsed.points.length, 4);

  // Sorted ascending and ignores data after ##END=
  assert.deepEqual(
    parsed.points.map((p) => p.x),
    [128, 206, 355, 464]
  );
  assert.equal(parsed.points[3].y, 1000);
});

test('parseRruffTxt infers laser & name from filename when headers are sparse and supports whitespace pairs', () => {
  const minimal = `##RRUFFID=R060191
##IDEAL CHEMISTRY=TiO2
144.2 980.5
399.0 245.0
516.1 240.0
639.2 295.0
##END=
`;
  const parsed = parseRruffTxt(
    minimal,
    'Anatase__R060191__Raman__785__0__unoriented__Raman_Data_RAW__456.txt'
  );
  assert.equal(parsed.name, 'Anatase');
  assert.equal(parsed.rruffId, 'R060191');
  assert.equal(parsed.laserNm, 785);
  assert.equal(parsed.processingState, 'Raw');
  assert.equal(parsed.points.length, 4);
});

test('Curated RRUFF library contains all 26 core materials-science phases across 5 categories', () => {
  assert.equal(RRUFF_BUILTIN_LIBRARY.length, 26);

  const categories = new Set(RRUFF_BUILTIN_LIBRARY.map((p) => p.category));
  assert.ok(categories.has('Oxide'));
  assert.ok(categories.has('Battery / Layered'));
  assert.ok(categories.has('Carbon'));
  assert.ok(categories.has('Support / Mineral'));
  assert.ok(categories.has('Carbonate / Sulfide'));

  for (const phase of RRUFF_BUILTIN_LIBRARY) {
    assert.ok(phase.peaks.length >= 1, `${phase.name} must define at least 1 peak`);
  }
});

test('scoreRruffPhaseMatch ranks Co3O4 #1 on Co3O4 preset and TiO2 Anatase #1 on Anatase preset', () => {
  // Co3O4 preset
  const co3o4Preset = RAMAN_PRESETS.find((p) => p.id === 'raman-co3o4')!;
  const coPre = preprocessRamanSpectrum(co3o4Preset.points, {
    sgWindow: 0,
    baselineMode: 'modpoly',
    modPolyDegree: 3,
    normalize: false,
  });
  const coPeaks = detectRamanPeaks({
    points: coPre.processed,
    prominencePct: 8,
    referenceModes: co3o4Preset.referenceModes,
  });
  const coShifts = coPeaks.map((p) => p.shiftCm);

  const rankedCo = RRUFF_BUILTIN_LIBRARY.map((phase) => ({
    id: phase.id,
    ...scoreRruffPhaseMatch(phase.peaks, coShifts, 15, 15),
  })).sort((a, b) => b.scorePct - a.scorePct || b.matchedCount - a.matchedCount);

  assert.equal(rankedCo[0].id, 'rruff-co3o4');
  assert.ok(rankedCo[0].scorePct >= 90, `Expected Co3O4 score >= 90%, got ${rankedCo[0].scorePct}%`);

  // TiO2 Anatase preset (its 197 cm⁻¹ Eg peak has relIntensity=12 < 15 so should not penalize score)
  const tio2Preset = RAMAN_PRESETS.find((p) => p.id === 'raman-tio2')!;
  const tiPre = preprocessRamanSpectrum(tio2Preset.points, {
    sgWindow: 0,
    baselineMode: 'modpoly',
    modPolyDegree: 3,
    normalize: false,
  });
  const tiPeaks = detectRamanPeaks({
    points: tiPre.processed,
    prominencePct: 6,
    referenceModes: tio2Preset.referenceModes,
  });
  const tiShifts = tiPeaks.map((p) => p.shiftCm);

  const rankedTi = RRUFF_BUILTIN_LIBRARY.map((phase) => ({
    id: phase.id,
    ...scoreRruffPhaseMatch(phase.peaks, tiShifts, 15, 15),
  })).sort((a, b) => b.scorePct - a.scorePct || b.matchedCount - a.matchedCount);

  assert.equal(rankedTi[0].id, 'rruff-tio2-anatase');
  assert.equal(rankedTi[0].scorePct, 100);
});

test('simulateRamanReferenceCurve produces Lorentzian envelope peaking at dominant reference shift', () => {
  const silicon = RRUFF_BUILTIN_LIBRARY.find((p) => p.id === 'rruff-silicon')!;
  const curve = simulateRamanReferenceCurve(silicon.peaks, {
    minX: 100,
    maxX: 1200,
    targetMaxY: 2000,
    scale: 0.75,
    fwhmCm: 18,
    numSamples: 551,
  });

  assert.equal(curve.length, 551);
  const peakPt = curve.reduce((best, pt) => (pt.y > best.y ? pt : best), curve[0]);
  assert.ok(Math.abs(peakPt.x - 520.7) <= 3.0, `Expected peak near 520.7 cm⁻¹, got ${peakPt.x}`);
  assert.ok(Math.abs(peakPt.y - 1500) <= 5, `Expected max height ~1500, got ${peakPt.y}`);
});
