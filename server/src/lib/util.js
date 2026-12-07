export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (message, details) => new HttpError(400, message, details);
export const forbidden = (message = 'You do not have permission to do this.') => new HttpError(403, message);
export const notFound = (message = 'Not found.') => new HttpError(404, message);
export const conflict = (message, details) => new HttpError(409, message, details);

// ---------- dates (the school day is always Bangladesh time) ----------

const dhakaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dhaka',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export const todayDhaka = () => dhakaDate.format(new Date());
export const currentPeriod = () => todayDhaka().slice(0, 7);
export const nowIso = () => new Date().toISOString();

export const isDate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
export const isPeriod = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export const dayOfWeek = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const addDays = (date, n) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const lastDayOfPeriod = (period) => {
  const [y, m] = period.split('-').map(Number);
  return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};
export const addMonths = (period, n) => {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
export const pad = (n, width) => String(n).padStart(width, '0');

// ---------- input validation ----------

const isBlank = (v) => v === undefined || v === null || String(v).trim() === '';

export function str(value, label, { min = 1, max = 200, optional = false } = {}) {
  if (isBlank(value)) {
    if (optional) return null;
    throw badRequest(`${label} is required.`);
  }
  const s = String(value).trim();
  if (s.length < min || s.length > max) throw badRequest(`${label} must be ${min}–${max} characters.`);
  return s;
}

export function int(value, label, { min = -Infinity, max = Infinity, optional = false } = {}) {
  if (isBlank(value)) {
    if (optional) return null;
    throw badRequest(`${label} is required.`);
  }
  const n = Number(value);
  if (!Number.isInteger(n)) throw badRequest(`${label} must be a whole number.`);
  if (n < min || n > max) throw badRequest(`${label} must be between ${min} and ${max}.`);
  return n;
}

export function num(value, label, { min = -Infinity, max = Infinity, optional = false } = {}) {
  if (isBlank(value)) {
    if (optional) return null;
    throw badRequest(`${label} is required.`);
  }
  const n = Number(value);
  if (!Number.isFinite(n)) throw badRequest(`${label} must be a number.`);
  if (n < min || n > max) throw badRequest(`${label} must be between ${min} and ${max}.`);
  if (Math.round(n * 100) !== n * 100) throw badRequest(`${label} can have at most 2 decimal places.`);
  return n;
}

export function oneOf(value, label, allowed, { optional = false } = {}) {
  if (isBlank(value)) {
    if (optional) return null;
    throw badRequest(`${label} is required.`);
  }
  if (!allowed.includes(value)) throw badRequest(`${label} must be one of: ${allowed.join(', ')}.`);
  return value;
}

export function date(value, label, { optional = false } = {}) {
  if (isBlank(value)) {
    if (optional) return null;
    throw badRequest(`${label} is required.`);
  }
  if (!isDate(value)) throw badRequest(`${label} must be a valid date (YYYY-MM-DD).`);
  return value;
}

export function period(value, label = 'Month') {
  if (!isPeriod(value)) throw badRequest(`${label} must be in YYYY-MM format.`);
  return value;
}

export const bool = (v) => v === true || v === 1 || v === '1' || v === 'true';
