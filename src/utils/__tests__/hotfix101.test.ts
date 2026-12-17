import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeFilename } from '../plotExport';
import { sanitizeSampleFilename } from '../workspace';
import { getDefaultActiveFtirGroupIds, getFtirOverlayGroups } from '../ftirOverlays';
import { buildUpstreamCodSearchParams, filterCodRowsByExactElements } from '../../../api/cod.js';

test('sanitizeFilename normalizes Unicode subscripts/superscripts cleanly without double or trailing underscores', () => {
  assert.equal(sanitizeFilename('LiCoO₂'), 'licoo2');
  assert.equal(sanitizeFilename('phaselab_xrd_LiCoO₂'), 'phaselab_xrd_licoo2');
  assert.equal(sanitizeFilename('Co₃O₄ / Spinel (800°C)'), 'co3o4_spinel_800_c');
  assert.equal(sanitizeFilename('TiO₂ (Anatase) – Fe³⁺'), 'tio2_anatase_fe3');
  assert.equal(sanitizeFilename('  ___SiO₂___  '), 'sio2');
  assert.equal(sanitizeSampleFilename('LiCoO₂ 800°C'), 'licoo2-800-c');
});

test('COD upstream param builder translates nel=2 to strictmin=2&strictmax=2 and never forwards bare nel', () => {
  const { qs, url, requestedElements, strictMin, strictMax } = buildUpstreamCodSearchParams({
    el1: 'Co',
    el2: 'O',
    nel: '2',
    format: 'json',
  });

  const queryStr = qs.toString();
  assert.ok(url.startsWith('https://www.crystallography.net/cod/result?'));
  assert.ok(queryStr.includes('el1=Co'));
  assert.ok(queryStr.includes('el2=O'));
  assert.ok(queryStr.includes('strictmin=2'));
  assert.ok(queryStr.includes('strictmax=2'));
  assert.ok(!queryStr.includes('nel='));
  assert.deepEqual(requestedElements, ['Co', 'O']);
  assert.equal(strictMin, 2);
  assert.equal(strictMax, 2);
});

test('COD proxy defensive exact-element filter drops 5-/6-element multinary rows and keeps Co-O binaries', () => {
  const mockRows = [
    { file: '1538531', formula: '- Co3 O4 -', nel: '2', mineral: 'Spinel' },
    { file: '1010093', formula: 'Co O', nel: '2', mineral: 'Cobalt oxide' },
    { file: '9001111', formula: 'Ba Co0.5 Fe0.5 O3', nel: '4', mineral: 'Perovskite' },
    { file: '9002222', formula: 'C12 H24 Co N4 O6', nel: '5', mineral: 'Organic complex' },
    { file: '9003333', formula: 'Ca2 Co Fe O6 Si', nel: '5' },
    { file: '9004444', formula: 'Li Co O2', nel: '3' },
  ];

  const filtered = filterCodRowsByExactElements(mockRows, {
    requestedElements: ['Co', 'O'],
    strictMin: 2,
    strictMax: 2,
  });
  assert.deepEqual(
    filtered.map((r: { file: string }) => r.file),
    ['1538531', '1010093']
  );
});

test('FTIR material-family overlay groups render silica-specific Si–O–Si labels and never M–O / C=C / C–O', () => {
  const silica = getFtirOverlayGroups('silica');
  const labels = silica.map((g) => g.shortLabel);

  assert.deepEqual(labels, [
    'O–H silanol',
    'H–O–H bend',
    'Si–O–Si asym.',
    'Si–O–Si sym.',
    'Si–O–Si bend',
  ]);
  assert.ok(!labels.some((l) => l.includes('M–O')));
  assert.ok(!labels.some((l) => l.includes('C=C')));
  assert.ok(!labels.some((l) => l.includes('C–O')));

  const defaultIds = getDefaultActiveFtirGroupIds('silica');
  assert.equal(defaultIds.length, 5);
  assert.ok(defaultIds.includes('sio-sym'));

  assert.ok(getFtirOverlayGroups('oxides').some((g) => g.shortLabel === 'M–O lattice'));
  assert.ok(getFtirOverlayGroups('carbon').some((g) => g.shortLabel === 'Aromatic C=C'));
  assert.ok(getFtirOverlayGroups('carbonates').some((g) => g.shortLabel === 'CO₃²⁻ (ν₃)'));
});
