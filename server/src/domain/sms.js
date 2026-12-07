// SMS helpers for Bangladeshi mobile numbers and segment-based billing.

/** Normalises 01711-234567, +8801711234567, 8801711234567 → 01711234567. Returns null if invalid. */
export function normalizeBdPhone(input) {
  let digits = String(input ?? '').replace(/\D/g, '');
  if (digits.startsWith('880')) digits = `0${digits.slice(3)}`;
  return /^01[3-9]\d{8}$/.test(digits) ? digits : null;
}

export const isUnicode = (text) => /[^\x00-\x7F]/.test(text);

/** Bangla (Unicode) SMS: 70 chars, 67 per part when split. English (GSM): 160 / 153. */
export function smsSegments(text) {
  const len = [...String(text)].length;
  if (isUnicode(text)) return len <= 70 ? 1 : Math.ceil(len / 67);
  return len <= 160 ? 1 : Math.ceil(len / 153);
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export const toBanglaDigits = (value) => String(value).replace(/\d/g, (d) => BN_DIGITS[d]);
