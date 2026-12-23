import type { TFunction } from "i18next";

/**
 * Turns an RPC / network error into a plain Arabic (or English) sentence for
 * an admin toast. Never shows the raw database text: unknown errors fall back
 * to the action-specific message passed in.
 */
const CODE_KEYS: Array<[RegExp, string]> = [
  [/WALLET_REFUND_TOO_HIGH/, "adminErrors.walletRefundTooHigh"],
  [/LESSON_NOT_COMPLETED/, "adminErrors.lessonNotCompleted"],
  [/LESSON_REPORT_NOT_CUSTOMER/, "adminErrors.lessonReportNotCustomer"],
  [/LESSON_REPORT_OTHER_OPEN/, "adminErrors.lessonReportOtherOpen"],
  [/LESSON_REPORT_NOT_OPEN/, "adminErrors.lessonReportNotOpen"],
  [/WALLET_REFUND_BLOCKED:paymob_flag_open/, "adminErrors.paymobFlagOpen"],
  [/WALLET_REFUND_BLOCKED:already_refunded/, "adminErrors.walletAlreadyRefunded"],
  [/WALLET_REFUND_BLOCKED:booking_active/, "adminErrors.walletBookingActive"],
  [/WALLET_REFUND_BLOCKED:(no_held_money|nothing_left)/, "adminErrors.walletNothingHeld"],
  [/WALLET_REFUND_BLOCKED/, "adminErrors.walletChanged"],
  [/WALLET_INSUFFICIENT|balance is insufficient/i, "adminErrors.walletInsufficient"],
  [/WALLET_REASON_REQUIRED|reason is required/i, "adminErrors.reasonRequired"],
  [/WALLET_CATEGORY_INVALID/, "adminErrors.reasonRequired"],
  [/WALLET_AMOUNT_INVALID|must be positive/i, "adminErrors.amountInvalid"],
  [/WALLET_IDEMPOTENCY_CONFLICT|LEDGER_IDEMPOTENCY_CONFLICT/, "adminErrors.duplicateSubmit"],
  [/WALLET_BOOKING_MISMATCH/, "adminErrors.bookingMismatch"],
  [/PROVIDER_SERVICE_INELIGIBLE: Elder care/, "adminErrors.elderCareNotVerified"],
  [/ELDER_CARE_NURSE_ONLY_SERVICE/, "adminErrors.elderCareNurseOnlyService"],
  [/PROVIDER_SERVICE_INACTIVE/, "adminErrors.serviceInactive"],
  [/TEACHING_SERVICE_NOT_REVIEWABLE/, "adminReview.errors.teachingServiceInactive"],
  [/not completed all mandatory requirements for this service/i, "adminErrors.serviceRequirementsMissing"],
  [/Tutoring service requests require at least one subject/i, "adminErrors.tutoringSubjectsMissing"],
  [/ELDER_CARE_(?:COMPANION|TYPE)_PRICE_OUT_OF_RANGE/, "adminErrors.elderCarePriceOutOfRange"],
  [/Admin required|42501|permission denied|not allowed/i, "adminErrors.notAllowed"],
  [/MFA|aal2/i, "adminErrors.mfaRequired"],
  [/not found|P0002/i, "adminErrors.notFound"],
  [/Failed to fetch|NetworkError|network|timeout/i, "adminErrors.network"],
  [/duplicate key|23505/i, "adminErrors.duplicate"],
  [/CATEGORY_NAME_REQUIRED/, "adminErrors.categoryNameRequired"],
  [/CATEGORY_NAME_TOO_LONG/, "adminErrors.categoryNameTooLong"],
  [/CATEGORY_SORT_INVALID/, "adminErrors.categorySortInvalid"],
  [/CATEGORY_NOTHING_TO_CHANGE/, "adminErrors.categoryNothingToChange"],
];

export function adminErrorKey(error: unknown): string | null {
  const text =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error && "message" in error
        ? String((error as { message: unknown }).message)
        : typeof error === "string"
          ? error
          : "";
  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code: unknown }).code ?? "")
      : "";
  const haystack = `${text} ${code}`;
  for (const [pattern, key] of CODE_KEYS) {
    if (pattern.test(haystack)) return key;
  }
  return null;
}

export function adminErrorText(t: TFunction, error: unknown, fallback: string): string {
  const key = adminErrorKey(error);
  if (typeof console !== "undefined" && error) {
    // Keep the raw error for whoever opens the console; the admin sees plain words.
    console.warn("[admin action failed]", error);
  }
  if (!key) return fallback;
  // Range errors carry their limits ("min=100 max=200"); show them as numbers.
  const text =
    typeof error === "object" && error && "message" in error
      ? String((error as { message: unknown }).message)
      : "";
  const range = /min=([\d.]+)\s+max=([\d.]+)/.exec(text);
  return range ? t(key, { min: range[1], max: range[2] }) : t(key, { min: "", max: "" });
}
