import { neon } from '@neondatabase/serverless';
import { createHash, randomUUID } from 'node:crypto';

const COOKIE = 'parasight_session';
const hash = value => createHash('sha256').update(value).digest('hex');

function getCookie(req) {
  return req.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || '';
}

function reply(res, status, body) { return res.status(status).json(body); }

async function ensureTables(sql) {
  await sql.query(`CREATE TABLE IF NOT EXISTS parasight_user_profiles (
    user_id BIGINT PRIMARY KEY REFERENCES parasight_users(id) ON DELETE CASCADE,
    phone TEXT NOT NULL DEFAULT '', birth_date DATE, gender TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '', blood_group TEXT NOT NULL DEFAULT '',
    emergency_contact TEXT NOT NULL DEFAULT '', allergies TEXT NOT NULL DEFAULT '',
    photo_data TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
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
  await sql.query(`CREATE TABLE IF NOT EXISTS parasight_doctor_slots (
    id TEXT PRIMARY KEY, doctor_id BIGINT NOT NULL REFERENCES parasight_users(id) ON DELETE CASCADE,
    starts_at TIMESTAMPTZ NOT NULL, duration_minutes INTEGER NOT NULL DEFAULT 30,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(doctor_id, starts_at)
  )`);
  await sql.query(`CREATE TABLE IF NOT EXISTS parasight_appointments (
    id TEXT PRIMARY KEY, slot_id TEXT NOT NULL UNIQUE REFERENCES parasight_doctor_slots(id) ON DELETE CASCADE,
    doctor_id BIGINT NOT NULL REFERENCES parasight_users(id), patient_id BIGINT NOT NULL REFERENCES parasight_users(id),
    call_room_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'booked',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await sql.query(`CREATE TABLE IF NOT EXISTS parasight_doctor_ratings (
    id TEXT PRIMARY KEY, appointment_id TEXT NOT NULL UNIQUE REFERENCES parasight_appointments(id) ON DELETE CASCADE,
    doctor_id BIGINT NOT NULL REFERENCES parasight_users(id), patient_id BIGINT NOT NULL REFERENCES parasight_users(id),
    stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'POST'].includes(req.method)) return reply(res, 405, { error: 'Method not allowed' });
  if (!process.env.DATABASE_URL) return reply(res, 503, { error: 'Database is not configured.' });
  try {
    const sql = neon(process.env.DATABASE_URL);
    await ensureTables(sql);
    const token = decodeURIComponent(getCookie(req));
    if (!token) return reply(res, 401, { error: 'Sign in to continue.' });
    const users = await sql.query(`SELECT u.id,u.name,u.email,u.role FROM parasight_sessions s JOIN parasight_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>NOW() LIMIT 1`, [hash(token)]);
    const user = users[0];
    if (!user) return reply(res, 401, { error: 'Your session expired. Sign in again.' });
    const action = req.query?.action;
    const body = req.body || {};

    if (req.method === 'GET' && action === 'directory') {
      const doctors = await sql.query(`SELECT u.id,u.name,p.specialty,p.clinic,p.bio,p.verification_status,p.experience_years,p.consultation_fee,up.photo_data,
        COALESCE((SELECT AVG(r.stars) FROM parasight_doctor_ratings r WHERE r.doctor_id=u.id),0) AS rating,
        (SELECT COUNT(*) FROM parasight_doctor_ratings r WHERE r.doctor_id=u.id) AS rating_count,
        s.id AS slot_id,s.starts_at,s.duration_minutes
        FROM parasight_doctor_profiles p JOIN parasight_users u ON u.id=p.user_id
        LEFT JOIN parasight_user_profiles up ON up.user_id=u.id
        LEFT JOIN LATERAL (
          SELECT slot.id,slot.starts_at,slot.duration_minutes FROM parasight_doctor_slots slot
          WHERE slot.doctor_id=u.id AND slot.starts_at>NOW()
          AND NOT EXISTS(SELECT 1 FROM parasight_appointments appointment WHERE appointment.slot_id=slot.id)
          ORDER BY slot.starts_at LIMIT 25
        ) s ON TRUE
        ORDER BY u.name,s.starts_at LIMIT 500`);
      const grouped = new Map();
      for (const row of doctors) {
        const doctor = grouped.get(String(row.id)) || { id: row.id, name: row.name, specialty: row.specialty, clinic: row.clinic, bio: row.bio, photoData: row.photo_data, verificationStatus: row.verification_status, experienceYears: row.experience_years, consultationFee: Number(row.consultation_fee), rating: Number(row.rating), ratingCount: Number(row.rating_count), slots: [] };
        if (row.slot_id) doctor.slots.push({ id: row.slot_id, startsAt: row.starts_at, durationMinutes: row.duration_minutes });
        grouped.set(String(row.id), doctor);
      }
      return reply(res, 200, { doctors: [...grouped.values()] });
    }
    if (req.method === 'GET' && action === 'mine') {
      const condition = user.role === 'doctor' ? 'a.doctor_id=$1' : 'a.patient_id=$1';
      const rows = await sql.query(`SELECT a.id,a.status,a.call_room_id,s.starts_at,s.duration_minutes,
        d.id AS doctor_id,d.name AS doctor_name,p.specialty,p.clinic,pt.name AS patient_name,r.stars AS your_rating
        FROM parasight_appointments a JOIN parasight_doctor_slots s ON s.id=a.slot_id
        JOIN parasight_users d ON d.id=a.doctor_id JOIN parasight_doctor_profiles p ON p.user_id=d.id
        JOIN parasight_users pt ON pt.id=a.patient_id LEFT JOIN parasight_doctor_ratings r ON r.appointment_id=a.id AND r.patient_id=$1
        WHERE ${condition} ORDER BY s.starts_at`, [user.id]);
      return reply(res, 200, { appointments: rows });
    }
    if (req.method === 'GET' && action === 'profile') {
      if (user.role !== 'doctor') return reply(res, 403, { error: 'Only doctor accounts can view the doctor profile editor.' });
      const profile = await sql.query(`SELECT user_id,specialty,license_number,clinic,bio,experience_years,consultation_fee
        FROM parasight_doctor_profiles WHERE user_id=$1 LIMIT 1`, [user.id]);
      return reply(res, 200, { profile: profile[0] || null });
    }
    if (req.method === 'POST' && action === 'profile') {
      if (user.role !== 'doctor') return reply(res, 403, { error: 'Only doctor accounts can edit a doctor profile.' });
      const specialty = String(body.specialty || '').trim().slice(0, 100);
      const license = String(body.licenseNumber || '').trim().slice(0, 120);
      const clinic = String(body.clinic || '').trim().slice(0, 160);
      const bio = String(body.bio || '').trim().slice(0, 1000);
      const experience = Math.max(0, Math.min(80, Number(body.experienceYears) || 0));
      const fee = Math.max(0, Math.min(1000000, Number(body.consultationFee) || 0));
      if (!specialty || !license || !clinic) return reply(res, 400, { error: 'Specialty, registration/license number, and clinic are required.' });
      await sql.query(`INSERT INTO parasight_doctor_profiles(user_id,specialty,license_number,clinic,bio,experience_years,consultation_fee)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(user_id) DO UPDATE SET specialty=EXCLUDED.specialty,license_number=EXCLUDED.license_number,clinic=EXCLUDED.clinic,bio=EXCLUDED.bio,experience_years=EXCLUDED.experience_years,consultation_fee=EXCLUDED.consultation_fee`, [user.id, specialty, license, clinic, bio, experience, fee]);
      return reply(res, 200, { ok: true, verificationStatus: 'unverified' });
    }
    if (req.method === 'POST' && action === 'slot') {
      if (user.role !== 'doctor') return reply(res, 403, { error: 'Only doctor accounts can publish appointment slots.' });
      const start = new Date(body.startsAt);
      const duration = Math.max(15, Math.min(120, Number(body.durationMinutes) || 30));
      if (Number.isNaN(start.getTime()) || start <= new Date()) return reply(res, 400, { error: 'Choose a future date and time.' });
      const profile = await sql.query('SELECT user_id FROM parasight_doctor_profiles WHERE user_id=$1', [user.id]);
      if (!profile.length) return reply(res, 400, { error: 'Save your doctor profile before publishing slots.' });
      const rows = await sql.query('INSERT INTO parasight_doctor_slots(id,doctor_id,starts_at,duration_minutes) VALUES($1,$2,$3,$4) ON CONFLICT(doctor_id,starts_at) DO NOTHING RETURNING id', [randomUUID(), user.id, start.toISOString(), duration]);
      if (!rows.length) return reply(res, 409, { error: 'You already have a slot at this time.' });
      return reply(res, 201, { ok: true });
    }
    if (req.method === 'POST' && action === 'book') {
      if (user.role !== 'patient') return reply(res, 403, { error: 'Only patient accounts can book a doctor.' });
      const room = randomUUID();
      const rows = await sql.query(`INSERT INTO parasight_appointments(id,slot_id,doctor_id,patient_id,call_room_id,status)
        SELECT $1,s.id,s.doctor_id,$4,$5,'requested' FROM parasight_doctor_slots s
        JOIN parasight_doctor_profiles p ON p.user_id=s.doctor_id
        WHERE s.id=$2 AND s.doctor_id=$3 AND s.starts_at>NOW()
        ON CONFLICT(slot_id) DO NOTHING RETURNING id`, [randomUUID(), String(body.slotId || ''), String(body.doctorId || ''), user.id, room]);
      if (!rows.length) return reply(res, 409, { error: 'That slot is no longer available. Refresh the doctor list and choose another time.' });
      return reply(res, 201, { ok: true, appointmentId: rows[0].id });
    }
    if (req.method === 'POST' && action === 'respond') {
      if (user.role !== 'doctor') return reply(res, 403, { error: 'Only the booked doctor can confirm this request.' });
      const rows = await sql.query(`UPDATE parasight_appointments a SET status='booked'
        FROM parasight_doctor_slots s WHERE a.slot_id=s.id AND a.id=$1 AND a.doctor_id=$2
        AND a.status='requested' AND s.starts_at>NOW() RETURNING a.id`, [String(body.appointmentId || ''), user.id]);
      if (!rows.length) return reply(res, 409, { error: 'This appointment request is no longer awaiting confirmation.' });
      return reply(res, 200, { ok: true });
    }
    if (req.method === 'POST' && action === 'call-access') {
      const rows = await sql.query(`SELECT a.call_room_id,s.starts_at FROM parasight_appointments a
        JOIN parasight_doctor_slots s ON s.id=a.slot_id
        WHERE a.id=$1 AND (a.patient_id=$2 OR a.doctor_id=$2) AND a.status='booked'
        AND s.starts_at BETWEEN NOW()-INTERVAL '2 hours' AND NOW()+INTERVAL '30 minutes' LIMIT 1`, [String(body.appointmentId || ''), user.id]);
      if (!rows.length) return reply(res, 403, { error: 'The call is available only to the booked patient and doctor, from 30 minutes before until 2 hours after its scheduled start.' });
      return reply(res, 200, { roomId: rows[0].call_room_id, role: user.role === 'doctor' ? 'doctor' : 'patient', startsAt: rows[0].starts_at });
    }
    if (req.method === 'POST' && action === 'rate') {
      if (user.role !== 'patient') return reply(res, 403, { error: 'Only patients can submit a doctor rating.' });
      const stars = Number(body.stars);
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) return reply(res, 400, { error: 'Choose a rating from 1 to 5.' });
      const booked = await sql.query(`SELECT a.id,a.doctor_id FROM parasight_appointments a JOIN parasight_doctor_slots s ON s.id=a.slot_id
        WHERE a.id=$1 AND a.patient_id=$2 AND a.status='booked' AND s.starts_at<NOW() LIMIT 1`, [String(body.appointmentId || ''), user.id]);
      if (!booked.length) return reply(res, 403, { error: 'A rating is available after a completed appointment.' });
      const saved = await sql.query('INSERT INTO parasight_doctor_ratings(id,appointment_id,doctor_id,patient_id,stars) VALUES($1,$2,$3,$4,$5) ON CONFLICT(appointment_id) DO NOTHING RETURNING id', [randomUUID(), booked[0].id, booked[0].doctor_id, user.id, stars]);
      if (!saved.length) return reply(res, 409, { error: 'You already rated this appointment.' });
      return reply(res, 201, { ok: true });
    }
    return reply(res, 404, { error: 'Not found.' });
  } catch (error) {
    console.error('Doctor scheduling operation failed:', error?.message || 'unknown error');
    return reply(res, 500, { error: 'Could not complete scheduling request. Please try again.' });
  }
}
