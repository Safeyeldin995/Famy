import { describe, expect, it } from "vitest";
import { pendingTeachingServiceIds } from "../pendingTeachingServices";
import { visibilityModel } from "../proHomeModel";

describe("pendingTeachingServiceIds", () => {
  it("includes services with a pending capability in price range", () => {
    const ids = pendingTeachingServiceIds(
      [{ service_id: "tutor", status: "pending", session_price: 200 }],
      [{ id: "tutor", minimum_price: 100, maximum_price: 500 }],
    );
    expect([...ids]).toEqual(["tutor"]);
  });
});

describe("visibilityModel subject pending", () => {
  it("shows subject review without a price button when admin is reviewing", () => {
    const m = visibilityModel(
      [
        {
          service_id: "school",
          is_eligible: false,
          failure_reasons: ["No approved teaching subject with a valid session price"],
          service_name_ar: "مدرسة",
          service_name_en: "school",
        },
      ],
      { lang: "ar", pendingTeaching: new Set(["school"]) },
    );
    expect(m.groups).toHaveLength(1);
    expect(m.groups[0]).toMatchObject({
      id: "subjectPending",
      titleKey: "proHome.subjectPriceReview",
      inReview: true,
      button: undefined,
    });
  });
});