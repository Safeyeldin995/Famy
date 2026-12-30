import { describe, expect, it } from "vitest";
import { resolveSameHoursUntick, workingRulesEqual, type WorkingRule } from "../setupHelpers";

const monWed: WorkingRule[] = [
  { weekday: 0, start_time: "09:00", end_time: "17:00" },
  { weekday: 3, start_time: "12:00", end_time: "18:00" },
];

describe("resolveSameHoursUntick", () => {
  it("restores per-day rows when shared hours were not edited", () => {
    const shared = [
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
    ];
    expect(resolveSameHoursUntick(shared, monWed, shared)).toEqual(monWed);
  });

  it("restores per-day rows when only a weekday was removed in shared mode", () => {
    const shared = [
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
    ];
    const removedDay = [{ weekday: 0, start_time: "09:00", end_time: "17:00" }];
    expect(resolveSameHoursUntick(removedDay, monWed, shared)).toEqual(monWed);
  });

  it("restores per-day rows when only a weekday was added in shared mode", () => {
    const shared = [
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
    ];
    const addedDay = [
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
      { weekday: 5, start_time: "09:00", end_time: "17:00" },
    ];
    expect(resolveSameHoursUntick(addedDay, monWed, shared)).toEqual(monWed);
  });

  it("keeps the on-screen rows when shared hours were edited", () => {
    const shared = [
      { weekday: 0, start_time: "09:00", end_time: "17:00" },
      { weekday: 3, start_time: "09:00", end_time: "17:00" },
    ];
    const edited = [
      { weekday: 0, start_time: "10:00", end_time: "17:00" },
      { weekday: 3, start_time: "10:00", end_time: "17:00" },
    ];
    expect(resolveSameHoursUntick(edited, monWed, shared)).toEqual(edited);
  });
});

describe("workingRulesEqual", () => {
  it("matches row order and times", () => {
    expect(workingRulesEqual(monWed, [...monWed])).toBe(true);
    expect(workingRulesEqual(monWed, [{ ...monWed[0], start_time: "08:00" }, monWed[1]])).toBe(
      false,
    );
  });
});
