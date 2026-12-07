// Bangladesh (NCTB / Education Board) grading rules.
//
// * Subject letter grade comes from the percentage of the subject's full marks.
// * A subject is passed only if every component (CQ / MCQ / practical) reaches
//   33% of that component's full marks AND the subject total reaches 33%.
// * GPA = average grade point of compulsory subjects. Failing any compulsory
//   subject gives GPA 0.00 (F).
// * Optional (4th) subject: only the points above 2.00 are added, and they are
//   still divided by the number of compulsory subjects. Failing it never fails
//   the student. GPA is capped at 5.00.
// * GPA is truncated (not rounded) to 2 decimals, so 4.996 is reported as 4.99
//   and only a genuine all-A+ result earns a "Golden" 5.00.

export const PASS_PERCENT = 33;

export const GRADE_SCALE = [
  { min: 80, grade: 'A+', point: 5.0 },
  { min: 70, grade: 'A', point: 4.0 },
  { min: 60, grade: 'A-', point: 3.5 },
  { min: 50, grade: 'B', point: 3.0 },
  { min: 40, grade: 'C', point: 2.0 },
  { min: 33, grade: 'D', point: 1.0 },
  { min: 0, grade: 'F', point: 0.0 },
];

const FAIL = GRADE_SCALE[GRADE_SCALE.length - 1];
const COMPONENTS = [
  ['cq', 'cq_full'],
  ['mcq', 'mcq_full'],
  ['prac', 'prac_full'],
];

const round2 = (n) => Math.round(n * 100) / 100;

export const gradeForPercent = (percent) => GRADE_SCALE.find((g) => percent >= g.min) ?? FAIL;
export const letterForGpa = (gpa) => (GRADE_SCALE.find((g) => gpa >= g.point) ?? FAIL).grade;

/** Board pass mark of one component: 33% of its full marks (70 → 23, 30 → 10, 25 → 8, 50 → 17). */
export const componentPassMark = (full) => Math.round((full * PASS_PERCENT) / 100);

export const subjectFullMarks = (subject) => subject.cq_full + subject.mcq_full + subject.prac_full;

export function evaluateSubject(subject, mark) {
  const full = subjectFullMarks(subject);
  if (!mark || mark.absent) {
    return { total: 0, full, percent: 0, grade: FAIL.grade, point: 0, passed: false, absent: true, failedComponents: [] };
  }
  let total = 0;
  const failedComponents = [];
  for (const [key, fullKey] of COMPONENTS) {
    const componentFull = subject[fullKey];
    if (!componentFull) continue;
    const value = Number(mark[key] ?? 0);
    total += value;
    if (value < componentPassMark(componentFull)) failedComponents.push(key);
  }
  total = round2(total);
  const percent = full ? (total * 100) / full : 0;
  const g = failedComponents.length ? FAIL : gradeForPercent(percent);
  return {
    total,
    full,
    percent: round2(percent),
    grade: g.grade,
    point: g.point,
    passed: g.point > 0,
    absent: false,
    failedComponents,
  };
}

/** subjectResults: [{ is_optional, point, passed, total, full }] */
export function computeGpa(subjectResults) {
  const compulsory = subjectResults.filter((s) => !s.is_optional);
  const optional = subjectResults.filter((s) => s.is_optional);
  const totalMarks = round2(subjectResults.reduce((a, s) => a + s.total, 0));
  const fullMarks = subjectResults.reduce((a, s) => a + s.full, 0);
  const failedSubjects = compulsory.filter((s) => !s.passed).length;

  if (!compulsory.length || failedSubjects > 0) {
    return { gpa: 0, grade: 'F', passed: false, failedSubjects, totalMarks, fullMarks, optionalBonus: 0 };
  }
  const bestOptional = optional.length ? Math.max(...optional.map((o) => o.point)) : 0;
  const optionalBonus = Math.max(0, bestOptional - 2);
  const raw = (compulsory.reduce((a, s) => a + s.point, 0) + optionalBonus) / compulsory.length;
  const gpa = Math.min(5, Math.floor(raw * 100 + 1e-9) / 100);
  return { gpa, grade: letterForGpa(gpa), passed: true, failedSubjects: 0, totalMarks, fullMarks, optionalBonus };
}

/**
 * Merit order: passed first, then GPA, then total marks, then roll.
 * Only passed students get a position; equal GPA *and* equal total share a
 * position (1, 2, 2, 4 …). Writes the position into row[key].
 */
export function rankResults(rows, key = 'position') {
  const sorted = [...rows].sort(
    (a, b) =>
      Number(b.passed) - Number(a.passed) ||
      b.gpa - a.gpa ||
      b.total_marks - a.total_marks ||
      a.roll - b.roll,
  );
  let position = 0;
  let prev = null;
  sorted.forEach((row, i) => {
    if (!row.passed) {
      row[key] = null;
      return;
    }
    if (!prev || prev.gpa !== row.gpa || prev.total_marks !== row.total_marks) position = i + 1;
    row[key] = position;
    prev = row;
  });
  return sorted;
}
