import type { Point2D } from './regression';

export interface ParsedTable {
  headers: string[];
  rows: number[][];
  delimiterLabel: string;
  skippedHeaderLines: number;
  columnCount: number;
}

export type ParseResult =
  | { ok: true; table: ParsedTable }
  | { ok: false; error: string };

const NUMBER_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function splitLine(line: string, delimiter: 'tab' | 'semicolon' | 'comma' | 'whitespace'): string[] {
  const trimmed = line.trim();
  if (!trimmed) return [];
  if (delimiter === 'tab') {
    return trimmed.split('\t').map((s) => s.trim()).filter((s) => s.length > 0);
  }
  if (delimiter === 'semicolon') {
    return trimmed.split(';').map((s) => s.trim()).filter((s) => s.length > 0);
  }
  if (delimiter === 'comma') {
    return trimmed.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  }
  return trimmed.split(/\s+/).filter((s) => s.length > 0);
}

function parseNumericTokens(tokens: string[]): number[] | null {
  if (tokens.length < 2) return null;
  const nums: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const clean = tokens[i].replace(/^["']|["']$/g, '');
    if (!NUMBER_PATTERN.test(clean)) return null;
    const v = Number(clean);
    if (!Number.isFinite(v)) return null;
    nums.push(v);
  }
  return nums;
}

function detectDelimiter(lines: string[]): 'tab' | 'semicolon' | 'comma' | 'whitespace' {
  const candidates: Array<'tab' | 'semicolon' | 'comma' | 'whitespace'> = [
    'tab',
    'semicolon',
    'comma',
    'whitespace',
  ];

  // Inspect up to 80 non-empty lines to find which delimiter yields the highest number of valid multi-column numeric rows
  const sample = lines.slice(0, 80);
  let best: 'tab' | 'semicolon' | 'comma' | 'whitespace' = 'whitespace';
  let bestScore = -1;

  for (const cand of candidates) {
    let validRows = 0;
    let totalCols = 0;
    for (const line of sample) {
      if (line.startsWith('#') || line.startsWith('//')) continue;
      const tokens = splitLine(line, cand);
      const parsed = parseNumericTokens(tokens);
      if (parsed && parsed.length >= 2) {
        validRows++;
        totalCols += parsed.length;
      }
    }
    const score = validRows * 100 + totalCols;
    if (score > bestScore && validRows > 0) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

const DELIMITER_LABELS: Record<'tab' | 'semicolon' | 'comma' | 'whitespace', string> = {
  tab: 'Tab (TSV)',
  semicolon: 'Semicolon',
  comma: 'Comma (CSV)',
  whitespace: 'Whitespace (XY/TXT)',
};

export function parseTabularData(rawText: string): ParseResult {
  if (!rawText || !rawText.trim()) {
    return { ok: false, error: 'File is empty. Upload a .csv, .tsv, .xy, or .txt file containing numeric columns.' };
  }

  const cleanedText = rawText.replace(/^\uFEFF/, '');
  const allLines = cleanedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (allLines.length === 0) {
    return { ok: false, error: 'No non-empty lines found in file.' };
  }

  const delimiter = detectDelimiter(allLines);
  const rows: number[][] = [];
  let firstDataIdx = -1;
  let lastHeaderLine: string | null = null;
  let expectedCols = 0;

  for (let i = 0; i < allLines.length; i++) {
    const line = allLines[i];
    if (line.startsWith('#') || line.startsWith('//') || line.startsWith('%')) {
      if (firstDataIdx === -1) {
        lastHeaderLine = line.replace(/^[#/%]+\s*/, '');
      }
      continue;
    }

    const tokens = splitLine(line, delimiter);
    const parsed = parseNumericTokens(tokens);

    if (parsed && parsed.length >= 2) {
      if (firstDataIdx === -1) {
        firstDataIdx = i;
        expectedCols = parsed.length;
      }
      if (parsed.length >= 2) {
        if (parsed.length === expectedCols) {
          rows.push(parsed);
        } else if (parsed.length > expectedCols) {
          rows.push(parsed.slice(0, expectedCols));
        }
      }
    } else if (firstDataIdx === -1) {
      lastHeaderLine = line;
    }
  }

  if (rows.length < 3 || expectedCols < 2) {
    return {
      ok: false,
      error:
        'Could not detect at least 2 numeric columns and 3 data rows. Ensure the file uses comma, tab, semicolon, or whitespace separation.',
    };
  }

  let headers: string[] = [];
  if (lastHeaderLine) {
    const headerTokens = splitLine(lastHeaderLine, delimiter).map((t) =>
      t.replace(/^["']|["']$/g, '').trim()
    );
    if (headerTokens.length === expectedCols) {
      headers = headerTokens;
    }
  }
  if (headers.length !== expectedCols) {
    headers = Array.from({ length: expectedCols }, (_, idx) => `Column ${idx + 1}`);
  }

  return {
    ok: true,
    table: {
      headers,
      rows,
      delimiterLabel: DELIMITER_LABELS[delimiter],
      skippedHeaderLines: firstDataIdx,
      columnCount: expectedCols,
    },
  };
}

export function extractXYColumns(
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
