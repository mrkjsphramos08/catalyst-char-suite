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

export default async function handler(req, res) {
  const { q, jcamp, index = '0' } = req.query;

  try {
    // 1. Download a JCAMP-DX (.jdx) IR spectrum by NIST ID (e.g., C67641)
    if (jcamp) {
      const cleanId = String(jcamp).replace(/[^A-Za-z0-9]/g, '');
      const idx = String(index).replace(/[^0-9]/g, '') || '0';
      const url = `https://webbook.nist.gov/cgi/cbook.cgi?JCAMP=${cleanId}&Index=${idx}&Type=IR`;

      let { status, body } = await fetchText(url);

      // Some NIST entries start at Index=1 instead of Index=0
      if ((!body.includes('##XYDATA') && !body.includes('##PEAK TABLE')) && idx === '0') {
        const retry = await fetchText(
          `https://webbook.nist.gov/cgi/cbook.cgi?JCAMP=${cleanId}&Index=1&Type=IR`
        );
        if (retry.body.includes('##XYDATA') || retry.body.includes('##PEAK TABLE')) {
          status = retry.status;
          body = retry.body;
        }
      }

      if (!body.includes('##XYDATA') && !body.includes('##PEAK TABLE')) {
        return res.status(404).json({ error: 'No downloadable IR JCAMP-DX spectrum found for this entry.' });
      }

      res.status(status);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate');
      return res.send(body);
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

    // Case A: Landed directly on a single compound page
    const idMatch = html.match(/ID=(C\d+)/i) || html.match(/JCAMP=(C\d+)/i);
    const h1Match = html.match(/<h1[^>]*id="Top"[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const isListPage = /Search Results/i.test(h1Match?.[1] || '');

    if (idMatch && h1Match && !isListPage) {
      const nistId = idMatch[1].toUpperCase();
      const name = stripTags(h1Match[1]);
      const formulaMatch = html.match(/Formula<\/strong>:\s*([^<\n]+)/i);
      const casMatch = html.match(/CAS Registry Number:<\/strong>\s*([\d-]+)/i);

      // Detect available IR spectrum indices on the page
      const indexMatches = [...html.matchAll(/Type=IR-SPEC&amp;Index=(\d+)/gi)].map((m) => Number(m[1]));
      const indices = indexMatches.length > 0 ? [...new Set(indexMatches)].sort((a, b) => a - b) : [0];

      results.push({
        nistId,
        name,
        formula: formulaMatch ? stripTags(formulaMatch[1]) : '',
        cas: casMatch ? casMatch[1] : '',
        indices,
      });
    } else {
      // Case B: Search results list page — extract matching compounds
      const liRegex = /<li[^>]*>\s*<a[^>]*href="[^"]*ID=(C\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)<\/li>/gi;
      let m;
      while ((m = liRegex.exec(html)) !== null && results.length < 15) {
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
