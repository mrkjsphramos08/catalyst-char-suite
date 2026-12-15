import test from 'node:test';
import assert from 'node:assert/strict';
import { isJcampText, parseJcampDx } from './jcamp';
import { clearNistCache, fetchNistJcamp, searchNistIr } from '../services/nist';

const SAMPLE_NIST_ACETONE_JDX = `##TITLE=Acetone
##JCAMP-DX=4.24 $$ NIST/EPA Gas-Phase Infrared Database
##DATA TYPE=INFRARED SPECTRUM
##CAS REGISTRY NO=67-64-1
##MOLFORM=C3 H6 O
##STATE=GAS
##XUNITS=1/CM
##YUNITS=TRANSMITTANCE
##FIRSTX=1700.0
##LASTX=1736.0
##XFACTOR=1.0
##YFACTOR=0.001
##DELTAX=4.0
##NPOINTS=10
##XYDATA=(X++(Y..Y)) $$ multi-Y per line
1700.0 950 920 840 610 220 $$ C=O band descent
1720.0 180 420 790 910 960
##END=
9999.0 0.0 0.0
`;

test('parseJcampDx decodes NIST (X++(Y..Y)) with YFACTOR, fractional T->%T scaling, and $$ comments', () => {
  assert.equal(isJcampText(SAMPLE_NIST_ACETONE_JDX, 'acetone.jdx'), true);

  const spec = parseJcampDx(SAMPLE_NIST_ACETONE_JDX);
  assert.equal(spec.title, 'Acetone');
  assert.equal(spec.formula, 'C3 H6 O');
  assert.equal(spec.cas, '67-64-1');
  assert.equal(spec.state, 'GAS');
  assert.equal(spec.yMode, 'transmittance');
  assert.equal(spec.points.length, 10);

  // First point: x=1700, raw y=950 * 0.001 = 0.95 -> scaled to 95.0 %T
  assert.equal(spec.points[0].x, 1700);
  assert.ok(Math.abs(spec.points[0].y - 95.0) < 1e-6);

  // Strong C=O trough at 1720 cm⁻¹: raw y=180 * 0.001 = 0.18 -> 18.0 %T
  const trough = spec.points.find((p) => p.x === 1720);
  assert.ok(trough && Math.abs(trough.y - 18.0) < 1e-6);

  // Last point: x=1736 (must ignore trailing data after ##END=)
  assert.equal(spec.points[spec.points.length - 1].x, 1736);
});

test('parseJcampDx handles MICROMETERS->cm⁻¹ conversion, Absorbance mode, and (XY..XY) pairs', () => {
  const micronJdx = `##TITLE=Ethanol Microns
##JCAMP-DX=5.00
##MOLFORM=C2H6O
##XUNITS=MICROMETERS
##YUNITS=ABSORBANCE
##XFACTOR=1
##YFACTOR=1
##XYDATA=(XY..XY)
2.50 0.05
3.00 0.82
5.00 0.04
10.00 0.65
##END=
`;

  const spec = parseJcampDx(micronJdx);
  assert.equal(spec.yMode, 'absorbance');
  assert.equal(spec.points.length, 4);

  // Sorted ascending in wavenumber: 10 um -> 1000 cm⁻¹, 2.5 um -> 4000 cm⁻¹
  assert.ok(Math.abs(spec.points[0].x - 1000) < 1e-6);
  assert.ok(Math.abs(spec.points[0].y - 0.65) < 1e-6);
  assert.ok(Math.abs(spec.points[3].x - 4000) < 1e-6);
  assert.ok(Math.abs(spec.points[3].y - 0.05) < 1e-6);
});

test('parseJcampDx computes DELTAX from (LASTX-FIRSTX)/(NPOINTS-1) and decodes ASDF SQZ/DIF/DUP lines', () => {
  // Raw Y sequence: 100, 105, 110, 110, 102 -> SQZ 'A00', DIF 'N' (+5), DUP 'T' (repeat diff +5 -> 110), DIF '%' (+0 -> 110), DIF 'q' (-8 -> 102)
  const asdfJdx = `##TITLE=ASDF Test
##XUNITS=1/CM
##YUNITS=ABSORBANCE
##FIRSTX=500
##LASTX=540
##NPOINTS=5
##XFACTOR=1
##YFACTOR=0.01
##XYDATA=(X++(Y..Y))
500 A00NT%q
##END=
`;

  const spec = parseJcampDx(asdfJdx);
  assert.equal(spec.yMode, 'absorbance');
  assert.equal(spec.points.length, 5);
  assert.deepEqual(
    spec.points.map((p) => p.x),
    [500, 510, 520, 530, 540]
  );
  const ys = spec.points.map((p) => Number(p.y.toFixed(2)));
  assert.deepEqual(ys, [1.0, 1.05, 1.1, 1.1, 1.02]);
});

test('NIST service queries /api/nist, caches search & JCAMP responses, and handles 404 gracefully', async () => {
  clearNistCache();
  const calls: string[] = [];
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);

    if (url.startsWith('/api/nist?q=')) {
      return new Response(
        JSON.stringify({
          results: [
            {
              nistId: 'C67641',
              name: 'Acetone',
              formula: 'C3H6O',
              cas: '67-64-1',
              indices: [0, 1],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.includes('jcamp=C67641')) {
      return new Response(SAMPLE_NIST_ACETONE_JDX, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
    }

    return new Response(
      JSON.stringify({ error: 'No downloadable IR JCAMP-DX spectrum found for this entry.' }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const res1 = await searchNistIr('acetone');
    assert.equal(res1.length, 1);
    assert.equal(res1[0].nistId, 'C67641');

    // Second call hits cache (no extra fetch)
    const res2 = await searchNistIr('Acetone');
    assert.equal(res2.length, 1);
    assert.equal(calls.length, 1);

    const spec1 = await fetchNistJcamp('C67641', 0);
    assert.equal(spec1.title, 'Acetone');
    assert.equal(spec1.points.length, 10);

    // Repeat fetch hits JCAMP cache
    const spec2 = await fetchNistJcamp('c67641', 0);
    assert.equal(spec2.points.length, 10);
    assert.equal(calls.length, 2);

    // Missing JCAMP returns clear error message
    await assert.rejects(
      () => fetchNistJcamp('C00000', 0),
      /No downloadable IR JCAMP-DX spectrum found/i
    );
  } finally {
    globalThis.fetch = origFetch;
    clearNistCache();
  }
});
