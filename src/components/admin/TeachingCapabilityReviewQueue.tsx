import { useTranslation } from "react-i18next";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { toast } from "sonner";
import { useAdminTeachingCapabilities } from "@/lib/db/teaching-queries";
import { useAdminReviewTeachingGroup } from "@/lib/db/teaching-group-queries";
import { groupTeachingRows } from "@/lib/tutoring/teachingGroups";
import { currentLang } from "@/lib/i18n";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { isLearnerAudience, isTeachingCurriculumNa } from "@/lib/tutoring/lessonServices";
import { capabilityOnlineAllowed } from "@/lib/tutoring/teachingCapabilities";
import { LessonIllustration } from "@/components/lessons/LessonIllustration";
import { ReviewCard, ReviewItem, type ItemDecision } from "./providers/ReviewItem";
import type { ProviderTeachingCapabilityRow } from "@/lib/db/teaching-queries";

const AUDIENCE_LABEL: Record<"kids" | "adults" | "all", string> = {
  kids: "languages.audienceKids",
  adults: "languages.audienceAdults",
  all: "languages.audienceAll",
};

function AdminTeachingGroupMeta({ group }: { group: ProviderTeachingCapabilityRow }) {
  const { t } = useTranslation();
  const subjectCode = group.subject?.code ?? "";
  const isLanguage = subjectCode.startsWith("lang_");
  const audienceConfirmed =
    group.learner_audience_confirmed === true
      ? true
      : group.learner_audience_confirmed === false
        ? false
        : undefined;
  const audience =
    audienceConfirmed === false
      ? null
      : isLearnerAudience(group.learner_audience)
        ? group.learner_audience
        : audienceConfirmed
          ? "all"
          : null;
  const online = capabilityOnlineAllowed(group.service);
  const deliveryKeys = online
    ? ["adminReview.deliveryHome", "adminReview.deliveryOnline"]
    : ["adminReview.deliveryHome"];

  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {isLanguage && audience ? (
        <span className="apply-tag apply-wait">{t(AUDIENCE_LABEL[audience])}</span>
      ) : isLanguage && audienceConfirmed === false ? (
        <span className="apply-tag bg-muted text-muted-foreground">
          {t("languages.audienceChoose")}
        </span>
      ) : null}
      {deliveryKeys.map((key) => (
        <span key={key} className="apply-tag bg-muted text-muted-foreground">
          {t(key)}
        </span>
      ))}
    </div>
  );
}

type AdminTeachingRow = NonNullable<
  ReturnType<typeof useAdminTeachingCapabilities>["data"]
>[number];
export type AdminTeachingGroup = ReturnType<typeof groupTeachingRows<AdminTeachingRow>>[number];

/** Name of one submitted subject group: subject, curriculum and its levels. */
export function teachingGroupLabel(
  t: (key: string, options?: Record<string, unknown>) => string,
  group: AdminTeachingGroup,
  lang: "ar" | "en",
) {
  const orderedLevels = [...group.rows].sort((a, b) =>
    (a.level_code ?? "").localeCompare(b.level_code ?? "", "en", { numeric: true }),
  );
  const levelNames = orderedLevels.map((row) =>
    lang === "ar" ? row.level_name_ar : row.level_name_en,
  );
  const gradeNumbers = orderedLevels.map((row) =>
    Number(/^grade-(\d+)$/.exec(row.level_code ?? "")?.[1]),
  );
  const consecutive = gradeNumbers.every(
    (grade, index) =>
      Number.isInteger(grade) && (index === 0 || grade === gradeNumbers[index - 1] + 1),
  );
  const levels =
    levelNames.length > 2 && consecutive
      ? t("adminReview.levelRange", {
          first: levelNames[0],
          last: levelNames[levelNames.length - 1],
        })
      : levelNames.join(lang === "ar" ? "، " : ", ");
  const subject = lang === "ar" ? group.first.subject_name_ar : group.first.subject_name_en;
  const curriculum =
    lang === "ar" ? group.first.curriculum_name_ar : group.first.curriculum_name_en;
  const showCurriculum = !isTeachingCurriculumNa(group.first.curriculum_code);
  return [subject, showCurriculum ? curriculum : null, levels].filter(Boolean).join(" · ");
}

export function teachingGroupDecision(rows: ProviderTeachingCapabilityRow[]): ItemDecision {
  if (rows.every((row) => row.status === "approved")) return "approved";
  if (rows.some((row) => row.status === "pending")) return "pending";
  return rows.some((row) => row.status === "rejected") ? "rejected" : "pending";
}

/** Subject groups as review items: one decision per group, not per grade. */
export function TeachingCapabilityReviewQueue({
  providerId,
  canReview = false,
  lockedServiceIds,
}: {
  providerId: string;
  canReview?: boolean;
  /**
   * Services that are rejected, paused or removed: their groups keep their status
   * and are not decided here (accepting one would approve a group of a rejected service).
   */
  lockedServiceIds?: ReadonlySet<string>;
}) {
  const { t } = useTranslation();
  const lang = currentLang() === "ar" ? "ar" : "en";
  const list = useAdminTeachingCapabilities(providerId);
  const review = useAdminReviewTeachingGroup();
  const groups = groupTeachingRows(list.data ?? []);

  if (list.isError)
    return (
      <AdminQueryError
        compact
        message={t("admin.providers.loadError")}
        error={list.error}
        onRetry={() => list.refetch()}
      />
    );
  if (list.isLoading || groups.length === 0) return null;

  return (
    <ReviewCard title={t("adminReview.teachingGroups")}>
      <ul className="divide-y divide-border/60">
        {groups.map((group) => {
          const pending = group.rows.filter((row) => row.status === "pending");
          // A decision already taken is changed for the whole group.
          const ids = (pending.length ? pending : group.rows).map((row) => row.id);
          const subject = lang === "ar" ? group.first.subject_name_ar : group.first.subject_name_en;
          const price = Number(group.first.session_price).toLocaleString("en-US");
          const status =
            pending.length > 0
              ? t("teaching.status.pending")
              : t(`teaching.status.${group.first.status}`);
          const decide = (next: "approved" | "rejected", note?: string, done?: () => void) =>
            review.mutate(
              { ids, status: next, note },
              {
                onSuccess: () => {
                  done?.();
                  toast.success(t("teaching.reviewSaved"));
                },
                onError: (error) =>
                  toast.error(adminErrorText(t, error, t("common.somethingWentWrong"))),
              },
            );

          return (
            <ReviewItem
              key={group.key}
              id={group.key}
              title={teachingGroupLabel(t, group, lang)}
              meta={`${t("adminReview.sessionPrice", { amount: price })} · ${t(
                "adminReview.groupStatus",
                { status },
              )}`}
              reason={group.first.review_note}
              decision={teachingGroupDecision(group.rows)}
              canDecide={
                !lockedServiceIds?.has(group.first.service_id) && (canReview || pending.length > 0)
              }
              busy={review.isPending}
              onAccept={() => decide("approved")}
              onReject={(note, done) => decide("rejected", note, done)}
              media={
                <LessonIllustration
                  subjectCode={group.first.subject_code}
                  label={subject}
                  className="h-11 w-11 shrink-0"
                />
              }
            >
              <AdminTeachingGroupMeta group={group.first} />
            </ReviewItem>
          );
        })}
      </ul>
    </ReviewCard>
  );
}
