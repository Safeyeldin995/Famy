import { describe, expect, it } from "vitest";
import {
  shouldShowMobileCustomerExplanationPushModal,
  shouldShowMobileLaunchPushModal,
} from "@/lib/push/mobilePromptPolicy";

describe("mobile push prompt policy", () => {
  it("shows the launch modal once to signed-in customers and providers while undetermined", () => {
    expect(shouldShowMobileLaunchPushModal("provider", "undetermined", false)).toBe(true);
    expect(shouldShowMobileLaunchPushModal("customer", "undetermined", false)).toBe(true);
    expect(shouldShowMobileLaunchPushModal("customer", "undetermined", true)).toBe(false);
    expect(shouldShowMobileLaunchPushModal("customer", "denied", false)).toBe(false);
    expect(shouldShowMobileLaunchPushModal("provider", "undetermined", true)).toBe(false);
    expect(shouldShowMobileLaunchPushModal("provider", "granted", false)).toBe(false);
  });

  it("still offers the post-booking explanation when the launch prompt was not seen", () => {
    expect(shouldShowMobileCustomerExplanationPushModal("undetermined", false)).toBe(true);
    expect(shouldShowMobileCustomerExplanationPushModal("undetermined", true)).toBe(false);
    expect(shouldShowMobileCustomerExplanationPushModal("denied", false)).toBe(false);
  });
});
