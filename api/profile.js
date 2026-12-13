import { neon } from '@neondatabase/serverless';
import { createHash } from 'node:crypto';

const SESSION_COOKIE = 'parasight_session';
const tokenHash = value => createHash('sha256').update(value).digest('hex');

function getCookie(req) {
  const entry = req.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(`${SESSION_COOKIE}=`));
  return entry ? decodeURIComponent(entry.slice(SESSION_COOKIE.length + 1)) : '';
}

function reply(res, status, body) { return res.status(status).json(body); }

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'POST'].includes(req.method)) return reply(res, 405, { error: 'Method not allowed.' });
  if (!process.env.DATABASE_URL) return reply(res, 503, { error: 'Database is not configured.' });
  try {
    const sql = neon(process.env.DATABASE_URL);
    await sql.query(`CREATE TABLE IF NOT EXISTS parasight_user_profiles (
      user_id BIGINT PRIMARY KEY REFERENCES parasight_users(id) ON DELETE CASCADE,
      phone TEXT NOT NULL DEFAULT '', birth_date DATE, gender TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '', blood_group TEXT NOT NULL DEFAULT '',
      emergency_contact TEXT NOT NULL DEFAULT '', allergies TEXT NOT NULL DEFAULT '',
      photo_data TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    const token = getCookie(req);
    if (!token) return reply(res, 401, { error: 'Sign in to view or update your profile.' });
    const users = await sql.query(`SELECT u.id,u.name,u.email,u.role FROM parasight_sessions s
      JOIN parasight_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>NOW() LIMIT 1`, [tokenHash(token)]);
    const user = users[0];
    if (!user) return reply(res, 401, { error: 'Your session expired. Sign in again.' });

    if (req.method === 'GET') {
      const rows = await sql.query(`SELECT phone,birth_date,gender,location,blood_group,emergency_contact,allergies,photo_data
        FROM parasight_user_profiles WHERE user_id=$1 LIMIT 1`, [user.id]);
      return reply(res, 200, { user, profile: rows[0] || {} });
    }

    const body = req.body || {};
    const name = String(body.name ?? user.name).trim().slice(0, 100);
    const phone = String(body.phone || '').trim().slice(0, 30);
    const birthDate = String(body.birthDate || '').trim();
    const gender = String(body.gender || '').trim().slice(0, 40);
    const location = String(body.location || '').trim().slice(0, 180);
    const bloodGroup = String(body.bloodGroup || '').trim().slice(0, 10);
    const emergencyContact = String(body.emergencyContact || '').trim().slice(0, 100);
    const allergies = String(body.allergies || '').trim().slice(0, 1000);
    const photoData = String(body.photoData ?? body.photo_data ?? '').trim();
    if (!name) return reply(res, 400, { error: 'Enter your name.' });
    if (birthDate && (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || Number.isNaN(Date.parse(`${birthDate}T00:00:00Z`)) || new Date(`${birthDate}T00:00:00Z`) > new Date())) return reply(res, 400, { error: 'Enter a valid date of birth.' });
    if (photoData && (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(photoData) || photoData.length > 700000)) return reply(res, 400, { error: 'Choose a PNG, JPEG, or WebP profile photo under 500 KB.' });

    await sql.query('UPDATE parasight_users SET name=$2 WHERE id=$1', [user.id, name]);
    await sql.query(`INSERT INTO parasight_user_profiles(user_id,phone,birth_date,gender,location,blood_group,emergency_contact,allergies,photo_data,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
      ON CONFLICT(user_id) DO UPDATE SET phone=EXCLUDED.phone,birth_date=EXCLUDED.birth_date,gender=EXCLUDED.gender,
      location=EXCLUDED.location,blood_group=EXCLUDED.blood_group,emergency_contact=EXCLUDED.emergency_contact,
      allergies=EXCLUDED.allergies,photo_data=EXCLUDED.photo_data,updated_at=NOW()`,
    [user.id, phone, birthDate || null, gender, location, bloodGroup, emergencyContact, allergies, photoData]);
    const profile = await sql.query(`SELECT phone,birth_date,gender,location,blood_group,emergency_contact,allergies,photo_data
      FROM parasight_user_profiles WHERE user_id=$1 LIMIT 1`, [user.id]);
    return reply(res, 200, { user: { ...user, name }, profile: profile[0] || {} });
  } catch (error) {
    console.error('Profile operation failed:', error?.message || 'unknown error');
    return reply(res, 500, { error: 'Could not save your profile. Please try again.' });
  }
}
