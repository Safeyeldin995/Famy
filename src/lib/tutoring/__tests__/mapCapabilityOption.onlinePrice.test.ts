import { describe, expect, it } from "vitest";
import { mapCapabilityOption } from "@/lib/db/teaching-queries";
import { capabilitySessionPriceFromOption } from "../capabilitySessionPrice";

describe("mapCapabilityOption online_session_price", () => {
  const row = {
    id: "cap-1",
    provider_id: "p1",
    service_id: "s1",
    subject_id: "sub1",
    curriculum_id: "cur1",
    level_id: "lvl1",
    session_duration_min: 60,
    session_price: 400,
    online_session_price: 250,
    status: "approved" as const,
    submitted_at: "2026-01-01T00:00:00Z",
    subject: {
      code: "math",
      name_en: "Math",
      name_ar: "رياضيات",
      max_session_duration_min: 120,
    },
    curriculum: { code: "british", name_en: "British", name_ar: "بريطاني" },
    level: { code: "g4", name_en: "G4", name_ar: "رابع" },
    service: {
      online_allowed: true,
      category: { slug: "tutoring", online_allowed: true },
    },
  };

  it("exposes at-home and online prices separately; customer online quote uses the helper", () => {
    const option = mapCapabilityOption(row);
    expect(option.price).toBe(400);
    expect(option.onlineSessionPrice).toBe(250);
    expect(capabilitySessionPriceFromOption(option, "online")).toBe(250);
    expect(capabilitySessionPriceFromOption(option, "in_person")).toBe(400);
  });

  it("falls back to at-home online when online_session_price is null", () => {
    const option = mapCapabilityOption({ ...row, online_session_price: null });
    expect(option.onlineSessionPrice).toBeNull();
    expect(capabilitySessionPriceFromOption(option, "online")).toBe(400);
  });
});