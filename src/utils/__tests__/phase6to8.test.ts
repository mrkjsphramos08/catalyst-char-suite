import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  createWorkspaceHistory,
  pushWorkspaceHistory,
  undoWorkspaceHistory,
  redoWorkspaceHistory,
  canUndoWorkspace,
  canRedoWorkspace,
  MAX_WORKSPACE_HISTORY,
} from '../workspaceHistory';
import {
  DEFAULT_LTTB_THRESHOLD,
  downsampleLTTB,
  findNearestPointByX,
  detectXMonotonicity,
} from '../downsample';
import {
  classifyFitQuality,
  validateRangeBounds,
  validatePositiveConstant,
  validateUrbachBounds,
  getXrdScientificCautions,
  getRamanScientificCautions,
  getTaucScientificCautions,
  getBetScientificCautions,
} from '../fitDiagnostics';
import { parseSmartTabularData } from '../smartParser';
import type { Point2D } from '../../math/regression';
import { createDefaultModulesState } from '../workspace';
import { deriveAllWorkspaceResults } from '../derivedResults';

test('workspaceHistory: push, undo, redo, branch clear, and 50-entry cap', () => {
  let h = createWorkspaceHistory({ value: 0 });
  assert.equal(canUndoWorkspace(h), false);
  assert.equal(canRedoWorkspace(h), false);

  h = pushWorkspaceHistory(h, { value: 1 }, { now: 1000 });
  h = pushWorkspaceHistory(h, { value: 2 }, { now: 2000 });
  assert.equal(h.present.value, 2);
  assert.equal(canUndoWorkspace(h), true);
  assert.equal(canRedoWorkspace(h), false);

  h = undoWorkspaceHistory(h);
  assert.equal(h.present.value, 1);
  assert.equal(canRedoWorkspace(h), true);

  h = redoWorkspaceHistory(h);
  assert.equal(h.present.value, 2);
  assert.equal(canRedoWorkspace(h), false);

  // Undo once then push a new branch -> redo stack must clear
  h = undoWorkspaceHistory(h);
  h = pushWorkspaceHistory(h, { value: 99 }, { now: 3000 });
  assert.equal(h.present.value, 99);
  assert.equal(canRedoWorkspace(h), false);

  // Enforce bounded 50-entry past stack
  for (let i = 0; i < MAX_WORKSPACE_HISTORY + 25; i++) {
    h = pushWorkspaceHistory(h, { value: 100 + i }, { now: 4000 + i * 1000 });
  }
  assert.equal(h.past.length, MAX_WORKSPACE_HISTORY);
});

test('workspaceHistory: coalesces rapid grouped slider updates and supports undoable reset', () => {
  let h = createWorkspaceHistory({ k: 0.9 });
  // Rapid updates within coalesce window under same groupKey collapse into a single undo entry
  h = pushWorkspaceHistory(h, { k: 0.91 }, { groupKey: 'xrd:k', now: 1000, coalesceMs: 500 });
  h = pushWorkspaceHistory(h, { k: 0.92 }, { groupKey: 'xrd:k', now: 1150, coalesceMs: 500 });
  h = pushWorkspaceHistory(h, { k: 0.95 }, { groupKey: 'xrd:k', now: 1300, coalesceMs: 500 });
  assert.equal(h.past.length, 1);
  assert.equal(h.present.k, 0.95);

  // Simulate undoable Reset pushing fresh defaults
  h = pushWorkspaceHistory(h, { k: 0.9 }, { now: 5000 });
  assert.equal(h.present.k, 0.9);
  assert.equal(h.past.length, 2);

  // Undo immediately restores pre-reset state
  h = undoWorkspaceHistory(h);
  assert.equal(h.present.k, 0.95);
});

test('downsampleLTTB: pass-through below threshold and exact endpoint/peak preservation', () => {
  const small: Point2D[] = Array.from({ length: 120 }, (_, i) => ({
    x: i,
    y: Math.sin(i * 0.1),
  }));
  const pass = downsampleLTTB(small, DEFAULT_LTTB_THRESHOLD);
  assert.equal(pass.length, 120);
  assert.deepEqual(pass[0], small[0]);
  assert.deepEqual(pass[119], small[119]);

  // Synthetic 10,000-point spectrum with a narrow sharp diffraction peak at x = 25.3
  const dense: Point2D[] = Array.from({ length: 10000 }, (_, i) => {
    const x = 10 + (i / 9999) * 70;
    const dx = x - 25.3;
    const peak = 5000 * Math.exp(-(dx * dx) / (2 * 0.04 * 0.04));
    return { x, y: 12 + peak };
  });
  const rawMax = Math.max(...dense.map((p) => p.y));

  const sampled = downsampleLTTB(dense, 1500);
  assert.equal(sampled.length, 1500);
  assert.deepEqual(sampled[0], dense[0]);
  assert.deepEqual(sampled[sampled.length - 1], dense[dense.length - 1]);

  // Sharp peak height must be closely preserved (> 95% of true apex)
  const sampledMax = Math.max(...sampled.map((p) => p.y));
  assert.ok(
    sampledMax >= rawMax * 0.95,
    `Expected sharp peak apex preservation (>= ${(rawMax * 0.95).toFixed(1)}), got ${sampledMax.toFixed(1)}`
  );
});

test('downsampleLTTB: 50,000-point runtime benchmark completes under 50ms', () => {
  const huge: Point2D[] = new Array(50_000);
  for (let i = 0; i < 50_000; i++) {
    const x = 5 + (i / 49_999) * 85;
    const y =
      100 +
      4500 * Math.exp(-Math.pow((x - 28.44) / 0.08, 2)) +
      2800 * Math.exp(-Math.pow((x - 47.3) / 0.11, 2)) +
      Math.sin(i * 0.05) * 4;
    huge[i] = { x, y };
  }

  const t0 = performance.now();
  const out = downsampleLTTB(huge, DEFAULT_LTTB_THRESHOLD);
  const elapsedMs = performance.now() - t0;

  assert.equal(out.length, DEFAULT_LTTB_THRESHOLD);
  assert.deepEqual(out[0], huge[0]);
  assert.deepEqual(out[out.length - 1], huge[huge.length - 1]);
  assert.ok(
    elapsedMs < 50,
    `Expected 50k LTTB downsampling < 50ms, measured ${elapsedMs.toFixed(2)}ms`
  );
  console.log(`  [benchmark] downsampleLTTB(50,000 -> 2,500): ${elapsedMs.toFixed(2)} ms`);
});

test('findNearestPointByX: O(log N) binary search works for asc, desc, and non-monotonic traces', () => {
  const asc: Point2D[] = [
    { x: 10, y: 1 },
    { x: 20, y: 2 },
    { x: 30, y: 3 },
    { x: 40, y: 4 },
  ];
  assert.equal(detectXMonotonicity(asc), 'asc');
  assert.equal(findNearestPointByX(asc, 26)?.x, 30);

  const desc = [...asc].reverse();
  assert.equal(detectXMonotonicity(desc), 'desc');
  assert.equal(findNearestPointByX(desc, 14)?.x, 10);

  const loop: Point2D[] = [
    { x: 0.1, y: 10 },
    { x: 0.9, y: 90 },
    { x: 0.5, y: 65 },
  ];
  assert.equal(detectXMonotonicity(loop), 'none');
  assert.equal(findNearestPointByX(loop, 0.48)?.x, 0.5);
});

test('fitDiagnostics: fit quality classification and inline range/constant validators', () => {
  const good = classifyFitQuality(0.996);
  assert.ok(good);
  assert.equal(good.tier, 'good');
  assert.equal(good.label, 'Good');

  const mod = classifyFitQuality(0.96);
  assert.ok(mod);
  assert.equal(mod.tier, 'moderate');

  const poor = classifyFitQuality(0.89);
  assert.ok(poor);
  assert.equal(poor.tier, 'poor');

  assert.equal(classifyFitQuality(null), null);

  assert.equal(validateRangeBounds(10, 20, 5, 80, { unit: '°' }), null);
  assert.match(validateRangeBounds(30, 20, 5, 80, { unit: '°' }) ?? '', /must be less than max/);
  assert.match(validateRangeBounds(2, 20, 5, 80, { unit: '°' }) ?? '', /within dataset domain/);

  assert.equal(validatePositiveConstant(0.9, 'Shape factor K'), null);
  assert.match(validatePositiveConstant(0, 'Shape factor K') ?? '', /strictly positive/);
  assert.match(validatePositiveConstant(-1, 'Shape factor K') ?? '', /strictly positive/);

  assert.equal(validateUrbachBounds(2.5, 3.0, 3.2, 1.5, 5.0), null);
  assert.match(validateUrbachBounds(2.5, 3.25, 3.2, 1.5, 5.0) ?? '', /strictly below Eg/);
});

test('fitDiagnostics: scientific caution helpers flag domain violations accurately', () => {
  const modules = createDefaultModulesState();
  const derived = deriveAllWorkspaceResults(modules);

  // XRD: β_obs <= β_inst triggers instrument-limited warning; < 2 W-H peaks triggers microstrain caution
  const xrdHighBetaInst = { ...modules.xrd, betaInst: 10.0, whPeaks: [] };
  const xrdCautions = getXrdScientificCautions(xrdHighBetaInst, derived.xrd);
  assert.ok(xrdCautions.some((c) => c.id === 'xrd-instrument-limited' && c.tone === 'warn'));

  const xrdNegK = { ...modules.xrd, shapeFactorK: 0 };
  const xrdNegKCautions = getXrdScientificCautions(xrdNegK, derived.xrd);
  assert.ok(xrdNegKCautions.some((c) => c.id === 'xrd-k-nonpositive' && c.tone === 'error'));

  // Raman: laser outside 325-633 nm on carbon sample triggers Cançado warning
  const ramanWith785 = {
    ...derived.raman,
    activeLaserNm: 785,
    bandRatio: { ...derived.raman.bandRatio, isCarbonDGRatio: true },
  };
  const ramanCautions = getRamanScientificCautions(modules.raman, ramanWith785);
  assert.ok(ramanCautions.some((c) => c.id === 'raman-cancado-laser'));

  // Tauc: Urbach tail exceeding Eg & < 5 points trigger cautions
  const taucStateOpen = { ...modules.tauc, urbachOpen: true, urbachMax: 3.5 };
  const taucWithHighUrbach = {
    ...derived.tauc,
    urbach: { ...derived.tauc.urbach, exceedsBandGap: true, fitCount: 3 },
  };
  const taucCautions = getTaucScientificCautions(taucStateOpen, taucWithHighUrbach);
  assert.ok(taucCautions.some((c) => c.id === 'tauc-urbach-exceeds-eg'));
  assert.ok(taucCautions.some((c) => c.id === 'tauc-urbach-few-pts'));

  // BET: invalid cross-section triggers error caution
  const betBadSigma = { ...modules.bet, crossSection: 0 };
  const betCautions = getBetScientificCautions(betBadSigma, derived.bet);
  assert.ok(betCautions.some((c) => c.id === 'bet-sigma-invalid' && c.tone === 'error'));
});

test('smartParser: parseSmartTabularData reports exact line numbers and bad tokens on failure', () => {
  const badCsv = [
    '# XRD export',
    '2theta,intensity',
    '10.0,120',
    '10.5,N/A',
    '11.0,bad_val',
  ].join('\n');
  const res = parseSmartTabularData(badCsv);
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.match(res.error, /Line 4: expected numeric X\/Y pair, found "N\/A"/);
  }

  const emptyRes = parseSmartTabularData('   \n# only comments\n');
  assert.equal(emptyRes.ok, false);
  if (!emptyRes.ok) {
    assert.match(emptyRes.error, /Could not detect at least 2 numeric columns/);
  }
});
