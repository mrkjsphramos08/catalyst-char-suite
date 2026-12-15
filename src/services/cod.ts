export interface CodSearchParams {
  elements?: string;
  exactElements?: boolean;
  text?: string;
  codId?: string;
  limit?: number;
  proxyPrefix?: string;
}

export interface CodSearchEntry {
  codId: string;
  formula: string;
  sg: string;
  mineral: string;
  chemname: string;
  title: string;
  a?: string;
  b?: string;
  c?: string;
}

export interface CodFetchError extends Error {
  isCorsOrNetwork?: boolean;
  isTimeout?: boolean;
  directUrl?: string;
}

const COD_BASE = 'https://www.crystallography.net/cod';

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
    qs.set('nel', String(elements.length));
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

async function fetchWithTimeout(
  requestUrl: string,
  directUrl: string,
  timeoutMs = 12000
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
      const err: CodFetchError = new Error(
        `COD returned HTTP ${response.status} (${response.statusText || 'Request failed'}).`
      );
      err.directUrl = directUrl;
      throw err;
    }
    return response;
  } catch (rawErr) {
    const err = rawErr as Error & { name?: string };
    if (err?.name === 'AbortError') {
      const timeoutErr: CodFetchError = new Error(
        'Request to Crystallography Open Database timed out after 12 seconds.'
      );
      timeoutErr.isTimeout = true;
      timeoutErr.isCorsOrNetwork = true;
      timeoutErr.directUrl = directUrl;
      throw timeoutErr;
    }
    // TypeError from fetch in browsers typically indicates CORS or blocked network access
    if (err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(err?.message ?? '')) {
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

export async function searchCod(params: CodSearchParams): Promise<CodSearchEntry[]> {
  const hasQuery =
    parseElementList(params.elements).length > 0 ||
    Boolean(params.text?.trim()) ||
    Boolean(params.codId?.trim());

  if (!hasQuery) {
    throw new Error('Enter at least one element, mineral/chemical name, or COD ID.');
  }

  const directUrl = buildCodSearchUrl(params);
  const requestUrl = buildCodSearchRequestUrl(params);
  const res = await fetchWithTimeout(requestUrl, directUrl, 12000);
  const text = await res.text();

  if (!text.trim()) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('COD returned a non-JSON response. Check your search terms or proxy URL.');
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  const limit = Math.max(1, Math.min(100, params.limit ?? 15));
  const out: CodSearchEntry[] = [];

  for (let i = 0; i < parsed.length && out.length < limit; i++) {
    const item = parsed[i] as Record<string, unknown>;
    const codId = String(item.file ?? item.codid ?? '').trim();
    if (!codId) continue;

    out.push({
      codId,
      formula: cleanFormula(item.formula ?? item.calcformula),
      sg: String(item.sg ?? item.sgHall ?? '—').trim() || '—',
      mineral: String(item.mineral ?? '').trim(),
      chemname: String(item.chemname ?? item.commonname ?? '').trim(),
      title: String(item.title ?? '').trim(),
      a: item.a != null ? String(item.a) : undefined,
      b: item.b != null ? String(item.b) : undefined,
      c: item.c != null ? String(item.c) : undefined,
    });
  }

  return out;
}

export async function fetchCodCif(codId: string, proxyPrefix?: string): Promise<string> {
  const cleanId = codId.trim().replace(/[^0-9]/g, '');
  if (!cleanId) {
    throw new Error('Invalid COD ID.');
  }
  const directUrl = buildCodCifUrl(cleanId);
  const requestUrl = buildCodCifRequestUrl(cleanId, proxyPrefix);
  const res = await fetchWithTimeout(requestUrl, directUrl, 12000);
  const cifText = await res.text();
  if (!cifText.trim() || !/_cell_length_a/i.test(cifText)) {
    throw new Error(`Downloaded data for COD ${cleanId} does not appear to be a valid CIF file.`);
  }
  return cifText;
}
