import { describe, expect, it } from "vitest";
import { hasElderCareDetailsToShow, isElderCareBooking } from "../elderCareDetailsGuard";

describe("elder care details guard", () => {
  it("only elderly-care bookings qualify", () => {
    expect(isElderCareBooking("elderly-care")).toBe(true);
    expect(isElderCareBooking("quran")).toBe(false);
    expect(isElderCareBooking(undefined)).toBe(false);
  });
  it("hides for other categories even with elder data", () => {
    expect(
      hasElderCareDetailsToShow({ categorySlug: "quran", hasParsedDetails: true, hasElder: true }),
    ).toBe(false);
  });
  it("shows for elderly-care only when it has details", () => {
    expect(
      hasElderCareDetailsToShow({ categorySlug: "elderly-care", hasParsedDetails: false, hasElder: false }),
    ).toBe(false);
    expect(
      hasElderCareDetailsToShow({ categorySlug: "elderly-care", hasParsedDetails: false, hasElder: true }),
    ).toBe(true);
  });
});
