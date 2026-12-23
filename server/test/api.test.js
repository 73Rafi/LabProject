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

async function makeBusRoute(capacity = 3) {
  const input = { name: `Test route ${db.get('SELECT COUNT(*) AS n FROM bus_routes').n}`, vehicle_no: 'TEST-123', driver_name: 'Test Driver', driver_phone: '01712345678', capacity,
    stops: [{ name: 'North stop', pickup_time: '07:45', dropoff_time: '14:30' }, { name: 'South stop', pickup_time: '08:10', dropoff_time: '15:00' }] };
  const created = await call('POST', '/transport/routes', { cookie: await office(), body: input });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  return (await call('GET', '/transport/routes', { cookie: await head() })).body.find((r) => r.id === created.body.id);
}

test('transport map: production headers permit map tiles and first-party GPS sharing', async () => {
  const response = await fetch(`${base}/health`);
  assert.equal(response.status, 200);
  const permissions = response.headers.get('permissions-policy');
  assert.match(permissions, /geolocation=\(self\)/);
  assert.match(permissions, /camera=\(\)/);
  assert.match(permissions, /microphone=\(\)/);
  const csp = response.headers.get('content-security-policy');
  assert.match(csp, /img-src 'self' data: https:\/\/tile\.openstreetmap\.org;/);
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /frame-ancestors 'none'/);
  const child = (await call('GET', '/meta', { cookie: await parent() })).body.children[0];
  const location = await fetch(`${base}/students/${child.id}/transport`, { headers: { Cookie: await parent() } });
  assert.equal(location.status, 200);
  assert.match(location.headers.get('cache-control'), /no-store/);
});

test('transport: enroll, change stops, enforce capacity atomically, cancel and reuse seats', async () => {
  const route = await makeBusRoute(1);
  const children = (await call('GET', '/meta', { cookie: await parent() })).body.children;
  const [one, two] = children;
  const path = (c) => `/students/${c.id}/transport`;
  const enroll = (c, stop) => call('PUT', path(c), { cookie: sessions['parent@hmhs.test'], body: { stop_id: stop.id } });
  assert.equal((await enroll(one, route.stops[0])).status, 200);
  assert.equal((await enroll(two, route.stops[1])).status, 409);
  const changed = await enroll(one, route.stops[1]);
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal(changed.body.enrollment.pickup_time, '08:10');
  assert.equal(changed.body.enrollment.driver_phone, '01712345678');
  const otherRoute = await makeBusRoute(1);
  assert.equal((await enroll(two, otherRoute.stops[0])).status, 200);
  assert.equal((await enroll(one, otherRoute.stops[0])).status, 409);
  assert.equal((await call('GET', path(one), { cookie: await parent() })).body.enrollment.route_id, route.id, 'failed switch must preserve original enrollment');
  assert.equal((await call('DELETE', path(one), { cookie: await parent() })).status, 200);
  assert.equal((await enroll(two, route.stops[0])).status, 200);
  assert.equal((await call('GET', path(one), { cookie: await parent() })).body.enrollment, null);
});

test('transport: parents and students see only linked transport; route locations stay private', async () => {
  const cookie = await parent();
  const own = (await call('GET', '/meta', { cookie })).body.children[0];
  const other = await findStudent('Farhana');
  const route = await makeBusRoute();
  const otherSchool = await as('head@sis.test', 'Head@2026');
  const foreignRoute = (await call('GET', '/transport/routes', { cookie: otherSchool })).body[0];
  const catalog = await call('GET', '/transport/routes', { cookie });
  assert.ok(catalog.body.every((r) => r.latitude === undefined && r.driver_phone === undefined));
  assert.equal((await call('GET', '/transport/routes')).status, 401);
  assert.equal((await call('GET', '/transport/routes', { cookie: await teacher() })).status, 403);
  for (const method of ['GET', 'PUT', 'DELETE']) assert.equal((await call(method, `/students/${other.id}/transport`, { cookie, body: method === 'PUT' ? { stop_id: route.stops[0].id } : undefined })).status, 403);
  assert.equal((await call('PUT', `/students/${own.id}/transport`, { cookie, body: { stop_id: foreignRoute.stops[0].id } })).status, 404);
  assert.equal((await call('GET', `/students/${own.id}/transport`, { cookie: otherSchool })).status, 404);
  assert.equal((await call('POST', '/transport/routes', { cookie, body: route })).status, 403);
  assert.equal((await call('PUT', `/transport/routes/${route.id}/location`, { cookie, body: { latitude: 23.7, longitude: 90.3, trip_status: 'pickup' } })).status, 403);
  const studentCookie = await as('student@hmhs.test', 'Student@2026');
  const studentId = (await call('GET', '/meta', { cookie: studentCookie })).body.children[0].id;
  assert.equal((await call('PUT', `/students/${studentId}/transport`, { cookie: studentCookie, body: { stop_id: route.stops[0].id } })).status, 200);
  assert.equal((await call('GET', `/students/${other.id}/transport`, { cookie: studentCookie })).status, 403);
});

test('transport: validate routes and coordinates; retain enrolled stops and show timestamped updates', async () => {
  const route = await makeBusRoute();
  const child = (await call('GET', '/meta', { cookie: await parent() })).body.children[0];
  await call('PUT', `/students/${child.id}/transport`, { cookie: await parent(), body: { stop_id: route.stops[0].id } });
  let tracking = (await call('GET', `/students/${child.id}/transport`, { cookie: await parent() })).body.enrollment;
  assert.equal(tracking.latitude, null);
  assert.equal(tracking.location_updated_at, null);
  const location = { latitude: 23.7331234, longitude: 90.3712345, location_label: 'School gate', trip_status: 'at_school' };
  for (const invalid of [{ latitude: 91 }, { longitude: '' }, { latitude: false }, { trip_status: 'flying' }]) {
    assert.equal((await call('PUT', `/transport/routes/${route.id}/location`, { cookie: await office(), body: { ...location, ...invalid } })).status, 400);
  }
  assert.equal((await call('PUT', `/transport/routes/${route.id}/location`, { cookie: await office(), body: location })).status, 200);
  tracking = (await call('GET', `/students/${child.id}/transport`, { cookie: await parent() })).body.enrollment;
  assert.equal(tracking.latitude, location.latitude);
  assert.equal(tracking.trip_status, 'at_school');
  assert.ok(Number.isFinite(Date.parse(tracking.location_updated_at)));
  const saved = await call('PUT', `/transport/routes/${route.id}`, { cookie: await head(), body: { ...route, name: 'Should roll back', stops: [route.stops[1]] } });
  assert.equal(saved.status, 409);
  assert.equal(db.get('SELECT name FROM bus_routes WHERE id = ?', route.id).name, route.name);
  assert.equal((await call('PUT', `/transport/routes/${route.id}`, { cookie: await head(), body: { ...route, stops: [{ ...route.stops[0], pickup_time: '25:00' }] } })).status, 400);
  assert.equal((await call('PUT', `/transport/routes/${route.id}`, { cookie: await head(), body: { ...route, active: 0 } })).status, 200);
  assert.equal((await call('PUT', `/students/${child.id}/transport`, { cookie: await parent(), body: { stop_id: route.stops[0].id } })).status, 409);
  assert.equal((await call('DELETE', `/students/${child.id}/transport`, { cookie: await parent() })).status, 200);
});

test('family timetable: three children, distinct class and bus times, date filtering and holidays', async () => {
  const cookie = await parent();
  const parentId = (await call('GET', '/auth/me', { cookie })).body.user.id;
  const third = await findStudent('Farhana');
  db.run('INSERT INTO parent_students (parent_id, student_id) VALUES (?, ?)', parentId, third.id);
  const children = (await call('GET', '/meta', { cookie })).body.children;
  const route = await makeBusRoute(4);
  const schoolDate = `${todayDhaka().slice(0, 4)}-06-06`;
  let selected = schoolDate;
  while (dayOfWeek(selected) === 5 || db.get('SELECT 1 FROM holidays WHERE school_id = 1 AND date = ?', selected)) selected = addDays(selected, 1);
  const day = dayOfWeek(selected);
  const slot = db.get('SELECT * FROM routine_slots WHERE section_id = ? AND day = ? ORDER BY period LIMIT 1', children[0].section_id, day);
  try {
    const changed = await call('PUT', '/routine', { cookie: await head(), body: { ...slot, teacher_id: null, start_time: '15:00', end_time: '15:45' } });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    for (let i = 0; i < children.length; i++) assert.equal((await call('PUT', `/students/${children[i].id}/transport`, { cookie, body: { stop_id: route.stops[i % 2].id } })).status, 200);
    const response = await call('GET', `/family/timetable?date=${selected}`, { cookie });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.children.length, 3);
    assert.ok(response.body.children.every((c) => c.slots.every((s) => s.day === day)));
    assert.equal(response.body.children.find((c) => c.id === children[0].id).end_time, '15:45');
    assert.equal(response.body.children[0].transport.pickup_time, '07:45');
    assert.equal(response.body.children[1].transport.pickup_time, '08:10');
    assert.ok(response.body.children.some((c) => c.end_time !== '15:45'));
    let friday = selected;
    while (dayOfWeek(friday) !== 5) friday = addDays(friday, 1);
    const holiday = await call('GET', `/family/timetable?date=${friday}`, { cookie });
    assert.equal(holiday.body.school_day, false);
    assert.ok(holiday.body.children.every((c) => c.slots.length === 0 && c.start_time === null));
    const named = await call('GET', `/family/timetable?date=${selected.slice(0, 4)}-12-16`, { cookie });
    assert.equal(named.body.holiday, 'Victory Day');
    assert.ok(named.body.children.every((c) => !c.slots.length));
    assert.equal((await call('GET', '/family/timetable?date=invalid', { cookie })).status, 400);
    assert.equal((await call('GET', '/family/timetable', { cookie: await head() })).status, 403);
  } finally {
    await call('PUT', '/routine', { cookie: await head(), body: slot });
    db.run('DELETE FROM parent_students WHERE parent_id = ? AND student_id = ?', parentId, third.id);
  }
});

test('routine: actual time overlaps across periods are rejected, separate shifts are allowed', async () => {
  const meta = (await call('GET', '/meta', { cookie: await head() })).body;
  const [a, b] = meta.sections;
  const slotA = db.get('SELECT * FROM routine_slots WHERE section_id = ? AND teacher_id IS NOT NULL LIMIT 1', a.id);
  const slotB = db.get('SELECT * FROM routine_slots WHERE section_id = ? AND day = ? AND period != ? LIMIT 1', b.id, slotA.day, slotA.period);
  assert.ok(slotB);
  const shiftSection = db.run('INSERT INTO sections (school_id, class_id, name) VALUES (1, ?, ?)', b.class_id, 'Test shift').id;
  try {
    assert.equal((await call('PUT', '/routine', { cookie: await head(), body: { ...slotA, start_time: '16:00', end_time: '16:45' } })).status, 200);
    const overlap = await call('PUT', '/routine', { cookie: await head(), body: { ...slotB, teacher_id: slotA.teacher_id, start_time: '16:30', end_time: '17:15' } });
    assert.equal(overlap.status, 409);
    const malformed = await call('PUT', '/routine', { cookie: await head(), body: { ...slotB, teacher_id: null, start_time: '16:00', end_time: '15:00' } });
    assert.equal(malformed.status, 400);
    const separate = await call('PUT', '/routine', { cookie: await head(), body: { ...slotB, section_id: shiftSection, period: slotA.period, teacher_id: slotA.teacher_id, start_time: '16:45', end_time: '17:30' } });
    assert.equal(separate.status, 200, JSON.stringify(separate.body));
    const periods = [...meta.school.periods];
    periods[slotB.period - 1] = '16:15-17:00';
    assert.equal((await call('PUT', '/settings', { cookie: await head(), body: { periods } })).status, 409);
  } finally {
    db.run('DELETE FROM routine_slots WHERE section_id = ?', shiftSection);
    db.run('DELETE FROM sections WHERE id = ?', shiftSection);
    await call('PUT', '/routine', { cookie: await head(), body: { ...slotB, subject_id: null } });
    await call('PUT', '/routine', { cookie: await head(), body: slotA });
    await call('PUT', '/routine', { cookie: await head(), body: slotB });
  }
});
