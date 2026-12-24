/**
 * Pending-booking expiry helpers shared by customer, provider, and admin UI.
 * Server defaults match settings.booking_expiry
 * `{ pending_ttl_hours: 12, min_hours_before_start: 2 }`.
 */

export const PROVIDER_NO_RESPONSE_REASON = "provider_no_response";

/** Written by the unpaid-expiry job when an online lesson is not paid before its deadline. */
export const PAYMENT_DEADLINE_REASON = "Payment deadline passed before the online lesson.";

export const DEFAULT_BOOKING_EXPIRY_SETTINGS = {
  pending_ttl_hours: 12,
  min_hours_before_start: 2,
  auto_complete_hours: 6,
} as const;

export type BookingExpirySettings = {
  pending_ttl_hours: number;
  min_hours_before_start: number;
  auto_complete_hours: number;
};

export function parseBookingExpirySettings(value: unknown): BookingExpirySettings {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const ttl = Number(row.pending_ttl_hours);
  const minBefore = Number(row.min_hours_before_start);
  const autoHours = Number(row.auto_complete_hours);
  return {
    pending_ttl_hours:
      Number.isFinite(ttl) && ttl >= 1 ? ttl : DEFAULT_BOOKING_EXPIRY_SETTINGS.pending_ttl_hours,
    min_hours_before_start:
      Number.isFinite(minBefore) && minBefore >= 0
        ? minBefore
        : DEFAULT_BOOKING_EXPIRY_SETTINGS.min_hours_before_start,
    auto_complete_hours:
      Number.isFinite(autoHours) && autoHours >= 1 && autoHours <= 24
        ? autoHours
        : DEFAULT_BOOKING_EXPIRY_SETTINGS.auto_complete_hours,
  };
}

export function isProviderNoResponseCancellation(booking: {
  status?: string | null;
  cancellation_reason?: string | null;
}): boolean {
  return (
    booking.status === "cancelled" && booking.cancellation_reason === PROVIDER_NO_RESPONSE_REASON
  );
}

/**
 * An expired request whose money is still with Famy, so the admin must refund it.
 * The flag and the reason stay on the row after the refund, so they only count while
 * the payment is captured and was not returned to the customer's wallet.
 */
export function isExpiredCapturedPayment(payment: {
  status?: string | null;
  needs_admin_review?: boolean | null;
  metadata?: unknown;
}): boolean {
  if (payment.status !== "captured") return false;
  const metadata =
    payment.metadata && typeof payment.metadata === "object"
      ? (payment.metadata as Record<string, unknown>)
      : {};
  if (
    [metadata.refund_settled_via_wallet, metadata.wallet_refund_settled].some(
      (settled) => settled === true || settled === "true",
    )
  ) {
    return false;
  }
  if (payment.needs_admin_review) return true;
  return metadata.admin_review_reason === "expired_pending_captured";
}

export function pendingResponseDeadline(
  createdAt: Date | string,
  startAt: Date | string,
  settings: BookingExpirySettings = DEFAULT_BOOKING_EXPIRY_SETTINGS,
): Date {
  const created = createdAt instanceof Date ? createdAt : new Date(createdAt);
  const start = startAt instanceof Date ? startAt : new Date(startAt);
  const ttlDeadline = new Date(created.getTime() + settings.pending_ttl_hours * 3600000);
  const startDeadline = new Date(start.getTime() - settings.min_hours_before_start * 3600000);
  return ttlDeadline.getTime() <= startDeadline.getTime() ? ttlDeadline : startDeadline;
}

/** Mirrors `create_booking`: GREATEST(min_hours_before_start, provider min_notice_hours). */
export function creationMinHours(
  providerMinNoticeHours: number,
  settings: BookingExpirySettings = DEFAULT_BOOKING_EXPIRY_SETTINGS,
): number {
  return Math.max(settings.min_hours_before_start, Math.max(0, providerMinNoticeHours));
}

/**
 * Which notice rule a slot lookup applies:
 * - "create": a new booking, `create_booking`'s floor (creationMinHours).
 * - "reschedule": moving an existing booking. `assert_reschedule_slot` runs
 *   `check_booking_slot`, which needs only the provider's min_notice_hours; the
 *   booking_expiry creation floor does not apply (issue #934).
 */
export type SlotNoticePolicy = "create" | "reschedule";

/** Earliest start, in hours from now, that the server accepts under `policy`. */
export function slotMinNoticeHours(
  policy: SlotNoticePolicy,
  providerMinNoticeHours: number,
  settings: BookingExpirySettings = DEFAULT_BOOKING_EXPIRY_SETTINGS,
): number {
  if (policy === "reschedule") return Math.max(0, providerMinNoticeHours);
  return creationMinHours(providerMinNoticeHours, settings);
}

export type RespondWithinParts =
  { kind: "minutes"; count: number } | { kind: "hours"; count: number } | { kind: "overdue" };

export function respondWithinParts(deadline: Date, now: Date = new Date()): RespondWithinParts {
  const ms = deadline.getTime() - now.getTime();
  if (ms <= 0) return { kind: "overdue" };
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return { kind: "minutes", count: minutes };
  return { kind: "hours", count: Math.max(1, Math.round(minutes / 60)) };
}

export function expiredRequestCopy(
  booking: { status?: string | null; cancellation_reason?: string | null },
  t: (key: string) => string,
): { expired: boolean; title: string; reason: string } {
  const expired = isProviderNoResponseCancellation(booking);
  return {
    expired,
    title: expired ? t("bookingDetail.expiredTitle") : t("bookingDetail.closedCancelledTitle"),
    reason: expired ? t("bookingDetail.expiredReason") : "",
  };
}

export function respondWithinLabel(
  createdAt: Date | string,
  startAt: Date | string,
  t: (key: string, options?: Record<string, unknown>) => string,
  settings?: BookingExpirySettings,
  now: Date = new Date(),
): string {
  const parts = respondWithinParts(pendingResponseDeadline(createdAt, startAt, settings), now);
  if (parts.kind === "overdue") return t("pro.bookings.respondOverdue");
  if (parts.kind === "minutes") {
    return t("pro.bookings.respondWithinMinutes", { count: parts.count });
  }
  return t("pro.bookings.respondWithinHours", { count: parts.count });
}

/** Locale-aware text for a stored cancellation reason; machine-written reasons are mapped to keys. */
export function cancellationReasonText(
  reason: string | null | undefined,
  t: (key: string) => string,
): string {
  if (!reason) return "";
  if (reason === PROVIDER_NO_RESPONSE_REASON) return t("bookingDetail.expiredReason");
  if (reason === PAYMENT_DEADLINE_REASON) return t("bookingDetail.paymentDeadlineReason");
  return reason;
}
