import { describe, expect, it } from "vitest";
import { isExistingBookingPaymentError } from "../bookingPaymentErrors";

describe("isExistingBookingPaymentError", () => {
  it("matches the server refusal for a second payment row", () => {
    expect(
      isExistingBookingPaymentError(new Error("A payment already exists for this booking.")),
    ).toBe(true);
    expect(isExistingBookingPaymentError(new Error("23514 booking closed"))).toBe(false);
  });
});