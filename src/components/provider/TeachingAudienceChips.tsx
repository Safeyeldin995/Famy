import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { CheckChip } from "@/components/famio/CheckChip";
import { useSetTeachingAudience } from "@/lib/db/teaching-audience-queries";
import {
  isLearnerAudience,
  LEARNER_AUDIENCES,
  type LearnerAudience,
} from "@/lib/tutoring/lessonServices";

const LABEL: Record<LearnerAudience, string> = {
  kids: "languages.audienceKids",
  adults: "languages.audienceAdults",
  all: "languages.audienceAll",
};

/** «بتدرس لمين؟» for one language: kids, adults or both. Saved right away, no re-review. */
export function TeachingAudienceChips({
  serviceId,
  subjectId,
  audience,
}: {
  serviceId: string;
  subjectId: string;
  audience: string | null | undefined;
}) {
  const { t } = useTranslation();
  const set = useSetTeachingAudience();
  const current: LearnerAudience = isLearnerAudience(audience) ? audience : "all";
  const shown: LearnerAudience =
    set.isPending && set.variables ? set.variables.audience : current;
  return (
    <div className="space-y-1.5" role="group" aria-label={t("languages.audienceLabel")}>
      <p className="text-xs font-bold text-muted-foreground">{t("languages.audienceLabel")}</p>
      <div className="flex flex-wrap gap-2">
        {LEARNER_AUDIENCES.map((value) => (
          <CheckChip
            key={value}
            selected={shown === value}
            disabled={set.isPending}
            onClick={() => {
              if (value === current) return;
              set.mutate(
                { serviceId, subjectId, audience: value },
                {
                  onSuccess: () => toast.success(t("languages.audienceSaved")),
                  onError: () => toast.error(t("languages.audienceSaveError")),
                },
              );
            }}
          >
            {t(LABEL[value])}
          </CheckChip>
        ))}
      </div>
    </div>
  );
}
