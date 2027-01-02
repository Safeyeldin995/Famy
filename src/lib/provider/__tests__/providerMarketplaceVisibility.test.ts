import { describe, expect, it } from "vitest";
import {
  collapseEligibilityForDisplay,
  filterEligibilityRowsForOffering,
  providerBookableSummary,
} from "../providerMarketplaceVisibility";
import { visibilityModel } from "../proHomeModel";

const row = (
  service_id: string,
  service_mode: "online" | "in_person",
  is_eligible: boolean,
  failure_reasons: string[] = [],
) => ({
  service_id,
  service_mode,
  is_eligible,
  failure_reasons,
  service_name_ar: service_id,
  service_name_en: service_id,
});

describe("providerMarketplaceVisibility", () => {
  it("online-only tutor: online eligible rows count as visible; in_person checks are absent", () => {
    const rpc = [row("quran", "online", true)];
    expect(filterEligibilityRowsForOffering(rpc, "online")).toEqual(rpc);
    const collapsed = collapseEligibilityForDisplay(rpc, "online");
    expect(collapsed).toEqual([{ ...row("quran", "online", true), service_mode: "online" }]);
    expect(providerBookableSummary(rpc, "online")).toMatchObject({
      bookable: true,
      visibleServiceCount: 1,
      headlineKey: "proHome.visibleTitle",
    });
  });

  it("online-only with only in_person RPC rows is treated as not visible", () => {
    const rpc = [
      row("quran", "in_person", false, ["Active Provider and Service zone coverage is missing"]),
    ];
    expect(filterEligibilityRowsForOffering(rpc, "online")).toEqual([]);
    expect(providerBookableSummary(rpc, "online").bookable).toBe(false);
  });

  it("legacy row without service_mode counts for the provider offering_mode", () => {
    const legacy = {
      service_id: "quran",
      is_eligible: true,
      failure_reasons: [],
      service_name_ar: "قرآن",
      service_name_en: "Quran",
    };
    expect(providerBookableSummary([legacy], "online")).toMatchObject({
      bookable: true,
      visibleServiceCount: 1,
    });
  });

  it("both modes: visible online only shows partial headline and in_person gaps", () => {
    const rpc = [
      row("quran", "online", true),
      row("quran", "in_person", false, ["Active Provider and Service zone coverage is missing"]),
    ];
    const summary = providerBookableSummary(rpc, "both");
    expect(summary).toMatchObject({
      bookable: true,
      partialOnlineOnly: true,
      headlineKey: "proHome.visibleTitleOnline",
    });
    const collapsed = collapseEligibilityForDisplay(rpc, "both");
    expect(collapsed.filter((r) => r.is_eligible)).toHaveLength(1);
    expect(collapsed.some((r) => !r.is_eligible && r.service_mode === "in_person")).toBe(true);
  });

  it("in_person babysitter: unchanged single-mode collapse", () => {
    const rpc = [row("sit", "in_person", true)];
    expect(providerBookableSummary(rpc, "in_person").headlineKey).toBe("proHome.visibleTitle");
    expect(collapseEligibilityForDisplay(rpc, "in_person")).toEqual([
      { ...row("sit", "in_person", true), service_mode: "in_person" },
    ]);
  });

  it("visibility groups never put in-review badge on unsupported-online reasons", () => {
    const m = visibilityModel(
      [
        row("sit", "in_person", true),
        row("sit", "online", false, [
          "This category is not enabled for online sessions",
          "This service is not enabled for online sessions",
        ]),
      ],
      { lang: "ar", offeringMode: "both" },
    );
    expect(m.visible).toBe(true);
    expect(m.groups.some((g) => g.inReview)).toBe(false);
  });

  it("both modes: drops online-not-supported rows when in_person is eligible", () => {
    const rpc = [
      row("sit", "in_person", true),
      row("sit", "online", false, [
        "This category is not enabled for online sessions",
        "This service is not enabled for online sessions",
      ]),
    ];
    const collapsed = collapseEligibilityForDisplay(rpc, "both");
    expect(collapsed.filter((r) => !r.is_eligible)).toHaveLength(0);
    const modelTails = collapsed
      .filter((r) => !r.is_eligible)
      .flatMap((r) => r.failure_reasons ?? []);
    expect(modelTails).toEqual([]);
  });

  it("both modes in-home-only: never surfaces online-off reasons", () => {
    const rpc = [
      row("sit", "in_person", true),
      row("sit", "online", false, [
        "This category is not enabled for online sessions",
        "This service is not enabled for online sessions",
      ]),
    ];
    const m = visibilityModel(rpc, { lang: "ar", offeringMode: "both" });
    expect(m.visible).toBe(true);
    expect(m.groups).toHaveLength(0);
    const collapsed = collapseEligibilityForDisplay(rpc, "both");
    expect(collapsed.filter((r) => !r.is_eligible)).toHaveLength(0);
  });

  it("online-only: one service-off line when online is switched off, not under review", () => {
    const rpc = [
      row("quran", "online", false, [
        "This category is not enabled for online sessions",
        "This service is not enabled for online sessions",
      ]),
    ];
    const m = visibilityModel(rpc, { lang: "ar", offeringMode: "online" });
    expect(m.visible).toBe(false);
    expect(m.groups).toHaveLength(1);
    expect(m.groups[0]?.titleKey).toBe("pro.profile.eligibilityReasons.serviceOnlineOff");
    expect(m.groups.every((g) => g.titleKey !== "proHome.reviewingServices")).toBe(true);
  });

  it("both modes babysitting without hours: only working-hours gap, no online-off copy", () => {
    const rpc = [
      row("sit", "in_person", false, ["Provider has no valid availability"]),
      row("sit", "online", false, [
        "This category is not enabled for online sessions",
        "This service is not enabled for online sessions",
      ]),
    ];
    const m = visibilityModel(rpc, { lang: "ar", offeringMode: "both" });
    expect(m.visible).toBe(false);
    expect(m.groups).toHaveLength(1);
    expect(m.groups[0]?.id).toBe("hours");
  });

  it("fully hidden when every offered mode fails", () => {
    const rpc = [
      row("a", "online", false, ["Provider has no valid availability"]),
      row("a", "in_person", false, ["Provider has no valid availability"]),
    ];
    expect(providerBookableSummary(rpc, "both").bookable).toBe(false);
    expect(collapseEligibilityForDisplay(rpc, "both")).toHaveLength(2);
  });
});