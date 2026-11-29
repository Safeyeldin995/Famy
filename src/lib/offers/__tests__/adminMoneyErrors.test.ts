import { describe, expect, it } from "vitest";
import { adminMoneyErrorKey } from "../adminMoneyErrors";
import {
  guaranteeCoversAnyCategory,
  providerServiceCategorySlugs,
} from "../launchOffers";
import { coveredPlaceholderKey } from "@/lib/lessonReports/lessonReports";

describe("admin money refusals (#614)", () => {
  it("maps each refusal to its own message", () => {
    expect(adminMoneyErrorKey("CARD_OVERPAY_OUTSTANDING: 120 still to take back")).toBe(
      "admin.paymentSituation.overpayBlocksResolve",
    );
    expect(adminMoneyErrorKey("GUARANTEE_ALREADY_DECIDED")).toBe(
      "firstLessonGuarantee.review.errors.alreadyDecided",
    );
    expect(adminMoneyErrorKey("GUARANTEE_BLOCKED:money_flag_open")).toBe(
      "firstLessonGuarantee.review.errors.moneyFlagOpen",
    );
    expect(adminMoneyErrorKey("GUARANTEE_BLOCKED:nothing_left")).toBe(
      "firstLessonGuarantee.review.errors.nothingLeft",
    );
    expect(adminMoneyErrorKey("something else")).toBe("adminOps.actionError");
  });
});

describe("guarantee promise by the tutor's real sections (#620)", () => {
  const settings = {
    enabled: true,
    window_hours: 24,
    max_per_30_days: 2,
    category_slugs: ["quran", "music"],
  };
  it("reads the sections from the provider's services", () => {
    const provider = {
      services: [
        { service: { category: { slug: "quran" } } },
        { service: { category: null } },
        { service: { category: { slug: "quran" } } },
      ],
    };
    expect(providerServiceCategorySlugs(provider)).toEqual(["quran"]);
    expect(providerServiceCategorySlugs(null)).toEqual([]);
  });
  it("shows the line only when a real section is covered", () => {
    expect(guaranteeCoversAnyCategory(settings as never, ["quran"])).toBe(true);
    expect(guaranteeCoversAnyCategory(settings as never, ["tutoring", "babysitting"])).toBe(false);
  });
});

describe("lesson report example (#611)", () => {
  it("fits the lesson", () => {
    expect(coveredPlaceholderKey("quran")).toBe("lessonReport.write.coveredPlaceholderQuran");
    expect(coveredPlaceholderKey("music")).toBe("lessonReport.write.coveredPlaceholderMusic");
    expect(coveredPlaceholderKey("school")).toBe("lessonReport.write.coveredPlaceholder");
  });
});
