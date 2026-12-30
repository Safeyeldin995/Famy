// Elder care booking details: tasks vary by service; server normalizes via elder_care_details_normalize.

import { careTypeOffersService } from "../provider/elderCareTerms";
import { HOME_PRESENCE, type HomePresence } from "./babysittingDetails";

export { HOME_PRESENCE, type HomePresence };

export const CAREGIVER_GENDER_PREFERENCE = ["any", "female", "male"] as const;
export type CaregiverGenderPreference = (typeof CAREGIVER_GENDER_PREFERENCE)[number];

export const ELDER_TASKS_BY_SERVICE: Record<string, readonly string[]> = {
  "elderly-companionship": ["bp", "sugar", "medications", "injections", "wound_dressing", "vitals"],
  "elderly-daily-assistance": [
    "meals",
    "hygiene",
    "mobility",
    "bp",
    "sugar",
    "medications",
    "medication_reminders",
    "companionship",
  ],
  "elderly-overnight-assistance": ["overnight_care"],
  "elderly-doctor-escort": ["doctor_escort"],
};

/** Tasks only a verified nurse may do (the database refuses them for anyone else). */
export const NURSE_ONLY_ELDER_TASKS: readonly string[] = ["injections", "wound_dressing"];
/** Provider skills that name the same nurse-only work. */
const NURSE_ONLY_ELDER_SKILLS: readonly string[] = ["injections", "wounds"];

export const ELDER_PROVIDER_SKILLS = [
  "injections",
  "wounds",
  "diabetes",
  "dementia",
  "bedridden",
  "post_surgery",
  "basic_physio",
] as const;
export type ElderProviderSkill = (typeof ELDER_PROVIDER_SKILLS)[number];

export type ElderCareTerms = {
  provider_id: string;
  care_type: "nurse" | "companion" | null;
  elder_care_skills: string[] | null;
  licensed?: boolean;
};

export type ElderCareAnswers = {
  /** null until the customer answers «هل الحالة تحتاج رعاية تمريضية؟». */
  needsNursing: boolean | null;
  tasks: string[];
  homePresence: HomePresence | "";
  caregiverGender: CaregiverGenderPreference | "";
  addressAccess: {
    landmark: string;
    floor: string;
    hasElevator: boolean | null;
  };
};

export const EMPTY_ELDER_CARE_ANSWERS: ElderCareAnswers = {
  needsNursing: null,
  tasks: [],
  homePresence: "",
  caregiverGender: "",
  addressAccess: { landmark: "", floor: "", hasElevator: null },
};

export function elderTasksForService(serviceSlug: string | null | undefined): readonly string[] {
  if (!serviceSlug) return [];
  return ELDER_TASKS_BY_SERVICE[serviceSlug] ?? [];
}

/** Doctor escort and overnight care each have one task: it is chosen automatically. */
export function elderAutoTask(serviceSlug: string | null | undefined): string | null {
  const tasks = elderTasksForService(serviceSlug);
  return tasks.length === 1 ? tasks[0]! : null;
}

export function shouldShowElderCareTaskPicker(
  serviceSlug: string | null | undefined,
  careType: ElderCareProviderType | null | undefined,
): boolean {
  return elderTasksForProvider(serviceSlug, careType).length > 1;
}

function elderCareTasksEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  return left.every((task, i) => task === right[i]);
}

/** When nursing shrinks the list but search still returned gender-matched providers. */
export function elderCareGenderEmptyOffer(input: {
  genderPreference: CaregiverGenderPreference;
  searchCount: number;
  listCount: number;
  sortedCount: number;
  searchSettled: boolean;
  needsNursing: boolean | null;
}): boolean {
  if (input.genderPreference === "any") return false;
  if (input.searchSettled && input.searchCount === 0) return true;
  return input.needsNursing === true && input.listCount > 0 && input.sortedCount === 0;
}

/**
 * The tasks to offer for this provider. Injections and wound dressing are for nurses only;
 * a type that is not known (loading, or never set) is treated as not a nurse.
 */
export function elderTasksForProvider(
  serviceSlug: string | null | undefined,
  careType: ElderCareProviderType | null | undefined,
): readonly string[] {
  const tasks = elderTasksForService(serviceSlug);
  return careType === "nurse" ? tasks : tasks.filter((t) => !NURSE_ONLY_ELDER_TASKS.includes(t));
}

/** Skills to show or offer: a companion never advertises injections or wound care. */
export function elderSkillsForCareType(
  skills: readonly string[],
  careType: ElderCareProviderType | "" | null | undefined,
): string[] {
  return skills.filter((s) => careType !== "companion" || !NURSE_ONLY_ELDER_SKILLS.includes(s));
}

/** True while a nurse-only task is selected: the nursing answer is then yes and cannot be no. */
export function nursingAnswerLocked(
  answers: ElderCareAnswers,
  serviceSlug: string | null | undefined,
  careType: ElderCareProviderType | null | undefined,
): boolean {
  const allowed = elderTasksForProvider(serviceSlug, careType);
  return answers.tasks.some((t) => NURSE_ONLY_ELDER_TASKS.includes(t) && allowed.includes(t));
}

/**
 * The answers as they apply to this service and provider: tasks picked for another service or
 * provider are left out, and a nurse-only task makes the nursing answer yes.
 */
export function settleElderCareAnswers(
  answers: ElderCareAnswers,
  serviceSlug: string | null | undefined,
  careType: ElderCareProviderType | null | undefined,
): ElderCareAnswers {
  const allowed = elderTasksForProvider(serviceSlug, careType);
  let tasks = answers.tasks.filter((t) => allowed.includes(t));
  const auto = elderAutoTask(serviceSlug);
  if (auto && allowed.includes(auto) && !tasks.includes(auto)) tasks = [auto];
  const needsNursing = nursingAnswerLocked(answers, serviceSlug, careType) || answers.needsNursing;
  if (elderCareTasksEqual(tasks, answers.tasks) && needsNursing === answers.needsNursing)
    return answers;
  return { ...answers, tasks, needsNursing };
}

export function toggleElderTask(tasks: string[], task: string): string[] {
  return tasks.includes(task) ? tasks.filter((t) => t !== task) : [...tasks, task];
}

export function elderCareAnswersReady(
  raw: ElderCareAnswers,
  serviceSlug: string | null | undefined,
  careType: ElderCareProviderType | null | undefined,
): boolean {
  const answers = settleElderCareAnswers(raw, serviceSlug, careType);
  return (
    careTypeOffersService(careType, serviceSlug) &&
    !companionBlockedByNursing(careType, answers.needsNursing) &&
    answers.needsNursing !== null &&
    answers.tasks.length > 0 &&
    !!answers.homePresence
  );
}

export function buildElderCareDetails(
  raw: ElderCareAnswers,
  serviceSlug: string | null,
  careType: ElderCareProviderType | null | undefined,
) {
  const answers = settleElderCareAnswers(raw, serviceSlug, careType);
  const allowed = elderTasksForProvider(serviceSlug, careType);
  const tasks = allowed.filter((t) => answers.tasks.includes(t));
  const access = answers.addressAccess;
  const hasAccess = access.landmark.trim() || access.floor.trim() || access.hasElevator !== null;
  return {
    needs_nursing: answers.needsNursing === true,
    tasks,
    home_presence: answers.homePresence || null,
    caregiver_gender_preference: "any",
    ...(hasAccess
      ? {
          address_access: {
            landmark: access.landmark.trim() || null,
            floor: access.floor.trim() || null,
            has_elevator: access.hasElevator,
          },
        }
      : {}),
  };
}

export type StoredElderCareDetails = {
  tasks?: string[] | null;
  home_presence?: string | null;
  address_access?: {
    landmark?: string | null;
    floor?: string | null;
    has_elevator?: boolean | null;
  } | null;
} | null;

export function parseStoredElderCareDetails(value: unknown): StoredElderCareDetails {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as StoredElderCareDetails;
}

export type ElderAddressAccessLine = {
  labelKey: string;
  value?: string;
  valueKey?: string;
};

/** Landmark, floor, and elevator for provider/admin elder-care cards. */
export function elderCareAddressAccessLines(
  access: NonNullable<StoredElderCareDetails>["address_access"],
): ElderAddressAccessLine[] {
  if (!access) return [];
  const lines: ElderAddressAccessLine[] = [];
  if (access.landmark?.trim()) {
    lines.push({ labelKey: "elderCareBooking.landmark", value: access.landmark.trim() });
  }
  if (access.floor?.trim()) {
    lines.push({ labelKey: "elderCareBooking.floor", value: access.floor.trim() });
  }
  if (access.has_elevator != null) {
    lines.push({
      labelKey: "elderCareBooking.elevatorLabel",
      valueKey: access.has_elevator
        ? "elderCareBooking.elevatorYes"
        : "elderCareBooking.elevatorNo",
    });
  }
  return lines;
}

export type ElderCareProviderType = "nurse" | "companion";

/** «هل الحالة تحتاج رعاية تمريضية؟» Yes: nurses only. No (or not asked yet): companions and nurses. */
export function filterProvidersByNursingNeed<T extends { id: string }>(
  providers: T[],
  careTypes: Record<string, ElderCareProviderType | null | undefined>,
  needsNursing: boolean | null,
): T[] {
  if (needsNursing !== true) return providers;
  return providers.filter((p) => careTypes[p.id] === "nurse");
}

/** A companion cannot take a booking that needs nursing (the database rejects it too). */
export function companionBlockedByNursing(
  careType: ElderCareProviderType | null | undefined,
  needsNursing: boolean | null,
): boolean {
  return careType === "companion" && needsNursing === true;
}

/** Empty when the gender is not known: it is never guessed. */
function genderForm(gender?: string | null): "Female" | "Male" | "" {
  const g = (gender ?? "").toLowerCase();
  return g === "female" ? "Female" : g === "male" ? "Male" : "";
}

/** i18n key for the provider type label; uses the provider gender when known. */
export function elderCareTypeLabelKey(
  careType: ElderCareProviderType,
  gender?: string | null,
): string {
  return `elderCareBooking.providerType.${careType}${genderForm(gender)}`;
}

/** i18n key for the licensed-nurse badge, in the same form as the type label. */
export function elderCareLicensedLabelKey(gender?: string | null): string {
  return `elderCareBooking.licensedBadge${genderForm(gender)}`;
}

const NURSING_KEY = "famy.elderCare.needsNursing";
/** The category page answer is handed to the next booking page only, and only for a short time. */
export const NEEDS_NURSING_HANDOFF_MS = 15 * 60 * 1000;

export function writeNeedsNursing(value: boolean | null, now: number = Date.now()) {
  try {
    if (value === null) sessionStorage.removeItem(NURSING_KEY);
    else sessionStorage.setItem(NURSING_KEY, `${value ? "1" : "0"}:${now}`);
  } catch {
    // Storage can be blocked; the answer is then asked again at booking.
  }
}

/** Reads the handed-off answer once and clears it, so it never pre-fills a later booking. */
export function consumeNeedsNursing(now: number = Date.now()): boolean | null {
  try {
    const raw = sessionStorage.getItem(NURSING_KEY);
    sessionStorage.removeItem(NURSING_KEY);
    const m = /^([01]):(\d+)$/.exec(raw ?? "");
    if (!m || now - Number(m[2]) > NEEDS_NURSING_HANDOFF_MS) return null;
    return m[1] === "1";
  } catch {
    return null;
  }
}
