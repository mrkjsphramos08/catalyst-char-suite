import { parseJcampDx, type JcampSpectrum } from '../math/jcamp';

export interface NistIrSearchResult {
  nistId: string;
  name: string;
  formula: string;
  cas: string;
  indices: number[];
}

const searchCache = new Map<string, NistIrSearchResult[]>();
const jcampCache = new Map<string, JcampSpectrum>();

const REQUEST_TIMEOUT_MS = 15000;

export function clearNistCache(): void {
  searchCache.clear();
  jcampCache.clear();
}

export function buildNistWebBookSearchUrl(query?: string): string {
  const trimmed = (query ?? '').trim();
  if (!trimmed) {
    return 'https://webbook.nist.gov/chemistry/name-ser/';
  }
  const isCas = /^\d{2,7}-\d{2}-\d$/.test(trimmed) || /^C\d+$/i.test(trimmed);
  if (isCas) {
    return `https://webbook.nist.gov/cgi/cbook.cgi?ID=C${trimmed.replace(/[^0-9]/g, '')}&Units=SI&Mask=80`;
  }
  return `https://webbook.nist.gov/cgi/cbook.cgi?Name=${encodeURIComponent(trimmed)}&Units=SI&cIR=on`;
}

async function fetchWithTimeout(url: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('NIST WebBook request timed out after 15 seconds.');
    }
    throw new Error('Could not reach the NIST WebBook proxy endpoint.');
  } finally {
    clearTimeout(timer);
  }
}

export async function searchNistIr(query: string): Promise<NistIrSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const cacheKey = trimmed.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const url = `/api/nist?q=${encodeURIComponent(trimmed)}`;
  const res = await fetchWithTimeout(url);

  const contentType = res.headers.get('content-type') || '';
  const bodyText = await res.text();

  if (!contentType.includes('application/json') && /^\s*</.test(bodyText)) {
    throw new Error(
      'The /api/nist serverless proxy is not active in this local preview. Open NIST WebBook directly or drop a local .jdx file above.'
    );
  }

  let payload: { results?: NistIrSearchResult[]; error?: string };
  try {
    payload = JSON.parse(bodyText) as { results?: NistIrSearchResult[]; error?: string };
  } catch {
    throw new Error(`NIST search returned an unexpected response (HTTP ${res.status}).`);
  }

  if (!res.ok) {
    throw new Error(payload.error || `NIST search failed (HTTP ${res.status}).`);
  }

  const results = Array.isArray(payload.results)
    ? payload.results.map((item) => ({
        nistId: String(item.nistId || '').toUpperCase(),
        name: String(item.name || item.nistId || 'Unknown Compound'),
        formula: String(item.formula || ''),
        cas: String(item.cas || ''),
        indices:
          Array.isArray(item.indices) && item.indices.length > 0
            ? item.indices.map(Number).filter(Number.isFinite)
            : [0],
      }))
    : [];

  searchCache.set(cacheKey, results);
  return results;
}

export async function fetchNistJcamp(nistId: string, index = 0): Promise<JcampSpectrum> {
  const cleanId = nistId.trim().toUpperCase();
  if (!cleanId) {
    throw new Error('Invalid NIST compound identifier.');
  }

  const cacheKey = `${cleanId}::${index}`;
  const cached = jcampCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const url = `/api/nist?jcamp=${encodeURIComponent(cleanId)}&index=${encodeURIComponent(String(index))}`;
  const res = await fetchWithTimeout(url);
  const bodyText = await res.text();

  if (!res.ok) {
    let message = `No downloadable IR JCAMP-DX spectrum found for NIST ${cleanId}.`;
    try {
      const parsedErr = JSON.parse(bodyText) as { error?: string };
      if (parsedErr.error) message = parsedErr.error;
    } catch {
      // Keep default friendly message
    }
    throw new Error(message);
  }

  if (/^\s*<!doctype|^\s*<html/i.test(bodyText)) {
    throw new Error(
      'The /api/nist serverless proxy is not active in this local preview. Download the .jdx file from NIST WebBook and drop it above.'
    );
  }

  const spectrum = parseJcampDx(bodyText);
  jcampCache.set(cacheKey, spectrum);
  return spectrum;
}
