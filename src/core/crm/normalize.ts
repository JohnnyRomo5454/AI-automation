/** Lowercases and trims. Returns undefined when it does not look like an email. */
export function normalizeEmail(raw: string | undefined | null): string | undefined {
  const email = raw?.trim().toLowerCase();
  return email && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@.,;<>]+$/.test(email) ? email : undefined;
}

export interface PhoneOptions {
  /** Used when the number has no international prefix. Default "1" (US/Canada). */
  defaultCountryCode?: string;
  /** Digits of a national number in that country. Default 10 (US, Canada, Mexico, Colombia). */
  nationalLength?: number;
}

/**
 * Converts what people type in forms to E.164. It checks shape, not whether the
 * line exists. Returns undefined when the input cannot be a phone number.
 */
export function normalizePhone(raw: string | undefined | null, options: PhoneOptions = {}): string | undefined {
  if (!raw) return undefined;
  const { defaultCountryCode: cc = "1", nationalLength = 10 } = options;
  const text = raw.trim().replace(/\s*(?:ext\.?|x|#)\s*\d+$/i, "");
  if (/[a-z]/i.test(text)) return undefined;

  let digits = text.replace(/\D/g, "");
  if (!text.startsWith("+")) {
    if (digits.startsWith("00")) digits = digits.slice(2);
    else if (digits.length === nationalLength) digits = cc + digits;
    else if (digits.length === nationalLength + 1 && digits.startsWith("0")) digits = cc + digits.slice(1);
    else if (!(digits.startsWith(cc) && digits.length === cc.length + nationalLength)) return undefined;
  }
  // Mexico dropped the mobile "1" after +52, but people and apps still send it.
  if (/^521\d{10}$/.test(digits)) digits = `52${digits.slice(3)}`;
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : undefined;
}

export function fullName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`.trim();
}
