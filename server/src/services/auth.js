import { hashPassword, verifyPassword, validatePasswordStrength } from '../lib/auth.js';
import { HttpError, badRequest, str, nowIso } from '../lib/util.js';
import { audit } from './common.js';

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

// Used to keep response time the same whether or not the email exists.
const DUMMY_HASH = hashPassword('timing-equaliser-1');

export const publicUser = (u) => ({
  id: u.id,
  school_id: u.school_id,
  name: u.name,
  name_bn: u.name_bn,
  email: u.email,
  phone: u.phone,
  role: u.role,
});

export function login(db, { email, password }) {
  const e = str(email, 'Email', { max: 120 }).toLowerCase();
  const p = String(password ?? '');
  const user = db.get('SELECT * FROM users WHERE email = ?', e);

  if (!user) {
    verifyPassword(p, DUMMY_HASH);
    throw new HttpError(401, 'Incorrect email or password.');
  }
  if (user.locked_until && user.locked_until > nowIso()) {
    throw new HttpError(429, `Too many failed attempts. Try again after ${LOCK_MINUTES} minutes.`);
  }
  if (!verifyPassword(p, user.password_hash)) {
    const failed = user.failed_logins + 1;
    const lock = failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
    db.run('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?', lock ? 0 : failed, lock, user.id);
    throw new HttpError(401, lock ? `Too many failed attempts. Account locked for ${LOCK_MINUTES} minutes.` : 'Incorrect email or password.');
  }
  if (user.status !== 'active') throw new HttpError(403, 'This account is disabled. Contact the school office.');

  if (user.school_id) {
    const school = db.get('SELECT status FROM schools WHERE id = ?', user.school_id);
    if (school?.status !== 'active') {
      throw new HttpError(403, "This school's subscription is suspended. Please contact Pathshala360 support.");
    }
  }
  db.run('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?', nowIso(), user.id);
  audit({ db, user }, 'auth.login', 'user', user.id);
  return user;
}

export function changePassword(ctx, { current_password, new_password }) {
  const user = ctx.db.get('SELECT * FROM users WHERE id = ?', ctx.user.id);
  if (!verifyPassword(String(current_password ?? ''), user.password_hash)) {
    throw badRequest('Current password is incorrect.');
  }
  const weak = validatePasswordStrength(new_password);
  if (weak) throw badRequest(weak);
  // Bumping token_version signs out every other session of this user.
  ctx.db.run(
    'UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?',
    hashPassword(new_password),
    user.id,
  );
  audit(ctx, 'auth.change_password', 'user', user.id);
  return ctx.db.get('SELECT * FROM users WHERE id = ?', user.id);
}
