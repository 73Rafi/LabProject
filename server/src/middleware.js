import { config, getSessionSecret } from './config.js';
import { signToken, verifyToken, parseCookies } from './lib/auth.js';
import { HttpError } from './lib/util.js';

export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
  );
  if (config.isProd) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

// CSRF: state-changing API calls must carry a custom header. Browsers do not let
// other sites add custom headers to cross-origin requests without CORS (which
// this API never grants), so a forged form post or image request is rejected.
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'devloop-sms') return next(new HttpError(403, 'Request blocked (missing client header).'));
  next();
}

// Simple per-IP limiter for the login endpoint (per-account lockout lives in the auth service).
const attempts = new Map();
export function loginRateLimit(req, res, next) {
  const key = req.ip;
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.reset < now) {
    attempts.set(key, { count: 1, reset: now + 15 * 60_000 });
    return next();
  }
  entry.count += 1;
  if (entry.count > 30) return next(new HttpError(429, 'Too many sign-in attempts from this device. Try again in 15 minutes.'));
  next();
}

export function setSessionCookie(res, user) {
  const token = signToken({ sub: user.id, tv: user.token_version }, getSessionSecret(), config.sessionHours * 3600);
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.isProd,
    maxAge: config.sessionHours * 3600_000,
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(config.cookieName, { path: '/', httpOnly: true, sameSite: 'strict', secure: config.isProd });
}

export function authenticate(req, res, next) {
  const token = parseCookies(req.headers.cookie)[config.cookieName];
  if (!token) return next(new HttpError(401, 'Please sign in.'));
  const payload = verifyToken(token, getSessionSecret());
  if (!payload) return next(new HttpError(401, 'Your session has expired. Please sign in again.'));
  const db = req.app.locals.db;
  const user = db.get(
    'SELECT id, school_id, name, name_bn, email, phone, role, status, token_version FROM users WHERE id = ?',
    payload.sub,
  );
  if (!user || user.status !== 'active' || user.token_version !== payload.tv) {
    return next(new HttpError(401, 'Your session has ended. Please sign in again.'));
  }
  let school = null;
  if (user.school_id) {
    school = db.get('SELECT * FROM schools WHERE id = ?', user.school_id);
    if (!school || school.status !== 'active') {
      return next(new HttpError(403, "This school's subscription is suspended. Please contact Pathshala360 support."));
    }
  }
  req.user = user;
  req.school = school;
  next();
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
  if (String(err?.message).includes('UNIQUE constraint failed')) {
    return res.status(409).json({ error: 'This record already exists.' });
  }
  if (String(err?.message).includes('CHECK constraint failed') || String(err?.message).includes('FOREIGN KEY constraint failed')) {
    return res.status(400).json({ error: 'The data is not valid for this operation.' });
  }
  console.error('[api] unexpected error:', err);
  res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
}
