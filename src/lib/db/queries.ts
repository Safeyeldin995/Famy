import type { AvatarStyle } from "@/lib/avatar/avatarStyle";
import { containsAbusiveLanguage } from "@/lib/chat/abuseFilter";
import { slotLookupCalendar } from "@/components/famio/customerDates";
import {
  buildCandidateSlots,
  buildOvernightSlots,
  overnightEnd,
  slotClock,
} from "@/lib/booking/freeSlots";
/**
 * Famy data-access layer.
 *
 * All Supabase reads/writes are routed through this module so routes stay
 * unaware of the backend transport. Replace mock imports with these hooks.
 */
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ensureProviderBookingSettings,
  providerBookingSettingsQueryKey,
} from "@/lib/booking/providerBookingSettingsQuery";
import {
  parseBookingExpirySettings,
  slotMinNoticeHours,
  type SlotNoticePolicy,
} from "@/lib/booking/pending-expiry";
import { supabase } from "@/integrations/supabase/client";
import {
  CUSTOMER_MARKETPLACE_REFETCH_MS,
  customerMarketplaceRefetchInterval,
} from "@/lib/db/marketplace-cache";
import { mapBookingRpcError } from "@/lib/booking/errors";
import {
  completeCreateBookingResult,
  createBookingFetcher,
} from "@/lib/booking/create-booking-result";
import type { Database } from "@/integrations/supabase/types";
import { useAuth } from "@/lib/auth/useAuth";
import type { MarketplaceViewer } from "@/lib/auth/marketplaceViewer";
import { marketplaceSearchRetry } from "@/lib/catalog/marketplaceSearchError";
import {
  ADDRESSES_QUERY_ROOT,
  ADDRESS_QUERY_ROOT,
  DEFAULT_ADDRESS_QUERY_ROOT,
  addressQueryKey,
  addressesQueryKey,
  defaultAddressQueryKey,
} from "@/lib/db/address-query-keys";
import { isClosedBetaCategorySlug } from "@/lib/catalog/closedBetaCategories";
import { TEACHING_CATEGORY_SLUGS } from "@/lib/tutoring/teachingCapabilities";
import { isQaCatalogService, isQaCatalogSlug } from "@/lib/catalog/qaCatalog";
import { selectMarketplaceProviderRows } from "@/lib/db/marketplaceProviderRows";

type Tables = Database["public"]["Tables"];

// ---------- My Profile (real Supabase session + profiles table — replaces
// the old Zustand-only `authed`/`profile.name` pattern) ----------
export function useMyProfile() {
  return useQuery({
    queryKey: ["my-profile"],
    queryFn: async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return null;
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    /** `avatar_style`: «النوع» when an account finishing sign-up has none yet. */
    mutationFn: async (input: { full_name: string; avatar_style?: AvatarStyle }) => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error("auth required");
      const { data, error } = await supabase
        .from("profiles")
        .update(
          input.avatar_style
            ? { full_name: input.full_name, avatar_style: input.avatar_style }
            : { full_name: input.full_name },
        )
        .eq("id", user.id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["my-profile"] });
    },
  });
}

export function useUpdateProfileDateOfBirth() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { date_of_birth: string }) => {
      const {
        data: { user },
        error: userErr,
      } = await supabase.auth.getUser();
      if (userErr || !user) throw new Error("auth required");
      const { data, error } = await supabase
        .from("profiles")
        .update({ date_of_birth: input.date_of_birth } as never)
        .eq("id", user.id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["my-profile"] });
    },
  });
}

export type AddressLabel = "home" | "work" | "family" | "other";

export type AddressInput = {
  label: AddressLabel;
  custom_label?: string | null;
  city: string;
  area?: string | null;
  street: string;
  building?: string | null;
  floor?: string | null;
  apartment?: string | null;
  compound?: string | null;
  landmark?: string | null;
  access_notes?: string | null;
  lat?: number | null;
  lng?: number | null;
  is_default?: boolean;
};

// line1/line2 are legacy required-for-compat columns nothing in the UI
// reads anymore — derived here so every write still satisfies the schema.
function toAddressRow(input: AddressInput) {
  const line2Parts = [input.compound, input.building, input.apartment, input.access_notes].filter(
    (v): v is string => !!v && v.trim().length > 0,
  );
  return {
    label: input.label,
    custom_label: input.label === "other" ? input.custom_label?.trim() || null : null,
    city: input.city,
    area: input.area ?? null,
    street: input.street,
    building: input.building ?? null,
    floor: input.floor ?? null,
    apartment: input.apartment ?? null,
    compound: input.compound ?? null,
    landmark: input.landmark ?? null,
    access_notes: input.access_notes ?? null,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    line1: input.street,
    line2: line2Parts.length > 0 ? line2Parts.join(" · ") : null,
  };
}

export function useCreateAddress() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AddressInput) => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error("auth required");
      const { data, error } = await supabase
        .from("addresses")
        .insert({ ...toAddressRow(input), user_id: user.id, is_default: input.is_default ?? false })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (_data, _input, _ctx) => {
      qc.invalidateQueries({ queryKey: [ADDRESSES_QUERY_ROOT] });
      qc.invalidateQueries({ queryKey: [DEFAULT_ADDRESS_QUERY_ROOT] });
    },
  });
}

export function useUpdateAddress() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AddressInput & { id: string }) => {
      const { data, error } = await supabase
        .from("addresses")
        .update(toAddressRow(input))
        .eq("id", input.id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [ADDRESSES_QUERY_ROOT] });
      qc.invalidateQueries({ queryKey: [ADDRESS_QUERY_ROOT] });
      qc.invalidateQueries({ queryKey: [DEFAULT_ADDRESS_QUERY_ROOT] });
    },
  });
}

export function useDeleteAddress() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("addresses").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_data, _input, _ctx) => {
      qc.invalidateQueries({ queryKey: [ADDRESSES_QUERY_ROOT] });
      qc.invalidateQueries({ queryKey: [DEFAULT_ADDRESS_QUERY_ROOT] });
    },
  });
}

export function useSetDefaultAddress() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("addresses").update({ is_default: true }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_data, _input, _ctx) => {
      qc.invalidateQueries({ queryKey: [ADDRESSES_QUERY_ROOT] });
      qc.invalidateQueries({ queryKey: [DEFAULT_ADDRESS_QUERY_ROOT] });
    },
  });
}

export function useAddress(id: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    enabled: !!id && !!user,
    queryKey: user && id ? addressQueryKey(user.id, id) : [ADDRESS_QUERY_ROOT, "anonymous", id],
    queryFn: async () => {
      if (!user || !id) return null;
      const { data, error } = await supabase
        .from("addresses")
        .select("*")
        .eq("id", id)
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

// Single default (or most-recent) address for display purposes — e.g. the
// location chip on Home and the "Addresses" row on Profile. Replaces the old
// Zustand `profile.compound` read (no display should depend on local-only
// state per Sprint 1 Phase 2 adjustment #1).
export function useDefaultAddress() {
  const { user } = useAuth();
  return useQuery({
    enabled: !!user,
    queryKey: user ? defaultAddressQueryKey(user.id) : [DEFAULT_ADDRESS_QUERY_ROOT, "anonymous"],
    queryFn: async () => {
      if (!user) return null;
      const { data, error } = await supabase
        .from("addresses")
        .select("*")
        .eq("user_id", user.id)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

// ---------- Zones ----------
// Resolves an address's coordinates to the nearest active zone (or none, if
// the point falls outside every active zone's radius) — server-side only,
// via the resolve_zone() RPC (haversine center+radius, no PostGIS on this
// project). This is purely informational for the UI; the same resolution
// runs again, authoritatively, inside the booking-creation DB trigger.
export function useResolveZone(lat: number | null | undefined, lng: number | null | undefined) {
  return useQuery({
    enabled: lat != null && lng != null,
    queryKey: ["resolve-zone", lat, lng],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("resolve_zone", { p_lat: lat!, p_lng: lng! });
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
}

// ---------- Categories ----------
export function useCategories() {
  return useQuery({
    queryKey: ["categories"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("categories")
        .select("*")
        .eq("is_active", true)
        .order("sort_order");
      if (error) throw error;
      return (data ?? [])
        .filter((row) => !isQaCatalogSlug(row.slug))
        .filter((row) => isClosedBetaCategorySlug(row.slug));
    },
  });
}

// ---------- Providers ----------
async function marketplaceRowsWithPackages(rows: any[]) {
  if (!rows.length) return [];
  const { data, error } = await supabase
    .from("services")
    .select("id, pricing_model, duration_min, fixed_start_time")
    .in("id", [...new Set(rows.map((row) => row.service_id))]);
  if (error) throw error;
  return rows.map((row) =>
    marketplaceRow(
      row,
      data?.find((service) => service.id === row.service_id),
    ),
  );
}

function marketplaceRow(
  row: any,
  packageService?: { pricing_model: string; duration_min: number; fixed_start_time: string | null },
) {
  return {
    id: row.id,
    bio_en: row.bio_en,
    bio_ar: row.bio_ar,
    hourly_rate: row.hourly_rate,
    years_experience: row.years_experience,
    languages: row.languages,
    city: row.city,
    is_top_pro: row.is_top_pro,
    is_verified: row.is_verified,
    response_time_min: row.response_time_min,
    profile: {
      full_name: row.full_name,
      avatar_url: row.avatar_url,
      avatar_style: row.avatar_style ?? null,
    },
    ratings: { rating_avg: row.rating_avg, rating_count: row.rating_count },
    trust: { score: row.trust_score },
    services: [
      {
        status: "approved",
        service: {
          ...packageService,
          id: row.service_id,
          slug: row.service_slug,
          name_en: row.service_name_en,
          name_ar: row.service_name_ar,
          category: { slug: row.category_slug },
        },
      },
    ],
  };
}

async function safeProviderDetails(providerId: string) {
  const { data, error } = await supabase.rpc("marketplace_provider_details", {
    p_provider_id: providerId,
  });
  if (error) throw error;
  return data?.[0] ? (await marketplaceRowsWithPackages([data[0]]))[0] : null;
}

/**
 * Provider summary for a booking page. The marketplace details RPC is for
 * customers browsing and refuses provider accounts, so a tutor opening their own
 * lesson (or a dual-role account) falls back to the participant-only card.
 * A failure here never breaks the booking page.
 */
export async function bookingProviderForPage(
  bookingId: string,
  providerId: string,
  opts?: { viewerIsProvider?: boolean },
) {
  // The tutor viewing their own booking skips the customer-only RPC (it answers 403).
  if (!opts?.viewerIsProvider) {
    try {
      const details = await safeProviderDetails(providerId);
      if (details) return details;
    } catch {
      // fall through to the participant card
    }
  }
  const { data, error } = await supabase.rpc(
    "booking_provider_card" as never,
    {
      p_booking_id: bookingId,
    } as never,
  );
  if (error) return null;
  const row = (
    data as Array<{
      provider_id: string;
      full_name: string | null;
      avatar_url: string | null;
      avatar_style?: string | null;
      rating_avg: number | string | null;
      rating_count: number | string | null;
    }> | null
  )?.[0];
  if (!row) return null;
  return {
    id: row.provider_id,
    profile: {
      full_name: row.full_name,
      avatar_url: row.avatar_url,
      avatar_style: row.avatar_style ?? null,
    },
    ratings: {
      rating_avg: Number(row.rating_avg ?? 0),
      rating_count: Number(row.rating_count ?? 0),
    },
    services: [],
  };
}

export function useProviders(
  opts: {
    categorySlug?: string;
    serviceId?: string;
    addressId?: string;
    serviceMode?: "in_person" | "online";
    limit?: number;
    /** Signed-out visitors: the area they picked (anon-safe guest search, public fields only). */
    guestZoneId?: string | null;
  } = {},
) {
  return useQuery({
    queryKey: ["providers", opts],
    retry: marketplaceSearchRetry,
    refetchInterval: customerMarketplaceRefetchInterval,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const args: { p_service_id?: string; p_address_id?: string; p_service_mode?: string } = {};
      if (opts.serviceId) args.p_service_id = opts.serviceId;
      if (opts.addressId && opts.serviceMode !== "online") args.p_address_id = opts.addressId;
      if (opts.serviceMode) args.p_service_mode = opts.serviceMode;
      const { data: auth } = await supabase.auth.getSession();
      if (!auth.session) {
        // Guests never call the customer-only search; without an area there is nothing to show.
        if (!opts.guestZoneId || opts.serviceMode === "online") return [];
        const { data, error } = await supabase.rpc(
          "guest_search_marketplace_providers" as never,
          {
            p_zone_id: opts.guestZoneId,
            p_service_id: opts.serviceId ?? null,
          } as never,
        );
        if (error) throw error;
        return marketplaceRowsWithPackages(
          selectMarketplaceProviderRows((data ?? []) as any[], opts),
        );
      }
      const { data, error } = await supabase.rpc("search_marketplace_providers", args as never);
      if (error) throw error;
      return marketplaceRowsWithPackages(selectMarketplaceProviderRows(data ?? [], opts));
    },
  });
}

export function useProvider(
  id: string | undefined,
  addressId?: string,
  serviceMode: "in_person" | "online" = "in_person",
  guestZoneId?: string | null,
) {
  return useQuery({
    enabled: !!id,
    queryKey: ["provider", id, addressId, serviceMode, guestZoneId ?? null],
    retry: marketplaceSearchRetry,
    refetchInterval: customerMarketplaceRefetchInterval,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const args: { p_provider_id: string; p_address_id?: string; p_service_mode?: string } = {
        p_provider_id: id!,
        p_service_mode: serviceMode,
      };
      if (addressId && serviceMode !== "online") args.p_address_id = addressId;
      const { data: auth } = await supabase.auth.getSession();
      if (!auth.session) {
        if (!guestZoneId || serviceMode === "online") return null;
        const { data, error } = await supabase.rpc(
          "guest_marketplace_provider_details" as never,
          {
            p_provider_id: id!,
            p_zone_id: guestZoneId,
          } as never,
        );
        if (error) throw error;
        const rows = (data ?? []) as any[];
        return rows[0] ? (await marketplaceRowsWithPackages([rows[0]]))[0] : null;
      }
      const { data, error } = await supabase.rpc("marketplace_provider_details", args as never);
      if (error) throw error;
      return data?.[0] ? (await marketplaceRowsWithPackages([data[0]]))[0] : null;
    },
  });
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * A provider's public card for a signed-out visitor who has not chosen an area, or whose
 * area the provider does not serve. It asks `guest_marketplace_provider_details` for the
 * provider's own areas (public in `zone_providers`), so it shows only what a guest in one of
 * those areas already sees. `null` is one answer for all of: no such provider, hidden,
 * suspended, rejected or not bookable now. The page must not tell them apart.
 */
export function useGuestPublicProvider(id: string | undefined, enabled: boolean) {
  return useQuery({
    enabled: enabled && !!id,
    queryKey: ["guest-public-provider", id],
    queryFn: async () => {
      if (!UUID.test(id!)) return null;
      const { data: zones, error } = await supabase
        .from("zone_providers")
        .select("zone_id")
        .eq("provider_id", id!);
      if (error) throw error;
      for (const { zone_id } of zones ?? []) {
        const { data, error: cardError } = await supabase.rpc(
          "guest_marketplace_provider_details" as never,
          { p_provider_id: id!, p_zone_id: zone_id } as never,
        );
        if (cardError) throw cardError;
        const row = ((data ?? []) as any[])[0];
        if (row) return marketplaceRow(row);
      }
      return null;
    },
  });
}

/**
 * Online tutors for the website directory. Customers use the customer search;
 * signed-out visitors use the anon-safe `guest_search_online_tutors` (read-only, #560).
 * Nothing is asked until the viewer is known, and never the customer-only RPC for an
 * admin or provider account (it refuses them with 42501): the page shows a notice instead.
 */
export function useOnlineTutors(
  limit: number,
  { viewer, userId }: { viewer: MarketplaceViewer; userId: string | null },
) {
  const audience = viewer === "guest" ? "guest" : "customer";
  return useQuery({
    // "unknown" (roles could not be read) lets the server decide; its 42501 shows the notice.
    enabled: viewer === "guest" || viewer === "customer" || viewer === "unknown",
    queryKey: ["online-tutors", audience, userId, limit],
    retry: marketplaceSearchRetry,
    refetchInterval: customerMarketplaceRefetchInterval,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      // A request carries the client's session at call time, not React state: without one
      // the customer RPC would go out with the anon key only, so read the public list instead.
      const { data: auth } = await supabase.auth.getSession();
      const asCustomer = audience === "customer" && !!auth.session;
      const { data, error } = asCustomer
        ? await supabase.rpc("search_marketplace_providers", { p_service_mode: "online" } as never)
        : await supabase.rpc("guest_search_online_tutors" as never);
      if (error) throw error;
      return marketplaceRowsWithPackages(
        selectMarketplaceProviderRows((data ?? []) as any[], {
          categorySlugs: TEACHING_CATEGORY_SLUGS,
          limit,
        }),
      );
    },
  });
}

/** One online tutor's card for a signed-out visitor (same anon-safe source as the directory). */
export function useGuestOnlineTutor(id: string | undefined) {
  return useQuery({
    enabled: !!id,
    queryKey: ["guest-online-tutor", id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("guest_search_online_tutors" as never);
      if (error) throw error;
      const rows = selectMarketplaceProviderRows(
        ((data ?? []) as any[]).filter((row) => row.id === id),
        { categorySlugs: TEACHING_CATEGORY_SLUGS, limit: 1 },
      );
      return rows.length ? (await marketplaceRowsWithPackages(rows))[0] : null;
    },
  });
}

/**
 * Services this provider can actually be booked for right now (the same
 * eligibility the booking trigger enforces). `null` means "unknown" (still
 * loading, preview, or failed) so callers fall back to the approved list.
 */
export function useBookableServiceIds(
  providerId: string | undefined,
  addressId?: string,
  serviceMode: "in_person" | "online" = "in_person",
  enabled = true,
) {
  // Signed-in only: a guest has no addresses and the RPC refuses them (401).
  const { user } = useAuth();
  return useQuery({
    enabled: enabled && !!user && !!providerId,
    // Signed-out visitors and providers get a permission error; don't retry it.
    retry: false,
    queryKey: ["bookable-services", providerId, addressId ?? null, serviceMode],
    queryFn: async () => {
      const args: { p_provider_id: string; p_address_id?: string; p_service_mode?: string } = {
        p_provider_id: providerId!,
        p_service_mode: serviceMode,
      };
      if (addressId && serviceMode !== "online") args.p_address_id = addressId;
      const { data, error } = await supabase.rpc(
        "marketplace_provider_bookable_services",
        args as never,
      );
      if (error) throw error;
      return new Map(
        (data ?? []).map((row) => [row.service_id, row.effective_price as number | null]),
      );
    },
  });
}

export function useMarketplaceServices(categorySlug?: string | readonly string[]) {
  return useQuery({
    queryKey: ["marketplace-services", categorySlug ?? "all"],
    queryFn: async () => {
      let query = supabase
        .from("services")
        .select(
          "id,slug,name_en,name_ar,pricing_model,duration_min,fixed_start_time,online_allowed,category:categories!inner(slug,name_en,name_ar,is_active,online_allowed)",
        )
        .eq("is_active", true)
        // A switched-off category (e.g. school tutoring at launch) offers nothing to customers.
        .eq("category.is_active", true)
        .is("deleted_at", null)
        .order("name_en");
      if (typeof categorySlug === "string") query = query.eq("category.slug", categorySlug);
      else if (categorySlug?.length) query = query.in("category.slug", [...categorySlug]);
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? [])
        .filter((row) => !isQaCatalogService(row))
        .filter((row) => isClosedBetaCategorySlug(row.category?.slug));
    },
  });
}

// ---------- Avatars ----------
// Single shared resolver for the private `avatars` storage bucket. Reused
// everywhere an avatar is displayed (customer/provider cards, profile
// screens, booking detail) instead of duplicating the signing logic that
// previously existed only in pro.profile.tsx. The bucket stays private —
// this does not change the security model, it only makes the existing
// signed-URL pattern consistent everywhere.
//
// `raw` is whatever is stored in `avatar_url`: null/undefined (no avatar),
// a full http(s) URL (external fallback, e.g. pravatar — already public,
// returned as-is), or a private storage path (needs signing).
export function useAvatarUrl(raw: string | null | undefined) {
  return useQuery({
    enabled: !!raw,
    // Re-sign automatically once the previous URL's 1-hour expiry is close,
    // rather than only on mount — this is the actual root cause fix for the
    // "sometimes shows old/broken image" glitch (Issue #4): a signed URL
    // rendered once and never refreshed will 403 after an hour with no
    // visible error, which reads as a random flicker.
    queryKey: ["avatar-url", raw],
    staleTime: 45 * 60 * 1000, // refetch a fresh signed URL after 45 min, before the 1h expiry hits
    queryFn: async () => {
      if (!raw) return null;
      if (raw.startsWith("http")) return raw;
      const { data, error } = await supabase.storage.from("avatars").createSignedUrl(raw, 60 * 60);
      if (error) throw error;
      return data?.signedUrl ?? null;
    },
  });
}

// ---------- Availability ----------
const ACTIVE_BOOKING_STATUSES = [
  "pending",
  "confirmed",
  "on_the_way",
  "arrived",
  "arrival_confirmed",
  "in_progress",
  "completion_requested",
] as const;

type ProviderBookingSettings = {
  /** Only booking_scheduling_settings returns it; the marketplace lookup has no row for an inactive provider. */
  is_active?: boolean;
  vacation_mode: boolean;
  min_notice_hours: number;
  max_advance_days: number;
  buffer_minutes: number;
};

async function fetchProviderBookingSettings(
  providerId: string,
  opts?: { serviceId?: string; addressId?: string; serviceMode?: "in_person" | "online" },
): Promise<ProviderBookingSettings | null> {
  const args: {
    p_provider_id: string;
    p_service_id?: string;
    p_address_id?: string;
    p_service_mode?: string;
  } = {
    p_provider_id: providerId,
  };
  if (opts?.serviceId) args.p_service_id = opts.serviceId;
  if (opts?.addressId) args.p_address_id = opts.addressId;
  if (opts?.serviceMode) args.p_service_mode = opts.serviceMode;
  const { data, error } = await supabase.rpc("marketplace_provider_booking_settings", args);
  if (error) throw error;
  return data?.[0] ?? null;
}

/**
 * The scheduling settings check_booking_slot uses for an existing booking (issue #934).
 * Only that booking's customer or provider may read them, and they do not depend on the
 * provider still passing today's marketplace checks, so a reschedule still finds slots.
 */
async function fetchBookingSchedulingSettings(
  bookingId: string,
): Promise<ProviderBookingSettings | null> {
  const { data, error } = await supabase.rpc("booking_scheduling_settings", {
    p_booking_id: bookingId,
  });
  if (error) throw error;
  return data?.[0] ?? null;
}

export function useBookingSchedulingSettings(bookingId: string | undefined) {
  return useQuery({
    enabled: !!bookingId,
    queryKey: ["booking-scheduling-settings", bookingId],
    queryFn: async () => fetchBookingSchedulingSettings(bookingId!),
  });
}

export function useProviderBookingSettings(
  providerId: string | undefined,
  opts?: {
    serviceId?: string | null;
    addressId?: string | null;
    serviceMode?: "in_person" | "online";
  },
) {
  // Signed-in only: the RPC refuses guests (401), so a guest page does not call it.
  const { user } = useAuth();
  return useQuery({
    enabled: !!user && !!providerId,
    queryKey: providerBookingSettingsQueryKey(providerId!, {
      serviceId: opts?.serviceId,
      addressId: opts?.addressId,
      serviceMode: opts?.serviceMode,
    }),
    queryFn: async () =>
      fetchProviderBookingSettings(providerId!, {
        serviceId: opts?.serviceId ?? undefined,
        addressId: opts?.addressId ?? undefined,
        serviceMode: opts?.serviceMode,
      }),
  });
}

// Resolves a provider's REAL open slots for a given date, replacing the
// hardcoded timeSlots array that previously showed the same fixed times to
// every customer regardless of the provider's actual schedule. Combines:
//   1. availability_rules (weekly recurring pattern, by weekday)
//   2. provider_vacations (date-range blocks) + availability_exceptions (single-day/partial blocks)
//   3. providers.vacation_mode / min_notice_hours / max_advance_days / buffer_minutes
//   4. existing active bookings that day (to exclude already-taken times, with buffer)
// The database's own exclusion constraint + BEFORE INSERT validation trigger
// on `bookings` remain the final, authoritative safety net if two customers
// race for the same slot — this function is a UX layer on top of that.
//
// `rescheduleBookingId` is the reschedule picker: settings come from that booking
// (booking_scheduling_settings) and the booking does not block its own neighbouring
// slots. `noticePolicy` picks the notice rule: "create" (default, new bookings) or
// "reschedule" (the provider's min_notice_hours only, as assert_reschedule_slot);
// see rescheduleNoticePolicy.
export function useAvailableSlots(
  providerId: string | undefined,
  date: Date | null,
  slotMinutes = 120,
  opts?: {
    serviceId?: string | null;
    addressId?: string | null;
    serviceMode?: "in_person" | "online";
    cairoTime?: boolean;
    fixedStartTime?: string | null;
    includeUnavailable?: boolean;
    rescheduleBookingId?: string | null;
    noticePolicy?: SlotNoticePolicy;
  },
) {
  const queryClient = useQueryClient();
  const settingsOpts = {
    serviceId: opts?.serviceId,
    addressId: opts?.addressId,
    serviceMode: opts?.serviceMode,
  };
  return useQuery({
    enabled: !!providerId && !!date,
    queryKey: [
      "available-slots",
      providerId,
      date?.toDateString(),
      slotMinutes,
      opts?.serviceId ?? null,
      opts?.addressId ?? null,
      opts?.serviceMode ?? "in_person",
      opts?.cairoTime ?? false,
      opts?.fixedStartTime ?? null,
      ...(opts?.includeUnavailable ? ["include-unavailable"] : []),
      ...(opts?.rescheduleBookingId ? ["reschedule", opts.rescheduleBookingId] : []),
      ...(opts?.noticePolicy === "reschedule" ? ["notice", "reschedule"] : []),
    ],
    queryFn: async () => {
      const d = date!;
      const cairoWallSlots = !!opts?.cairoTime;
      const { dateStr, weekday } = slotLookupCalendar(d, cairoWallSlots);
      const dayStart = new Date(d);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(d);
      dayEnd.setHours(23, 59, 59, 999);
      const atTime = slotClock(d, !!opts?.cairoTime);
      const queryStart = opts?.cairoTime ? atTime(0, 0) : dayStart;
      const queryEnd = opts?.cairoTime ? new Date(+atTime(24, 0) - 1) : dayEnd;
      // A fixed start that runs past midnight (elder care 18:00-06:00) also needs the
      // next day's hours, blocks and bookings, like check_booking_slot.
      const nightEnd = overnightEnd(opts?.fixedStartTime, slotMinutes);
      const nextDay = new Date(d);
      nextDay.setDate(nextDay.getDate() + 1);
      const nextCal = slotLookupCalendar(nextDay, cairoWallSlots);
      const atTimeNext = slotClock(nextDay, !!opts?.cairoTime);
      const busyTo = nightEnd ? new Date(+atTimeNext(24, 0) - 1) : queryEnd;

      const rescheduleBookingId = opts?.rescheduleBookingId ?? null;
      const noticePolicy: SlotNoticePolicy = opts?.noticePolicy ?? "create";
      const provider = rescheduleBookingId
        ? await fetchBookingSchedulingSettings(rescheduleBookingId)
        : await ensureProviderBookingSettings(queryClient, providerId!, settingsOpts, (id, o) =>
            fetchProviderBookingSettings(id, {
              serviceId: o?.serviceId ?? undefined,
              addressId: o?.addressId ?? undefined,
              serviceMode: o?.serviceMode ?? "in_person",
            }),
          );
      // check_booking_slot refuses every time for an inactive provider.
      if (!provider || provider.is_active === false) return [];

      const [rulesRes, vacRes, excRes, bookingsRes, expiryRes] = await Promise.all([
        supabase
          .from("availability_rules")
          .select("start_time, end_time")
          .eq("provider_id", providerId!)
          .eq("weekday", weekday),
        supabase
          .from("provider_vacations")
          .select("start_date, end_date")
          .eq("provider_id", providerId!)
          .lte("start_date", dateStr)
          .gte("end_date", dateStr),
        supabase
          .from("availability_exceptions")
          .select("start_time, end_time, is_blocked, date, end_date")
          .eq("provider_id", providerId!)
          .lte("date", nightEnd ? nextCal.dateStr : dateStr),
        supabase.rpc("provider_busy_ranges", {
          p_provider_id: providerId!,
          p_from: queryStart.toISOString(),
          p_to: busyTo.toISOString(),
          // Reschedule: the booking being moved is not busy for itself (same as accept).
          ...(rescheduleBookingId ? { p_exclude_booking_id: rescheduleBookingId } : {}),
        }),
        // The creation floor applies to new bookings only.
        noticePolicy === "create"
          ? supabase.from("settings").select("value").eq("key", "booking_expiry").maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      const [nextRulesRes, nextVacRes] = nightEnd
        ? await Promise.all([
            supabase
              .from("availability_rules")
              .select("start_time, end_time")
              .eq("provider_id", providerId!)
              .eq("weekday", nextCal.weekday),
            supabase
              .from("provider_vacations")
              .select("start_date, end_date")
              .eq("provider_id", providerId!)
              .lte("start_date", nextCal.dateStr)
              .gte("end_date", nextCal.dateStr),
          ])
        : [
            { data: [], error: null },
            { data: [], error: null },
          ];
      if (nextRulesRes.error) throw nextRulesRes.error;
      if (nextVacRes.error) throw nextVacRes.error;
      if (rulesRes.error) throw rulesRes.error;
      if (vacRes.error) throw vacRes.error;
      if (excRes.error) throw excRes.error;
      if (bookingsRes.error) throw bookingsRes.error;
      if (expiryRes.error) throw expiryRes.error;

      if (provider.vacation_mode) return [];
      // Provider is on vacation this date — no slots at all.
      if ((vacRes.data ?? []).length > 0) return [];

      const blockedOn = (day: string) =>
        (excRes.data ?? []).filter(
          (e: any) => e.is_blocked && e.date <= day && (e.end_date ?? e.date) >= day,
        );
      const exceptions = blockedOn(dateStr);
      // A full-day exception (no start/end time) blocks the whole date.
      if (exceptions.some((e: any) => !e.start_time || !e.end_time)) return [];

      const now = new Date();
      const expiry = parseBookingExpirySettings(expiryRes.data?.value);
      const earliestAllowed = new Date(
        now.getTime() +
          slotMinNoticeHours(noticePolicy, provider.min_notice_hours, expiry) * 3600000,
      );
      const latestAllowed = new Date(now.getTime() + provider.max_advance_days * 86400000);
      const bufferMs = provider.buffer_minutes * 60000;

      const rules = rulesRes.data ?? [];
      const booked = (bookingsRes.data ?? []) as { start_at: string; end_at: string }[];
      if (nightEnd && opts?.fixedStartTime) {
        return buildOvernightSlots({
          fixedStartTime: opts.fixedStartTime,
          slotMinutes,
          dayRules: rules,
          nextDayRules: (nextRulesRes.data ?? []) as { start_time: string; end_time: string }[],
          dayExceptions: exceptions,
          nextDayExceptions: blockedOn(nextCal.dateStr),
          nextDayVacation: (nextVacRes.data ?? []).length > 0,
          booked,
          atTime,
          atTimeNext,
          earliestAllowed,
          latestAllowed,
          bufferMs,
          includeUnavailable: opts?.includeUnavailable,
          cairoTime: opts?.cairoTime,
        });
      }
      return buildCandidateSlots({
        rules,
        exceptions,
        booked,
        atTime,
        slotMinutes,
        earliestAllowed,
        latestAllowed,
        bufferMs,
        fixedStartTime: opts?.fixedStartTime,
        includeUnavailable: opts?.includeUnavailable,
        cairoTime: opts?.cairoTime,
      });
    },
  });
}

// ---------- Bookings ----------
export function useMyBookings(opts?: { serviceMode?: "in_person" | "online" }) {
  return useQuery({
    queryKey: ["my-bookings", opts?.serviceMode ?? "all"],
    queryFn: async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return [];
      let query = supabase
        .from("bookings")
        .select(`*, service:services(*)`)
        .eq("customer_id", user.id);
      if (opts?.serviceMode) {
        query = query.eq("service_mode", opts.serviceMode);
      }
      const { data, error } = await query.order("start_at", { ascending: false });
      if (error) throw error;
      // One booking per provider is enough to look its card up; a failed lookup
      // leaves that card empty instead of failing the whole list.
      const bookingByProvider = new Map<string, string>();
      for (const booking of data ?? []) {
        if (!bookingByProvider.has(booking.provider_id))
          bookingByProvider.set(booking.provider_id, booking.id);
      }
      const providers = new Map(
        await Promise.all(
          [...bookingByProvider.entries()].map(
            async ([providerId, bookingId]) =>
              [providerId, await bookingProviderForPage(bookingId, providerId)] as const,
          ),
        ),
      );
      return (data ?? []).map((booking) => ({
        ...booking,
        provider: providers.get(booking.provider_id) ?? null,
      }));
    },
  });
}

export function useBooking(id: string | undefined) {
  return useQuery({
    enabled: !!id,
    queryKey: ["booking", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bookings")
        .select(
          `*, service:services(*, category:categories(slug)), location:booking_locations(*), elder:booking_elders(*), customer:profiles!bookings_customer_id_fkey(full_name, avatar_url)`,
        )
        .eq("id", id!)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const { data: providerMeta } = await supabase
        .from("providers")
        .select("profile_id")
        .eq("id", data.provider_id)
        .maybeSingle();
      const { data: sessionData } = await supabase.auth.getSession();
      const viewerIsProvider =
        !!providerMeta?.profile_id && sessionData.session?.user.id === providerMeta.profile_id;
      return {
        ...data,
        provider_profile_id: providerMeta?.profile_id ?? null,
        provider: await bookingProviderForPage(String(data.id), String(data.provider_id), {
          viewerIsProvider,
        }),
      };
    },
  });
}

// ---------- Rescheduling ----------
export type RescheduleAction = "accept" | "reject" | "counter";

export function useRescheduleRequests(bookingId: string | undefined) {
  return useQuery({
    enabled: !!bookingId,
    queryKey: ["reschedule-requests", bookingId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("booking_reschedule_requests")
        .select("*")
        .eq("booking_id", bookingId!)
        .order("requested_at", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

function invalidateRescheduleQueries(qc: ReturnType<typeof useQueryClient>, bookingId: string) {
  qc.invalidateQueries({ queryKey: ["reschedule-requests", bookingId] });
  qc.invalidateQueries({ queryKey: ["booking", bookingId] });
  qc.invalidateQueries({ queryKey: ["provider-booking", bookingId] });
  qc.invalidateQueries({ queryKey: ["my-bookings"] });
  qc.invalidateQueries({ queryKey: ["provider-bookings"] });
}

export function useRequestReschedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      bookingId: string;
      proposedStart: string;
      proposedEnd: string;
      reason?: string;
    }) => {
      const { data, error } = await supabase.rpc("request_reschedule", {
        p_booking_id: input.bookingId,
        p_proposed_start: input.proposedStart,
        p_proposed_end: input.proposedEnd,
        p_reason: input.reason ?? "",
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_d, vars) => invalidateRescheduleQueries(qc, vars.bookingId),
  });
}

export function useRespondReschedule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      requestId: string;
      bookingId: string;
      action: RescheduleAction;
      reason?: string;
      counterStart?: string;
      counterEnd?: string;
    }) => {
      const { data, error } = await supabase.rpc("respond_reschedule", {
        p_request_id: input.requestId,
        p_action: input.action,
        p_reason: input.reason,
        p_counter_start: input.counterStart,
        p_counter_end: input.counterEnd,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_d, vars) => invalidateRescheduleQueries(qc, vars.bookingId),
  });
}

export function useCancelRescheduleRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { requestId: string; bookingId: string }) => {
      const { error } = await supabase.rpc("cancel_reschedule_request", {
        p_request_id: input.requestId,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) => invalidateRescheduleQueries(qc, vars.bookingId),
  });
}

export type CreateBookingInput = {
  provider_id: string;
  service_id: string;
  address_id: string | null;
  start_at: string;
  end_at: string;
  idempotency_key: string;
  family_member_id?: string | null;
  notes?: string | null;
  promo_code_id?: string | null;
  requirement_selections?: Tables["bookings"]["Insert"]["requirement_selections"];
  teaching_capability_id?: string | null;
  teaching_subject_code?: string | null;
  teaching_curriculum_code?: string | null;
  teaching_level_code?: string | null;
  supervision_mode?: string | null;
  service_mode?: "in_person" | "online";
  /** Babysitting: every chosen child (the first is also family_member_id). */
  children?: string[] | null;
  babysitting_details?: unknown;
  elder_care_details?: Tables["bookings"]["Insert"]["elder_care_details"];
};

export type CreateBookingResult = Tables["bookings"]["Row"] & {
  idempotent_replay: boolean;
  created: boolean;
  fetch_degraded?: boolean;
};

/** RPC payload for `create_booking` — preserves explicit `null` (online has no address). */
export function buildCreateBookingRpcArgs(input: CreateBookingInput) {
  return {
    p_provider_id: input.provider_id,
    p_service_id: input.service_id,
    p_address_id: input.address_id,
    p_start_at: input.start_at,
    p_end_at: input.end_at,
    p_idempotency_key: input.idempotency_key,
    p_family_member_id: input.family_member_id ?? undefined,
    p_notes: input.notes ?? undefined,
    p_promo_code_id: input.promo_code_id ?? undefined,
    p_requirement_selections: (input.requirement_selections ?? []) as never,
    p_teaching_capability_id: input.teaching_capability_id ?? undefined,
    p_teaching_subject_code: input.teaching_subject_code ?? undefined,
    p_teaching_curriculum_code: input.teaching_curriculum_code ?? undefined,
    p_teaching_level_code: input.teaching_level_code ?? undefined,
    p_supervision_mode: input.supervision_mode ?? undefined,
    p_service_mode: input.service_mode ?? "in_person",
    // Same arguments as the mobile app: sent only for babysitting bookings.
    ...(input.children?.length ? { p_children: input.children } : {}),
    ...(input.babysitting_details
      ? { p_babysitting_details: input.babysitting_details as never }
      : {}),
    ...(input.elder_care_details !== undefined
      ? { p_elder_care_details: input.elder_care_details as never }
      : {}),
  };
}

export function useCreateBooking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateBookingInput): Promise<CreateBookingResult> => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) {
        throw new Error("auth required");
      }
      const { data, error } = await supabase.rpc(
        "create_booking",
        buildCreateBookingRpcArgs(input) as never,
      );
      if (error) {
        throw mapBookingRpcError(error);
      }
      const payload = data as { booking_id: string; created: boolean; idempotent_replay: boolean };
      return completeCreateBookingResult(payload, createBookingFetcher(supabase), {
        retryDelayMs: 250,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["my-bookings"] });
      // Unpaid fees were attached to this booking.
      qc.invalidateQueries({ queryKey: ["customer-fee-debts"] });
    },
  });
}

export function useUpdateBookingStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
      reason,
      noShowParty,
    }: {
      id: string;
      status: Tables["bookings"]["Row"]["status"];
      reason?: string;
      noShowParty?: "customer" | "provider";
    }) => {
      const patch: Record<string, unknown> = { status };
      if (status === "cancelled" && reason) patch.cancellation_reason = reason;
      if (status === "no_show") {
        patch.no_show_party = noShowParty;
        if (reason) patch.no_show_reason = reason;
      }
      if (status === "disputed" && reason) patch.dispute_reason = reason;
      const { error } = await supabase
        .from("bookings")
        .update(patch as any)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["my-bookings"] });
      qc.invalidateQueries({ queryKey: ["booking", vars.id] });
      qc.invalidateQueries({ queryKey: ["payment", vars.id] });
    },
  });
}

// ---------- Favorites ----------
export function useFavorites() {
  return useQuery({
    queryKey: ["favorites"],
    queryFn: async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return [];
      const { data, error } = await supabase
        .from("favorites")
        .select("provider_id")
        .eq("user_id", user.id);
      if (error) throw error;
      const rows = await Promise.all(
        (data ?? []).map(async (favorite) => ({
          provider_id: favorite.provider_id,
          provider: await safeProviderDetails(favorite.provider_id),
        })),
      );
      return rows.filter((favorite) => favorite.provider !== null);
    },
  });
}

export function useToggleFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ providerId, on }: { providerId: string; on: boolean }) => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error("auth required");
      if (on) {
        const { error } = await supabase
          .from("favorites")
          .insert({ user_id: user.id, provider_id: providerId });
        if (error && (error as any).code !== "23505") throw error;
      } else {
        const { error } = await supabase
          .from("favorites")
          .delete()
          .eq("user_id", user.id)
          .eq("provider_id", providerId);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["favorites"] });
      qc.invalidateQueries({ queryKey: ["favorite-ids"] });
    },
  });
}

// ---------- Notifications ----------
export function useNotifications(opts?: { enabled?: boolean; refetchInterval?: number }) {
  return useQuery({
    enabled: opts?.enabled ?? true,
    refetchInterval: opts?.refetchInterval,
    queryKey: ["notifications"],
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

// Server-backed unread count (COUNT via RLS-scoped query, not a client tally).
export function useUnreadNotificationCount(opts?: { enabled?: boolean; refetchInterval?: number }) {
  return useQuery({
    enabled: opts?.enabled ?? true,
    refetchInterval: opts?.refetchInterval,
    queryKey: ["notifications", "unread-count"],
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

// ---------- Addresses ----------
export function useAddresses() {
  const { user } = useAuth();
  return useQuery({
    enabled: !!user,
    queryKey: user ? addressesQueryKey(user.id) : [ADDRESSES_QUERY_ROOT, "anonymous"],
    queryFn: async () => {
      if (!user) return [];
      const { data, error } = await supabase
        .from("addresses")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
}

// ---------- Support ----------
// Reads a real key from the existing `settings` table rather than
// hardcoding contact details in application code.
export function useSupportContact() {
  return useQuery({
    queryKey: ["support-contact"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("settings")
        .select("value")
        .eq("key", "support_contact")
        .maybeSingle();
      if (error) throw error;
      return (data?.value as { phone?: string; whatsapp?: string; note?: string } | null) ?? null;
    },
  });
}

// ---------- Reviews ----------
export function useProviderReviews(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["reviews", providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reviews")
        .select("id, rating, comment, created_at")
        .eq("provider_id", providerId!)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data ?? [];
    },
  });
}

// The customer's own review for a specific booking (if already submitted) —
// drives the completed-booking screen so it shows the real submitted rating
// instead of always rendering a blank, editable rating widget.
export function useBookingReview(bookingId: string | undefined) {
  return useQuery({
    enabled: !!bookingId,
    queryKey: ["booking-review", bookingId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reviews")
        .select("*")
        .eq("booking_id", bookingId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
}

export function useSubmitReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      bookingId: string;
      providerId: string;
      rating: number;
      comment?: string;
    }) => {
      // The trg_reviews_block_abuse trigger is the authority; this answers before sending.
      if (containsAbusiveLanguage(input.comment ?? "")) throw new Error("abusive_language");
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error("auth required");
      const { data, error } = await supabase
        .from("reviews")
        .insert({
          booking_id: input.bookingId,
          provider_id: input.providerId,
          customer_id: user.id,
          rating: input.rating,
          comment: input.comment || null,
        })
        .select()
        .single();
      if (error?.message?.includes("abusive_language")) throw new Error("abusive_language");
      if (error) throw error;
      return data;
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["booking-review", vars.bookingId] });
    },
  });
}

// ---------- Provider services (for booking) ----------
export function useFixedPackageRate(
  providerId: string,
  serviceId: string | undefined,
  addressId?: string | null,
) {
  return useQuery({
    enabled: !!serviceId,
    queryKey: ["fixed-package-rate", providerId, serviceId, addressId],
    retry: marketplaceSearchRetry,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("search_marketplace_providers", {
        p_service_id: serviceId!,
        ...(addressId ? { p_address_id: addressId } : {}),
      });
      if (error) throw error;
      const row = data?.find((row) => row.id === providerId);
      return row ? Number(row.hourly_rate) : null;
    },
  });
}

export function useProviderServicePreparationNotes(
  providerId: string | undefined,
  serviceId: string | undefined,
) {
  return useQuery({
    enabled: !!providerId && !!serviceId,
    queryKey: ["provider-service-preparation-notes", providerId, serviceId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_services")
        .select("id, preparation_notes")
        .eq("provider_id", providerId!)
        .eq("service_id", serviceId!)
        .eq("status", "approved")
        .maybeSingle();
      if (error) throw error;
      return data?.preparation_notes
        ? { id: data.id as string, notes: data.preparation_notes }
        : null;
    },
  });
}

export function useProviderServices(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: ["provider-services", providerId],
    queryFn: async () => {
      // `!inner` on the services join is required for `.eq('service.is_active', ...)`
      // below to actually filter — a plain left-embed ignores nested-column
      // filters. An inactive service must never be selectable for a new
      // booking, even if the provider's own offering of it is still approved.
      const { data, error } = await (
        supabase
          .from("provider_services")
          .select(
            "id, price_override, preparation_notes, status, service:services!inner(*, category:categories(slug, name_en, name_ar))",
          ) as any
      )
        .eq("provider_id", providerId!)
        .eq("status", "approved")
        .eq("service.is_active", true);
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
}

// ---------- Notifications ----------
export function useMarkNotificationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["pro-notifications"] });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("notifications")
        .update({ read_at: new Date().toISOString() })
        .is("read_at", null);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["pro-notifications"] });
    },
  });
}

// ---------- Notification preferences ----------
export type NotificationPreferences = {
  user_id: string;
  booking_push: boolean;
  chat_push: boolean;
  reminder_push: boolean;
  support_push: boolean;
  campaign_push: boolean;
  campaign_in_app: boolean;
  booking_email: boolean;
  reminder_email: boolean;
  provider_email: boolean;
};

const DEFAULT_NOTIFICATION_PREFERENCES: Omit<NotificationPreferences, "user_id"> = {
  booking_push: true,
  chat_push: true,
  reminder_push: true,
  support_push: true,
  campaign_push: false,
  campaign_in_app: true,
  booking_email: true,
  reminder_email: true,
  provider_email: true,
};

export function useNotificationPreferences() {
  return useQuery({
    queryKey: ["notification-preferences"],
    queryFn: async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return null;
      const { data, error } = await supabase
        .from("notification_preferences")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw error;
      return (data ?? {
        user_id: user.id,
        ...DEFAULT_NOTIFICATION_PREFERENCES,
      }) as NotificationPreferences;
    },
  });
}

export function useUpdateNotificationPreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<Omit<NotificationPreferences, "user_id">>) => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error("auth required");
      const { error } = await supabase
        .from("notification_preferences")
        .upsert({ user_id: user.id, ...patch }, { onConflict: "user_id" });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notification-preferences"] }),
  });
}

// ---------- Push subscriptions ----------
export function useMyPushSubscriptions() {
  return useQuery({
    queryKey: ["push-subscriptions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("push_subscriptions")
        .select("id, device_label, created_at, last_seen_at, revoked_at")
        .is("revoked_at", null)
        .order("last_seen_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useRegisterPushSubscription() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      endpoint: string;
      p256dh: string;
      authKey: string;
      deviceLabel?: string;
    }) => {
      const { error } = await supabase.rpc("register_push_subscription", {
        p_endpoint: input.endpoint,
        p_p256dh: input.p256dh,
        p_auth_key: input.authKey,
        p_device_label: input.deviceLabel,
      });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["push-subscriptions"] }),
  });
}

export function useRevokePushSubscriptionByEndpoint() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (endpoint: string) => {
      const { error } = await supabase.rpc("revoke_push_subscription", { p_endpoint: endpoint });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["push-subscriptions"] }),
  });
}

export function useRevokePushSubscriptionById() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("revoke_push_subscription_by_id", { p_id: id });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["push-subscriptions"] }),
  });
}

// ---------- Favorite IDs ----------
export function useFavoriteIds() {
  return useQuery({
    queryKey: ["favorite-ids"],
    queryFn: async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return [] as string[];
      const { data, error } = await supabase
        .from("favorites")
        .select("provider_id")
        .eq("user_id", user.id);
      if (error) throw error;
      return (data ?? []).map((r) => r.provider_id);
    },
  });
}

/** Babysitting terms (max children, extra-child price, ages) for these sitters. */
export function useBabysittingTerms(providerIds: string[], enabled = true) {
  const ids = [...new Set(providerIds.filter(Boolean))].sort().slice(0, 200);
  return useQuery({
    enabled: enabled && ids.length > 0,
    queryKey: ["babysitting-terms", ids],
    staleTime: 60_000,
    queryFn: async (): Promise<import("@/lib/booking/babysittingDetails").BabysittingTerms[]> => {
      const { data, error } = await supabase.rpc(
        "babysitting_provider_terms" as never,
        {
          p_provider_ids: ids,
        } as never,
      );
      if (error) throw error;
      return (data ?? []) as import("@/lib/booking/babysittingDetails").BabysittingTerms[];
    },
  });
}
