import { hashPassword, validatePasswordStrength } from '../lib/auth.js';
import { badRequest, conflict, notFound, str, int, oneOf, period as periodArg, currentPeriod, nowIso } from '../lib/util.js';
import { audit, requireRole } from './common.js';
import { provisionStructure, DEFAULT_CLASSES } from './template.js';

// DevLoop platform administration (role: superadmin). Revenue model from the
// business plan: BDT 12 per active student per month, all modules included.

export function platformOverview(ctx) {
  requireRole(ctx, 'superadmin');
  const schools = ctx.db.all(
    `SELECT s.id, s.name, s.name_bn, s.eiin, s.address, s.status, s.rate_per_student, s.created_at,
            (SELECT COUNT(*) FROM students st WHERE st.school_id = s.id AND st.status = 'active') AS students,
            (SELECT COUNT(*) FROM users u WHERE u.school_id = s.id AND u.status = 'active') AS users,
            (SELECT u.name FROM users u WHERE u.school_id = s.id AND u.role = 'headteacher' LIMIT 1) AS head_name,
            (SELECT u.email FROM users u WHERE u.school_id = s.id AND u.role = 'headteacher' LIMIT 1) AS head_email,
            (SELECT COUNT(*) FROM sms_outbox o WHERE o.school_id = s.id AND substr(o.created_at, 1, 7) = ?) AS sms_month,
            (SELECT COALESCE(SUM(amount), 0) FROM subscription_invoices si WHERE si.school_id = s.id AND si.status = 'unpaid') AS unpaid
     FROM schools s ORDER BY s.id`,
    currentPeriod(),
  ).map((s) => ({ ...s, mrr: s.status === 'active' ? s.students * s.rate_per_student : 0 }));
  const invoices = ctx.db.all(
    `SELECT si.*, s.name AS school_name FROM subscription_invoices si JOIN schools s ON s.id = si.school_id
     ORDER BY si.period DESC, s.name LIMIT 200`,
  );
  const active = schools.filter((s) => s.status === 'active');
  const collected = ctx.db.get("SELECT COALESCE(SUM(amount), 0) AS v FROM subscription_invoices WHERE status = 'paid'").v;
  const outstanding = ctx.db.get("SELECT COALESCE(SUM(amount), 0) AS v FROM subscription_invoices WHERE status = 'unpaid'").v;
  return {
    totals: {
      schools: schools.length,
      active_schools: active.length,
      students: active.reduce((a, s) => a + s.students, 0),
      mrr: active.reduce((a, s) => a + s.mrr, 0),
      arr: active.reduce((a, s) => a + s.mrr, 0) * 12,
      collected,
      outstanding,
    },
    schools,
    invoices,
    // Targets from the approved business case (Year 1–3 rollout).
    business_case: {
      investment: 935000,
      targets: [
        { year: 1, schools: 5, students: 4000, revenue: 576000 },
        { year: 2, schools: 12, students: 9600, revenue: 1382400 },
        { year: 3, schools: 20, students: 16000, revenue: 2304000 },
      ],
    },
  };
}

export function onboardSchool(ctx, input) {
  requireRole(ctx, 'superadmin');
  const name = str(input.name, 'School name', { max: 150 });
  const nameBn = str(input.name_bn, 'Bangla name', { optional: true, max: 150 });
  const eiin = str(input.eiin, 'EIIN', { optional: true, max: 10 });
  if (eiin && !/^\d{6}$/.test(eiin)) throw badRequest('EIIN must be a 6-digit number.');
  const address = str(input.address, 'Address', { optional: true, max: 250 });
  const phone = str(input.phone, 'Phone', { optional: true, max: 30 });
  const rate = int(input.rate_per_student ?? 12, 'Rate per student', { min: 1, max: 100 });
  const headName = str(input.head_name, 'Head teacher name', { max: 100 });
  const headEmail = str(input.head_email, 'Head teacher email', { max: 120 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(headEmail)) throw badRequest('Enter a valid head teacher email.');
  const weak = validatePasswordStrength(input.head_password);
  if (weak) throw badRequest(weak);
  if (ctx.db.get('SELECT 1 FROM users WHERE email = ?', headEmail)) throw conflict('An account with this email already exists.');
  if (eiin && ctx.db.get('SELECT 1 FROM schools WHERE eiin = ?', eiin)) throw conflict('A school with this EIIN is already registered.');

  return ctx.db.tx(() => {
    const year = Number(currentPeriod().slice(0, 4));
    const { id } = ctx.db.run(
      'INSERT INTO schools (name, name_bn, eiin, address, phone, rate_per_student, academic_year) VALUES (?, ?, ?, ?, ?, ?, ?)',
      name,
      nameBn,
      eiin,
      address,
      phone,
      rate,
      year,
    );
    provisionStructure(ctx.db, id, DEFAULT_CLASSES);
    ctx.db.run(
      "INSERT INTO users (school_id, name, email, role, password_hash) VALUES (?, ?, ?, 'headteacher', ?)",
      id,
      headName,
      headEmail,
      hashPassword(input.head_password),
    );
    audit(ctx, 'platform.onboard', 'school', id, { name });
    return { id };
  });
}

export function setSchoolStatus(ctx, id, { status }) {
  requireRole(ctx, 'superadmin');
  const s = ctx.db.get('SELECT id FROM schools WHERE id = ?', id);
  if (!s) throw notFound('School not found.');
  const value = oneOf(status, 'Status', ['active', 'suspended']);
  ctx.db.run('UPDATE schools SET status = ? WHERE id = ?', value, id);
  audit(ctx, 'platform.school_status', 'school', id, { status: value });
  return { id, status: value };
}

/** Monthly subscription invoices: active students × the school's rate. Idempotent per school and month. */
export function generateSubscriptionInvoices(ctx, { period }) {
  requireRole(ctx, 'superadmin');
  const p = periodArg(period ?? currentPeriod());
  const schools = ctx.db.all(
    `SELECT s.id, s.rate_per_student, (SELECT COUNT(*) FROM students st WHERE st.school_id = s.id AND st.status = 'active') AS students
     FROM schools s WHERE s.status = 'active'`,
  );
  return ctx.db.tx(() => {
    let created = 0;
    let amount = 0;
    for (const s of schools) {
      if (ctx.db.get('SELECT 1 FROM subscription_invoices WHERE school_id = ? AND period = ?', s.id, p)) continue;
      if (!s.students) continue;
      const total = s.students * s.rate_per_student;
      ctx.db.run(
        'INSERT INTO subscription_invoices (school_id, period, active_students, rate, amount) VALUES (?, ?, ?, ?, ?)',
        s.id,
        p,
        s.students,
        s.rate_per_student,
        total,
      );
      created += 1;
      amount += total;
    }
    audit(ctx, 'platform.billing', null, null, { period: p, created, amount });
    return { period: p, created, amount };
  });
}

export function markSubscriptionPaid(ctx, id, { reference }) {
  requireRole(ctx, 'superadmin');
  const inv = ctx.db.get('SELECT * FROM subscription_invoices WHERE id = ?', id);
  if (!inv) throw notFound('Invoice not found.');
  if (inv.status === 'paid') throw conflict('Invoice is already paid.');
  const ref = str(reference, 'Payment reference', { max: 60 });
  ctx.db.run("UPDATE subscription_invoices SET status = 'paid', paid_at = ?, reference = ? WHERE id = ?", nowIso(), ref, id);
  audit(ctx, 'platform.billing_paid', 'subscription_invoice', id, { reference: ref });
  return { id };
}
