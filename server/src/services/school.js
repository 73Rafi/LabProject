import { badRequest, conflict, notFound, str, int, bool } from '../lib/util.js';
import { audit, requireRole, isStaff, isManager, SECTION_SELECT } from './common.js';
import { myStudents } from './students.js';
import { validateRoutineTimes } from './routine.js';

/** Everything the UI needs to render menus and pickers for the signed-in user. */
export function getMeta(ctx) {
  const s = ctx.school;
  const school = {
    id: s.id,
    name: s.name,
    name_bn: s.name_bn,
    eiin: s.eiin,
    address: s.address,
    phone: s.phone,
    academic_year: s.academic_year,
    weekly_off: s.weekly_off,
    periods: JSON.parse(s.periods),
    ...(isManager(ctx.user)
      ? {
          due_day: s.due_day,
          late_fine: s.late_fine,
          min_attendance: s.min_attendance,
          sms_on_absent: !!s.sms_on_absent,
          sms_on_result: !!s.sms_on_result,
          sms_on_payment: !!s.sms_on_payment,
          rate_per_student: s.rate_per_student,
        }
      : {}),
  };
  if (!isStaff(ctx.user)) return { school, children: myStudents(ctx) };

  const classes = ctx.db.all('SELECT * FROM classes WHERE school_id = ? ORDER BY grade', s.id);
  const sections = ctx.db.all(
    `${SECTION_SELECT} WHERE sec.school_id = ? ORDER BY c.grade, sec.name`,
    s.id,
  ).map((sec) => ({
    id: sec.id,
    class_id: sec.class_id,
    name: sec.name,
    class_name: sec.class_name,
    capacity: sec.capacity,
    class_teacher_id: sec.class_teacher_id,
    class_teacher_name: sec.class_teacher_name,
    students: ctx.db.get("SELECT COUNT(*) AS n FROM students WHERE section_id = ? AND status = 'active'", sec.id).n,
  }));
  const subjects = ctx.db.all('SELECT * FROM subjects WHERE school_id = ? ORDER BY class_id, sort, id', s.id);
  const teachers = ctx.db.all(
    "SELECT id, name, name_bn FROM users WHERE school_id = ? AND role IN ('teacher', 'headteacher') AND status = 'active' ORDER BY name",
    s.id,
  );
  const mySections =
    ctx.user.role === 'teacher'
      ? ctx.db
          .all(
            `SELECT id FROM sections WHERE class_teacher_id = ? UNION SELECT section_id FROM routine_slots WHERE teacher_id = ?`,
            ctx.user.id,
            ctx.user.id,
          )
          .map((r) => r.id)
      : sections.map((x) => x.id);
  return { school, classes, sections, subjects, teachers, my_section_ids: mySections };
}

export function updateSettings(ctx, input) {
  requireRole(ctx, 'headteacher');
  const s = ctx.school;
  const pick = (k) => (input[k] !== undefined ? input[k] : s[k]);
  const name = str(pick('name'), 'School name', { max: 150 });
  const nameBn = str(pick('name_bn'), 'Bangla school name', { optional: true, max: 150 });
  const address = str(pick('address'), 'Address', { optional: true, max: 250 });
  const phone = str(pick('phone'), 'Phone', { optional: true, max: 30 });
  const dueDay = int(pick('due_day'), 'Fee due day', { min: 1, max: 28 });
  const lateFine = int(pick('late_fine'), 'Late fine', { min: 0, max: 2000 });
  const minAttendance = int(pick('min_attendance'), 'Minimum attendance', { min: 50, max: 100 });
  const academicYear = int(pick('academic_year'), 'Academic year', { min: 2000, max: 2100 });
  let weeklyOff = s.weekly_off;
  if (input.weekly_off !== undefined) {
    const days = [...new Set(String(input.weekly_off).split(',').filter(Boolean).map((d) => int(d, 'Weekly holiday', { min: 0, max: 6 })))];
    if (days.length > 2) throw badRequest('At most two weekly holidays are allowed.');
    weeklyOff = days.join(',');
  }
  let periods = s.periods;
  if (input.periods !== undefined) {
    if (!Array.isArray(input.periods) || input.periods.length < 1 || input.periods.length > 10) {
      throw badRequest('Define between 1 and 10 periods.');
    }
    for (const p of input.periods) {
      if (!/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(p) || p.slice(0, 5) >= p.slice(6)) {
        throw badRequest(`Period time "${p}" must look like 09:00-09:45.`);
      }
    }
    const maxUsed = ctx.db.get('SELECT MAX(period) AS m FROM routine_slots WHERE school_id = ?', s.id).m ?? 0;
    if (input.periods.length < maxUsed) throw conflict(`The routine already uses period ${maxUsed}. Clear those slots first.`);
    validateRoutineTimes(ctx, input.periods);
    periods = JSON.stringify(input.periods);
  }
  ctx.db.run(
    `UPDATE schools SET name = ?, name_bn = ?, address = ?, phone = ?, due_day = ?, late_fine = ?, min_attendance = ?,
       academic_year = ?, weekly_off = ?, periods = ?, sms_on_absent = ?, sms_on_result = ?, sms_on_payment = ? WHERE id = ?`,
    name,
    nameBn,
    address,
    phone,
    dueDay,
    lateFine,
    minAttendance,
    academicYear,
    weeklyOff,
    periods,
    input.sms_on_absent !== undefined ? (bool(input.sms_on_absent) ? 1 : 0) : s.sms_on_absent,
    input.sms_on_result !== undefined ? (bool(input.sms_on_result) ? 1 : 0) : s.sms_on_result,
    input.sms_on_payment !== undefined ? (bool(input.sms_on_payment) ? 1 : 0) : s.sms_on_payment,
    s.id,
  );
  audit(ctx, 'school.settings', 'school', s.id);
  return { ok: true };
}

export function updateClass(ctx, id, input) {
  requireRole(ctx, 'headteacher');
  const cls = ctx.db.get('SELECT * FROM classes WHERE id = ? AND school_id = ?', id, ctx.user.school_id);
  if (!cls) throw notFound('Class not found.');
  const monthly = input.monthly_fee !== undefined ? int(input.monthly_fee, 'Monthly fee', { min: 0, max: 50000 }) : cls.monthly_fee;
  const admission = input.admission_fee !== undefined ? int(input.admission_fee, 'Admission fee', { min: 0, max: 200000 }) : cls.admission_fee;
  // Fee changes apply to future billing runs only; invoices already issued are never rewritten.
  ctx.db.run('UPDATE classes SET monthly_fee = ?, admission_fee = ? WHERE id = ?', monthly, admission, id);
  audit(ctx, 'class.fees', 'class', id, { from: [cls.monthly_fee, cls.admission_fee], to: [monthly, admission] });
  return { id };
}

export function updateSection(ctx, id, input) {
  requireRole(ctx, 'headteacher', 'staff');
  const sec = ctx.db.get('SELECT * FROM sections WHERE id = ? AND school_id = ?', id, ctx.user.school_id);
  if (!sec) throw notFound('Section not found.');
  let capacity = sec.capacity;
  if (input.capacity !== undefined) {
    capacity = int(input.capacity, 'Capacity', { min: 1, max: 200 });
    const n = ctx.db.get("SELECT COUNT(*) AS n FROM students WHERE section_id = ? AND status = 'active'", id).n;
    if (capacity < n) throw conflict(`The section already has ${n} students; capacity cannot be lower.`);
  }
  let teacherId = sec.class_teacher_id;
  if (input.class_teacher_id !== undefined) {
    teacherId = int(input.class_teacher_id, 'Class teacher', { optional: true });
    if (teacherId) {
      const t = ctx.db.get(
        "SELECT id FROM users WHERE id = ? AND school_id = ? AND role IN ('teacher', 'headteacher') AND status = 'active'",
        teacherId,
        ctx.user.school_id,
      );
      if (!t) throw badRequest('Choose an active teacher.');
      const other = ctx.db.get(
        `SELECT sec.name, c.name AS class_name FROM sections sec JOIN classes c ON c.id = sec.class_id
         WHERE sec.class_teacher_id = ? AND sec.id != ?`,
        teacherId,
        id,
      );
      if (other) throw conflict(`This teacher is already class teacher of ${other.class_name}-${other.name}.`);
    }
  }
  ctx.db.run('UPDATE sections SET capacity = ?, class_teacher_id = ? WHERE id = ?', capacity, teacherId, id);
  audit(ctx, 'section.update', 'section', id, { capacity, class_teacher_id: teacherId });
  return { id };
}

export function auditLog(ctx, { limit } = {}) {
  requireRole(ctx, 'headteacher');
  const n = int(limit, 'Limit', { optional: true, min: 1, max: 500 }) ?? 200;
  return ctx.db.all(
    `SELECT a.id, a.action, a.entity, a.entity_id, a.detail, a.created_at, u.name AS user_name, u.role AS user_role
     FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE a.school_id = ? ORDER BY a.id DESC LIMIT ?`,
    ctx.user.school_id,
    n,
  );
}
