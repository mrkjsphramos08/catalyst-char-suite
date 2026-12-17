import type { Point2D } from '../math/regression';

export const DEFAULT_LTTB_THRESHOLD = 2500;

/**
 * Largest-Triangle-Three-Buckets (LTTB) downsampling for display-only SVG traces.
 *
 * Preserves sharp spectral peaks, edges, and overall visual silhouette while capping
 * rendered vertices to `threshold` points. Never mutates input data; callers MUST keep
 * raw un-downsampled arrays for mathematical fitting, peak integration, and CSV export.
 *
 * Reference: Sveinn Steinarsson, "Downsampling Time Series for Visual Representation" (2013).
 */
export function downsampleLTTB(
  points: readonly Point2D[],
  threshold: number = DEFAULT_LTTB_THRESHOLD
): Point2D[] {
  const n = points.length;
  if (n === 0) return [];

  const target = Math.floor(threshold);
  if (target < 3 || n <= target) {
    return points.slice();
  }

  // Filter non-finite coordinates first only if needed (fast-path scan)
  let hasInvalid = false;
  for (let i = 0; i < n; i++) {
    const pt = points[i];
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      hasInvalid = true;
      break;
    }
  }
  const clean: readonly Point2D[] = hasInvalid
    ? points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    : points;

  const len = clean.length;
  if (len <= target) {
    return clean.slice();
  }

  const sampled = new Array<Point2D>(target);
  const bucketSize = (len - 2) / (target - 2);

  // Always retain exact first point
  sampled[0] = clean[0];
  let prevSelectedIdx = 0;

  for (let i = 0; i < target - 2; i++) {
    // Next bucket range for computing the average point C
    const nextRangeStart = Math.floor((i + 1) * bucketSize) + 1;
    const nextRangeEnd = Math.min(Math.floor((i + 2) * bucketSize) + 1, len);
    const nextCount = Math.max(1, nextRangeEnd - nextRangeStart);

    let avgX = 0;
    let avgY = 0;
    for (let j = nextRangeStart; j < nextRangeEnd; j++) {
      avgX += clean[j].x;
      avgY += clean[j].y;
    }
    avgX /= nextCount;
    avgY /= nextCount;

    // Current bucket range to pick point B maximizing triangle area with A (prevSelected) and C (avg)
    const rangeOffs = Math.floor(i * bucketSize) + 1;
    const rangeTo = Math.min(Math.floor((i + 1) * bucketSize) + 1, len - 1);

    const pointAx = clean[prevSelectedIdx].x;
    const pointAy = clean[prevSelectedIdx].y;

    let maxArea = -1;
    let bestIdx = rangeOffs;

    for (let j = rangeOffs; j < rangeTo; j++) {
      const pt = clean[j];
      // Twice the signed triangle area (absolute value); omitting 0.5 factor preserves ordering
      const area = Math.abs(
        (pointAx - avgX) * (pt.y - pointAy) - (pointAx - pt.x) * (avgY - pointAy)
      );
      if (area > maxArea) {
        maxArea = area;
        bestIdx = j;
      }
    }

    sampled[i + 1] = clean[bestIdx];
    prevSelectedIdx = bestIdx;
  }

  // Always retain exact last point
  sampled[target - 1] = clean[len - 1];
  return sampled;
}

/**
 * Find the nearest point by X coordinate. Uses O(log N) binary search when points are
 * monotonically ascending or descending in X, falling back to linear scan for unsorted
 * curves (e.g. adsorption + desorption loops).
 */
export function findNearestPointByX(
  points: readonly Point2D[],
  targetX: number,
  isMonotonicHint?: 'asc' | 'desc' | 'none'
): Point2D | null {
  const n = points.length;
  if (n === 0) return null;
  if (n === 1) return points[0];

  const order = isMonotonicHint ?? detectXMonotonicity(points);

  if (order === 'asc') {
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (points[mid].x < targetX) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return points[0];
    const prev = points[lo - 1];
    const curr = points[lo];
    return Math.abs(prev.x - targetX) <= Math.abs(curr.x - targetX) ? prev : curr;
  }

  if (order === 'desc') {
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (points[mid].x > targetX) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return points[0];
    const prev = points[lo - 1];
    const curr = points[lo];
    return Math.abs(prev.x - targetX) <= Math.abs(curr.x - targetX) ? prev : curr;
  }

  let best = points[0];
  let bestDist = Math.abs(best.x - targetX);
  for (let i = 1; i < n; i++) {
    const d = Math.abs(points[i].x - targetX);
    if (d < bestDist) {
      bestDist = d;
      best = points[i];
    }
  }
  return best;
}

export function detectXMonotonicity(points: readonly Point2D[]): 'asc' | 'desc' | 'none' {
  const n = points.length;
  if (n < 2) return 'asc';
  let asc = true;
  let desc = true;
  for (let i = 1; i < n; i++) {
    if (points[i].x < points[i - 1].x) asc = false;
    if (points[i].x > points[i - 1].x) desc = false;
    if (!asc && !desc) return 'none';
  }
  return asc ? 'asc' : 'desc';
}
