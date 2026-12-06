// Elder care booking details: tasks vary by service; server normalizes via elder_care_details_normalize.

import { HOME_PRESENCE, type HomePresence } from "./babysittingDetails";

export { HOME_PRESENCE, type HomePresence };

export const CAREGIVER_GENDER_PREFERENCE = ["male", "female", "any"] as const;
export type CaregiverGenderPreference = (typeof CAREGIVER_GENDER_PREFERENCE)[number];

export const ELDER_TASKS_BY_SERVICE: Record<string, readonly string[]> = {
  "elderly-companionship": ["bp", "sugar", "medications", "injections", "wound_dressing", "vitals"],
  "elderly-daily-assistance": [
    "meals",
    "hygiene",
    "mobility",
    "medication_reminders",
    "companionship",
  ],
  "elderly-overnight-assistance": ["overnight_care"],
  "elderly-doctor-escort": ["doctor_escort"],
};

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
  tasks: [],
  homePresence: "",
  caregiverGender: "",
  addressAccess: { landmark: "", floor: "", hasElevator: null },
};

export function elderTasksForService(serviceSlug: string | null | undefined): readonly string[] {
  if (!serviceSlug) return [];
  return ELDER_TASKS_BY_SERVICE[serviceSlug] ?? [];
}

export function toggleElderTask(tasks: string[], task: string): string[] {
  return tasks.includes(task) ? tasks.filter((t) => t !== task) : [...tasks, task];
}

export function elderCareAnswersReady(
  answers: ElderCareAnswers,
  serviceSlug: string | null | undefined,
): boolean {
  const allowed = elderTasksForService(serviceSlug);
  if (!allowed.length) return false;
  const tasksOk = answers.tasks.some((t) => allowed.includes(t));
  return (
    tasksOk &&
    !!answers.homePresence &&
    !!answers.caregiverGender &&
    CAREGIVER_GENDER_PREFERENCE.includes(answers.caregiverGender)
  );
}

export function buildElderCareDetails(answers: ElderCareAnswers, serviceSlug: string | null) {
  const allowed = elderTasksForService(serviceSlug);
  const tasks = allowed.filter((t) => answers.tasks.includes(t));
  const access = answers.addressAccess;
  const hasAccess = access.landmark.trim() || access.floor.trim() || access.hasElevator !== null;
  return {
    tasks,
    home_presence: answers.homePresence || null,
    caregiver_gender_preference: answers.caregiverGender || null,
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
