/**
 * Payments data layer — admin-configurable methods plus Paymob online checkout.
 * RLS does the heavy lifting; see migrations for who can read/write/update.
 * Payment method selection is validated and snapshotted server-side — see
 * tg_snapshot_payment_method in 20260714120000_configurable_payment_methods.sql.
 */
import { paymentBlockMessageKey } from "@/lib/booking/paymentBlockMessage";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { invalidateAdminPaymentQueue } from "@/lib/db/admin-payment-invalidation";
import { supabase } from "@/integrations/supabase/client";
import { bookingAmountDue } from "@/lib/payments/amountDue";
import {
  BOOKING_PAYMENT_QUERY_LIMIT,
  bookingPaymentQueryStatuses,
  pickBookingPaymentRow,
} from "@/lib/payments/bookingPaymentVisibility";

export type PaymentStatus = "pending" | "pending_review" | "captured" | "rejected";

/** Redacted payment fields returned by `provider_booking_payment` (Json RPC). */
export type ProviderBookingPayment = {
  id?: string;
  booking_id?: string;
  status?: string;
  amount?: number;
  currency?: string;
  payment_method_type?: string;
  method?: string;
  payment_method_code?: string;
  has_proof?: boolean;
  captured_at?: string | null;
  reviewed_at?: string | null;
  rejection_reason?: string | null;
  payment_method_name_en?: string;
  payment_method_name_ar?: string;
  /** Latest rejected transfer receipt (payments.reviewed_at); drives the 2-hour pay-again grace. */
  receipt_rejected_at?: string | null;
};

export function useBookingPayment(
  bookingId: string | undefined,
  options?: { providerSafe?: boolean; includeRefunded?: boolean },
) {
  return useQuery({
    enabled: !!bookingId,
    queryKey: [
      "payment",
      bookingId,
      options?.providerSafe ? "provider" : "full",
      ...(options?.includeRefunded ? ["with-refunded"] : []),
    ],
    queryFn: async () => {
      if (options?.providerSafe) {
        const { data, error } = await (supabase.rpc as any)("provider_booking_payment", {
          p_booking_id: bookingId!,
        });
        if (error) throw error;
        return data as ProviderBookingPayment;
      }
      const { data, error } = await supabase
        .from("payments")
        .select("*")
        .eq("booking_id", bookingId!)
        .in("status", bookingPaymentQueryStatuses({ includeRefunded: options?.includeRefunded }))
        .order("created_at", { ascending: false })
        .limit(BOOKING_PAYMENT_QUERY_LIMIT);
      if (error) throw error;
      return pickBookingPaymentRow(data);
    },
  });
}

/**
 * Customer view: when the latest transfer receipt for this booking was
 * rejected (payments.reviewed_at). `expire_unpaid_confirmed_bookings()` gives
 * 2 hours to pay again after it, so the payment deadline shown must use it.
 * Tutors read the same value from `provider_booking_payment().receipt_rejected_at`.
 */
export function useLatestRejectedReceiptAt(
  bookingId: string | undefined,
  options?: { enabled?: boolean },
) {
  return useQuery({
    enabled: !!bookingId && (options?.enabled ?? true),
    queryKey: ["payment", bookingId, "rejected-receipt"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("payments")
        .select("reviewed_at")
        .eq("booking_id", bookingId!)
        .eq("status", "rejected")
        .eq("payment_method_type", "manual_transfer")
        .not("reviewed_at", "is", null)
        .order("reviewed_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      return (data?.[0]?.reviewed_at as string | null | undefined) ?? null;
    },
  });
}

/** Maps payment insert failures to `bookFlow` i18n keys. Logs unknown technical details internally. */
export function mapPaymentInsertError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const blocked = paymentBlockMessageKey(error);
  if (blocked) return blocked;
  if (message.includes("Payment amount must match the booking total")) {
    return "bookFlow.paymentAmountMismatch";
  }
  if (message.includes("Payment customer does not match")) {
    return "bookFlow.paymentCustomerMismatch";
  }
  if (message.includes("Booking not found for this payment")) {
    return "bookFlow.paymentBookingNotFound";
  }
  if (message.includes("A payment already exists for this booking.")) {
    return "";
  }
  if (message === "You cannot record payment for this booking.") {
    return "bookFlow.paymentCustomerMismatch";
  }
  if (message === "Booking total is not available yet.") {
    return "bookFlow.paymentTotalUnavailable";
  }
  if (message) {
    console.error("[payment.insert] unmapped error:", message, error);
  }
  return "bookFlow.paymentRecordFailed";
}

/** Confirms a payment row exists for this booking (used after duplicate-insert errors). */
export async function bookingHasRecordedPayment(bookingId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("payments")
    .select("id")
    .eq("booking_id", bookingId)
    .in("status", bookingPaymentQueryStatuses({ includeRefunded: false }))
    .limit(1);
  if (error) {
    console.error("[payment.insert] verify existing failed:", error);
    return false;
  }
  return (data?.length ?? 0) > 0;
}

/**
 * Creates a payment row via direct insert. Amount is loaded from bookings.price_total + carried_fees_amount
 * before insert; trg_validate_payment_amount enforces the match server-side.
 * PATCH 6D: move initialization into a SECURITY DEFINER RPC (not implemented here).
 */
export function useCreatePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      bookingId: string;
      paymentMethodId: string;
      /** Only used to pick the initial status (manual_transfer = pending_review; cash/online = pending); the row's actual method details are copied server-side from payment_method_id. */
      methodType: "cash" | "manual_transfer" | "online";
    }) => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("auth required");

      const { data: booking, error: bookingErr } = await supabase
        .from("bookings")
        .select("price_total, carried_fees_amount, currency, customer_id")
        .eq("id", input.bookingId)
        .single();
      if (bookingErr) throw bookingErr;
      if (booking.customer_id !== user.id) {
        throw new Error("You cannot record payment for this booking.");
      }
      // Includes earlier unpaid cancellation fees added to this booking.
      const amount = bookingAmountDue(booking);
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error("Booking total is not available yet.");
      }

      const status: PaymentStatus =
        input.methodType === "manual_transfer" ? "pending_review" : "pending";
      const { data, error } = await supabase
        .from("payments")
        .insert({
          booking_id: input.bookingId,
          customer_id: booking.customer_id,
          payment_method_id: input.paymentMethodId,
          amount,
          currency: booking.currency ?? "EGP",
          status: status as any,
        } as any)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ["payment", v.bookingId] }),
  });
}

/** Uploads a receipt to payment-proofs at `folder/<name>-<time>.<ext>` and returns its path. */
export async function uploadPaymentProofFile(folder: string, name: string, file: File) {
  if (file.size > 10 * 1024 * 1024) throw new Error("fileTooLarge");
  const ext = (file.name.split(".").pop() || "bin").replace(/[^a-z0-9]/gi, "") || "bin";
  const path = `${folder}/${name}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage
    .from("payment-proofs")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}

export function useUploadPaymentProof() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      paymentId,
      bookingId,
      file,
    }: {
      paymentId: string;
      bookingId: string;
      file: File;
    }) => {
      const path = await uploadPaymentProofFile(bookingId, "proof", file);
      const { error } = await supabase
        .from("payments")
        .update({ proof_path: path, proof_uploaded_at: new Date().toISOString() })
        .eq("id", paymentId);
      if (error) throw error;
      return path;
    },
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ["payment", v.bookingId] }),
  });
}

export function useCapturePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ paymentId, bookingId }: { paymentId: string; bookingId: string }) => {
      const { data: booking, error: bookingErr } = await supabase
        .from("bookings")
        .select("status")
        .eq("id", bookingId)
        .single();
      if (bookingErr) throw bookingErr;
      // A cancelled / no-show booking with a receipt: the admin confirms it first, then
      // refunds it; the server stays the authority on whether that capture is allowed.
      if (booking.status !== "completed" && booking.status !== "cancelled" && booking.status !== "no_show") {
        throw new Error("Payment cannot be captured until the booking is completed.");
      }
      const { error } = await (supabase.rpc as any)("provider_review_manual_payment", {
        p_payment_id: paymentId,
        p_action: "capture",
      });
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["payment", v.bookingId] });
      qc.invalidateQueries({ queryKey: ["provider-earnings"] });
      qc.invalidateQueries({ queryKey: ["admin", "payments"] });
      qc.invalidateQueries({ queryKey: ["admin", "dashboard-kpis"] });
      invalidateAdminPaymentQueue(qc);
    },
  });
}

export function useRejectPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      paymentId,
      reason,
    }: {
      paymentId: string;
      bookingId: string;
      reason?: string;
    }) => {
      const { error } = await (supabase.rpc as any)("provider_review_manual_payment", {
        p_payment_id: paymentId,
        p_action: "reject",
        p_rejection_reason: reason ?? null,
      });
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["payment", v.bookingId] });
      qc.invalidateQueries({ queryKey: ["admin", "payments"] });
      qc.invalidateQueries({ queryKey: ["admin", "dashboard-kpis"] });
      invalidateAdminPaymentQueue(qc);
    },
  });
}

export async function getSignedProofUrl(path: string) {
  const { data, error } = await supabase.storage
    .from("payment-proofs")
    .createSignedUrl(path, 60 * 10);
  if (error) throw error;
  return data.signedUrl;
}
