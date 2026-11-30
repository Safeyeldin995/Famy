import type { TFunction } from "i18next";
import {
  extractAdminActionErrorText,
  translateAdminActionError,
} from "@/lib/admin/providerApprovalReview";
import { bookingErrorI18nKey, parseBookingErrorCode } from "@/lib/booking/errors";
import {
  isBookingOnlineNoTravelStepsError,
  isBookingTooEarlyError,
} from "@/lib/booking/timeWindow";

const PROVIDER_BOOKING_ACTION_ERROR_RULES: Array<{ pattern: RegExp; key: string }> = [
  {
    pattern: /A note is required for this cancellation reason/i,
    key: "pro.booking.errors.cancellationNoteRequired",
  },
  {
    pattern: /Selected cancellation reason does not apply to this booking/i,
    key: "pro.booking.errors.cancellationReasonStatus",
  },
  {
    pattern: /Selected cancellation reason is not available for your role/i,
    key: "pro.booking.errors.cancellationReasonRole",
  },
  {
    pattern: /Selected cancellation reason is not available/i,
    key: "pro.booking.errors.cancellationReasonUnavailable",
  },
  {
    pattern: /already progressed and can no longer be cancelled/i,
    key: "pro.booking.errors.cancellationTooLate",
  },
  {
    pattern: /A no-show can only be reported while the provider is on the way or has arrived/i,
    key: "pro.booking.errors.noShowWrongStatus",
  },
  {
    pattern: /already has an active no-show report/i,
    key: "pro.booking.errors.noShowAlreadyActive",
  },
  {
    pattern: /You are not authorized to cancel this booking/i,
    key: "pro.booking.errors.unauthorized",
  },
  { pattern: /Booking not found/i, key: "pro.booking.notFound" },
  { pattern: /Authentication required/i, key: "pro.booking.errors.unauthorized" },
];

export function translateProviderBookingActionError(
  message: string | null | undefined,
): string | null {
  if (!message) return null;
  const normalized = message.trim();
  const bookingCode = parseBookingErrorCode(normalized);
  if (bookingCode) return bookingErrorI18nKey(bookingCode);
  const adminKey = translateAdminActionError(normalized);
  if (adminKey) return adminKey;
  return (
    PROVIDER_BOOKING_ACTION_ERROR_RULES.find((rule) => rule.pattern.test(normalized))?.key ?? null
  );
}

/** User-facing toast for provider booking actions — never raw server English. */
export function formatProviderBookingActionErrorMessage(
  t: TFunction,
  error: unknown,
  fallbackKey = "common.somethingWentWrong",
): string {
  if (isBookingTooEarlyError(error)) return String(t("pro.booking.tooEarly"));
  if (isBookingOnlineNoTravelStepsError(error)) return String(t("pro.onlineSteps.noTravelSteps"));
  const text = extractAdminActionErrorText(error);
  const key = translateProviderBookingActionError(text);
  if (key) return String(t(key));
  return String(t(fallbackKey));
}
