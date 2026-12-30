import { describe, expect, it } from "vitest";
import {
  babysittingSupervisionForHome,
  babysittingHomeMatchesSupervision,
  babysittingAnswerSummaryRows,
  babysittingCardFooterLines,
  babysittingDetailsCardVisible,
  babysittingLegacySupervisionOnlyCard,
  buildBabysittingDetails,
  childAgeGroupForMonths,
  childForSitter,
  extraChildrenSubtotal,
  sitterFitsChildren,
  sitterMaxChildren,
  togglePet,
  babysittingAnswersReady,
  EMPTY_BABYSITTING_ANSWERS,
} from "../babysittingDetails";
import { buildBookingQuote, buildBookingRequest } from "../bookingRequest";
import { bookingSubmissionFingerprint } from "../idempotency";
import { ageInWholeMonthsAtCairoDate } from "../childAgeMonths";

const terms = {
  provider_id: "p",
  max_children: 2,
  extra_child_price: "50.00",
  special_needs_experience: true,
  age_groups: ["preschool", "school_age"],
};

describe("extra children price", () => {
  it("adds the extra price per child after the first, per hour", () => {
    expect(extraChildrenSubtotal(50, 1, 2)).toBe(0);
    expect(extraChildrenSubtotal(50, 2, 2)).toBe(100);
    expect(extraChildrenSubtotal("50.00", 3, 1.5)).toBe(150);
    expect(extraChildrenSubtotal(0, 3, 2)).toBe(0);
    expect(extraChildrenSubtotal(null, 3, 2)).toBe(0);
  });

  it("shows the same subtotal and VAT the server stores", () => {
    const quote = buildBookingQuote({
      service: { pricing_model: "hourly" } as never,
      rate: 150,
      hours: 2,
      capability: null,
      fee: 25,
      vatPercent: 14,
      requirements: [],
      requirementChoices: {},
      travelFee: 0,
      promoDiscount: 0,
      extraChildren: { count: 2, pricePerHour: 50 },
    });
    expect(quote.baseSubtotal).toBe(300);
    expect(quote.extraChildrenTotal).toBe(100);
    expect(quote.subtotal).toBe(400);
    expect(quote.vat).toBe(56);
    expect(quote.total).toBe(400 + 25 + 56);
  });

  it("leaves other services unchanged", () => {
    const quote = buildBookingQuote({
      service: { pricing_model: "hourly" } as never,
      rate: 150,
      hours: 2,
      capability: null,
      fee: 25,
      vatPercent: 14,
      requirements: [],
      requirementChoices: {},
      travelFee: 0,
      promoDiscount: 0,
    });
    expect(quote.extraChildrenTotal).toBe(0);
    expect(quote.subtotal).toBe(300);
  });
});

describe("which children a sitter takes", () => {
  const at = "2026-12-10T08:00:00Z";
  it("maps months to the database age groups", () => {
    expect(childAgeGroupForMonths(0)).toBe("newborn");
    expect(childAgeGroupForMonths(11)).toBe("infant");
    expect(childAgeGroupForMonths(36)).toBe("preschool");
    expect(childAgeGroupForMonths(155)).toBe("school_age");
    expect(childAgeGroupForMonths(216)).toBeNull();
  });

  it("refuses ages the sitter doesn't take and needs a birth date", () => {
    expect(childForSitter({ id: "a", date_of_birth: "2022-01-01" }, at, terms)).toEqual({
      ok: true,
      group: "preschool",
    });
    expect(childForSitter({ id: "b", date_of_birth: "2026-06-01" }, at, terms)).toEqual({
      ok: false,
      reason: "age_not_accepted",
    });
    expect(childForSitter({ id: "c", date_of_birth: null }, at, terms)).toEqual({
      ok: false,
      reason: "missing_dob",
    });
  });

  it("filters sitters by the children chosen on the door", () => {
    const kids = [
      { id: "a", date_of_birth: "2022-01-01" },
      { id: "b", date_of_birth: "2019-01-01" },
    ];
    expect(sitterFitsChildren(terms, kids, at)).toBe(true);
    expect(sitterFitsChildren({ ...terms, max_children: 1 }, kids, at)).toBe(false);
    expect(
      sitterFitsChildren(
        terms,
        [...kids.slice(0, 1), { id: "c", date_of_birth: "2026-06-01" }],
        at,
      ),
    ).toBe(false);
    expect(sitterMaxChildren({ max_children: null })).toBe(1);
  });

  it("treats a child with no birth date as not fitting", () => {
    expect(sitterFitsChildren(terms, [{ id: "c", date_of_birth: null }], at)).toBe(false);
  });

  it("treats a sitter with no age groups as taking no children", () => {
    const child = { id: "a", date_of_birth: "2022-01-01" };
    for (const age_groups of [[], null]) {
      expect(childForSitter(child, at, { ...terms, age_groups })).toEqual({
        ok: false,
        reason: "age_not_accepted",
      });
      expect(sitterFitsChildren({ ...terms, age_groups }, [child], at)).toBe(false);
    }
  });

  it("counts the age on the Cairo date of a 00:30 start", () => {
    // 00:30 Cairo on 1 Jan 2025 is still 31 Dec 2024 in UTC.
    const start = "2024-12-31T22:30:00Z";
    expect(ageInWholeMonthsAtCairoDate("2022-01-01", start)).toBe(36);
    expect(childForSitter({ id: "a", date_of_birth: "2022-01-01" }, start, terms)).toEqual({
      ok: true,
      group: "preschool",
    });
    // One hour earlier (23:30 Cairo on 31 Dec) the child is still a toddler.
    expect(
      childForSitter({ id: "a", date_of_birth: "2022-01-01" }, "2024-12-31T21:30:00Z", terms),
    ).toEqual({ ok: false, reason: "age_not_accepted" });
  });
});

describe("the parent's answers", () => {
  it("keeps «لأ» and pets apart", () => {
    expect(togglePet(["cats"], "none")).toEqual(["none"]);
    expect(togglePet(["none"], "dogs")).toEqual(["dogs"]);
    expect(togglePet(["dogs"], "dogs")).toEqual([]);
  });

  it("needs who's home and pets before continuing", () => {
    expect(babysittingAnswersReady(EMPTY_BABYSITTING_ANSWERS)).toBe(false);
    expect(
      babysittingAnswersReady({
        ...EMPTY_BABYSITTING_ANSWERS,
        homePresence: "alone",
        pets: ["none"],
      }),
    ).toBe(true);
  });

  it("maps who is home to the server supervision mode", () => {
    expect(babysittingSupervisionForHome("alone")).toBe("cameras");
    expect(babysittingSupervisionForHome("family_present")).toBe("adult_present");
    expect(babysittingSupervisionForHome("")).toBeNull();
    expect(babysittingHomeMatchesSupervision("alone", "cameras")).toBe(true);
    expect(babysittingHomeMatchesSupervision("alone", "adult_present")).toBe(false);
    expect(babysittingHomeMatchesSupervision("family_present", "adult_present")).toBe(true);
    expect(babysittingHomeMatchesSupervision("family_present", "cameras")).toBe(true);
    expect(babysittingHomeMatchesSupervision(null, "adult_present")).toBe(true);
  });

  it("builds one review row per babysitting answer label plus cameras when alone", () => {
    const rows = babysittingAnswerSummaryRows(
      {
        tasks: ["play"],
        homePresence: "alone",
        pets: ["none"],
        specialNeeds: {},
      },
      (k) => k,
      (p) => p.join(", "),
    );
    expect(rows.map((r) => r.label)).toEqual([
      "babysittingBooking.summaryTasks",
      "babysittingBooking.summaryHome",
      "babysittingBooking.summaryPets",
      "babysittingBooking.summarySupervision",
    ]);
    expect(rows.map((r) => r.value)).toEqual([
      "babysittingBooking.tasks.play",
      "babysittingBooking.home.alone",
      "babysittingBooking.pets.none",
      "babysittingBooking.supervisionCamerasLine",
    ]);
  });

  it("does not treat lesson supervision as a babysitting card", () => {
    expect(
      babysittingDetailsCardVisible({
        parsed: null,
        childCount: 1,
        childrenLength: 0,
      }),
    ).toBe(false);
    expect(
      babysittingLegacySupervisionOnlyCard({
        parsed: null,
        childCount: 1,
        childrenLength: 0,
        supervisionMode: "parent_online",
      }),
    ).toBe(false);
  });

  it("shows legacy supervision on the babysitting card when details are missing", () => {
    expect(
      babysittingLegacySupervisionOnlyCard({
        parsed: null,
        childCount: 1,
        childrenLength: 0,
        supervisionMode: "cameras",
      }),
    ).toBe(true);
    const lines = babysittingCardFooterLines(null, "cameras", (k) => k, (p) => p.join(", "));
    expect(lines).toEqual([
      {
        label: "babysittingBooking.summarySupervision",
        value: "babysittingBooking.supervisionCamerasLine",
      },
    ]);
  });

  it("shows both stored answers when home and supervision contradict", () => {
    const rows = babysittingAnswerSummaryRows(
      { home_presence: "alone", pets: ["none"], tasks: [], children: [] },
      (k) => k,
      (p) => p.join(", "),
      { supervisionMode: "adult_present" },
    );
    expect(rows.map((r) => r.label)).toEqual([
      "babysittingBooking.summaryHome",
      "babysittingBooking.summaryPets",
      "babysittingBooking.summarySupervision",
    ]);
    expect(rows.map((r) => r.value)).toContain("babysittingBooking.home.alone");
    expect(rows.map((r) => r.value)).toContain("bookFlow.supervision.adult_present.title");
  });

  it("sends special needs only for chosen children, in a stable order", () => {
    const details = buildBabysittingDetails(
      {
        tasks: ["sleep", "food"],
        homePresence: "family_present",
        pets: ["dogs", "cats"],
        specialNeeds: { a: "  quiet room  ", z: "not chosen" },
      },
      ["a", "b"],
    );
    expect(details).toEqual({
      tasks: ["food", "sleep"],
      home_presence: "family_present",
      pets: ["cats", "dogs"],
      special_needs: [{ family_member_id: "a", note: "quiet room" }],
    });
  });
});

describe("booking request", () => {
  const base = {
    providerId: "p",
    serviceId: "s",
    addressId: "addr",
    forWhom: "a",
    start: new Date("2026-12-10T08:00:00Z"),
    end: new Date("2026-12-10T10:00:00Z"),
    promoStatus: "idle",
    appliedPromoId: null,
    notes: "",
    eitherRequirements: [],
    requirementChoices: {},
    selectedCapability: null,
    supervisionMode: "adult_present" as const,
    // Babysitting path derives supervision from home_presence in the app; tutoring uses the picker.
  };

  it("sends every child, first one as family_member_id", () => {
    const payload = buildBookingRequest({ ...base, children: ["a", "b"] });
    expect(payload.family_member_id).toBe("a");
    expect(payload.children).toEqual(["a", "b"]);
  });

  it("keeps the old fingerprint when there are no children or details", () => {
    const plain = buildBookingRequest(base);
    expect("children" in plain).toBe(false);
    const withKids = buildBookingRequest({ ...base, children: ["a", "b"] });
    expect(bookingSubmissionFingerprint(plain)).not.toBe(bookingSubmissionFingerprint(withKids));
    expect(bookingSubmissionFingerprint(plain)).toBe(
      bookingSubmissionFingerprint(buildBookingRequest(base)),
    );
  });
});
