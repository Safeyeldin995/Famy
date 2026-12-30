import type { BabysittingAnswers } from "@/lib/booking/babysittingDetails";
import type { ElderCareAnswers } from "@/lib/booking/elderCareDetails";
import type { BookingScreen } from "@/lib/booking/bookingScreens";
import type { SupervisionMode } from "@/lib/booking/supervisionMode";
import type { RefusedBookingSlot } from "@/lib/booking/bookingRefusedSlot";
import type { EducationProfileValue } from "@/components/famio/EducationProfileFields";
import type { CapabilityPickValue } from "@/lib/tutoring/providerCapabilityCascade";
import { BOOKING_SCREENS } from "@/lib/booking/bookingScreens";

const PREFIX = "famy:bookingDraft:v1:";
export const BOOKING_DRAFT_TTL_MS = 30 * 60 * 1000;

export type StoredBookingDraft = {
  v: 1;
  at: number;
  screen: BookingScreen;
  serviceId: string | null;
  capabilityId: string | null;
  duration: string;
  dateIso: string | null;
  time: string | null;
  selectedSlot: { start: string; end: string } | null;
  refusedSlots: { start: string; end: string; label?: string }[];
  addressId: string | null;
  forWhom: string;
  childIds: string[];
  bsAnswers: BabysittingAnswers;
  ecAnswers: ElderCareAnswers;
  supervisionMode: SupervisionMode | "";
  notes: string;
  paymentMethodId: string | null;
  promoCode: string;
  promoStatus: "idle" | "checking" | "applied" | "invalid";
  promoDiscount: number;
  appliedPromoId: string | null;
  requirementChoices: Record<string, "customer" | "provider">;
  bookingEducation: EducationProfileValue;
  capabilityPick: CapabilityPickValue;
  saveEducationForNextTime: boolean;
};

export function isBookingScreen(value: unknown): value is BookingScreen {
  return typeof value === "string" && (BOOKING_SCREENS as readonly string[]).includes(value);
}

function storage(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function draftKey(providerId: string) {
  return `${PREFIX}${providerId}`;
}

export function readBookingDraft(
  providerId: string,
  now = Date.now(),
): StoredBookingDraft | null {
  const store = storage();
  if (!store) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(draftKey(providerId));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredBookingDraft;
    if (parsed?.v !== 1 || typeof parsed.at !== "number") return null;
    if (now - parsed.at > BOOKING_DRAFT_TTL_MS) {
      store.removeItem(draftKey(providerId));
      return null;
    }
    return isBookingScreen(parsed.screen) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeBookingDraft(providerId: string, draft: StoredBookingDraft): boolean {
  const store = storage();
  if (!store) return false;
  try {
    store.setItem(draftKey(providerId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function clearBookingDraft(providerId: string): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(draftKey(providerId));
  } catch {
    /* ignore */
  }
}

const CREATED_PREFIX = "famy:bookingCreated:v1:";

export function rememberCreatedBooking(providerId: string, bookingId: string, now = Date.now()) {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(CREATED_PREFIX + providerId, JSON.stringify({ bookingId, at: now }));
  } catch {
    /* ignore */
  }
}

export function peekCreatedBooking(
  providerId: string,
  now = Date.now(),
): string | null {
  const store = storage();
  if (!store) return null;
  let raw: string | null = null;
  try {
    raw = store.getItem(CREATED_PREFIX + providerId);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { bookingId?: string; at?: number };
    if (typeof parsed.at !== "number" || now - parsed.at > BOOKING_DRAFT_TTL_MS) {
      store.removeItem(CREATED_PREFIX + providerId);
      return null;
    }
    return typeof parsed.bookingId === "string" ? parsed.bookingId : null;
  } catch {
    return null;
  }
}

export function clearCreatedBooking(providerId: string) {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(CREATED_PREFIX + providerId);
  } catch {
    /* ignore */
  }
}

export function slotToStored(slot: RefusedBookingSlot | { start: Date; end: Date; label?: string } | null) {
  if (!slot) return null;
  return {
    start: slot.start.toISOString(),
    end: slot.end.toISOString(),
    label: "label" in slot ? slot.label : undefined,
  };
}

export function slotFromStored(
  stored: { start: string; end: string; label?: string } | null,
): { start: Date; end: Date; label?: string } | null {
  if (!stored) return null;
  const start = new Date(stored.start);
  const end = new Date(stored.end);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return { start, end, label: stored.label };
}