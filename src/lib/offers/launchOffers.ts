/**
 * Launch offers (20261128160000_launch_offers): the first-lesson guarantee and the
 * lower commission for new tutors. Pure helpers shared by the web and the app.
 * The database decides every rule; these only read settings and shape UI text.
 */

export const DEFAULT_OFFER_CATEGORY_SLUGS = ["tutoring", "quran", "music", "languages"] as const;

export type FirstLessonGuaranteeSettings = {
  enabled: boolean;
  window_hours: number;
  max_per_30_days: number;
  /** #599: instant refunds per tutor in 30 days; beyond that, admin review. */
  max_per_tutor_30_days: number;
  /** #599: flag a tutor whose claims are more than this share of first lessons. */
  tutor_flag_ratio: number;
  /** #599: ...once they have at least this many first lessons. */
  tutor_flag_min_first_lessons: number;
  category_slugs: string[];
};

export type LaunchCommissionSettings = {
  enabled: boolean;
  percent_in_person: number | null;
  percent_online: number | null;
  duration_days: number;
  starts_at: string;
  category_slugs: string[];
};

export const DEFAULT_FIRST_LESSON_GUARANTEE: FirstLessonGuaranteeSettings = {
  enabled: false,
  window_hours: 24,
  max_per_30_days: 2,
  max_per_tutor_30_days: 3,
  tutor_flag_ratio: 0.3,
  tutor_flag_min_first_lessons: 5,
  category_slugs: [...DEFAULT_OFFER_CATEGORY_SLUGS],
};

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function slugs(value: unknown): string[] {
  if (!Array.isArray(value)) return [...DEFAULT_OFFER_CATEGORY_SLUGS];
  const list = value.filter((s): s is string => typeof s === "string" && s.trim() !== "");
  return list.length ? list : [...DEFAULT_OFFER_CATEGORY_SLUGS];
}

/** A missing or broken row means the guarantee is off: never promise it by accident. */
export function parseFirstLessonGuarantee(value: unknown): FirstLessonGuaranteeSettings {
  const v = obj(value);
  return {
    enabled: v.enabled === true,
    window_hours: num(v.window_hours) ?? DEFAULT_FIRST_LESSON_GUARANTEE.window_hours,
    max_per_30_days: num(v.max_per_30_days) ?? DEFAULT_FIRST_LESSON_GUARANTEE.max_per_30_days,
    max_per_tutor_30_days:
      num(v.max_per_tutor_30_days) ?? DEFAULT_FIRST_LESSON_GUARANTEE.max_per_tutor_30_days,
    tutor_flag_ratio: num(v.tutor_flag_ratio) ?? DEFAULT_FIRST_LESSON_GUARANTEE.tutor_flag_ratio,
    tutor_flag_min_first_lessons:
      num(v.tutor_flag_min_first_lessons) ??
      DEFAULT_FIRST_LESSON_GUARANTEE.tutor_flag_min_first_lessons,
    category_slugs: slugs(v.category_slugs),
  };
}

export function parseLaunchCommission(value: unknown): LaunchCommissionSettings {
  const v = obj(value);
  return {
    enabled: v.enabled === true,
    percent_in_person: num(v.percent_in_person),
    percent_online: num(v.percent_online),
    duration_days: num(v.duration_days) ?? 30,
    starts_at: typeof v.starts_at === "string" ? v.starts_at : new Date().toISOString(),
    category_slugs: slugs(v.category_slugs),
  };
}

/** Show the promise only where the guarantee really applies. */
export function guaranteeCoversCategory(
  settings: FirstLessonGuaranteeSettings | null | undefined,
  categorySlug: string | null | undefined,
): boolean {
  if (!settings?.enabled || !categorySlug) return false;
  return settings.category_slugs.includes(categorySlug);
}

/** #620: true when the guarantee covers any section the tutor really offers. */
export function guaranteeCoversAnyCategory(
  settings: FirstLessonGuaranteeSettings | null | undefined,
  categorySlugs: ReadonlyArray<string | null | undefined>,
): boolean {
  return categorySlugs.some((slug) => guaranteeCoversCategory(settings, slug));
}

/** Quran bookings use «المحفظ» copy instead of «المدرس». */
export function firstLessonGuaranteeCopyKey(baseKey: string, categorySlug?: string | null): string {
  return categorySlug === "quran" ? `${baseKey}Quran` : baseKey;
}

/** The section slugs of a provider's services (customer and guest provider rows). */
export function providerServiceCategorySlugs(provider: unknown): string[] {
  const services = (provider as { services?: unknown } | null | undefined)?.services;
  if (!Array.isArray(services)) return [];
  const slugs = new Set<string>();
  for (const row of services) {
    const slug = (row as { service?: { category?: { slug?: unknown } | null } | null } | null)
      ?.service?.category?.slug;
    if (typeof slug === "string" && slug) slugs.add(slug);
  }
  return [...slugs];
}

export type FirstLessonGuaranteeBlock =
  | "disabled"
  | "booking_not_found"
  | "not_completed"
  | "category_not_covered"
  | "not_first_lesson"
  | "window_closed"
  | "already_claimed"
  | "tutor_already_used"
  | "monthly_limit"
  | "no_payment"
  | "cash_not_covered"
  | "payment_not_settled"
  | "card_refund_unknown"
  | "money_flag_open"
  | "issue_open"
  | "nothing_left"
  | "changed";

export type FirstLessonGuaranteeClaimStatus =
  "claimed" | "reversed" | "pending_review" | "rejected";

export function parseGuaranteeClaimStatus(value: unknown): FirstLessonGuaranteeClaimStatus {
  return value === "reversed" || value === "pending_review" || value === "rejected"
    ? value
    : "claimed";
}

export type FirstLessonGuaranteeStatus = {
  eligible: boolean;
  blocked: FirstLessonGuaranteeBlock | null;
  amount: number;
  expires_at: string | null;
  /** #620: a claim now would wait for the team instead of paying at once. */
  needs_review?: boolean;
  claim: {
    id: string;
    amount: number;
    status: FirstLessonGuaranteeClaimStatus;
    created_at: string;
    reversed_at: string | null;
  } | null;
};

export function parseGuaranteeStatus(raw: unknown): FirstLessonGuaranteeStatus {
  const v = obj(raw);
  const c = v.claim ? obj(v.claim) : null;
  return {
    eligible: v.eligible === true,
    blocked: (typeof v.blocked === "string" ? v.blocked : null) as FirstLessonGuaranteeBlock | null,
    amount: num(v.amount) ?? 0,
    expires_at: typeof v.expires_at === "string" ? v.expires_at : null,
    needs_review: v.needs_review === true,
    claim: c
      ? {
          id: String(c.id),
          amount: num(c.amount) ?? 0,
          status: parseGuaranteeClaimStatus(c.status),
          created_at: String(c.created_at ?? ""),
          reversed_at: typeof c.reversed_at === "string" ? c.reversed_at : null,
        }
      : null,
  };
}

/**
 * Which guarantee card a completed booking shows:
 *  - "offer": the button «الحصة مكانتش مناسبة»;
 *  - "claimed": the money went back to the wallet;
 *  - "review": the request waits for the team (#599), or was declined;
 *  - "waiting": the lesson qualifies but the money cannot move yet (an open
 *    payment check), so tell the customer to come back or contact support;
 *  - null: nothing (not a first lesson, window closed, not covered, ...).
 */
export function guaranteeCardState(
  status: FirstLessonGuaranteeStatus | null | undefined,
): "offer" | "claimed" | "waiting" | "review" | "rejected" | null {
  if (!status) return null;
  if (status.claim?.status === "claimed") return "claimed";
  if (status.claim?.status === "pending_review") return "review";
  if (status.claim?.status === "rejected") return "rejected";
  if (status.claim) return null;
  if (status.eligible && status.amount > 0) return "offer";
  if (
    status.blocked === "payment_not_settled" ||
    status.blocked === "card_refund_unknown" ||
    status.blocked === "money_flag_open" ||
    status.blocked === "issue_open"
  ) {
    return "waiting";
  }
  return null;
}

/** «GUARANTEE_BLOCKED:monthly_limit» → the i18n key for a short reason. */
export function guaranteeErrorKey(message: string | null | undefined): string {
  const code = /GUARANTEE_BLOCKED:([a-z_]+)/.exec(message ?? "")?.[1];
  switch (code) {
    case "window_closed":
      return "firstLessonGuarantee.errors.windowClosed";
    case "monthly_limit":
      return "firstLessonGuarantee.errors.monthlyLimit";
    case "tutor_already_used":
    case "already_claimed":
      return "firstLessonGuarantee.errors.alreadyUsed";
    case "not_first_lesson":
      return "firstLessonGuarantee.errors.notFirst";
    case "cash_not_covered":
      return "firstLessonGuarantee.errors.cashNotCovered";
    default:
      return "firstLessonGuarantee.errors.generic";
  }
}

/**
 * The last day the lower commission applies, as a Cairo calendar date in
 * Western digits (ends_at is exclusive, so step back one millisecond).
 */
export function launchCommissionLastDay(endsAtIso: string, language: string): string {
  const end = new Date(new Date(endsAtIso).getTime() - 1);
  return new Intl.DateTimeFormat(language.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "Africa/Cairo",
  }).format(end);
}

const CAIRO_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function cairoParts(ms: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of CAIRO_PARTS.formatToParts(new Date(ms))) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out;
}

/** Cairo's offset from UTC (minutes) at an instant; DST-aware. */
function cairoOffsetMinutes(ms: number): number {
  const p = cairoParts(ms);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60_000);
}

/** The Cairo calendar day (YYYY-MM-DD) of a stored instant. */
export function cairoDateOfInstant(iso: string): string {
  const p = cairoParts(new Date(iso).getTime());
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/**
 * The first instant of a Cairo calendar day, as an ISO string. Uses the zone's
 * real offset for that date (UTC+2 in winter, UTC+3 in summer).
 */
export function cairoStartOfDayIso(ymd: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const utcMidnight = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  let guess = utcMidnight - cairoOffsetMinutes(utcMidnight) * 60_000;
  guess = utcMidnight - cairoOffsetMinutes(guess) * 60_000;
  // A spring-forward day has no 00:00; its first instant is the moment the clock jumps.
  if (cairoDateOfInstant(new Date(guess).toISOString()) !== ymd) {
    guess += 60 * 60_000;
  }
  return new Date(guess).toISOString();
}

/** A stored instant as the value of a datetime-local input, in Cairo time (YYYY-MM-DDTHH:mm). */
export function cairoDateTimeInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return "";
  const p = cairoParts(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour % 24)}:${pad(p.minute)}`;
}

/** The inverse: a datetime-local value read as Cairo time, as an ISO instant (null if invalid). */
export function cairoInputToIso(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const asUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  let guess = asUtc - cairoOffsetMinutes(asUtc) * 60_000;
  guess = asUtc - cairoOffsetMinutes(guess) * 60_000;
  return new Date(guess).toISOString();
}

export type MyLaunchCommission =
  | { active: false }
  | {
      active: true;
      starts_at: string;
      ends_at: string;
      percent_in_person: number | null;
      percent_online: number | null;
      regular_in_person: number | null;
      regular_online: number | null;
    };

export function parseMyLaunchCommission(raw: unknown): MyLaunchCommission {
  const v = obj(raw);
  if (v.active !== true || typeof v.ends_at !== "string") return { active: false };
  return {
    active: true,
    starts_at: String(v.starts_at ?? ""),
    ends_at: v.ends_at,
    percent_in_person: num(v.percent_in_person),
    percent_online: num(v.percent_online),
    regular_in_person: num(v.regular_in_person),
    regular_online: num(v.regular_online),
  };
}

/** The lowest launch rate to show in one line, e.g. «7.5%». */
export function launchCommissionPercentLabel(c: MyLaunchCommission): string | null {
  if (!c.active) return null;
  const rates = [c.percent_in_person, c.percent_online].filter((x): x is number => x != null);
  if (!rates.length) return null;
  const low = Math.min(...rates);
  return `${Number.isInteger(low) ? low : low.toFixed(2).replace(/0$/, "")}%`;
}

/** Until when the guarantee can be asked for, e.g. «الجمعة 8:30 م» (Cairo time, Western digits). */
export function guaranteeDeadlineLabel(expiresAtIso: string, language: string): string {
  return new Intl.DateTimeFormat(language.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-GB", {
    weekday: "long",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Cairo",
  }).format(new Date(expiresAtIso));
}
