/**
 * When the customer may pay for a booking (D2). One rule for the web and the app.
 *
 * - Only an open booking (pending or confirmed) can be paid.
 * - An online lesson still waiting for the teacher to accept it cannot be paid yet:
 *   the customer pays after the teacher accepts.
 *
 * No imports on purpose: the app loads this file through @shared.
 */
export type PayNowInput = {
  status: string | null | undefined;
  serviceMode: string | null | undefined;
};

/** An online lesson the teacher has not accepted yet. */
export function bookingAwaitingTeacher(input: PayNowInput): boolean {
  return input.serviceMode === "online" && input.status === "pending";
}

/** The customer may start, retry, or finish a payment for this booking now. */
export function canPayBookingNow(input: PayNowInput): boolean {
  const open = input.status === "pending" || input.status === "confirmed";
  return open && !bookingAwaitingTeacher(input);
}
