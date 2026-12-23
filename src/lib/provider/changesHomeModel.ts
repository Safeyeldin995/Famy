import { pendingHomeModel, type PendingHomeData } from "./pendingHomeModel";

export type SubmitCompletion = {
  ok: boolean;
  complete?: boolean;
  errors?: Record<string, string>;
  /** Every missing item (provider_onboarding_requirements), not one per section. */
  missing?: string[];
};
export const applySteps = { basics: 1, services: 2, identity: 3 } as const;
export type ApplicationItem = keyof typeof applySteps;
const sectionRows: Record<string, string[]> = {
  personal: ["basics"],
  coverage: ["basics"],
  services: ["services"],
  documents: ["identity"],
  review: ["identity"],
  experience: ["about", "babysitting"],
  references: ["reference"],
  availability: ["hours"],
  teaching: ["subjects"],
  // Admin review sections (provider_admin_section_reviews / review_reason_code)
  identity_documents: ["identity"],
  personal_details: ["basics"],
  services_prices: ["services"],
  babysitting_ages: ["babysitting"],
  teaching_groups: ["subjects"],
  hours_zones: ["hours"],
};
/**
 * The sections the admin flagged: review_reason_code (one section, the first
 * one «اطلب تعديل» names) plus the sections that hold rejected rows (see
 * rejectedReviewSections). Unknown or empty codes flag nothing.
 */
export type ReviewCodes = string | readonly (string | null | undefined)[] | null | undefined;
function knownCodes(code: ReviewCodes): string[] {
  const list = typeof code === "string" ? [code] : (code ?? []);
  return [...new Set(list.filter((c): c is string => !!c && !!sectionRows[c]))];
}
export function flaggedSectionErrors(code?: ReviewCodes): Record<string, string> {
  return Object.fromEntries(knownCodes(code).map((c) => [c, c]));
}
/**
 * «اطلب تعديل» can name several sections, but the server keeps one in
 * review_reason_code. The rows the admin rejected (a service, a subject group)
 * name the rest, so every affected step is highlighted.
 */
export function rejectedReviewSections(rows: {
  services?: readonly { status?: string | null }[] | null;
  teaching?: readonly { status?: string | null }[] | null;
}): string[] {
  const rejected = (list?: readonly { status?: string | null }[] | null) =>
    (list ?? []).some((row) => row.status === "rejected");
  return [
    ...(rejected(rows.services) ? ["services_prices"] : []),
    ...(rejected(rows.teaching) ? ["teaching_groups"] : []),
  ];
}
export function submissionErrors(error: unknown): Record<string, string> {
  if (!error || typeof error !== "object" || !("completionErrors" in error)) return {};
  const errors = error.completionErrors;
  if (!errors || typeof errors !== "object") return {};
  return Object.fromEntries(
    Object.entries(errors).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}
/** Setup-editor rows (hours, babysitting, subjects, references, about) flagged by the admin section code. */
export function flaggedSetupKeys(code?: ReviewCodes): string[] {
  return [...new Set(knownCodes(code).flatMap((c) => sectionRows[c]))].filter(
    (k) => !(k in applySteps),
  );
}
export function changesHomeModel(
  data: PendingHomeData,
  completion?: SubmitCompletion,
  errors: Record<string, string> = {},
  reasonCode?: ReviewCodes,
) {
  const flagged = knownCodes(reasonCode);
  errors = { ...flaggedSectionErrors(flagged), ...errors };
  const missing = new Set(
    Object.keys(completion?.errors ?? {}).flatMap(
      (section) => sectionRows[section] ?? ["identity"],
    ),
  );
  const highlighted = new Set(
    Object.keys(errors).flatMap((section) => sectionRows[section] ?? ["identity"]),
  );
  return {
    canSubmit:
      completion?.ok === true &&
      completion.complete === true &&
      // What the admin flagged is information; only the provider's own errors block.
      Object.keys(errors).filter((key) => !flagged.includes(key)).length === 0,
    hintKey: "providerApply.missingIdentity",
    applicationItems: (Object.keys(applySteps) as ApplicationItem[]).map((key) => ({
      key,
      step: applySteps[key],
      done: completion?.ok === true && !missing.has(key),
      highlighted: missing.has(key) || highlighted.has(key),
    })),
    setupItems: pendingHomeModel(data).items.map((item) => ({
      ...item,
      highlighted: highlighted.has(item.key),
    })),
  };
}
export { applyStepSearch } from "./applyStepSearch";
export function providerEntryRedirect(
  role: string | null | undefined,
  hasProvider: boolean,
  status: string | null | undefined,
  pathname: string,
) {
  if (pathname.startsWith("/pro/apply") || pathname.startsWith("/pro/onboarding")) return null;
  if (pathname.startsWith("/pro/support")) return null;
  // Same rule as the nav: bookings and earnings exist only for approved providers (suspended can still view existing bookings).
  const viewOnlyBookings = status === "SUSPENDED" && /^\/pro\/(bookings|booking)(\/|$)/.test(pathname);
  if (hasProvider && status && status !== "APPROVED" && status !== "DRAFT" && !viewOnlyBookings && /^\/pro\/(bookings|earnings|booking)(\/|$)/.test(pathname)) return "/pro";
  return (!hasProvider && role === "provider") || status === "DRAFT" ? "/pro/apply" : null;
}
