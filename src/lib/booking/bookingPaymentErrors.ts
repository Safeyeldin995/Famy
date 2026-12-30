/** Duplicate payment insert after a successful booking is not a customer-facing failure. */
export function isExistingBookingPaymentError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes("A payment already exists for this booking.");
}