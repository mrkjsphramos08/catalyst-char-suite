import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { deriveAllWorkspaceResults } from '../derivedResults';
import { buildSampleDossierReport, assessMixedMaterials, normalizeMaterialKey } from '../dossierReport';
import { dossierToCsv, dossierToMarkdown, formatDossierRowDisplayValue } from '../dossierExport';
import {
  PHASELAB_VERSION,
  computeAllWorkspaceKpis,
  createDefaultModulesState,
  createDefaultSampleMetadata,
  parseWorkspaceJson,
  serializeWorkspaceToJson,
  type WorkspaceModulesState,
} from '../workspace';
import { XRD_PRESETS, TAUC_PRESETS, BET_PRESETS } from '../../data/presets';
import { RAMAN_PRESETS } from '../../math/raman';
import { FTIR_PRESETS } from '../../math/ftir';

function makeUploadedDataset(fileName: string, points: Array<{ x: number; y: number }>) {
  return {
    fileName,
    table: {
      headers: ['X', 'Y'],
      rows: points.map((p) => [p.x, p.y]),
      columnCount: 2,
      delimiterLabel: 'CSV',
      skippedHeaderLines: 0,
    },
    xCol: 0,
    yCol: 1,
    points,
  };
}

describe('Sample Dossier Report Model & Single-Source Exports', () => {
  it('maintains exact digit-for-digit parity across SampleDossierReport, Markdown, CSV, and derived results', () => {
    const modules = createDefaultModulesState();
    const meta = {
      ...createDefaultSampleMetadata(),
      sampleName: 'Anatase-Batch-07',
      formula: 'TiO2',
      operator: 'Dr. M. Curie',
      date: '2026-04-12',
      notes: 'Calcined at 500 C in air for 2 h.',
    };
    const derived = deriveAllWorkspaceResults(modules);
    const report = buildSampleDossierReport(
      { sampleMetadata: meta, modules },
      derived,
      { generatedAt: '2026-04-12T10:30:00.000Z' }
    );

    assert.equal(report.softwareVersion, PHASELAB_VERSION);
    assert.equal(report.sampleMetadata.operator, 'Dr. M. Curie');
    assert.equal(report.sections.length, 5);
    assert.equal(report.appendixEquations.length, 5);
    assert.ok(report.reproducibilityParams.length >= 14);

    const findRow = (moduleId: string, rowId: string) =>
      report.sections.find((s) => s.moduleId === moduleId)?.rows.find((r) => r.id === rowId);

    // Exact numeric parity against derived results
    assert.equal(findRow('xrd', 'xrd-two-theta')?.value, derived.xrd.display.twoTheta0);
    assert.equal(findRow('xrd', 'xrd-d-spacing')?.value, derived.xrd.display.dSpacing);
    assert.equal(findRow('xrd', 'xrd-scherrer')?.value, derived.xrd.display.scherrerSize);
    assert.equal(findRow('raman', 'raman-primary-shift')?.value, derived.raman.display.dominantShift);
    assert.equal(findRow('raman', 'raman-r2')?.value, derived.raman.display.fitR2);
    assert.equal(findRow('ftir', 'ftir-family')?.value, derived.ftir.display.materialFamilyLabel);
    assert.equal(findRow('tauc', 'tauc-eg')?.value, derived.tauc.display.bandGapEv);
    assert.equal(findRow('tauc', 'tauc-onset')?.value, derived.tauc.display.absorptionOnsetNm);
    assert.equal(findRow('bet', 'bet-sbet')?.value, derived.bet.display.betSurfaceArea);
    assert.equal(findRow('bet', 'bet-c')?.value, derived.bet.display.betConstantC);
    assert.equal(findRow('bet', 'bet-dpeak')?.value, derived.bet.display.bjhPeakDiameter);

    // Markdown & CSV export single-source parity
    const md = dossierToMarkdown(report, { includeMethods: true });
    const csv = dossierToCsv(report);

    assert.ok(md.includes(`# PhaseLab Sample Characterization Dossier — ${meta.sampleName}`));
    assert.ok(md.includes(`**Operator:** Dr. M. Curie`));
    assert.ok(md.includes(`**Software:** ${PHASELAB_VERSION}`));
    assert.ok(md.includes('## Appendix B — Reproducibility Parameter Snapshot'));

    assert.ok(csv.includes(`# Operator,Dr. M. Curie`));
    assert.ok(csv.includes(`# Software,${PHASELAB_VERSION}`));
    assert.ok(csv.includes('Module,Parameter,Value,Uncertainty,Unit,Method / Model,Status,Dataset,Source'));

    for (const section of report.sections) {
      assert.ok(md.includes(`## ${section.title}`));
      assert.ok(md.includes(`**Dataset:** ${section.datasetName} · **Source:** ${section.sourceBadgeLabel}`));
      for (const row of section.rows) {
        const display = formatDossierRowDisplayValue(row).replace(/\|/g, '/');
        assert.ok(
          md.includes(display),
          `Markdown missing "${display}" for row ${row.id}`
        );
        if (row.status === 'ok' && row.value !== null) {
          assert.ok(
            csv.includes(row.value),
            `CSV missing "${row.value}" for row ${row.id}`
          );
        }
      }
    }

    // Excluding methods omits Appendix B and Method column
    const mdCompact = dossierToMarkdown(report, { includeMethods: false });
    assert.ok(!mdCompact.includes('## Appendix B'));
    assert.ok(!mdCompact.includes('Method / Model'));
  });

  it('triggers mixed-material warning on default 5 presets and clears when matching uploaded datasets share one stem', () => {
    const defaultModules = createDefaultModulesState();
    const defaultDerived = deriveAllWorkspaceResults(defaultModules);
    const defaultReport = buildSampleDossierReport(
      { sampleMetadata: createDefaultSampleMetadata(), modules: defaultModules },
      defaultDerived
    );

    assert.equal(defaultReport.mixedMaterial.isMixed, true);
    assert.equal(defaultReport.mixedMaterial.distinctMaterialCount, 5);
    assert.ok(defaultReport.mixedMaterial.warningMessage);
    for (const section of defaultReport.sections) {
      assert.equal(section.sourceType, 'preset');
      assert.equal(section.sourceBadgeLabel, 'Demo / Preset Data');
    }

    // Unified sample uploaded across all 5 modules sharing stem "Batch42"
    assert.equal(normalizeMaterialKey('Batch42_XRD.xy'), 'batch42');
    assert.equal(normalizeMaterialKey('Batch42_Raman.txt'), 'batch42');
    assert.equal(normalizeMaterialKey('Batch42_FTIR.csv'), 'batch42');
    assert.equal(normalizeMaterialKey('Batch42_UVVis.csv'), 'batch42');
    assert.equal(normalizeMaterialKey('Batch42_BET.csv'), 'batch42');

    const unifiedModules: WorkspaceModulesState = {
      ...defaultModules,
      xrd: {
        ...defaultModules.xrd,
        datasets: [
          {
            id: 'slot-1',
            label: 'Batch42_XRD.xy',
            presetId: null,
            uploaded: makeUploadedDataset('Batch42_XRD.xy', XRD_PRESETS[0].points),
            points: XRD_PRESETS[0].points,
          },
        ],
      },
      raman: {
        ...defaultModules.raman,
        datasets: [
          {
            id: 'raman-slot-1',
            label: 'Batch42_Raman.txt',
            presetId: null,
            uploaded: makeUploadedDataset('Batch42_Raman.txt', RAMAN_PRESETS[0].points),
            points: RAMAN_PRESETS[0].points,
          },
        ],
      },
      ftir: {
        ...defaultModules.ftir,
        datasets: [
          {
            id: 'ftir-slot-1',
            label: 'Batch42_FTIR.csv',
            presetId: null,
            uploaded: makeUploadedDataset('Batch42_FTIR.csv', FTIR_PRESETS[0].points),
            inputMode: FTIR_PRESETS[0].inputMode,
            points: FTIR_PRESETS[0].points,
          },
        ],
      },
      tauc: {
        ...defaultModules.tauc,
        presetId: null,
        uploaded: makeUploadedDataset('Batch42_UVVis.csv', TAUC_PRESETS[0].points),
      },
      bet: {
        ...defaultModules.bet,
        presetId: null,
        uploadedPrimary: {
          dataset: makeUploadedDataset('Batch42_BET.csv', BET_PRESETS[0].adsorption),
          adsorption: BET_PRESETS[0].adsorption,
          desorption: BET_PRESETS[0].desorption,
        },
      },
    };

    const unifiedDerived = deriveAllWorkspaceResults(unifiedModules);
    const unifiedReport = buildSampleDossierReport(
      { sampleMetadata: createDefaultSampleMetadata(), modules: unifiedModules },
      unifiedDerived
    );

    assert.equal(unifiedReport.mixedMaterial.isMixed, false);
    assert.equal(unifiedReport.mixedMaterial.distinctMaterialCount, 1);
    assert.equal(unifiedReport.mixedMaterial.warningMessage, null);
    for (const section of unifiedReport.sections) {
      assert.equal(section.sourceType, 'uploaded');
      assert.equal(section.sourceBadgeLabel, 'Uploaded Data');
    }

    // Two distinct uploaded datasets still trigger warning
    const twoUploaded = assessMixedMaterials([
      { moduleId: 'xrd', datasetName: 'Batch42_XRD.xy', sourceType: 'uploaded' },
      { moduleId: 'raman', datasetName: 'OtherSample_Raman.txt', sourceType: 'uploaded' },
    ]);
    assert.equal(twoUploaded.isMixed, true);
    assert.equal(twoUploaded.distinctMaterialCount, 2);
  });

  it('never renders bare "-" dashes in parameter statuses and explicitly categorizes Not run and N/A rows', () => {
    const modules = createDefaultModulesState();
    const derived = deriveAllWorkspaceResults(modules);
    const report = buildSampleDossierReport(
      { sampleMetadata: createDefaultSampleMetadata(), modules },
      derived
    );

    for (const section of report.sections) {
      for (const row of section.rows) {
        assert.notEqual(row.value, '-', `Row ${row.id} produced bare "-" value`);
        assert.notEqual(row.value, '—', `Row ${row.id} produced bare "—" value instead of status`);
        assert.notEqual(formatDossierRowDisplayValue(row), '-');
      }
    }

    // Default XRD has 0 W-H peaks -> Not run with deep-link to xrd / wh
    const whRow = report.sections
      .find((s) => s.moduleId === 'xrd')
      ?.rows.find((r) => r.id === 'xrd-wh-size');
    assert.equal(whRow?.status, 'not_run');
    assert.equal(whRow?.value, null);
    assert.deepEqual(whRow?.actionTarget, { tab: 'xrd', subTab: 'wh' });

    // Default BET (SBA-15) has negligible microporosity -> N/A on S_micro
    const sMicroRow = report.sections
      .find((s) => s.moduleId === 'bet')
      ?.rows.find((r) => r.id === 'bet-smicro');
    assert.equal(sMicroRow?.status, 'not_applicable');
    assert.equal(sMicroRow?.value, null);
    assert.ok(sMicroRow?.note && sMicroRow.note.includes('Non-microporous'));

    // Non-carbon Raman preset (raman-tio2) -> N/A on Cançado La
    const anataseRaman = RAMAN_PRESETS.find((p) => p.id === 'raman-tio2')!;
    const nonCarbonModules: WorkspaceModulesState = {
      ...modules,
      raman: {
        ...modules.raman,
        datasets: [
          {
            id: 'raman-slot-1',
            label: anataseRaman.shortName,
            presetId: anataseRaman.id,
            uploaded: null,
            points: anataseRaman.points,
          },
        ],
        winMin: anataseRaman.defaultWindow[0],
        winMax: anataseRaman.defaultWindow[1],
      },
    };
    const nonCarbonDerived = deriveAllWorkspaceResults(nonCarbonModules);
    const nonCarbonReport = buildSampleDossierReport(
      { sampleMetadata: createDefaultSampleMetadata(), modules: nonCarbonModules },
      nonCarbonDerived
    );
    const laRow = nonCarbonReport.sections
      .find((s) => s.moduleId === 'raman')
      ?.rows.find((r) => r.id === 'raman-cancado');
    assert.equal(laRow?.status, 'not_applicable');
    assert.equal(laRow?.value, null);
    assert.ok(laRow?.note && laRow.note.includes('Non-carbon'));
  });

  it('maintains backward compatibility loading a v1.0 .phaselab.json session missing sampleMetadata.operator', () => {
    const modules = createDefaultModulesState();
    const meta = createDefaultSampleMetadata();
    const kpis = computeAllWorkspaceKpis(modules);
    const rawJson = serializeWorkspaceToJson({ sampleMetadata: meta, modules, kpis });
    const parsedObj = JSON.parse(rawJson);
    delete parsedObj.sampleMetadata.operator;

    const restored = parseWorkspaceJson(JSON.stringify(parsedObj));
    assert.equal(restored.ok, true);
    if (restored.ok) {
      assert.equal(restored.session.sampleMetadata.operator, '');
      const derived = deriveAllWorkspaceResults(restored.session.modules);
      const report = buildSampleDossierReport(
        {
          sampleMetadata: restored.session.sampleMetadata,
          modules: restored.session.modules,
        },
        derived
      );
      assert.equal(report.sampleMetadata.operator, '');
      const md = dossierToMarkdown(report);
      assert.ok(md.includes('**Operator:** Not specified'));
    }
  });
});
