/**
 * «كمل المواد والمناهج والسنين اللي بتدرسها عشان الطلبة يلاقوك» (issue #536 PR 2).
 * Shown to a tutor whose approved tutoring service has no approved subject / system / grade,
 * because strict matching hides them from students.
 */
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { GraduationCap } from "lucide-react";
import { proPath } from "@/lib/provider/proPath";
import { useMyProvider, useMyProviderServices } from "@/lib/db/provider-queries";
import { useMyTeachingCapabilities } from "@/lib/db/teaching-queries";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import {
  tutorMissingTeachingData,
  tutorTeachingSetupAttention,
} from "@/lib/tutoring/studentLearnerFlow";

export function useTutorMissingTeachingData(): boolean {
  const providerQ = useMyProvider();
  const providerId = providerQ.data?.id;
  const servicesQ = useMyProviderServices(providerId);
  const capsQ = useMyTeachingCapabilities(providerId);
  if (!providerId || !servicesQ.data || !capsQ.data) return false;
  const tutoringServices = servicesQ.data.filter((row: {
    status?: string | null;
    service?: { category?: { slug?: string | null } | null } | null;
  }) => row.status === "approved" && isTutoringCategorySlug(row.service?.category?.slug));
  const approvedTutoringServiceIds = tutoringServices.map((row: { service_id: string }) => row.service_id);
  const approvedCapabilityServiceIds = capsQ.data
    .filter((c) => c.status === "approved")
    .map((c) => c.service_id);
  if (tutorMissingTeachingData({ approvedTutoringServiceIds, approvedCapabilityServiceIds })) {
    return true;
  }
  const attention = tutorTeachingSetupAttention({
    tutoringServiceIds: approvedTutoringServiceIds,
    capabilities: capsQ.data.map((c) => ({ service_id: c.service_id, status: c.status })),
  });
  return attention === "missing" || attention === "pending_review";
}

export function useTutorTeachingBannerMode(): "missing" | "pending_review" | null {
  const providerQ = useMyProvider();
  const providerId = providerQ.data?.id;
  const servicesQ = useMyProviderServices(providerId);
  const capsQ = useMyTeachingCapabilities(providerId);
  if (!providerId || !servicesQ.data || !capsQ.data) return null;
  const tutoringServices = servicesQ.data.filter((row: {
    status?: string | null;
    service?: { category?: { slug?: string | null } | null } | null;
  }) => row.status === "approved" && isTutoringCategorySlug(row.service?.category?.slug));
  const approvedTutoringServiceIds = tutoringServices.map((row: { service_id: string }) => row.service_id);
  const approvedCapabilityServiceIds = capsQ.data
    .filter((c) => c.status === "approved")
    .map((c) => c.service_id);
  if (tutorMissingTeachingData({ approvedTutoringServiceIds, approvedCapabilityServiceIds })) {
    return "missing";
  }
  return tutorTeachingSetupAttention({
    tutoringServiceIds: approvedTutoringServiceIds,
    capabilities: capsQ.data.map((c) => ({ service_id: c.service_id, status: c.status })),
  });
}

export function TutorTeachingDataBanner() {
  const { t } = useTranslation();
  const mode = useTutorTeachingBannerMode();
  if (!mode) return null;
  return (
    <div
      className="flex flex-wrap items-center gap-3 rounded-3xl border border-brand/30 bg-brand/5 p-4"
      role="status"
    >
      <GraduationCap className="h-6 w-6 shrink-0 text-brand-text" aria-hidden />
      <p className="min-w-0 flex-1 text-pro-14 font-bold">
        {mode === "pending_review"
          ? t("studentMatch.tutorBanner.pendingTitle")
          : t("studentMatch.tutorBanner.title")}
      </p>
      <Link
        to={proPath("/pro/setup/$item") as "/pro/setup/$item"}
        params={{ item: "subjects" }}
        className="focus-ring inline-flex min-h-11 items-center rounded-2xl bg-brand px-4 text-pro-13 font-extrabold text-brand-foreground"
      >
        {t("studentMatch.tutorBanner.action")}
      </Link>
    </div>
  );
}
