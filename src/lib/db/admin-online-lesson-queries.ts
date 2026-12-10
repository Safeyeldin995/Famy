import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useResolveOnlineLessonIssue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
      adminNotes,
    }: {
      id: string;
      status: "resolved" | "rejected";
      adminNotes: string;
    }) => {
      const { error } = await (supabase.rpc as any)("admin_resolve_online_lesson_issue", {
        p_id: id,
        p_status: status,
        p_admin_notes: adminNotes,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin-online-lesson-issues"] });
      void qc.invalidateQueries({ queryKey: ["admin", "work-queue"] });
    },
  });
}

/**
 * Uphold a customer's online-lesson report against the tutor: the customer is
 * refunded to their wallet and the same amount is deducted from the tutor's
 * share (Famy covers any part above that share). Re-sending the same amount
 * for the same report is a no-op on the server.
 */
export function useUpholdOnlineLessonIssue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      amount,
      adminNotes,
    }: {
      id: string;
      bookingId: string;
      amount: number;
      adminNotes: string;
    }) => {
      const { data, error } = await (supabase.rpc as any)("admin_uphold_online_lesson_issue", {
        p_id: id,
        p_refund_amount: amount,
        p_admin_notes: adminNotes,
      });
      if (error) throw error;
      return data as { refund_amount: number; provider_debit_amount: number };
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: ["admin-online-lesson-issues"] });
      void qc.invalidateQueries({ queryKey: ["admin", "work-queue"] });
      void qc.invalidateQueries({ queryKey: ["admin", "booking-money", vars.bookingId] });
      void qc.invalidateQueries({ queryKey: ["admin", "booking", vars.bookingId] });
      void qc.invalidateQueries({ queryKey: ["admin", "wallet-ledger"] });
    },
  });
}

export function useResolveOnlineSessionReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: "resolved" | "dismissed" }) => {
      const { error } = await (supabase.rpc as any)("admin_resolve_online_session_review", {
        p_id: id,
        p_status: status,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "online-session-reviews"] });
      void qc.invalidateQueries({ queryKey: ["admin", "work-queue"] });
    },
  });
}
