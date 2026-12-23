import { isOffline, isTransientReadError } from "../query/readPolicy";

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

/**
 * The customer-only marketplace RPCs refuse anyone who is not a signed-in customer
 * (admin, provider, no role, or no session) with 42501 'Customer identity required'
 * (HTTP 403, or 401 without a session). Asking again cannot succeed, so this error is
 * never retried or polled, and the screen explains that booking needs a customer account.
 */
const CUSTOMER_IDENTITY_MESSAGE = "Customer identity required";

export function isCustomerOnlySearchError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (code === "42501") return true;
  return typeof message === "string" && message.includes(CUSTOMER_IDENTITY_MESSAGE);
}

const MAX_MARKETPLACE_RETRIES = 3;

/** react-query `retry` for marketplace searches: transient failures only, never a refusal. */
export function marketplaceSearchRetry(failureCount: number, error: unknown): boolean {
  if (isCustomerOnlySearchError(error) || !isTransientReadError(error) || isOffline()) return false;
  return failureCount < MAX_MARKETPLACE_RETRIES;
}
