import { rpcErrorKey } from "@shared/rpcErrorMessage";

const REVIEW_STATUSES = ["SUBMITTED", "UNDER_REVIEW"];

/** The application is being reviewed: the server refuses edits, so setup screens turn read-only. */
export function isUnderReview(status: string | null | undefined): boolean {
  return !!status && REVIEW_STATUSES.includes(status);
}

/**
 * Items the server still accepts while the application is reviewed: working
 * hours (own table), personal details, about and references (deferred saves in
 * provider_save_onboarding_section) and the elder care type
 * (provider_set_elder_care_terms), which approval needs. Same list as the web.
 */
const REVIEW_EDITABLE_ITEMS = ["hours", "personal", "about", "reference", "elder-care"];

export function isSetupItemLocked(status: string | null | undefined, item: string): boolean {
  return isUnderReview(status) && !REVIEW_EDITABLE_ITEMS.includes(item);
}

/** Known database errors get their own text; everything else keeps the section's save error. */
export function saveErrorKey(error: unknown, fallbackKey = "providerApply.saveError"): string {
  const key = rpcErrorKey(error);
  return key === "common.somethingWentWrong" ? fallbackKey : key;
}
