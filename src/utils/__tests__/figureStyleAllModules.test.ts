import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_FIGURE_MODULES,
  applyJournalPreset,
  autoLabelAllPanels,
  createBrokenAxisMapper,
  createDefaultAllFigureStyles,
  hydrateAllFigureStyles,
  syncStyleToAllModules,
} from '../figureStyle';
import {
  PHASELAB_VERSION,
  createDefaultModulesState,
  hydrateModulesState,
} from '../workspace';
import { deriveAllWorkspaceResults } from '../derivedResults';
import { buildDossierFigureSvg } from '../dossierFigurePack';

describe('PhaseLab v1.4.0 Cross-Module Publication Figure Studio', () => {
  it('syncs shared journal preset, palette, frame, and typography across all 5 modules while preserving technique-specific fields', () => {
    const base = createDefaultAllFigureStyles();
    // Customize technique-specific fields on Raman, FTIR, Tauc, and BET
    base.raman.ramanComponentFills = true;
    base.raman.ramanMetricsCallout = true;
    base.ftir.ftirLabelOrientation = 'vertical';
    base.ftir.axisBreaksEnabled = true;
    base.ftir.axisBreaks = [{ id: 'silent', start: 1900, end: 2700 }];
    base.tauc.taucInsetMode = 'raw-drs';
    base.tauc.taucInlineEgCallout = true;
    base.bet.betInsetMode = 'bjh';
    base.bet.betSummaryCallout = true;

    // Apply ACS Single-Column + Nature NPG palette on XRD, then sync globally
    const styledXrd = {
      ...applyJournalPreset(base.xrd, 'acs-single', { moduleId: 'xrd' }),
      palette: 'nature-npg' as const,
      fontFamily: 'helvetica' as const,
      strokeWidth: 1.6,
    };
    const synced = syncStyleToAllModules(styledXrd, base);

    for (const mod of ALL_FIGURE_MODULES) {
      assert.equal(synced[mod].preset, 'acs-single');
      assert.equal(synced[mod].palette, 'nature-npg');
      assert.equal(synced[mod].fontFamily, 'helvetica');
      assert.equal(synced[mod].axisBox, 'closed-box');
      assert.equal(synced[mod].tickDirection, 'inward');
      assert.equal(synced[mod].strokeWidth, 1.6);
    }

    // Technique-specific fields must remain intact
    assert.equal(synced.raman.ramanComponentFills, true);
    assert.equal(synced.raman.ramanMetricsCallout, true);
    assert.equal(synced.ftir.ftirLabelOrientation, 'vertical');
    assert.equal(synced.ftir.axisBreaksEnabled, true);
    assert.equal(synced.ftir.axisBreaks.length, 1);
    assert.equal(synced.tauc.taucInsetMode, 'raw-drs');
    assert.equal(synced.tauc.taucInlineEgCallout, true);
    assert.equal(synced.bet.betInsetMode, 'bjh');
    assert.equal(synced.bet.betSummaryCallout, true);
    // BET automatically enables IUPAC filled/hollow markers in journal presets
    assert.equal(synced.bet.betIupacMarkers, true);
  });

  it('auto-labels all 5 module panels sequentially in (a)–(e) and Nature a–e formats', () => {
    const base = createDefaultAllFigureStyles();
    const paren = autoLabelAllPanels(base, 'paren');
    assert.equal(paren.xrd.panelLabel, '(a)');
    assert.equal(paren.raman.panelLabel, '(b)');
    assert.equal(paren.ftir.panelLabel, '(c)');
    assert.equal(paren.tauc.panelLabel, '(d)');
    assert.equal(paren.bet.panelLabel, '(e)');

    const bare = autoLabelAllPanels(base, 'nature');
    assert.equal(bare.xrd.panelLabel, 'a');
    assert.equal(bare.raman.panelLabel, 'b');
    assert.equal(bare.ftir.panelLabel, 'c');
    assert.equal(bare.tauc.panelLabel, 'd');
    assert.equal(bare.bet.panelLabel, 'e');
  });

  it('maps reversed FTIR piecewise X-axis breaks (4000 -> 2700 // 1900 -> 400 cm^-1) monotonically with zero NaNs', () => {
    const mapper = createBrokenAxisMapper({
      domainMin: 400,
      domainMax: 4000,
      plotLeft: 60,
      plotWidth: 600,
      reverseX: true,
      breaks: [{ start: 1900, end: 2700 }],
      gapPx: 14,
    });

    assert.equal(mapper.active, true);
    assert.equal(mapper.segments.length, 2);
    assert.equal(mapper.breakCentersPx.length, 1);

    // Points inside silent region (1900–2700 cm^-1) return null
    assert.equal(mapper.isInGap(2350), true);
    assert.equal(mapper.mapX(2350), null);
    assert.equal(mapper.mapX(2100), null);

    // High wavenumber sits to the LEFT of low wavenumber in reversed FTIR space
    const px4000 = mapper.mapX(4000);
    const px3400 = mapper.mapX(3400);
    const px2700 = mapper.mapX(2700);
    const px1900 = mapper.mapX(1900);
    const px1600 = mapper.mapX(1600);
    const px400 = mapper.mapX(400);

    for (const px of [px4000, px3400, px2700, px1900, px1600, px400]) {
      assert.ok(px !== null && Number.isFinite(px), 'mapped pixel must be finite');
    }
    assert.ok(px4000! < px3400! && px3400! < px2700!);
    assert.ok(Math.abs(px1900! - px2700! - 14) < 1e-6, 'break gap must equal 14px');
    assert.ok(px1900! < px1600! && px1600! < px400!);

    // Round-trip unmapX accuracy on both sides of break
    assert.ok(Math.abs(mapper.unmapX(px3400!) - 3400) < 1e-5);
    assert.ok(Math.abs(mapper.unmapX(px1600!) - 1600) < 1e-5);
  });

  it('hydrates legacy v1.0, v1.2, and v1.3 workspace sessions cleanly into v1.4.0 figureStyles', () => {
    const defaults = createDefaultModulesState();

    // Legacy v1.3 session with xrd.figureStyle but no top-level figureStyles
    const v13XrdStyle = {
      ...applyJournalPreset(defaults.xrd.figureStyle, 'nature', { moduleId: 'xrd' }),
      panelLabel: 'a',
    };
    const { figureStyles: _omitFs, syncFigureStyleGlobally: _omitSync, ...legacyV13 } = defaults;
    void _omitFs;
    void _omitSync;

    const hydratedV13 = hydrateModulesState({
      ...legacyV13,
      xrd: { ...defaults.xrd, figureStyle: v13XrdStyle },
    } as unknown as Partial<typeof defaults>);

    assert.equal(hydratedV13.figureStyles.xrd.preset, 'nature');
    assert.equal(hydratedV13.figureStyles.xrd.panelLabel, 'a');
    assert.equal(hydratedV13.xrd.figureStyle.preset, 'nature');
    assert.equal(hydratedV13.figureStyles.raman.preset, 'workbench');
    assert.equal(hydratedV13.figureStyles.ftir.preset, 'workbench');
    assert.equal(hydratedV13.figureStyles.tauc.preset, 'workbench');
    assert.equal(hydratedV13.figureStyles.bet.preset, 'workbench');

    // Direct hydrateAllFigureStyles fallback with legacy top-level xrdFigureStyle
    const hydratedDirect = hydrateAllFigureStyles(undefined, { preset: 'elsevier', palette: 'okabe-ito' });
    assert.equal(hydratedDirect.xrd.preset, 'elsevier');
    assert.equal(hydratedDirect.xrd.palette, 'okabe-ito');
    assert.equal(hydratedDirect.bet.preset, 'workbench');
    assert.equal(PHASELAB_VERSION, 'PhaseLab v1.4.1');
  });

  it('generates valid standalone physical publication SVGs for all 5 modules in Sample Dossier Figure Pack', () => {
    const modules = createDefaultModulesState();
    const derived = deriveAllWorkspaceResults(modules);
    let styles = createDefaultAllFigureStyles();
    styles.xrd = applyJournalPreset(styles.xrd, 'acs-single', { moduleId: 'xrd' });
    styles = syncStyleToAllModules(styles.xrd, styles);
    styles = autoLabelAllPanels(styles, 'paren');
    styles.raman.ramanComponentFills = true;
    styles.raman.ramanMetricsCallout = true;
    styles.ftir.axisBreaksEnabled = true;
    styles.ftir.axisBreaks = [{ id: 'silent', start: 1900, end: 2700 }];
    styles.tauc.taucInsetMode = 'raw-drs';
    styles.tauc.taucInlineEgCallout = true;
    styles.bet.betInsetMode = 'bjh';
    styles.bet.betSummaryCallout = true;

    for (const mod of ALL_FIGURE_MODULES) {
      const fig = buildDossierFigureSvg(mod, modules, derived, styles);
      assert.equal(fig.svgWidthAttr, '3.33in');
      assert.equal(fig.svgHeightAttr, '2.56in');
      assert.equal(fig.pixelWidth600, 1998);
      assert.equal(fig.pixelHeight600, 1535);
      assert.ok(fig.svg.startsWith('<?xml version="1.0"'));
      assert.ok(fig.svg.includes('<svg '));
      assert.ok(fig.svg.includes('</svg>'));
      assert.ok(!fig.svg.includes('NaN'), `${mod} SVG must contain zero NaNs`);
      assert.ok(fig.svg.includes(styles[mod].panelLabel), `${mod} SVG must include panel label`);
    }
  });
});
