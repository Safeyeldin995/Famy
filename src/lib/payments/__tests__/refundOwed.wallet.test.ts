import { describe, expect, it } from "vitest";
import { refundOwed, refundedToWallet } from "@/lib/payments/refundOwed";

describe("refundOwed", () => {
  it("stops showing refund due after wallet settlement", () => {
    expect(
      refundOwed({
        bookingStatus: "cancelled",
        paymentStatus: "refunded",
        methodType: "online",
        walletRefundSettled: true,
      }),
    ).toBe(false);
  });

  it("recognises a provider-cancel refund recorded as refund.channel = customer_wallet", () => {
    const metadata = { refund: { channel: "customer_wallet", amount_refunded: 1165 } };
    expect(refundedToWallet({ bookingStatus: "cancelled", paymentStatus: "refunded", metadata })).toBe(true);
    expect(refundOwed({ bookingStatus: "cancelled", paymentStatus: "refunded", methodType: "online", metadata })).toBe(false);
    // A card refund outside Famy is not a wallet refund.
    expect(
      refundedToWallet({ bookingStatus: "cancelled", paymentStatus: "refunded", metadata: { refund: { channel: "paymob" } } }),
    ).toBe(false);
  });
});
