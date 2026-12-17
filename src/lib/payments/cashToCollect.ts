/**
 * In-home cash visits: the amount the provider collects from the customer in cash.
 *
 * It is the cash payment's amount (the booking total the customer owes after any wallet
 * part: service price, Famy's service fee and VAT), never the provider's booking value or
 * net earnings. Shown to the provider on web and mobile so the two numbers are not confused.
 * Returns null when there is nothing to collect (not cash, already captured, or closed).
 */
export type CashPaymentLike = {
  methodType?: string | null;
  paymentStatus?: string | null;
  paymentAmount?: number | string | null;
};

const OPEN_STATUSES = new Set(["pending", "pending_review"]);
const CLOSED_BOOKING = new Set(["cancelled", "no_show", "disputed"]);

export function cashToCollect(
  payment: CashPaymentLike | null | undefined,
  bookingStatus?: string | null,
  priceTotal?: number | string | null,
): number | null {
  if (!payment || payment.methodType !== "cash") return null;
  if (!OPEN_STATUSES.has(String(payment.paymentStatus ?? ""))) return null;
  if (CLOSED_BOOKING.has(String(bookingStatus ?? ""))) return null;
  const amount = Number(payment.paymentAmount ?? priceTotal ?? NaN);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100) / 100;
}
