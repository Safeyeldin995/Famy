import type { OnboardingReference } from "./onboardingReferences";
import { ACCOUNT_MIN_AGE_YEARS } from "../account/accountAge";
import {
  isFixedPackage,
  packageDisplayEnd,
  packageEndTime,
  type PackageService,
} from "@/lib/pricing/servicePackages";

export const ELDERLY_OVERNIGHT_SLUG = "elderly-overnight-assistance";

export function isOvernightElderPackage(service: PackageService): boolean {
  return service.slug === ELDERLY_OVERNIGHT_SLUG;
}

export type SetupSnapshot = {
  profile?: { full_name?: string; avatar_url?: string | null };
  provider?: {
    years_experience?: number | null;
    bio_ar?: string | null;
    bio_en?: string | null;
    languages?: string[] | null;
    max_children_per_booking?: number | null;
    babysitting_extra_child_price?: number | string | null;
    special_needs_experience?: boolean | null;
    care_type?: "nurse" | "companion" | string | null;
    elder_care_skills?: string[] | null;
    /** Highest extra-child price allowed (the hourly babysitting maximum). */
    babysitting_extra_child_price_max?: number | string | null;
  };
  details?: {
    previous_work?: string | null;
    newborn_experience?: boolean;
    first_aid_training?: boolean;
    date_of_birth?: string;
    governorate?: string;
    gender?: string | null;
    area?: string;
    full_address?: string;
  };
  age_group_capabilities?: {
    code: string;
    years_experience?: number | null;
    note?: string | null;
    verified_at?: string | null;
    verified_by?: string | null;
  }[];
  needsBabysitting?: boolean;
  needsElderCare?: boolean;
};
export function mergeExperiencePayload(
  snapshot: SetupSnapshot,
  edits: Partial<ReturnType<typeof experienceDefaults>>,
) {
  return { ...experienceDefaults(snapshot), ...edits };
}
function experienceDefaults(snapshot: SetupSnapshot) {
  const p = snapshot.provider;
  const d = snapshot.details;
  return {
    years_experience: p?.years_experience ?? 0,
    bio_ar: p?.bio_ar ?? "",
    bio_en: p?.bio_en ?? "",
    languages: p?.languages ?? [],
    previous_work: d?.previous_work ?? "",
    newborn_experience: d?.newborn_experience ?? false,
    first_aid_training: d?.first_aid_training ?? false,
    ...(snapshot.needsBabysitting
      ? {
          ...(p?.max_children_per_booking != null
            ? { max_children_per_booking: p.max_children_per_booking }
            : {}),
          age_group_capabilities: (snapshot.age_group_capabilities ?? []).map((row) => ({
            code: row.code,
            years_experience: row.years_experience ?? null,
            note: row.note ?? null,
          })),
        }
      : {}),
  };
}
export function mergeReferencesPayload(
  saved: OnboardingReference[],
  edited: { index: number; value: Partial<OnboardingReference> }[],
) {
  const references = saved.map((row) => ({ ...row }));
  for (const { index, value } of edited)
    references[index] = {
      ...(references[index] ?? { full_name: "", relationship: "", phone: "", notes: "" }),
      ...value,
    };
  return { references };
}
export type WorkingRule = { weekday: number; start_time: string; end_time: string };
export function defaultWorkingHours(): WorkingRule[] {
  // PostgreSQL extract(dow): Sunday = 0, Saturday = 6, as in pro.availability.tsx.
  return [0, 1, 2, 3, 4].map((weekday) => ({ weekday, start_time: "09:00", end_time: "17:00" }));
}
/**
 * Saves the default working hours after the application is sent: one try plus
 * one retry about a second later. Returns false when both fail; the applicant status screen then
 * shows «حدد مواعيد عملك» because the provider still has no hours.
 */
export const DEFAULT_HOURS_RETRY_DELAY_MS = 1000;

export async function saveDefaultHoursWithRetry(
  attempt: () => Promise<void>,
  retryDelayMs: number = DEFAULT_HOURS_RETRY_DELAY_MS,
): Promise<boolean> {
  for (let tries = 0; tries < 2; tries += 1) {
    if (tries > 0) {
      // A short pause gives a flaky connection a moment before the retry.
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
    try {
      await attempt();
      return true;
    } catch {
      // Try once more, then leave it to the status screen.
    }
  }
  return false;
}

/** The applicant has no working hours at all (the default save after submit failed). */
export function workingHoursMissing(rules: readonly unknown[] | null | undefined): boolean {
  return !rules || rules.length === 0;
}

/** Every saved row, with HH:MM times, ordered by day and then by start time. */
export function editableWorkingRules(rows: readonly WorkingRule[]): WorkingRule[] {
  return rows
    .map((row) => ({
      weekday: row.weekday,
      start_time: String(row.start_time).slice(0, 5),
      end_time: String(row.end_time).slice(0, 5),
    }))
    .sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time));
}

/** Changes one row only, or every row when the days share the same hours. */
export function changeWorkingTime(
  rules: WorkingRule[],
  row: WorkingRule,
  key: "start_time" | "end_time",
  time: string,
  sameHours: boolean,
): WorkingRule[] {
  return rules.map((item) => (sameHours || item === row ? { ...item, [key]: time } : item));
}

/** Puts back all the rows a day had before the shared hours were switched on. */
export function restorePerDayHours(rules: WorkingRule[], saved: WorkingRule[]): WorkingRule[] {
  return rules.flatMap((row) => {
    const before = saved.filter((item) => item.weekday === row.weekday);
    return before.length ? before.map((item) => ({ ...item })) : [row];
  });
}

export function workingRulesEqual(a: WorkingRule[], b: WorkingRule[]): boolean {
  if (a.length !== b.length) return false;
  const norm = (rows: WorkingRule[]) =>
    [...rows]
      .map((row) => ({
        weekday: row.weekday,
        start_time: row.start_time.slice(0, 5),
        end_time: row.end_time.slice(0, 5),
      }))
      .sort(
        (left, right) =>
          left.weekday - right.weekday ||
          left.start_time.localeCompare(right.start_time) ||
          left.end_time.localeCompare(right.end_time),
      );
  const left = norm(a);
  const right = norm(b);
  return left.every(
    (row, index) =>
      row.weekday === right[index].weekday &&
      row.start_time === right[index].start_time &&
      row.end_time === right[index].end_time,
  );
}

/** True when every enabled row still uses the same start/end as when shared hours began. */
export function sharedSameHoursTimesUnchanged(
  current: WorkingRule[],
  sharedBaseline: WorkingRule[] | null,
): boolean {
  if (!sharedBaseline?.length) return true;
  const start = sharedBaseline[0].start_time.slice(0, 5);
  const end = sharedBaseline[0].end_time.slice(0, 5);
  if (
    !sharedBaseline.every(
      (row) => row.start_time.slice(0, 5) === start && row.end_time.slice(0, 5) === end,
    )
  ) {
    return false;
  }
  if (!current.length) return true;
  return current.every(
    (row) => row.start_time.slice(0, 5) === start && row.end_time.slice(0, 5) === end,
  );
}

/** Unticking «same hours»: restore the old split unless the shared times were edited. */
export function resolveSameHoursUntick(
  current: WorkingRule[],
  savedBeforeShared: WorkingRule[] | null,
  sharedBaseline: WorkingRule[] | null,
): WorkingRule[] {
  if (!savedBeforeShared) return current;
  if (sharedBaseline && !sharedSameHoursTimesUnchanged(current, sharedBaseline)) {
    return current;
  }
  return savedBeforeShared.map((row) => ({ ...row }));
}

function overnightElderPackageCovered(rules: WorkingRule[], service: PackageService): boolean {
  const start = service.fixed_start_time!.slice(0, 5);
  const morningEnd = packageDisplayEnd(service);
  const weekdays = [...new Set(rules.map((row) => row.weekday))];
  return weekdays.some((day) => {
    const night = rules.some(
      (row) =>
        row.weekday === day &&
        row.start_time.slice(0, 5) <= start &&
        row.end_time.slice(0, 5) >= "24:00",
    );
    const morning = rules.some(
      (row) =>
        row.weekday === (day + 1) % 7 &&
        row.start_time.slice(0, 5) <= "00:00" &&
        row.end_time.slice(0, 5) >= morningEnd,
    );
    return night && morning;
  });
}

function sameDayPackageCovered(rules: WorkingRule[], service: PackageService): boolean {
  return rules.some(
    (row) =>
      row.start_time.slice(0, 5) <= service.fixed_start_time!.slice(0, 5) &&
      row.end_time.slice(0, 5) >= packageEndTime(service),
  );
}

export function workingHoursState(rules: WorkingRule[], services: PackageService[]) {
  const fixed = services.filter((s) => isFixedPackage(s) && s.fixed_start_time);
  const missingPackages = fixed.filter((service) =>
    isOvernightElderPackage(service)
      ? !overnightElderPackageCovered(rules, service)
      : !sameDayPackageCovered(rules, service),
  );
  const needsNight = missingPackages.some((s) => s.fixed_start_time!.slice(0, 5) === "18:00");
  const defaults = defaultWorkingHours();
  const isDefault =
    rules.length === defaults.length &&
    defaults.every((d) =>
      rules.some(
        (r) =>
          r.weekday === d.weekday &&
          r.start_time.slice(0, 5) === d.start_time &&
          r.end_time.slice(0, 5) === d.end_time,
      ),
    );
  return {
    done: rules.length > 0 && !missingPackages.length,
    needsNight,
    missingPackages,
    isDefault,
  };
}
export function setupDateOfBirth(year: string, month: string, day: string, today = new Date()) {
  if (!year || !month || !day) return null;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  )
    return null;
  const cutoff = new Date(
    Date.UTC(today.getFullYear() - ACCOUNT_MIN_AGE_YEARS, today.getMonth(), today.getDate()),
  );
  return date <= cutoff ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : null;
}

export function hasSharedWorkingHours(rules: WorkingRule[]) {
  return (
    rules.length > 0 &&
    new Set(rules.map((row) => row.weekday)).size === rules.length &&
    rules.every(
      (row) =>
        row.start_time.slice(0, 5) === rules[0].start_time.slice(0, 5) &&
        row.end_time.slice(0, 5) === rules[0].end_time.slice(0, 5),
    )
  );
}
export function setSharedWorkingHours(
  rules: WorkingRule[],
  start_time: string,
  end_time: string,
): WorkingRule[] {
  return [...new Set(rules.map((row) => row.weekday))].map((weekday) => ({
    weekday,
    start_time,
    end_time,
  }));
}

function normalizePeriodKey(row: Pick<WorkingRule, "start_time" | "end_time">) {
  return `${row.start_time.slice(0, 5)}-${row.end_time.slice(0, 5)}`;
}

function periodsForWeekday(rules: WorkingRule[], weekday: number) {
  return rules
    .filter((row) => row.weekday === weekday)
    .map((row) => normalizePeriodKey(row))
    .sort();
}

/** True when every day that has hours matches the source day's full set of periods. */
export function allEnabledDaysMatchWeekday(rules: WorkingRule[], weekday: number) {
  const source = periodsForWeekday(rules, weekday);
  if (!source.length) return true;
  for (const day of new Set(rules.map((row) => row.weekday))) {
    if (day === weekday) continue;
    if (periodsForWeekday(rules, day).join() !== source.join()) return false;
  }
  return true;
}

export function hasMultiplePeriodsOnAnyDay(rules: WorkingRule[]) {
  const counts = new Map<number, number>();
  for (const row of rules) counts.set(row.weekday, (counts.get(row.weekday) ?? 0) + 1);
  return [...counts.values()].some((count) => count > 1);
}

/** Copy every period of `weekday` onto each other day that already has hours. */
export function copyDayToAll(rules: WorkingRule[], weekday: number): WorkingRule[] {
  const sourcePeriods = rules
    .filter((row) => row.weekday === weekday)
    .map((row) => ({
      start_time: row.start_time.slice(0, 5),
      end_time: row.end_time.slice(0, 5),
    }))
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  if (!sourcePeriods.length) return [...rules];
  const daysWithHours = new Set(rules.map((row) => row.weekday));
  const next: WorkingRule[] = rules.filter((row) => row.weekday === weekday);
  for (const day of daysWithHours) {
    if (day === weekday) continue;
    for (const period of sourcePeriods) next.push({ weekday: day, ...period });
  }
  return next;
}

function mergePackageInterval(
  rules: WorkingRule[],
  weekday: number,
  start_time: string,
  end_time: string,
): WorkingRule[] {
  const other = rules.filter((row) => row.weekday !== weekday);
  const intervals = [
    ...rules.filter((row) => row.weekday === weekday),
    { weekday, start_time, end_time },
  ]
    .map((row) => ({
      ...row,
      start_time: row.start_time.slice(0, 5),
      end_time: row.end_time.slice(0, 5),
    }))
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const merged: WorkingRule[] = [];
  for (const row of intervals) {
    const previous = merged[merged.length - 1];
    if (previous && row.start_time <= previous.end_time) {
      previous.end_time = previous.end_time > row.end_time ? previous.end_time : row.end_time;
    } else merged.push({ ...row });
  }
  return [...other, ...merged];
}

/** Merge overlaps only; preserve the gap between daytime work and an evening package. */
export function addPackageWorkingHours(
  rules: WorkingRule[],
  service: PackageService,
): WorkingRule[] {
  if (!service.fixed_start_time) return rules;
  if (isOvernightElderPackage(service)) {
    if (overnightElderPackageCovered(rules, service)) return rules;
    const start_time = service.fixed_start_time.slice(0, 5);
    const morningEnd = packageDisplayEnd(service);
    const weekdays = [...new Set(rules.map((row) => row.weekday))];
    return weekdays.reduce(
      (acc, weekday) =>
        mergePackageInterval(
          mergePackageInterval(acc, weekday, start_time, "24:00"),
          (weekday + 1) % 7,
          "00:00",
          morningEnd,
        ),
      rules,
    );
  }
  const start_time = service.fixed_start_time.slice(0, 5);
  const end_time = packageEndTime(service);
  if (end_time > "24:00") return rules;
  return [...new Set(rules.map((row) => row.weekday))].flatMap((weekday) =>
    mergePackageInterval(rules, weekday, start_time, end_time).filter(
      (row) => row.weekday === weekday,
    ),
  );
}

/** Highest extra price per extra child per hour the server accepts. */
export function extraChildPriceMax(snapshot: Pick<SetupSnapshot, "provider">): number {
  const max = Number(snapshot.provider?.babysitting_extra_child_price_max ?? 2000);
  return Number.isFinite(max) && max >= 0 ? Math.min(max, 2000) : 2000;
}
