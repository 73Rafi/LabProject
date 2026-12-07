import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSubject, computeGpa, rankResults, componentPassMark, gradeForPercent } from '../src/domain/grading.js';
import { allocateFifo, discountFor, invoiceStatus, normalizeTrxId } from '../src/domain/fees.js';
import { normalizeBdPhone, smsSegments } from '../src/domain/sms.js';
import { attendanceStats, trailingAbsences } from '../src/domain/attendance.js';

const MATH = { cq_full: 70, mcq_full: 30, prac_full: 0 };
const SCI = { cq_full: 50, mcq_full: 25, prac_full: 25 };

test('board pass marks per component', () => {
  assert.equal(componentPassMark(70), 23);
  assert.equal(componentPassMark(30), 10);
  assert.equal(componentPassMark(25), 8);
  assert.equal(componentPassMark(50), 17);
  assert.equal(componentPassMark(100), 33);
});

test('grade boundaries follow the NCTB scale', () => {
  assert.equal(gradeForPercent(80).grade, 'A+');
  assert.equal(gradeForPercent(79.99).grade, 'A');
  assert.equal(gradeForPercent(33).grade, 'D');
  assert.equal(gradeForPercent(32.99).grade, 'F');
});

test('subject fails if any component is below its pass mark, even when the total passes', () => {
  const r = evaluateSubject(MATH, { cq: 60, mcq: 9 }); // 69 total but MCQ 9 < 10
  assert.equal(r.total, 69);
  assert.equal(r.grade, 'F');
  assert.equal(r.passed, false);
  assert.deepEqual(r.failedComponents, ['mcq']);
});

test('subject grade uses percentage of full marks', () => {
  assert.equal(evaluateSubject(MATH, { cq: 60, mcq: 25 }).grade, 'A+'); // 85
  assert.equal(evaluateSubject(SCI, { cq: 30, mcq: 15, prac: 20 }).grade, 'A-'); // 65
  assert.equal(evaluateSubject(MATH, { absent: 1 }).grade, 'F');
  assert.equal(evaluateSubject(MATH, null).passed, false);
});

test('GPA: average of compulsory subjects, truncated to 2 decimals', () => {
  const subjects = [5, 5, 4, 3.5, 5, 4].map((point) => ({ point, passed: true, total: 80, full: 100 }));
  assert.equal(computeGpa(subjects).gpa, 4.41); // 26.5 / 6 = 4.4166…
  assert.equal(computeGpa(subjects).grade, 'A');
});

test('GPA: one failed compulsory subject gives 0.00 / F', () => {
  const subjects = [
    { point: 5, passed: true, total: 90, full: 100 },
    { point: 0, passed: false, total: 20, full: 100 },
  ];
  const g = computeGpa(subjects);
  assert.equal(g.gpa, 0);
  assert.equal(g.grade, 'F');
  assert.equal(g.failedSubjects, 1);
});

test('GPA: optional subject adds only points above 2 and never fails the student', () => {
  const core = [4, 4, 4, 4].map((point) => ({ point, passed: true, total: 75, full: 100 }));
  assert.equal(computeGpa([...core, { point: 5, passed: true, is_optional: true, total: 85, full: 100 }]).gpa, 4.75); // (16+3)/4
  assert.equal(computeGpa([...core, { point: 0, passed: false, is_optional: true, total: 10, full: 100 }]).gpa, 4);
  const allAplus = [5, 5, 5].map((point) => ({ point, passed: true, total: 90, full: 100 }));
  assert.equal(computeGpa([...allAplus, { point: 5, passed: true, is_optional: true, total: 90, full: 100 }]).gpa, 5); // capped
});

test('merit list: passed first, GPA, total marks; ties share a position; failed get none', () => {
  const rows = [
    { id: 'a', passed: true, gpa: 4.5, total_marks: 600, roll: 3 },
    { id: 'b', passed: true, gpa: 5, total_marks: 700, roll: 2 },
    { id: 'c', passed: false, gpa: 0, total_marks: 650, roll: 1 },
    { id: 'd', passed: true, gpa: 4.5, total_marks: 600, roll: 4 },
    { id: 'e', passed: true, gpa: 4.5, total_marks: 590, roll: 5 },
  ];
  const ranked = rankResults(rows, 'pos');
  assert.deepEqual(ranked.map((r) => [r.id, r.pos]), [['b', 1], ['a', 2], ['d', 2], ['e', 4], ['c', null]]);
});

test('payments settle the oldest invoice first; the rest is advance', () => {
  const r = allocateFifo(1500, [
    { id: 1, remaining: 800 },
    { id: 2, remaining: 0 },
    { id: 3, remaining: 500 },
  ]);
  assert.deepEqual(r.allocations, [{ invoice_id: 1, amount: 800 }, { invoice_id: 3, amount: 500 }]);
  assert.equal(r.leftover, 200);
});

test('discounts and invoice states', () => {
  assert.equal(discountFor(850, 50), 425);
  assert.equal(discountFor(700, 15), 105);
  const base = { net: 800, due_date: '2026-11-10', status: 'open' };
  assert.equal(invoiceStatus({ ...base, paid: 800 }, '2026-12-01'), 'paid');
  assert.equal(invoiceStatus({ ...base, paid: 300 }, '2026-12-01'), 'overdue');
  assert.equal(invoiceStatus({ ...base, paid: 300 }, '2026-11-05'), 'partial');
  assert.equal(invoiceStatus({ ...base, paid: 0, status: 'cancelled' }, '2026-12-01'), 'cancelled');
});

test('mobile money references are validated per method', () => {
  assert.deepEqual(normalizeTrxId('bkash', ' 9a7b6c5d4e '), { value: '9A7B6C5D4E' });
  assert.ok(normalizeTrxId('bkash', '12345').error);
  assert.ok(normalizeTrxId('nagad', '').error);
  assert.deepEqual(normalizeTrxId('cash', 'anything'), { value: null });
});

test('Bangladeshi phone numbers are normalised', () => {
  assert.equal(normalizeBdPhone('01711-234567'), '01711234567');
  assert.equal(normalizeBdPhone('+880 1711 234567'), '01711234567');
  assert.equal(normalizeBdPhone('01211234567'), null);
  assert.equal(normalizeBdPhone('0171123456'), null);
});

test('SMS segments: Bangla 70/67, English 160/153', () => {
  assert.equal(smsSegments('a'.repeat(160)), 1);
  assert.equal(smsSegments('a'.repeat(161)), 2);
  assert.equal(smsSegments('অ'.repeat(70)), 1);
  assert.equal(smsSegments('অ'.repeat(71)), 2);
});

test('attendance: late counts as present, leave is excluded', () => {
  const s = attendanceStats(['P', 'P', 'L', 'A', 'E']);
  assert.equal(s.percent, 75);
  assert.equal(attendanceStats([]).percent, null);
  assert.equal(trailingAbsences(['P', 'A', 'E', 'A', 'A']), 3);
  assert.equal(trailingAbsences(['A', 'P']), 0);
});
