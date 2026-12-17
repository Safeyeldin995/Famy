import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type CustomerWalletBalances = {
  ledger_balance: number;
  held_amount: number;
  available_amount: number;
};

export function useCustomerWalletBalances(options?: { enabled?: boolean }) {
  return useQuery({
    enabled: options?.enabled ?? true,
    queryKey: ["customer-wallet-balances"],
    queryFn: async (): Promise<CustomerWalletBalances> => {
      const { data, error } = await (supabase.rpc as any)("customer_wallet_balances");
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return {
        ledger_balance: Number((row as CustomerWalletBalances)?.ledger_balance ?? 0),
        held_amount: Number((row as CustomerWalletBalances)?.held_amount ?? 0),
        available_amount: Number((row as CustomerWalletBalances)?.available_amount ?? 0),
      };
    },
  });
}