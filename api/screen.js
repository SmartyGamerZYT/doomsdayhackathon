import { createHmac, randomUUID } from 'node:crypto';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const modelUrl = process.env.MODEL_API_URL?.replace(/\/$/, '');
  const modelKey = process.env.MODEL_API_KEY;
  if (!modelUrl || !modelKey) return res.status(503).json({ error: 'Image screening is not connected yet.' });
  const dataUrl = req.body?.image;
  const match = typeof dataUrl === 'string' && dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return res.status(400).json({ error: 'Choose a PNG, JPEG, or WebP image.' });
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > 3 * 1024 * 1024) return res.status(413).json({ error: 'Image must be 3 MB or smaller.' });
  try {
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: match[1] }), 'smear-image');
    const response = await fetch(`${modelUrl}/predict`, { method: 'POST', headers: { 'X-API-Key': modelKey }, body: form, signal: AbortSignal.timeout(25000) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(response.status).json({ error: data.detail || 'The screening service could not process this image.' });
    const report = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      result: data.result,
      confidence: data.confidence,
      probability_parasitized: data.probability_parasitized,
      human_review_required: true,
    };
    const encoded = Buffer.from(JSON.stringify(report)).toString('base64url');
    const signature = createHmac('sha256', modelKey).update(encoded).digest('base64url');
    return res.status(200).json({ ...data, reportId: report.id, reportCreatedAt: report.createdAt, reportToken: `${encoded}.${signature}` });
  } catch {
    return res.status(502).json({ error: 'The screening service is unavailable. Please try again later.' });
  }
}
