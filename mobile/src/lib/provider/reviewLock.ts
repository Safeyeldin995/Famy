import { rpcErrorKey } from "@shared/rpcErrorMessage";

const REVIEW_STATUSES = ["SUBMITTED", "UNDER_REVIEW"];

/** The application is being reviewed: the server refuses edits, so setup screens turn read-only. */
export function isUnderReview(status: string | null | undefined): boolean {
  return !!status && REVIEW_STATUSES.includes(status);
}

/** Working hours live in their own table and stay editable while the application is reviewed. */
export function isSetupItemLocked(status: string | null | undefined, item: string): boolean {
  return isUnderReview(status) && item !== "hours";
}

/** Known database errors get their own text; everything else keeps the section's save error. */
export function saveErrorKey(error: unknown, fallbackKey = "providerApply.saveError"): string {
  const key = rpcErrorKey(error);
  return key === "common.somethingWentWrong" ? fallbackKey : key;
}
