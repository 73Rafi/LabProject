import { str, int, oneOf, bool, badRequest } from '../lib/util.js';
import { normalizeBdPhone, smsSegments } from '../domain/sms.js';
import { config } from '../config.js';
import { audit, requireRole, MANAGERS, ownStudentIds, placeholders } from './common.js';
import { queueSms } from './sms.js';

const AUDIENCES = ['all', 'parents', 'teachers', 'students'];

export function listNotices(ctx) {
  const role = ctx.user.role;
  const visible =
    role === 'parent' ? ['all', 'parents'] : role === 'student' ? ['all', 'students'] : role === 'teacher' ? ['all', 'teachers'] : AUDIENCES;
  let classFilter = '';
  const params = [ctx.user.school_id, ...visible];
  const own = ownStudentIds(ctx);
  if (own) {
    const classIds = own.length
      ? ctx.db
          .all(`SELECT DISTINCT sec.class_id FROM students st JOIN sections sec ON sec.id = st.section_id WHERE st.id IN (${placeholders(own)})`, ...own)
          .map((r) => r.class_id)
      : [];
    classFilter = `AND (n.class_id IS NULL${classIds.length ? ` OR n.class_id IN (${placeholders(classIds)})` : ''})`;
    params.push(...classIds);
  }
  return ctx.db.all(
    `SELECT n.id, n.title, n.body, n.audience, n.class_id, c.name AS class_name, n.sms_count, n.created_at, u.name AS created_by_name
     FROM notices n LEFT JOIN classes c ON c.id = n.class_id LEFT JOIN users u ON u.id = n.created_by
     WHERE n.school_id = ? AND n.audience IN (${placeholders(visible)}) ${classFilter}
     ORDER BY n.created_at DESC, n.id DESC LIMIT 50`,
    ...params,
  );
}

function recipientPhones(ctx, classId) {
  const rows = ctx.db.all(
    `SELECT st.guardian_phone FROM students st JOIN sections sec ON sec.id = st.section_id
     WHERE st.school_id = ? AND st.status = 'active' ${classId ? 'AND sec.class_id = ?' : ''}`,
    ...(classId ? [ctx.user.school_id, classId] : [ctx.user.school_id]),
  );
  // Siblings share a guardian phone: send once per number.
  return [...new Set(rows.map((r) => normalizeBdPhone(r.guardian_phone)).filter(Boolean))];
}

/** Preview of how many SMS a notice would send and what it would cost. */
export function noticeSmsEstimate(ctx, { class_id, body, title }) {
  requireRole(ctx, ...MANAGERS);
  const classId = int(class_id, 'Class', { optional: true });
  const text = `${title ?? ''}: ${body ?? ''}`;
  const phones = recipientPhones(ctx, classId);
  const segments = smsSegments(text);
  return { recipients: phones.length, segments, cost: Math.round(phones.length * segments * config.smsRateBdt * 100) / 100 };
}

export function createNotice(ctx, input) {
  requireRole(ctx, ...MANAGERS);
  const title = str(input.title, 'Title', { max: 120 });
  const body = str(input.body, 'Notice text', { max: 1000 });
  const audience = oneOf(input.audience ?? 'all', 'Audience', AUDIENCES);
  const classId = int(input.class_id, 'Class', { optional: true });
  if (classId && !ctx.db.get('SELECT 1 FROM classes WHERE id = ? AND school_id = ?', classId, ctx.user.school_id)) {
    throw badRequest('Class not found.');
  }
  const sendSms = bool(input.send_sms);
  if (sendSms && !['all', 'parents'].includes(audience)) throw badRequest('SMS can only be sent for notices to parents (or everyone).');

  return ctx.db.tx(() => {
    const { id } = ctx.db.run(
      'INSERT INTO notices (school_id, title, body, audience, class_id, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      ctx.user.school_id,
      title,
      body,
      audience,
      classId,
      ctx.user.id,
    );
    let smsCount = 0;
    if (sendSms) {
      const message = `${title}: ${body}`.slice(0, 335);
      for (const phone of recipientPhones(ctx, classId)) {
        if (queueSms(ctx, { to: phone, category: 'notice', ref: `notice:${id}`, message }).queued) smsCount += 1;
      }
      ctx.db.run('UPDATE notices SET sms_count = ? WHERE id = ?', smsCount, id);
    }
    audit(ctx, 'notice.create', 'notice', id, { audience, class_id: classId, sms: smsCount });
    return { id, sms_count: smsCount };
  });
}

export function deleteNotice(ctx, id) {
  requireRole(ctx, ...MANAGERS);
  ctx.db.run('DELETE FROM notices WHERE id = ? AND school_id = ?', id, ctx.user.school_id);
  audit(ctx, 'notice.delete', 'notice', id);
  return { id };
}
