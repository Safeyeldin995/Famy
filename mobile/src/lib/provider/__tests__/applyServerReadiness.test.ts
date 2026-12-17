import { describe, expect, it } from "vitest";
import {
  APPLY_REQUIREMENT_PLACES,
  applyBlockingItems,
  applyResumeStep,
  serverMissingItems,
} from "@shared/provider/applyServerMissing";
import * as sharedLock from "@shared/provider/reviewLock";
import { serverRequirementCodes } from "@shared/provider/__tests__/onboardingSql";
import ar from "@shared/i18n/locales/ar";
import * as appLock from "../reviewLock";

// The app wizard reads readiness only from the server list (provider_onboarding_requirements),
// through the same shared rules as the web wizard.
describe("app apply readiness comes from the server", () => {
  it("maps and labels every code of the server list", () => {
    const errors = ar.pro.onboardingWizard.errors as Record<string, string>;
    for (const code of serverRequirementCodes()) {
      expect(APPLY_REQUIREMENT_PLACES[code], code).toBeTruthy();
      expect(errors[code], code).toBeTruthy();
    }
  });

  it("sends the applicant to the first section the server still misses", () => {
    const items = serverMissingItems(["national_id_required", "zone_required"]);
    expect(applyBlockingItems(2, items).map((i) => [i.code, i.anchor])).toEqual([
      ["zone_required", "zones"],
    ]);
    expect(applyResumeStep(["national_id_required", "zone_required"])).toBe(2);
  });
});

describe("review lock is the shared copy", () => {
  it("re-exports the website rules", () => {
    expect(appLock.isSetupItemLocked).toBe(sharedLock.isSetupItemLocked);
    expect(appLock.REVIEW_EDITABLE_ITEMS).toBe(sharedLock.REVIEW_EDITABLE_ITEMS);
  });
});

describe("app apply saves send what is on screen", () => {
  it("clears the birth date and the age groups instead of leaving them out", async () => {
    const { applyPersonalPayload, applyBabysittingPayload } = await import("../applyDraft");
    expect(applyPersonalPayload({ name: "A", birthDate: "" }).date_of_birth).toBeNull();
    expect(
      applyBabysittingPayload({ maxChildren: 2, ageGroups: [] }).age_group_capabilities,
    ).toEqual([]);
  });
});
