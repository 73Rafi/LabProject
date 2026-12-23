import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const serverRoot = path.resolve(import.meta.dirname, '..');
const dataDir = process.env.DATA_DIR || path.join(serverRoot, 'data');

let cachedSecret = null;

// The session secret comes from SESSION_SECRET in production. In development a
// random secret is generated once and kept in data/ so sessions survive restarts.
export function getSessionSecret() {
  if (cachedSecret) return cachedSecret;
  if (process.env.SESSION_SECRET) {
    cachedSecret = process.env.SESSION_SECRET;
    return cachedSecret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET must be set in production.');
  }
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, '.session-secret');
  if (fs.existsSync(file)) {
    cachedSecret = fs.readFileSync(file, 'utf8').trim();
  } else {
    cachedSecret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(file, cachedSecret, { mode: 0o600 });
  }
  return cachedSecret;
}

export const config = {
  port: Number(process.env.PORT || 4000),
  isProd: process.env.NODE_ENV === 'production',
  dataDir,
  dbFile: process.env.DB_FILE || path.join(dataDir, 'sms.db'),
  sessionHours: Number(process.env.SESSION_HOURS || 12),
  cookieName: 'sms_session',
  studyNestUrl: process.env.STUDYNEST_URL || '',
  studyNestSsoSecret: process.env.STUDYNEST_SSO_SECRET || '',
  // SMS gateway: 'log' simulates delivery (development); 'http' posts to SMS_API_URL.
  smsProvider: process.env.SMS_PROVIDER || 'log',
  smsApiUrl: process.env.SMS_API_URL || '',
  smsApiKey: process.env.SMS_API_KEY || '',
  smsSenderId: process.env.SMS_SENDER_ID || 'DevLoopSMS',
  // Cost per SMS segment in BDT, used for usage reports.
  smsRateBdt: Number(process.env.SMS_RATE_BDT || 0.35),
  clientDist: path.resolve(serverRoot, '../client/dist'),
};
