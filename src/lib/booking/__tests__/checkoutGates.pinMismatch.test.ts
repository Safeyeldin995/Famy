import { describe, expect, it } from "vitest";
import { checkoutAddressOutsideArea, checkoutAddressPinMismatch } from "../checkoutGates";

const covered = {
  isError: false,
  isFetching: false,
  isLoading: false,
  isSuccess: true,
  data: new Map([["svc-1", {}]]),
};
const uncovered = { ...covered, data: new Map() };

describe("checkoutAddressPinMismatch (#1098)", () => {
  it("is true when the saved address pin does not match its area, before blaming empty search", () => {
    expect(
      checkoutAddressPinMismatch({
        addressId: "addr-a",
        hasPinnedAddress: true,
        addressPinMismatch: true,
        bookable: uncovered,
        serviceId: "svc-1",
      }),
    ).toBe(true);
    expect(
      checkoutAddressOutsideArea({
        addressId: "addr-a",
        hasPinnedAddress: true,
        bookable: uncovered,
        serviceId: "svc-1",
      }),
    ).toBe(true);
    expect(
      checkoutAddressPinMismatch({
        addressId: "addr-a",
        hasPinnedAddress: true,
        addressPinMismatch: false,
        bookable: uncovered,
        serviceId: "svc-1",
      }),
    ).toBe(false);
  });
});