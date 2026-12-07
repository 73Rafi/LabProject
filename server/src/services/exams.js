import { badRequest, conflict, forbidden, notFound, str, int, num, bool, nowIso } from '../lib/util.js';
import { evaluateSubject, computeGpa, rankResults, subjectFullMarks, GRADE_SCALE } from '../domain/grading.js';
import { attendanceStats } from '../domain/attendance.js';
import {
  audit,
  requireRole,
  isStaff,
  MANAGERS,
  STAFF_ROLES,
  loadSection,
  assertStudentAccess,
  canEnterMarks,
  ownStudentIds,
  placeholders,
} from './common.js';
import { queueSms } from './sms.js';

function loadExam(ctx, id) {
  const exam = ctx.db.get(
    `SELECT e.*, c.name AS class_name, c.name_bn AS class_name_bn, c.grade, u.name AS published_by_name
     FROM exams e JOIN classes c ON c.id = e.class_id LEFT JOIN users u ON u.id = e.published_by
     WHERE e.id = ? AND e.school_id = ?`,
    id,
    ctx.user.school_id,
  );
  if (!exam) throw notFound('Exam not found.');
  return exam;
}

const classSubjects = (ctx, classId) =>
  ctx.db.all('SELECT * FROM subjects WHERE class_id = ? ORDER BY sort, id', classId);

const classStudents = (ctx, classId) =>
  ctx.db.all(
    `SELECT st.id, st.name, st.name_bn, st.roll, st.student_code, st.guardian_phone, st.section_id, sec.name AS section_name
     FROM students st JOIN sections sec ON sec.id = st.section_id
     WHERE sec.class_id = ? AND st.status = 'active' ORDER BY sec.name, st.roll`,
    classId,
  );

function progressFor(ctx, exam) {
  const sections = ctx.db.all('SELECT id, name FROM sections WHERE class_id = ? ORDER BY name', exam.class_id);
  const subjects = classSubjects(ctx, exam.class_id);
  const counts = ctx.db.all(
    `SELECT st.section_id, m.subject_id, COUNT(*) AS n FROM marks m JOIN students st ON st.id = m.student_id
     WHERE m.exam_id = ? AND st.status = 'active' GROUP BY st.section_id, m.subject_id`,
    exam.id,
  );
  const sizes = ctx.db.all(
    `SELECT section_id, COUNT(*) AS n FROM students WHERE status = 'active' AND section_id IN
       (SELECT id FROM sections WHERE class_id = ?) GROUP BY section_id`,
    exam.class_id,
  );
  const teachers = ctx.db.all(
    `SELECT r.section_id, r.subject_id, u.name FROM routine_slots r JOIN users u ON u.id = r.teacher_id
     WHERE r.section_id IN (SELECT id FROM sections WHERE class_id = ?) ORDER BY r.id DESC`,
    exam.class_id,
  );
  const cells = [];
  for (const sec of sections) {
    const size = sizes.find((s) => s.section_id === sec.id)?.n ?? 0;
    for (const sub of subjects) {
      cells.push({
        section_id: sec.id,
        section_name: sec.name,
        subject_id: sub.id,
        subject_name: sub.name,
        teacher_name: teachers.find((t) => t.section_id === sec.id && t.subject_id === sub.id)?.name ?? null,
        entered: counts.find((c) => c.section_id === sec.id && c.subject_id === sub.id)?.n ?? 0,
        students: size,
      });
    }
  }
  const expected = cells.reduce((a, c) => a + c.students, 0);
  const entered = cells.reduce((a, c) => a + Math.min(c.entered, c.students), 0);
  return {
    cells,
    expected,
    entered,
    percent: expected ? Math.round((entered * 1000) / expected) / 10 : 0,
    complete: expected > 0 && entered === expected,
  };
}

export function listExams(ctx, { class_id, year } = {}) {
  const own = ownStudentIds(ctx);
  if (own) {
    if (!own.length) return [];
    return ctx.db.all(
      `SELECT DISTINCT e.id, e.name, e.name_bn, e.year, e.status, e.published_at, e.class_id, c.name AS class_name
       FROM exams e JOIN classes c ON c.id = e.class_id JOIN results r ON r.exam_id = e.id
       WHERE e.school_id = ? AND e.status = 'published' AND r.student_id IN (${placeholders(own)})
       ORDER BY e.published_at DESC`,
      ctx.user.school_id,
      ...own,
    );
  }
  const filters = ['e.school_id = ?'];
  const params = [ctx.user.school_id];
  if (class_id) {
    filters.push('e.class_id = ?');
    params.push(int(class_id, 'Class'));
  }
  if (year) {
    filters.push('e.year = ?');
    params.push(int(year, 'Year'));
  }
  const exams = ctx.db.all(
    `SELECT e.id, e.name, e.name_bn, e.year, e.status, e.published_at, e.class_id, c.name AS class_name, c.grade
     FROM exams e JOIN classes c ON c.id = e.class_id WHERE ${filters.join(' AND ')}
     ORDER BY e.year DESC, e.status = 'published', c.grade, e.id DESC`,
    ...params,
  );
  return exams.map((e) => {
    const p = progressFor(ctx, e);
    return { ...e, progress: { percent: p.percent, entered: p.entered, expected: p.expected, complete: p.complete } };
  });
}

export function createExam(ctx, input) {
  requireRole(ctx, ...MANAGERS);
  const classId = int(input.class_id, 'Class');
  const cls = ctx.db.get('SELECT id FROM classes WHERE id = ? AND school_id = ?', classId, ctx.user.school_id);
  if (!cls) throw notFound('Class not found.');
  if (!classSubjects(ctx, classId).length) throw badRequest('Add subjects to this class before creating an exam.');
  const name = str(input.name, 'Exam name', { max: 80 });
  const nameBn = str(input.name_bn, 'Bangla exam name', { optional: true, max: 80 });
  const year = int(input.year ?? ctx.school.academic_year, 'Year', { min: 2000, max: 2100 });
  if (ctx.db.get('SELECT 1 FROM exams WHERE class_id = ? AND name = ? AND year = ?', classId, name, year)) {
    throw conflict(`"${name} ${year}" already exists for this class.`);
  }
  const { id } = ctx.db.run(
    'INSERT INTO exams (school_id, class_id, name, name_bn, year) VALUES (?, ?, ?, ?, ?)',
    ctx.user.school_id,
    classId,
    name,
    nameBn,
    year,
  );
  audit(ctx, 'exam.create', 'exam', id, { name, year, class_id: classId });
  return { id };
}

export function deleteExam(ctx, id) {
  requireRole(ctx, 'headteacher');
  const exam = loadExam(ctx, id);
  if (exam.status === 'published') throw conflict('A published exam cannot be deleted. Unpublish it first.');
  ctx.db.tx(() => {
    ctx.db.run('DELETE FROM marks WHERE exam_id = ?', id);
    ctx.db.run('DELETE FROM exams WHERE id = ?', id);
    audit(ctx, 'exam.delete', 'exam', id, { name: exam.name });
  });
  return { id };
}

export function examDetail(ctx, id) {
  requireRole(ctx, ...STAFF_ROLES);
  const exam = loadExam(ctx, id);
  const subjects = classSubjects(ctx, exam.class_id);
  const progress = progressFor(ctx, exam);
  // A teacher only sees the cells they are allowed to enter.
  const cells = progress.cells.map((c) => ({ ...c, can_enter: canEnterMarks(ctx, c.section_id, c.subject_id) }));
  return { exam, subjects, progress: { ...progress, cells } };
}

export function getMarkSheet(ctx, examId, { section_id, subject_id }) {
  requireRole(ctx, ...STAFF_ROLES);
  const exam = loadExam(ctx, examId);
  const section = loadSection(ctx, int(section_id, 'Section'));
  const subject = ctx.db.get('SELECT * FROM subjects WHERE id = ? AND class_id = ?', int(subject_id, 'Subject'), exam.class_id);
  if (!subject || section.class_id !== exam.class_id) throw badRequest('Section and subject must belong to the exam\'s class.');
  const editable = canEnterMarks(ctx, section.id, subject.id);
  if (!editable && ctx.user.role === 'teacher') throw forbidden('You are not assigned to teach this subject in this section.');
  const students = ctx.db.all(
    `SELECT st.id, st.roll, st.name, st.name_bn, m.cq, m.mcq, m.prac, m.absent, m.updated_at
     FROM students st LEFT JOIN marks m ON m.student_id = st.id AND m.exam_id = ? AND m.subject_id = ?
     WHERE st.section_id = ? AND st.status = 'active' ORDER BY st.roll`,
    exam.id,
    subject.id,
    section.id,
  );
  return {
    exam: { id: exam.id, name: exam.name, year: exam.year, status: exam.status, class_name: exam.class_name },
    section: { id: section.id, name: section.name },
    subject,
    locked: exam.status === 'published',
    editable: editable && exam.status !== 'published',
    students: students.map((s) => {
      const entered = s.updated_at !== null;
      return { ...s, entered, result: entered ? evaluateSubject(subject, s) : null };
    }),
  };
}

export function saveMarks(ctx, examId, input) {
  requireRole(ctx, ...STAFF_ROLES);
  const exam = loadExam(ctx, examId);
  if (exam.status === 'published') throw conflict('Results are published and marks are locked. The head teacher must unpublish to correct them.');
  const section = loadSection(ctx, int(input.section_id, 'Section'));
  const subject = ctx.db.get('SELECT * FROM subjects WHERE id = ? AND class_id = ?', int(input.subject_id, 'Subject'), exam.class_id);
  if (!subject || section.class_id !== exam.class_id) throw badRequest('Section and subject must belong to the exam\'s class.');
  if (!canEnterMarks(ctx, section.id, subject.id)) throw forbidden('You are not assigned to teach this subject in this section.');

  const studentIds = new Set(
    ctx.db.all("SELECT id FROM students WHERE section_id = ? AND status = 'active'", section.id).map((r) => r.id),
  );
  const entries = Array.isArray(input.entries) ? input.entries : [];
  const parsed = entries.map((e) => {
    const sid = int(e.student_id, 'Student');
    if (!studentIds.has(sid)) throw badRequest('A student in the list does not belong to this section.');
    const absent = bool(e.absent);
    const read = (key, full, label) => {
      if (!full) {
        if (e[key] !== undefined && e[key] !== null && e[key] !== '' && Number(e[key]) !== 0) {
          throw badRequest(`${subject.name} has no ${label} part.`);
        }
        return null;
      }
      return num(e[key], `${label} marks (roll ${e.roll ?? sid})`, { min: 0, max: full, optional: true });
    };
    const cq = absent ? null : read('cq', subject.cq_full, 'CQ');
    const mcq = absent ? null : read('mcq', subject.mcq_full, 'MCQ');
    const prac = absent ? null : read('prac', subject.prac_full, 'Practical');
    const blank = !absent && cq === null && mcq === null && prac === null;
    if (!absent && !blank) {
      // A partially filled row is a data-entry mistake: every component must be entered.
      const missing = [
        [subject.cq_full, cq, 'CQ'],
        [subject.mcq_full, mcq, 'MCQ'],
        [subject.prac_full, prac, 'Practical'],
      ].filter(([full, v]) => full && v === null);
      if (missing.length) throw badRequest(`Enter ${missing.map((m) => m[2]).join(' and ')} marks for roll ${e.roll ?? sid}, or leave the row blank.`);
    }
    return { sid, absent, cq, mcq, prac, blank };
  });

  return ctx.db.tx(() => {
    let saved = 0;
    let cleared = 0;
    for (const m of parsed) {
      if (m.blank) {
        cleared += ctx.db.run('DELETE FROM marks WHERE exam_id = ? AND student_id = ? AND subject_id = ?', exam.id, m.sid, subject.id).changes;
        continue;
      }
      ctx.db.run(
        `INSERT INTO marks (exam_id, student_id, subject_id, cq, mcq, prac, absent, entered_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (exam_id, student_id, subject_id) DO UPDATE SET cq = excluded.cq, mcq = excluded.mcq,
           prac = excluded.prac, absent = excluded.absent, entered_by = excluded.entered_by, updated_at = excluded.updated_at`,
        exam.id,
        m.sid,
        subject.id,
        m.cq,
        m.mcq,
        m.prac,
        m.absent ? 1 : 0,
        ctx.user.id,
        nowIso(),
      );
      saved += 1;
    }
    audit(ctx, 'marks.save', 'exam', exam.id, { section: section.id, subject: subject.id, saved, cleared });
    return { saved, cleared };
  });
}

function computeResults(ctx, exam) {
  const subjects = classSubjects(ctx, exam.class_id);
  const students = classStudents(ctx, exam.class_id);
  const marks = ctx.db.all('SELECT * FROM marks WHERE exam_id = ?', exam.id);
  const markMap = new Map(marks.map((m) => [`${m.student_id}:${m.subject_id}`, m]));
  const rows = students.map((st) => {
    const subjectResults = subjects.map((sub) => ({
      ...evaluateSubject(sub, markMap.get(`${st.id}:${sub.id}`)),
      is_optional: !!sub.is_optional,
    }));
    const g = computeGpa(subjectResults);
    return {
      student_id: st.id,
      section_id: st.section_id,
      roll: st.roll,
      name: st.name,
      name_bn: st.name_bn,
      guardian_phone: st.guardian_phone,
      total_marks: g.totalMarks,
      full_marks: g.fullMarks,
      gpa: g.gpa,
      grade: g.grade,
      passed: g.passed,
      failed_subjects: g.failedSubjects,
    };
  });
  rankResults(rows, 'class_position');
  for (const sectionId of new Set(rows.map((r) => r.section_id))) {
    rankResults(rows.filter((r) => r.section_id === sectionId), 'section_position');
  }
  return rows;
}

export function publishExam(ctx, id, input = {}) {
  requireRole(ctx, 'headteacher');
  const exam = loadExam(ctx, id);
  if (exam.status === 'published') throw conflict('This exam is already published.');
  const progress = progressFor(ctx, exam);
  if (!progress.complete) {
    const pending = progress.cells
      .filter((c) => c.entered < c.students)
      .map((c) => `${c.subject_name} (${exam.class_name}-${c.section_name}): ${c.students - c.entered} missing`);
    throw conflict(`Marks are incomplete. ${pending.slice(0, 5).join('; ')}${pending.length > 5 ? '…' : ''}`, { pending });
  }
  const rows = computeResults(ctx, exam);
  const notify = input.send_sms !== false && !!ctx.school.sms_on_result;

  return ctx.db.tx(() => {
    ctx.db.run('DELETE FROM results WHERE exam_id = ?', exam.id);
    let sms = 0;
    for (const r of rows) {
      ctx.db.run(
        `INSERT INTO results (exam_id, student_id, section_id, total_marks, full_marks, gpa, grade, passed, failed_subjects, section_position, class_position)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        exam.id,
        r.student_id,
        r.section_id,
        r.total_marks,
        r.full_marks,
        r.gpa,
        r.grade,
        r.passed ? 1 : 0,
        r.failed_subjects,
        r.section_position,
        r.class_position,
      );
      if (notify) {
        const outcome = r.passed
          ? `GPA ${r.gpa.toFixed(2)} (${r.grade}), মেধাক্রম ${r.section_position}`
          : `অকৃতকার্য (${r.failed_subjects} বিষয়ে)`;
        const out = queueSms(ctx, {
          to: r.guardian_phone,
          studentId: r.student_id,
          category: 'result',
          ref: `result:${exam.id}:${r.student_id}`,
          message: `${r.name_bn || r.name}, ${exam.name_bn || exam.name} ${exam.year} ফলাফল: ${outcome}। মোট নম্বর ${r.total_marks}/${r.full_marks}।`,
        });
        if (out.queued) sms += 1;
      }
    }
    ctx.db.run("UPDATE exams SET status = 'published', published_at = ?, published_by = ? WHERE id = ?", nowIso(), ctx.user.id, exam.id);
    const passed = rows.filter((r) => r.passed).length;
    audit(ctx, 'exam.publish', 'exam', exam.id, { students: rows.length, passed });
    return {
      id: exam.id,
      students: rows.length,
      passed,
      pass_rate: rows.length ? Math.round((passed * 1000) / rows.length) / 10 : 0,
      golden: rows.filter((r) => r.gpa === 5).length,
      sms_queued: sms,
    };
  });
}

export function unpublishExam(ctx, id, { reason }) {
  requireRole(ctx, 'headteacher');
  const why = str(reason, 'Reason', { min: 5, max: 200 });
  const exam = loadExam(ctx, id);
  if (exam.status !== 'published') throw conflict('This exam is not published.');
  ctx.db.tx(() => {
    ctx.db.run('DELETE FROM results WHERE exam_id = ?', id);
    ctx.db.run("UPDATE exams SET status = 'draft', published_at = NULL, published_by = NULL WHERE id = ?", id);
    audit(ctx, 'exam.unpublish', 'exam', id, { reason: why });
  });
  return { id };
}

export function examResults(ctx, id, { section_id } = {}) {
  requireRole(ctx, ...STAFF_ROLES);
  const exam = loadExam(ctx, id);
  const published = exam.status === 'published';
  // Before publishing, staff see a live preview computed from the marks entered so far.
  let rows;
  if (published) {
    rows = ctx.db.all(
      `SELECT r.*, st.name, st.name_bn, st.roll, st.student_code, sec.name AS section_name
       FROM results r JOIN students st ON st.id = r.student_id JOIN sections sec ON sec.id = r.section_id
       WHERE r.exam_id = ? ORDER BY r.passed DESC, r.class_position, r.gpa DESC, r.total_marks DESC`,
      exam.id,
    );
  } else {
    const secNames = new Map(ctx.db.all('SELECT id, name FROM sections WHERE class_id = ?', exam.class_id).map((s) => [s.id, s.name]));
    rows = computeResults(ctx, exam)
      .sort((a, b) => (a.class_position ?? 1e9) - (b.class_position ?? 1e9) || a.roll - b.roll)
      .map((r) => ({ ...r, passed: r.passed ? 1 : 0, section_name: secNames.get(r.section_id) }));
    rows.forEach((r) => delete r.guardian_phone);
  }
  if (section_id) rows = rows.filter((r) => r.section_id === Number(section_id));

  const subjects = classSubjects(ctx, exam.class_id);
  const marks = ctx.db.all(
    `SELECT m.* FROM marks m JOIN students st ON st.id = m.student_id WHERE m.exam_id = ? AND st.status = 'active'
     ${section_id ? 'AND st.section_id = ?' : ''}`,
    ...(section_id ? [exam.id, Number(section_id)] : [exam.id]),
  );
  const subjectStats = subjects.map((sub) => {
    const evals = marks.filter((m) => m.subject_id === sub.id).map((m) => evaluateSubject(sub, m));
    const passedCount = evals.filter((e) => e.passed).length;
    return {
      subject_id: sub.id,
      name: sub.name,
      is_optional: !!sub.is_optional,
      appeared: evals.length,
      pass_rate: evals.length ? Math.round((passedCount * 1000) / evals.length) / 10 : null,
      highest: evals.length ? Math.max(...evals.map((e) => e.total)) : null,
      average: evals.length ? Math.round((evals.reduce((a, e) => a + e.total, 0) / evals.length) * 10) / 10 : null,
      a_plus: evals.filter((e) => e.grade === 'A+').length,
    };
  });
  const passed = rows.filter((r) => r.passed).length;
  return {
    exam,
    published,
    rows,
    summary: {
      students: rows.length,
      passed,
      failed: rows.length - passed,
      pass_rate: rows.length ? Math.round((passed * 1000) / rows.length) / 10 : 0,
      golden: rows.filter((r) => r.gpa === 5).length,
      average_gpa: passed ? Math.round((rows.filter((r) => r.passed).reduce((a, r) => a + r.gpa, 0) / passed) * 100) / 100 : 0,
      grades: GRADE_SCALE.map((g) => ({ grade: g.grade, count: rows.filter((r) => r.grade === g.grade).length })),
    },
    subjects: subjectStats,
  };
}

export function marksheet(ctx, examId, studentId) {
  const exam = loadExam(ctx, examId);
  const student = assertStudentAccess(ctx, studentId);
  if (student.class_id !== exam.class_id && !ctx.db.get('SELECT 1 FROM results WHERE exam_id = ? AND student_id = ?', exam.id, student.id)) {
    throw badRequest('This student did not sit this exam.');
  }
  if (exam.status !== 'published' && !isStaff(ctx.user)) throw forbidden('Results are not published yet.');
  const subjects = classSubjects(ctx, exam.class_id);
  const marks = ctx.db.all('SELECT * FROM marks WHERE exam_id = ? AND student_id = ?', exam.id, student.id);
  const highest = ctx.db.all(
    `SELECT subject_id, MAX(CASE WHEN absent = 1 THEN 0 ELSE COALESCE(cq, 0) + COALESCE(mcq, 0) + COALESCE(prac, 0) END) AS highest
     FROM marks WHERE exam_id = ? GROUP BY subject_id`,
    exam.id,
  );
  const lines = subjects.map((sub) => {
    const m = marks.find((x) => x.subject_id === sub.id);
    return {
      subject_id: sub.id,
      code: sub.code,
      name: sub.name,
      name_bn: sub.name_bn,
      is_optional: !!sub.is_optional,
      cq_full: sub.cq_full,
      mcq_full: sub.mcq_full,
      prac_full: sub.prac_full,
      full: subjectFullMarks(sub),
      cq: m?.cq ?? null,
      mcq: m?.mcq ?? null,
      prac: m?.prac ?? null,
      entered: !!m,
      ...evaluateSubject(sub, m),
      highest: highest.find((h) => h.subject_id === sub.id)?.highest ?? null,
    };
  });
  const result =
    ctx.db.get('SELECT * FROM results WHERE exam_id = ? AND student_id = ?', exam.id, student.id) ??
    (() => {
      const g = computeGpa(lines);
      return { gpa: g.gpa, grade: g.grade, passed: g.passed ? 1 : 0, total_marks: g.totalMarks, full_marks: g.fullMarks, failed_subjects: g.failedSubjects, provisional: true };
    })();
  const classSize = ctx.db.get(
    "SELECT COUNT(*) AS n FROM students st JOIN sections sec ON sec.id = st.section_id WHERE sec.class_id = ? AND st.status = 'active'",
    exam.class_id,
  ).n;
  const sectionSize = ctx.db.get("SELECT COUNT(*) AS n FROM students WHERE section_id = ? AND status = 'active'", student.section_id).n;
  const att = ctx.db
    .all('SELECT status FROM attendance WHERE student_id = ? AND substr(date, 1, 4) = ?', student.id, String(exam.year))
    .map((r) => r.status);
  const s = ctx.school;
  return {
    school: { name: s.name, name_bn: s.name_bn, address: s.address, eiin: s.eiin },
    exam: { id: exam.id, name: exam.name, name_bn: exam.name_bn, year: exam.year, status: exam.status, published_at: exam.published_at, class_name: exam.class_name },
    student: {
      id: student.id,
      student_code: student.student_code,
      name: student.name,
      name_bn: student.name_bn,
      roll: student.roll,
      class_name: student.class_name,
      section_name: student.section_name,
      guardian_name: student.guardian_name,
      dob: student.dob,
    },
    subjects: lines,
    result,
    class_size: classSize,
    section_size: sectionSize,
    attendance: attendanceStats(att),
    grade_scale: GRADE_SCALE,
  };
}

export function studentResults(ctx, studentId) {
  const student = assertStudentAccess(ctx, studentId);
  return ctx.db.all(
    `SELECT e.id AS exam_id, e.name, e.name_bn, e.year, e.published_at, r.gpa, r.grade, r.passed, r.total_marks, r.full_marks,
            r.section_position, r.class_position, r.failed_subjects
     FROM results r JOIN exams e ON e.id = r.exam_id
     WHERE r.student_id = ? AND e.status = 'published' ORDER BY e.published_at DESC`,
    student.id,
  );
}
