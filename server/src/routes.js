import express from 'express';
import { HttpError } from './lib/util.js';
import { authenticate, loginRateLimit, setSessionCookie, clearSessionCookie } from './middleware.js';
import { login, changePassword, publicUser } from './services/auth.js';
import { getMeta, updateSettings, updateClass, updateSection, auditLog } from './services/school.js';
import { getDashboard } from './services/dashboard.js';
import { listStudents, getStudent, admitStudent, updateStudent, setStudentStatus } from './services/students.js';
import { getSheet, saveAttendance, monthlyRegister, studentAttendance, listHolidays, addHoliday, removeHoliday } from './services/attendance.js';
import {
  listExams,
  createExam,
  deleteExam,
  examDetail,
  getMarkSheet,
  saveMarks,
  publishExam,
  unpublishExam,
  examResults,
  marksheet,
  studentResults,
} from './services/exams.js';
import {
  feeSummary,
  generateMonthlyInvoices,
  createInvoice,
  billClass,
  cancelInvoice,
  waiveFine,
  applyLateFines,
  recordPayment,
  voidPayment,
  getReceipt,
  studentLedger,
  listDues,
  sendDueReminders,
  listPayments,
} from './services/fees.js';
import { getRoutine, setSlot } from './services/routine.js';
import { listBusRoutes, saveBusRoute, studentTransport, enrollBus, cancelBus, updateBusLocation, familyTimetable } from './services/transport.js';
import { listNotices, createNotice, deleteNotice, noticeSmsEstimate } from './services/notices.js';
import { smsLog } from './services/sms.js';
import { listUsers, createUser, updateUser, resetPassword } from './services/users.js';
import { platformOverview, onboardSchool, setSchoolStatus, generateSubscriptionInvoices, markSubscriptionPaid } from './services/platform.js';
import { createStudyNestTicket, redeemStudyNestTicket, studyNestLaunchUrl } from './services/studynest-sso.js';
import { config } from './config.js';

const ctxOf = (req) => ({ db: req.app.locals.db, user: req.user, school: req.school });

/** Wraps a service call: fn(ctx, req) → JSON response. */
const h = (fn) => async (req, res) => {
  const out = await fn(ctxOf(req), req);
  res.json(out ?? { ok: true });
};
const id = (req, name = 'id') => {
  const n = Number(req.params[name]);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, 'Invalid id.');
  return n;
};

/** School-scoped routes are not available to the platform super-admin (no school). */
const schoolOnly = (req, res, next) => (req.user.school_id ? next() : next(new HttpError(403, 'This area belongs to a school account.')));

export function buildApi() {
  const api = express.Router();

  // ---------- auth ----------
  api.post('/auth/login', loginRateLimit, (req, res) => {
    const db = req.app.locals.db;
    const user = login(db, req.body ?? {});
    setSessionCookie(res, user);
    res.json({ user: { ...publicUser(user), studynest_enabled: Boolean(config.studyNestUrl && config.studyNestSsoSecret) } });
  });
  api.post('/auth/logout', (req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // StudyNest redeems opaque SSO tickets server-to-server with the shared secret.
  api.post('/auth/studynest/exchange', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const profile = redeemStudyNestTicket(
      req.app.locals.db,
      req.body?.ticket,
      req.get('x-studynest-sso-secret'),
    );
    res.json({ user: profile });
  });

  api.use(authenticate);

  api.get('/auth/me', (req, res) => res.json({ user: { ...publicUser(req.user), studynest_enabled: Boolean(config.studyNestUrl && config.studyNestSsoSecret) } }));
  api.post('/auth/change-password', (req, res) => {
    const user = changePassword(ctxOf(req), req.body ?? {});
    setSessionCookie(res, user); // keep this device signed in; others are signed out
    res.json({ ok: true });
  });
  api.get('/auth/studynest/launch', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { ticket } = createStudyNestTicket(req.app.locals.db, req.user);
    res.redirect(303, studyNestLaunchUrl(config.studyNestUrl, ticket));
  });

  // ---------- platform (DevLoop super-admin) ----------
  api.get('/platform', h((ctx) => platformOverview(ctx)));
  api.post('/platform/schools', h((ctx, req) => onboardSchool(ctx, req.body ?? {})));
  api.put('/platform/schools/:id/status', h((ctx, req) => setSchoolStatus(ctx, id(req), req.body ?? {})));
  api.post('/platform/billing', h((ctx, req) => generateSubscriptionInvoices(ctx, req.body ?? {})));
  api.post('/platform/billing/:id/paid', h((ctx, req) => markSubscriptionPaid(ctx, id(req), req.body ?? {})));

  api.use(schoolOnly);

  // ---------- school ----------
  api.get('/meta', h((ctx) => getMeta(ctx)));
  api.get('/dashboard', h((ctx) => getDashboard(ctx)));
  api.put('/settings', h((ctx, req) => updateSettings(ctx, req.body ?? {})));
  api.put('/classes/:id', h((ctx, req) => updateClass(ctx, id(req), req.body ?? {})));
  api.put('/sections/:id', h((ctx, req) => updateSection(ctx, id(req), req.body ?? {})));
  api.get('/audit', h((ctx, req) => auditLog(ctx, req.query)));

  // ---------- students ----------
  api.get('/students', h((ctx, req) => listStudents(ctx, req.query)));
  api.post('/students', h((ctx, req) => admitStudent(ctx, req.body ?? {})));
  api.get('/students/:id', h((ctx, req) => getStudent(ctx, id(req))));
  api.put('/students/:id', h((ctx, req) => updateStudent(ctx, id(req), req.body ?? {})));
  api.put('/students/:id/status', h((ctx, req) => setStudentStatus(ctx, id(req), req.body ?? {})));
  api.get('/students/:id/attendance', h((ctx, req) => studentAttendance(ctx, id(req), req.query)));
  api.get('/students/:id/results', h((ctx, req) => studentResults(ctx, id(req))));
  api.get('/students/:id/fees', h((ctx, req) => studentLedger(ctx, id(req))));

  // ---------- attendance ----------
  api.get('/attendance/sheet', h((ctx, req) => getSheet(ctx, req.query)));
  api.post('/attendance', h((ctx, req) => saveAttendance(ctx, req.body ?? {})));
  api.get('/attendance/register', h((ctx, req) => monthlyRegister(ctx, req.query)));
  api.get('/holidays', h((ctx, req) => listHolidays(ctx, req.query)));
  api.post('/holidays', h((ctx, req) => addHoliday(ctx, req.body ?? {})));
  api.delete('/holidays/:id', h((ctx, req) => removeHoliday(ctx, id(req))));

  // ---------- exams ----------
  api.get('/exams', h((ctx, req) => listExams(ctx, req.query)));
  api.post('/exams', h((ctx, req) => createExam(ctx, req.body ?? {})));
  api.get('/exams/:id', h((ctx, req) => examDetail(ctx, id(req))));
  api.delete('/exams/:id', h((ctx, req) => deleteExam(ctx, id(req))));
  api.get('/exams/:id/marks', h((ctx, req) => getMarkSheet(ctx, id(req), req.query)));
  api.put('/exams/:id/marks', h((ctx, req) => saveMarks(ctx, id(req), req.body ?? {})));
  api.post('/exams/:id/publish', h((ctx, req) => publishExam(ctx, id(req), req.body ?? {})));
  api.post('/exams/:id/unpublish', h((ctx, req) => unpublishExam(ctx, id(req), req.body ?? {})));
  api.get('/exams/:id/results', h((ctx, req) => examResults(ctx, id(req), req.query)));
  api.get('/exams/:id/marksheet/:studentId', h((ctx, req) => marksheet(ctx, id(req), id(req, 'studentId'))));

  // ---------- fees ----------
  api.get('/fees/summary', h((ctx, req) => feeSummary(ctx, req.query)));
  api.post('/fees/generate', h((ctx, req) => generateMonthlyInvoices(ctx, req.body ?? {})));
  api.post('/fees/invoices', h((ctx, req) => createInvoice(ctx, req.body ?? {})));
  api.post('/fees/bill-class', h((ctx, req) => billClass(ctx, req.body ?? {})));
  api.post('/fees/invoices/:id/cancel', h((ctx, req) => cancelInvoice(ctx, id(req), req.body ?? {})));
  api.post('/fees/invoices/:id/waive-fine', h((ctx, req) => waiveFine(ctx, id(req), req.body ?? {})));
  api.post('/fees/late-fines', h((ctx, req) => applyLateFines(ctx, req.body ?? {})));
  api.get('/fees/payments', h((ctx, req) => listPayments(ctx, req.query)));
  api.post('/fees/payments', h((ctx, req) => recordPayment(ctx, req.body ?? {})));
  api.post('/fees/payments/:id/void', h((ctx, req) => voidPayment(ctx, id(req), req.body ?? {})));
  api.get('/fees/receipts/:id', h((ctx, req) => getReceipt(ctx, id(req))));
  api.get('/fees/dues', h((ctx, req) => listDues(ctx, req.query)));
  api.post('/fees/reminders', h((ctx, req) => sendDueReminders(ctx, req.body ?? {})));

  // ---------- routine ----------
  api.get('/routine', h((ctx, req) => getRoutine(ctx, req.query)));
  api.put('/routine', h((ctx, req) => setSlot(ctx, req.body ?? {})));

  // ---------- family timetable and school transport ----------
  api.get('/family/timetable', h((ctx, req) => familyTimetable(ctx, req.query)));
  api.get('/transport/routes', h((ctx) => listBusRoutes(ctx)));
  api.post('/transport/routes', h((ctx, req) => saveBusRoute(ctx, null, req.body ?? {})));
  api.put('/transport/routes/:id', h((ctx, req) => saveBusRoute(ctx, id(req), req.body ?? {})));
  api.put('/transport/routes/:id/location', h((ctx, req) => updateBusLocation(ctx, id(req), req.body ?? {})));
  api.get('/students/:id/transport', (req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  }, h((ctx, req) => studentTransport(ctx, id(req))));
  api.put('/students/:id/transport', h((ctx, req) => enrollBus(ctx, id(req), req.body ?? {})));
  api.delete('/students/:id/transport', h((ctx, req) => cancelBus(ctx, id(req))));

  // ---------- communication ----------
  api.get('/notices', h((ctx) => listNotices(ctx)));
  api.post('/notices', h((ctx, req) => createNotice(ctx, req.body ?? {})));
  api.post('/notices/estimate', h((ctx, req) => noticeSmsEstimate(ctx, req.body ?? {})));
  api.delete('/notices/:id', h((ctx, req) => deleteNotice(ctx, id(req))));
  api.get('/sms', h((ctx, req) => smsLog(ctx, req.query)));

  // ---------- users ----------
  api.get('/users', h((ctx, req) => listUsers(ctx, req.query)));
  api.post('/users', h((ctx, req) => createUser(ctx, req.body ?? {})));
  api.put('/users/:id', h((ctx, req) => updateUser(ctx, id(req), req.body ?? {})));
  api.post('/users/:id/password', h((ctx, req) => resetPassword(ctx, id(req), req.body ?? {})));

  api.use((req, res, next) => next(new HttpError(404, 'API endpoint not found.')));
  return api;
}
