import { cairoDatePlusDays, cairoYmd } from "../online/onlineWebCairoTime";
import type { ProviderEarningsSlice } from "./providerEarningsSlice";

/**
 * Provider-facing amounts. Never treat the customer total (platform fee + VAT
 * − discount) as earnings.
 *
 * Booking value = service subtotal + provider-fulfilled extras + travel fee.
 * Snapshotted net = bookings.price_provider_net (base + travel − commission),
 * minus tutor ledger debits when present.
 */
export const EARNINGS_LABEL = {
  net: "pro.earnings.yourNet",
  bookingValue: "pro.earnings.bookingValue",
  commissionUnrecorded: "pro.earnings.commissionUnrecorded",
} as const;

export type EarningsAmountKind = "net" | "bookingValue";
export type EarningsHeadlineKind = EarningsAmountKind | "mixed" | "empty";

export type ProviderEarningsPayment = {
  status: string;
  amount?: number | null;
  captured_at?: string | null;
};

export type ProviderEarningsBooking = {
  id?: string;
  price_subtotal?: number | null;
  price_extras_total?: number | null;
  price_travel_fee?: number | null;
  price_provider_net?: number | null;
  price_commission_percent?: number | null;
  price_commission_amount?: number | null;
  completed_at?: string | null;
  start_at: string;
  status: string;
  payments?: ProviderEarningsPayment[] | null;
  earnings?: ProviderEarningsSlice | null;
};

export type EarningsBucket = {
  net: number;
  bookingValue: number;
};

export type ProviderEarningsTotals = {
  captured: EarningsBucket;
  mtd: EarningsBucket;
  last7: EarningsBucket;
  upcoming: EarningsBucket;
  completedCount: number;
  hasSnapshottedCaptured: boolean;
  hasUnsnapshottedCaptured: boolean;
  hasSnapshottedUpcoming: boolean;
  hasUnsnapshottedUpcoming: boolean;
  truncated?: boolean;
  bookingCount?: number;
};

export function providerBookingValue(row: {
  price_subtotal?: number | null;
  price_extras_total?: number | null;
  price_travel_fee?: number | null;
}): number {
  return (
    Number(row.price_subtotal ?? 0) +
    Number(row.price_extras_total ?? 0) +
    Number(row.price_travel_fee ?? 0)
  );
}

export function isCommissionSnapshotted(row: { price_provider_net?: number | null }): boolean {
  return row.price_provider_net != null && Number.isFinite(Number(row.price_provider_net));
}

export function earningsLabelKey(
  kind: EarningsAmountKind,
): (typeof EARNINGS_LABEL)[EarningsAmountKind] {
  return kind === "net" ? EARNINGS_LABEL.net : EARNINGS_LABEL.bookingValue;
}

export function earningsHeadlineKind(
  hasNet: boolean,
  hasBookingValue: boolean,
): EarningsHeadlineKind {
  if (hasNet && hasBookingValue) return "mixed";
  if (hasNet) return "net";
  if (hasBookingValue) return "bookingValue";
  return "empty";
}

/** Funding payment for earnings: captured, or partially refunded with net still positive. */
export function fundingPaymentForEarnings(
  row: ProviderEarningsBooking,
): ProviderEarningsPayment | undefined {
  const p = (row.payments ?? [])[0];
  if (!p?.status) return undefined;
  if (p.status === "captured") return p;
  if (p.status === "partially_refunded" && Number(p.amount ?? 0) > 0) return p;
  return undefined;
}

/** @deprecated Server `earnings` slice is authoritative; use earningsRowAmount from providerEarningsSlice. */
export function providerEarnedNet(row: ProviderEarningsBooking): number {
  if (row.earnings) return row.earnings.amount;
  if (!isCommissionSnapshotted(row)) return 0;
  const base = Number(row.price_provider_net);
  return Math.max(0, Math.round(base * 100) / 100);
}

function cairoMonthKey(d: Date): string {
  return cairoYmd(d).slice(0, 7);
}

function onOrAfterCairoYmd(instant: string | Date, earliestYmd: string): boolean {
  return cairoYmd(new Date(instant)) >= earliestYmd;
}

/**
 * Rolls up totals from server-provided `earnings` slices only.
 * Production totals come from `summary` on `provider_earnings_bookings`.
 */
export function aggregateProviderEarnings(
  rows: ProviderEarningsBooking[],
  now: Date = new Date(),
): ProviderEarningsTotals {
  const mtdMonth = cairoMonthKey(now);
  const last7FromYmd = cairoDatePlusDays(cairoYmd(now), -6);
  const captured: EarningsBucket = { net: 0, bookingValue: 0 };
  const mtd: EarningsBucket = { net: 0, bookingValue: 0 };
  const last7: EarningsBucket = { net: 0, bookingValue: 0 };
  const upcoming: EarningsBucket = { net: 0, bookingValue: 0 };
  let completedCount = 0;
  let hasSnapshottedCaptured = false;
  let hasUnsnapshottedCaptured = false;
  let hasSnapshottedUpcoming = false;
  let hasUnsnapshottedUpcoming = false;

  for (const row of rows) {
    const e = row.earnings;
    if (!e || e.amount <= 0.005) continue;
    const netLike = e.amount_kind === "net";
    const period = e.period_at;

    if (e.slice === "earned") {
      if (netLike) {
        captured.net += e.amount;
        hasSnapshottedCaptured = true;
      } else {
        captured.bookingValue += e.amount;
        hasUnsnapshottedCaptured = true;
      }
      completedCount += 1;
      if (period && cairoMonthKey(new Date(period)) === mtdMonth) {
        if (netLike) mtd.net += e.amount;
        else mtd.bookingValue += e.amount;
      }
      if (period && onOrAfterCairoYmd(period, last7FromYmd)) {
        if (netLike) last7.net += e.amount;
        else last7.bookingValue += e.amount;
      }
    } else if (e.slice === "cancellation_fee") {
      captured.net += e.amount;
      hasSnapshottedCaptured = true;
      if (period && cairoMonthKey(new Date(period)) === mtdMonth) mtd.net += e.amount;
      if (period && onOrAfterCairoYmd(period, last7FromYmd)) last7.net += e.amount;
    } else if (e.slice === "upcoming") {
      if (netLike) {
        upcoming.net += e.amount;
        hasSnapshottedUpcoming = true;
      } else {
        upcoming.bookingValue += e.amount;
        hasUnsnapshottedUpcoming = true;
      }
    }
  }

  return {
    captured,
    mtd,
    last7,
    upcoming,
    completedCount,
    hasSnapshottedCaptured,
    hasUnsnapshottedCaptured,
    hasSnapshottedUpcoming,
    hasUnsnapshottedUpcoming,
  };
}

export function parseProviderEarningsSummary(raw: unknown): ProviderEarningsTotals {
  const s = (raw ?? {}) as Record<string, unknown>;
  const bucket = (key: string): EarningsBucket => {
    const b = (s[key] ?? {}) as Record<string, unknown>;
    return { net: Number(b.net ?? 0), bookingValue: Number(b.bookingValue ?? 0) };
  };
  return {
    captured: bucket("captured"),
    mtd: bucket("mtd"),
    last7: bucket("last7"),
    upcoming: bucket("upcoming"),
    completedCount: Number(s.completedCount ?? 0),
    hasSnapshottedCaptured: Boolean(s.hasSnapshottedCaptured),
    hasUnsnapshottedCaptured: Boolean(s.hasUnsnapshottedCaptured),
    hasSnapshottedUpcoming: Boolean(s.hasSnapshottedUpcoming),
    hasUnsnapshottedUpcoming: Boolean(s.hasUnsnapshottedUpcoming),
  };
}
