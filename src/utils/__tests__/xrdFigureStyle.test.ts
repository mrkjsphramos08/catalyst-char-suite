import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyJournalPreset,
  computePhysicalExportDimensions,
  createBrokenAxisMapper,
  createDefaultXrdFigureStyle,
  getPaletteStroke,
  hydrateXrdFigureStyle,
  matchPhaseSymbolsToPeaks,
  sanitizeAxisBreaks,
} from '../xrdFigureStyle';
import {
  PHASELAB_VERSION,
  createDefaultModulesState,
  hydrateModulesState,
} from '../workspace';

describe('PhaseLab v1.3.0 Publication Figure Studio', () => {
  it('computes exact physical dimensions & 600 DPI pixel counts for Journal Presets', () => {
    const acsSingle600 = computePhysicalExportDimensions('acs-single', 600, 820, 425);
    assert.equal(acsSingle600.isPhysicalJournal, true);
    assert.equal(acsSingle600.svgWidthAttr, '3.33in');
    assert.equal(acsSingle600.svgHeightAttr, '2.56in');
    assert.equal(acsSingle600.pixelWidth, 1998);
    assert.equal(acsSingle600.pixelHeight, 1535);

    const acsDouble600 = computePhysicalExportDimensions('acs-double', 600, 820, 425);
    assert.equal(acsDouble600.svgWidthAttr, '7.00in');
    assert.equal(acsDouble600.svgHeightAttr, '3.74in');
    assert.equal(acsDouble600.pixelWidth, 4200);
    assert.equal(acsDouble600.pixelHeight, 2244);

    const nature600 = computePhysicalExportDimensions('nature', 600, 820, 425);
    assert.equal(nature600.svgWidthAttr, '89mm');
    assert.equal(nature600.svgHeightAttr, '68mm');
    assert.equal(nature600.pixelWidth, 2102);
    assert.equal(nature600.pixelHeight, 1606);

    const elsevier300 = computePhysicalExportDimensions('elsevier', 300, 820, 425);
    assert.equal(elsevier300.svgWidthAttr, '90mm');
    assert.equal(elsevier300.svgHeightAttr, '70mm');
    assert.equal(elsevier300.pixelWidth, 1063);
    assert.equal(elsevier300.pixelHeight, 827);

    const wb300 = computePhysicalExportDimensions('workbench', 300, 800, 420);
    assert.equal(wb300.isPhysicalJournal, false);
    assert.equal(wb300.svgWidthAttr, '800');
    assert.equal(wb300.pixelWidth, 2400);
  });

  it('maps piecewise X-axis breaks monotonically, drops interior gap points, and guards invalid intervals', () => {
    // Rejects inverted, out-of-range, overlapping, and excessively wide breaks
    assert.deepEqual(
      sanitizeAxisBreaks([{ start: 40, end: 30 }], 10, 80),
      []
    );
    assert.deepEqual(
      sanitizeAxisBreaks([{ start: 10.5, end: 79.5 }], 10, 80),
      []
    );
    assert.deepEqual(
      sanitizeAxisBreaks(
        [
          { start: 24, end: 34 },
          { start: 32, end: 42 }, // overlaps first break -> ignored
          { start: 50, end: 58 },
        ],
        10,
        80
      ),
      [
        { start: 24, end: 34 },
        { start: 50, end: 58 },
      ]
    );

    const mapper = createBrokenAxisMapper({
      domainMin: 10,
      domainMax: 80,
      plotLeft: 60,
      plotWidth: 600,
      breaks: [{ start: 24, end: 34 }],
      gapPx: 12,
    });

    assert.equal(mapper.active, true);
    assert.equal(mapper.segments.length, 2);
    assert.equal(mapper.breakCentersPx.length, 1);

    // Interior gap points return null and isInGap === true
    assert.equal(mapper.isInGap(29), true);
    assert.equal(mapper.mapX(29), null);

    // Outside gap points map monotonically and round-trip via unmapX
    const px18 = mapper.mapX(18);
    const px24 = mapper.mapX(24);
    const px34 = mapper.mapX(34);
    const px60 = mapper.mapX(60);
    assert.ok(px18 !== null && px24 !== null && px34 !== null && px60 !== null);
    assert.ok(px18 < px24);
    assert.ok(Math.abs(px34 - px24 - 12) < 1e-6, 'break gap must equal gapPx');
    assert.ok(px34 < px60);
    assert.ok(Math.abs(mapper.unmapX(px18) - 18) < 1e-6);
    assert.ok(Math.abs(mapper.unmapX(px60) - 60) < 1e-6);

    // Reversed axis (d-spacing) preserves visual ordering
    const rev = createBrokenAxisMapper({
      domainMin: 1.0,
      domainMax: 6.0,
      plotLeft: 50,
      plotWidth: 500,
      reverseX: true,
      breaks: [{ start: 2.5, end: 3.5 }],
      gapPx: 12,
    });
    assert.equal(rev.active, true);
    const pxHighD = rev.mapX(5.0);
    const pxLowD = rev.mapX(1.5);
    assert.ok(pxHighD !== null && pxLowD !== null && pxHighD < pxLowD);
    assert.ok(Math.abs(rev.unmapX(pxHighD) - 5.0) < 1e-6);
  });

  it('stamps phase symbols within ±0.25° and stacks overlapping phases vertically', () => {
    const peaks = [
      { id: 'pk1', twoTheta: 18.92, intensity: 1000 },
      { id: 'pk2', twoTheta: 38.40, intensity: 620 },
      { id: 'pk3', twoTheta: 65.00, intensity: 210 },
    ];
    const phases = [
      {
        id: 'phase-a',
        label: 'LiCoO2',
        color: '#1E3A5F',
        symbol: '●' as const,
        peakTwoThetas: [18.95, 38.30, 45.2],
      },
      {
        id: 'phase-b',
        label: 'Pt',
        color: '#C81E1E',
        symbol: '★' as const,
        peakTwoThetas: [38.58, 46.24],
      },
    ];

    const stamps = matchPhaseSymbolsToPeaks(peaks, phases, 0.25);
    // pk1 matches phase-a (Δ=0.03° <= 0.25°)
    // pk2 matches BOTH phase-a (Δ=0.10°) and phase-b (Δ=0.18°) -> stackIndex 0 and 1
    // pk3 matches neither
    assert.equal(stamps.length, 3);
    const pk1Stamps = stamps.filter((s) => s.peakId === 'pk1');
    assert.equal(pk1Stamps.length, 1);
    assert.equal(pk1Stamps[0].symbol, '●');
    assert.equal(pk1Stamps[0].stackIndex, 0);

    const pk2Stamps = stamps.filter((s) => s.peakId === 'pk2');
    assert.equal(pk2Stamps.length, 2);
    assert.equal(pk2Stamps[0].stackIndex, 0);
    assert.equal(pk2Stamps[1].stackIndex, 1);
    assert.equal(pk2Stamps[1].symbol, '★');
  });

  it('provides distinct dash arrays for Grayscale Print and preserves legacy v1.0–v1.2 hydration', () => {
    const g0 = getPaletteStroke('grayscale', 0);
    const g1 = getPaletteStroke('grayscale', 1);
    const g2 = getPaletteStroke('grayscale', 2);
    assert.equal(g0.dashArray, undefined);
    assert.ok(typeof g1.dashArray === 'string' && g1.dashArray.length > 0);
    assert.notEqual(g1.dashArray, g2.dashArray);

    // Apply ACS preset with stacked waterfall -> auto-hides Y numbers
    const def = createDefaultXrdFigureStyle();
    assert.equal(def.preset, 'workbench');
    const acsStacked = applyJournalPreset(def, 'acs-double', { isWaterfallStacked: true });
    assert.equal(acsStacked.preset, 'acs-double');
    assert.equal(acsStacked.hideYNumbers, true);
    assert.equal(acsStacked.lastJournalPreset, 'acs-double');

    // Hydrating legacy v1.0/v1.2 workspace JSON without figureStyle restores neutral workbench defaults
    const legacy = createDefaultModulesState();
    const { figureStyle: _omit, ...legacyXrdWithoutStyle } = legacy.xrd;
    void _omit;
    const hydrated = hydrateModulesState({
      ...legacy,
      xrd: legacyXrdWithoutStyle as unknown as typeof legacy.xrd,
    });
    assert.equal(hydrated.xrd.figureStyle.preset, 'workbench');
    assert.equal(hydrated.xrd.figureStyle.gridlines, 'subtle');
    assert.equal(hydrated.xrd.figureStyle.hideYNumbers, false);
    assert.equal(hydrated.xrd.figureStyle.axisBreaksEnabled, false);

    // Hydrate partial/corrupt figureStyle safely
    const safeStyle = hydrateXrdFigureStyle({ strokeWidth: 99 });
    assert.equal(safeStyle.strokeWidth, 2.5);
    assert.equal(PHASELAB_VERSION, 'PhaseLab v1.4.0');
  });
});
