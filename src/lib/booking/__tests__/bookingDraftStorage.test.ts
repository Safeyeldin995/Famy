import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_BABYSITTING_ANSWERS } from "../babysittingDetails";
import { EMPTY_ELDER_CARE_ANSWERS } from "../elderCareDetails";
import {
  BOOKING_DRAFT_TTL_MS,
  clearBookingDraft,
  peekCreatedBooking,
  readBookingDraft,
  rememberCreatedBooking,
  writeBookingDraft,
  type StoredBookingDraft,
} from "../bookingDraftStorage";

describe("bookingDraftStorage", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    const session = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };
    vi.stubGlobal("sessionStorage", session);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("round-trips a draft and expires it", () => {
    const draft: StoredBookingDraft = {
      v: 1 as const,
      at: 1000,
      screen: "when" as const,
      serviceId: "s1",
      capabilityId: null,
      duration: "4h",
      dateIso: "2026-12-30T00:00:00.000Z",
      time: "10:00 AM",
      selectedSlot: null,
      refusedSlots: [],
      addressId: "a1",
      forWhom: "child-1",
      childIds: ["child-1"],
      bsAnswers: {
        ...EMPTY_BABYSITTING_ANSWERS,
        homePresence: "family_present",
        pets: ["none"],
      },
      ecAnswers: EMPTY_ELDER_CARE_ANSWERS,
      supervisionMode: "" as const,
      notes: "private note",
      paymentMethodId: "pm1",
      promoCode: "",
      promoStatus: "idle" as const,
      promoDiscount: 0,
      appliedPromoId: null,
      requirementChoices: {},
      bookingEducation: { educationCurriculumId: "", educationLevelId: "" },
      capabilityPick: { subjectCode: "", curriculumId: "", levelId: "" },
      saveEducationForNextTime: false,
    };
    expect(writeBookingDraft("p1", draft)).toBe(true);
    expect(readBookingDraft("p1", 1000)).toEqual(draft);
    expect(readBookingDraft("p1", 1000 + BOOKING_DRAFT_TTL_MS + 1)).toBeNull();
    clearBookingDraft("p1");
    expect(readBookingDraft("p1", 2000)).toBeNull();
  });

  it("remembers a created booking id for post-success back navigation", () => {
    rememberCreatedBooking("p1", "b99", 5000);
    expect(peekCreatedBooking("p1", 5000)).toBe("b99");
    expect(peekCreatedBooking("p1", 5000 + BOOKING_DRAFT_TTL_MS + 1)).toBeNull();
  });
});