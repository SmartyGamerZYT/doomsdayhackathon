export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.OPENROUTER_API_KEY) return res.status(503).json({ error: 'The care guide is not configured yet.' });
  const { messages } = req.body || {};
  if (!Array.isArray(messages) || messages.length > 12) return res.status(400).json({ error: 'Please send a shorter conversation.' });
  const safeMessages = messages.filter(m => ['user', 'assistant'].includes(m?.role) && typeof m?.content === 'string').map(m => ({ role: m.role, content: m.content.slice(0, 1500) }));
  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json', 'HTTP-Referer': process.env.APP_URL || 'https://parasight-ai.vercel.app', 'X-Title': 'ParaSight AI' },
      body: JSON.stringify({ model: process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini', max_tokens: 350, messages: [{ role: 'system', content: 'You are ParaSight AI’s general malaria information and navigation assistant. You do not diagnose, interpret tests, or recommend medication or treatment. For seizures, trouble breathing, confusion, repeated vomiting, or severe weakness, tell the user to seek emergency care now. Encourage licensed clinical care and confirmatory testing. Be calm, concise, and plain-spoken.' }, ...safeMessages])
    });
    if (!response.ok) throw new Error(`Provider returned ${response.status}`);
    const data = await response.json();
    return res.status(200).json({ reply: data.choices?.[0]?.message?.content || 'I could not prepare a response. Please contact a health professional.' });
  } catch { return res.status(502).json({ error: 'The care guide is unavailable. Please try again shortly.' }); }
}
