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
 * Did the admin reject this row in the current review round? The round starts
 * at the provider's latest submission, or at the latest approval (a partially
 * approved provider later asked for updated details keeps rows rejected before
 * that approval: they were already settled). `decidedAt` is when the row was
 * last decided: provider_services.reviewed_at, provider_documents.reviewed_at,
 * provider_teaching_capabilities.reviewed_at (or its updated_at where the
 * reader cannot see reviewed_at; it is never earlier). An unknown time on
 * either side counts as current, the behaviour before rounds were tracked.
 */
export function rejectedThisRound(
  status: string | null | undefined,
  decidedAt: string | null | undefined,
  roundStart: string | null | undefined,
): boolean {
  if (status !== "rejected") return false;
  const decided = decidedAt ? Date.parse(decidedAt) : NaN;
  const start = roundStart ? Date.parse(roundStart) : NaN;
  return Number.isNaN(decided) || Number.isNaN(start) || decided >= start;
}

type ReviewedRow = {
  status?: string | null;
  reviewed_at?: string | null;
  updated_at?: string | null;
};

/**
 * «اطلب تعديل» can name several sections, but the server keeps one in
 * review_reason_code. The rows the admin rejected in this review round (a
 * service, a subject group) name the rest, so every affected step is
 * highlighted. A row rejected in an earlier round is not highlighted again.
 */
export function rejectedReviewSections(rows: {
  services?: readonly ReviewedRow[] | null;
  teaching?: readonly ReviewedRow[] | null;
  /** reviewRoundStart(): the latest submission or approval. */
  roundStart?: string | null;
}): string[] {
  const rejected = (list?: readonly ReviewedRow[] | null) =>
    (list ?? []).some((row) =>
      rejectedThisRound(row.status, row.reviewed_at ?? row.updated_at, rows.roundStart),
    );
  return [
    ...(rejected(rows.services) ? ["services_prices"] : []),
    ...(rejected(rows.teaching) ? ["teaching_groups"] : []),
  ];
}

/**
 * Start of the current review round from provider_onboarding_events: the
 * latest move to SUBMITTED (the provider's submission) or APPROVED.
 */
export const REVIEW_ROUND_START_STATUSES = ["SUBMITTED", "APPROVED"] as const;
export function reviewRoundStart(
  events: readonly { new_status?: string | null; created_at?: string | null }[] | null | undefined,
): string | null {
  let latest: string | null = null;
  for (const event of events ?? []) {
    if (!event.created_at) continue;
    if (!(REVIEW_ROUND_START_STATUSES as readonly string[]).includes(event.new_status ?? "")) continue;
    if (latest == null || Date.parse(event.created_at) > Date.parse(latest)) latest = event.created_at;
  }
  return latest;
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
