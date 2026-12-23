// Demo data for the two pilot schools in the project charter.
// Everything is created through the real service layer, so demo data obeys the
// same business rules as live data (IDs, rolls, invoices, FIFO allocation …).
//
//   npm run seed      → deletes the database and re-creates the demo data

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { config } from '../config.js';
import { openDb } from './index.js';
import { hashPassword } from '../lib/auth.js';
import { todayDhaka, addDays, addMonths, currentPeriod, dayOfWeek, pad } from '../lib/util.js';
import { provisionStructure } from '../services/template.js';
import { admitStudent } from '../services/students.js';
import { setSlot } from '../services/routine.js';
import { saveAttendance, addHoliday } from '../services/attendance.js';
import { createExam, saveMarks, publishExam } from '../services/exams.js';
import { generateMonthlyInvoices, recordPayment, applyLateFines, studentBalance } from '../services/fees.js';
import { createNotice } from '../services/notices.js';
import { generateSubscriptionInvoices, markSubscriptionPaid } from '../services/platform.js';
import { saveBusRoute, listBusRoutes, enrollBus } from '../services/transport.js';

// Deterministic pseudo-random numbers so every reset gives the same demo.
function makeRng(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MALE = [
  ['Rakib', 'রাকিব'], ['Sakib', 'সাকিব'], ['Arif', 'আরিফ'], ['Fahim', 'ফাহিম'], ['Mehedi', 'মেহেদী'], ['Shuvo', 'শুভ'],
  ['Imran', 'ইমরান'], ['Hasan', 'হাসান'], ['Sabbir', 'সাব্বির'], ['Tamim', 'তামিম'], ['Nayeem', 'নাঈম'], ['Siam', 'সিয়াম'],
  ['Ridwan', 'রিদওয়ান'], ['Jubayer', 'জুবায়ের'], ['Asif', 'আসিফ'], ['Mahin', 'মাহিন'], ['Rayhan', 'রায়হান'], ['Naimul', 'নাঈমুল'],
];
const FEMALE = [
  ['Nusrat', 'নুসরাত'], ['Sumaiya', 'সুমাইয়া'], ['Tasnim', 'তাসনিম'], ['Mim', 'মীম'], ['Jannatul', 'জান্নাতুল'], ['Sadia', 'সাদিয়া'],
  ['Anika', 'আনিকা'], ['Lamia', 'লামিয়া'], ['Raisa', 'রাইসা'], ['Afsana', 'আফসানা'], ['Tania', 'তানিয়া'], ['Nabila', 'নাবিলা'],
  ['Sharmin', 'শারমিন'], ['Ishrat', 'ইশরাত'], ['Fariha', 'ফারিহা'], ['Sanjida', 'সানজিদা'], ['Mithila', 'মিথিলা'],
];
const SURNAMES = [
  ['Ahmed', 'আহমেদ'], ['Islam', 'ইসলাম'], ['Hossain', 'হোসেন'], ['Rahman', 'রহমান'], ['Khan', 'খান'], ['Chowdhury', 'চৌধুরী'],
  ['Uddin', 'উদ্দিন'], ['Sarker', 'সরকার'], ['Haque', 'হক'], ['Alam', 'আলম'], ['Talukder', 'তালুকদার'],
];
const HINDU = [
  ['Joy', 'জয়', 'Das', 'দাস', 'male'], ['Priya', 'প্রিয়া', 'Saha', 'সাহা', 'female'], ['Ananya', 'অনন্যা', 'Roy', 'রায়', 'female'],
  ['Sourav', 'সৌরভ', 'Paul', 'পাল', 'male'], ['Dipa', 'দীপা', 'Ghosh', 'ঘোষ', 'female'],
];
const FATHERS = [
  'Abdur Rahim', 'Nazrul Islam', 'Jalal Uddin', 'Kamrul Hasan', 'Shahidul Islam', 'Mizanur Rahman', 'Habibur Rahman',
  'Anwar Hossain', 'Delwar Hossain', 'Golam Mostafa', 'Aminul Haque', 'Faruk Ahmed', 'Mosharraf Hossain', 'Abul Kalam',
];
const AREAS_DHAKA = ['Hazaribagh, Dhaka', 'Jigatola, Dhanmondi', 'Rayerbazar, Dhaka', 'Mohammadpur, Dhaka', 'Lalbagh, Dhaka', 'Zigatola, Dhaka'];
const AREAS_SAVAR = ['Savar Bazar', 'Hemayetpur, Savar', 'Ashulia, Savar', 'Nayarhat, Savar', 'Radio Colony, Savar'];

function addUser(db, schoolId, u) {
  return db.run(
    'INSERT INTO users (school_id, name, name_bn, email, phone, role, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?)',
    schoolId,
    u.name,
    u.name_bn ?? null,
    u.email,
    u.phone ?? null,
    u.role,
    hashPassword(u.password),
  ).id;
}

const QUIET = { sms_on_absent: 0, sms_on_payment: 0, sms_on_result: 0 };

function buildSchool(db, spec) {
  const rand = makeRng(spec.seed);
  const today = todayDhaka();
  const year = Number(today.slice(0, 4));
  const pick = (list) => list[Math.floor(rand() * list.length)];

  const { id: schoolId } = db.run(
    'INSERT INTO schools (name, name_bn, eiin, address, phone, academic_year) VALUES (?, ?, ?, ?, ?, ?)',
    spec.name,
    spec.name_bn,
    spec.eiin,
    spec.address,
    spec.phone,
    year,
  );
  provisionStructure(db, schoolId, spec.classes);
  const users = Object.fromEntries(spec.users.map((u) => [u.key, addUser(db, schoolId, u)]));

  const ctxAs = (userId, overrides = QUIET) => ({
    db,
    user: db.get('SELECT * FROM users WHERE id = ?', userId),
    school: { ...db.get('SELECT * FROM schools WHERE id = ?', schoolId), ...overrides },
  });
  const head = ctxAs(users.head);

  const sections = db.all(
    `SELECT sec.id, sec.name, sec.class_id, c.grade, c.monthly_fee FROM sections sec JOIN classes c ON c.id = sec.class_id
     WHERE sec.school_id = ? ORDER BY c.grade, sec.name`,
    schoolId,
  );
  for (const sec of sections) {
    const key = spec.classTeachers[`${sec.grade}${sec.name}`];
    if (key) db.run('UPDATE sections SET class_teacher_id = ? WHERE id = ?', users[key], sec.id);
  }

  // Holidays of the year (national days).
  for (const [md, title] of [
    ['02-21', 'International Mother Language Day'],
    ['03-26', 'Independence Day'],
    ['04-14', 'Pohela Boishakh'],
    ['05-01', 'May Day'],
    ['12-16', 'Victory Day'],
    ['12-25', 'Christmas Day'],
  ]) {
    addHoliday(head, { date: `${year}-${md}`, title });
  }

  // ---------- class routine (clash-free, generated through the routine service) ----------
  const days = [6, 0, 1, 2, 3, 4];
  const WEEKLY_CAP = 30; // leaves every teacher some free periods
  const busy = new Set();
  const load = new Map();
  sections.forEach((sec, idx) => {
    const subs = db.all('SELECT id, code FROM subjects WHERE class_id = ? ORDER BY sort', sec.class_id);
    let k = idx;
    for (const day of days) {
      for (let p = 1; p <= 6; p++) {
        for (let tries = 0; tries < subs.length; tries++) {
          const sub = subs[(k + tries) % subs.length];
          const tf = spec.teacherFor[sub.code];
          const teacherId = users[Array.isArray(tf) ? (sec.grade >= 9 ? tf[1] : tf[0]) : tf];
          if (busy.has(`${teacherId}:${day}:${p}`) || (load.get(teacherId) ?? 0) >= WEEKLY_CAP) continue;
          busy.add(`${teacherId}:${day}:${p}`);
          load.set(teacherId, (load.get(teacherId) ?? 0) + 1);
          setSlot(head, { section_id: sec.id, day, period: p, subject_id: sub.id, teacher_id: teacherId, room: String(101 + idx) });
          k = (k + tries + 1) % subs.length;
          break;
        }
      }
    }
  });

  // ---------- students (admission through the admission service) ----------
  const students = [];
  let phoneSeq = spec.phoneBase;
  const makePerson = () => {
    if (rand() < 0.08) {
      const [f, fbn, l, lbn, gender] = pick(HINDU);
      return { name: `${f} ${l}`, name_bn: `${fbn} ${lbn}`, gender, religion: 'Hinduism', surname: [l, lbn] };
    }
    const female = rand() < 0.5;
    const [f, fbn] = pick(female ? FEMALE : MALE);
    const [l, lbn] = female && rand() < 0.4 ? ['Akter', 'আক্তার'] : pick(SURNAMES);
    return { name: `${f} ${l}`, name_bn: `${fbn} ${lbn}`, gender: female ? 'female' : 'male', religion: 'Islam', surname: [l, lbn] };
  };
  const admit = (sec, person, extra = {}) => {
    const dobYear = year - (sec.grade + 5) - (rand() < 0.2 ? 1 : 0);
    const out = admitStudent(head, {
      section_id: sec.id,
      name: person.name,
      name_bn: person.name_bn,
      gender: person.gender,
      religion: person.religion,
      dob: `${dobYear}-${pad(1 + Math.floor(rand() * 12), 2)}-${pad(1 + Math.floor(rand() * 28), 2)}`,
      blood_group: pick(['A+', 'B+', 'O+', 'AB+', 'O-', 'A-', 'B+', 'O+']),
      guardian_name: person.guardian ?? `Md. ${pick(FATHERS)}`,
      guardian_relation: 'Father',
      guardian_phone: person.phone ?? `01${pick(['7', '8', '9', '5', '3'])}${pad(phoneSeq++, 8)}`,
      address: pick(spec.areas),
      admission_date: extra.admission_date ?? `${year - 1 - Math.floor(rand() * 2)}-01-${pad(5 + Math.floor(rand() * 10), 2)}`,
      charge_admission_fee: extra.charge_admission_fee ?? false,
      discount_pct: extra.discount_pct ?? 0,
      discount_reason: extra.discount_reason,
    });
    const behaviors = ['prompt', 'prompt', 'prompt', 'prompt', 'late', 'late', 'advance', 'defaulter'];
    const s = {
      id: out.id,
      sectionId: sec.id,
      classId: sec.class_id,
      grade: sec.grade,
      monthlyFee: sec.monthly_fee,
      ability: extra.ability ?? 0.38 + rand() * 0.57,
      absentRate: extra.absentRate ?? 0.02 + rand() * 0.07,
      behavior: extra.behavior ?? pick(behaviors),
      admitted: extra.admission_date ?? '0000',
    };
    students.push(s);
    return s;
  };

  for (const sec of sections) {
    for (const special of spec.specialStudents.filter((x) => x.section === `${sec.grade}${sec.name}`)) {
      special.ref = admit(sec, special.person, special.extra);
    }
    const count = spec.perSection - spec.specialStudents.filter((x) => x.section === `${sec.grade}${sec.name}`).length;
    for (let i = 0; i < count; i++) {
      const extra = {};
      if (i === 2) Object.assign(extra, { discount_pct: 50, discount_reason: 'Merit scholarship' });
      if (i === 5 && sec.grade === 7) Object.assign(extra, { absentRate: 0.32 }); // chronic absentee
      if (i === count - 1) Object.assign(extra, { admission_date: addDays(today, -55), charge_admission_fee: true });
      admit(sec, makePerson(), extra);
    }
  }

  // Student / parent logins for the demo.
  for (const acc of spec.familyAccounts) {
    const userId = addUser(db, schoolId, acc);
    const linked = acc.links.map((k) => spec.specialStudents.find((x) => x.key === k).ref.id);
    if (acc.role === 'student') db.run('UPDATE students SET user_id = ? WHERE id = ?', userId, linked[0]);
    else for (const sid of linked) db.run('INSERT INTO parent_students (parent_id, student_id) VALUES (?, ?)', userId, sid);
  }

  // Demo transport starts without a location: only an actual shared update is shown.
  saveBusRoute(head, null, { name: 'Morning route', vehicle_no: `DEMO-${schoolId}-01`, driver_name: 'Demo Driver', driver_phone: '01700000001', capacity: 30,
    stops: [{ name: spec.areas[0], pickup_time: '08:00', dropoff_time: '14:30' }, { name: spec.areas[1], pickup_time: '08:15', dropoff_time: '14:45' }] });
  const firstRoute = listBusRoutes(head)[0];
  const firstChild = spec.specialStudents[0]?.ref;
  if (firstChild) enrollBus(head, firstChild.id, { stop_id: firstRoute.stops[0].id });

  // ---------- attendance for the recent school days ----------
  const offDays = String(db.get('SELECT weekly_off FROM schools WHERE id = ?', schoolId).weekly_off).split(',').map(Number);
  const holidaySet = new Set(db.all('SELECT date FROM holidays WHERE school_id = ?', schoolId).map((h) => h.date));
  const schoolDays = [];
  for (let d = addDays(today, -spec.attendanceDays); d < today; d = addDays(d, 1)) {
    if (!offDays.includes(dayOfWeek(d)) && !holidaySet.has(d)) schoolDays.push(d);
  }
  const streakStudent = spec.specialStudents.find((x) => x.key === 'streak')?.ref;
  const statusFor = (s, d, idx) => {
    if (s.admitted > d) return null;
    if (streakStudent && s.id === streakStudent.id && idx >= schoolDays.length - 3) return 'A';
    const r = rand();
    if (r < s.absentRate) return 'A';
    if (r < s.absentRate + 0.04) return 'L';
    if (r < s.absentRate + 0.05) return 'E';
    return 'P';
  };
  schoolDays.forEach((d, idx) => {
    for (const sec of sections) {
      const entries = students
        .filter((s) => s.sectionId === sec.id)
        .map((s) => ({ student_id: s.id, status: statusFor(s, d, idx) }))
        .filter((e) => e.status);
      if (entries.length) saveAttendance(head, { section_id: sec.id, date: d, entries });
    }
  });
  // Today: some class teachers have already taken the roll call (absence SMS go out);
  // the sections in spec.leaveUnmarked are left for the live demo.
  if (!offDays.includes(dayOfWeek(today)) && !holidaySet.has(today)) {
    for (const sec of sections) {
      if (spec.leaveUnmarked.includes(`${sec.grade}${sec.name}`)) continue;
      const teacherId = db.get('SELECT class_teacher_id FROM sections WHERE id = ?', sec.id).class_teacher_id;
      const ctx = ctxAs(teacherId ?? users.head, {});
      const entries = students
        .filter((s) => s.sectionId === sec.id)
        .map((s) => ({ student_id: s.id, status: statusFor(s, today, schoolDays.length) }));
      saveAttendance(ctx, { section_id: sec.id, date: today, entries });
    }
  }

  // ---------- exams ----------
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const enterMarks = (examId, classId, include = () => true) => {
    const subs = db.all('SELECT * FROM subjects WHERE class_id = ? ORDER BY sort', classId);
    for (const sec of sections.filter((s) => s.class_id === classId)) {
      for (const sub of subs) {
        if (!include(sec, sub)) continue;
        const entries = students
          .filter((s) => s.sectionId === sec.id)
          .map((s) => {
            if (rand() < 0.01) return { student_id: s.id, absent: true };
            const v = (full) => (full ? Math.round(full * clamp(s.ability + (rand() - 0.5) * 0.3, 0.08, 1)) : null);
            return { student_id: s.id, cq: v(sub.cq_full), mcq: v(sub.mcq_full), prac: v(sub.prac_full) };
          });
        saveMarks(head, examId, { section_id: sec.id, subject_id: sub.id, entries });
      }
    }
  };
  const classIds = [...new Set(sections.map((s) => s.class_id))];
  for (const classId of classIds) {
    const grade = sections.find((s) => s.class_id === classId).grade;
    const half = createExam(head, { class_id: classId, name: 'Half-Yearly Examination', name_bn: 'অর্ধ-বার্ষিক পরীক্ষা', year });
    enterMarks(half.id, classId);
    publishExam(head, half.id, { send_sms: false });
    db.run('UPDATE exams SET published_at = ? WHERE id = ?', `${year}-07-10T08:00:00.000Z`, half.id);

    if (grade === 10) {
      const test = createExam(head, { class_id: classId, name: 'Test Examination', name_bn: 'টেস্ট পরীক্ষা', year });
      enterMarks(test.id, classId); // complete, waiting for the head teacher to publish
    } else {
      const annual = createExam(head, { class_id: classId, name: 'Annual Examination', name_bn: 'বার্ষিক পরীক্ষা', year });
      enterMarks(annual.id, classId, (sec, sub) => !spec.pendingMarks.includes(`${sec.grade}${sec.name}:${sub.code}`) && rand() < 0.7);
    }
  }

  // ---------- fees: month-by-month billing and payments ----------
  const firstPeriod = spec.feesFrom ?? `${year}-01`;
  const months = [];
  for (let p = firstPeriod; p <= currentPeriod(); p = addMonths(p, 1)) months.push(p);
  let trxSeq = 0;
  const trxId = (len) => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    trxSeq += 1;
    let out = '';
    for (let i = 0; i < len - 3; i++) out += chars[Math.floor(rand() * chars.length)];
    return out + pad(trxSeq % 1000, 3);
  };
  const pay = (s, amount, date) => {
    const r = rand();
    const method = r < 0.5 ? 'cash' : r < 0.85 ? 'bkash' : r < 0.95 ? 'nagad' : 'bank';
    const trx = method === 'bkash' ? trxId(10) : method === 'nagad' ? trxId(10) : method === 'bank' ? `DBBL-${trxId(8)}` : undefined;
    recordPayment(head, { student_id: s.id, amount, method, trx_id: trx, paid_on: date });
  };
  const defaulterFrom = addMonths(currentPeriod(), -2);
  months.forEach((p, i) => {
    generateMonthlyInvoices(head, { period: p });
    const recentMonth = i >= months.length - 2;
    for (const s of students) {
      if (s.behavior === 'late') continue;
      if (s.behavior === 'defaulter' && p >= defaulterFrom) continue;
      const date = `${p}-${pad(3 + Math.floor(rand() * 6), 2)}`;
      if (date > today || date < s.admitted) continue;
      let { due } = studentBalance(db, s.id);
      if (s.behavior === 'advance' && i % 3 === 0) due += s.monthlyFee;
      if (due > 0) pay(s, due, date);
    }
    applyLateFines(head, { period: p });
    for (const s of students.filter((x) => x.behavior === 'late')) {
      if (recentMonth && rand() < 0.6) continue; // still owes the last month or two
      const date = `${p}-${pad(18 + Math.floor(rand() * 8), 2)}`;
      if (date > today) continue;
      const { due } = studentBalance(db, s.id);
      if (due > 0) pay(s, due, date);
    }
  });

  // ---------- notices ----------
  createNotice(head, {
    title: 'Victory Day holiday',
    body: `School will remain closed on 16 December (Victory Day). Students will join the Victory Day programme at 8:00 am.`,
    audience: 'all',
  });
  createNotice(head, {
    title: 'Annual examination schedule',
    body: 'Annual examinations for Class 6–9 start on 20 December. Collect admit cards from the office after clearing all dues.',
    audience: 'all',
  });
  createNotice(head, {
    title: 'Staff meeting',
    body: 'All teachers: staff meeting on Thursday after the 6th period about result processing.',
    audience: 'teachers',
  });

  return { schoolId, users };
}

const PASSWORDS = {
  head: 'Head@2026',
  office: 'Office@2026',
  teacher: 'Teacher@2026',
  student: 'Student@2026',
  parent: 'Parent@2026',
};

const HMHS = {
  seed: 20260101,
  name: 'Hazaribagh Model High School',
  name_bn: 'হাজারীবাগ মডেল হাই স্কুল',
  eiin: '108245',
  address: 'Hazaribagh, Dhaka-1209',
  phone: '01711-000111',
  areas: AREAS_DHAKA,
  phoneBase: 21000000,
  perSection: 11,
  attendanceDays: 75,
  classes: [
    { grade: 6, sections: ['A'], monthly_fee: 600, admission_fee: 2000 },
    { grade: 7, sections: ['A'], monthly_fee: 700, admission_fee: 2000 },
    { grade: 8, sections: ['A', 'B'], monthly_fee: 800, admission_fee: 2500 },
    { grade: 9, sections: ['A'], monthly_fee: 900, admission_fee: 3000 },
    { grade: 10, sections: ['A'], monthly_fee: 1000, admission_fee: 3000 },
  ],
  users: [
    { key: 'head', name: 'Md. Shamsul Huda', name_bn: 'মোঃ শামসুল হুদা', email: 'head@hmhs.test', phone: '01711000111', role: 'headteacher', password: PASSWORDS.head },
    { key: 'office', name: 'Afroza Begum', name_bn: 'আফরোজা বেগম', email: 'office@hmhs.test', phone: '01711000222', role: 'staff', password: PASSWORDS.office },
    { key: 'rehana', name: 'Rehana Parveen', name_bn: 'রেহানা পারভীন', email: 'teacher@hmhs.test', phone: '01711000333', role: 'teacher', password: PASSWORDS.teacher },
    { key: 'kamal', name: 'Kamal Hossain', name_bn: 'কামাল হোসেন', email: 'kamal@hmhs.test', role: 'teacher', password: PASSWORDS.teacher },
    { key: 'nasrin', name: 'Nasrin Sultana', name_bn: 'নাসরিন সুলতানা', email: 'nasrin@hmhs.test', role: 'teacher', password: PASSWORDS.teacher },
    { key: 'karim', name: 'Abdul Karim', name_bn: 'আব্দুল করিম', email: 'karim@hmhs.test', role: 'teacher', password: PASSWORDS.teacher },
    { key: 'tahmina', name: 'Tahmina Akter', name_bn: 'তাহমিনা আক্তার', email: 'tahmina@hmhs.test', role: 'teacher', password: PASSWORDS.teacher },
    { key: 'jahangir', name: 'Jahangir Alam', name_bn: 'জাহাঙ্গীর আলম', email: 'jahangir@hmhs.test', role: 'teacher', password: PASSWORDS.teacher },
    { key: 'shirin', name: 'Shirin Sultana', name_bn: 'শিরিন সুলতানা', email: 'shirin@hmhs.test', role: 'teacher', password: PASSWORDS.teacher },
    { key: 'mahbub', name: 'Mahbub Alam', name_bn: 'মাহবুব আলম', email: 'mahbub@hmhs.test', role: 'teacher', password: PASSWORDS.teacher },
  ],
  classTeachers: { '6A': 'tahmina', '7A': 'kamal', '8A': 'rehana', '8B': 'nasrin', '9A': 'karim', '10A': 'jahangir' },
  // [teacher for Class 6–8, teacher for Class 9–10]
  teacherFor: {
    BAN: ['rehana', 'shirin'],
    ENG: ['nasrin', 'shirin'],
    MATH: ['kamal', 'mahbub'],
    SCI: 'karim',
    AGR: 'karim',
    BGS: ['tahmina', 'jahangir'],
    REL: 'tahmina',
    ICT: 'jahangir',
  },
  specialStudents: [
    {
      key: 'tanvir',
      section: '8A',
      person: { name: 'Tanvir Ahmed', name_bn: 'তানভীর আহমেদ', gender: 'male', religion: 'Islam', guardian: 'Md. Rafiqul Islam', phone: '01711234567' },
      extra: { ability: 0.86, absentRate: 0.03, behavior: 'advance' },
    },
    {
      key: 'farhana',
      section: '8A',
      person: { name: 'Farhana Akter', name_bn: 'ফারহানা আক্তার', gender: 'female', religion: 'Islam', guardian: 'Abdur Rahim', phone: '01819345678' },
      extra: { ability: 0.74, absentRate: 0.06, behavior: 'late' },
    },
    {
      key: 'streak',
      section: '8A',
      person: { name: 'Naimul Islam', name_bn: 'নাঈমুল ইসলাম', gender: 'male', religion: 'Islam', guardian: 'Nazrul Islam', phone: '01912456789' },
      extra: { ability: 0.31, absentRate: 0.12, behavior: 'defaulter' },
    },
    {
      key: 'tahsin',
      section: '6A',
      person: { name: 'Tahsin Ahmed', name_bn: 'তাহসিন আহমেদ', gender: 'female', religion: 'Islam', guardian: 'Md. Rafiqul Islam', phone: '01711234567' },
      extra: { ability: 0.7, absentRate: 0.04, behavior: 'prompt' },
    },
  ],
  familyAccounts: [
    { name: 'Tanvir Ahmed', name_bn: 'তানভীর আহমেদ', email: 'student@hmhs.test', role: 'student', password: PASSWORDS.student, links: ['tanvir'] },
    { name: 'Md. Rafiqul Islam', name_bn: 'মোঃ রফিকুল ইসলাম', email: 'parent@hmhs.test', phone: '01711234567', role: 'parent', password: PASSWORDS.parent, links: ['tanvir', 'tahsin'] },
  ],
  leaveUnmarked: ['8A', '10A'],
  pendingMarks: ['8A:BAN', '8B:BAN'],
};

const SIS = {
  seed: 20260202,
  name: 'Savar Ideal School',
  name_bn: 'সাভার আইডিয়াল স্কুল',
  eiin: '109876',
  address: 'Savar, Dhaka-1340',
  phone: '01811-000444',
  areas: AREAS_SAVAR,
  phoneBase: 41000000,
  perSection: 9,
  attendanceDays: 30,
  feesFrom: addMonths(currentPeriod(), -3),
  classes: [
    { grade: 6, sections: ['A'], monthly_fee: 450, admission_fee: 1500 },
    { grade: 7, sections: ['A'], monthly_fee: 500, admission_fee: 1500 },
    { grade: 8, sections: ['A'], monthly_fee: 550, admission_fee: 1500 },
  ],
  users: [
    { key: 'head', name: 'Momtaz Begum', name_bn: 'মমতাজ বেগম', email: 'head@sis.test', phone: '01811000444', role: 'headteacher', password: PASSWORDS.head },
    { key: 'office', name: 'Selim Reza', name_bn: 'সেলিম রেজা', email: 'office@sis.test', role: 'staff', password: PASSWORDS.office },
    { key: 't1', name: 'Rokeya Khatun', name_bn: 'রোকেয়া খাতুন', email: 'rokeya@sis.test', role: 'teacher', password: PASSWORDS.teacher },
    { key: 't2', name: 'Monirul Islam', name_bn: 'মনিরুল ইসলাম', email: 'monirul@sis.test', role: 'teacher', password: PASSWORDS.teacher },
    { key: 't3', name: 'Shirin Akter', name_bn: 'শিরিন আক্তার', email: 'shirin@sis.test', role: 'teacher', password: PASSWORDS.teacher },
  ],
  classTeachers: { '6A': 't1', '7A': 't2', '8A': 't3' },
  teacherFor: { BAN: 't1', ENG: 't1', MATH: 't2', SCI: 't2', ICT: 't2', BGS: 't3', REL: 't3', AGR: 't2' },
  specialStudents: [],
  familyAccounts: [],
  leaveUnmarked: [],
  pendingMarks: [],
};

export function seedDemo(db) {
  db.tx(() => {
    db.run(
      "INSERT INTO users (school_id, name, email, role, password_hash) VALUES (NULL, 'DevLoop Platform Admin', 'admin@devloop.test', 'superadmin', ?)",
      hashPassword('DevLoop@2026'),
    );
    buildSchool(db, HMHS);
    buildSchool(db, SIS);

    const admin = { db, user: db.get("SELECT * FROM users WHERE role = 'superadmin'"), school: null };
    for (let k = 3; k >= 1; k--) generateSubscriptionInvoices(admin, { period: addMonths(currentPeriod(), -k) });
    for (const inv of db.all('SELECT id, school_id, period FROM subscription_invoices ORDER BY period')) {
      const last = inv.period === addMonths(currentPeriod(), -1);
      if (!(last && inv.school_id !== 1)) markSubscriptionPaid(admin, inv.id, { reference: `BANK-${inv.period}-${inv.school_id}` });
    }
  });
}

// CLI: node src/db/seed.js --reset
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--reset')) {
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${config.dbFile}${suffix}`, { force: true });
  }
  const db = openDb(config.dbFile);
  if (db.get('SELECT 1 FROM schools LIMIT 1')) {
    console.log('Database already has data. Use --reset to recreate the demo data.');
  } else {
    const t = Date.now();
    seedDemo(db);
    const n = db.get('SELECT (SELECT COUNT(*) FROM students) AS students, (SELECT COUNT(*) FROM payments) AS payments, (SELECT COUNT(*) FROM attendance) AS attendance').students;
    console.log(`Demo data created in ${((Date.now() - t) / 1000).toFixed(1)}s (${n} students). Database: ${config.dbFile}`);
  }
  db.close();
}
