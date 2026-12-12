/**
 * Shared examples for the chat contact filter. The unit test runs them against
 * containsContactInfo() and the db test runs them against the
 * messages_block_contact trigger, so both stay in step. The rule (see
 * contactFilter.ts): mark « - », « + », «, », «، » between groups of 4 digits
 * or fewer as soft joins, collapse every run of separators to one space,
 * remove stand-alone dates and times and stand-alone 8-digit reference
 * numbers that start with 3-9, then block one run of 8+ digits (at most one
 * separator or «=» between digits), a run across soft joins that starts with
 * 0 or 20 and has 8+ digits or has 10+ digits, or an email address.
 *
 * Known limit: an 8-digit number that starts with 0, 1 or 2 stays blocked
 * («رقم الطلب 12345678»): 0 is a phone prefix, 1x xxxxxx is most of a mobile
 * written without its leading 0, and 2 is the Cairo landline and +20 prefix.
 */
export const BLOCKED_CONTACT_CASES: ReadonlyArray<readonly [label: string, body: string]> = [
  ["normal phone", "رقمي 01012345678"],
  ["spaced phone", "كلمني على 010 1234 5678"],
  ["dashed international phone", "+20-10-1234-5678"],
  ["dotted phone", "010.1234.5678"],
  ["phone with spaced dashes", "010 - 1234 - 5678"],
  ["phone with slashes", "010/1234/5678"],
  ["phone with stars", "010*1234*5678"],
  ["phone with commas", "010,1234,5678"],
  ["phone shaped like a date", "01 01 2345 678"],
  ["phone next to a date", "010 12/12/2026"],
  ["phone around a time", "0101 12:34 5678"],
  ["Arabic-Indic digits phone", "رقمي ٠١٠١٢٣٤٥٦٧٨"],
  ["Extended Arabic-Indic digits phone", "رقمي ۰۱۰۱۲۳۴۵۶۷۸"],
  ["spaced Arabic-Indic phone", "٠١٠ ١٢٣٤ ٥٦٧٨"],
  ["mixed-digit phone", "010 ١٢٣٤ ۵۶۷۸"],
  ["phone split 4-3-4", "اتصل 0101 234 5678"],
  ["phone in parentheses", "(010) 1234-5678"],
  ["phone with en dashes", "010\u20131234\u20135678"],
  ["phone with Arabic commas", "010\u060c1234\u060c5678"],
  ["phone on three lines", "010\n1234\n5678"],
  ["phone with a date-shaped middle", "0101 - 12/34 - 5678"],
  ["phone written as times", "01:01 23:45 678"],
  ["date glued to a digit across emoji", "1\u{1F600}\u{1F600} 12/12/2026"],
  ["phone after normal text", "الحصة 5:30 ورقمي 01012345678"],
  ["email", "راسلني على someone@example.com"],
];

export const ALLOWED_CONTACT_CASES: ReadonlyArray<readonly [label: string, body: string]> = [
  ["date and time", "الساعة 10:30 يوم 12/12/2026"],
  ["Arabic-digit date and time", "الساعة ١٠:٣٠ يوم ١٢/١٢/٢٠٢٦"],
  ["dashed date", "الموعد 12-12-2026"],
  ["dotted date", "الموعد 12.12.2026"],
  ["ISO date", "الموعد 2026-12-12"],
  ["spaced date", "الموعد 12 12 2026"],
  ["time range", "من 10:30-12:00 يوم 2026-12-12"],
  ["prices", "السعر 350 جنيه والخصم 50"],
  ["7-digit booking code", "رقم الحجز 1234567"],
  ["plain text", "مرحبا، سأصل بعد قليل"],
  ["time, short date and price", "الحصة 5:30 يوم 12/12 والسعر 1500 جنيه"],
  ["two short dates and an hour", "ممكن يوم 14/12 أو 15/12 الساعة 6"],
  ["lesson count and total", "4 حصص × 250 = 1000 جنيه"],
  ["page numbers", "الصفحات من 120 إلى 135 والواجب صفحة 140"],
  ["short date range", "الإجازة من 14/12 - 20/12"],
  ["spaced time range", "من 10:30 - 12:00"],
  ["date then time", "الموعد 12/12/2026 10:30"],
  ["short date then time", "يوم 15/12 10:30"],
  ["short date, dash, time", "15/12 - 10:30"],
  ["ISO date then time", "2026-12-15 17:30"],
  ["two times with a comma", "الساعة 10:30, 11:30"],
  ["two times with an Arabic comma", "الساعة 10:30\u060c 11:30"],
  ["time then date with Arabic comma", "الساعة 10:30\u060c 12/12/2026"],
  ["price range", "السعر من 1500 - 2000 جنيه"],
  ["sum of prices", "المبلغ 250 + 150 + 100 = 500 جنيه"],
  ["sum with plus and equals", "1000 + 2500 = 3500"],
  ["8-digit reference number starting with 3-9", "رقم الطلب 34567890"],
  ["comma list of small numbers", "الصفحات 12, 13, 14, 15"],
  ["date after an emoji gap", "1\u{1F600}\u{1F600}\u{1F600} 12/12/2026"],
];
