/**
 * Read-only payment line for a COMPLETED booking (web and mobile). A completed booking
 * never offers pay, upload or card buttons; it only says where the payment stands. An
 * InstaPay receipt is confirmed by Famy only after the visit (#788), so the customer must
 * still see «تم تأكيد الدفع» here once that happens.
 */
export type CompletedPaymentState = "confirmed" | "under_review" | "cash_after_visit" | "awaiting" | null;

export function completedPaymentState(
  payment: { status?: string | null; payment_method_type?: string | null } | null | undefined,
): CompletedPaymentState {
  if (!payment?.status) return null;
  if (payment.status === "captured") return "confirmed";
  if (payment.status === "pending_review") return "under_review";
  if (payment.status === "pending" && payment.payment_method_type === "cash") return "cash_after_visit";
  if (payment.status === "pending") return "awaiting";
  return null;
}

/** i18n key under payment.* for each state. */
export const COMPLETED_PAYMENT_KEY: Record<Exclude<CompletedPaymentState, null>, string> = {
  confirmed: "payment.confirmed",
  under_review: "payment.awaitingReview",
  cash_after_visit: "payment.completedCashDue",
  awaiting: "payment.completedAwaiting",
};
