import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  estimateTextWidth,
  layoutPointAnnotations,
  layoutStickLabels,
  layoutTopBracketBands,
  layoutVerticalGuideLabels,
  layoutWindowBadge,
  rectsOverlap,
} from './labelLayout';

describe('Collision-free annotation layout engine (labelLayout.ts)', () => {
  it('estimates monospace text width deterministically and detects rectangle overlaps', () => {
    const wShort = estimateTextWidth('(101)', 8.5, { mono: true });
    const wLong = estimateTextWidth('2θ₀ = 18.92°', 10.5, { mono: true });
    assert.ok(wShort >= 28 && wShort <= 42);
    assert.ok(wLong > wShort);

    assert.equal(
      rectsOverlap(
        { x: 10, y: 10, width: 40, height: 14 },
        { x: 45, y: 12, width: 30, height: 14 },
        2
      ),
      true
    );
    assert.equal(
      rectsOverlap(
        { x: 10, y: 10, width: 40, height: 14 },
        { x: 56, y: 12, width: 30, height: 14 },
        2
      ),
      false
    );
  });

  it('staggers dense XRD doublet stick labels into non-overlapping tiers with leader lines and prioritizes strongest reflections', () => {
    // Simulate dense LiCoO2 (101)/(006)/(102) cluster near 37-39 deg
    const placed = layoutStickLabels(
      [
        { id: 's1', seriesId: 'ref', seriesOrder: 0, index: 0, anchorX: 300, stickTopY: 360, label: '(101)', intensity: 0.42 },
        { id: 's2', seriesId: 'ref', seriesOrder: 0, index: 1, anchorX: 310, stickTopY: 368, label: '(006)', intensity: 0.18 },
        { id: 's3', seriesId: 'ref', seriesOrder: 0, index: 2, anchorX: 318, stickTopY: 364, label: '(102)', intensity: 0.25 },
        { id: 's4', seriesId: 'cod', seriesOrder: 1, index: 0, anchorX: 304, stickTopY: 356, label: '(101)', intensity: 0.95 },
      ],
      { plotLeft: 68, plotRight: 800, bandTop: 328, bandBottom: 396, fontSize: 8.5, maxTiers: 3 }
    );

    assert.ok(placed.length >= 2, 'Should place at least 2 non-overlapping labels via tier staggering');
    // Highest-priority user COD series label must always be placed first
    assert.ok(placed.some((p) => p.id === 's4'));
    // Every pair of placed labels MUST have zero overlap
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        assert.equal(
          rectsOverlap(placed[i].rect, placed[j].rect, 1),
          false,
          `Stick labels ${placed[i].id} and ${placed[j].id} overlapped`
        );
      }
    }
    // At least one staggered label should flag needsLeader
    assert.ok(placed.some((p) => p.needsLeader));
  });

  it('flips Raman Fit Window badge above the top spine when vertical mode markers crowd inner corners', () => {
    // Raman D (1350) and G (1585) guide lines sitting right near both edges of the fit window
    const badge = layoutWindowBadge({
      label: 'Fit Window',
      rectX: 320,
      rectW: 120,
      plotLeft: 68,
      plotRight: 820,
      plotTop: 24,
      hasTopBracketBand: false,
      guideXs: [332, 430],
    });
    assert.equal(badge.anchoredAboveSpine, true);
    assert.ok(badge.badgeY + badge.badgeH <= 24, 'Badge should sit cleanly above top plot spine');

    // Wide unobstructed window (e.g. BET window) stays cleanly inside top-right corner
    const betBadge = layoutWindowBadge({
      label: 'BET Window',
      rectX: 120,
      rectW: 200,
      plotLeft: 68,
      plotRight: 820,
      plotTop: 24,
      hasTopBracketBand: false,
      guideXs: [],
    });
    assert.equal(betBadge.anchoredAboveSpine, false);
    assert.ok(betBadge.badgeY >= 28);
  });

  it('places dense vertical guide labels (Raman D/G/2D) and point callouts with zero overlaps', () => {
    const bounds = { left: 68, right: 820, top: 24, bottom: 360 };
    const guides = layoutVerticalGuideLabels(
      [
        { id: 'd', px: 340, label: 'D (1350)', color: '#0F766E' },
        { id: 'g', px: 380, label: 'G (1585)', color: '#0F766E' },
        { id: 'd2', px: 392, label: "D' (1620)", color: '#0F766E' },
      ],
      bounds
    );
    const visibleGuides = guides.placed.filter((g) => !g.hidden);
    assert.equal(visibleGuides.length, 3);
    for (let i = 0; i < visibleGuides.length; i++) {
      for (let j = i + 1; j < visibleGuides.length; j++) {
        assert.equal(rectsOverlap(visibleGuides[i].rect, visibleGuides[j].rect, 1), false);
      }
    }

    const ann = layoutPointAnnotations(
      [
        { id: 'p1', anchorX: 340, anchorY: 50, label: '1350.0 cm⁻¹', color: '#C81E1E' },
        { id: 'p2', anchorX: 355, anchorY: 54, label: '1585.1 cm⁻¹', color: '#C81E1E' },
      ],
      bounds,
      guides.occupied
    );
    assert.equal(ann.length, 2);
    assert.equal(rectsOverlap(ann[0].rect, ann[1].rect, 1), false);
    for (const g of visibleGuides) {
      for (const a of ann) {
        assert.equal(rectsOverlap(g.rect, a.rect, 1), false);
      }
    }
  });

  it('stacks FTIR architectural top-margin brackets cleanly without label collisions', () => {
    const res = layoutTopBracketBands(
      [
        { id: 'oh', x0: 110, x1: 240, label: 'O–H', color: '#0F766E' },
        { id: 'co', x0: 420, x1: 480, label: 'C=O', color: '#B45309' },
        { id: 'cc', x0: 455, x1: 515, label: 'C=C', color: '#6D28D9' },
        { id: 'sio', x0: 560, x1: 650, label: 'Si–O–Si', color: '#1E3A5F' },
      ],
      { plotLeft: 68, plotRight: 820, plotTop: 24 }
    );
    const labeled = res.placed.filter((b) => b.showLabel);
    assert.equal(labeled.length, 4);
    for (let i = 0; i < labeled.length; i++) {
      for (let j = i + 1; j < labeled.length; j++) {
        assert.equal(rectsOverlap(labeled[i].rect, labeled[j].rect, 1), false);
      }
    }
  });
});
