import type { Database } from "../../integrations/supabase/types";

type ProvidersRow = Database["public"]["Tables"]["providers"]["Row"];
type ProfilesRow = Database["public"]["Tables"]["profiles"]["Row"];

/** Scalar columns loaded by `useMyProvider` on web (and mirrored on mobile). */
export const MY_PROVIDER_SCALAR_COLUMNS = [
  "id",
  "profile_id",
  "bio_en",
  "bio_ar",
  "years_experience",
  "hourly_rate",
  "city",
  "governorate",
  "offering_mode",
  "country",
  "languages",
  "is_active",
  "is_verified",
  "is_top_pro",
  "vacation_mode",
  "onboarding_status",
  "submitted_at",
  "review_reason_public",
  "review_reason_code",
  "buffer_minutes",
  "min_notice_hours",
  "max_advance_days",
  "max_children_per_booking",
  "created_at",
] as const satisfies readonly (keyof ProvidersRow)[];

/** Mobile app only — elder-care service gating reads `care_type` (column exists in DB; types may lag). */
export const MY_PROVIDER_MOBILE_EXTRA_COLUMNS = ["care_type"] as const;

export const MY_PROVIDER_MOBILE_SCALAR_COLUMNS = [
  ...MY_PROVIDER_SCALAR_COLUMNS,
  ...MY_PROVIDER_MOBILE_EXTRA_COLUMNS,
] as const;

export const MY_PROVIDER_SELECT = `${MY_PROVIDER_SCALAR_COLUMNS.join(
  ", ",
)}, profile:profiles(*), ratings:ratings_summary(*), trust:trust_scores(*)`;

export const MY_PROVIDER_MOBILE_SELECT = `${MY_PROVIDER_MOBILE_SCALAR_COLUMNS.join(
  ", ",
)}, profile:profiles(*), ratings:ratings_summary(*)`;

/** Pre-#1079 web select (regression tests only). */
export const LEGACY_MY_PROVIDER_SELECT_WITHOUT_BOOKING_RULES = `${MY_PROVIDER_SCALAR_COLUMNS.filter(
  (column) =>
    column !== "buffer_minutes" &&
    column !== "min_notice_hours" &&
    column !== "max_advance_days" &&
    column !== "max_children_per_booking",
).join(", ")}, profile:profiles(*), ratings:ratings_summary(*), trust:trust_scores(*)`;

export type MyProviderScalars = Pick<ProvidersRow, (typeof MY_PROVIDER_SCALAR_COLUMNS)[number]>;

export type MyProvider = MyProviderScalars & {
  profile: ProfilesRow | null;
  ratings: Database["public"]["Tables"]["ratings_summary"]["Row"][] | null;
  trust: Database["public"]["Tables"]["trust_scores"]["Row"][] | null;
};

export type MyProviderMobile = MyProvider & {
  care_type: "nurse" | "companion" | null;
};
