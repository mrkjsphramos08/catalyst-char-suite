/**
 * Central scientific number formatting utilities for PhaseLab.
 * Enforces typographic Unicode minus (−, U+2212), eliminates negative zero (−0.00),
 * and guarantees R² < 1 never falsely rounds up to 1.0000 or 1.00000.
 */

export const UNICODE_MINUS = '\u2212';

/**
 * Replace ASCII hyphen-minus preceding a digit or decimal point with true Unicode minus (−).
 */
export function normalizeMinus(formatted: string): string {
  return formatted.replace(/-(?=\d|\.)/g, UNICODE_MINUS);
}

/**
 * Format a numeric value to a fixed number of decimal places with Unicode minus and -0 guard.
 */
export function formatFixed(
  val: number | null | undefined,
  decimals: number,
  fallback = '—'
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return fallback;
  const safeDecimals = Math.max(0, Math.min(10, Math.round(decimals)));
  const cleaned = Math.abs(val) < 1e-12 ? 0 : val;
  const fixed = cleaned.toFixed(safeDecimals);
  // Guard against small negative numbers rounding to "-0.00"
  if (Number(fixed) === 0) {
    return (0).toFixed(safeDecimals);
  }
  return normalizeMinus(fixed);
}

/**
 * Format a numeric value to a specified number of significant figures with Unicode minus.
 */
export function formatSigFigs(
  val: number | null | undefined,
  sigFigs: number,
  fallback = '—'
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return fallback;
  const safeSig = Math.max(1, Math.min(12, Math.round(sigFigs)));
  const cleaned = Math.abs(val) < 1e-12 ? 0 : val;
  if (cleaned === 0) {
    return safeSig > 1 ? `0.${'0'.repeat(safeSig - 1)}` : '0';
  }
  const absVal = Math.abs(cleaned);
  // Use plain decimal notation for typical laboratory magnitudes [1e-4, 1e6)
  if (absVal >= 1e-4 && absVal < 1e6) {
    const magnitude = Math.floor(Math.log10(absVal));
    const decimals = Math.max(0, safeSig - 1 - magnitude);
    return formatFixed(cleaned, decimals, fallback);
  }
  return normalizeMinus(cleaned.toPrecision(safeSig));
}

/**
 * Format coefficient of determination (R²).
 * Rules:
 * - Only displays "1.0000" when 1 - r2 < 1e-9 (exact unity within floating-point noise).
 * - For 0.9999 <= r2 < 1: displays 5 decimals (e.g. 0.99996), stepping to 6 decimals if
 *   5-decimal rounding would falsely produce "1.00000" (e.g. 0.999998).
 * - For r2 < 0.9999: displays 4 decimals (e.g. 0.9981), never rounding up to "1.0000".
 */
export function formatR2(r2: number | null | undefined, fallback = '—'): string {
  if (r2 === null || r2 === undefined || !Number.isFinite(r2)) return fallback;
  if (r2 >= 1 || 1 - r2 < 1e-9) {
    return '1.0000';
  }
  if (r2 >= 0.9999) {
    const s5 = r2.toFixed(5);
    if (s5 !== '1.00000') {
      return s5;
    }
    const s6 = r2.toFixed(6);
    if (s6 !== '1.000000') {
      return s6;
    }
    return '0.999999';
  }
  const cleaned = Math.abs(r2) < 1e-12 ? 0 : r2;
  const s4 = cleaned.toFixed(4);
  if (s4 === '1.0000') {
    return '0.9999';
  }
  if (Number(s4) === 0) {
    return '0.0000';
  }
  return normalizeMinus(s4);
}

/**
 * Format a measurement with its symmetric standard error as "value ± err".
 */
export function formatUncertainty(
  value: number | null | undefined,
  err: number | null | undefined,
  decimals: number,
  fallback = '—'
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return fallback;
  const formattedVal = formatFixed(value, decimals, fallback);
  if (err === null || err === undefined || !Number.isFinite(err)) {
    return formattedVal;
  }
  const formattedErr = formatFixed(Math.abs(err), decimals, '0');
  return `${formattedVal} ± ${formattedErr}`;
}

/**
 * Format a signed difference / residual with explicit "+" or true Unicode minus "−".
 */
export function formatSignedDelta(
  val: number | null | undefined,
  decimals: number,
  fallback = '—'
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return fallback;
  const safeDecimals = Math.max(0, Math.min(10, Math.round(decimals)));
  const cleaned = Math.abs(val) < 1e-12 ? 0 : val;
  const fixed = Math.abs(cleaned).toFixed(safeDecimals);
  if (Number(fixed) === 0) {
    return (0).toFixed(safeDecimals);
  }
  return cleaned > 0 ? `+${fixed}` : `${UNICODE_MINUS}${fixed}`;
}
