import { neon } from '@neondatabase/serverless';
import { createHash, randomUUID } from 'node:crypto';

const COOKIE = 'parasight_session';
const hash = value => createHash('sha256').update(value).digest('hex');
const reply = (res, status, body) => res.status(status).json(body);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'POST'].includes(req.method)) return reply(res, 405, { error: 'Method not allowed.' });
  if (!process.env.DATABASE_URL) return reply(res, 503, { error: 'Database is not configured.' });
  try {
    const sql = neon(process.env.DATABASE_URL);
    await sql.query(`CREATE TABLE IF NOT EXISTS parasight_tester_slots (
      id TEXT PRIMARY KEY, tester_id BIGINT NOT NULL REFERENCES parasight_users(id) ON DELETE CASCADE,
      starts_at TIMESTAMPTZ NOT NULL, duration_minutes INTEGER NOT NULL DEFAULT 60,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(tester_id,starts_at)
    )`);
    await sql.query(`CREATE TABLE IF NOT EXISTS parasight_home_test_orders (
      id TEXT PRIMARY KEY, patient_id BIGINT NOT NULL REFERENCES parasight_users(id) ON DELETE CASCADE,
      tester_id BIGINT REFERENCES parasight_users(id), test_type TEXT NOT NULL,
      address TEXT NOT NULL, area TEXT NOT NULL DEFAULT '', contact_phone TEXT NOT NULL, preferred_at TIMESTAMPTZ NOT NULL,
      slot_id TEXT UNIQUE REFERENCES parasight_tester_slots(id),
      notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'requested',
      report JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await sql.query("ALTER TABLE parasight_home_test_orders ADD COLUMN IF NOT EXISTS area TEXT NOT NULL DEFAULT ''");
    await sql.query("ALTER TABLE parasight_home_test_orders ADD COLUMN IF NOT EXISTS slot_id TEXT UNIQUE REFERENCES parasight_tester_slots(id)");
    const token = decodeURIComponent(req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || '');
    if (!token) return reply(res, 401, { error: 'Sign in to continue.' });
    const users = await sql.query(`SELECT u.id,u.name,u.email,u.role FROM parasight_sessions s JOIN parasight_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>NOW() LIMIT 1`, [hash(token)]);
    const user = users[0];
    if (!user) return reply(res, 401, { error: 'Your session expired. Sign in again.' });
    const action = req.query?.action;

    if (req.method === 'GET' && action === 'directory') {
      if (user.role !== 'patient') return reply(res, 403, { error: 'Patient access required.' });
      const rows = await sql.query(`SELECT u.id,u.name,p.organization,p.service_area,s.id AS slot_id,s.starts_at,s.duration_minutes
        FROM parasight_tester_profiles p JOIN parasight_users u ON u.id=p.user_id
        LEFT JOIN LATERAL (SELECT ts.id,ts.starts_at,ts.duration_minutes FROM parasight_tester_slots ts
          WHERE ts.tester_id=u.id AND ts.starts_at>NOW() AND NOT EXISTS
          (SELECT 1 FROM parasight_home_test_orders o WHERE o.slot_id=ts.id)
          ORDER BY ts.starts_at LIMIT 30) s ON TRUE
        ORDER BY p.service_area,u.name,s.starts_at LIMIT 300`);
      const testers = new Map();
      for (const row of rows) {
        const tester = testers.get(String(row.id)) || { id: row.id, name: row.name, organization: row.organization, serviceArea: row.service_area, slots: [] };
        if (row.slot_id) tester.slots.push({ id: row.slot_id, startsAt: row.starts_at, durationMinutes: row.duration_minutes });
        testers.set(String(row.id), tester);
      }
      return reply(res, 200, { testers: [...testers.values()] });
    }

    if (req.method === 'GET' && action === 'list') {
      if (user.role === 'patient') {
        const orders = await sql.query(`SELECT o.*,t.name AS tester_name FROM parasight_home_test_orders o LEFT JOIN parasight_users t ON t.id=o.tester_id WHERE o.patient_id=$1 ORDER BY o.created_at DESC`, [user.id]);
        return reply(res, 200, { orders });
      }
      if (user.role === 'tester') {
        const orders = await sql.query(`SELECT o.id,o.test_type,o.preferred_at,o.status,o.created_at,
          CASE WHEN o.tester_id=$1 THEN o.address ELSE NULL END AS address,
          CASE WHEN o.tester_id=$1 THEN o.contact_phone ELSE NULL END AS contact_phone,
          CASE WHEN o.tester_id=$1 THEN o.notes ELSE '' END AS notes,
          o.report - 'pdfData' AS report, CASE WHEN o.tester_id=$1 THEN p.name ELSE 'Patient' END AS patient_name, o.area
          FROM parasight_home_test_orders o JOIN parasight_users p ON p.id=o.patient_id
          JOIN parasight_tester_profiles tp ON tp.user_id=$1
          WHERE o.tester_id=$1
          ORDER BY o.preferred_at LIMIT 100`, [user.id]);
        return reply(res, 200, { orders });
      }
      return reply(res, 403, { error: 'This feature is for patient and tester accounts.' });
    }
    if (req.method !== 'POST') return reply(res, 404, { error: 'Not found.' });
    const body = req.body || {};
    if (action === 'slot') {
      if (user.role !== 'tester') return reply(res, 403, { error: 'Tester access required.' });
      const startsAt = new Date(body.startsAt);
      const duration = Math.max(15, Math.min(180, Number(body.durationMinutes) || 60));
      if (Number.isNaN(startsAt.getTime()) || startsAt <= new Date()) return reply(res, 400, { error: 'Choose a future date and time.' });
      const id = randomUUID();
      const rows = await sql.query(`INSERT INTO parasight_tester_slots(id,tester_id,starts_at,duration_minutes) VALUES($1,$2,$3,$4) RETURNING id,starts_at,duration_minutes`, [id,user.id,startsAt.toISOString(),duration]);
      return reply(res, 201, { slot: rows[0] });
    }
    if (action === 'create') {
      if (user.role !== 'patient') return reply(res, 403, { error: 'Only patient accounts can request home collection.' });
      const testType = String(body.testType || '').trim().slice(0, 120);
      const address = String(body.address || '').trim().slice(0, 600);
      const area = String(body.area || '').trim().slice(0, 180);
      const phone = String(body.phone || '').trim().slice(0, 40);
      const testerId = String(body.testerId || '');
      const slotId = String(body.slotId || '');
      if (!testType || address.length < 8 || !area || !phone || !testerId || !slotId) return reply(res, 400, { error: 'Choose a tester and an available appointment slot, then enter your visit details.' });
      const selected = await sql.query(`SELECT s.id,s.starts_at,p.service_area FROM parasight_tester_slots s
        JOIN parasight_tester_profiles p ON p.user_id=s.tester_id
        WHERE s.id=$1 AND s.tester_id=$2 AND s.starts_at>NOW() LIMIT 1`, [slotId,testerId]);
      if (!selected.length) return reply(res, 409, { error: 'That tester slot is no longer available. Refresh the list and choose another.' });
      if (!area.toLowerCase().includes(String(selected[0].service_area).toLowerCase()) && !String(selected[0].service_area).toLowerCase().includes(area.toLowerCase())) return reply(res, 400, { error: 'Choose a tester who serves the requested area.' });
      const preferredAt = new Date(selected[0].starts_at);
      const id = randomUUID();
      const orders = await sql.query(`INSERT INTO parasight_home_test_orders(id,patient_id,tester_id,test_type,address,area,contact_phone,preferred_at,slot_id,notes)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, [id,user.id,testerId,testType,address,area,phone,preferredAt.toISOString(),slotId,String(body.notes||'').trim().slice(0,1000)]);
      return reply(res, 201, { order: orders[0] });
    }
    if (action === 'accept') {
      if (user.role !== 'tester') return reply(res, 403, { error: 'Tester access required.' });
      const rows = await sql.query(`UPDATE parasight_home_test_orders SET tester_id=$1,status='accepted',updated_at=NOW()
        WHERE id=$2 AND tester_id=$1 AND status='requested' RETURNING id`, [user.id,String(body.orderId||'')]);
      if (!rows.length) return reply(res, 409, { error: 'This request is no longer available.' });
      return reply(res, 200, { ok: true });
    }
    if (action === 'decline') {
      if (user.role !== 'tester') return reply(res, 403, { error: 'Tester access required.' });
      const rows = await sql.query(`UPDATE parasight_home_test_orders SET status='declined',tester_id=NULL,slot_id=NULL,updated_at=NOW() WHERE id=$1 AND tester_id=$2 AND status='requested' RETURNING id`, [String(body.orderId||''),user.id]);
      if (!rows.length) return reply(res, 404, { error: 'Request not found or already accepted.' });
      return reply(res, 200, { ok: true });
    }
    if (action === 'status') {
      if (user.role !== 'tester') return reply(res, 403, { error: 'Tester access required.' });
      const status = ['collected','processing','completed'].includes(body.status) ? body.status : '';
      if (!status) return reply(res, 400, { error: 'Choose a valid order status.' });
      const rows = await sql.query(`UPDATE parasight_home_test_orders SET status=$1,updated_at=NOW() WHERE id=$2 AND tester_id=$3 AND status IN ('accepted','collected','processing') RETURNING id`, [status,String(body.orderId||''),user.id]);
      if (!rows.length) return reply(res, 404, { error: 'Assigned request not found or already completed.' });
      return reply(res, 200, { ok: true });
    }
    if (action === 'report') {
      if (user.role !== 'tester') return reply(res, 403, { error: 'Tester access required.' });
      const report = {
        facility: String(body.facility||'').trim().slice(0,160), sampleId: String(body.sampleId||'').trim().slice(0,100),
        collectedAt: String(body.collectedAt||'').slice(0,40), result: String(body.result||'').trim().slice(0,120),
        details: String(body.details||'').trim().slice(0,3000), submittedAt: new Date().toISOString(), submittedBy: user.name,
      };
      const pdfData = String(body.pdfData || '');
      if (pdfData && (!/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(pdfData) || pdfData.length > 1450000)) return reply(res, 400, { error: 'Attach a valid PDF report no larger than 1 MB.' });
      if (pdfData) report.pdfData = pdfData;
      if (!report.facility || !report.sampleId || !report.result || !report.details) return reply(res, 400, { error: 'Enter the testing facility, sample ID, result, and report details.' });
      const rows = await sql.query(`UPDATE parasight_home_test_orders SET report=$1::jsonb,status='completed',updated_at=NOW()
        WHERE id=$2 AND tester_id=$3 RETURNING id`, [JSON.stringify(report),String(body.orderId||''),user.id]);
      if (!rows.length) return reply(res, 404, { error: 'Assigned request not found.' });
      return reply(res, 200, { ok: true });
    }
    return reply(res, 404, { error: 'Not found.' });
  } catch (error) {
    console.error('Home test operation failed:', error?.message || 'unknown error');
    return reply(res, 500, { error: 'Could not complete the home test request.' });
  }
}
