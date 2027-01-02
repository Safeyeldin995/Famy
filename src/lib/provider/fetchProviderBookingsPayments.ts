import type { SupabaseClient } from "@supabase/supabase-js";

/** Redacted fields from `provider_booking_payment` / `provider_bookings_payment`. */
export type ProviderBookingPaymentSnapshot = {
  status?: string | null;
  payment_method_type?: string | null;
  reviewed_at?: string | null;
  receipt_rejected_at?: string | null;
};

type RpcPaymentRow = {
  booking_id: string;
  payment: ProviderBookingPaymentSnapshot | null;
};

export type ProviderBookingPaymentFields = {
  provider_payment: ProviderBookingPaymentSnapshot | null;
  /** False while payment RPC is unresolved; UI must not show payment hints when false. */
  provider_payments_loaded: boolean;
};

export async function fetchProviderBookingsPaymentMap(
  supabase: SupabaseClient,
  bookingIds: string[],
): Promise<{ loaded: boolean; byBookingId: Map<string, ProviderBookingPaymentSnapshot | null> }> {
  const byBookingId = new Map<string, ProviderBookingPaymentSnapshot | null>();
  if (bookingIds.length === 0) {
    return { loaded: true, byBookingId };
  }
  const { data, error } = await (
    supabase.rpc as (name: string, args: object) => ReturnType<SupabaseClient["rpc"]>
  )("provider_bookings_payment", { p_booking_ids: bookingIds });
  if (error) {
    return { loaded: false, byBookingId };
  }
  for (const row of (data ?? []) as RpcPaymentRow[]) {
    byBookingId.set(row.booking_id, row.payment ?? null);
  }
  for (const id of bookingIds) {
    if (!byBookingId.has(id)) byBookingId.set(id, null);
  }
  return { loaded: true, byBookingId };
}

export function attachProviderBookingPayments<T extends { id: string }>(
  rows: T[],
  loaded: boolean,
  byBookingId: Map<string, ProviderBookingPaymentSnapshot | null>,
): Array<T & ProviderBookingPaymentFields> {
  return rows.map((row) => ({
    ...row,
    provider_payment: loaded ? (byBookingId.get(row.id) ?? null) : null,
    provider_payments_loaded: loaded,
  }));
}
