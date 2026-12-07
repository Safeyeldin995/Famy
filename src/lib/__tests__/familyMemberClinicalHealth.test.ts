import { describe, expect, it, vi } from "vitest";
import {
  clinicalHealthConsentAtForSave,
  clinicalHealthConsentSatisfied,
  hasFamilyMemberClinicalHealthData,
} from "@/lib/familyMemberClinicalHealth";

describe("hasFamilyMemberClinicalHealthData", () => {
  it("is false with no clinical fields", () => {
    expect(hasFamilyMemberClinicalHealthData({})).toBe(false);
  });

  it("is true for allergies, medications, conditions, notes, and doctor contact", () => {
    expect(hasFamilyMemberClinicalHealthData({ allergies: "nuts" })).toBe(true);
    expect(hasFamilyMemberClinicalHealthData({ medical_notes: "asthma" })).toBe(true);
    expect(hasFamilyMemberClinicalHealthData({ medications: "metformin" })).toBe(true);
    expect(hasFamilyMemberClinicalHealthData({ elder_conditions_text: "diabetes" })).toBe(true);
    expect(hasFamilyMemberClinicalHealthData({ elder_conditions: ["hypertension"] })).toBe(true);
    expect(hasFamilyMemberClinicalHealthData({ doctor_name: "Dr Sam" })).toBe(true);
    expect(hasFamilyMemberClinicalHealthData({ doctor_phone: "+201012345678" })).toBe(true);
  });
});

describe("clinicalHealthConsentAtForSave", () => {
  it("returns null when no clinical data or consent withheld", () => {
    expect(clinicalHealthConsentAtForSave({}, false)).toBeNull();
    expect(clinicalHealthConsentAtForSave({ medications: "x" }, false)).toBeNull();
  });

  it("keeps an existing consent timestamp when the checkbox is not checked again", () => {
    const existing = "2025-03-01T08:00:00.000Z";
    expect(clinicalHealthConsentAtForSave({ allergies: "nuts" }, false, existing)).toBe(existing);
  });

  it("returns an ISO timestamp when consent is given and clinical data exists", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T12:00:00.000Z"));
    expect(clinicalHealthConsentAtForSave({ medications: "x" }, true)).toBe(
      "2026-12-06T12:00:00.000Z",
    );
    vi.useRealTimers();
  });
});

describe("clinicalHealthConsentSatisfied", () => {
  it("accepts prior consent on edit without re-checking the box", () => {
    expect(
      clinicalHealthConsentSatisfied(
        { medical_notes: "asthma" },
        false,
        "2024-01-01T00:00:00.000Z",
      ),
    ).toBe(true);
  });
});
