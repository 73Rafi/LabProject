// Fee rules. All money is whole taka (BDT); schools do not bill in paisa.

export const PAYMENT_METHODS = ['cash', 'bkash', 'nagad', 'bank'];

export const invoiceNet = (inv) => inv.amount - inv.discount + inv.fine;

/** Scholarship / sibling discount on a fee, rounded to the nearest taka. */
export const discountFor = (amount, pct) => Math.round((amount * pct) / 100);

/**
 * Allocates a payment to open invoices, oldest first (FIFO), so the oldest
 * dues are always cleared before newer ones. Anything left over is advance.
 * invoices: [{ id, remaining }] already in oldest-first order.
 */
export function allocateFifo(amount, invoices) {
  const allocations = [];
  let left = amount;
  for (const inv of invoices) {
    if (left <= 0) break;
    if (inv.remaining <= 0) continue;
    const take = Math.min(left, inv.remaining);
    allocations.push({ invoice_id: inv.id, amount: take });
    left -= take;
  }
  return { allocations, leftover: left };
}

export function invoiceStatus({ net, paid, due_date, status }, today) {
  if (status === 'cancelled') return 'cancelled';
  if (paid >= net) return 'paid';
  if (due_date < today) return 'overdue';
  return paid > 0 ? 'partial' : 'unpaid';
}

// Mobile-money and bank references. A bKash TrxID is 10 letters/digits.
const TRX_RULES = {
  bkash: { re: /^[A-Z0-9]{10}$/, hint: 'bKash TrxID must be exactly 10 letters/digits (e.g. 9A7B6C5D4E).' },
  nagad: { re: /^[A-Z0-9]{8,12}$/, hint: 'Nagad transaction ID must be 8–12 letters/digits.' },
  bank: { re: /^[A-Z0-9/-]{4,30}$/, hint: 'Bank reference must be 4–30 letters, digits, "-" or "/".' },
};

/** Returns { value } with the normalised reference, or { error }. Cash needs none. */
export function normalizeTrxId(method, trxId) {
  if (method === 'cash') return { value: null };
  const rule = TRX_RULES[method];
  const value = String(trxId ?? '').trim().toUpperCase();
  if (!value) return { error: `A transaction/reference ID is required for ${method} payments.` };
  if (!rule.re.test(value)) return { error: rule.hint };
  return { value };
}

export const dueDateFor = (period, dueDay) => `${period}-${String(dueDay).padStart(2, '0')}`;
