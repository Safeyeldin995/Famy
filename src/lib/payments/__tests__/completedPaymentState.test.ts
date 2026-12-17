import { describe, expect, it } from "vitest";
import { COMPLETED_PAYMENT_KEY, completedPaymentState } from "@/lib/payments/completedPaymentState";

describe("completedPaymentState", () => {
  it("says the InstaPay transfer is confirmed once Famy captures it after the visit", () => {
    expect(completedPaymentState({ status: "captured", payment_method_type: "manual_transfer" })).toBe("confirmed");
    expect(COMPLETED_PAYMENT_KEY.confirmed).toBe("payment.confirmed");
  });
  it("shows a receipt still under review, cash still due, or nothing", () => {
    expect(completedPaymentState({ status: "pending_review", payment_method_type: "manual_transfer" })).toBe("under_review");
    expect(completedPaymentState({ status: "pending", payment_method_type: "cash" })).toBe("cash_after_visit");
    expect(completedPaymentState({ status: "pending", payment_method_type: "online" })).toBe("awaiting");
    expect(completedPaymentState({ status: "rejected" })).toBeNull();
    expect(completedPaymentState(null)).toBeNull();
  });
});
