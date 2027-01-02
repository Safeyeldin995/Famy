import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type AdminHeldMoneyRow = {
  id: string;
  booking_id: string;
  source: string;
  status: string;
  created_at: string;
  amount_held: number | null;
  carried_fees_amount: number | null;
  report_id: string | null;
  review_id: string | null;
  customer_name: string | null;
  provider_name: string | null;
  lesson_start: string | null;
  waiting_minutes: number | null;
  reason_code: string | null;
  cancel_reason_label_ar: string | null;
  overlap_minutes: number | null;
  customer_joined: boolean | null;
  provider_joined: boolean | null;
};

export function useAdminOpenHeldMoney() {
  return useQuery({
    queryKey: ["admin", "held-money", "open"],
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("admin_list_open_held_money");
      if (error) throw error;
      const raw = (Array.isArray(data) ? data : (data ?? [])) as AdminHeldMoneyRow[];
      return raw.map((r) => ({
        ...r,
        amount_held: r.amount_held != null ? Number(r.amount_held) : null,
        carried_fees_amount: r.carried_fees_amount != null ? Number(r.carried_fees_amount) : null,
        overlap_minutes: r.overlap_minutes != null ? Number(r.overlap_minutes) : null,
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
