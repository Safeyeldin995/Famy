import type { Database } from "@/integrations/supabase/types";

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

export const MY_PROVIDER_SELECT = `${MY_PROVIDER_SCALAR_COLUMNS.join(
  ", ",
)}, profile:profiles(*), ratings:ratings_summary(*), trust:trust_scores(*)`;

export type MyProviderScalars = Pick<ProvidersRow, (typeof MY_PROVIDER_SCALAR_COLUMNS)[number]>;

export type MyProvider = MyProviderScalars & {
  profile: ProfilesRow | null;
  ratings: Database["public"]["Tables"]["ratings_summary"]["Row"][] | null;
  trust: Database["public"]["Tables"]["trust_scores"]["Row"][] | null;
};
