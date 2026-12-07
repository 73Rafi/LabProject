import { config } from '../config.js';
import { normalizeBdPhone, smsSegments } from '../domain/sms.js';
import { nowIso, period as periodArg, currentPeriod } from '../lib/util.js';
import { requireRole, MANAGERS } from './common.js';

// Outbox pattern: business operations only INSERT a 'queued' row inside their
// own transaction. A background dispatcher delivers queued messages, so a slow
// or failed SMS gateway never blocks or rolls back attendance, results or fees.

export function queueSms(ctx, { to, message, category, studentId = null, ref = null }) {
  const phone = normalizeBdPhone(to);
  const segments = smsSegments(message);
  const status = phone ? 'queued' : 'failed';
  const cost = phone ? Math.round(segments * config.smsRateBdt * 100) / 100 : 0;
  ctx.db.run(
    `INSERT INTO sms_outbox (school_id, to_phone, student_id, category, ref, message, segments, cost, status, error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ctx.user.school_id,
    phone ?? String(to ?? ''),
    studentId,
    category,
    ref,
    message,
    segments,
    cost,
    status,
    phone ? null : 'Invalid Bangladeshi mobile number',
    nowIso(),
  );
  return { queued: !!phone, segments, cost };
}

/** True if a message with this ref was already sent (optionally after `sinceIso`). */
export function smsAlreadySent(ctx, ref, sinceIso = null) {
  return !!ctx.db.get(
    `SELECT 1 FROM sms_outbox WHERE school_id = ? AND ref = ? AND status != 'failed' ${sinceIso ? 'AND created_at >= ?' : ''} LIMIT 1`,
    ...(sinceIso ? [ctx.user.school_id, ref, sinceIso] : [ctx.user.school_id, ref]),
  );
}

// ---------- gateway adapters ----------

const providers = {
  // Development / demo: delivery is simulated and recorded.
  async log() {
    return { ok: true };
  },
  // Generic HTTP gateway (most Bangladeshi bulk-SMS providers accept a JSON or
  // form POST with api key, sender id, number and message). Adjust field names
  // to the chosen provider's API.
  async http(phone, message) {
    const res = await fetch(config.smsApiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: config.smsApiKey,
        senderid: config.smsSenderId,
        number: `88${phone}`,
        message,
        type: /[^\x00-\x7F]/.test(message) ? 'unicode' : 'text',
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { ok: false, error: `Gateway HTTP ${res.status}` };
    return { ok: true };
  },
};

export async function dispatchQueued(db, limit = 50) {
  const send = providers[config.smsProvider] ?? providers.log;
  const batch = db.all("SELECT id, to_phone, message FROM sms_outbox WHERE status = 'queued' ORDER BY id LIMIT ?", limit);
  for (const msg of batch) {
    let result;
    try {
      result = await send(msg.to_phone, msg.message);
    } catch (err) {
      result = { ok: false, error: err.message };
    }
    db.run(
      'UPDATE sms_outbox SET status = ?, error = ?, sent_at = ? WHERE id = ?',
      result.ok ? 'sent' : 'failed',
      result.ok ? null : result.error,
      nowIso(),
      msg.id,
    );
  }
  return batch.length;
}

export function startSmsDispatcher(db, intervalMs = 3000) {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await dispatchQueued(db);
    } catch (err) {
      console.error('[sms] dispatch failed:', err.message);
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

// ---------- reporting ----------

export function smsLog(ctx, { month } = {}) {
  requireRole(ctx, ...MANAGERS);
  const p = month ? periodArg(month) : currentPeriod();
  const sid = ctx.user.school_id;
  const messages = ctx.db.all(
    `SELECT o.id, o.to_phone, o.category, o.message, o.segments, o.cost, o.status, o.error, o.created_at,
            st.name AS student_name
     FROM sms_outbox o LEFT JOIN students st ON st.id = o.student_id
     WHERE o.school_id = ? AND substr(o.created_at, 1, 7) = ?
     ORDER BY o.id DESC LIMIT 300`,
    sid,
    p,
  );
  const byCategory = ctx.db.all(
    `SELECT category, COUNT(*) AS count, SUM(segments) AS segments, ROUND(SUM(cost), 2) AS cost
     FROM sms_outbox WHERE school_id = ? AND substr(created_at, 1, 7) = ? GROUP BY category ORDER BY count DESC`,
    sid,
    p,
  );
  const totals = ctx.db.get(
    `SELECT COUNT(*) AS count, COALESCE(SUM(segments), 0) AS segments, ROUND(COALESCE(SUM(cost), 0), 2) AS cost,
            SUM(status = 'failed') AS failed, SUM(status = 'queued') AS queued
     FROM sms_outbox WHERE school_id = ? AND substr(created_at, 1, 7) = ?`,
    sid,
    p,
  );
  return { month: p, rate_per_segment: config.smsRateBdt, totals, by_category: byCategory, messages };
}
