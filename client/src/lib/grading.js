// Client-side mirror of the server's NCTB rules, used only for the live preview
// while a teacher types marks. The server recalculates everything on save/publish.

const SCALE = [
  [80, 'A+', 5],
  [70, 'A', 4],
  [60, 'A-', 3.5],
  [50, 'B', 3],
  [40, 'C', 2],
  [33, 'D', 1],
  [0, 'F', 0],
];

const passMark = (full) => Math.round((full * 33) / 100);

export function previewSubject(subject, row) {
  if (row.absent) return { total: 0, grade: 'F', absent: true };
  const parts = [
    [row.cq, subject.cq_full],
    [row.mcq, subject.mcq_full],
    [row.prac, subject.prac_full],
  ].filter(([, full]) => full);
  if (parts.some(([v]) => v === '' || v === null || v === undefined)) return null;
  const total = parts.reduce((a, [v]) => a + Number(v), 0);
  const full = parts.reduce((a, [, f]) => a + f, 0);
  const failedPart = parts.some(([v, f]) => Number(v) < passMark(f));
  const pct = (total * 100) / full;
  const grade = failedPart ? 'F' : SCALE.find(([min]) => pct >= min)[1];
  return { total: Math.round(total * 100) / 100, grade, failedPart };
}

export const passMarkFor = passMark;
