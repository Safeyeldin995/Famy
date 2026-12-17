import { describe, expect, it } from "vitest";
import {
  BOOKING_PAYMENT_QUERY_STATUSES,
  bookingPaymentQueryStatuses,
  pickBookingPaymentRow,
} from "@/lib/payments/bookingPaymentVisibility";
import { refundedToWallet } from "@/lib/payments/refundOwed";

describe("bookingPaymentQueryStatuses", () => {
  it("keeps the shared list for open bookings (no refunded attempt drives pay buttons)", () => {
    expect(bookingPaymentQueryStatuses()).toEqual([...BOOKING_PAYMENT_QUERY_STATUSES]);
    expect(bookingPaymentQueryStatuses()).not.toContain("refunded");
    expect(BOOKING_PAYMENT_QUERY_STATUSES as readonly string[]).not.toContain("refunded");
  });
  it("closed booking views opt in to the refunded row, so the wallet-refund notice shows", () => {
    const statuses = bookingPaymentQueryStatuses({ includeRefunded: true });
    expect(statuses).toContain("refunded");
    const row = pickBookingPaymentRow([
      {
        status: "refunded",
        created_at: "2026-12-17T02:52:08Z",
        metadata: { refund: { channel: "customer_wallet", amount_refunded: 1165 } },
      },
    ]);
    expect(row?.status).toBe("refunded");
    expect(
      refundedToWallet({ paymentStatus: row!.status, metadata: row!.metadata as Record<string, unknown>, bookingStatus: "cancelled" }),
    ).toBe(true);
  });
});
