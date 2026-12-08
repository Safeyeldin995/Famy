import { describe, expect, it } from "vitest";
import { readPaymobWalletCapabilities } from "../paymobConfig.server";

describe("readPaymobWalletCapabilities", () => {
  it("returns false when integration IDs are unset", () => {
    expect(readPaymobWalletCapabilities({})).toEqual({ applePay: false, googlePay: false });
  });

  it("reflects configured wallet integration IDs", () => {
    expect(
      readPaymobWalletCapabilities({
        PAYMOB_APPLE_PAY_INTEGRATION_ID: "123",
        PAYMOB_GOOGLE_PAY_INTEGRATION_ID: "456",
      }),
    ).toEqual({ applePay: true, googlePay: true });
  });
});