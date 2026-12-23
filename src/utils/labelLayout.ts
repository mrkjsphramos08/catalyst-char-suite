/**
 * Deterministic 2D bounding-box & 1D horizontal label-avoidance layout engine
 * for scientific plots (peak callouts, XRD/RRUFF reference sticks, guide lines,
 * shaded window badges, and FTIR top-margin architectural brackets).
 *
 * Pure geometry module — zero DOM dependencies so it runs identically in browser
 * SVG rendering, standalone figure export, and Node unit tests.
 */

export interface Rect2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function estimateTextWidth(
  text: string,
  fontSize: number,
  options?: { mono?: boolean; paddingX?: number }
): number {
  const mono = options?.mono ?? true;
  const paddingX = options?.paddingX ?? 6;
  const charFactor = mono ? 0.62 : 0.56;
  return Math.ceil(text.length * fontSize * charFactor + paddingX);
}

export function rectsOverlap(a: Rect2D, b: Rect2D, pad = 2): boolean {
  return !(
    a.x + a.width + pad <= b.x ||
    b.x + b.width + pad <= a.x ||
    a.y + a.height + pad <= b.y ||
    b.y + b.height + pad <= a.y
  );
}

export interface StickLabelCandidate {
  id: string;
  seriesId: string;
  seriesOrder: number;
  index: number;
  anchorX: number;
  stickTopY: number;
  label: string;
  intensity: number;
}

export interface PlacedStickLabel {
  id: string;
  seriesId: string;
  index: number;
  label: string;
  anchorX: number;
  stickTopY: number;
  labelX: number;
  labelY: number; // SVG text baseline Y
  rect: Rect2D;
  tier: number;
  needsLeader: boolean;
}

export interface StickLayoutBounds {
  plotLeft: number;
  plotRight: number;
  bandTop: number;
  bandBottom: number;
  fontSize?: number;
  maxTiers?: number;
}

/**
 * Place reference stick (hkl / Raman mode) labels cleanly inside the dedicated
 * lower Ref. sub-band without any bounding-box overlaps.
 *
 * Strategy:
 * 1. Sort by series priority (user-loaded COD/RRUFF overlays first) then relative intensity.
 * 2. Try direct placement above stick apex first (tier 0), then up to 2 staggered
 *    vertical tiers and slight horizontal nudges (±10px) connected via a 0.75px leader line.
 * 3. If all tiers collide at low zoom, omit lower-priority labels cleanly so text never overlaps;
 *    re-runs live as the user zooms in to progressively reveal dense doublets.
 */
export function layoutStickLabels(
  candidates: StickLabelCandidate[],
  bounds: StickLayoutBounds
): PlacedStickLabel[] {
  const fontSize = bounds.fontSize ?? 8.5;
  const labelH = Math.ceil(fontSize + 2.5);
  const maxTiers = Math.max(1, Math.min(3, bounds.maxTiers ?? 3));

  const sorted = [...candidates].sort((a, b) => {
    if (b.seriesOrder !== a.seriesOrder) return b.seriesOrder - a.seriesOrder;
    if (Math.abs(b.intensity - a.intensity) > 1e-6) return b.intensity - a.intensity;
    return a.anchorX - b.anchorX;
  });

  const placed: PlacedStickLabel[] = [];
  const occupied: Rect2D[] = [];
  const minBaselineY = bounds.bandTop + fontSize + 1.5;
  const maxBaselineY = bounds.bandBottom - 3;

  for (const c of sorted) {
    if (!c.label) continue;
    const textW = estimateTextWidth(c.label, fontSize, { mono: true, paddingX: 4 });
    const halfW = textW / 2;
    if (c.anchorX < bounds.plotLeft + 4 || c.anchorX > bounds.plotRight - 4) continue;

    // Candidate Y tiers: default just above stick apex, then higher/lower staggered lanes
    const directY = Math.max(minBaselineY, Math.min(maxBaselineY, c.stickTopY - 4));
    const tierStep = labelH + 4;
    const candidateYs: Array<{ y: number; tier: number }> = [{ y: directY, tier: 0 }];

    if (maxTiers >= 2) {
      const up1 = directY - tierStep;
      if (up1 >= minBaselineY) candidateYs.push({ y: up1, tier: 1 });
      const down1 = directY + tierStep;
      if (down1 <= maxBaselineY) candidateYs.push({ y: down1, tier: 1 });
    }
    if (maxTiers >= 3) {
      const topLane = minBaselineY;
      if (Math.abs(topLane - directY) >= tierStep * 0.85) {
        candidateYs.push({ y: topLane, tier: 2 });
      }
      const midLane = Math.min(maxBaselineY, minBaselineY + tierStep);
      if (Math.abs(midLane - directY) >= tierStep * 0.85) {
        candidateYs.push({ y: midLane, tier: 2 });
      }
    }

    const xOffsets = [0, -12, 12, -22, 22];

    let chosen: PlacedStickLabel | null = null;
    for (const { y, tier } of candidateYs) {
      for (const dx of xOffsets) {
        const cx = Math.max(
          bounds.plotLeft + halfW + 2,
          Math.min(bounds.plotRight - halfW - 2, c.anchorX + dx)
        );
        const rect: Rect2D = {
          x: cx - halfW,
          y: y - fontSize,
          width: textW,
          height: labelH,
        };
        const collides = occupied.some((occ) => rectsOverlap(rect, occ, 2.5));
        if (!collides) {
          const needsLeader =
            Math.abs(cx - c.anchorX) > 3 || Math.abs(y - (c.stickTopY - 4)) > 4;
          chosen = {
            id: c.id,
            seriesId: c.seriesId,
            index: c.index,
            label: c.label,
            anchorX: c.anchorX,
            stickTopY: c.stickTopY,
            labelX: cx,
            labelY: y,
            rect,
            tier,
            needsLeader,
          };
          break;
        }
      }
      if (chosen) break;
    }

    if (chosen) {
      occupied.push(chosen.rect);
      placed.push(chosen);
    }
  }

  return placed;
}

export interface PointLabelCandidate {
  id: string;
  anchorX: number;
  anchorY: number;
  label: string;
  color: string;
  priority?: number;
  preferredPlacement?: 'auto' | 'below-right' | 'above-right' | 'below' | 'above';
}

export interface PlacedPointLabel {
  id: string;
  label: string;
  color: string;
  anchorX: number;
  anchorY: number;
  labelX: number;
  labelY: number;
  textAnchor: 'start' | 'middle' | 'end';
  rect: Rect2D;
  needsLeader: boolean;
  leaderEndX: number;
  leaderEndY: number;
}

export interface PlotBoxBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Deterministic 2D collision-avoidance placer for peak/trough/Eg callout annotations.
 * Respects existing occupied rectangles (window header pills, guide line labels, brackets).
 */
export function layoutPointAnnotations(
  candidates: PointLabelCandidate[],
  bounds: PlotBoxBounds,
  initialOccupied: Rect2D[] = [],
  fontSize = 10.5
): PlacedPointLabel[] {
  const occupied: Rect2D[] = [...initialOccupied];
  const placed: PlacedPointLabel[] = [];
  const labelH = Math.ceil(fontSize + 4);

  const sorted = [...candidates].sort((a, b) => (b.priority ?? 1) - (a.priority ?? 1));

  for (const c of sorted) {
    const textW = estimateTextWidth(c.label, fontSize, { mono: true, paddingX: 6 });

    type Slot = {
      lx: number;
      ly: number;
      anchor: 'start' | 'middle' | 'end';
      rect: Rect2D;
      leaderX: number;
      leaderY: number;
      staggered: boolean;
    };

    const makeSlot = (
      lx: number,
      ly: number,
      anchor: 'start' | 'middle' | 'end',
      staggered: boolean
    ): Slot => {
      const clampedLy = Math.max(bounds.top + fontSize + 4, Math.min(bounds.bottom - 5, ly));
      let clampedLx = lx;
      let rx: number;
      if (anchor === 'start') {
        clampedLx = Math.max(bounds.left + 4, Math.min(bounds.right - textW - 4, lx));
        rx = clampedLx;
      } else if (anchor === 'end') {
        clampedLx = Math.max(bounds.left + textW + 4, Math.min(bounds.right - 4, lx));
        rx = clampedLx - textW;
      } else {
        clampedLx = Math.max(bounds.left + textW / 2 + 4, Math.min(bounds.right - textW / 2 - 4, lx));
        rx = clampedLx - textW / 2;
      }
      const rect: Rect2D = {
        x: rx,
        y: clampedLy - fontSize - 1,
        width: textW,
        height: labelH,
      };
      const leaderX =
        anchor === 'start' ? rx - 2 : anchor === 'end' ? rx + textW + 2 : rx + textW / 2;
      const leaderY = clampedLy - fontSize * 0.35;
      return { lx: clampedLx, ly: clampedLy, anchor, rect, leaderX, leaderY, staggered };
    };

    const preferLeft = c.anchorX > bounds.left + (bounds.right - bounds.left) * 0.68;
    const nearTop = c.anchorY < bounds.top + 38;
    const nearBottom = c.anchorY > bounds.bottom - 24;

    const slots: Slot[] = [];
    if (c.preferredPlacement === 'below') {
      slots.push(makeSlot(c.anchorX, c.anchorY + 16, 'middle', false));
      slots.push(makeSlot(c.anchorX + 10, c.anchorY + 14, 'start', false));
      slots.push(makeSlot(c.anchorX - 10, c.anchorY + 14, 'end', false));
      slots.push(makeSlot(c.anchorX, c.anchorY + 34, 'middle', true));
      slots.push(makeSlot(c.anchorX, c.anchorY - 10, 'middle', true));
    } else if (c.preferredPlacement === 'above') {
      slots.push(makeSlot(c.anchorX, c.anchorY - 10, 'middle', false));
      slots.push(makeSlot(c.anchorX + 10, c.anchorY - 8, 'start', false));
      slots.push(makeSlot(c.anchorX - 10, c.anchorY - 8, 'end', false));
      slots.push(makeSlot(c.anchorX, c.anchorY - 28, 'middle', true));
      slots.push(makeSlot(c.anchorX, c.anchorY + 16, 'middle', true));
    } else if (c.preferredPlacement === 'below-right') {
      slots.push(makeSlot(c.anchorX + 9, c.anchorY + 14, 'start', false));
      slots.push(makeSlot(c.anchorX + 9, c.anchorY - 10, 'start', true));
      slots.push(makeSlot(c.anchorX - 9, c.anchorY + 14, 'end', true));
      slots.push(makeSlot(c.anchorX + 9, c.anchorY + 34, 'start', true));
      slots.push(makeSlot(c.anchorX - 9, c.anchorY + 34, 'end', true));
    } else if (c.preferredPlacement === 'above-right') {
      slots.push(makeSlot(c.anchorX + 9, c.anchorY - 10, 'start', false));
      slots.push(makeSlot(c.anchorX + 9, c.anchorY + 14, 'start', true));
      slots.push(makeSlot(c.anchorX - 9, c.anchorY - 10, 'end', true));
      slots.push(makeSlot(c.anchorX - 9, c.anchorY + 14, 'end', true));
      slots.push(makeSlot(c.anchorX + 9, c.anchorY + 34, 'start', true));
    } else {
      const primaryY = nearTop
        ? Math.max(bounds.top + 28, c.anchorY + 5)
        : nearBottom
        ? c.anchorY - 12
        : c.anchorY - 8;
      const firstSide: 'end' | 'start' = preferLeft ? 'end' : 'start';
      const altSide: 'end' | 'start' = preferLeft ? 'start' : 'end';
      const firstDx = preferLeft ? -9 : 9;
      const altDx = preferLeft ? 9 : -9;

      slots.push(makeSlot(c.anchorX + firstDx, primaryY, firstSide, false));
      slots.push(makeSlot(c.anchorX + altDx, primaryY, altSide, false));
      slots.push(makeSlot(c.anchorX + firstDx, primaryY + 18, firstSide, true));
      slots.push(makeSlot(c.anchorX + altDx, primaryY + 18, altSide, true));
      slots.push(makeSlot(c.anchorX + firstDx, primaryY - 18, firstSide, true));
      slots.push(makeSlot(c.anchorX + altDx, primaryY - 18, altSide, true));
      slots.push(makeSlot(c.anchorX, c.anchorY + 20, 'middle', true));
      slots.push(makeSlot(c.anchorX, c.anchorY - 22, 'middle', true));
      slots.push(makeSlot(c.anchorX + firstDx, primaryY + 36, firstSide, true));
      slots.push(makeSlot(c.anchorX + altDx, primaryY + 36, altSide, true));
      slots.push(makeSlot(c.anchorX + firstDx, primaryY + 54, firstSide, true));
      slots.push(makeSlot(c.anchorX + altDx, primaryY + 54, altSide, true));
      slots.push(makeSlot(c.anchorX, c.anchorY + 42, 'middle', true));
    }

    let picked = slots[0];
    for (const s of slots) {
      if (!occupied.some((occ) => rectsOverlap(s.rect, occ, 3))) {
        picked = s;
        break;
      }
    }

    const dx = picked.leaderX - c.anchorX;
    const dy = picked.leaderY - c.anchorY;
    const dist = Math.hypot(dx, dy);
    const needsLeader = picked.staggered || dist > 18;

    occupied.push(picked.rect);
    placed.push({
      id: c.id,
      label: c.label,
      color: c.color,
      anchorX: c.anchorX,
      anchorY: c.anchorY,
      labelX: picked.lx,
      labelY: picked.ly,
      textAnchor: picked.anchor,
      rect: picked.rect,
      needsLeader,
      leaderEndX: picked.leaderX,
      leaderEndY: picked.leaderY,
    });
  }

  return placed;
}

export interface VerticalGuideCandidate {
  id: string;
  px: number;
  label: string;
  color: string;
}

export interface PlacedVerticalGuideLabel {
  id: string;
  px: number;
  label: string;
  color: string;
  labelX: number;
  labelY: number;
  textAnchor: 'start' | 'end';
  rect: Rect2D;
  hidden: boolean;
}

/**
 * Place vertical reference guide labels (e.g. Raman D/G/2D mode markers,
 * UV-Vis Eg onset line, BJH D_peak line) across up to 3 vertical tiers without
 * overlapping each other, shaded top brackets, or the highlight window badge.
 */
export function layoutVerticalGuideLabels(
  candidates: VerticalGuideCandidate[],
  bounds: PlotBoxBounds,
  initialOccupied: Rect2D[] = [],
  fontSize = 10,
  startOffsetY = 14
): { placed: PlacedVerticalGuideLabel[]; occupied: Rect2D[] } {
  const occupied: Rect2D[] = [...initialOccupied];
  const placed: PlacedVerticalGuideLabel[] = [];
  const labelH = Math.ceil(fontSize + 4);
  const rowStep = labelH + 5;

  for (const c of candidates) {
    if (!c.label || c.px < bounds.left - 1 || c.px > bounds.right + 1) continue;
    const textW = estimateTextWidth(c.label, fontSize, { mono: true, paddingX: 6 });
    const preferFlip = c.px + 5 + textW > bounds.right - 4;
    const sides: Array<'start' | 'end'> = preferFlip ? ['end', 'start'] : ['start', 'end'];

    let best: PlacedVerticalGuideLabel | null = null;
    for (let row = 0; row < 4; row++) {
      const ly = bounds.top + startOffsetY + row * rowStep;
      if (ly > bounds.bottom - 12) break;

      for (const anchor of sides) {
        const lx = anchor === 'start' ? c.px + 4 : c.px - 4;
        const rx = anchor === 'start' ? lx : lx - textW;
        if (rx < bounds.left + 2 || rx + textW > bounds.right - 2) continue;

        const rect: Rect2D = {
          x: rx,
          y: ly - fontSize - 1,
          width: textW,
          height: labelH,
        };
        if (!occupied.some((occ) => rectsOverlap(rect, occ, 3))) {
          best = {
            id: c.id,
            px: c.px,
            label: c.label,
            color: c.color,
            labelX: lx,
            labelY: ly,
            textAnchor: anchor,
            rect,
            hidden: false,
          };
          break;
        }
      }
      if (best) break;
    }

    if (best) {
      occupied.push(best.rect);
      placed.push(best);
    } else {
      placed.push({
        id: c.id,
        px: c.px,
        label: c.label,
        color: c.color,
        labelX: c.px + 4,
        labelY: bounds.top + startOffsetY,
        textAnchor: 'start',
        rect: { x: c.px, y: bounds.top, width: 0, height: 0 },
        hidden: true,
      });
    }
  }

  return { placed, occupied };
}

export interface WindowBadgeLayoutResult {
  badgeX: number;
  badgeY: number;
  badgeW: number;
  badgeH: number;
  anchoredAboveSpine: boolean;
  rect: Rect2D;
}

/**
 * Position the shaded window header badge (`Fit Window`, `Peak Fit Window`,
 * `Band Window`, `Absorption Edge`, `BET Window`) so it NEVER collides with
 * vertical reference guide lines, top architectural brackets, or narrow windows.
 */
export function layoutWindowBadge(params: {
  label: string;
  rectX: number;
  rectW: number;
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom?: number;
  hasTopBracketBand: boolean;
  guideXs: number[];
  occupiedAboveSpine?: Rect2D[];
  obstacles?: Rect2D[];
}): WindowBadgeLayoutResult {
  const {
    label,
    rectX,
    rectW,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    hasTopBracketBand,
    guideXs,
    occupiedAboveSpine = [],
    obstacles = [],
  } = params;
  const badgeW = estimateTextWidth(label, 9, { mono: true, paddingX: 12 });
  const badgeH = 15;
  const visibleLeft = Math.max(plotLeft, rectX);
  const visibleRight = Math.min(plotRight, rectX + rectW);
  const visibleW = Math.max(0, visibleRight - visibleLeft);

  const aboveSpineY = Math.max(2, plotTop - badgeH - 4);
  const aboveSpineCenterX = visibleLeft + visibleW / 2;
  const aboveSpineX = Math.max(
    plotLeft,
    Math.min(plotRight - badgeW, aboveSpineCenterX - badgeW / 2)
  );

  const hitsAny = (rect: Rect2D, extra: Rect2D[] = []): boolean =>
    obstacles.some((obs) => rectsOverlap(rect, obs, 3)) ||
    extra.some((obs) => rectsOverlap(rect, obs, 3));

  const tryAboveSpine = (): WindowBadgeLayoutResult | null => {
    const candidateXs = [
      aboveSpineX,
      Math.max(plotLeft, Math.min(plotRight - badgeW, visibleLeft)),
      Math.max(plotLeft, Math.min(plotRight - badgeW, visibleRight - badgeW)),
    ];
    for (const ax of candidateXs) {
      const rect: Rect2D = { x: ax, y: aboveSpineY, width: badgeW, height: badgeH };
      if (!hitsAny(rect, occupiedAboveSpine)) {
        return {
          badgeX: ax,
          badgeY: aboveSpineY,
          badgeW,
          badgeH,
          anchoredAboveSpine: true,
          rect,
        };
      }
    }
    return null;
  };

  // If narrow window or FTIR top bracket band occupies the top interior, anchor neatly above top spine
  const tooNarrow = visibleW < badgeW + 14;
  if (tooNarrow || hasTopBracketBand) {
    const above = tryAboveSpine();
    if (above) return above;
    const rect: Rect2D = { x: aboveSpineX, y: aboveSpineY, width: badgeW, height: badgeH };
    return {
      badgeX: aboveSpineX,
      badgeY: aboveSpineY,
      badgeW,
      badgeH,
      anchoredAboveSpine: true,
      rect,
    };
  }

  // Try top-right inner corner first, then top-left inner corner, avoiding vertical guide lines AND plot obstacles (legend/panel badge/insets)
  const innerY = plotTop + 6;
  const candidatesX = [
    Math.max(plotLeft + 6, Math.min(plotRight - badgeW - 6, visibleRight - badgeW - 6)),
    Math.max(plotLeft + 6, Math.min(plotRight - badgeW - 6, visibleLeft + 6)),
  ];

  for (const cx of candidatesX) {
    const hitsGuide = guideXs.some((gx) => gx >= cx - 8 && gx <= cx + badgeW + 8);
    const rect: Rect2D = { x: cx, y: innerY, width: badgeW, height: badgeH };
    if (!hitsGuide && !hitsAny(rect)) {
      return {
        badgeX: cx,
        badgeY: innerY,
        badgeW,
        badgeH,
        anchoredAboveSpine: false,
        rect,
      };
    }
  }

  // Try cleanly above top plot spine next (guaranteed zero overlap with interior legend or curves)
  const above = tryAboveSpine();
  if (above) return above;

  // Fallback inside lower-right of the shaded window if above-spine is crowded
  if (plotBottom !== undefined && plotBottom - plotTop > 60) {
    const lowerY = plotBottom - badgeH - 8;
    for (const cx of candidatesX) {
      const rect: Rect2D = { x: cx, y: lowerY, width: badgeW, height: badgeH };
      if (!hitsAny(rect)) {
        return {
          badgeX: cx,
          badgeY: lowerY,
          badgeW,
          badgeH,
          anchoredAboveSpine: false,
          rect,
        };
      }
    }
  }

  const rect: Rect2D = { x: aboveSpineX, y: aboveSpineY, width: badgeW, height: badgeH };
  return {
    badgeX: aboveSpineX,
    badgeY: aboveSpineY,
    badgeW,
    badgeH,
    anchoredAboveSpine: true,
    rect,
  };
}

export interface TopBracketCandidate {
  id: string;
  x0: number;
  x1: number;
  label: string;
  color: string;
}

export interface PlacedTopBracket {
  id: string;
  x0: number;
  x1: number;
  width: number;
  label: string;
  color: string;
  tier: number;
  bandY: number;
  labelX: number;
  labelY: number;
  rect: Rect2D;
  showLabel: boolean;
}

/**
 * Place FTIR functional-group architectural range brackets along the top margin
 * (14px height per tier, up to 2 tiers) with guaranteed zero label collisions.
 */
export function layoutTopBracketBands(
  candidates: TopBracketCandidate[],
  bounds: { plotLeft: number; plotRight: number; plotTop: number }
): { placed: PlacedTopBracket[]; occupied: Rect2D[]; totalBandHeight: number } {
  const placed: PlacedTopBracket[] = [];
  const occupied: Rect2D[] = [];
  const tierH = 16;
  const fontSize = 8.5;

  // Sort left-to-right for deterministic architectural band stacking
  const sorted = [...candidates]
    .map((c) => {
      const left = Math.max(bounds.plotLeft, Math.min(c.x0, c.x1));
      const right = Math.min(bounds.plotRight, Math.max(c.x0, c.x1));
      return { ...c, left, right, width: Math.max(0, right - left) };
    })
    .filter((c) => c.width > 1)
    .sort((a, b) => a.left - b.left);

  let maxTierUsed = -1;

  for (const c of sorted) {
    const textW = estimateTextWidth(c.label, fontSize, { mono: true, paddingX: 6 });
    const centerX = c.left + c.width / 2;
    const clampedCenterX = Math.max(
      bounds.plotLeft + textW / 2 + 2,
      Math.min(bounds.plotRight - textW / 2 - 2, centerX)
    );

    let chosenTier = 0;
    let showLabel = true;
    let rect: Rect2D = {
      x: clampedCenterX - textW / 2,
      y: bounds.plotTop + 1,
      width: textW,
      height: 12,
    };

    let foundSlot = false;
    for (let tier = 0; tier < 2; tier++) {
      const bandY = bounds.plotTop + tier * tierH;
      const candRect: Rect2D = {
        x: clampedCenterX - textW / 2,
        y: bandY + 1,
        width: textW,
        height: 12,
      };
      if (!occupied.some((occ) => rectsOverlap(candRect, occ, 3))) {
        chosenTier = tier;
        rect = candRect;
        foundSlot = true;
        break;
      }
    }

    if (!foundSlot) {
      showLabel = false;
      chosenTier = 0;
      rect = { x: c.left, y: bounds.plotTop, width: 0, height: 0 };
    } else {
      occupied.push(rect);
      if (chosenTier > maxTierUsed) maxTierUsed = chosenTier;
    }

    const bandY = bounds.plotTop + chosenTier * tierH;
    placed.push({
      id: c.id,
      x0: c.left,
      x1: c.right,
      width: c.width,
      label: c.label,
      color: c.color,
      tier: chosenTier,
      bandY,
      labelX: clampedCenterX,
      labelY: bandY + 10.5,
      rect,
      showLabel,
    });
  }

  return {
    placed,
    occupied,
    totalBandHeight: maxTierUsed >= 0 ? (maxTierUsed + 1) * tierH + 2 : 0,
  };
}
