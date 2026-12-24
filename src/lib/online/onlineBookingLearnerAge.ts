import { accountAgeAllowed } from "../account/accountAge";
import { memberAgeFromDate } from "../familyMemberAge";

/** A child under this age has an online lesson with a parent present or following it. */
const PARENT_SUPERVISION_UNDER_AGE_YEARS = 12;

/** Stored on bookings.supervision_mode when a parent confirms supervising a child's online lesson. */
export const ONLINE_PARENT_SUPERVISION_MODE = "parent_online" as const;

/**
 * - birth_date_required: the learner has no date of birth yet.
 * - age_minimum: the account holder is under 18 («أنا»); a parent books from their own account.
 * - parent_supervision_required: the parent is booking for their own child under 12; allowed
 *   once the parent confirms «هبقى موجود مع ابني أو متابع الحصة».
 */
export type OnlineLearnerAgeIssue =
  "birth_date_required" | "age_minimum" | "parent_supervision_required";

export function onlineBookingLearnerAgeIssue(
  forWhom: string,
  profileDateOfBirth: string | null | undefined,
  familyMembers: { id: string; date_of_birth: string }[],
): OnlineLearnerAgeIssue | null {
  const forSelf = forWhom === "myself";
  const dob = forSelf
    ? profileDateOfBirth
    : familyMembers.find((m) => m.id === forWhom)?.date_of_birth;
  if (!dob) return "birth_date_required";
  if (forSelf) return accountAgeAllowed(dob) ? null : "age_minimum";
  const age = memberAgeFromDate(dob);
  return !age || age.years < PARENT_SUPERVISION_UNDER_AGE_YEARS
    ? "parent_supervision_required"
    : null;
}

/** True when the learner can book: no issue, or a child under 12 whose parent confirmed. */
export function onlineLearnerReady(
  issue: OnlineLearnerAgeIssue | null,
  parentSupervisionConfirmed: boolean,
): boolean {
  if (issue === null) return true;
  return issue === "parent_supervision_required" && parentSupervisionConfirmed;
}

/** supervision_mode to send with an online booking. */
export function onlineBookingSupervisionMode(
  issue: OnlineLearnerAgeIssue | null,
  parentSupervisionConfirmed: boolean,
): typeof ONLINE_PARENT_SUPERVISION_MODE | null {
  return issue === "parent_supervision_required" && parentSupervisionConfirmed
    ? ONLINE_PARENT_SUPERVISION_MODE
    : null;
}
