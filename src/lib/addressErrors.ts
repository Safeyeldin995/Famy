/** Stable code the database raises when an open booking still uses the address. */
export const ADDRESS_IN_USE_BY_OPEN_BOOKING = "ADDRESS_IN_USE_BY_OPEN_BOOKING";

/** i18n key for a failed address delete (web and mobile share it). */
export function addressDeleteErrorKey(error: unknown): string {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : String(error ?? "");
  if (message.includes(ADDRESS_IN_USE_BY_OPEN_BOOKING)) return "addresses.inUseByOpenBooking";
  return "common.somethingWentWrong";
}
