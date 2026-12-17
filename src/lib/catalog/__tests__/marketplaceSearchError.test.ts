import { describe, expect, it } from "vitest";
import { isMissingAddressSearchError } from "../marketplaceSearchError";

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
