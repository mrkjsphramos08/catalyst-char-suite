import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_FIGURE_MODULES,
  applyJournalPreset,
  autoLabelAllPanels,
  createDefaultAllFigureStyles,
  getJournalExportDimensions,
  syncStyleToAllModules,
} from '../figureStyle';
import { buildDossierFigureSvg } from '../dossierFigurePack';
import { PHASELAB_VERSION, createDefaultModulesState } from '../workspace';
import { deriveAllWorkspaceResults } from '../derivedResults';
import { layoutWindowBadge, rectsOverlap } from '../labelLayout';
import { hasForeignElementsInChemname as hasForeignClient } from '../../services/cod';
import {
  filterCodRowsByExactElements,
  hasForeignElementsInChemname as hasForeignServer,
} from '../../../api/cod.js';

describe('PhaseLab v1.4.1 Drop-In Journal Polish Hotfix', () => {
  it('computes unified physical-aspect journal export dimensions across presets and DPIs', () => {
    const acs600 = getJournalExportDimensions('acs-single', 600);
    assert.equal(acs600.widthAttr, '3.33in');
    assert.equal(acs600.heightAttr, '2.56in');
    assert.equal(acs600.logicalWidth, 640);
    assert.equal(acs600.logicalHeight, 492);
    assert.ok(
      Math.abs(acs600.logicalWidth / acs600.logicalHeight - 3.33 / 2.56) < 0.01,
      'ACS Single logical viewBox must match 3.33:2.56 aspect ratio'
    );
    assert.equal(acs600.pixelWidth, 1998);
    assert.equal(acs600.pixelHeight, 1535);

    const acs300 = getJournalExportDimensions('acs-single', 300);
    assert.equal(acs300.pixelWidth, 999);
    assert.equal(acs300.pixelHeight, 768);

    const acsDouble600 = getJournalExportDimensions('acs-double', 600);
    assert.equal(acsDouble600.widthAttr, '7.00in');
    assert.equal(acsDouble600.heightAttr, '3.74in');
    assert.equal(acsDouble600.logicalWidth, 960);
    assert.equal(acsDouble600.logicalHeight, 513);
    assert.equal(acsDouble600.pixelWidth, 4200);

    const nature600 = getJournalExportDimensions('nature', 600);
    assert.equal(nature600.widthAttr, '89mm');
    assert.equal(nature600.heightAttr, '68mm');
    assert.equal(nature600.logicalWidth, 640);
    assert.equal(nature600.logicalHeight, 489);

    const elsevier600 = getJournalExportDimensions('elsevier', 600);
    assert.equal(elsevier600.widthAttr, '90mm');
    assert.equal(elsevier600.heightAttr, '70mm');
    assert.equal(elsevier600.logicalWidth, 640);
    assert.equal(elsevier600.logicalHeight, 498);

    const poster600 = getJournalExportDimensions('poster', 600);
    assert.equal(poster600.logicalWidth, 960);
    assert.equal(poster600.logicalHeight, 540);
    assert.ok(Math.abs(poster600.logicalWidth / poster600.logicalHeight - 16 / 9) < 0.005);
  });

  it('exports Figure Pack SVGs with physical ACS dimensions and clean filenames even when workspace is in Workbench mode', () => {
    const modules = createDefaultModulesState();
    const derived = deriveAllWorkspaceResults(modules);
    const workbenchStyles = createDefaultAllFigureStyles();

    const expectedPrefixes = [
      'phaselab_fig_a_xrd',
      'phaselab_fig_b_raman',
      'phaselab_fig_c_ftir',
      'phaselab_fig_d_tauc',
      'phaselab_fig_e_bet',
    ];

    ALL_FIGURE_MODULES.forEach((mod, idx) => {
      const fig = buildDossierFigureSvg(mod, modules, derived, workbenchStyles);
      assert.equal(fig.filenameBase, expectedPrefixes[idx]);
      assert.ok(!fig.filenameBase.includes('__'), 'filename must not contain double underscores');
      assert.equal(fig.svgWidthAttr, '3.33in');
      assert.equal(fig.svgHeightAttr, '2.56in');
      assert.equal(fig.pixelWidth600, 1998);
      assert.equal(fig.pixelHeight600, 1535);
      assert.ok(fig.svg.includes('width="3.33in" height="2.56in"'));
      assert.ok(fig.svg.includes('viewBox="0 0 640 492"'));
    });

    // Also verify synced ACS Single-Column mode
    let acsStyles = createDefaultAllFigureStyles();
    acsStyles.xrd = applyJournalPreset(acsStyles.xrd, 'acs-single', { moduleId: 'xrd' });
    acsStyles = syncStyleToAllModules(acsStyles.xrd, acsStyles);
    acsStyles = autoLabelAllPanels(acsStyles, 'paren');
    const taucFig = buildDossierFigureSvg('tauc', modules, derived, acsStyles);
    assert.equal(taucFig.filenameBase, 'phaselab_fig_d_tauc');
    assert.equal(taucFig.svgWidthAttr, '3.33in');
    assert.equal(taucFig.svgHeightAttr, '2.56in');
    assert.equal(taucFig.pixelWidth600, 1998);
    assert.equal(taucFig.pixelHeight600, 1535);
  });

  it('prevents window badge collisions against inside legend obstacles (UV-Vis Absorption Edge)', () => {
    const insideLegendObstacle = { x: 420, y: 24, width: 175, height: 34 };
    const badge = layoutWindowBadge({
      rectX: 430,
      rectW: 130,
      plotLeft: 56,
      plotRight: 610,
      plotTop: 18,
      plotBottom: 420,
      hasTopBracketBand: false,
      guideXs: [],
      label: 'Absorption Edge',
      obstacles: [insideLegendObstacle],
    });
    assert.equal(
      rectsOverlap(badge.rect, insideLegendObstacle, 2),
      false,
      'Absorption Edge window badge must not overlap the inside legend box'
    );
  });

  it('rejects foreign-element COD chemname formulas while preserving English mineral/chemical names', () => {
    const allowed = ['Co', 'O'];

    for (const guard of [hasForeignClient, hasForeignServer]) {
      // Mis-indexed multinary formulas must be rejected
      assert.equal(guard('(Sr2 Co O3) (Co O2)1.796', allowed), true);
      assert.equal(guard('Li57 Co19.5 O48', allowed), true);
      assert.equal(guard('La0.8Sr0.2CoO3-delta', allowed), true);
      assert.equal(guard('Co(OH)2', allowed), true);
      assert.equal(guard('Sr Co O3', allowed), true);

      // Legitimate Co-O names and formulas must NEVER be falsely rejected
      assert.equal(guard('Cobalt(II,III) oxide', allowed), false);
      assert.equal(guard('Tricobalt tetroxide', allowed), false);
      assert.equal(guard('Spinel', allowed), false);
      assert.equal(guard('Co3 O4', allowed), false);
      assert.equal(guard('Co3O4', allowed), false);
      assert.equal(guard('Cobalt(II) oxide', allowed), false);
      assert.equal(guard('', allowed), false);
    }

    // Verify server-side filterCodRowsByExactElements drops mis-indexed rows
    const mockRows = [
      { file: '1538531', formula: '- Co3 O4 -', chemname: 'Cobalt(II,III) oxide' },
      { file: '9005887', formula: '- Co3 O4 -', chemname: 'Tricobalt tetroxide' },
      { file: '1540001', formula: '- Co3 O4 -', chemname: '(Sr2 Co O3) (Co O2)1.796' },
      { file: '1540002', formula: '- Co O2 -', chemname: 'Li57 Co19.5 O48' },
      { file: '1540003', formula: '- Co O -', chemname: 'Co3 O4' },
    ];
    const filtered = filterCodRowsByExactElements(mockRows, {
      requestedElements: ['Co', 'O'],
      strictMin: 2,
      strictMax: 2,
    });
    assert.deepEqual(
      filtered.map((r: { file: string }) => r.file),
      ['1538531', '9005887', '1540003']
    );
  });

  it('reports PhaseLab v1.4.1 version string', () => {
    assert.equal(PHASELAB_VERSION, 'PhaseLab v1.4.1');
  });
});
