/**
 * «بتدرس لمين؟» for languages (#632). The audience (kids / adults / both) is a
 * required choice when a tutor adds a language; a row still on the database's
 * silent 'all' default is flagged in «كمل ملفك» as «حدد بتدرس لمين». Pure; shared
 * by web and mobile.
 */
import { isLearnerAudience, type LearnerAudience } from "./lessonServices";

export function isLanguageSubjectCode(code: string | null | undefined): boolean {
  return !!code && code.startsWith("lang_");
}

export type AudienceCapabilityRow = {
  service_id: string;
  subject_id: string;
  status?: string | null;
  learner_audience?: string | null;
  /** Undefined when not loaded: never flagged. */
  learner_audience_confirmed?: boolean | null;
  subject?: { code?: string | null } | null;
};

/** The audience the tutor already chose for this language, or null (must choose). */
export function confirmedTeachingAudience(
  rows: readonly AudienceCapabilityRow[],
  serviceId: string,
  subjectId: string,
): LearnerAudience | null {
  const row = rows.find(
    (r) =>
      r.service_id === serviceId &&
      r.subject_id === subjectId &&
      r.learner_audience_confirmed === true &&
      isLearnerAudience(r.learner_audience),
  );
  return row && isLearnerAudience(row.learner_audience) ? row.learner_audience : null;
}

/** Languages (service + subject) the tutor teaches without having chosen the audience. */
export function languagesNeedingAudience<T extends AudienceCapabilityRow>(
  rows: readonly T[],
): T[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    if (!isLanguageSubjectCode(row.subject?.code) || row.status === "rejected") continue;
    const key = `${row.service_id}|${row.subject_id}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()]
    .filter(
      (group) =>
        group.some((r) => r.learner_audience_confirmed === false) &&
        !group.some((r) => r.learner_audience_confirmed === true),
    )
    .map((group) => group[0]!);
}
