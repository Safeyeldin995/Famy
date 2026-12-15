export type PendingHomeData = {
  hours: boolean;
  photo: boolean;
  about: boolean;
  personal: boolean;
  reference: boolean;
  babysitting: boolean;
  needsBabysitting: boolean;
  elderCare: boolean;
  needsElderCare: boolean;
  subjects: boolean;
  needsSubjects: boolean;
  missingSubjects?: { name_ar: string; name_en: string }[];
  /** #632: languages still waiting for «بتدرس لمين؟» (shown in «كمل ملفك» only). */
  audiencePending?: number;
};

// Required = what the server needs before approval: submit rules come from
// provider_onboarding_submittable, approval rules from provider_onboarding_completion
// (photo, babysitting age details, elder care type). Birth date and area are asked in the application, and working hours
// default to every day, so the rest stay listed but never count as remaining steps.
const tasks = [
  { key: "photo", optional: false },
  { key: "about", optional: true },
  { key: "babysitting", optional: false },
  { key: "elder-care", optional: false },
  { key: "subjects", optional: true },
  { key: "reference", optional: true },
  { key: "hours", optional: true },
] as const;

export function pendingHomeModel(data: PendingHomeData) {
  const applicable = tasks.filter(
    ({ key }) =>
      (key !== "babysitting" || data.needsBabysitting) &&
      (key !== "elder-care" || data.needsElderCare) &&
      (key !== "subjects" || data.needsSubjects),
  );
  const firstMissing = applicable.find(({ key, optional }) => {
    if (optional) return false;
    if (key === "elder-care") return !data.elderCare;
    if (key === "babysitting") return !data.babysitting;
    return !data[key as keyof PendingHomeData];
  })?.key;
  const items = applicable.map((item) => ({
    ...item,
    done:
      item.key === "elder-care"
        ? data.elderCare
        : item.key === "babysitting"
          ? data.babysitting
          : data[
              item.key as Exclude<
                keyof PendingHomeData,
                | "needsBabysitting"
                | "needsElderCare"
                | "needsSubjects"
                | "missingSubjects"
                | "audiencePending"
              >
            ],
    next: item.key === firstMissing,
  }));
  const required = items.filter((item) => !item.optional);
  const remaining = required.filter((item) => !item.done).length;
  const done = required.length - remaining + 1;
  const total = required.length + 2;
  const variant =
    remaining === 0 ? "none" : remaining === 1 ? "one" : remaining === 2 ? "two" : "many";
  return {
    items,
    remaining,
    done,
    total,
    strokeDashoffset: 150.8 * (1 - done / total),
    titleKey: `providerApply.pending.titles.${variant}`,
    subtitleKey: `providerApply.pending.${remaining ? "stepsHint" : "reviewingHint"}`,
  };
}
