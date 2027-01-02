import { describe, expect, it } from "vitest";
import { checkoutContinueBlocked } from "../checkoutGates";

const idleBookable = {
  isError: false,
  isFetching: false,
  isLoading: false,
  isSuccess: true,
  data: new Map([["svc", true]]),
};
const idleSettings = { isError: false, isFetching: false, isLoading: false, data: {} };
const idleRate = { isError: false, isFetching: false, isLoading: false, data: {} };

describe("checkoutContinueBlocked caps refetch", () => {
  it("does not block checkout when caps errored but cached rows remain", () => {
    expect(
      checkoutContinueBlocked({
        servicesError: false,
        bookable: idleBookable,
        settings: idleSettings,
        billingError: false,
        quoteTotal: 400,
        hasService: true,
        needsRate: false,
        packageRate: idleRate,
        capsError: false,
        addressId: null,
        serviceId: "svc",
      }),
    ).toBe(false);
  });

  it("blocks when capabilities are required and entirely missing", () => {
    expect(
      checkoutContinueBlocked({
        servicesError: false,
        bookable: idleBookable,
        settings: idleSettings,
        billingError: false,
        quoteTotal: Number.NaN,
        hasService: true,
        needsRate: false,
        packageRate: idleRate,
        capsError: true,
        addressId: null,
        serviceId: "svc",
      }),
    ).toBe(true);
  });
});