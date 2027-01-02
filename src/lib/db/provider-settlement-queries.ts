import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { WalletBooking, WalletLedgerRow } from "@/lib/settlement/walletView";
import { supabase } from "@/integrations/supabase/client";
import { PROVIDER_LEDGER_SELECT } from "@/lib/settlement/walletView";

export type ProviderBalance = {
  total_credits: number;
  total_debits: number;
  net: number;
  cash_held_for_platform: number;
};

export type ProviderSettlementRow = {
  id: string;
  provider_id: string;
  period_start: string;
  period_end: string;
  amount: number;
  direction: "famy_pays_provider" | "provider_pays_famy";
  status: string;
  totals_by_method: Record<string, number>;
  payment_reference: string | null;
  created_at: string;
  settled_at: string | null;
};

export type ProviderLedgerRow = {
  id: string;
  kind: string;
  direction: "credit" | "debit";
  amount: number;
  payment_method: string | null;
  booking_id: string | null;
  reference: string | null;
  created_at: string;
};

export function useProviderSettlementBalance(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-settlement-balance", providerId],
    queryFn: async (): Promise<ProviderBalance> => {
      const { data, error } = await supabase.rpc("provider_balance", {
        p_provider_id: providerId!,
      });
      if (error) throw error;
      const row = (Array.isArray(data) ? data[0] : data) as ProviderBalance | undefined;
      return {
        total_credits: Number(row?.total_credits ?? 0),
        total_debits: Number(row?.total_debits ?? 0),
        net: Number(row?.net ?? 0),
        cash_held_for_platform: Number(row?.cash_held_for_platform ?? 0),
      };
    },
  });
}

export function useProviderCashDebtBlocked(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-cash-debt-blocked", providerId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("provider_cash_debt_blocked", {
        p_provider_id: providerId!,
      });
      if (error) throw error;
      return Boolean(data);
    },
  });
}

export function useProviderSettlements(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-settlements", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_settlements")
        .select(
          "id, provider_id, period_start, period_end, amount, direction, status, totals_by_method, payment_reference, created_at, settled_at",
        )
        .eq("provider_id", providerId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ProviderSettlementRow[];
    },
  });
}

export function useProviderLedger(providerId: string | undefined, limit = 50) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-ledger", providerId, limit],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_ledger_entries")
        .select(PROVIDER_LEDGER_SELECT)
        .eq("provider_id", providerId!)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []) as ProviderLedgerRow[];
    },
  });
}

export function useProviderSettlementPeriod() {
  return useQuery({
    queryKey: ["provider-settlement-closed-period"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("provider_settlement_closed_period");
      if (error) throw error;
      const row = (Array.isArray(data) ? data[0] : data) as {
        period_start: string;
        period_end: string;
        next_settlement_at: string;
      };
      return row;
    },
  });
}

export type WeekLedgerPeriodBounds = {
  period_end: string;
  next_settlement_at: string;
};

export function providerWeekLedgerQueryKey(
  providerId: string | undefined,
  period: WeekLedgerPeriodBounds | undefined,
) {
  return ["provider-week-ledger", providerId, period?.period_end, period?.next_settlement_at] as const;
}

export function weekLedgerUpperBound(period: WeekLedgerPeriodBounds, now: Date = new Date()): string {
  const nextMs = new Date(period.next_settlement_at).getTime();
  return now.getTime() < nextMs ? now.toISOString() : period.next_settlement_at;
}

export function useProviderWeekLedgerTotals(
  providerId: string | undefined,
  period: WeekLedgerPeriodBounds | undefined,
) {
  return useQuery({
    enabled: !!providerId && !!period?.period_end && !!period?.next_settlement_at,
    queryKey: providerWeekLedgerQueryKey(providerId, period),
    queryFn: async () => {
      const to = weekLedgerUpperBound(period!);
      const { data, error } = await supabase
        .from("provider_ledger_entries")
        .select("kind, amount")
        .eq("provider_id", providerId!)
        .gte("created_at", period!.period_end)
        .lte("created_at", to);
      if (error) throw error;
      let cash = 0;
      let online = 0;
      for (const row of data ?? []) {
        const amount = Number(row.amount ?? 0);
        if (row.kind === "cash_collected_platform_share") cash += amount;
        if (row.kind === "online_provider_share") online += amount;
      }
      return { cash, online };
    },
  });
}

export function useProviderSettlementSettings() {
  return useQuery({
    queryKey: ["settings", "provider_settlement"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("settings")
        .select("value")
        .eq("key", "provider_settlement")
        .maybeSingle();
      if (error) throw error;
      const value = (data?.value ?? {}) as Record<string, unknown>;
      return {
        cash_debt_limit: Number(value.cash_debt_limit ?? 1000),
        cash_debt_warn_percent: Number(value.cash_debt_warn_percent ?? 80),
        settlement_weekday: Number(value.settlement_weekday ?? 0),
      };
    },
  });
}

export function settlementBalanceHeadline(
  net: number,
  t: (key: string, opts?: Record<string, string>) => string,
  formatAmount: (n: number) => string,
) {
  if (net > 0) return t("pro.settlement.famyOwesYou", { amount: formatAmount(net) });
  if (net < 0) return t("pro.settlement.youOweFamy", { amount: formatAmount(Math.abs(net)) });
  return t("pro.settlement.balanced");
}

/** Price and provider share of the bookings that moved a provider's wallet. */
export function useWalletBookings(ledger: WalletLedgerRow[] | undefined) {
  const ids = [...new Set((ledger ?? []).map((r) => r.booking_id).filter(Boolean) as string[])].sort();
  return useQuery({
    enabled: ids.length > 0,
    queryKey: ["wallet-bookings", ids],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bookings")
        .select(
          "id, price_total, price_provider_net, price_commission_amount, price_platform_fee, price_vat, start_at",
        )
        .in("id", ids);
      if (error) throw error;
      return new Map((data ?? []).map((b) => [b.id, b as WalletBooking]));
    },
  });
}

/**
 * Admin records money that actually moved: "received" from the provider (they owed Famy)
 * or "sent" to the provider (Famy owed them). The server checks the role and, for a
 * payout, that it does not exceed what Famy owes.
 */
export function useRecordProviderTransfer(providerId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      direction: "received" | "sent";
      amount: number;
      reference: string;
      reason: string;
      /** One key per opened form: a retry after a lost response returns the first record. */
      idempotencyKey: string;
    }) => {
      const args = {
        p_provider_id: providerId!,
        p_amount: input.amount,
        p_reference: input.reference,
        p_reason: input.reason,
        p_idempotency_key: input.idempotencyKey,
      };
      const { error } =
        input.direction === "received"
          ? await supabase.rpc("admin_record_provider_debt_payment", args)
          : await supabase.rpc("admin_record_provider_payout" as never, args as never);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["provider-ledger", providerId] });
      void qc.invalidateQueries({ queryKey: ["provider-settlement-balance", providerId] });
      void qc.invalidateQueries({ queryKey: ["provider-cash-debt-blocked", providerId] });
      void qc.invalidateQueries({ queryKey: ["admin-finance-summary"] });
      void qc.invalidateQueries({ queryKey: ["admin-finance-providers"] });
    },
  });
}
