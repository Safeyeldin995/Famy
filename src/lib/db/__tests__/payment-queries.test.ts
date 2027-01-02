import { describe, expect, it, vi } from "vitest";
import { BOOKING_PAYMENT_QUERY_STATUSES } from "@/lib/payments/bookingPaymentVisibility";
import { mapPaymentInsertError } from "../payment-queries";

describe("booking payment visibility", () => {
  it("includes rejected payments so customers can retry", () => {
    expect(BOOKING_PAYMENT_QUERY_STATUSES).toContain("rejected");
  });
});

describe("mapPaymentInsertError", () => {
  it("maps known trigger and ownership failures to i18n keys", () => {
    expect(
      mapPaymentInsertError(new Error("Payment amount must match the booking total (123 vs 456)")),
    ).toBe("bookFlow.paymentAmountMismatch");
    expect(mapPaymentInsertError(new Error("Payment customer does not match booking owner"))).toBe(
      "bookFlow.paymentCustomerMismatch",
    );
    expect(mapPaymentInsertError(new Error("Booking not found for this payment"))).toBe(
      "bookFlow.paymentBookingNotFound",
    );
  });

  it("returns an empty key marker when the booking already has a payment row", () => {
    expect(
      mapPaymentInsertError(new Error("A payment already exists for this booking.")),
    ).toBe("");
  });

  it("returns a generic key for unknown errors and logs internally", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      mapPaymentInsertError(new Error("23505 duplicate key value violates unique constraint")),
    ).toBe("bookFlow.paymentRecordFailed");
    expect(spy).toHaveBeenCalledWith(
      "[payment.insert] unmapped error:",
      "23505 duplicate key value violates unique constraint",
      expect.any(Error),
    );
    spy.mockRestore();
  });
});