import type { AdminTone } from "@/components/admin/statusTones";

/** One tone per onboarding status, shared by the providers list and the review page. */
export function providerStatusTone(status: string | null | undefined): AdminTone {
  if (status === "APPROVED") return "success";
  if (status === "REJECTED" || status === "SUSPENDED") return "danger";
  if (status === "SUBMITTED" || status === "UNDER_REVIEW" || status === "NEEDS_CHANGES")
    return "warning";
  return "neutral";
}
