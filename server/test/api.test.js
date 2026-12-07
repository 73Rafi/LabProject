// End-to-end API tests: a fresh in-memory database with the full demo data,
// exercised over real HTTP exactly as the React client uses it.
process.env.SESSION_SECRET = 'test-secret-for-automated-tests';

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db/index.js';
import { seedDemo } from '../src/db/seed.js';
import { createApp } from '../src/app.js';
import { todayDhaka, dayOfWeek, addDays } from '../src/lib/util.js';

let server;
let base;
let db;

before(async () => {
  db = openDb(':memory:');
  seedDemo(db);
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server?.close());

async function call(method, path, { body, cookie, csrf = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (csrf) headers['X-Requested-With'] = 'devloop-sms';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, body: await res.json(), cookie: setCookie ? setCookie.split(';')[0] : null };
}

const sessions = {};
async function as(email, password) {
  if (sessions[email]) return sessions[email];
  const r = await call('POST', '/auth/login', { body: { email, password } });
  assert.equal(r.status, 200, `login ${email}: ${JSON.stringify(r.body)}`);
  sessions[email] = r.cookie;
  return r.cookie;
}
const head = () => as('head@hmhs.test', 'Head@2026');
const office = () => as('office@hmhs.test', 'Office@2026');
const teacher = () => as('teacher@hmhs.test', 'Teacher@2026');
const parent = () => as('parent@hmhs.test', 'Parent@2026');

async function findStudent(name) {
  const r = await call('GET', `/students?q=${encodeURIComponent(name)}`, { cookie: await head() });
  return r.body[0];
}

test('authentication: wrong password, session cookie, me', async () => {
  const bad = await call('POST', '/auth/login', { body: { email: 'head@hmhs.test', password: 'wrong-pass1' } });
  assert.equal(bad.status, 401);
  const me = await call('GET', '/auth/me', { cookie: await head() });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.role, 'headteacher');
  assert.equal(me.body.user.password_hash, undefined);
  assert.equal((await call('GET', '/dashboard')).status, 401);
});

test('CSRF guard: state-changing call without the client header is rejected', async () => {
  const r = await call('POST', '/notices', { cookie: await head(), csrf: false, body: { title: 'x', body: 'y' } });
  assert.equal(r.status, 403);
});

test('role-based access: teacher cannot see finance; parent only sees own children', async () => {
  assert.equal((await call('GET', '/fees/summary', { cookie: await teacher() })).status, 403);
  assert.equal((await call('GET', '/students', { cookie: await parent() })).status, 403);
  const meta = await call('GET', '/meta', { cookie: await parent() });
  assert.equal(meta.body.children.length, 2);
  const own = meta.body.children[0];
  assert.equal((await call('GET', `/students/${own.id}/fees`, { cookie: await parent() })).status, 200);
  const other = await findStudent('Farhana');
  assert.equal((await call('GET', `/students/${other.id}/fees`, { cookie: await parent() })).status, 403);
  // Teachers see students but not their fee dues.
  const list = await call('GET', '/students', { cookie: await teacher() });
  assert.equal(list.status, 200);
  assert.equal(list.body[0].due, undefined);
});

test('tenant isolation: another school cannot read this school\'s students', async () => {
  const s = await findStudent('Tanvir');
  const other = await as('head@sis.test', 'Head@2026');
  assert.equal((await call('GET', `/students/${s.id}`, { cookie: other })).status, 404);
  const list = await call('GET', '/students?status=all', { cookie: other });
  assert.ok(list.body.every((x) => !x.name.includes('Tanvir')));
});

test('fees: bKash payment settles oldest dues first, prevents duplicate TrxID, void restores dues', async () => {
  const s = await findStudent('Farhana');
  const before = (await call('GET', `/students/${s.id}/fees`, { cookie: await office() })).body;
  assert.ok(before.totals.due > 0, 'demo late payer should owe money');
  const oldest = before.invoices.filter((i) => i.remaining > 0).sort((a, b) => a.due_date.localeCompare(b.due_date))[0];

  const bad = await call('POST', '/fees/payments', { cookie: await office(), body: { student_id: s.id, amount: 100, method: 'bkash', trx_id: '123' } });
  assert.equal(bad.status, 400);

  const pay = await call('POST', '/fees/payments', {
    cookie: await office(),
    body: { student_id: s.id, amount: oldest.remaining, method: 'bkash', trx_id: 'TST1234567' },
  });
  assert.equal(pay.status, 200, JSON.stringify(pay.body));
  assert.match(pay.body.payment.receipt_no, /^RCPT-\d{4}-\d{6}$/);
  assert.equal(pay.body.allocations[0].invoice_no, oldest.invoice_no);
  assert.equal(pay.body.balance.due, before.totals.due - oldest.remaining);

  const dup = await call('POST', '/fees/payments', { cookie: await office(), body: { student_id: s.id, amount: 50, method: 'bkash', trx_id: 'tst1234567' } });
  assert.equal(dup.status, 409);

  // Only the head teacher may void, with a reason.
  assert.equal((await call('POST', `/fees/payments/${pay.body.payment.id}/void`, { cookie: await office(), body: { reason: 'Mistake entry' } })).status, 403);
  const voided = await call('POST', `/fees/payments/${pay.body.payment.id}/void`, { cookie: await head(), body: { reason: 'Wrong student selected' } });
  assert.equal(voided.status, 200);
  assert.equal(voided.body.due, before.totals.due);
  const reused = await call('POST', '/fees/payments', {
    cookie: await office(),
    body: { student_id: s.id, amount: 50, method: 'bkash', trx_id: 'TST1234567' },
  });
  assert.equal(reused.status, 409, 'A void receipt must not make its transaction ID reusable');
});

test('fees: office staff cannot back-date a payment by more than 7 days', async () => {
  const s = await findStudent('Farhana');
  const r = await call('POST', '/fees/payments', {
    cookie: await office(),
    body: { student_id: s.id, amount: 100, method: 'cash', paid_on: addDays(todayDhaka(), -20) },
  });
  assert.equal(r.status, 403);
});

test('fees: advance payment is applied automatically to the next invoice', async () => {
  const s = await findStudent('Tahsin');
  const ledger0 = (await call('GET', `/students/${s.id}/fees`, { cookie: await head() })).body;
  const pay = await call('POST', '/fees/payments', { cookie: await head(), body: { student_id: s.id, amount: ledger0.totals.due + 300, method: 'cash' } });
  assert.equal(pay.status, 200);
  assert.equal(pay.body.balance.advance, 300);
  const inv = await call('POST', '/fees/invoices', { cookie: await head(), body: { student_id: s.id, kind: 'other', description: 'Science fair', amount: 200 } });
  assert.equal(inv.status, 200);
  const ledger = (await call('GET', `/students/${s.id}/fees`, { cookie: await head() })).body;
  assert.equal(ledger.totals.due, 0);
  assert.equal(ledger.totals.advance, 100);
});

test('students: transfer certificate is blocked while dues are outstanding', async () => {
  const s = await findStudent('Naimul'); // demo defaulter
  const r = await call('PUT', `/students/${s.id}/status`, { cookie: await office(), body: { status: 'left', reason: 'Family moved' } });
  assert.equal(r.status, 409);
  assert.ok(r.body.details.due > 0);
});

test('students: admission respects section capacity and validates guardian phone', async () => {
  const meta = (await call('GET', '/meta', { cookie: await head() })).body;
  const sec = meta.sections.find((x) => x.class_name === 'Class 7');
  const input = { section_id: sec.id, name: 'Test Student', gender: 'male', guardian_name: 'Test Guardian', guardian_phone: '01234' };
  assert.equal((await call('POST', '/students', { cookie: await office(), body: input })).status, 400);
  await call('PUT', `/sections/${sec.id}`, { cookie: await head(), body: { capacity: sec.students } });
  const full = await call('POST', '/students', { cookie: await office(), body: { ...input, guardian_phone: '01712345678' } });
  assert.equal(full.status, 409);
  await call('PUT', `/sections/${sec.id}`, { cookie: await head(), body: { capacity: 40 } });
  const ok = await call('POST', '/students', { cookie: await office(), body: { ...input, guardian_phone: '01712345678' } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.roll, sec.students + 1);
  assert.match(ok.body.student_code, /^STD-\d{4}-\d{4}$/);
});

test('attendance: complete roll call required, absence SMS sent once, only the class teacher may mark', async (t) => {
  const today = todayDhaka();
  if (dayOfWeek(today) === 5 || db.get('SELECT 1 FROM holidays WHERE date = ?', today)) return t.skip('today is a holiday');
  const meta = (await call('GET', '/meta', { cookie: await teacher() })).body;
  const sec8a = meta.sections.find((x) => x.class_name === 'Class 8' && x.name === 'A');
  const sec7a = meta.sections.find((x) => x.class_name === 'Class 7');
  const sheet = (await call('GET', `/attendance/sheet?section_id=${sec8a.id}`, { cookie: await teacher() })).body;
  assert.equal(sheet.can_mark, true);
  const entries = sheet.students.map((s, i) => ({ student_id: s.id, status: i === 0 ? 'A' : 'P' }));

  const partial = await call('POST', '/attendance', { cookie: await teacher(), body: { section_id: sec8a.id, entries: entries.slice(1) } });
  assert.equal(partial.status, 400);

  const saved = await call('POST', '/attendance', { cookie: await teacher(), body: { section_id: sec8a.id, entries } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.sms_queued, 1);
  const again = await call('POST', '/attendance', { cookie: await teacher(), body: { section_id: sec8a.id, entries } });
  assert.equal(again.body.sms_queued, 0);

  const other = await call('POST', '/attendance', { cookie: await teacher(), body: { section_id: sec7a.id, entries: [] } });
  assert.equal(other.status, 403);
  const past = await call('POST', '/attendance', { cookie: await teacher(), body: { section_id: sec8a.id, date: addDays(today, -1), entries } });
  assert.equal(past.status, 403);
});

test('exams: only the head teacher publishes; incomplete marks block publishing; published marks are locked', async () => {
  const exams = (await call('GET', '/exams', { cookie: await head() })).body;
  const testExam = exams.find((e) => e.name === 'Test Examination');
  const annual = exams.find((e) => e.name === 'Annual Examination' && e.class_name === 'Class 8');
  assert.equal(testExam.progress.complete, true);

  assert.equal((await call('POST', `/exams/${testExam.id}/publish`, { cookie: await office() })).status, 403);
  const incomplete = await call('POST', `/exams/${annual.id}/publish`, { cookie: await head() });
  assert.equal(incomplete.status, 409);

  const pub = await call('POST', `/exams/${testExam.id}/publish`, { cookie: await head() });
  assert.equal(pub.status, 200, JSON.stringify(pub.body));
  assert.ok(pub.body.sms_queued > 0);

  const detail = (await call('GET', `/exams/${testExam.id}`, { cookie: await head() })).body;
  const cell = detail.progress.cells[0];
  const locked = await call('PUT', `/exams/${testExam.id}/marks`, {
    cookie: await head(),
    body: { section_id: cell.section_id, subject_id: cell.subject_id, entries: [] },
  });
  assert.equal(locked.status, 409);

  const results = (await call('GET', `/exams/${testExam.id}/results`, { cookie: await head() })).body;
  const positions = results.rows.filter((r) => r.passed).map((r) => r.class_position);
  assert.deepEqual(positions, [...positions].sort((a, b) => a - b));
});

test('exams: a teacher can only enter marks for subjects they teach', async () => {
  const exams = (await call('GET', '/exams', { cookie: await teacher() })).body;
  const annual = exams.find((e) => e.name === 'Annual Examination' && e.class_name === 'Class 8');
  const detail = (await call('GET', `/exams/${annual.id}`, { cookie: await teacher() })).body;
  const mine = detail.progress.cells.find((c) => c.can_enter);
  const notMine = detail.progress.cells.find((c) => !c.can_enter);
  assert.ok(mine && notMine);
  assert.equal((await call('GET', `/exams/${annual.id}/marks?section_id=${notMine.section_id}&subject_id=${notMine.subject_id}`, { cookie: await teacher() })).status, 403);
  const sheet = (await call('GET', `/exams/${annual.id}/marks?section_id=${mine.section_id}&subject_id=${mine.subject_id}`, { cookie: await teacher() })).body;
  const sub = sheet.subject;
  const tooHigh = await call('PUT', `/exams/${annual.id}/marks`, {
    cookie: await teacher(),
    body: { section_id: mine.section_id, subject_id: mine.subject_id, entries: [{ student_id: sheet.students[0].id, cq: sub.cq_full + 1, mcq: 0 }] },
  });
  assert.equal(tooHigh.status, 400);
});

test('routine: a teacher cannot be booked in two sections at the same time', async () => {
  const meta = (await call('GET', '/meta', { cookie: await head() })).body;
  const r8a = (await call('GET', `/routine?section_id=${meta.sections.find((s) => s.class_name === 'Class 8' && s.name === 'A').id}`, { cookie: await head() })).body;
  const slot = r8a.slots.find((s) => s.teacher_id);
  const other = meta.sections.find((s) => s.class_name === 'Class 6');
  const subject = meta.subjects.find((s) => s.class_id === other.class_id);
  const r = await call('PUT', '/routine', {
    cookie: await head(),
    body: { section_id: other.id, day: slot.day, period: slot.period, subject_id: subject.id, teacher_id: slot.teacher_id },
  });
  assert.equal(r.status, 409);
});

test('routine: clearing the last subject slot revokes marks-entry rights', async () => {
  const slot = db.get(
    `SELECT r.*, u.email FROM routine_slots r JOIN users u ON u.id = r.teacher_id
     WHERE u.role = 'teacher' AND r.school_id = 1
       AND (SELECT COUNT(*) FROM routine_slots other
            WHERE other.section_id = r.section_id AND other.subject_id = r.subject_id AND other.teacher_id IS NOT NULL) = 1
     LIMIT 1`,
  );
  assert.ok(slot, 'demo routine should have a singly assigned subject');
  const teacherCookie = await as(slot.email, 'Teacher@2026');
  const exams = (await call('GET', '/exams', { cookie: await head() })).body;
  const section = db.get('SELECT class_id FROM sections WHERE id = ?', slot.section_id);
  const exam = exams.find((e) => e.class_id === section.class_id && e.status === 'draft');
  assert.ok(exam);
  const marksPath = `/exams/${exam.id}/marks?section_id=${slot.section_id}&subject_id=${slot.subject_id}`;
  assert.equal((await call('GET', marksPath, { cookie: teacherCookie })).status, 200);
  try {
    const cleared = await call('PUT', '/routine', {
      cookie: await head(), body: { section_id: slot.section_id, day: slot.day, period: slot.period, subject_id: null },
    });
    assert.equal(cleared.status, 200);
    assert.equal((await call('GET', marksPath, { cookie: teacherCookie })).status, 403);
    // Old databases may still contain a cached assignment from before the slot was cleared.
    db.run(
      'INSERT INTO teacher_subjects (school_id, section_id, subject_id, teacher_id) VALUES (?, ?, ?, ?)',
      slot.school_id, slot.section_id, slot.subject_id, slot.teacher_id,
    );
    assert.equal((await call('GET', marksPath, { cookie: teacherCookie })).status, 403);
  } finally {
    db.run('DELETE FROM teacher_subjects WHERE section_id = ? AND subject_id = ?', slot.section_id, slot.subject_id);
    const restored = await call('PUT', '/routine', {
      cookie: await head(),
      body: { section_id: slot.section_id, day: slot.day, period: slot.period, subject_id: slot.subject_id, teacher_id: slot.teacher_id, room: slot.room },
    });
    assert.equal(restored.status, 200, JSON.stringify(restored.body));
  }
  assert.equal((await call('GET', marksPath, { cookie: teacherCookie })).status, 200);
});

test('platform: subscription billing, super-admin kept out of school data, suspension blocks sign-in', async () => {
  const admin = await as('admin@devloop.test', 'DevLoop@2026');
  const overview = (await call('GET', '/platform', { cookie: admin })).body;
  assert.equal(overview.totals.mrr, overview.schools.reduce((a, s) => a + s.students * s.rate_per_student, 0));
  assert.equal((await call('GET', '/students', { cookie: admin })).status, 403);
  assert.equal((await call('GET', '/platform', { cookie: await head() })).status, 403);

  const sis = overview.schools.find((s) => s.name === 'Savar Ideal School');
  await call('PUT', `/platform/schools/${sis.id}/status`, { cookie: admin, body: { status: 'suspended' } });
  const blocked = await call('POST', '/auth/login', { body: { email: 'office@sis.test', password: 'Office@2026' } });
  assert.equal(blocked.status, 403);
  await call('PUT', `/platform/schools/${sis.id}/status`, { cookie: admin, body: { status: 'active' } });
});

test('security: changing the password signs out other sessions', async () => {
  const first = (await call('POST', '/auth/login', { body: { email: 'kamal@hmhs.test', password: 'Teacher@2026' } })).cookie;
  const second = (await call('POST', '/auth/login', { body: { email: 'kamal@hmhs.test', password: 'Teacher@2026' } })).cookie;
  const changed = await call('POST', '/auth/change-password', { cookie: first, body: { current_password: 'Teacher@2026', new_password: 'NewPass2026' } });
  assert.equal(changed.status, 200);
  assert.equal((await call('GET', '/auth/me', { cookie: second })).status, 401);
  assert.equal((await call('GET', '/auth/me', { cookie: changed.cookie })).status, 200);
});

test('security: account locks after 5 wrong passwords', async () => {
  for (let i = 0; i < 5; i++) await call('POST', '/auth/login', { body: { email: 'mahbub@hmhs.test', password: 'nope-1234' } });
  const r = await call('POST', '/auth/login', { body: { email: 'mahbub@hmhs.test', password: 'Teacher@2026' } });
  assert.equal(r.status, 429);
});
