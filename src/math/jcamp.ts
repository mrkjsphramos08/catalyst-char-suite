import type { Point2D } from './regression';
import type { FtirScaleMode } from './ftir';

export interface JcampSpectrum {
  title: string;
  formula: string;
  cas: string;
  state: string;
  jcampVersion: string;
  xUnits: string;
  yUnits: string;
  yMode: FtirScaleMode;
  points: Point2D[];
}

/**
 * Quick check to decide whether a file or text blob should be decoded as JCAMP-DX.
 */
export function isJcampText(rawText: string, fileName?: string): boolean {
  if (fileName && /\.(jdx|dx)$/i.test(fileName.trim())) {
    return true;
  }
  const head = rawText.slice(0, 2000);
  return /^##(?:TITLE|JCAMP-DX|XYDATA|PEAK\s+TABLE)\s*=/im.test(head);
}

function normalizeLdrKey(rawKey: string): string {
  return rawKey.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

function parseOptionalNumber(val: string | undefined): number | null {
  if (!val) return null;
  const cleaned = val.trim().replace(/,/g, '.');
  const m = cleaned.match(/[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

const SQZ_MAP: Record<string, string> = {
  '@': '0',
  A: '1', B: '2', C: '3', D: '4', E: '5', F: '6', G: '7', H: '8', I: '9',
  a: '-1', b: '-2', c: '-3', d: '-4', e: '-5', f: '-6', g: '-7', h: '-8', i: '-9',
};

const DIF_MAP: Record<string, string> = {
  '%': '0',
  J: '1', K: '2', L: '3', M: '4', N: '5', O: '6', P: '7', Q: '8', R: '9',
  j: '-1', k: '-2', l: '-3', m: '-4', n: '-5', o: '-6', p: '-7', q: '-8', r: '-9',
};

const DUP_MAP: Record<string, number> = {
  S: 1, T: 2, U: 3, V: 4, W: 5, X: 6, Y: 7, Z: 8, s: 9,
};

/**
 * Decode a single JCAMP-DX XYDATA line supporting both standard AFFN
 * (whitespace/sign-delimited numbers) and IUPAC ASDF (SQZ/DIF/DUP) compression.
 * Returns { xStartRaw, yRawValues, usedDif }.
 */
function decodeXyDataLine(line: string): {
  xStartRaw: number;
  yRawValues: number[];
  usedDif: boolean;
} | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Fast path: standard AFFN numeric line (no SQZ/DIF/DUP letters)
  const hasAsdfCodes = /[@%A-DF-Za-df-z]/.test(trimmed);
  if (!hasAsdfCodes) {
    const matches = trimmed.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
    if (!matches || matches.length < 2) return null;
    const nums = matches.map(Number).filter(Number.isFinite);
    if (nums.length < 2) return null;
    return {
      xStartRaw: nums[0],
      yRawValues: nums.slice(1),
      usedDif: false,
    };
  }

  // ASDF path: extract leading X value first
  const xMatch = trimmed.match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
  if (!xMatch) return null;
  const xStartRaw = Number(xMatch[0]);
  if (!Number.isFinite(xStartRaw)) return null;

  const rest = trimmed.slice(xMatch[0].length);
  const yValues: number[] = [];
  let lastVal = 0;
  let lastDiff = 0;
  let lastWasDif = false;
  let usedDif = false;

  let i = 0;
  while (i < rest.length) {
    const ch = rest[i];
    if (ch === ' ' || ch === '\t' || ch === ',' || ch === ';') {
      i += 1;
      continue;
    }

    // DUP code repeats previous value or previous difference
    if (DUP_MAP[ch] !== undefined) {
      let repStr = String(DUP_MAP[ch]);
      i += 1;
      while (i < rest.length && rest[i] >= '0' && rest[i] <= '9') {
        repStr += rest[i];
        i += 1;
      }
      const totalCount = Math.max(1, Number(repStr));
      // DUP count includes the value already emitted, so emit (totalCount - 1) additional copies
      for (let k = 1; k < totalCount; k++) {
        if (lastWasDif) {
          lastVal += lastDiff;
          yValues.push(lastVal);
        } else {
          yValues.push(lastVal);
        }
      }
      continue;
    }

    // SQZ code starts an absolute signed number
    if (SQZ_MAP[ch] !== undefined) {
      let numStr = SQZ_MAP[ch];
      i += 1;
      while (i < rest.length && ((rest[i] >= '0' && rest[i] <= '9') || rest[i] === '.')) {
        numStr += rest[i];
        i += 1;
      }
      const v = Number(numStr);
      if (Number.isFinite(v)) {
        lastVal = v;
        lastWasDif = false;
        yValues.push(v);
      }
      continue;
    }

    // DIF code adds a signed delta to the previous Y value
    if (DIF_MAP[ch] !== undefined) {
      let diffStr = DIF_MAP[ch];
      i += 1;
      while (i < rest.length && ((rest[i] >= '0' && rest[i] <= '9') || rest[i] === '.')) {
        diffStr += rest[i];
        i += 1;
      }
      const d = Number(diffStr);
      if (Number.isFinite(d)) {
        lastDiff = d;
        lastVal += d;
        lastWasDif = true;
        usedDif = true;
        yValues.push(lastVal);
      }
      continue;
    }

    // Plain signed/unsigned number inside mixed line
    const slice = rest.slice(i);
    const numMatch = slice.match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
    if (numMatch) {
      const v = Number(numMatch[0]);
      if (Number.isFinite(v)) {
        lastVal = v;
        lastWasDif = false;
        yValues.push(v);
      }
      i += numMatch[0].length;
      continue;
    }

    i += 1;
  }

  if (yValues.length === 0) return null;
  return { xStartRaw, yRawValues: yValues, usedDif };
}

/**
 * Parse a JCAMP-DX (.jdx / .dx) infrared spectrum into normalized wavenumber (cm⁻¹)
 * and Transmittance (%T) or Absorbance (A) points sorted by ascending wavenumber.
 */
export function parseJcampDx(rawText: string): JcampSpectrum {
  if (!rawText || !rawText.trim()) {
    throw new Error('JCAMP-DX file is empty.');
  }

  const lines = rawText.replace(/\r\n?/g, '\n').split('\n');
  const headers: Record<string, string> = {};

  type DataFormat = 'none' | 'xpp' | 'xy';
  let activeFormat: DataFormat = 'none';
  const rawDataLines: string[] = [];

  for (const rawLine of lines) {
    // Strip $$ inline comments
    const commentIdx = rawLine.indexOf('$$');
    const line = (commentIdx >= 0 ? rawLine.slice(0, commentIdx) : rawLine).trim();
    if (!line) continue;

    if (line.startsWith('##')) {
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;

      const key = normalizeLdrKey(line.slice(2, eqIdx));
      const val = line.slice(eqIdx + 1).trim();

      if (key === 'END') {
        break;
      }

      if (key === 'XYDATA' || key === 'PEAKTABLE' || key === 'XYPOINTS') {
        const compactVal = val.replace(/\s+/g, '').toUpperCase();
        if (compactVal.includes('X++(Y..Y)') || compactVal.includes('X++')) {
          activeFormat = 'xpp';
        } else {
          activeFormat = 'xy';
        }
        headers[key] = val;
        continue;
      }

      // Any new header label ends an active data block if data was already collected
      if (activeFormat !== 'none' && rawDataLines.length > 0) {
        activeFormat = 'none';
      }

      // Keep first occurrence of key (for compound multi-block files, use primary spectrum)
      if (headers[key] === undefined) {
        headers[key] = val;
      }
      continue;
    }

    if (activeFormat !== 'none') {
      rawDataLines.push(line);
    }
  }

  if (rawDataLines.length === 0) {
    throw new Error('No ##XYDATA or ##PEAK TABLE data block found in JCAMP-DX file.');
  }

  const title = headers['TITLE'] || 'Untitled JCAMP-DX Spectrum';
  const jcampVersion = headers['JCAMPDX'] || '';
  const cas = headers['CASREGISTRYNO'] || headers['CASNO'] || '';
  const formula = headers['MOLFORM'] || '';
  const state = headers['STATE'] || '';
  const xUnits = headers['XUNITS'] || '1/CM';
  const yUnits = headers['YUNITS'] || '';

  const xFactor = parseOptionalNumber(headers['XFACTOR']) ?? 1;
  const yFactor = parseOptionalNumber(headers['YFACTOR']) ?? 1;
  const firstX = parseOptionalNumber(headers['FIRSTX']);
  const lastX = parseOptionalNumber(headers['LASTX']);
  const deltaXHeader = parseOptionalNumber(headers['DELTAX']);
  const nPoints = parseOptionalNumber(headers['NPOINTS']);

  const decodedPoints: Point2D[] = [];

  if (activeFormat === 'xpp') {
    const parsedLines = rawDataLines
      .map(decodeXyDataLine)
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    if (parsedLines.length === 0) {
      throw new Error('Could not decode numeric XYDATA rows in JCAMP-DX file.');
    }

    // Determine scaled X step between consecutive Y points
    let scaledDeltaX: number | null = deltaXHeader;
    if (
      (scaledDeltaX === null || Math.abs(scaledDeltaX) < 1e-12) &&
      firstX !== null &&
      lastX !== null &&
      nPoints !== null &&
      nPoints > 1
    ) {
      scaledDeltaX = (lastX - firstX) / (nPoints - 1);
    }
    if ((scaledDeltaX === null || Math.abs(scaledDeltaX) < 1e-12) && parsedLines.length >= 2) {
      const firstLine = parsedLines[0];
      const secondLine = parsedLines[1];
      const denom = firstLine.usedDif
        ? Math.max(1, firstLine.yRawValues.length - 1)
        : Math.max(1, firstLine.yRawValues.length);
      scaledDeltaX = ((secondLine.xStartRaw - firstLine.xStartRaw) * xFactor) / denom;
    }
    if (scaledDeltaX === null || !Number.isFinite(scaledDeltaX)) {
      scaledDeltaX = 1;
    }

    for (let li = 0; li < parsedLines.length; li++) {
      const row = parsedLines[li];
      const scaledX0 = row.xStartRaw * xFactor;
      // In DIF mode, the last value on line li is a checkpoint matching the first value of line li+1
      const isCheckpointDuplicated =
        row.usedDif && li < parsedLines.length - 1 && row.yRawValues.length > 1;
      const count = isCheckpointDuplicated ? row.yRawValues.length - 1 : row.yRawValues.length;

      for (let k = 0; k < count; k++) {
        const x = scaledX0 + k * scaledDeltaX;
        const y = row.yRawValues[k] * yFactor;
        if (Number.isFinite(x) && Number.isFinite(y)) {
          decodedPoints.push({ x, y });
        }
      }
    }
  } else {
    // (XY..XY) or whitespace/comma-separated X,Y pairs
    for (const line of rawDataLines) {
      const matches = line.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
      if (!matches || matches.length < 2) continue;
      for (let i = 0; i + 1 < matches.length; i += 2) {
        const x = Number(matches[i]) * xFactor;
        const y = Number(matches[i + 1]) * yFactor;
        if (Number.isFinite(x) && Number.isFinite(y)) {
          decodedPoints.push({ x, y });
        }
      }
    }
  }

  if (decodedPoints.length < 2) {
    throw new Error('JCAMP-DX file contained fewer than 2 valid spectral points.');
  }

  // Convert X units from micrometers to wavenumber (cm⁻¹) if needed
  const isMicrometers = /micro|micron|\bum\b|µm|μm/i.test(xUnits);
  const wavenumberPts: Point2D[] = [];
  for (const pt of decodedPoints) {
    if (isMicrometers) {
      if (pt.x > 0) {
        wavenumberPts.push({ x: 10000 / pt.x, y: pt.y });
      }
    } else {
      wavenumberPts.push(pt);
    }
  }

  if (wavenumberPts.length < 2) {
    throw new Error('No positive wavenumber points remained after unit conversion.');
  }

  // Detect Y scale mode from ##YUNITS= (with numeric fallback)
  let yMode: FtirScaleMode;
  if (/abs/i.test(yUnits)) {
    yMode = 'absorbance';
  } else if (/trans|%t|\bt\b/i.test(yUnits)) {
    yMode = 'transmittance';
  } else {
    const maxY = Math.max(...wavenumberPts.map((p) => p.y));
    const minY = Math.min(...wavenumberPts.map((p) => p.y));
    yMode = maxY > 5 || (maxY <= 1.25 && minY >= -0.05 && maxY > 0.7) ? 'transmittance' : 'absorbance';
  }

  // Normalize fractional transmittance (0..1.2) to percent transmittance (0..100%)
  let normalizedPts = wavenumberPts;
  if (yMode === 'transmittance') {
    const maxY = Math.max(...wavenumberPts.map((p) => p.y));
    if (maxY <= 1.25) {
      normalizedPts = wavenumberPts.map((p) => ({
        x: p.x,
        y: p.y * 100,
      }));
    }
  }

  // Sort by ascending wavenumber (cm⁻¹)
  normalizedPts.sort((a, b) => a.x - b.x);

  return {
    title,
    formula,
    cas,
    state,
    jcampVersion,
    xUnits,
    yUnits,
    yMode,
    points: normalizedPts,
  };
}
