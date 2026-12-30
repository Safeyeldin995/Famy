import { describe, expect, it } from "vitest";
import {
  EMPTY_PROVIDER_BOOKING_RULES_FORM,
  mergeProviderBookingRulesFormFromServer,
  mergeProviderBookingRulesFromServer,
  providerBookingRulesNumericPatch,
  providerBookingRulesPatch,
  providerBookingRulesToForm,
  readProviderBookingRules,
  readProviderBookingRulesForm,
} from "@/lib/provider/providerBookingRules";

describe("providerBookingRules", () => {
  it("reads saved 1 / 15 / 30 when the provider row includes the columns", () => {
    const rules = readProviderBookingRules({
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    });
    expect(rules).toEqual({
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    });
    expect(readProviderBookingRulesForm(rules)).toEqual({
      buffer_minutes: "15",
      min_notice_hours: "1",
      max_advance_days: "30",
    });
  });

  it("returns null when any booking rule column was not loaded", () => {
    expect(
      readProviderBookingRules({
        buffer_minutes: 15,
        min_notice_hours: 1,
      } as never),
    ).toBeNull();
    expect(readProviderBookingRules({ id: "p1" } as never)).toBeNull();
  });

  it("sends only changed rules in the save patch", () => {
    const baseline = providerBookingRulesToForm({
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    });
    const edited = { ...baseline, min_notice_hours: "2" };
    expect(providerBookingRulesPatch(baseline, edited)).toEqual({ min_notice_hours: 2 });
    expect(providerBookingRulesPatch(baseline, baseline)).toBeNull();
  });

  it("builds numeric patches for per-chip saves on mobile", () => {
    const baseline = { buffer_minutes: 15, min_notice_hours: 1, max_advance_days: 30 };
    expect(providerBookingRulesNumericPatch(baseline, { ...baseline, buffer_minutes: 30 })).toEqual(
      { buffer_minutes: 30 },
    );
    expect(providerBookingRulesNumericPatch(baseline, baseline)).toBeNull();
  });

  it("keeps touched fields local while refreshing the baseline from the server", () => {
    const loaded = {
      buffer_minutes: "30",
      min_notice_hours: "5",
      max_advance_days: "30",
    };
    const current = { buffer_minutes: "15", min_notice_hours: "4", max_advance_days: "30" };
    const touched = new Set(["min_notice_hours"] as const);
    expect(mergeProviderBookingRulesFormFromServer(loaded, current, touched)).toEqual({
      buffer_minutes: "30",
      min_notice_hours: "4",
      max_advance_days: "30",
    });
    expect(
      mergeProviderBookingRulesFromServer(
        { buffer_minutes: 30, min_notice_hours: 5, max_advance_days: 30 },
        { buffer_minutes: 15, min_notice_hours: 4, max_advance_days: 30 },
        touched,
      ),
    ).toEqual({ buffer_minutes: 30, min_notice_hours: 4, max_advance_days: 30 });
  });

  it("does not fabricate defaults in the empty form", () => {
    expect(EMPTY_PROVIDER_BOOKING_RULES_FORM).toEqual({
      buffer_minutes: "",
      min_notice_hours: "",
      max_advance_days: "",
    });
  });
});
