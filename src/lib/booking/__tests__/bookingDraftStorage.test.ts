import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_BABYSITTING_ANSWERS } from "../babysittingDetails";
import { EMPTY_ELDER_CARE_ANSWERS } from "../elderCareDetails";
import {
  BOOKING_DRAFT_TTL_MS,
  clearAllBookingDrafts,
  clearBookingDraft,
  clearCreatedBooking,
  peekCreatedBooking,
  readBookingDraft,
  rememberCreatedBooking,
  shouldUseBookingDraft,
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
      get length() {
        return store.size;
      },
      key: (index: number) => [...store.keys()][index] ?? null,
    };
    vi.stubGlobal("sessionStorage", session);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const draft = (overrides: Partial<StoredBookingDraft> = {}): StoredBookingDraft => ({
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
    ...overrides,
  });

  it("scopes drafts to the signed-in customer", () => {
    expect(writeBookingDraft("u1", "p1", draft())).toBe(true);
    expect(readBookingDraft("u1", "p1", 1000)).toEqual(draft());
    expect(readBookingDraft("u2", "p1", 1000)).toBeNull();
    clearBookingDraft("u1", "p1");
    expect(readBookingDraft("u1", "p1", 2000)).toBeNull();
  });

  it("round-trips a draft and expires it", () => {
    expect(writeBookingDraft("u1", "p1", draft())).toBe(true);
    expect(readBookingDraft("u1", "p1", 1000 + BOOKING_DRAFT_TTL_MS + 1)).toBeNull();
  });

  it("rejects drafts when the URL service or capability changed", () => {
    const babysitting = draft({ serviceId: "babysitting" });
    expect(shouldUseBookingDraft(babysitting, "elder-care", null)).toBe(false);
    expect(shouldUseBookingDraft(babysitting, "babysitting", "cap-2")).toBe(false);
    expect(shouldUseBookingDraft(babysitting, "babysitting", null)).toBe(true);
  });

  it("remembers a created booking per customer and provider", () => {
    rememberCreatedBooking("u1", "p1", "b99", 5000);
    expect(peekCreatedBooking("u1", "p1", 5000)).toBe("b99");
    expect(peekCreatedBooking("u1", "p1", 5000 + BOOKING_DRAFT_TTL_MS + 1)).toBeNull();
    clearCreatedBooking("u1", "p1");
    expect(peekCreatedBooking("u1", "p1", 5000)).toBeNull();
  });

  it("clears every draft key on sign-out", () => {
    writeBookingDraft("u1", "p1", draft());
    rememberCreatedBooking("u1", "p2", "b1");
    clearAllBookingDrafts();
    expect(store.size).toBe(0);
  });
});