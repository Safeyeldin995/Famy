import { describe, expect, it } from "vitest";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import {
  APPLY_REQUIREMENT_PLACES,
  applyBlockingItems,
  applyItemFilled,
  applyResumeStep,
  applyShownItems,
  requirementCodes,
  serverMissingItems,
  type ApplyFilledDraft,
} from "../applyServerMissing";
import { REVIEW_EDITABLE_ITEMS, isReviewEditableItem, isSetupItemLocked } from "../reviewLock";
import { setupItems } from "../setupItems";
import { reviewDeferredSections, serverRequirementCodes } from "./onboardingSql";

const errorsAr = ar.pro.onboardingWizard.errors as Record<string, string>;
const errorsEn = en.pro.onboardingWizard.errors as Record<string, string>;

describe("server requirement list (provider_onboarding_requirements)", () => {
  const codes = serverRequirementCodes();

  it("reads the codes from the latest SQL definition", () => {
    expect(codes.length).toBeGreaterThanOrEqual(15);
    expect(codes).toContain("national_id_required");
  });

  it("gives every server code an apply step and a place", () => {
    const unmapped = codes.filter((code) => !APPLY_REQUIREMENT_PLACES[code]);
    expect(unmapped).toEqual([]);
  });

  it("gives every server code an Arabic and an English label", () => {
    for (const code of [...codes, "phone_unverified"]) {
      expect(errorsAr[code], code).toMatch(/[\u0600-\u06FF]/);
      expect(errorsAr[code], code).not.toMatch(/[\u064B-\u0652]|\.$/);
      expect(errorsEn[code], code).toBeTruthy();
    }
  });
});

describe("apply readiness from the server list", () => {
  const items = serverMissingItems([
    "accuracy_confirmation_required",
    "zone_required",
    "legal_name_required",
  ]);

  it("Next needs this step and the ones before it; submit needs everything", () => {
    expect(applyBlockingItems(1, items).map((i) => i.code)).toEqual(["legal_name_required"]);
    expect(applyBlockingItems(2, items).map((i) => i.code)).toEqual([
      "legal_name_required",
      "zone_required",
    ]);
    expect(applyBlockingItems(3, items)).toHaveLength(3);
  });

  it("a returning applicant opens the first step the server still misses something in", () => {
    expect(applyResumeStep(["zone_required", "national_id_required"])).toBe(2);
    expect(applyResumeStep(["profile_photo_required"])).toBe(1);
    expect(applyResumeStep(["accuracy_confirmation_required"])).toBe(3);
    expect(applyResumeStep([])).toBe(3);
  });

  it("reads the full missing list, else one code per section", () => {
    expect(requirementCodes({ ok: true, missing: ["a", "b"], errors: { x: "a" } })).toEqual([
      "a",
      "b",
    ]);
    expect(requirementCodes({ ok: true, errors: { x: "a" } })).toEqual(["a"]);
    expect(requirementCodes(null)).toEqual([]);
  });

  const empty: ApplyFilledDraft = {
    name: "",
    birthDate: "",
    governorate: "",
    hasPhoto: false,
    zones: [],
    services: [],
    gender: "",
    front: false,
    back: false,
    nursingSyndicate: false,
    nursingQualification: false,
    agreed: false,
  };

  it("hides an item filled in after the server answered, not one the server still refuses", () => {
    const named = { ...empty, name: "A" };
    // Filled since the answer: hidden until the server answers again.
    expect(applyShownItems(1, items, named, empty)).toEqual([]);
    // Already filled when the server answered: the server still misses it, so it stays.
    expect(applyShownItems(1, items, named, named).map((i) => i.code)).toEqual([
      "legal_name_required",
    ]);
    // Codes without an on-screen field never hide.
    expect(applyItemFilled("duplicate_reference_phones", { ...empty, agreed: true })).toBe(false);
  });
});

describe("review lock (provider_save_onboarding_section while reviewed)", () => {
  // The setup items that save through provider_save_onboarding_section, and their section.
  const SECTION_OF_ITEM: Record<string, string> = {
    personal: "personal",
    about: "experience",
    reference: "references",
  };

  it("lists only setup items that exist", () => {
    for (const item of REVIEW_EDITABLE_ITEMS) expect(setupItems).toContain(item);
  });

  it("every editable item that uses a section is one the server saves while reviewed", () => {
    const deferred = reviewDeferredSections();
    expect(deferred).toEqual(["experience", "personal", "references"]);
    for (const [item, section] of Object.entries(SECTION_OF_ITEM)) {
      expect(isReviewEditableItem(item)).toBe(true);
      expect(deferred).toContain(section);
    }
  });

  it("locks the other items while the application is reviewed", () => {
    expect(isSetupItemLocked("UNDER_REVIEW", "photo")).toBe(true);
    expect(isSetupItemLocked("SUBMITTED", "babysitting")).toBe(true);
    expect(isSetupItemLocked("UNDER_REVIEW", "hours")).toBe(false);
    expect(isSetupItemLocked("NEEDS_CHANGES", "photo")).toBe(false);
  });
});
