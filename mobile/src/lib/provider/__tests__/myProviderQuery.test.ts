import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { queryMyProvider } from "@shared/provider/fetchMyProvider";
import { MY_PROVIDER_MOBILE_SELECT } from "@shared/provider/myProviderSelect";
import { readProviderBookingRules } from "@shared/provider/providerBookingRules";
import {
  createMyProviderQueryFake,
  LEGACY_MY_PROVIDER_SELECT_WITHOUT_BOOKING_RULES,
} from "@shared/provider/__tests__/myProviderSupabaseFake";

const FULL_PROVIDER_ROW = {
  id: "prov-1",
  profile_id: "user-1",
  bio_en: "",
  bio_ar: "",
  years_experience: 1,
  hourly_rate: 100,
  city: "Cairo",
  governorate: "Cairo",
  offering_mode: "home",
  country: "EG",
  languages: ["ar"],
  is_active: true,
  is_verified: true,
  is_top_pro: false,
  vacation_mode: false,
  onboarding_status: "APPROVED",
  submitted_at: null,
  review_reason_public: null,
  review_reason_code: null,
  buffer_minutes: 15,
  min_notice_hours: 1,
  max_advance_days: 30,
  max_children_per_booking: 2,
  care_type: "companion",
  created_at: "2026-01-01T00:00:00Z",
};

describe("mobile queryMyProvider", () => {
  it("wires useMyProvider through queryMyProvider with the mobile select", () => {
    const queriesPath = fileURLToPath(new URL("../queries.ts", import.meta.url));
    const source = readFileSync(queriesPath, "utf8");
    expect(source).toContain("queryMyProvider<MyProviderMobile | null>(myProviderQueryDeps()");
    expect(source).toContain("MY_PROVIDER_MOBILE_SELECT");
    expect(source).not.toMatch(/\.select\(\s*`id, profile_id/);
  });

  it("uses the mobile select with care_type and booking rules", async () => {
    const fake = createMyProviderQueryFake(FULL_PROVIDER_ROW);
    const loaded = await queryMyProvider(fake.deps, MY_PROVIDER_MOBILE_SELECT);
    expect(fake.lastSelect()).toBe(MY_PROVIDER_MOBILE_SELECT);
    expect((loaded as { care_type?: string } | null)?.care_type).toBe("companion");
    expect(readProviderBookingRules(loaded)).toEqual({
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    });
  });

  it("drops booking rules when the legacy web select is used", async () => {
    const fake = createMyProviderQueryFake(FULL_PROVIDER_ROW);
    const loaded = await queryMyProvider(
      fake.deps,
      LEGACY_MY_PROVIDER_SELECT_WITHOUT_BOOKING_RULES,
    );
    expect(readProviderBookingRules(loaded)).toBeNull();
  });
});