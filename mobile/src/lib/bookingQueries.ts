// Customer data operations ported from the named web data modules. Same RPCs, arguments and guards.
import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ensureProviderBookingSettings,
  providerBookingSettingsQueryKey,
} from "@shared/booking/providerBookingSettingsQuery";
import {
  bookingCancelInvalidationKeys,
  invalidateQueryKeyList,
  submitReviewInvalidationKeys,
} from "./cacheInvalidation";
import { logFamyEvent } from "@/lib/analytics";
import { supabase } from "./supabase";
import { containsAbusiveLanguage } from "@shared/chat/abuseFilter";
import { slotLookupCalendar } from "../../../src/components/famio/customerDates";
import {
  parseBookingExpirySettings,
  slotMinNoticeHours,
  type SlotNoticePolicy,
} from "@shared/booking/pending-expiry";
import {
  buildCandidateSlots,
  buildOvernightSlots,
  overnightEnd,
  slotClock,
} from "@shared/booking/freeSlots";
import { mapBookingRpcError } from "@shared/booking/errors";
import {
  fetchRequirementsForServiceIds,
  requirementsBatchQueryKey,
} from "@shared/db/serviceRequirementsBatch";
import { completeCreateBookingResult, isPaymentEligibleBookingStatus } from "./bookingPure";
import type { ServiceZone } from "@shared/geo/serviceZones";
import {
  ADDRESSES_QUERY_ROOT,
  ADDRESS_QUERY_ROOT,
  DEFAULT_ADDRESS_QUERY_ROOT,
} from "@shared/db/address-query-keys";
import type { Database } from "../../../src/integrations/supabase/types";
import { bookingAmountDue } from "@shared/payments/amountDue";
type Tables = Database["public"]["Tables"];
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
    line2: line2Parts.length > 0 ? line2Parts.join("، ") : null,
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

export function useUpdateAddress() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AddressInput & { id: string }) => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) throw new Error("auth required");
      const { data, error } = await supabase
        .from("addresses")
        .update({
          ...toAddressRow(input),
          ...(input.is_default === undefined ? {} : { is_default: input.is_default }),
        })
        .eq("id", input.id)
        .eq("user_id", session.user.id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      for (const key of [ADDRESSES_QUERY_ROOT, ADDRESS_QUERY_ROOT, DEFAULT_ADDRESS_QUERY_ROOT])
        void qc.invalidateQueries({ queryKey: [key] });
    },
  });
}

// ---------- Categories ----------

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
  return useQuery({
    enabled: !!providerId,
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
// see rescheduleNoticePolicy. Same as the web.
export function useAvailableSlots(
  providerId: string | undefined,
  date: Date | null,
  slotMinutes = 120,
  opts?: {
    serviceId?: string | null;
    addressId?: string | null;
    cairoTime?: boolean;
    fixedStartTime?: string | null;
    includeUnavailable?: boolean;
    serviceMode?: "in_person" | "online";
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
      opts?.cairoTime ?? false,
      opts?.fixedStartTime ?? null,
      ...(opts?.includeUnavailable ? ["include-unavailable"] : []),
      ...(opts?.serviceMode ? [opts.serviceMode] : []),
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
      // next day's hours, blocks and bookings, like check_booking_slot (same as web).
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
              serviceMode: o?.serviceMode,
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
          (e) => e.is_blocked && e.date <= day && (e.end_date ?? e.date) >= day,
        );
      const exceptions = blockedOn(dateStr);
      // A full-day exception (no start/end time) blocks the whole date.
      if (exceptions.some((e) => !e.start_time || !e.end_time)) return [];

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
  /** Babysitting: every chosen child (the first is family_member_id). */
  children?: string[] | null;
  babysitting_details?: unknown;
  elder_care_details?: unknown;
};

export type CreateBookingResult = Tables["bookings"]["Row"] & {
  idempotent_replay: boolean;
  created: boolean;
  fetch_degraded?: boolean;
};

export function useCreateBooking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: CreateBookingInput,
    ): Promise<import("./bookingPure").CompletedCreateBookingResult> => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) {
        throw new Error("auth required");
      }
      const { data, error } = await supabase.rpc("create_booking", {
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
        // Sent only for babysitting, so other bookings call the same arguments as before.
        ...(input.children?.length ? { p_children: input.children } : {}),
        ...(input.babysitting_details ? { p_babysitting_details: input.babysitting_details } : {}),
        ...(input.elder_care_details ? { p_elder_care_details: input.elder_care_details } : {}),
      } as never);
      if (error) {
        throw mapBookingRpcError(error);
      }
      const payload = data as { booking_id: string; created: boolean; idempotent_replay: boolean };
      return completeCreateBookingResult(
        payload,
        async (id) => {
          const { data, error } = await supabase.from("bookings").select("*").eq("id", id).single();
          return { data, error };
        },
        { retryDelayMs: 250 },
      );
    },
    onSuccess: (result) => {
      if (result.created) {
        void logFamyEvent("booking_created");
      }
      void qc.invalidateQueries({ queryKey: ["my-bookings"] });
      // Unpaid fees were attached to this booking.
      void qc.invalidateQueries({ queryKey: ["customer-fee-debts"] });
    },
  });
}

export function useUpdateBookingStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      status,
    }: {
      id: string;
      status: Tables["bookings"]["Row"]["status"];
    }) => {
      const { error } = await supabase.from("bookings").update({ status }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ["my-bookings"] });
      void qc.invalidateQueries({ queryKey: ["booking", vars.id] });
      void qc.invalidateQueries({ queryKey: ["payment", vars.id] });
    },
  });
}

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
      return invalidateQueryKeyList(
        qc,
        submitReviewInvalidationKeys(vars.bookingId, vars.providerId),
      );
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
    queryFn: async () => {
      const { data, error } = await supabase.rpc("search_marketplace_providers", {
        p_service_id: serviceId!,
        ...(addressId ? { p_address_id: addressId } : {}),
      });
      if (error) throw error;
      const row = data?.find((row: { id: string; hourly_rate: number }) => row.id === providerId);
      return row ? Number(row.hourly_rate) : null;
    },
  });
}

// Ported from src/lib/db/payment-queries.ts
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
        .select("price_total, carried_fees_amount, currency, customer_id, status")
        .eq("id", input.bookingId)
        .single();
      if (bookingErr) throw bookingErr;
      if (booking.customer_id !== user.id) {
        throw new Error("You cannot record payment for this booking.");
      }
      if (!isPaymentEligibleBookingStatus(booking.status)) {
        throw new Error("This booking is closed.");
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
          customer_id: user.id,
          payment_method_id: input.paymentMethodId,
          amount,
          currency: booking.currency ?? "EGP",
          status: status,
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ["payment", v.bookingId] }),
  });
}

// Ported from src/lib/db/payment-methods-queries.ts
export type MethodType = "cash" | "manual_transfer" | "online";

export type PaymentMethodRow = {
  id: string;
  code: string;
  name_en: string;
  name_ar: string;
  instructions_en: string | null;
  instructions_ar: string | null;
  method_type: MethodType;
  is_active: boolean;
  is_default: boolean;
  display_order: number;
  public_config: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type PaymentMethodInput = {
  code: string;
  name_en: string;
  name_ar: string;
  instructions_en: string | null;
  instructions_ar: string | null;
  method_type: MethodType;
  is_active: boolean;
  display_order: number;
  public_config: Record<string, unknown>;
};

/** Customer/provider-facing: active methods only, in display order. */
export function useActivePaymentMethods() {
  return useQuery({
    queryKey: ["payment-methods", "active"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("payment_methods")
        .select("*")
        .eq("is_active", true)
        .order("display_order", { ascending: true });
      if (error) throw error;
      return (data ?? []) as PaymentMethodRow[];
    },
  });
}

// Ported from src/lib/db/provider-queries.ts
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

// Ported from src/lib/db/student-education-queries.ts
export function useUpsertCustomerEducationProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: EducationProfileInput) => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error("auth required");
      const { data, error } = await supabase
        .from("customer_education_profiles")
        .upsert(
          {
            customer_id: user.id,
            education_curriculum_id: input.education_curriculum_id,
            education_level_id: input.education_level_id,
          },
          { onConflict: "customer_id" },
        )
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customer-education-profile"] });
    },
  });
}

export function useSaveStudentEducationProfile() {
  const qc = useQueryClient();
  const upsertSelf = useUpsertCustomerEducationProfile();
  const updateMember = useMutation({
    mutationFn: async (input: EducationProfileInput & { familyMemberId: string }) => {
      const { data, error } = await supabase
        .from("family_members")
        .update({
          education_curriculum_id: input.education_curriculum_id,
          education_level_id: input.education_level_id,
        })
        .eq("id", input.familyMemberId)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["family-members"] });
    },
  });

  return {
    async save(args: {
      forWhom: string;
      education_curriculum_id: string | null;
      education_level_id: string | null;
    }) {
      if (args.forWhom === "myself") {
        return upsertSelf.mutateAsync({
          education_curriculum_id: args.education_curriculum_id,
          education_level_id: args.education_level_id,
        });
      }
      return updateMember.mutateAsync({
        familyMemberId: args.forWhom,
        education_curriculum_id: args.education_curriculum_id,
        education_level_id: args.education_level_id,
      });
    },
    isPending: upsertSelf.isPending || updateMember.isPending,
  };
}

// Ported from src/lib/db/cancellation-queries.ts
export function useCancelBooking() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { bookingId: string; reasonId: string; note?: string }) => {
      const { data, error } = await supabase.rpc("cancel_booking", {
        p_booking_id: input.bookingId,
        p_reason_id: input.reasonId,
        p_note: input.note || undefined,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (_d, vars) => {
      return invalidateQueryKeyList(qc, bookingCancelInvalidationKeys(vars.bookingId));
    },
  });
}

export type PaymentStatus = "pending" | "pending_review" | "captured" | "rejected";
export type EducationProfileInput = {
  education_curriculum_id: string | null;
  education_level_id: string | null;
};

// Customer settings and validation RPCs from settings-queries.ts and promo-codes-queries.ts.
/** Active service zones with their boundaries (zones_public_read: is_active). */
export function useActiveZones() {
  return useQuery({
    queryKey: ["active-zones"],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("zones")
        .select("id, name_en, name_ar, boundary_type, polygon, center_lat, center_lng, radius_km")
        .eq("is_active", true);
      if (error) throw error;
      return (data ?? []) as unknown as ServiceZone[];
    },
  });
}

export type AreaRequestInput =
  { lat: number; lng: number } | { governorate: string; serviceId?: string | null };

/**
 * "Bring Famy to my area": from a pin outside every service zone, or by
 * governorate (and service) when an at-home service isn't offered there yet.
 * The server allows 5 a day per customer.
 */
export function useRequestArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: AreaRequestInput) => {
      if ("governorate" in input) {
        const gov = await supabase.rpc(
          "set_my_governorate" as never,
          {
            p_governorate: input.governorate,
          } as never,
        );
        if (gov.error) throw gov.error;
      }
      const row =
        "governorate" in input
          ? { governorate: input.governorate, service_id: input.serviceId ?? null }
          : { lat: input.lat, lng: input.lng };
      // area_requests is newer than the generated types.
      const { error } = await supabase.from("area_requests" as never).insert(row as never);
      if (error) throw error;
    },
    onSuccess: (_data, input) => {
      if ("governorate" in input) void qc.invalidateQueries({ queryKey: ["my-profile"] });
    },
  });
}

export function useBookingConfig<T>(key: string) {
  return useQuery({
    queryKey: ["settings", key],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("settings")
        .select("value")
        .eq("key", key)
        .maybeSingle();
      if (error) throw error;
      return (data?.value ?? null) as T | null;
    },
  });
}
export async function validatePromoCode(
  code: string,
  serviceId: string,
  subtotal: number,
  serviceMode: "online" | "in_person",
) {
  const { data, error } = await supabase.rpc("validate_promo_code", {
    p_code: code,
    p_service_id: serviceId,
    p_subtotal: subtotal,
    p_service_mode: serviceMode,
  });
  if (error) throw error;
  return data as { ok: boolean; discount_amount: number; promo_code_id: string; reason?: string };
}
export type CancellationReason = {
  id: string;
  name_ar: string;
  name_en: string;
  applicable_statuses: string[];
  requires_note: boolean;
};
export function useCancellationReasons() {
  return useQuery({
    queryKey: ["cancellation-reasons", "customer"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cancellation_reasons")
        .select("*")
        .eq("is_active", true)
        .in("actor_type", ["customer", "any"])
        .order("display_order", { ascending: true });
      if (error) throw error;
      return (data ?? []) as CancellationReason[];
    },
  });
}

export function useBookingExpirySettings() {
  return useQuery({
    queryKey: ["settings", "booking_expiry"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("settings")
        .select("value")
        .eq("key", "booking_expiry")
        .maybeSingle();
      if (error) throw error;
      return parseBookingExpirySettings(data?.value);
    },
  });
}

/** What the customer would pay to cancel now (late, or after the provider set off). */
export function useBookingCancellationFee(bookingId: string | undefined, enabled = true) {
  return useQuery({
    enabled: !!bookingId && enabled,
    queryKey: ["booking-cancellation-fee", bookingId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("booking_cancellation_fee", {
        p_booking_id: bookingId!,
      });
      if (error) throw error;
      return Number(data ?? 0);
    },
  });
}

/** A sitter's limit, extra-child price, age groups and special-needs badge. */
/** Verified nurse badge and declared elder-care skills. */
export function useElderCareTerms(providerIds: string[], enabled = true) {
  const ids = [...new Set(providerIds.filter(Boolean))].sort().slice(0, 200);
  return useQuery({
    enabled: enabled && ids.length > 0,
    queryKey: ["elder-care-terms", ids],
    staleTime: 60_000,
    queryFn: async (): Promise<import("@shared/booking/elderCareDetails").ElderCareTerms[]> => {
      const { data, error } = await supabase.rpc(
        "elder_care_provider_terms" as never,
        {
          p_provider_ids: ids,
        } as never,
      );
      if (error) throw error;
      return (data ?? []).map(
        (row: {
          provider_id: string;
          care_type: string | null;
          elder_care_skills: string[] | null;
          licensed: boolean | null;
        }) => ({
          provider_id: row.provider_id,
          care_type: (row.care_type as "nurse" | "companion" | null) ?? null,
          elder_care_skills: row.elder_care_skills ?? null,
          licensed: Boolean(row.licensed),
        }),
      );
    },
  });
}

export function useBabysittingTerms(providerIds: string[], enabled = true) {
  const ids = [...new Set(providerIds.filter(Boolean))].sort().slice(0, 200);
  return useQuery({
    enabled: enabled && ids.length > 0,
    queryKey: ["babysitting-terms", ids],
    staleTime: 60_000,
    queryFn: async (): Promise<import("@shared/booking/babysittingDetails").BabysittingTerms[]> => {
      const { data, error } = await supabase.rpc(
        "babysitting_provider_terms" as never,
        {
          p_provider_ids: ids,
        } as never,
      );
      if (error) throw error;
      return (data ?? []) as import("@shared/booking/babysittingDetails").BabysittingTerms[];
    },
  });
}
