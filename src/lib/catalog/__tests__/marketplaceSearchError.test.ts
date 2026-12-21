import { describe, expect, it } from "vitest";
import {
  isCustomerOnlySearchError,
  isMissingAddressSearchError,
  marketplaceSearchRetry,
} from "../marketplaceSearchError";

describe("isMissingAddressSearchError", () => {
  it("matches the server's missing-address error", () => {
    expect(
      isMissingAddressSearchError({ code: "23514", message: "A Customer-owned address is required" }),
    ).toBe(true);
  });
  it("leaves every other error to the generic error state", () => {
    expect(isMissingAddressSearchError({ code: "23514", message: "Invalid service mode" })).toBe(false);
    expect(isMissingAddressSearchError({ code: "42501", message: "Customer identity required" })).toBe(false);
    expect(isMissingAddressSearchError(new Error("Failed to fetch"))).toBe(false);
    expect(isMissingAddressSearchError(null)).toBe(false);
  });
});

// Production 21 Dec 2026: an admin got «حدث خطأ ما» and 21 × 403 in a minute.
describe("isCustomerOnlySearchError", () => {
  it("matches the customer-only refusal (42501 'Customer identity required')", () => {
    expect(isCustomerOnlySearchError({ code: "42501", message: "Customer identity required" })).toBe(true);
    // PostgREST's own refusal when EXECUTE is not granted (anon key only).
    expect(
      isCustomerOnlySearchError({
        code: "42501",
        message: "permission denied for function search_marketplace_providers",
      }),
    ).toBe(true);
    expect(isCustomerOnlySearchError({ message: "Customer identity required" })).toBe(true);
  });
  it("leaves other errors to their own states", () => {
    expect(
      isCustomerOnlySearchError({ code: "23514", message: "A Customer-owned address is required" }),
    ).toBe(false);
    expect(isCustomerOnlySearchError(new Error("Failed to fetch"))).toBe(false);
    expect(isCustomerOnlySearchError(undefined)).toBe(false);
  });
});

describe("marketplaceSearchRetry", () => {
  it("never retries a permission refusal", () => {
    const refused = { code: "42501", message: "Customer identity required" };
    expect(marketplaceSearchRetry(0, refused)).toBe(false);
  });
  it("retries a transient failure up to three times", () => {
    const network = new Error("Failed to fetch");
    expect(marketplaceSearchRetry(0, network)).toBe(true);
    expect(marketplaceSearchRetry(2, network)).toBe(true);
    expect(marketplaceSearchRetry(3, network)).toBe(false);
  });
});
