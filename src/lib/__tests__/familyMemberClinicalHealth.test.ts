import { describe, expect, it, vi } from "vitest";
import {
  clinicalHealthConsentAtForSave,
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

  it("returns an ISO timestamp when consent is given and clinical data exists", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T12:00:00.000Z"));
    expect(clinicalHealthConsentAtForSave({ medications: "x" }, true)).toBe(
      "2026-12-06T12:00:00.000Z",
    );
    vi.useRealTimers();
  });
});