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
/** The admin stores the flagged section in review_reason_code; unknown or empty codes flag nothing. */
export function flaggedSectionErrors(code?: string | null): Record<string, string> {
  return code && sectionRows[code] ? { [code]: code } : {};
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
export function flaggedSetupKeys(code?: string | null): string[] {
  return (code && sectionRows[code] ? sectionRows[code] : []).filter((k) => !(k in applySteps));
}
export function changesHomeModel(
  data: PendingHomeData,
  completion?: SubmitCompletion,
  errors: Record<string, string> = {},
  reasonCode?: string | null,
) {
  errors = { ...flaggedSectionErrors(reasonCode), ...errors };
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
      Object.keys(errors).filter((key) => key !== reasonCode).length === 0,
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
export function applyStepSearch(search: Record<string, unknown>): { step?: 1 | 2 | 3 } {
  const value = search.step;
  return value === 1 || value === "1"
    ? { step: 1 }
    : value === 2 || value === "2"
      ? { step: 2 }
      : value === 3 || value === "3"
        ? { step: 3 }
        : {};
}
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
