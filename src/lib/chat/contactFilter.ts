/**
 * Booking chat contact filter, shared by the web app and the mobile app
 * (mobile imports it through the `@shared/*` alias). Pure, framework-free.
 *
 * Client mirror of the DB trigger public.tg_messages_block_contact()
 * (supabase/migrations/20261212140000_chat_filter_expiry_fixes.sql).
 * The trigger is authoritative; this only lets the UI warn before sending.
 * Both must give the same answer for every input: the shared cases in
 * __tests__/contactFilterCases.ts run against both.
 */

export const CONTACT_BLOCKED_MESSAGE =
  "For your safety and to keep Famy's protections active on this booking, please keep communication inside the Famy app.";

/** Arabic-Indic (U+0660-0669) and Extended Arabic-Indic (U+06F0-06F9) digits. */
const ARABIC_DIGITS = /[٠-٩۰-۹]/g;

/**
 * Date and time tokens, each optionally a range (« - » or «–» between two):
 *   d{1,2}[-./ ]d{1,2}[-./ ]d{2,4}   12/12/2026, 12 12 2026
 *   d{4}[-./ ]d{1,2}[-./ ]d{1,2}     2026-12-12
 *   d{1,2}[-./]d{1,2}               12/12
 *   d{1,2}:d{2}                     10:30
 * A token is only removed when no digit sits 3 or fewer characters away from
 * it on either side, so a phone cannot hide inside or next to one. The lookahead is
 * in the pattern; the matching lookbehind `(?<![0-9][^0-9]{0,3})` of the SQL
 * version is checked in code (no lookbehind, so it runs on Hermes).
 * Every quantifier is bounded, so there is no catastrophic backtracking.
 */
const DATE = "(?:[0-9]{1,2}[-./ ][0-9]{1,2}[-./ ][0-9]{2,4}|[0-9]{4}[-./ ][0-9]{1,2}[-./ ][0-9]{1,2}|[0-9]{1,2}[-./][0-9]{1,2})";
const TIME = "[0-9]{1,2}:[0-9]{2}";
const DATE_TIME_TOKEN = new RegExp(
  `(?:${DATE}(?: ?[-\u2013] ?${DATE})?|${TIME}(?: ?[-\u2013] ?${TIME})?)(?![^0-9]{0,3}[0-9])`,
  "g",
);

/**
 * A phone-shaped run: 8 or more digits, with at most 3 separator characters
 * between neighbouring digits (spaces, tabs, line breaks, no-break space,
 * - – — . / * , ، ٫ ٬ ( ) + _ :).
 */
const PHONE_RUN =
  /[0-9](?:[-\u2013\u2014 \t\n\r\u00a0./*,\u060c\u066b\u066c()+_:]{0,3}[0-9]){7}/;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

/**
 * Characters outside the BMP (emoji) are one character in Postgres but two
 * UTF-16 units in JS; they become one placeholder so distances match.
 */
const ASTRAL = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;

const isDigit = (ch: string | undefined) => ch !== undefined && ch >= "0" && ch <= "9";

/** True when a digit sits 3 or fewer characters before `offset` (lookbehind of the SQL). */
function digitBefore(text: string, offset: number): boolean {
  for (let i = Math.max(0, offset - 4); i < offset; i++) {
    if (isDigit(text[i])) return true;
  }
  return false;
}

/**
 * True when the body contains a phone number (one run of 8 or more digits
 * once stand-alone dates and times are removed, Arabic digits included) or
 * an email address.
 */
export function containsContactInfo(body: string): boolean {
  const normalized = body
    .replace(ASTRAL, "#")
    .replace(ARABIC_DIGITS, (d) => {
      const code = d.charCodeAt(0);
      return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
    });
  const withoutDates = normalized.replace(DATE_TIME_TOKEN, (token: string, offset: number) =>
    digitBefore(normalized, offset) ? token : " ",
  );
  if (PHONE_RUN.test(withoutDates)) return true;
  return EMAIL.test(body);
}
