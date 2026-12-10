import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type OnlineLessonUpholdPreview = {
  bookingStatus: string;
  mode: string | null;
  maxRefundable: number;
  tutorShare: number;
  earlierTutorDebits: number;
  tutorShareLeft: number;
  /** Error code the uphold would raise; null when it can go ahead. */
  blocked: string | null;
};

const num = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Refund cap, tutor share and blocking reason for «تأييد البلاغ». */
export function useOnlineLessonUpholdPreview(reportId: string | null | undefined) {
  return useQuery({
    queryKey: ["admin", "online-lesson-uphold-preview", reportId],
    enabled: !!reportId,
    queryFn: async (): Promise<OnlineLessonUpholdPreview> => {
      const { data, error } = await (supabase.rpc as any)("admin_online_lesson_uphold_preview", {
        p_id: reportId,
      });
      if (error) throw error;
      const raw = (data ?? {}) as Record<string, unknown>;
      return {
        bookingStatus: String(raw.booking_status ?? ""),
        mode: (raw.mode as string | null) ?? null,
        maxRefundable: num(raw.max_refundable),
        tutorShare: num(raw.tutor_share),
        earlierTutorDebits: num(raw.earlier_tutor_debits),
        tutorShareLeft: num(raw.tutor_share_left),
        blocked: (raw.blocked as string | null) ?? null,
      };
    },
  });
}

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
      void qc.invalidateQueries({ queryKey: ["admin", "online-lesson-uphold-preview"] });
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
      void qc.invalidateQueries({ queryKey: ["admin", "online-lesson-uphold-preview"] });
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
