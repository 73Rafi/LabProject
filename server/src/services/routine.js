import { badRequest, conflict, int, str, todayDhaka, dayOfWeek } from '../lib/util.js';
import { audit, requireRole, MANAGERS, loadSection, ownStudentIds, weeklyOffDays, isStaff } from './common.js';
import { forbidden } from '../lib/util.js';

const DAYS = [6, 0, 1, 2, 3, 4, 5]; // Bangladesh week starts on Saturday.

export const SLOT_SELECT = `
  SELECT r.id, r.section_id, r.day, r.period, r.room, r.subject_id, r.teacher_id,
         rt.start_time, rt.end_time,
         sub.name AS subject_name, sub.name_bn AS subject_name_bn, u.name AS teacher_name,
         sec.name AS section_name, c.name AS class_name
  FROM routine_slots r
  JOIN subjects sub ON sub.id = r.subject_id
  JOIN sections sec ON sec.id = r.section_id
  JOIN classes c ON c.id = sec.class_id
  LEFT JOIN routine_slot_times rt ON rt.slot_id = r.id
  LEFT JOIN users u ON u.id = r.teacher_id`;

export function clockTime(value, label = 'Time') {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw badRequest(`${label} must be a valid time (HH:MM).`);
  }
  return value;
}

export function withSlotTime(ctx, slot) {
  const defaults = JSON.parse(ctx.school.periods)[slot.period - 1]?.split('-') ?? [];
  const start_time = slot.start_time ?? defaults[0];
  const end_time = slot.end_time ?? defaults[1];
  return { ...slot, start_time, end_time, time: `${start_time}-${end_time}` };
}

/** Keep changing the default bell schedule from overlapping custom class times. */
export function validateRoutineTimes(ctx, periods) {
  const proposed = { ...ctx, school: { ...ctx.school, periods: JSON.stringify(periods) } };
  const slots = ctx.db.all(`${SLOT_SELECT} WHERE r.school_id = ? ORDER BY r.day, r.period`, ctx.user.school_id).map((s) => withSlotTime(proposed, s));
  const scheduled = new Map();
  for (const slot of slots) {
    const keys = [`section:${slot.section_id}:${slot.day}`];
    if (slot.teacher_id) keys.push(`teacher:${slot.teacher_id}:${slot.day}`);
    for (const key of keys) {
      const previous = scheduled.get(key) ?? [];
      if (previous.some((s) => s.start_time < slot.end_time && s.end_time > slot.start_time)) throw conflict('The proposed bell schedule overlaps existing class or teacher times. Adjust the routine first.');
      previous.push(slot);
      scheduled.set(key, previous);
    }
  }
}

function schoolDays(school) {
  const off = weeklyOffDays(school);
  return DAYS.filter((d) => !off.includes(d));
}

export function getRoutine(ctx, { section_id, teacher_id } = {}) {
  const periods = JSON.parse(ctx.school.periods);
  const days = schoolDays(ctx.school);
  if (teacher_id || (!section_id && ctx.user.role === 'teacher')) {
    const tid = teacher_id ? int(teacher_id, 'Teacher') : ctx.user.id;
    if (!isStaff(ctx.user)) throw forbidden();
    const slots = ctx.db.all(`${SLOT_SELECT} WHERE r.school_id = ? AND r.teacher_id = ? ORDER BY r.day, r.period`, ctx.user.school_id, tid);
    return { mode: 'teacher', teacher_id: tid, periods, days, slots: slots.map((s) => withSlotTime(ctx, s)), weekly_periods: slots.length };
  }
  const section = loadSection(ctx, int(section_id, 'Section'));
  const own = ownStudentIds(ctx);
  if (own) {
    const allowed = ctx.db.get(
      `SELECT 1 FROM students WHERE section_id = ? AND id IN (${own.map(() => '?').join(',') || 'NULL'})`,
      section.id,
      ...own,
    );
    if (!allowed) throw forbidden('You can only view your own class routine.');
  }
  const slots = ctx.db.all(`${SLOT_SELECT} WHERE r.section_id = ? ORDER BY r.day, r.period`, section.id);
  return {
    mode: 'section',
    section: { id: section.id, name: section.name, class_name: section.class_name, class_id: section.class_id },
    periods,
    days,
    slots: slots.map((s) => withSlotTime(ctx, s)),
  };
}

export function setSlot(ctx, input) {
  requireRole(ctx, ...MANAGERS);
  const section = loadSection(ctx, int(input.section_id, 'Section'));
  const periods = JSON.parse(ctx.school.periods);
  const day = int(input.day, 'Day', { min: 0, max: 6 });
  if (!schoolDays(ctx.school).includes(day)) throw badRequest('That day is the weekly holiday.');
  const period = int(input.period, 'Period', { min: 1, max: periods.length });
  // Clearing a slot.
  if (input.subject_id === null || input.subject_id === '' || input.subject_id === undefined) {
    return ctx.db.tx(() => {
      ctx.db.run('DELETE FROM routine_slots WHERE section_id = ? AND day = ? AND period = ?', section.id, day, period);
      audit(ctx, 'routine.clear', 'section', section.id, { day, period });
      return { cleared: true };
    });
  }

  const customTime = !!(input.start_time || input.end_time);
  const [defaultStart, defaultEnd] = periods[period - 1].split('-');
  const startTime = clockTime(customTime ? input.start_time : defaultStart, 'Start time');
  const endTime = clockTime(customTime ? input.end_time : defaultEnd, 'End time');
  if (startTime >= endTime) throw badRequest('Class end time must be after its start time.');
  const overlaps = (slot) => {
    const timed = withSlotTime(ctx, slot);
    return startTime < timed.end_time && endTime > timed.start_time;
  };
  const classClash = ctx.db.all(`${SLOT_SELECT} WHERE r.section_id = ? AND r.day = ? AND r.period != ?`, section.id, day, period).find(overlaps);
  if (classClash) throw conflict(`This class overlaps period ${classClash.period} in the same section.`);

  const subject = ctx.db.get('SELECT * FROM subjects WHERE id = ? AND class_id = ?', int(input.subject_id, 'Subject'), section.class_id);
  if (!subject) throw badRequest("That subject is not taught in this section's class.");
  const teacherId = int(input.teacher_id, 'Teacher', { optional: true });
  if (teacherId) {
    const teacher = ctx.db.get(
      "SELECT id, name FROM users WHERE id = ? AND school_id = ? AND role IN ('teacher', 'headteacher') AND status = 'active'",
      teacherId,
      ctx.user.school_id,
    );
    if (!teacher) throw badRequest('Choose an active teacher of this school.');
    const timeClash = ctx.db.all(`${SLOT_SELECT} WHERE r.teacher_id = ? AND r.day = ? AND NOT (r.section_id = ? AND r.period = ?)`, teacherId, day, section.id, period).find(overlaps);
    if (timeClash) throw conflict(`${teacher.name} already teaches another class during these times.`);
    const otherTeacher = ctx.db.get(
      `SELECT u.name FROM routine_slots r JOIN users u ON u.id = r.teacher_id
       WHERE r.section_id = ? AND r.subject_id = ? AND r.teacher_id != ?
         AND NOT (r.day = ? AND r.period = ?) LIMIT 1`,
      section.id,
      subject.id,
      teacherId,
      day,
      period,
    );
    if (otherTeacher) throw conflict(`${otherTeacher.name} already teaches this subject in this section. Update the other periods first.`);
  }
  const room = str(input.room, 'Room', { optional: true, max: 20 });

  return ctx.db.tx(() => {
    ctx.db.run(
      `INSERT INTO routine_slots (school_id, section_id, day, period, subject_id, teacher_id, room) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (section_id, day, period) DO UPDATE SET subject_id = excluded.subject_id, teacher_id = excluded.teacher_id, room = excluded.room`,
      ctx.user.school_id,
      section.id,
      day,
      period,
      subject.id,
      teacherId,
      room,
    );
    const slot = ctx.db.get('SELECT id FROM routine_slots WHERE section_id = ? AND day = ? AND period = ?', section.id, day, period);
    if (customTime) {
      ctx.db.run(`INSERT INTO routine_slot_times (slot_id, start_time, end_time) VALUES (?, ?, ?)
        ON CONFLICT (slot_id) DO UPDATE SET start_time = excluded.start_time, end_time = excluded.end_time`, slot.id, startTime, endTime);
    } else {
      ctx.db.run('DELETE FROM routine_slot_times WHERE slot_id = ?', slot.id);
    }
    audit(ctx, 'routine.set', 'section', section.id, { day, period, subject: subject.id, teacher: teacherId });
    return { ok: true };
  });
}

/** Today's periods for a teacher (dashboard). */
export function teacherToday(ctx, teacherId) {
  const today = dayOfWeek(todayDhaka());
  return ctx.db
    .all(`${SLOT_SELECT} WHERE r.school_id = ? AND r.teacher_id = ? AND r.day = ? ORDER BY r.period`, ctx.user.school_id, teacherId, today)
    .map((s) => withSlotTime(ctx, s));
}

export function sectionToday(ctx, sectionId) {
  const today = dayOfWeek(todayDhaka());
  return ctx.db
    .all(`${SLOT_SELECT} WHERE r.section_id = ? AND r.day = ? ORDER BY r.period`, sectionId, today)
    .map((s) => withSlotTime(ctx, s));
}
