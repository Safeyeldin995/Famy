import { hasAnswer, readFailed } from "@/lib/query/readPolicy";
import { QueryError } from "@/components/famio/QueryError";
import { GroupedTeachingSetup } from "@/components/provider/GroupedTeachingSetup";
import {
  useMyTeachingCapabilities,
  useRemoveTeachingCapability,
  useTeachingCurricula,
  useTeachingLevels,
  useTeachingSubjectServices,
  useTeachingSubjects,
  useTeachingServiceLevels,
} from "@/lib/db/teaching-queries";
import { useSaveTeachingGroup } from "@/lib/db/teaching-group-queries";
import {
  teachingReviewMessages,
  useTeachingReviewMessages,
} from "@/lib/provider/teachingReviewMessages";
import type { SetupTeachingService } from "@/components/provider/GroupedTeachingSetup";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import type { ApplyService } from "@/lib/provider/applyDraft";
import { useTranslation } from "react-i18next";

/** Lesson services currently selected in the apply wizard. */
export function applyTeachingServiceRows(services: ApplyService[], selectedIds: string[]) {
  return services.filter(
    (s) => selectedIds.includes(s.id) && isTutoringCategorySlug(s.category?.slug),
  );
}

export function ApplyTeachingSetup({
  providerId,
  services,
  onChanged,
  onUnsavedDraftChange,
}: {
  providerId: string;
  services: SetupTeachingService[];
  onChanged?: () => void;
  onUnsavedDraftChange?: (unsaved: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const rows = useMyTeachingCapabilities(providerId);
  const subjects = useTeachingSubjects();
  const curricula = useTeachingCurricula();
  const levels = useTeachingLevels();
  const links = useTeachingSubjectServices();
  const serviceLevels = useTeachingServiceLevels();
  const reviews = useTeachingReviewMessages(providerId);
  const save = useSaveTeachingGroup();
  const remove = useRemoveTeachingCapability();
  const queries = [rows, subjects, curricula, levels, links, serviceLevels, reviews];
  if (queries.some(readFailed)) {
    return <QueryError onRetry={() => queries.forEach((q) => void q.refetch())} />;
  }
  if (!queries.every(hasAnswer)) {
    return (
      <p role="status" className="apply-hint">
        {t("providerApply.loading")}
      </p>
    );
  }
  const linked = services.filter((s) => links.data!.some((link) => link.service_id === s.id));
  if (!linked.length) return null;
  return (
    <div id="apply-teaching" tabIndex={-1} className="apply-wizard-stack">
      <span className="apply-label">{t("pro.serviceRequest.teachingTitle")}</span>
      <GroupedTeachingSetup
        variant="embedded"
        draftStorageKey={`apply-teaching-draft-${providerId}`}
        onUnsavedDraftChange={onUnsavedDraftChange}
        services={linked}
        subjects={subjects.data!}
        curricula={curricula.data!}
        levels={levels.data!}
        links={links.data!}
        serviceLevels={serviceLevels.data!}
        rows={rows.data!}
        serviceStatuses={{}}
        rejectionMessages={teachingReviewMessages(
          reviews.data ?? [],
          i18n.language.startsWith("ar"),
        )}
        onBack={() => undefined}
        onSave={async (input) => {
          await save.mutateAsync(input);
          await rows.refetch();
          onChanged?.();
        }}
        onRemove={async (ids) => {
          const current = await rows.refetch();
          if (current.error || !current.data)
            throw current.error ?? new Error("Capabilities unavailable");
          for (const row of current.data) {
            if (ids.includes(row.id) && row.status !== "approved") await remove.mutateAsync(row.id);
          }
          onChanged?.();
        }}
      />
    </div>
  );
}
