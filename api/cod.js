import https from 'node:https';

export const config = {
  maxDuration: 25,
};

const UPSTREAM_TIMEOUT_MS = 20000;
const EDGE_CACHE_CONTROL = 'public, s-maxage=86400, stale-while-revalidate=604800';
const TIMEOUT_ERROR_MESSAGE =
  'COD upstream timed out — try adding a formula, space group, or narrower element filter.';

function normalizeElementSymbol(raw) {
  const cleaned = String(raw || '').trim().replace(/[^a-zA-Z]/g, '');
  if (!cleaned || cleaned.length > 2) return null;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

function parsePositiveIntString(raw) {
  if (raw === undefined || raw === null) return null;
  const val = Number.parseInt(String(raw).trim(), 10);
  if (!Number.isFinite(val) || val < 1 || val > 20) return null;
  return val;
}

/**
 * Extracts distinct element symbols (e.g. "Co", "Li", "O") from a COD formula string.
 */
export function extractFormulaElements(formula) {
  if (typeof formula !== 'string' || !formula.trim()) return [];
  const matches = formula.match(/[A-Z][a-z]?/g);
  if (!matches) return [];
  const seen = new Set();
  for (const token of matches) {
    seen.add(token);
  }
  return Array.from(seen);
}

/**
 * Translates incoming /api/cod query params into COD /cod/result upstream parameters:
 * - Maps legacy `nel=N` to `strictmin=N&strictmax=N` and never forwards bare `nel`.
 * - Preserves `strictmin` / `strictmax` if provided directly.
 */
export function buildUpstreamCodSearchParams(rawParams = {}) {
  const qs = new URLSearchParams();
  const requestedElements = [];
  let strictMin = parsePositiveIntString(rawParams.strictmin);
  let strictMax = parsePositiveIntString(rawParams.strictmax);
  const nel = parsePositiveIntString(rawParams.nel);

  if (nel !== null) {
    if (strictMin === null) strictMin = nel;
    if (strictMax === null) strictMax = nel;
  }

  for (const [key, rawVal] of Object.entries(rawParams)) {
    if (rawVal === undefined || rawVal === null) continue;
    const lowerKey = key.toLowerCase();
    // Never forward bare `nel` (ignored by COD /cod/result) or internal `cif`
    if (lowerKey === 'nel' || lowerKey === 'cif' || lowerKey === 'strictmin' || lowerKey === 'strictmax') {
      continue;
    }
    const val = Array.isArray(rawVal) ? String(rawVal[0] ?? '') : String(rawVal);
    if (!val.trim()) continue;
    qs.set(key, val);

    if (/^el[1-8]$/i.test(key)) {
      const sym = normalizeElementSymbol(val);
      if (sym && !requestedElements.includes(sym)) {
        requestedElements.push(sym);
      }
    }
  }

  if (strictMin !== null) qs.set('strictmin', String(strictMin));
  if (strictMax !== null) qs.set('strictmax', String(strictMax));

  return {
    qs,
    url: `https://www.crystallography.net/cod/result?${qs.toString()}`,
    requestedElements,
    strictMin,
    strictMax,
  };
}

/**
 * Defensive server-side guard: filters parsed COD JSON rows so multinary phases
 * cannot leak through when exact-element filtering is requested.
 *
 * @param {any[]} rows
 * @param {{ requestedElements?: string[], strictMin?: number | null, strictMax?: number | null }} [opts]
 */
export function filterCodRowsByExactElements(rows, { requestedElements = [], strictMin = null, strictMax = null } = {}) {
  if (!Array.isArray(rows)) return rows;
  if (strictMin === null && strictMax === null) return rows;

  const reqSet = new Set(requestedElements.map(normalizeElementSymbol).filter(Boolean));
  const enforceExactSet =
    reqSet.size > 0 && strictMin !== null && strictMax !== null && strictMin === strictMax && strictMin === reqSet.size;

  return rows.filter((row) => {
    if (!row || typeof row !== 'object') return false;
    const rawFormula = typeof row.formula === 'string' && row.formula.trim()
      ? row.formula
      : typeof row.calcformula === 'string'
      ? row.calcformula
      : '';
    const els = extractFormulaElements(rawFormula);
    if (els.length === 0) return false;

    if (strictMin !== null && els.length < strictMin) return false;
    if (strictMax !== null && els.length > strictMax) return false;

    if (enforceExactSet) {
      for (const el of els) {
        if (!reqSet.has(el)) return false;
      }
      for (const reqEl of reqSet) {
        if (!els.includes(reqEl)) return false;
      }
    }
    return true;
  });
}

function isAbortOrTimeoutError(err) {
  if (!err) return false;
  const name = String(err.name || '');
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    name === 'AbortError' ||
    code === 'ABORT_ERR' ||
    code === 'ETIMEDOUT' ||
    /timed?\s*out|aborted/i.test(msg)
  );
}

function fetchTextOnce(url, timeoutMs = UPSTREAM_TIMEOUT_MS, redirectDepth = 0) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const timeoutErr = new Error(TIMEOUT_ERROR_MESSAGE);
      timeoutErr.name = 'AbortError';
      controller.abort(timeoutErr);
    }, timeoutMs);

    const req = https.get(
      url,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': 'PhaseLab/1.0.1 (https://catalyst-char-suite.vercel.app)',
          Accept: 'application/json, text/plain, */*',
          'Accept-Encoding': 'identity',
          Connection: 'close',
        },
      },
      (upstream) => {
        if (
          upstream.statusCode >= 300 &&
          upstream.statusCode < 400 &&
          upstream.headers.location &&
          redirectDepth < 4
        ) {
          upstream.resume();
          clearTimeout(timer);
          const nextUrl = new URL(upstream.headers.location, url).toString();
          fetchTextOnce(nextUrl, timeoutMs, redirectDepth + 1).then(resolve, reject);
          return;
        }

        const chunks = [];
        upstream.on('data', (chunk) => chunks.push(chunk));
        upstream.on('end', () => {
          clearTimeout(timer);
          resolve({
            status: upstream.statusCode || 200,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        upstream.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      }
    );

    req.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function fetchTextWithRetry(url) {
  let lastError = null;
  let lastResponse = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await fetchTextOnce(url, UPSTREAM_TIMEOUT_MS);
      if (result.status >= 500 && attempt === 0) {
        lastResponse = result;
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      return result;
    } catch (err) {
      lastError = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
    }
  }

  if (lastResponse) return lastResponse;
  throw lastError || new Error('Upstream COD fetch failed');
}

export default async function handler(req, res) {
  const { cif, ...params } = req.query || {};

  if (cif) {
    const cleanCif = String(Array.isArray(cif) ? cif[0] : cif).trim().replace(/[^0-9]/g, '');
    if (!cleanCif) {
      return res.status(400).json({ error: 'Invalid COD ID parameter.' });
    }
    const targetUrl = `https://www.crystallography.net/cod/${encodeURIComponent(cleanCif)}.cif`;
    try {
      const { status, body } = await fetchTextWithRetry(targetUrl);
      res.status(status);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      if (status === 200) {
        res.setHeader('Cache-Control', EDGE_CACHE_CONTROL);
      } else {
        res.setHeader('Cache-Control', 'no-store');
      }
      return res.send(body);
    } catch (err) {
      res.setHeader('Cache-Control', 'no-store');
      if (isAbortOrTimeoutError(err)) {
        return res.status(504).json({ error: TIMEOUT_ERROR_MESSAGE });
      }
      return res.status(502).json({ error: err?.message || 'Upstream COD CIF fetch failed' });
    }
  }

  const upstream = buildUpstreamCodSearchParams(params);

  try {
    const { status, body } = await fetchTextWithRetry(upstream.url);
    let responseBody = body;

    if (status === 200 && (upstream.strictMin !== null || upstream.strictMax !== null) && body.trim()) {
      try {
        const parsed = JSON.parse(body);
        if (Array.isArray(parsed)) {
          const filtered = filterCodRowsByExactElements(parsed, {
            requestedElements: upstream.requestedElements,
            strictMin: upstream.strictMin,
            strictMax: upstream.strictMax,
          });
          responseBody = JSON.stringify(filtered);
        }
      } catch {
        // Leave non-JSON body intact if upstream returned unexpected format
      }
    }

    res.status(status);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (status === 200) {
      res.setHeader('Cache-Control', EDGE_CACHE_CONTROL);
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    return res.send(responseBody);
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    if (isAbortOrTimeoutError(err)) {
      return res.status(504).json({ error: TIMEOUT_ERROR_MESSAGE });
    }
    return res.status(502).json({ error: err?.message || 'Upstream COD fetch failed' });
  }
}
