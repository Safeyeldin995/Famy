import { afterEach, describe, expect, it, vi } from "vitest";
import {
  allEnabledDaysMatchWeekday,
  copyDayToAll,
  defaultWorkingHours,
  hasSharedWorkingHours,
  setSharedWorkingHours,
  mergeExperiencePayload,
  mergeReferencesPayload,
  DEFAULT_HOURS_RETRY_DELAY_MS,
  saveDefaultHoursWithRetry,
  setupDateOfBirth,
  workingHoursMissing,
  workingHoursState,
  changeWorkingTime,
  editableWorkingRules,
  restorePerDayHours,
} from "../setupHelpers";
import { nextInteger } from "@/components/famio/NumberStepper";
it("merges bio edits without clearing other experience fields", () => {
  const snapshot = {
    provider: {
      languages: ["ar", "en"],
      bio_en: "Saved bio",
      years_experience: 4,
      max_children_per_booking: 3,
    },
    details: { previous_work: "Saved work", newborn_experience: true, first_aid_training: true },
    needsBabysitting: true,
    age_group_capabilities: [{ code: "preschool", years_experience: 2, note: "Saved note" }],
  };
  expect(mergeExperiencePayload(snapshot, { bio_ar: "نبذة" })).toEqual({
    years_experience: 4,
    bio_ar: "نبذة",
    bio_en: "Saved bio",
    languages: ["ar", "en"],
    previous_work: "Saved work",
    newborn_experience: true,
    first_aid_training: true,
    max_children_per_booking: 3,
    age_group_capabilities: [{ code: "preschool", years_experience: 2, note: "Saved note" }],
  });
  expect(mergeExperiencePayload({ ...snapshot, needsBabysitting: false }, {})).not.toHaveProperty(
    "max_children_per_booking",
  );
});
it("keeps the other reference and saved notes when editing one", () => {
  const saved = [
    { full_name: "First", relationship: "Work", phone: "synthetic-a", notes: "Keep" },
    { full_name: "Second", relationship: "Work", phone: "synthetic-b", notes: "Other" },
  ];
  const result = mergeReferencesPayload(saved, [{ index: 0, value: { full_name: "Changed" } }]);
  expect(result.references[1]).toEqual(saved[1]);
  expect(result.references[0].notes).toBe("Keep");
  expect(saved[0].full_name).toBe("First");
});
it("uses Sunday=0 through Saturday=6, matching PostgreSQL DOW and pro.availability", () => {
  expect(defaultWorkingHours()).toEqual(
    [0, 1, 2, 3, 4].map((weekday) => ({ weekday, start_time: "09:00", end_time: "17:00" })),
  );
  expect(workingHoursState(defaultWorkingHours(), [])).toEqual({
    done: true,
    needsNight: false,
    missingPackages: [],
    isDefault: true,
  });
  const night = [{ pricing_model: "fixed", fixed_start_time: "18:00:00", duration_min: 360 }];
  expect(workingHoursState(defaultWorkingHours(), night).done).toBe(false);
  expect(
    workingHoursState([{ weekday: 0, start_time: "18:00", end_time: "24:00" }], night).done,
  ).toBe(true);
  expect(workingHoursState([], []).done).toBe(false);
});
it("keeps integer steps within bounds", () => {
  expect(nextInteger(5, 1, 1, 6, 2)).toBe(6);
  expect(nextInteger(1, -1, 1, 6, 1)).toBe(1);
  expect(nextInteger(4, -1, 0, 40, 1)).toBe(3);
});
it("accepts real adult birthdays only", () => {
  const today = new Date(2026, 9, 8);
  expect(setupDateOfBirth("2008", "10", "8", today)).toBe("2008-10-08");
  expect(setupDateOfBirth("2008", "10", "9", today)).toBeNull();
  expect(setupDateOfBirth("2000", "2", "30", today)).toBeNull();
});

it("omits an unsaved babysitting maximum when saving only the bio", () => {
  const snapshot = { provider: { max_children_per_booking: null }, needsBabysitting: true };
  const payload = mergeExperiencePayload(snapshot, { bio_ar: "نبذة جديدة" });
  expect(payload.bio_ar).toBe("نبذة جديدة");
  expect(payload).not.toHaveProperty("max_children_per_booking");
  expect(mergeExperiencePayload(snapshot, { max_children_per_booking: 2 })).toHaveProperty(
    "max_children_per_booking",
    2,
  );
});
it("defaults shared hours on only for equal single intervals on enabled days", () => {
  const rules = [
    { weekday: 0, start_time: "18:00", end_time: "24:00" },
    { weekday: 3, start_time: "18:00:00", end_time: "24:00:00" },
  ];
  expect(hasSharedWorkingHours(rules)).toBe(true);
  expect(hasSharedWorkingHours([])).toBe(false);
  expect(
    hasSharedWorkingHours([...rules, { weekday: 4, start_time: "09:00", end_time: "17:00" }]),
  ).toBe(false);
  expect(hasSharedWorkingHours([...rules, rules[0]])).toBe(false);
});
it("copies shared hours only to selected days and preserves midnight", () => {
  const rules = [
    { weekday: 0, start_time: "09:00", end_time: "17:00" },
    { weekday: 3, start_time: "10:00", end_time: "16:00" },
  ];
  expect(setSharedWorkingHours(rules, "18:00", "24:00")).toEqual([
    { weekday: 0, start_time: "18:00", end_time: "24:00" },
    { weekday: 3, start_time: "18:00", end_time: "24:00" },
  ]);
  expect(rules[0].start_time).toBe("09:00");
});

import { addPackageWorkingHours, type WorkingRule } from "../setupHelpers";
const overnightElderService = {
  slug: "elderly-overnight-assistance",
  pricing_model: "fixed",
  fixed_start_time: "18:00",
  duration_min: 720,
} as const;

function hasOverlappingIntervals(rules: WorkingRule[]): boolean {
  for (let i = 0; i < rules.length; i += 1) {
    for (let j = i + 1; j < rules.length; j += 1) {
      if (rules[i].weekday !== rules[j].weekday) continue;
      if (
        rules[i].start_time < rules[j].end_time &&
        rules[j].start_time < rules[i].end_time
      ) {
        return true;
      }
    }
  }
  return false;
}

describe("multi-row working hours helpers", () => {
  it("editableWorkingRules keeps every row on a day in start order", () => {
    expect(
      editableWorkingRules([
        { weekday: 1, start_time: "18:00:00", end_time: "24:00:00" },
        { weekday: 1, start_time: "00:00:00", end_time: "06:00:00" },
        { weekday: 1, start_time: "09:00:00", end_time: "17:00:00" },
      ]).map((row) => row.start_time),
    ).toEqual(["00:00", "09:00", "18:00"]);
  });

  it("changeWorkingTime edits one row unless sameHours is on", () => {
    const rules = addPackageWorkingHours(defaultWorkingHours(), overnightElderService);
    expect(hasOverlappingIntervals(rules)).toBe(false);
    const mondayDay = rules.find((row) => row.weekday === 1 && row.start_time === "09:00")!;
    const updated = changeWorkingTime(rules, mondayDay, "start_time", "10:00", false);
    expect(updated.find((row) => row.weekday === 1 && row.start_time === "10:00")?.end_time).toBe(
      "17:00",
    );
    expect(updated.filter((row) => row.weekday === 1 && row.start_time === "09:00")).toHaveLength(0);
    expect(hasOverlappingIntervals(updated)).toBe(false);
    const mondayMorning = updated.find((row) => row.weekday === 1 && row.start_time === "10:00")!;
    const shared = changeWorkingTime(updated, mondayMorning, "start_time", "11:00", true);
    expect(new Set(shared.map((row) => row.start_time))).toEqual(new Set(["11:00"]));
  });

  it("restorePerDayHours brings back every interval a day had", () => {
    const saved = addPackageWorkingHours(defaultWorkingHours(), overnightElderService);
    const monday = saved.filter((row) => row.weekday === 1);
    const collapsed = [...new Set(saved.map((row) => row.weekday))].map((weekday) => ({
      weekday,
      start_time: "10:00",
      end_time: "18:00",
    }));
    expect(restorePerDayHours(collapsed, saved).filter((row) => row.weekday === 1)).toEqual(monday);
  });
});

describe("overnight elder package hours", () => {
  it("treats default weekday hours as uncovered", () => {
    expect(workingHoursState(defaultWorkingHours(), [overnightElderService]).done).toBe(false);
  });
  it("is covered when Sunday evening and Monday morning match the package", () => {
    const rules = [
      { weekday: 0, start_time: "18:00", end_time: "24:00" },
      { weekday: 1, start_time: "00:00", end_time: "06:00" },
    ];
    expect(workingHoursState(rules, [overnightElderService]).done).toBe(true);
  });
  it("is not covered when the morning is on the wrong weekday", () => {
    const rules = [
      { weekday: 0, start_time: "18:00", end_time: "24:00" },
      { weekday: 2, start_time: "00:00", end_time: "06:00" },
    ];
    expect(workingHoursState(rules, [overnightElderService]).done).toBe(false);
  });
  it("covers Saturday night through Sunday morning", () => {
    const rules = [
      { weekday: 6, start_time: "18:00", end_time: "24:00" },
      { weekday: 0, start_time: "00:00", end_time: "06:00" },
    ];
    expect(workingHoursState(rules, [overnightElderService]).done).toBe(true);
  });
  it("covers full-day rules on two consecutive nights", () => {
    const rules = [
      { weekday: 0, start_time: "00:00", end_time: "24:00" },
      { weekday: 1, start_time: "00:00", end_time: "24:00" },
    ];
    expect(workingHoursState(rules, [overnightElderService]).done).toBe(true);
  });
  it("is not covered on a single calendar day", () => {
    expect(
      workingHoursState([{ weekday: 0, start_time: "00:00", end_time: "24:00" }], [
        overnightElderService,
      ]).done,
    ).toBe(false);
  });
  it("adds five nights and weekday mornings from default hours without dropping daytime rows", () => {
    const rules = defaultWorkingHours();
    const updated = addPackageWorkingHours(rules, overnightElderService);
    for (const row of rules) expect(updated).toContainEqual(row);
    const nights = updated.filter((row) => row.start_time === "18:00" && row.end_time === "24:00");
    expect(nights).toHaveLength(5);
    expect(nights.map((row) => row.weekday).sort()).toEqual([0, 1, 2, 3, 4]);
    const mornings = updated.filter((row) => row.start_time === "00:00" && row.end_time === "06:00");
    expect(mornings).toHaveLength(5);
    expect(mornings.map((row) => row.weekday).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(updated.some((row) => row.weekday === 5 && row.start_time === "18:00")).toBe(false);
    expect(addPackageWorkingHours(updated, overnightElderService)).toEqual(updated);
  });
});

it("adds night coverage to every working day without changing daytime intervals", () => {
  const service = { pricing_model: "fixed", fixed_start_time: "18:00", duration_min: 360 };
  const rules = defaultWorkingHours();
  expect(workingHoursState(rules, [service]).needsNight).toBe(true);
  const updated = addPackageWorkingHours(rules, service);
  expect(updated).toHaveLength(rules.length * 2);
  for (const row of rules) expect(updated).toContainEqual(row);
  expect(workingHoursState(updated, [service]).done).toBe(true);
  expect(addPackageWorkingHours(updated, service)).toEqual(updated);
});
it("detects a fixed-start full-day gap and merges only overlapping intervals", () => {
  const service = { pricing_model: "fixed", fixed_start_time: "08:00", duration_min: 480 };
  const rules = [{ weekday: 1, start_time: "09:00", end_time: "17:00" }];
  expect(workingHoursState(rules, [service]).missingPackages).toEqual([service]);
  expect(addPackageWorkingHours(rules, service)).toEqual([{ weekday: 1, start_time: "08:00", end_time: "17:00" }]);
});

describe("saveDefaultHoursWithRetry", () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  it("saves on the first try without waiting", async () => {
    let calls = 0;
    await expect(saveDefaultHoursWithRetry(async () => { calls += 1; })).resolves.toBe(true);
    expect(calls).toBe(1);
  });
  it("waits about a second, then retries once after a failure", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const done = saveDefaultHoursWithRetry(async () => {
      calls += 1;
      if (calls === 1) throw new Error("network");
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(DEFAULT_HOURS_RETRY_DELAY_MS - 1);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(done).resolves.toBe(true);
    expect(calls).toBe(2);
    expect(DEFAULT_HOURS_RETRY_DELAY_MS).toBe(1000);
  });
  it("gives up after the retry, so the status screen asks for the hours", async () => {
    let calls = 0;
    const ok = await saveDefaultHoursWithRetry(async () => {
      calls += 1;
      throw new Error("network");
    }, 0);
    expect(ok).toBe(false);
    expect(calls).toBe(2);
  });
});

describe("workingHoursMissing", () => {
  it("is true only when no working hours exist", () => {
    expect(workingHoursMissing([])).toBe(true);
    expect(workingHoursMissing(null)).toBe(true);
    expect(workingHoursMissing(undefined)).toBe(true);
    expect(workingHoursMissing(defaultWorkingHours())).toBe(false);
  });
});

describe("allEnabledDaysMatchWeekday", () => {
  it("is true when every enabled day has the same periods in a different order", () => {
    const rules = [
      { weekday: 1, start_time: "18:00", end_time: "24:00" },
      { weekday: 1, start_time: "00:00", end_time: "06:00" },
      { weekday: 3, start_time: "00:00", end_time: "06:00" },
      { weekday: 3, start_time: "18:00", end_time: "24:00" },
    ];
    expect(allEnabledDaysMatchWeekday(rules, 1)).toBe(true);
  });

  it("is false when one enabled day is missing a period", () => {
    const rules = [
      { weekday: 1, start_time: "00:00", end_time: "06:00" },
      { weekday: 1, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
    ];
    expect(allEnabledDaysMatchWeekday(rules, 1)).toBe(false);
  });
});

describe("copyDayToAll", () => {
  it("copies every period of the source day onto each other day that has hours", () => {
    const rules: WorkingRule[] = [
      { weekday: 1, start_time: "00:00", end_time: "06:00" },
      { weekday: 1, start_time: "09:00", end_time: "17:00" },
      { weekday: 1, start_time: "18:00", end_time: "24:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
      { weekday: 6, start_time: "18:00", end_time: "24:00" },
    ];
    const copied = copyDayToAll(rules, 1);
    const weekdays = [...new Set(copied.map((row) => row.weekday))].sort();
    expect(weekdays).toEqual([1, 3, 6]);
    for (const weekday of weekdays) {
      expect(
        copied
          .filter((row) => row.weekday === weekday)
          .map((row) => `${row.start_time}-${row.end_time}`),
      ).toEqual(["00:00-06:00", "09:00-17:00", "18:00-24:00"]);
    }
    expect(hasOverlappingIntervals(copied)).toBe(false);
  });
});
