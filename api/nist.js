import https from 'node:https';

function fetchText(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'PhaseLab/1.0 (https://catalyst-char-suite.vercel.app)',
          'Accept': 'text/html, text/plain, */*',
          'Accept-Encoding': 'identity',
          'Connection': 'close',
        },
        timeout: 15000,
      },
      (upstream) => {
        if (upstream.statusCode >= 300 && upstream.statusCode < 400 && upstream.headers.location) {
          const nextUrl = upstream.headers.location.startsWith('http')
            ? upstream.headers.location
            : `https://webbook.nist.gov${upstream.headers.location}`;
          upstream.resume();
          return fetchText(nextUrl).then(resolve, reject);
        }

        const chunks = [];
        upstream.on('data', (chunk) => chunks.push(chunk));
        upstream.on('end', () => {
          resolve({
            status: upstream.statusCode || 200,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        upstream.on('error', reject);
      }
    );

    req.on('timeout', () => req.destroy(new Error('NIST request timed out after 15s')));
    req.on('error', reject);
  });
}

function stripTags(str) {
  return str.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function isValidJcamp(body) {
  return (
    body.includes('##XYDATA') ||
    body.includes('##XYPOINTS') ||
    body.includes('##PEAK TABLE')
  );
}

export default async function handler(req, res) {
  const { q, jcamp, index = '0' } = req.query;

  try {
    // 1. Download a JCAMP-DX (.jdx) IR spectrum by NIST ID (e.g., C67641)
    if (jcamp) {
      const cleanId = String(jcamp).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const requestedIdx = Number(String(index).replace(/[^0-9]/g, '') || '0');
      const indicesToTry = [...new Set([requestedIdx, 0, 1, 2, 3])];

      let matchedBody = null;

      for (const idx of indicesToTry) {
        const url = `https://webbook.nist.gov/cgi/cbook.cgi?JCAMP=${cleanId}&Index=${idx}&Type=IR`;
        const { body } = await fetchText(url);
        if (isValidJcamp(body)) {
          matchedBody = body;
          break;
        }
      }

      // Fallback: inspect the compound's IR page to find its exact JCAMP link
      if (!matchedBody) {
        const irPage = await fetchText(
          `https://webbook.nist.gov/cgi/cbook.cgi?ID=${cleanId}&Mask=80`
        );
        const jcampLink = irPage.body.match(/JCAMP=(C\d+)&amp;Index=(\d+)&amp;Type=IR/i);
        if (jcampLink) {
          const exactUrl = `https://webbook.nist.gov/cgi/cbook.cgi?JCAMP=${jcampLink[1]}&Index=${jcampLink[2]}&Type=IR`;
          const { body } = await fetchText(exactUrl);
          if (isValidJcamp(body)) {
            matchedBody = body;
          }
        }
      }

      if (!matchedBody) {
        return res
          .status(404)
          .json({ error: 'No downloadable IR JCAMP-DX spectrum found for this entry.' });
      }

      res.status(200);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate');
      return res.send(matchedBody);
    }

    // 2. Search NIST Chemistry WebBook by Chemical Name or CAS number
    if (!q || !String(q).trim()) {
      return res.status(400).json({ error: 'Missing query parameter `q` or `jcamp`.' });
    }

    const query = String(q).trim();
    const isCas = /^\d{2,7}-\d{2}-\d$/.test(query) || /^C\d+$/i.test(query);
    const searchUrl = isCas
      ? `https://webbook.nist.gov/cgi/cbook.cgi?ID=C${query.replace(/[^0-9]/g, '')}&Units=SI&Mask=80`
      : `https://webbook.nist.gov/cgi/cbook.cgi?Name=${encodeURIComponent(query)}&Units=SI&cIR=on`;

    const { body: html } = await fetchText(searchUrl);
    const results = [];
    const seen = new Set();

    const h1Match =
      html.match(/<h1[^>]*id="Top"[^>]*>([\s\S]*?)<\/h1>/i) ||
      html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const isListPage = /Search Results/i.test(h1Match?.[1] || '');

    if (h1Match && !isListPage) {
      // Case A: Landed directly on a single compound page
      const casMatch = html.match(/CAS Registry Number:<\/strong>\s*([\d-]+)/i);
      const jcampIdMatch = html.match(/JCAMP=(C\d+)/i);
      const irSpecIdMatch = html.match(/ID=(C\d+)&amp;Type=IR-SPEC/i);
      const permalinkMatch = html.match(/Permanent link[\s\S]{0,200}?ID=(C\d+)/i);

      const nistId = (
        jcampIdMatch?.[1] ||
        irSpecIdMatch?.[1] ||
        (casMatch ? `C${casMatch[1].replace(/-/g, '')}` : null) ||
        permalinkMatch?.[1] ||
        ''
      ).toUpperCase();

      if (nistId) {
        const name = stripTags(h1Match[1]);
        const formulaMatch = html.match(/Formula<\/strong>:\s*([^<\n]+)/i);
        const indexMatches = [...html.matchAll(/Type=IR-SPEC&amp;Index=(\d+)/gi)].map((m) =>
          Number(m[1])
        );
        const indices =
          indexMatches.length > 0 ? [...new Set(indexMatches)].sort((a, b) => a - b) : [0];

        results.push({
          nistId,
          name,
          formula: formulaMatch ? stripTags(formulaMatch[1]) : '',
          cas: casMatch ? casMatch[1] : '',
          indices,
        });
      }
    } else {
      // Case B: Search results list page — restrict extraction to the ordered results list
      const olMatch = html.match(/<ol[^>]*>([\s\S]*?)<\/ol>/i);
      const listHtml = olMatch ? olMatch[1] : html;
      const liRegex =
        /<li[^>]*>\s*<a[^>]*href="[^"]*ID=(C\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)<\/li>/gi;

      let m;
      while ((m = liRegex.exec(listHtml)) !== null && results.length < 15) {
        const nistId = m[1].toUpperCase();
        if (seen.has(nistId)) continue;
        seen.add(nistId);

        const name = stripTags(m[2]);
        const trailing = stripTags(m[3]);
        const formulaMatch = trailing.match(/\(([A-Za-z0-9]+)\)/);

        results.push({
          nistId,
          name,
          formula: formulaMatch ? formulaMatch[1] : '',
          cas: '',
          indices: [0],
        });
      }
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
    return res.status(200).json({ results });
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Upstream NIST WebBook fetch failed' });
  }
}
