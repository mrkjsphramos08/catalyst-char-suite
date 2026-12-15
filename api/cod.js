export default async function handler(req, res) {
  const { cif, ...params } = req.query;

  const targetUrl = cif
    ? `https://www.crystallography.net/cod/${encodeURIComponent(cif)}.cif`
    : `https://www.crystallography.net/cod/result?${new URLSearchParams(params).toString()}`;

  try {
    const upstream = await fetch(targetUrl);
    const body = await upstream.text();

    res.status(upstream.status);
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
