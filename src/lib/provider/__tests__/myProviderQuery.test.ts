import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { queryMyProvider } from "@/lib/provider/fetchMyProvider";
import { readProviderBookingRules } from "@/lib/provider/providerBookingRules";
import { MY_PROVIDER_MOBILE_SELECT, MY_PROVIDER_SELECT } from "@/lib/provider/myProviderSelect";
import {
  createMyProviderQueryFake,
  LEGACY_MY_PROVIDER_SELECT_WITHOUT_BOOKING_RULES,
} from "@/lib/provider/__tests__/myProviderSupabaseFake";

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

describe("queryMyProvider with selective Supabase fake", () => {
  it("returns booking rules only when the select includes those columns", async () => {
    const fake = createMyProviderQueryFake(FULL_PROVIDER_ROW);
    const loaded = await queryMyProvider(fake.deps, MY_PROVIDER_SELECT);
    expect(fake.lastSelect()).toBe(MY_PROVIDER_SELECT);
    expect(readProviderBookingRules(loaded)).toEqual({
      buffer_minutes: 15,
      min_notice_hours: 1,
      max_advance_days: 30,
    });
  });

  it("omits booking rules when the legacy select list is used", async () => {
    const fake = createMyProviderQueryFake(FULL_PROVIDER_ROW);
    const loaded = await queryMyProvider(
      fake.deps,
      LEGACY_MY_PROVIDER_SELECT_WITHOUT_BOOKING_RULES,
    );
    expect(readProviderBookingRules(loaded)).toBeNull();
    expect(loaded).not.toHaveProperty("buffer_minutes");
  });

  it("wires useMyProvider through queryMyProvider instead of an inline select", () => {
    const providerQueriesPath = fileURLToPath(
      new URL("../../db/provider-queries.ts", import.meta.url),
    );
    const source = readFileSync(providerQueriesPath, "utf8");
    expect(source).toContain("queryMyProvider(myProviderQueryDeps())");
    expect(source).toContain("myProviderQueryDeps");
    expect(source).not.toMatch(/from\("providers"\)\s*\n\s*\.select\(\s*`id, profile_id/);
  });

  it("loads care_type on the mobile select only", async () => {
    const fake = createMyProviderQueryFake(FULL_PROVIDER_ROW);
    const loaded = await queryMyProvider(fake.deps, MY_PROVIDER_MOBILE_SELECT);
    expect((loaded as { care_type?: string | null } | null)?.care_type).toBe("companion");
    expect(MY_PROVIDER_MOBILE_SELECT).toContain("care_type");
  });
});