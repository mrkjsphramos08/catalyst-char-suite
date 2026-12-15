import https from 'node:https';

function fetchText(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'PhaseLab/1.0 (https://catalyst-char-suite.vercel.app)',
          'Accept': 'application/json, text/plain, */*',
          'Accept-Encoding': 'identity',
          'Connection': 'close',
        },
        timeout: 15000,
      },
      (upstream) => {
        if (upstream.statusCode >= 300 && upstream.statusCode < 400 && upstream.headers.location) {
          upstream.resume();
          return fetchText(upstream.headers.location).then(resolve, reject);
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

    req.on('timeout', () => {
      req.destroy(new Error('COD request timed out after 15s'));
    });
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  const { cif, ...params } = req.query;

  const targetUrl = cif
    ? `https://www.crystallography.net/cod/${encodeURIComponent(cif)}.cif`
    : `https://www.crystallography.net/cod/result?${new URLSearchParams(params).toString()}`;

  try {
    const { status, body } = await fetchText(targetUrl);
    res.status(status);
    res.setHeader(
      'Content-Type',
      cif ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8'
    );
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate');
    return res.send(body);
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Upstream COD fetch failed' });
  }
}
