import { badRequest, forbidden, int, str, date as dateArg, period as periodArg, todayDhaka, currentPeriod, dayOfWeek, nowIso, lastDayOfPeriod, conflict } from '../lib/util.js';
import { ATTENDANCE_STATUSES, attendanceStats, trailingAbsences, CONSECUTIVE_ABSENCE_ALERT } from '../domain/attendance.js';
import {
  audit,
  requireRole,
  isManager,
  MANAGERS,
  STAFF_ROLES,
  loadSection,
  assertStudentAccess,
  canMarkAttendance,
  weeklyOffDays,
  placeholders,
} from './common.js';
import { queueSms, smsAlreadySent } from './sms.js';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function closedReason(ctx, date) {
  if (weeklyOffDays(ctx.school).includes(dayOfWeek(date))) return `${DAY_NAMES[dayOfWeek(date)]} is the weekly holiday.`;
  const holiday = ctx.db.get('SELECT title FROM holidays WHERE school_id = ? AND date = ?', ctx.user.school_id, date);
  return holiday ? `Holiday: ${holiday.title}` : null;
}

/** Teachers may only take or change today's roll call; the head teacher and office can correct past days. */
const canEditDate = (ctx, date) => isManager(ctx.user) || date === todayDhaka();

export function getSheet(ctx, { section_id, date }) {
  requireRole(ctx, ...STAFF_ROLES);
  const section = loadSection(ctx, int(section_id, 'Section'));
  const d = dateArg(date, 'Date', { optional: true }) ?? todayDhaka();
  if (d > todayDhaka()) throw badRequest('You cannot take attendance for a future date.');
  const students = ctx.db.all(
    `SELECT st.id, st.roll, st.name, st.name_bn, st.guardian_phone, a.status, a.marked_at, u.name AS marked_by_name
     FROM students st
     LEFT JOIN attendance a ON a.student_id = st.id AND a.date = ?
     LEFT JOIN users u ON u.id = a.marked_by
     WHERE st.section_id = ? AND st.status = 'active' AND st.admission_date <= ? ORDER BY st.roll`,
    d,
    section.id,
    d,
  );
  const marked = students.filter((s) => s.status);
  return {
    section: { id: section.id, name: section.name, class_name: section.class_name, class_teacher_name: section.class_teacher_name },
    date: d,
    closed: closedReason(ctx, d),
    can_mark: canMarkAttendance(ctx, section) && canEditDate(ctx, d),
    is_marked: marked.length > 0,
    marked_at: marked[0]?.marked_at ?? null,
    marked_by: marked[0]?.marked_by_name ?? null,
    students: students.map(({ marked_at, marked_by_name, ...s }) => s),
  };
}

export function saveAttendance(ctx, input) {
  requireRole(ctx, ...STAFF_ROLES);
  const section = loadSection(ctx, int(input.section_id, 'Section'));
  const d = dateArg(input.date, 'Date', { optional: true }) ?? todayDhaka();
  if (d > todayDhaka()) throw badRequest('You cannot take attendance for a future date.');
  if (!canMarkAttendance(ctx, section)) throw forbidden('Only the class teacher, head teacher or office can take attendance for this section.');
  if (!canEditDate(ctx, d)) throw forbidden("Teachers can only take today's attendance. Ask the head teacher or office to correct a past day.");
  const closed = closedReason(ctx, d);
  if (closed) throw conflict(`School is closed on ${d}. ${closed}`);

  const entries = Array.isArray(input.entries) ? input.entries : [];
  const students = ctx.db.all(
    // Only students enrolled on that date are part of its roll call.
    "SELECT id, roll, name, name_bn, guardian_phone FROM students WHERE section_id = ? AND status = 'active' AND admission_date <= ? ORDER BY roll",
    section.id,
    d,
  );
  if (!students.length) throw badRequest('This section has no active students.');
  const statusById = new Map();
  for (const e of entries) {
    const sid = int(e.student_id, 'Student');
    if (!ATTENDANCE_STATUSES.includes(e.status)) throw badRequest(`Invalid attendance status "${e.status}".`);
    statusById.set(sid, e.status);
  }
  const unknown = [...statusById.keys()].filter((sid) => !students.some((s) => s.id === sid));
  if (unknown.length) throw badRequest('Some students do not belong to this section.');
  const missing = students.filter((s) => !statusById.has(s.id));
  if (missing.length) {
    throw badRequest(`Mark every student before saving. Missing roll: ${missing.map((s) => s.roll).join(', ')}.`, {
      missing: missing.map((s) => s.id),
    });
  }

  const previous = new Map(
    ctx.db
      .all(`SELECT student_id, status FROM attendance WHERE date = ? AND student_id IN (${placeholders(students)})`, d, ...students.map((s) => s.id))
      .map((r) => [r.student_id, r.status]),
  );

  return ctx.db.tx(() => {
    const now = nowIso();
    let smsQueued = 0;
    const alerts = [];
    for (const st of students) {
      const status = statusById.get(st.id);
      ctx.db.run(
        `INSERT INTO attendance (school_id, student_id, section_id, date, status, marked_by, marked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (student_id, date) DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by, marked_at = excluded.marked_at`,
        ctx.user.school_id,
        st.id,
        section.id,
        d,
        status,
        ctx.user.id,
        now,
      );
      if (status !== 'A') continue;

      // Same-day SMS to the guardian, once per student per day (re-saving never re-sends).
      const ref = `absent:${st.id}:${d}`;
      if (ctx.school.sms_on_absent && d === todayDhaka() && previous.get(st.id) !== 'A' && !smsAlreadySent(ctx, ref)) {
        const out = queueSms(ctx, {
          to: st.guardian_phone,
          studentId: st.id,
          category: 'absence',
          ref,
          message: `প্রিয় অভিভাবক, আপনার সন্তান ${st.name_bn || st.name} (${section.class_name}-${section.name}, রোল ${st.roll}) আজ ${d} বিদ্যালয়ে অনুপস্থিত।`,
        });
        if (out.queued) smsQueued += 1;
      }
      const recent = ctx.db
        .all('SELECT status FROM attendance WHERE student_id = ? AND date <= ? ORDER BY date DESC LIMIT 10', st.id, d)
        .map((r) => r.status)
        .reverse();
      const streak = trailingAbsences(recent);
      if (streak >= CONSECUTIVE_ABSENCE_ALERT) alerts.push({ student_id: st.id, roll: st.roll, name: st.name, consecutive_absences: streak });
    }
    const counts = attendanceStats([...statusById.values()]);
    audit(ctx, previous.size ? 'attendance.update' : 'attendance.take', 'section', section.id, { date: d, ...counts });
    return { date: d, counts, sms_queued: smsQueued, alerts, updated: previous.size > 0 };
  });
}

/** Monthly register for a section: one row per student, one column per school day. */
export function monthlyRegister(ctx, { section_id, month }) {
  requireRole(ctx, ...STAFF_ROLES);
  const section = loadSection(ctx, int(section_id, 'Section'));
  const p = month ? periodArg(month) : currentPeriod();
  const rows = ctx.db.all(
    'SELECT student_id, date, status FROM attendance WHERE section_id = ? AND substr(date, 1, 7) = ? ORDER BY date',
    section.id,
    p,
  );
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const students = ctx.db.all(
    "SELECT id, roll, name, name_bn FROM students WHERE section_id = ? AND status = 'active' ORDER BY roll",
    section.id,
  );
  const min = ctx.school.min_attendance;
  const register = students.map((s) => {
    const mine = rows.filter((r) => r.student_id === s.id);
    const byDate = Object.fromEntries(mine.map((r) => [r.date, r.status]));
    const stats = attendanceStats(mine.map((r) => r.status));
    return { ...s, days: byDate, stats, below_minimum: stats.percent !== null && stats.percent < min };
  });
  const all = attendanceStats(rows.map((r) => r.status));
  return {
    section: { id: section.id, name: section.name, class_name: section.class_name },
    month: p,
    school_days: dates.length,
    dates,
    min_attendance: min,
    overall: all,
    students: register,
  };
}

/** A student's own calendar and year-to-date stats (students, parents and staff). */
export function studentAttendance(ctx, studentId, { month } = {}) {
  const student = assertStudentAccess(ctx, studentId);
  const p = month ? periodArg(month) : currentPeriod();
  const days = ctx.db.all(
    'SELECT date, status FROM attendance WHERE student_id = ? AND substr(date, 1, 7) = ? ORDER BY date',
    student.id,
    p,
  );
  const year = String(ctx.school.academic_year);
  const yearRows = ctx.db.all(
    'SELECT substr(date, 1, 7) AS month, status FROM attendance WHERE student_id = ? AND substr(date, 1, 4) = ? ORDER BY date',
    student.id,
    year,
  );
  const months = [...new Set(yearRows.map((r) => r.month))].map((m) => ({
    month: m,
    ...attendanceStats(yearRows.filter((r) => r.month === m).map((r) => r.status)),
  }));
  const holidays = ctx.db.all(
    'SELECT date, title FROM holidays WHERE school_id = ? AND date BETWEEN ? AND ?',
    ctx.user.school_id,
    `${p}-01`,
    lastDayOfPeriod(p),
  );
  const ytd = attendanceStats(yearRows.map((r) => r.status));
  return {
    student: { id: student.id, name: student.name, name_bn: student.name_bn, class_name: student.class_name, section_name: student.section_name, roll: student.roll },
    month: p,
    days,
    holidays,
    weekly_off: ctx.school.weekly_off,
    month_stats: attendanceStats(days.map((d) => d.status)),
    year_stats: ytd,
    months,
    min_attendance: ctx.school.min_attendance,
    below_minimum: ytd.percent !== null && ytd.percent < ctx.school.min_attendance,
  };
}

// ---------- holidays ----------

export function listHolidays(ctx, { year } = {}) {
  const y = String(year ?? ctx.school.academic_year);
  return ctx.db.all('SELECT id, date, title FROM holidays WHERE school_id = ? AND substr(date, 1, 4) = ? ORDER BY date', ctx.user.school_id, y);
}

export function addHoliday(ctx, input) {
  requireRole(ctx, ...MANAGERS);
  const d = dateArg(input.date, 'Date');
  const title = str(input.title, 'Title', { max: 100 });
  const taken = ctx.db.get('SELECT COUNT(*) AS n FROM attendance WHERE school_id = ? AND date = ?', ctx.user.school_id, d).n;
  if (taken) throw conflict(`Attendance has already been taken on ${d}; it cannot become a holiday.`);
  const { id } = ctx.db.run('INSERT INTO holidays (school_id, date, title) VALUES (?, ?, ?) ON CONFLICT (school_id, date) DO UPDATE SET title = excluded.title', ctx.user.school_id, d, title);
  audit(ctx, 'holiday.add', 'holiday', id, { date: d, title });
  return { id };
}

export function removeHoliday(ctx, id) {
  requireRole(ctx, ...MANAGERS);
  ctx.db.run('DELETE FROM holidays WHERE id = ? AND school_id = ?', id, ctx.user.school_id);
  audit(ctx, 'holiday.remove', 'holiday', id);
  return { id };
}
