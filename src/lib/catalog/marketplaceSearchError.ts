/**
 * search_marketplace_providers raises this when an in-home search has no customer-owned
 * address (no default address, or an address that is not the caller's). Only this error
 * asks the customer to add an address; every other error is a real failure.
 */
const MISSING_ADDRESS_MESSAGE = "A Customer-owned address is required";

export function isMissingAddressSearchError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" && message.includes(MISSING_ADDRESS_MESSAGE);
}
