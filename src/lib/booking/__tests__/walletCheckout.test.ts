import { describe, expect, it } from "vitest";
import {
  appliedWalletCheckout,
  resolveWalletOnlyPaymentMethod,
  walletCheckoutSplit,
  walletSplitView,
} from "@/lib/booking/walletCheckout";

describe("walletCheckoutSplit", () => {
  it("splits total between wallet and card", () => {
    expect(walletCheckoutSplit(300, 120)).toEqual({
      walletPart: 120,
      cardPart: 180,
      walletOnly: false,
    });
    expect(walletCheckoutSplit(150, 400)).toEqual({
      walletPart: 150,
      cardPart: 0,
      walletOnly: true,
    });
    expect(walletCheckoutSplit(200, 0)).toEqual({
      walletPart: 0,
      cardPart: 200,
      walletOnly: false,
    });
  });
});

describe("walletSplitView", () => {
  const ready = {
    eligible: true,
    total: 200,
    available: 100,
    balanceFetching: false,
    balanceOk: true,
  };

  it("hides split while balance is loading or failed", () => {
    expect(walletSplitView({ ...ready, balanceFetching: true })).toEqual({ kind: "checking" });
    expect(walletSplitView({ ...ready, balanceOk: false })).toEqual({ kind: "checking" });
  });

  it("shows split when wallet applies", () => {
    expect(walletSplitView(ready)).toEqual({
      kind: "split",
      walletPart: 100,
      cardPart: 100,
      walletOnly: false,
    });
  });
});

describe("resolveWalletOnlyPaymentMethod", () => {
  it("prefers default online", () => {
    const methods = [
      { id: "cash", method_type: "cash", is_default: false },
      { id: "card", method_type: "online", is_default: true },
    ];
    expect(resolveWalletOnlyPaymentMethod(methods)?.id).toBe("card");
  });
});
describe("appliedWalletCheckout", () => {
  const meta = { wallet_checkout: { applied: true }, wallet_applied: 30 };
  it("shows the remaining card amount once the wallet is already debited", () => {
    expect(appliedWalletCheckout({ status: "pending", amount: 70, metadata: meta })).toEqual({
      cardDue: 70,
      walletPart: 30,
    });
  });
  it("is null before the wallet is applied or when not pending", () => {
    expect(appliedWalletCheckout({ status: "pending", amount: 100, metadata: {} })).toBeNull();
    expect(appliedWalletCheckout({ status: "captured", amount: 70, metadata: meta })).toBeNull();
    expect(appliedWalletCheckout(null)).toBeNull();
  });
});
