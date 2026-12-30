/**
 * Customer copy for the server's payment refusals (booking_can_accept_payment).
 * One mapping for the web and the app; used on every path that can receive them:
 * Paymob checkout, wallet checkout and a direct payment insert.
 *
 * No imports on purpose: the app loads this file through @shared.
 */

/** Online lesson the teacher has not accepted yet. */
export const BOOKING_NOT_PAYABLE_YET_MESSAGE = "لا يمكن الدفع قبل أن يقبل المدرس الدرس، ويمكنك الدفع بعد قبوله";

/** Booking no longer open for payment (cancelled, finished, in progress). */
export const BOOKING_CLOSED_MESSAGE = "الحجز مغلق، ولا يوجد دفع مطلوب";

function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    return typeof message === "string" ? message : "";
  }
  return "";
}

/** i18n key under `bookFlow` for a payment refusal, or null when the error is something else. */
export function paymentBlockMessageKey(error: unknown): string | null {
  const text = errorText(error);
  if (!text) return null;
  if (text.includes("BOOKING_NOT_PAYABLE_YET") || text.includes("booking_not_payable_yet")) {
    return "bookFlow.paymentNotPayableYet";
  }
  if (
    text.includes("BOOKING_CLOSED") ||
    text.includes("booking_closed") ||
    text === "This booking is closed."
  ) {
    return "bookFlow.paymentBookingClosed";
  }
  return null;
}

/** The customer message for a payment refusal, or null when the error is something else. */
export function paymentBlockMessage(error: unknown): string | null {
  const text = errorText(error);
  if (!text) return null;
  if (text.includes("BOOKING_NOT_PAYABLE_YET") || text.includes("booking_not_payable_yet")) {
    return BOOKING_NOT_PAYABLE_YET_MESSAGE;
  }
  if (
    text.includes("BOOKING_CLOSED") ||
    text.includes("booking_closed") ||
    text === "This booking is closed."
  ) {
    return BOOKING_CLOSED_MESSAGE;
  }
  return null;
}
