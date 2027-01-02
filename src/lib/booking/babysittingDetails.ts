// Babysitting with several children: the sitter's terms, which children she can
// take, the price for extra children, and the parent's answers. The server
// (create_booking + tg_validate_booking_service) is authoritative; this mirrors
// it so the app can show the right choices and price before booking.

import { ageInWholeMonthsAtCairoDate } from "./childAgeMonths";
import { isSupervisionMode, type SupervisionMode } from "./supervisionMode";

export const BABYSITTING_TASKS = [
  "food",
  "sleep",
  "homework",
  "play",
  "bath",
  "school_pickup",
] as const;
export type BabysittingTask = (typeof BABYSITTING_TASKS)[number];

export const HOME_PRESENCE = ["alone", "family_present"] as const;
export type HomePresence = (typeof HOME_PRESENCE)[number];

export const BABYSITTING_PETS = ["none", "cats", "dogs", "other"] as const;
export type BabysittingPet = (typeof BABYSITTING_PETS)[number];

/** Same bands as public.child_age_groups (months, inclusive). */
export const CHILD_AGE_GROUP_BANDS: { code: string; min: number; max: number }[] = [
  { code: "newborn", min: 0, max: 2 },
  { code: "infant", min: 3, max: 11 },
  { code: "toddler", min: 12, max: 35 },
  { code: "preschool", min: 36, max: 71 },
  { code: "school_age", min: 72, max: 155 },
  { code: "teenager", min: 156, max: 215 },
];

export type BabysittingTerms = {
  provider_id: string;
  max_children: number | null;
  extra_child_price: number | string | null;
  special_needs_experience: boolean | null;
  age_groups: string[] | null;
};

export type BabysittingChild = {
  id: string;
  date_of_birth?: string | null;
  is_active?: boolean | null;
};

export function childAgeGroupForMonths(months: number | null): string | null {
  if (months == null || !Number.isFinite(months)) return null;
  return CHILD_AGE_GROUP_BANDS.find((b) => months >= b.min && months <= b.max)?.code ?? null;
}

export type ChildForSitterResult =
  | { ok: true; group: string | null }
  | { ok: false; reason: "missing_dob" | "out_of_range" | "age_not_accepted" };

/** Can this sitter take this child at the booking start? */
export function childForSitter(
  child: BabysittingChild,
  startAt: string | Date | null,
  terms: Pick<BabysittingTerms, "age_groups"> | null | undefined,
): ChildForSitterResult {
  if (!child.date_of_birth) return { ok: false, reason: "missing_dob" };
  const at = startAt ?? new Date();
  const months = ageInWholeMonthsAtCairoDate(child.date_of_birth, at);
  const group = childAgeGroupForMonths(months);
  if (!group) return { ok: false, reason: "out_of_range" };
  // Terms not loaded yet: the server still checks. Loaded with no age groups:
  // this sitter takes no children.
  if (terms && !(terms.age_groups ?? []).includes(group)) {
    return { ok: false, reason: "age_not_accepted" };
  }
  return { ok: true, group };
}

/** The most children this sitter takes in one booking (never below 1). */
export function sitterMaxChildren(
  terms: Pick<BabysittingTerms, "max_children"> | null | undefined,
) {
  const max = Number(terms?.max_children ?? 1);
  return Number.isFinite(max) && max >= 1 ? Math.floor(max) : 1;
}

/** Does this sitter fit every chosen child (list filter on a door)? */
export function sitterFitsChildren(
  terms: BabysittingTerms | null | undefined,
  children: BabysittingChild[],
  startAt: string | Date | null = null,
): boolean {
  if (!terms) return true;
  if (!children.length) return true;
  if (children.length > sitterMaxChildren(terms)) return false;
  // A child with no birth date fits no sitter: the server needs the age.
  return children.every((child) => childForSitter(child, startAt, terms).ok);
}

/** Extra price for children after the first, for the whole booking (2 decimals). */
export function extraChildrenSubtotal(
  pricePerHour: number | string | null | undefined,
  childCount: number,
  hours: number,
): number {
  const price = Number(pricePerHour ?? 0);
  if (!Number.isFinite(price) || price <= 0 || childCount <= 1 || !(hours > 0)) return 0;
  return Math.round(price * (childCount - 1) * hours * 100) / 100;
}

export type BabysittingAnswers = {
  tasks: BabysittingTask[];
  homePresence: HomePresence | "";
  pets: BabysittingPet[];
  /** family_member_id → note ("" when the toggle is on without a note). */
  specialNeeds: Record<string, string>;
};

export const EMPTY_BABYSITTING_ANSWERS: BabysittingAnswers = {
  tasks: [],
  homePresence: "",
  pets: [],
  specialNeeds: {},
};

/** «لأ» clears the pets, and a pet clears «لأ». */
export function togglePet(pets: BabysittingPet[], pet: BabysittingPet): BabysittingPet[] {
  if (pets.includes(pet)) return pets.filter((p) => p !== pet);
  if (pet === "none") return ["none"];
  return [...pets.filter((p) => p !== "none"), pet];
}

export function toggleTask(tasks: BabysittingTask[], task: BabysittingTask): BabysittingTask[] {
  return tasks.includes(task) ? tasks.filter((t) => t !== task) : [...tasks, task];
}

/** The questions a parent must answer before continuing. */
export function babysittingAnswersReady(answers: BabysittingAnswers): boolean {
  return !!answers.homePresence && answers.pets.length > 0;
}

/** Payload for create_booking.p_babysitting_details (special needs only for chosen children). */
export function buildBabysittingDetails(
  answers: BabysittingAnswers,
  childIds: string[],
): {
  tasks: BabysittingTask[];
  home_presence: HomePresence | null;
  pets: BabysittingPet[];
  special_needs: { family_member_id: string; note: string | null }[];
} {
  return {
    tasks: BABYSITTING_TASKS.filter((t) => answers.tasks.includes(t)),
    home_presence: answers.homePresence || null,
    pets: BABYSITTING_PETS.filter((p) => answers.pets.includes(p)),
    special_needs: childIds
      .filter((id) => Object.prototype.hasOwnProperty.call(answers.specialNeeds, id))
      .map((id) => ({
        family_member_id: id,
        note: answers.specialNeeds[id]?.trim().slice(0, 300) || null,
      })),
  };
}

/** What the booking stores (bookings.babysitting_details). */
export type StoredBabysittingDetails = {
  tasks?: string[] | null;
  home_presence?: string | null;
  pets?: string[] | null;
  children?: {
    position?: number;
    age_months?: number | null;
    age_group?: string | null;
    special_needs?: boolean;
  }[];
} | null;

export function parseStoredBabysittingDetails(value: unknown): StoredBabysittingDetails {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as StoredBabysittingDetails;
}

/** In-person babysitting: who is home decides supervision (camera vs adult). */
export function babysittingSupervisionForHome(
  home: HomePresence | "" | null | undefined,
): SupervisionMode | null {
  if (home === "alone") return "cameras";
  if (home === "family_present") return "adult_present";
  return null;
}

export function babysittingHomeMatchesSupervision(
  home: string | null | undefined,
  supervision: string | null | undefined,
): boolean {
  if (!home || !supervision) return true;
  if (home === "alone") return supervision === "cameras";
  return true;
}

type TranslateFn = (key: string, options?: Record<string, unknown>) => string;

/** Stored supervision line for cards and summaries (cameras wording is explicit). */
export function babysittingSupervisionDisplayValue(
  supervisionMode: string | null | undefined,
  t: TranslateFn,
): string | null {
  if (supervisionMode === "cameras") return t("babysittingBooking.supervisionCamerasLine");
  if (supervisionMode === "adult_present") return t("bookFlow.supervision.adult_present.title");
  return null;
}

export function babysittingDetailsCardVisible(opts: {
  parsed: StoredBabysittingDetails | null;
  childCount?: number | null;
  childrenLength: number;
}): boolean {
  const { parsed, childCount, childrenLength } = opts;
  if (childrenLength > 0) return true;
  if ((childCount ?? 1) > 1) return true;
  if (!parsed) return false;
  if (parsed.home_presence || (parsed.tasks?.length ?? 0) > 0 || (parsed.pets?.length ?? 0) > 0) {
    return true;
  }
  return (parsed.children?.length ?? 0) > 0;
}

/** Babysitting-only: stored supervision with no json details (legacy bookings). */
export function babysittingLegacySupervisionOnlyCard(opts: {
  parsed: StoredBabysittingDetails | null;
  childCount?: number | null;
  childrenLength: number;
  supervisionMode?: string | null;
}): boolean {
  return (
    isSupervisionMode(opts.supervisionMode) &&
    !opts.parsed &&
    opts.childrenLength === 0 &&
    (opts.childCount ?? 1) <= 1
  );
}

/** Babysitting category only (card is not rendered for lessons). */
export function shouldShowBabysittingDetailsCard(opts: {
  parsed: StoredBabysittingDetails | null;
  childCount?: number | null;
  childrenLength: number;
  supervisionMode?: string | null;
}): boolean {
  const base = {
    parsed: opts.parsed,
    childCount: opts.childCount,
    childrenLength: opts.childrenLength,
  };
  return babysittingDetailsCardVisible(base) || babysittingLegacySupervisionOnlyCard(opts);
}

/** Review / booking summary rows (short labels; optional stored supervision for mismatch). */
export function babysittingAnswerSummaryRows(
  source: BabysittingAnswers | NonNullable<StoredBabysittingDetails>,
  t: TranslateFn,
  joinParts: (parts: string[]) => string,
  opts?: { supervisionMode?: string | null },
): { label: string; value: string }[] {
  const tasks =
    "tasks" in source && Array.isArray(source.tasks) && source.tasks.length
      ? joinParts(source.tasks.map((k) => t(`babysittingBooking.tasks.${k}`)))
      : "";
  const homePresence =
    "homePresence" in source ? source.homePresence : source.home_presence;
  const home = homePresence ? t(`babysittingBooking.home.${homePresence}`) : "";
  const petsRaw = "pets" in source && Array.isArray(source.pets) ? source.pets : source.pets;
  const pets =
    petsRaw?.length ? joinParts(petsRaw.map((k) => t(`babysittingBooking.pets.${k}`))) : "";
  const rows: { label: string; value: string }[] = [];
  if (tasks) rows.push({ label: t("babysittingBooking.summaryTasks"), value: tasks });
  if (home) rows.push({ label: t("babysittingBooking.summaryHome"), value: home });
  if (pets) rows.push({ label: t("babysittingBooking.summaryPets"), value: pets });

  const storedSupervision = opts?.supervisionMode;
  const derived =
    "homePresence" in source
      ? babysittingSupervisionForHome(source.homePresence)
      : homePresence
        ? babysittingSupervisionForHome(homePresence as HomePresence)
        : null;
  const supervision = storedSupervision ?? derived;
  const camerasLine = babysittingSupervisionDisplayValue(supervision, t);
  if (supervision === "cameras" && camerasLine) {
    rows.push({ label: t("babysittingBooking.summarySupervision"), value: camerasLine });
  } else if (
    homePresence === "alone" &&
    storedSupervision &&
    storedSupervision !== "cameras"
  ) {
    const value = babysittingSupervisionDisplayValue(storedSupervision, t);
    if (value) rows.push({ label: t("babysittingBooking.summarySupervision"), value });
  }

  return rows;
}

/** Footer lines on the provider/customer/admin card (parsed details + stored supervision). */
function genderForm(gender?: string | null): "Female" | "Male" | "" {
  const g = (gender ?? "").toLowerCase();
  return g === "female" ? "Female" : g === "male" ? "Male" : "";
}

/** Neutral when gender is unknown; otherwise masculine or feminine copy. */
export function babysittingSpecialNeedsLabelKey(gender?: string | null): string {
  const form = genderForm(gender);
  return form ? `babysittingBooking.specialYes${form}` : "babysittingBooking.specialYes";
}

export function babysittingCardFooterLines(
  parsed: StoredBabysittingDetails | null,
  supervisionMode: string | null | undefined,
  t: TranslateFn,
  joinParts: (parts: string[]) => string,
): { label: string; value: string }[] {
  if (parsed) {
    return babysittingAnswerSummaryRows(parsed, t, joinParts, { supervisionMode });
  }
  const value = babysittingSupervisionDisplayValue(supervisionMode, t);
  return value
    ? [{ label: t("babysittingBooking.summarySupervision"), value }]
    : [];
}
