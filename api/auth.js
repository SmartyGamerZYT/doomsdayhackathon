import { neon } from '@neondatabase/serverless';
import { createHash, randomBytes, pbkdf2 as pbkdf2Callback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const pbkdf2 = promisify(pbkdf2Callback);
const SESSION_COOKIE = 'parasight_session';
const SESSION_DAYS = 30;

function hashToken(value) { return createHash('sha256').update(value).digest('hex'); }
function cookieValue(req, name) {
  const cookie = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith(`${name}=`));
  return cookie ? decodeURIComponent(cookie.slice(name.length + 1)) : '';
}
function setSessionCookie(res, token, maxAge) {
  const secure = process.env.NODE_ENV === 'production' || process.env.VERCEL ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly${secure}; SameSite=Lax; Path=/; Max-Age=${maxAge}`);
}
function clearSessionCookie(res) { setSessionCookie(res, '', 0); }
function reply(res, status, payload) { return res.status(status).json(payload); }

async function passwordHash(password) {
  const salt = randomBytes(16);
  const derived = await pbkdf2(password, salt, 310000, 32, 'sha256');
  return `pbkdf2$${salt.toString('hex')}$${derived.toString('hex')}`;
}
async function passwordMatches(password, stored) {
  const [algorithm, saltHex, hashHex] = (stored || '').split('$');
  if (algorithm !== 'pbkdf2' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await pbkdf2(password, Buffer.from(saltHex, 'hex'), 310000, expected.length, 'sha256');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const action = req.query?.action;
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) return reply(res, 503, { error: 'Accounts are not configured yet. Add DATABASE_URL in Vercel settings.' });
  if (!['GET', 'POST'].includes(req.method)) return reply(res, 405, { error: 'Method not allowed' });

  try {
    const sql = neon(dbUrl);
    await sql.query(`CREATE TABLE IF NOT EXISTS parasight_users (
      id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'patient', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await sql.query(`CREATE TABLE IF NOT EXISTS parasight_sessions (
      token_hash TEXT PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES parasight_users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL
    )`);
    await sql.query(`CREATE TABLE IF NOT EXISTS parasight_password_resets (
      token_hash TEXT PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES parasight_users(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL
    )`);

    if (req.method === 'GET' && action === 'me') {
      const token = cookieValue(req, SESSION_COOKIE);
      if (!token) return reply(res, 200, { user: null });
      const rows = await sql.query(`SELECT u.id, u.name, u.email, u.role FROM parasight_sessions s JOIN parasight_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at > NOW()`, [hashToken(token)]);
      return reply(res, 200, { user: rows[0] || null });
    }

    if (req.method !== 'POST') return reply(res, 404, { error: 'Not found' });
    const body = req.body || {};

    if (action === 'logout') {
      const token = cookieValue(req, SESSION_COOKIE);
      if (token) await sql.query('DELETE FROM parasight_sessions WHERE token_hash=$1', [hashToken(token)]);
      clearSessionCookie(res);
      return reply(res, 200, { ok: true });
    }

    if (action === 'register') {
      const name = String(body.name || '').trim().slice(0, 100);
      const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
      const password = String(body.password || '');
      if (!name || !/^\S+@\S+\.\S+$/.test(email) || password.length < 10) return reply(res, 400, { error: 'Enter your name, a valid email, and a password with at least 10 characters.' });
      const rows = await sql.query('INSERT INTO parasight_users (name,email,password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING id,name,email,role', [name, email, await passwordHash(password)]);
      if (!rows.length) return reply(res, 409, { error: 'An account already exists for that email. Please sign in.' });
      return await createSession(sql, res, rows[0]);
    }

    if (action === 'login' || action === 'admin-login') {
      const email = String(body.email || '').trim().toLowerCase();
      const rows = await sql.query('SELECT id,name,email,role,password_hash FROM parasight_users WHERE email=$1 LIMIT 1', [email]);
      if (!rows.length || !(await passwordMatches(String(body.password || ''), rows[0].password_hash))) return reply(res, 401, { error: 'Email or password is incorrect.' });
      const user = rows[0];
      if (action === 'admin-login' && user.role !== 'admin') return reply(res, 403, { error: 'This account does not have administrator access.' });
      return await createSession(sql, res, user);
    }

    if (action === 'forgot') {
      if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM || !process.env.APP_URL) return reply(res, 503, { error: 'Password reset email is not configured yet. Add the Resend settings in Vercel.' });
      const email = String(body.email || '').trim().toLowerCase();
      const rows = await sql.query('SELECT id,email,name FROM parasight_users WHERE email=$1 LIMIT 1', [email]);
      if (rows.length) {
        const token = randomBytes(32).toString('base64url');
        await sql.query('INSERT INTO parasight_password_resets (token_hash,user_id,expires_at) VALUES ($1,$2,NOW()+INTERVAL \'30 minutes\')', [hashToken(token), rows[0].id]);
        const resetUrl = `${process.env.APP_URL.replace(/\/$/, '')}/?reset=${encodeURIComponent(token)}`;
        const safeName = rows[0].name.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const sent = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [rows[0].email], subject: 'Reset your ParaSight AI password', html: `<p>Hello ${safeName},</p><p><a href="${resetUrl}">Choose a new password</a></p><p>This link expires in 30 minutes. If you did not request this, ignore this email.</p>` }) });
        if (!sent.ok) return reply(res, 502, { error: 'Could not send the reset email. Check your email provider setup.' });
      }
      return reply(res, 200, { message: 'If the account exists, a password reset link has been sent.' });
    }

    if (action === 'reset') {
      const token = String(body.token || '');
      const password = String(body.password || '');
      if (password.length < 10) return reply(res, 400, { error: 'Choose a password with at least 10 characters.' });
      const rows = await sql.query('SELECT user_id FROM parasight_password_resets WHERE token_hash=$1 AND expires_at>NOW() LIMIT 1', [hashToken(token)]);
      if (!rows.length) return reply(res, 400, { error: 'This reset link is invalid or expired. Request a new one.' });
      await sql.query('UPDATE parasight_users SET password_hash=$1 WHERE id=$2', [await passwordHash(password), rows[0].user_id]);
      await sql.query('DELETE FROM parasight_password_resets WHERE user_id=$1', [rows[0].user_id]);
      await sql.query('DELETE FROM parasight_sessions WHERE user_id=$1', [rows[0].user_id]);
      clearSessionCookie(res);
      return reply(res, 200, { message: 'Password changed. Sign in with your new password.' });
    }

    return reply(res, 404, { error: 'Not found' });
  } catch (error) {
    console.error('Account operation failed:', error?.message || 'unknown error');
    return reply(res, 500, { error: 'We could not complete that request. Please try again.' });
  }
}

async function createSession(sql, res, user) {
  const token = randomBytes(32).toString('base64url');
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  await sql.query('INSERT INTO parasight_sessions (token_hash,user_id,expires_at) VALUES ($1,$2,NOW()+INTERVAL \'30 days\')', [hashToken(token), user.id]);
  setSessionCookie(res, token, maxAge);
  return reply(res, 200, { user: { id: user.id, name: user.name, email: user.email, role: user.role } });
}
