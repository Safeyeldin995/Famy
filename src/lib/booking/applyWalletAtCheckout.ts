import type { SupabaseClient } from "@supabase/supabase-js";

export type WalletCheckoutApplyResult = {
  paid_via_wallet_only?: boolean;
  card_amount?: number;
  wallet_spent?: number;
};

/** Applies wallet balance to a pending payment; captures when the wallet covers the total. */
export async function applyWalletAtCheckout(
  supabase: SupabaseClient,
  paymentId: string,
): Promise<WalletCheckoutApplyResult> {
  const { data, error } = await supabase.rpc("customer_apply_wallet_at_checkout", {
    p_payment_id: paymentId,
  });
  if (error) throw error;
  return (data ?? {}) as WalletCheckoutApplyResult;
}

export function walletCheckoutCaptured(result: WalletCheckoutApplyResult | null | undefined): boolean {
  if (!result) return false;
  if (result.paid_via_wallet_only === true) return true;
  return result.card_amount != null && Number(result.card_amount) <= 0.01;
}