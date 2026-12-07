import { todayDhaka, currentPeriod, dayOfWeek } from '../lib/util.js';
import { attendanceStats, trailingAbsences, CONSECUTIVE_ABSENCE_ALERT } from '../domain/attendance.js';
import { isManager, weeklyOffDays, placeholders } from './common.js';
import { feeSummary, listPayments, studentBalance } from './fees.js';
import { teacherToday, sectionToday } from './routine.js';
import { listNotices } from './notices.js';
import { myStudents } from './students.js';

const MIN_DAYS_FOR_RISK = 10;

function isSchoolDay(ctx, date) {
  if (weeklyOffDays(ctx.school).includes(dayOfWeek(date))) return false;
  return !ctx.db.get('SELECT 1 FROM holidays WHERE school_id = ? AND date = ?', ctx.user.school_id, date);
}

/** Students below the minimum attendance (year to date) or absent several days in a row. */
function atRiskStudents(ctx, sectionIds = null) {
  const year = String(ctx.school.academic_year);
  const sectionFilter = sectionIds ? `AND st.section_id IN (${placeholders(sectionIds.length ? sectionIds : [0])})` : '';
  const params = sectionIds ? (sectionIds.length ? sectionIds : [0]) : [];
  const rows = ctx.db.all(
    `SELECT st.id, st.name, st.name_bn, st.roll, st.guardian_phone, sec.name AS section_name, c.name AS class_name,
            SUM(a.status IN ('P','L')) AS present, SUM(a.status = 'A') AS absent, SUM(a.status IN ('P','L','A')) AS counted
     FROM students st JOIN sections sec ON sec.id = st.section_id JOIN classes c ON c.id = sec.class_id
     JOIN attendance a ON a.student_id = st.id AND substr(a.date, 1, 4) = ?
     WHERE st.school_id = ? AND st.status = 'active' ${sectionFilter}
     GROUP BY st.id`,
    year,
    ctx.user.school_id,
    ...params,
  );
  const min = ctx.school.min_attendance;
  const out = [];
  for (const r of rows) {
    const percent = r.counted ? Math.round((r.present * 1000) / r.counted) / 10 : null;
    const recent = ctx.db
      .all('SELECT status FROM attendance WHERE student_id = ? ORDER BY date DESC LIMIT 7', r.id)
      .map((x) => x.status)
      .reverse();
    const streak = trailingAbsences(recent);
    const low = r.counted >= MIN_DAYS_FOR_RISK && percent < min;
    if (low || streak >= CONSECUTIVE_ABSENCE_ALERT) {
      out.push({ ...r, percent, consecutive_absences: streak, below_minimum: low });
    }
  }
  return out.sort((a, b) => b.consecutive_absences - a.consecutive_absences || a.percent - b.percent).slice(0, 15);
}

function managerDashboard(ctx) {
  const sid = ctx.user.school_id;
  const today = todayDhaka();
  const counts = ctx.db.get(
    `SELECT (SELECT COUNT(*) FROM students WHERE school_id = ? AND status = 'active') AS students,
            (SELECT COUNT(*) FROM users WHERE school_id = ? AND role IN ('teacher', 'headteacher') AND status = 'active') AS teachers,
            (SELECT COUNT(*) FROM sections WHERE school_id = ?) AS sections,
            (SELECT COUNT(*) FROM users WHERE school_id = ? AND role = 'parent' AND status = 'active') AS parents`,
    sid,
    sid,
    sid,
    sid,
  );
  const todayRows = ctx.db.all('SELECT status FROM attendance WHERE school_id = ? AND date = ?', sid, today).map((r) => r.status);
  const sections = ctx.db.all(
    `SELECT sec.id, sec.name, c.name AS class_name, u.name AS class_teacher_name,
            (SELECT COUNT(*) FROM students st WHERE st.section_id = sec.id AND st.status = 'active') AS students,
            (SELECT COUNT(*) FROM attendance a WHERE a.section_id = sec.id AND a.date = ?) AS marked,
            (SELECT COUNT(*) FROM attendance a WHERE a.section_id = sec.id AND a.date = ? AND a.status = 'A') AS absent
     FROM sections sec JOIN classes c ON c.id = sec.class_id LEFT JOIN users u ON u.id = sec.class_teacher_id
     WHERE sec.school_id = ? ORDER BY c.grade, sec.name`,
    today,
    today,
    sid,
  );
  const trend = ctx.db
    .all(
      `SELECT date, ROUND(100.0 * SUM(status IN ('P','L')) / NULLIF(SUM(status IN ('P','L','A')), 0), 1) AS percent
       FROM attendance WHERE school_id = ? GROUP BY date ORDER BY date DESC LIMIT 14`,
      sid,
    )
    .reverse();
  const fees = feeSummary(ctx, { period: currentPeriod() });
  const todayCollection = listPayments(ctx, {}).totals;
  const latestExam = ctx.db.get(
    `SELECT e.id, e.name, e.year, c.name AS class_name, COUNT(r.student_id) AS students, SUM(r.passed) AS passed,
            SUM(r.gpa = 5) AS golden, ROUND(AVG(CASE WHEN r.passed = 1 THEN r.gpa END), 2) AS average_gpa
     FROM exams e JOIN classes c ON c.id = e.class_id JOIN results r ON r.exam_id = e.id
     WHERE e.school_id = ? AND e.status = 'published' GROUP BY e.id ORDER BY e.published_at DESC LIMIT 1`,
    sid,
  );
  const examPass = ctx.db.all(
    `SELECT e.id, e.name, e.year, c.name AS class_name, COUNT(*) AS students, SUM(r.passed) AS passed,
            ROUND(100.0 * SUM(r.passed) / COUNT(*), 1) AS pass_rate, SUM(r.gpa = 5) AS golden
     FROM exams e JOIN classes c ON c.id = e.class_id JOIN results r ON r.exam_id = e.id
     WHERE e.school_id = ? AND e.status = 'published' AND e.year = ? GROUP BY e.id ORDER BY c.grade`,
    sid,
    ctx.school.academic_year,
  );
  const drafts = ctx.db.all("SELECT COUNT(*) AS n FROM exams WHERE school_id = ? AND status = 'draft'", sid)[0].n;
  const sms = ctx.db.get(
    `SELECT COUNT(*) AS count, ROUND(COALESCE(SUM(cost), 0), 2) AS cost FROM sms_outbox WHERE school_id = ? AND substr(created_at, 1, 7) = ?`,
    sid,
    currentPeriod(),
  );
  return {
    role: 'manager',
    today,
    school_day: isSchoolDay(ctx, today),
    counts,
    attendance_today: { ...attendanceStats(todayRows), sections_marked: sections.filter((s) => s.marked > 0).length, sections_total: sections.filter((s) => s.students > 0).length },
    sections,
    attendance_trend: trend,
    fees: {
      period: fees.period,
      tuition_generated: fees.tuition_generated,
      billed: fees.billed,
      collected: fees.collected_against_month,
      collection_rate: fees.collection_rate,
      cash_received: fees.cash_received,
      outstanding: fees.outstanding,
      trend: fees.trend,
      today: todayCollection,
    },
    exams: { latest: latestExam ?? null, by_class: examPass, drafts },
    at_risk: atRiskStudents(ctx),
    sms,
    subscription: {
      rate: ctx.school.rate_per_student,
      active_students: counts.students,
      monthly: counts.students * ctx.school.rate_per_student,
    },
  };
}

function teacherDashboard(ctx) {
  const today = todayDhaka();
  const mySections = ctx.db.all(
    `SELECT sec.id, sec.name, c.name AS class_name,
            (SELECT COUNT(*) FROM students st WHERE st.section_id = sec.id AND st.status = 'active') AS students,
            (SELECT COUNT(*) FROM attendance a WHERE a.section_id = sec.id AND a.date = ?) AS marked,
            (SELECT COUNT(*) FROM attendance a WHERE a.section_id = sec.id AND a.date = ? AND a.status = 'A') AS absent
     FROM sections sec JOIN classes c ON c.id = sec.class_id WHERE sec.class_teacher_id = ?`,
    today,
    today,
    ctx.user.id,
  );
  const pendingMarks = ctx.db.all(
    `SELECT e.id AS exam_id, e.name AS exam_name, e.year, ts.section_id, sec.name AS section_name, c.name AS class_name,
            sub.id AS subject_id, sub.name AS subject_name,
            (SELECT COUNT(*) FROM students st WHERE st.section_id = ts.section_id AND st.status = 'active') AS students,
            (SELECT COUNT(*) FROM marks m JOIN students st ON st.id = m.student_id
              WHERE m.exam_id = e.id AND m.subject_id = sub.id AND st.section_id = ts.section_id AND st.status = 'active') AS entered
     FROM (SELECT DISTINCT section_id, subject_id FROM routine_slots WHERE teacher_id = ?) ts
     JOIN sections sec ON sec.id = ts.section_id JOIN classes c ON c.id = sec.class_id
     JOIN subjects sub ON sub.id = ts.subject_id
     JOIN exams e ON e.class_id = sec.class_id AND e.status = 'draft'
     ORDER BY e.id, c.grade, sec.name`,
    ctx.user.id,
  ).filter((r) => r.entered < r.students);
  const sectionIds = ctx.db
    .all('SELECT id FROM sections WHERE class_teacher_id = ? UNION SELECT section_id FROM routine_slots WHERE teacher_id = ?', ctx.user.id, ctx.user.id)
    .map((r) => r.id);
  return {
    role: 'teacher',
    today,
    school_day: isSchoolDay(ctx, today),
    my_sections: mySections,
    today_periods: teacherToday(ctx, ctx.user.id),
    weekly_periods: ctx.db.get('SELECT COUNT(*) AS n FROM routine_slots WHERE teacher_id = ?', ctx.user.id).n,
    pending_marks: pendingMarks,
    at_risk: atRiskStudents(ctx, sectionIds),
    notices: listNotices(ctx).slice(0, 4),
  };
}

function familyDashboard(ctx) {
  const today = todayDhaka();
  const year = String(ctx.school.academic_year);
  const children = myStudents(ctx).map((child) => {
    const yearRows = ctx.db.all('SELECT date, status FROM attendance WHERE student_id = ? AND substr(date, 1, 4) = ? ORDER BY date', child.id, year);
    const monthRows = yearRows.filter((r) => r.date.startsWith(currentPeriod()));
    const todayRow = yearRows.find((r) => r.date === today);
    const latest = ctx.db.get(
      `SELECT e.id AS exam_id, e.name, e.year, r.gpa, r.grade, r.passed, r.section_position, r.total_marks, r.full_marks
       FROM results r JOIN exams e ON e.id = r.exam_id WHERE r.student_id = ? AND e.status = 'published'
       ORDER BY e.published_at DESC LIMIT 1`,
      child.id,
    );
    const nextDue = ctx.db.get(
      `SELECT i.description, i.due_date, i.amount - i.discount + i.fine - COALESCE((SELECT SUM(a.amount) FROM allocations a WHERE a.invoice_id = i.id), 0) AS remaining
       FROM invoices i WHERE i.student_id = ? AND i.status = 'open'
       AND i.amount - i.discount + i.fine > COALESCE((SELECT SUM(a.amount) FROM allocations a WHERE a.invoice_id = i.id), 0)
       ORDER BY i.due_date LIMIT 1`,
      child.id,
    );
    const ytd = attendanceStats(yearRows.map((r) => r.status));
    return {
      ...child,
      today_status: todayRow?.status ?? null,
      attendance_month: attendanceStats(monthRows.map((r) => r.status)),
      attendance_year: ytd,
      below_minimum: ytd.percent !== null && ytd.percent < ctx.school.min_attendance,
      balance: studentBalance(ctx.db, child.id),
      next_due: nextDue ?? null,
      latest_result: latest ?? null,
      today_routine: sectionToday(ctx, child.section_id),
    };
  });
  return {
    role: 'family',
    today,
    school_day: isSchoolDay(ctx, today),
    min_attendance: ctx.school.min_attendance,
    children,
    notices: listNotices(ctx).slice(0, 5),
  };
}

export function getDashboard(ctx) {
  if (isManager(ctx.user)) return managerDashboard(ctx);
  if (ctx.user.role === 'teacher') return teacherDashboard(ctx);
  return familyDashboard(ctx);
}
