import { describe, expect, it } from "vitest";
import { upcomingHeadlineKey, upcomingPaymentLine, upcomingPolicyLine } from "../upcomingNextSteps";

const money = (n: number) => `${n} ج.م`;

describe("upcoming booking headline (wallet-paid fix)", () => {
  it("asks for payment only while the booking is pending", () => {
    expect(upcomingHeadlineKey("pending", null)).toBe("customerDetail.pending");
  });

  it("says paid once the payment is captured", () => {
    expect(
      upcomingHeadlineKey("confirmed", { status: "captured", payment_method_type: "online" }),
    ).toBe("bookingDetail.allSetPaid");
  });

  it("says paid for a booking fully paid from the wallet", () => {
    expect(
      upcomingHeadlineKey("confirmed", {
        status: "pending",
        metadata: {
          wallet_checkout: { applied: true, wallet_spent: 1165, card_amount: 0, paid_via_wallet_only: true },
        },
      }),
    ).toBe("bookingDetail.allSetPaid");
  });

  it("keeps the pay-to-secure subtitle for an unpaid confirmed booking", () => {
    expect(upcomingHeadlineKey("confirmed", null)).toBe("bookingDetail.allSet");
    expect(upcomingHeadlineKey("confirmed", { status: "pending", payment_method_type: "cash" })).toBe(
      "bookingDetail.allSet",
    );
  });
});

describe("upcoming booking copy (#618)", () => {
  it("says the card was charged after a captured card payment", () => {
    expect(
      upcomingPaymentLine({ status: "captured", payment_method_type: "online", amount: 300 }, money),
    ).toEqual({ key: "bookingDetail.paidByCard", params: { amount: "300 ج.م" } });
  });

  it("says cash is paid after the visit, and shows nothing for an unpaid card", () => {
    expect(upcomingPaymentLine({ status: "pending", payment_method_type: "cash" }, money)?.key).toBe(
      "bookingDetail.payCashAfter",
    );
    expect(upcomingPaymentLine({ status: "pending", payment_method_type: "online" }, money)).toBeNull();
    expect(upcomingPaymentLine(null, money)).toBeNull();
  });

  it("uses the booking mode's real policy", () => {
    expect(
      upcomingPolicyLine({ fee_mode: "percent", fee_value: 50, free_cancel_hours: 4 }, money),
    ).toEqual({
      key: "bookFlow.policyFreeUntil",
      params: { hours: 4, hoursBefore: "4 ساعات", fee: "50%" },
    });
    expect(
      upcomingPolicyLine({ fee_mode: "fixed", fee_value: 100, free_cancel_hours: 0 }, money),
    ).toEqual({ key: "bookFlow.policyFeeAlways", params: { fee: "100 ج.م" } });
    expect(upcomingPolicyLine({ fee_mode: "percent", fee_value: 0, free_cancel_hours: 2 }, money)?.key).toBe(
      "bookFlow.policyFree",
    );
  });
});
