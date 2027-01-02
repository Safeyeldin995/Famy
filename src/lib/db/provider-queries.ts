/**
 * Famy Provider Portal data-access hooks.
 */
import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  attachProviderBookingPayments,
  fetchProviderBookingsPaymentMap,
} from "@/lib/provider/fetchProviderBookingsPayments";
import { fetchBookingParties } from "@/lib/db/booking-parties";
import { useAuth } from "@/lib/auth/useAuth";
import { isClosedBetaCategorySlug } from "@/lib/catalog/closedBetaCategories";
import { isQaCatalogService } from "@/lib/catalog/qaCatalog";
import { aggregateProviderEarnings } from "@/lib/earnings/aggregateProviderEarnings";
import {
  fetchRequirementsForServiceIds,
  requirementsBatchQueryKey,
} from "@/lib/db/serviceRequirementsBatch";
import { queryMyProvider, type MyProviderQueryDeps } from "@/lib/provider/fetchMyProvider";
import type { MyProvider } from "@/lib/provider/myProviderSelect";

function myProviderQueryDeps(): MyProviderQueryDeps {
  return {
    getUserId: async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      return session?.user?.id ?? null;
    },
    load: (userId, select) =>
      supabase.from("providers").select(select).eq("profile_id", userId).maybeSingle(),
  };
}

// ---------- Identity ----------
export function useMyRole() {
  return useQuery({
    queryKey: ["my-role"],
    queryFn: async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return null;
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
      const roles = (data ?? []).map((r) => r.role);
      if (roles.includes("admin")) return "admin" as const;
      if (roles.includes("provider")) return "provider" as const;
      return "customer" as const;
    },
  });
}

export function useMyProvider() {
  return useQuery({
    queryKey: ["my-provider"],
    queryFn: (): Promise<MyProvider | null> => queryMyProvider(myProviderQueryDeps()),
  });
}

// ---------- Become a provider (onboarding step 1) ----------
export function useCreateProvider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      bio_en?: string;
      bio_ar?: string;
      years_experience: number;
      hourly_rate: number;
      city: string;
      languages: string[];
    }) => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error("auth required");

      const { data, error } = await supabase.rpc("create_provider_profile", {
        p_bio_en: input.bio_en ?? "",
        p_bio_ar: input.bio_ar ?? "",
        p_years_experience: input.years_experience,
        p_hourly_rate: input.hourly_rate,
        p_city: input.city,
        p_languages: input.languages,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["my-provider"] });
      qc.invalidateQueries({ queryKey: ["my-role"] });
    },
  });
}

export function useUpdateProvider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Record<string, any>) => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error("auth required");
      const { error } = await supabase
        .from("providers")
        .update(patch as any)
        .eq("profile_id", user.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-provider"] });
    },
    onError: () => {
      void qc.invalidateQueries({ queryKey: ["my-provider"] });
    },
  });
}

export function useMyProviderZones(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-zones", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("zone_providers")
        .select("zone_id")
        .eq("provider_id", providerId!);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useMyMarketplaceEligibility(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-marketplace-eligibility", providerId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("provider_marketplace_eligibility", {
        p_provider_id: providerId!,
      });
      if (error) throw error;
      return data ?? [];
    },
  });
}

// ---------- Notifications (provider app — same table, pro-scoped cache key) ----------
export function useProNotifications() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["pro-notifications", user?.id ?? "anonymous"],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useProUnreadNotificationCount() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["pro-notifications", "unread-count", user?.id ?? "anonymous"],
    enabled: !!user,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("notifications")
        .select("*", { count: "exact", head: true })
        .is("read_at", null);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

// ---------- Bookings (provider side) ----------
export function useProviderBookings(providerId: string | undefined) {
  // Deliberately no polling and no Realtime subscription here.
  //
  // TanStack Query's default behavior already refetches this query on
  // mount and on window/tab refocus — for a closed beta at expected scale
  // (10-50 users, a handful of providers, low daily booking volume), that
  // means a provider opening or returning to this screen sees any new
  // request within a normal app-usage pattern, with zero added
  // infrastructure.
  //
  // Realtime was evaluated and deliberately rejected for now: it requires
  // publication management, websocket connection/reconnect handling, and
  // subscription lifecycle cleanup — real, ongoing complexity that isn't
  // justified until actual beta usage shows this default refetch behavior
  // is insufflicient. Revisit only if real usage data (not assumption)
  // shows providers missing requests because they leave the screen open
  // and never refocus/remount it.
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-bookings", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bookings")
        .select(
          `*, service:services(*, category:categories(slug)), customer:profiles!bookings_customer_id_fkey(full_name, avatar_url, phone), location:booking_locations(*), children:booking_children(*)`,
        )
        .eq("provider_id", providerId!)
        .order("start_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      const base = await withCustomerParties(data ?? []);
      const ids = base.map((row) => row.id);
      const { loaded, byBookingId } = await fetchProviderBookingsPaymentMap(supabase, ids);
      return attachProviderBookingPayments(base, loaded, byBookingId);
    },
  });
}

export function useProviderBooking(id: string | undefined) {
  return useQuery({
    enabled: !!id,
    queryKey: ["provider-booking", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bookings")
        .select(
          `*, service:services(*, category:categories(slug)), customer:profiles!bookings_customer_id_fkey(full_name, avatar_url, phone), location:booking_locations(*), requirement_choices:booking_requirement_selections(*), family_member:booking_family_member_snapshots(*), children:booking_children(*), elder:booking_elders(*)`,
        )
        .eq("id", id!)
        .maybeSingle();
      if (error) throw error;
      return data ? (await withCustomerParties([data]))[0] : data;
    },
  });
}

/**
 * `profiles` is self-only under RLS, so the `customer` join above comes back
 * null for providers. Fill the customer's name/avatar (and the phone only
 * while the booking is active) from the party-checked booking_party_profiles.
 */
async function withCustomerParties<T extends { id: string; customer?: unknown }>(
  rows: T[],
): Promise<T[]> {
  if (rows.length === 0) return rows;
  // Names are cosmetic: if the lookup fails, keep the bookings list working.
  const parties = await fetchBookingParties(rows.map((row) => row.id)).catch(
    () => new Map<string, never>(),
  );
  return rows.map((row) => {
    const party = parties.get(row.id);
    if (!party) return row;
    const current = (row.customer ?? {}) as {
      full_name?: string | null;
      avatar_url?: string | null;
      avatar_style?: string | null;
      phone?: string | null;
    };
    return {
      ...row,
      party,
      customer: {
        ...current,
        full_name: party.other_name ?? current.full_name ?? null,
        avatar_url: party.other_avatar_url ?? current.avatar_url ?? null,
        avatar_style: party.other_avatar_style ?? current.avatar_style ?? null,
        phone: party.other_phone ?? null,
      },
    };
  });
}

export function useProviderUpdateBookingStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
      reason,
      noShowParty,
    }: {
      id: string;
      status: string;
      reason?: string;
      noShowParty?: "customer" | "provider";
    }) => {
      const patch: Record<string, unknown> = { status };
      if (status === "cancelled" && reason) patch.cancellation_reason = reason;
      if (status === "no_show") {
        patch.no_show_party = noShowParty;
        if (reason) patch.no_show_reason = reason;
      }
      const { error } = await supabase
        .from("bookings")
        .update(patch as any)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["provider-bookings"] });
      qc.invalidateQueries({ queryKey: ["provider-booking", vars.id] });
      qc.invalidateQueries({ queryKey: ["provider-earnings"] });
      qc.invalidateQueries({ queryKey: ["payment", vars.id] });
    },
  });
}

// ---------- Earnings ----------
// Captured payments only. Pending / pending_review / rejected are not counted.
// Snapshotted bookings contribute net (price_provider_net). Unsnapshotted
// bookings contribute booking value (subtotal + extras + travel). Those two
// sums are never added into one "earned" number.
export function useProviderEarnings(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-earnings", providerId],
    queryFn: async () => {
      const { data: bookings, error } = await supabase
        .from("bookings")
        .select(
          "id, price_subtotal, price_extras_total, price_travel_fee, price_provider_net, price_commission_percent, price_commission_amount, start_at, status, payments(status, amount, captured_at)",
        )
        .eq("provider_id", providerId!);
      if (error) throw error;
      return aggregateProviderEarnings(bookings ?? []);
    },
  });
}

// ---------- Availability ----------
export function useProviderAvailability(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-availability", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("availability_rules")
        .select("*")
        .eq("provider_id", providerId!)
        .order("weekday");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useReplaceAvailability() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      providerId,
      rules,
    }: {
      providerId: string;
      rules: { weekday: number; start_time: string; end_time: string }[];
    }) => {
      const { error } = await supabase.rpc("replace_provider_availability", {
        p_provider_id: providerId,
        p_rules: rules,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["provider-availability", vars.providerId] }),
  });
}

// ---------- Vacation ----------
export function useProviderVacations(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-vacations", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_vacations")
        .select("*")
        .eq("provider_id", providerId!)
        .order("start_date", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useAddVacation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      providerId: string;
      start_date: string;
      end_date: string;
      reason?: string;
    }) => {
      const { error } = await supabase.from("provider_vacations").insert({
        provider_id: input.providerId,
        start_date: input.start_date,
        end_date: input.end_date,
        reason: input.reason ?? null,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["provider-vacations", vars.providerId] }),
  });
}

export function useDeleteVacation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, providerId: _ }: { id: string; providerId: string }) => {
      const { error } = await supabase.from("provider_vacations").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["provider-vacations", vars.providerId] }),
  });
}

// ---------- Single-day exceptions (holidays / one-off blocked days) ----------
// Reuses availability_exceptions — present since the initial schema but
// previously unwired anywhere in the app.
export function useProviderExceptions(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-exceptions", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("availability_exceptions")
        .select("*")
        .eq("provider_id", providerId!)
        .order("date", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useAddException() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { providerId: string; date: string; reason?: string }) => {
      const { error } = await supabase.from("availability_exceptions").insert({
        provider_id: input.providerId,
        date: input.date,
        is_blocked: true,
        reason: input.reason ?? null,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["provider-exceptions", vars.providerId] }),
  });
}

export function useDeleteException() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, providerId: _ }: { id: string; providerId: string }) => {
      const { error } = await supabase.from("availability_exceptions").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["provider-exceptions", vars.providerId] }),
  });
}

// ---------- Documents ----------
export function useProviderDocuments(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-documents", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_documents")
        .select("*")
        .eq("provider_id", providerId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** @deprecated Use useSecureUploadDocument from onboarding-queries instead. */
export function useUploadDocument() {
  throw new Error(
    "Legacy document upload is disabled. Use the onboarding wizard secure upload flow.",
  );
}

export async function getSignedDocumentUrl(path: string) {
  const { data, error } = await supabase.storage
    .from("provider-documents")
    .createSignedUrl(path, 60 * 10);
  if (error) throw error;
  return data.signedUrl;
}

// ---------- Service requirements (provider declaration + evidence) ----------
// Status can only ever be set by admin (trg_guard_requirement_fulfillment) —
// a provider write here is silently kept at 'pending' regardless of what it
// sends, so there is no self-approval path even via a direct API call.
export function useRequirementsForService(serviceId: string | undefined) {
  return useQuery({
    enabled: !!serviceId,
    queryKey: ["service-requirements", serviceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("service_requirements")
        .select("*")
        .eq("service_id", serviceId!)
        .eq("is_active", true)
        .order("sort_order");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useRequirementsForServices(serviceIds: string[]) {
  const key = requirementsBatchQueryKey(serviceIds);
  return useQuery({
    queryKey: ["service-requirements-batch", key],
    queryFn: async () =>
      fetchRequirementsForServiceIds(serviceIds, async (ids) => {
        const { data, error } = await supabase
          .from("service_requirements")
          .select("*")
          .in("service_id", ids)
          .eq("is_active", true)
          .order("sort_order");
        if (error) throw error;
        return data ?? [];
      }),
    placeholderData: keepPreviousData,
  });
}

export function useMyRequirementFulfillments(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["my-requirement-fulfillments", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_requirement_fulfillments")
        .select("*")
        .eq("provider_id", providerId!);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useDeclareRequirement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      providerId,
      requirementId,
      notes,
    }: {
      providerId: string;
      requirementId: string;
      notes?: string;
    }) => {
      const { error } = await supabase
        .from("provider_requirement_fulfillments")
        .upsert(
          { provider_id: providerId, requirement_id: requirementId, notes: notes ?? null },
          { onConflict: "provider_id,requirement_id" },
        );
      if (error) throw error;
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["my-requirement-fulfillments", vars.providerId] }),
  });
}

export function useUploadRequirementEvidence() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      providerId,
      requirementId,
      file,
    }: {
      providerId: string;
      requirementId: string;
      file: File;
    }) => {
      const ext = file.name.split(".").pop() ?? "bin";
      const path = `${providerId}/requirement-${requirementId}-${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("provider-documents")
        .upload(path, file, { contentType: file.type, upsert: false });
      if (upErr) throw upErr;
      const { error } = await supabase
        .from("provider_requirement_fulfillments")
        .upsert(
          { provider_id: providerId, requirement_id: requirementId, evidence_storage_path: path },
          { onConflict: "provider_id,requirement_id" },
        );
      if (error) throw error;
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["my-requirement-fulfillments", vars.providerId] }),
  });
}

// ---------- Provider services management ----------
export function filterSelectableProviderServices<
  T extends { category?: { slug?: string | null } | null },
>(rows: T[]): T[] {
  return (rows ?? []).filter(
    (row) => isClosedBetaCategorySlug(row.category?.slug) && !isQaCatalogService(row),
  );
}

export function useAllServices() {
  return useQuery({
    queryKey: ["all-services"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("services")
        .select("*, category:categories(slug, name_en, name_ar, is_active)")
        .eq("is_active", true)
        .order("name_en");
      if (error) throw error;
      return filterSelectableProviderServices(data ?? []);
    },
  });
}

export function useMyProviderServices(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["my-provider-services", providerId],
    queryFn: async () => {
      // Joins the service (not just its id) so the profile screen can still
      // show an already-assigned service that admin later deactivated,
      // labeled unavailable, without dropping the underlying row.
      const { data, error } = await supabase
        .from("provider_services")
        .select(
          "service_id, price_override, pending_price_override, price_change_requested_at, price_change_reason, preparation_notes, status, rejection_reason, service:services(id, name_en, name_ar, is_active, provider_pricing_allowed, minimum_price, maximum_price, category:categories(slug, name_en, name_ar))",
        )
        .eq("provider_id", providerId!);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useProviderRequestService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      serviceId,
      payload,
      idempotencyKey,
    }: {
      serviceId: string;
      payload: Record<string, unknown>;
      idempotencyKey?: string;
    }) => {
      const { data, error } = await supabase.rpc("provider_request_service", {
        p_service_id: serviceId,
        p_payload: payload as never,
        p_idempotency_key: idempotencyKey ?? null,
      });
      if (error) throw error;
      return data as { ok: boolean; provider_service_id: string; idempotent_replay?: boolean };
    },
    onSuccess: (_d, _vars) => {
      void qc.invalidateQueries({ queryKey: ["my-provider-services"] });
      void qc.invalidateQueries({ queryKey: ["my-teaching-capabilities"] });
      void qc.invalidateQueries({ queryKey: ["provider-marketplace-eligibility"] });
    },
  });
}

export function useCancelProviderServiceRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (serviceId: string) => {
      const { error } = await supabase.rpc("provider_cancel_service_request", {
        p_service_id: serviceId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-provider-services"] });
      void qc.invalidateQueries({ queryKey: ["my-teaching-capabilities"] });
      void qc.invalidateQueries({ queryKey: ["provider-marketplace-eligibility"] });
    },
  });
}

export function useSetProviderServiceActive(providerId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ serviceId, active }: { serviceId: string; active: boolean }) => {
      const { data, error } = await supabase.rpc("provider_set_service_active", {
        p_service_id: serviceId,
        p_active: active,
      });
      if (error) throw error;
      return data as { ok: boolean; status: string };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-provider-services", providerId] });
      void qc.invalidateQueries({ queryKey: ["provider-marketplace-eligibility", providerId] });
    },
  });
}

export function useRemoveProviderService(providerId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (serviceId: string) => {
      const { data, error } = await supabase.rpc("provider_remove_service", {
        p_service_id: serviceId,
      });
      if (error) throw error;
      return data as { ok: boolean; upcoming_bookings: number };
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-provider-services", providerId] });
      void qc.invalidateQueries({ queryKey: ["provider-marketplace-eligibility", providerId] });
    },
  });
}

export function useToggleProviderService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      providerId,
      serviceId,
      on,
    }: {
      providerId: string;
      serviceId: string;
      on: boolean;
    }) => {
      if (on) {
        const { error } = await supabase
          .from("provider_services")
          .insert({ provider_id: providerId, service_id: serviceId });
        if (error?.code === "23505") {
          const { error: resubmitError } = await supabase.rpc(
            "provider_resubmit_rejected_service",
            {
              p_service_id: serviceId,
            },
          );
          if (resubmitError) throw resubmitError;
        } else if (error) {
          throw error;
        }
      } else {
        const { error } = await supabase
          .from("provider_services")
          .delete()
          .eq("provider_id", providerId)
          .eq("service_id", serviceId);
        if (error) throw error;
      }
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["my-provider-services", vars.providerId] }),
  });
}

// Provider-set custom price for one of their services. The database
// (trg_validate_provider_price) is the authoritative check against the
// service's provider_pricing_allowed / minimum_price / maximum_price —
// this can never be bypassed by calling the API directly.
export function useSetProviderPrice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      providerId,
      serviceId,
      price,
    }: {
      providerId: string;
      serviceId: string;
      price: number | null;
    }) => {
      const { error } = await supabase
        .from("provider_services")
        .update({ price_override: price })
        .eq("provider_id", providerId)
        .eq("service_id", serviceId);
      if (error) throw error;
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["my-provider-services", vars.providerId] }),
  });
}

export function useSetProviderPreparationNotes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      providerId,
      serviceId,
      notes,
    }: {
      providerId: string;
      serviceId: string;
      notes: string | null;
    }) => {
      const { error } = await supabase
        .from("provider_services")
        .update({ preparation_notes: notes })
        .eq("provider_id", providerId)
        .eq("service_id", serviceId);
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: ["my-provider-services", vars.providerId] });
      void qc.invalidateQueries({ queryKey: ["provider-services", vars.providerId] });
    },
  });
}

export function useRequestProviderPriceChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      providerId,
      serviceId,
      price,
    }: {
      providerId: string;
      serviceId: string;
      price: number;
    }) => {
      const { error } = await supabase.rpc("provider_request_price_change", {
        p_service_id: serviceId,
        p_price: price,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["my-provider-services", vars.providerId] }),
  });
}

export function useCancelProviderPriceChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ providerId, serviceId }: { providerId: string; serviceId: string }) => {
      const { error } = await supabase.rpc("provider_cancel_price_change", {
        p_service_id: serviceId,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: ["my-provider-services", vars.providerId] }),
  });
}

export function useZoneCombinationsCatalog() {
  return useQuery({
    queryKey: ["zone-combinations"],
    queryFn: async () => {
      const { data, error } = await supabase.from("zone_combinations").select("zone_a, zone_b");
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 60_000,
  });
}

export function useProviderUpdateServiceZones() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      primaryZoneId,
      secondaryZoneId,
    }: {
      primaryZoneId: string;
      secondaryZoneId?: string | null;
    }) => {
      const { error } = await supabase.rpc("provider_update_service_zones", {
        p_primary_zone_id: primaryZoneId,
        p_secondary_zone_id: secondaryZoneId ?? undefined,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["provider-work-zone-names"] });
      qc.invalidateQueries({ queryKey: ["provider-saved-selections"] });
    },
  });
}
