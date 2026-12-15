import type { Point2D } from './regression';

export interface RruffReferencePeak {
  shift: number; // cm⁻¹
  relIntensity: number; // 0..100
  mode?: string;
}

export interface RruffParsedSpectrum {
  name: string;
  rruffId: string;
  formula: string;
  laserNm: number | null;
  processingState: 'Raw' | 'Processed' | 'Unknown';
  locality: string;
  owner: string;
  description: string;
  points: Point2D[];
}

export interface RruffMatchResult {
  scorePct: number;
  matchedCount: number;
  totalSignificant: number;
}

/**
 * Quick check to detect whether a text payload or filename is an official RRUFF ASCII .txt spectrum.
 */
export function isRruffText(rawText: string, fileName?: string): boolean {
  if (fileName && /__R\d+__Raman__/i.test(fileName)) {
    return true;
  }
  const head = rawText.slice(0, 3000);
  return /^##(?:NAMES|RRUFFID|IDEAL\s+CHEMISTRY|LOCALITY)\s*=/im.test(head);
}

function inferLaserNm(text: string): number | null {
  // Match canonical Raman laser wavelengths (514, 532, 633, 780, 785 nm)
  const explicitMatch = text.match(/(?:^|[^0-9])(514(?:\.5)?|532|633|780|785)(?:\s*nm|\b|__)/i);
  if (!explicitMatch) return null;
  const val = Number(explicitMatch[1]);
  return Number.isFinite(val) ? val : null;
}

function inferProcessingState(text: string): 'Raw' | 'Processed' | 'Unknown' {
  if (/processed/i.test(text)) return 'Processed';
  if (/\braw\b|raman_data_raw/i.test(text)) return 'Raw';
  return 'Unknown';
}

function extractFromRruffFilename(fileName?: string): {
  name: string;
  rruffId: string;
  laserNm: number | null;
} {
  if (!fileName) return { name: '', rruffId: '', laserNm: null };
  const base = fileName.replace(/\.[^.]+$/, '');
  const parts = base.split('__');
  const rruffMatch = base.match(/\b(R\d{5,7})\b/i);
  const name = parts.length >= 2 ? parts[0].replace(/_/g, ' ').trim() : '';
  const rruffId = rruffMatch ? rruffMatch[1].toUpperCase() : '';
  const laserNm = inferLaserNm(base);
  return { name, rruffId, laserNm };
}

/**
 * Parse an official RRUFF ASCII Raman .txt file.
 * Decodes ## metadata headers, infers laser wavelength & Raw/Processed state,
 * parses comma- or whitespace-separated (shift, intensity) pairs up to ##END=,
 * and sorts ascending by Raman shift (cm⁻¹).
 */
export function parseRruffTxt(rawText: string, fileName?: string): RruffParsedSpectrum {
  if (!rawText || !rawText.trim()) {
    throw new Error('RRUFF file is empty.');
  }

  const lines = rawText.replace(/\r\n?/g, '\n').split('\n');
  const headers: Record<string, string> = {};
  const points: Point2D[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('##')) {
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed
        .slice(2, eqIdx)
        .replace(/[^A-Za-z0-9]/g, '')
        .toUpperCase();
      const val = trimmed.slice(eqIdx + 1).trim();

      if (key === 'END') {
        break;
      }

      if (headers[key]) {
        headers[key] = `${headers[key]}; ${val}`;
      } else {
        headers[key] = val;
      }
      continue;
    }

    // Ignore single-# or // or $$ comment lines
    if (trimmed.startsWith('#') || trimmed.startsWith('//') || trimmed.startsWith('$$')) {
      continue;
    }

    // Strip inline $$ comments if present
    const cleanLine = trimmed.split('$$')[0].trim();
    if (!cleanLine) continue;

    // Parse comma- or whitespace-separated X, Y pair
    const tokens = cleanLine.includes(',')
      ? cleanLine.split(',').map((s) => s.trim())
      : cleanLine.split(/\s+/);

    if (tokens.length >= 2) {
      const x = Number(tokens[0]);
      const y = Number(tokens[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        points.push({ x, y });
      }
    }
  }

  if (points.length < 2) {
    throw new Error('RRUFF file contained fewer than 2 valid (shift, intensity) data points.');
  }

  points.sort((a, b) => a.x - b.x);

  const fromFile = extractFromRruffFilename(fileName);
  const name = headers['NAMES'] || headers['NAME'] || fromFile.name || 'RRUFF Spectrum';
  const rruffId = (headers['RRUFFID'] || fromFile.rruffId || '').toUpperCase();
  const formula = headers['IDEALCHEMISTRY'] || headers['CHEMISTRY'] || headers['FORMULA'] || '';
  const locality = headers['LOCALITY'] || '';
  const owner = headers['OWNER'] || '';
  const description = headers['DESCRIPTION'] || '';

  const combinedMeta = `${description} ${fileName ?? ''}`;
  const laserNm = inferLaserNm(description) ?? fromFile.laserNm;
  const processingState = inferProcessingState(combinedMeta);

  return {
    name,
    rruffId,
    formula,
    laserNm,
    processingState,
    locality,
    owner,
    description,
    points,
  };
}

/**
 * Score how well a reference phase matches detected experimental Raman peak shifts.
 * Computes the intensity-weighted percentage of significant reference peaks
 * (relIntensity >= minRelIntensity, default 15%) falling within ±toleranceCm (default 15 cm⁻¹).
 */
export function scoreRruffPhaseMatch(
  refPeaks: RruffReferencePeak[],
  detectedShiftsCm: number[],
  toleranceCm = 15,
  minRelIntensity = 15
): RruffMatchResult {
  const significant = refPeaks.filter((p) => p.relIntensity >= minRelIntensity);
  const pool = significant.length > 0 ? significant : refPeaks;

  if (pool.length === 0 || detectedShiftsCm.length === 0) {
    return {
      scorePct: 0,
      matchedCount: 0,
      totalSignificant: pool.length,
    };
  }

  let totalWeight = 0;
  let matchedWeight = 0;
  let matchedCount = 0;

  for (const rp of pool) {
    const w = Math.max(1, rp.relIntensity);
    totalWeight += w;
    const isMatched = detectedShiftsCm.some((expShift) => Math.abs(expShift - rp.shift) <= toleranceCm);
    if (isMatched) {
      matchedWeight += w;
      matchedCount += 1;
    }
  }

  const scorePct = totalWeight > 0 ? Math.round((matchedWeight / totalWeight) * 100) : 0;
  return {
    scorePct,
    matchedCount,
    totalSignificant: pool.length,
  };
}

/**
 * Simulate a smooth Lorentzian envelope (default FWHM = 18 cm⁻¹) from canonical reference peaks
 * for direct curve overlay on top of an experimental Raman spectrum.
 */
export function simulateRamanReferenceCurve(
  refPeaks: RruffReferencePeak[],
  options: {
    minX: number;
    maxX: number;
    targetMaxY: number;
    scale?: number; // 0.1..1.0
    fwhmCm?: number;
    numSamples?: number;
  }
): Point2D[] {
  const { minX, maxX, targetMaxY, scale = 0.85, fwhmCm = 18, numSamples = 420 } = options;
  if (refPeaks.length === 0 || maxX <= minX || targetMaxY <= 0) return [];

  const halfW = Math.max(2, fwhmCm / 2);
  const rawPts: Point2D[] = [];
  let maxRaw = 0;

  for (let i = 0; i < numSamples; i++) {
    const x = minX + ((maxX - minX) * i) / (numSamples - 1);
    let y = 0;
    for (const p of refPeaks) {
      const dx = (x - p.shift) / halfW;
      y += (p.relIntensity / 100) / (1 + dx * dx);
    }
    if (y > maxRaw) maxRaw = y;
    rawPts.push({ x, y });
  }

  if (maxRaw <= 1e-12) return [];
  const mult = (targetMaxY * scale) / maxRaw;
  return rawPts.map((pt) => ({
    x: Number(pt.x.toFixed(2)),
    y: Number((pt.y * mult).toFixed(4)),
  }));
}
