/**
 * Launch offers data layer (20261128160000_launch_offers).
 * Settings rows are public-read / admin-write (settings_public_read,
 * settings_admin_write) and validated by trg_validate_launch_offer_settings.
 * Money moves only through SECURITY DEFINER RPCs.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Json } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import {
  parseFirstLessonGuarantee,
  parseGuaranteeClaimStatus,
  parseGuaranteeStatus,
  parseLaunchCommission,
  parseMyLaunchCommission,
  type FirstLessonGuaranteeClaimStatus,
  type FirstLessonGuaranteeSettings,
  type FirstLessonGuaranteeStatus,
  type LaunchCommissionSettings,
  type MyLaunchCommission,
} from "@/lib/offers/launchOffers";

type UntypedRpc = (
  fn: string,
  args?: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;
const rpc: UntypedRpc = (fn, args) =>
  (supabase.rpc as unknown as UntypedRpc).call(supabase, fn, args);

async function readSetting(key: string): Promise<unknown> {
  const { data, error } = await supabase
    .from("settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error) throw error;
  return data?.value ?? null;
}

async function writeSetting(key: string, value: unknown): Promise<void> {
  const { error } = await supabase
    .from("settings")
    .upsert({ key, value: value as Json }, { onConflict: "key" });
  if (error) throw error;
}

export function useFirstLessonGuaranteeSettings() {
  return useQuery({
    queryKey: ["settings", "first_lesson_guarantee"],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<FirstLessonGuaranteeSettings> =>
      parseFirstLessonGuarantee(await readSetting("first_lesson_guarantee")),
  });
}

export function useLaunchCommissionSettings() {
  return useQuery({
    queryKey: ["settings", "launch_commission"],
    queryFn: async (): Promise<LaunchCommissionSettings> =>
      parseLaunchCommission(await readSetting("launch_commission")),
  });
}

export function useUpdateFirstLessonGuaranteeSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (value: FirstLessonGuaranteeSettings) =>
      writeSetting("first_lesson_guarantee", value),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["settings", "first_lesson_guarantee"] });
    },
  });
}

export function useUpdateLaunchCommissionSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (value: LaunchCommissionSettings) => writeSetting("launch_commission", value),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["settings", "launch_commission"] });
    },
  });
}

export function useFirstLessonGuaranteeStatus(
  bookingId: string | null | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: ["first-lesson-guarantee", bookingId],
    enabled: !!bookingId && enabled,
    queryFn: async (): Promise<FirstLessonGuaranteeStatus> => {
      const { data, error } = await rpc("first_lesson_guarantee_status", {
        p_booking_id: bookingId,
      });
      if (error) throw error;
      return parseGuaranteeStatus(data);
    },
  });
}

export function useClaimFirstLessonGuarantee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { bookingId: string; feedback: string | null }) => {
      const { data, error } = await rpc("claim_first_lesson_guarantee", {
        p_booking_id: input.bookingId,
        p_feedback: input.feedback,
      });
      if (error) throw error;
      const r = (data ?? {}) as { amount?: number | string; status?: string };
      // #599: over the tutor's limit the request waits for the team.
      return { amount: Number(r.amount ?? 0), pendingReview: r.status === "pending_review" };
    },
    onSettled: (_d, _e, vars) => {
      void qc.invalidateQueries({ queryKey: ["first-lesson-guarantee", vars.bookingId] });
      void qc.invalidateQueries({ queryKey: ["customer-wallet-balance-web"] });
      void qc.invalidateQueries({ queryKey: ["customer-wallet-entries-web"] });
    },
  });
}

export function useMyLaunchCommission(enabled = true) {
  return useQuery({
    queryKey: ["my-launch-commission"],
    enabled,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<MyLaunchCommission> => {
      const { data, error } = await rpc("my_launch_commission");
      if (error) throw error;
      return parseMyLaunchCommission(data);
    },
  });
}

export type AdminGuaranteeClaim = {
  id: string;
  amount: number;
  feedback: string | null;
  status: FirstLessonGuaranteeClaimStatus;
  created_at: string;
  reversed_at: string | null;
  reverse_note: string | null;
};

export function useAdminFirstLessonGuarantee(bookingId: string | null | undefined) {
  return useQuery({
    queryKey: ["admin", "first-lesson-guarantee", bookingId],
    enabled: !!bookingId,
    queryFn: async (): Promise<AdminGuaranteeClaim | null> => {
      const { data, error } = await rpc("admin_first_lesson_guarantee_for_booking", {
        p_booking_id: bookingId,
      });
      if (error) throw error;
      if (!data) return null;
      const r = data as Record<string, unknown>;
      return {
        id: String(r.id),
        amount: Number(r.amount ?? 0),
        feedback: typeof r.feedback === "string" ? r.feedback : null,
        status: parseGuaranteeClaimStatus(r.status),
        created_at: String(r.created_at ?? ""),
        reversed_at: typeof r.reversed_at === "string" ? r.reversed_at : null,
        reverse_note: typeof r.reverse_note === "string" ? r.reverse_note : null,
      };
    },
  });
}

export function useAdminReverseFirstLessonGuarantee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      claimId: string;
      bookingId: string;
      customerId: string;
      note: string;
      idempotencyKey: string;
    }) => {
      const { error } = await rpc("admin_reverse_first_lesson_guarantee", {
        p_claim_id: input.claimId,
        p_note: input.note,
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) throw error;
    },
    onSettled: (_d, _e, vars) => {
      void qc.invalidateQueries({ queryKey: ["admin", "first-lesson-guarantee", vars.bookingId] });
      void qc.invalidateQueries({ queryKey: ["admin", "booking-money", vars.bookingId] });
      void qc.invalidateQueries({ queryKey: ["admin", "wallet-history", vars.customerId] });
      void qc.invalidateQueries({ queryKey: ["admin", "wallet-ledger"] });
      void qc.invalidateQueries({ queryKey: ["admin", "customer", vars.customerId] });
    },
  });
}

export type AdminGuaranteeReview = {
  pending: Array<{
    id: string;
    booking_id: string;
    amount: number;
    feedback: string | null;
    created_at: string;
    customer_id: string;
    customer_name: string | null;
    provider_id: string;
    provider_name: string | null;
    tutor_claims_30d: number;
  }>;
  flagged_tutors: Array<{
    provider_id: string;
    provider_name: string | null;
    first_lessons: number;
    claims: number;
  }>;
};

/** #599: guarantee claims waiting for the team, and tutors with many claims. */
export function useAdminGuaranteeReview(enabled = true) {
  return useQuery({
    queryKey: ["admin", "first-lesson-guarantee-review"],
    enabled,
    queryFn: async (): Promise<AdminGuaranteeReview> => {
      const { data, error } = await rpc("admin_first_lesson_guarantee_review");
      if (error) throw error;
      const v = (data ?? {}) as Record<string, unknown>;
      const pending = Array.isArray(v.pending) ? (v.pending as Record<string, unknown>[]) : [];
      const flagged = Array.isArray(v.flagged_tutors)
        ? (v.flagged_tutors as Record<string, unknown>[])
        : [];
      return {
        pending: pending.map((r) => ({
          id: String(r.id),
          booking_id: String(r.booking_id),
          amount: Number(r.amount ?? 0),
          feedback: typeof r.feedback === "string" ? r.feedback : null,
          created_at: String(r.created_at ?? ""),
          customer_id: String(r.customer_id ?? ""),
          customer_name: typeof r.customer_name === "string" ? r.customer_name : null,
          provider_id: String(r.provider_id ?? ""),
          provider_name: typeof r.provider_name === "string" ? r.provider_name : null,
          tutor_claims_30d: Number(r.tutor_claims_30d ?? 0),
        })),
        flagged_tutors: flagged.map((r) => ({
          provider_id: String(r.provider_id),
          provider_name: typeof r.provider_name === "string" ? r.provider_name : null,
          first_lessons: Number(r.first_lessons ?? 0),
          claims: Number(r.claims ?? 0),
        })),
      };
    },
  });
}

export function useAdminDecideFirstLessonGuarantee() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      claimId: string;
      approve: boolean;
      note: string | null;
      idempotencyKey: string;
    }) => {
      const { error } = await rpc("admin_decide_first_lesson_guarantee", {
        p_claim_id: input.claimId,
        p_approve: input.approve,
        p_note: input.note,
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) throw error;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "first-lesson-guarantee-review"] });
      void qc.invalidateQueries({ queryKey: ["admin", "first-lesson-guarantee"] });
      void qc.invalidateQueries({ queryKey: ["admin", "ops-problems"] });
      void qc.invalidateQueries({ queryKey: ["admin", "wallet-ledger"] });
    },
  });
}

/** #613: clear a tutor flagged for too many guarantee claims. A note is required. */
export function useAdminClearGuaranteeTutorFlag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { providerId: string; note: string }) => {
      const { error } = await rpc("admin_clear_guarantee_tutor_flag", {
        p_provider_id: input.providerId,
        p_note: input.note,
      });
      if (error) throw error;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "first-lesson-guarantee-review"] });
      void qc.invalidateQueries({ queryKey: ["admin", "ops-problems"] });
    },
  });
}
