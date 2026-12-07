import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  str,
  int,
  oneOf,
  date as dateArg,
  period as periodArg,
  todayDhaka,
  currentPeriod,
  addDays,
  addMonths,
  lastDayOfPeriod,
  nowIso,
  pad,
} from '../lib/util.js';
import { allocateFifo, discountFor, dueDateFor, invoiceNet, invoiceStatus, normalizeTrxId, PAYMENT_METHODS } from '../domain/fees.js';
import { audit, requireRole, MANAGERS, loadStudent, assertStudentAccess, nextCounter } from './common.js';
import { queueSms, smsAlreadySent } from './sms.js';

const monthLabel = (p) =>
  new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${p}-01T00:00:00Z`));

const INVOICE_WITH_PAID = `
  SELECT i.*, COALESCE((SELECT SUM(a.amount) FROM allocations a WHERE a.invoice_id = i.id), 0) AS paid
  FROM invoices i`;

function openInvoices(db, studentId) {
  return db
    .all(`${INVOICE_WITH_PAID} WHERE i.student_id = ? AND i.status = 'open' ORDER BY i.due_date, i.id`, studentId)
    .map((i) => ({ ...i, net: invoiceNet(i), remaining: invoiceNet(i) - i.paid }))
    .filter((i) => i.remaining > 0);
}

function paymentsWithCredit(db, studentId) {
  return db
    .all(
      `SELECT p.id, p.amount - COALESCE((SELECT SUM(a.amount) FROM allocations a WHERE a.payment_id = p.id), 0) AS credit
       FROM payments p WHERE p.student_id = ? AND p.voided = 0 ORDER BY p.paid_on, p.id`,
      studentId,
    )
    .filter((p) => p.credit > 0);
}

/** Current outstanding due and unused advance of one student. */
export function studentBalance(db, studentId) {
  const due = openInvoices(db, studentId).reduce((a, i) => a + i.remaining, 0);
  const advance = paymentsWithCredit(db, studentId).reduce((a, p) => a + p.credit, 0);
  return { due, advance };
}

/** Uses a student's unused advance to settle open invoices, oldest first. Returns taka applied. */
export function applyCredit(db, studentId) {
  const credits = paymentsWithCredit(db, studentId);
  if (!credits.length) return 0;
  let invoices = openInvoices(db, studentId);
  let applied = 0;
  for (const p of credits) {
    if (!invoices.length) break;
    const { allocations } = allocateFifo(p.credit, invoices);
    for (const a of allocations) {
      db.run('INSERT INTO allocations (payment_id, invoice_id, amount) VALUES (?, ?, ?)', p.id, a.invoice_id, a.amount);
      invoices.find((i) => i.id === a.invoice_id).remaining -= a.amount;
      applied += a.amount;
    }
    invoices = invoices.filter((i) => i.remaining > 0);
  }
  return applied;
}

export function insertInvoice(ctx, { studentId, kind, period = null, description, amount, discount = 0, dueDate }) {
  const year = (period ?? dueDate).slice(0, 4);
  const seq = nextCounter(ctx.db, ctx.user.school_id, `invoice:${year}`);
  const { id } = ctx.db.run(
    `INSERT INTO invoices (school_id, student_id, invoice_no, kind, period, description, amount, discount, due_date, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ctx.user.school_id,
    studentId,
    `INV-${year}-${pad(seq, 6)}`,
    kind,
    period,
    description,
    amount,
    discount,
    dueDate,
    ctx.user.id,
  );
  return id;
}

/** Tuition invoice for one student and month, if not already billed. Returns invoice id or null. */
export function billTuition(ctx, student, p) {
  if (!student.monthly_fee) return null;
  const exists = ctx.db.get(
    "SELECT 1 FROM invoices WHERE student_id = ? AND kind = 'tuition' AND period = ? AND status = 'open'",
    student.id,
    p,
  );
  if (exists) return null;
  return insertInvoice(ctx, {
    studentId: student.id,
    kind: 'tuition',
    period: p,
    description: `Tuition fee — ${monthLabel(p)}`,
    amount: student.monthly_fee,
    discount: discountFor(student.monthly_fee, student.discount_pct),
    dueDate: dueDateFor(p, ctx.school.due_day),
  });
}

// ---------------------------------------------------------------------------
// Billing runs
// ---------------------------------------------------------------------------

export function generateMonthlyInvoices(ctx, { period }) {
  requireRole(ctx, ...MANAGERS);
  const p = periodArg(period);
  if (p > addMonths(currentPeriod(), 1)) throw badRequest('Tuition can be billed at most one month in advance.');
  // Students admitted after the month ended are not billed for it.
  const students = ctx.db.all(
    `SELECT st.id, st.discount_pct, c.monthly_fee FROM students st
     JOIN sections sec ON sec.id = st.section_id JOIN classes c ON c.id = sec.class_id
     WHERE st.school_id = ? AND st.status = 'active' AND st.admission_date <= ?`,
    ctx.user.school_id,
    lastDayOfPeriod(p),
  );
  return ctx.db.tx(() => {
    let created = 0;
    let skipped = 0;
    let noFee = 0;
    let billed = 0;
    let creditApplied = 0;
    for (const s of students) {
      if (!s.monthly_fee) {
        noFee += 1;
        continue;
      }
      const id = billTuition(ctx, s, p);
      if (!id) {
        skipped += 1;
        continue;
      }
      created += 1;
      billed += s.monthly_fee - discountFor(s.monthly_fee, s.discount_pct);
      creditApplied += applyCredit(ctx.db, s.id);
    }
    audit(ctx, 'fees.generate', 'period', null, { period: p, created });
    return {
      period: p,
      created,
      skipped,
      no_fee: noFee,
      total_billed: billed,
      credit_applied: creditApplied,
      due_date: dueDateFor(p, ctx.school.due_day),
    };
  });
}

export function createInvoice(ctx, input) {
  requireRole(ctx, ...MANAGERS);
  const student = loadStudent(ctx, int(input.student_id, 'Student'));
  const kind = oneOf(input.kind, 'Fee type', ['admission', 'exam', 'other']);
  const description = str(input.description, 'Description', { max: 120 });
  const amount = int(input.amount, 'Amount', { min: 1, max: 200000 });
  const dueDate = dateArg(input.due_date, 'Due date', { optional: true }) ?? addDays(todayDhaka(), 7);
  return ctx.db.tx(() => {
    const id = insertInvoice(ctx, { studentId: student.id, kind, description, amount, dueDate });
    applyCredit(ctx.db, student.id);
    audit(ctx, 'fees.invoice_create', 'invoice', id, { kind, amount });
    return { id };
  });
}

/** Bills a one-off fee (e.g. exam fee) to every active student of a class. */
export function billClass(ctx, input) {
  requireRole(ctx, ...MANAGERS);
  const classId = int(input.class_id, 'Class');
  const kind = oneOf(input.kind, 'Fee type', ['exam', 'other']);
  const description = str(input.description, 'Description', { max: 120 });
  const amount = int(input.amount, 'Amount', { min: 1, max: 200000 });
  const dueDate = dateArg(input.due_date, 'Due date', { optional: true }) ?? addDays(todayDhaka(), 7);
  const students = ctx.db.all(
    `SELECT st.id FROM students st JOIN sections sec ON sec.id = st.section_id
     WHERE st.school_id = ? AND sec.class_id = ? AND st.status = 'active'`,
    ctx.user.school_id,
    classId,
  );
  if (!students.length) throw badRequest('This class has no active students.');
  return ctx.db.tx(() => {
    for (const s of students) {
      insertInvoice(ctx, { studentId: s.id, kind, description, amount, dueDate });
      applyCredit(ctx.db, s.id);
    }
    audit(ctx, 'fees.bill_class', 'class', classId, { kind, amount, count: students.length });
    return { created: students.length, total_billed: amount * students.length };
  });
}

export function cancelInvoice(ctx, id, { reason }) {
  requireRole(ctx, 'headteacher');
  const why = str(reason, 'Reason', { min: 5, max: 200 });
  const inv = ctx.db.get(`${INVOICE_WITH_PAID} WHERE i.id = ? AND i.school_id = ?`, id, ctx.user.school_id);
  if (!inv) throw notFound('Invoice not found.');
  if (inv.status === 'cancelled') throw conflict('Invoice is already cancelled.');
  if (inv.paid > 0) throw conflict('Payments are already applied to this invoice. Void those payments first.');
  ctx.db.run("UPDATE invoices SET status = 'cancelled', cancel_reason = ? WHERE id = ?", why, id);
  audit(ctx, 'fees.invoice_cancel', 'invoice', id, { reason: why });
  return { id };
}

export function waiveFine(ctx, id, { reason }) {
  requireRole(ctx, 'headteacher');
  const why = str(reason, 'Reason', { min: 5, max: 200 });
  const inv = ctx.db.get(`${INVOICE_WITH_PAID} WHERE i.id = ? AND i.school_id = ?`, id, ctx.user.school_id);
  if (!inv) throw notFound('Invoice not found.');
  if (!inv.fine) throw badRequest('This invoice has no fine.');
  if (inv.paid > invoiceNet(inv) - inv.fine) throw conflict('The fine has already been paid and cannot be waived.');
  ctx.db.run('UPDATE invoices SET fine = 0 WHERE id = ?', id);
  audit(ctx, 'fees.fine_waive', 'invoice', id, { fine: inv.fine, reason: why });
  return { id };
}

/** Adds the school's late fine to tuition of `period` that is past its due date and still unpaid. */
export function applyLateFines(ctx, { period }) {
  requireRole(ctx, ...MANAGERS);
  const p = periodArg(period);
  const fine = ctx.school.late_fine;
  if (!fine) return { fined: 0, amount: 0 };
  const candidates = ctx.db
    .all(
      `${INVOICE_WITH_PAID} WHERE i.school_id = ? AND i.kind = 'tuition' AND i.period = ? AND i.status = 'open'
       AND i.fine = 0 AND i.due_date < ?`,
      ctx.user.school_id,
      p,
      todayDhaka(),
    )
    .filter((i) => invoiceNet(i) - i.paid > 0);
  return ctx.db.tx(() => {
    for (const inv of candidates) ctx.db.run('UPDATE invoices SET fine = ? WHERE id = ?', fine, inv.id);
    audit(ctx, 'fees.late_fines', 'period', null, { period: p, count: candidates.length, fine });
    return { fined: candidates.length, amount: candidates.length * fine };
  });
}

// ---------------------------------------------------------------------------
// Payments
// ---------------------------------------------------------------------------

const MAX_BACKDATE_DAYS_STAFF = 7;

export function recordPayment(ctx, input) {
  requireRole(ctx, ...MANAGERS);
  const student = loadStudent(ctx, int(input.student_id, 'Student'));
  const amount = int(input.amount, 'Amount', { min: 1, max: 500000 });
  const method = oneOf(input.method, 'Payment method', PAYMENT_METHODS);
  const trx = normalizeTrxId(method, input.trx_id);
  if (trx.error) throw badRequest(trx.error);
  const today = todayDhaka();
  const paidOn = dateArg(input.paid_on, 'Payment date', { optional: true }) ?? today;
  if (paidOn > today) throw badRequest('Payment date cannot be in the future.');
  if (ctx.user.role !== 'headteacher' && paidOn < addDays(today, -MAX_BACKDATE_DAYS_STAFF)) {
    throw forbidden(`Office staff can back-date a payment by at most ${MAX_BACKDATE_DAYS_STAFF} days. Ask the head teacher.`);
  }
  const note = str(input.note, 'Note', { optional: true, max: 200 });

  if (trx.value) {
    const dup = ctx.db.get(
      'SELECT receipt_no FROM payments WHERE school_id = ? AND method = ? AND trx_id = ?',
      ctx.user.school_id,
      method,
      trx.value,
    );
    if (dup) throw conflict(`This transaction ID was already recorded on receipt ${dup.receipt_no}.`);
  }

  const paymentId = ctx.db.tx(() => {
    const year = paidOn.slice(0, 4);
    const receiptNo = `RCPT-${year}-${pad(nextCounter(ctx.db, ctx.user.school_id, `receipt:${year}`), 6)}`;
    const { id } = ctx.db.run(
      `INSERT INTO payments (school_id, student_id, receipt_no, amount, method, trx_id, paid_on, note, received_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ctx.user.school_id,
      student.id,
      receiptNo,
      amount,
      method,
      trx.value,
      paidOn,
      note,
      ctx.user.id,
    );
    const { allocations } = allocateFifo(amount, openInvoices(ctx.db, student.id));
    for (const a of allocations) {
      ctx.db.run('INSERT INTO allocations (payment_id, invoice_id, amount) VALUES (?, ?, ?)', id, a.invoice_id, a.amount);
    }
    if (ctx.school.sms_on_payment) {
      const { due } = studentBalance(ctx.db, student.id);
      queueSms(ctx, {
        to: student.guardian_phone,
        studentId: student.id,
        category: 'payment',
        ref: `payment:${id}`,
        message: `${student.name_bn || student.name}: ৳${amount} জমা হয়েছে। রসিদ ${receiptNo}। বর্তমান বকেয়া ৳${due}। ধন্যবাদ।`,
      });
    }
    audit(ctx, 'fees.payment', 'payment', id, { amount, method, receipt: receiptNo });
    return id;
  });
  return getReceipt(ctx, paymentId);
}

export function voidPayment(ctx, id, { reason }) {
  requireRole(ctx, 'headteacher');
  const why = str(reason, 'Reason', { min: 5, max: 200 });
  const payment = ctx.db.get('SELECT * FROM payments WHERE id = ? AND school_id = ?', id, ctx.user.school_id);
  if (!payment) throw notFound('Payment not found.');
  if (payment.voided) throw conflict('This payment is already void.');
  return ctx.db.tx(() => {
    ctx.db.run('DELETE FROM allocations WHERE payment_id = ?', id);
    ctx.db.run(
      'UPDATE payments SET voided = 1, void_reason = ?, voided_by = ?, voided_at = ? WHERE id = ?',
      why,
      ctx.user.id,
      nowIso(),
      id,
    );
    // Other advance payments of the student may now settle the re-opened invoices.
    applyCredit(ctx.db, payment.student_id);
    audit(ctx, 'fees.payment_void', 'payment', id, { amount: payment.amount, receipt: payment.receipt_no, reason: why });
    return { id, ...studentBalance(ctx.db, payment.student_id) };
  });
}

export function getReceipt(ctx, paymentId) {
  const payment = ctx.db.get(
    `SELECT p.*, u.name AS received_by_name FROM payments p LEFT JOIN users u ON u.id = p.received_by
     WHERE p.id = ? AND p.school_id = ?`,
    paymentId,
    ctx.user.school_id,
  );
  if (!payment) throw notFound('Receipt not found.');
  const student = assertStudentAccess(ctx, payment.student_id);
  const allocations = ctx.db.all(
    `SELECT a.amount, i.invoice_no, i.description, i.period, i.kind FROM allocations a
     JOIN invoices i ON i.id = a.invoice_id WHERE a.payment_id = ? ORDER BY i.due_date, i.id`,
    paymentId,
  );
  const allocated = allocations.reduce((a, x) => a + x.amount, 0);
  const s = ctx.school;
  return {
    payment,
    allocations,
    advance: payment.voided ? 0 : payment.amount - allocated,
    balance: studentBalance(ctx.db, student.id),
    student: {
      id: student.id,
      student_code: student.student_code,
      name: student.name,
      name_bn: student.name_bn,
      class_name: student.class_name,
      section_name: student.section_name,
      roll: student.roll,
      guardian_name: student.guardian_name,
    },
    school: { name: s.name, name_bn: s.name_bn, address: s.address, phone: s.phone, eiin: s.eiin },
  };
}

// ---------------------------------------------------------------------------
// Ledgers, dues and reports
// ---------------------------------------------------------------------------

export function studentLedger(ctx, studentId) {
  const student = assertStudentAccess(ctx, studentId);
  const today = todayDhaka();
  const invoices = ctx.db
    .all(`${INVOICE_WITH_PAID} WHERE i.student_id = ? ORDER BY i.due_date DESC, i.id DESC`, student.id)
    .map((i) => {
      const net = invoiceNet(i);
      return { ...i, net, remaining: i.status === 'open' ? Math.max(0, net - i.paid) : 0, state: invoiceStatus({ ...i, net }, today) };
    });
  const payments = ctx.db.all(
    `SELECT p.id, p.receipt_no, p.amount, p.method, p.trx_id, p.paid_on, p.note, p.voided, p.void_reason,
            u.name AS received_by_name
     FROM payments p LEFT JOIN users u ON u.id = p.received_by WHERE p.student_id = ? ORDER BY p.paid_on DESC, p.id DESC`,
    student.id,
  );
  const open = invoices.filter((i) => i.status === 'open');
  const { due, advance } = studentBalance(ctx.db, student.id);
  return {
    student: {
      id: student.id,
      name: student.name,
      name_bn: student.name_bn,
      student_code: student.student_code,
      class_name: student.class_name,
      section_name: student.section_name,
      roll: student.roll,
      discount_pct: student.discount_pct,
      guardian_phone: student.guardian_phone,
    },
    totals: {
      billed: open.reduce((a, i) => a + i.net, 0),
      paid: open.reduce((a, i) => a + i.paid, 0),
      due,
      overdue: open.filter((i) => i.state === 'overdue').reduce((a, i) => a + i.remaining, 0),
      advance,
    },
    invoices,
    payments,
  };
}

/** Outstanding dues per student (managers). */
export function listDues(ctx, { section_id, class_id, min_amount } = {}) {
  requireRole(ctx, ...MANAGERS);
  const today = todayDhaka();
  const min = int(min_amount, 'Minimum due', { optional: true, min: 0 }) ?? 1;
  const invRows = ctx.db.all(
    `SELECT i.student_id, i.due_date, i.amount - i.discount + i.fine AS net,
            COALESCE((SELECT SUM(a.amount) FROM allocations a WHERE a.invoice_id = i.id), 0) AS paid
     FROM invoices i WHERE i.school_id = ? AND i.status = 'open'`,
    ctx.user.school_id,
  );
  const byStudent = new Map();
  for (const r of invRows) {
    const remaining = r.net - r.paid;
    if (remaining <= 0) continue;
    const agg = byStudent.get(r.student_id) ?? { due: 0, overdue: 0, overdue_invoices: 0, oldest_due_date: null };
    agg.due += remaining;
    if (r.due_date < today) {
      agg.overdue += remaining;
      agg.overdue_invoices += 1;
      if (!agg.oldest_due_date || r.due_date < agg.oldest_due_date) agg.oldest_due_date = r.due_date;
    }
    byStudent.set(r.student_id, agg);
  }
  const filters = ['st.school_id = ?', "st.status = 'active'"];
  const params = [ctx.user.school_id];
  if (section_id) {
    filters.push('st.section_id = ?');
    params.push(int(section_id, 'Section'));
  }
  if (class_id) {
    filters.push('sec.class_id = ?');
    params.push(int(class_id, 'Class'));
  }
  const students = ctx.db.all(
    `SELECT st.id, st.student_code, st.name, st.name_bn, st.roll, st.guardian_name, st.guardian_phone,
            sec.id AS section_id, sec.name AS section_name, c.name AS class_name,
            (SELECT MAX(paid_on) FROM payments p WHERE p.student_id = st.id AND p.voided = 0) AS last_payment
     FROM students st JOIN sections sec ON sec.id = st.section_id JOIN classes c ON c.id = sec.class_id
     WHERE ${filters.join(' AND ')} ORDER BY c.grade, sec.name, st.roll`,
    ...params,
  );
  const rows = students
    .map((s) => ({ ...s, ...(byStudent.get(s.id) ?? { due: 0, overdue: 0, overdue_invoices: 0, oldest_due_date: null }) }))
    .filter((s) => s.due >= min)
    .sort((a, b) => b.overdue - a.overdue || b.due - a.due);
  return {
    rows,
    totals: {
      students: rows.length,
      due: rows.reduce((a, r) => a + r.due, 0),
      overdue: rows.reduce((a, r) => a + r.overdue, 0),
    },
  };
}

const REMINDER_COOLDOWN_DAYS = 7;

export function sendDueReminders(ctx, input = {}) {
  requireRole(ctx, ...MANAGERS);
  const { rows } = listDues(ctx, input);
  const since = new Date(Date.now() - REMINDER_COOLDOWN_DAYS * 86400_000).toISOString();
  let sent = 0;
  let skipped = 0;
  let invalid = 0;
  ctx.db.tx(() => {
    for (const r of rows.filter((x) => x.overdue > 0)) {
      const ref = `due:${r.id}`;
      if (smsAlreadySent(ctx, ref, since)) {
        skipped += 1;
        continue;
      }
      const out = queueSms(ctx, {
        to: r.guardian_phone,
        studentId: r.id,
        category: 'due_reminder',
        ref,
        message: `প্রিয় অভিভাবক, ${r.name_bn || r.name} (${r.class_name}, রোল ${r.roll}) এর বকেয়া ফি ৳${r.due}। অনুগ্রহ করে দ্রুত পরিশোধ করুন।`,
      });
      if (out.queued) sent += 1;
      else invalid += 1;
    }
    audit(ctx, 'fees.reminders', null, null, { sent, skipped, invalid });
  });
  return { sent, skipped_recent: skipped, invalid_phone: invalid, cooldown_days: REMINDER_COOLDOWN_DAYS };
}

export function listPayments(ctx, { from, to } = {}) {
  requireRole(ctx, ...MANAGERS);
  const today = todayDhaka();
  const start = dateArg(from, 'From date', { optional: true }) ?? today;
  const end = dateArg(to, 'To date', { optional: true }) ?? today;
  if (end < start) throw badRequest('"To" date must not be before "From" date.');
  const rows = ctx.db.all(
    `SELECT p.id, p.receipt_no, p.amount, p.method, p.trx_id, p.paid_on, p.voided, p.void_reason,
            st.id AS student_id, st.name AS student_name, st.student_code, st.roll, sec.name AS section_name, c.name AS class_name,
            u.name AS received_by_name
     FROM payments p JOIN students st ON st.id = p.student_id JOIN sections sec ON sec.id = st.section_id
     JOIN classes c ON c.id = sec.class_id LEFT JOIN users u ON u.id = p.received_by
     WHERE p.school_id = ? AND p.paid_on BETWEEN ? AND ? ORDER BY p.paid_on DESC, p.id DESC`,
    ctx.user.school_id,
    start,
    end,
  );
  const valid = rows.filter((r) => !r.voided);
  const byMethod = Object.fromEntries(PAYMENT_METHODS.map((m) => [m, valid.filter((r) => r.method === m).reduce((a, r) => a + r.amount, 0)]));
  return { from: start, to: end, rows, totals: { count: valid.length, amount: valid.reduce((a, r) => a + r.amount, 0), by_method: byMethod } };
}

export function feeSummary(ctx, { period } = {}) {
  requireRole(ctx, ...MANAGERS);
  const p = period ? periodArg(period) : currentPeriod();
  const sid = ctx.user.school_id;
  const monthInvoices = `i.school_id = ? AND i.status = 'open' AND ((i.kind = 'tuition' AND i.period = ?) OR (i.kind != 'tuition' AND substr(i.due_date, 1, 7) = ?))`;
  const billing = ctx.db.get(
    `SELECT COUNT(*) AS invoices, COALESCE(SUM(i.amount - i.discount + i.fine), 0) AS billed,
            COALESCE(SUM(i.discount), 0) AS discounts, COALESCE(SUM(i.fine), 0) AS fines,
            COALESCE(SUM((SELECT COALESCE(SUM(a.amount), 0) FROM allocations a WHERE a.invoice_id = i.id)), 0) AS collected
     FROM invoices i WHERE ${monthInvoices}`,
    sid,
    p,
    p,
  );
  const cash = ctx.db.get(
    `SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS amount FROM payments
     WHERE school_id = ? AND voided = 0 AND substr(paid_on, 1, 7) = ?`,
    sid,
    p,
  );
  const byMethod = ctx.db.all(
    `SELECT method, COALESCE(SUM(amount), 0) AS amount, COUNT(*) AS count FROM payments
     WHERE school_id = ? AND voided = 0 AND substr(paid_on, 1, 7) = ? GROUP BY method`,
    sid,
    p,
  );
  const daily = ctx.db.all(
    `SELECT paid_on AS date, SUM(amount) AS amount FROM payments
     WHERE school_id = ? AND voided = 0 AND substr(paid_on, 1, 7) = ? GROUP BY paid_on ORDER BY paid_on`,
    sid,
    p,
  );
  const byClass = ctx.db.all(
    `SELECT c.id AS class_id, c.name AS class_name, COUNT(i.id) AS invoices,
            COALESCE(SUM(i.amount - i.discount + i.fine), 0) AS billed,
            COALESCE(SUM((SELECT COALESCE(SUM(a.amount), 0) FROM allocations a WHERE a.invoice_id = i.id)), 0) AS collected
     FROM invoices i JOIN students st ON st.id = i.student_id JOIN sections sec ON sec.id = st.section_id
     JOIN classes c ON c.id = sec.class_id
     WHERE i.school_id = ? AND i.status = 'open' AND i.kind = 'tuition' AND i.period = ?
     GROUP BY c.id ORDER BY c.grade`,
    sid,
    p,
  );
  const trend = [];
  for (let k = 5; k >= 0; k--) {
    const tp = addMonths(p, -k);
    const row = ctx.db.get(
      `SELECT COALESCE(SUM(i.amount - i.discount + i.fine), 0) AS billed,
              COALESCE(SUM((SELECT COALESCE(SUM(a.amount), 0) FROM allocations a WHERE a.invoice_id = i.id)), 0) AS collected
       FROM invoices i WHERE i.school_id = ? AND i.status = 'open' AND i.kind = 'tuition' AND i.period = ?`,
      sid,
      tp,
    );
    trend.push({ period: tp, ...row });
  }
  const dues = listDues(ctx, {});
  const generated = !!ctx.db.get(
    "SELECT 1 FROM invoices WHERE school_id = ? AND kind = 'tuition' AND period = ? LIMIT 1",
    sid,
    p,
  );
  return {
    period: p,
    tuition_generated: generated,
    billed: billing.billed,
    discounts: billing.discounts,
    fines: billing.fines,
    collected_against_month: billing.collected,
    collection_rate: billing.billed ? Math.round((billing.collected * 1000) / billing.billed) / 10 : null,
    cash_received: cash.amount,
    receipts: cash.count,
    by_method: byMethod,
    daily,
    by_class: byClass,
    trend,
    outstanding: dues.totals,
    late_fine: ctx.school.late_fine,
    due_day: ctx.school.due_day,
  };
}
