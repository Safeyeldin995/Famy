/**
 * Shared examples for the chat contact filter. The unit test runs them against
 * containsContactInfo() and the db test runs them against the
 * messages_block_contact trigger, so both stay in step.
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
];
