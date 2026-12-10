/**
 * Booking chat contact filter, shared by the web app and the mobile app
 * (mobile imports it through the `@shared/*` alias). Pure, framework-free.
 *
 * Client mirror of the DB trigger public.tg_messages_block_contact()
 * (supabase/migrations/20261210150000_dispute_outcome_and_contact_filter.sql).
 * The trigger is authoritative; this only lets the UI warn before sending.
 */

export const CONTACT_BLOCKED_MESSAGE =
  "For your safety and to keep Famy's protections active on this booking, please keep communication inside the Famy app.";

/** Arabic-Indic (U+0660-0669) and Extended Arabic-Indic (U+06F0-06F9) digits. */
const ARABIC_DIGITS = /[٠-٩۰-۹]/g;

/**
 * Date and time tokens: d{1,2}[-./ ]d{1,2}[-./ ]d{2,4}, d{4}[-./ ]d{1,2}[-./ ]d{1,2},
 * d{1,2}:d{2} (optionally a range such as 10:30-12:00). The lookahead rejects a
 * token followed by a digit, directly or across one character; the matching
 * lookbehind `(?<![0-9][^0-9]?)` of the SQL version is checked in code below,
 * so the pattern runs on JS engines without lookbehind. Every quantifier is
 * bounded, so there is no catastrophic backtracking.
 */
const DATE_TIME_TOKEN =
  /(?:[0-9]{1,2}[-./ ][0-9]{1,2}[-./ ][0-9]{2,4}|[0-9]{4}[-./ ][0-9]{1,2}[-./ ][0-9]{1,2}|[0-9]{1,2}:[0-9]{2}(?: ?[-–] ?[0-9]{1,2}:[0-9]{2})?)(?![^0-9]?[0-9])/g;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

const isDigit = (ch: string | undefined) => ch !== undefined && ch >= "0" && ch <= "9";

/** True when a digit touches `offset` from the left, directly or across one character. */
function digitBefore(text: string, offset: number): boolean {
  return isDigit(text[offset - 1]) || (offset >= 2 && isDigit(text[offset - 2]));
}

/**
 * True when the body contains a phone number (8 or more digits once
 * stand-alone dates and times are removed, Arabic digits included) or an
 * email address.
 */
export function containsContactInfo(body: string): boolean {
  const normalized = body.replace(ARABIC_DIGITS, (d) => {
    const code = d.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
  const withoutDates = normalized.replace(DATE_TIME_TOKEN, (token: string, offset: number) =>
    digitBefore(normalized, offset) ? token : " ",
  );
  const digits = withoutDates.replace(/[^0-9]/g, "");
  if (digits.length >= 8) return true;
  return EMAIL.test(body);
}
