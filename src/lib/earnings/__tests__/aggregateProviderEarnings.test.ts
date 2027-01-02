import { describe, expect, it } from "vitest";
import en from "@/lib/i18n/locales/en";
import ar from "@/lib/i18n/locales/ar";
import {
  aggregateProviderEarnings,
  EARNINGS_LABEL,
  earningsHeadlineKind,
  earningsLabelKey,
  isCommissionSnapshotted,
  providerBookingValue,
  type ProviderEarningsBooking,
} from "../aggregateProviderEarnings";
import type { ProviderEarningsSlice } from "../providerEarningsSlice";

const NOW = new Date("2026-10-01T12:00:00.000Z");

function row(
  partial: Partial<ProviderEarningsBooking> & Pick<ProviderEarningsBooking, "start_at" | "status">,
): ProviderEarningsBooking {
  return {
    price_subtotal: 200,
    price_extras_total: 50,
    price_travel_fee: 40,
    ...partial,
  };
}

function slice(partial: ProviderEarningsSlice): ProviderEarningsSlice {
  return partial;
}

describe("provider booking value", () => {
  it("is subtotal + extras + travel and never the customer total", () => {
    expect(
      providerBookingValue({
        price_subtotal: 200,
        price_extras_total: 50,
        price_travel_fee: 40,
      }),
    ).toBe(290);
  });
});

describe("earnings labels", () => {
  it("never calls an unsnapshotted amount earned or net", () => {
    expect(earningsLabelKey("bookingValue")).toBe(EARNINGS_LABEL.bookingValue);
    expect(en.pro.earnings.bookingValue.toLowerCase()).not.toMatch(/earn|net/);
    expect(ar.pro.earnings.bookingValue).toBe("قيمة الحجز");
    expect(ar.pro.earnings.cancellationFee).toBe("رسوم إلغاء");
    expect(en.pro.earnings.underReview).toBe("Under review");
  });

  it("uses net labels only for snapshotted amounts", () => {
    expect(isCommissionSnapshotted({ price_provider_net: 258.75 })).toBe(true);
    expect(isCommissionSnapshotted({ price_provider_net: null })).toBe(false);
    expect(earningsLabelKey("net")).toBe("pro.earnings.yourNet");
  });
});

describe("aggregateProviderEarnings", () => {
  it("rolls up server slices for captured, mtd, last7 and upcoming", () => {
    const period = "2026-10-01T08:00:00.000Z";
    const totals = aggregateProviderEarnings(
      [
        row({
          start_at: period,
          status: "completed",
          earnings: slice({ slice: "earned", amount: 258.75, amount_kind: "net", period_at: period }),
        }),
        row({
          start_at: period,
          status: "completed",
          earnings: slice({
            slice: "earned",
            amount: 290,
            amount_kind: "booking_value",
            period_at: period,
          }),
        }),
        row({
          start_at: "2026-10-03T10:00:00.000Z",
          status: "confirmed",
          earnings: slice({ slice: "upcoming", amount: 175, amount_kind: "net", period_at: null }),
        }),
        row({
          start_at: "2026-10-04T10:00:00.000Z",
          status: "pending",
          earnings: slice({
            slice: "upcoming",
            amount: 290,
            amount_kind: "booking_value",
            period_at: null,
          }),
        }),
      ],
      NOW,
    );

    expect(totals.captured).toEqual({ net: 258.75, bookingValue: 290 });
    expect(totals.mtd).toEqual({ net: 258.75, bookingValue: 290 });
    expect(totals.last7).toEqual({ net: 258.75, bookingValue: 290 });
    expect(totals.upcoming).toEqual({ net: 175, bookingValue: 290 });
    expect(totals.completedCount).toBe(2);
    expect(
      earningsHeadlineKind(totals.hasSnapshottedCaptured, totals.hasUnsnapshottedCaptured),
    ).toBe("mixed");
  });

  it("ignores excluded and under_review slices in totals", () => {
    const totals = aggregateProviderEarnings([
      row({
        start_at: "2026-10-01T08:00:00.000Z",
        status: "cancelled",
        earnings: slice({ slice: "excluded", amount: 0, amount_kind: "net", period_at: null }),
      }),
      row({
        start_at: "2026-10-01T08:00:00.000Z",
        status: "completed",
        earnings: slice({
          slice: "under_review",
          amount: 160,
          amount_kind: "net",
          period_at: null,
        }),
      }),
    ]);
    expect(totals.captured.net).toBe(0);
    expect(totals.completedCount).toBe(0);
  });

  it("uses completed_at period for mtd, not payment date", () => {
    const jan = "2027-01-05T10:00:00.000Z";
    const decPaid = row({
      start_at: "2026-12-01T08:00:00.000Z",
      status: "completed",
      earnings: slice({ slice: "earned", amount: 88, amount_kind: "net", period_at: jan }),
    });
    const inJan = aggregateProviderEarnings([decPaid], new Date("2027-01-06T09:00:00.000Z"));
    expect(inJan.mtd.net).toBe(88);
    const inDec = aggregateProviderEarnings([decPaid], new Date("2026-12-31T20:00:00.000Z"));
    expect(inDec.mtd.net).toBe(0);
  });
});