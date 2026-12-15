export interface Point2D {
  x: number;
  y: number;
}

export interface LinearRegressionResult {
  slope: number;
  intercept: number;
  rSquared: number;
  rmse: number;
  n: number;
  valid: boolean;
  error?: string;
}

export function ordinaryLeastSquares(points: Point2D[]): LinearRegressionResult {
  const clean = points.filter(
    (p) => Number.isFinite(p.x) && Number.isFinite(p.y)
  );
  const n = clean.length;

  if (n < 2) {
    return {
      slope: NaN,
      intercept: NaN,
      rSquared: NaN,
      rmse: NaN,
      n,
      valid: false,
      error: 'At least 2 valid data points are required for linear regression.',
    };
  }

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += clean[i].x;
    sumY += clean[i].y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = clean[i].x - meanX;
    const dy = clean[i].y - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  if (sxx <= 1e-18) {
    return {
      slope: NaN,
      intercept: NaN,
      rSquared: NaN,
      rmse: NaN,
      n,
      valid: false,
      error: 'Selected x-range has zero variance; widen the fit window.',
    };
  }

  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;

  let ssRes = 0;
  for (let i = 0; i < n; i++) {
    const pred = slope * clean[i].x + intercept;
    const err = clean[i].y - pred;
    ssRes += err * err;
  }

  const rmse = Math.sqrt(ssRes / n);
  let rSquared = 1;
  if (syy > 1e-18) {
    rSquared = Math.max(0, Math.min(1, 1 - ssRes / syy));
  } else {
    rSquared = ssRes <= 1e-18 ? 1 : 0;
  }

  return {
    slope,
    intercept,
    rSquared,
    rmse,
    n,
    valid: true,
  };
}

export function safeLog10(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.log10(value);
}

export function safeSqrt(value: number): number | null {
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.sqrt(value);
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Linearly interpolates the x-value where y crosses targetY along a series.
 * Returns null if targetY is never crossed by any adjacent segment.
 */
export function interpolateXAtY(points: Point2D[], targetY: number): number | null {
  if (points.length < 2 || !Number.isFinite(targetY)) return null;

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    if (
      !Number.isFinite(p1.x) ||
      !Number.isFinite(p1.y) ||
      !Number.isFinite(p2.x) ||
      !Number.isFinite(p2.y)
    ) {
      continue;
    }

    if (p1.y === targetY) return p1.x;
    const d1 = p1.y - targetY;
    const d2 = p2.y - targetY;
    if ((d1 <= 0 && d2 >= 0) || (d1 >= 0 && d2 <= 0)) {
      const denom = p2.y - p1.y;
      if (Math.abs(denom) <= 1e-15) return p1.x;
      const t = (targetY - p1.y) / denom;
      return p1.x + t * (p2.x - p1.x);
    }
  }
  return null;
}

export function formatNum(value: number | null | undefined, digits = 3, fallback = '—'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return value.toFixed(digits);
}
