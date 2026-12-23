export interface CodSearchParams {
  elements?: string;
  exactElements?: boolean;
  formula?: string;
  sg?: string;
  text?: string;
  codId?: string;
  limit?: number;
  proxyPrefix?: string;
  bypassCache?: boolean;
}

export interface CodSearchEntry {
  codId: string;
  formula: string;
  sg: string;
  mineral: string;
  chemname: string;
  commonname: string;
  title: string;
  a?: number;
  b?: number;
  c?: number;
  vol?: number;
  year?: number;
  rObs?: number;
  rAll?: number;
}

export type CodSortBy = 'quality' | 'year' | 'volume';

export interface CodFetchError extends Error {
  isCorsOrNetwork?: boolean;
  isTimeout?: boolean;
  directUrl?: string;
}

const COD_BASE = 'https://www.crystallography.net/cod';
const DEFAULT_FETCH_POOL = 50;

// In-memory caches for instant re-queries and re-loads
const codSearchCache = new Map<string, CodSearchEntry[]>();
const codCifCache = new Map<string, string>();

export function clearCodCache(): void {
  codSearchCache.clear();
  codCifCache.clear();
}

export function getCodCacheStats(): { searches: number; cifs: number } {
  return { searches: codSearchCache.size, cifs: codCifCache.size };
}

export function normalizeElementToken(raw: string): string | null {
  const cleaned = raw.trim().replace(/[^a-zA-Z]/g, '');
  if (!cleaned || cleaned.length > 2) return null;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

export function parseElementList(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  const parts = raw.split(/[\s,;]+/).filter(Boolean);
  const unique: string[] = [];
  for (const p of parts) {
    const el = normalizeElementToken(p);
    if (el && !unique.includes(el)) {
      unique.push(el);
    }
  }
  return unique;
}

function formatStoichCount(count: number): string {
  if (Math.abs(count - 1) < 1e-9) return '';
  if (Math.abs(count - Math.round(count)) < 1e-6) {
    return String(Math.round(count));
  }
  return Number(count.toFixed(3)).toString();
}

/**
 * Parses a chemical formula (e.g. "LiCoO2", "Co3O4", "Ca(OH)2", "Co Li O2")
 * and formats it into COD Hill / spaced notation (e.g. "Co Li O2", "Co3 O4", "Ca H2 O2").
 * Hill order: if C is present -> C, then H, then remaining elements alphabetically;
 * if C is absent -> all elements strictly alphabetically.
 */
export function formatCodFormulaHill(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Remove whitespace and outer dashes so both "LiCoO2" and "Li Co O2" parse uniformly
  const compact = trimmed.replace(/^[-–—\s]+|[-–—\s]+$/g, '').replace(/\s+/g, '');
  if (!compact) return '';

  const stack: Array<Map<string, number>> = [new Map()];
  let i = 0;
  let valid = true;

  const readNumber = (): number => {
    const start = i;
    let sawDot = false;
    while (i < compact.length) {
      const ch = compact[i];
      if (ch >= '0' && ch <= '9') {
        i++;
      } else if (ch === '.' && !sawDot) {
        sawDot = true;
        i++;
      } else {
        break;
      }
    }
    if (i === start) return 1;
    const val = Number(compact.slice(start, i));
    return Number.isFinite(val) && val > 0 ? val : 1;
  };

  while (i < compact.length) {
    const ch = compact[i];
    if (ch === '(' || ch === '[') {
      stack.push(new Map());
      i++;
    } else if (ch === ')' || ch === ']') {
      if (stack.length <= 1) {
        valid = false;
        break;
      }
      i++;
      const mult = readNumber();
      const top = stack.pop()!;
      const parent = stack[stack.length - 1];
      for (const [el, cnt] of top.entries()) {
        parent.set(el, (parent.get(el) ?? 0) + cnt * mult);
      }
    } else if (ch >= 'A' && ch <= 'Z') {
      let el = ch;
      i++;
      if (i < compact.length && compact[i] >= 'a' && compact[i] <= 'z') {
        el += compact[i];
        i++;
      }
      const cnt = readNumber();
      const current = stack[stack.length - 1];
      current.set(el, (current.get(el) ?? 0) + cnt);
    } else if (ch === '·' || ch === '*') {
      // Skip hydration dot separators
      i++;
    } else {
      valid = false;
      break;
    }
  }

  if (!valid || stack.length !== 1 || stack[0].size === 0) {
    return trimmed.replace(/\s+/g, ' ');
  }

  const counts = stack[0];
  const elements = Array.from(counts.keys());
  const hasCarbon = counts.has('C');

  elements.sort((a, b) => {
    if (hasCarbon) {
      if (a === 'C') return -1;
      if (b === 'C') return 1;
      if (a === 'H') return -1;
      if (b === 'H') return 1;
    }
    return a.localeCompare(b);
  });

  return elements
    .map((el) => `${el}${formatStoichCount(counts.get(el) ?? 1)}`)
    .join(' ');
}

export function applyProxyPrefix(targetUrl: string, proxyPrefix?: string): string {
  const trimmed = proxyPrefix?.trim();
  if (!trimmed) return targetUrl;

  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('Proxy prefix must start with http:// or https://');
  }

  if (trimmed.endsWith('=') || trimmed.endsWith('?')) {
    return `${trimmed}${encodeURIComponent(targetUrl)}`;
  }
  if (trimmed.endsWith('/')) {
    return `${trimmed}${targetUrl}`;
  }
  return `${trimmed}/${targetUrl}`;
}

function buildCodSearchQuery(params: CodSearchParams): URLSearchParams {
  const qs = new URLSearchParams();
  qs.set('format', 'json');

  const trimmedId = params.codId?.trim().replace(/[^0-9]/g, '');
  if (trimmedId) {
    qs.set('id', trimmedId);
  }

  const elements = parseElementList(params.elements);
  elements.slice(0, 8).forEach((el, idx) => {
    qs.set(`el${idx + 1}`, el);
  });

  if (params.exactElements && elements.length > 0) {
    qs.set('strictmin', String(elements.length));
    qs.set('strictmax', String(elements.length));
  }

  const formattedFormula = formatCodFormulaHill(params.formula);
  if (formattedFormula) {
    qs.set('formula', formattedFormula);
  }

  const sg = params.sg?.trim();
  if (sg) {
    qs.set('sg', sg);
  }

  const text = params.text?.trim();
  if (text) {
    qs.set('text', text);
  }

  return qs;
}

export function buildCodSearchUrl(params: CodSearchParams): string {
  const qs = buildCodSearchQuery(params);
  return `${COD_BASE}/result?${qs.toString()}`;
}

export function buildCodSearchRequestUrl(params: CodSearchParams): string {
  if (params.proxyPrefix?.trim()) {
    return applyProxyPrefix(buildCodSearchUrl(params), params.proxyPrefix);
  }
  const qs = buildCodSearchQuery(params);
  return `/api/cod?${qs.toString()}`;
}

export function buildCodCifUrl(codId: string): string {
  const cleanId = codId.trim().replace(/[^0-9]/g, '');
  return `${COD_BASE}/${encodeURIComponent(cleanId)}.cif`;
}

export function buildCodCifRequestUrl(codId: string, proxyPrefix?: string): string {
  const cleanId = codId.trim().replace(/[^0-9]/g, '');
  if (proxyPrefix?.trim()) {
    return applyProxyPrefix(buildCodCifUrl(cleanId), proxyPrefix);
  }
  return `/api/cod?cif=${encodeURIComponent(cleanId)}`;
}

export function buildCodEntryUrl(codId: string): string {
  const cleanId = codId.trim().replace(/[^0-9]/g, '');
  return `${COD_BASE}/${encodeURIComponent(cleanId)}.html`;
}

function parseOptionalNumber(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : undefined;
  }
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().replace(/\([^)]*\)/g, '');
  if (!cleaned || cleaned === '?' || cleaned === '.') return undefined;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function getEffectiveRFactor(entry: CodSearchEntry): number | undefined {
  if (entry.rObs !== undefined && Number.isFinite(entry.rObs) && entry.rObs >= 0) {
    return entry.rObs;
  }
  if (entry.rAll !== undefined && Number.isFinite(entry.rAll) && entry.rAll >= 0) {
    return entry.rAll;
  }
  return undefined;
}

export function normalizeFormulaKey(formula: string): string {
  const hill = formatCodFormulaHill(formula);
  return (hill || formula).replace(/\s+/g, '').toLowerCase();
}

export function normalizeSpaceGroupKey(sg: string): string {
  return sg
    .replace(/:[hr12]\b/gi, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function hasReadableName(entry: CodSearchEntry): boolean {
  return Boolean(entry.mineral.trim() || entry.commonname.trim() || entry.chemname.trim());
}

/**
 * Quality comparator for COD entries:
 * 1. Lowest numeric Robs / Rall
 * 2. Presence of a mineral / common / chemical name
 * 3. Most recent publication year
 * 4. Deterministic COD ID fallback
 */
export function compareCodQuality(a: CodSearchEntry, b: CodSearchEntry): number {
  const rA = getEffectiveRFactor(a);
  const rB = getEffectiveRFactor(b);
  if (rA !== undefined && rB !== undefined) {
    if (Math.abs(rA - rB) > 1e-6) return rA - rB;
  } else if (rA !== undefined) {
    return -1;
  } else if (rB !== undefined) {
    return 1;
  }

  const namedA = hasReadableName(a) ? 1 : 0;
  const namedB = hasReadableName(b) ? 1 : 0;
  if (namedA !== namedB) return namedB - namedA;

  const yA = a.year ?? -Infinity;
  const yB = b.year ?? -Infinity;
  if (yA !== yB) return yB - yA;

  return a.codId.localeCompare(b.codId);
}

/**
 * Groups results by normalized (formula + space group) and keeps only the single
 * highest-quality entry per unique polymorph.
 */
export function deduplicateCodPolymorphs(entries: CodSearchEntry[]): CodSearchEntry[] {
  const bestByPolymorph = new Map<string, CodSearchEntry>();
  for (const entry of entries) {
    const key = `${normalizeFormulaKey(entry.formula)}||${normalizeSpaceGroupKey(entry.sg)}`;
    const existing = bestByPolymorph.get(key);
    if (!existing || compareCodQuality(entry, existing) < 0) {
      bestByPolymorph.set(key, entry);
    }
  }
  return Array.from(bestByPolymorph.values());
}

export function sortCodEntries(entries: CodSearchEntry[], sortBy: CodSortBy): CodSearchEntry[] {
  const copy = [...entries];
  copy.sort((a, b) => {
    if (sortBy === 'year') {
      const yA = a.year ?? -Infinity;
      const yB = b.year ?? -Infinity;
      if (yA !== yB) return yB - yA;
      return compareCodQuality(a, b);
    }
    if (sortBy === 'volume') {
      const vA = a.vol !== undefined && a.vol > 0 ? a.vol : Infinity;
      const vB = b.vol !== undefined && b.vol > 0 ? b.vol : Infinity;
      if (Math.abs(vA - vB) > 1e-6) return vA - vB;
      return compareCodQuality(a, b);
    }
    return compareCodQuality(a, b);
  });
  return copy;
}

export function filterCodEntries(entries: CodSearchEntry[], filterText: string): CodSearchEntry[] {
  const q = filterText.trim().toLowerCase();
  if (!q) return entries;
  const qCompact = q.replace(/\s+/g, '');

  return entries.filter((entry) => {
    const sgLower = entry.sg.toLowerCase();
    const sgCompact = sgLower.replace(/\s+/g, '');
    const formulaLower = entry.formula.toLowerCase();
    const formulaCompact = formulaLower.replace(/\s+/g, '');

    return (
      entry.codId.toLowerCase().includes(q) ||
      sgLower.includes(q) ||
      sgCompact.includes(qCompact) ||
      formulaLower.includes(q) ||
      formulaCompact.includes(qCompact) ||
      entry.mineral.toLowerCase().includes(q) ||
      entry.commonname.toLowerCase().includes(q) ||
      entry.chemname.toLowerCase().includes(q) ||
      entry.title.toLowerCase().includes(q)
    );
  });
}

export function processCodResults(
  entries: CodSearchEntry[],
  options: {
    uniquePolymorphs: boolean;
    sortBy: CodSortBy;
    filterText: string;
  }
): CodSearchEntry[] {
  const base = options.uniquePolymorphs ? deduplicateCodPolymorphs(entries) : entries;
  const filtered = filterCodEntries(base, options.filterText);
  return sortCodEntries(filtered, options.sortBy);
}

/**
 * Infers a lattice refinement crystal system from a Hermann-Mauguin space group string.
 */
export function inferCrystalSystemFromSpaceGroup(
  sg?: string
): 'cubic' | 'tetragonal' | 'hexagonal' | 'orthorhombic' | null {
  if (!sg) return null;
  const compact = sg.trim().replace(/\s+/g, '');
  if (!compact || compact === '—') return null;

  // Cubic: second symbol contains 3 or -3 (e.g. Fm-3m, Fd-3m, Pm-3m, I23, Pa-3)
  if (/^[PFIAC][^3]*-?3/i.test(compact) && !/^R/i.test(compact)) {
    return 'cubic';
  }
  // Trigonal / Hexagonal: R..., P3..., P-3..., P6..., P-6...
  if (/^(R|P-?[36]|H)/i.test(compact)) {
    return 'hexagonal';
  }
  // Tetragonal: P4..., P-4..., I4..., I-4...
  if (/^[PI]-?4/i.test(compact)) {
    return 'tetragonal';
  }
  // Orthorhombic: three 2/m/a/b/c/n/d symbols (e.g. Pnma, Pbnm, Cmcm, P212121, Immm)
  if (/^[PFCIA][2mabcden]{2,}/i.test(compact)) {
    return 'orthorhombic';
  }
  return null;
}

async function fetchWithTimeout(
  requestUrl: string,
  directUrl: string,
  timeoutMs = 24000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(requestUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json, text/plain, */*',
      },
    });
    if (!response.ok) {
      let serverMessage = '';
      try {
        const text = await response.text();
        const parsed = JSON.parse(text) as { error?: unknown };
        if (typeof parsed?.error === 'string' && parsed.error.trim()) {
          serverMessage = parsed.error.trim();
        }
      } catch {
        // Fallback to HTTP status text below
      }
      const err: CodFetchError = new Error(
        serverMessage ||
          `COD returned HTTP ${response.status} (${response.statusText || 'Request failed'}).`
      );
      if (response.status === 504) {
        err.isTimeout = true;
      }
      err.directUrl = directUrl;
      throw err;
    }
    return response;
  } catch (rawErr) {
    const err = rawErr as Error & { name?: string };
    if (err?.name === 'AbortError') {
      const timeoutErr: CodFetchError = new Error(
        'COD upstream timed out — try adding a formula, space group, or narrower element filter.'
      );
      timeoutErr.isTimeout = true;
      timeoutErr.isCorsOrNetwork = true;
      timeoutErr.directUrl = directUrl;
      throw timeoutErr;
    }
    // TypeError from fetch in browsers typically indicates CORS or blocked network access
    if (
      err instanceof TypeError ||
      /failed to fetch|networkerror|load failed/i.test(err?.message ?? '')
    ) {
      const corsErr: CodFetchError = new Error(
        'Access to Crystallography Open Database was blocked (CORS or network restriction).'
      );
      corsErr.isCorsOrNetwork = true;
      corsErr.directUrl = directUrl;
      throw corsErr;
    }
    throw rawErr;
  } finally {
    clearTimeout(timer);
  }
}

function cleanFormula(raw?: unknown): string {
  if (typeof raw !== 'string') return 'Unknown';
  return raw.replace(/^-?\s*|\s*-?$/g, '').trim() || 'Unknown';
}

const VALID_ELEMENT_SYMBOLS = new Set([
  'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne',
  'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar', 'K', 'Ca',
  'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn',
  'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr', 'Rb', 'Sr', 'Y', 'Zr',
  'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn',
  'Sb', 'Te', 'I', 'Xe', 'Cs', 'Ba', 'La', 'Ce', 'Pr', 'Nd',
  'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb',
  'Lu', 'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg',
  'Tl', 'Pb', 'Bi', 'Po', 'At', 'Rn', 'Fr', 'Ra', 'Ac', 'Th',
  'Pa', 'U', 'Np', 'Pu', 'Am', 'Cm', 'Bk', 'Cf', 'Es', 'Fm',
  'Md', 'No', 'Lr', 'Rf', 'Db', 'Sg', 'Bh', 'Hs', 'Mt', 'Ds',
  'Rg', 'Cn', 'Nh', 'Fl', 'Mc', 'Lv', 'Ts', 'Og',
]);

function normalizeElementSymbol(raw: string): string | null {
  const cleaned = String(raw || '').trim().replace(/[^a-zA-Z]/g, '');
  if (!cleaned || cleaned.length > 2) return null;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

function parseChemnameFormulaToken(
  rawToken: string
): { symbols: string[]; isStrongFormula: boolean } | null {
  if (!rawToken) return null;
  const cleaned = rawToken
    .replace(/^[αβγδεηθκλμοπρστω]-/i, '')
    .replace(/[()[\]{}·•*,;:]/g, '')
    .replace(/[+-](?:[xyzδ]|delta)$/i, '')
    .replace(/[+-]$/, '');
  if (!cleaned) return null;

  const symbols: string[] = [];
  let hasDigit = false;
  let i = 0;
  const n = cleaned.length;

  while (i < n) {
    const ch = cleaned[i];
    if (ch < 'A' || ch > 'Z') return null;

    let sym = ch;
    let next = i + 1;
    if (next < n && cleaned[next] >= 'a' && cleaned[next] <= 'z') {
      const twoChar = ch + cleaned[next];
      if (VALID_ELEMENT_SYMBOLS.has(twoChar)) {
        sym = twoChar;
        next += 1;
      } else {
        return null;
      }
    } else if (!VALID_ELEMENT_SYMBOLS.has(sym)) {
      return null;
    }

    symbols.push(sym);
    i = next;

    const numStart = i;
    while (i < n && ((cleaned[i] >= '0' && cleaned[i] <= '9') || cleaned[i] === '.')) {
      i += 1;
    }
    if (i > numStart) {
      hasDigit = true;
      if (
        i + 1 < n &&
        (cleaned[i] === '-' || cleaned[i] === '+') &&
        /[xyzδ]/i.test(cleaned[i + 1])
      ) {
        i += 2;
      }
    }
  }

  if (symbols.length === 0) return null;
  return {
    symbols,
    isStrongFormula: hasDigit || symbols.length >= 2,
  };
}

/**
 * Defensive exact-element guard on COD `chemname` metadata.
 * Rejects formula-like `chemname` entries containing valid periodic-table elements
 * outside `allowedElements` while preserving ordinary English chemical/mineral names.
 */
export function hasForeignElementsInChemname(
  chemname: string,
  allowedElements: string[]
): boolean {
  if (typeof chemname !== 'string' || !chemname.trim()) return false;
  if (!Array.isArray(allowedElements) || allowedElements.length === 0) return false;

  const allowedSet = new Set(
    allowedElements.map(normalizeElementSymbol).filter((el): el is string => Boolean(el))
  );
  if (allowedSet.size === 0) return false;

  const sanitized = chemname
    .replace(/\(\s*(?:0|[IVX]+)(?:\s*[,/-]\s*(?:0|[IVX]+))*\s*\)/g, ' ')
    .trim();
  if (!sanitized) return false;

  const rawTokens = sanitized.split(/\s+/).filter(Boolean);
  const parsedTokens = rawTokens.map(parseChemnameFormulaToken);

  for (const parsed of parsedTokens) {
    if (!parsed || !parsed.isStrongFormula) continue;
    for (const sym of parsed.symbols) {
      if (!allowedSet.has(sym)) return true;
    }
  }

  let runStart = -1;
  for (let i = 0; i <= parsedTokens.length; i++) {
    const parsed = i < parsedTokens.length ? parsedTokens[i] : null;
    if (parsed) {
      if (runStart === -1) runStart = i;
    } else if (runStart !== -1) {
      if (i - runStart >= 2) {
        for (let j = runStart; j < i; j++) {
          for (const sym of parsedTokens[j]!.symbols) {
            if (!allowedSet.has(sym)) return true;
          }
        }
      }
      runStart = -1;
    }
  }

  return false;
}

export async function searchCod(params: CodSearchParams): Promise<CodSearchEntry[]> {
  const hasQuery =
    parseElementList(params.elements).length > 0 ||
    Boolean(params.formula?.trim()) ||
    Boolean(params.sg?.trim()) ||
    Boolean(params.text?.trim()) ||
    Boolean(params.codId?.trim());

  if (!hasQuery) {
    throw new Error(
      'Enter at least one element, chemical formula, space group, mineral name, or COD ID.'
    );
  }

  const limit = Math.max(1, Math.min(200, params.limit ?? DEFAULT_FETCH_POOL));
  const directUrl = buildCodSearchUrl(params);
  const requestUrl = buildCodSearchRequestUrl(params);
  const cacheKey = `${requestUrl}::limit=${limit}`;

  const cached = !params.bypassCache ? codSearchCache.get(cacheKey) : undefined;
  if (cached) {
    return [...cached];
  }

  const res = await fetchWithTimeout(requestUrl, directUrl, 24000);
  const text = await res.text();

  if (!text.trim()) {
    codSearchCache.set(cacheKey, []);
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('COD returned a non-JSON response. Check your search terms or proxy URL.');
  }

  if (!Array.isArray(parsed)) {
    codSearchCache.set(cacheKey, []);
    return [];
  }

  const reqElements = parseElementList(params.elements);
  const enforceExact = Boolean(params.exactElements && reqElements.length > 0);
  const reqElementSet = new Set(reqElements);
  const out: CodSearchEntry[] = [];

  for (let i = 0; i < parsed.length && out.length < limit; i++) {
    const item = parsed[i] as Record<string, unknown>;
    const codId = String(item.file ?? item.codid ?? '').trim();
    if (!codId) continue;

    const formula = cleanFormula(item.formula ?? item.calcformula);
    const chemname = String(item.chemname ?? '').trim();
    if (enforceExact) {
      const rowEls = Array.from(new Set(formula.match(/[A-Z][a-z]?/g) ?? []));
      if (
        rowEls.length !== reqElementSet.size ||
        rowEls.some((el) => !reqElementSet.has(el))
      ) {
        continue;
      }
      if (hasForeignElementsInChemname(chemname, reqElements)) {
        continue;
      }
    }

    out.push({
      codId,
      formula,
      sg: String(item.sg ?? item.sgHall ?? '—').trim() || '—',
      mineral: String(item.mineral ?? '').trim(),
      chemname,
      commonname: String(item.commonname ?? '').trim(),
      title: String(item.title ?? '').trim(),
      a: parseOptionalNumber(item.a),
      b: parseOptionalNumber(item.b),
      c: parseOptionalNumber(item.c),
      vol: parseOptionalNumber(item.vol),
      year: parseOptionalNumber(item.year),
      rObs: parseOptionalNumber(item.Robs ?? item.robs),
      rAll: parseOptionalNumber(item.Rall ?? item.rall),
    });
  }

  codSearchCache.set(cacheKey, out);
  return [...out];
}

export async function fetchCodCif(codId: string, proxyPrefix?: string): Promise<string> {
  const cleanId = codId.trim().replace(/[^0-9]/g, '');
  if (!cleanId) {
    throw new Error('Invalid COD ID.');
  }
  const directUrl = buildCodCifUrl(cleanId);
  const requestUrl = buildCodCifRequestUrl(cleanId, proxyPrefix);

  const cached = codCifCache.get(requestUrl);
  if (cached) {
    return cached;
  }

  const res = await fetchWithTimeout(requestUrl, directUrl, 24000);
  const cifText = await res.text();
  if (!cifText.trim() || !/_cell_length_a/i.test(cifText)) {
    throw new Error(`Downloaded data for COD ${cleanId} does not appear to be a valid CIF file.`);
  }
  codCifCache.set(requestUrl, cifText);
  return cifText;
}
