/**
 * Checkout wallet split: the server (customer_apply_wallet_at_checkout) spends
 * available balance first; the UI shows the same maths before the customer confirms.
 */
export function walletCheckoutSplit(
  total: number | null | undefined,
  available: number | null | undefined,
): { walletPart: number; cardPart: number; walletOnly: boolean } {
  const t = Number.isFinite(Number(total)) ? Math.max(0, Number(total)) : 0;
  const a = Number.isFinite(Number(available)) ? Math.max(0, Number(available)) : 0;
  const walletPart = Math.round(Math.min(a, t) * 100) / 100;
  const cardPart = Math.round(Math.max(0, t - walletPart) * 100) / 100;
  return { walletPart, cardPart, walletOnly: t > 0 && cardPart <= 0.01 };
}

export type WalletSplitView =
  | { kind: "none" }
  | { kind: "checking" }
  | { kind: "split"; walletPart: number; cardPart: number; walletOnly: boolean };

export function walletSplitView(input: {
  eligible: boolean;
  total: number | null | undefined;
  available: number | null | undefined;
  balanceFetching: boolean;
  balanceOk: boolean;
}): WalletSplitView {
  if (!input.eligible) return { kind: "none" };
  if (input.balanceFetching || !input.balanceOk) return { kind: "checking" };
  const split = walletCheckoutSplit(input.total, input.available);
  if (split.walletPart <= 0) return { kind: "none" };
  return { kind: "split", ...split };
}

/** Default online method used when the wallet covers the full checkout total. */
export function resolveWalletOnlyPaymentMethod<
  T extends { id: string; method_type: string; is_default?: boolean | null },
>(methods: T[] | undefined | null): T | null {
  if (!methods?.length) return null;
  return (
    methods.find((m) => m.is_default && m.method_type === "online") ??
    methods.find((m) => m.method_type === "online") ??
    methods.find((m) => m.is_default) ??
    methods[0] ??
    null
  );
}