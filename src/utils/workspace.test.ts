import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKSPACE_SCHEMA_VERSION,
  WORKSPACE_STORAGE_KEY,
  buildDossierRows,
  computeAllWorkspaceKpis,
  createDefaultModulesState,
  createDefaultSampleMetadata,
  formatDossierCsv,
  formatDossierMarkdown,
  loadWorkspaceFromStorage,
  parseWorkspaceJson,
  sanitizeSampleFilename,
  saveWorkspaceToStorage,
  serializeWorkspaceToJson,
  type StorageLike,
} from './workspace';

test('default workspace computes valid KPIs across all 5 characterization modules', () => {
  const meta = createDefaultSampleMetadata();
  const modules = createDefaultModulesState();
  const kpis = computeAllWorkspaceKpis(modules);

  assert.equal(meta.sampleName, 'Sample-01');
  assert.ok(kpis.xrd.primaryTwoThetaDeg !== null && kpis.xrd.primaryTwoThetaDeg > 15);
  assert.ok(kpis.xrd.dSpacingAngstrom !== null && kpis.xrd.dSpacingAngstrom > 1);
  assert.ok(kpis.xrd.crystallinityIndexPct !== null && kpis.xrd.crystallinityIndexPct > 0);
  assert.equal(kpis.xrd.sourceType, 'preset');

  assert.equal(kpis.raman.laserNm, 532);
  assert.ok(kpis.raman.dominantShiftCm !== null && kpis.raman.dominantShiftCm > 1000);
  assert.ok(kpis.raman.bandRatioHeight !== null && kpis.raman.bandRatioHeight > 0);
  assert.ok(kpis.raman.topRruffMatch !== null);

  assert.equal(kpis.ftir.displayMode, 'transmittance');
  assert.ok(kpis.ftir.topBands.length > 0);
  assert.ok(kpis.ftir.integratedAreaAbsCm !== null && kpis.ftir.integratedAreaAbsCm > 0);

  assert.ok(kpis.tauc.bandGapEv !== null && Math.abs(kpis.tauc.bandGapEv - 3.2) < 0.15);
  assert.ok(kpis.tauc.urbachEnergyMev !== null && kpis.tauc.urbachEnergyMev > 20);

  assert.ok(kpis.bet.betSurfaceAreaM2g !== null && kpis.bet.betSurfaceAreaM2g > 200);
  assert.ok(kpis.bet.iupacClassification.includes('Type IV'));
  assert.ok(kpis.bet.rouquerolStatus.startsWith('Pass'));
});

test('serializeWorkspaceToJson and parseWorkspaceJson round-trip custom settings & metadata', () => {
  const meta = {
    sampleName: 'LiCoO2-800C',
    formula: 'LiCoO2',
    notes: 'Calcined 800 C in O2 for 12 h',
    date: '2026-12-15',
  };
  const modules = createDefaultModulesState();
  modules.xrd.sgWindow = 9;
  modules.xrd.stripKAlpha2 = true;
  modules.tauc.extrapolationMode = 'makula';
  modules.bet.bjhBranch = 'adsorption';
  const kpis = computeAllWorkspaceKpis(modules);

  const json = serializeWorkspaceToJson({ sampleMetadata: meta, modules, kpis });
  const rawObj = JSON.parse(json);
  assert.equal(rawObj.schemaVersion, WORKSPACE_SCHEMA_VERSION);
  assert.ok(typeof rawObj.exportedAt === 'string');

  const parsed = parseWorkspaceJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.session.sampleMetadata.sampleName, 'LiCoO2-800C');
    assert.equal(parsed.session.sampleMetadata.formula, 'LiCoO2');
    assert.equal(parsed.session.sampleMetadata.notes, 'Calcined 800 C in O2 for 12 h');
    assert.equal(parsed.session.modules.xrd.sgWindow, 9);
    assert.equal(parsed.session.modules.xrd.stripKAlpha2, true);
    assert.equal(parsed.session.modules.tauc.extrapolationMode, 'makula');
    assert.equal(parsed.session.modules.bet.bjhBranch, 'adsorption');
    assert.equal(parsed.session.kpis.tauc.extrapolationMethod, 'Makuła (2-Tangent)');
  }
});

test('parseWorkspaceJson rejects malformed JSON and unsupported schemaVersion', () => {
  const badJson = parseWorkspaceJson('{not valid json');
  assert.equal(badJson.ok, false);

  const wrongVersion = parseWorkspaceJson(
    JSON.stringify({ schemaVersion: '2.5', sampleMetadata: { sampleName: 'X' } })
  );
  assert.equal(wrongVersion.ok, false);
  if (!wrongVersion.ok) {
    assert.match(wrongVersion.error, /Unsupported schemaVersion/);
  }
});

test('saveWorkspaceToStorage restores normally and falls back gracefully on QuotaExceededError', () => {
  const meta = { ...createDefaultSampleMetadata(), sampleName: 'PtCu-SiO2' };
  const modules = createDefaultModulesState();
  // Attach a large uploaded dataset to XRD
  const largePts = Array.from({ length: 5000 }, (_, i) => ({ x: 10 + i * 0.01, y: Math.sin(i) * 100 }));
  modules.xrd.datasets[0] = {
    id: 'slot-1',
    label: 'PtCu_custom',
    presetId: null,
    uploaded: {
      fileName: 'PtCu_custom.xy',
      table: {
        headers: ['2theta', 'intensity'],
        rows: largePts.map((p) => [p.x, p.y]),
        delimiterLabel: 'Whitespace',
        skippedHeaderLines: 0,
        columnCount: 2,
      },
      xCol: 0,
      yCol: 1,
      points: largePts,
    },
    points: largePts,
  };
  const kpis = computeAllWorkspaceKpis(modules);

  // 1. Normal storage
  const map = new Map<string, string>();
  const normalStorage: StorageLike = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
  const status1 = saveWorkspaceToStorage({ sampleMetadata: meta, modules, kpis }, normalStorage);
  assert.equal(status1, 'full');
  assert.ok(map.has(WORKSPACE_STORAGE_KEY));

  const restored1 = loadWorkspaceFromStorage(normalStorage);
  assert.ok(restored1 !== null);
  assert.equal(restored1?.sampleMetadata.sampleName, 'PtCu-SiO2');
  assert.equal(restored1?.modules.xrd.datasets[0].points.length, 5000);

  // 2. Quota-constrained storage (rejects payloads > 25 KB, forcing settings-only fallback)
  const slimMap = new Map<string, string>();
  const quotaStorage: StorageLike = {
    getItem: (k) => slimMap.get(k) ?? null,
    setItem: (k, v) => {
      if (v.length > 25000) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      slimMap.set(k, v);
    },
  };

  const status2 = saveWorkspaceToStorage({ sampleMetadata: meta, modules, kpis }, quotaStorage);
  assert.equal(status2, 'settings-only');
  const restored2 = loadWorkspaceFromStorage(quotaStorage);
  assert.ok(restored2 !== null);
  assert.equal(restored2?.sampleMetadata.sampleName, 'PtCu-SiO2');
  // Rehydrated with valid default points so UI never crashes
  assert.ok((restored2?.modules.xrd.datasets[0].points.length ?? 0) > 100);
});

test('dossier Markdown, CSV, and filename sanitization produce clean archival outputs', () => {
  const meta = {
    sampleName: 'LiCoO2 / 800°C (Batch #2)',
    formula: 'LiCoO2',
    notes: 'O2 anneal, 12h',
    date: '2026-12-15',
  };
  const modules = createDefaultModulesState();
  const kpis = computeAllWorkspaceKpis(modules);

  assert.equal(sanitizeSampleFilename(meta.sampleName), 'licoo2-800-c-batch-2');
  assert.equal(sanitizeSampleFilename('   '), 'sample-01');

  const rows = buildDossierRows(kpis);
  assert.ok(rows.length >= 25);
  const uniqueModules = new Set(rows.map((r) => r.moduleId));
  assert.deepEqual([...uniqueModules].sort(), ['bet', 'ftir', 'raman', 'tauc', 'xrd']);

  const md = formatDossierMarkdown(meta, kpis);
  assert.match(md, /# PhaseLab Sample Characterization Dossier — LiCoO2 \/ 800°C \(Batch #2\)/);
  assert.match(md, /\| Module\s+\| Parameter\s+\| Value/);
  assert.match(md, /Built-in Preset/);

  const csv = formatDossierCsv(meta, kpis);
  const lines = csv.split('\n');
  assert.ok(lines.includes('Module,Parameter,Value,Unit,Dataset,Source'));
  assert.ok(lines.some((l) => l.startsWith('BET,BET Specific Surface Area')));
});
