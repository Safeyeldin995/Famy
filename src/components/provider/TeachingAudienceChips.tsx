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

/**
 * «بتدرس لمين؟» chips. `value` null = nothing chosen yet (no silent default, #632):
 * no chip is selected and «حدد بتدرس لمين» is shown.
 */
export function TeachingAudiencePicker({
  value,
  onChange,
  disabled,
}: {
  value: LearnerAudience | null;
  onChange: (value: LearnerAudience) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1.5" role="group" aria-label={t("languages.audienceLabel")}>
      <p className="text-xs font-bold text-muted-foreground">{t("languages.audienceLabel")}</p>
      <div className="flex flex-wrap gap-2">
        {LEARNER_AUDIENCES.map((option) => (
          <CheckChip
            key={option}
            selected={value === option}
            disabled={disabled}
            onClick={() => onChange(option)}
          >
            {t(LABEL[option])}
          </CheckChip>
        ))}
      </div>
      {value == null ? (
        <p role="status" className="text-xs font-bold text-warning-text">
          {t("languages.audienceChoose")}
        </p>
      ) : null}
    </div>
  );
}

/** «بتدرس لمين؟» for one saved language: kids, adults or both. Saved right away, no re-review. */
export function TeachingAudienceChips({
  serviceId,
  subjectId,
  audience,
  confirmed,
}: {
  serviceId: string;
  subjectId: string;
  audience: string | null | undefined;
  /** false = still on the silent default: nothing shown as chosen until the tutor picks. */
  confirmed?: boolean | null;
}) {
  const { t } = useTranslation();
  const set = useSetTeachingAudience();
  const current: LearnerAudience | null =
    confirmed === false ? null : isLearnerAudience(audience) ? audience : "all";
  const shown: LearnerAudience | null =
    set.isPending && set.variables ? set.variables.audience : current;
  return (
    <TeachingAudiencePicker
      value={shown}
      disabled={set.isPending}
      onChange={(value) => {
        if (value === current) return;
        set.mutate(
          { serviceId, subjectId, audience: value },
          {
            onSuccess: () => toast.success(t("languages.audienceSaved")),
            onError: () => toast.error(t("languages.audienceSaveError")),
          },
        );
      }}
    />
  );
}
