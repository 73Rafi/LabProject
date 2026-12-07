import { forbidden, notFound, nowIso } from '../lib/util.js';
import { placeholders } from '../db/index.js';

// ctx = { db, user, school } — every service function receives it. All school
// data is filtered by ctx.user.school_id, which comes from the signed session,
// never from the request body.

export const MANAGERS = ['headteacher', 'staff'];
export const STAFF_ROLES = ['headteacher', 'staff', 'teacher'];

export const isManager = (user) => MANAGERS.includes(user.role);
export const isStaff = (user) => STAFF_ROLES.includes(user.role);

export function requireRole(ctx, ...roles) {
  if (!roles.includes(ctx.user.role)) throw forbidden();
}

export function audit(ctx, action, entity, entityId, detail) {
  ctx.db.run(
    'INSERT INTO audit_log (school_id, user_id, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ctx.user?.school_id ?? null,
    ctx.user?.id ?? null,
    action,
    entity ?? null,
    entityId ?? null,
    detail ? JSON.stringify(detail) : null,
    nowIso(),
  );
}

/** Gap-free per-school sequence (receipt numbers, invoice numbers, student IDs). */
export function nextCounter(db, schoolId, key) {
  db.run(
    'INSERT INTO counters (school_id, key, value) VALUES (?, ?, 1) ON CONFLICT (school_id, key) DO UPDATE SET value = value + 1',
    schoolId,
    key,
  );
  return db.get('SELECT value FROM counters WHERE school_id = ? AND key = ?', schoolId, key).value;
}

export const SECTION_SELECT = `
  SELECT sec.*, c.name AS class_name, c.name_bn AS class_name_bn, c.grade, c.monthly_fee, c.admission_fee,
         u.name AS class_teacher_name
  FROM sections sec
  JOIN classes c ON c.id = sec.class_id
  LEFT JOIN users u ON u.id = sec.class_teacher_id`;

export function loadSection(ctx, id) {
  const section = ctx.db.get(`${SECTION_SELECT} WHERE sec.id = ? AND sec.school_id = ?`, id, ctx.user.school_id);
  if (!section) throw notFound('Section not found.');
  return section;
}

export const sectionLabel = (s) => `${s.class_name} - ${s.section_name ?? s.name}`;

export const STUDENT_SELECT = `
  SELECT st.*, sec.name AS section_name, c.id AS class_id, c.name AS class_name, c.name_bn AS class_name_bn, c.grade
  FROM students st
  JOIN sections sec ON sec.id = st.section_id
  JOIN classes c ON c.id = sec.class_id`;

export function loadStudent(ctx, id) {
  const student = ctx.db.get(`${STUDENT_SELECT} WHERE st.id = ? AND st.school_id = ?`, id, ctx.user.school_id);
  if (!student) throw notFound('Student not found.');
  return student;
}

/** Student IDs a student/parent account may see; null means "not restricted" (staff). */
export function ownStudentIds(ctx) {
  const { user, db } = ctx;
  if (user.role === 'student') {
    return db.all('SELECT id FROM students WHERE user_id = ? AND school_id = ?', user.id, user.school_id).map((r) => r.id);
  }
  if (user.role === 'parent') {
    return db
      .all(
        'SELECT ps.student_id AS id FROM parent_students ps JOIN students st ON st.id = ps.student_id WHERE ps.parent_id = ? AND st.school_id = ?',
        user.id,
        user.school_id,
      )
      .map((r) => r.id);
  }
  return null;
}

/** Loads a student and checks the signed-in user may see them (own child / own record / staff). */
export function assertStudentAccess(ctx, studentId) {
  const student = loadStudent(ctx, studentId);
  const own = ownStudentIds(ctx);
  if (own && !own.includes(student.id)) throw forbidden('You can only view your own records.');
  return student;
}

export function teacherTeachesSection(ctx, sectionId) {
  return !!ctx.db.get(
    `SELECT 1 FROM sections WHERE id = ? AND class_teacher_id = ?
     UNION SELECT 1 FROM routine_slots WHERE section_id = ? AND teacher_id = ?`,
    sectionId,
    ctx.user.id,
    sectionId,
    ctx.user.id,
  );
}

/** Roll call: the section's class teacher, or the head teacher / office. */
export function canMarkAttendance(ctx, section) {
  return isManager(ctx.user) || section.class_teacher_id === ctx.user.id;
}

/** Marks entry: the teacher assigned to that subject in that section, or the head teacher / office. */
export function canEnterMarks(ctx, sectionId, subjectId) {
  if (isManager(ctx.user)) return true;
  if (ctx.user.role !== 'teacher') return false;
  return !!ctx.db.get(
    'SELECT 1 FROM routine_slots WHERE section_id = ? AND subject_id = ? AND teacher_id = ? LIMIT 1',
    sectionId,
    subjectId,
    ctx.user.id,
  );
}

export const weeklyOffDays = (school) =>
  String(school.weekly_off || '')
    .split(',')
    .filter((d) => d !== '')
    .map(Number);

/** SQL expression: outstanding due of a student (open invoices minus what was allocated to them). */
export const DUE_SQL = (studentAlias = 'st') => `(
  COALESCE((SELECT SUM(i.amount - i.discount + i.fine) FROM invoices i WHERE i.student_id = ${studentAlias}.id AND i.status = 'open'), 0)
  - COALESCE((SELECT SUM(a.amount) FROM allocations a JOIN invoices i ON i.id = a.invoice_id WHERE i.student_id = ${studentAlias}.id AND i.status = 'open'), 0)
)`;

export { placeholders };
