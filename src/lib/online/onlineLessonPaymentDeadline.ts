export type OnlinePaymentDeadlineSettings = {
  hoursAfterConfirm?: number;
  minutesBeforeStart?: number;
};

/** Defaults of `booking_expiry_settings()` when the admin has not set them. */
export const ONLINE_PAYMENT_DEFAULT_HOURS_AFTER_CONFIRM = 2;
export const ONLINE_PAYMENT_DEFAULT_MINUTES_BEFORE_START = 60;

/**
 * Reads `confirmed_unpaid_hours_after_confirm` / `confirmed_unpaid_minutes_before_start`
 * from a `booking_expiry_settings()` row: the values `expire_unpaid_confirmed_bookings()`
 * enforces. Missing or invalid values fall back to the defaults.
 */
export function parseOnlinePaymentDeadlineSettings(row: unknown): OnlinePaymentDeadlineSettings {
  const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number) => {
    const n = typeof v === "string" ? Number(v) : v;
    return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    hoursAfterConfirm: num(
      r.confirmed_unpaid_hours_after_confirm,
      ONLINE_PAYMENT_DEFAULT_HOURS_AFTER_CONFIRM,
    ),
    minutesBeforeStart: num(
      r.confirmed_unpaid_minutes_before_start,
      ONLINE_PAYMENT_DEFAULT_MINUTES_BEFORE_START,
    ),
  };
}

/**
 * The customer always gets at least this long to pay after the tutor confirms
 * (never past the lesson start). Same constant as `expire_unpaid_confirmed_bookings()`.
 */
export const ONLINE_PAYMENT_MIN_MINUTES_AFTER_CONFIRM = 30;

/** Time to pay again after a transfer receipt is rejected (same as the SQL). */
export const ONLINE_PAYMENT_REJECTED_RECEIPT_GRACE_HOURS = 2;

/**
 * Same rule as `expire_unpaid_confirmed_bookings()`
 * (supabase/migrations/20261212170000_chat_filter_expiry_round6.sql):
 *   base     = earlier of confirm time (`bookings.status_changed_at`) + N hours
 *              and lesson start − M minutes
 *   deadline = later of base and confirm + 30 minutes, but never after start
 *   after a rejected transfer receipt (`receiptRejectedAt`, payments.reviewed_at):
 *              later of deadline and (earlier of rejection + 2 hours and start − M minutes)
 */
export function onlineLessonPaymentDeadline(
  confirmedAt: string,
  startAt: string,
  settings?: OnlinePaymentDeadlineSettings,
  receiptRejectedAt?: string | null,
): Date {
  const hours = settings?.hoursAfterConfirm ?? ONLINE_PAYMENT_DEFAULT_HOURS_AFTER_CONFIRM;
  const minutes = settings?.minutesBeforeStart ?? ONLINE_PAYMENT_DEFAULT_MINUTES_BEFORE_START;
  const confirmed = new Date(confirmedAt).getTime();
  const start = new Date(startAt).getTime();
  const beforeStart = start - minutes * 60_000;
  const base = Math.min(confirmed + hours * 3_600_000, beforeStart);
  let deadline = Math.min(
    Math.max(base, confirmed + ONLINE_PAYMENT_MIN_MINUTES_AFTER_CONFIRM * 60_000),
    start,
  );
  if (receiptRejectedAt) {
    const rejected = new Date(receiptRejectedAt).getTime();
    if (Number.isFinite(rejected)) {
      deadline = Math.max(
        deadline,
        Math.min(rejected + ONLINE_PAYMENT_REJECTED_RECEIPT_GRACE_HOURS * 3_600_000, beforeStart),
      );
    }
  }
  return new Date(deadline);
}

export function onlineLessonPaymentDeadlineMs(
  confirmedAt: string | null | undefined,
  startAt: string,
  settings?: OnlinePaymentDeadlineSettings,
  receiptRejectedAt?: string | null,
): number | null {
  if (!confirmedAt) return null;
  const deadline = onlineLessonPaymentDeadline(confirmedAt, startAt, settings, receiptRejectedAt);
  return Math.max(0, deadline.getTime() - Date.now());
}