/**
 * Booking chat contact filter, shared by the web app and the mobile app
 * (mobile imports it through the `@shared/*` alias). Pure, framework-free.
 *
 * Client mirror of the DB trigger public.tg_messages_block_contact()
 * (supabase/migrations/20261212170000_chat_filter_expiry_round6.sql).
 * The trigger is authoritative; this only lets the UI warn before sending.
 * Both must give the same answer for every input: the shared cases in
 * __tests__/contactFilterCases.ts and a random sample run against both.
 *
 * Steps (identical in SQL):
 *   1. Arabic digits -> ASCII.
 *   2. Soft joins: « - », « + », «, » or «، » between two stand-alone groups
 *      of 4 digits or fewer becomes one mark character (U+E000). This keeps
 *      «1500 - 2000» and «250 + 150» apart from a phone in step 6.
 *   3. Every run of 2+ separator characters becomes one space, so a phone
 *      cannot be stretched out with extra spaces, dots or symbols.
 *   4. Stand-alone date and time tokens are removed, including a date and a
 *      time together («12/12/2026 10:30», «15/12 - 10:30»), a list of two
 *      times («10:30, 11:30») and a year range («2025-2026»). Hours are
 *      0-23, minutes 00-59 and 4-digit years 19xx or 20xx, so phone-shaped
 *      «dates» such as «01/01/2345 6:78» are not removed.
 *   5. A stand-alone run of exactly 8 digits that starts with 3-9 is removed
 *      (an order or reference number). It cannot be an Egyptian mobile
 *      (01x + 8 digits) or a +20 / 20 number, which keep their own digits.
 *   6. Blocked when:
 *      a. one run of 8+ digits remains with at most one separator (or «=»)
 *         between neighbouring digits (soft joins break this run), or
 *      b. a run joined by separators, «=», «+» or soft joins starts with 0 and
 *         has 8+ digits («010 - 1234 - 5678», «010+1234+5678»), or
 *      c. such a run has 10+ digits («10 - 1234 - 5678», «+20 10 1234 5678»), or
 *      d. the body has an email address.
 */

export const CONTACT_BLOCKED_MESSAGE =
  "For your safety and to keep Famy's protections active on this booking, please keep communication inside the Famy app.";

/** Arabic-Indic (U+0660-0669) and Extended Arabic-Indic (U+06F0-06F9) digits. */
const ARABIC_DIGITS = /[٠-٩۰-۹]/g;

/** Soft-join mark (private use character U+E000). */
const MARK = "";

/**
 * Separator characters: whitespace, no-break space, - – — . / * , ، ٫ ٬
 * ( ) _ : | ~ # " ؛ ـ. «+» is not one (a leading +20 is still caught by its
 * digits).
 */
const SEP = '- \\t\\n\\r\\u00a0\\u2013\\u2014./*,\\u060c\\u066b\\u066c()_:|~#"\\u061b\\u0640';
/** A separator, «=», «+» or a soft-join mark: what may sit between digits of one run. */
const LINK = `[${SEP}=+\\ue000]`;

/**
 * Step 2. The left group must not follow a digit (checked in code: the SQL
 * uses the lookbehind `(?<![0-9])`; Hermes-safe without it).
 */
const SOFT_JOIN = /([0-9]{1,4})(?: - | \+ |, |، )(?=[0-9]{1,4}(?:[^0-9]|$))/g;

/** Step 3. A single character class repeated is linear, so this cannot backtrack. */
const SEPARATOR_RUN = new RegExp(`[${SEP}]{2,}`, "g");

/**
 * Step 4. Date and time tokens (after step 3, so any gap is one character):
 *   YEAR  (19|20)dd
 *   DATE  d{1,2}[-./ ]d{1,2}[-./ ](YEAR|dd) | YEAR[-./ ]d{1,2}[-./ ]d{1,2} | d{1,2}[-./]d{1,2}
 *   TIME  hour 0-23 : minute 00-59
 *   a year range YEAR[-/]YEAR («2025-2026»),
 *   a range of two DATEs («-», «–», a space or a soft join between), two
 *   TIMEs (the same, or «,» «،»), and DATE then TIME or TIME then DATE (any
 *   one separator or a soft join between).
 * A token is only removed when no digit sits 3 or fewer characters away from
 * it on either side, so a phone cannot hide inside or next to one. The
 * lookahead is in the pattern; the matching lookbehind
 * `(?<![0-9][^0-9]{0,3})` of the SQL version is checked in code. Every
 * quantifier is bounded.
 */
const YEAR = "(?:19|20)[0-9]{2}";
const DATE = `(?:[0-9]{1,2}[-./ ][0-9]{1,2}[-./ ](?:${YEAR}|[0-9]{2})|${YEAR}[-./ ][0-9]{1,2}[-./ ][0-9]{1,2}|[0-9]{1,2}[-./][0-9]{1,2})`;
const TIME = "(?:[01]?[0-9]|2[0-3]):[0-5][0-9]";
const YEARS = `${YEAR}[-/]${YEAR}`;
const DATE_RANGE = "[-\\u2013 \\ue000]";
const TIME_RANGE = "[-\\u2013 ,\\u060c\\ue000]";
const JOIN = `[${SEP}\\ue000]`;
const DATES = `${DATE}(?:${DATE_RANGE}${DATE})?`;
const TIMES = `${TIME}(?:${TIME_RANGE}${TIME})?`;
const DATE_TIME_TOKEN = new RegExp(
  `(?:${DATE}${JOIN}${TIMES}|${TIMES}${JOIN}${DATE}|${DATES}|${TIMES}|${YEARS})(?![^0-9]{0,3}[0-9])`,
  "g",
);

/** Step 5. The SQL lookbehind `(?<![0-9]LINK?)` is checked in code. */
const REFERENCE_NUMBER = new RegExp(`[3-9][0-9]{7}(?!${LINK}?[0-9])`, "g");

/** Step 6a. 8 or more digits with at most one separator (or «=») between neighbours. */
const PHONE_RUN = new RegExp(`[0-9](?:[${SEP}=]?[0-9]){7}`);
/** Step 6b, anchored at a run start (the SQL lookbehind `(?<![0-9]LINK?)` is checked in code). */
const PHONE_LIKE_START = new RegExp(`^0(?:${LINK}?[0-9]){7}`);
/** Step 6c. */
const LONG_RUN = new RegExp(`[0-9](?:${LINK}?[0-9]){9}`);
const LINK_CHAR = new RegExp(`^${LINK}$`);

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

/**
 * Characters outside the BMP (emoji) are one character in Postgres but two
 * UTF-16 units in JS; they become one placeholder (not a digit, not a
 * separator) so distances match.
 */
const ASTRAL = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;

const isDigit = (ch: string | undefined) => ch !== undefined && ch >= "0" && ch <= "9";
const isLink = (ch: string | undefined) => ch !== undefined && LINK_CHAR.test(ch);

/** True when a digit sits 3 or fewer characters before `offset` (lookbehind of the SQL). */
function digitBefore(text: string, offset: number): boolean {
  for (let i = Math.max(0, offset - 4); i < offset; i++) {
    if (isDigit(text[i])) return true;
  }
  return false;
}

/** True when `offset` continues a digit run: `(?<![0-9]LINK?)` fails. */
function continuesRun(text: string, offset: number): boolean {
  return isDigit(text[offset - 1]) || (isLink(text[offset - 1]) && isDigit(text[offset - 2]));
}

function phoneLikeRun(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "0" && !continuesRun(text, i) && PHONE_LIKE_START.test(text.slice(i, i + 16))) {
      return true;
    }
  }
  return false;
}

/**
 * True when the body contains a phone number (see the steps above, Arabic
 * digits included) or an email address.
 */
export function containsContactInfo(body: string): boolean {
  const digits = body
    .replace(ASTRAL, "x")
    .replace(ARABIC_DIGITS, (d) => {
      const code = d.charCodeAt(0);
      return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
    });
  const softJoined = digits.replace(SOFT_JOIN, (match: string, group: string, offset: number) =>
    isDigit(digits[offset - 1]) ? match : group + MARK,
  );
  const collapsed = softJoined.replace(SEPARATOR_RUN, " ");
  const withoutDates = collapsed.replace(DATE_TIME_TOKEN, (token: string, offset: number) =>
    digitBefore(collapsed, offset) ? token : " ",
  );
  const text = withoutDates.replace(REFERENCE_NUMBER, (token: string, offset: number) =>
    continuesRun(withoutDates, offset) ? token : " ",
  );
  if (PHONE_RUN.test(text) || LONG_RUN.test(text) || phoneLikeRun(text)) return true;
  return EMAIL.test(body);
}
