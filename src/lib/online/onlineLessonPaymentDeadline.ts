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
 * Same rule as `expire_unpaid_confirmed_bookings()`: the earlier of confirm time
 * (`bookings.status_changed_at`) + N hours, and lesson start − M minutes.
 */
export function onlineLessonPaymentDeadline(
  confirmedAt: string,
  startAt: string,
  settings?: OnlinePaymentDeadlineSettings,
  now = Date.now(),
): Date {
  const hours = settings?.hoursAfterConfirm ?? ONLINE_PAYMENT_DEFAULT_HOURS_AFTER_CONFIRM;
  const minutes = settings?.minutesBeforeStart ?? ONLINE_PAYMENT_DEFAULT_MINUTES_BEFORE_START;
  const afterConfirm = new Date(confirmedAt).getTime() + hours * 3_600_000;
  const beforeStart = new Date(startAt).getTime() - minutes * 60_000;
  return new Date(Math.min(afterConfirm, beforeStart));
}

export function onlineLessonPaymentDeadlineMs(
  confirmedAt: string | null | undefined,
  startAt: string,
  settings?: OnlinePaymentDeadlineSettings,
): number | null {
  if (!confirmedAt) return null;
  const deadline = onlineLessonPaymentDeadline(confirmedAt, startAt, settings);
  return Math.max(0, deadline.getTime() - Date.now());
}