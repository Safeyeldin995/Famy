import { describe, expect, it } from "vitest";
import {
  refundOwed,
  refundedToWallet,
  transferAwaitingConfirmation,
  walletRefundAmount,
} from "@/lib/payments/refundOwed";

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

  it("reads wallet refund amount from payment metadata", () => {
    const metadata = { refund: { channel: "customer_wallet", amount_refunded: 1165 } };
    expect(walletRefundAmount({ bookingStatus: "cancelled", paymentStatus: "refunded", metadata })).toBe(
      1165,
    );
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

  it("never owes a refund for a receipt Famy has not confirmed", () => {
    const receipt = { bookingStatus: "cancelled", paymentStatus: "pending_review", methodType: "manual_transfer", proofPath: "r.jpg" };
    expect(refundOwed(receipt)).toBe(false);
    expect(transferAwaitingConfirmation(receipt)).toBe(true);
    expect(refundOwed({ ...receipt, paymentStatus: "captured" })).toBe(true);
    expect(transferAwaitingConfirmation({ ...receipt, bookingStatus: "confirmed" })).toBe(false);
  });
});
