import { describe, expect, it } from "vitest";
import {
  bookingNeedsSupervision,
  requiresSupervisionMode,
  isSupervisionMode,
  SUPERVISION_MODES,
} from "../supervisionMode";

describe("supervisionMode helpers", () => {
  it("requires supervision for babysitting and tutoring, not elder care", () => {
    expect(requiresSupervisionMode("babysitting")).toBe(true);
    expect(requiresSupervisionMode("elderly-care")).toBe(false);
    expect(requiresSupervisionMode("tutoring")).toBe(true);
    expect(requiresSupervisionMode("home-cleaning")).toBe(false);
    expect(requiresSupervisionMode(null)).toBe(false);
  });

  it("recognizes allowed RPC values", () => {
    for (const mode of SUPERVISION_MODES) {
      expect(isSupervisionMode(mode)).toBe(true);
    }
    expect(isSupervisionMode("")).toBe(false);
    expect(isSupervisionMode("other")).toBe(false);
  });

  describe("bookingNeedsSupervision", () => {
    const today = "2026-12-01";
    it("skips the question when an adult books a lesson for themself", () => {
      for (const categorySlug of ["tutoring", "quran", "music", "languages"]) {
        expect(bookingNeedsSupervision({ categorySlug, familyMemberId: null, today })).toBe(false);
        expect(bookingNeedsSupervision({ categorySlug, familyMemberId: "myself", today })).toBe(
          false,
        );
      }
    });

    it("asks for a child, and for a member without a birth date", () => {
      expect(
        bookingNeedsSupervision({
          categorySlug: "quran",
          familyMemberId: "c1",
          familyMemberBirthDate: "2015-03-01",
          today,
        }),
      ).toBe(true);
      expect(bookingNeedsSupervision({ categorySlug: "music", familyMemberId: "c1", today })).toBe(
        true,
      );
    });

    it("turns 18 on the birthday", () => {
      const base = { categorySlug: "languages", familyMemberId: "m1", today };
      expect(bookingNeedsSupervision({ ...base, familyMemberBirthDate: "2008-12-02" })).toBe(true);
      expect(bookingNeedsSupervision({ ...base, familyMemberBirthDate: "2008-12-01" })).toBe(false);
    });

    it("always asks for babysitting, never for elder care or unrelated categories", () => {
      expect(
        bookingNeedsSupervision({ categorySlug: "babysitting", familyMemberId: null, today }),
      ).toBe(true);
      expect(
        bookingNeedsSupervision({ categorySlug: "elderly-care", familyMemberId: "e1", today }),
      ).toBe(false);
      expect(
        bookingNeedsSupervision({ categorySlug: "home-cleaning", familyMemberId: "c1", today }),
      ).toBe(false);
    });
  });
});
