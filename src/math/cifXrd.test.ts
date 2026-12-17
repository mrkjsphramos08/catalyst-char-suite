import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseCif,
  parseCifNumber,
  parseSymopAxis,
  extractElementSymbol,
  computeReciprocalMetric,
  computeTriclinicDSpacing,
  simulatePowderXrdFromCif,
  projectSticksToWavelength,
} from './cifXrd';
import {
  buildCodSearchUrl,
  buildCodSearchRequestUrl,
  buildCodCifUrl,
  buildCodCifRequestUrl,
  applyProxyPrefix,
  parseElementList,
  formatCodFormulaHill,
  deduplicateCodPolymorphs,
  sortCodEntries,
  filterCodEntries,
  processCodResults,
  inferCrystalSystemFromSpaceGroup,
  searchCod,
  fetchCodCif,
  clearCodCache,
  type CodSearchEntry,
} from '../services/cod';

// Standard Rock-Salt NiO (Fm-3m, a = 4.177(1) A) with FCC centering + generators
const NIO_CIF = `
# Rock Salt NiO synthetic test CIF
data_1010093
_database_code_COD 1010093
_chemical_formula_sum 'Ni O'
_chemical_name_mineral 'Bunsenite'
_space_group_name_H-M_alt 'F m -3 m'
_cell_length_a 4.177(1)
_cell_length_b 4.177(1)
_cell_length_c 4.177(1)
_cell_angle_alpha 90.00(0)
_cell_angle_beta 90.00
_cell_angle_gamma 90.00
loop_
_space_group_symop_operation_xyz
'x, y, z'
'x+1/2, y+1/2, z'
'x+1/2, y, z+1/2'
'x, y+1/2, z+1/2'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
_atom_site_occupancy
Ni1 Ni2+ 0.0000(0) 0.0 0.0 1.0
O1 O2- 0.5 0.5 0.5 1.00(0)
`;

// Layered LiCoO2 (R-3m hexagonal setting, a = 2.816 A, c = 14.054 A, gamma = 120 deg)
const LICOO2_CIF = `
# Layered LiCoO2 test CIF (R-3m)
data_1541170
_chemical_formula_sum 'Li Co O2'
_space_group_name_H-M_alt 'R -3 m :H'
_cell_length_a 2.816(2)
_cell_length_b 2.816(2)
_cell_length_c 14.054(5)
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 120
loop_
_symmetry_equiv_pos_as_xyz
'x, y, z'
'-x, -y, -z'
'x+2/3, y+1/3, z+1/3'
'-x+2/3, -y+1/3, -z+1/3'
'x+1/3, y+2/3, z+2/3'
'-x+1/3, -y+2/3, -z+2/3'
loop_
_atom_site_label
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Li1 0 0 0.5
Co1 0 0 0
O1 0 0 0.260(1)
`;

test('CIF number and element parsers handle uncertainties, fractions, and oxidation labels', () => {
  assert.equal(parseCifNumber('3.812(4)'), 3.812);
  assert.equal(parseCifNumber('0.2500(12)'), 0.25);
  assert.ok(Math.abs(parseCifNumber('1/3')! - 1 / 3) < 1e-12);
  assert.equal(parseCifNumber('?'), null);

  assert.equal(extractElementSymbol('Ni2+'), 'Ni');
  assert.equal(extractElementSymbol('O2-'), 'O');
  assert.equal(extractElementSymbol('Co1'), 'Co');
  assert.equal(extractElementSymbol('Li+'), 'Li');

  const ax = parseSymopAxis('-x+y+1/2');
  assert.equal(ax.cx, -1);
  assert.equal(ax.cy, 1);
  assert.equal(ax.cz, 0);
  assert.equal(ax.trans, 0.5);
});

test('NiO CIF expands to 8 FCC atoms and simulates exact Bragg peaks with FCC systematic absences', () => {
  const sim = simulatePowderXrdFromCif(NIO_CIF, {
    lambdaAngstrom: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 80,
  });

  assert.equal(sim.parsed.formula, 'Ni O');
  assert.equal(sim.parsed.codId, '1010093');
  assert.equal(sim.parsed.expandedSites.length, 8); // 4 Ni + 4 O in FCC cell

  const cuPeaks = projectSticksToWavelength(sim.peaks, 1.5406, 10, 80);
  assert.ok(cuPeaks.length >= 4, `Expected >=4 NiO peaks, got ${cuPeaks.length}`);

  // Verify FCC forbidden (100) at ~21.25 deg and (110) at ~30.2 deg are absent
  const forbidden = cuPeaks.filter((p) => p.twoTheta < 34);
  assert.equal(forbidden.length, 0, 'FCC forbidden reflections should be extinct');

  // Verify (111) ~ 37.25 deg, (200) ~ 43.28 deg, (220) ~ 62.88 deg
  const p111 = cuPeaks.find((p) => Math.abs(p.twoTheta - 37.25) < 0.25);
  const p200 = cuPeaks.find((p) => Math.abs(p.twoTheta - 43.28) < 0.25);
  const p220 = cuPeaks.find((p) => Math.abs(p.twoTheta - 62.88) < 0.25);
  assert.ok(p111, 'Missing NiO (111) peak near 37.25 deg');
  assert.ok(p200, 'Missing NiO (200) peak near 43.28 deg');
  assert.ok(p220, 'Missing NiO (220) peak near 62.88 deg');
  assert.equal(p200!.intensity, 100, '(200) should be strongest peak for rock-salt NiO');

  // Verify wavelength projection to Co K-alpha (1.78897 A) shifts (200) to ~50.6 deg
  const coPeaks = projectSticksToWavelength(sim.peaks, 1.78897, 10, 80);
  const p200Co = coPeaks.find((p) => Math.abs(p.d - p200!.d) < 1e-4);
  assert.ok(p200Co && Math.abs(p200Co.twoTheta - 50.6) < 0.4);
});

test('LiCoO2 hexagonal R-3m CIF simulates strong (003) at ~18.9 deg and suppresses (001)/(002)', () => {
  const sim = simulatePowderXrdFromCif(LICOO2_CIF, {
    lambdaAngstrom: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 75,
  });

  // 3 Li + 3 Co + 6 O = 12 atoms in hexagonal unit cell
  assert.equal(sim.parsed.expandedSites.length, 12);

  const cuPeaks = projectSticksToWavelength(sim.peaks, 1.5406, 10, 75);
  // (001) at ~6.3 and (002) at ~12.6 should be systematically extinct in R-3m
  const extinct002 = cuPeaks.find((p) => Math.abs(p.twoTheta - 12.6) < 0.8);
  assert.equal(extinct002, undefined, '(002) should be extinct in R-3m');

  const p003 = cuPeaks.find((p) => Math.abs(p.twoTheta - 18.93) < 0.25);
  const p104 = cuPeaks.find((p) => Math.abs(p.twoTheta - 45.22) < 0.35);
  assert.ok(p003, 'Missing LiCoO2 (003) near 18.93 deg');
  assert.ok(p104, 'Missing LiCoO2 (104) near 45.22 deg');
});

test('General triclinic metric tensor computes exact d-spacing for non-orthogonal cells', () => {
  const triclinic = computeReciprocalMetric({
    a: 5.0,
    b: 6.0,
    c: 7.0,
    alpha: 80,
    beta: 85,
    gamma: 75,
  });
  assert.ok(triclinic.volume > 190 && triclinic.volume < 210);
  const d100 = computeTriclinicDSpacing(1, 0, 0, triclinic)!;
  const d010 = computeTriclinicDSpacing(0, 1, 0, triclinic)!;
  const d111 = computeTriclinicDSpacing(1, 1, 1, triclinic)!;
  assert.ok(d100 > 4.5 && d100 < 5.0);
  assert.ok(d010 > 5.5 && d010 < 6.0);
  assert.ok(d111 > 2.5 && d111 < 4.5);
});

test('COD search URL builder and proxy prefix helpers format queries cleanly', () => {
  assert.deepEqual(parseElementList('li, co, O, co'), ['Li', 'Co', 'O']);

  const url = buildCodSearchUrl({
    elements: 'Co, O',
    exactElements: true,
    text: 'spinel',
  });
  assert.ok(url.startsWith('https://www.crystallography.net/cod/result?'));
  assert.ok(url.includes('format=json'));
  assert.ok(url.includes('el1=Co'));
  assert.ok(url.includes('el2=O'));
  assert.ok(url.includes('strictmin=2'));
  assert.ok(url.includes('strictmax=2'));
  assert.ok(!url.includes('nel='));
  assert.ok(url.includes('text=spinel'));

  assert.equal(buildCodCifUrl('1010093'), 'https://www.crystallography.net/cod/1010093.cif');

  // Default (blank proxyPrefix) routes through Vercel serverless /api/cod without /result
  const defaultSearchReq = buildCodSearchRequestUrl({
    elements: 'Co, O',
    exactElements: true,
    text: 'spinel',
    codId: '1010093',
  });
  assert.ok(defaultSearchReq.startsWith('/api/cod?'));
  assert.ok(!defaultSearchReq.includes('/result'));
  assert.ok(defaultSearchReq.includes('format=json'));
  assert.ok(defaultSearchReq.includes('id=1010093'));
  assert.ok(defaultSearchReq.includes('el1=Co'));
  assert.ok(defaultSearchReq.includes('el2=O'));
  assert.ok(defaultSearchReq.includes('strictmin=2'));
  assert.ok(defaultSearchReq.includes('strictmax=2'));
  assert.ok(!defaultSearchReq.includes('nel='));
  assert.ok(defaultSearchReq.includes('text=spinel'));

  assert.equal(buildCodCifRequestUrl('1010093'), '/api/cod?cif=1010093');
  assert.equal(buildCodCifRequestUrl('1010093', '   '), '/api/cod?cif=1010093');

  // Custom proxyPrefix override targets upstream crystallography.net through the proxy
  const customSearchReq = buildCodSearchRequestUrl({
    elements: 'Ni, O',
    exactElements: true,
    proxyPrefix: 'https://corsproxy.io/?',
  });
  assert.ok(
    customSearchReq.startsWith(
      'https://corsproxy.io/?https%3A%2F%2Fwww.crystallography.net%2Fcod%2Fresult%3F'
    )
  );
  assert.equal(
    buildCodCifRequestUrl('1010093', 'https://corsproxy.io/?'),
    'https://corsproxy.io/?https%3A%2F%2Fwww.crystallography.net%2Fcod%2F1010093.cif'
  );

  assert.equal(
    applyProxyPrefix('https://www.crystallography.net/cod/1010093.cif', 'https://corsproxy.io/?'),
    'https://corsproxy.io/?https%3A%2F%2Fwww.crystallography.net%2Fcod%2F1010093.cif'
  );
  assert.throws(() =>
    applyProxyPrefix('https://www.crystallography.net/cod/1010093.cif', 'javascript:alert(1)')
  );
});

test('COD Hill formula parser and space group query builder format parameters accurately', () => {
  assert.equal(formatCodFormulaHill('LiCoO2'), 'Co Li O2');
  assert.equal(formatCodFormulaHill('Co3O4'), 'Co3 O4');
  assert.equal(formatCodFormulaHill('TiO2'), 'O2 Ti');
  assert.equal(formatCodFormulaHill('Ca(OH)2'), 'Ca H2 O2');
  assert.equal(formatCodFormulaHill('CH3COOH'), 'C2 H4 O2');
  assert.equal(formatCodFormulaHill('Li Co O2'), 'Co Li O2');

  const reqUrl = buildCodSearchRequestUrl({
    formula: 'LiCoO2',
    sg: 'R -3 m',
  });
  assert.ok(reqUrl.startsWith('/api/cod?'));
  assert.ok(!reqUrl.includes('/result'));
  assert.ok(reqUrl.includes('formula=Co+Li+O2'));
  assert.ok(reqUrl.includes('sg=R+-3+m'));

  assert.equal(inferCrystalSystemFromSpaceGroup('R -3 m :H'), 'hexagonal');
  assert.equal(inferCrystalSystemFromSpaceGroup('F d -3 m'), 'cubic');
  assert.equal(inferCrystalSystemFromSpaceGroup('I 41/a m d'), 'tetragonal');
  assert.equal(inferCrystalSystemFromSpaceGroup('P n m a'), 'orthorhombic');
});

test('COD polymorph deduplication, quality ranking, sorting, and filtering work deterministically', () => {
  const sample: CodSearchEntry[] = [
    {
      codId: '1000001',
      formula: 'Co Li O2',
      sg: 'R -3 m :H',
      mineral: '',
      chemname: '',
      commonname: '',
      title: 'Old unrefined entry',
      a: 2.816,
      c: 14.054,
      vol: 96.5,
      year: 1995,
      rObs: 0.082,
    },
    {
      codId: '1541170',
      formula: 'Co Li O2',
      sg: 'R -3 m',
      mineral: 'Lithium cobalt oxide',
      chemname: '',
      commonname: '',
      title: 'High quality single crystal',
      a: 2.815,
      c: 14.052,
      vol: 96.4,
      year: 2018,
      rObs: 0.021,
    },
    {
      codId: '1538531',
      formula: 'Co3 O4',
      sg: 'F d -3 m',
      mineral: 'Spinel Co3O4',
      chemname: '',
      commonname: '',
      title: 'Spinel oxide',
      a: 8.084,
      c: 8.084,
      vol: 528.3,
      year: 2021,
      rAll: 0.034,
    },
    {
      codId: '9008693',
      formula: 'Ni O',
      sg: 'F m -3 m',
      mineral: 'Bunsenite',
      chemname: '',
      commonname: '',
      title: 'Rock salt NiO',
      a: 4.177,
      c: 4.177,
      vol: 72.9,
      year: 2012,
    },
  ];

  // Deduplication collapses the two Co Li O2 R-3m polymorphs and keeps the R=0.021 entry
  const unique = deduplicateCodPolymorphs(sample);
  assert.equal(unique.length, 3);
  const liCo = unique.find((e) => e.formula === 'Co Li O2');
  assert.equal(liCo?.codId, '1541170');

  // Sort by quality: R=0.021 -> R=0.034 -> no R-factor
  const byQuality = sortCodEntries(unique, 'quality');
  assert.deepEqual(
    byQuality.map((e) => e.codId),
    ['1541170', '1538531', '9008693']
  );

  // Sort by newest year: 2021 -> 2018 -> 2012
  const byYear = sortCodEntries(unique, 'year');
  assert.deepEqual(
    byYear.map((e) => e.codId),
    ['1538531', '1541170', '9008693']
  );

  // Sort by smallest cell volume: 72.9 -> 96.4 -> 528.3
  const byVol = sortCodEntries(unique, 'volume');
  assert.deepEqual(
    byVol.map((e) => e.codId),
    ['9008693', '1541170', '1538531']
  );

  // Client-side filter matches compact space groups and mineral names
  assert.equal(filterCodEntries(unique, 'Fd-3m').length, 1);
  assert.equal(filterCodEntries(unique, 'bunsenite')[0].codId, '9008693');

  // Combined processor respects uniquePolymorphs toggle
  const allUnfiltered = processCodResults(sample, {
    uniquePolymorphs: false,
    sortBy: 'quality',
    filterText: 'R-3m',
  });
  assert.equal(allUnfiltered.length, 2);
});

test('COD search and CIF fetches serve repeat queries from in-memory cache', async () => {
  clearCodCache();
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    fetchCalls++;
    const url = String(input);
    if (url.includes('cif=')) {
      return new Response(NIO_CIF, { status: 200 });
    }
    return new Response(
      JSON.stringify([
        {
          file: '1010093',
          formula: 'Ni O',
          sg: 'F m -3 m',
          mineral: 'Bunsenite',
          a: '4.177',
          c: '4.177',
          vol: '72.88',
          year: '2015',
          Robs: '0.025',
        },
      ]),
      { status: 200 }
    );
  }) as typeof fetch;

  try {
    const first = await searchCod({ formula: 'NiO' });
    const second = await searchCod({ formula: 'NiO' });
    assert.equal(fetchCalls, 1, 'Second identical COD search should hit in-memory cache');
    assert.equal(first.length, 1);
    assert.equal(second[0].rObs, 0.025);
    assert.equal(second[0].vol, 72.88);

    const cif1 = await fetchCodCif('1010093');
    const cif2 = await fetchCodCif('1010093');
    assert.equal(fetchCalls, 2, 'Second identical CIF download should hit in-memory cache');
    assert.equal(cif1, cif2);
  } finally {
    globalThis.fetch = originalFetch;
    clearCodCache();
  }
});

