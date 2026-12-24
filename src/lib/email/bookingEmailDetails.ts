import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { formatProviderBookingWhen } from "@/lib/provider/providerBookingWhen";
import type { EmailDetailRow } from "./emailLayout";

/**
 * Which booking a notification email is about: the service name and the Cairo
 * date and time, as rows for the email's details card.
 *
 * The notification row already carries `booking_id`, so the email worker reads
 * the rest when it sends. Only the service name and the times are ever
 * selected: never the address, a phone number, notes, care details or a
 * child's name.
 */

export type BookingEmailFacts = {
  serviceNameAr: string | null;
  serviceNameEn: string | null;
  startAt: string | null;
  /** Set on `reschedule_*` notifications only. */
  reschedule?: { originalStartAt: string; proposedStartAt: string } | null;
};

const LABELS = {
  ar: {
    service: "الخدمة",
    when: "الموعد",
    newTime: "الموعد الجديد",
    currentTime: "الموعد الحالي",
    previousTime: "الموعد السابق",
    proposedTime: "الموعد المقترح",
  },
  en: {
    service: "Service",
    when: "Date and time",
    newTime: "New time",
    currentTime: "Current time",
    previousTime: "Previous time",
    proposedTime: "Proposed time",
  },
} as const;

/** Rows for one language. Anything unknown is left out, so the email still sends. */
export function bookingEmailDetailRows(
  facts: BookingEmailFacts | null | undefined,
  kind: string,
  locale: "ar" | "en",
): EmailDetailRow[] {
  if (!facts) return [];
  const label = LABELS[locale];
  const when = (iso: string | null) => (iso ? formatProviderBookingWhen(iso, locale) : "");
  const service =
    (locale === "ar" ? facts.serviceNameAr : facts.serviceNameEn)?.trim() ||
    facts.serviceNameAr?.trim() ||
    facts.serviceNameEn?.trim() ||
    "";

  const rows: EmailDetailRow[] = [{ label: label.service, value: service }];
  const move = facts.reschedule;
  if (move && kind === "reschedule_requested") {
    rows.push({ label: label.newTime, value: when(move.proposedStartAt) });
    rows.push({ label: label.currentTime, value: when(move.originalStartAt) });
  } else if (move && kind === "reschedule_accepted") {
    rows.push({ label: label.newTime, value: when(move.proposedStartAt) });
    rows.push({ label: label.previousTime, value: when(move.originalStartAt) });
  } else {
    rows.push({ label: label.when, value: when(facts.startAt) });
    // Declined or withdrawn: the booking time above did not change.
    if (move) rows.push({ label: label.proposedTime, value: when(move.proposedStartAt) });
  }
  return rows.filter((row) => row.value);
}

const READ_TIMEOUT_MS = 5_000;

function requestIdOf(payload: unknown): string | null {
  const id =
    payload && typeof payload === "object"
      ? (payload as { request_id?: unknown }).request_id
      : null;
  return typeof id === "string" && id ? id : null;
}

/**
 * Reads the facts for a batch of notifications, keyed by notification id.
 * Every read that fails is reported by a fixed code, so it leaves a trace.
 */
export async function loadBookingEmailFacts(
  admin: SupabaseClient<Database>,
  notificationIds: string[],
  reportProblem: (code: string) => void = () => {},
): Promise<Map<string, BookingEmailFacts>> {
  const facts = new Map<string, BookingEmailFacts>();
  if (!notificationIds.length) return facts;

  const { data: notifications, error } = await admin
    .from("notifications")
    .select("id, type, booking_id, payload")
    .in("id", notificationIds)
    .not("booking_id", "is", null)
    .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS));
  if (error) reportProblem("notifications_read_failed");
  if (!notifications?.length) return facts;

  const bookingIds = [...new Set(notifications.flatMap((n) => n.booking_id ?? []))];
  const { data: bookings, error: bookingsError } = await admin
    .from("bookings")
    .select("id, start_at, service:services(name_ar, name_en)")
    .in("id", bookingIds)
    .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS));
  if (bookingsError) {
    reportProblem("bookings_read_failed");
    return facts;
  }
  const bookingById = new Map((bookings ?? []).map((b) => [b.id, b]));

  const requestIds = notifications.flatMap((n) =>
    n.type.startsWith("reschedule_") ? (requestIdOf(n.payload) ?? []) : [],
  );
  const { data: requests, error: requestsError } = requestIds.length
    ? await admin
        .from("booking_reschedule_requests")
        .select("id, booking_id, original_start_at, proposed_start_at")
        .in("id", requestIds)
        .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS))
    : { data: null, error: null };
  if (requestsError) reportProblem("reschedule_read_failed");
  const requestById = new Map((requests ?? []).map((r) => [r.id, r]));

  for (const n of notifications) {
    const booking = n.booking_id ? bookingById.get(n.booking_id) : undefined;
    if (!booking) {
      reportProblem("booking_missing");
      continue;
    }
    if (!booking.service) reportProblem("service_missing");
    const request = requestById.get(requestIdOf(n.payload) ?? "");
    facts.set(n.id, {
      serviceNameAr: booking.service?.name_ar ?? null,
      serviceNameEn: booking.service?.name_en ?? null,
      startAt: booking.start_at,
      reschedule:
        request && request.booking_id === booking.id
          ? {
              originalStartAt: request.original_start_at,
              proposedStartAt: request.proposed_start_at,
            }
          : null,
    });
  }
  return facts;
}
