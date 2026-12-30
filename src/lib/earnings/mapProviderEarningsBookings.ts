import type { ProviderEarningsBooking, ProviderEarningsPayment } from "./aggregateProviderEarnings";

export type ProviderEarningsBookingRpc = {
  id: string;
  price_subtotal?: number | null;
  price_extras_total?: number | null;
  price_travel_fee?: number | null;
  price_provider_net?: number | null;
  price_commission_percent?: number | null;
  price_commission_amount?: number | null;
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

function mapPayment(p: ProviderEarningsPaymentRpc | null | undefined): ProviderEarningsPayment[] {
  if (!p?.status) return [];
  return [
    {
      status: p.status,
      amount: p.net_captured ?? p.amount,
      captured_at: p.captured_at,
    },
  ];
}

/** Maps `provider_earnings_bookings` RPC rows into the shape `aggregateProviderEarnings` expects. */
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
    start_at: row.start_at,
    status: row.status,
    payments: mapPayment(row.payment),
  }));
}

export async function fetchProviderEarningsBookings(
  rpc: (
    fn: string,
    args: { p_provider_id: string },
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  providerId: string,
): Promise<ProviderEarningsBooking[]> {
  const { data, error } = await rpc("provider_earnings_bookings", { p_provider_id: providerId });
  if (error) throw error;
  const rows = (
    Array.isArray(data) ? data : data == null ? [] : [data]
  ) as ProviderEarningsBookingRpc[];
  return mapProviderEarningsBookings(rows);
}
