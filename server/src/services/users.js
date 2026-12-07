import { hashPassword, validatePasswordStrength } from '../lib/auth.js';
import { badRequest, conflict, forbidden, notFound, str, int, oneOf } from '../lib/util.js';
import { normalizeBdPhone } from '../domain/sms.js';
import { audit, requireRole, MANAGERS, placeholders } from './common.js';

// The head teacher account is created when DevLoop onboards a school; schools
// manage every other account themselves.
const SCHOOL_CREATABLE = ['staff', 'teacher', 'parent', 'student'];

export function listUsers(ctx, { role } = {}) {
  requireRole(ctx, ...MANAGERS);
  const rows = ctx.db.all(
    `SELECT id, name, name_bn, email, phone, role, status, last_login_at, created_at FROM users
     WHERE school_id = ? ${role ? 'AND role = ?' : ''} ORDER BY
       CASE role WHEN 'headteacher' THEN 0 WHEN 'staff' THEN 1 WHEN 'teacher' THEN 2 WHEN 'parent' THEN 3 ELSE 4 END, name`,
    ...(role ? [ctx.user.school_id, role] : [ctx.user.school_id]),
  );
  const links = ctx.db.all(
    `SELECT ps.parent_id AS user_id, st.id, st.name, st.student_code FROM parent_students ps
     JOIN students st ON st.id = ps.student_id WHERE st.school_id = ?
     UNION ALL
     SELECT st.user_id AS user_id, st.id, st.name, st.student_code FROM students st WHERE st.school_id = ? AND st.user_id IS NOT NULL`,
    ctx.user.school_id,
    ctx.user.school_id,
  );
  const periods = ctx.db.all(
    'SELECT teacher_id, COUNT(*) AS periods FROM routine_slots WHERE school_id = ? AND teacher_id IS NOT NULL GROUP BY teacher_id',
    ctx.user.school_id,
  );
  const load = new Map(periods.map((p) => [p.teacher_id, p.periods]));
  return rows.map((u) => ({
    ...u,
    students: links.filter((l) => l.user_id === u.id).map(({ id, name, student_code }) => ({ id, name, student_code })),
    weekly_periods: ['teacher', 'headteacher'].includes(u.role) ? load.get(u.id) ?? 0 : undefined,
  }));
}

function validateStudentLinks(ctx, role, studentIds) {
  const ids = [...new Set((studentIds ?? []).map((v) => int(v, 'Student')))];
  if (role === 'parent' && ids.length === 0) throw badRequest('Link at least one student to a parent account.');
  if (role === 'student' && ids.length !== 1) throw badRequest('A student account must be linked to exactly one student.');
  if (!ids.length) return ids;
  const found = ctx.db.all(
    `SELECT id, user_id FROM students WHERE school_id = ? AND id IN (${placeholders(ids)})`,
    ctx.user.school_id,
    ...ids,
  );
  if (found.length !== ids.length) throw badRequest('One or more linked students were not found in this school.');
  return ids;
}

function assertCanManage(ctx, target) {
  if (!target || target.school_id !== ctx.user.school_id) throw notFound('User not found.');
  if (target.role === 'headteacher' && ctx.user.role !== 'headteacher') {
    throw forbidden('Only the head teacher can change the head teacher account.');
  }
}

export function createUser(ctx, input) {
  requireRole(ctx, ...MANAGERS);
  const role = oneOf(input.role, 'Role', SCHOOL_CREATABLE);
  if (role === 'staff' && ctx.user.role !== 'headteacher') throw forbidden('Only the head teacher can create office staff accounts.');
  const name = str(input.name, 'Name', { max: 100 });
  const nameBn = str(input.name_bn, 'Bangla name', { optional: true, max: 100 });
  const email = str(input.email, 'Email', { max: 120 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Enter a valid email address.');
  const phone = input.phone ? normalizeBdPhone(input.phone) : null;
  if (input.phone && !phone) throw badRequest('Phone must be a valid Bangladeshi mobile number (01XXXXXXXXX).');
  const weak = validatePasswordStrength(input.password);
  if (weak) throw badRequest(weak);
  if (ctx.db.get('SELECT 1 FROM users WHERE email = ?', email)) throw conflict('An account with this email already exists.');
  const studentIds = validateStudentLinks(ctx, role, input.student_ids);

  return ctx.db.tx(() => {
    const { id } = ctx.db.run(
      'INSERT INTO users (school_id, name, name_bn, email, phone, role, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ctx.user.school_id,
      name,
      nameBn,
      email,
      phone,
      role,
      hashPassword(input.password),
    );
    linkStudents(ctx, id, role, studentIds);
    audit(ctx, 'user.create', 'user', id, { role, email });
    return { id };
  });
}

function linkStudents(ctx, userId, role, studentIds) {
  if (role === 'parent') {
    ctx.db.run('DELETE FROM parent_students WHERE parent_id = ?', userId);
    for (const sid of studentIds) ctx.db.run('INSERT INTO parent_students (parent_id, student_id) VALUES (?, ?)', userId, sid);
  }
  if (role === 'student') {
    const sid = studentIds[0];
    const taken = ctx.db.get('SELECT user_id FROM students WHERE id = ?', sid);
    if (taken.user_id && taken.user_id !== userId) throw conflict('That student already has a login account.');
    ctx.db.run('UPDATE students SET user_id = NULL WHERE user_id = ?', userId);
    ctx.db.run('UPDATE students SET user_id = ? WHERE id = ?', userId, sid);
  }
}

export function updateUser(ctx, id, input) {
  requireRole(ctx, ...MANAGERS);
  const target = ctx.db.get('SELECT * FROM users WHERE id = ?', id);
  assertCanManage(ctx, target);

  const name = input.name !== undefined ? str(input.name, 'Name', { max: 100 }) : target.name;
  const nameBn = input.name_bn !== undefined ? str(input.name_bn, 'Bangla name', { optional: true, max: 100 }) : target.name_bn;
  let phone = target.phone;
  if (input.phone !== undefined) {
    phone = input.phone ? normalizeBdPhone(input.phone) : null;
    if (input.phone && !phone) throw badRequest('Phone must be a valid Bangladeshi mobile number (01XXXXXXXXX).');
  }
  let status = target.status;
  if (input.status !== undefined) {
    status = oneOf(input.status, 'Status', ['active', 'disabled']);
    if (target.id === ctx.user.id && status === 'disabled') throw badRequest('You cannot disable your own account.');
  }

  return ctx.db.tx(() => {
    ctx.db.run(
      // Disabling an account also bumps token_version so open sessions end immediately.
      'UPDATE users SET name = ?, name_bn = ?, phone = ?, status = ?, token_version = token_version + ? WHERE id = ?',
      name,
      nameBn,
      phone,
      status,
      status !== target.status ? 1 : 0,
      id,
    );
    if (input.student_ids !== undefined && ['parent', 'student'].includes(target.role)) {
      linkStudents(ctx, id, target.role, validateStudentLinks(ctx, target.role, input.student_ids));
    }
    audit(ctx, 'user.update', 'user', id, { status });
    return { id };
  });
}

export function resetPassword(ctx, id, { password }) {
  requireRole(ctx, ...MANAGERS);
  const target = ctx.db.get('SELECT * FROM users WHERE id = ?', id);
  assertCanManage(ctx, target);
  const weak = validatePasswordStrength(password);
  if (weak) throw badRequest(weak);
  ctx.db.run(
    'UPDATE users SET password_hash = ?, token_version = token_version + 1, failed_logins = 0, locked_until = NULL WHERE id = ?',
    hashPassword(password),
    id,
  );
  audit(ctx, 'user.reset_password', 'user', id);
  return { id };
}
