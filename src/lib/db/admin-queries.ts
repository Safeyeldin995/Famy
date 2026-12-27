import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { withoutQaCatalogServices } from "@/lib/catalog/qaCatalog";
import { supabase } from "@/integrations/supabase/client";
import { invalidateCustomerMarketplaceQueries } from "@/lib/db/marketplace-cache";
import { normalizeAdminWorkQueueCounts } from "@/lib/db/admin-work-queue";
import { invalidateAdminPaymentQueue } from "@/lib/db/admin-payment-invalidation";
import type { AdminWorkQueueKey } from "@/lib/db/admin-work-queue";
import { parseProviderPerformanceStats } from "@/lib/provider/performanceStats";

const ADMIN_LIST_PAGE_SIZE = 50;

export type AdminProviderFilter = "pending" | "verified" | "suspended" | "all";

const ADMIN_PROVIDER_SCAN_BATCH = 100;

async function providerIdsForCategorySlug(categorySlug: string): Promise<Set<string>> {
  const { data: services, error: servicesError } = await supabase
    .from("services")
    .select("id, category:categories!inner(slug)")
    .eq("category.slug", categorySlug);
  if (servicesError) throw servicesError;
  const serviceIds = [...new Set((services ?? []).map((row) => row.id))];
  if (serviceIds.length === 0) return new Set();
  // Lesson tutors (Quran, music, languages) are linked through their teaching
  // capabilities as well as provider_services, so match either.
  const [linksRes, capsRes] = await Promise.all([
    supabase.from("provider_services").select("provider_id").in("service_id", serviceIds),
    (supabase.from("provider_teaching_capabilities") as any)
      .select("provider_id")
      .in("service_id", serviceIds),
  ]);
  if (linksRes.error) throw linksRes.error;
  if (capsRes.error) throw capsRes.error;
  return new Set<string>([
    ...(linksRes.data ?? []).map((row: { provider_id: string }) => row.provider_id),
    ...((capsRes.data ?? []) as { provider_id: string }[]).map((row) => row.provider_id),
  ]);
}

async function adminProvidersListWithCategory(
  filter: AdminProviderFilter,
  categorySlug: string,
  query: string,
  page: number,
  limit: number,
): Promise<{ total: number; items: unknown[] }> {
  const categoryIds = await providerIdsForCategorySlug(categorySlug);
  if (categoryIds.size === 0) return { total: 0, items: [] };
  let offset = 0;
  let total = 0;
  const pageItems: unknown[] = [];
  for (;;) {
    const { data, error } = await (supabase.rpc as any)("admin_providers_list", {
      p_query: query,
      p_filter: filter,
      p_queue: "",
      p_limit: ADMIN_PROVIDER_SCAN_BATCH,
      p_offset: offset,
    });
    if (error) throw error;
    const row = data as { total: number; items: unknown[] };
    const batch = row.items ?? [];
    for (const item of batch) {
      const id = (item as { id?: string }).id;
      if (!id || !categoryIds.has(id)) continue;
      if (total >= page * limit && pageItems.length < limit) pageItems.push(item);
      total += 1;
    }
    if (batch.length < ADMIN_PROVIDER_SCAN_BATCH) break;
    offset += ADMIN_PROVIDER_SCAN_BATCH;
    if (row.total != null && offset >= Number(row.total)) break;
  }
  return { total, items: pageItems };
}

export function useAdminWorkQueueCounts(opts: { enabled?: boolean } = {}) {
  return useQuery({
    enabled: opts.enabled ?? true,
    queryKey: ["admin", "work-queue"],
    queryFn: async () => {
      // New migration RPC; the generated Database types are updated after deployment.
      const { data, error } = await (supabase.rpc as any)("admin_work_queue_counts");
      if (error) throw error;
      return normalizeAdminWorkQueueCounts(data);
    },
    refetchInterval: 60_000,
  });
}

export function useApproveProviderApplicationAll() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (providerId: string) => {
      const { data, error } = await (supabase.rpc as any)(
        "admin_approve_provider_application_all",
        { p_provider_id: providerId },
      );
      if (error) throw error;
      return data as { approved_services: number; approved_teaching_groups: number };
    },
    // Awaited: the mutation stays pending until the page has the approved
    // status, so the unsent-changes guard never outlives a successful approval.
    onSuccess: async (_data, providerId) => {
      invalidateCustomerMarketplaceQueries(qc, providerId);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["admin"] }),
        qc.invalidateQueries({ queryKey: ["admin-teaching-capabilities", providerId] }),
      ]);
    },
  });
}

export function useAdminBabysittingAgeGroups(providerId: string) {
  return useQuery({
    queryKey: ["admin", "babysitting-ages", providerId],
    enabled: !!providerId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_age_group_capabilities")
        .select("age_group_code, years_experience, verified_by")
        .eq("provider_id", providerId);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useAdminProviderPerformanceStats(providerId: string | undefined) {
  return useQuery({
    queryKey: ["admin", "provider-performance", providerId],
    enabled: !!providerId,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("admin_provider_performance_stats", {
        p_provider_id: providerId,
        p_days: 30,
      });
      if (error) throw error;
      return parseProviderPerformanceStats(data);
    },
  });
}

export function useAdminCreateProviderWarning() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ providerId, reason }: { providerId: string; reason: string }) => {
      const { error } = await (supabase.rpc as any)("admin_create_provider_warning", {
        p_provider_id: providerId,
        p_reason: reason,
      });
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["admin", "provider", vars.providerId] });
    },
  });
}

export function useAdminProviders(
  filter: AdminProviderFilter = "all",
  queue?: AdminWorkQueueKey,
  query = "",
  page = 0,
  pageSize = ADMIN_LIST_PAGE_SIZE,
  categorySlug?: string,
  options: { enabled?: boolean } = {},
) {
  const q = query.trim();
  const limit = Math.max(1, Math.min(pageSize, 300));
  const category = (categorySlug ?? "").trim();
  return useQuery({
    enabled: options.enabled ?? true,
    queryKey: [
      "admin",
      "providers",
      filter,
      queue ?? "none",
      q,
      page,
      limit,
      category || "all-categories",
    ],
    queryFn: async () => {
      if (category && !queue) {
        return adminProvidersListWithCategory(filter, category, q, page, limit);
      }
      const { data, error } = await (supabase.rpc as any)("admin_providers_list", {
        p_query: q,
        p_filter: filter,
        p_queue: queue ?? "",
        p_limit: limit,
        p_offset: page * limit,
      });
      if (error) throw error;
      const row = data as { total: number; items: unknown[] };
      return { total: Number(row.total ?? 0), items: row.items ?? [] };
    },
  });
}

export function useSetProviderActive() {
  const qc = useQueryClient();
  return useMutation({
    // Goes through the audited onboarding RPC: suspending needs a reason, and the
    // server records the status change in the onboarding history and notifies the provider
    // on suspend (with the public reason) and on unsuspend (20261210200000).
    mutationFn: async ({
      id,
      active,
      reason,
    }: {
      id: string;
      active: boolean;
      reason?: string;
    }) => {
      const { error } = await supabase.rpc("admin_provider_onboarding_action", {
        p_provider_id: id,
        p_action: active ? "unsuspend" : "suspend",
        p_reason_code: active ? undefined : "admin_suspension",
        p_reason_public: active ? undefined : reason,
        p_notes_internal: undefined,
      });
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["admin"] });
      invalidateCustomerMarketplaceQueries(qc, vars.id);
    },
  });
}

export function usePendingProviders() {
  return useQuery({
    queryKey: ["admin", "pending-providers"],
    queryFn: async () => {
      const { data: identityRows, error: identityError } = await supabase.rpc(
        "admin_provider_identity_ids",
      );
      if (identityError) throw identityError;
      const providerIds = (identityRows ?? []).map((row) => row.provider_id);
      if (providerIds.length === 0) return [];
      const { data, error } = await supabase
        .from("providers")
        .select("*, profile:profiles(*)")
        .in("id", providerIds)
        .eq("is_verified", false)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useAdminProvider(id: string) {
  return useQuery({
    queryKey: ["admin", "provider", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("providers")
        .select(
          "*, profile:profiles(*), documents:provider_documents(*), services:provider_services(id, status, price_override, online_price_override, rejection_reason, reviewed_at, preparation_notes, service:services(id, name_en, name_ar, base_price, pricing_model, provider_pricing_allowed, category:categories(slug, name_en, name_ar)))",
        )
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!id,
  });
}

// Backs the Admin "why isn't this provider visible to customers" checklist —
// same database eligibility engine used by Customer search/details.
export function useProviderEligibility(id: string) {
  return useQuery({
    queryKey: ["admin", "provider-eligibility", id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("provider_marketplace_eligibility", {
        p_provider_id: id,
      });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!id,
  });
}

export function useSetProviderVerified() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      verified,
      reason,
    }: {
      id: string;
      verified: boolean;
      reason?: string;
    }) => {
      const { error } = await supabase.rpc("admin_set_provider_verification", {
        p_provider_id: id,
        p_verified: verified,
        p_reason: reason,
      });
      if (error) throw error;
      const { data: stored, error: readError } = await supabase
        .from("providers")
        .select("is_verified,is_active")
        .eq("id", id)
        .single();
      if (readError) throw readError;
      if (stored.is_verified !== verified || stored.is_active !== verified) {
        throw new Error("Provider verification status did not persist.");
      }
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["admin"] });
      invalidateCustomerMarketplaceQueries(qc, vars.id);
    },
  });
}

export function useAdminUpdateProviderServicePreparationNotes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      providerServiceId,
      notes,
    }: {
      providerServiceId: string;
      notes: string | null;
    }) => {
      const { error } = await supabase
        .from("provider_services")
        .update({ preparation_notes: notes })
        .eq("id", providerServiceId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin"] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useSetProviderServiceStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      providerServiceId,
      status,
      reason,
    }: {
      providerServiceId: string;
      status: "approved" | "rejected";
      reason?: string;
    }) => {
      const { error } = await supabase.rpc("admin_set_provider_service_status", {
        p_id: providerServiceId,
        p_status: status,
        p_reason: reason,
      });
      if (error) throw error;
      const { data: stored, error: readError } = await supabase
        .from("provider_services")
        .select("status,rejection_reason")
        .eq("id", providerServiceId)
        .single();
      if (readError) throw readError;
      if (stored.status !== status) throw new Error("Provider service status did not persist.");
      if (status === "rejected" && stored.rejection_reason !== reason?.trim()) {
        throw new Error("Provider service rejection reason did not persist.");
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin"] });
      // Rejecting a service rejects its subject groups on the server (and approving it
      // again reopens them): the review page must not show those groups as still pending.
      qc.invalidateQueries({ queryKey: ["admin-teaching-capabilities"] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useDocumentSignedUrl() {
  return useMutation({
    mutationFn: async (path: string) => {
      const { data, error } = await supabase.storage
        .from("provider-documents")
        .createSignedUrl(path, 300);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

/** `status` filters by booking status; `{ ids }` loads specific bookings (e.g. a work queue). */
const ADMIN_BOOKING_SELECT = `
  *,
  customer:profiles!bookings_customer_id_fkey(id, full_name, phone),
  provider:providers(id, profile:profiles(full_name)),
  payments(id, status, method, amount, created_at, needs_admin_review, metadata),
  family_member:booking_family_member_snapshots(*),
  children:booking_children(*),
  elder:booking_elders(*),
  service:services(name_ar, name_en, slug, category:categories(slug)),
  cancellation:booking_cancellations(*)
`;

export function useAdminElderVisitNeedsDoctorBookingIds() {
  return useQuery({
    queryKey: ["admin", "elder-visit-needs-doctor"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc(
        "admin_elder_visit_needs_doctor_booking_ids",
      );
      if (error) throw error;
      return (data ?? []).map((row: { booking_id: string }) => row.booking_id);
    },
  });
}

export function useAdminBookingById(bookingId: string | undefined) {
  return useQuery({
    enabled: !!bookingId,
    queryKey: ["admin", "booking", bookingId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bookings")
        .select(ADMIN_BOOKING_SELECT)
        .eq("id", bookingId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export const ADMIN_BOOKINGS_PAGE_SIZE = 50;

/**
 * Builds the PostgREST `or` filter for the bookings search box. Booking codes are
 * the first six hex characters of the booking id, so they become an id range.
 * Names and phones are found on the profiles first (two steps, no cross-table `or`).
 * Returns null when nothing can match.
 */
const ADMIN_BOOKING_SEARCH_PROFILE_LIMIT = 60;

async function adminBookingSearchFilter(
  raw: string,
): Promise<{ filter: string | null; truncated: boolean }> {
  const needle = raw
    .trim()
    .replace(/^#/, "")
    .replace(/[%,()*\\]/g, "");
  if (!needle) return { filter: null, truncated: false };
  let truncated = false;
  const parts: string[] = [];
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(needle)) {
    parts.push(`id.eq.${needle.toLowerCase()}`);
  } else if (/^[0-9a-f]{1,8}$/i.test(needle)) {
    const hex = needle.toLowerCase();
    parts.push(
      `and(id.gte.${hex.padEnd(8, "0")}-0000-0000-0000-000000000000,id.lte.${hex.padEnd(8, "f")}-ffff-ffff-ffff-ffffffffffff)`,
    );
  }
  if (needle.length >= 2) {
    const { data: profiles, error } = await supabase
      .from("profiles")
      .select("id")
      .or(`full_name.ilike.%${needle}%,phone.ilike.%${needle}%`)
      .limit(ADMIN_BOOKING_SEARCH_PROFILE_LIMIT + 1);
    if (error) throw error;
    // One more than the limit was fetched: if it came back, the list may be incomplete.
    truncated = (profiles ?? []).length > ADMIN_BOOKING_SEARCH_PROFILE_LIMIT;
    const profileIds = (profiles ?? [])
      .slice(0, ADMIN_BOOKING_SEARCH_PROFILE_LIMIT)
      .map((row) => row.id);
    if (profileIds.length) {
      parts.push(`customer_id.in.(${profileIds.join(",")})`);
      const { data: providers, error: providersError } = await supabase
        .from("providers")
        .select("id")
        .in("profile_id", profileIds);
      if (providersError) throw providersError;
      const providerIds = (providers ?? []).map((row) => row.id);
      if (providerIds.length) parts.push(`provider_id.in.(${providerIds.join(",")})`);
    }
  }
  return { filter: parts.length ? parts.join(",") : null, truncated };
}

export function useAdminBookings(
  status?: string | string[] | { ids: string[] },
  options: {
    enabled?: boolean;
    /** Only bookings whose `field` falls in [from, to) (Cairo day switch, #767). */
    range?: { field: "start_at" | "created_at" | "status_changed_at"; from: string; to: string };
    /** Leave cancelled bookings out (the home «حصص النهارده» count does). */
    excludeCancelled?: boolean;
    /** Booking code, customer or provider name, or phone: searched on the server. */
    search?: string;
    /** Only bookings of this service category (home door slug). */
    categorySlug?: string;
    /** Zero-based page of ADMIN_BOOKINGS_PAGE_SIZE rows. */
    page?: number;
  } = {},
) {
  const { range, excludeCancelled = false, page = 0 } = options;
  const search = (options.search ?? "").trim();
  const categorySlug = options.categorySlug ?? "";
  return useQuery({
    queryKey: [
      "admin",
      "bookings",
      status ?? "all",
      range ?? null,
      excludeCancelled,
      search,
      categorySlug,
      page,
    ],
    enabled: options.enabled ?? true,
    queryFn: async (): Promise<{ items: any[]; total: number; searchTruncated: boolean }> => {
      let searchFilter: string | null = null;
      let searchTruncated = false;
      if (search) {
        const found = await adminBookingSearchFilter(search);
        searchFilter = found.filter;
        searchTruncated = found.truncated;
        if (!searchFilter) return { items: [], total: 0, searchTruncated };
      }
      const select = categorySlug
        ? ADMIN_BOOKING_SELECT.replace(
            "service:services(name_ar, name_en, slug, category:categories(slug))",
            "service:services!inner(name_ar, name_en, slug, category:categories!inner(slug))",
          )
        : ADMIN_BOOKING_SELECT;
      const from = page * ADMIN_BOOKINGS_PAGE_SIZE;
      let q: any = supabase
        .from("bookings")
        .select(select, { count: "exact" })
        .order(range?.field === "start_at" ? "start_at" : "created_at", {
          ascending: range?.field === "start_at",
        })
        .range(from, from + ADMIN_BOOKINGS_PAGE_SIZE - 1);
      if (categorySlug) q = q.eq("service.category.slug", categorySlug);
      if (searchFilter) q = q.or(searchFilter);
      if (range) q = q.gte(range.field, range.from).lt(range.field, range.to);
      if (excludeCancelled) q = q.neq("status", "cancelled" as never);
      if (status && typeof status === "object" && !Array.isArray(status)) {
        if (!status.ids.length) return { items: [], total: 0, searchTruncated };
        q = q.in("id", status.ids);
      } else if (Array.isArray(status)) q = q.in("status", status as any);
      else if (status) q = q.eq("status", status as any);
      const { data, error, count } = await q;
      if (error) throw error;
      const items = (data ?? []) as any[];
      return { items, total: count ?? items.length, searchTruncated };
    },
  });
}

export function useAdminSetBookingStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { bookingId: string; status: string; reason: string }) => {
      const { error } = await supabase.rpc("admin_set_booking_status", {
        p_booking_id: input.bookingId,
        p_status: input.status as never,
        p_reason: input.reason,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "work-queue"] });
      qc.invalidateQueries({ queryKey: ["booking", vars.bookingId] });
    },
  });
}

export function useAdminSetBookingSessionTimes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      bookingId: string;
      reason: string;
      sessionStartedAt?: string | null;
      sessionEndedAt?: string | null;
      arrivalConfirmedAt?: string | null;
    }) => {
      const { error } = await supabase.rpc("admin_set_booking_session_times", {
        p_booking_id: input.bookingId,
        p_reason: input.reason,
        p_session_started_at: input.sessionStartedAt ?? null,
        p_session_ended_at: input.sessionEndedAt ?? null,
        p_arrival_confirmed_at: input.arrivalConfirmedAt ?? null,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["booking", vars.bookingId] });
    },
  });
}

export function useLifecycleAttentionBookingIds() {
  return useQuery({
    queryKey: ["admin", "bookings-lifecycle-attention"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_bookings_needing_lifecycle_attention");
      if (error) throw error;
      return (data ?? []) as string[];
    },
  });
}

export function useUpdateBookingStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { data: updated, error } = await supabase
        .from("bookings")
        .update({ status: status as any })
        .eq("id", id)
        .select("id,status")
        .single();
      if (error) throw error;
      if (updated.id !== id || updated.status !== status) {
        throw new Error("Booking status update did not return the expected row.");
      }
      const { data: stored, error: readError } = await supabase
        .from("bookings")
        .select("id,status")
        .eq("id", id)
        .single();
      if (readError) throw readError;
      if (stored.id !== id || stored.status !== status) {
        throw new Error("Booking status did not persist.");
      }
      return stored;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "dashboard-kpis"] });
      qc.invalidateQueries({ queryKey: ["my-bookings"] });
      qc.invalidateQueries({ queryKey: ["provider-bookings"] });
    },
  });
}

export function useAdminResolveReschedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      requestId: string;
      bookingId: string;
      action: "accept" | "reject";
      reason: string;
    }) => {
      const { error } = await supabase.rpc("admin_resolve_reschedule", {
        p_request_id: input.requestId,
        p_action: input.action,
        p_reason: input.reason,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["reschedule-requests", vars.bookingId] });
      qc.invalidateQueries({ queryKey: ["admin", "bookings"] });
      qc.invalidateQueries({ queryKey: ["booking", vars.bookingId] });
      qc.invalidateQueries({ queryKey: ["provider-booking", vars.bookingId] });
    },
  });
}

export function useAdminCategories() {
  return useQuery({
    queryKey: ["admin", "categories"],
    queryFn: async () => {
      const { data, error } = await supabase.from("categories").select("*").order("sort_order");
      if (error) throw error;
      return data ?? [];
    },
  });
}

// #630: every section change goes through admin_update_category, which writes the
// admin audit log (who, when, before, after) with the admin's optional note.
type CategoryPatch = {
  is_active?: boolean;
  online_allowed?: boolean;
  name_en?: string;
  name_ar?: string;
  sort_order?: number;
};
type CategoryRow = Required<CategoryPatch> & { id: string };

async function updateCategory(
  id: string,
  patch: CategoryPatch,
  note?: string,
): Promise<CategoryRow> {
  // The generated Database types don't include this RPC yet.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase.rpc as any)("admin_update_category", {
    p_category_id: id,
    p_is_active: patch.is_active ?? null,
    p_online_allowed: patch.online_allowed ?? null,
    p_name_en: patch.name_en ?? null,
    p_name_ar: patch.name_ar ?? null,
    p_sort_order: patch.sort_order ?? null,
    p_note: note?.trim() ? note.trim() : null,
  });
  if (error) throw error;
  return data as CategoryRow;
}

function useCategoryMutation<T>(
  toPatch: (input: T) => { id: string; patch: CategoryPatch; note?: string },
  check: (row: CategoryRow, patch: CategoryPatch) => boolean,
  failure: string,
  extraKeys: string[][] = [],
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: T) => {
      const { id, patch, note } = toPatch(input);
      const row = await updateCategory(id, patch, note);
      if (!check(row, patch)) throw new Error(failure);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "categories"] });
      qc.invalidateQueries({ queryKey: ["categories"] });
      qc.invalidateQueries({ queryKey: ["admin", "audit-log"] });
      for (const key of extraKeys) qc.invalidateQueries({ queryKey: key });
    },
  });
}

export function useSetCategoryActive() {
  return useCategoryMutation(
    ({ id, active, note }: { id: string; active: boolean; note?: string }) => ({
      id,
      patch: { is_active: active },
      note,
    }),
    (row, patch) => row.is_active === patch.is_active,
    "Category active status did not persist.",
  );
}

/** Online on/off per category (e.g. music is at home only at launch). Every online path checks it. */
export function useSetCategoryOnline() {
  return useCategoryMutation(
    ({ id, online, note }: { id: string; online: boolean; note?: string }) => ({
      id,
      patch: { online_allowed: online },
      note,
    }),
    (row, patch) => row.online_allowed === patch.online_allowed,
    "Category online setting did not persist.",
    [["marketplace-services"]],
  );
}

/** Names and order of a section. */
export function useUpdateCategoryNames() {
  return useCategoryMutation(
    ({
      id,
      name_en,
      name_ar,
      sort_order,
      note,
    }: {
      id: string;
      name_en: string;
      name_ar: string;
      sort_order?: number;
      note?: string;
    }) => ({ id, patch: { name_en, name_ar, sort_order }, note }),
    (row, patch) =>
      row.name_en === patch.name_en?.trim() &&
      row.name_ar === patch.name_ar?.trim() &&
      (patch.sort_order == null || row.sort_order === patch.sort_order),
    "Category names did not persist.",
  );
}

// ---------- Services ----------
// Columns are selected explicitly (never `*`) so `deleted_at` is never
// fetched into a UI-facing query.
const SERVICE_COLUMNS =
  "id, category_id, slug, name_en, name_ar, description_en, description_ar, base_price, duration_min, pricing_model, fixed_start_time, is_active, minimum_price, maximum_price, maximum_extras_total, provider_pricing_allowed, allowed_session_durations, online_allowed, created_at, updated_at, category:categories(id, slug, name_en, name_ar, is_active, online_allowed)";

export type AdminServiceInput = {
  category_id: string;
  slug: string;
  name_en: string;
  name_ar: string;
  description_en: string | null;
  description_ar: string | null;
  base_price: number;
  duration_min: number;
  pricing_model: "hourly" | "fixed" | "per_visit";
  fixed_start_time?: string | null;
  is_active: boolean;
  minimum_price: number | null;
  maximum_price: number | null;
  maximum_extras_total: number | null;
  provider_pricing_allowed: boolean;
  allowed_session_durations: number[] | null;
};

export function useFlaggedProviderServices(serviceId: string | undefined) {
  return useQuery({
    enabled: !!serviceId,
    queryKey: ["admin", "flagged-provider-services", serviceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_services")
        .select("id, provider_id, price_override, provider:providers(profile:profiles(full_name))")
        .eq("service_id", serviceId!)
        .eq("flagged_for_review", true);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useClearProviderServiceFlag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id }: { id: string; serviceId: string }) => {
      const { data, error } = await supabase
        .from("provider_services")
        .update({ flagged_for_review: false })
        .eq("id", id)
        .select("flagged_for_review")
        .single();
      if (error) throw error;
      if (data.flagged_for_review) throw new Error("Provider service review flag did not clear.");
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["admin", "flagged-provider-services", vars.serviceId] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

// ---------- Service requirements ----------
export type AdminRequirementInput = {
  service_id: string;
  code: string;
  name_en: string;
  name_ar: string;
  description_en: string | null;
  description_ar: string | null;
  requirement_type:
    "equipment" | "supplies" | "certification" | "training" | "experience" | "other";
  required_for_provider_approval: boolean;
  required_during_booking: boolean;
  fulfillment_mode: "customer" | "provider" | "either";
  provider_extra_fee: number;
  evidence_required: boolean;
  is_active: boolean;
};

export function useAdminRequirements(serviceId: string | undefined) {
  return useQuery({
    enabled: !!serviceId,
    queryKey: ["admin", "requirements", serviceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("service_requirements")
        .select("*")
        .eq("service_id", serviceId!)
        .order("sort_order");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useCreateRequirement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AdminRequirementInput & { sort_order?: number }) => {
      const { data, error } = await supabase
        .from("service_requirements")
        .insert(input as any)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["admin", "requirements", vars.service_id] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useUpdateRequirement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      service_id,
      ...patch
    }: { id: string; service_id: string } & Partial<AdminRequirementInput>) => {
      const { data, error } = await supabase
        .from("service_requirements")
        .update(patch as any)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["admin", "requirements", vars.service_id] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useReorderRequirement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      service_id,
      first,
      second,
    }: {
      service_id: string;
      first: { id: string; sort_order: number };
      second: { id: string; sort_order: number };
    }) => {
      const { data, error } = await supabase.rpc("admin_swap_service_requirement_order", {
        p_first_id: first.id,
        p_second_id: second.id,
      });
      if (error) throw error;
      const rows = data ?? [];
      const storedFirst = rows.find((row: any) => row.id === first.id);
      const storedSecond = rows.find((row: any) => row.id === second.id);
      if (
        rows.length !== 2 ||
        storedFirst?.sort_order !== first.sort_order ||
        storedSecond?.sort_order !== second.sort_order
      ) {
        throw new Error("Requirement order swap did not persist atomically.");
      }
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["admin", "requirements", vars.service_id] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useAdminRequirementFulfillments(requirementId: string | undefined) {
  return useQuery({
    enabled: !!requirementId,
    queryKey: ["admin", "requirement-fulfillments", requirementId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_requirement_fulfillments")
        .select("*, provider:providers(profile:profiles(full_name))")
        .eq("requirement_id", requirementId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useReviewRequirementFulfillment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
      review_notes,
    }: {
      id: string;
      requirementId: string;
      status: "passed" | "failed" | "waived" | "pending";
      review_notes?: string;
    }) => {
      const { error } = await supabase
        .from("provider_requirement_fulfillments")
        .update({ status, review_notes: review_notes ?? null })
        .eq("id", id)
        .select("id")
        .single();
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["admin", "requirement-fulfillments", vars.requirementId] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useAdminEvidenceSignedUrl() {
  return useMutation({
    mutationFn: async (path: string) => {
      const { data, error } = await supabase.storage
        .from("provider-documents")
        .createSignedUrl(path, 300);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

export function useAdminServices() {
  return useQuery({
    queryKey: ["admin", "services"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("services")
        .select(SERVICE_COLUMNS)
        .order("name_en");
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * Services for admin pickers (promo scope, zone services): the catalog without QA
 * fixture rows. The full list, QA rows included, stays on the admin services page
 * (its "test data" tab) through useAdminServices.
 */
export function useAdminPickerServices() {
  return useQuery({
    queryKey: ["admin", "services"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("services")
        .select(SERVICE_COLUMNS)
        .order("name_en");
      if (error) throw error;
      return data ?? [];
    },
    select: (rows) => withoutQaCatalogServices(rows),
  });
}

export function useCreateService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AdminServiceInput) => {
      const { data, error } = await supabase
        .from("services")
        .insert(input as any)
        .select(SERVICE_COLUMNS)
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "services"] });
      qc.invalidateQueries({ queryKey: ["all-services"] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useUpdateService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...patch }: { id: string } & Partial<AdminServiceInput>) => {
      const { data, error } = await supabase
        .from("services")
        .update(patch as any)
        .eq("id", id)
        .select(SERVICE_COLUMNS)
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "services"] });
      qc.invalidateQueries({ queryKey: ["all-services"] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useSetServiceActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { data, error } = await supabase
        .from("services")
        .update({ is_active: active })
        .eq("id", id)
        .select("is_active")
        .single();
      if (error) throw error;
      if (data.is_active !== active) throw new Error("Service active status did not persist.");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "services"] });
      qc.invalidateQueries({ queryKey: ["all-services"] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useAdminDashboardKpis() {
  return useQuery({
    queryKey: ["admin", "dashboard-kpis"],
    queryFn: async () => {
      const [
        revenueRes,
        activeBookingsRes,
        pendingBookingsRes,
        activeProvidersRes,
        activeCustomersRes,
      ] = await Promise.all([
        supabase.from("payments").select("amount").eq("status", "captured"),
        supabase
          .from("bookings")
          .select("id", { count: "exact", head: true })
          .in("status", ["confirmed", "in_progress"]),
        supabase
          .from("bookings")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
        supabase
          .from("providers")
          .select("id", { count: "exact", head: true })
          .eq("is_active", true)
          .eq("is_verified", true),
        supabase
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("is_suspended", false),
      ]);
      if (revenueRes.error) throw revenueRes.error;
      if (activeBookingsRes.error) throw activeBookingsRes.error;
      if (pendingBookingsRes.error) throw pendingBookingsRes.error;
      if (activeProvidersRes.error) throw activeProvidersRes.error;
      if (activeCustomersRes.error) throw activeCustomersRes.error;

      const revenue = (revenueRes.data ?? []).reduce(
        (sum, r: any) => sum + Number(r.amount ?? 0),
        0,
      );

      return {
        revenue,
        activeBookings: activeBookingsRes.count ?? 0,
        pendingBookings: pendingBookingsRes.count ?? 0,
        activeProviders: activeProvidersRes.count ?? 0,
        activeCustomers: activeCustomersRes.count ?? 0,
      };
    },
  });
}
export function useAdminPaymentsList(query = "", status = "", page = 0) {
  const q = query.trim();
  return useQuery({
    queryKey: ["admin", "payments", "list", q, status, page],
    // Keep the shown cards mounted while a new search or page loads, so an admin's open
    // confirm/reject step on a card is not thrown away mid-action (#925 flake).
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("admin_payments_list", {
        p_query: q,
        p_status: status || null,
        p_limit: ADMIN_LIST_PAGE_SIZE,
        p_offset: page * ADMIN_LIST_PAGE_SIZE,
      });
      if (error) throw error;
      const row = data as { total: number; items: unknown[] };
      return { total: Number(row.total ?? 0), items: row.items ?? [] };
    },
  });
}

/** Booking ids whose cash share is already on the provider ledger (admin can read all rows). */
export function useAdminCashLedgerBookings(bookingIds: string[]) {
  const ids = [...new Set(bookingIds.filter(Boolean))].sort();
  return useQuery({
    queryKey: ["admin", "cash-ledger-bookings", ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_ledger_entries")
        .select("booking_id")
        .eq("kind", "cash_collected_platform_share")
        .in("booking_id", ids);
      if (error) throw error;
      return new Set((data ?? []).map((r) => r.booking_id as string));
    },
  });
}

/**
 * For a cash booking completed before the ledger started: records that the provider
 * collected the cash, so Famy's share is added to the provider's account. The server
 * checks the booking is completed, paid in cash and not already recorded.
 */
export function useRecordHistoricCash() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ bookingId, reason }: { bookingId: string; reason: string }) => {
      const { error } = await supabase.rpc("admin_record_historic_cash_collected", {
        p_booking_id: bookingId,
        p_reason: reason,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "cash-ledger-bookings"] });
      qc.invalidateQueries({ queryKey: ["admin", "payments"] });
      qc.invalidateQueries({ queryKey: ["admin-finance-summary"] });
      qc.invalidateQueries({ queryKey: ["admin-finance-providers"] });
      invalidateAdminPaymentQueue(qc);
    },
  });
}

/** Records that a cancelled booking's payment was sent back to the customer. */
export function useRecordPaymentRefund() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ paymentId, reference }: { paymentId: string; reference: string }) => {
      const { error } = await supabase.rpc("admin_record_payment_refund", {
        p_payment_id: paymentId,
        p_reference: reference,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "payments"] });
      qc.invalidateQueries({ queryKey: ["admin-finance-summary"] });
      invalidateAdminPaymentQueue(qc);
    },
  });
}

export type AdminCustomerFilter = "all" | "active" | "suspended" | "has_bookings" | "no_bookings";

export function useAdminCustomers(filter: AdminCustomerFilter = "all", query = "", page = 0) {
  const q = query.trim();
  return useQuery({
    queryKey: ["admin", "customers", filter, q, page],
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as any)("admin_customers_list", {
        p_query: q,
        p_filter: filter,
        p_limit: ADMIN_LIST_PAGE_SIZE,
        p_offset: page * ADMIN_LIST_PAGE_SIZE,
      });
      if (error) throw error;
      const row = data as { total: number; items: unknown[] };
      return { total: Number(row.total ?? 0), items: row.items ?? [] };
    },
  });
}

export function useAdminIdentityConflicts() {
  return useQuery({
    queryKey: ["admin", "identity-conflicts"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("admin_identity_conflicts")
        .select("*")
        .order("issue_code");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useAdminCustomer(id: string) {
  return useQuery({
    queryKey: ["admin", "customer", id],
    queryFn: async () => {
      const { data: identityRows, error: identityError } = await supabase.rpc(
        "admin_customer_identity_ids",
      );
      if (identityError) throw identityError;
      if (!(identityRows ?? []).some((row) => row.user_id === id)) {
        return { profile: null, bookings: [], payments: [] };
      }
      const { data: profile, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      const { data: bookings, error: bookingsError } = await supabase
        .from("bookings")
        .select("id, status, start_at, price_total, carried_fees_amount")
        .eq("customer_id", id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (bookingsError) throw bookingsError;
      const { data: payments, error: paymentsError } = await supabase
        .from("payments")
        .select("id, booking_id, method, amount, status, created_at")
        .eq("customer_id", id)
        .order("created_at", { ascending: false })
        .limit(50);
      if (paymentsError) throw paymentsError;
      return {
        profile,
        bookings: bookings ?? [],
        payments: payments ?? [],
      };
    },
    enabled: !!id,
  });
}

export function useAdminCustomerWallet(customerId: string) {
  return useQuery({
    queryKey: ["admin", "customer", customerId, "wallet"],
    queryFn: async () => {
      const { data: identityRows, error: identityError } = await supabase.rpc(
        "admin_customer_identity_ids",
      );
      if (identityError) throw identityError;
      if (!(identityRows ?? []).some((row) => row.user_id === customerId)) {
        return { available: 0, entries: [] as AdminCustomerWalletEntry[] };
      }
      const { data: balanceRows, error: balanceError } = await (supabase.rpc as any)(
        "customer_wallet_balances",
        { p_customer_id: customerId },
      );
      if (balanceError) throw balanceError;
      const balanceRow = Array.isArray(balanceRows) ? balanceRows[0] : balanceRows;
      const { data: entries, error: entriesError } = await supabase
        .from("customer_wallet_entries" as never)
        .select("id, direction, amount, reason, booking_id, created_at, metadata")
        .eq("customer_id", customerId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (entriesError) throw entriesError;
      return {
        available: Number((balanceRow as { available_amount?: number })?.available_amount ?? 0),
        entries: (entries ?? []) as AdminCustomerWalletEntry[],
      };
    },
    enabled: !!customerId,
  });
}

export type AdminCustomerWalletEntry = {
  id: string;
  direction: string;
  amount: number;
  reason: string;
  booking_id: string | null;
  created_at: string;
  metadata: { admin_reason?: string } | null;
};

export function useSetCustomerSuspended() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, suspended }: { id: string; suspended: boolean }) => {
      const { data, error } = await supabase
        .from("profiles")
        .update({ is_suspended: suspended })
        .eq("id", id)
        .select("is_suspended")
        .single();
      if (error) throw error;
      if (data.is_suspended !== suspended)
        throw new Error("Customer suspension status did not persist.");
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["admin", "customer", vars.id] });
      qc.invalidateQueries({ queryKey: ["admin", "customers"] });
      qc.invalidateQueries({ queryKey: ["admin", "dashboard-kpis"] });
    },
  });
}

// ---------- Zones ----------
export type ZonePoint = { lat: number; lng: number };

export type AdminZoneInput = {
  name_en: string;
  name_ar: string;
  travel_fee: number;
  is_active: boolean;
} & (
  | {
      boundary_type: "polygon";
      polygon: ZonePoint[];
      center_lat: null;
      center_lng: null;
      radius_km: null;
    }
  | {
      boundary_type: "circle";
      polygon: null;
      center_lat: number;
      center_lng: number;
      radius_km: number;
    }
);

export function useAdminZones() {
  return useQuery({
    queryKey: ["admin", "zones"],
    queryFn: async () => {
      const { data, error } = await supabase.from("zones").select("*").order("name_en");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useAllZoneCombinations() {
  return useQuery({
    queryKey: ["admin", "zone-combinations"],
    queryFn: async () => {
      const { data, error } = await supabase.from("zone_combinations").select("zone_a, zone_b");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useSyncZoneCombinations() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ zoneId, partnerIds }: { zoneId: string; partnerIds: string[] }) => {
      const { error } = await supabase.rpc("admin_sync_zone_combinations", {
        p_zone_id: zoneId,
        p_partner_zone_ids: partnerIds,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "zone-combinations"] });
    },
  });
}

export function useCreateZone() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AdminZoneInput) => {
      const { data, error } = await supabase
        .from("zones")
        .insert(input as any)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "zones"] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useUpdateZone() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...patch }: { id: string } & Partial<AdminZoneInput>) => {
      const { data, error } = await supabase
        .from("zones")
        .update(patch as any)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "zones"] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useSetZoneActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { data, error } = await supabase
        .from("zones")
        .update({ is_active: active })
        .eq("id", id)
        .select("is_active")
        .single();
      if (error) throw error;
      if (data.is_active !== active) throw new Error("Zone active status did not persist.");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "zones"] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useCheckZoneOverlap() {
  return useMutation({
    mutationFn: async ({
      polygon,
      excludeZoneId,
    }: {
      polygon: ZonePoint[];
      excludeZoneId?: string;
    }) => {
      const { data, error } = await supabase.rpc("check_zone_overlap", {
        p_polygon: polygon as any,
        p_exclude_zone_id: excludeZoneId ?? undefined,
      });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useTestPointInZone() {
  return useMutation({
    mutationFn: async ({ lat, lng }: { lat: number; lng: number }) => {
      const { data, error } = await supabase.rpc("resolve_zone", { p_lat: lat, p_lng: lng });
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
}

export function useZoneServiceCoverage(zoneId: string | undefined) {
  return useQuery({
    enabled: !!zoneId,
    queryKey: ["admin", "zone-services", zoneId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("zone_services")
        .select("service_id")
        .eq("zone_id", zoneId!);
      if (error) throw error;
      return new Set((data ?? []).map((r) => r.service_id));
    },
  });
}

export function useSetZoneService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      zoneId,
      serviceId,
      enabled,
    }: {
      zoneId: string;
      serviceId: string;
      enabled: boolean;
    }) => {
      if (enabled) {
        const { error } = await supabase
          .from("zone_services")
          .insert({ zone_id: zoneId, service_id: serviceId })
          .select("zone_id")
          .single();
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("zone_services")
          .delete()
          .eq("zone_id", zoneId)
          .eq("service_id", serviceId)
          .select("zone_id")
          .single();
        if (error) throw error;
      }
    },
    onMutate: async (vars) => {
      const key = ["admin", "zone-services", vars.zoneId] as const;
      const previous = qc.getQueryData<Set<string>>(key);
      const next = new Set(previous ?? []);
      if (vars.enabled) next.add(vars.serviceId);
      else next.delete(vars.serviceId);
      qc.setQueryData(key, next);
      await qc.cancelQueries({ queryKey: key });
      return { key, previous };
    },
    onError: (_error, _vars, context) => {
      if (context) qc.setQueryData(context.key, context.previous);
    },
    onSettled: (_d, _error, vars) => {
      qc.invalidateQueries({ queryKey: ["admin", "zone-services", vars.zoneId] });
      invalidateCustomerMarketplaceQueries(qc);
    },
  });
}

export function useZoneProviderCoverage(zoneId: string | undefined) {
  return useQuery({
    enabled: !!zoneId,
    queryKey: ["admin", "zone-providers", zoneId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("zone_providers")
        .select("provider_id")
        .eq("zone_id", zoneId!);
      if (error) throw error;
      return new Set((data ?? []).map((r) => r.provider_id));
    },
  });
}

export function useSetZoneProvider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      zoneId,
      providerId,
      enabled,
    }: {
      zoneId: string;
      providerId: string;
      enabled: boolean;
    }) => {
      if (enabled) {
        const { error } = await supabase
          .from("zone_providers")
          .insert({ zone_id: zoneId, provider_id: providerId })
          .select("zone_id")
          .single();
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("zone_providers")
          .delete()
          .eq("zone_id", zoneId)
          .eq("provider_id", providerId)
          .select("zone_id")
          .single();
        if (error) throw error;
      }
    },
    onMutate: async (vars) => {
      const key = ["admin", "zone-providers", vars.zoneId] as const;
      const previous = qc.getQueryData<Set<string>>(key);
      const next = new Set(previous ?? []);
      if (vars.enabled) next.add(vars.providerId);
      else next.delete(vars.providerId);
      qc.setQueryData(key, next);
      await qc.cancelQueries({ queryKey: key });
      return { key, previous };
    },
    onError: (_error, _vars, context) => {
      if (context) qc.setQueryData(context.key, context.previous);
    },
    onSettled: (_d, _error, vars) => {
      qc.invalidateQueries({ queryKey: ["admin", "zone-providers", vars.zoneId] });
      invalidateCustomerMarketplaceQueries(qc, vars.providerId);
    },
  });
}

// ---------- Notification campaigns ----------
export type CampaignTarget =
  | "customers"
  | "providers"
  | "all"
  | "customers_online"
  | "customers_in_person"
  | "providers_tutoring"
  | "providers_babysitting";

export function useAdminCampaigns() {
  return useQuery({
    queryKey: ["admin", "campaigns"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notification_campaigns")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useAdminCampaignDeliveryCount(campaignId: string | undefined) {
  return useQuery({
    enabled: !!campaignId,
    queryKey: ["admin", "campaign-deliveries", campaignId],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("notifications")
        .select("*", { count: "exact", head: true })
        .eq("campaign_id", campaignId!);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export function usePreviewCampaignAudience() {
  return useMutation({
    mutationFn: async (target: CampaignTarget) => {
      const { data, error } = await supabase.rpc("admin_preview_campaign_audience", {
        p_target: target,
      });
      if (error) throw error;
      return data as number;
    },
  });
}

export function useCreateCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      title_en: string;
      title_ar: string;
      body_en: string;
      body_ar: string;
      target: CampaignTarget;
      channel_push: boolean;
      scheduled_for: string | null;
    }) => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("notification_campaigns")
        .insert({ ...input, created_by: user?.id })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "campaigns"] }),
  });
}

export function useActivateCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const { error } = await supabase.rpc("admin_activate_campaign", {
        p_campaign_id: campaignId,
      });
      if (error) throw error;
      const { data: stored, error: readError } = await supabase
        .from("notification_campaigns")
        .select("status,scheduled_for")
        .eq("id", campaignId)
        .single();
      if (readError) throw readError;
      const scheduledFor = stored.scheduled_for ? new Date(stored.scheduled_for).getTime() : null;
      const expectedStatus = scheduledFor && scheduledFor > Date.now() ? "scheduled" : "sent";
      if (stored.status !== expectedStatus) throw new Error("Campaign activation did not persist.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "campaigns"] }),
  });
}

export function useCancelCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const { error } = await supabase.rpc("admin_cancel_campaign", { p_campaign_id: campaignId });
      if (error) throw error;
      const { data: stored, error: readError } = await supabase
        .from("notification_campaigns")
        .select("status")
        .eq("id", campaignId)
        .single();
      if (readError) throw readError;
      if (stored.status !== "cancelled") throw new Error("Campaign cancellation did not persist.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "campaigns"] }),
  });
}

// ---------- Booking reminder rules ----------
export function useAdminReminderRules() {
  return useQuery({
    queryKey: ["admin", "reminder-rules"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("booking_reminder_rules")
        .select("*")
        .order("lead_minutes", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useCreateReminderRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (leadMinutes: number) => {
      const { data, error } = await supabase
        .from("booking_reminder_rules")
        .insert({ lead_minutes: leadMinutes })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "reminder-rules"] }),
  });
}

export function useSetReminderRuleActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { data, error } = await supabase
        .from("booking_reminder_rules")
        .update({ is_active: active })
        .eq("id", id)
        .select("is_active")
        .single();
      if (error) throw error;
      if (data.is_active !== active)
        throw new Error("Reminder rule active status did not persist.");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "reminder-rules"] }),
  });
}
