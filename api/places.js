export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const modelUrl = process.env.MODEL_API_URL?.replace(/\/$/, '');
  const modelKey = process.env.MODEL_API_KEY;
  if (!modelUrl || !modelKey) return res.status(503).json({ error: 'Nearby place search is not configured.' });

  try {
    const route = req.body?.action === 'suggest' ? 'suggest' : 'search';
    const response = await fetch(`${modelUrl}/places/${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': modelKey },
      body: JSON.stringify({ ...req.body, action: undefined }),
      signal: AbortSignal.timeout(35000),
    });
    const data = await response.json().catch(() => ({}));
    return res.status(response.status).json(data);
  } catch {
    return res.status(502).json({ error: 'OpenStreetMap search is unavailable. Please try again.' });
  }
}
