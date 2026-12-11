import type { Person } from '../types';

const EASTERN_ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_KURDISH_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Converts Kurdish / Persian / Eastern-Arabic digits to standard ASCII 0-9.
 */
export function toAsciiDigits(input: string): string {
  if (!input) return '';
  let out = '';
  for (const ch of input) {
    const idx1 = EASTERN_ARABIC_DIGITS.indexOf(ch);
    if (idx1 !== -1) {
      out += String(idx1);
      continue;
    }
    const idx2 = PERSIAN_KURDISH_DIGITS.indexOf(ch);
    if (idx2 !== -1) {
      out += String(idx2);
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Normalizes Iraqi/Kurdistan & international phone numbers to canonical E.164 format.
 * Examples (defaultCountryCode = '964'):
 *   '0750 342 7135'     -> '+9647503427135'
 *   '7503427135'        -> '+9647503427135'
 *   '+96407503427135'   -> '+9647503427135'
 *   '009647503427135'   -> '+9647503427135'
 *   '٠٧٥٠٣٤٢٧١٣٥'       -> '+9647503427135'
 *   '+44 7911 123456'   -> '+447911123456'
 */
export function normalizePhone(raw: string, defaultCountryCode = '964'): string {
  const ascii = toAsciiDigits(raw).trim();
  if (!ascii) return '';

  // Remove bidi controls, spaces, hyphens, dots, parentheses
  const cleaned = ascii.replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069\s\-().]/g, '');
  if (!cleaned) return '';

  const cc = toAsciiDigits(defaultCountryCode).replace(/\D/g, '') || '964';

  let hasExplicitPlus = cleaned.startsWith('+');
  let digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';

  if (!hasExplicitPlus && cleaned.startsWith('00')) {
    digits = digits.slice(2);
    hasExplicitPlus = true;
  }

  if (hasExplicitPlus) {
    // Handle +9640750... -> +964750...
    if (digits.startsWith(`${cc}0`)) {
      digits = cc + digits.slice(cc.length + 1);
    }
    return digits ? `+${digits}` : '';
  }

  // Already starts with country code e.g. 9647503427135 (13 digits for Iraq)
  if (digits.startsWith(cc) && digits.length >= cc.length + 9) {
    const rest = digits.slice(cc.length).replace(/^0+/, '');
    return `+${cc}${rest}`;
  }

  // Local number starting with 0 e.g. 07503427135
  if (digits.startsWith('0')) {
    return `+${cc}${digits.slice(1)}`;
  }

  // Bare local mobile e.g. 7503427135
  return `+${cc}${digits}`;
}

/**
 * Pretty-formats a canonical E.164 phone for human LTR display.
 * '+9647503427135' -> '+964 750 342 7135'
 */
export function formatPhoneDisplay(phoneNormalized: string): string {
  if (!phoneNormalized) return '';
  if (phoneNormalized.startsWith('+964') && phoneNormalized.length === 14) {
    const local = phoneNormalized.slice(4); // 7503427135
    return `+964 ${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  }
  return phoneNormalized;
}

/**
 * Formats phone for WhatsApp https://wa.me/<digits>?text=... (no '+' or '00').
 */
export function toWhatsAppDigits(phoneNormalized: string): string {
  return normalizePhone(phoneNormalized).replace(/\D/g, '');
}

/**
 * Checks if a raw phone string matches an existing person on either phone1 or phone2.
 */
export function findPersonByPhone(
  persons: Person[],
  rawPhone: string,
  defaultCountryCode = '964',
  excludePersonId?: string
): Person | undefined {
  const target = normalizePhone(rawPhone, defaultCountryCode);
  if (!target || target.length < 8) return undefined;

  return persons.find((p) => {
    if (excludePersonId && p.id === excludePersonId) return false;
    return (
      (p.phone1Normalized && p.phone1Normalized === target) ||
      (p.phone2Normalized && p.phone2Normalized === target)
    );
  });
}

/**
 * Basic phone validity check (at least 7 subscriber digits after country code).
 */
export function isValidPhoneInput(raw: string, defaultCountryCode = '964'): boolean {
  const norm = normalizePhone(raw, defaultCountryCode);
  if (!norm) return false;
  const digits = norm.replace(/\D/g, '');
  if (norm.startsWith('+964')) {
    return digits.length >= 13 && digits.length <= 14;
  }
  return digits.length >= 9 && digits.length <= 15;
}
