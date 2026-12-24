import { memberAgeFromDate, memberToday } from "../familyMemberAge";

/**
 * An account is for people aged 18 and over, on the website and in the app: customers and
 * providers. A parent books for their children, who are family members (child profiles).
 * The database holds the same number in account_min_age_years().
 */
export const ACCOUNT_MIN_AGE_YEARS = 18;

/** True when this birth date is old enough to hold an account today (Cairo). */
export function accountAgeAllowed(
  dateOfBirth: string | null | undefined,
  today = memberToday(),
): boolean {
  const age = dateOfBirth ? memberAgeFromDate(dateOfBirth, today) : null;
  return age !== null && age.years >= ACCOUNT_MIN_AGE_YEARS;
}

/** The database refused to store a birth date under 18 (tg_account_min_age). */
export function isAccountAgeError(error: unknown): boolean {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" && message.includes("ACCOUNT_AGE_MINIMUM");
}
