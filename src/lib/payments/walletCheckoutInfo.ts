/**
 * What the wallet paid on a booking payment, read from the payment row's
 * metadata.wallet_checkout (written by the checkout wallet RPC). Display only.
 */
export type WalletCheckoutInfo = { walletSpent: number; cardAmount: number; walletOnly: boolean };

export function walletCheckoutInfo(metadata: unknown): WalletCheckoutInfo | null {
  if (!metadata || typeof metadata !== "object") return null;
  const wc = (metadata as Record<string, unknown>).wallet_checkout;
  if (!wc || typeof wc !== "object") return null;
  const row = wc as Record<string, unknown>;
  if (row.applied !== true) return null;
  const walletSpent = Number(row.wallet_spent ?? 0);
  if (!Number.isFinite(walletSpent) || walletSpent <= 0) return null;
  const cardAmount = Number(row.card_amount ?? 0);
  const walletOnly =
    row.paid_via_wallet_only === true || !Number.isFinite(cardAmount) || cardAmount <= 0.01;
  return { walletSpent, cardAmount: walletOnly ? 0 : cardAmount, walletOnly };
}
