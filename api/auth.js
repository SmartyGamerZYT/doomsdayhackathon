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
      const role = ['doctor', 'tester'].includes(body.role) ? body.role : 'patient';
      if (!name || !/^\S+@\S+\.\S+$/.test(email) || password.length < 10) return reply(res, 400, { error: 'Enter your name, a valid email, and a password with at least 10 characters.' });
      if (role === 'doctor' && (!String(body.specialty || '').trim() || !String(body.licenseNumber || '').trim() || !String(body.clinic || '').trim())) return reply(res, 400, { error: 'Doctor registration requires specialty, registration/license number, and clinic.' });
      if (role === 'tester' && (!String(body.organization || '').trim() || !String(body.serviceArea || '').trim())) return reply(res, 400, { error: 'Tester registration requires an organization and service area.' });
      const rows = await sql.query('INSERT INTO parasight_users (name,email,password_hash,role) VALUES ($1,$2,$3,$4) ON CONFLICT (email) DO NOTHING RETURNING id,name,email,role', [name, email, await passwordHash(password), role]);
      if (!rows.length) return reply(res, 409, { error: 'An account already exists for that email. Please sign in.' });
      if (role === 'doctor') {
        await sql.query(`CREATE TABLE IF NOT EXISTS parasight_doctor_profiles (
          user_id BIGINT PRIMARY KEY REFERENCES parasight_users(id) ON DELETE CASCADE,
          specialty TEXT NOT NULL, license_number TEXT NOT NULL, clinic TEXT NOT NULL,
          bio TEXT NOT NULL DEFAULT '', experience_years INTEGER NOT NULL DEFAULT 0,
          consultation_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
          verification_status TEXT NOT NULL DEFAULT 'unverified',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
        await sql.query('ALTER TABLE parasight_doctor_profiles ADD COLUMN IF NOT EXISTS experience_years INTEGER NOT NULL DEFAULT 0');
        await sql.query('ALTER TABLE parasight_doctor_profiles ADD COLUMN IF NOT EXISTS consultation_fee NUMERIC(10,2) NOT NULL DEFAULT 0');
        await sql.query(`INSERT INTO parasight_doctor_profiles(user_id,specialty,license_number,clinic,bio,experience_years,consultation_fee)
          VALUES($1,$2,$3,$4,$5,$6,$7)`, [rows[0].id, String(body.specialty).trim().slice(0, 100), String(body.licenseNumber).trim().slice(0, 120), String(body.clinic).trim().slice(0, 160), String(body.bio || '').trim().slice(0, 1000), Math.max(0, Math.min(80, Number(body.experienceYears) || 0)), Math.max(0, Math.min(1000000, Number(body.consultationFee) || 0))]);
      }
      if (role === 'tester') {
        await sql.query(`CREATE TABLE IF NOT EXISTS parasight_tester_profiles (
          user_id BIGINT PRIMARY KEY REFERENCES parasight_users(id) ON DELETE CASCADE,
          organization TEXT NOT NULL, service_area TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
        await sql.query('INSERT INTO parasight_tester_profiles(user_id,organization,service_area) VALUES($1,$2,$3)', [rows[0].id, String(body.organization).trim().slice(0, 160), String(body.serviceArea).trim().slice(0, 180)]);
      }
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
