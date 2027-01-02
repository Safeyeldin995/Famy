import { describe, expect, it } from "vitest";
import { moneyHeldPendingAdminReview, refundedToWallet, refundOwed } from "@/lib/payments/refundOwed";

describe("refundOwed", () => {
  it("returns false when refund was settled via wallet metadata", () => {
    expect(
      refundOwed({
        bookingStatus: "cancelled",
        paymentStatus: "captured",
        methodType: "online",
        metadata: { refund_settled_via_wallet: true },
      }),
    ).toBe(false);
  });

  it("still shows refund owed when cancelled and money held without wallet settlement", () => {
    expect(
      refundOwed({
        bookingStatus: "cancelled",
        paymentStatus: "captured",
        methodType: "online",
      }),
    ).toBe(true);
  });

  it("returns false when admin review is holding the money", () => {
    const input = {
      bookingStatus: "cancelled",
      paymentStatus: "captured",
      methodType: "online",
      metadata: { held_money_pending: true },
    };
    expect(moneyHeldPendingAdminReview(input)).toBe(true);
    expect(refundOwed(input)).toBe(false);
  });
});

describe("refundedToWallet", () => {
  it("is true only for a closed booking whose refund was settled to the wallet", () => {
    const settled = { refund_settled_via_wallet: true };
    expect(
      refundedToWallet({
        bookingStatus: "cancelled",
        paymentStatus: "captured",
        methodType: "online",
        metadata: settled,
      }),
    ).toBe(true);
    expect(
      refundedToWallet({
        bookingStatus: "confirmed",
        paymentStatus: "captured",
        methodType: "online",
        metadata: settled,
      }),
    ).toBe(false);
    expect(
      refundedToWallet({ bookingStatus: "cancelled", paymentStatus: "captured", methodType: "online" }),
    ).toBe(false);
  });
});
