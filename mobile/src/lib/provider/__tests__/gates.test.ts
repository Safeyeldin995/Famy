import { describe, expect, it } from "vitest";
import {
  providerCanUseNativeApp,
  providerStatusBodyKey,
  providerStatusNativePath,
  providerStatusTitleKey,
} from "../gates";

describe("providerStatusNativePath", () => {
  it("routes draft and missing providers to apply", () => {
    expect(providerStatusNativePath(false, undefined)).toBe("/pro-apply");
    expect(providerStatusNativePath(true, "DRAFT")).toBe("/pro-apply");
    expect(providerStatusNativePath(true, null)).toBe("/pro-apply");
  });

  it("routes post-draft onboarding statuses to setup home", () => {
    for (const status of ["NEEDS_CHANGES", "REJECTED", "SUSPENDED"]) {
      expect(providerStatusNativePath(true, status)).toBe("/pro-setup-home");
    }
  });

  it("routes submitted and under review to setup home (#448)", () => {
    expect(providerStatusNativePath(true, "SUBMITTED")).toBe("/pro-setup-home");
    expect(providerStatusNativePath(true, "UNDER_REVIEW")).toBe("/pro-setup-home");
  });

  it("keeps gated providers on routes that include the account menu (#447)", () => {
    const gated = ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "NEEDS_CHANGES", "REJECTED", "SUSPENDED"];
    for (const status of gated) {
      const path = providerStatusNativePath(true, status);
      expect(["/pro-apply", "/pro-setup-home"]).toContain(path);
    }
  });
});

describe("provider gate copy helpers", () => {
  it("exposes distinct title keys per terminal status (#459)", () => {
    expect(providerStatusTitleKey(true, "REJECTED")).toBe("pro.onboardingWizard.status.REJECTED");
    expect(providerStatusTitleKey(true, "SUSPENDED")).toBe("pro.onboardingWizard.status.SUSPENDED");
    expect(providerStatusTitleKey(true, "UNDER_REVIEW")).toBe(
      "pro.onboardingWizard.status.UNDER_REVIEW",
    );
  });

  it("maps under-review body copy", () => {
    expect(providerStatusBodyKey(true, "UNDER_REVIEW")).toBe(
      "pro.onboardingWizard.statusBody.UNDER_REVIEW",
    );
  });
});

describe("providerCanUseNativeApp", () => {
  it("opens the tabs for everyone past the application", () => {
    for (const status of [
      "APPROVED",
      "SUBMITTED",
      "UNDER_REVIEW",
      "NEEDS_CHANGES",
      "REJECTED",
      "SUSPENDED",
    ]) {
      expect(providerCanUseNativeApp(true, status)).toBe(true);
    }
    expect(providerCanUseNativeApp(true, "DRAFT")).toBe(false);
    expect(providerCanUseNativeApp(false, "APPROVED")).toBe(false);
  });
});
describe("status groups shared with web /pro (proState)", () => {
  it("gives each web status group one title and body", async () => {
    const { proState } = await import("@shared/provider/proHomeModel");
    const statuses = [
      "DRAFT",
      "SUBMITTED",
      "UNDER_REVIEW",
      "NEEDS_CHANGES",
      "REJECTED",
      "SUSPENDED",
    ];
    for (const a of statuses)
      for (const b of statuses) {
        const same = proState(a) === proState(b);
        expect(providerStatusTitleKey(true, a) === providerStatusTitleKey(true, b)).toBe(same);
        expect(providerStatusBodyKey(true, a) === providerStatusBodyKey(true, b)).toBe(same);
      }
    expect(providerStatusTitleKey(false, "APPROVED")).toBe("pro.gateway.title");
    expect(providerStatusBodyKey(true, "NEEDS_CHANGES")).toBe(
      "pro.onboardingWizard.changesRequired",
    );
  });
});
