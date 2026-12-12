import { createHmac, timingSafeEqual } from 'node:crypto';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const signingKey = process.env.MODEL_API_KEY;
  const token = String(req.body?.token || '');
  if (!signingKey || token.length > 2048) return res.status(400).json({ valid: false });
  const [encoded, signature, extra] = token.split('.');
  if (!encoded || !signature || extra) return res.status(400).json({ valid: false });
  const expected = createHmac('sha256', signingKey).update(encoded).digest();
  let received;
  try { received = Buffer.from(signature, 'base64url'); } catch { return res.status(400).json({ valid: false }); }
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return res.status(400).json({ valid: false });
  try {
    const report = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!report.id || !report.createdAt || !['possible_parasites_detected', 'no_parasites_flagged_in_sample'].includes(report.result) || typeof report.confidence !== 'number' || report.human_review_required !== true) return res.status(400).json({ valid: false });
    return res.status(200).json({ valid: true, report: { id: report.id, createdAt: report.createdAt, result: report.result, confidence: report.confidence, probability_parasitized: report.probability_parasitized, human_review_required: true } });
  } catch {
    return res.status(400).json({ valid: false });
  }
}
