import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import {
  ensureProviderBookingSettings,
  providerBookingSettingsQueryKey,
} from "../providerBookingSettingsQuery";

describe("providerBookingSettingsQueryKey", () => {
  it("matches useProviderBookingSettings keys", () => {
    expect(providerBookingSettingsQueryKey("p1", { serviceId: "s", addressId: "a" })).toEqual([
      "provider-booking-settings",
      "p1",
      "s",
      "a",
    ]);
    expect(
      providerBookingSettingsQueryKey("p1", {
        serviceId: "s",
        addressId: "a",
        serviceMode: "online",
      }),
    ).toEqual(["provider-booking-settings", "p1", "s", "a", "online"]);
  });
});

describe("ensureProviderBookingSettings", () => {
  it("dedupes parallel slot lookups to one settings fetch", async () => {
    const fetch = vi.fn(async () => ({
      vacation_mode: false,
      min_notice_hours: 2,
      max_advance_days: 14,
      buffer_minutes: 0,
    }));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const opts = { serviceId: "babysitting", addressId: "home" };
    await Promise.all(
      Array.from({ length: 14 }, () =>
        ensureProviderBookingSettings(queryClient, "provider-1", opts, fetch),
      ),
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    queryClient.clear();
  });
});
