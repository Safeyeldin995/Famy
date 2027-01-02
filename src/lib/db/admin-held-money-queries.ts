import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type AdminHeldMoneyRow = {
  id: string;
  booking_id: string;
  source: string;
  status: string;
  created_at: string;
  amount_held: number | null;
  report_id: string | null;
  review_id: string | null;
  customer_name: string | null;
  provider_name: string | null;
  lesson_start: string | null;
  waiting_minutes: number | null;
  row_reason: string | null;
};

export function useAdminOpenHeldMoney() {
  return useQuery({
    queryKey: ["admin", "held-money", "open"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("booking_admin_money_holds")
        .select(
          "id, booking_id, source, status, created_at, report_id, review_id, bookings(start_at, customer_id, provider_id)",
        )
        .eq("status", "open")
        .order("created_at", { ascending: true })
        .limit(50);
      if (error) throw error;
      const raw = (data ?? []) as Array<{
        id: string;
        booking_id: string;
        source: string;
        status: string;
        created_at: string;
        report_id: string | null;
        review_id: string | null;
        bookings: {
          start_at: string;
          customer_id: string;
          provider_id: string;
        } | null;
      }>;
      if (!raw.length) return [];

      const customerIds = [...new Set(raw.map((r) => r.bookings?.customer_id).filter(Boolean))];
      const providerIds = [...new Set(raw.map((r) => r.bookings?.provider_id).filter(Boolean))];
      const [{ data: customers }, { data: providers }] = await Promise.all([
        (supabase as any).from("profiles").select("id, full_name").in("id", customerIds),
        (supabase as any)
          .from("providers")
          .select("id, profile_id, profiles(full_name)")
          .in("id", providerIds),
      ]);

      const customerName = new Map(
        (customers ?? []).map((p: { id: string; full_name: string }) => [p.id, p.full_name]),
      );
      const providerName = new Map(
        (providers ?? []).map((p: { id: string; profiles: { full_name: string } }) => [
          p.id,
          p.profiles?.full_name ?? null,
        ]),
      );

      const amounts = await Promise.all(
        raw.map(async (r) => {
          const { data, error } = await (supabase.rpc as any)("booking_admin_decidable_amount", {
            p_booking_id: r.booking_id,
          });
          if (error) throw error;
          return [r.booking_id, typeof data === "number" ? data : Number(data ?? 0)] as const;
        }),
      );
      const byBooking = new Map(amounts);

      const details = await Promise.all(
        raw.map(async (r) => {
          let row_reason: string | null = null;
          if (r.source === "lesson_report" && r.report_id) {
            const { data: rep } = await (supabase as any)
              .from("online_lesson_issue_reports")
              .select("category, description")
              .eq("id", r.report_id)
              .maybeSingle();
            row_reason = rep ? `${rep.category}: ${rep.description}` : null;
          } else if (r.source === "attendance_review" && r.review_id) {
            const { data: rev } = await (supabase as any)
              .from("online_session_admin_reviews")
              .select("reason, metadata")
              .eq("id", r.review_id)
              .maybeSingle();
            row_reason = rev?.reason ?? null;
          } else if (r.source === "cancel_after_start") {
            const { data: cxl } = await (supabase as any)
              .from("booking_cancellations")
              .select("cancelled_by_role, cancellation_reasons(label_ar)")
              .eq("booking_id", r.booking_id)
              .order("cancelled_at", { ascending: false })
              .limit(1)
              .maybeSingle();
            row_reason = cxl
              ? `${cxl.cancelled_by_role}: ${cxl.cancellation_reasons?.label_ar ?? ""}`
              : null;
          }
          return { id: r.id, row_reason };
        }),
      );
      const reasonByHold = new Map(details.map((d) => [d.id, d.row_reason]));
      const now = Date.now();

      return raw.map((r) => ({
        id: r.id,
        booking_id: r.booking_id,
        source: r.source,
        status: r.status,
        created_at: r.created_at,
        report_id: r.report_id,
        review_id: r.review_id,
        amount_held: byBooking.get(r.booking_id) ?? null,
        customer_name: r.bookings ? (customerName.get(r.bookings.customer_id) ?? null) : null,
        provider_name: r.bookings ? (providerName.get(r.bookings.provider_id) ?? null) : null,
        lesson_start: r.bookings?.start_at ?? null,
        waiting_minutes: Math.max(0, Math.round((now - new Date(r.created_at).getTime()) / 60_000)),
        row_reason: reasonByHold.get(r.id) ?? null,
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
