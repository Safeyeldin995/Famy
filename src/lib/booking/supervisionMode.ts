import { isBabysittingCategorySlug } from "./babysittingRecipient";
import { isElderCareCategorySlug } from "./elderCareRecipient";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import { memberAgeFromDate, memberToday } from "../familyMemberAge";

export const SUPERVISION_MODES = ["cameras", "adult_present"] as const;
export type SupervisionMode = (typeof SUPERVISION_MODES)[number];

export function requiresSupervisionMode(categorySlug: string | null | undefined): boolean {
  return (
    isBabysittingCategorySlug(categorySlug) ||
    isElderCareCategorySlug(categorySlug) ||
    isTutoringCategorySlug(categorySlug)
  );
}

/**
 * Whether this booking asks «مين هيكون موجود مع الطفل؟». Babysitting always does. A lesson at
 * home does only for a family member under 18: an adult booking for themself, or for an adult
 * relative, is not asked (create_booking applies the same rule on the booking date, in Cairo).
 * A member with no usable birth date counts as a child. Today's age is used: a learner who is
 * 18 today is 18 on any later booking date, so this never hides a question the server needs.
 */
export function bookingNeedsSupervision(opts: {
  categorySlug: string | null | undefined;
  familyMemberId: string | null | undefined;
  familyMemberBirthDate?: string | null;
  today?: string;
}): boolean {
  if (!requiresSupervisionMode(opts.categorySlug)) return false;
  if (
    isBabysittingCategorySlug(opts.categorySlug) ||
    isElderCareCategorySlug(opts.categorySlug)
  ) {
    return true;
  }
  if (!opts.familyMemberId || opts.familyMemberId === "myself") return false;
  const age = opts.familyMemberBirthDate
    ? memberAgeFromDate(opts.familyMemberBirthDate, opts.today ?? memberToday())
    : null;
  return !age || age.years < 18;
}

export function isSupervisionMode(value: string | null | undefined): value is SupervisionMode {
  return value === "cameras" || value === "adult_present";
}

/** Online lesson for a child: the parent confirmed they are with the child or supervising. */
export const PARENT_ONLINE_SUPERVISION = "parent_online" as const;
export type BookingSupervisionValue = SupervisionMode | typeof PARENT_ONLINE_SUPERVISION;

/** Any supervision value worth showing on a booking (in-person choice or online parent note). */
export function hasSupervisionNote(
  value: string | null | undefined,
): value is BookingSupervisionValue {
  return isSupervisionMode(value) || value === PARENT_ONLINE_SUPERVISION;
}

type TranslateFn = (key: string, options?: Record<string, unknown>) => string;

export function supervisionModeOptionLabel(mode: SupervisionMode, t: TranslateFn): string {
  return t(`bookFlow.supervision.${mode}.title`);
}

export function supervisionModeProviderLabel(
  mode: string | null | undefined,
  t: TranslateFn,
): string | null {
  if (!hasSupervisionNote(mode)) return null;
  return t(`bookFlow.supervision.providerLine.${mode}`);
}
