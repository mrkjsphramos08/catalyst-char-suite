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

function parseChemnameFormulaToken(rawToken) {
  if (!rawToken) return null;
  let cleaned = String(rawToken)
    .replace(/^[αβγδεηθκλμοπρστω]-/i, '')
    .replace(/[()[\]{}·•*,;:]/g, '')
    .replace(/[+-](?:[xyzδ]|delta)$/i, '')
    .replace(/[+-]$/, '');
  if (!cleaned) return null;

  const symbols = [];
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

    // Optional stoichiometric number (e.g. 2, 19.5, 1.796)
    const numStart = i;
    while (i < n && ((cleaned[i] >= '0' && cleaned[i] <= '9') || cleaned[i] === '.')) {
      i += 1;
    }
    if (i > numStart) {
      hasDigit = true;
      // Optional non-stoichiometric suffix like 1-x or 3-δ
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
 * outside `allowedElements` (e.g. "(Sr2 Co O3) (Co O2)1.796" or "Li57 Co19.5 O48"
 * when searching strictly for ["Co", "O"]), while never rejecting English names
 * like "Cobalt(II,III) oxide", "Tricobalt tetroxide", or "Spinel".
 */
export function hasForeignElementsInChemname(chemname, allowedElements) {
  if (typeof chemname !== 'string' || !chemname.trim()) return false;
  if (!Array.isArray(allowedElements) || allowedElements.length === 0) return false;

  const allowedSet = new Set(allowedElements.map(normalizeElementSymbol).filter(Boolean));
  if (allowedSet.size === 0) return false;

  // Strip Roman-numeral oxidation states like (II), (III), (II,III), (IV)
  const sanitized = chemname
    .replace(/\(\s*(?:0|[IVX]+)(?:\s*[,/-]\s*(?:0|[IVX]+))*\s*\)/g, ' ')
    .trim();
  if (!sanitized) return false;

  const rawTokens = sanitized.split(/\s+/).filter(Boolean);
  const parsedTokens = rawTokens.map(parseChemnameFormulaToken);

  for (let i = 0; i < parsedTokens.length; i++) {
    const parsed = parsedTokens[i];
    if (!parsed) continue;
    if (parsed.isStrongFormula) {
      for (const sym of parsed.symbols) {
        if (!allowedSet.has(sym)) return true;
      }
    }
  }

  // Also inspect contiguous sequences of >= 2 formula tokens (e.g. "Sr Co O3" or "Li Co O2")
  let runStart = -1;
  for (let i = 0; i <= parsedTokens.length; i++) {
    const parsed = i < parsedTokens.length ? parsedTokens[i] : null;
    if (parsed) {
      if (runStart === -1) runStart = i;
    } else if (runStart !== -1) {
      if (i - runStart >= 2) {
        for (let j = runStart; j < i; j++) {
          for (const sym of parsedTokens[j].symbols) {
            if (!allowedSet.has(sym)) return true;
          }
        }
      }
      runStart = -1;
    }
  }

  return false;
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
  const reqList = Array.from(reqSet);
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
      if (typeof row.chemname === 'string' && hasForeignElementsInChemname(row.chemname, reqList)) {
        return false;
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
