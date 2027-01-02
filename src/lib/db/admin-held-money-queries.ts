import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type AdminHeldMoneyRow = {
  id: string;
  booking_id: string;
  source: string;
  status: string;
  created_at: string;
  amount_held: number | null;
};

export function useAdminOpenHeldMoney() {
  return useQuery({
    queryKey: ["admin", "held-money", "open"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("booking_admin_money_holds")
        .select("id, booking_id, source, status, created_at")
        .eq("status", "open")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      const rows = (data ?? []) as Omit<AdminHeldMoneyRow, "amount_held">[];
      if (!rows.length) return [];
      const bookingIds = rows.map((r) => r.booking_id);
      const { data: payments, error: payErr } = await supabase
        .from("payments")
        .select("booking_id, amount")
        .in("booking_id", bookingIds)
        .eq("status", "captured");
      if (payErr) throw payErr;
      const byBooking = new Map(
        (payments ?? []).map((p) => [p.booking_id as string, Number(p.amount)]),
      );
      return rows.map((r) => ({
        ...r,
        amount_held: byBooking.get(r.booking_id) ?? null,
      }));
    },
  });
}

export function useDecideBookingHeldMoney() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      holdId: string;
      outcome: "customer" | "provider" | "split";
      customerAmount?: number | null;
      providerAmount?: number | null;
      note: string;
      idempotencyKey: string;
    }) => {
      const { data, error } = await (supabase.rpc as any)("admin_decide_booking_held_money", {
        p_hold_id: input.holdId,
        p_outcome: input.outcome,
        p_customer_amount: input.customerAmount ?? null,
        p_provider_amount: input.providerAmount ?? null,
        p_note: input.note,
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}