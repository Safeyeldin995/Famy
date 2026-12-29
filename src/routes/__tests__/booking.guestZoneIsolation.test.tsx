import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildBookingRequest } from "@/lib/booking/bookingRequest";
import { checkoutAddressReady } from "@/lib/booking/checkoutGates";

/** Guest browsing area must not reach booking (issue 1050, point 2). */
describe("booking never uses guest browsing zone", () => {
  it("does not read guest zone storage in booking pages", () => {
    const roots = [resolve("src/routes"), resolve("src/pages")];
    const sources = roots.flatMap((root) =>
      readdirSync(root)
        .filter((name) => name.includes("book"))
        .map((name) => readFileSync(resolve(root, name), "utf8")),
    );
    expect(sources.length).toBeGreaterThan(0);
    for (const src of sources) {
      expect(src).not.toContain("useGuestZoneId");
      expect(src).not.toMatch(/\bguestZoneId\b/);
    }
  });

  it("keeps checkout blocked without an address and never puts guest zone in the booking payload", () => {
    const bookable = { isError: false, isFetching: false, isLoading: false, isSuccess: true, data: new Map([["svc1", true]]) };
    expect(
      checkoutAddressReady({
        addressId: null,
        hasPinnedAddress: false,
        bookable,
        serviceId: "svc1",
      }),
    ).toBe(false);
    const payload = buildBookingRequest({
      providerId: "p1",
      serviceId: "svc1",
      addressId: "addr-1",
      forWhom: "myself",
      start: new Date("2026-12-30T10:00:00.000Z"),
      end: new Date("2026-12-30T12:00:00.000Z"),
      promoStatus: "none",
      appliedPromoId: null,
      notes: "",
      eitherRequirements: [],
      requirementChoices: {},
      selectedCapability: null,
      supervisionMode: null,
    });
    expect(payload).not.toHaveProperty("guestZoneId");
    expect(JSON.stringify(payload)).not.toContain("guest");
  });
});