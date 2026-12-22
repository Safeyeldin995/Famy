/** Pure helpers for the plain services list and the focused service page. */
export type ServiceRowStatusWord = "svcVisible" | "svcReview" | "svcNotInArea" | "svcNeedsChange" | "svcPaused" | null;

export function serviceStatusWord(
  rowStatus: string | null | undefined,
  elig?: { is_eligible: boolean; failure_reasons?: string[] | null } | null,
): ServiceRowStatusWord {
  if (rowStatus === "pending") return "svcReview";
  if (rowStatus === "rejected") return "svcNeedsChange";
  if (rowStatus === "paused") return "svcPaused";
  if (!elig) return null;
  if (elig.is_eligible) return "svcVisible";
  const reasons = (elig.failure_reasons ?? []).join(" ").toLowerCase();
  return /zone|coverage/.test(reasons) ? "svcNotInArea" : null;
}

export function toWesternDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٫,]/g, ".");
}

export function parsePrice(input: string): number | null {
  const n = Number(toWesternDigits(input).trim());
  return input.trim() !== "" && Number.isFinite(n) ? n : null;
}

/** Companion elder care is priced hourly inside the server's companion range; other services use the catalog range. */
export function priceBoundsFor(args: {
  categorySlug?: string | null;
  pricingModel?: string | null;
  careType?: string | null;
  careLoaded: boolean;
  companionRange: { min: number; max: number } | null | undefined;
  min: number | null;
  max: number | null;
}): { min: number | null; max: number | null; pending: boolean } {
  const elderHourly = args.categorySlug === "elderly-care" && args.pricingModel === "hourly";
  if (!elderHourly) return { min: args.min, max: args.max, pending: false };
  if (!args.careLoaded) return { min: null, max: null, pending: true };
  if (args.careType !== "companion") return { min: args.min, max: args.max, pending: false };
  if (!args.companionRange) return { min: null, max: null, pending: true };
  return { ...args.companionRange, pending: false };
}

/** Removed services disappear from the list and can be requested again. */
export function removeRemovedServices<T extends { status?: string | null }>(rows: readonly T[]): T[] {
  return rows.filter((r) => r.status !== "removed");
}
