import type { QueryClient } from "@tanstack/react-query";

export type ProviderBookingSettingsOpts = {
  serviceId?: string | null;
  addressId?: string | null;
  serviceMode?: "in_person" | "online";
};

/** React Query key shared by useProviderBookingSettings and useAvailableSlots. */
export function providerBookingSettingsQueryKey(
  providerId: string,
  opts?: ProviderBookingSettingsOpts,
) {
  return [
    "provider-booking-settings",
    providerId,
    opts?.serviceId ?? null,
    opts?.addressId ?? null,
    ...(opts?.serviceMode ? [opts.serviceMode] : []),
  ] as const;
}

/**
 * One cached settings read for all parallel slot lookups on a screen. Without this,
 * each day pill fires its own marketplace_provider_booking_settings RPC and can trip
 * the shared read deadline under load.
 */
export async function ensureProviderBookingSettings<T>(
  queryClient: QueryClient,
  providerId: string,
  opts: ProviderBookingSettingsOpts | undefined,
  fetch: (providerId: string, opts?: ProviderBookingSettingsOpts) => Promise<T>,
): Promise<T> {
  return queryClient.fetchQuery({
    queryKey: providerBookingSettingsQueryKey(providerId, opts),
    queryFn: () => fetch(providerId, opts),
  });
}
