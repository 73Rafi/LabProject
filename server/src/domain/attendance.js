// Attendance rules.
// P = present, L = late (counts as present), A = absent, E = approved leave.
// Approved leave is excluded from the percentage (it neither helps nor hurts).

export const ATTENDANCE_STATUSES = ['P', 'A', 'L', 'E'];

export function attendanceStats(statuses) {
  const counts = { P: 0, A: 0, L: 0, E: 0 };
  for (const s of statuses) counts[s] += 1;
  const counted = counts.P + counts.A + counts.L;
  const percent = counted ? Math.round(((counts.P + counts.L) * 1000) / counted) / 10 : null;
  return { ...counts, days: statuses.length, percent };
}

/** Number of consecutive absences at the end of a date-ordered list (leave days are skipped). */
export function trailingAbsences(statusesInDateOrder) {
  let n = 0;
  for (let i = statusesInDateOrder.length - 1; i >= 0; i--) {
    const s = statusesInDateOrder[i];
    if (s === 'E') continue;
    if (s !== 'A') break;
    n += 1;
  }
  return n;
}

/** Students absent this many school days in a row are flagged to the head teacher. */
export const CONSECUTIVE_ABSENCE_ALERT = 3;
