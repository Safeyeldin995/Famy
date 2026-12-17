import { describe, expect, it } from "vitest";
// D3, D4, D5: the app and the web share one payment block model (src/lib/payments/paymentBlockModel.ts).
import {
  checkoutButtonKey,
  checkoutWalletSplit,
  completedPaymentKey,
  paidMethodLabel,
  paymentStatusKey,
  walletSplitLine,
} from "@shared/payments/paymentBlockModel";
import { isPaymentEligibleBookingStatus, planPostCreatePayment } from "@/lib/bookingPure";

const t = (key: string, opts?: Record<string, unknown>) =>
  opts && Object.keys(opts).length ? `${key}|${JSON.stringify(opts)}` : key;

describe("shared payment block model (mobile import)", () => {
  it("D5: status labels never show a raw key", () => {
    expect(paymentStatusKey("partially_refunded")).toBe("money.paymentStatus.partially_refunded");
    expect(paymentStatusKey("failed")).toBe("money.paymentStatus.failed");
    expect(paymentStatusKey("something_new")).toBe("money.unknown");
    expect(completedPaymentKey("completed", { status: "captured" })).toBe("payment.confirmed");
    expect(completedPaymentKey("confirmed", { status: "captured" })).toBeNull();
  });

  it("D4: a wallet-paid booking says wallet, not only the method", () => {
    const part = { wallet_checkout: { applied: true, wallet_spent: 100, card_amount: 400 } };
    const all = { wallet_checkout: { applied: true, wallet_spent: 500, paid_via_wallet_only: true } };
    expect(paidMethodLabel("InstaPay", null, t)).toBe("InstaPay");
    expect(paidMethodLabel("Card", part, t)).toBe('payment.walletPlusMethod|{"method":"Card"}');
    expect(paidMethodLabel("Card", all, t)).toBe("payment.walletMethod");
  });

  it("D3: wallet + card split before checkout", () => {
    const v = checkoutWalletSplit({
      canPay: true,
      methodType: "online",
      paymentStatus: "pending",
      metadata: null,
      total: 500,
      available: 200,
      balanceFetching: false,
      balanceOk: true,
    });
    expect(walletSplitLine(v, String)).toEqual({
      key: "payment.walletWillCover",
      params: { wallet: "200", card: "300" },
    });
    expect(checkoutButtonKey(v, "mobileBooking.payOnline")).toBe("mobileBooking.payOnline");
  });

  it("post-create payment plan comes from the shared module", () => {
    expect(isPaymentEligibleBookingStatus("pending")).toBe(true);
    expect(isPaymentEligibleBookingStatus("completed")).toBe(false);
    expect(
      planPostCreatePayment({ id: "b1", fetch_degraded: true }, { id: "m1", method_type: "online" }),
    ).toEqual({ action: "defer", bookingId: "b1", paymentMethodId: "m1", methodType: "online" });
    expect(planPostCreatePayment({ id: "b1" }, { id: "m1", method_type: "cash" })).toEqual({
      action: "create_now",
      paymentMethodId: "m1",
      methodType: "cash",
    });
  });
});
