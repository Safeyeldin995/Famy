import { describe, expect, it, vi } from "vitest";
import { onlineLessonCancelledCard } from "../onlineLessonCancelledCard";

const t = vi.fn((key: string, params?: Record<string, unknown>) => {
  if (params?.amount) return `${key}:${params.amount}`;
  return key;
});

const baseCancellation = {
  id: "c1",
  booking_id: "b1",
  previous_status: "confirmed" as const,
  cancelled_by_user_id: "u1",
  cancelled_by_role: "customer" as const,
  reason_id: null,
  reason_code: "change",
  reason_name_en: "Change",
  reason_name_ar: "تغيير",
  note: null,
  cancelled_at: "2030-01-01T12:00:00Z",
};

describe("onlineLessonCancelledCard", () => {
  it("shows no fee only when nothing was paid", () => {
    const card = onlineLessonCancelledCard({
      cancellation: { ...baseCancellation, cancellation_fee: 0 } as never,
      cancellationLoading: false,
      cancellationFailed: false,
      isProviderView: false,
      payment: null,
      bookingStatus: "cancelled",
      bookingTotal: 310,
      formatAmount: (n) => `${n} EGP`,
      t,
    });
    expect(card?.lines).toContain("onlineWeb.cancelled.noFee");
    expect(card?.lines.some((l) => l.includes("refundedToWallet"))).toBe(false);
  });

  it("shows wallet refund with amount after a paid cancellation", () => {
    const card = onlineLessonCancelledCard({
      cancellation: { ...baseCancellation, cancellation_fee: 0 } as never,
      cancellationLoading: false,
      cancellationFailed: false,
      isProviderView: false,
      payment: {
        status: "refunded",
        payment_method_type: "online",
        metadata: { refund: { channel: "customer_wallet", amount_refunded: 310 } },
      },
      bookingStatus: "cancelled",
      bookingTotal: 310,
      formatAmount: (n) => `${n} EGP`,
      t,
    });
    expect(card?.lines.some((l) => l.includes("onlineWeb.cancelled.refundedToWallet:310 EGP"))).toBe(
      true,
    );
    expect(card?.lines).not.toContain("onlineWeb.cancelled.noFee");
  });

  it("shows fee and net wallet refund when a fee was kept", () => {
    const card = onlineLessonCancelledCard({
      cancellation: { ...baseCancellation, cancellation_fee: 50 } as never,
      cancellationLoading: false,
      cancellationFailed: false,
      isProviderView: false,
      payment: {
        status: "refunded",
        payment_method_type: "online",
        metadata: { refund: { channel: "customer_wallet", amount_refunded: 260 } },
      },
      bookingStatus: "cancelled",
      bookingTotal: 310,
      formatAmount: (n) => `${n} EGP`,
      t,
    });
    expect(card?.lines.some((l) => l.includes("onlineWeb.cancelled.fee"))).toBe(true);
    expect(card?.lines.some((l) => l.includes("onlineWeb.cancelled.refundedToWallet:260 EGP"))).toBe(
      true,
    );
  });
});