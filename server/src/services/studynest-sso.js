import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from '../lib/util.js';

const digest = (ticket) => crypto.createHash('sha256').update(ticket).digest('hex');

export function createStudyNestTicket(db, user) {
  if (user.role !== 'student' || !user.school_id) {
    throw new HttpError(403, 'Only a school student can open StudyNest.');
  }
  const student = db.get(
    `SELECT st.id, st.student_code, st.name, st.name_bn, st.status AS student_status, c.grade,
            u.id AS user_id, u.school_id, u.email, s.name AS school_name
     FROM users u
     JOIN students st ON st.user_id = u.id AND st.school_id = u.school_id
     JOIN schools s ON s.id = u.school_id
     JOIN sections sec ON sec.id = st.section_id
     JOIN classes c ON c.id = sec.class_id
     WHERE u.id = ? AND u.status = 'active' AND st.status = 'active' AND s.status = 'active'`,
    user.id,
  );
  if (!student) throw new HttpError(403, 'An active student profile is required to open StudyNest.');

  const ticket = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  db.tx(() => {
    db.run('DELETE FROM studynest_sso_tickets WHERE expires_at <= ? OR consumed_at IS NOT NULL', new Date().toISOString());
    db.run('INSERT INTO studynest_sso_tickets (ticket_hash, user_id, expires_at) VALUES (?, ?, ?)', digest(ticket), user.id, expiresAt);
  });
  return { ticket, expiresAt };
}

export function redeemStudyNestTicket(db, ticket, suppliedSecret) {
  if (!config.studyNestSsoSecret) throw new HttpError(503, 'StudyNest SSO is not configured.');
  const expected = Buffer.from(config.studyNestSsoSecret);
  const supplied = Buffer.from(String(suppliedSecret || ''));
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
    throw new HttpError(401, 'Invalid StudyNest SSO client credentials.');
  }
  if (typeof ticket !== 'string' || ticket.length < 40 || ticket.length > 100) {
    throw new HttpError(400, 'Invalid or expired StudyNest ticket.');
  }

  const now = new Date().toISOString();
  const result = db.tx(() => {
    const consumed = db.get(
      `UPDATE studynest_sso_tickets SET consumed_at = ?
       WHERE ticket_hash = ? AND consumed_at IS NULL AND expires_at > ?
       RETURNING user_id`,
      now,
      digest(ticket),
      now,
    );
    if (!consumed) return null;
    return db.get(
      `SELECT u.id, u.school_id, u.email, u.name, u.name_bn, st.id AS student_id,
              st.student_code, s.name AS school_name, c.grade
       FROM users u
       JOIN students st ON st.user_id = u.id AND st.school_id = u.school_id
       JOIN schools s ON s.id = u.school_id
       JOIN sections sec ON sec.id = st.section_id
       JOIN classes c ON c.id = sec.class_id
       WHERE u.id = ? AND u.role = 'student' AND u.status = 'active'
         AND st.status = 'active' AND s.status = 'active'`,
      consumed.user_id,
    );
  });
  if (!result) throw new HttpError(401, 'Invalid, expired, or already used StudyNest ticket.');
  return {
    sub: `school:${result.school_id}:student:${result.student_code}`,
    student_id: result.student_id,
    student_code: result.student_code,
    school_id: result.school_id,
    school_name: result.school_name,
    grade: result.grade,
    grade: result.grade,
    name: result.name,
    name_bn: result.name_bn,
    email: result.email,
    role: 'student',
  };
}

export function studyNestLaunchUrl(baseUrl, ticket) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new HttpError(503, 'StudyNest SSO is not configured.');
  }
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new HttpError(503, 'StudyNest must use HTTPS for SSO.');
  }
  url.hash = `sso_ticket=${encodeURIComponent(ticket)}`;
  return url.toString();
}
