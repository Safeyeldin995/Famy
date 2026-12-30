import {
  aggregateProviderEarnings,
  parseProviderEarningsSummary,
  type ProviderEarningsBooking,
  type ProviderEarningsTotals,
} from "./aggregateProviderEarnings";

export type ProviderEarningsBookingRpc = {
  id: string;
  price_subtotal?: number | null;
  price_extras_total?: number | null;
  price_travel_fee?: number | null;
  price_provider_net?: number | null;
  price_commission_percent?: number | null;
  price_commission_amount?: number | null;
  provider_ledger_debits?: number | null;
  start_at: string;
  status: string;
  payment?: ProviderEarningsPaymentRpc | null;
};

export type ProviderEarningsPaymentRpc = {
  status: string;
  amount?: number | null;
  captured_at?: string | null;
  net_captured?: number | null;
};

export type ProviderEarningsPageRpc = {
  bookings?: ProviderEarningsBookingRpc[] | null;
  booking_count?: number | null;
  truncated?: boolean | null;
  summary?: unknown;
};

function mapPayment(p: ProviderEarningsPaymentRpc | null | undefined) {
  if (!p?.status) return [];
  return [
    {
      status: p.status,
      amount: p.net_captured ?? p.amount,
      captured_at: p.captured_at,
    },
  ];
}

export function mapProviderEarningsBookings(
  rows: ProviderEarningsBookingRpc[] | null | undefined,
): ProviderEarningsBooking[] {
  return (rows ?? []).map((row) => ({
    id: row.id,
    price_subtotal: row.price_subtotal,
    price_extras_total: row.price_extras_total,
    price_travel_fee: row.price_travel_fee,
    price_provider_net: row.price_provider_net,
    price_commission_percent: row.price_commission_percent,
    price_commission_amount: row.price_commission_amount,
    provider_ledger_debits: row.provider_ledger_debits,
    start_at: row.start_at,
    status: row.status,
    payments: mapPayment(row.payment),
  }));
}

function parsePagePayload(data: unknown): ProviderEarningsPageRpc {
  if (data && typeof data === "object" && !Array.isArray(data) && "bookings" in data) {
    return data as ProviderEarningsPageRpc;
  }
  return { bookings: Array.isArray(data) ? data : [] };
}

export async function fetchProviderEarningsPage(
  rpc: (
    fn: string,
    args: { p_provider_id: string },
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  providerId: string,
): Promise<ProviderEarningsTotals> {
  const { data, error } = await rpc("provider_earnings_bookings", { p_provider_id: providerId });
  if (error) throw error;
  const page = parsePagePayload(data);
  const bookings = mapProviderEarningsBookings(page.bookings);
  const fromRows = aggregateProviderEarnings(bookings);
  const fromServer = parseProviderEarningsSummary(page.summary);
  const truncated = Boolean(page.truncated);
  const bookingCount = Number(page.booking_count ?? bookings.length);
  const totals = truncated ? fromServer : fromRows;
  return { ...totals, truncated, bookingCount };
}

/** @deprecated use fetchProviderEarningsPage */
export async function fetchProviderEarningsBookings(
  rpc: (
    fn: string,
    args: { p_provider_id: string },
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  providerId: string,
): Promise<ProviderEarningsBooking[]> {
  const { data, error } = await rpc("provider_earnings_bookings", { p_provider_id: providerId });
  if (error) throw error;
  return mapProviderEarningsBookings(parsePagePayload(data).bookings);
}