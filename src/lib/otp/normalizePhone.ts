/** Arabic-Indic (U+0660–U+0669) and Persian (U+06F0–U+06F9) → Western digits for phone parsing. */
export function normalizeDigitsToWestern(raw: string): string {
  return raw.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    return String(code - 0x06f0);
  });
}

/**
 * Canonical E.164 normalization — shared by client wrappers and server handlers.
 *
 * Egyptian mobiles are recognised first in every common shape (01…, 1…, +20…,
 * 0020…, 20…, and "+20" followed by a leading 0 that people type out of habit),
 * so the same number always becomes the same +201xxxxxxxxx. Anything else keeps
 * the generic behaviour (default country code, stray leading zeros dropped).
 */
export function normalizePhoneE164(raw: string, defaultCountry = "20"): string {
  const trimmed = normalizeDigitsToWestern(raw)
    .trim()
    .replace(/[\s\-()]/g, "");
  const allDigits = trimmed.replace(/\D/g, "");
  const foreignPlus = trimmed.startsWith("+") && !allDigits.startsWith("20");
  if (defaultCountry === "20" && !foreignPlus) {
    const egypt = egyptMobileE164(trimmed);
    if (egypt) return egypt;
  }

  if (trimmed.startsWith("+")) {
    const digits = allDigits;
    if (digits.startsWith(defaultCountry) && digits.charAt(defaultCountry.length) === "0") {
      return `+${defaultCountry}${digits.slice(defaultCountry.length).replace(/^0+/, "")}`;
    }
    return `+${digits}`;
  }

  let digits = allDigits;
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }

  if (digits.startsWith(defaultCountry) && digits.length > defaultCountry.length + 7) {
    return `+${defaultCountry}${digits.slice(defaultCountry.length).replace(/^0+/, "")}`;
  }

  digits = digits.replace(/^0+/, "");
  return `+${defaultCountry}${digits}`;
}

export function isValidE164Phone(phone: string): boolean {
  return /^\+\d{8,15}$/.test(phone);
}

/**
 * Egyptian mobile typed in any common form (01xxxxxxxxx, 1xxxxxxxxx, +201…,
 * 00201…, 201…, Arabic-Indic digits, spaces) → the 10 national digits after
 * the country code ("1" + 9 digits), or null when it is not a valid mobile.
 */
export function egyptMobileNationalDigits(raw: string): string | null {
  let digits = normalizeDigitsToWestern(raw).replace(/\D/g, "");
  if (digits.startsWith("0020")) digits = digits.slice(4);
  else if (
    digits.startsWith("20") &&
    (digits.length === 12 || (digits.length === 13 && digits.charAt(2) === "0"))
  ) {
    digits = digits.slice(2);
  }
  digits = digits.replace(/^0+/, "");
  return /^1[0125]\d{8}$/.test(digits) ? digits : null;
}

/** True when the input is a valid Egyptian mobile in any common form. */
export function isValidEgyptMobile(raw: string): boolean {
  return egyptMobileNationalDigits(raw) !== null;
}

/** Egyptian mobile in E.164 (+201xxxxxxxxx), or null when invalid. */
export function egyptMobileE164(raw: string): string | null {
  const national = egyptMobileNationalDigits(raw);
  return national ? `+20${national}` : null;
}

/** National digits an Egyptian mobile has after "+20" (1 + 9 digits). */
export const EGYPT_MOBILE_NATIONAL_LENGTH = 10;

/**
 * What a "+20" phone field keeps while someone types or pastes: Western digits
 * only, without a country code (+20, 0020, 20) and without the leading 0 people
 * type out of habit, capped at 10 digits. "01012345678", "+20 101 234 5678" and
 * "٠١٠١٢٣٤٥٦٧٨" all become "1012345678"; a lone "0" typed first disappears.
 */
export function egyptPhoneInputDigits(raw: string): string {
  let digits = normalizeDigitsToWestern(raw).replace(/\D/g, "");
  if (digits.startsWith("0020")) digits = digits.slice(4);
  else if (digits.startsWith("20") && digits.length > 2) digits = digits.slice(2);
  digits = digits.replace(/^0+/, "");
  return digits.slice(0, EGYPT_MOBILE_NATIONAL_LENGTH);
}

/** "1012345678" → "10 1234 5678" (always Western digits, read left to right). */
export function formatEgyptPhoneDisplay(raw: string): string {
  const digits = egyptPhoneInputDigits(raw);
  return [digits.slice(0, 2), digits.slice(2, 6), digits.slice(6, 10)].filter(Boolean).join(" ");
}

/** Stored E.164 or national input → "+20 10 1234 5678" for display (LTR). */
export function formatEgyptPhoneInternationalDisplay(raw: string): string {
  const e164 = raw.startsWith("+") ? raw : egyptMobileE164(raw);
  if (!e164 || !e164.startsWith("+20")) return raw;
  const national = e164.slice(3);
  return `+20 ${formatEgyptPhoneDisplay(national)}`;
}

/** Egyptian mobile in local form for display: "201000000101" / "+201000000101" → "01000000101". Other numbers stay as stored. */
export function formatEgyptPhoneLocal(raw: string): string {
  const national = egyptMobileNationalDigits(raw);
  return national ? `0${national}` : raw;
}
