/**
 * Shared examples for the chat contact filter. The unit test runs them against
 * containsContactInfo() and the db test runs them against the
 * messages_block_contact trigger, so both stay in step. The rule: collapse
 * every run of separators to one space, remove stand-alone dates and times,
 * then block one run of 8 or more digits (at most one separator or «=»
 * between digits), or an email address.
 *
 * Known limit: a comma list of small numbers («12, 13, 14, 15») is blocked,
 * because it cannot be told apart from «01, 01, 23, 45, 67, 8».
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
  ["phone with wide spaces", "010    1234    5678"],
  ["phone with spaced dots", "010 ... 1234 ... 5678"],
  ["phone with bars", "010|1234|5678"],
  ["phone with tildes", "010~1234~5678"],
  ["phone with hashes", "010#1234#5678"],
  ["phone with equals signs", "010=1234=5678"],
  ["phone with quotes", '010"1234"5678'],
  ["phone with Arabic semicolons", "010\u061b1234\u061b5678"],
  ["phone with tatweel", "010\u06401234\u06405678"],
  ["phone as a comma list of pairs", "01, 01, 23, 45, 67, 8"],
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
  ["sum with plus and equals", "1000 + 2500 = 3500"],
  ["date then time", "الموعد 12/12/2026 10:30"],
  ["ISO date then time", "الموعد 2026-12-12 10:30"],
  ["time then date with Arabic comma", "الساعة 10:30\u060c 12/12/2026"],
  ["date after an emoji gap", "1\u{1F600}\u{1F600}\u{1F600} 12/12/2026"],
];
