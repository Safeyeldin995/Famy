import { proState, type ProState } from "@shared/provider/proHomeModel";

/** Native routes for providers who cannot use the main tabs yet. */
export type ProviderNativePath = "/pro-apply" | "/pro-documents" | "/pro-setup-home";

export function providerCanUseNativeApp(
  hasProviderRow: boolean,
  onboardingStatus: string | null | undefined,
): boolean {
  // Everyone past the application opens the tabs (home + account); approval adds bookings and earnings.
  return (
    hasProviderRow &&
    !!onboardingStatus &&
    ["APPROVED", "SUBMITTED", "UNDER_REVIEW", "NEEDS_CHANGES", "REJECTED", "SUSPENDED"].includes(
      onboardingStatus,
    )
  );
}

export function providerStatusNativePath(
  hasProviderRow: boolean,
  onboardingStatus: string | null | undefined,
): ProviderNativePath {
  if (!hasProviderRow || onboardingStatus === "DRAFT" || !onboardingStatus) return "/pro-apply";
  // Like web /pro: show the admin's reason and the resubmit action, not the signup wizard.
  // Submitted / under review / needs changes / rejected / suspended: home checklist (not documents).
  return "/pro-setup-home";
}

// Status groups come from the shared proState (web /pro uses the same one), so a status
// reads the same on the website and in the app.
const STATUS_TITLE_KEYS: Record<ProState, string> = {
  draft: "pro.gateway.title",
  review: "pro.onboardingWizard.status.UNDER_REVIEW",
  changes: "pro.onboardingWizard.status.NEEDS_CHANGES",
  rejected: "pro.onboardingWizard.status.REJECTED",
  suspended: "pro.onboardingWizard.status.SUSPENDED",
  approved: "mobilePro.finishOnWeb",
};
const STATUS_BODY_KEYS: Record<ProState, string> = {
  draft: "pro.gateway.body",
  review: "pro.onboardingWizard.statusBody.UNDER_REVIEW",
  changes: "pro.onboardingWizard.changesRequired",
  rejected: "pro.onboardingWizard.statusBody.REJECTED",
  suspended: "pro.onboardingWizard.statusBody.SUSPENDED",
  approved: "mobilePro.finishOnWebBody",
};

export function providerStatusTitleKey(
  hasProviderRow: boolean,
  onboardingStatus: string | null | undefined,
): string {
  return STATUS_TITLE_KEYS[hasProviderRow ? proState(onboardingStatus) : "draft"];
}

export function providerOnboardingTerminal(
  onboardingStatus: string | null | undefined,
): onboardingStatus is "REJECTED" | "SUSPENDED" {
  const state = proState(onboardingStatus);
  return state === "rejected" || state === "suspended";
}

export function providerStatusBodyKey(
  hasProviderRow: boolean,
  onboardingStatus: string | null | undefined,
): string {
  return STATUS_BODY_KEYS[hasProviderRow ? proState(onboardingStatus) : "draft"];
}
