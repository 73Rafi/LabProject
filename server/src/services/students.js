import { badRequest, conflict, forbidden, str, int, oneOf, date as dateArg, todayDhaka, currentPeriod, addDays, pad } from '../lib/util.js';
import { normalizeBdPhone } from '../domain/sms.js';
import { attendanceStats } from '../domain/attendance.js';
import {
  audit,
  requireRole,
  isManager,
  MANAGERS,
  STAFF_ROLES,
  loadSection,
  loadStudent,
  assertStudentAccess,
  nextCounter,
  DUE_SQL,
  STUDENT_SELECT,
} from './common.js';
import { insertInvoice, billTuition, applyCredit, studentBalance } from './fees.js';

const GENDERS = ['male', 'female', 'other'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export function listStudents(ctx, { section_id, class_id, q, status } = {}) {
  requireRole(ctx, ...STAFF_ROLES);
  const filters = ['st.school_id = ?'];
  const params = [ctx.user.school_id];
  const s = status ?? 'active';
  if (s !== 'all') {
    filters.push('st.status = ?');
    params.push(oneOf(s, 'Status', ['active', 'left', 'graduated']));
  }
  if (section_id) {
    filters.push('st.section_id = ?');
    params.push(int(section_id, 'Section'));
  }
  if (class_id) {
    filters.push('c.id = ?');
    params.push(int(class_id, 'Class'));
  }
  if (q) {
    filters.push('(st.name LIKE ? OR st.name_bn LIKE ? OR st.student_code LIKE ? OR st.guardian_phone LIKE ?)');
    const like = `%${String(q).trim()}%`;
    params.push(like, like, like, like);
  }
  const year = String(ctx.school.academic_year);
  const rows = ctx.db.all(
    `SELECT st.id, st.student_code, st.name, st.name_bn, st.gender, st.roll, st.guardian_name, st.guardian_phone,
            st.status, st.discount_pct, st.admission_date, sec.id AS section_id, sec.name AS section_name,
            c.id AS class_id, c.name AS class_name, c.grade,
            ${DUE_SQL('st')} AS due,
            (SELECT ROUND(100.0 * SUM(a.status IN ('P','L')) / NULLIF(SUM(a.status IN ('P','L','A')), 0), 1)
               FROM attendance a WHERE a.student_id = st.id AND substr(a.date, 1, 4) = ?) AS attendance_pct
     FROM students st JOIN sections sec ON sec.id = st.section_id JOIN classes c ON c.id = sec.class_id
     WHERE ${filters.join(' AND ')}
     ORDER BY c.grade, sec.name, st.roll`,
    year,
    ...params,
  );
  // Teachers see academic data, not family finances.
  if (!isManager(ctx.user)) rows.forEach((r) => delete r.due);
  return rows;
}

export function getStudent(ctx, id) {
  const student = assertStudentAccess(ctx, id);
  const year = String(ctx.school.academic_year);
  const statuses = ctx.db
    .all('SELECT status FROM attendance WHERE student_id = ? AND substr(date, 1, 4) = ? ORDER BY date', student.id, year)
    .map((r) => r.status);
  const guardians = ctx.db.all(
    `SELECT u.id, u.name, u.email, u.phone FROM parent_students ps JOIN users u ON u.id = ps.parent_id WHERE ps.student_id = ?`,
    student.id,
  );
  const latestResult = ctx.db.get(
    `SELECT r.gpa, r.grade, r.passed, r.section_position, r.class_position, e.id AS exam_id, e.name AS exam_name, e.year
     FROM results r JOIN exams e ON e.id = r.exam_id
     WHERE r.student_id = ? AND e.status = 'published' ORDER BY e.published_at DESC LIMIT 1`,
    student.id,
  );
  const showFinance = isManager(ctx.user) || ['student', 'parent'].includes(ctx.user.role);
  return {
    ...student,
    guardians,
    attendance: attendanceStats(statuses),
    latest_result: latestResult ?? null,
    balance: showFinance ? studentBalance(ctx.db, student.id) : undefined,
    has_login: !!student.user_id,
  };
}

function readProfile(input, current = {}) {
  const pick = (k) => (input[k] !== undefined ? input[k] : current[k]);
  const name = str(pick('name'), 'Student name', { max: 100 });
  const nameBn = str(pick('name_bn'), 'Bangla name', { optional: true, max: 100 });
  const gender = oneOf(pick('gender'), 'Gender', GENDERS);
  const dob = dateArg(pick('dob'), 'Date of birth', { optional: true });
  if (dob) {
    const age = (Date.parse(todayDhaka()) - Date.parse(dob)) / (365.25 * 86400_000);
    if (age < 4 || age > 25) throw badRequest('Date of birth gives an age outside 4–25 years. Please check it.');
  }
  const bloodGroup = pick('blood_group') ? oneOf(pick('blood_group'), 'Blood group', BLOOD_GROUPS) : null;
  const religion = str(pick('religion'), 'Religion', { optional: true, max: 30 });
  const guardianName = str(pick('guardian_name'), 'Guardian name', { max: 100 });
  const guardianRelation = str(pick('guardian_relation'), 'Guardian relation', { optional: true, max: 30 });
  const guardianPhone = normalizeBdPhone(pick('guardian_phone'));
  if (!guardianPhone) throw badRequest('Guardian phone must be a valid Bangladeshi mobile number (01XXXXXXXXX). SMS alerts go to this number.');
  const address = str(pick('address'), 'Address', { optional: true, max: 250 });
  return { name, nameBn, gender, dob, bloodGroup, religion, guardianName, guardianRelation, guardianPhone, address };
}

function readDiscount(ctx, input, current = {}) {
  const pct = input.discount_pct !== undefined ? int(input.discount_pct || 0, 'Discount', { min: 0, max: 100 }) : current.discount_pct ?? 0;
  const reason = input.discount_reason !== undefined ? str(input.discount_reason, 'Discount reason', { optional: true, max: 120 }) : current.discount_reason ?? null;
  if (pct > 0 && !reason) throw badRequest('Give a reason for the discount (e.g. scholarship, sibling, staff child).');
  if (pct !== (current.discount_pct ?? 0) && current.id && ctx.user.role !== 'headteacher') {
    throw forbidden('Only the head teacher can change a fee discount.');
  }
  return { pct, reason: pct > 0 ? reason : null };
}

function activeCount(ctx, sectionId) {
  return ctx.db.get("SELECT COUNT(*) AS n FROM students WHERE section_id = ? AND status = 'active'", sectionId).n;
}

function nextRoll(ctx, sectionId) {
  return ctx.db.get("SELECT COALESCE(MAX(roll), 0) + 1 AS r FROM students WHERE section_id = ? AND status = 'active'", sectionId).r;
}

function assertRollFree(ctx, sectionId, roll, exceptId = 0) {
  const taken = ctx.db.get(
    "SELECT name FROM students WHERE section_id = ? AND roll = ? AND status = 'active' AND id != ?",
    sectionId,
    roll,
    exceptId,
  );
  if (taken) throw conflict(`Roll ${roll} is already given to ${taken.name} in this section.`);
}

export function admitStudent(ctx, input) {
  requireRole(ctx, ...MANAGERS);
  const section = loadSection(ctx, int(input.section_id, 'Section'));
  const p = readProfile(input);
  const discount = readDiscount(ctx, input);
  if (discount.pct > 0 && ctx.user.role !== 'headteacher') throw forbidden('Only the head teacher can approve a fee discount.');
  const admissionDate = dateArg(input.admission_date, 'Admission date', { optional: true }) ?? todayDhaka();
  if (admissionDate > todayDhaka()) throw badRequest('Admission date cannot be in the future.');

  if (activeCount(ctx, section.id) >= section.capacity) {
    throw conflict(`${section.class_name} - ${section.name} is full (${section.capacity} seats). Choose another section or raise the capacity.`);
  }
  const duplicate = ctx.db.get(
    "SELECT student_code FROM students WHERE school_id = ? AND status = 'active' AND lower(name) = lower(?) AND guardian_phone = ? AND COALESCE(dob, '') = COALESCE(?, '')",
    ctx.user.school_id,
    p.name,
    p.guardianPhone,
    p.dob,
  );
  if (duplicate && !input.confirm_duplicate) {
    throw conflict(`This looks like a duplicate of student ${duplicate.student_code} (same name, date of birth and guardian phone).`, {
      duplicate: duplicate.student_code,
    });
  }

  return ctx.db.tx(() => {
    const roll = input.roll ? int(input.roll, 'Roll', { min: 1, max: 999 }) : nextRoll(ctx, section.id);
    assertRollFree(ctx, section.id, roll);
    const year = admissionDate.slice(0, 4);
    const code = `STD-${year}-${pad(nextCounter(ctx.db, ctx.user.school_id, `student:${year}`), 4)}`;
    const { id } = ctx.db.run(
      `INSERT INTO students (school_id, student_code, name, name_bn, gender, dob, blood_group, religion, section_id, roll,
         guardian_name, guardian_relation, guardian_phone, address, admission_date, discount_pct, discount_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ctx.user.school_id,
      code,
      p.name,
      p.nameBn,
      p.gender,
      p.dob,
      p.bloodGroup,
      p.religion,
      section.id,
      roll,
      p.guardianName,
      p.guardianRelation,
      p.guardianPhone,
      p.address,
      admissionDate,
      discount.pct,
      discount.reason,
    );

    const invoices = [];
    if (section.admission_fee > 0 && input.charge_admission_fee !== false) {
      invoices.push(
        insertInvoice(ctx, {
          studentId: id,
          kind: 'admission',
          description: `Admission fee — ${section.class_name}`,
          amount: section.admission_fee,
          dueDate: addDays(admissionDate, 7),
        }),
      );
    }
    // If this month's tuition has already been billed school-wide, bill the new student too.
    const period = currentPeriod();
    const monthBilled = ctx.db.get(
      "SELECT 1 FROM invoices WHERE school_id = ? AND kind = 'tuition' AND period = ? LIMIT 1",
      ctx.user.school_id,
      period,
    );
    if (monthBilled) {
      const inv = billTuition(ctx, { id, monthly_fee: section.monthly_fee, discount_pct: discount.pct }, period);
      if (inv) invoices.push(inv);
    }
    applyCredit(ctx.db, id);
    audit(ctx, 'student.admit', 'student', id, { code, section: section.id });
    return { id, student_code: code, roll, invoices_created: invoices.length };
  });
}

export function updateStudent(ctx, id, input) {
  requireRole(ctx, ...MANAGERS);
  const current = loadStudent(ctx, id);
  const p = readProfile(input, current);
  const discount = readDiscount(ctx, input, current);

  return ctx.db.tx(() => {
    let sectionId = current.section_id;
    let roll = current.roll;
    if (input.section_id !== undefined && Number(input.section_id) !== current.section_id) {
      const target = loadSection(ctx, int(input.section_id, 'Section'));
      if (activeCount(ctx, target.id) >= target.capacity) throw conflict(`${target.class_name} - ${target.name} is full.`);
      const hasMarks = ctx.db.get(
        "SELECT 1 FROM marks m JOIN exams e ON e.id = m.exam_id WHERE m.student_id = ? AND e.status = 'draft' LIMIT 1",
        id,
      );
      if (hasMarks && target.class_id !== current.class_id) {
        throw conflict('This student has marks in an unpublished exam. Publish or clear them before changing class.');
      }
      sectionId = target.id;
      roll = nextRoll(ctx, target.id);
    }
    if (input.roll !== undefined && input.roll !== '' && Number(input.roll) !== current.roll) {
      roll = int(input.roll, 'Roll', { min: 1, max: 999 });
    }
    assertRollFree(ctx, sectionId, roll, id);
    ctx.db.run(
      `UPDATE students SET name = ?, name_bn = ?, gender = ?, dob = ?, blood_group = ?, religion = ?, guardian_name = ?,
         guardian_relation = ?, guardian_phone = ?, address = ?, discount_pct = ?, discount_reason = ?, section_id = ?, roll = ?
       WHERE id = ?`,
      p.name,
      p.nameBn,
      p.gender,
      p.dob,
      p.bloodGroup,
      p.religion,
      p.guardianName,
      p.guardianRelation,
      p.guardianPhone,
      p.address,
      discount.pct,
      discount.reason,
      sectionId,
      roll,
      id,
    );
    audit(ctx, 'student.update', 'student', id, {
      section_changed: sectionId !== current.section_id,
      discount: discount.pct !== current.discount_pct ? discount.pct : undefined,
    });
    return { id, roll, section_id: sectionId };
  });
}

/** Marks a student as left (transfer certificate). Outstanding dues block it unless the head teacher overrides. */
export function setStudentStatus(ctx, id, input) {
  requireRole(ctx, ...MANAGERS);
  const student = loadStudent(ctx, id);
  const status = oneOf(input.status, 'Status', ['active', 'left']);
  if (status === student.status) return { id, status };
  if (status === 'left') {
    const reason = str(input.reason, 'Reason', { min: 3, max: 200 });
    const { due } = studentBalance(ctx.db, id);
    if (due > 0 && !(input.override_dues && ctx.user.role === 'headteacher')) {
      throw conflict(`This student still owes ৳${due}. Clear the dues first (or the head teacher can override).`, { due });
    }
    ctx.db.run("UPDATE students SET status = 'left', left_reason = ? WHERE id = ?", reason, id);
    audit(ctx, 'student.leave', 'student', id, { reason, due });
  } else {
    if (activeCount(ctx, student.section_id) >= ctx.db.get('SELECT capacity FROM sections WHERE id = ?', student.section_id).capacity) {
      throw conflict('The section is full; move the student to another section first.');
    }
    const roll = nextRoll(ctx, student.section_id);
    ctx.db.run("UPDATE students SET status = 'active', left_reason = NULL, roll = ? WHERE id = ?", roll, id);
    audit(ctx, 'student.readmit', 'student', id);
  }
  return { id, status };
}

export function myStudents(ctx) {
  // For student / parent accounts: the children they can see.
  const rows =
    ctx.user.role === 'student'
      ? ctx.db.all(`${STUDENT_SELECT} WHERE st.user_id = ? AND st.school_id = ?`, ctx.user.id, ctx.user.school_id)
      : ctx.db.all(
          `${STUDENT_SELECT} JOIN parent_students ps ON ps.student_id = st.id WHERE ps.parent_id = ? AND st.school_id = ? ORDER BY c.grade DESC`,
          ctx.user.id,
          ctx.user.school_id,
        );
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    name_bn: s.name_bn,
    student_code: s.student_code,
    class_id: s.class_id,
    class_name: s.class_name,
    section_id: s.section_id,
    section_name: s.section_name,
    roll: s.roll,
    status: s.status,
  }));
}
