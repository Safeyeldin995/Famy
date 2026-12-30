/**
 * Provider wallet (Uber-style): one running balance, the bookings that moved it,
 * and the money actually transferred between Famy and the provider.
 *
 * Pure helpers shared by the admin panel, the provider website and the mobile app.
 * Ledger sign: credit = Famy owes the provider more; debit = the provider owes Famy more.
 */

export type WalletLedgerRow = {
  id: string;
  kind: string;
  direction: string;
  amount: number | string;
  payment_method?: string | null;
  booking_id?: string | null;
  /** Transfer reference (InstaPay / bank). The ledger `note` is admin-only and never read here. */
  reference?: string | null;
  created_at: string;
};

/**
 * Ledger columns the client reads. `authenticated` has a column grant on
 * `provider_ledger_entries`, and `note` is not in it (it can hold the admin's note), so
 * asking for it makes PostgREST refuse the whole request. Web and mobile share this list.
 */
export const PROVIDER_LEDGER_SELECT =
  "id, kind, direction, amount, payment_method, booking_id, reference, created_at";

export type WalletBooking = {
  id: string;
  price_total?: number | string | null;
  price_provider_net?: number | string | null;
  price_commission_amount?: number | string | null;
  price_platform_fee?: number | string | null;
  price_vat?: number | string | null;
  start_at?: string | null;
};

export type WalletPlatformDue = {
  commission: number | null;
  serviceFee: number | null;
  vat: number | null;
  famySubsidy: number | null;
  total: number;
  showBreakdown: boolean;
};

export type WalletBookingRow = {
  bookingId: string;
  at: string;
  /**
   * How the customer paid ("fee": a cancellation fee the customer paid the provider;
   * "carried": an earlier fee the provider collected in cash for another provider).
   */
  method: "cash" | "online" | "fee" | "carried";
  /** What the customer paid, when known. */
  price: number | null;
  /** Famy's commission line (snapshotted amount), when known. */
  commission: number | null;
  /** Cash: commission + fee + VAT reconciled to the ledger debit; online: null. */
  platformDue: WalletPlatformDue | null;
  /** The provider's share, when known. */
  providerNet: number | null;
  /** Signed effect on the balance (+ Famy owes more, - provider owes more). */
  effect: number;
};

export type WalletTransferRow = {
  id: string;
  at: string;
  kind: "received" | "sent" | "adjustment";
  /** Signed effect on the balance. */
  effect: number;
  reference: string | null;
};

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

function cashPlatformDue(b: WalletBooking, ledgerAmount: number): WalletPlatformDue {
  const total = round2(Math.abs(ledgerAmount));
  const commission = b.price_commission_amount == null ? null : num(b.price_commission_amount);
  const serviceFee = b.price_platform_fee == null ? null : num(b.price_platform_fee);
  const vat = b.price_vat == null ? null : num(b.price_vat);
  const parts = round2((commission ?? 0) + (serviceFee ?? 0) + (vat ?? 0));
  if (Math.abs(parts - total) < 0.01) {
    return { commission, serviceFee, vat, famySubsidy: null, total, showBreakdown: true };
  }
  if (parts > total + 0.005) {
    return {
      commission,
      serviceFee,
      vat,
      famySubsidy: round2(parts - total),
      total,
      showBreakdown: true,
    };
  }
  return {
    commission: null,
    serviceFee: null,
    vat: null,
    famySubsidy: null,
    total,
    showBreakdown: false,
  };
}

export function signedAmount(row: Pick<WalletLedgerRow, "direction" | "amount">) {
  const a = Math.abs(num(row.amount));
  return row.direction === "credit" ? a : -a;
}

/** Balance from ledger rows (same rule as the server's provider_balance.net). */
export function walletBalance(rows: Pick<WalletLedgerRow, "direction" | "amount">[]) {
  return rows.reduce((sum, r) => sum + signedAmount(r), 0);
}

export function walletBookingRows(
  ledger: WalletLedgerRow[],
  bookings: Map<string, WalletBooking> | Record<string, WalletBooking>,
): WalletBookingRow[] {
  const get = (id: string) =>
    bookings instanceof Map ? bookings.get(id) : (bookings as Record<string, WalletBooking>)[id];
  const rows: WalletBookingRow[] = [];
  for (const e of ledger) {
    if (!e.booking_id) continue;
    if (e.kind === "cancellation_fee_provider_share" || e.kind === "carried_fee_collected") {
      const b = get(e.booking_id);
      rows.push({
        bookingId: e.booking_id,
        at: b?.start_at ?? e.created_at,
        method: e.kind === "carried_fee_collected" ? "carried" : "fee",
        price: null,
        commission: null,
        platformDue: null,
        providerNet: e.kind === "carried_fee_collected" ? null : Math.abs(num(e.amount)),
        effect: signedAmount(e),
      });
      continue;
    }
    if (e.kind !== "cash_collected_platform_share" && e.kind !== "online_provider_share") continue;
    const b = get(e.booking_id);
    const price = b?.price_total == null ? null : num(b.price_total);
    const providerNet = b?.price_provider_net == null ? null : num(b.price_provider_net);
    const isCash = e.kind === "cash_collected_platform_share";
    const ledgerAbs = Math.abs(num(e.amount));
    const platformDue = isCash
      ? b
        ? cashPlatformDue(b, ledgerAbs)
        : {
            commission: null,
            serviceFee: null,
            vat: null,
            famySubsidy: null,
            total: round2(ledgerAbs),
            showBreakdown: false,
          }
      : null;
    const snapCommission =
      b?.price_commission_amount == null ? null : num(b.price_commission_amount);
    const commission = isCash
      ? platformDue?.showBreakdown
        ? platformDue.commission
        : null
      : snapCommission;
    rows.push({
      bookingId: e.booking_id,
      at: b?.start_at ?? e.created_at,
      method: isCash ? "cash" : "online",
      price,
      commission,
      platformDue,
      providerNet:
        providerNet ?? (e.kind === "online_provider_share" ? Math.abs(num(e.amount)) : null),
      effect: signedAmount(e),
    });
  }
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function walletTransferRows(ledger: WalletLedgerRow[]): WalletTransferRow[] {
  const rows: WalletTransferRow[] = [];
  for (const e of ledger) {
    const kind =
      e.kind === "debt_payment_received"
        ? "received"
        : e.kind === "payout_sent"
          ? "sent"
          : e.kind === "adjustment"
            ? "adjustment"
            : null;
    if (!kind) continue;
    rows.push({
      id: e.id,
      at: e.created_at,
      kind,
      effect: signedAmount(e),
      reference: e.reference?.trim() || null,
    });
  }
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export type WalletState = "providerOwes" | "famyOwes" | "even";

export function walletState(net: number): WalletState {
  if (Math.abs(net) < 0.005) return "even";
  return net > 0 ? "famyOwes" : "providerOwes";
}
