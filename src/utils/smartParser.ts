import type { ParsedTable } from '../math/parser';
import type { Point2D } from '../math/regression';

export type SmartDelimiter = 'tab' | 'semicolon' | 'comma' | 'whitespace';
export type CharacterizationModuleHint = 'xrd' | 'raman' | 'ftir' | 'tauc' | 'bet';

export interface SmartParsedTable extends ParsedTable {
  delimiter: SmartDelimiter;
  decimalComma: boolean;
  autoSkipRows: number;
  skippedFooterLines: number;
  rawLineCount: number;
}

export type SmartParseResult =
  | { ok: true; table: SmartParsedTable }
  | { ok: false; error: string };

const DOT_NUMBER_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const COMMA_NUMBER_PATTERN = /^[+-]?(?:\d+,?\d*|,\d+)(?:[eE][+-]?\d+)?$/;

const DELIMITER_LABELS: Record<SmartDelimiter, string> = {
  tab: 'Tab (TSV)',
  semicolon: 'Semicolon',
  comma: 'Comma (CSV)',
  whitespace: 'Whitespace (XY/TXT)',
};

function stripQuotes(token: string): string {
  const t = token.trim();
  if (
    (t.startsWith('"') && t.endsWith('"') && t.length >= 2) ||
    (t.startsWith("'") && t.endsWith("'") && t.length >= 2)
  ) {
    return t.slice(1, -1).trim();
  }
  return t;
}

function splitDelimitedLine(line: string, delimiter: SmartDelimiter): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [];

  if (delimiter === 'whitespace') {
    return trimmed.split(/\s+/).filter((s) => s.length > 0);
  }

  const sep = delimiter === 'tab' ? '\t' : delimiter === 'semicolon' ? ';' : ',';
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  let quoteChar = '';

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (inQuotes) {
      if (ch === quoteChar) {
        if (trimmed[i + 1] === quoteChar) {
          current += quoteChar;
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      inQuotes = true;
      quoteChar = ch;
    } else if (ch === sep) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());

  // Strip trailing empty token caused by trailing delimiters (e.g. "10.0; 250.4;")
  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }
  return out;
}

function isCommentOrMarkerLine(trimmed: string): boolean {
  if (!trimmed) return false;
  return (
    trimmed.startsWith('#') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('%') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith(';') ||
    trimmed.startsWith('$$')
  );
}

function parseNumericRow(tokens: string[], allowDecimalComma: boolean): number[] | null {
  if (tokens.length < 2) return null;
  const nums: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const raw = stripQuotes(tokens[i]);
    if (!raw) return null;
    if (DOT_NUMBER_PATTERN.test(raw)) {
      const val = Number(raw);
      if (!Number.isFinite(val)) return null;
      nums.push(val);
      continue;
    }
    if (allowDecimalComma && COMMA_NUMBER_PATTERN.test(raw)) {
      const normalized = raw.replace(',', '.');
      const val = Number(normalized);
      if (!Number.isFinite(val)) return null;
      nums.push(val);
      continue;
    }
    return null;
  }
  return nums;
}

interface CandidateRun {
  delimiter: SmartDelimiter;
  decimalComma: boolean;
  startLine: number;
  endLine: number;
  colCount: number;
  rows: number[][];
  score: number;
}

function findBestRunForConfig(
  rawLines: string[],
  startOffset: number,
  delimiter: SmartDelimiter,
  decimalComma: boolean
): CandidateRun | null {
  let best: CandidateRun | null = null;

  let curStart = -1;
  let curEnd = -1;
  let curCols = 0;
  let curRows: number[][] = [];
  let hasDecimalCommaHit = false;

  const commitRun = () => {
    if (curRows.length >= 3 && curCols >= 2) {
      // Bonus if decimalComma actually matched comma decimals so we don't needlessly flag dot files
      const commaBonus = decimalComma ? (hasDecimalCommaHit ? 25 : -10) : 0;
      const delimBonus = delimiter === 'whitespace' ? 0 : 12;
      const score = curRows.length * 100 + curCols * 8 + delimBonus + commaBonus;
      if (!best || score > best.score) {
        best = {
          delimiter,
          decimalComma: decimalComma && hasDecimalCommaHit,
          startLine: curStart,
          endLine: curEnd,
          colCount: curCols,
          rows: curRows,
          score,
        };
      }
    }
    curStart = -1;
    curEnd = -1;
    curCols = 0;
    curRows = [];
    hasDecimalCommaHit = false;
  };

  for (let i = startOffset; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) {
      // Allow blank lines inside a data block without breaking it
      continue;
    }
    if (isCommentOrMarkerLine(trimmed)) {
      commitRun();
      continue;
    }

    const tokens = splitDelimitedLine(trimmed, delimiter);
    const parsed = parseNumericRow(tokens, decimalComma);

    if (parsed && parsed.length >= 2) {
      if (curStart === -1) {
        curStart = i;
        curCols = parsed.length;
      }
      if (parsed.length === curCols) {
        if (decimalComma && tokens.some((t) => t.includes(','))) {
          hasDecimalCommaHit = true;
        }
        curRows.push(parsed);
        curEnd = i;
      } else {
        // Column count changed — finalize previous run and start a new one
        commitRun();
        curStart = i;
        curEnd = i;
        curCols = parsed.length;
        if (decimalComma && tokens.some((t) => t.includes(','))) {
          hasDecimalCommaHit = true;
        }
        curRows = [parsed];
      }
    } else {
      commitRun();
    }
  }
  commitRun();

  return best;
}

function extractHeadersBefore(
  rawLines: string[],
  startLine: number,
  delimiter: SmartDelimiter,
  expectedCols: number
): string[] {
  // Walk upward up to 6 non-empty lines before the numeric data starts to find a matching header row
  let inspected = 0;
  for (let i = startLine - 1; i >= 0 && inspected < 6; i--) {
    const raw = rawLines[i].trim();
    if (!raw) continue;
    inspected++;

    // Skip instrument structural markers like *MEAS_DATA_START or ===
    if (/^(\*[A-Z0-9_]+|[-=_]{3,}|##[A-Z0-9_-]+=.*)$/i.test(raw)) {
      continue;
    }

    const cleaned = raw.replace(/^[#/%]+\s*/, '').trim();
    if (!cleaned) continue;

    // Try detected delimiter first, then fallback to tab/comma/semicolon
    const tryDelims: SmartDelimiter[] = [delimiter, 'tab', 'semicolon', 'comma', 'whitespace'];
    for (const d of tryDelims) {
      const tokens = splitDelimitedLine(cleaned, d).map(stripQuotes);
      if (tokens.length === expectedCols && tokens.every((t) => t.length > 0)) {
        // Ensure it's not purely numeric and not key:value metadata like "Voltage: 40"
        const numericCount = tokens.filter((t) => DOT_NUMBER_PATTERN.test(t)).length;
        const looksLikeKeyVal = expectedCols === 2 && tokens[0].endsWith(':');
        if (numericCount < expectedCols && !looksLikeKeyVal) {
          return tokens;
        }
      }
    }
  }

  return Array.from({ length: expectedCols }, (_, idx) => `Column ${idx + 1}`);
}

function diagnoseTabularParseFailure(rawLines: string[], startOffset: number): string {
  const tryDelims: SmartDelimiter[] = ['tab', 'semicolon', 'comma', 'whitespace'];
  let numericRowsFound = 0;
  let firstSingleColLine: { lineNo: number; sample: string } | null = null;
  let firstNonNumericAfterData: { lineNo: number; token: string } | null = null;
  let firstBadTokenLine: { lineNo: number; token: string } | null = null;

  for (let i = startOffset; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (!trimmed || isCommentOrMarkerLine(trimmed)) continue;

    // Pick delimiter that yields >= 2 tokens for this line
    let tokens: string[] = [];
    for (const d of tryDelims) {
      const candidate = splitDelimitedLine(trimmed, d);
      if (candidate.length >= 2) {
        tokens = candidate;
        break;
      }
    }

    if (tokens.length < 2) {
      if (!firstSingleColLine && DOT_NUMBER_PATTERN.test(stripQuotes(trimmed))) {
        firstSingleColLine = { lineNo: i + 1, sample: stripQuotes(trimmed).slice(0, 24) };
      }
      continue;
    }

    const parsed = parseNumericRow(tokens, true);
    if (parsed) {
      numericRowsFound++;
      continue;
    }

    // Find the first non-numeric token in a line that already contains at least one number
    const hasSomeNumber = tokens.some((t) => {
      const s = stripQuotes(t);
      return DOT_NUMBER_PATTERN.test(s) || COMMA_NUMBER_PATTERN.test(s);
    });
    const badToken = tokens
      .map(stripQuotes)
      .find((s) => s.length > 0 && !DOT_NUMBER_PATTERN.test(s) && !COMMA_NUMBER_PATTERN.test(s));

    if (hasSomeNumber && badToken) {
      if (numericRowsFound > 0 && !firstNonNumericAfterData) {
        firstNonNumericAfterData = { lineNo: i + 1, token: badToken.slice(0, 28) };
      } else if (!firstBadTokenLine) {
        firstBadTokenLine = { lineNo: i + 1, token: badToken.slice(0, 28) };
      }
    }
  }

  if (firstNonNumericAfterData) {
    return `Line ${firstNonNumericAfterData.lineNo}: expected numeric X/Y pair, found "${firstNonNumericAfterData.token}".`;
  }
  if (firstBadTokenLine) {
    return `Line ${firstBadTokenLine.lineNo}: expected numeric X/Y pair, found "${firstBadTokenLine.token}".`;
  }
  if (firstSingleColLine) {
    return `Line ${firstSingleColLine.lineNo}: found only 1 numeric column ("${firstSingleColLine.sample}"); expected at least 2 numeric columns.`;
  }
  if (numericRowsFound > 0 && numericRowsFound < 3) {
    return `Only ${numericRowsFound} valid numeric row${numericRowsFound === 1 ? '' : 's'} detected (minimum 3 contiguous X/Y rows required).`;
  }
  return 'Could not detect at least 2 numeric columns and 3 contiguous data rows. Try adjusting Skip Rows or checking the file format.';
}

export function parseSmartTabularData(
  rawText: string,
  options?: { skipRows?: number }
): SmartParseResult {
  if (!rawText || !rawText.trim()) {
    return {
      ok: false,
      error: 'File is empty. Upload a .xy, .csv, .tsv, .ras, or .txt file with numeric columns.',
    };
  }

  const cleanedText = rawText.replace(/^\uFEFF/, '');
  const rawLines = cleanedText.split(/\r?\n/);

  const manualSkip =
    options?.skipRows !== undefined && Number.isFinite(options.skipRows)
      ? Math.max(0, Math.min(rawLines.length, Math.floor(options.skipRows)))
      : null;

  const startOffset = manualSkip ?? 0;

  // Candidate (delimiter, decimalComma) combinations
  const configs: Array<{ delimiter: SmartDelimiter; decimalComma: boolean }> = [
    { delimiter: 'tab', decimalComma: false },
    { delimiter: 'tab', decimalComma: true },
    { delimiter: 'semicolon', decimalComma: false },
    { delimiter: 'semicolon', decimalComma: true },
    { delimiter: 'comma', decimalComma: false },
    { delimiter: 'whitespace', decimalComma: false },
    { delimiter: 'whitespace', decimalComma: true },
  ];

  let bestRun: CandidateRun | null = null;
  for (const cfg of configs) {
    const run = findBestRunForConfig(rawLines, startOffset, cfg.delimiter, cfg.decimalComma);
    if (run && (!bestRun || run.score > bestRun.score)) {
      bestRun = run;
    }
  }

  if (!bestRun || bestRun.rows.length < 3 || bestRun.colCount < 2) {
    const diagnostic = diagnoseTabularParseFailure(rawLines, startOffset);
    return {
      ok: false,
      error: diagnostic,
    };
  }

  const headers = extractHeadersBefore(
    rawLines,
    bestRun.startLine,
    bestRun.delimiter,
    bestRun.colCount
  );

  // Count non-empty skipped header & footer lines for crisp status feedback
  let skippedHeaderLines = 0;
  for (let i = 0; i < bestRun.startLine; i++) {
    if (rawLines[i].trim().length > 0) skippedHeaderLines++;
  }
  let skippedFooterLines = 0;
  for (let i = bestRun.endLine + 1; i < rawLines.length; i++) {
    if (rawLines[i].trim().length > 0) skippedFooterLines++;
  }

  const delimiterLabel = bestRun.decimalComma
    ? `${DELIMITER_LABELS[bestRun.delimiter]} · EU Decimal`
    : DELIMITER_LABELS[bestRun.delimiter];

  return {
    ok: true,
    table: {
      headers,
      rows: bestRun.rows,
      delimiterLabel,
      skippedHeaderLines,
      columnCount: bestRun.colCount,
      delimiter: bestRun.delimiter,
      decimalComma: bestRun.decimalComma,
      autoSkipRows: bestRun.startLine,
      skippedFooterLines,
      rawLineCount: rawLines.length,
    },
  };
}

export function extractSmartXYColumns(
  table: ParsedTable,
  xColIndex: number,
  yColIndex: number
): Point2D[] {
  const points: Point2D[] = [];
  for (let i = 0; i < table.rows.length; i++) {
    const row = table.rows[i];
    const x = row[xColIndex];
    const y = row[yColIndex];
    if (Number.isFinite(x) && Number.isFinite(y)) {
      points.push({ x, y });
    }
  }
  return points;
}

const X_PATTERNS: Record<CharacterizationModuleHint, RegExp[]> = {
  xrd: [/2\s*theta|2θ|twotheta|angle|deg/i, /theta|pos/i],
  raman: [/raman|shift|wavenumber|cm-?1|cm\^-?1/i, /freq|wave/i],
  ftir: [/wavenumber|cm-?1|cm\^-?1|freq|ir/i, /wave/i],
  tauc: [/wavelength|lambda|nm\b|energy|ev\b|hv/i],
  bet: [/p\s*\/\s*p0|p\/po|rel.*pres|relative/i, /pres/i],
};

const Y_PATTERNS: Record<CharacterizationModuleHint, RegExp[]> = {
  xrd: [/intens|counts|cps|obs|i_?obs|y_?obs|signal/i],
  raman: [/intens|counts|cps|signal|raman.*int/i],
  ftir: [/trans|abs|%t|%r|reflect|intens|signal/i],
  tauc: [/abs|reflect|%r|trans|%t|k\/s|kubelka|intens/i],
  bet: [/vol|quant|ads|stp|cm3|mmol|uptake/i],
};

export function guessXYColumns(
  headers: string[],
  moduleHint?: CharacterizationModuleHint
): { xCol: number; yCol: number } {
  const n = headers.length;
  if (n < 2) return { xCol: 0, yCol: 0 };
  if (!moduleHint) return { xCol: 0, yCol: 1 };

  let xCol = -1;
  for (const rx of X_PATTERNS[moduleHint]) {
    const idx = headers.findIndex((h) => rx.test(h));
    if (idx !== -1) {
      xCol = idx;
      break;
    }
  }
  if (xCol === -1) xCol = 0;

  let yCol = -1;
  for (const rx of Y_PATTERNS[moduleHint]) {
    const idx = headers.findIndex((h, i) => i !== xCol && rx.test(h));
    if (idx !== -1) {
      yCol = idx;
      break;
    }
  }
  if (yCol === -1) {
    yCol = xCol === 0 ? 1 : 0;
  }

  return { xCol, yCol };
}
