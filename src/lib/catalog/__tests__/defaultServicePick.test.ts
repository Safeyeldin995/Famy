import { describe, expect, it } from "vitest";
import { defaultServicePickKey, shouldAutoPickDefaultService } from "../defaultServicePick";

const base = {
  authLoading: false,
  isGuest: true,
  guestZoneId: "z1" as string | null,
  servicesReady: true,
  offeredSettled: true,
  offeredFetching: false,
  serviceId: "",
  autoPick: null,
};

describe("category default service", () => {
  it("waits for a guest's area and its providers", () => {
    expect(shouldAutoPickDefaultService({ ...base, guestZoneId: null })).toBe(false);
    expect(shouldAutoPickDefaultService({ ...base, offeredFetching: true })).toBe(false);
    expect(shouldAutoPickDefaultService({ ...base, authLoading: true })).toBe(false);
    expect(shouldAutoPickDefaultService(base)).toBe(true);
  });

  it("picks again when the area changes, but keeps the visitor's own choice", () => {
    const autoPick = { key: defaultServicePickKey(true, "z1"), id: "s-package" };
    expect(shouldAutoPickDefaultService({ ...base, serviceId: "s-package", autoPick })).toBe(false);
    expect(
      shouldAutoPickDefaultService({
        ...base,
        guestZoneId: "z2",
        serviceId: "s-package",
        autoPick,
      }),
    ).toBe(true);
    expect(
      shouldAutoPickDefaultService({ ...base, guestZoneId: "z2", serviceId: "s-hourly", autoPick }),
    ).toBe(false);
  });

  it("signed-in customers pick once", () => {
    const signedIn = { ...base, isGuest: false, guestZoneId: null };
    expect(shouldAutoPickDefaultService(signedIn)).toBe(true);
    const autoPick = { key: defaultServicePickKey(false, null), id: "s1" };
    expect(shouldAutoPickDefaultService({ ...signedIn, serviceId: "s1", autoPick })).toBe(false);
  });
});
