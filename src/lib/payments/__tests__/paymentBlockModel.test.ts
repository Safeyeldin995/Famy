import { describe, expect, it } from "vitest";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import {
  PAYMENT_STATUSES,
  checkoutButtonKey,
  checkoutWalletSplit,
  completedPaymentKey,
  paidMethodLabel,
  paymentStatusKey,
  paymentStatusText,
  walletSplitLine,
} from "@/lib/payments/paymentBlockModel";

const t = (key: string, opts?: Record<string, unknown>) =>
  opts && Object.keys(opts).length ? `${key}|${JSON.stringify(opts)}` : key;

function lookup(dict: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict);
}

const splitBase = {
  canPay: true,
  methodType: "online",
  paymentStatus: "pending",
  metadata: null,
  total: 500,
  available: 200,
  balanceFetching: false,
  balanceOk: true,
};

describe("D5 paymentStatusKey", () => {
  it("maps every payment status to a key that exists in ar and en", () => {
    for (const s of PAYMENT_STATUSES) {
      const key = paymentStatusKey(s);
      expect(key).toBe(`money.paymentStatus.${s}`);
      expect(typeof lookup(ar, key)).toBe("string");
      expect(typeof lookup(en, key)).toBe("string");
    }
  });
  it("never returns a raw key for an unknown, empty or odd-case status", () => {
    expect(paymentStatusKey("completed")).toBe("money.unknown");
    expect(paymentStatusKey(undefined)).toBe("money.unknown");
    expect(paymentStatusKey("")).toBe("money.unknown");
    expect(paymentStatusKey(" CAPTURED ")).toBe("money.paymentStatus.captured");
    expect(typeof lookup(ar, "money.unknown")).toBe("string");
    expect(paymentStatusText("weird", t)).toBe("money.unknown");
  });
});

describe("D5 completedPaymentKey", () => {
  it("only speaks on a completed booking", () => {
    expect(completedPaymentKey("confirmed", { status: "captured" })).toBeNull();
    expect(completedPaymentKey("completed", { status: "captured" })).toBe("payment.confirmed");
    expect(completedPaymentKey("completed", { status: "pending_review" })).toBe("payment.awaitingReview");
    expect(completedPaymentKey("completed", { status: "pending", payment_method_type: "cash" })).toBe(
      "payment.completedCashDue",
    );
    expect(completedPaymentKey("completed", { status: "pending", payment_method_type: "online" })).toBe(
      "payment.completedAwaiting",
    );
    expect(completedPaymentKey("completed", { status: "refunded" })).toBeNull();
    expect(completedPaymentKey("completed", null)).toBeNull();
  });
});

describe("D4 paidMethodLabel", () => {
  it("keeps the method name when the wallet paid nothing", () => {
    expect(paidMethodLabel("InstaPay", null, t)).toBe("InstaPay");
    expect(paidMethodLabel("InstaPay", { wallet_checkout: { applied: false } }, t)).toBe("InstaPay");
  });
  it("says wallet when the wallet paid it all", () => {
    const meta = { wallet_checkout: { applied: true, wallet_spent: 300, card_amount: 0, paid_via_wallet_only: true } };
    expect(paidMethodLabel("Card", meta, t)).toBe("payment.walletMethod");
    expect(paidMethodLabel("Card", meta, t, "ar")).toBe('payment.walletMethod|{"lng":"ar"}');
  });
  it("says wallet + method when the wallet paid part", () => {
    const meta = { wallet_checkout: { applied: true, wallet_spent: 100, card_amount: 400 } };
    expect(paidMethodLabel("Card", meta, t)).toBe('payment.walletPlusMethod|{"method":"Card"}');
  });
});

describe("D3 checkoutWalletSplit", () => {
  it("shows wallet + card before an online checkout", () => {
    const v = checkoutWalletSplit(splitBase);
    expect(v).toEqual({ kind: "split", walletPart: 200, cardPart: 300, walletOnly: false });
    expect(walletSplitLine(v, String)).toEqual({
      key: "payment.walletWillCover",
      params: { wallet: "200", card: "300" },
    });
    expect(checkoutButtonKey(v, "card.key")).toBe("card.key");
  });
  it("wallet only when the balance covers the total", () => {
    const v = checkoutWalletSplit({ ...splitBase, available: 900 });
    expect(v).toEqual({ kind: "split", walletPart: 500, cardPart: 0, walletOnly: true });
    expect(walletSplitLine(v, String)?.key).toBe("payment.walletCoversAll");
    expect(checkoutButtonKey(v, "card.key")).toBe("payment.payWithWallet");
  });
  it("says nothing when the payment cannot be paid now, is not online, is not pending, or the wallet is already applied", () => {
    expect(checkoutWalletSplit({ ...splitBase, canPay: false }).kind).toBe("none");
    expect(checkoutWalletSplit({ ...splitBase, methodType: "cash" }).kind).toBe("none");
    expect(checkoutWalletSplit({ ...splitBase, paymentStatus: "captured" }).kind).toBe("none");
    expect(
      checkoutWalletSplit({ ...splitBase, metadata: { wallet_checkout: { applied: true } } }).kind,
    ).toBe("none");
    expect(checkoutWalletSplit({ ...splitBase, available: 0 }).kind).toBe("none");
    expect(walletSplitLine({ kind: "none" }, String)).toBeNull();
  });
  it("says it is checking while the balance loads or failed", () => {
    const v = checkoutWalletSplit({ ...splitBase, balanceFetching: true });
    expect(v.kind).toBe("checking");
    expect(walletSplitLine(v, String)?.key).toBe("payment.walletChecking");
    expect(checkoutWalletSplit({ ...splitBase, balanceOk: false }).kind).toBe("checking");
  });
});
