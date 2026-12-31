export type ProviderEarningsSliceKind =
  | "earned"
  | "upcoming"
  | "excluded"
  | "cancellation_fee"
  | "under_review";

export type ProviderEarningsSlice = {
  slice: ProviderEarningsSliceKind;
  amount: number;
  amount_kind: "net" | "booking_value";
  period_at?: string | null;
  ledger_amount?: number | null;
};

export type ProviderEarningsDisplayRow = {
  earnings?: ProviderEarningsSlice | null;
  price_provider_net?: number | null;
  price_subtotal?: number | null;
  price_extras_total?: number | null;
  price_travel_fee?: number | null;
};

export function parseProviderEarningsSlice(raw: unknown): ProviderEarningsSlice | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const slice = o.slice;
  if (
    slice !== "earned" &&
    slice !== "upcoming" &&
    slice !== "excluded" &&
    slice !== "cancellation_fee" &&
    slice !== "under_review"
  ) {
    return null;
  }
  return {
    slice,
    amount: Number(o.amount ?? 0),
    amount_kind: o.amount_kind === "booking_value" ? "booking_value" : "net",
    period_at: (o.period_at as string | null | undefined) ?? null,
    ledger_amount: o.ledger_amount == null ? null : Number(o.ledger_amount),
  };
}

export function earningsRowAmount(row: ProviderEarningsDisplayRow): number {
  const e = row.earnings;
  if (e) return e.amount;
  if (row.price_provider_net == null) {
    return (
      Number(row.price_subtotal ?? 0) +
      Number(row.price_extras_total ?? 0) +
      Number(row.price_travel_fee ?? 0)
    );
  }
  return 0;
}

export function earningsRowIsUnsnapshottedCompleted(
  row: ProviderEarningsDisplayRow & { status?: string | null },
): boolean {
  return row.status === "completed" && row.price_provider_net == null;
}

export function earningsRowLabelKey(
  row: ProviderEarningsDisplayRow,
):
  | "pro.earnings.yourNet"
  | "pro.earnings.bookingValue"
  | "pro.earnings.cancellationFee"
  | "pro.earnings.underReview"
  | "pro.earnings.commissionUnrecorded"
  | null {
  const e = row.earnings;
  if (!e || e.amount <= 0.005) return null;
  if (e.slice === "cancellation_fee") return "pro.earnings.cancellationFee";
  if (e.slice === "under_review") return "pro.earnings.underReview";
  if (e.slice === "upcoming" || e.slice === "earned") {
    return e.amount_kind === "booking_value" ? "pro.earnings.bookingValue" : "pro.earnings.yourNet";
  }
  return null;
}

export function earningsRowLabelKeyForBooking(
  row: ProviderEarningsDisplayRow & { status?: string | null },
): ReturnType<typeof earningsRowLabelKey> {
  if (earningsRowIsUnsnapshottedCompleted(row)) return "pro.earnings.commissionUnrecorded";
  return earningsRowLabelKey(row);
}