import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import ar from "../../i18n/locales/ar";
import en from "../../i18n/locales/en";
import {
  scheduleYears,
  scheduleToday,
  scheduleMonthDays,
  updateScheduleDate,
  validateScheduleRange,
  resolveScheduleRange,
  scheduleRangeErrorKey,
} from "../scheduleDate";

it("offers only the current and following year, including at the year boundary", () => {
  expect(scheduleYears(new Date(2026, 11, 31))).toEqual([2026, 2027]);
  expect(scheduleYears(new Date(2027, 0, 1))).toEqual([2027, 2028]);
});
it("defaults to today's local calendar date", () => {
  expect(scheduleToday(new Date(2026, 10, 3, 23, 59))).toEqual({
    year: "2026",
    month: "11",
    day: "3",
  });
});
it("respects month lengths and clamps a selected day on month/year changes", () => {
  expect(scheduleMonthDays("2026", "11")).toBe(30);
  expect(scheduleMonthDays("2028", "2")).toBe(29);
  expect(scheduleMonthDays("2027", "2")).toBe(28);
  expect(updateScheduleDate({ year: "2026", month: "10", day: "31" }, "month", "11").day).toBe(
    "30",
  );
  expect(updateScheduleDate({ year: "2028", month: "2", day: "29" }, "year", "2029").day).toBe(
    "28",
  );
});
it("rejects past starts and reversed ranges, and allows today and same-day leave", () => {
  const today = new Date(2026, 11, 31, 23, 59);
  expect(validateScheduleRange("2026-12-30", "2027-01-01", today)).toBe("startPast");
  expect(validateScheduleRange("2027-01-02", "2027-01-01", today)).toBe("endBeforeStart");
  expect(validateScheduleRange("2026-12-31", "2026-12-31", today)).toBeNull();
  expect(validateScheduleRange("2026-12-31", "2027-01-01", today)).toBeNull();
  expect(validateScheduleRange(null, "2027-01-01", today)).toBe("invalidDate");
});
it("provides every schedule translation referenced by the sheet in both locales", () => {
  const source = readFileSync("src/components/provider/ScheduleDateSheet.tsx", "utf8");
  const keys = [...source.matchAll(/["'](pro\.schedule\.[\w]+)["']/g)].map((match) => match[1]);
  expect(keys).toContain("pro.schedule.vacationStart");
  expect(keys).toContain("pro.schedule.vacationEnd");
  for (const locale of [ar, en]) {
    for (const key of keys) {
      const value = key
        .split(".")
        .reduce<unknown>((object, part) => (object as Record<string, unknown>)?.[part], locale);
      expect(value, key).toBeTypeOf("string");
      expect(value, key).not.toBe("");
      expect(value, key).not.toBe(key);
    }
  }
});

const day = (year: string, month: string, d: string) => ({ year, month, day: d });
const today = new Date(2026, 11, 20, 10);
it("resolves a range through one shared serialize and validation step", () => {
  expect(resolveScheduleRange(day("2026", "12", "20"), day("2026", "12", "22"), true, today)).toEqual({
    start: "2026-12-20",
    end: "2026-12-22",
    error: null,
  });
  // A single holiday ignores the end picker and ends on its own day.
  expect(resolveScheduleRange(day("2026", "12", "20"), day("2020", "1", "1"), false, today)).toEqual({
    start: "2026-12-20",
    end: "2026-12-20",
    error: null,
  });
});
it("rejects invalid, past and reversed dates the same way for web and app", () => {
  expect(resolveScheduleRange(day("2027", "2", "30"), day("2027", "3", "1"), true, today).error).toBe(
    "invalidDate",
  );
  expect(resolveScheduleRange(day("2027", "2", "28"), day("", "3", "1"), true, today).error).toBe(
    "invalidDate",
  );
  expect(resolveScheduleRange(day("2026", "12", "19"), day("2026", "12", "25"), true, today).error).toBe(
    "startPast",
  );
  expect(resolveScheduleRange(day("2026", "12", "25"), day("2026", "12", "21"), true, today).error).toBe(
    "endBeforeStart",
  );
  expect(scheduleRangeErrorKey("invalidDate")).toBe("pro.schedule.invalidDate");
});
it("shows the same Arabic errors from the shared locale on web and app", () => {
  const schedule = (ar as unknown as { pro: { schedule: Record<string, string> } }).pro.schedule;
  for (const error of ["invalidDate", "startPast", "endBeforeStart"] as const) {
    expect(schedule[error], error).toBeTypeOf("string");
    expect(schedule[error]).not.toBe("");
  }
  expect(schedule.invalidDate).toBe("اختر تاريخا صحيحا");
});
it("keeps the app sheet on the shared helpers with no local serialize or validation", () => {
  const app = readFileSync("mobile/src/ui/provider/ScheduleDateSheet.tsx", "utf8");
  const web = readFileSync("src/components/provider/ScheduleDateSheet.tsx", "utf8");
  for (const source of [app, web]) {
    expect(source).toContain("resolveScheduleRange");
    expect(source).toContain("scheduleRangeErrorKey");
  }
  expect(app).not.toMatch(/const serialize\b/);
  expect(app).not.toMatch(/padStart/);
  expect(app).not.toContain("pro.schedule.startPast");
});
