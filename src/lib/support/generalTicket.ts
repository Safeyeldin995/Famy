/** Categories a user can report without a booking (create_support_ticket enforces the same list). */
export const GENERAL_TICKET_CATEGORIES = ["app_issue", "payment", "other"] as const;
export type GeneralTicketCategory = (typeof GENERAL_TICKET_CATEGORIES)[number];

/** Short ticket number shown to the reporter, the same shape as booking codes. */
export function supportTicketNumber(id: string): string {
  return `#${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

/** Maps a create_support_ticket error to a helpC message key. */
export function generalTicketErrorKey(error: unknown): string {
  const message = String((error as { message?: unknown } | null)?.message ?? error ?? "");
  const code = String((error as { code?: unknown } | null)?.code ?? "");
  if (code === "23505" || /duplicate key/i.test(message)) return "helpC.reportAlreadyOpen";
  if (/already have an open support request/i.test(message)) return "helpC.reportAlreadyOpen";
  if (/authentication required|jwt|not authenticated/i.test(message)) return "helpC.reportSignIn";
  return "helpC.reportFailed";
}

/**
 * Label for the provider's server-stored net (price_provider_net). It is
 * snapshotted when the request is created, so a pending request shows it as
 * the expected earning; after acceptance it is the earning.
 */
export function providerEarningLabelKey(status: string | null | undefined): string {
  return status === "pending" ? "pro.bookings.expectedEarning" : "pro.bookings.yourEarning";
}
