/**
 * «كمل ملفك» (PO, 28 Nov): one compact card with a percentage ring.
 * Items are ordered by impact, each opens its own editor, done items collapse,
 * and the card disappears at 100%. This card adds no requirement: the steps the
 * checklist already had are tagged `required`; education, experience and
 * certificates are optional extras.
 */

export type CompletionKey =
  | "photo"
  | "subjects"
  | "audience"
  | "babysitting"
  | "elder-care"
  | "hours"
  | "about"
  | "experience"
  | "education"
  | "certificates"
  | "reference"
  | "personal";

export type ProfileCompletionData = {
  photo: boolean;
  about: boolean;
  hours: boolean;
  personal: boolean;
  reference: boolean;
  babysitting: boolean;
  elderCare: boolean;
  subjects: boolean;
  /** Provider offers a babysitting service. */
  needsBabysitting: boolean;
  needsElderCare: boolean;
  /** Provider offers tutoring, Quran or music. */
  needsSubjects: boolean;
  educationCount: number;
  experienceCount: number;
  certificateCount: number;
  verifiedCertificateCount?: number;
  /**
   * #632: languages the tutor teaches whose «بتدرس لمين؟» is still the silent
   * default. Shown as «حدد بتدرس لمين» until the tutor chooses.
   */
  audiencePending?: number;
};

/** Impact order: what a parent sees first and what makes the provider findable comes first. */
const ORDER: CompletionKey[] = [
  "photo",
  "subjects",
  "audience",
  "babysitting",
  "elder-care",
  "hours",
  "about",
  "experience",
  "education",
  "certificates",
  "reference",
];

/** Every key the card can show: each needs `items.<key>.title/.reason` in ar and en. */
export const COMPLETION_KEYS: readonly CompletionKey[] = ORDER;

/**
 * «مطلوب» follows what the server needs before approval: submit rules are in
 * provider_onboarding_submittable, approval rules in provider_onboarding_completion
 * (photo, babysitting age details, elder care type). Working hours default to every
 * day and birth date is asked in the application, so neither is listed. The rest is optional.
 */
const REQUIRED_STEPS = new Set<CompletionKey>(["photo", "babysitting", "elder-care"]);

export type CompletionItem = {
  key: CompletionKey;
  done: boolean;
  next: boolean;
  required: boolean;
};

/** `only` limits the card to the items the current screen can edit (e.g. after approval). */
export function profileCompletionModel(
  data: ProfileCompletionData,
  only?: readonly CompletionKey[],
) {
  const applicable = ORDER.filter((key) => {
    if (only && !only.includes(key)) return false;
    if (key === "babysitting") return data.needsBabysitting;
    if (key === "elder-care") return data.needsElderCare;
    if (key === "subjects") return data.needsSubjects;
    // Only listed while a language still needs the choice; it isn't a new requirement.
    if (key === "audience") return (data.audiencePending ?? 0) > 0;
    // Education is about teaching; experience and certificates (e.g. first aid) fit everyone.
    if (key === "education") return data.needsSubjects;
    return true;
  });
  const doneOf = (key: CompletionKey): boolean => {
    switch (key) {
      case "education":
        return data.educationCount > 0;
      case "experience":
        return data.experienceCount > 0;
      case "certificates":
        return data.certificateCount > 0;
      case "audience":
        return (data.audiencePending ?? 0) === 0;
      case "elder-care":
        return data.elderCare;
      default:
        return data[key];
    }
  };
  const all = applicable.map((key) => ({ key, done: doneOf(key) }));
  const firstMissing = all.find((i) => !i.done)?.key;
  const items: CompletionItem[] = all.map((i) => ({
    ...i,
    next: i.key === firstMissing,
    required: REQUIRED_STEPS.has(i.key),
  }));
  const total = items.length;
  const doneCount = items.filter((i) => i.done).length;
  const percent = total ? Math.round((doneCount / total) * 100) : 100;
  return {
    items,
    todo: items.filter((i) => !i.done),
    requiredTodo: items.filter((i) => !i.done && i.required),
    optionalTodo: items.filter((i) => !i.done && !i.required),
    done: items.filter((i) => i.done),
    doneCount,
    total,
    percent,
    complete: doneCount === total,
    /** SVG ring with r=24: circumference 150.8. */
    strokeDashoffset: Number((150.8 * (1 - percent / 100)).toFixed(1)),
  };
}

/** The editor a «كمل ملفك» item opens (`/pro/setup/<item>`). */
export function completionSetupItem(key: CompletionKey): string {
  return key === "audience" ? "subjects" : key;
}
